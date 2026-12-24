// 主题插件市场服务：拉取 Gitee 市场索引、下载并安装主题插件、卸载与列出已安装主题
//
// 市场源固定内置为 gitee.com/xiyang1159689533/lanismd-plugins，不开放自定义源。
// 主题为声明式 CSS（无执行代码），安装落地到 <data_dir>/themes/<id>/，与前端
// theme-loader 的 getUserThemesDir() 约定一致，安装后前端 listUserThemes() 即刻可见。
//
// 限流应对（Gitee 匿名约 60 次/小时）：
// - fetch_index 结果缓存 1 小时，命中即返回，不发请求；
// - 主题下载通过 contents API 递归拉取（每个主题约 3-5 次调用）；
// - Gitee 的 zipball / repository/archive 归档端点对匿名请求返回 401（风控），故弃用；
// - GiteeClient 预留 access_token 字段（从环境变量读取、不落盘），未来遇限流再启用。
//
// @changelog
// | 版本   | 变更说明                                             | 关联                                        |
// | v1.0.0 | 初始实现：市场索引拉取/缓存、zipball 下载、安装/卸载 | REQ: 主题插件市场实现方案 TECH: Gitee API v5 |
// | v1.1.0 | 下载改 contents 递归拉取，规避 zipball 匿名 401 风控 | REQ: 主题下载失败修复 TECH: Gitee Contents API |
// /@changelog
//
// @author hhhuilli

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Instant;

use once_cell::sync::Lazy;
use serde::Deserialize;

use crate::models::plugin::{InstalledTheme, PluginIndex, PluginManifest};
use crate::services::app_state;

/// 市场源（固定内置）
const MARKET_OWNER: &str = "xiyang1159689533";
const MARKET_REPO: &str = "lanismd-plugins";
const GITEE_API_BASE: &str = "https://gitee.com/api/v5";

/// index 缓存时长
const CACHE_TTL: std::time::Duration = std::time::Duration::from_secs(60 * 60);

/// 安装记录文件名
const INSTALLED_FILE: &str = "installed.json";
/// 插件元数据目录（存放安装记录）
const PLUGINS_DIR: &str = "plugins";
/// 主题落地目录
const THEMES_DIR: &str = "themes";

/// index 缓存：命中期内直接返回，避免重复请求
struct CachedIndex {
    index: PluginIndex,
    fetched_at: Instant,
}

static INDEX_CACHE: Lazy<Mutex<Option<CachedIndex>>> = Lazy::new(|| Mutex::new(None));

/// Gitee API 客户端：预留 access_token，从环境变量 LANISMD_GITEE_TOKEN 读取（不落盘）
struct GiteeClient {
    http: reqwest::Client,
    access_token: Option<String>,
}

impl GiteeClient {
    fn new() -> Self {
        let access_token = std::env::var("LANISMD_GITEE_TOKEN")
            .ok()
            .filter(|s| !s.trim().is_empty());
        Self {
            http: reqwest::Client::new(),
            access_token,
        }
    }

    /// 拼接带 token 的查询参数（有 token 时附加）
    fn append_token(&self, url: &str) -> String {
        match &self.access_token {
            Some(token) if url.contains('?') => format!("{url}&access_token={token}"),
            Some(token) => format!("{url}?access_token={token}"),
            None => url.to_string(),
        }
    }

    /// 发送 GET 请求并返回响应体文本，遇到 5xx 临时故障自动重试
    ///
    /// Gitee Contents API 会间歇性返回 502/503，单次失败即中断安装过于脆弱，
    /// 故对 5xx 做有限次重试（退避递增），4xx（如 401/404）不重试、直接报错。
    async fn get_with_retry(&self, url: &str, what: &str) -> Result<String, String> {
        const MAX_ATTEMPTS: u32 = 3;

        let mut last_err = String::new();
        for attempt in 0..MAX_ATTEMPTS {
            let resp = self
                .http
                .get(url)
                .header("User-Agent", "lanismd")
                .send()
                .await
                .map_err(|e| format!("{what}失败: {e}"))?;

            let status = resp.status();
            if status.is_success() {
                return resp
                    .text()
                    .await
                    .map_err(|e| format!("{what}响应读取失败: {e}"));
            }

            // 5xx 视为临时故障，退避后重试；4xx 直接报错
            if !status.is_server_error() {
                return Err(format!("{what}失败: HTTP {status}"));
            }
            last_err = format!("{what}失败: HTTP {status}");
            if attempt + 1 < MAX_ATTEMPTS {
                tokio::time::sleep(std::time::Duration::from_millis(300 * (attempt as u64 + 1)))
                    .await;
            }
        }

        Err(last_err)
    }
}

