/**
 * Block Handle Plugin
 *
 * 飞书风格的块级操作手柄：手柄是一个整体，显示「当前块类型字形 + 六点」。
 * - 单击：高亮当前块并在右侧弹出块菜单（类型切换 / 在下方插入 / 删除）
 * - 按住拖动：改变块顺序（自绘拖拽，见 drag-session.ts）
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
 * | v1.6.0 | 拖拽期间正文左右留白区也作为放置区域           | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化   |
 * | v2.0.0 | 拖拽改为自绘：卡片跟随、占位框、自动滚动与动画 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化   |
 * | v2.1.0 | 过滤行内节点，块手柄只识别真正的块级节点         | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化   |
 * /@changelog
 *
 * @author hhhuilli
 */

import type { ActiveNode } from '@milkdown/kit/plugin/block';
import { BlockProvider, block, blockConfig } from '@milkdown/kit/plugin/block';
import type { Ctx } from '@milkdown/kit/ctx';
import type { EditorView } from '@milkdown/kit/prose/view';

import { closeActiveMenu } from '../context-menu/renderer';

import { blockNodeFilter } from './block-filter';
import { getBlockKind, getBlockKindIcon } from './block-type';
import { handleDebug } from './debug';
import { startBlockDrag } from './drag-session';
import type { BlockDragSession } from './drag-session';
import { createBlockHandle } from './dom';
import { blockDragPlugin } from './drop-placeholder';
import { getNodeRect } from './geometry';
import { openBlockMenu } from './menu';
import {
  blockHandlePlugin as handleStatePlugin,
  highlightBlock,
  setHandleFrozen,
} from './state-plugin';

export { block };

/** 手柄相关的 ProseMirror 插件：状态（冻结/高亮）与拖拽反馈装饰 */
export const blockHandlePlugin = [handleStatePlugin, blockDragPlugin];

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
  // active 位置常落在行内节点上，过滤后由服务向上爬到所属块，避免
  // 手柄识别成通用块并定位到行内元素旁边
  ctx.set(blockConfig.key, { filterNodes: blockNodeFilter });

  const { wrapper: handleEl, typeIcon } = createBlockHandle();
  let currentView: EditorView | null = null;
  let blockProvider: BlockProvider | null = null;

  let menuOpen = false;
  let lastMenuCloseAt = 0;
  let pressPoint: { x: number; y: number } | null = null;
  let pressClosedMenu = false;
  /** 当前的拖拽会话（按下手柄即创建，越过阈值才真正拖拽） */
  let dragSession: BlockDragSession | null = null;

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

  // 拖拽改为自绘后不再依赖原生 dragstart，这里阻止默认行为，避免按住移动时选中正文文字。
  // 不 stopPropagation：BlockService 仍需在 mousedown 上建立 NodeSelection。
  handleEl.addEventListener('mousedown', (e) => {
    e.preventDefault();
    pressPoint = { x: e.clientX, y: e.clientY };
    const closing = menuOpen;
    pressClosedMenu = closing || performance.now() - lastMenuCloseAt < REOPEN_GUARD_MS;
    if (closing) closeActiveMenu();
    if (currentView) setHandleFrozen(currentView, false);
    handleDebug('mousedown', { closing, x: e.clientX, y: e.clientY });
  });

  handleEl.addEventListener('pointerdown', (e) => {
    const view = currentView;
    const active = blockProvider?.active;
    if (e.button !== 0 || !view || !view.editable || !active) return;
    dragSession?.abort();
    const kind = getBlockKind(view, active);
    const session = startBlockDrag({
      view,
      active,
      handleEl,
      event: e,
      kind: { icon: getBlockKindIcon(kind.id), label: kind.label },
      onStart: () => {
        if (menuOpen) closeActiveMenu();
        setHandleFrozen(view, true);
      },
      onEnd: (started) => {
        if (started) setHandleFrozen(view, false);
        if (dragSession === session) dragSession = null;
      },
    });
    dragSession = session;
  });

  // BlockProvider 初始化时会把手柄设为 draggable，这里兜底拦截原生拖拽
  handleEl.addEventListener(
    'dragstart',
    (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );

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
        if (menuOpen || dragSession?.isDragging) return;
        syncBlockKind(active);
        showHandle(active);
      };
      provider.hide = () => {
        if (menuOpen || dragSession?.isDragging) return;
        hideHandle();
      };

      blockProvider = provider;

      return {
        update: () => {
          provider.update();
          // 拖拽由自绘会话负责，关闭 BlockProvider 开启的原生拖拽
          requestAnimationFrame(() => {
            handleEl.draggable = false;
          });
        },
        destroy: () => {
          if (menuOpen) closeActiveMenu();
          dragSession?.abort();
          dragSession = null;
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
