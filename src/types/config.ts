import type { AiSkill, CustomPrompt } from './ai';
import type { HistoryConfig } from './version';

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

/**
 * 代码块高亮主题（独立于编辑器主题）
 * 'auto' 跟随编辑器主题；其余为内置高亮配色预设。
 * 仅影响代码块语法高亮与 CodeMirror 内部配色（--lanismd-syntax-* / --lanismd-cm-*），
 * 不改变代码块外框、工具栏等与编辑器主题相关的变量。
 */
export type CodeBlockHighlightTheme =
  | 'auto'
  | 'cinnabar'
  | 'github'
  | 'xcode'
  | 'github-dark'
  | 'atom-one'
  | 'tokyo-night'
  | 'dracula'
  | 'monokai'
  | 'nord'
  | 'catppuccin'
  | 'rose-pine'
  | 'vitesse'
  | 'solarized-light'
  | 'solarized-dark';

/** 代码块高亮主题元数据（用于设置面板卡片选择器） */
export interface CodeBlockHighlightThemeInfo {
  /** 主题唯一标识，对应 data-code-block-theme 属性值 */
  id: CodeBlockHighlightTheme;
  /** 显示名称 */
  name: string;
  /** 中文名（卡片下方与英文名并列展示） */
  nameZh: string;
  /** 是否为深色配色（用于预览卡片底色提示，非功能性） */
  isDark: boolean;
  /** 预览卡片示例代码的语法高亮颜色 */
  preview: {
    bg: string;
    text: string;
    keyword: string;
    comment: string;
    string: string;
    func: string;
    type: string;
  };
}

/** 内置代码块高亮主题列表（供设置面板渲染卡片） */
export const CODE_BLOCK_HIGHLIGHT_THEME_LIST: CodeBlockHighlightThemeInfo[] = [
  { id: 'auto', name: 'Follow Theme', nameZh: '跟随主题', isDark: false, preview: { bg: 'transparent', text: 'currentColor', keyword: 'currentColor', comment: 'currentColor', string: 'currentColor', func: 'currentColor', type: 'currentColor' } },
  { id: 'cinnabar', name: 'Cinnabar', nameZh: '朱墨', isDark: false, preview: { bg: '#fbf3e8', text: '#4a3a2a', keyword: '#a23e2e', comment: '#9a8a76', string: '#6b5d3e', func: '#b5562f', type: '#8a4a1a' } },
  { id: 'github', name: 'GitHub', nameZh: 'GitHub', isDark: false, preview: { bg: '#ffffff', text: '#24292e', keyword: '#cf222e', comment: '#6e7781', string: '#0a3069', func: '#8250df', type: '#953800' } },
  { id: 'xcode', name: 'Xcode', nameZh: 'Xcode', isDark: false, preview: { bg: '#ffffff', text: '#1f1f24', keyword: '#aa0d91', comment: '#5d6c79', string: '#c41a16', func: '#326d74', type: '#3e8087' } },
  { id: 'github-dark', name: 'GitHub Dark', nameZh: 'GitHub 深色', isDark: true, preview: { bg: '#0d1117', text: '#e6edf3', keyword: '#ff7b72', comment: '#8b949e', string: '#a5d6ff', func: '#d2a8ff', type: '#ffa657' } },
  { id: 'atom-one', name: 'Atom One', nameZh: 'Atom One', isDark: true, preview: { bg: '#282c34', text: '#abb2bf', keyword: '#c678dd', comment: '#5c6370', string: '#98c379', func: '#61afef', type: '#e5c07b' } },
  { id: 'tokyo-night', name: 'Tokyo Night', nameZh: '东京之夜', isDark: true, preview: { bg: '#1a1b26', text: '#c0caf5', keyword: '#bb9af7', comment: '#565f89', string: '#9ece6a', func: '#7aa2f7', type: '#2ac3de' } },
  { id: 'dracula', name: 'Dracula', nameZh: '德古拉', isDark: true, preview: { bg: '#282a36', text: '#f8f8f2', keyword: '#ff79c6', comment: '#6272a4', string: '#f1fa8c', func: '#50fa7b', type: '#8be9fd' } },
  { id: 'monokai', name: 'Monokai', nameZh: 'Monokai', isDark: true, preview: { bg: '#272822', text: '#f8f8f2', keyword: '#f92672', comment: '#75715e', string: '#e6db74', func: '#a6e22e', type: '#66d9ef' } },
  { id: 'nord', name: 'Nord', nameZh: '北欧', isDark: true, preview: { bg: '#2e3440', text: '#eceff4', keyword: '#81a1c1', comment: '#616e88', string: '#a3be8c', func: '#88c0d0', type: '#8fbcbb' } },
  { id: 'catppuccin', name: 'Catppuccin', nameZh: '猫咖奇诺', isDark: true, preview: { bg: '#1e1e2e', text: '#cdd6f4', keyword: '#cba6f7', comment: '#6c7086', string: '#a6e3a1', func: '#89b4fa', type: '#f9e2af' } },
  { id: 'rose-pine', name: 'Rosé Pine', nameZh: '玫瑰松', isDark: true, preview: { bg: '#191724', text: '#e0def4', keyword: '#31748f', comment: '#6e6a86', string: '#f6c177', func: '#9ccfd8', type: '#ebbcba' } },
  { id: 'vitesse', name: 'Vitesse', nameZh: 'Vitesse', isDark: true, preview: { bg: '#121212', text: '#dbd7ca', keyword: '#4d9375', comment: '#758575', string: '#c98a7d', func: '#80a665', type: '#4d9375' } },
  { id: 'solarized-light', name: 'Solarized Light', nameZh: '日光浅色', isDark: false, preview: { bg: '#fdf6e3', text: '#657b83', keyword: '#859900', comment: '#93a1a1', string: '#2aa198', func: '#268bd2', type: '#b58900' } },
  { id: 'solarized-dark', name: 'Solarized Dark', nameZh: '日光深色', isDark: true, preview: { bg: '#002b36', text: '#839496', keyword: '#859900', comment: '#586e75', string: '#2aa198', func: '#268bd2', type: '#b58900' } },
];

