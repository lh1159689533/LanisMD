/**
 * 手柄定位与高亮用的几何计算
 *
 * 部分 NodeView 的根节点没有布局盒（例如代码块升级后根节点是 display: contents），
 * 对它调用 getBoundingClientRect 会得到全零矩形，手柄被算到视口左上角，
 * 看起来就像「这个块没有手柄」。这里改为退化到后代元素的实际矩形。
 *
 * 手柄定位与菜单高亮共用本函数，保证两者永远指向同一块内容。
 *
 * @changelog
 * | 版本   | 变更说明                                 | 关联                                               |
 * | v1.0.0 | 初始实现：无布局盒节点退化为后代矩形并集 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * | v1.1.0 | 移除基于 coordsAtPos 的首尾坐标计算     | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * | v1.2.0 | 非元素节点兜底返回空矩形               | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * /@changelog
 *
 * @author hhhuilli
 */

/** 矩形是否有实际大小 */
function hasBox(rect: DOMRect): boolean {
  return rect.width > 0 || rect.height > 0;
}

/** 判定子元素是否脱离文档流（这类元素的位置与块内容无关，不能参与并集） */
function isOutOfFlow(el: Element): boolean {
  const style = getComputedStyle(el);
  return style.position === 'absolute' || style.position === 'fixed';
}

/** 取一组元素的矩形并集；没有有效矩形时返回 null */
function unionRect(elements: Iterable<Element>): DOMRect | null {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;

  for (const child of elements) {
    if (isOutOfFlow(child)) continue;
    const rect = child.getBoundingClientRect();
    if (!hasBox(rect)) continue;
    left = Math.min(left, rect.left);
    top = Math.min(top, rect.top);
    right = Math.max(right, rect.right);
    bottom = Math.max(bottom, rect.bottom);
  }

  return left === Infinity ? null : new DOMRect(left, top, right - left, bottom - top);
}

/**
 * 取节点的可视矩形。
 *
 * 根节点自身有布局盒时直接用它；否则（display: contents 等）优先取在文档流中的
 * 直接子元素矩形并集 —— 它们才是块的实际边框，递归到所有后代会把横向滚动的
 * 代码行、绝对定位的工具栏等也算进来，导致矩形被放大。
 */
export function getNodeRect(el: HTMLElement): DOMRect {
  // 极端情况下 active.el 可能不是元素（如文本节点），直接调用会抛错
  if (!(el instanceof Element)) return new DOMRect(0, 0, 0, 0);

  const own = el.getBoundingClientRect();
  if (hasBox(own) || el.children.length === 0) return own;

  return unionRect(el.children) ?? unionRect(el.querySelectorAll('*')) ?? own;
}
