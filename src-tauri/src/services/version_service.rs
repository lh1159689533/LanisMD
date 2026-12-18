// 本地版本历史服务：单文件粒度的编辑快照、去重、节流、读取、恢复、固定、删除与清理
//
// 存储位于 `<app_state::data_dir()>/history/`，文件以规范化绝对路径的 SHA-256 前 32 位作为键；
// 每次写盘前捕获旧内容，恢复前强制留档当前内容，所有版本操作在进程内互斥执行。
//
// @changelog
// | 版本   | 变更说明                                 | 关联                                      |
// | v1.0.0 | 初始实现：快照捕获、恢复、固定、清理与迁移 | REQ: 版本历史产品需求方案 TECH: 应用数据目录 |
// /@changelog
//
// @author hhhuilli

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tempfile::NamedTempFile;

use crate::models::FileMetadata;
use crate::services::app_state;
use crate::services::encoding_service::EncodingService;
use crate::services::fs_service::FileSystemService;

/// 单版本内容大小上限（2 MB），超过则不自动快照
const MAX_SNAPSHOT_BYTES: u64 = 2 * 1024 * 1024;
const HISTORY_DIR: &str = "history";
const FILES_DIR: &str = "files";
const META_FILE: &str = "meta.json";
const CONFIG_FILE: &str = "config.json";
const SCHEMA_VERSION: u32 = 1;

/// 版本来源标记（恢复前留档在服务内直接使用，其余由调用方传入）
pub const SOURCE_BEFORE_RESTORE: &str = "beforeRestore";

/// 写盘前预读的待提交快照：主文件成功写入后再落盘版本记录，避免写入失败产生快照
pub struct PendingSnapshot {
    path: String,
    old_content: String,
    new_content: String,
    source: String,
    force: bool,
}

/// 全局互斥锁：串行化所有历史目录的读写，避免自动保存与恢复并发冲突
static HISTORY_LOCK: Lazy<Mutex<()>> = Lazy::new(|| Mutex::new(()));

fn lock_history() -> MutexGuard<'static, ()> {
    HISTORY_LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

fn default_enabled() -> bool {
    true
}
fn default_interval_minutes() -> u32 {
    5
}
fn default_retention_days() -> u32 {
    30
}
fn default_max_versions() -> u32 {
    50
}
fn default_max_total_bytes() -> u64 {
    100 * 1024 * 1024
}

/// 后端捕获策略配置（前端 AppConfig.history 同步而来）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryConfig {
    #[serde(default = "default_enabled")]
    pub enabled: bool,
    #[serde(default = "default_interval_minutes")]
    pub min_interval_minutes: u32,
    #[serde(default = "default_retention_days")]
    pub retention_days: u32,
    #[serde(default = "default_max_versions")]
    pub max_versions_per_file: u32,
    #[serde(default = "default_max_total_bytes")]
    pub max_total_bytes: u64,
}

impl Default for HistoryConfig {
    fn default() -> Self {
        Self {
            enabled: default_enabled(),
            min_interval_minutes: default_interval_minutes(),
            retention_days: default_retention_days(),
            max_versions_per_file: default_max_versions(),
            max_total_bytes: default_max_total_bytes(),
        }
    }
}

impl HistoryConfig {
    fn sanitized(mut self) -> Self {
        if self.min_interval_minutes == 0 {
            self.min_interval_minutes = default_interval_minutes();
        }
        if self.retention_days == 0 {
            self.retention_days = default_retention_days();
        }
        if self.max_versions_per_file == 0 {
            self.max_versions_per_file = default_max_versions();
        }
        if self.max_total_bytes == 0 {
            self.max_total_bytes = default_max_total_bytes();
        }
        self
    }
}

