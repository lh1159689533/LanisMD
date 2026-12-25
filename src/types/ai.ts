/**
 * AI 相关类型定义
 *
 * 与 `src-tauri/src/models/ai.rs` 保持字段对齐。
 */

/**
 * 模型类型
 * - 本地模型：ollama / lmstudio
 * - API 模型：openai / anthropic / gemini / openrouter / openai-compatible
 */
export type AiModelKind =
  'ollama' | 'lmstudio' | 'openai' | 'anthropic' | 'gemini' | 'openrouter' | 'openai-compatible';

/** API 密钥来源：本地保存 / 环境变量 / 无密钥 */
export type AiKeySource = 'local' | 'env' | 'none';

/** 一条模型配置（来自配置文件，不含 Key 原文） */
export interface AiModelProfile {
  id: string;
  kind: AiModelKind;
  name: string;
  baseUrl: string;
  /** 模型 ID（API 侧） */
  model: string;
  keySource: AiKeySource;
  /** 环境变量名（keySource = env 时有效） */
  envVar: string;
  /** 本地是否已保存密钥 */
  hasLocalKey: boolean;
  /** 密钥是否可用（按当前来源实际解析，环境变量未设置时为 false） */
  keyReady: boolean;
  /** 上下文窗口（tokens），0 表示未声明 */
  contextLength: number;
}

/** 配置快照 */
export interface AiConfigSnapshot {
  /** 当前使用的模型配置 id */
  current: string;
  models: AiModelProfile[];
}

/** 新增 / 编辑模型时提交的数据 */
export interface AiModelDraft {
  /** 为空表示新增 */
  id?: string;
  kind: AiModelKind;
  name: string;
  baseUrl: string;
  model: string;
  keySource: AiKeySource;
  /** 新密钥；不传或为空表示保持原值 */
  apiKey?: string;
  envVar: string;
}

/** 聊天消息 */
export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant';
  /** 消息内容：纯文本或内容块数组（多模态，含图片） */
  content: string | AiChatContentPart[];
}

/** 多模态内容块 */
export type AiChatContentPart =
  { type: 'text'; text: string } | { type: 'image'; source: { mimeType: string; data: string } };

/** 单次请求的生成参数（由指令内置，不再提供全局设置） */
export interface AiGeneration {
  temperature: number;
  maxTokens: number;
}

/** 运行 AI 请求的参数 */
export interface AiChatParams extends AiGeneration {
  /** 模型配置 id */
  profileId: string;
  messages: AiChatMessage[];
}

/** 内置指令类型 */
export type AiCommandId = 'polish' | 'translate' | 'explain' | 'mermaid' | 'latex';

/** 指令生成结果的插入策略 */
export type AiInsertMode =
  | 'replace-selection'
  | 'insert-after'
  | 'insert-as-mermaid'
  | 'insert-as-latex'
  | 'inline-diff'
  | 'popup-translate'
  | 'popup-explain';

/** 构造 prompt 时的输入 */
export interface AiPromptInput {
  /** 用户选中的文本（划词菜单场景） */
  selection?: string;
  /** 斜杠命令后的参数，例如 `/mermaid 登录流程` */
  arg?: string;
  /**
   * 写作背景：front-matter 的标题/标签 + 当前位置的标题路径 + 当前章节内容，
   * 已按 token 预算裁剪（见 ai-edit/context/writing-context.ts）
   */
  context?: string;
  /** 文档标题：front-matter title > 首个一级标题 > 文件名 */
  title?: string;
  /** 完整文档文本（润色"完整文档上下文"模式、自定义指令 {{document}} 使用） */
  fullDocument?: string;
  /** 额外参数（如翻译目标语言、润色风格） */
  options?: Record<string, string>;
}

