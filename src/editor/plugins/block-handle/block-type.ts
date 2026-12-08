/**
 * 块类型识别
 *
 * 根据 BlockProvider 给出的 active 节点判断当前块属于哪一类，
 * 供手柄展示类型字形、菜单高亮当前类型使用。
 *
 * @changelog
 * | 版本   | 变更说明                           | 关联                                               |
 * | v1.0.0 | 初始实现：块类型识别与类型字形映射 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * | v1.1.0 | 新增：整段都是链接的段落识别为链接 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * | v1.2.0 | 新增：按画板数据形态区分思维导图与画板 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * /@changelog
 *
 * @author hhhuilli
 */

import type { ActiveNode } from '@milkdown/kit/plugin/block';
import type { Node } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';

import { resolveBlock, type ResolvedBlock } from './block-actions';
import { BLOCK_TYPE_ICONS } from './icons';

/** 块类型标识，与 BLOCK_TYPE_ICONS 的键一致 */
export type BlockKindId = keyof typeof BLOCK_TYPE_ICONS;

export interface BlockKind {
  id: BlockKindId;
  /** 中文名称，用于无障碍标签 */
  label: string;
}

/** 各类型的中文名称 */
export const BLOCK_KIND_LABELS: Record<BlockKindId, string> = {
  paragraph: '正文',
  heading1: '标题1',
  heading2: '标题2',
  heading3: '标题3',
  heading4: '标题4',
  heading5: '标题5',
  heading6: '标题6',
  bullet: '无序列表',
  ordered: '有序列表',
  task: '任务列表',
  link: '链接',
  quote: '引用',
  code: '代码块',
  table: '表格',
  image: '图片',
  math: '公式',
  divider: '分割线',
  diagram: '文本绘图',
  toc: '目录',
  board: '画板',
  mindmap: '思维导图',
  file: '附件',
  alert: '提示块',
  meta: '文档属性',
  block: '块',
};

/** 节点类型名到块类型的直接映射（不依赖属性的类型） */
const NODE_KIND_MAP: Record<string, BlockKindId> = {
  paragraph: 'paragraph',
  table: 'table',
  'image-block': 'image',
  math_block: 'math',
  hr: 'divider',
  horizontal_rule: 'divider',
  toc_block: 'toc',
  board_block: 'board',
  file_block: 'file',
  front_matter: 'meta',
};

/**
 * 段落是否整段都是链接（斜杠命令「链接」插入的就是这种段落）。
 * 只看非空白文本，链接前后的空格不影响判断；段落里混有普通文字则仍视为正文。
 */
function isLinkParagraph(node: Node): boolean {
  let hasLink = false;
  let allLinked = true;
  node.forEach((child) => {
    if (!allLinked) return;
    if (child.marks.some((mark) => mark.type.name === 'link')) hasLink = true;
    else if (!child.isText || child.text?.trim()) allLinked = false;
  });
  return hasLink && allLinked;
}

/**
 * 读取画板块的数据形态。
 *
 * 形态只存在于 base64(JSON) 数据串的 mode 字段里，节点属性上没有冗余，因此这里
 * 只做最小解析：解不开时按导图处理，与画板自身的解码回落保持一致。
 * 不直接复用画板的 decode：它会构造默认思维导图内容，为了取一个字段就加载 Plait 数据工厂并不划算。
 */
function readBoardMode(node: Node): BlockKindId {
  const text = typeof node.attrs.data === 'string' ? node.attrs.data.trim() : '';
  if (!text) return 'mindmap';
  try {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const payload = JSON.parse(new TextDecoder().decode(bytes)) as {
      mode?: string;
      children?: { type?: string }[];
    };
    if (payload.mode === 'board') return 'board';
    if (payload.mode === 'mindmap') return 'mindmap';
    // 旧数据可能缺少 mode：导图的根元素类型为 mind
    return payload.children?.some((child) => child?.type === 'mind') ? 'mindmap' : 'board';
  } catch {
    return 'mindmap';
  }
}

/** 已解析块的类型 */
function kindOfResolved(block: ResolvedBlock): BlockKindId {
  if (block.listCtx) {
    const { list, item } = block.listCtx;
    if (typeof item.attrs.checked === 'boolean') return 'task';
    return list.type.name === 'ordered_list' ? 'ordered' : 'bullet';
  }

  const { node } = block;
  const name = node.type.name;
  if (name === 'heading') {
    const level = Math.min(6, Math.max(1, Number(node.attrs.level) || 1));
    return `heading${level}` as BlockKindId;
  }
  if (name === 'board_block') return readBoardMode(node);
  if (name === 'code_block') return node.attrs.language === 'mermaid' ? 'diagram' : 'code';
  if (name === 'blockquote') return node.attrs.alertType ? 'alert' : 'quote';
  if (name === 'paragraph' && isLinkParagraph(node)) return 'link';
  return NODE_KIND_MAP[name] ?? 'block';
}

/** 识别 active 块的类型；位置已失效时退化为通用块 */
export function getBlockKind(view: EditorView, active: ActiveNode): BlockKind {
  const block = resolveBlock(view, active);
  const id = block ? kindOfResolved(block) : 'block';
  return { id, label: BLOCK_KIND_LABELS[id] };
}

/** 块类型对应的字形 */
export function getBlockKindIcon(id: BlockKindId): string {
  return BLOCK_TYPE_ICONS[id];
}
