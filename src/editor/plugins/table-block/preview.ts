/**
 * Table Block - 放大查看
 *
 * 点击「放大」在覆盖全屏的预览层中打开表格。这里渲染的是表格的克隆 DOM 而不是
 * 图片快照：遮罩里的表格按更宽的版面重新排版，单元格窄时折成 3 行的文字在放大后
 * 可能只占 2 行，列宽也按内容重新分配，与在宽窗口里看同一张表的表现一致。
 *
 * 克隆体挂进带 `milkdown-editor-root` / `ProseMirror` 祖先的容器，表格样式仍命中
 * editor/table.css 的作用域规则，不必再维护一套放大态样式。
 *
 * 放大视图是只读静态浏览，不提供缩放与编辑：缩放会让可用行宽变化，与「按宽度重排」
 * 的目的互相打架，保持一版到底更直观。
 *
 * @changelog
 * | 版本   | 变更说明                                    | 关联                     |
 * | v1.0.0 | 初始实现：以 SVG 快照接入图片预览层         | FEAT: 表格放大/导出/删除 |
 * | v1.1.0 | 改为克隆 DOM 重排：文字随更宽的版面重新折行 | FEAT: 表格放大/导出/删除 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { TABLE_WRAP_CLASS } from './schema-extend';

/** 遮罩根节点类名，需与 styles/editor/table-toolbar.css 保持一致 */
const OVERLAY_CLASS = 'lanismd-table-block__preview';

/** 预览层内为表格样式提供作用域的包装类名 */
const SCOPE_CLASS = 'lanismd-table-block__preview-scope';

/** 内部关闭事件名，用于解绑键盘监听 */
const CLOSE_EVENT = 'lanismd-table-preview-close';

/** 淡出结束后移除节点的兜底延迟（ms） */
const REMOVE_DELAY = 260;

/** 关闭按钮图标 */
const CLOSE_ICON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

// ---------------------------------------------------------------------------
// 克隆
// ---------------------------------------------------------------------------

/**
 * 复制表格 DOM，并为放大版面做必要清理
 *
 * - 去掉 colgroup：编辑器里的列宽是内容驱动的实际宽度，沿用会把放大后的版面钉死在
 *   原宽度上，文字无法重新折行；统一交给 auto 布局按新宽度重新分配
 * - 去掉内联样式与选中态残留：放大视图是只读浏览，不该带出编辑器里的交互痕迹
 */
function cloneTable(table: HTMLTableElement): HTMLTableElement {
  const clone = table.cloneNode(true) as HTMLTableElement;
  clone.querySelectorAll('colgroup').forEach((group) => group.remove());
  clone.querySelectorAll('[style]').forEach((node) => node.removeAttribute('style'));
  clone.querySelectorAll('.selected-col, .selected-row-cell, .selectedCell').forEach((node) => {
    node.classList.remove('selected-col', 'selected-row-cell', 'selectedCell');
    node.removeAttribute('data-col-select-pos');
    node.removeAttribute('data-row-select-pos');
  });
  return clone;
}

// ---------------------------------------------------------------------------
// 打开 / 关闭
// ---------------------------------------------------------------------------

/** 当前打开的遮罩，保证同时只有一个 */
let activeOverlay: HTMLElement | null = null;

/**
 * 以放大查看的方式打开表格
 *
 * @param table 编辑器中的表格元素
 */
export function openTablePreview(table: HTMLTableElement): void {
  closeTablePreview();

  const overlay = document.createElement('div');
  overlay.className = OVERLAY_CLASS;

  const card = document.createElement('div');
  card.className = `${OVERLAY_CLASS}-card`;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = `${OVERLAY_CLASS}-close`;
  closeBtn.title = '关闭（Esc）';
  closeBtn.setAttribute('aria-label', '关闭');
  closeBtn.innerHTML = CLOSE_ICON;
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closeTablePreview();
  });

  const scope = document.createElement('div');
  scope.className = `${SCOPE_CLASS} milkdown-editor-root`;

  const editor = document.createElement('div');
  editor.className = 'ProseMirror';

  const wrap = document.createElement('div');
  wrap.className = TABLE_WRAP_CLASS;
  wrap.appendChild(cloneTable(table));

  editor.appendChild(wrap);
  scope.appendChild(editor);
  card.append(closeBtn, scope);
  overlay.appendChild(card);

  // 点击卡片外部关闭，卡片内部保持静态浏览
  card.addEventListener('mousedown', (e) => e.stopPropagation());
  overlay.addEventListener('mousedown', () => closeTablePreview());

  document.body.appendChild(overlay);
  activeOverlay = overlay;

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    closeTablePreview();
  };
  window.addEventListener('keydown', onKeyDown, true);
  overlay.addEventListener(CLOSE_EVENT, () => {
    window.removeEventListener('keydown', onKeyDown, true);
  });

  // 触发进场过渡
  requestAnimationFrame(() => overlay.classList.add('is-open'));
}

/** 关闭当前打开的放大视图 */
export function closeTablePreview(): void {
  const overlay = activeOverlay;
  if (!overlay) return;
  activeOverlay = null;

  overlay.dispatchEvent(new Event(CLOSE_EVENT));
  overlay.classList.remove('is-open');

  const remove = (): void => overlay.remove();
  overlay.addEventListener('transitionend', remove, { once: true });
  // 兜底：过渡被系统「减弱动态效果」关闭时不会有 transitionend
  setTimeout(remove, REMOVE_DELAY);
}