/** 指令元数据 */
export interface AiCommand {
  id: AiCommandId;
  label: string;
  icon: string;
  keywords: string[];
  insertMode: AiInsertMode;
  /** 是否必须有选中文本才能执行 */
  requireSelection?: boolean;
  /** 是否需要用户输入参数（如 /mermaid <描述>） */
  requireArg?: boolean;
  /** 参数输入提示文本 */
  argPlaceholder?: string;
  buildPrompt: (input: AiPromptInput) => AiChatMessage[];
  /** 生成参数；不提供时使用默认值（见 services/ai/generation.ts） */
  generation?: (input: AiPromptInput) => AiGeneration;
  /** 执行前需要构造（按预算裁剪的）完整文档上下文，例如模板中使用了 {{document}} */
  needsDocument?: boolean;
}

/**
 * 流式事件：后端统一推送到 `ai:event:{requestId}`，按 `kind` 区分
 */
export type AiStreamEvent =
  | { kind: 'delta'; delta: string }
  | { kind: 'reasoning'; delta: string }
  | {
      kind: 'done';
      promptTokens?: number;
      completionTokens?: number;
      /** 结束原因：stop（正常）| length（触达 maxTokens 被截断）| 其他 */
      finishReason?: string;
    }
  | { kind: 'error'; code: string; message: string };

// ---------------------------------------------------------------------------
// AI 对话
// ---------------------------------------------------------------------------

/** 对话附件类型：选中片段 / 整篇文档 / 图片 */
export type AiChatAttachmentKind = 'selection' | 'document' | 'image';

/**
 * 代码块写回目标：记录发起代码动作时，选中代码所在的代码块定位信息。
 * 写回时据此在 ProseMirror 文档中重新定位目标代码块（不依赖易失效的位置引用）。
 */
export interface AiCodeTarget {
  /** 所在文档的文件路径；未保存文件为 null */
  filePath: string | null;
  /** 代码块语言标识（如 typescript / python），用于辅助定位 */
  language: string;
  /** 代码块在文档中的序号（第几个 code_block，从 0 起） */
  blockIndex: number;
  /** 发起时的代码块内容指纹（前若干字符），用于写回前校验定位是否准确 */
  fingerprint: string;
  /** 选中片段在代码块中的起始字符偏移；旧对话无此字段时按选中文本回退定位 */
  selectionFrom?: number;
  /** 选中片段在代码块中的结束字符偏移（不包含该位置） */
  selectionTo?: number;
}

/** 从编辑器添加到对话中的参考内容 */
export interface AiChatAttachment {
  id: string;
  kind: AiChatAttachmentKind;
  /** 来源文件名（未保存文件为「未命名」） */
  fileName: string;
  /** 来源文件路径，未保存文件为 null */
  filePath: string | null;
  /** 内容（Markdown）；图片附件无此字段 */
  content: string;
  /** 图片附件的 MIME 类型（如 image/png），仅 kind = image 时有值 */
  mimeType?: string;
  /** 添加时内容过长被截断 */
  truncated?: boolean;
  /** 代码块写回目标；仅代码块 AI 动作产生，用于完成后定位并写回对应代码块 */
  codeTarget?: AiCodeTarget;
}

/** 对话快捷操作（翻译、解释、润色、总结、图表、公式等） */
export type AiChatActionId =
  | 'translate'
  | 'explain'
  | 'polish'
  | 'summarize'
  | 'mermaid'
  | 'latex'
  | 'code-comment'
  | 'code-fix'
  | 'code-format';

/** 助手消息状态 */
export type AiChatTurnStatus = 'streaming' | 'done' | 'error' | 'canceled';

/** 对话中的一条消息 */
export interface AiChatTurn {
  id: string;
  role: 'user' | 'assistant';
  /** 正文：用户为输入内容，助手为回复（Markdown） */
  content: string;
  /** 用户消息携带的参考内容 */
  attachments?: AiChatAttachment[];
  /** 用户消息使用的快捷操作 */
  actionId?: AiChatActionId;
  /** 助手消息状态（用户消息无此字段） */
  status?: AiChatTurnStatus;
  /** 失败原因（已转换为可读文案） */
  error?: string;
  /** 推理模型的思考过程 */
  reasoning?: string;
  /** 思考耗时（毫秒）：从开始生成到输出第一段正文 */
  reasoningMs?: number;
  /** 生成该回复的模型名称 */
  modelName?: string;
  /** 用户消息启用的技能 id（技能只对本条消息生效，重新生成时沿用） */
  skillIds?: string[];
  /** 发送该消息 / 生成该回复时实际启用的技能名称（用于界面确认技能已生效） */
  skillNames?: string[];
  /** token 用量 */
  usage?: { promptTokens: number; completionTokens: number; estimated: boolean };
  createdAt: number;
}

