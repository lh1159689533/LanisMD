/**
 * 润色专用浮动弹窗
 *
 * 定位在当前选择内容最后一行下方，和编辑区等宽。
 * 显示润色状态（润色中... / 已完成 / 出错），完成后显示接受/拒绝按钮。
 * 与 diff-decorations 配合：diff 以 Decoration 内联在编辑器正文内，
 * 弹窗只负责状态展示与全局接受 / 拒绝。
 *
 * 润色取舍期间锁定内容区滚动：diff 装饰锚定文档位置，滚动会导致弹窗与
 * 正文错位、也容易在点击逐处取舍时误触。弹窗打开即锁定、销毁即恢复。
 *
 * @changelog
 * | 版本   | 变更说明                                  | 关联                  |
 * | v1.1.0 | 状态行前显示 AI icon；点击外部区域播放抖动 | REQ: AI 弹窗体验优化 |
 * | v2.0.0 | 显示润色风格与逐处取舍统计；遮罩承载 diff   | REQ: AI 体验短板-润色 |
 * | v3.0.0 | 去掉遮罩，diff 内联到正文                  | REQ: 润色内联 diff 标记 |
 * | v3.1.0 | 弹窗定位到选区最后一行下方；锁定内容区滚动  | REQ: 润色内联 diff 标记 |
 * /@changelog
 *
 * @author hhhuilli
 */

import type { EditorView } from '@milkdown/kit/prose/view';

import type { AiTokenUsage } from '@/services/ai/usage';

import { createAiIcon, playShake } from './ai-visual';
import type { DiffSummary } from './diff-decorations';
import { createUsageLabel } from './usage-label';

export interface PolishPopupOptions {
  view: EditorView;
  /** 选区起始位置 */
  from: number;
  /** 选区结束位置 */
  to: number;
  /** 风格名称（如 润色 / 精简 / 纠错），用于状态文案 */
  styleLabel?: string;
  /** 接受回调 */
  onAccept: () => void;
  /** 拒绝回调 */
  onReject: () => void;
}

export interface PolishPopupHandle {
  /** 设为流式生成中状态 */
  setStreaming: () => void;
  /** 推理模型思考阶段（尚未输出正文） */
  setThinking: () => void;
  /** 设为完成状态（显示接受/拒绝按钮）；传入改动处统计时显示在状态行 */
  setDone: (summary?: DiffSummary) => void;
  /** 逐处取舍变化时更新统计 */
  setSummary: (summary: DiffSummary) => void;
  /** 设为错误状态 */
  setError: (message: string) => void;
  /** 显示本次 token 用量（完成后调用） */
  setUsage: (usage: AiTokenUsage) => void;
  /** 把弹窗重新定位到指定元素下方（diff 渲染完成后，用于对齐选区实际最后一行） */
  placeBelow: (el: HTMLElement) => void;
  /** 销毁弹窗 */
  destroy: () => void;
}

/**
 * 创建润色弹窗。
 */
