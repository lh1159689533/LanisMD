import { lazy, Suspense, useCallback, useEffect, useRef } from 'react';
import { TitleBar } from './components/layout/TitleBar';
import { MainLayout } from './components/layout/MainLayout';
import { BrowserLayout } from './components/layout/BrowserLayout';
import { BoardFullscreen } from './components/board/BoardFullscreen';
import { BOARD_FULLSCREEN_ROUTE } from './editor/plugins/board-block/fullscreen/protocol';
import { SettingsDialog } from './components/settings/SettingsDialog';
import { QuickOpen } from './components/quick-open/QuickOpen';
import { ToastContainer } from './components/common/ToastContainer';
import { LinkConfirmDialog } from './components/common/LinkConfirmDialog';
import { DeleteConfirmDialog } from './components/common/DeleteConfirmDialog';
import { useUIStore } from './stores/ui-store';
import { useSearchStore } from './stores/search-store';
import { useEditorStore } from './stores/editor-store';
import { useAiStore } from './stores/ai-store';
import { useGitAutomation } from './hooks/useGitAutomation';
import { useMcpBridge } from './hooks/useMcpBridge';
import { useSettingsStore } from './stores/settings-store';
import { useSessionStore } from './stores/session-store';
import { useFileStore } from './stores/file-store';
import { useFileTreeStore } from './stores/file-tree-store';
import { fileService } from './services/tauri';
import { useTheme } from './hooks/useTheme';
import { useFile } from './hooks/useFile';
import { useAutoSave } from './hooks/useAutoSave';
import { useShortcuts, IS_MAC } from './hooks/useShortcuts';
import { useSystemIntegration, type SystemActions } from './hooks/useSystemIntegration';
import { useOpenFolder } from './hooks/useOpenFolder';
import { useFileWatcher } from './hooks/useFileWatcher';
import { useVersionHistory } from './hooks/useVersionHistory';
import { useVersionStore } from './stores/version-store';
import { useBrowserFile } from './hooks/useBrowserFile';
import { cn } from './utils/cn';
import { isTauri } from './utils/platform';

// 预览窗口专用组件，按需懒加载：
// 避免把 @open-file-viewer（及其重型依赖 three/pdfjs-dist/xlsx/heic2any 等）
// 打进主窗口 bundle，降低 vite build 的内存峰值并缩小首屏体积
const FilePreview = lazy(() =>
  import('./components/preview/FilePreview').then((m) => ({ default: m.FilePreview })),
);

// Check platform once at module level
const IS_TAURI = isTauri();

// 检测当前是否为预览窗口（通过 URL 路径判断）
const IS_PREVIEW_WINDOW = window.location.pathname === '/preview';

// 检测当前是否为画板全屏窗口
const IS_BOARD_FULLSCREEN_WINDOW = window.location.pathname === BOARD_FULLSCREEN_ROUTE;

/**
 * Tauri desktop app mode
 */
