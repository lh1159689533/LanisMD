/**
 * @changelog
 * | 版本   | 变更说明                         | 关联                                      |
 * | v1.0.0 | 初始实现：文档批注状态与本地持久化 | REQ: 20261221-批注功能 TECH: 用户交互稿 §1-6 |
 * | v1.1.0 | 增加批注 hover 状态以联动正文和数量徽标 | REQ: 20261221-批注功能优化 TECH: 用户交互稿 §3 |
 * | v1.2.0 | 批注切换在首尾边界停止且不循环 | REQ: 20261221-批注功能优化 TECH: 批注面板交互 |
 * | v1.3.0 | 批注落盘到文档附属文件并兼容迁移旧数据 | REQ: 20261221-批注功能 TECH: 工作区批注持久化 |
 * | v1.4.0 | 新增 clearActive 以支持点击面板外部清除批注焦点 | REQ: 20261221-批注功能 TECH: 批注面板交互 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { create } from 'zustand';
import { commentStorageService } from '@/services/comment-storage';
import { useUIStore } from './ui-store';
import { useFileStore } from './file-store';
import { useFileTreeStore } from './file-tree-store';

const LEGACY_STORAGE_KEY = 'lanismd-comment-store';
const ANCHOR_SAVE_DELAY = 400;

/** 批注在 ProseMirror 文档中的目标范围 */
export interface CommentAnchor {
  from: number;
  to: number;
  /** 目标所属文本块的起始位置，用于渲染右侧标记 */
  blockPos: number;
  /** 创建或编辑后目标内容的快照 */
  quote: string;
}

export interface CommentDraft extends CommentAnchor {
  fileKey: string;
}

export interface CommentItem extends CommentAnchor {
  id: string;
  fileKey: string;
  content: string;
  createdAt: number;
  archived: boolean;
}

interface CommentState {
  comments: CommentItem[];
  panelOpen: boolean;
  activeId: string | null;
  hoveredId: string | null;
  draft: CommentDraft | null;
  beginComment: (draft: CommentDraft) => void;
  setHoveredComment: (id: string | null) => void;
  cancelDraft: () => void;
  saveDraft: (content: string) => void;
  openComment: (id: string) => void;
  openCommentGroup: (ids: string[]) => void;
  clearActive: () => void;
  closePanel: () => void;
  archiveComment: (id: string) => void;
  navigateComment: (direction: -1 | 1) => void;
  syncAnchors: (
    fileKey: string,
    anchors: Record<string, CommentAnchor>,
    draft: CommentDraft | null,
  ) => void;
}

interface CommentFileIdentity {
  id: string;
  filePath: string | null;
}

interface ScheduledSave {
  timer: ReturnType<typeof setTimeout>;
  comments: CommentItem[];
}

