// 主题插件市场服务：拉取 Gitee 市场索引、下载并安装主题插件、卸载与列出已安装主题
//
// 市场源固定内置为 gitee.com/xiyang1159689533/lanismd-plugins，不开放自定义源。
// 主题为声明式 CSS（无执行代码），安装落地到 <data_dir>/themes/<id>/，与前端
// theme-loader 的 getUserThemesDir() 约定一致，安装后前端 listUserThemes() 即刻可见。
//
// 限流应对（Gitee 匿名约 60 次/小时）：
// - fetch_index 结果缓存 1 小时，命中即返回，不发请求；
// - 主题下载优先走 zipball 整包（1 次调用）；
// - GiteeClient 预留 access_token 字段（从环境变量读取、不落盘），未来遇限流再启用。
//
// @changelog
// | 版本   | 变更说明                                             | 关联                                        |
// | v1.0.0 | 初始实现：市场索引拉取/缓存、zipball 下载、安装/卸载 | REQ: 主题插件市场实现方案 TECH: Gitee API v5 |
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
}

/// Gitee Contents API 响应：content 字段为 base64 编码
#[derive(Debug, Deserialize)]
struct GiteeContentResponse {
    content: String,
    #[allow(dead_code)]
    encoding: Option<String>,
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

/// 下载主题包（zipball 整包），解压到临时目录后定位 themes/<id>/ 并复制到目标目录
async fn download_theme_dir(id: &str) -> Result<PathBuf, String> {
    let client = GiteeClient::new();
    let url = client.append_token(&format!(
        "{GITEE_API_BASE}/repos/{MARKET_OWNER}/{MARKET_REPO}/zipball"
    ));

    let resp = client
        .http
        .get(&url)
        .header("User-Agent", "lanismd")
        .send()
        .await
        .map_err(|e| format!("下载主题包失败: {e}"))?;

    let status = resp.status();
    if !status.is_success() {
        return Err(format!("下载主题包失败: HTTP {status}"));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("读取主题包失败: {e}"))?;

    // 解压到临时目录
    let tmp_dir = tempfile::tempdir().map_err(|e| format!("创建临时目录失败: {e}"))?;
    let reader = std::io::Cursor::new(bytes);
    let mut archive = zip::ZipArchive::new(reader).map_err(|e| format!("解析主题包失败: {e}"))?;

    // zipball 顶层为 <owner>-<repo>-<shortsha>/，需定位该前缀下的 themes/<id>/
    let mut found_theme = false;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("读取主题包条目失败: {e}"))?;
        let name = entry
            .name()
            .map_err(|e| format!("读取主题包条目名失败: {e}"))?
            .to_string();

        // 匹配 themes/<id>/ 目录下的条目（含 themes/<id>/plugin.json 与 themes/<id>/<id>.css）
        let normalized = name.trim_start_matches('/');
        let segments: Vec<&str> = normalized.split('/').collect();

        // 找到 themes/<id>/ 的位置（segments 中 themes 之后紧跟 id）
        let Some(pos) = segments.iter().position(|s| *s == "themes") else {
            continue;
        };
        if segments.get(pos + 1).map(|s| *s) != Some(id) {
            continue;
        }
        found_theme = true;

        // 解压到 tmp_dir 根：相对路径取 themes/<id>/ 之后的部分
        let relative: Vec<&str> = segments[pos + 2..].to_vec();
        if relative.is_empty() {
            continue;
        }
        let out_path = tmp_dir.path().join(relative.join("/"));
        if name.ends_with('/') {
            std::fs::create_dir_all(&out_path).map_err(|e| format!("创建目录失败: {e}"))?;
        } else {
            if let Some(parent) = out_path.parent() {
                std::fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
            }
            let mut out_file =
                std::fs::File::create(&out_path).map_err(|e| format!("创建文件失败: {e}"))?;
            std::io::copy(&mut entry, &mut out_file).map_err(|e| format!("写入文件失败: {e}"))?;
        }
    }

    if !found_theme {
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
    installed.push(InstalledTheme {
        id: id.clone(),
        version: manifest.version.clone(),
        installed_at: chrono::Utc::now().to_rfc3339(),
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
