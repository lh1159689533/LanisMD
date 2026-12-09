/**
 * 块拖拽的落点计算
 *
 * 只按指针的纵向位置决定放在块的前面还是后面，横向位置只用来决定嵌套层级：
 * - 指针横坐标越过列表/引用块的内容左边缘时，进入该容器内部；
 *   在左侧留白或容器左边时，落点停留在外层。
 * - 列表项只在指针悬停于其子列表上、并越过子列表内容左边缘时才继续深入，
 *   避免普通的列表间移动被误判为「嵌入列表项内部」。
 * - 指针停在占位框上时沿用占位框所在的槽位，配合中线滞回避免占位框来回跳动。
 * - 原块拖拽期间隐藏，不参与计算；原位置的迷你条落在前后两块之间的空隙里，
 *   指针停在其上时经 normalize 自然得到「原位」。
 * - 节点不能直接放入目标容器时，按 schema 尝试包裹（如段落放进列表包成列表项，
 *   列表项拖到列表外包成与原列表同类型的列表）；仍不合法则返回 null。
 *
 * @changelog
 * | 版本   | 变更说明               | 关联                                               |
 * | v1.0.0 | 初始实现：自绘块拖拽 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * | v1.1.0 | 原块隐藏后不再参与落点计算 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * /@changelog
 *
 * @author hhhuilli
 */

import type { Node } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';

import { getNodeRect } from './geometry';

/** 可以深入的列表容器 */
const LIST_TYPES = new Set(['bullet_list', 'ordered_list']);
const LIST_ITEM = 'list_item';
const BLOCKQUOTE = 'blockquote';

/** 越过中线多少像素才切换前/后，抑制抖动 */
const SWITCH_HYSTERESIS = 6;

export interface Point {
  x: number;
  y: number;
}

/** 被拖拽的块 */
export interface DragSource {
  /** 块之前的位置 */
  pos: number;
  node: Node;
  /** 原所在容器，列表项拖出列表时沿用其类型 */
  parent: Node;
}

/** 合法落点 */
export interface DropTarget {
  pos: number;
  /** 实际要插入的节点（可能是包裹后的节点） */
  node: Node;
}

interface Item {
  node: Node;
  pos: number;
  rect: DOMRect;
}

interface ResolveContext {
  view: EditorView;
  point: Point;
  source: DragSource;
  /** 当前落点（已归一化），用于滞回 */
  current: number | null;
}

/** 原块前后两个位置都等于「不移动」，统一成块之前的位置 */
function normalize(ctx: ResolveContext, pos: number): number {
  const { source } = ctx;
  return pos === source.pos + source.node.nodeSize ? source.pos : pos;
}

/**
 * 收集容器内可见的子块及其视口矩形。
 * 原块拖拽期间隐藏，直接跳过：既避免把它当作落点参照，也避免对隐藏的大块
 * （表格、代码块）逐个后代测量。
 */
function collectItems(ctx: ResolveContext, parent: Node, contentStart: number): Item[] {
  const items: Item[] = [];
  parent.forEach((child, offset) => {
    const pos = contentStart + offset;
    if (pos === ctx.source.pos && child === ctx.source.node) return;
    const dom = ctx.view.nodeDOM(pos);
    if (!(dom instanceof HTMLElement)) return;
    const rect = getNodeRect(dom);
    if (rect.height <= 0) return;
    items.push({ node: child, pos, rect });
  });
  return items;
}

/** 容器内容的左边缘：第一个可见子块的左边 */
function contentLeft(ctx: ResolveContext, item: Item): number {
  const first = collectItems(ctx, item.node, item.pos + 1)[0];
  return first ? first.rect.left : item.rect.left;
}

/** 按中线决定前/后，带滞回 */
function pickSide(ctx: ResolveContext, item: Item): number {
  const before = normalize(ctx, item.pos);
  const after = normalize(ctx, item.pos + item.node.nodeSize);
  const mid = item.rect.top + item.rect.height / 2;
  const { y } = ctx.point;
  if (ctx.current === before) return y > mid + SWITCH_HYSTERESIS ? after : before;
  if (ctx.current === after) return y < mid - SWITCH_HYSTERESIS ? before : after;
  return y < mid ? before : after;
}

