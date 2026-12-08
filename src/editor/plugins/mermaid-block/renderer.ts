/**
 * Mermaid Block - 渲染引擎
 *
 * 负责 Mermaid 图表的渲染，包含：
 * - 初始化和主题配置
 * - 异步渲染和错误处理
 * - LRU 缓存机制（最多 100 条）
 *
 * @changelog
 * | 版本   | 变更说明                                             | 关联           |
 * | v1.1.0 | 配色改为从当前主题变量派生，缓存键改用主题签名         | FEAT: 文本绘图 |
 * /@changelog
 *
 * @author hhhuilli
 */

import mermaid from 'mermaid';
import type { MermaidRenderResult } from './types';
import { CACHE_MAX_SIZE } from './types';
import { resolveMermaidPalette } from './colors';

// ---------------------------------------------------------------------------
// 缓存
// ---------------------------------------------------------------------------

/** LRU 缓存：code -> svg */
const renderCache = new Map<string, string>();

/** 简单的 hash 函数，用于缓存键 */
function hashCode(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0;
  }
  return String(hash);
}

/** 清除渲染缓存 */
export function clearRenderCache(): void {
  renderCache.clear();
}

// ---------------------------------------------------------------------------
// 渲染 ID 计数器
// ---------------------------------------------------------------------------

let renderIdCounter = 0;

/**
 * 清理 Mermaid 渲染时残留的临时 DOM 节点
 *
 * mermaid.render() 会在 document.body 中创建 <div id="d{id}"> 作为临时容器，
 * 渲染完成或失败后可能不会自动移除，导致"幽灵元素"残留在页面上。
 */
function cleanupMermaidTempNode(id: string): void {
  // Mermaid 内部会在 id 前加 'd' 前缀
  const tempNode = document.getElementById(`d${id}`);
  if (tempNode) {
    tempNode.remove();
  }
}

// ---------------------------------------------------------------------------
// 初始化
// ---------------------------------------------------------------------------

/** 当前主题签名，主题切换后用于失效渲染缓存 */
let currentSignature = '';

/** 当前是否为暗色主题 */
let currentIsDark = false;

/**
 * 初始化 Mermaid 配置
 *
 * 配色全部来自当前主题的 CSS 变量（见 colors.ts），不再写死冷灰色板：
 * 画布 = 编辑器底色，节点 = 底色与文字色的低比例混合，子图 = 更淡的混合，
 * 因此图表在任何主题下都与页面同色，不会出现白灰色块压在暖色页面上。
 */
export function initMermaid(): void {
  const palette = resolveMermaidPalette();
  currentSignature = palette.signature;
  currentIsDark = palette.isDark;

  mermaid.initialize({
    startOnLoad: false,
    theme: palette.isDark ? 'dark' : 'default',
    securityLevel: 'loose',
    fontFamily: palette.fontFamily,
    themeVariables: {
      // 画布与文字
      background: palette.bg,
      textColor: palette.text,
      titleColor: palette.heading,
      fontFamily: palette.fontFamily,
      // 节点
      primaryColor: palette.surface,
      primaryTextColor: palette.text,
      primaryBorderColor: palette.border,
      secondaryColor: palette.surfaceAlt,
      tertiaryColor: palette.bg,
      mainBkg: palette.surface,
      nodeBorder: palette.border,
      nodeTextColor: palette.text,
      // 连线与连线标签
      lineColor: palette.line,
      edgeLabelBackground: palette.bg,
      labelTextColor: palette.text,
      // 子图（subgraph）
      clusterBkg: palette.clusterBkg,
      clusterBorder: palette.border,
      // 时序图 / 状态图 / 类图
      actorBkg: palette.surface,
      actorTextColor: palette.text,
      actorBorder: palette.border,
      actorLineColor: palette.line,
      signalColor: palette.line,
      signalTextColor: palette.text,
      labelBoxBkgColor: palette.surface,
      labelBoxBorderColor: palette.border,
      loopTextColor: palette.text,
      activationBkgColor: palette.surfaceAlt,
      activationBorderColor: palette.border,
      sequenceNumberColor: palette.bg,
      altBackground: palette.surfaceAlt,
      classText: palette.text,
      // 注释块
      noteBkgColor: palette.noteBg,
      noteBorderColor: palette.border,
      noteTextColor: palette.text,
    },
  });
}

/** 当前主题是否为深色 */
export function isDarkTheme(): boolean {
  return currentIsDark;
}

/** 当前主题签名，主题管理据此判断配色是否真的变了 */
export function getThemeSignature(): string {
  return currentSignature;
}

// ---------------------------------------------------------------------------
// 渲染
// ---------------------------------------------------------------------------

/**
 * 渲染 Mermaid 代码为 SVG
 * @param code Mermaid 源码
 * @returns 渲染结果
 */
export async function renderMermaid(code: string): Promise<MermaidRenderResult> {
  const trimmed = code.trim();
  if (!trimmed) {
    return { success: false, error: '代码为空' };
  }

  // 检查缓存（主题签名进键，避免换主题后复用旧配色的 SVG）
  const cacheKey = hashCode(`${currentSignature}:${trimmed}`);
  const cached = renderCache.get(cacheKey);
  if (cached) {
    // LRU：命中时删除再重新插入，保持最近使用的在末尾
    renderCache.delete(cacheKey);
    renderCache.set(cacheKey, cached);
    return { success: true, svg: cached };
  }

  const id = `mermaid-render-${++renderIdCounter}`;

  try {
    const { svg } = await mermaid.render(id, trimmed);

    // 清理 Mermaid 残留的临时渲染容器
    cleanupMermaidTempNode(id);

    // 写入缓存
    renderCache.set(cacheKey, svg);

    // 淘汰超出上限的旧条目
    if (renderCache.size > CACHE_MAX_SIZE) {
      const firstKey = renderCache.keys().next().value;
      if (firstKey !== undefined) {
        renderCache.delete(firstKey);
      }
    }

    return { success: true, svg };
  } catch (err) {
    // 渲染失败时也要清理临时容器，否则会残留在 DOM 中
    cleanupMermaidTempNode(id);

    const message = err instanceof Error ? err.message : String(err);
    return { success: false, error: message };
  }
}
