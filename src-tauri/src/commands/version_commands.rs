// 版本历史相关 Tauri 命令
//
// @changelog
// | 版本   | 变更说明                                 | 关联                                      |
// | v1.0.0 | 初始实现：版本列表/读取/快照/恢复/清理命令 | REQ: 版本历史产品需求方案 TECH: Tauri 命令 |
// /@changelog
//
// @author hhhuilli

use serde::Deserialize;

use crate::error::{AppError, AppResult};
use crate::services::version_service::{
    self, HistoryConfig, VersionMeta, VersionRestoreResult, VersionStats,
};

fn map_err(err: String) -> AppError {
    AppError::History(err)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotContentParams {
    pub path: String,
    pub content: String,
    pub source: Option<String>,
}

#[tauri::command]
pub async fn version_list(path: String) -> AppResult<Vec<VersionMeta>> {
    version_service::list_versions(&path).map_err(map_err)
}

#[tauri::command]
pub async fn version_read(path: String, version_id: String) -> AppResult<String> {
    version_service::read_version(&path, &version_id).map_err(map_err)
}

#[tauri::command]
pub async fn version_snapshot_content(
    params: SnapshotContentParams,
) -> AppResult<Option<VersionMeta>> {
    let source = params
        .source
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "external".to_string());
    version_service::snapshot_content(&params.path, &params.content, &source).map_err(map_err)
}

#[tauri::command]
pub async fn version_restore(
    path: String,
    version_id: String,
) -> AppResult<VersionRestoreResult> {
    version_service::restore_version(&path, &version_id).map_err(map_err)
}

#[tauri::command]
pub async fn version_delete(path: String, version_id: String) -> AppResult<()> {
    version_service::delete_version(&path, &version_id).map_err(map_err)
}

#[tauri::command]
pub async fn version_set_pinned(
    path: String,
    version_id: String,
    pinned: bool,
) -> AppResult<()> {
    version_service::set_pinned(&path, &version_id, pinned).map_err(map_err)
}

#[tauri::command]
pub async fn version_clear_all() -> AppResult<()> {
    version_service::clear_all().map_err(map_err)
}

#[tauri::command]
pub async fn version_cleanup() -> AppResult<VersionStats> {
    version_service::cleanup().map_err(map_err)
}

#[tauri::command]
pub async fn version_stats() -> AppResult<VersionStats> {
    version_service::stats().map_err(map_err)
}

#[tauri::command]
pub async fn version_sync_config(config: HistoryConfig) -> AppResult<VersionStats> {
    version_service::sync_config(config).map_err(map_err)
}
