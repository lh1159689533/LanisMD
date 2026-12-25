/**
 * 代码块定位与写回辅助
 *
 * 代码块内部是独立的 CodeMirror 实例，其选区与 ProseMirror 选区彼此隔离。
 * 因此「写回对应代码块」无法直接复用 ProseMirror 的选区位置，需要在 ProseMirror
 * 文档中按锚点重新定位目标 code_block 节点。
 *
 * 锚点信息（AiCodeTarget）在发起动作时采集，写回时据此重新查找：
 * - blockIndex：文档中第几个 code_block（从 0 起）
 * - language：代码块语言，用于辅助校验
 * - fingerprint：发起时代码块内容的前缀指纹，用于校验定位是否准确
 *
 * @changelog
 * | 版本   | 变更说明                                      | 关联            |
 * | v1.0.0 | 代码块锚点定位与内容写回                       | REQ: 代码块 AI 工具栏 |
 * | v1.1.0 | 锚点增加选区偏移，避免相同片段重复时定位歧义   | REQ: 代码块 AI Diff 优化 |
 * /@changelog
 *
 * @author hhhuilli
 */

import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';

import type { AiCodeTarget } from '@/types/ai';

/** 指纹取代码块内容的字符长度 */
const FINGERPRINT_LENGTH = 80;

/** 由代码块内容计算定位指纹 */
function fingerprintOf(content: string): string {
  return content.slice(0, FINGERPRINT_LENGTH);
}

/**
 * 遍历 ProseMirror 文档，返回全部 code_block 节点及其起始位置。
 * 用于按 blockIndex 定位目标代码块。
 */
function collectCodeBlocks(
  view: EditorView,
): Array<{ node: ProseNode; pos: number; index: number }> {
  const result: Array<{ node: ProseNode; pos: number; index: number }> = [];
  view.state.doc.descendants((node, pos) => {
    if (node.type.name === 'code_block') {
      result.push({ node, pos, index: result.length });
    }
    return true;
  });
  return result;
}

/**
 * 按锚点在文档中重新定位目标 code_block 节点。
 *
 * 优先用 blockIndex + language 匹配；指纹不匹配时说明文档在发起后已变化，
 * 返回 null 由调用方提示用户。
 *
 * @returns 命中的节点与其起始位置；未命中返回 null
 */
export function locateCodeBlock(
  view: EditorView,
  target: AiCodeTarget,
): { node: ProseNode; pos: number } | null {
  const blocks = collectCodeBlocks(view);
  const candidate = blocks[target.blockIndex];
  if (!candidate) return null;

  // 语言一致才视为同一代码块（用户可能在发起后切换过语言）
  if (candidate.node.attrs.language !== target.language) return null;

  // 指纹校验：发起时代码块内容应与当前内容一致（容错：内容为空时跳过）
  const currentFingerprint = fingerprintOf(candidate.node.textContent);
  if (target.fingerprint && currentFingerprint !== target.fingerprint) return null;

  return { node: candidate.node, pos: candidate.pos };
}

/**
 * 由「选中代码」反查其所属代码块，构造写回锚点。
 *
 * 发起动作时，选中代码是代码块内容的子串；通过遍历 code_block 节点，
 * 找到「内容包含该选中片段」的节点即可确定语言与序号。
 *
 * @param selection 选中代码文本（CodeMirror 中取出的原文）
 * @param selectionRange 选区在 CodeMirror 文档中的字符偏移，用于区分重复出现的相同片段
 * @returns 锚点信息；找不到归属代码块时返回 null
 */
export function buildCodeTarget(
  view: EditorView,
  selection: string,
  filePath: string | null,
  selectionRange?: { from: number; to: number },
): AiCodeTarget | null {
  const blocks = collectCodeBlocks(view);
  for (const block of blocks) {
    const content = block.node.textContent;
    if (selection.length > 0 && !content.includes(selection)) continue;

    // 优先使用 CodeMirror 的精确选区偏移；校验失败时回退到文本查找，
    // 避免节点文本与 CM 文档存在细微差异时丢失整个锚点。
    const hasValidRange =
      selectionRange !== undefined &&
      selectionRange.from >= 0 &&
      selectionRange.to >= selectionRange.from &&
      content.slice(selectionRange.from, selectionRange.to) === selection;
    const selectionFrom = hasValidRange ? selectionRange.from : content.indexOf(selection);

    return {
      filePath,
      language: (block.node.attrs.language as string) || 'text',
      blockIndex: block.index,
      fingerprint: fingerprintOf(content),
      ...(selectionFrom >= 0 ? { selectionFrom, selectionTo: selectionFrom + selection.length } : {}),
    };
  }
  return null;
}

/**
 * 用新代码替换目标 code_block 的内容，保留原语言标签。
 *
 * 直接构造新的 code_block 节点替换整块，比在块内逐字替换更稳妥，
 * 可避免 CodeMirror 实例与文档内容不同步的问题。
 *
 * @returns 是否写回成功（失败时已提示原因）
 */
export function writeCodeBlockContent(view: EditorView, target: AiCodeTarget, code: string): boolean {
  const located = locateCodeBlock(view, target);
  if (!located) return false;

  const { state, dispatch } = view;
  const nodeType = state.schema.nodes.code_block;
  if (!nodeType) return false;

  const content = code.replace(/\n+$/, '');
  const newNode = nodeType.create(
    { language: located.node.attrs.language },
    content.length > 0 ? state.schema.text(content) : undefined,
  );

  const tr = state.tr.replaceWith(located.pos, located.pos + located.node.nodeSize, newNode);
  dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}