/// 单个版本元数据
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionMeta {
    pub id: String,
    pub created_at: i64,
    pub source: String,
    pub size_bytes: u64,
    pub hash: String,
    #[serde(default)]
    pub pinned: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FileHistoryMeta {
    #[serde(default = "schema_version")]
    schema_version: u32,
    #[serde(default)]
    path: String,
    #[serde(default)]
    versions: Vec<VersionMeta>,
}

fn schema_version() -> u32 {
    SCHEMA_VERSION
}

impl FileHistoryMeta {
    fn new(path: &str) -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            path: normalize_path(path),
            versions: Vec::new(),
        }
    }
}

/// 全局存储统计
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionStats {
    pub total_bytes: u64,
    pub total_versions: usize,
    pub pinned_versions: usize,
}

/// 恢复结果
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionRestoreResult {
    pub content: String,
    pub encoding: String,
    pub metadata: FileMetadata,
    pub snapshot: Option<VersionMeta>,
}

fn history_root() -> Result<PathBuf, String> {
    Ok(app_state::data_dir()?.join(HISTORY_DIR))
}

fn files_root() -> Result<PathBuf, String> {
    Ok(history_root()?.join(FILES_DIR))
}

/// 规范化绝对路径：统一分隔符、解析 `.` 与 `..`、Windows 盘符统一小写
pub fn normalize_path(input: &str) -> String {
    let replaced = input.replace('\\', "/");
    let is_abs = replaced.starts_with('/');
    let mut parts: Vec<&str> = Vec::new();
    for seg in replaced.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                if let Some(last) = parts.last() {
                    if *last != ".." {
                        parts.pop();
                    } else if !is_abs {
                        parts.push("..");
                    }
                } else if !is_abs {
                    parts.push("..");
                }
            }
            s => parts.push(s),
        }
    }
    let mut out = if is_abs {
        format!("/{}", parts.join("/"))
    } else {
        parts.join("/")
    };
    // Windows 盘符统一大小写（如 C: -> c:）
    let bytes = out.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
        let lower = (bytes[0] as char).to_ascii_lowercase();
        out.replace_range(0..1, &lower.to_string());
    }
    out
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

fn file_key_from_normalized(normalized: &str) -> String {
    let hex = sha256_hex(normalized.as_bytes());
    hex[..32].to_string()
}

fn file_key(path: &str) -> String {
    file_key_from_normalized(&normalize_path(path))
}

fn meta_dir(key: &str) -> Result<PathBuf, String> {
    Ok(files_root()?.join(key))
}

fn meta_path(key: &str) -> Result<PathBuf, String> {
    Ok(meta_dir(key)?.join(META_FILE))
}

fn content_path(key: &str, version_id: &str) -> Result<PathBuf, String> {
    Ok(meta_dir(key)?.join(format!("{version_id}.md")))
}

fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or_else(|| "无效的历史文件路径".to_string())?;
    fs::create_dir_all(dir).map_err(|e| format!("创建历史目录失败: {e}"))?;
    let mut tmp = NamedTempFile::new_in(dir).map_err(|e| format!("创建临时文件失败: {e}"))?;
    tmp.write_all(bytes).map_err(|e| format!("写入历史文件失败: {e}"))?;
    tmp.flush().map_err(|e| format!("刷新历史文件失败: {e}"))?;
    tmp.persist(path)
        .map_err(|e| format!("持久化历史文件失败: {e}"))?;
    Ok(())
}

fn config_path() -> Result<PathBuf, String> {
    Ok(history_root()?.join(CONFIG_FILE))
}

fn load_config() -> HistoryConfig {
    let Ok(path) = config_path() else {
        return HistoryConfig::default();
    };
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<HistoryConfig>(&s).ok())
        .unwrap_or_default()
        .sanitized()
}

fn save_config_inner(config: &HistoryConfig) -> Result<(), String> {
    let json = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    atomic_write(&config_path()?, json.as_bytes())
}

fn load_meta(key: &str) -> Option<FileHistoryMeta> {
    let content = fs::read_to_string(meta_path(key).ok()?).ok()?;
    serde_json::from_str::<FileHistoryMeta>(&content).ok()
}

