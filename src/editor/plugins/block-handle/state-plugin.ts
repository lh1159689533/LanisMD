/**
 * 块手柄的 ProseMirror 状态插件
 *
 * - 冻结：菜单打开期间拦截 pointermove，阻止 BlockService 跟随鼠标切换 active 块，
 *   保证手柄停留在被操作的块旁，再次按下手柄时选中/拖拽的仍是同一个块。
 * - 补发：代码块（CodeMirror）、图片等 NodeView 的 stopEvent 对所有事件返回 true，
 *   ProseMirror 因此不会把其内部的 pointermove 交给内置处理器，这里在 view.dom 上
 *   原生监听，把被跳过的事件补发给 BlockService。
 * - 高亮：按 active.el 的实际矩形画一层 fixed 覆盖层。
 *   不再用文档范围 + 节点装饰：代码块升级后的根节点是 display: contents，
 *   `position: relative` 不产生包含块，装饰挂上去的 ::after 会以编辑区为基准铺满
 *   整个编辑器；coordsAtPos 对这类节点也会给出整篇文档的首尾坐标。
 *
 * 必须在 Milkdown block 插件之前注册，handleDOMEvents 才能先于 BlockService 执行。
 *
 * @changelog
 * | 版本   | 变更说明                                       | 关联                                               |
 * | v1.0.0 | 初始实现：菜单打开时高亮并冻结手柄             | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * | v1.1.0 | 补发被 NodeView 拦截的 pointermove             | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * | v1.2.0 | 无布局盒的块改用覆盖层高亮，并随文档变化重算   | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * | v1.3.0 | 高亮统一改为 DOM 矩形覆盖层，移除节点装饰       | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { blockServiceInstance } from '@milkdown/kit/plugin/block';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';

import { handleDebug } from './debug';
import { getNodeRect } from './geometry';

/** 覆盖层元素类名 */
const OVERLAY_CLASS = 'lanismd-block-handle-overlay';

/** 覆盖层相对块矩形的外扩留白 */
const OVERLAY_INSET = { x: 4, y: 2 };

const blockHandleKey = new PluginKey('lanismd-block-handle');

/** 处于冻结状态的编辑器（按视图区分，互不影响） */
const frozenViews = new WeakSet<EditorView>();

/** 已经过 ProseMirror 插件分发的 pointermove 事件，未在其中的即被 NodeView 拦截 */
const dispatchedEvents = new WeakSet<Event>();

/** 当前高亮的块元素与覆盖层（菜单同时只在一个块上打开） */
let targetEl: HTMLElement | null = null;
let overlayEl: HTMLElement | null = null;

/** 冻结或解冻手柄跟随 */
export function setHandleFrozen(view: EditorView, frozen: boolean): void {
  if (frozen) frozenViews.add(view);
  else frozenViews.delete(view);
}

/** 移除覆盖层 */
function removeOverlay(): void {
  overlayEl?.remove();
  overlayEl = null;
}

/** 矩形是否几乎等于整个编辑区（active 误落到根节点时的兜底） */
function coversEditor(rect: DOMRect, editor: DOMRect): boolean {
  return (
    rect.left <= editor.left + 2 &&
    rect.top <= editor.top + 2 &&
    rect.right >= editor.right - 2 &&
    rect.bottom >= editor.bottom - 2
  );
}

/** 把覆盖层贴合到目标块的视口位置上；目标不可见或异常时移除 */
function positionOverlay(view: EditorView): void {
  const el = targetEl;
  if (!el || !el.isConnected || el === view.dom || el.contains(view.dom)) {
    return removeOverlay();
  }

  const rect = getNodeRect(el);
  if (!(rect.width > 0 && rect.height > 0)) return removeOverlay();

  // 安全阀：绝不允许把整篇文档染色。正常块不会与编辑区矩形完全重合。
  if (coversEditor(rect, view.dom.getBoundingClientRect())) {
    handleDebug('skip overlay: rect covers editor', [
      Math.round(rect.left),
      Math.round(rect.top),
      Math.round(rect.width),
      Math.round(rect.height),
    ]);
    return removeOverlay();
  }

  if (!overlayEl) {
    overlayEl = document.createElement('div');
    overlayEl.className = OVERLAY_CLASS;
    document.body.appendChild(overlayEl);
    handleDebug('create overlay');
  }
  handleDebug('overlay rect', [
    Math.round(rect.left),
    Math.round(rect.top),
    Math.round(rect.width),
    Math.round(rect.height),
  ]);

  overlayEl.style.left = `${rect.left - OVERLAY_INSET.x}px`;
  overlayEl.style.top = `${rect.top - OVERLAY_INSET.y}px`;
  overlayEl.style.width = `${rect.width + OVERLAY_INSET.x * 2}px`;
  overlayEl.style.height = `${rect.height + OVERLAY_INSET.y * 2}px`;
}

/**
 * 高亮指定块；传 null 清除高亮。
 *
 * 这里不派发任何事务：菜单开关只是视觉状态，改动编辑器状态会打断
 * BlockService 在 mousedown 时建立的 NodeSelection，进而破坏拖拽。
 */
export function highlightBlock(view: EditorView, el: HTMLElement | null): void {
  targetEl = el;
  if (!el) {
    removeOverlay();
    return;
  }
  if (view.isDestroyed) return;
  positionOverlay(view);
}

export const blockHandlePlugin = $prose(
  (ctx) =>
    new Plugin({
      key: blockHandleKey,
      view: (view) => {
        // ProseMirror 在构造视图时就已在 view.dom 上注册了自己的分发监听，
        // 这里后注册，触发时可据 dispatchedEvents 判断事件是否已被分发过
        const onPointerMove = (event: PointerEvent) => {
          if (dispatchedEvents.has(event) || frozenViews.has(view)) return;
          // 只有被 NodeView 拦住、ProseMirror 未分发的移动才会走到这里
          handleDebug('forward pointermove');
          ctx.get(blockServiceInstance.key).mousemoveCallback(view, event);
        };
        view.dom.addEventListener('pointermove', onPointerMove);

        // 滚动、窗口尺寸变化或文档重绘后块的视口位置会变，覆盖层需要重新贴合
        let frame = 0;
        const scheduleReposition = () => {
          if (!overlayEl || frame) return;
          frame = requestAnimationFrame(() => {
            frame = 0;
            positionOverlay(view);
          });
        };
        window.addEventListener('resize', scheduleReposition);
        window.addEventListener('scroll', scheduleReposition, true);

        return {
          update: () => {
            if (targetEl) positionOverlay(view);
          },
          destroy: () => {
            view.dom.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('resize', scheduleReposition);
            window.removeEventListener('scroll', scheduleReposition, true);
            cancelAnimationFrame(frame);
            removeOverlay();
          },
        };
      },
      props: {
        handleDOMEvents: {
          // 返回 true 时 someProp 短路，ProseMirror 不再调用后续插件
          // （含 BlockService）的同名处理器；这里只返回值，不 preventDefault
          pointermove: (currentView, event) => {
            dispatchedEvents.add(event);
            return frozenViews.has(currentView);
          },
        },
      },
    }),
);
