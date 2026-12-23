import { useCallback, useRef, useEffect } from 'react';
import {
  RiSearchLine,
  RiFolderLine,
  RiSettings3Line,
  RiHistoryLine,
  RiPulseLine,
  RiStore2Line,
} from 'react-icons/ri';
import { VscSourceControl } from 'react-icons/vsc';
import { useUIStore } from '@/stores/ui-store';
import { useFileStore } from '@/stores/file-store';
import { useResizable } from '@/hooks/useResizable';
import { ResizeHandle } from '@/components/common/ResizeHandle';
import { cn } from '@/utils/cn';
import { withShortcut } from '@/utils/shortcut';
import { FileTree } from './FileTree';
import { SearchPanel } from './SearchPanel';
import { RecentFoldersPanel } from './RecentFolders';
import { ChangesPanel } from '@/components/git/ChangesPanel';
import { HistoryPanel } from '@/components/git/HistoryPanel';
import { PluginMarketPanel } from '@/components/plugins/PluginMarketPanel';
import { useGitStore } from '@/stores/git-store';
import { useFileTreeStore } from '@/stores/file-tree-store';
import { useRecentFoldersStore } from '@/stores/recent-folders-store';
import { fileService } from '@/services/tauri';

import '../../styles/layout/sidebar.css';

const MIN_SIDEBAR_WIDTH = 150;
const MAX_SIDEBAR_WIDTH = 500;

