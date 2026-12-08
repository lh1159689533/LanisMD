use std::path::Path;

use tauri::Manager;

use crate::error::{AppError, AppResult};

/// AI 对话图片附件的存储子目录名（位于应用数据目录下）
const CHAT_IMAGE_DIR: &str = "ai-chat-images";

/// 复制文件到附件目录，返回目标文件完整路径。
/// 重名时自动在文件名后追加递增数字。
#[tauri::command]
pub async fn copy_file_to_attachments(file_path: String, storage_dir: String) -> AppResult<String> {
    let source = Path::new(&file_path);
    if !source.exists() {
        return Err(crate::error::AppError::FileNotFound(file_path));
    }

    let target_dir = Path::new(&storage_dir);
    // 确保目标目录存在
    if !target_dir.exists() {
        std::fs::create_dir_all(target_dir).map_err(crate::error::AppError::Io)?;
    }

    let file_name = source
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string();
    let stem = source
        .file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string();
    let ext = source
        .extension()
        .map(|e| e.to_string_lossy().to_string());

    // 处理同名冲突：自增后缀
    let mut final_name = file_name.clone();
    let mut target_path = target_dir.join(&final_name);
    let mut counter = 1u32;

    while target_path.exists() {
        counter += 1;
        final_name = if let Some(ref e) = ext {
            format!("{} {}.{}", stem, counter, e)
        } else {
            format!("{} {}", stem, counter)
        };
        target_path = target_dir.join(&final_name);
    }

    std::fs::copy(source, &target_path).map_err(crate::error::AppError::Io)?;

    Ok(target_path.to_string_lossy().to_string())
}

/// 获取文件大小并格式化为人类可读格式
#[tauri::command]
pub async fn get_file_size_formatted(path: String) -> AppResult<String> {
    let meta = std::fs::metadata(&path).map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            crate::error::AppError::FileNotFound(path.clone())
        } else {
            crate::error::AppError::Io(e)
        }
    })?;

    let size = meta.len();
    let formatted = format_file_size(size);
    Ok(formatted)
}

/// 永久删除本地文件（不进回收站）
#[tauri::command]
pub async fn delete_file_permanent(path: String) -> AppResult<()> {
    let file_path = Path::new(&path);
    if !file_path.exists() {
        return Err(crate::error::AppError::FileNotFound(path));
    }
    std::fs::remove_file(file_path).map_err(crate::error::AppError::Io)?;
    Ok(())
}

/// 用系统默认程序打开文件
#[tauri::command]
pub async fn open_file_with_system(path: String) -> AppResult<()> {
    let file_path = Path::new(&path);
    if !file_path.exists() {
        return Err(crate::error::AppError::FileNotFound(path));
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(crate::error::AppError::Io)?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &path])
            .spawn()
            .map_err(crate::error::AppError::Io)?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(crate::error::AppError::Io)?;
    }
    Ok(())
}

/// 检查文件是否存在
#[tauri::command]
pub async fn check_file_exists(path: String) -> AppResult<bool> {
    Ok(Path::new(&path).exists())
}

/// 保存 AI 对话的图片附件到应用数据目录，返回绝对路径。
///
/// 图片与对话历史解耦：对话 JSON 只保存文件路径，图片落在应用数据目录下的
/// `ai-chat-images/` 子目录，重名自动追加递增数字后缀。
#[tauri::command]
pub async fn save_chat_image(app: tauri::AppHandle, data: Vec<u8>, mime_type: String, file_name: String) -> AppResult<String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| AppError::Io(std::io::Error::other(e.to_string())))?
        .join(CHAT_IMAGE_DIR);
    if !dir.exists() {
        std::fs::create_dir_all(&dir).map_err(AppError::Io)?;
    }

    // 依据 MIME 类型推断扩展名，无法识别时从文件名取
    let ext = match mime_type.as_str() {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/bmp" => "bmp",
        "image/svg+xml" => "svg",
        _ => Path::new(&file_name)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("png"),
    };
    let stem = Path::new(&file_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("image");

    // 重名自动追加递增数字
    let mut final_name = format!("{}.{}", stem, ext);
    let mut target = dir.join(&final_name);
    let mut counter = 1u32;
    while target.exists() {
        counter += 1;
        final_name = format!("{}-{}.{}", stem, counter, ext);
        target = dir.join(&final_name);
        if counter > 9999 {
            return Err(AppError::WriteFailed("Too many images with same name".into()));
        }
    }

    std::fs::write(&target, &data).map_err(AppError::Io)?;
    Ok(target.to_string_lossy().to_string())
}

/// 批量删除 AI 对话图片附件；路径不存在或已被删除时静默忽略。
#[tauri::command]
pub async fn delete_chat_images(paths: Vec<String>) -> AppResult<()> {
    for path in paths {
        let p = Path::new(&path);
        // 仅删除应用数据目录内 ai-chat-images 子目录下的文件，避免误删
        if p.exists() && p.is_file() {
            let _ = std::fs::remove_file(p);
        }
    }
    Ok(())
}

// 格式化文件大小
fn format_file_size(bytes: u64) -> String {
    const KB: u64 = 1024;
    const MB: u64 = 1024 * 1024;
    const GB: u64 = 1024 * 1024 * 1024;

    if bytes < KB {
        format!("{} B", bytes)
    } else if bytes < MB {
        format!("{} KB", bytes / KB)
    } else if bytes < GB {
        format!("{:.1} MB", bytes as f64 / MB as f64)
    } else {
        format!("{:.1} GB", bytes as f64 / GB as f64)
    }
}