/// Gitee Contents API 响应：content 字段为 base64 编码
#[derive(Debug, Deserialize)]
struct GiteeContentResponse {
    content: String,
    #[allow(dead_code)]
    encoding: Option<String>,
}

/// Gitee Contents API 目录列表条目：type 区分 file / dir
#[derive(Debug, Deserialize)]
struct GiteeDirEntry {
    #[serde(rename = "type")]
    entry_type: String,
    name: String,
    #[allow(dead_code)]
    path: Option<String>,
}

/// 内置兜底 index（随包携带，网络与缓存都不可用时兜底，保证市场不空白）
fn builtin_default_index() -> PluginIndex {
    PluginIndex {
        version: 1,
        plugins: Vec::new(),
    }
}

/// 应用数据目录
fn data_dir() -> Result<PathBuf, String> {
    app_state::data_dir()
}

/// 主题落地目录：<data_dir>/themes
fn themes_dir() -> Result<PathBuf, String> {
    Ok(data_dir()?.join(THEMES_DIR))
}

/// 插件元数据目录：<data_dir>/plugins
fn plugins_dir() -> Result<PathBuf, String> {
    Ok(data_dir()?.join(PLUGINS_DIR))
}

/// 安装记录路径：<data_dir>/plugins/installed.json
fn installed_path() -> Result<PathBuf, String> {
    Ok(plugins_dir()?.join(INSTALLED_FILE))
}

/// 拉取市场索引（带 1 小时缓存；失败降级到缓存或内置兜底）
pub async fn fetch_index() -> Result<PluginIndex, String> {
    // 命中缓存且未过期：直接返回
    {
        let cache = INDEX_CACHE
            .lock()
            .map_err(|e| format!("缓存锁中毒: {e}"))?;
        if let Some(cached) = cache.as_ref() {
            if cached.fetched_at.elapsed() < CACHE_TTL {
                return Ok(cached.index.clone());
            }
        }
    }

    let client = GiteeClient::new();
    let url = client.append_token(&format!(
        "{GITEE_API_BASE}/repos/{MARKET_OWNER}/{MARKET_REPO}/contents/index.json"
    ));

    let fetch = async {
        let resp = client
            .http
            .get(&url)
            .header("User-Agent", "lanismd")
            .send()
            .await
            .map_err(|e| format!("请求市场索引失败: {e}"))?;

        let status = resp.status();
        if !status.is_success() {
            return Err(format!("市场索引请求失败: HTTP {status}"));
        }

        let content_resp: GiteeContentResponse = resp
            .json()
            .await
            .map_err(|e| format!("解析市场索引响应失败: {e}"))?;

        // content 字段为 base64，解码后为 JSON
        let bytes = base64::Engine::decode(
            &base64::engine::general_purpose::STANDARD,
            content_resp.content.trim(),
        )
        .map_err(|e| format!("市场索引 base64 解码失败: {e}"))?;

        let index: PluginIndex =
            serde_json::from_slice(&bytes).map_err(|e| format!("市场索引反序列化失败: {e}"))?;

        Ok(index)
    };

    match fetch.await {
        Ok(index) => {
            // 更新缓存
            if let Ok(mut cache) = INDEX_CACHE.lock() {
                *cache = Some(CachedIndex {
                    index: index.clone(),
                    fetched_at: Instant::now(),
                });
            }
            Ok(index)
        }
        Err(err) => {
            // 降级：上次缓存（即使已过期）→ 内置兜底
            if let Ok(cache) = INDEX_CACHE.lock() {
                if let Some(cached) = cache.as_ref() {
                    eprintln!("[plugin_service] 拉取市场索引失败，降级到缓存: {err}");
                    return Ok(cached.index.clone());
                }
            }
            eprintln!("[plugin_service] 拉取市场索引失败，使用内置兜底: {err}");
            Ok(builtin_default_index())
        }
    }
}

/// 通过 Contents API 拉取单个文件内容并解码为字节
///
/// Gitee 的 zipball / repository/archive 归档端点对匿名请求返回 401（风控），
/// 但 contents 端点可匿名访问，故改为逐个文件拉取。
async fn fetch_file_content(client: &GiteeClient, path: &str) -> Result<Vec<u8>, String> {
    let url = client.append_token(&format!(
        "{GITEE_API_BASE}/repos/{MARKET_OWNER}/{MARKET_REPO}/contents/{path}"
    ));

    let text = client
        .get_with_retry(&url, &format!("下载主题文件 {path}"))
        .await?;

    let content_resp: GiteeContentResponse =
        serde_json::from_str(&text).map_err(|e| format!("解析主题文件 {path} 响应失败: {e}"))?;

    base64::Engine::decode(
        &base64::engine::general_purpose::STANDARD,
        content_resp.content.trim(),
    )
    .map_err(|e| format!("主题文件 {path} base64 解码失败: {e}"))
}

