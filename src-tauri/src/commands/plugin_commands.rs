// 主题插件市场相关 Tauri 命令
//
// @changelog
// | 版本   | 变更说明                                           | 关联                                        |
// | v1.0.0 | 初始实现：市场索引/安装/卸载/已安装列表命令         | REQ: 主题插件市场实现方案 TECH: Tauri 命令  |
// /@changelog
//
// @author hhhuilli

use crate::models::plugin::{InstalledTheme, PluginIndex, PluginManifest};
use crate::services::plugin_service;

#[tauri::command]
pub async fn fetch_plugin_index() -> Result<PluginIndex, String> {
    plugin_service::fetch_index().await
}

#[tauri::command]
pub async fn install_plugin(manifest: PluginManifest) -> Result<(), String> {
    plugin_service::install_theme(manifest).await
}

#[tauri::command]
pub async fn uninstall_plugin(id: String) -> Result<(), String> {
    plugin_service::uninstall_theme(id).await
}

#[tauri::command]
pub async fn list_installed_plugins() -> Result<Vec<InstalledTheme>, String> {
    plugin_service::list_installed().await
}
