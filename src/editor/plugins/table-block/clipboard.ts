/**
 * @changelog
 * | 版本   | 变更说明                                         | 关联                                    |
 * | v1.0.0 | 初始实现：单元格内选中文本复制时剥离表格外壳     | REQ: 表格单元格文本复制 TECH: transformCopied |
 * /@changelog
 *
 * @author hhhuilli
 */

/**
 * 表格复制修正插件
 *
 * 问题：在单个单元格内用文本选区选中内容后复制，ProseMirror 截取的 Slice
 * 仍然携带 table > row > cell 的祖先结构（openStart/openEnd 很深）。
 * Milkdown clipboard 插件只在"纯文本单节点"时才输出纯文本，一旦选区里混有
 * 行内代码等 mark，就会把整个 Slice 按文档序列化，于是 text/plain 变成了
 * 只有一个单元格的 Markdown 表格。
 *
 * 处理：在 transformCopied 阶段，若 Slice 只是被表格结构"包着"的单元格内容，
 * 则逐层剥掉 table / row / cell 外壳，只保留单元格内部的块内容。
 * 真正的单元格选区（CellSelection）保持原样，仍按表格复制。
 */

import { $prose } from '@milkdown/kit/utils';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import { Slice } from '@milkdown/kit/prose/model';
import { CellSelection } from '@milkdown/kit/prose/tables';

/** 需要剥离的表格结构节点 */
const TABLE_WRAPPER_NODE_NAMES = new Set([
  'table',
  'table_header_row',
  'table_row',
  'table_cell',
  'table_header',
]);

/**
 * 逐层剥离包裹在单元格内容外的表格结构。
 * 只有当 Slice 两端都"开口"进入同一个表格节点时才剥离，
 * 说明选区完全位于某个单元格内部。
 */
export function unwrapTableSlice(slice: Slice): Slice {
  let current = slice;
  while (
    current.content.childCount === 1 &&
    current.openStart > 0 &&
    current.openEnd > 0 &&
    TABLE_WRAPPER_NODE_NAMES.has(current.content.firstChild!.type.name)
  ) {
    const wrapper = current.content.firstChild!;
    current = new Slice(wrapper.content, current.openStart - 1, current.openEnd - 1);
  }
  return current;
}

/** 表格复制修正插件 */
export const tableClipboardPlugin = $prose(
  () =>
    new Plugin({
      key: new PluginKey('LANISMD_TABLE_CLIPBOARD'),
      props: {
        transformCopied: (slice, view) => {
          // 单元格选区是用户有意复制表格结构，不做处理
          if (view.state.selection instanceof CellSelection) return slice;
          return unwrapTableSlice(slice);
        },
      },
    }),
);