/// 递归拉取 themes/<id>/ 目录下所有文件到指定本地目录
///
/// 通过 contents API 逐目录列出条目、逐文件拉取，避免 zipball 整包下载的 401 风控。
async fn fetch_theme_tree(
    client: &GiteeClient,
    remote_dir: &str,
    local_dir: &Path,
) -> Result<(), String> {
    let url = client.append_token(&format!(
        "{GITEE_API_BASE}/repos/{MARKET_OWNER}/{MARKET_REPO}/contents/{remote_dir}"
    ));

    let text = client
        .get_with_retry(&url, &format!("读取主题目录 {remote_dir}"))
        .await?;

    // 尝试按目录条目数组解析；若失败（单文件对象），则按文件拉取
    let entries: Result<Vec<GiteeDirEntry>, _> = serde_json::from_str(&text);
    let entries = match entries {
        Ok(list) => list,
        // 单文件对象：字段含 content，直接按文件处理
        Err(_) => {
            let bytes = fetch_file_content(client, remote_dir).await?;
            std::fs::create_dir_all(local_dir.parent().unwrap_or(local_dir))
                .map_err(|e| format!("创建目录失败: {e}"))?;
            std::fs::write(local_dir, bytes).map_err(|e| format!("写入文件失败: {e}"))?;
            return Ok(());
        }
    };

    for entry in entries {
        let remote_path = format!("{remote_dir}/{}", entry.name);
        let local_path = local_dir.join(&entry.name);
        if entry.entry_type == "dir" {
            std::fs::create_dir_all(&local_path).map_err(|e| format!("创建目录失败: {e}"))?;
            Box::pin(fetch_theme_tree(client, &remote_path, &local_path)).await?;
        } else {
            let bytes = fetch_file_content(client, &remote_path).await?;
            if let Some(parent) = local_path.parent() {
                std::fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
            }
            std::fs::write(&local_path, bytes).map_err(|e| format!("写入文件失败: {e}"))?;
        }
    }

    Ok(())
}

/// 下载主题包（改用 Contents API 递归拉取），落地到临时目录后返回主题目录
///
/// 原 zipball 整包下载因 Gitee 匿名风控返回 401，现改为通过 contents 端点
/// 逐文件拉取 themes/<id>/ 下的所有内容（含 fonts/ 子目录与二进制字体文件）。
async fn download_theme_dir(id: &str) -> Result<PathBuf, String> {
    let client = GiteeClient::new();
    let tmp_dir = tempfile::tempdir().map_err(|e| format!("创建临时目录失败: {e}"))?;

    let remote_dir = format!("themes/{id}");
    let mut fetched = false;

    fetch_theme_tree(&client, &remote_dir, tmp_dir.path()).await?;
    // 校验目录确实存在且非空
    if let Ok(entries) = std::fs::read_dir(tmp_dir.path()) {
        fetched = entries.count() > 0;
    }

    if !fetched {
        return Err(format!("主题包中未找到主题目录 themes/{id}/"));
    }

    // 返回解压后的主题目录（tmp_dir 根即 themes/<id>/ 的内容）
    Ok(tmp_dir.keep().to_path_buf())
}

/// 计算目录下所有文件拼接后内容的 sha256（用于完整性校验，宽松校验）
fn compute_dir_sha256(dir: &Path) -> Result<String, String> {
    use sha2::{Digest, Sha256};

    let mut hasher = Sha256::new();
    let mut entries: Vec<PathBuf> = Vec::new();
    collect_files(dir, &mut entries)?;
    entries.sort();

    for file in entries {
        let bytes = std::fs::read(&file).map_err(|e| format!("读取文件失败: {e}"))?;
        hasher.update(bytes);
        hasher.update(b"\n");
    }
    Ok(hex::encode(hasher.finalize()))
}

fn collect_files(dir: &Path, out: &mut Vec<PathBuf>) -> Result<(), String> {
    for entry in std::fs::read_dir(dir).map_err(|e| format!("读取目录失败: {e}"))? {
        let entry = entry.map_err(|e| format!("读取目录条目失败: {e}"))?;
        let path = entry.path();
        if path.is_dir() {
            collect_files(&path, out)?;
        } else if path.is_file() {
            out.push(path);
        }
    }
    Ok(())
}

