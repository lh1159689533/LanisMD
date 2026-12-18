/**
 * 版本历史状态管理：面板开关、版本列表、选中内容、恢复与固定删除操作
 *
 * @changelog
 * | 版本   | 变更说明                                 | 关联                                      |
 * | v1.0.0 | 初始实现：打开面板、加载版本、恢复/固定/删除 | REQ: 版本历史产品需求方案 TECH: Zustand 状态 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { create } from 'zustand';
import { fileService } from '@/services/tauri';
import { versionService } from '@/services/tauri/version-service';
import { notifySelfWrite } from '@/hooks/useFileWatcher';
import { useFileStore } from './file-store';
import { useGitStore } from './git-store';
import { useUIStore } from './ui-store';
import { formatVersionDateTime, versionErrorMessage } from '@/utils/version';
import type { VersionMeta } from '@/types/version';

export type VersionDiffLayout = 'split' | 'unified';

const LAYOUT_STORAGE_KEY = 'lanismd:version-diff-layout';

function readLayout(): VersionDiffLayout {
  try {
    const value = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (value === 'split' || value === 'unified') return value;
  } catch {
    // 忽略 localStorage 不可用场景
  }
  return 'split';
}

function toast(type: 'info' | 'success' | 'warning' | 'error', message: string): void {
  useUIStore.getState().addToast({
    type,
    message,
    duration: type === 'error' || type === 'warning' ? 0 : 2500,
  });
}

interface VersionState {
  open: boolean;
  filePath: string | null;
  fileName: string;
  versions: VersionMeta[];
  loading: boolean;
  error: string | null;
  selectedId: string | null;
  selectedContent: string | null;
  contentLoading: boolean;
  contentError: string | null;
  /** 与历史版本对比的当前内容基准 */
  baselineContent: string;
  /** 落盘失败时，基准为磁盘内容 */
  baselineNotice: boolean;
  layout: VersionDiffLayout;
  /** 恢复/固定/删除等写操作进行中 */
  busy: boolean;

  openPanel: (filePath: string, fileName: string) => Promise<void>;
  closePanel: () => void;
  togglePanel: (filePath: string, fileName: string) => Promise<void>;
  refresh: () => Promise<void>;
  selectVersion: (versionId: string) => Promise<void>;
  setLayout: (layout: VersionDiffLayout) => void;
  togglePin: (versionId: string) => Promise<void>;
  deleteVersion: (versionId: string) => Promise<void>;
  restoreVersion: (versionId: string) => Promise<boolean>;
}

let listSeq = 0;
let contentSeq = 0;

/** 打开面板前把当前未保存内容落盘，保证「当前内容」与编辑器所见一致 */
async function resolveBaseline(filePath: string): Promise<{
  baselineContent: string;
  baselineNotice: boolean;
}> {
  let baselineNotice = false;
  const current = useFileStore.getState().currentFile;
  if (current?.filePath === filePath) {
    if (current.isDirty) {
      try {
        await fileService.writeFile({
          path: current.filePath,
          content: current.content,
          encoding: current.encoding,
          versionSource: 'manual',
          versionForce: true,
        });
        useFileStore.getState().markSaved();
        notifySelfWrite();
      } catch (err) {
        console.error('[version] 打开版本历史前保存失败:', err);
        baselineNotice = true;
      }
    }
    const after = useFileStore.getState().currentFile;
    if (!after || after.filePath !== filePath) return { baselineContent: '', baselineNotice };
    return {
      baselineContent: baselineNotice ? after.lastSavedContent : after.content,
      baselineNotice,
    };
  }

  try {
    const result = await fileService.readFile({ path: filePath, encoding: 'utf-8' });
    return { baselineContent: result.content, baselineNotice: false };
  } catch (err) {
    console.error('[version] 读取对比基准失败:', err);
    return { baselineContent: '', baselineNotice: true };
  }
}

