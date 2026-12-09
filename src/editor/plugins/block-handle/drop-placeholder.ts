/**
 * 块拖拽的文档内反馈：原块隐藏并以迷你条标记原位置 + 放置位置虚线框
 *
 * 三者都用 ProseMirror 装饰实现，不改动文档内容：
 * - 原块加节点装饰类名并隐藏，移出文档流，文档看起来就是「已经搬走」。
 * - 原位置插入固定高度的迷你条 widget（类型图标 + 名称），告诉用户块从哪里来；
 *   落点回到原位时迷你条切换为强调色，表示松手会放回原处。
 * - 放置位置插入 widget 占位框，后续块自然被推开。
 * 拖拽期间状态通过事务 meta 更新；文档一旦被其他事务修改即自动清空。
 *
 * @changelog
 * | 版本   | 变更说明               | 关联                                               |
 * | v1.0.0 | 初始实现：自绘块拖拽 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * | v1.1.0 | 原块改为隐藏，原位置显示迷你条标记 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { Transaction } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import type { EditorView } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';

/** 被拖拽原块的类名（隐藏） */
const SOURCE_CLASS = 'lanismd-block-handle-drag-source';

/** 占位框类名 */
const PLACEHOLDER_CLASS = 'lanismd-block-handle-drop-placeholder';

/** 原位置迷你条类名 */
const ORIGIN_CLASS = 'lanismd-block-handle-drag-origin';

/** 拖拽期间的装饰状态 */
export interface DragDecorationState {
  /** 原块起止位置 */
  sourceFrom: number;
  sourceTo: number;
  /** 占位框位置；null 表示当前没有合法落点，不显示占位框 */
  targetPos: number | null;
  /** 占位框高度（像素） */
  height: number;
  /** 原位置迷你条显示的块类型图标（内置 SVG 字符串）与名称 */
  origin: { icon: string; label: string };
  /** 当前落点是否就是原位置，是则迷你条高亮 */
  originActive: boolean;
}

const dragDecorationKey = new PluginKey<DragDecorationState | null>('lanismd-block-drag');

/** 每个编辑器复用同一个占位框元素，便于随时读取其视口矩形 */
const placeholders = new WeakMap<EditorView, HTMLElement>();

/** 每个编辑器复用同一个原位置迷你条元素 */
const originMarkers = new WeakMap<EditorView, HTMLElement>();

function getPlaceholder(view: EditorView, height: number): HTMLElement {
  let el = placeholders.get(view);
  if (!el) {
    el = document.createElement('div');
    el.className = PLACEHOLDER_CLASS;
    el.contentEditable = 'false';
    el.setAttribute('aria-hidden', 'true');
    placeholders.set(view, el);
  }
  el.style.setProperty('--lanismd-drop-placeholder-height', `${height}px`);
  return el;
}

function getOriginMarker(view: EditorView, state: DragDecorationState): HTMLElement {
  let el = originMarkers.get(view);
  if (!el) {
    el = document.createElement('div');
    el.className = ORIGIN_CLASS;
    el.contentEditable = 'false';
    el.setAttribute('aria-hidden', 'true');
    originMarkers.set(view, el);
  }
  const icon = document.createElement('span');
  icon.className = `${ORIGIN_CLASS}__icon`;
  // 图标来自内置的块类型图标表，不含用户输入
  icon.innerHTML = state.origin.icon;
  const label = document.createElement('span');
  label.className = `${ORIGIN_CLASS}__label`;
  label.textContent = `${state.origin.label} · 原位置`;
  el.replaceChildren(icon, label);
  el.classList.toggle('is-active', state.originActive);
  return el;
}

function buildDecorations(
  state: DragDecorationState,
  doc: Parameters<typeof DecorationSet.create>[0],
) {
  const decorations = [
    Decoration.node(state.sourceFrom, state.sourceTo, { class: SOURCE_CLASS }),
    Decoration.widget(state.sourceFrom, (view) => getOriginMarker(view, state), {
      // key 带上高亮状态：切换时重新调用 toDOM 刷新样式
      key: `lanismd-drag-origin-${state.originActive ? 'active' : 'idle'}`,
      side: -1,
      ignoreSelection: true,
    }),
  ];
  if (state.targetPos !== null) {
    const { height } = state;
    decorations.push(
      Decoration.widget(state.targetPos, (view) => getPlaceholder(view, height), {
        // key 带上高度：高度变化时重新调用 toDOM 刷新样式
        key: `lanismd-drop-placeholder-${height}`,
        side: -1,
        ignoreSelection: true,
      }),
    );
  }
  return DecorationSet.create(doc, decorations);
}

/** 拖拽反馈插件，需与手柄状态插件一起注册 */
export const blockDragPlugin = $prose(
  () =>
    new Plugin<DragDecorationState | null>({
      key: dragDecorationKey,
      state: {
        init: () => null,
        apply(tr, value) {
          const meta = tr.getMeta(dragDecorationKey) as DragDecorationState | null | undefined;
          if (meta !== undefined) return meta;
          // 装饰位置只对拖拽开始时的文档有效，文档变化后直接作废
          return tr.docChanged ? null : value;
        },
      },
      props: {
        decorations(state) {
          const value = dragDecorationKey.getState(state);
          return value ? buildDecorations(value, state.doc) : null;
        },
      },
    }),
);

/** 更新拖拽装饰；传 null 清除 */
export function setDragDecorations(view: EditorView, value: DragDecorationState | null): void {
  if (view.isDestroyed) return;
  view.dispatch(markDragDecorations(view.state.tr, value).setMeta('addToHistory', false));
}

/** 在给定事务上附带装饰更新，用于放置时与文档修改合并为一次派发 */
export function markDragDecorations(
  tr: Transaction,
  value: DragDecorationState | null,
): Transaction {
  return tr.setMeta(dragDecorationKey, value);
}

/** 原位置迷你条当前的视口矩形；未显示时返回 null */
export function getOriginMarkerRect(view: EditorView): DOMRect | null {
  const el = originMarkers.get(view);
  if (!el || !el.isConnected) return null;
  const rect = el.getBoundingClientRect();
  return rect.height > 0 ? rect : null;
}

/** 占位框当前的视口矩形；未显示时返回 null */
export function getPlaceholderRect(view: EditorView): DOMRect | null {
  const el = placeholders.get(view);
  if (!el || !el.isConnected) return null;
  const rect = el.getBoundingClientRect();
  return rect.height > 0 ? rect : null;
}
