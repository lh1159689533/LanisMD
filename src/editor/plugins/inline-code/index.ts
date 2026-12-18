/**
 * Inline Code Plugin
 *
 * 将行内代码（inline code）从「mark」重构为「inline node」，让反引号成为
 * 文档里的真实字符（类似 Typora）：
 * - 反引号是文档中的真实文本节点，可选中、可复制、可删除
 * - 反引号通过独立的 delimiter mark 弱化渲染，代码内容用 code 样式渲染
 * - 光标可自然进入/离开代码区域，删除任意一个反引号即「解开」为普通文本
 *
 * 与原 inlineCode mark 方案（commonmark 预设）的关系：
 * - editor-setup 在组装 commonmark 时显式排除了 inlineCode 的
 *   schema / attr / input rule / keymap / command，由本插件完全接管 `` ` `` 语法
 * - 本插件的 node 的 parseMarkdown 匹配 mdast 的 inlineCode 节点，
 *   反引号以真实文本节点的形式进入文档
 *
 * @changelog
 * | 版本   | 变更说明                                                     | 关联 |
 * | v1.0.0 | 初始实现：inline_code node + 反引号真实字符 + 结构维护        | REQ: 行内代码反引号真实字符 |
 * | v1.0.1 | 修复边界输入破坏结构：反引号外侧输入落到 node 外；分隔符       | REQ: 行内代码反引号真实字符 |
 * |        | mark 不向后继承；结构修复优先拆分而非整段解开                   | |
 * /@changelog
 *
 * @author hhhuilli
 */

import { $nodeSchema, $markSchema, $prose } from '@milkdown/kit/utils';
import { InputRule, inputRules } from '@milkdown/kit/prose/inputrules';
import { keymap } from '@milkdown/kit/prose/keymap';
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state';
import type { Command, EditorState, Transaction } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import type { Mark, MarkType, Node as ProseNode, NodeType, Schema } from '@milkdown/kit/prose/model';
import {
  NODE_CLASS,
  NODE_NAME,
  DELIMITER_CLASS,
  DELIMITER_MARK_NAME,
  ACTIVE_CLASS,
  DELIMITER,
} from './types';

// ---------------------------------------------------------------------------
// Schema：反引号分隔符 mark
// ---------------------------------------------------------------------------

/**
 * 反引号分隔符 mark schema
 *
 * - 仅用于给反引号文本弱化渲染，不参与 Markdown 序列化
 * - toDOM 渲染为弱化的 span
 * - parseMarkdown 永不匹配（反引号由 inline_code node 的 toMarkdown 统一输出）
 * - toMarkdown 兜底输出纯文本，防止极端情况下（结构破坏未及时解开）崩溃
 */
export const inlineCodeDelimiterMarkSchema = $markSchema(DELIMITER_MARK_NAME, () => ({
  attrs: {},
  // 非闭包 mark：紧邻反引号后输入的文字不再继承该 mark，
  // 否则新输入的文字会被反引号样式折叠隐藏
  inclusive: false,
  parseDOM: [],
  toDOM: () => ['span', { class: DELIMITER_CLASS }],
  parseMarkdown: {
    // 永不匹配：反引号不会作为独立 markdown 节点出现
    match: (node) => node.type === DELIMITER_MARK_NAME,
    runner: (state, node, markType) => {
      state.openMark(markType);
      state.addText(node.value as string);
      state.closeMark(markType);
    },
  },
  toMarkdown: {
    match: (mark) => mark.type.name === DELIMITER_MARK_NAME,
    runner: (state, _mark, node) => {
      // 兜底：直接输出反引号文本本身
      state.addNode('text', undefined, node.text || '');
    },
  },
}));

// ---------------------------------------------------------------------------
// Schema：inline_code node
// ---------------------------------------------------------------------------

/**
 * 行内代码 node schema
 *
 * - inline 且非 atom，content 为 text*，光标可进入编辑
 * - content 约定结构：`` ` `` + 代码内容 + `` ` ``（反引号为真实文本，带 delimiter mark）
 * - 渲染为 <code class="lanismd-inline-code">，代码样式由 typography.css 提供
 * - parseMarkdown：解析 mdast inlineCode 节点（commonmark 的 inlineCode mark 已排除）
 * - toMarkdown：提取中间代码文本，输出为 mdast inlineCode（remark 自动加反引号）
 */
