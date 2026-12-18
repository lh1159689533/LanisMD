import { invoke } from '@tauri-apps/api/core';
import type {
  ReadFileParams,
  WriteFileParams,
  FileContent,
  FileMetadata,
  RecentFile,
  AppError,
  FileTreeNode,
} from '@/types';

class FileService {
  async readFile(params: ReadFileParams): Promise<FileContent> {
    return invoke<FileContent>('read_file', { params });
  }

  async writeFile(params: WriteFileParams): Promise<FileMetadata> {
    return invoke<FileMetadata>('write_file', { params });
  }

  async readFileMeta(path: string): Promise<FileMetadata> {
    return invoke<FileMetadata>('read_file_meta', { path });
  }

  async deleteFile(path: string, trash = true): Promise<void> {
    return invoke<void>('delete_file', { path, trash });
  }

  async listDirectory(path: string): Promise<FileTreeNode[]> {
    return invoke<FileTreeNode[]>('list_directory', { path });
  }

  async createEntry(params: {
    parentDir: string;
    baseName: string;
    isDir: boolean;
  }): Promise<{ path: string; name: string }> {
    return invoke<{ path: string; name: string }>('create_entry', { params });
  }

  async renameEntry(oldPath: string, newName: string): Promise<string> {
    return invoke<string>('rename_entry', { params: { oldPath, newName } });
  }

  async duplicateFile(path: string): Promise<string> {
    return invoke<string>('duplicate_file', { path });
  }

  async moveToTrash(path: string): Promise<void> {
    return invoke<void>('move_to_trash', { path });
  }

  async revealInFinder(path: string): Promise<void> {
    return invoke<void>('reveal_in_finder', { path });
  }

  /**
   * 将本地图片文件复制到文档旁边的 `assets` 文件夹
   * 返回用于 Markdown 的相对路径（如 `./assets/image.png`）
   */
  async copyImageToAssets(imagePath: string, docPath: string): Promise<string> {
    return invoke<string>('copy_image_to_assets', { imagePath, docPath });
  }

  /**
   * Save raw image bytes into the `assets` folder next to the document.
   * Used when we have a File/Blob object (e.g. from drag & drop or paste in image-block).
   * Returns the relative path (e.g. `./assets/image_xxx.png`) for Markdown usage.
   */
  async saveImageBytesToAssets(data: Uint8Array, fileName: string, docPath: string): Promise<string> {
    return invoke<string>('save_image_bytes_to_assets', { data: Array.from(data), fileName, docPath });
  }

  /**
   * 保存 AI 对话的图片附件到应用数据目录，返回绝对路径。
   */
  async saveChatImage(data: Uint8Array, mimeType: string, fileName: string): Promise<string> {
    return invoke<string>('save_chat_image', {
      data: Array.from(data),
      mimeType,
      fileName,
    });
  }

  /**
   * 批量删除 AI 对话的图片附件文件。
   */
  async deleteChatImages(paths: string[]): Promise<void> {
    await invoke<void>('delete_chat_images', { paths });
  }

  /** 移动文件到目标目录，返回新路径 */
  async moveFile(sourcePath: string, targetDir: string): Promise<string> {
    return invoke<string>('move_file', {
      params: { sourcePath, targetDir },
    });
  }

}

class ConfigService {
  async getConfig(): Promise<unknown> {
    return invoke<unknown>('get_config', { key: null });
  }

  async getConfigValue(key: string): Promise<unknown> {
    return invoke<unknown>('get_config', { key });
  }

  async setConfig(key: string, value: unknown): Promise<void> {
    return invoke<void>('set_config', { key, value });
  }

  async getRecentFiles(limit?: number): Promise<RecentFile[]> {
    return invoke<RecentFile[]>('get_recent_files', {
      limit: limit ?? null,
    });
  }

  async addRecentFile(path: string): Promise<void> {
    return invoke<void>('add_recent_file', { path });
  }
}

function handleError(error: unknown): AppError {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return error as AppError;
  }
  return {
    code: 'IO_ERROR',
    message: String(error),
  };
}

export const fileService = new FileService();
export const configService = new ConfigService();
export { handleError };
export { versionService } from './version-service';
