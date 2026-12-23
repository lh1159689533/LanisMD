import { cn } from '@/utils/cn';
import { Sidebar } from './Sidebar';
import { StatusBar } from './StatusBar';
import { WelcomeScreen } from './WelcomeScreen';
import { AiChatPanel } from '@/components/ai-chat/AiChatPanel';
import { CommentPanel } from '@/components/comment/CommentPanel';
import { EditorCore } from '@/editor/components/EditorCore';
import { FloatingOutline } from '@/components/editor/FloatingOutline';
import { GitDiffPanel } from '@/components/git/GitDiffPanel';
import { VersionHistoryPanel } from '@/components/version/VersionHistoryPanel';
import { CommitDialog } from '@/components/git/CommitDialog';
import { CloneDialog } from '@/components/git/CloneDialog';
import { useVersionStore } from '@/stores/version-store';
import { useFileStore } from '@/stores/file-store';
import { useSettingsStore } from '@/stores/settings-store';
import { useEditorStore } from '@/stores/editor-store';
import { useUIStore } from '@/stores/ui-store';
import { useGitStore } from '@/stores/git-store';
import { useCommentStore } from '@/stores/comment-store';
import { usePluginStore } from '@/stores/plugin-store';
import { ThemeMarketPreview } from '@/components/plugins/ThemeMarketPreview';

export function MainLayout() {
  const currentFile = useFileStore((s) => s.currentFile);
  const sidebarPosition = useSettingsStore((s) => s.config.sidebar.position);
  const typewriterMode = useEditorStore((s) => s.typewriterMode);
  const editorMode = useEditorStore((s) => s.mode);
  const commentPanelOpen = useCommentStore((s) => s.panelOpen);
  const aiChatOpen = useUIStore((s) => s.aiChatOpen);
  const sidebarPanel = useUIStore((s) => s.sidebarPanel);
  const aiOn = useSettingsStore((s) => s.config.ai?.enabled !== false);
  // 悬浮大纲开关：默认开启，关闭时不渲染悬浮大纲
  const showFloatingOutline = useSettingsStore(
    (s) => s.config.editor?.showFloatingOutline !== false,
  );
  // 查看 Git diff 时覆盖编辑区；编辑器保持挂载以保留滚动位置与撤销历史
  const showDiff = useGitStore((s) => s.diffTarget !== null);
  const versionOpen = useVersionStore((s) => s.open);
  // 插件市场：当前在主内容区预览的主题
  const previewingId = usePluginStore((s) => s.previewingId);
  const marketPlugins = usePluginStore((s) => s.marketPlugins);
  const previewPlugin =
    sidebarPanel === 'plugins'
      ? marketPlugins.find((p) => p.id === previewingId) ?? null
      : null;
  // 主题预览与 Git diff / 版本历史一样覆盖编辑区
  const overlayOpen = showDiff || versionOpen || previewPlugin !== null;

  return (
    <div className={cn('flex min-h-0 flex-1', sidebarPosition === 'right' && 'flex-row-reverse')}>
      <Sidebar />
      <div className="editor-container relative flex min-w-0 flex-1 flex-col">
        <div className="relative flex min-h-0 flex-1">
          <div className="relative flex min-h-0 min-w-0 flex-1">
            <div
              className={cn(
                'editor-content min-h-0 flex-1 overflow-auto bg-[var(--lanismd-editor-bg)]',
                typewriterMode && 'lanismd-typewriter-active',
                overlayOpen && 'hidden',
              )}
            >
              {currentFile ? <EditorCore /> : <WelcomeScreen />}
            </div>
            {!overlayOpen && currentFile && showFloatingOutline && <FloatingOutline />}
            {showDiff ? (
              <GitDiffPanel />
            ) : versionOpen ? (
              <VersionHistoryPanel />
            ) : (
              previewPlugin && <ThemeMarketPreview manifest={previewPlugin} />
            )}
          </div>
          {!overlayOpen && currentFile && editorMode === 'wysiwyg' && commentPanelOpen && (
            <CommentPanel />
          )}
          {aiOn && aiChatOpen && <AiChatPanel />}
        </div>
        <StatusBar />
      </div>
      <CommitDialog />
      <CloneDialog />
    </div>
  );
}