/**
 * 技能附带的文本文件（来自 ZIP 包内的 references / scripts 等）。
 *
 * 仅保存文本内容；图片等二进制资源无法内联到提示词中，导入时会被忽略。
 */
export interface AiSkillFile {
  /** 相对技能根目录的路径（统一使用 / 分隔） */
  path: string;
  /** 文件文本内容 */
  content: string;
  /** 内容过长被截断 */
  truncated?: boolean;
}

/**
 * 自定义技能：为 AI 对话注入一段专业指令（角色、工作流程、输出规范等）
 *
 * 可在设置中手动编写，或从 SKILL.md / 包含 SKILL.md 的 ZIP 技能包导入。
 */
export interface AiSkill {
  id: string;
  name: string;
  /** 一句话说明用途（显示在选择列表中，同时发送给模型帮助其理解技能） */
  description: string;
  /** 技能指令（Markdown），作为 system prompt 的一部分发送 */
  instructions: string;
  /** 附带文件（references / scripts 等），随技能指令一并发送 */
  files?: AiSkillFile[];
  /** 默认启用：每次发送后输入区恢复为默认技能时自动带上 */
  defaultEnabled?: boolean;
}

/** 一次对话 */
export interface AiConversation {
  id: string;
  /** 标题：由首条消息自动生成 */
  title: string;
  /** 使用的模型配置 id；为空时使用当前模型 */
  modelId: string;
  /** @deprecated 旧版按对话启用技能，现改为按消息启用（见 AiChatTurn.skillIds），保留字段仅为兼容旧数据 */
  skillIds?: string[];
  turns: AiChatTurn[];
  createdAt: number;
  updatedAt: number;
}

/** AppConfig 内的 AI 配置（模型相关配置统一存放在 AI 配置文件中） */
export interface AiConfig {
  enabled: boolean;
  /** 划词浮层是否显示 AI 按钮 */
  showInTooltip: boolean;
  /** 斜杠菜单是否显示 AI 指令 */
  showInSlash: boolean;
  /** 用户自定义 Prompt 模板 */
  customPrompts?: CustomPrompt[];
  /** 上次在翻译弹窗中选择的目标语言 id；未记录时按原文自动判断 */
  translateLang?: string;
}

/** 润色风格 */
export type PolishStyle =
  'general' | 'proofread' | 'concise' | 'expand' | 'formal' | 'casual' | 'academic';

/** 自定义指令结果的写入方式 */
export type CustomPromptInsertMode = 'insert-after' | 'replace-selection';

/** 自定义指令的出现位置 */
export type CustomPromptPlacement = 'slash' | 'tooltip' | 'context-menu';

/**
 * 自定义 Prompt 模板
 *
 * 新增字段均为可选：旧配置缺省时等同于「斜杠菜单 + 插入到下方 + 默认生成参数」，行为不变。
 */
export interface CustomPrompt {
  /** 唯一标识 */
  id: string;
  /** 显示名称 */
  label: string;
  /**
   * system prompt 内容；可使用 {{selection}} {{context}} {{document}} {{title}} {{input}} 变量，
   * 未使用任何变量时沿用旧行为（选区 / 输入作为 user 消息发送）
   */
  prompt: string;
  /** 写入方式，默认插入到下方 */
  insertMode?: CustomPromptInsertMode;
  /** 出现位置，默认仅斜杠菜单 */
  placements?: CustomPromptPlacement[];
  /** 温度；不填使用默认值 */
  temperature?: number;
  /** 输出 token 上限；不填使用默认值 */
  maxTokens?: number;
}
