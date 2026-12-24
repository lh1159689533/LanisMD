/**
 * 主题插件市场相关类型：与 Rust `models/plugin.rs` 对齐
 *
 * @changelog
 * | 版本   | 变更说明                                     | 关联                                        |
 * | v1.0.0 | 初始实现：市场索引、manifest、已安装主题类型  | REQ: 主题插件市场实现方案 TECH: 前端类型     |
 * /@changelog
 *
 * @author hhhuilli
 */

/** 主题预览色（市场卡片展示用） */
export interface ThemePreview {
  background: string;
  foreground: string;
  accent: string;
}

/** 插件 manifest：本阶段仅支持 type = "theme" */
export interface PluginManifest {
  id: string;
  name: string;
  /** 中文名（仓库 index.json 提供；缺省时回退到 name） */
  nameZh?: string;
  version: string;
  type: string;
  description?: string;
  author?: string;
  license?: string;
  homepage?: string;
  minAppVersion?: string;
  sha256?: string;
  /** 是否为深色主题（用于按浅色/深色分组展示） */
  isDark?: boolean;
  preview?: ThemePreview;
  /** 最小预览 CSS token：主题作者显式声明的 --lanismd-* 变量，用于未安装主题预览内容区 */
  previewTokens?: Record<string, string>;
}

/** 市场索引 */
export interface PluginIndex {
  version: number;
  plugins: PluginManifest[];
}

/** 已安装主题的本地记录 */
export interface InstalledTheme {
  id: string;
  version: string;
  installedAt: string;
  /** 显示名称（英文） */
  name?: string;
  /** 中文名 */
  nameZh?: string;
  /** 是否为深色主题（缺省时按 id 后缀 dark 推断） */
  isDark?: boolean;
  /** 主题预览色（来自 manifest.preview） */
  preview?: ThemePreview;
}