export function createPolishPopup(options: PolishPopupOptions): PolishPopupHandle {
  const { view, onAccept, onReject } = options;
  const styleLabel = options.styleLabel ?? '润色';

  // 弹窗容器（不再使用全屏遮罩，直接挂到 body，浮在选区下方）
  const popup = document.createElement('div');
  popup.className = 'lanismd-polish-popup';
  popup.dataset.status = 'pending';

  // 状态指示行
  const statusRow = document.createElement('div');
  statusRow.className = 'lanismd-polish-popup-status';

  const statusText = document.createElement('span');
  statusText.className = 'lanismd-polish-popup-status-text';
  statusText.textContent = `${styleLabel}中...`;

  // 加载动画指示器
  const spinner = document.createElement('span');
  spinner.className = 'lanismd-polish-popup-spinner';

  statusRow.appendChild(createAiIcon());
  statusRow.appendChild(spinner);
  statusRow.appendChild(statusText);

  // 操作按钮区
  const actionsEl = document.createElement('div');
  actionsEl.className = 'lanismd-polish-popup-actions';

  const acceptBtn = document.createElement('button');
  acceptBtn.className = 'lanismd-polish-popup-btn lanismd-polish-popup-btn-accept';
  acceptBtn.textContent = '接受';
  acceptBtn.type = 'button';

  const rejectBtn = document.createElement('button');
  rejectBtn.className = 'lanismd-polish-popup-btn lanismd-polish-popup-btn-reject';
  rejectBtn.textContent = '拒绝';
  rejectBtn.type = 'button';

  actionsEl.appendChild(acceptBtn);
  actionsEl.appendChild(rejectBtn);

  // 用量标签：紧跟「润色完成」状态文字（右侧为接受 / 拒绝按钮）
  const usageLabel = createUsageLabel('inline');
  statusRow.appendChild(usageLabel.el);

  popup.appendChild(statusRow);
  popup.appendChild(actionsEl);

  // 按钮事件
  acceptBtn.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    destroy();
    onAccept();
  });

  rejectBtn.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    destroy();
    onReject();
  });

  // 点击外部区域：播放抖动提示（润色进行中不允许随意关闭）
  // 点击 diff 按钮（正文内的逐处取舍）不触发抖动
  function handleDocumentMousedown(e: MouseEvent) {
    if (popup.contains(e.target as Node)) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-diff-hunk-index]')) return;
    playShake(popup);
  }
  document.addEventListener('mousedown', handleDocumentMousedown);

  // Esc 键拒绝
  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      destroy();
      onReject();
    }
  }
  document.addEventListener('keydown', handleKeydown, true);

  // 挂载到 body
  document.body.appendChild(popup);

  // 锁定内容区滚动：diff 装饰锚定文档位置，取舍期间滚动会造成错位与误触
  const scrollLock = lockScroll(view);

  // 定位弹窗：显示到当前选择内容最后一行下方，和编辑区等宽
  positionPopup(view, popup, options.to);

  /** 状态行显示改动处统计；有拒绝项时主按钮改为「应用所选」 */
  function applySummary({ total, accepted, rejected }: DiffSummary) {
    if (total === 0) {
      statusText.textContent = `${styleLabel}完成，没有需要修改的地方`;
      acceptBtn.textContent = '接受';
      return;
    }
    const decided =
      accepted + rejected > 0 ? `，已接受 ${accepted} 处、拒绝 ${rejected} 处` : '，可逐处取舍';
    statusText.textContent = `${styleLabel}完成：共 ${total} 处修改${decided}`;
    acceptBtn.textContent = rejected > 0 ? '应用所选' : '接受';
  }

  // 销毁函数
  function destroy() {
    document.removeEventListener('keydown', handleKeydown, true);
    document.removeEventListener('mousedown', handleDocumentMousedown);
    scrollLock.unlock();
    if (popup.parentElement) {
      popup.parentElement.removeChild(popup);
    }
  }

  const handle: PolishPopupHandle = {
    setStreaming: () => {
      popup.dataset.status = 'streaming';
      statusText.textContent = `${styleLabel}中...`;
    },
    setUsage: (usage) => usageLabel.set(usage),
    setThinking: () => {
      popup.dataset.status = 'streaming';
      statusText.textContent = '深度思考中...';
    },
    setDone: (summary) => {
      popup.dataset.status = 'done';
      if (summary) applySummary(summary);
      else statusText.textContent = `${styleLabel}完成`;
    },
    setSummary: (summary) => applySummary(summary),
    placeBelow: (el) => placePopupBelow(view, popup, el),
    setError: (message: string) => {
      popup.dataset.status = 'error';
      statusText.textContent = message;
      // 出错时无 diff 标记，恢复内容区滚动，避免用户被卡住
      scrollLock.unlock();
    },
    destroy,
  };

  return handle;
}

// ---------------------------------------------------------------------------
// 定位工具
// ---------------------------------------------------------------------------

/**
 * 将弹窗定位到当前选择内容最后一行下方，和编辑区等宽。
 *
 * `to` 为选区结束位置，`coordsAtPos(to)` 即选区最后一行的坐标，
 * 弹窗贴在其下方。当下方空间不足时，翻转到选区第一行上方显示。
 * 仅用于生成中的初始定位；diff 渲染完成后由 placeBelow 重新对齐。
 */