fn save_meta(key: &str, meta: &FileHistoryMeta) -> Result<(), String> {
    if meta.versions.is_empty() {
        let dir = meta_dir(key)?;
        if dir.exists() {
            let _ = fs::remove_dir_all(&dir);
        }
        return Ok(());
    }
    let json = serde_json::to_string_pretty(meta).map_err(|e| e.to_string())?;
    atomic_write(&meta_path(key)?, json.as_bytes())
}

/// 把磁盘字节解码为文本；非文本或解码失败返回 None
fn decode_text(bytes: &[u8]) -> Option<String> {
    if bytes.len() as u64 > MAX_SNAPSHOT_BYTES {
        return None;
    }
    // 含 NUL 字节视为二进制内容
    if bytes.contains(&0) {
        return None;
    }
    if let Ok(s) = String::from_utf8(bytes.to_vec()) {
        return Some(s);
    }
    EncodingService::decode_with(bytes, "gbk")
        .ok()
        .map(|(s, _)| s)
        .or_else(|| {
            EncodingService::detect_and_decode(bytes)
                .ok()
                .map(|(s, _)| s)
        })
}

fn detect_encoding_name(bytes: &[u8]) -> String {
    if String::from_utf8(bytes.to_vec()).is_ok() {
        return "utf-8".to_string();
    }
    if EncodingService::decode_with(bytes, "gbk").is_ok() {
        return "gbk".to_string();
    }
    EncodingService::detect_and_decode(bytes)
        .map(|(_, enc)| enc)
        .unwrap_or_else(|_| "utf-8".to_string())
}

fn new_version_id(now: i64) -> String {
    let uuid = uuid::Uuid::new_v4().simple().to_string();
    format!("{now}-{}", &uuid[..8])
}

/// 清理单个文件超出条数的旧版本（固定版本不参与）
fn trim_versions(key: &str, versions: &mut Vec<VersionMeta>, max_versions: u32) {
    if max_versions == 0 {
        return;
    }
    while versions.len() as u32 > max_versions {
        let Some(pos) = versions.iter().rposition(|v| !v.pinned) else {
            break;
        };
        let removed = versions.remove(pos);
        if let Ok(path) = content_path(key, &removed.id) {
            let _ = fs::remove_file(path);
        }
    }
}

/// 记录一个快照（需在持有锁的情况下调用）
#[allow(clippy::too_many_arguments)]
fn record_snapshot(
    key: &str,
    path: &str,
    meta: &mut FileHistoryMeta,
    old_content: &str,
    new_content: Option<&str>,
    source: &str,
    now: i64,
    config: &HistoryConfig,
) -> Result<Option<VersionMeta>, String> {
    if !config.enabled {
        return Ok(None);
    }
    if let Some(new) = new_content {
        if new == old_content {
            return Ok(None);
        }
    }
    let bytes = old_content.as_bytes();
    if bytes.len() as u64 > MAX_SNAPSHOT_BYTES {
        return Ok(None);
    }
    let hash = sha256_hex(bytes);
    if meta.versions.iter().any(|v| v.hash == hash) {
        return Ok(None);
    }

    let version = VersionMeta {
        id: new_version_id(now),
        created_at: now,
        source: source.to_string(),
        size_bytes: bytes.len() as u64,
        hash,
        pinned: false,
    };

    let dir = meta_dir(key)?;
    fs::create_dir_all(&dir).map_err(|e| format!("创建历史版本目录失败: {e}"))?;
    atomic_write(&content_path(key, &version.id)?, bytes)?;

    meta.path = normalize_path(path);
    meta.schema_version = SCHEMA_VERSION;
    meta.versions.insert(0, version.clone());
    trim_versions(key, &mut meta.versions, config.max_versions_per_file);
    save_meta(key, meta)?;
    Ok(Some(version))
}