function TauriApp() {
  const { settingsOpen } = useUIStore();
  const toggleSidebar = useUIStore((s) => s.toggleSidebar);
  const setSidebarPanel = useUIStore((s) => s.setSidebarPanel);
  const openSettings = useUIStore((s) => s.openSettings);
  const openCommandPalette = useUIStore((s) => s.openCommandPalette);
  const toggleImmersiveReading = useUIStore((s) => s.toggleImmersiveReading);
  const { openFileFromDisk, newFile } = useFile();
  const { openLocalFolder } = useOpenFolder();
  const { notifySelfWrite } = useFileWatcher();
  const { saveNow } = useAutoSave({ onAfterSave: notifySelfWrite });

  // 切换大纲视图：大纲现为文件树的第三种视图模式。
  // 已在文件树大纲视图且侧边栏展开时折叠侧边栏，否则切到文件树 + 大纲视图。
  const toggleOutline = useCallback(() => {
    const state = useUIStore.getState();
    const treeState = useFileTreeStore.getState();
    const isOutlineActive =
      state.sidebarOpen && state.sidebarPanel === 'files' && treeState.viewMode === 'outline';

    if (isOutlineActive) {
      state.toggleSidebar();
    } else {
      setSidebarPanel('files');
      useFileTreeStore.getState().setViewMode('outline');
    }
  }, [setSidebarPanel]);

  const toggleSearch = useSearchStore((s) => s.toggleSearch);
  const toggleTypewriterMode = useEditorStore((s) => s.toggleTypewriterMode);

  // 切换全局搜索：与大纲面板一致——已在搜索面板则关闭侧边栏，否则切到搜索面板
  const toggleGlobalSearch = useCallback(() => {
    const state = useUIStore.getState();
    if (state.sidebarOpen && state.sidebarPanel === 'search') {
      state.toggleSidebar();
    } else {
      setSidebarPanel('search');
    }
  }, [setSidebarPanel]);

  // 版本历史：同步捕获配置并在启动空闲/每日执行清理
  useVersionHistory();

  const openVersionHistory = useCallback(() => {
    const current = useFileStore.getState().currentFile;
    if (!current?.filePath) {
      useUIStore.getState().addToast({
        type: 'info',
        message: '保存为文件后开始记录版本',
        duration: 2500,
      });
      return;
    }
    void useVersionStore.getState().togglePanel(current.filePath, current.fileName);
  }, []);

  // 键盘快捷键与原生菜单共用同一批界面动作。macOS 下加速键由原生菜单接管，
  // WebView 不再重复监听；其它平台与浏览器模式仍走 WebView 快捷键。
  const systemActions: SystemActions = {
    onNewFile: newFile,
    onOpenFile: openFileFromDisk,
    onOpenFolder: openLocalFolder,
    onSaveFile: saveNow,
    onVersionHistory: openVersionHistory,
    onQuickOpen: openCommandPalette,
    onOpenSettings: () => openSettings('general'),
    onToggleSearch: toggleSearch,
    onToggleGlobalSearch: toggleGlobalSearch,
    onToggleSidebar: toggleSidebar,
    onToggleOutline: toggleOutline,
    onToggleTypewriterMode: toggleTypewriterMode,
    onToggleImmersive: toggleImmersiveReading,
  };

  useShortcuts(systemActions, IS_TAURI && IS_MAC);
  useSystemIntegration(systemActions);

  // 启动时读取一次 AI 配置文件（旧版配置在此时自动迁移）
  const refreshConfig = useAiStore((s) => s.refreshConfig);
  useEffect(() => {
    void refreshConfig();
  }, [refreshConfig]);

  // Git：挂载仓库、自动同步、空闲自动提交
  useGitAutomation();

  // MCP 联动：向 `lanismd mcp` 同步当前文件夹与编辑状态，响应外部 AI 的文档变更
  useMcpBridge();

  // 启动时恢复上次会话（仅当 settings.restoreSession 为 true）
  // 使用 ref 守卫，确保 StrictMode/HMR 下也只执行一次
  const sessionRestoredRef = useRef(false);
  useEffect(() => {
    if (sessionRestoredRef.current) return;
    sessionRestoredRef.current = true;

    const { restoreSession } = useSettingsStore.getState().config;
    if (!restoreSession) return;

    const { lastFolderPath, lastFilePath } = useSessionStore.getState();

    void (async () => {
      // 恢复文件夹（失败则清空对应快照，避免下次启动继续报错）
      if (lastFolderPath) {
        try {
          await useFileTreeStore.getState().openFolder(lastFolderPath);
        } catch (err) {
          console.error('[restoreSession] failed to restore folder:', err);
          useSessionStore.getState().setLastFolder(null);
        }
      }

      // 恢复文件
      if (lastFilePath) {
        try {
          const result = await fileService.readFile({
            path: lastFilePath,
            encoding: 'utf-8',
          });
          const fileName =
            lastFilePath.split('/').pop() ?? lastFilePath.split('\\').pop() ?? 'Unknown';
          useFileStore
            .getState()
            .openFile(lastFilePath, result.content, result.encoding ?? 'utf-8', fileName);
        } catch (err) {
          console.error('[restoreSession] failed to restore file:', err);
          useSessionStore.getState().setLastFile(null);
        }
      }
    })();
  }, []);

  useEffect(() => {
    // 全局禁用 WebView 默认右键菜单（Reload / Inspect Element 等）
    // 应用内自定义右键菜单通过 React 事件处理器独立注册，不受影响
    const callback = (event: MouseEvent) => {
      event.preventDefault();
    };
    window.addEventListener('contextmenu', callback);

    return () => {
      window.removeEventListener('contextmenu', callback);
    };
  }, []);

  return (
    <div className="lanis-app flex h-screen flex-col">
      <TitleBar onNewFile={newFile} onOpenFile={openFileFromDisk} />
      <MainLayout />
      {settingsOpen && <SettingsDialog />}
      <QuickOpen />
      <ToastContainer />
      <LinkConfirmDialog />
      <DeleteConfirmDialog />
    </div>
  );
}

/**
 * Browser mode - simplified editor only
 */
function BrowserApp() {
  useBrowserFile();

  return (
    <>
      <BrowserLayout />
      <LinkConfirmDialog />
      <DeleteConfirmDialog />
    </>
  );
}

export default function App() {
  useTheme();

  // 预览窗口：直接渲染 FilePreview 组件，不加载主应用
  if (IS_PREVIEW_WINDOW) {
    return (
      <Suspense fallback={null}>
        <FilePreview />
      </Suspense>
    );
  }

  // 画板全屏窗口：直接渲染独立画板，不加载主应用
  if (IS_BOARD_FULLSCREEN_WINDOW) {
    return <BoardFullscreen />;
  }

  return (
    <div
      className={cn(
        'overflow-hidden bg-white text-slate-900',
        'dark:bg-[#1a1b26] dark:text-slate-100',
      )}
    >
      {IS_TAURI ? <TauriApp /> : <BrowserApp />}
    </div>
  );
}
