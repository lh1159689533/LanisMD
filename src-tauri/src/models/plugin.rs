// 主题插件市场数据模型：市场索引、插件 manifest、已安装主题记录
//
// @changelog
// | 版本   | 变更说明                                     | 关联                                        |
// | v1.0.0 | 初始实现：主题插件 manifest 与市场索引结构     | REQ: 主题插件市场实现方案 TECH: 插件数据模型 |
// /@changelog
//
// @author hhhuilli

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

/// 主题预览色（市场卡片展示用，取自 index.json 的 preview 字段）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemePreview {
    pub background: String,
    pub foreground: String,
    pub accent: String,
}

/// 插件 manifest：本阶段仅支持 type = "theme" 的主题插件
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginManifest {
    pub id: String,
    pub name: String,
    /// 中文名（仓库 index.json 提供；缺省时前端回退到 name）
    #[serde(default)]
    pub name_zh: Option<String>,
    pub version: String,
    #[serde(rename = "type")]
    pub plugin_type: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub author: Option<String>,
    #[serde(default)]
    pub license: Option<String>,
    #[serde(default)]
    pub homepage: Option<String>,
    #[serde(default)]
    pub min_app_version: Option<String>,
    #[serde(default)]
    pub sha256: Option<String>,
    #[serde(default)]
    pub preview: Option<ThemePreview>,
    /// 是否为深色主题（用于外观页/主题菜单按浅色/深色分组展示）
    #[serde(default)]
    pub is_dark: Option<bool>,
    /// 最小预览 CSS token：主题作者在 index.json 中显式声明的 --lanismd-* 变量，
    /// 用于未安装主题时渲染内容区预览。缺省时前端回退到 preview 三色派生值。
    #[serde(default)]
    pub preview_tokens: Option<HashMap<String, String>>,
}

/// 市场索引：index.json 的反序列化结构
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginIndex {
    pub version: u32,
    pub plugins: Vec<PluginManifest>,
}

/// 已安装主题的本地记录（写入 plugins/installed.json）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledTheme {
    pub id: String,
    pub version: String,
    pub installed_at: String,
    /// 显示名称（英文）
    #[serde(default)]
    pub name: Option<String>,
    /// 中文名
    #[serde(default)]
    pub name_zh: Option<String>,
    /// 是否为深色主题（缺省时按名称后缀 dark 推断）
    #[serde(default)]
    pub is_dark: Option<bool>,
    /// 主题预览色（来自 manifest.preview）
    #[serde(default)]
    pub preview: Option<ThemePreview>,
}
