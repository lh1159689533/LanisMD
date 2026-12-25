/**
 * 主题市场预览组件：在主内容区放大展示所选主题的真实渲染效果
 *
 * 内容区不再用色块占位，而是渲染一份覆盖主要节点的 markdown 示例（标题 / 段落 /
 * 列表 / 引用 / 代码块 / 表格 / 链接 / 强调等），并复用编辑器的主题排版样式
 * （.milkdown-editor-root .ProseMirror + --lanismd-* 变量），让用户在选择主题时
 * 能在大区域里直观感受每个节点的真实配色与排版。
 *
 * 窗口条 + 侧栏仍基于 manifest 的 preview 三色派生，用于呈现整体 UI 氛围。
 *
 * @changelog
 * | 版本   | 变更说明                                     | 关联                                              |
 * | v1.0.0 | 初始实现：主内容区主题放大预览 + 安装/启用/卸载 | REQ: 主题点击预览到右侧内容区 TECH: React 组件     |
 * | v1.1.0 | 内容区渲染真实 markdown 示例，复用编辑器排版    | REQ: 主题预览渲染 md 示例 TECH: marked + 编辑器样式 |
 * | v1.2.0 | 对齐 Milkdown 挂载层与列表 NodeView DOM 结构     | REQ: 主题预览 DOM 修正 TECH: 列表 NodeView        |
 * | v1.2.1 | 补齐编辑器类名、列表 data-spread 与配置属性       | REQ: 主题预览 DOM 修正 TECH: DOM 属性对齐         |
 * | v1.3.0 | 改用独立只读 Milkdown 实例渲染预览，移除 marked 手写包装 | REQ: 主题预览独立 Milkdown 实例 TECH: 只读预览编辑器 |
 * | v1.4.0 | 移除三色近似预览：未安装主题不再猜色，内容区改为占位提示 | REQ: 删除近似预览方案 TECH: 仅已安装主题加载真实 CSS |
 * | v1.5.0 | 未安装主题用 manifest.previewTokens 渲染内容区近似预览 | REQ: 支持未安装主题预览 TECH: previewTokens 作用域变量 |
 * | v1.5.1 | 修复已安装主题变量声明被 scopeThemeCss 误改为后代选择器导致 token 失效 | REQ: 主题预览 token 不生效 TECH: 区分并列/后代选择器改写 |
 * | v1.6.0 | 已安装/未安装统一走 previewTokens 方案，移除 scopeThemeCss 与真实 CSS 加载 | REQ: 预览统一 previewTokens 方案 TECH: 删除 scopeThemeCss |
 * | v1.6.1 | 白名单补齐 h1/h2 border-bottom，修复主题声明的标题下边框在预览中不生效 | REQ: 主题预览 h1 下边框 TECH: PREVIEW_TOKEN_KEYS |
 * /@changelog
 *
 * @author hhhuilli
 */

import { useEffect, useRef, useState } from 'react';
import { RiDownloadLine, RiDeleteBinLine } from 'react-icons/ri';
import { editorViewCtx } from '@milkdown/kit/core';

import { usePluginStore } from '@/stores/plugin-store';
import { useSettingsStore } from '@/stores/settings-store';
import { createReadonlyPreviewEditor } from '@/editor/preview-setup';
import { themeLoader } from '@/services';
import type { PluginManifest } from '@/types/plugin';

// 编辑器排版样式作用在 .milkdown-editor-root .ProseMirror 下，这里显式引入，
// 保证即使当前无打开文件（EditorCore 未挂载）主题预览也能继承完整的主题排版
import '@/styles/editor/index.css';
import '../../styles/plugins/theme-market-preview.css';

/** manifest.preview 缺失时的窗口条/侧栏占位色（仅用于 UI 氛围，不参与内容渲染） */
const PLACEHOLDER_PREVIEW = {
  background: '#f5f5f5',
  foreground: '#333333',
  accent: '#2563eb',
};

