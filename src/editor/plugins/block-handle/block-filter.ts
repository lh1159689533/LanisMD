/**
 * 块手柄的悬停节点过滤
 *
 * Milkdown BlockService 用 posAtCoords 的 inside 位置决定「当前块」，这个位置
 * 常常落在行内节点（文本、行内代码、行内公式等）上，导致 active 变成行内节点：
 * 块类型识别不到而退化成通用块字形，位置也贴在行内元素旁，手柄直接浮在正文中间。
 *
 * 这里通过 blockConfig.filterNodes 把行内节点过滤掉，让服务沿祖先链爬到真正的
 * 块级节点；列表项、引用内部的子块同样过滤，统一由外层容器代表整块，使手柄贴着
 * 整块的左缘、类型取容器自身的类型（无序/有序/任务列表、引用、提示块）。
 *
 * @changelog
 * | 版本   | 变更说明                                       | 关联                                               |
 * | v1.0.0 | 初始实现：过滤行内节点与容器内子块             | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * /@changelog
 *
 * @author hhhuilli
 */

import type { Node, ResolvedPos } from '@milkdown/kit/prose/model';

/** 由外层容器代表整块的父节点类型：其中任意子块都归到容器本身 */
const CONTAINER_TYPES = new Set(['list_item', 'blockquote']);

/**
 * 判断 active 是否可以作为块手柄的目标节点。
 *
 * 返回 false 时 BlockService 会向上爬一层继续判断：
 * - 表格内部不参与手柄定位，沿用 Milkdown 默认行为；
 * - 行内节点与文本节点不是块，继续向上找所属块；
 * - 列表项、引用内的子块由外层容器代表整块，避免手柄只贴住段落或单个子块。
 */
export function blockNodeFilter(pos: ResolvedPos, node: Node | null): boolean {
  if (!node) return false;

  // 祖先链中出现表格时整块不参与定位
  for (let depth = pos.depth; depth > 0; depth--) {
    if (pos.node(depth).type.name === 'table') return false;
  }

  // 文本、inline_code 等行内节点不是块
  if (node.isInline) return false;

  // 容器内部的子块交给外层容器：列表项 → 整项、引用 → 整段引用
  if (CONTAINER_TYPES.has(pos.parent.type.name)) return false;

  return true;
}
