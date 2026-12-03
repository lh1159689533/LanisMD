import type { AiSkill, CustomPrompt } from './ai';

// 内置主题类型
export type BuiltinTheme =
  | 'light'
  | 'dark'
  | 'sepia'
  | 'nord'
  // Bloom 系列 - 浅色
  | 'bloom-petal'
  | 'bloom-spring'
  | 'bloom-amber'
  | 'bloom-ink'
  | 'bloom-mist'
  | 'bloom-ripple'
  | 'bloom-stone'
  | 'bloom-verdant'
  // Bloom 系列 - 深色
  | 'bloom-petal-dark'
  | 'bloom-spring-dark'
  | 'bloom-amber-dark'
  | 'bloom-ink-dark'
  | 'bloom-mist-dark'
  | 'bloom-ripple-dark'
  | 'bloom-stone-dark'
  | 'bloom-verdant-dark';

// 主题模式：内置主题 | 'system' | 用户自定义主题（以 'custom:' 前缀标识）
export type ThemeMode = BuiltinTheme | 'system' | `custom:${string}`;

// 主题元数据（用于 UI 展示）
export interface ThemeInfo {
  id: ThemeMode;
  name: string;
  description: string;
  isDark: boolean;
}

// 内置主题列表
export const BUILTIN_THEME_LIST: ThemeInfo[] = [
  // 原有主题
  { id: 'light', name: 'Light', description: '清爽浅色主题', isDark: false },
  { id: 'dark', name: 'Dark', description: 'Tokyo Night 深色主题', isDark: true },
  { id: 'sepia', name: 'Sepia', description: '护眼复古主题', isDark: false },
  { id: 'nord', name: 'Nord', description: 'Nord 极地风格', isDark: true },

  // Bloom 系列 - 浅色
  { id: 'bloom-petal', name: 'Bloom Petal', description: '莫兰迪玫瑰粉', isDark: false },
  { id: 'bloom-spring', name: 'Bloom Spring', description: '莫兰迪薰衣草紫', isDark: false },
  { id: 'bloom-amber', name: 'Bloom Amber', description: '莫兰迪琥珀黄', isDark: false },
  { id: 'bloom-ink', name: 'Bloom Ink', description: '莫兰迪朱砂墨', isDark: false },
  { id: 'bloom-mist', name: 'Bloom Mist', description: '莫兰迪雾蓝', isDark: false },
  { id: 'bloom-ripple', name: 'Bloom Ripple', description: '莫兰迪青绿', isDark: false },
  { id: 'bloom-stone', name: 'Bloom Stone', description: '莫兰迪石褐', isDark: false },
  { id: 'bloom-verdant', name: 'Bloom Verdant', description: '莫兰迪翠绿', isDark: false },

  // Bloom 系列 - 深色
  {
    id: 'bloom-petal-dark',
    name: 'Bloom Petal Dark',
    description: '莫兰迪玫瑰粉（深色）',
    isDark: true,
  },
  {
    id: 'bloom-spring-dark',
    name: 'Bloom Spring Dark',
    description: '莫兰迪薰衣草紫（深色）',
    isDark: true,
  },
  {
    id: 'bloom-amber-dark',
    name: 'Bloom Amber Dark',
    description: '莫兰迪琥珀黄（深色）',
    isDark: true,
  },
  {
    id: 'bloom-ink-dark',
    name: 'Bloom Ink Dark',
    description: '莫兰迪朱砂墨（深色）',
    isDark: true,
  },
  {
    id: 'bloom-mist-dark',
    name: 'Bloom Mist Dark',
    description: '莫兰迪雾蓝（深色）',
    isDark: true,
  },
  {
    id: 'bloom-ripple-dark',
    name: 'Bloom Ripple Dark',
    description: '莫兰迪青绿（深色）',
    isDark: true,
  },
  {
    id: 'bloom-stone-dark',
    name: 'Bloom Stone Dark',
    description: '莫兰迪石褐（深色）',
    isDark: true,
  },
  {
    id: 'bloom-verdant-dark',
    name: 'Bloom Verdant Dark',
    description: '莫兰迪翠绿（深色）',
    isDark: true,
  },

  // 系统主题
  { id: 'system', name: 'System', description: '跟随系统设置', isDark: false },
];

/** @deprecated 使用 BUILTIN_THEME_LIST 代替 */
export const THEME_LIST = BUILTIN_THEME_LIST;

/**
 * 判断主题是否为用户自定义主题
 */
export function isCustomTheme(theme: ThemeMode): theme is `custom:${string}` {
  return theme.startsWith('custom:');
}

/**
 * 从 ThemeMode 中提取用户自定义主题 ID
 */
export function getCustomThemeId(theme: ThemeMode): string | null {
  if (isCustomTheme(theme)) {
    return theme.slice(7); // 移除 'custom:' 前缀
  }
  return null;
}