fn throttle_hit(meta: &FileHistoryMeta, now: i64, config: &HistoryConfig) -> bool {
    let Some(latest) = meta.versions.iter().max_by_key(|v| v.created_at) else {
        return false;
    };
    let interval_ms = (config.min_interval_minutes as i64) * 60_000;
    interval_ms > 0 && now - latest.created_at < interval_ms
}

/// 写盘前预读旧磁盘内容（此时还未写入历史），由主文件写入成功后调用 `commit_capture` 落盘
pub fn prepare_capture(
    path: &str,
    new_content: &str,
    source: &str,
    force: bool,
) -> Result<Option<PendingSnapshot>, String> {
    let _guard = lock_history();
    let config = load_config();
    if !config.enabled {
        return Ok(None);
    }
    let key = file_key(path);
    let meta = load_meta(&key).unwrap_or_else(|| FileHistoryMeta::new(path));
    let now = chrono::Utc::now().timestamp_millis();
    if !force && throttle_hit(&meta, now, &config) {
        return Ok(None);
    }

    let disk = Path::new(path);
    let Ok(file_meta) = fs::metadata(disk) else {
        // 文件尚不存在（新建文件），无旧内容可捕获
        return Ok(None);
    };
    if !file_meta.is_file() || file_meta.len() > MAX_SNAPSHOT_BYTES {
        return Ok(None);
    }
    let bytes = match fs::read(disk) {
        Ok(b) => b,
        Err(_) => return Ok(None),
    };
    let Some(old_content) = decode_text(&bytes) else {
        return Ok(None);
    };
    if old_content == new_content {
        return Ok(None);
    }
    let hash = sha256_hex(old_content.as_bytes());
    if meta.versions.iter().any(|v| v.hash == hash) {
        return Ok(None);
    }
    Ok(Some(PendingSnapshot {
        path: path.to_string(),
        old_content,
        new_content: new_content.to_string(),
        source: source.to_string(),
        force,
    }))
}

/// 主文件写入成功后提交预读的快照；快照失败不影响主文件保存结果
pub fn commit_capture(pending: PendingSnapshot) -> Result<Option<VersionMeta>, String> {
    let _guard = lock_history();
    let config = load_config();
    if !config.enabled {
        return Ok(None);
    }
    let key = file_key(&pending.path);
    let mut meta = load_meta(&key).unwrap_or_else(|| FileHistoryMeta::new(&pending.path));
    let now = chrono::Utc::now().timestamp_millis();
    if !pending.force && throttle_hit(&meta, now, &config) {
        return Ok(None);
    }
    record_snapshot(
        &key,
        &pending.path,
        &mut meta,
        &pending.old_content,
        Some(&pending.new_content),
        &pending.source,
        now,
        &config,
    )
}

/// 由前端主动提交旧内容快照（外部变更重载前等场景），强制绕过节流
pub fn snapshot_content(
    path: &str,
    content: &str,
    source: &str,
) -> Result<Option<VersionMeta>, String> {
    let _guard = lock_history();
    let config = load_config();
    if !config.enabled {
        return Ok(None);
    }
    if content.as_bytes().len() as u64 > MAX_SNAPSHOT_BYTES || content.as_bytes().contains(&0) {
        return Ok(None);
    }
    let key = file_key(path);
    let mut meta = load_meta(&key).unwrap_or_else(|| FileHistoryMeta::new(path));
    let now = chrono::Utc::now().timestamp_millis();
    record_snapshot(&key, path, &mut meta, content, None, source, now, &config)
}

/// 读取某文件的版本元数据列表（按时间倒序）
pub fn list_versions(path: &str) -> Result<Vec<VersionMeta>, String> {
    let _guard = lock_history();
    let key = file_key(path);
    let Some(meta) = load_meta(&key) else {
        return Ok(Vec::new());
    };
    let mut versions = meta.versions;
    versions.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(versions)
}

