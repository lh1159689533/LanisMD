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

/** 未安装主题时的窗口条/侧栏占位色（仅用于 UI 氛围，不参与内容渲染） */
const PLACEHOLDER_PREVIEW = {
  background: '#f5f5f5',
  foreground: '#333333',
  accent: '#2563eb',
};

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
 * 仅已安装主题加载其真实 CSS（未安装主题不渲染内容，无近似色）。
 * CSS 注入到 <head>（data-theme-preview 标记），并给预览容器加 theme-<id> 类，
 * 使变量在预览容器内局部生效，不会覆盖当前编辑器主题。
 *
 * 关键：主题 CSS 内含 `[class*="theme-bloom"]`、`.theme-<id>` 等顶层选择器，
 * 若原样全局注入会命中主应用根元素（真实启用主题时根元素也会挂 theme-* 类），
 * 导致预览一个「未启用」的主题就污染整个应用主题。这里将主题 CSS 的顶层选择器
 * 统一改写为 `.tm-preview-scope` 作用域内，确保只作用于预览容器，绝不外泄。
 */
function usePreviewThemeScope(manifest: PluginManifest, isInstalled: boolean): string {
  const [scopeClass, setScopeClass] = useState('');

  useEffect(() => {
    let styleElement: HTMLStyleElement | null = null;
    let cancelled = false;

    const apply = async () => {
      // 未安装：无真实 CSS 可加载，不注入任何样式，返回空作用域
      if (!isInstalled) return;

      try {
        const theme = await themeLoader.loadUserTheme(manifest.id);
        if (theme && !cancelled) {
          styleElement = document.createElement('style');
          styleElement.setAttribute('data-theme-preview', manifest.id);
          styleElement.textContent = scopeThemeCss(theme.cssContent);
          document.head.appendChild(styleElement);
          setScopeClass(`tm-preview-scope theme-${manifest.id}`);
        }
      } catch (err) {
        console.error('[ThemeMarketPreview] 加载主题 CSS 失败:', err);
      }
    };

    void apply();

    return () => {
      cancelled = true;
      styleElement?.remove();
      setScopeClass('');
    };
  }, [manifest.id, isInstalled]);

  return scopeClass;
}

/**
 * 将主题 CSS 的顶层选择器限定到 `.tm-preview-scope` 作用域内，避免全局污染。
 *
 * 主题 CSS 里存在两类会外泄的选择器：
 * 1. `.theme-<id> { --lanismd-*: ... }` —— 变量规则，若命中主应用根元素会覆盖全局变量
 * 2. `[class*="theme-bloom"]` / `[class*="theme-bloom"] .milkdown...` 等属性选择器
 *    —— 命中 class 含 theme-bloom 的任意元素（含主应用根元素残留类）
 *
 * 处理策略（轻量文本改写，不引入 CSS 解析器）：
 * - `@font-face`、`@import` 等 at-rule 原样保留（字体定义无作用域，全局复用安全）
 * - 其余顶层规则选择器统一前置 `.tm-preview-scope `，使变量与排版规则只作用于预览容器
 * - 由于预览容器会被同时加上 `tm-preview-scope` 与 `theme-<id>` 类，原选择器在容器内
 *   依旧命中，视觉还原度不变
 */
function scopeThemeCss(css: string): string {
  const parts = css.split(/(@(?:font-face|import|keyframes|media|supports|charset)[^;{]*?\{[^}]*\})/g);
  return parts
    .map((part) => {
      if (/^@(?:font-face|import|keyframes|media|supports|charset)/.test(part)) {
        return part;
      }
      // 对普通规则块，将顶层选择器前置 .tm-preview-scope
      return part.replace(
        /([^{}]+)\{/g,
        (_block, selectors: string) => {
          const scoped = selectors
            .split(',')
            .map((s) => `.tm-preview-scope ${s.trim()}`)
            .join(',\n');
          return `${scoped} {`;
        },
      );
    })
    .join('');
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
function MarketPreviewCanvas({
  manifest,
  isInstalled,
}: {
  manifest: PluginManifest;
  isInstalled: boolean;
}) {
  const preview = manifest.preview ?? PLACEHOLDER_PREVIEW;
  const { background } = preview;
  const showLineNumbers = useSettingsStore(
    (s) => s.config.editor.codeBlock?.showLineNumbers !== false,
  );
  const codeBlockStyle = useSettingsStore((s) => s.config.editor.codeBlock?.style ?? 'classic');

  // 局部主题作用域：仅已安装主题加载真实 CSS，让内容区反映所选主题配色
  const scopeClass = usePreviewThemeScope(manifest, isInstalled);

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

        {/* 内容区：已安装 → 独立只读 Milkdown 实例渲染示例；未安装 → 占位提示 */}
        <div className="tm-preview-content">
          {isInstalled ? (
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
      <MarketPreviewCanvas manifest={manifest} isInstalled={isInstalled} />
    </div>
  );
}

export default ThemeMarketPreview;