/** 指针位于某个子块上时，判断是否进入其内部；不进入返回 null */
function descend(ctx: ResolveContext, item: Item): number | null {
  const name = item.node.type.name;
  if (LIST_TYPES.has(name) || name === BLOCKQUOTE) {
    if (ctx.point.x < contentLeft(ctx, item)) return null;
    return resolveIn(ctx, item.node, item.pos + 1);
  }
  if (name !== LIST_ITEM) return null;

  const { y } = ctx.point;
  const subList = collectItems(ctx, item.node, item.pos + 1).find(
    (child) =>
      LIST_TYPES.has(child.node.type.name) && y >= child.rect.top && y <= child.rect.bottom,
  );
  if (!subList || ctx.point.x < contentLeft(ctx, subList)) return null;
  return resolveIn(ctx, subList.node, subList.pos + 1);
}

/** 在容器内按纵向位置找落点 */
function resolveIn(ctx: ResolveContext, parent: Node, contentStart: number): number {
  const items = collectItems(ctx, parent, contentStart);
  if (items.length === 0) return normalize(ctx, contentStart);

  const { y } = ctx.point;
  const item = items.find((candidate) => candidate.rect.bottom >= y);
  if (!item) {
    const last = items[items.length - 1];
    return normalize(ctx, last.pos + last.node.nodeSize);
  }
  // 位于两个块之间的空隙（包括原位置迷你条所在处）
  if (y < item.rect.top) return normalize(ctx, item.pos);

  return descend(ctx, item) ?? pickSide(ctx, item);
}

/** 把节点适配到目标位置：可直接插入则原样返回，否则尝试包裹 */
function fitNode(view: EditorView, pos: number, source: DragSource): Node | null {
  const $pos = view.state.doc.resolve(pos);
  const parent = $pos.parent;
  const index = $pos.index();
  const { node } = source;
  if (parent.canReplaceWith(index, index, node.type)) return node;

  // 列表项拖到列表外：优先沿用原列表的类型与属性
  if (node.type.name === LIST_ITEM && LIST_TYPES.has(source.parent.type.name)) {
    const listType = source.parent.type;
    if (parent.canReplaceWith(index, index, listType)) {
      return listType.create(source.parent.attrs, node);
    }
  }

  const wrappers = parent.contentMatchAt(index).findWrapping(node.type);
  if (!wrappers || wrappers.length === 0) return null;
  let wrapped: Node | null = node;
  for (let i = wrappers.length - 1; i >= 0 && wrapped; i--) {
    wrapped = wrappers[i].createAndFill(null, wrapped);
  }
  return wrapped;
}

/** 落点是否位于原块内部（拖进自身） */
function isInsideSource(pos: number, source: DragSource): boolean {
  return pos > source.pos && pos < source.pos + source.node.nodeSize;
}

/**
 * 计算指针处的落点。
 *
 * @param current 当前落点，用于滞回
 * @param placeholderRect 占位框矩形；指针在其上时沿用其所在槽位
 */
export function resolveDropTarget(
  view: EditorView,
  point: Point,
  source: DragSource,
  current: number | null,
  placeholderRect: DOMRect | null,
): DropTarget | null {
  let probe = point;
  if (placeholderRect && point.y >= placeholderRect.top && point.y <= placeholderRect.bottom) {
    // 用占位框上沿外侧的纵坐标探测：落点仍是这个槽位，但层级可随横向位置变化
    probe = { x: point.x, y: placeholderRect.top - 1 };
  }

  const ctx: ResolveContext = { view, point: probe, source, current };
  const pos = resolveIn(ctx, view.state.doc, 0);
  if (isInsideSource(pos, source)) return null;

  const node = fitNode(view, pos, source);
  return node ? { pos, node } : null;
}
