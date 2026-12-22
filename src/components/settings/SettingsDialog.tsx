import { useState, useEffect, useMemo } from 'react';
import { RiCloseLine, RiFolderOpenLine, RiPaletteLine, RiCheckLine } from 'react-icons/ri';
import { useUIStore } from '@/stores/ui-store';
import { useSettingsStore } from '@/stores/settings-store';
import { themeLoader, type ThemeMetadata } from '@/services';
import { cn } from '@/utils/cn';
import {
  BUILTIN_THEME_LIST,
  CODE_BLOCK_HIGHLIGHT_THEME_LIST,
  isCustomTheme,
  type CodeBlockHighlightTheme,
  type CodeBlockHighlightThemeInfo,
  type ThemeInfo,
} from '@/types/config';
import type { AppConfig, ThemeMode } from '@/types';
import {
  SettingsSelect,
  SettingsTextInput,
  SettingsNumberInput,
  SettingsSegmentedControl,
} from './SettingsControls';
import { AiSettings } from './AiSettings';
import { GitSettings } from './GitSettings';
import { HistorySettings } from './HistorySettings';
import { McpSettings } from './McpSettings';

import '../../styles/settings.css';

// ---------------------------------------------------------------------------
// 代码块语法高亮主题卡片选择器
// ---------------------------------------------------------------------------

/** 示例代码片段（用于预览卡片，展示各主题的语法高亮效果） */
const HIGHLIGHT_SAMPLE_LINES: {
  text: string;
  colorKey: keyof CodeBlockHighlightThemeInfo['preview'];
}[] = [
  { text: 'class Brush(Tool):', colorKey: 'keyword' },
  { text: '    # ink on paper', colorKey: 'comment' },
  { text: '    def draw(n=42):', colorKey: 'func' },
  { text: '        return "墨" * n', colorKey: 'string' },
];

/** 代码块高亮主题预览卡片：示例代码 + 各主题配色 */
function CodeBlockHighlightPreview({ info }: { info: CodeBlockHighlightThemeInfo }) {
  const { preview } = info;
  // auto 主题无固定配色，用「跟随主题」占位样式（透明底 + 中性文字）
  const isAuto = info.id === 'auto';

  return (
    <div
      className={cn('settings-highlight-preview', isAuto && 'is-auto')}
      style={isAuto ? undefined : { backgroundColor: preview.bg, color: preview.text }}
    >
      {HIGHLIGHT_SAMPLE_LINES.map((line) => (
        <span
          key={line.text}
          className="settings-highlight-preview-line"
          style={isAuto ? undefined : { color: preview[line.colorKey] ?? preview.text }}
        >
          {line.text}
        </span>
      ))}
    </div>
  );
}

/** 代码块高亮主题卡片：预览 + 中英双语名称 + 选中态描边与对勾 */
function CodeBlockHighlightCard({
  info,
  selected,
  onClick,
}: {
  info: CodeBlockHighlightThemeInfo;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={info.name}
      className={cn('settings-highlight-card', selected && 'selected')}
    >
      <span className="settings-highlight-card-preview">
        <CodeBlockHighlightPreview info={info} />
        {selected && (
          <span className="settings-theme-card-check">
            <RiCheckLine size={12} />
          </span>
        )}
      </span>
      <span className="settings-theme-card-names">
        <span className="settings-theme-card-name-zh">{info.nameZh}</span>
        <span className="settings-theme-card-name-en">{info.name}</span>
      </span>
    </button>
  );
}