function generateCommentId(): string {
  return `comment-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function normalizePath(path: string): string {
  return path.replace(/[\\/]+$/, '');
}

function isPathInsideRoot(filePath: string, rootPath: string): boolean {
  const file = normalizePath(filePath).replace(/\\/g, '/');
  const root = normalizePath(rootPath).replace(/\\/g, '/');
  const isWindowsPath = /^[A-Za-z]:\//.test(root);
  const comparableFile = isWindowsPath ? file.toLowerCase() : file;
  const comparableRoot = isWindowsPath ? root.toLowerCase() : root;
  return comparableFile === comparableRoot || comparableFile.startsWith(`${comparableRoot}/`);
}

/** 工作区内使用相对路径，避免工作区拷贝到其他目录后批注与文档失联 */
function getCommentFileKey(file: CommentFileIdentity | null): string | null {
  if (!file) return null;
  if (!file.filePath) return `untitled:${file.id}`;

  const rootPath = useFileTreeStore.getState().rootPath;
  if (rootPath && isPathInsideRoot(file.filePath, rootPath)) {
    const relativePath = normalizePath(file.filePath)
      .slice(normalizePath(rootPath).length)
      .replace(/^[\\/]/, '')
      .replace(/\\/g, '/');
    return `file:${relativePath}`;
  }
  return `file:${file.filePath}`;
}

/** 已落盘文件使用工作区相对路径作为键，未命名文件使用当前编辑器标签 ID */
export function getCurrentCommentFileKey(): string | null {
  return getCommentFileKey(useFileStore.getState().currentFile);
}

/** 获取指定文件中未归档的批注，并按正文位置排序 */
export function getVisibleFileComments(
  comments: CommentItem[],
  fileKey: string | null,
): CommentItem[] {
  if (!fileKey) return [];
  return comments
    .filter((comment) => comment.fileKey === fileKey && !comment.archived)
    .sort((a, b) => a.from - b.from || a.createdAt - b.createdAt);
}

function isSameAnchor(a: CommentAnchor, b: CommentAnchor): boolean {
  return a.from === b.from && a.to === b.to && a.blockPos === b.blockPos && a.quote === b.quote;
}

function isCommentItem(value: unknown): value is CommentItem {
  if (!value || typeof value !== 'object') return false;
  const comment = value as Record<string, unknown>;
  return (
    typeof comment.id === 'string' &&
    typeof comment.fileKey === 'string' &&
    typeof comment.from === 'number' &&
    typeof comment.to === 'number' &&
    typeof comment.blockPos === 'number' &&
    typeof comment.quote === 'string' &&
    typeof comment.content === 'string' &&
    typeof comment.createdAt === 'number' &&
    typeof comment.archived === 'boolean'
  );
}

function readLegacyComments(): CommentItem[] {
  try {
    const source = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!source) return [];
    const parsed = JSON.parse(source) as { state?: { comments?: unknown } };
    return Array.isArray(parsed.state?.comments) ? parsed.state.comments.filter(isCommentItem) : [];
  } catch {
    return [];
  }
}

const legacyComments = readLegacyComments();
let lastStorageErrorAt = 0;
let loadSequence = 0;
const scheduledSaves = new Map<string, ScheduledSave>();

function reportStorageError(operation: '读取' | '保存', error: unknown): void {
  console.error(`[comment-storage] ${operation}批注失败:`, error);
  const now = Date.now();
  if (now - lastStorageErrorAt < 3000) return;
  lastStorageErrorAt = now;
  useUIStore.getState().addToast({
    type: 'error',
    message: operation === '保存' ? '批注保存失败，请确认当前文件夹可写' : '批注文件读取失败',
  });
}

function removeMigratedLegacyComments(ids: Set<string>): void {
  try {
    const source = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!source) return;
    const parsed = JSON.parse(source) as {
      state?: { comments?: unknown; [key: string]: unknown };
      [key: string]: unknown;
    };
    const remaining = Array.isArray(parsed.state?.comments)
      ? parsed.state.comments.filter((comment) => !isCommentItem(comment) || !ids.has(comment.id))
      : [];
    if (remaining.length === 0) {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      return;
    }
    localStorage.setItem(
      LEGACY_STORAGE_KEY,
      JSON.stringify({ ...parsed, state: { ...parsed.state, comments: remaining } }),
    );
  } catch (error) {
    console.warn('[comment-storage] 清理已迁移的旧批注失败:', error);
  }
}

function clearScheduledSave(filePath: string): void {
  const pending = scheduledSaves.get(filePath);
  if (!pending) return;
  clearTimeout(pending.timer);
  scheduledSaves.delete(filePath);
}

async function flushScheduledSave(filePath: string): Promise<void> {
  const pending = scheduledSaves.get(filePath);
  clearScheduledSave(filePath);
  if (pending) {
    await commentStorageService.save(filePath, pending.comments);
    return;
  }
  await commentStorageService.flush(filePath);
}

/** 新建和归档立即落盘，输入导致的位置同步做短延迟合并 */
function persistComments(fileKey: string, comments: CommentItem[], delay = 0): void {
  const file = useFileStore.getState().currentFile;
  if (!file?.filePath || getCommentFileKey(file) !== fileKey) return;
  const filePath = file.filePath;
  const fileComments = comments.filter((comment) => comment.fileKey === fileKey);
  clearScheduledSave(filePath);

  if (delay > 0) {
    const timer = setTimeout(() => {
      scheduledSaves.delete(filePath);
      void commentStorageService
        .save(filePath, fileComments)
        .catch((error) => reportStorageError('保存', error));
    }, delay);
    scheduledSaves.set(filePath, { timer, comments: fileComments });
    return;
  }

  void commentStorageService
    .save(filePath, fileComments)
    .catch((error) => reportStorageError('保存', error));
}

function isCurrentFile(filePath: string, fileKey: string): boolean {
  const current = useFileStore.getState().currentFile;
  return current?.filePath === filePath && getCommentFileKey(current) === fileKey;
}

async function loadCommentsForCurrentFile(): Promise<void> {
  const file = useFileStore.getState().currentFile;
  if (!file?.filePath) return;
  const filePath = file.filePath;
  const fileKey = getCommentFileKey(file);
  if (!fileKey) return;
  const sequence = ++loadSequence;

  // 同一相对路径可能属于另一个工作区，加载前清除内存中的旧副本
  useCommentStore.setState((state) => ({
    comments: state.comments.filter((comment) => comment.fileKey !== fileKey),
  }));

  try {
    await flushScheduledSave(filePath);
    if (sequence !== loadSequence || !isCurrentFile(filePath, fileKey)) return;
    const stored = await commentStorageService.load(filePath);
    if (sequence !== loadSequence || !isCurrentFile(filePath, fileKey)) return;

    const legacy = stored
      ? []
      : legacyComments.filter(
          (comment) => comment.fileKey === `file:${filePath}` || comment.fileKey === fileKey,
        );
    const comments = (stored ?? legacy).map((comment) => ({ ...comment, fileKey }));
    useCommentStore.setState((state) => ({
      comments: [...state.comments.filter((comment) => comment.fileKey !== fileKey), ...comments],
    }));

    // 旧版应用内数据只有在附属文件成功写入后才移除，避免迁移失败丢数据
    if (!stored && legacy.length > 0) {
      try {
        await commentStorageService.save(filePath, comments);
        removeMigratedLegacyComments(new Set(legacy.map((comment) => comment.id)));
      } catch (error) {
        reportStorageError('保存', error);
      }
    }
  } catch (error) {
    if (sequence === loadSequence && isCurrentFile(filePath, fileKey)) {
      reportStorageError('读取', error);
    }
  }
}

/** 同一文档另存为、重命名或移动时保留内存状态，并同步迁移附属文件 */
async function transferCommentsForPathChange(
  previous: CommentFileIdentity,
  current: CommentFileIdentity & { filePath: string },
): Promise<void> {
  const previousKey = getCommentFileKey(previous);
  const nextKey = getCommentFileKey(current);
  ++loadSequence;
  if (!previousKey || !nextKey) return;

  const transferred = useCommentStore
    .getState()
    .comments.filter((comment) => comment.fileKey === previousKey)
    .map((comment) => ({ ...comment, fileKey: nextKey }));
  useCommentStore.setState((state) => ({
    comments: [
      ...state.comments.filter(
        (comment) => comment.fileKey !== previousKey && comment.fileKey !== nextKey,
      ),
      ...transferred,
    ],
    draft:
      state.draft?.fileKey === previousKey ? { ...state.draft, fileKey: nextKey } : state.draft,
  }));

  try {
    if (previous.filePath) {
      await flushScheduledSave(previous.filePath);
      await commentStorageService.move(previous.filePath, current.filePath, transferred);
    } else if (transferred.length > 0) {
      await commentStorageService.save(current.filePath, transferred);
    }
  } catch (error) {
    reportStorageError('保存', error);
  }
}

export const useCommentStore = create<CommentState>()((set, get) => ({
  comments: legacyComments.filter((comment) => comment.fileKey.startsWith('untitled:')),
  panelOpen: false,
  activeId: null,
  hoveredId: null,
  draft: null,

  beginComment: (draft) => {
    set({ draft, panelOpen: true, activeId: null, hoveredId: null });
  },

  setHoveredComment: (id) => {
    if (get().hoveredId !== id) set({ hoveredId: id });
  },

  cancelDraft: () => {
    const state = get();
    const fileKey = getCurrentCommentFileKey();
    const hasComments = getVisibleFileComments(state.comments, fileKey).length > 0;
    set({ draft: null, activeId: null, panelOpen: state.panelOpen && hasComments });
  },

  saveDraft: (content) => {
    const { draft } = get();
    const normalizedContent = content.trim();
    if (!draft || !normalizedContent) return;

    const id = generateCommentId();
    const comment: CommentItem = {
      ...draft,
      id,
      content: normalizedContent,
      createdAt: Date.now(),
      archived: false,
    };
    const comments = [...get().comments, comment];
    set({ comments, draft: null, activeId: id, panelOpen: true });
    persistComments(comment.fileKey, comments);
  },

  openComment: (id) => {
    const comment = get().comments.find((item) => item.id === id && !item.archived);
    if (!comment) return;
    set({ panelOpen: true, activeId: id, hoveredId: null, draft: null });
  },

  openCommentGroup: (ids) => {
    const state = get();
    const first = ids.find((id) =>
      state.comments.some((comment) => comment.id === id && !comment.archived),
    );
    if (first) set({ panelOpen: true, activeId: first, hoveredId: null, draft: null });
  },

  clearActive: () => {
    const state = get();
    if (state.activeId === null && state.hoveredId === null) return;
    set({ activeId: null, hoveredId: null });
  },

  closePanel: () => {
    set({ panelOpen: false, activeId: null, hoveredId: null, draft: null });
  },

  archiveComment: (id) => {
    const state = get();
    const fileKey = getCurrentCommentFileKey();
    const before = getVisibleFileComments(state.comments, fileKey);
    const currentIndex = before.findIndex((comment) => comment.id === id);
    const remaining = before.filter((comment) => comment.id !== id);
    let activeId = state.activeId;

    if (activeId === id) {
      const nextIndex = Math.min(Math.max(currentIndex, 0), remaining.length - 1);
      activeId = remaining[nextIndex]?.id ?? null;
    }

    const comments = state.comments.map((comment) =>
      comment.id === id ? { ...comment, archived: true } : comment,
    );
    set({ comments, activeId, panelOpen: state.panelOpen && remaining.length > 0 });
    if (fileKey) persistComments(fileKey, comments);
  },

  navigateComment: (direction) => {
    const state = get();
    const comments = getVisibleFileComments(state.comments, getCurrentCommentFileKey());
    if (comments.length === 0) return;
    const currentIndex = comments.findIndex((comment) => comment.id === state.activeId);
    if (currentIndex < 0) return;
    const nextIndex = currentIndex + direction;
    if (nextIndex < 0 || nextIndex >= comments.length) return;
    set({ activeId: comments[nextIndex].id, panelOpen: true, draft: null });
  },

  syncAnchors: (fileKey, anchors, draft) => {
    const state = get();
    let commentsChanged = false;
    const comments = state.comments.map((comment) => {
      if (comment.fileKey !== fileKey) return comment;
      const anchor = anchors[comment.id];
      if (!anchor || isSameAnchor(comment, anchor)) return comment;
      commentsChanged = true;
      return { ...comment, ...anchor };
    });

    let nextDraft = state.draft;
    if (state.draft?.fileKey === fileKey) {
      if (!draft) {
        nextDraft = null;
      } else if (!isSameAnchor(state.draft, draft)) {
        nextDraft = { ...state.draft, ...draft };
      }
    }

    const draftChanged = nextDraft !== state.draft;
    if (commentsChanged || draftChanged) {
      set({
        ...(commentsChanged ? { comments } : {}),
        ...(draftChanged ? { draft: nextDraft } : {}),
      });
      if (commentsChanged) persistComments(fileKey, comments, ANCHOR_SAVE_DELAY);
    }
  },
}));

// 所有文件打开入口都经过 file-store，在这里统一加载和迁移批注
useFileStore.subscribe((state, previous) => {
  const current = state.currentFile;
  const old = previous.currentFile;
  if (current?.id === old?.id && current?.filePath === old?.filePath) return;

  if (!current) {
    ++loadSequence;
    return;
  }
  if (old && current.id === old.id && current.filePath && current.filePath !== old.filePath) {
    void transferCommentsForPathChange(old, {
      id: current.id,
      filePath: current.filePath,
    });
    return;
  }
  if (current.filePath) {
    void loadCommentsForCurrentFile();
  } else {
    ++loadSequence;
  }
});

// 同一文件在不同工作区根目录下会使用不同的相对键，需要重新解析
useFileTreeStore.subscribe((state, previous) => {
  if (state.rootPath === previous.rootPath) return;
  if (useFileStore.getState().currentFile?.filePath) void loadCommentsForCurrentFile();
});