fn validate_version_id(version_id: &str) -> Result<(), String> {
    if version_id.is_empty()
        || version_id.contains('/')
        || version_id.contains('\\')
        || version_id.contains("..")
    {
        return Err("无效的版本 ID".to_string());
    }
    Ok(())
}

/// 读取指定版本内容
pub fn read_version(path: &str, version_id: &str) -> Result<String, String> {
    validate_version_id(version_id)?;
    let _guard = lock_history();
    let key = file_key(path);
    let meta = load_meta(&key).ok_or_else(|| "版本记录不存在".to_string())?;
    if !meta.versions.iter().any(|v| v.id == version_id) {
        return Err("版本不存在或已被清理".to_string());
    }
    let content = fs::read_to_string(content_path(&key, version_id)?)
        .map_err(|e| format!("读取版本内容失败: {e}"))?;
    Ok(content)
}

/// 恢复到指定版本：先强制留档当前内容，再用目标版本内容按原编码原子写回
pub fn restore_version(path: &str, version_id: &str) -> Result<VersionRestoreResult, String> {
    validate_version_id(version_id)?;
    let _guard = lock_history();
    let key = file_key(path);
    let mut meta = load_meta(&key).ok_or_else(|| "版本记录不存在".to_string())?;
    if !meta.versions.iter().any(|v| v.id == version_id) {
        return Err("版本不存在或已被清理".to_string());
    }
    let target_content = fs::read_to_string(content_path(&key, version_id)?)
        .map_err(|e| format!("读取版本内容失败: {e}"))?;

    let config = load_config();
    let now = chrono::Utc::now().timestamp_millis();

    // 恢复前留档当前磁盘内容
    let old_bytes = fs::read(path).ok();
    let mut snapshot = None;
    if let Some(bytes) = old_bytes.as_ref() {
        if let Some(old_text) = decode_text(bytes) {
            snapshot = record_snapshot(
                &key,
                path,
                &mut meta,
                &old_text,
                None,
                SOURCE_BEFORE_RESTORE,
                now,
                &config,
            )?;
        }
    }

    // 按当前文件编码写回（编码失败时回退 UTF-8）
    let mut encoding = old_bytes
        .as_deref()
        .map(detect_encoding_name)
        .unwrap_or_else(|| "utf-8".to_string());
    let out_bytes = match EncodingService::encode(&target_content, &encoding) {
        Ok(bytes) => bytes,
        Err(_) => {
            encoding = "utf-8".to_string();
            target_content.as_bytes().to_vec()
        }
    };

    let target = Path::new(path);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目标目录失败: {e}"))?;
    }
    // 直接原子写盘，避免触发自动捕获产生重复条目
    let dir = target.parent().unwrap_or_else(|| Path::new("."));
    let mut tmp = NamedTempFile::new_in(dir).map_err(|e| format!("创建临时文件失败: {e}"))?;
    tmp.write_all(&out_bytes)
        .map_err(|e| format!("写入目标文件失败: {e}"))?;
    tmp.flush().map_err(|e| format!("刷新目标文件失败: {e}"))?;
    tmp.persist(target)
        .map_err(|e| format!("替换目标文件失败: {e}"))?;

    let metadata = FileSystemService::read_file_meta(path).map_err(|e| e.to_string())?;

    Ok(VersionRestoreResult {
        content: target_content,
        encoding,
        metadata,
        snapshot,
    })
}

/// 设置/取消固定
pub fn set_pinned(path: &str, version_id: &str, pinned: bool) -> Result<(), String> {
    validate_version_id(version_id)?;
    let _guard = lock_history();
    let key = file_key(path);
    let mut meta = load_meta(&key).ok_or_else(|| "版本记录不存在".to_string())?;
    let Some(version) = meta.versions.iter_mut().find(|v| v.id == version_id) else {
        return Err("版本不存在或已被清理".to_string());
    };
    version.pinned = pinned;
    save_meta(&key, &meta)
}