/**
 * 预览画布内容区消费的最小 CSS token 键集（对应 manifest.previewTokens 的声明范围）。
 *
 * 这些键严格对应「未安装主题」时预览画布实际渲染的节点：
 * 1. 画布框架层（theme-market-preview.css）：窗口条 + 模拟侧栏 + 画布容器
 * 2. 只读 Milkdown 内容区的编辑器排版样式（PREVIEW_MARKDOWN 覆盖 H1/正文行内
 *    样式/无序有序列表/引用/表格/分割线，无代码块、任务列表、图片等）
 *
 * 未在此清单内的变量（语法高亮族、任务列表族、标题 H3-H6、引用分级、间距/圆角/
 * 字号等基础设计 token）不参与内容区预览，避免 token 声明发散。
 */
const PREVIEW_TOKEN_KEYS = [
  // 画布框架层
  '--lanismd-editor-bg',
  '--lanismd-sidebar-bg',
  '--lanismd-sidebar-border',
  '--lanismd-sidebar-active',
  '--lanismd-sidebar-active-text',
  '--lanismd-sidebar-text',
  // 内容排版层
  '--lanismd-editor-text',
  '--lanismd-heading-color',
  '--lanismd-text-muted',
  '--lanismd-link-color',
  '--lanismd-link-hover',
  '--lanismd-inline-code-bg',
  '--lanismd-inline-code-text',
  '--lanismd-blockquote-border',
  '--lanismd-blockquote-text',
  '--lanismd-blockquote-bg',
  '--lanismd-blockquote-l1-border-color',
  '--lanismd-blockquote-l1-bg',
  '--lanismd-blockquote-l1-text-color',
  '--lanismd-table-border',
  '--lanismd-table-header-bg',
  '--lanismd-table-row-hover',
  '--lanismd-titlebar-bg',
  '--lanismd-titlebar-text',
  '--lanismd-hr-color',
  '--lanismd-accent',
  // 可选增强（主题显式区分时还原，缺省回退上文变量）
  '--lanismd-h1-color',
  '--lanismd-h2-color',
  '--lanismd-ul-marker-color',
  '--lanismd-ol-marker-color',
  '--lanismd-font-sans',
  '--lanismd-editor-border',
  '--lanismd-h1-border-bottom',
  '--lanismd-h2-border-bottom',
] as const;

/**
 * 将 manifest.previewTokens 拼成一段作用域 CSS 变量声明。
 *
 * 输出形如 `.tm-preview-scope { --lanismd-accent: ...; ... }`，注入到
 * <head>（data-theme-preview 标记）后，变量仅在预览容器内生效。已安装与未安装
 * 主题均走此方案（市场拿到的都是同一份携带 previewTokens 的 manifest）。
 *
 * 仅保留 PREVIEW_TOKEN_KEYS 白名单内的键，过滤掉作者误填的非预览变量，
 * 避免无关 token 污染预览容器。
 */
function buildPreviewTokensCss(tokens: Record<string, string>): string {
  const declarations = PREVIEW_TOKEN_KEYS.filter((key) => key in tokens)
    .map((key) => `${key}: ${tokens[key]};`)
    .join('\n  ');
  if (!declarations) return '';
  return `.tm-preview-scope {\n  ${declarations}\n}`;
}

/**
 * 主题预览的 markdown 示例：覆盖编辑器主要节点，
 * 用于直观呈现主题对各类内容的真实渲染效果
 */
const PREVIEW_MARKDOWN = `# 这是标题 H1
这是一段**加粗**、*斜体*、~~删除线~~与 \`行内代码\` 混排的正文，还包含一个[链接](https://example.com)示例。

## 列表
- 无序列表项一
- 无序列表项二
  - 嵌套列表项
- 无序列表项三

1. 有序列表项一
2. 有序列表项二
3. 有序列表项三

## 引用

> 这是一段引用文字，用于展示引用块的样式与配色。

## 表格

| 名称   | 类型   | 说明         |
| ------ | ------ | ------------ |
| 标题   | string | 文档标题     |
| 内容   | string | 文档正文     |

---

以上是主题预览示例。`;

/**
 * 预览画布局部主题作用域：
 * 无论主题是否已安装，统一用 manifest.previewTokens 拼作用域变量声明渲染内容区。
 *
 * CSS 注入到 <head>（data-theme-preview 标记），并给预览容器加 `.tm-preview-scope`
 * 类，使变量在预览容器内局部生效，不会覆盖当前编辑器主题。
 *
 * 之所以不区分已安装/未安装：两者在市场上拿到的都是同一份完整 PluginManifest，
 * 都携带 previewTokens。走同一套「previewTokens → .tm-preview-scope 变量」方案，
 * 可避免已安装主题额外加载真实 CSS 再做选择器改写（那条路径曾因把 `.theme-<id>`
 * 变量声明误改成后代选择器而失效），并保证已安装/未安装预览表现完全一致。
 */
