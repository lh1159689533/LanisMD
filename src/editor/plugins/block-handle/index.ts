/**
 * Block Handle Plugin
 *
 * 飞书风格的块级操作手柄：手柄是一个整体，显示「当前块类型字形 + 六点」。
 * - 单击：高亮当前块并在右侧弹出块菜单（类型切换 / 在下方插入 / 删除）
 * - 按住拖动：改变块顺序（Milkdown BlockService 原有能力）
 *
 * 使用 @milkdown/kit/plugin/block 的 BlockProvider 定位手柄。
 *
 * @changelog
 * | 版本   | 变更说明                                       | 关联                                                 |
 * | v1.0.0 | 初始实现：拖拽抓手                             | REQ: 20261120-block-handle-menu TECH: 块手柄操作菜单 |
 * | v1.1.0 | 新增：手柄点击菜单、加号触发斜杠菜单           | REQ: 20261120-block-handle-menu TECH: 块手柄操作菜单 |
 * | v1.2.0 | 加号改为直接弹出悬浮斜杠菜单，不再预先插入空行 | REQ: 20261120-block-handle-menu TECH: 块手柄操作菜单 |
 * | v1.3.0 | 整体手柄显示块类型；菜单期间高亮块并冻结手柄   | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化   |
 * | v1.4.0 | 按节点实际矩形定位，兼容无布局盒的 NodeView    | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化   |
 * | v1.5.0 | 高亮改为 DOM 矩形覆盖层；菜单关闭不再隐藏手柄   | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化   |
 * | v1.5.1 | 修复：拖拽结束后放置指示线残留                 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化   |
 * /@changelog
 *
 * @author hhhuilli
 */

import type { ActiveNode } from '@milkdown/kit/plugin/block';
import { BlockProvider, block } from '@milkdown/kit/plugin/block';
import { dropIndicatorState } from '@milkdown/kit/plugin/cursor';
import type { Ctx } from '@milkdown/kit/ctx';
import type { EditorView } from '@milkdown/kit/prose/view';

import { closeActiveMenu } from '../context-menu/renderer';

import { getBlockKind, getBlockKindIcon } from './block-type';
import { handleDebug } from './debug';
import { createBlockHandle } from './dom';
import { getNodeRect } from './geometry';
import { openBlockMenu } from './menu';
import { highlightBlock, setHandleFrozen } from './state-plugin';

export { block };
export { blockHandlePlugin } from './state-plugin';

/** 单击与拖拽的位移阈值（像素）；拖拽本身不会产生 click，这里做二次兜底 */
const CLICK_MOVE_THRESHOLD = 4;

/**
 * 菜单刚关闭的这段时间内按下手柄，不再重新打开。
 * 关闭与按下可能发生在同一次事件分发内，时间差接近 0，留出少量余量。
 */
const REOPEN_GUARD_MS = 50;

/** 菜单打开期间加在 body 上的标记，用于隐藏 NodeSelection 描边 */
const MENU_OPEN_CLASS = 'lanismd-block-handle-menu-open';

