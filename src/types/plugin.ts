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
  version: string;
  type: string;
  description?: string;
  author?: string;
  license?: string;
  homepage?: string;
  minAppVersion?: string;
  sha256?: string;
  preview?: ThemePreview;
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
}
