/**
 * Mermaid Block - 主题管理
 *
 * 使用 MutationObserver 监听 document.documentElement 的 class 变化。
 * 主题切换不只是明暗之分（sepia / nord / bloom 系 / 自定义主题），
 * 因此以「主题签名」判断是否需要重新取色并重新渲染，而非只比较 .dark。
 *
 * @changelog
 * | 版本   | 变更说明                                         | 关联           |
 * | v1.1.0 | 任意主题切换都重新取色（原先只响应明暗切换）       | FEAT: 文本绘图 |
 * /@changelog
 *
 * @author hhhuilli
 */

import type { ThemeChangeCallback } from './types';
import { initMermaid, clearRenderCache, isDarkTheme, getThemeSignature } from './renderer';

// ---------------------------------------------------------------------------
// 状态
// ---------------------------------------------------------------------------

/** 已注册的主题变化回调（NodeView 重新渲染用） */
const callbacks: Set<ThemeChangeCallback> = new Set();

/** MutationObserver 实例 */
let observer: MutationObserver | null = null;

/** 主题样式落盘后的延迟取色计时器（主题 CSS 常在 class 变更之后注入） */
let settleTimer: ReturnType<typeof setTimeout> | null = null;

/** 上一次生效的主题签名 */
let lastSignature = '';

/** 主题样式稳定后再重新取色的延迟（ms） */
const THEME_SETTLE_MS = 60;

// ---------------------------------------------------------------------------
// 公共 API
// ---------------------------------------------------------------------------

/**
 * 获取当前是否为暗色模式
 */
export function isDarkMode(): boolean {
  return isDarkTheme();
}

/**
 * 注册主题变化回调
 * @returns 取消注册的函数
 */
export function onThemeChange(callback: ThemeChangeCallback): () => void {
  callbacks.add(callback);
  return () => {
    callbacks.delete(callback);
  };
}

/** 重新取色并通知所有 NodeView */
function refreshTheme(): void {
  initMermaid();
  const signature = getThemeSignature();
  if (signature === lastSignature) return;
  lastSignature = signature;

  // 主题换了，缓存的 SVG 里是旧配色
  clearRenderCache();

  const isDark = isDarkTheme();
  callbacks.forEach((cb) => cb(isDark));
}

/**
 * 启动主题监听
 * 应在插件初始化时调用一次
 */
export function startThemeObserver(): void {
  if (observer) return;

  // 初始检测
  initMermaid();
  lastSignature = getThemeSignature();

  // 监听 class 属性变化
  observer = new MutationObserver((mutations) => {
    const changed = mutations.some(
      (mutation) => mutation.type === 'attributes' && mutation.attributeName === 'class',
    );
    if (!changed) return;

    // 主题 class 与主题样式（含用户自定义 CSS）不是同时生效的，
    // 延迟一帧再取色，避免读到上一个主题的变量值
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      refreshTheme();
    }, THEME_SETTLE_MS);
  });

  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class'],
  });
}

/**
 * 停止主题监听
 * 应在插件销毁时调用
 */
export function stopThemeObserver(): void {
  if (settleTimer) {
    clearTimeout(settleTimer);
    settleTimer = null;
  }
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  callbacks.clear();
}
