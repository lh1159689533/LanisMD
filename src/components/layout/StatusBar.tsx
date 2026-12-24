import { useState, useRef, useEffect, useCallback } from 'react';
import {
  RiFileTextLine,
  RiSunLine,
  RiMoonLine,
  RiComputerLine,
  RiCodeSSlashLine,
  RiEyeLine,
  RiPaletteLine,
  RiHistoryLine,
} from 'react-icons/ri';
import { AiIcon } from '@/components/common/AiIcon';
import { GitStatusItems } from '@/components/git/GitStatusItems';
import { TbLeaf, TbSnowflake, TbBookOff, TbBook } from 'react-icons/tb';
import { useEditorStore } from '@/stores/editor-store';
import { useSettingsStore } from '@/stores/settings-store';
import { useFileStore } from '@/stores/file-store';
import { useFileTreeStore } from '@/stores/file-tree-store';
import { useUIStore } from '@/stores/ui-store';
import { useAiChatStore } from '@/stores/ai-chat-store';
import { useVersionStore } from '@/stores/version-store';
import {
  BUILTIN_THEME_LIST,
  isCustomTheme,
  getCustomThemeId,
  type BuiltinTheme,
  type ThemeInfo,
} from '@/types/config';
import type { ThemeMode } from '@/types';
import { usePluginStore } from '@/stores/plugin-store';
import { partitionInstalledThemes } from '@/utils/installed-theme';
import { cn } from '@/utils/cn';
import { toggleImmersiveReading } from '@/utils/immersive-reading';

// 内置主题图标映射
const BUILTIN_THEME_ICONS: Record<BuiltinTheme | 'system', React.ReactNode> = {
  system: <RiComputerLine size={13} />,
  light: <RiSunLine size={13} />,
  dark: <RiMoonLine size={13} />,
  sepia: <TbLeaf size={13} />,
  nord: <TbSnowflake size={13} />,
};

/**
 * 获取当前主题的图标
 */
function getThemeIcon(theme: ThemeMode): React.ReactNode {
  if (isCustomTheme(theme)) {
    return <RiPaletteLine size={13} />;
  }
  return BUILTIN_THEME_ICONS[theme as BuiltinTheme | 'system'];
}

// 内置主题分组（浅色 / 深色），「跟随系统」单独保留在顶部
const BUILTIN_LIGHT_THEMES = BUILTIN_THEME_LIST.filter((t) => t.id !== 'system' && !t.isDark);
const BUILTIN_DARK_THEMES = BUILTIN_THEME_LIST.filter((t) => t.id !== 'system' && t.isDark);
const SYSTEM_THEME = BUILTIN_THEME_LIST.find((t) => t.id === 'system');

/** 单个主题菜单项 */
function ThemeMenuItem({
  theme,
  icon,
  selected,
  onSelect,
}: {
  theme: ThemeInfo;
  icon: React.ReactNode;
  selected: boolean;
  onSelect: (theme: ThemeMode) => void;
}) {
  return (
    <button
      onClick={() => onSelect(theme.id)}
      className={cn(
        'flex w-full items-center gap-2 whitespace-nowrap px-3 py-1.5 text-left text-[11px]',
        'transition-colors hover:bg-[var(--lanismd-sidebar-hover)]',
        selected && 'bg-[var(--lanismd-sidebar-active)]',
      )}
      title={theme.description}
    >
      {icon}
      <span>{theme.nameZh || theme.name}</span>
    </button>
  );
}

