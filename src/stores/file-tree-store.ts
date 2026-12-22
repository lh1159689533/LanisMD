import { create } from 'zustand';
import type { FileTreeNode } from '@/types';
import { fileService } from '@/services/tauri';
import { useSessionStore } from './session-store';

interface FileTreeState {
  /** 根文件夹路径 */
  rootPath: string | null;
  /** 文件树数据 */
  tree: FileTreeNode[];
  /** 已展开的目录路径集合 */
  expandedDirs: Set<string>;
  /** 树中当前选中的文件路径 */
  selectedFile: string | null;
  /** 当前选中的目录路径（用于新建文件/文件夹目标） */
  selectedDir: string | null;
  /** 加载状态 */
  isLoading: boolean;
  /** 最后一次用户发起的文件操作（创建/重命名/删除/复制）的时间戳
   *  用于文件监视器跳过冗余的树刷新 */
  lastUserOpTimestamp: number;
  /** 文件树视图模式：tree 树视图 / list 列表视图 / outline 大纲视图（置于全局 store 以便切换侧边栏后保持） */
  viewMode: 'tree' | 'list' | 'outline';

  /** 打开文件夹并加载树 */
  openFolder: (path: string) => Promise<void>;
  /** 刷新当前文件夹树 */
  refreshTree: () => Promise<void>;
  /** 关闭当前文件夹 */
  closeFolder: () => void;
  /** 切换目录的展开状态 */
  toggleDir: (path: string) => void;
  /** 在树中选择文件 */
  selectFile: (path: string | null) => void;
  /** 在树中选择目录 */
  selectDir: (path: string | null) => void;
  /** 在文件树中定位文件：展开所有父目录 + 选中文件 */
  revealFile: (filePath: string) => void;
  /** 标记用户刚执行了文件操作，以便监视器可以跳过树刷新 */
  notifyUserOp: () => void;
  /** 设置文件树视图模式 */
  setViewMode: (mode: 'tree' | 'list' | 'outline') => void;
}

export const useFileTreeStore = create<FileTreeState>()((set, get) => ({
  rootPath: null,
  tree: [],
  expandedDirs: new Set<string>(),
  selectedFile: null,
  selectedDir: null,
  isLoading: false,
  lastUserOpTimestamp: 0,
  viewMode: 'tree',

  openFolder: async (path: string) => {
    set({ isLoading: true });
    try {
      const tree = await fileService.listDirectory(path);
      set({
        rootPath: path,
        tree,
        expandedDirs: new Set<string>(),
        selectedFile: null,
        selectedDir: null,
        isLoading: false,
      });
      // 同步会话快照：记录上次打开的根文件夹
      useSessionStore.getState().setLastFolder(path);
    } catch (err) {
      console.error('Failed to open folder:', err);
      set({ isLoading: false });
    }
  },

  refreshTree: async () => {
    const { rootPath } = get();
    if (!rootPath) return;

    set({ isLoading: true });
    try {
      const tree = await fileService.listDirectory(rootPath);
      set({ tree, isLoading: false });
    } catch (err) {
      console.error('Failed to refresh tree:', err);
      set({ isLoading: false });
    }
  },

  closeFolder: () => {
    set({
      rootPath: null,
      tree: [],
      expandedDirs: new Set<string>(),
      selectedFile: null,
      selectedDir: null,
    });
    // 用户主动关闭文件夹 → 清空会话快照中的文件夹
    useSessionStore.getState().setLastFolder(null);
  },

  toggleDir: (path: string) => {
    set((state) => {
      const newExpanded = new Set(state.expandedDirs);
      if (newExpanded.has(path)) {
        newExpanded.delete(path);
      } else {
        newExpanded.add(path);
      }
      return { expandedDirs: newExpanded, selectedDir: path, selectedFile: null };
    });
  },

  selectFile: (path: string | null) => {
    set({ selectedFile: path, selectedDir: null });
  },

  selectDir: (path: string | null) => {
    set({ selectedDir: path });
  },

  revealFile: (filePath: string) => {
    const { rootPath, expandedDirs } = get();
    if (!rootPath || !filePath.startsWith(rootPath)) {
      // 文件不在当前根目录下，仅选中
      set({ selectedFile: filePath, selectedDir: null });
      return;
    }

    // 计算文件路径与根路径之间的所有中间目录
    const sep = filePath.includes('/') ? '/' : '\\';
    const relativePart = filePath.slice(rootPath.length).replace(/^[/\\]/, '');
    const segments = relativePart.split(sep);
    // 去掉最后一个（文件名），只保留目录部分
    segments.pop();

    const newExpanded = new Set(expandedDirs);
    let current = rootPath;
    for (const seg of segments) {
      current = current + sep + seg;
      newExpanded.add(current);
    }

    set({
      expandedDirs: newExpanded,
      selectedFile: filePath,
      selectedDir: null,
    });
  },

  notifyUserOp: () => {
    set({ lastUserOpTimestamp: Date.now() });
  },

  setViewMode: (mode) => {
    set({ viewMode: mode });
  },
}));