export interface AppConfig {
  theme: ThemeMode;
  language: 'system' | 'zh-CN' | 'en';
  editor: {
    fontSize: number;
    fontFamily: string;
    /** 编辑器最大宽度，支持 px 数值（如 800）或百分比字符串（如 '80%'） */
    maxWidth: number | string;
    /** px / % 两种模式各自最近一次的取值，切换模式时恢复，避免回到默认值 */
    maxWidthMemory: {
      px: number;
      percent: number;
    };
    lineHeight: number;
    wordWrap: 'soft' | 'hard' | 'off';
    showLineNumbers: boolean;
    /** 自动保存延迟时间（毫秒） */
    autoSaveDelay: number;
    /** Tab 缩进宽度（空格数） */
    tabSize: number;
    /** 代码块/源码模式括号匹配 */
    bracketMatching: boolean;
    /** 默认编辑模式 */
    defaultMode: 'wysiwyg' | 'source';
    /** 默认开启打字机模式 */
    defaultTypewriterMode: boolean;
    /** 默认开启专注模式 */
    defaultFocusMode: boolean;
    codeBlock: {
      showLineNumbers: boolean;
      /** 代码块字体大小（px），独立于正文字号 */
      fontSize: number;
      /** 代码块行高（倍数），独立于正文行高 */
      lineHeight: number;
      /** 外观样式：classic=经典工具栏，minimal=极简悬浮操作条 */
      style: 'classic' | 'minimal';
    };
  };
  recentFiles: {
    maxCount: number;
  };
  restoreSession: boolean;
  sidebar: {
    position: 'left' | 'right';
    width: number;
  };
  recentFolders: {
    /** 点击最近文件夹面板外部时是否关闭 */
    closeOnClickOutside: boolean;
  };
  keyBindings?: Record<string, string>;
  image: {
    insertAction: 'copy-to-assets' | 'relative-path' | 'absolute-path';
    assetsFolderName: string;
  };
  /** 欢迎页配置 */
  welcome: {
    /** 空状态是否显示仪表板视图；false 则显示极简视图 */
    showOnStartup: boolean;
  };
  /** 访问外部链接（http/https）前是否弹出确认提示。默认 true */
  confirmExternalLinkOpen: boolean;
  /** 附件配置 */
  attachment: {
    /** 插入附件时的行为 */
    insertAction: 'copy-to-assets' | 'relative-path' | 'absolute-path';
    /** 附件资源目录名称（选择"复制到资源目录"时生效） */
    assetsFolderName: string;
    /** 预览方式：system=系统默认软件打开，builtin=内置预览组件 */
    previewMode: 'system' | 'builtin';
  };
  /** Git 配置 */
  git: {
    /** 克隆远程仓库的默认父目录，为空时使用 ~/LanisMD */
    cloneDir: string;
    /** 自动同步：定时将远程拉取到本地 */
    autoSync: {
      enabled: boolean;
      /** 间隔（分钟） */
      intervalMinutes: number;
    };
    /** 自动提交：停止编辑一段时间后自动 Commit & Push */
    autoCommit: {
      enabled: boolean;
      /** 停止编辑后多久提交（分钟） */
      idleMinutes: number;
    };
  };
  /** AI 助手配置（模型、密钥等统一存放在 AI 配置文件中，不在此处） */
  ai: {
    enabled: boolean;
    /** 划词浮层是否显示 AI 按钮 */
    showInTooltip: boolean;
    /** 斜杠菜单是否显示 AI 指令 */
    showInSlash: boolean;
    /** 用户自定义 Prompt 模板 */
    customPrompts?: CustomPrompt[];
    /** AI 对话中可选用的自定义技能 */
    skills?: AiSkill[];
    /** 上次在翻译弹窗中选择的目标语言 id；未记录时按原文自动判断 */
    translateLang?: string;
    /** AI 历史记录（指令与对话）保存天数，范围 1 ~ 90，默认 30 */
    historyRetentionDays: number;
  };
}

export type ErrorCode =
  | 'FILE_NOT_FOUND'
  | 'PERMISSION_DENIED'
  | 'IO_ERROR'
  | 'ENCODING_ERROR'
  | 'INVALID_PATH'
  | 'WRITE_FAILED'
  | 'CONFIG_ERROR'
  | 'EXPORT_FAILED';

export interface AppError {
  code: ErrorCode;
  message: string;
}

/** Toast 操作按钮 */
export interface ToastAction {
  /** 按钮文字 */
  label: string;
  /** 点击回调 */
  onClick: () => void;
  /** 是否为主要按钮（蓝色高亮） */
  primary?: boolean;
}

export interface Toast {
  id: string;
  type: 'info' | 'success' | 'warning' | 'error';
  message: string;
  /** 自动消失时间（毫秒），warning/error 强制为 0（不自动消失） */
  duration?: number;
  /** 操作按钮列表，仅 warning/error 类型使用 */
  actions?: ToastAction[];
}