/// 安装主题：下载、校验、写入主题目录、更新安装记录
pub async fn install_theme(manifest: PluginManifest) -> Result<(), String> {
    let id = manifest.id.clone();
    if id.is_empty() {
        return Err("主题 id 为空".to_string());
    }
    if manifest.plugin_type != "theme" {
        return Err(format!("不支持的插件类型: {}", manifest.plugin_type));
    }

    // 下载并解压
    let downloaded_dir = download_theme_dir(&id).await?;

    // 校验入口 CSS 存在
    let css_path = downloaded_dir.join(format!("{id}.css"));
    if !css_path.exists() {
        return Err(format!("主题包缺少入口 CSS: {id}.css"));
    }

    // 校验 sha256（manifest 提供时）
    if let Some(expected) = manifest.sha256.as_deref() {
        if !expected.trim().is_empty() {
            let actual = compute_dir_sha256(&downloaded_dir)?;
            if !actual.eq_ignore_ascii_case(expected.trim()) {
                return Err(format!(
                    "主题包校验失败: sha256 不匹配（期望 {expected}，实际 {actual}）"
                ));
            }
        }
    }

    // 落地到 <data_dir>/themes/<id>/（已存在则先清空）
    let target_dir = themes_dir()?.join(&id);
    if target_dir.exists() {
        std::fs::remove_dir_all(&target_dir).map_err(|e| format!("清理旧版主题失败: {e}"))?;
    }
    std::fs::create_dir_all(&target_dir).map_err(|e| format!("创建主题目录失败: {e}"))?;

    // 复制下载内容到目标目录
    copy_dir_recursive(&downloaded_dir, &target_dir)?;

    // 更新安装记录
    let mut installed = read_installed()?;
    installed.retain(|t| t.id != id);
    // 主题浅深色：优先 manifest.isDark；缺失时按名称后缀 -dark / 关键词推断
    let is_dark = manifest.is_dark.or_else(|| infer_is_dark(&id));
    installed.push(InstalledTheme {
        id: id.clone(),
        version: manifest.version.clone(),
        installed_at: chrono::Utc::now().to_rfc3339(),
        name: Some(manifest.name.clone()),
        name_zh: manifest.name_zh.clone(),
        is_dark,
        preview: manifest.preview.clone(),
    });
    write_installed(&installed)?;

    Ok(())
}

/// 卸载主题：删除主题目录并更新安装记录
pub async fn uninstall_theme(id: String) -> Result<(), String> {
    if id.is_empty() {
        return Err("主题 id 为空".to_string());
    }

    let target_dir = themes_dir()?.join(&id);
    if target_dir.exists() {
        std::fs::remove_dir_all(&target_dir).map_err(|e| format!("删除主题目录失败: {e}"))?;
    }

    let mut installed = read_installed()?;
    installed.retain(|t| t.id != id);
    write_installed(&installed)?;
    Ok(())
}

/// 列出已安装主题
pub async fn list_installed() -> Result<Vec<InstalledTheme>, String> {
    read_installed()
}

/// 根据主题 id 推断是否深色：manifest.isDark 缺失时，按 id 是否含 -dark / dark 后缀兜底
fn infer_is_dark(id: &str) -> Option<bool> {
    let lower = id.to_ascii_lowercase();
    if lower.ends_with("-dark") || lower.ends_with("_dark") || lower == "dark" {
        Some(true)
    } else {
        None
    }
}

fn read_installed() -> Result<Vec<InstalledTheme>, String> {
    let path = installed_path()?;
    if !path.exists() {
        return Ok(Vec::new());
    }
    let content = std::fs::read_to_string(&path).map_err(|e| format!("读取安装记录失败: {e}"))?;
    if content.trim().is_empty() {
        return Ok(Vec::new());
    }
    serde_json::from_str(&content).map_err(|e| format!("解析安装记录失败: {e}"))
}

fn write_installed(installed: &[InstalledTheme]) -> Result<(), String> {
    let path = installed_path()?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建插件目录失败: {e}"))?;
    }
    let json = serde_json::to_string_pretty(installed).map_err(|e| format!("序列化安装记录失败: {e}"))?;
    std::fs::write(&path, json).map_err(|e| format!("写入安装记录失败: {e}"))?;
    Ok(())
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    for entry in std::fs::read_dir(src).map_err(|e| format!("读取目录失败: {e}"))? {
        let entry = entry.map_err(|e| format!("读取目录条目失败: {e}"))?;
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if from.is_dir() {
            std::fs::create_dir_all(&to).map_err(|e| format!("创建目录失败: {e}"))?;
            copy_dir_recursive(&from, &to)?;
        } else {
            std::fs::copy(&from, &to).map_err(|e| format!("复制文件失败: {e}"))?;
        }
    }
    Ok(())
}