/// 删除单个版本及内容文件
pub fn delete_version(path: &str, version_id: &str) -> Result<(), String> {
    validate_version_id(version_id)?;
    let _guard = lock_history();
    let key = file_key(path);
    let mut meta = load_meta(&key).ok_or_else(|| "版本记录不存在".to_string())?;
    let Some(pos) = meta.versions.iter().position(|v| v.id == version_id) else {
        return Err("版本不存在或已被清理".to_string());
    };
    meta.versions.remove(pos);
    if let Ok(path) = content_path(&key, version_id) {
        let _ = fs::remove_file(path);
    }
    save_meta(&key, &meta)
}

fn list_meta_keys() -> Vec<String> {
    let Ok(root) = files_root() else {
        return Vec::new();
    };
    let Ok(entries) = fs::read_dir(root) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter(|e| e.path().is_dir())
        .filter_map(|e| e.file_name().to_str().map(|s| s.to_string()))
        .collect()
}

fn compute_stats_locked() -> VersionStats {
    let mut total_bytes = 0u64;
    let mut total_versions = 0usize;
    let mut pinned_versions = 0usize;
    for key in list_meta_keys() {
        let Some(meta) = load_meta(&key) else {
            continue;
        };
        total_versions += meta.versions.len();
        for v in meta.versions {
            total_bytes = total_bytes.saturating_add(v.size_bytes);
            if v.pinned {
                pinned_versions += 1;
            }
        }
    }
    VersionStats {
        total_bytes,
        total_versions,
        pinned_versions,
    }
}

/// 执行保留天数、单文件条数与全局容量清理（需持有锁）
fn cleanup_locked() -> Result<VersionStats, String> {
    let config = load_config();
    let now = chrono::Utc::now().timestamp_millis();
    let retention_ms = (config.retention_days as i64) * 86_400_000;

    let mut metas: Vec<(String, FileHistoryMeta)> = Vec::new();
    for key in list_meta_keys() {
        let Some(mut meta) = load_meta(&key) else {
            continue;
        };
        meta.versions.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        let before = meta.versions.len();
        meta.versions.retain(|v| {
            let expired = now - v.created_at > retention_ms;
            if !v.pinned && expired {
                if let Ok(path) = content_path(&key, &v.id) {
                    let _ = fs::remove_file(path);
                }
                false
            } else {
                true
            }
        });
        trim_versions(&key, &mut meta.versions, config.max_versions_per_file);
        if meta.versions.len() != before {
            save_meta(&key, &meta)?;
        }
        if !meta.versions.is_empty() {
            metas.push((key, meta));
        }
    }

    // 全局容量上限：跨文件清理最旧的未固定版本
    let mut total: u64 = metas
        .iter()
        .flat_map(|(_, m)| m.versions.iter().map(|v| v.size_bytes))
        .sum();
    if total > config.max_total_bytes {
        let mut candidates: Vec<(String, String, i64, u64)> = Vec::new();
        for (key, meta) in &metas {
            for v in &meta.versions {
                if !v.pinned {
                    candidates.push((key.clone(), v.id.clone(), v.created_at, v.size_bytes));
                }
            }
        }
        candidates.sort_by_key(|c| c.2);
        for (key, version_id, _, size) in candidates {
            if total <= config.max_total_bytes {
                break;
            }
            let Some((_, meta)) = metas.iter_mut().find(|(k, _)| *k == key) else {
                continue;
            };
            let Some(pos) = meta.versions.iter().position(|v| v.id == version_id) else {
                continue;
            };
            meta.versions.remove(pos);
            if let Ok(path) = content_path(&key, &version_id) {
                let _ = fs::remove_file(path);
            }
            total = total.saturating_sub(size);
        }
        for (key, meta) in &metas {
            save_meta(key, meta)?;
        }
    }

    Ok(compute_stats_locked())
}

/// 手动/定时清理
pub fn cleanup() -> Result<VersionStats, String> {
    let _guard = lock_history();
    cleanup_locked()
}

