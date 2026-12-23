// 主题插件市场数据模型：市场索引、插件 manifest、已安装主题记录
//
// @changelog
// | 版本   | 变更说明                                     | 关联                                        |
// | v1.0.0 | 初始实现：主题插件 manifest 与市场索引结构     | REQ: 主题插件市场实现方案 TECH: 插件数据模型 |
// /@changelog
//
// @author hhhuilli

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
}
