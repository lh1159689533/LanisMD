/**
 * @changelog
 * | 版本   | 变更说明                               | 关联                                      |
 * | v1.0.0 | 批注改为文档附属 JSON 文件并支持路径迁移 | REQ: 20261221-批注功能 TECH: 工作区批注持久化 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { exists, readTextFile, rename, writeTextFile } from '@tauri-apps/plugin-fs';
import type { CommentItem } from '@/stores/comment-store';

const COMMENT_FILE_VERSION = 1;
const COMMENT_FILE_SUFFIX = '.comments.json';

type StoredComment = Omit<CommentItem, 'fileKey'>;

interface CommentFilePayload {
  version: number;
  comments: StoredComment[];
}

/** 批注文件与目标文档同目录，整个工作区拷贝后仍可随文档分发 */
export function getCommentStoragePath(filePath: string): string {
  return `${filePath}${COMMENT_FILE_SUFFIX}`;
}

function isStoredComment(value: unknown): value is StoredComment {
  if (!value || typeof value !== 'object') return false;
  const comment = value as Record<string, unknown>;
  return (
    typeof comment.id === 'string' &&
    typeof comment.from === 'number' &&
    typeof comment.to === 'number' &&
    typeof comment.blockPos === 'number' &&
    typeof comment.quote === 'string' &&
    typeof comment.content === 'string' &&
    typeof comment.createdAt === 'number' &&
    typeof comment.archived === 'boolean'
  );
}

function toStoredComment(comment: CommentItem): StoredComment {
  return {
    id: comment.id,
    from: comment.from,
    to: comment.to,
    blockPos: comment.blockPos,
    quote: comment.quote,
    content: comment.content,
    createdAt: comment.createdAt,
    archived: comment.archived,
  };
}

class CommentStorageService {
  /** 同一路径的写入串行执行，避免快速编辑时旧快照覆盖新快照 */
  private writeQueues = new Map<string, Promise<void>>();

  async load(filePath: string): Promise<StoredComment[] | null> {
    await this.flush(filePath);
    const storagePath = getCommentStoragePath(filePath);
    if (!(await exists(storagePath))) return null;

    const source = await readTextFile(storagePath);
    const payload = JSON.parse(source) as Partial<CommentFilePayload>;
    if (
      payload.version !== COMMENT_FILE_VERSION ||
      !Array.isArray(payload.comments) ||
      !payload.comments.every(isStoredComment)
    ) {
      throw new Error('批注文件格式无效');
    }
    return payload.comments;
  }

  async save(filePath: string, comments: CommentItem[]): Promise<void> {
    const storagePath = getCommentStoragePath(filePath);
    const payload: CommentFilePayload = {
      version: COMMENT_FILE_VERSION,
      comments: comments.map(toStoredComment),
    };
    const previous = this.writeQueues.get(storagePath) ?? Promise.resolve();
    const writing = previous
      .catch(() => undefined)
      .then(() => writeTextFile(storagePath, `${JSON.stringify(payload, null, 2)}\n`));
    this.writeQueues.set(storagePath, writing);

    try {
      await writing;
    } finally {
      if (this.writeQueues.get(storagePath) === writing) {
        this.writeQueues.delete(storagePath);
      }
    }
  }

  /** 文档重命名、移动或另存为时同步迁移附属文件 */
  async move(oldFilePath: string, newFilePath: string, fallback: CommentItem[]): Promise<void> {
    if (oldFilePath === newFilePath) return;
    await this.flush(oldFilePath);
    const oldStoragePath = getCommentStoragePath(oldFilePath);
    const newStoragePath = getCommentStoragePath(newFilePath);

    if (await exists(oldStoragePath)) {
      await rename(oldStoragePath, newStoragePath);
      return;
    }
    if (fallback.length > 0) await this.save(newFilePath, fallback);
  }

  /** 读取或迁移前等待已提交的写入完成，失败由原始写入方报告 */
  async flush(filePath: string): Promise<void> {
    const writing = this.writeQueues.get(getCommentStoragePath(filePath));
    if (writing) await writing.catch(() => undefined);
  }
}

export const commentStorageService = new CommentStorageService();
