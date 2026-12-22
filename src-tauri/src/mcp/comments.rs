// MCP 批注读写：复用前端落盘的 .comments.json 附属文件，读写批注并支持归档
//
// 批注文件与目标文档同目录，命名为 `文档名.md.comments.json`，格式与前端
// comment-storage.ts 完全一致（version=1 + comments 数组）。MCP 只读与归档，
// 不新增批注、不删除批注，避免与用户在编辑器中的批注操作产生冲突。
//
// 定位约定：批注携带 from/to（ProseMirror 字符偏移）与 quote（批注时的原文快照）。
// 由于正文被修改后偏移会失效，AI 应把 quote 当作"哪段内容被批注"的提示，
// 以 read_document 读到的当前正文为准去定位和替换，而不是依赖 from/to。
//
// @changelog
// | 版本   | 变更说明                                         | 关联                                |
// | v1.0.0 | 初始实现：批注文件读取与归档，复用前端存储格式   | REQ: MCP 批注接口 TECH: 复用 .comments.json |
// /@changelog
//
// @author hhhuilli

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// 批注附属文件后缀，与前端 comment-storage.ts 保持一致
const COMMENT_FILE_SUFFIX: &str = ".comments.json";
/// 批注文件格式版本，与前端 COMMENT_FILE_VERSION 保持一致
const COMMENT_FILE_VERSION: u64 = 1;

/// 单条批注。字段与前端 CommentItem 落盘结构一致
#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Comment {
    pub id: String,
    /// 批注在 ProseMirror 文档中的字符偏移起点
    pub from: u64,
    /// 批注在 ProseMirror 文档中的字符偏移终点
    pub to: u64,
    /// 目标所属文本块的起始位置（渲染标记用，AI 可忽略）
    pub block_pos: u64,
    /// 创建或编辑批注时被批注原文的快照，是 AI 定位正文的锚点
    pub quote: String,
    /// 批注意见正文
    pub content: String,
    /// 创建时间（毫秒时间戳）
    pub created_at: u64,
    /// 是否已归档（= 已按意见处理）
    pub archived: bool,
}

/// 批注附属文件的整体结构
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CommentFile {
    version: u64,
    comments: Vec<Comment>,
}

/// 由文档路径推导批注附属文件路径（不做扩展名校验，批注文件不是 Markdown）
pub fn comment_file_path(doc_path: &Path) -> PathBuf {
    let mut s = doc_path.as_os_str().to_os_string();
    s.push(COMMENT_FILE_SUFFIX);
    PathBuf::from(s)
}

/// 读取某文档的全部批注。批注文件不存在或为空时返回空列表，不视为错误
pub fn read_comments(doc_path: &Path) -> Result<Vec<Comment>, String> {
    let path = comment_file_path(doc_path);
    let bytes = match std::fs::read(&path) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(format!("读取批注文件失败: {}", e)),
    };
    if bytes.iter().all(|b| b.is_ascii_whitespace()) {
        return Ok(Vec::new());
    }
    let payload: CommentFile = serde_json::from_slice(&bytes)
        .map_err(|e| format!("批注文件格式无效: {}", e))?;
    if payload.version != COMMENT_FILE_VERSION {
        return Err(format!(
            "批注文件版本不受支持（期望 {}，实际 {}）",
            COMMENT_FILE_VERSION, payload.version
        ));
    }
    Ok(payload.comments)
}

/// 归档（或取消归档）某条批注。读-改-原子写，保持 version 与其余字段不变
pub fn set_archived(doc_path: &Path, comment_id: &str, archived: bool) -> Result<(), String> {
    let path = comment_file_path(doc_path);
    let mut payload: CommentFile = match std::fs::read(&path) {
        Ok(b) => serde_json::from_slice(&b).map_err(|e| format!("批注文件格式无效: {}", e))?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Err(format!("批注文件不存在: {}", path.display()));
        }
        Err(e) => return Err(format!("读取批注文件失败: {}", e)),
    };
    if payload.version != COMMENT_FILE_VERSION {
        return Err(format!(
            "批注文件版本不受支持（期望 {}，实际 {}）",
            COMMENT_FILE_VERSION, payload.version
        ));
    }
    let comment = payload
        .comments
        .iter_mut()
        .find(|c| c.id == comment_id)
        .ok_or_else(|| format!("未找到批注: {}", comment_id))?;
    if comment.archived == archived {
        return Ok(());
    }
    comment.archived = archived;
    let bytes = serde_json::to_vec_pretty(&payload)
        .map_err(|e| format!("序列化批注失败: {}", e))?;
    let mut bytes_with_nl = bytes;
    bytes_with_nl.push(b'\n');
    atomic_write(&path, &bytes_with_nl)
}

/// 原子写入（临时文件 + rename），避免写入一半被并发读取到脏数据
fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| format!("路径无父目录: {}", path.display()))?;
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("comments");
    let tmp = parent.join(format!(".{}.tmp-{}", file_name, std::process::id()));
    std::fs::write(&tmp, bytes).map_err(|e| format!("写入临时批注文件失败: {}", e))?;
    std::fs::rename(&tmp, path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("替换批注文件失败: {}", e)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn comment_file_path_appends_suffix() {
        let p = Path::new("/ws/notes/需求.md");
        assert_eq!(
            comment_file_path(p).to_string_lossy(),
            "/ws/notes/需求.md.comments.json"
        );
    }

    #[test]
    fn read_comments_missing_returns_empty() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("a.md");
        assert!(read_comments(&doc).unwrap().is_empty());
    }

    #[test]
    fn read_and_archive_roundtrip() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("a.md");
        let payload = CommentFile {
            version: 1,
            comments: vec![Comment {
                id: "c1".into(),
                from: 1,
                to: 5,
                block_pos: 1,
                quote: "原文".into(),
                content: "改一下".into(),
                created_at: 1,
                archived: false,
            }],
        };
        let bytes = serde_json::to_vec_pretty(&payload).unwrap();
        atomic_write(&comment_file_path(&doc), &bytes).unwrap();

        assert_eq!(read_comments(&doc).unwrap().len(), 1);
        set_archived(&doc, "c1", true).unwrap();
        let comments = read_comments(&doc).unwrap();
        assert!(comments[0].archived);
        assert!(set_archived(&doc, "missing", true).is_err());
    }
}