function usePreviewThemeScope(manifest: PluginManifest): string {
  const [scopeClass, setScopeClass] = useState('');

  useEffect(() => {
    let styleElement: HTMLStyleElement | null = null;

    const tokens = manifest.previewTokens;
    if (tokens && Object.keys(tokens).length > 0) {
      const css = buildPreviewTokensCss(tokens);
      if (css) {
        styleElement = document.createElement('style');
        styleElement.setAttribute('data-theme-preview', manifest.id);
        styleElement.textContent = css;
        document.head.appendChild(styleElement);
        setScopeClass('tm-preview-scope');
      }
    }

    return () => {
      styleElement?.remove();
      setScopeClass('');
    };
  }, [manifest.id, manifest.previewTokens]);

  return scopeClass;
}

/**
 * 将任意 CSS 颜色（#hex / rgb() / oklch() / 颜色关键字等）按给定 alpha
 * 叠加透明度，返回带透明度的颜色字符串。
 *
 * 早期实现只支持 #hex，遇到市场 manifest 里的 oklch() 颜色会 parseInt 出
 * NaN，生成 rgba(NaN, NaN, NaN, a) 这种无效色，导致窗口条/侧栏占位色失效。
 * 这里统一走 color-mix（浏览器原生支持 hex/oklch/rgb 混色），不再手写解析。
 */
function withAlpha(color: string, alpha: number): string {
  // alpha 归一化到 0~1，并转成百分比（color-mix 的百分比参数）
  const pct = Math.round(Math.min(1, Math.max(0, alpha)) * 100);
  return `color-mix(in oklab, ${color} ${pct}%, transparent)`;
}

/**
 * 内容区的只读 Milkdown 渲染器：用独立实例渲染示例 markdown。
 *
 * 只挂载渲染所需的插件（见 preview-setup.ts），不注册 tooltip / 手柄 / slash 等
 * 交互插件，创建后即设为只读。挂载层结构与主编辑器一致（.milkdown-editor-root
 * -> .milkdown -> .ProseMirror.editor），使主题排版样式完整命中。
 */
function ReadonlyPreviewEditor({
  showLineNumbers,
  codeBlockStyle,
}: {
  showLineNumbers: boolean;
  codeBlockStyle: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    let cancelled = false;
    // 只读预览：内容固定，仅挂载一次
    const editor = createReadonlyPreviewEditor(root, PREVIEW_MARKDOWN);

    editor
      .create()
      .then((instance) => {
        if (cancelled) {
          instance.destroy();
          return;
        }
        // 关闭可编辑，隐藏选区光标，呈现纯只读排版
        instance.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          view.setProps({ editable: () => false });
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          console.error('[ThemeMarketPreview] 创建只读预览编辑器失败:', err);
        }
      });

    return () => {
      cancelled = true;
      editor.destroy();
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className="milkdown-editor-root tm-preview-prose"
      data-show-line-numbers={showLineNumbers}
      data-code-block-style={codeBlockStyle}
      spellCheck={false}
      autoCorrect="off"
      autoCapitalize="off"
    />
  );
}