function positionPopup(view: EditorView, popup: HTMLElement, to: number) {
  try {
    const endCoords = view.coordsAtPos(to);
    const editorDom = view.dom;
    const editorRect = editorDom.getBoundingClientRect();

    popup.style.position = 'fixed';
    popup.style.left = `${editorRect.left}px`;
    popup.style.width = `${editorRect.width}px`;
    popup.style.top = 'auto';
    popup.style.bottom = 'auto';
    popup.style.top = `${endCoords.bottom + 8}px`;

    // 延迟调整确保弹窗在视口内：下方超出时翻转到选区上方
    requestAnimationFrame(() => {
      const rect = popup.getBoundingClientRect();
      const viewportHeight = window.innerHeight;
      if (rect.bottom > viewportHeight - 16) {
        popup.style.top = `${Math.max(16, endCoords.top - rect.height - 8)}px`;
      }
    });
  } catch {
    // 定位失败时回退到编辑区底部
    const editorDom = view.dom;
    const editorRect = editorDom.getBoundingClientRect();
    popup.style.position = 'fixed';
    popup.style.left = `${editorRect.left}px`;
    popup.style.width = `${editorRect.width}px`;
    popup.style.top = 'auto';
    popup.style.bottom = '16px';
  }
}

/**
 * 把弹窗重新定位到指定元素（diff 装饰最后一个按钮）下方，和编辑区等宽。
 * diff 装饰渲染后会撑高选区内容，必须用装饰后的真实 DOM 边界重新对齐，
 * 否则弹窗会停在被撑高的文字中间。下方空间不足时翻转到元素上方。
 */
function placePopupBelow(view: EditorView, popup: HTMLElement, anchor: HTMLElement) {
  const editorDom = view.dom;
  const editorRect = editorDom.getBoundingClientRect();
  popup.style.position = 'fixed';
  popup.style.left = `${editorRect.left}px`;
  popup.style.width = `${editorRect.width}px`;
  popup.style.top = 'auto';
  popup.style.bottom = 'auto';

  requestAnimationFrame(() => {
    const anchorRect = anchor.getBoundingClientRect();
    const rect = popup.getBoundingClientRect();
    const below = anchorRect.bottom + 8;
    if (below + rect.height <= window.innerHeight - 16) {
      popup.style.top = `${below}px`;
    } else {
      popup.style.top = `${Math.max(16, anchorRect.top - rect.height - 8)}px`;
    }
  });
}

// ---------------------------------------------------------------------------
// 滚动锁定
// ---------------------------------------------------------------------------

/** 滚动锁句柄：unlock 恢复锁定前的 overflow 样式 */
interface ScrollLock {
  unlock: () => void;
}

/** 向上查找真正的滚动容器（overflow: auto/scroll 且有可滚动内容） */
function findScrollContainer(el: HTMLElement | null): HTMLElement | null {
  while (el) {
    const { overflow, overflowY } = getComputedStyle(el);
    const hasOverflowStyle =
      overflow === 'auto' ||
      overflow === 'scroll' ||
      overflowY === 'auto' ||
      overflowY === 'scroll';
    if (hasOverflowStyle && el.scrollHeight > el.clientHeight) {
      return el;
    }
    el = el.parentElement;
  }
  return null;
}

/**
 * 锁定编辑器内容区的滚动：记录滚动容器当前的 overflow / overflowY，
 * 临时改为 hidden，避免取舍期间正文滚动导致 diff 装饰与弹窗错位。
 */
function lockScroll(view: EditorView): ScrollLock {
  const container = findScrollContainer(view.dom.parentElement);
  if (!container) return { unlock: () => {} };

  const prevOverflow = container.style.overflow;
  const prevOverflowY = container.style.overflowY;
  container.style.overflow = 'hidden';
  container.style.overflowY = 'hidden';

  let unlocked = false;
  return {
    unlock: () => {
      if (unlocked) return;
      unlocked = true;
      container.style.overflow = prevOverflow;
      container.style.overflowY = prevOverflowY;
    },
  };
}