export const useVersionStore = create<VersionState>()((set, get) => ({
  open: false,
  filePath: null,
  fileName: '',
  versions: [],
  loading: false,
  error: null,
  selectedId: null,
  selectedContent: null,
  contentLoading: false,
  contentError: null,
  baselineContent: '',
  baselineNotice: false,
  layout: readLayout(),
  busy: false,

  openPanel: async (filePath, fileName) => {
    if (!filePath) return;
    if (get().open && get().filePath === filePath) return;
    useGitStore.getState().closeDiff();

    set({
      open: true,
      filePath,
      fileName,
      versions: [],
      loading: true,
      error: null,
      selectedId: null,
      selectedContent: null,
      contentLoading: false,
      contentError: null,
      baselineContent: '',
      baselineNotice: false,
      busy: false,
    });

    const { baselineContent, baselineNotice } = await resolveBaseline(filePath);
    if (!get().open || get().filePath !== filePath) return;
    set({ baselineContent, baselineNotice });
    await get().refresh();
  },

  closePanel: () => {
    listSeq += 1;
    contentSeq += 1;
    set({
      open: false,
      filePath: null,
      fileName: '',
      versions: [],
      loading: false,
      error: null,
      selectedId: null,
      selectedContent: null,
      contentLoading: false,
      contentError: null,
      baselineContent: '',
      baselineNotice: false,
      busy: false,
    });
  },

  togglePanel: async (filePath, fileName) => {
    if (get().open) {
      get().closePanel();
    } else {
      await get().openPanel(filePath, fileName);
    }
  },

  refresh: async () => {
    const { filePath } = get();
    if (!filePath) return;
    const seq = ++listSeq;
    set({ loading: true, error: null });
    try {
      const versions = await versionService.list(filePath);
      if (seq !== listSeq || !get().open || get().filePath !== filePath) return;
      set({ versions, loading: false });
      const currentSelected = get().selectedId;
      const stillExists = currentSelected
        ? versions.some((v) => v.id === currentSelected)
        : false;
      if (stillExists && currentSelected) {
        // 已加载的版本内容不变，无需重新读取
        return;
      }
      const firstId = versions[0]?.id ?? null;
      if (firstId) {
        await get().selectVersion(firstId);
      } else {
        contentSeq += 1;
        set({
          selectedId: null,
          selectedContent: null,
          contentLoading: false,
          contentError: null,
        });
      }
    } catch (err) {
      if (seq !== listSeq) return;
      set({
        loading: false,
        error: versionErrorMessage(err),
        versions: [],
        selectedId: null,
        selectedContent: null,
      });
    }
  },

  selectVersion: async (versionId) => {
    const { filePath } = get();
    if (!filePath) return;
    if (get().selectedId === versionId && get().selectedContent !== null) return;
    const seq = ++contentSeq;
    set({
      selectedId: versionId,
      selectedContent: null,
      contentLoading: true,
      contentError: null,
    });
    try {
      const content = await versionService.read(filePath, versionId);
      if (
        seq !== contentSeq ||
        !get().open ||
        get().filePath !== filePath ||
        get().selectedId !== versionId
      ) {
        return;
      }
      set({ selectedContent: content, contentLoading: false });
    } catch (err) {
      if (seq !== contentSeq) return;
      set({
        contentLoading: false,
        contentError: versionErrorMessage(err),
      });
    }
  },

  setLayout: (layout) => {
    try {
      localStorage.setItem(LAYOUT_STORAGE_KEY, layout);
    } catch {
      // 忽略 localStorage 不可用场景
    }
    set({ layout });
  },

  togglePin: async (versionId) => {
    const { filePath, versions, busy } = get();
    if (!filePath || busy) return;
    const target = versions.find((v) => v.id === versionId);
    if (!target) return;
    set({ busy: true });
    try {
      const nextPinned = !target.pinned;
      await versionService.setPinned(filePath, versionId, nextPinned);
      if (get().filePath !== filePath) return;
      set({
        busy: false,
        versions: get().versions.map((v) =>
          v.id === versionId ? { ...v, pinned: nextPinned } : v,
        ),
      });
    } catch (err) {
      set({ busy: false });
      toast('error', `操作失败：${versionErrorMessage(err)}`);
    }
  },

  deleteVersion: async (versionId) => {
    const { filePath, busy } = get();
    if (!filePath || busy) return;
    set({ busy: true });
    try {
      await versionService.delete(filePath, versionId);
      if (get().filePath !== filePath) return;
      if (get().selectedId === versionId) {
        contentSeq += 1;
        set({ selectedId: null, selectedContent: null, contentError: null });
      }
      set({ busy: false });
      await get().refresh();
    } catch (err) {
      set({ busy: false });
      toast('error', `删除失败：${versionErrorMessage(err)}`);
    }
  },

  restoreVersion: async (versionId) => {
    const { filePath, busy, versions } = get();
    if (!filePath || busy) return false;
    const target = versions.find((v) => v.id === versionId);
    if (!target) return false;
    set({ busy: true });
    try {
      const result = await versionService.restore(filePath, versionId);
      notifySelfWrite();

      const fileStore = useFileStore.getState();
      if (fileStore.currentFile?.filePath === filePath) {
        fileStore.reloadContent(result.content);
        useFileStore.getState().markSaved();
      }
      if (get().filePath !== filePath) {
        set({ busy: false });
        return true;
      }
      set({
        baselineContent: result.content,
        baselineNotice: false,
        busy: false,
      });
      await get().refresh();
      // 刷新后选中最新一条（恢复前留档），便于查看完整时间线
      const newestId = get().versions[0]?.id ?? null;
      if (newestId) await get().selectVersion(newestId);
      toast('success', `已恢复到 ${formatVersionDateTime(target.createdAt)} 的版本`);
      return true;
    } catch (err) {
      set({ busy: false });
      toast('error', `恢复失败：${versionErrorMessage(err)}`);
      return false;
    }
  },
}));

// 切换文件时关闭版本历史面板，避免展示旧文件的版本
useFileStore.subscribe((state, prev) => {
  const pathChanged = state.currentFile?.filePath !== prev.currentFile?.filePath;
  if (pathChanged && useVersionStore.getState().open) {
    useVersionStore.getState().closePanel();
  }
});

// 打开 Git diff 面板时关闭版本历史面板，两个覆盖层互斥
useGitStore.subscribe((state, prev) => {
  if (state.diffTarget && !prev.diffTarget && useVersionStore.getState().open) {
    useVersionStore.getState().closePanel();
  }
});