export function Sidebar() {
  const {
    sidebarOpen,
    sidebarPanel,
    sidebarWidth,
    toggleSidebar,
    collapseSidebar,
    expandSidebar,
    setSidebarPanel,
    setSidebarWidth,
  } = useUIStore();
  const openSettings = useUIStore((s) => s.openSettings);
  const recentFoldersOpen = useUIStore((s) => s.recentFoldersOpen);
  const toggleRecentFolders = useUIStore((s) => s.toggleRecentFolders);
  const registerRecentFoldersTriggerEl = useUIStore((s) => s.registerRecentFoldersTriggerEl);
  const unregisterRecentFoldersTriggerEl = useUIStore(
    (s) => s.unregisterRecentFoldersTriggerEl,
  );
  const openFolder = useFileTreeStore((s) => s.openFolder);
  const addRecentFolder = useRecentFoldersStore((s) => s.addRecentFolder);
  const setRecentFoldersOpen = useUIStore((s) => s.setRecentFoldersOpen);
  // Git 视图仅在 Git 仓库中显示
  const isGitRepo = useGitStore((s) => s.repo !== null);
  const gitChangesCount = useGitStore((s) => s.changes.length);

  const contentPanelRef = useRef<HTMLDivElement>(null);
  const innerPanelRef = useRef<HTMLDivElement>(null);
  const recentFoldersBtnRef = useRef<HTMLButtonElement>(null);

  // 注册「最近打开」按钮 DOM 到全局，供浮层 outside-click 排除使用
  useEffect(() => {
    const el = recentFoldersBtnRef.current;
    if (!el) return;
    registerRecentFoldersTriggerEl(el);
    return () => unregisterRecentFoldersTriggerEl(el);
  }, [registerRecentFoldersTriggerEl, unregisterRecentFoldersTriggerEl]);

  // 计算 iconBar 宽度的辅助函数（用于 calcWidth）
  const getIconBarWidth = useCallback(() => {
    return (
      contentPanelRef.current?.parentElement
        ?.querySelector('.sidebar-icon-bar')
        ?.getBoundingClientRect().width ?? 36
    );
  }, []);

  // 使用通用的 resize Hook
  const { isDragging, resizerRef, handleMouseDown, handleResizerMouseMove } = useResizable({
    width: sidebarWidth,
    minWidth: MIN_SIDEBAR_WIDTH,
    maxWidth: MAX_SIDEBAR_WIDTH,
    calcWidth: useCallback(
      (clientX: number) => clientX - getIconBarWidth(),
      [getIconBarWidth],
    ),
    onWidthChange: useCallback(
      (w: number) => {
        if (w === 0) {
          // 折叠态
          if (contentPanelRef.current) {
            contentPanelRef.current.style.width = '0px';
          }
        } else {
          // 正常拖拽
          const displayWidth = Math.max(MIN_SIDEBAR_WIDTH, w);
          if (contentPanelRef.current) {
            contentPanelRef.current.style.width = `${w}px`;
          }
          if (innerPanelRef.current) {
            innerPanelRef.current.style.width = `${displayWidth}px`;
          }
        }
      },
      [],
    ),
    onCollapse: useCallback(() => {
      if (sidebarOpen) {
        collapseSidebar(MIN_SIDEBAR_WIDTH);
      }
    }, [sidebarOpen, collapseSidebar]),
    onCommit: useCallback(
      (w: number) => {
        if (!sidebarOpen) {
          expandSidebar(w);
        } else {
          setSidebarWidth(w);
        }
        if (contentPanelRef.current) {
          contentPanelRef.current.style.width = `${w}px`;
        }
        if (innerPanelRef.current) {
          innerPanelRef.current.style.width = `${w}px`;
        }
      },
      [sidebarOpen, expandSidebar, setSidebarWidth],
    ),
  });

  const contentWidth = sidebarOpen ? sidebarWidth : 0;

  /** 从最近打开列表切换到某个文件夹（浮层提升到 Sidebar 后，此逻辑也从 FileTree 上移） */
  const handleSwitchToFolder = useCallback(
    async (folderPath: string) => {
      const rootPath = useFileTreeStore.getState().rootPath;
      if (folderPath === rootPath) return;

      // 切换文件夹前处理未保存的更改
      const current = useFileStore.getState().currentFile;
      if (current?.isDirty) {
        if (current.filePath) {
          try {
            await fileService.writeFile({
              path: current.filePath,
              content: current.content,
              encoding: current.encoding,
              versionSource: 'manual',
              versionForce: true,
            });
            useFileStore.getState().markSaved();
          } catch (err) {
            console.error('Failed to auto-save before switching folder:', err);
          }
        }
      }

      await openFolder(folderPath);
      addRecentFolder(folderPath);
      // 切换文件夹后关闭当前已打开的文件（文件属于旧文件夹）
      useFileStore.getState().closeFile();
    },
    [openFolder, addRecentFolder],
  );

  /**
   * 图标栏点击处理（VSCode 交互）：
   * - 点击当前已激活的视图图标：折叠侧边栏
   * - 点击其它图标：切换到对应面板并确保侧边栏展开
   */
  const handleIconClick = useCallback(
    (panel: 'files' | 'search' | 'changes' | 'history' | 'plugins') => {
      const state = useUIStore.getState();
      if (state.sidebarOpen && state.sidebarPanel === panel) {
        toggleSidebar();
      } else {
        setSidebarPanel(panel);
      }
    },
    [toggleSidebar, setSidebarPanel],
  );

  return (
    <div className={cn('sidebar', !sidebarOpen && 'collapsed')}>
      {/* 图标栏 */}
      <div className="sidebar-icon-bar">
        <button
          onClick={() => handleIconClick('files')}
          className={cn('sidebar-icon-btn', sidebarPanel === 'files' && 'active')}
          title="文件树"
        >
          <RiFolderLine size={16} />
        </button>
        <button
          onClick={() => handleIconClick('search')}
          className={cn('sidebar-icon-btn', sidebarPanel === 'search' && 'active')}
          title={withShortcut('搜索', 'toggleGlobalSearch')}
        >
          <RiSearchLine size={16} />
        </button>
        {/* 插件市场 */}
        <button
          onClick={() => handleIconClick('plugins')}
          className={cn('sidebar-icon-btn', sidebarPanel === 'plugins' && 'active')}
          title="插件市场"
        >
          <RiStore2Line size={16} />
        </button>
        {isGitRepo && (
          <>
            <button
              onClick={() => handleIconClick('changes')}
              className={cn('sidebar-icon-btn relative', sidebarPanel === 'changes' && 'active')}
              title="更改"
            >
              <VscSourceControl size={16} />
              {gitChangesCount > 0 && (
                <span className="sidebar-icon-badge">
                  {gitChangesCount > 99 ? '99+' : gitChangesCount}
                </span>
              )}
            </button>
            <button
              onClick={() => handleIconClick('history')}
              className={cn('sidebar-icon-btn', sidebarPanel === 'history' && 'active')}
              title="提交历史"
            >
              <RiPulseLine size={16} />
            </button>
          </>
        )}

        {/* 最近打开的文件夹 - 置底，紧贴设置按钮上方 */}
        <button
          ref={recentFoldersBtnRef}
          onClick={toggleRecentFolders}
          className={cn('sidebar-icon-btn', 'toggle-btn', recentFoldersOpen && 'active')}
          title="最近打开的文件夹"
        >
          <RiHistoryLine size={16} />
        </button>
        {/* 设置 */}
        <button
          onClick={() => openSettings('general')}
          className="sidebar-icon-btn"
          title={withShortcut('设置', 'openSettings')}
        >
          <RiSettings3Line size={16} />
        </button>
      </div>

      {/* 内容面板 */}
      <div
        ref={contentPanelRef}
        className={cn('sidebar-content', isDragging && 'no-transition')}
        style={{ width: `${contentWidth}px` }}
      >
        <div
          ref={innerPanelRef}
          className={cn(
            'sidebar-content-inner',
            ['files', 'changes', 'history', 'plugins'].includes(sidebarPanel) && 'files-panel',
          )}
          style={{ width: `${sidebarWidth}px` }}
        >
          {sidebarPanel === 'files' && <FileTree />}
          {sidebarPanel === 'search' && <SearchPanel />}
          {sidebarPanel === 'changes' && isGitRepo && <ChangesPanel />}
          {sidebarPanel === 'history' && isGitRepo && <HistoryPanel />}
          {sidebarPanel === 'plugins' && <PluginMarketPanel />}
        </div>

        {/* 最近打开的文件夹浮层 — 提升到 Sidebar 层级，不依赖当前面板 */}
        {recentFoldersOpen && (
          <RecentFoldersPanel
            containerRef={contentPanelRef}
            onClose={() => setRecentFoldersOpen(false)}
            onSwitchFolder={handleSwitchToFolder}
          />
        )}
      </div>

      {/* 拖拽调整宽度 */}
      <ResizeHandle
        elRef={resizerRef}
        isDragging={isDragging}
        onMouseDown={handleMouseDown}
        onMouseMove={handleResizerMouseMove}
        className="sidebar-resizer-position"
      />
    </div>
  );
}