export function StatusBar() {
  const { wordCount, charCount, lineCount, cursorLine, cursorColumn, readingTime, mode, setMode } =
    useEditorStore();
  const { config, setConfig } = useSettingsStore();
  const currentFile = useFileStore((s) => s.currentFile);
  const toggleAiChat = useUIStore((s) => s.toggleAiChat);
  const aiChatOpen = useUIStore((s) => s.aiChatOpen);
  const versionOpen = useVersionStore((s) => s.open);
  const toggleVersionHistory = useCallback(() => {
    const file = useFileStore.getState().currentFile;
    if (!file?.filePath) return;
    void useVersionStore.getState().togglePanel(file.filePath, file.fileName);
  }, []);
  const immersiveReading = useUIStore((s) => s.immersiveReading);
  // 有对话正在生成时，入口高亮提示（面板关闭时也能感知）
  const chatRunning = useAiChatStore((s) => Object.keys(s.runningIds).length > 0);
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const themeButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // 已安装插件主题（作为「浅色/深色」分组的来源，安装/卸载后由 plugin-store 自动刷新）
  const installed = usePluginStore((s) => s.installed);
  const loadInstalled = usePluginStore((s) => s.loadInstalled);
  const { light: installedLight, dark: installedDark } = partitionInstalledThemes(installed);

  // 挂载时加载已安装主题（StatusBar 常驻，启动即拉一次，后续安装/卸载由 store 驱动刷新）
  useEffect(() => {
    void loadInstalled();
  }, [loadInstalled]);

  const aiOn = config.ai?.enabled !== false;
  // 未打开文件夹时不提供对话入口；面板若已经打开（如编辑器内发起）仍保留入口以便关闭
  const hasFolder = useFileTreeStore((s) => s.rootPath !== null);
  const showAiChatEntry = aiOn && (hasFolder || aiChatOpen);

  // 点击外部关闭菜单
  useEffect(() => {
    if (!showThemeMenu) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        themeButtonRef.current &&
        !themeButtonRef.current.contains(e.target as Node)
      ) {
        setShowThemeMenu(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showThemeMenu]);

  const toggleMode = () => {
    setMode(mode === 'wysiwyg' ? 'source' : 'wysiwyg');
  };

  const handleThemeSelect = (theme: ThemeMode) => {
    setConfig('theme', theme);
    setShowThemeMenu(false);
  };

  // 获取当前主题的描述
  const getCurrentThemeDescription = () => {
    if (isCustomTheme(config.theme)) {
      const themeId = getCustomThemeId(config.theme);
      return `自定义主题: ${themeId}`;
    }
    const themeInfo = BUILTIN_THEME_LIST.find((t) => t.id === config.theme);
    return themeInfo?.description;
  };

  return (
    <div
      className={cn(
        'flex h-6 shrink-0 select-none items-center justify-between',
        'border-t border-[var(--lanismd-editor-border)]',
        'bg-[var(--lanismd-titlebar-bg)] px-3 text-[11px] text-[var(--lanismd-sidebar-text)]',
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        {/* Git 区：仅在 Git 仓库中显示 */}
        <GitStatusItems />
        {currentFile && (
          <>
            {mode === 'source' ? (
              <span>
                行 {cursorLine}, 列 {cursorColumn}
              </span>
            ) : (
              <span>预计阅读 {readingTime} 分钟</span>
            )}
            <span>{lineCount} 行</span>
            <span>{charCount} 字符</span>
            <span>{wordCount} 字</span>
          </>
        )}
      </div>
      <div className="flex items-center gap-3">
        {currentFile && (
          <>
            {/* 沉浸式阅读切换按钮 */}
            <button
              onClick={toggleImmersiveReading}
              className={cn(
                'flex items-center gap-1 transition-colors hover:text-[var(--lanismd-accent)]',
                immersiveReading && 'text-[var(--lanismd-accent)]',
              )}
              title={immersiveReading ? '关闭沉浸式阅读' : '开启沉浸式阅读'}
            >
              {immersiveReading ? <TbBook size={15} /> : <TbBookOff size={15} />}
            </button>
            {/* 模式切换：沉浸式阅读开启时锁定不可切换 */}
            <button
              onClick={toggleMode}
              disabled={immersiveReading}
              className={cn(
                'flex items-center gap-1 transition-colors hover:text-[var(--lanismd-accent)]',
                immersiveReading && 'cursor-not-allowed opacity-40 hover:text-inherit',
              )}
              title={
                immersiveReading
                  ? '沉浸式阅读模式下不可切换'
                  : mode === 'wysiwyg'
                    ? '切换到源码模式'
                    : '切换到预览模式'
              }
            >
              {mode === 'wysiwyg' ? (
                <>
                  <RiEyeLine size={13} />
                  <span>预览</span>
                </>
              ) : (
                <>
                  <RiCodeSSlashLine size={13} />
                  <span>源码</span>
                </>
              )}
            </button>
            <span className="flex items-center gap-1">
              <RiFileTextLine size={12} />
              {currentFile.encoding.toUpperCase()}
            </span>
            {currentFile.filePath && (
              <button
                onClick={toggleVersionHistory}
                className={cn(
                  'flex items-center gap-1 transition-colors hover:text-[var(--lanismd-accent)]',
                  versionOpen && 'text-[var(--lanismd-accent)]',
                )}
                title={versionOpen ? '关闭版本历史' : '版本历史'}
              >
                <RiHistoryLine size={13} />
                <span>版本</span>
              </button>
            )}
          </>
        )}
        {showAiChatEntry && (
          <div className="relative">
            <button
              onClick={toggleAiChat}
              className={cn(
                'flex items-center gap-1 transition-colors hover:text-[var(--lanismd-accent)]',
                aiChatOpen && 'text-[var(--lanismd-accent)]',
              )}
              title={aiChatOpen ? '关闭 AI 对话' : '打开 AI 对话'}
            >
              <AiIcon size={13} />
              <span>对话</span>
              {chatRunning && !aiChatOpen && (
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--lanismd-ai-accent)]" />
              )}
            </button>
          </div>
        )}
        <div className="relative">
          <button
            ref={themeButtonRef}
            onClick={() => setShowThemeMenu(!showThemeMenu)}
            className="flex items-center gap-1 transition-colors hover:text-[var(--lanismd-accent)]"
            title={getCurrentThemeDescription()}
          >
            {getThemeIcon(config.theme)}
          </button>

          {/* 主题选择菜单 */}
          {showThemeMenu && (
            <div
              ref={menuRef}
              className={cn(
                'absolute bottom-full right-0 mb-1 min-w-[160px]',
                'max-h-[70vh] overflow-y-auto',
                'rounded-md border border-[var(--lanismd-editor-border)]',
                'z-100 bg-[var(--lanismd-editor-bg)] py-1 shadow-lg',
              )}
            >
              {/* 跟随系统（保持现状，单独保留在顶部） */}
              {SYSTEM_THEME && (
                <ThemeMenuItem
                  theme={SYSTEM_THEME}
                  icon={BUILTIN_THEME_ICONS.system}
                  selected={config.theme === SYSTEM_THEME.id}
                  onSelect={handleThemeSelect}
                />
              )}

              {/* 浅色主题：内置 + 已安装插件主题 */}
              <div className="px-3 pt-2 pb-1 text-[10px] uppercase tracking-wide opacity-50">
                浅色
              </div>
              {[...BUILTIN_LIGHT_THEMES, ...installedLight].map((theme) => (
                <ThemeMenuItem
                  key={theme.id}
                  theme={theme}
                  icon={
                    theme.id.startsWith('custom:')
                      ? <RiPaletteLine size={13} />
                      : BUILTIN_THEME_ICONS[theme.id as BuiltinTheme | 'system']
                  }
                  selected={config.theme === theme.id}
                  onSelect={handleThemeSelect}
                />
              ))}

              {/* 深色主题：内置 + 已安装插件主题 */}
              <div className="px-3 pt-2 pb-1 text-[10px] uppercase tracking-wide opacity-50">
                深色
              </div>
              {[...BUILTIN_DARK_THEMES, ...installedDark].map((theme) => (
                <ThemeMenuItem
                  key={theme.id}
                  theme={theme}
                  icon={
                    theme.id.startsWith('custom:')
                      ? <RiPaletteLine size={13} />
                      : BUILTIN_THEME_ICONS[theme.id as BuiltinTheme | 'system']
                  }
                  selected={config.theme === theme.id}
                  onSelect={handleThemeSelect}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