export const inlineCodeNodeSchema = $nodeSchema(NODE_NAME, () => ({
  group: 'inline',
  inline: true,
  atom: false,
  content: 'text*',
  parseDOM: [{ tag: `code.${NODE_CLASS}` }],
  toDOM: () => ['code', { class: NODE_CLASS }, 0],
  parseMarkdown: {
    match: (node) => node.type === 'inlineCode',
    runner: (state, node, nodeType) => {
      const code = node.value as string;
      const schema = state.schema;
      const delimMark = schema.marks[DELIMITER_MARK_NAME]?.create();
      const delimMarks = delimMark ? [delimMark] : undefined;
      state.addNode(nodeType, undefined, [
        schema.text(DELIMITER, delimMarks),
        schema.text(code),
        schema.text(DELIMITER, delimMarks),
      ]);
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === NODE_NAME,
    runner: (state, node) => {
      // 提取中间代码文本（去掉首尾反引号），remark 会重新加反引号
      const text = node.textContent ?? '';
      const code =
        text.startsWith(DELIMITER) && text.endsWith(DELIMITER) ? text.slice(1, -1) : text;
      state.addNode('inlineCode', undefined, code);
    },
  },
}));

// ---------------------------------------------------------------------------
// 结构判定与修复
// ---------------------------------------------------------------------------

/**
 * 判断 node 的文本是否符合“反引号 + 代码 + 反引号”结构
 * 反引号必须在首尾，中间不允许出现反引号（否则属于嵌套/破坏）
 */
function isValidInlineCode(text: string): boolean {
  return /^`[^`]*`$/.test(text);
}

/** 构建当前 schema 下的反引号分隔符 mark 列表 */
function getDelimiterMarks(schema: Schema): Mark[] | undefined {
  const mark = (schema.marks[DELIMITER_MARK_NAME] as MarkType | undefined)?.create();
  return mark ? [mark] : undefined;
}

/** 用代码文本构建规范的 inline_code node（首尾反引号带分隔符 mark，中间为纯文本） */
function buildInlineCodeNode(schema: Schema, nodeType: NodeType, code: string): ProseNode {
  const delimMarks = getDelimiterMarks(schema);
  const children = [schema.text(DELIMITER, delimMarks)];
  if (code) children.push(schema.text(code));
  children.push(schema.text(DELIMITER, delimMarks));
  return nodeType.create(null, children);
}

/**
 * 判断 inline_code node 是否为规范形态：
 * - 文本满足“反引号 + 代码 + 反引号”结构
 * - 仅首尾两个反引号字符带分隔符 mark，其余字符不带
 */
function isCanonicalInlineCode(node: ProseNode): boolean {
  const text = node.textContent;
  const total = text.length;
  if (total < 2 || !isValidInlineCode(text)) return false;

  let index = 0;
  let ok = true;
  node.forEach((child) => {
    if (!ok) return;
    if (!child.isText || !child.text) {
      ok = false;
      return;
    }
    const marked = child.marks.some((m) => m.type.name === DELIMITER_MARK_NAME);
    const len = child.text.length;
    for (let i = 0; i < len; i++) {
      const pos = index + i;
      const expected = pos === 0 || pos === total - 1;
      if (marked !== expected) {
        ok = false;
        break;
      }
    }
    index += len;
  });
  return ok;
}

/**
 * 修复被破坏或不规范的 inline_code node（每次只处理第一个，返回单个 transaction）
 *
 * - 首尾仍存在成对反引号、但反引号外侧混入了多余文本（如光标停在 node
 *   边界外沿输入、IME 组合输入等）：把多余文本拆到 node 外侧，node 保留；
 * - 结构正确但内容字符被相邻输入继承了分隔符 mark：重建为规范 node；
 * - 首尾反引号被删、中间混入反引号等无法修复的破坏：整体解开为纯文本。
 *
 * 每次只修复一个 node，其余由 appendTransaction 的下一次调用继续处理，
 * 避免多节点替换时位置映射出错。
 */
function repairInlineCode(state: EditorState): Transaction | null {
  const { schema } = state;
  const nodeType = schema.nodes[NODE_NAME] as NodeType | undefined;
  if (!nodeType) return null;

  // 找到第一个需要修复的 node
  let target: { from: number; to: number; node: ProseNode } | null = null;
  state.doc.descendants((node, pos) => {
    if (target) return false;
    if (node.type !== nodeType) return undefined;
    if (!isCanonicalInlineCode(node)) {
      target = { from: pos, to: pos + node.nodeSize, node };
      return false;
    }
    return undefined;
  });

  // 闭包内赋值不会被 TS 的控制流分析追踪，这里显式断言一次
  const hit = target as { from: number; to: number; node: ProseNode } | null;
  if (!hit) return null;
  const { from, to, node } = hit;
  const text = node.textContent ?? '';

  const first = text.indexOf(DELIMITER);
  const last = text.lastIndexOf(DELIMITER);
  // 存在一对可用的首尾反引号（二者之间不含其他反引号）
  if (first !== -1 && last > first && text.indexOf(DELIMITER, first + 1) === last) {
    const before = text.slice(0, first);
    const code = text.slice(first + 1, last);
    const after = text.slice(last + 1);

    const replacement: ProseNode[] = [];
    if (before) replacement.push(schema.text(before));
    replacement.push(buildInlineCodeNode(schema, nodeType, code));
    if (after) replacement.push(schema.text(after));
    return state.tr.replaceWith(from, to, replacement);
  }

  // 无法修复（如某个反引号被删）→ 整体解开为纯文本
  return text.length > 0
    ? state.tr.replaceWith(from, to, schema.text(text))
    : state.tr.delete(from, to);
}
// ---------------------------------------------------------------------------
// Input Rule：输入 `code` 生成 inline_code node
// ---------------------------------------------------------------------------

/**
 * 输入规则：匹配 `` `code` ``，替换为 inline_code node（反引号保留为真实文本）
 */
export const inlineCodeInputRulePlugin = $prose(() => {
  const rule = new InputRule(/(?:^|[^`])`([^`]+)`$/, (state, match, start, end) => {
    const { schema } = state;
    const nodeType = schema.nodes[NODE_NAME] as NodeType | undefined;
    if (!nodeType) return null;

    const code = match[1];
    if (!code) return null;

    const fullMatch = match[0];
    const prefixLen = fullMatch.length - code.length - 2;
    const nodeStart = start + prefixLen;

    const delimMark = (schema.marks[DELIMITER_MARK_NAME] as MarkType | undefined)?.create();
    const delimMarks = delimMark ? [delimMark] : undefined;

    const codeNode = nodeType.create(null, [
      schema.text(DELIMITER, delimMarks),
      schema.text(code),
      schema.text(DELIMITER, delimMarks),
    ]);

    const tr = state.tr.replaceWith(nodeStart, end, codeNode);
    // 光标放在右反引号之前（代码内容末尾），与 Typora 行为一致：
    // 后续输入会进入代码内容，激活插件也会正确触发显示反引号
    const cursorPos = nodeStart + 2 + code.length;
    tr.setSelection(TextSelection.create(tr.doc, cursorPos));
    return tr;
  });

  return inputRules({ rules: [rule] });
});

// ---------------------------------------------------------------------------
// Toggle 命令：包裹/解开选区
// ---------------------------------------------------------------------------

/**
 * 切换行内代码 node
 *
 * - 空选区：若光标在 inline_code 内则解开该 node（取消行内代码）
 * - 选区完全覆盖某个 node：解开为纯文本
 * - 其余情况：将选区纯文本包裹为 inline_code node
 */
export const toggleInlineCode: Command = (state, dispatch) => {
  const { schema, selection } = state;
  const nodeType = schema.nodes[NODE_NAME] as NodeType | undefined;
  if (!nodeType) return false;

  const { from, to, empty } = selection;

  // 情况 1：空选区，检查光标是否位于 inline_code 内
  if (empty) {
    const $pos = selection.$from;
    for (let d = $pos.depth; d >= 0; d--) {
      if ($pos.node(d).type === nodeType) {
        // 光标在 code 内 → 解开整个 node
        if (dispatch) {
          const node = $pos.node(d);
          const nodeFrom = $pos.before(d);
          const nodeTo = nodeFrom + node.nodeSize;
          const text = node.textContent ?? '';
          dispatch(
            text.length > 0
              ? state.tr.replaceWith(nodeFrom, nodeTo, schema.text(text))
              : state.tr.delete(nodeFrom, nodeTo),
          );
        }
        return true;
      }
    }
    return false;
  }

  // 情况 2：选区完全覆盖某个 inline_code node → 解开
  let codeNodePos = -1;
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type === nodeType) {
      codeNodePos = pos;
      return false;
    }
    return undefined;
  });

  if (codeNodePos !== -1) {
    const node = state.doc.nodeAt(codeNodePos) as ProseNode | null;
    if (node && from === codeNodePos && to === codeNodePos + node.nodeSize) {
      if (dispatch) {
        const text = node.textContent ?? '';
        dispatch(
          text.length > 0
            ? state.tr.replaceWith(codeNodePos, codeNodePos + node.nodeSize, schema.text(text))
            : state.tr.delete(codeNodePos, codeNodePos + node.nodeSize),
        );
      }
      return true;
    }
  }

  // 情况 3：包裹选区（仅支持单个文本块内）
  const { $from, $to } = selection;
  if ($from.parent !== $to.parent) return false;

  const text = state.doc.textBetween(from, to);
  if (!text) return false;

  if (dispatch) {
    const delimMark = (schema.marks[DELIMITER_MARK_NAME] as MarkType | undefined)?.create();
    const delimMarks = delimMark ? [delimMark] : undefined;
    const codeNode = nodeType.create(null, [
      schema.text(DELIMITER, delimMarks),
      schema.text(text),
      schema.text(DELIMITER, delimMarks),
    ]);
    dispatch(state.tr.replaceWith(from, to, codeNode));
  }
  return true;
};

// ---------------------------------------------------------------------------
// Active 状态判断
// ---------------------------------------------------------------------------

/**
 * 查找光标（或选区）所在的 inline_code node 位置
 * - 空光标：检查祖先链是否含 inline_code
 * - 选区：检查范围内是否覆盖 inline_code
 * 返回 node 的 [from, to] 位置，未命中返回 null
 */
function findActiveInlineCode(state: EditorState): { from: number; to: number } | null {
  const nodeType = state.schema.nodes[NODE_NAME] as NodeType | undefined;
  if (!nodeType) return null;

  const { from, to, empty } = state.selection;
  if (empty) {
    // 光标：检查祖先是否含 inline_code
    const $pos = state.selection.$from;
    for (let d = $pos.depth; d >= 0; d--) {
      const node = $pos.node(d);
      if (node.type === nodeType) {
        return { from: $pos.before(d), to: $pos.before(d) + node.nodeSize };
      }
    }

    // 反引号收起（0 宽）时，点击代码内容最左侧/最右侧可能让光标落在
    // inline_code node 的边界外侧（紧邻 node），此时祖先链不含该 node。
    // 为让反引号能正常显示，把「紧邻 node 左/右边界」也视为激活。
    const before = $pos.nodeBefore;
    if (before && before.type === nodeType) {
      return { from: $pos.pos - before.nodeSize, to: $pos.pos };
    }
    const after = $pos.nodeAfter;
    if (after && after.type === nodeType) {
      return { from: $pos.pos, to: $pos.pos + after.nodeSize };
    }
    return null;
  }

  // 选区：检查范围内是否覆盖 inline_code
  let result: { from: number; to: number } | null = null;
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type === nodeType) {
      result = { from: pos, to: pos + node.nodeSize };
      return false;
    }
    return undefined;
  });
  return result;
}

/**
 * 判断光标（或选区）是否位于 inline_code node 内
 * 用于工具栏「行内代码」按钮的激活态显示
 */
export function isInlineCodeActive(state: EditorState): boolean {
  return findActiveInlineCode(state) !== null;
}

// ---------------------------------------------------------------------------
// 激活插件：光标进入时显示反引号，离开时收起
// ---------------------------------------------------------------------------

/** 激活插件 key（供 decorations 读取当前激活的 node 位置） */
const inlineCodeActivationKey = new PluginKey('LANISMD_INLINE_CODE_ACTIVATION');

/**
 * 激活状态插件
 *
 * 跟踪光标位置，当光标进入某个 inline_code node 时，通过 node 级
 * Decoration 给该 node 添加激活类，CSS 据此显示反引号（淡化）；
 * 离开时移除类，反引号收起（不可见）。
 *
 * 反引号始终是文档真实文本，仅通过 CSS 控制视觉显隐，
 * 不引入任何 contenteditable=false 节点，光标行为完全原生。
 */
export const inlineCodeActivationPlugin = $prose(() => {
  return new Plugin<{ from: number; to: number } | null>({
    key: inlineCodeActivationKey,
    state: {
      init() {
        return null;
      },
      apply(tr, value, _oldState, newState) {
        // 始终重算：选区或文档变化后光标所在的 node 可能已改变，
        // 早返回判断容易遗漏激活/收起时机（如删除反引号导致 node 被解开）
        return findActiveInlineCode(newState);
      },
    },
    props: {
      decorations(state) {
        const active = inlineCodeActivationKey.getState(state) as {
          from: number;
          to: number;
        } | null;
        if (!active) return null;
        return DecorationSet.create(state.doc, [
          Decoration.node(active.from, active.to, { class: ACTIVE_CLASS }),
        ]);
      },
    },
  });
});

// ---------------------------------------------------------------------------
// Keymap：Mod-E 切换行内代码
// ---------------------------------------------------------------------------

/**
 * 快捷键插件：Mod-E 切换行内代码 node（替代 commonmark 的 mark 版 keymap）
 */
export const inlineCodeKeymapPlugin = $prose(() => {
  return keymap({ 'Mod-e': toggleInlineCode });
});

// ---------------------------------------------------------------------------
// 结构维护插件：结构破坏时自动修复 / 解开
// ---------------------------------------------------------------------------

/**
 * 结构完整性维护插件
 *
 * 每次文档变更后检查所有 inline_code node：
 * - 反引号外侧混入的文本（边界输入、IME 输入等）拆回 node 外侧；
 * - 内容继承了分隔符 mark 的字符去掉该 mark；
 * - 首尾反引号被删、中间混入反引号等无法修复的破坏，整体解开为纯文本。
 */
export const inlineCodeIntegrityPlugin = $prose(() => {
  return new Plugin({
    key: new PluginKey('LANISMD_INLINE_CODE_INTEGRITY'),
    appendTransaction(transactions, _oldState, newState) {
      // 仅文档变更时检查
      if (!transactions.some((tr) => tr.docChanged)) return null;
      return repairInlineCode(newState);
    },
  });
});

// ---------------------------------------------------------------------------
// 边界输入插件：反引号外侧输入自动落到 node 外
// ---------------------------------------------------------------------------

/**
 * 边界输入插件
 *
 * 光标停在 inline_code node 内容的最外沿时，输入的文字应属于 node 外侧，
 * 而不是写入 node 内部破坏反引号结构：
 * - 内容偏移 0（左反引号之前）：文字插到 node 之前
 * - 内容偏移 === 内容长度（右反引号之后）：文字插到 node 之后
 * 反引号内侧（代码内容区）的输入保持原有行为，直接进入代码。
 */
export const inlineCodeBoundaryInputPlugin = $prose(() => {
  return new Plugin({
    key: new PluginKey('LANISMD_INLINE_CODE_BOUNDARY_INPUT'),
    props: {
      handleTextInput(view, from, to, text) {
        if (from !== to) return false;
        const state = view.state;
        const nodeType = state.schema.nodes[NODE_NAME] as NodeType | undefined;
        if (!nodeType) return false;
        const $from = state.doc.resolve(from);
        if ($from.parent.type !== nodeType) return false;

        const offset = $from.parentOffset;
        const size = $from.parent.content.size;
        if (offset !== 0 && offset !== size) return false;

        const insertPos =
          offset === 0 ? $from.before($from.depth) : $from.after($from.depth);
        const tr = state.tr.insertText(text, insertPos);
        tr.setSelection(TextSelection.create(tr.doc, insertPos + text.length));
        view.dispatch(tr.scrollIntoView());
        return true;
      },
    },
  });
});