/** 放大版模拟界面预览：窗口条 + 侧栏 + 只读 Milkdown 内容区 */
function MarketPreviewCanvas({ manifest }: { manifest: PluginManifest }) {
  const preview = manifest.preview ?? PLACEHOLDER_PREVIEW;
  const { background } = preview;
  const showLineNumbers = useSettingsStore(
    (s) => s.config.editor.codeBlock?.showLineNumbers !== false,
  );
  const codeBlockStyle = useSettingsStore((s) => s.config.editor.codeBlock?.style ?? 'classic');

  // 是否携带作者声明的预览 token（决定内容区能否渲染示例）
  const hasPreviewTokens =
    !!manifest.previewTokens && Object.keys(manifest.previewTokens).length > 0;

  // 局部主题作用域：统一用 previewTokens 近似还原（已安装/未安装表现一致）
  const scopeClass = usePreviewThemeScope(manifest);

  return (
    <div className={`tm-preview-canvas ${scopeClass}`} style={{ backgroundColor: background }}>
      {/* 窗口条：三个 macOS 圆点 */}
      <div className="tm-preview-titlebar">
        <span className="tm-preview-dot" style={{ backgroundColor: '#ff5f56' }} />
        <span className="tm-preview-dot" style={{ backgroundColor: '#ffbd2e' }} />
        <span className="tm-preview-dot" style={{ backgroundColor: '#27c93f' }} />
      </div>

      <div className="tm-preview-body">
        {/* 模拟侧栏 */}
        <div className="tm-preview-sidebar">
          <span className="tm-preview-sidebar-active">演示主题1</span>
          {Array.from({ length: 6 }).map((_, i) => (
            <span key={i} className="tm-preview-sidebar-line">
              演示主题{i + 2}
            </span>
          ))}
        </div>

        {/* 内容区：携带 previewTokens → 渲染示例；否则 → 占位提示 */}
        <div className="tm-preview-content">
          {hasPreviewTokens ? (
            <ReadonlyPreviewEditor
              showLineNumbers={showLineNumbers}
              codeBlockStyle={codeBlockStyle}
            />
          ) : (
            <div className="tm-preview-placeholder">安装后可预览主题效果</div>
          )}
        </div>
      </div>
    </div>
  );
}

/** 主内容区主题预览：名称 + 操作按钮 + 介绍 + 大图预览 + 元信息 */
export function ThemeMarketPreview({ manifest }: { manifest: PluginManifest }) {
  const { installed, installingId, install, uninstall } = usePluginStore();
  const config = useSettingsStore((s) => s.config);
  const setConfig = useSettingsStore((s) => s.setConfig);

  const isInstalled = installed.some((t) => t.id === manifest.id);
  const isEnabled = config.theme === `custom:${manifest.id}`;

  const enable = async () => {
    setConfig('theme', `custom:${manifest.id}`);
    await themeLoader.listUserThemes();
  };

  return (
    <div className="theme-market-preview">
      {/* 顶部：主题名 + 版本 + 操作按钮 */}
      <div className="tm-preview-header">
        <div className="tm-preview-title">
          <span className="tm-preview-name">{manifest.name}</span>
          <span className="tm-preview-version">v{manifest.version}</span>
        </div>
        <div className="tm-preview-actions">
          {isInstalled ? (
            <>
              {isEnabled ? (
                <span className="tm-preview-enabled">已启用</span>
              ) : (
                <button className="plugin-btn plugin-btn-enable" onClick={enable}>
                  启用
                </button>
              )}
              <button
                className="plugin-btn plugin-btn-danger"
                onClick={() => uninstall(manifest.id)}
                title="卸载"
              >
                <RiDeleteBinLine size={14} />
                <span>卸载</span>
              </button>
            </>
          ) : (
            <button
              className="plugin-btn plugin-btn-install"
              onClick={() => install(manifest)}
              disabled={installingId === manifest.id}
            >
              <RiDownloadLine size={14} />
              <span>{installingId === manifest.id ? '安装中...' : '安装'}</span>
            </button>
          )}
        </div>
      </div>

      {/* 介绍描述 */}
      {manifest.description && <p className="tm-preview-desc">{manifest.description}</p>}

      {/* 元信息：作者 / 许可 / 主页，置于预览上方 */}
      <dl className="tm-preview-meta">
        {manifest.author && (
          <div className="tm-preview-meta-row">
            <dt>作者</dt>
            <dd>{manifest.author}</dd>
          </div>
        )}
        {manifest.license && (
          <div className="tm-preview-meta-row">
            <dt>许可</dt>
            <dd>{manifest.license}</dd>
          </div>
        )}
        {manifest.homepage && (
          <div className="tm-preview-meta-row">
            <dt>主页</dt>
            <dd className="tm-preview-meta-link">{manifest.homepage}</dd>
          </div>
        )}
      </dl>

      {/* 放大预览图：占据剩余空间并铺满 */}
      <MarketPreviewCanvas manifest={manifest} />
    </div>
  );
}

export default ThemeMarketPreview;