export function configureBlock(ctx: Ctx) {
  const { wrapper: handleEl, typeIcon } = createBlockHandle();
  let currentView: EditorView | null = null;
  let blockProvider: BlockProvider | null = null;

  let menuOpen = false;
  let lastMenuCloseAt = 0;
  let pressPoint: { x: number; y: number } | null = null;
  let pressClosedMenu = false;

  /** 手柄跟随到新块时刷新类型字形 */
  const syncBlockKind = (active: ActiveNode) => {
    if (!currentView) return;
    const kind = getBlockKind(currentView, active);
    const rect = getNodeRect(active.el);
    handleDebug('show', {
      pos: active.$pos?.pos,
      node: active.node?.type.name,
      nodeSize: active.node?.nodeSize,
      el: active.el?.className,
      rect: [
        Math.round(rect.left),
        Math.round(rect.top),
        Math.round(rect.width),
        Math.round(rect.height),
      ],
    });
    if (typeIcon.dataset.kind === kind.id) return;
    typeIcon.dataset.kind = kind.id;
    typeIcon.innerHTML = getBlockKindIcon(kind.id);
    handleEl.setAttribute('aria-label', `${kind.label}：点击打开菜单，拖动移动块`);
  };

  const openMenu = () => {
    const view = currentView;
    const active = blockProvider?.active;
    if (!view || !active) return;

    handleDebug('open menu', {
      pos: active.$pos?.pos,
      node: active.node?.type.name,
      el: active.el?.className,
      rect: (() => {
        const r = getNodeRect(active.el);
        return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
      })(),
    });

    menuOpen = true;
    setHandleFrozen(view, true);
    handleEl.classList.add('active');
    document.body.classList.add(MENU_OPEN_CLASS);
    // 高亮直接用 active.el 的矩形：不再用文档范围，避免 display: contents 的
    // 代码块把 ::after 铺满整个编辑区
    highlightBlock(view, active.el);

    openBlockMenu({
      view,
      active,
      anchor: handleEl.getBoundingClientRect(),
      ignoreOutsideClick: [handleEl],
      onClose: () => {
        menuOpen = false;
        lastMenuCloseAt = performance.now();
        setHandleFrozen(view, false);
        handleEl.classList.remove('active');
        document.body.classList.remove(MENU_OPEN_CLASS);
        highlightBlock(view, null);
        // 这里不能调用 blockProvider.hide()：隐藏会把正在拖拽的 draggable
        // 元素移出渲染树，浏览器会直接取消这次拖拽。
      },
    });
  };

  // mousedown 上不做 preventDefault/stopPropagation，保证 BlockService 能收到事件并
  // 建立拖拽所需的 NodeSelection 与 dataTransfer slice。
  handleEl.addEventListener('mousedown', (e) => {
    pressPoint = { x: e.clientX, y: e.clientY };
    const closing = menuOpen;
    pressClosedMenu = closing || performance.now() - lastMenuCloseAt < REOPEN_GUARD_MS;
    if (closing) closeActiveMenu();
    // 按下即解除冻结：拖拽期间必须让 pointermove 继续分发给 BlockService
    if (currentView) setHandleFrozen(currentView, false);
    handleDebug('mousedown', { closing, x: e.clientX, y: e.clientY });
  });

  handleEl.addEventListener('click', (e) => {
    const moved =
      pressPoint &&
      (Math.abs(e.clientX - pressPoint.x) > CLICK_MOVE_THRESHOLD ||
        Math.abs(e.clientY - pressPoint.y) > CLICK_MOVE_THRESHOLD);
    const closedByThisPress = pressClosedMenu;
    pressPoint = null;
    pressClosedMenu = false;
    if (moved || closedByThisPress || menuOpen) return;
    openMenu();
  });

  handleEl.addEventListener('dragstart', (e) => {
    handleDebug('dragstart', {
      activeNode: blockProvider?.active?.node?.type.name,
      activePos: blockProvider?.active?.$pos?.pos,
      selection: currentView?.state.selection.toJSON().type,
      hasDataTransfer: !!e.dataTransfer,
    });
    if (menuOpen) closeActiveMenu();
    if (currentView) setHandleFrozen(currentView, false);
    // 代码块等 NodeView 的根节点是 display: contents，没有布局盒，
    // BlockService 的 setDragImage(activeEl) 会被浏览器忽略；先给一个已渲染的元素兜底
    if (e.dataTransfer) e.dataTransfer.setDragImage(handleEl, 0, 0);
  });

  handleEl.addEventListener('dragend', () => {
    handleDebug('dragend', { dragging: !!currentView?.dragging });
    // 放置指示线只在 view.dom 收到 drop/dragend 后延迟 30ms 隐藏，且期间一旦再收到
    // dragover 就放弃隐藏。WebKit 在松手后仍可能补发一次 dragover，导致隐藏被取消；
    // 而 dragend 只派发在拖拽源（手柄，位于 view.dom 之外）上，指示线插件收不到。
    // dragend 是整个拖拽的最后一个事件，在这里兜底清除即可。
    ctx.set(dropIndicatorState.key, null);
  });

  ctx.set(block.key, {
    view: (view: EditorView) => {
      currentView = view;

      const provider = new BlockProvider({
        ctx,
        content: handleEl,
        getOffset: () => ({ mainAxis: 12, crossAxis: 0 }),
        // 部分 NodeView（如升级后的代码块）根节点是 display: contents，自身矩形全为 0，
        // 直接用它会把手柄定位到视口左上角，这里换成实际内容的矩形
        getPosition: ({ active }) => getNodeRect(active.el) as unknown as Omit<DOMRect, 'toJSON'>,
        getPlacement: ({ active }) => {
          if (active.el) {
            const height = getNodeRect(active.el).height;
            return height > 80 ? 'left-start' : 'left';
          }
          return 'left';
        },
      });

      // 菜单打开期间手柄停在被操作的块旁：忽略 BlockService 的显示/隐藏通知
      const showHandle = provider.show;
      const hideHandle = provider.hide;
      provider.show = (active: ActiveNode) => {
        if (menuOpen) return;
        syncBlockKind(active);
        showHandle(active);
      };
      provider.hide = () => {
        if (menuOpen) return;
        hideHandle();
      };

      blockProvider = provider;

      return {
        update: () => {
          provider.update();
        },
        destroy: () => {
          if (menuOpen) closeActiveMenu();
          document.body.classList.remove(MENU_OPEN_CLASS);
          provider.destroy();
          handleEl.remove();
          blockProvider = null;
          currentView = null;
        },
      };
    },
  });
}