/// 同步捕获策略配置并立即执行一次清理
pub fn sync_config(config: HistoryConfig) -> Result<VersionStats, String> {
    let _guard = lock_history();
    let config = config.sanitized();
    save_config_inner(&config)?;
    cleanup_locked()
}

/// 清空全部历史
pub fn clear_all() -> Result<(), String> {
    let _guard = lock_history();
    let root = files_root()?;
    if root.exists() {
        fs::remove_dir_all(&root).map_err(|e| format!("清空版本历史失败: {e}"))?;
    }
    Ok(())
}

/// 统计当前占用的版本数与字节数
pub fn stats() -> Result<VersionStats, String> {
    let _guard = lock_history();
    Ok(compute_stats_locked())
}

/// 文件重命名/移动时迁移历史目录与路径元数据（支持目录前缀）
pub fn migrate_path(old_path: &str, new_path: &str) {
    let _guard = lock_history();
    let old_norm = normalize_path(old_path);
    let new_norm = normalize_path(new_path);
    if old_norm == new_norm {
        return;
    }
    let prefix = format!("{old_norm}/");
    let Ok(meta_root) = files_root() else {
        return;
    };
    if let Err(err) = fs::create_dir_all(&meta_root) {
        eprintln!("[version_history] 创建历史根目录失败: {err}");
        return;
    }
    for key in list_meta_keys() {
        let Some(mut meta) = load_meta(&key) else {
            continue;
        };
        let current = normalize_path(&meta.path);
        let suffix = if current == old_norm {
            String::new()
        } else if current.starts_with(&prefix) {
            current[old_norm.len()..].to_string()
        } else {
            continue;
        };
        let target_path = format!("{new_norm}{suffix}");
        let target_key = file_key_from_normalized(&target_path);
        meta.path = target_path;
        if target_key == key {
            let _ = save_meta(&key, &meta);
            continue;
        }
        match migrate_dir(&key, &target_key, &meta) {
            Ok(()) => {}
            Err(err) => eprintln!("[version_history] 迁移历史目录失败: {err}"),
        }
    }
}

fn migrate_dir(old_key: &str, new_key: &str, meta: &FileHistoryMeta) -> Result<(), String> {
    let old_dir = meta_dir(old_key)?;
    let new_dir = meta_dir(new_key)?;
    if let Some(mut dest) = load_meta(new_key) {
        // 目标键已存在历史（极少见）：合并版本列表后删除旧目录
        for version in &meta.versions {
            if dest.versions.iter().any(|v| v.id == version.id || v.hash == version.hash) {
                continue;
            }
            let src = content_path(old_key, &version.id)?;
            let dst = content_path(new_key, &version.id)?;
            if src.exists() {
                let _ = fs::create_dir_all(&new_dir);
                let _ = fs::rename(&src, &dst).or_else(|_| fs::copy(&src, &dst).map(|_| ()));
            }
            dest.versions.push(version.clone());
        }
        dest.path = meta.path.clone();
        dest.versions.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        save_meta(new_key, &dest)?;
        let _ = fs::remove_dir_all(&old_dir);
        return Ok(());
    }
    if let Some(parent) = new_dir.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::rename(&old_dir, &new_dir).map_err(|e| format!("重命名历史目录失败: {e}"))?;
    save_meta(new_key, meta)
}

/// 删除或移入回收站后同步清理该文件（或目录前缀下所有文件）的历史
pub fn remove_for_path(path: &str) {
    let _guard = lock_history();
    let norm = normalize_path(path);
    let prefix = format!("{norm}/");
    for key in list_meta_keys() {
        let Some(meta) = load_meta(&key) else {
            continue;
        };
        let current = normalize_path(&meta.path);
        if current == norm || current.starts_with(&prefix) {
            if let Ok(dir) = meta_dir(&key) {
                let _ = fs::remove_dir_all(dir);
            }
        }
    }
}
