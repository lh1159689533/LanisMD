/**
 * 块手柄操作菜单
 *
 * 点击手柄后在其右侧弹出，复用统一右键菜单渲染器：
 * - 文本类块（正文/标题/列表/引用/代码块）顶部展示类型切换图标网格，当前类型高亮
 * - 在下方插入：hover 展开与斜杠命令一致的全部可插入块
 * - 删除
 *
 * @changelog
 * | 版本   | 变更说明                                                 | 关联                                                 |
 * | v1.0.0 | 初始实现：块级操作菜单                                   | REQ: 20261120-block-handle-menu TECH: 块手柄操作菜单 |
 * | v1.1.0 | 移除复制/剪切/副本；转为改斜杠样式并扩充列表与链接       | REQ: 20261120-block-handle-menu TECH: 块手柄操作菜单 |
 * | v1.2.0 | 类型切换改为图标网格；在下方插入改为 hover 斜杠命令子菜单 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化   |
 * | v1.3.0 | 手柄按下不算点击外部，避免关闭菜单时打断拖拽 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化   |
 * /@changelog
 *
 * @author hhhuilli
 */

import type { ActiveNode } from '@milkdown/kit/plugin/block';
import type { EditorView } from '@milkdown/kit/prose/view';

import { showContextMenu, type ContextMenuItem } from '../context-menu/renderer';
import { getSlashCommands, type SlashCommand } from '../slash-menu';

import {
  canConvertBlock,
  convertActiveBlock,
  deleteActiveBlock,
  prepareInsertTarget,
  type ConvertTarget,
} from './block-actions';
import { BLOCK_KIND_LABELS, getBlockKind, type BlockKindId } from './block-type';
import { BLOCK_TYPE_ICONS, DELETE_ICON, INSERT_BELOW_ICON } from './icons';

interface OpenBlockMenuOptions {
  view: EditorView;
  /** 打开菜单瞬间捕获的块，避免鼠标移开后 BlockProvider 清空 active */
  active: ActiveNode;
  /** 手柄的视口矩形，菜单在其右侧展开 */
  anchor: DOMRect;
  /**
   * 这些元素上的 mousedown 不算「点击外部」。
   * 手柄按下可能是拖拽起点，交给手柄自己处理，避免菜单关闭时把可拖拽元素隐藏掉。
   */
  ignoreOutsideClick?: HTMLElement[];
  /** 菜单关闭（含执行操作后关闭）时回调 */
  onClose: () => void;
}

/** 菜单与手柄之间的水平间距 */
const MENU_GAP = 6;

/** 类型切换网格：块类型与对应的转换目标，顺序即展示顺序 */
const CONVERT_OPTIONS: Array<{ kind: BlockKindId; markdown?: string; target: ConvertTarget }> = [
  { kind: 'paragraph', target: { kind: 'paragraph' } },
  { kind: 'heading1', markdown: '#', target: { kind: 'heading', level: 1 } },
  { kind: 'heading2', markdown: '##', target: { kind: 'heading', level: 2 } },
  { kind: 'heading3', markdown: '###', target: { kind: 'heading', level: 3 } },
  { kind: 'heading4', markdown: '####', target: { kind: 'heading', level: 4 } },
  { kind: 'heading5', markdown: '#####', target: { kind: 'heading', level: 5 } },
  { kind: 'heading6', markdown: '######', target: { kind: 'heading', level: 6 } },
  { kind: 'bullet', markdown: '-', target: { kind: 'bullet' } },
  { kind: 'ordered', markdown: '1.', target: { kind: 'ordered' } },
  { kind: 'task', markdown: '- [ ]', target: { kind: 'task' } },
  { kind: 'quote', markdown: '>', target: { kind: 'quote' } },
  { kind: 'code', markdown: '```', target: { kind: 'code' } },
];

/** 类型切换网格的单元格，当前类型标记为 active */
function createConvertCells(view: EditorView, active: ActiveNode): ContextMenuItem[] {
  const currentKind = getBlockKind(view, active).id;
  // 链接段落在结构上就是正文，网格中高亮「正文」
  const current = currentKind === 'link' ? 'paragraph' : currentKind;
  return CONVERT_OPTIONS.map(({ kind, markdown, target }) => ({
    label: BLOCK_KIND_LABELS[kind],
    icon: BLOCK_TYPE_ICONS[kind],
    markdown,
    active: kind === current,
    action: () => convertActiveBlock(view, active, target),
  }));
}

/**
 * 把斜杠命令映射为「在下方插入」子菜单项。
 *
 * 名称、图标、描述直接取自斜杠命令，两处菜单始终一致；执行前先在当前块
 * 下方准备好空段落落点，命令的「空段落替换」分支即可原样复用。
 */
function toInsertItem(view: EditorView, active: ActiveNode, cmd: SlashCommand): ContextMenuItem {
  // 斜杠命令子菜单用 label 为 '---' 的项表示分隔线
  if (cmd.label === '---') return { label: '', separator: true };

  const children = cmd.children?.length
    ? cmd.children.map((child) => toInsertItem(view, active, child))
    : undefined;

  return {
    label: cmd.label,
    icon: cmd.icon,
    description: cmd.description || undefined,
    markdown: cmd.markdown,
    children,
    action: () => {
      if (prepareInsertTarget(view, active)) cmd.execute(view);
    },
  };
}

/** 在手柄右侧弹出块操作菜单 */
export function openBlockMenu({
  view,
  active,
  anchor,
  ignoreOutsideClick,
  onClose,
}: OpenBlockMenuOptions): void {
  const items: ContextMenuItem[] = [];

  if (canConvertBlock(view, active)) {
    items.push(
      { label: '切换块类型', grid: createConvertCells(view, active) },
      { label: '', separator: true },
    );
  }

  items.push(
    {
      label: '在下方插入',
      icon: INSERT_BELOW_ICON,
      submenuVariant: 'slash',
      children: getSlashCommands().map((cmd) => toInsertItem(view, active, cmd)),
    },
    { label: '', separator: true },
    {
      label: '删除',
      icon: DELETE_ICON,
      danger: true,
      action: () => deleteActiveBlock(view, active),
    },
  );

  showContextMenu(items, anchor.right + MENU_GAP, anchor.top, { ignoreOutsideClick, onClose });
}
