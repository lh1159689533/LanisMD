/**
 * Blockquote Split Remark Plugin
 *
 * CommonMark 的「惰性续行（lazy continuation）」规则会把引用块内连续的多行 `>`
 * （中间无空行）合并成同一个段落：例如
 *
 *     > 第一行
 *     > 第二行
 *     > 第三行
 *
 * 会被解析成 blockquote > paragraph，段内换行是软换行。
 *
 * 本项目加载了 commonmark 预设，其中的 remarkLineBreak 插件会先把软换行 `\n`
 * 转成行内 break 节点（<br>）。因此本插件必须识别 break 节点，把引用块内
 * 被合并的段落按 break 拆回多个段落，使「每个 `>` 独占一行」符合直觉。
 *
 * 注意：GFM Alert（`> [!NOTE]`）也是 blockquote，但其多行内容语义上是连续说明，
 * 且序列化有专门的 `[!TYPE]` 往返逻辑，故跳过 alert 块不拆分。
 *
 * @changelog
 * | 版本   | 变更说明                                                         | 关联                                            |
 * | v1.0.0 | 初始实现：按软换行 `\n` 拆分引用块段落                             | REQ: blockquote-line-split TECH: 引用块分行渲染  |
 * | v1.1.0 | 修复：识别 remarkLineBreak 生成的行内 break 节点，此前按 `\n` 匹配在 break 之后失效 | REQ: blockquote-line-split TECH: 引用块分行渲染  |
 * /@changelog
 *
 * @author hhhuilli
 */

import { $remark } from '@milkdown/kit/utils';
import type { Blockquote, Paragraph, PhrasingContent, Root, Text } from 'mdast';
import { visit } from 'unist-util-visit';

/** 是否为 GFM Alert 块（data.alertType 已由 remarkGfmAlertPlugin 写入） */
function isAlertBlock(node: Blockquote): boolean {
  const data = node.data as Record<string, unknown> | undefined;
  return !!data?.alertType;
}

/**
 * 把单个段落按换行拆成多个段落。
 *
 * 换行有两种形态：
 * - 行内 break 节点（type === 'break'）：remarkLineBreak 插件已把软换行转换为此形态
 * - text 节点 value 中的 `\n`：兼容未经过 remarkLineBreak 的情况（如插件顺序变化）
 *
 * 拆分时丢弃 break 节点本身，其余行内节点（加粗、行内代码、链接等）归属当前行。
 */
function splitParagraphByLines(paragraph: Paragraph): Paragraph[] {
  const lines: PhrasingContent[][] = [[]];

  for (const child of paragraph.children) {
    // 行内换行节点：另起一行，丢弃该节点
    if (child.type === 'break') {
      lines.push([]);
      continue;
    }

    if (child.type !== 'text') {
      lines[lines.length - 1].push(child);
      continue;
    }

    const text = child as Text;
    // 兼容 Windows CRLF 换行：remark 不会规范化 \r\n，需同时按 \r\n 切分
    const parts = text.value.split(/\r?\n/);
    parts.forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part.length > 0) {
        lines[lines.length - 1].push({ ...text, value: part });
      }
    });
  }

  return lines
    .filter((line) => line.length > 0)
    .map((line) => ({ type: 'paragraph', children: line }) as Paragraph);
}

/** 段落是否包含软换行（含行内 break 节点或 text 中的换行符），需要拆分 */
function hasSoftBreak(paragraph: Paragraph): boolean {
  return paragraph.children.some(
    (child) => child.type === 'break' || (child.type === 'text' && /[\r\n]/.test((child as Text).value)),
  );
}

/**
 * 引用块分行插件：把 blockquote 内被惰性续行合并的段落按换行拆分。
 */
export const blockquoteSplitPlugin = $remark('blockquoteSplit', () => {
  return () => (tree: Root) => {
    visit(tree, 'blockquote', (node: Blockquote) => {
      // alert 块保持原样，避免破坏 `[!TYPE]` 序列化往返
      if (isAlertBlock(node)) return;

      const nextChildren: Blockquote['children'] = [];
      for (const child of node.children) {
        if (child.type === 'paragraph' && hasSoftBreak(child)) {
          nextChildren.push(...splitParagraphByLines(child));
        } else {
          nextChildren.push(child);
        }
      }
      node.children = nextChildren;
    });
  };
});
