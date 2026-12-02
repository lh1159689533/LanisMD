/**
 * 块手柄 DOM 构建
 *
 * 手柄是一个整体：左侧显示当前块类型字形，右侧是六点抓手。
 * 点击整体弹出块菜单，按住拖动移动块。
 *
 * @changelog
 * | 版本   | 变更说明                                 | 关联                                                 |
 * | v1.0.0 | 初始实现：拖拽按钮                       | REQ: 20261120-block-handle-menu TECH: 块手柄操作菜单 |
 * | v1.1.0 | 新增：加号按钮并调整提示文案             | REQ: 20261120-block-handle-menu TECH: 块手柄操作菜单 |
 * | v1.2.0 | 改为整体手柄：类型字形 + 六点，移除加号  | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化   |
 * /@changelog
 *
 * @author hhhuilli
 */

import { DRAG_ICON } from './icons';

export interface BlockHandleElements {
  wrapper: HTMLElement;
  /** 当前块类型字形的容器，随 active 块切换内容 */
  typeIcon: HTMLElement;
}

/**
 * 创建手柄 DOM。
 *
 * 手柄内部不放可交互子元素，也不在 mousedown 上 stopPropagation：
 * Milkdown BlockProvider 把 wrapper 设为 draggable，并在其上监听
 * mousedown/dragstart/dragend 建立 NodeSelection 与拖拽 slice。
 * 子元素吞掉事件会导致 drop 时节点不移动。点击与拖拽由浏览器天然区分（拖拽不产生 click）。
 */
export function createBlockHandle(): BlockHandleElements {
  const wrapper = document.createElement('div');
  wrapper.className = 'milkdown-block-handle';
  wrapper.setAttribute('role', 'button');
  wrapper.setAttribute('aria-haspopup', 'menu');
  wrapper.setAttribute('aria-label', '块操作：点击打开菜单，拖动移动块');

  const typeIcon = document.createElement('span');
  typeIcon.className = 'milkdown-block-handle-type';

  const dragIcon = document.createElement('span');
  dragIcon.className = 'milkdown-block-handle-drag';
  dragIcon.innerHTML = DRAG_ICON;

  wrapper.appendChild(typeIcon);
  wrapper.appendChild(dragIcon);

  return { wrapper, typeIcon };
}