// 主题预览配色（用于设置面板的缩略卡片，取自各主题 CSS 变量）
export interface ThemePreviewColors {
  /** 编辑器/主背景色 */
  editorBg: string;
  /** 正文文字色 */
  editorText: string;
  /** 侧边栏背景色 */
  sidebarBg: string;
  /** 强调色 */
  accent: string;
  /** 代码块背景色 */
  codeBg: string;
}

// 主题元数据（用于 UI 展示）
export interface ThemeInfo {
  id: ThemeMode;
  name: string;
  /** 中文名（缩略卡片下方与英文名并列展示） */
  nameZh: string;
  description: string;
  isDark: boolean;
  /** 缩略卡片预览配色 */
  preview: ThemePreviewColors;
}

// 内置主题列表
export const BUILTIN_THEME_LIST: ThemeInfo[] = [
  // 原有主题
  {
    id: 'light',
    name: 'Light',
    nameZh: '素雪',
    description: '清爽浅色主题',
    isDark: false,
    preview: {
      editorBg: '#ffffff',
      editorText: '#1e293b',
      sidebarBg: '#f8fafc',
      accent: '#2563eb',
      codeBg: '#f6f8fa',
    },
  },
  {
    id: 'dark',
    name: 'Dark',
    nameZh: '墨夜',
    description: 'Tokyo Night 深色主题',
    isDark: true,
    preview: {
      editorBg: '#1a1b26',
      editorText: '#c0caf5',
      sidebarBg: '#1f2335',
      accent: '#7aa2f7',
      codeBg: '#16171f',
    },
  },
  {
    id: 'sepia',
    name: 'Sepia',
    nameZh: '宣纸',
    description: '护眼复古主题',
    isDark: false,
    preview: {
      editorBg: '#f4ecd8',
      editorText: '#5b4636',
      sidebarBg: '#e8dcc8',
      accent: '#9c6644',
      codeBg: '#efe6d5',
    },
  },
  {
    id: 'nord',
    name: 'Nord',
    nameZh: '沧海',
    description: 'Nord 极地风格',
    isDark: true,
    preview: {
      editorBg: '#2e3440',
      editorText: '#eceff4',
      sidebarBg: '#3b4252',
      accent: '#88c0d0',
      codeBg: '#3b4252',
    },
  },

  // Bloom 系列 - 浅色
  {
    id: 'bloom-petal',
    name: 'Bloom Petal',
    nameZh: '胭脂',
    description: '莫兰迪玫瑰粉',
    isDark: false,
    preview: {
      editorBg: 'oklch(98% 0.01 350)',
      editorText: 'oklch(25% 0.02 354)',
      sidebarBg: 'oklch(96% 0.015 350)',
      accent: 'oklch(64% 0.22 350)',
      codeBg: 'oklch(96% 0.015 350)',
    },
  },
  {
    id: 'bloom-spring',
    name: 'Bloom Spring',
    nameZh: '丁香',
    description: '莫兰迪薰衣草紫',
    isDark: false,
    preview: {
      editorBg: 'oklch(96% 0.01 295)',
      editorText: 'oklch(25% 0.02 295)',
      sidebarBg: 'oklch(94% 0.015 295)',
      accent: 'oklch(60% 0.14 295)',
      codeBg: 'oklch(94% 0.015 295)',
    },
  },
  {
    id: 'bloom-amber',
    name: 'Bloom Amber',
    nameZh: '豆青',
    description: '莫兰迪琥珀黄',
    isDark: false,
    preview: {
      editorBg: 'oklch(97% 0.01 45)',
      editorText: 'oklch(25% 0.02 45)',
      sidebarBg: 'oklch(95% 0.015 45)',
      accent: 'oklch(60% 0.14 65)',
      codeBg: 'oklch(95% 0.015 45)',
    },
  },
  {
    id: 'bloom-ink',
    name: 'Bloom Ink',
    nameZh: '松烟',
    description: '莫兰迪朱砂墨',
    isDark: false,
    preview: {
      editorBg: 'oklch(97% 0.002 240)',
      editorText: 'oklch(20% 0.01 240)',
      sidebarBg: 'oklch(95% 0.005 240)',
      accent: 'oklch(58% 0.16 30)',
      codeBg: 'oklch(95% 0.005 240)',
    },
  },
  {
    id: 'bloom-mist',
    name: 'Bloom Mist',
    nameZh: '青岚',
    description: '莫兰迪雾蓝',
    isDark: false,
    preview: {
      editorBg: 'oklch(96% 0.01 240)',
      editorText: 'oklch(25% 0.02 240)',
      sidebarBg: 'oklch(94% 0.015 240)',
      accent: 'oklch(50% 0.08 240)',
      codeBg: 'oklch(94% 0.015 240)',
    },
  },
  {
    id: 'bloom-ripple',
    name: 'Bloom Ripple',
    nameZh: '青绿',
    description: '莫兰迪青绿',
    isDark: false,
    preview: {
      editorBg: 'oklch(96% 0.01 195)',
      editorText: 'oklch(25% 0.02 195)',
      sidebarBg: 'oklch(94% 0.015 195)',
      accent: 'oklch(62% 0.12 195)',
      codeBg: 'oklch(94% 0.015 195)',
    },
  },
  {
    id: 'bloom-stone',
    name: 'Bloom Stone',
    nameZh: '石褐',
    description: '莫兰迪石褐',
    isDark: false,
    preview: {
      editorBg: 'oklch(96% 0.01 60)',
      editorText: 'oklch(25% 0.02 40)',
      sidebarBg: 'oklch(94% 0.015 60)',
      accent: 'oklch(50% 0.06 40)',
      codeBg: 'oklch(94% 0.015 60)',
    },
  },
  {
    id: 'bloom-verdant',
    name: 'Bloom Verdant',
    nameZh: '翠微',
    description: '莫兰迪翠绿',
    isDark: false,
    preview: {
      editorBg: 'oklch(96% 0.01 160)',
      editorText: 'oklch(25% 0.02 160)',
      sidebarBg: 'oklch(94% 0.015 160)',
      accent: 'oklch(50% 0.07 160)',
      codeBg: 'oklch(94% 0.015 160)',
    },
  },

  // Bloom 系列 - 深色
  {
    id: 'bloom-petal-dark',
    name: 'Bloom Petal Dark',
    nameZh: '胭脂',
    description: '莫兰迪玫瑰粉（深色）',
    isDark: true,
    preview: {
      editorBg: 'oklch(28% 0.02 350)',
      editorText: 'oklch(98% 0.01 350)',
      sidebarBg: 'oklch(25% 0.02 350)',
      accent: 'oklch(75% 0.18 350)',
      codeBg: 'oklch(24% 0.02 350)',
    },
  },
  {
    id: 'bloom-spring-dark',
    name: 'Bloom Spring Dark',
    nameZh: '丁香',
    description: '莫兰迪薰衣草紫（深色）',
    isDark: true,
    preview: {
      editorBg: 'oklch(28% 0.02 295)',
      editorText: 'oklch(98% 0.01 295)',
      sidebarBg: 'oklch(25% 0.02 295)',
      accent: 'oklch(75% 0.16 295)',
      codeBg: 'oklch(24% 0.02 295)',
    },
  },
  {
    id: 'bloom-amber-dark',
    name: 'Bloom Amber Dark',
    nameZh: '豆青',
    description: '莫兰迪琥珀黄（深色）',
    isDark: true,
    preview: {
      editorBg: 'oklch(28% 0.02 45)',
      editorText: 'oklch(98% 0.01 45)',
      sidebarBg: 'oklch(25% 0.02 45)',
      accent: 'oklch(75% 0.14 65)',
      codeBg: 'oklch(24% 0.02 45)',
    },
  },
  {
    id: 'bloom-ink-dark',
    name: 'Bloom Ink Dark',
    nameZh: '玄漆',
    description: '莫兰迪朱砂墨（深色）',
    isDark: true,
    preview: {
      editorBg: 'oklch(22% 0.01 240)',
      editorText: 'oklch(95% 0.01 240)',
      sidebarBg: 'oklch(20% 0.01 240)',
      accent: 'oklch(72% 0.14 30)',
      codeBg: 'oklch(18% 0.01 240)',
    },
  },
  {
    id: 'bloom-mist-dark',
    name: 'Bloom Mist Dark',
    nameZh: '青岚',
    description: '莫兰迪雾蓝（深色）',
    isDark: true,
    preview: {
      editorBg: 'oklch(28% 0.02 240)',
      editorText: 'oklch(98% 0.01 240)',
      sidebarBg: 'oklch(25% 0.02 240)',
      accent: 'oklch(70% 0.1 240)',
      codeBg: 'oklch(24% 0.02 240)',
    },
  },
  {
    id: 'bloom-ripple-dark',
    name: 'Bloom Ripple Dark',
    nameZh: '青绿',
    description: '莫兰迪青绿（深色）',
    isDark: true,
    preview: {
      editorBg: 'oklch(28% 0.02 195)',
      editorText: 'oklch(98% 0.01 195)',
      sidebarBg: 'oklch(25% 0.02 195)',
      accent: 'oklch(75% 0.12 195)',
      codeBg: 'oklch(24% 0.02 195)',
    },
  },
  {
    id: 'bloom-stone-dark',
    name: 'Bloom Stone Dark',
    nameZh: '暮山',
    description: '莫兰迪石褐（深色）',
    isDark: true,
    preview: {
      editorBg: 'oklch(28% 0.02 40)',
      editorText: 'oklch(98% 0.01 40)',
      sidebarBg: 'oklch(25% 0.02 40)',
      accent: 'oklch(70% 0.06 40)',
      codeBg: 'oklch(24% 0.02 40)',
    },
  },
  {
    id: 'bloom-verdant-dark',
    name: 'Bloom Verdant Dark',
    nameZh: '翠微',
    description: '莫兰迪翠绿（深色）',
    isDark: true,
    preview: {
      editorBg: 'oklch(28% 0.02 160)',
      editorText: 'oklch(98% 0.01 160)',
      sidebarBg: 'oklch(25% 0.02 160)',
      accent: 'oklch(70% 0.08 160)',
      codeBg: 'oklch(24% 0.02 160)',
    },
  },

  // 系统主题
  {
    id: 'system',
    name: 'System',
    nameZh: '跟随系统',
    description: '跟随系统设置',
    isDark: false,
    preview: {
      editorBg: '#ffffff',
      editorText: '#1e293b',
      sidebarBg: '#f8fafc',
      accent: '#2563eb',
      codeBg: '#f6f8fa',
    },
  },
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
    /** 是否显示悬浮大纲（内容右侧的章节指示条/大纲卡片），默认开启 */
    showFloatingOutline: boolean;
    codeBlock: {
      showLineNumbers: boolean;
      /** 代码块字体大小（px），独立于正文字号 */
      fontSize: number;
      /** 代码块行高（倍数），独立于正文行高 */
      lineHeight: number;
      /** 外观样式：classic=经典工具栏，minimal=极简悬浮操作条 */
      style: 'classic' | 'minimal';
      /** 语法高亮主题，独立于编辑器主题；'auto' 跟随编辑器主题 */
      highlightTheme: CodeBlockHighlightTheme;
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
  /** 版本历史配置 */
  history: HistoryConfig;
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