/** 代码块语法高亮主题选择器：卡片网格，选中态用强调色描边 */
function CodeBlockHighlightThemePicker({
  value,
  onChange,
}: {
  value: CodeBlockHighlightTheme;
  onChange: (value: CodeBlockHighlightTheme) => void;
}) {
  return (
    <div className="settings-highlight-grid">
      {CODE_BLOCK_HIGHLIGHT_THEME_LIST.map((info) => (
        <CodeBlockHighlightCard
          key={info.id}
          info={info}
          selected={value === info.id}
          onClick={() => onChange(info.id)}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 快捷键数据定义
// ---------------------------------------------------------------------------

interface ShortcutItem {
  /** 功能名称 */
  label: string;
  /** macOS 快捷键 */
  mac: string;
  /** Windows/Linux 快捷键 */
  win: string;
}

interface ShortcutGroup {
  /** 分组标题 */
  title: string;
  /** 该组的快捷键列表 */
  items: ShortcutItem[];
}

/** 完整的快捷键参考数据 */
const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: '段落格式',
    items: [
      { label: '标题 1', mac: 'Cmd+1', win: 'Ctrl+1' },
      { label: '标题 2', mac: 'Cmd+2', win: 'Ctrl+2' },
      { label: '标题 3', mac: 'Cmd+3', win: 'Ctrl+3' },
      { label: '标题 4', mac: 'Cmd+4', win: 'Ctrl+4' },
      { label: '标题 5', mac: 'Cmd+5', win: 'Ctrl+5' },
      { label: '标题 6', mac: 'Cmd+6', win: 'Ctrl+6' },
      { label: '段落（取消标题）', mac: 'Cmd+0', win: 'Ctrl+0' },
      { label: '增加标题级别', mac: 'Cmd+=', win: 'Ctrl+=' },
      { label: '减小标题级别', mac: 'Cmd+-', win: 'Ctrl+-' },
      { label: '引用', mac: 'Cmd+Option+Q', win: 'Ctrl+Shift+Q' },
      { label: '有序列表', mac: 'Cmd+Option+O', win: 'Ctrl+Shift+[' },
      { label: '无序列表', mac: 'Cmd+Option+U', win: 'Ctrl+Shift+]' },
      { label: '表格', mac: 'Cmd+Option+T', win: 'Ctrl+T' },
      { label: '代码块', mac: 'Cmd+Option+C', win: 'Ctrl+Shift+K' },
      { label: '代码块（备选）', mac: 'Cmd+Shift+`', win: 'Ctrl+Shift+`' },
      { label: '数学公式块', mac: 'Cmd+Option+B', win: 'Ctrl+Shift+M' },
    ],
  },
  {
    title: '文本格式',
    items: [
      { label: '加粗', mac: 'Cmd+B', win: 'Ctrl+B' },
      { label: '斜体', mac: 'Cmd+I', win: 'Ctrl+I' },
      { label: '下划线', mac: 'Cmd+U', win: 'Ctrl+U' },
      { label: '删除线', mac: 'Cmd+Shift+X', win: 'Alt+Shift+5' },
      { label: '行内代码', mac: 'Cmd+E', win: 'Ctrl+E' },
      { label: '高亮', mac: 'Cmd+Option+H', win: 'Ctrl+Shift+H' },
      { label: '超链接', mac: 'Cmd+K', win: 'Ctrl+K' },
      { label: '图片', mac: 'Cmd+Option+I', win: 'Ctrl+Shift+I' },
      { label: '清除格式', mac: 'Cmd+\\', win: 'Ctrl+\\' },
    ],
  },
  {
    title: '通用',
    items: [
      { label: '撤销', mac: 'Cmd+Z', win: 'Ctrl+Z' },
      { label: '重做', mac: 'Cmd+Shift+Z', win: 'Ctrl+Shift+Z' },
      { label: '增加缩进', mac: 'Tab', win: 'Tab' },
      { label: '减少缩进', mac: 'Shift+Tab', win: 'Shift+Tab' },
    ],
  },
];

// ---------------------------------------------------------------------------
// ThemePreviewCard - 主题预览卡片
//
// 每个主题用一张模拟界面外观的小卡片呈现：窗口条（macOS 圆点）+ 侧栏 +
// 若干文本占位行 + 一个强调色色块，配色取自各主题的 CSS 变量（ThemeInfo.preview），
// 让用户在选择前直观感受到主题的实际观感。
// ---------------------------------------------------------------------------

/** 主题预览卡片：模拟界面外观，配色来自主题 preview 字段 */
function ThemePreviewCard({ theme }: { theme: ThemeInfo }) {
  const { preview } = theme;
  const isDark = theme.isDark;

  return (
    <div className="settings-theme-preview" style={{ backgroundColor: preview.editorBg }}>
      {/* 窗口条：三个 macOS 圆点 */}
      <div
        className="settings-theme-preview-titlebar"
        style={{ backgroundColor: preview.sidebarBg }}
      >
        <span className="settings-theme-preview-dot" style={{ backgroundColor: '#ff5f56' }} />
        <span className="settings-theme-preview-dot" style={{ backgroundColor: '#ffbd2e' }} />
        <span className="settings-theme-preview-dot" style={{ backgroundColor: '#27c93f' }} />
      </div>

      <div className="settings-theme-preview-body">
        {/* 侧栏 */}
        <div
          className="settings-theme-preview-sidebar"
          style={{ backgroundColor: preview.sidebarBg }}
        >
          <span
            className="settings-theme-preview-sidebar-active"
            style={{ backgroundColor: preview.accent }}
          />
          <span
            className="settings-theme-preview-sidebar-line"
            style={{ backgroundColor: preview.editorText, opacity: 0.2 }}
          />
          <span
            className="settings-theme-preview-sidebar-line"
            style={{ backgroundColor: preview.editorText, opacity: 0.2 }}
          />
          <span
            className="settings-theme-preview-sidebar-line"
            style={{ backgroundColor: preview.editorText, opacity: 0.2 }}
          />
        </div>

        {/* 内容区：标题占位 + 文本行 + 色块 */}
        <div className="settings-theme-preview-content">
          <span
            className="settings-theme-preview-heading"
            style={{ backgroundColor: preview.editorText, opacity: 0.8 }}
          />
          <span
            className="settings-theme-preview-line"
            style={{ backgroundColor: preview.editorText, opacity: 0.25 }}
          />
          <span
            className="settings-theme-preview-line"
            style={{ backgroundColor: preview.editorText, opacity: 0.25 }}
          />
          <span
            className="settings-theme-preview-line is-short"
            style={{ backgroundColor: preview.editorText, opacity: 0.25 }}
          />
          {/* 强调色块 + 代码块背景 */}
          <div className="settings-theme-preview-swatches">
            <span
              className="settings-theme-preview-swatch"
              style={{ backgroundColor: preview.accent }}
            />
            <span
              className="settings-theme-preview-swatch"
              style={{
                backgroundColor: preview.codeBg,
                borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)',
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/** 单个主题选择卡片：预览图 + 中英双语名称 + 选中态描边与对勾 */
function ThemeCard({
  theme,
  selected,
  onClick,
}: {
  theme: ThemeInfo;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={theme.description}
      className={cn('settings-theme-card', selected && 'selected')}
    >
      <span className="settings-theme-card-preview">
        <ThemePreviewCard theme={theme} />
        {selected && (
          <span className="settings-theme-card-check">
            <RiCheckLine size={12} />
          </span>
        )}
      </span>
      <span className="settings-theme-card-names">
        <span className="settings-theme-card-name-zh">{theme.nameZh}</span>
        <span className="settings-theme-card-name-en">{theme.name}</span>
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// CodeBlockStylePicker - 代码块外观样式选择（缩略图卡片）
//
// 纯 CSS/SVG 绘制的示意图，不依赖截图文件，跟随主题色变量自动适配深浅色。
// 两张缩略图分别对应 CSS 中 data-code-block-style 的两个分支：
//   classic = 代码块顶部占位的经典工具栏（macOS 圆点 + 语言 + 复制）
//   minimal = 顶部无占位，操作条浮在代码块上方居中，hover 才出现
// ---------------------------------------------------------------------------

/** 代码块外观样式缩略图：与真实样式一一对应，避免纯文字描述不直观 */
function CodeBlockStyleThumb({ variant }: { variant: 'classic' | 'minimal' }) {
  const isMinimal = variant === 'minimal';

  // 代码内容行：经典样式被工具栏顶下来，极简样式直接贴到块顶部
  const codeLines = [
    { y: isMinimal ? 14 : 40, width: 54 },
    { y: isMinimal ? 25 : 51, width: 40 },
    { y: isMinimal ? 36 : 62, width: 48 },
  ];

  return (
    <svg
      className="settings-cb-thumb-svg"
      viewBox="0 0 132 76"
      width={132}
      height={76}
      role="presentation"
    >
      {/* 代码块本体：高度随变体变化，极简样式因没有工具栏而更矮 */}
      <rect
        x={14}
        y={isMinimal ? 8 : 6}
        width={104}
        height={isMinimal ? 60 : 62}
        rx={5}
        className="settings-cb-thumb-block"
      />

      {isMinimal ? (
        /* --- 极简：操作条浮在代码块上方居中，不遮挡代码 --- */
        <>
          <rect x={40} y={0} width={52} height={13} rx={4} className="settings-cb-thumb-bar" />
          <rect
            x={45}
            y={4.5}
            width={10}
            height={3.5}
            rx={1.75}
            className="settings-cb-thumb-token"
          />
          <rect
            x={58}
            y={4.5}
            width={7}
            height={3.5}
            rx={1.75}
            className="settings-cb-thumb-token"
          />
          <rect
            x={68}
            y={4.5}
            width={7}
            height={3.5}
            rx={1.75}
            className="settings-cb-thumb-token"
          />
          <rect
            x={78}
            y={4.5}
            width={7}
            height={3.5}
            rx={1.75}
            className="settings-cb-thumb-token"
          />
        </>
      ) : (
        /* --- 经典：顶部工具栏占位真实撑高代码块 --- */
        <>
          <circle cx={24} cy={17} r={2.4} className="settings-cb-thumb-dot-red" />
          <circle cx={31} cy={17} r={2.4} className="settings-cb-thumb-dot-yellow" />
          <circle cx={38} cy={17} r={2.4} className="settings-cb-thumb-dot-green" />
          <rect x={88} y={14} width={12} height={5} rx={2.5} className="settings-cb-thumb-token" />
          <rect x={104} y={14} width={7} height={5} rx={2.5} className="settings-cb-thumb-token" />
          <line x1={14} y1={27} x2={118} y2={27} className="settings-cb-thumb-divider" />
        </>
      )}

      {codeLines.map((line) => (
        <rect
          key={line.y}
          x={25}
          y={line.y}
          width={line.width}
          height={3.5}
          rx={1.75}
          className="settings-cb-thumb-line"
        />
      ))}
    </svg>
  );
}

/** 代码块外观样式选择器：缩略图 + 名称，选中态用强调色描边 */
function CodeBlockStylePicker({
  value,
  onChange,
}: {
  value: 'classic' | 'minimal';
  onChange: (value: 'classic' | 'minimal') => void;
}) {
  const options = [
    { value: 'classic' as const, label: '经典工具栏', hint: '代码块顶部常驻工具栏' },
    { value: 'minimal' as const, label: '极简悬浮', hint: '操作条浮在代码块上方，hover 显示' },
  ];

  return (
    <div className="settings-cb-style-list">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          title={option.hint}
          className={cn('settings-cb-style-item', value === option.value && 'selected')}
        >
          <span className="settings-cb-style-thumb">
            <CodeBlockStyleThumb variant={option.value} />
          </span>
          <span className="settings-cb-style-label">{option.label}</span>
        </button>
      ))}
    </div>
  );
}

const SECTIONS = [
  { id: 'general', label: '通用' },
  { id: 'appearance', label: '外观' },
  { id: 'editor', label: '编辑器' },
  { id: 'image', label: '图片' },
  { id: 'attachment', label: '附件' },
  { id: 'ai', label: 'AI 助手' },
  { id: 'git', label: 'Git' },
  { id: 'history', label: '版本历史' },
  { id: 'mcp', label: 'MCP 服务' },
  { id: 'shortcuts', label: '快捷键' },
];

/** 当前平台是否为 macOS */
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);

/**
 * 渲染快捷键组合，将 "Cmd+Shift+X" 拆分为多个 <kbd> 标签
 */
function ShortcutKeys({ shortcut }: { shortcut: string }) {
  const parts = useMemo(() => shortcut.split('+'), [shortcut]);
  return (
    <span className="settings-shortcut-keys">
      {parts.map((part, index) => (
        <span key={index}>
          <kbd className="settings-shortcut-kbd">{part}</kbd>
          {index < parts.length - 1 && <span className="settings-shortcut-plus">+</span>}
        </span>
      ))}
    </span>
  );
}

// ---------------------------------------------------------------------------
// MaxWidthControl - 最大宽度设置（支持 px 和 % 两种模式）
// ---------------------------------------------------------------------------

type MaxWidthMode = 'px' | '%';

function parseMaxWidth(value: number | string): { mode: MaxWidthMode; numericValue: number } {
  if (typeof value === 'string' && value.endsWith('%')) {
    return { mode: '%', numericValue: parseInt(value, 10) || 80 };
  }
  return {
    mode: 'px',
    numericValue: typeof value === 'number' ? value : parseInt(value, 10) || 800,
  };
}

type MaxWidthMemory = AppConfig['editor']['maxWidthMemory'];

function MaxWidthControl({
  value,
  memory,
  onChange,
  onMemoryChange,
}: {
  value: number | string;
  memory: MaxWidthMemory;
  onChange: (v: number | string) => void;
  onMemoryChange: (memory: MaxWidthMemory) => void;
}) {
  const { mode, numericValue } = parseMaxWidth(value);

  const handleModeChange = (newMode: MaxWidthMode) => {
    if (newMode === mode) return;
    // 先记下当前模式的取值，再恢复目标模式上次的取值，来回切换不丢失设置
    const nextMemory: MaxWidthMemory =
      mode === '%' ? { ...memory, percent: numericValue } : { ...memory, px: numericValue };
    onMemoryChange(nextMemory);
    onChange(newMode === '%' ? `${nextMemory.percent}%` : nextMemory.px);
  };

  const handleValueChange = (v: number) => {
    if (mode === '%') {
      onChange(`${v}%`);
    } else {
      onChange(v);
    }
  };

  return (
    <div className="settings-max-width-control">
      <SettingsNumberInput
        value={numericValue}
        min={mode === '%' ? 50 : 600}
        max={mode === '%' ? 100 : 1600}
        step={mode === '%' ? 5 : 50}
        suffix={mode === '%' ? '%' : 'px'}
        onChange={handleValueChange}
      />
      <SettingsSegmentedControl
        value={mode}
        options={[
          { value: 'px', label: 'px' },
          { value: '%', label: '%' },
        ]}
        onChange={(v) => handleModeChange(v as MaxWidthMode)}
      />
    </div>
  );
}

export function SettingsDialog() {
  const { closeSettings, settingsActiveSection } = useUIStore();
  const { config, setConfig, setNestedConfig } = useSettingsStore();

  // 用户自定义主题列表
  const [userThemes, setUserThemes] = useState<ThemeMetadata[]>([]);

  // 加载用户主题列表
  useEffect(() => {
    themeLoader.listUserThemes().then(setUserThemes);
  }, []);

  // 判断当前是否选中某个主题
  const isThemeSelected = (themeId: ThemeMode) => config.theme === themeId;
  const isCustomThemeSelected = (themeId: string) =>
    isCustomTheme(config.theme) && config.theme === `custom:${themeId}`;

  return (
    <div className="settings-dialog-overlay">
      <div className="settings-dialog">
        {/* Navigation */}
        <div className="settings-dialog-nav">
          <h2 className="settings-dialog-nav-title">设置</h2>
          <nav className="settings-dialog-nav-list">
            {SECTIONS.map((section) => (
              <button
                key={section.id}
                onClick={() => useUIStore.setState({ settingsActiveSection: section.id })}
                className={cn(
                  'settings-dialog-nav-item',
                  settingsActiveSection === section.id && 'active',
                )}
              >
                {section.label}
              </button>
            ))}
          </nav>
        </div>

        {/* Content */}
        <div className="settings-dialog-content">
          <div className="settings-dialog-header">
            <h3 className="settings-dialog-title">
              {SECTIONS.find((s) => s.id === settingsActiveSection)?.label}
            </h3>
            <button onClick={closeSettings} className="settings-dialog-close">
              <RiCloseLine size={16} />
            </button>
          </div>

          <div className="settings-dialog-body">
            {settingsActiveSection === 'general' && (
              <div className="settings-section">
                {/* G - 自动保存延迟 */}
                <div className="settings-item">
                  <label className="settings-item-label">自动保存延迟</label>
                  <SettingsNumberInput
                    value={config.editor.autoSaveDelay}
                    min={100}
                    max={3000}
                    step={100}
                    suffix="ms"
                    onChange={(v) => setNestedConfig('editor.autoSaveDelay', v)}
                  />
                </div>
                <div className="settings-item-hint">
                  <p>停止编辑后等待指定时间自动保存更改。</p>
                </div>

                {/* G1 - 恢复上次会话 */}
                <div className="settings-item">
                  <label className="settings-item-label">启动时恢复上次会话</label>
                  <button
                    onClick={() => setConfig('restoreSession', !config.restoreSession)}
                    className={cn('settings-toggle', config.restoreSession && 'checked')}
                  >
                    <span className="settings-toggle-thumb" />
                  </button>
                </div>

                {/* G2 - 启动时显示欢迎页 */}
                <div className="settings-item">
                  <label className="settings-item-label">启动时显示欢迎页</label>
                  <button
                    onClick={() =>
                      setNestedConfig('welcome.showOnStartup', !config.welcome?.showOnStartup)
                    }
                    className={cn('settings-toggle', config.welcome?.showOnStartup && 'checked')}
                  >
                    <span className="settings-toggle-thumb" />
                  </button>
                </div>

                {/* G5 - 最近文件数量上限 */}
                <div className="settings-item">
                  <label className="settings-item-label">最近文件数量上限</label>
                  <SettingsNumberInput
                    value={config.recentFiles.maxCount}
                    min={5}
                    max={50}
                    step={5}
                    onChange={(v) => setNestedConfig('recentFiles.maxCount', v)}
                  />
                </div>

                {/* G8 - 面板行为 */}
                <div className="settings-item">
                  <label className="settings-item-label">点击外部区域关闭"最近文件夹"面板</label>
                  <button
                    onClick={() =>
                      setNestedConfig(
                        'recentFolders.closeOnClickOutside',
                        !config.recentFolders?.closeOnClickOutside,
                      )
                    }
                    className={cn(
                      'settings-toggle',
                      config.recentFolders?.closeOnClickOutside !== false && 'checked',
                    )}
                  >
                    <span className="settings-toggle-thumb" />
                  </button>
                </div>

                {/* G9 - 访问外部链接前提示 */}
                <div className="settings-item">
                  <label className="settings-item-label">访问外部链接前提示</label>
                  <button
                    onClick={() =>
                      setConfig('confirmExternalLinkOpen', !config.confirmExternalLinkOpen)
                    }
                    className={cn(
                      'settings-toggle',
                      config.confirmExternalLinkOpen !== false && 'checked',
                    )}
                  >
                    <span className="settings-toggle-thumb" />
                  </button>
                </div>
                <div className="settings-item-hint">
                  <p>开启后，点击文档中的 http/https 链接会先弹出确认框，避免意外跳转。</p>
                </div>

                {/* A3 - 侧边栏位置 */}
                <div className="settings-section-title">窗口</div>
                <div className="settings-item">
                  <label className="settings-item-label">侧边栏位置</label>
                  <SettingsSegmentedControl
                    value={config.sidebar.position}
                    options={[
                      { value: 'left', label: '左侧' },
                      { value: 'right', label: '右侧' },
                    ]}
                    onChange={(v) => setNestedConfig('sidebar.position', v)}
                  />
                </div>

                {/* 悬浮大纲开关 */}
                <div className="settings-item">
                  <label className="settings-item-label">悬浮大纲</label>
                  <button
                    onClick={() =>
                      setNestedConfig(
                        'editor.showFloatingOutline',
                        !(config.editor.showFloatingOutline !== false),
                      )
                    }
                    className={cn(
                      'settings-toggle',
                      config.editor.showFloatingOutline !== false && 'checked',
                    )}
                  >
                    <span className="settings-toggle-thumb" />
                  </button>
                </div>
                <div className="settings-item-hint">
                  <p>内容右侧的章节指示条与悬浮大纲卡片；关闭后编辑器不再显示。</p>
                </div>
              </div>
            )}

            {settingsActiveSection === 'appearance' && (
              <div className="settings-section">
                {/* 内置主题：按浅色/深色分组，卡片预览 */}
                <label className="settings-item-label">浅色主题</label>
                <div className="settings-theme-card-grid">
                  {BUILTIN_THEME_LIST.filter((t) => t.id !== 'system' && !t.isDark).map((theme) => (
                    <ThemeCard
                      key={theme.id}
                      theme={theme}
                      selected={isThemeSelected(theme.id)}
                      onClick={() => setConfig('theme', theme.id)}
                    />
                  ))}
                </div>

                <label className="settings-item-label" style={{ marginTop: '16px' }}>
                  深色主题
                </label>
                <div className="settings-theme-card-grid">
                  {BUILTIN_THEME_LIST.filter((t) => t.id !== 'system' && t.isDark).map((theme) => (
                    <ThemeCard
                      key={theme.id}
                      theme={theme}
                      selected={isThemeSelected(theme.id)}
                      onClick={() => setConfig('theme', theme.id)}
                    />
                  ))}
                </div>

                <label className="settings-item-label" style={{ marginTop: '16px' }}>
                  其他
                </label>
                <div className="settings-theme-card-grid">
                  {BUILTIN_THEME_LIST.filter((t) => t.id === 'system').map((theme) => (
                    <ThemeCard
                      key={theme.id}
                      theme={theme}
                      selected={isThemeSelected(theme.id)}
                      onClick={() => setConfig('theme', theme.id)}
                    />
                  ))}
                </div>

                {/* 用户自定义主题 */}
                {userThemes.length > 0 && (
                  <>
                    <label className="settings-item-label" style={{ marginTop: '16px' }}>
                      自定义主题
                    </label>
                    <div className="settings-theme-list">
                      {userThemes.map((theme) => (
                        <button
                          key={theme.id}
                          onClick={() => setConfig('theme', `custom:${theme.id}`)}
                          title={`用户主题: ${theme.name}`}
                          className={cn(
                            'settings-theme-item',
                            isCustomThemeSelected(theme.id) && 'selected',
                          )}
                        >
                          <span className="settings-theme-icon">
                            <RiPaletteLine size={13} />
                          </span>
                          <span>{theme.name}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {/* 自定义 CSS 区域 */}
                <div className="settings-section-title">自定义样式</div>
                <div className="settings-item-description">
                  <p>
                    创建主题：在主题目录放置 <code>my-theme.css</code> 单文件，或创建{' '}
                    <code>my-theme/my-theme.css</code> 目录形式（支持自定义字体）。
                  </p>
                  <p style={{ marginTop: '8px' }}>
                    覆盖样式：创建 <code>base.user.css</code>（全局）或 <code>light.user.css</code>{' '}
                    等（主题专属）。
                  </p>
                </div>
                <div className="settings-item">
                  <label className="settings-item-label">主题目录</label>
                  <button
                    onClick={async () => {
                      await themeLoader.openUserThemesDir();
                      // 刷新主题列表
                      const themes = await themeLoader.listUserThemes();
                      setUserThemes(themes);
                    }}
                    className="settings-button"
                  >
                    <RiFolderOpenLine size={14} />
                    <span>打开目录</span>
                  </button>
                </div>

                {/* 代码块外观样式 */}
                <div className="settings-section-title">代码块外观</div>
                <label className="settings-item-label">外观样式</label>
                <CodeBlockStylePicker
                  value={config.editor.codeBlock?.style ?? 'classic'}
                  onChange={(v) => setNestedConfig('editor.codeBlock.style', v)}
                />

                <label className="settings-item-label" style={{ marginTop: '16px' }}>
                  代码主题
                </label>
                <CodeBlockHighlightThemePicker
                  value={config.editor.codeBlock?.highlightTheme ?? 'auto'}
                  onChange={(v) =>
                    setNestedConfig('editor.codeBlock.highlightTheme', v as CodeBlockHighlightTheme)
                  }
                />
                <div className="settings-item-hint">
                  <p>
                    代码块的配色，独立于编辑器主题。有浅色与深色两个版本的配色会随页面主题切换；只有深色版本的配色会让代码块始终保持深色。
                  </p>
                </div>

              </div>
            )}

            {settingsActiveSection === 'editor' && (
              <div className="settings-section">
                {/* E1 - 编辑器字体大小 */}
                <div className="settings-item">
                  <label className="settings-item-label">字体大小</label>
                  <SettingsNumberInput
                    value={config.editor.fontSize}
                    min={12}
                    max={24}
                    step={1}
                    suffix="px"
                    onChange={(v) => setNestedConfig('editor.fontSize', v)}
                  />
                </div>

                {/* E2 - 编辑器字体 */}
                <div className="settings-item">
                  <label className="settings-item-label">字体</label>
                  <SettingsSelect
                    value={config.editor.fontFamily}
                    options={[
                      { value: 'system', label: '系统默认' },
                      { value: 'serif', label: '衬线体 (Serif)' },
                      { value: 'sans-serif', label: '无衬线体 (Sans-serif)' },
                      { value: 'monospace', label: '等宽字体 (Monospace)' },
                    ]}
                    onChange={(v) => setNestedConfig('editor.fontFamily', v)}
                  />
                </div>

                {/* E3 - 编辑器最大宽度（支持 px 数值和百分比） */}
                <div className="settings-item">
                  <label className="settings-item-label">最大宽度</label>
                  <MaxWidthControl
                    value={config.editor.maxWidth}
                    memory={config.editor.maxWidthMemory ?? { px: 800, percent: 80 }}
                    onChange={(v) => setNestedConfig('editor.maxWidth', v)}
                    onMemoryChange={(m) => setNestedConfig('editor.maxWidthMemory', m)}
                  />
                </div>

                {/* E4 - 编辑器行高 */}
                <div className="settings-item">
                  <label className="settings-item-label">行高</label>
                  <SettingsNumberInput
                    value={config.editor.lineHeight}
                    min={1.2}
                    max={2.5}
                    step={0.05}
                    onChange={(v) => setNestedConfig('editor.lineHeight', v)}
                  />
                </div>

                {/* E5 - 自动换行模式 */}
                <div className="settings-item">
                  <label className="settings-item-label">自动换行</label>
                  <SettingsSelect
                    value={config.editor.wordWrap}
                    options={[
                      { value: 'soft', label: '软换行' },
                      { value: 'hard', label: '硬换行' },
                      { value: 'off', label: '关闭' },
                    ]}
                    onChange={(v) => setNestedConfig('editor.wordWrap', v)}
                  />
                </div>

                {/* P1-12 - Tab 缩进宽度 */}
                <div className="settings-item">
                  <label className="settings-item-label">Tab 缩进宽度</label>
                  <SettingsSegmentedControl
                    value={String(config.editor.tabSize)}
                    options={[
                      { value: '2', label: '2' },
                      { value: '4', label: '4' },
                      { value: '8', label: '8' },
                    ]}
                    onChange={(v) => setNestedConfig('editor.tabSize', Number(v))}
                  />
                </div>

                {/* P1-14 - 默认编辑模式 */}
                <div className="settings-item">
                  <label className="settings-item-label">默认编辑模式</label>
                  <SettingsSelect
                    value={config.editor.defaultMode}
                    options={[
                      { value: 'wysiwyg', label: '所见即所得' },
                      { value: 'source', label: '源码模式' },
                    ]}
                    onChange={(v) => setNestedConfig('editor.defaultMode', v)}
                  />
                </div>

                {/* P1-15 - 默认打字机模式 */}
                <div className="settings-item">
                  <label className="settings-item-label">默认开启打字机模式</label>
                  <button
                    onClick={() =>
                      setNestedConfig(
                        'editor.defaultTypewriterMode',
                        !config.editor.defaultTypewriterMode,
                      )
                    }
                    className={cn(
                      'settings-toggle',
                      config.editor.defaultTypewriterMode && 'checked',
                    )}
                  >
                    <span className="settings-toggle-thumb" />
                  </button>
                </div>

                {/* P1-16 - 默认专注模式 */}
                <div className="settings-item">
                  <label className="settings-item-label">默认开启专注模式</label>
                  <button
                    onClick={() =>
                      setNestedConfig('editor.defaultFocusMode', !config.editor.defaultFocusMode)
                    }
                    className={cn('settings-toggle', config.editor.defaultFocusMode && 'checked')}
                  >
                    <span className="settings-toggle-thumb" />
                  </button>
                </div>

                {/* Code Block Settings */}
                <div className="settings-section-title">代码块</div>
                <div className="settings-item">
                  <label className="settings-item-label">字体大小</label>
                  <SettingsNumberInput
                    value={config.editor.codeBlock?.fontSize ?? 14}
                    min={10}
                    max={24}
                    step={1}
                    suffix="px"
                    onChange={(v) => setNestedConfig('editor.codeBlock.fontSize', v)}
                  />
                </div>
                <div className="settings-item">
                  <label className="settings-item-label">行高</label>
                  <SettingsNumberInput
                    value={config.editor.codeBlock?.lineHeight ?? 1.6}
                    min={1.2}
                    max={2.4}
                    step={0.05}
                    onChange={(v) => setNestedConfig('editor.codeBlock.lineHeight', v)}
                  />
                </div>
                <div className="settings-item-hint">
                  <p>同时作用于数学公式、Mermaid、Front Matter 的源码编辑区。</p>
                </div>
                <div className="settings-item">
                  <label className="settings-item-label">显示行号</label>
                  <button
                    onClick={() =>
                      setNestedConfig(
                        'editor.codeBlock.showLineNumbers',
                        !config.editor.codeBlock?.showLineNumbers,
                      )
                    }
                    className={cn(
                      'settings-toggle',
                      config.editor.codeBlock?.showLineNumbers !== false && 'checked',
                    )}
                  >
                    <span className="settings-toggle-thumb" />
                  </button>
                </div>

                {/* P1-13 - 括号匹配 */}
                <div className="settings-item">
                  <label className="settings-item-label">括号匹配</label>
                  <button
                    onClick={() =>
                      setNestedConfig('editor.bracketMatching', !config.editor.bracketMatching)
                    }
                    className={cn(
                      'settings-toggle',
                      config.editor.bracketMatching !== false && 'checked',
                    )}
                  >
                    <span className="settings-toggle-thumb" />
                  </button>
                </div>
              </div>
            )}

            {settingsActiveSection === 'image' && (
              <div className="settings-section">
                {/* I1 - 图片插入行为 */}
                <div className="settings-item">
                  <label className="settings-item-label">插入图片时</label>
                  <SettingsSelect
                    value={config.image.insertAction}
                    options={[
                      { value: 'copy-to-assets', label: '复制到资源目录' },
                      { value: 'relative-path', label: '使用相对路径' },
                      { value: 'absolute-path', label: '使用绝对路径' },
                    ]}
                    onChange={(v) => setNestedConfig('image.insertAction', v)}
                  />
                </div>

                {/* I2 - 图片资源目录名 */}
                <div className="settings-item">
                  <label className="settings-item-label">资源目录名称</label>
                  <SettingsTextInput
                    value={config.image.assetsFolderName}
                    placeholder="assets"
                    onChange={(v) => setNestedConfig('image.assetsFolderName', v)}
                  />
                </div>
                <div className="settings-item-hint">
                  <p>插入图片选择"复制到资源目录"时，图片将被复制到当前文件同级的此目录中。</p>
                </div>
              </div>
            )}

            {settingsActiveSection === 'attachment' && (
              <div className="settings-section">
                {/* AT1 - 插入附件时行为 */}
                <div className="settings-item">
                  <label className="settings-item-label">插入附件时</label>
                  <SettingsSelect
                    value={config.attachment.insertAction}
                    options={[
                      { value: 'copy-to-assets', label: '复制到资源目录' },
                      { value: 'relative-path', label: '使用相对路径' },
                      { value: 'absolute-path', label: '使用绝对路径' },
                    ]}
                    onChange={(v) => setNestedConfig('attachment.insertAction', v)}
                  />
                </div>

                {/* AT2 - 附件资源目录名（仅"复制到资源目录"时显示） */}
                {config.attachment.insertAction === 'copy-to-assets' && (
                  <>
                    <div className="settings-item">
                      <label className="settings-item-label">资源目录名称</label>
                      <SettingsTextInput
                        value={config.attachment.assetsFolderName}
                        placeholder="assets"
                        onChange={(v) => setNestedConfig('attachment.assetsFolderName', v)}
                      />
                    </div>
                    <div className="settings-item-hint">
                      <p>插入附件选择"复制到资源目录"时，附件将被复制到当前文件同级的此目录中。</p>
                    </div>
                  </>
                )}

                {/* AT3 - 预览方式 */}
                <div className="settings-item">
                  <label className="settings-item-label">预览方式</label>
                  <SettingsSegmentedControl
                    value={config.attachment.previewMode}
                    options={[
                      { value: 'system', label: '系统' },
                      { value: 'builtin', label: '内置' },
                    ]}
                    onChange={(v) => setNestedConfig('attachment.previewMode', v)}
                  />
                </div>
                <div className="settings-item-hint">
                  <p>选择"系统"将使用系统默认软件打开附件，选择"内置"将使用应用内预览。</p>
                </div>
              </div>
            )}

            {settingsActiveSection === 'ai' && <AiSettings />}

            {settingsActiveSection === 'git' && <GitSettings />}

            {settingsActiveSection === 'history' && <HistorySettings />}

            {settingsActiveSection === 'mcp' && <McpSettings />}

            {settingsActiveSection === 'shortcuts' && (
              <div className="settings-section settings-shortcuts">
                {SHORTCUT_GROUPS.map((group) => (
                  <div key={group.title} className="settings-shortcut-group">
                    <div className="settings-section-title">{group.title}</div>
                    <div className="settings-shortcut-list">
                      {group.items.map((item) => (
                        <div key={item.label} className="settings-shortcut-row">
                          <span className="settings-shortcut-label">{item.label}</span>
                          <ShortcutKeys shortcut={isMac ? item.mac : item.win} />
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
