/**
 * @changelog
 * | 版本   | 变更说明                               | 关联                                      |
 * | v1.0.0 | 初始实现：批注范围装饰、行标记与位置同步 | REQ: 20261221-批注功能 TECH: 用户交互稿 §1-6 |
 * | v1.1.0 | 批注入口、数量徽标与 hover 选中联动优化 | REQ: 20261221-批注功能优化 TECH: 用户交互稿 §1-4 |
 * | v1.2.0 | 表格批注标记改为右侧悬浮并跟随滚动 | REQ: 20261221-批注功能优化 TECH: 表格批注定位 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { $prose } from '@milkdown/kit/utils';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, type Transaction } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { useEditorStore } from '@/stores/editor-store';
import { useFileStore } from '@/stores/file-store';
import {
  getCurrentCommentFileKey,
  getVisibleFileComments,
  useCommentStore,
  type CommentAnchor,
  type CommentDraft,
  type CommentItem,
} from '@/stores/comment-store';

export const commentPluginKey = new PluginKey('LANISMD_COMMENT');

interface TextBlockPosition {
  pos: number;
  node: ProseNode;
}

interface CommentPluginState {
  fileKey: string | null;
  comments: CommentItem[];
  draft: CommentDraft | null;
  decorations: DecorationSet;
  /** 文档变化后需要把映射后的坐标写回 store */
  anchorsDirty: boolean;
}

function clampPosition(doc: ProseNode, pos: number): number {
  return Math.max(0, Math.min(pos, doc.content.size));
}

/** 优先使用已保存的块位置，失效时从目标范围反查最近的文本块 */
function resolveTextBlock(
  doc: ProseNode,
  preferredPos: number,
  fallbackPos: number,
): TextBlockPosition | null {
  const preferred = doc.nodeAt(clampPosition(doc, preferredPos));
  if (preferred?.isTextblock && preferredPos >= 0 && preferredPos <= doc.content.size) {
    return { pos: preferredPos, node: preferred };
  }

  const $pos = doc.resolve(clampPosition(doc, fallbackPos));
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const node = $pos.node(depth);
    if (node.isTextblock) return { pos: $pos.before(depth), node };
  }
  return null;
}

/** 判断文本块是否位于表格内，表格滚动容器需要单独的悬浮定位 */
function isInsideTable(doc: ProseNode, pos: number): boolean {
  const $pos = doc.resolve(clampPosition(doc, pos));
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if ($pos.node(depth).type.name === 'table') return true;
  }
  return false;
}

function normalizeComment(doc: ProseNode, comment: CommentItem): CommentItem {
  const maxTextPos = Math.max(1, doc.content.size - 1);
  const from = Math.max(1, Math.min(comment.from, maxTextPos));
  const to = Math.max(from, Math.min(comment.to, maxTextPos));
  const block = resolveTextBlock(doc, comment.blockPos, from);
  return { ...comment, from, to, blockPos: block?.pos ?? comment.blockPos };
}

function normalizeDraft(doc: ProseNode, draft: CommentDraft): CommentDraft {
  const maxTextPos = Math.max(1, doc.content.size - 1);
  const from = Math.max(1, Math.min(draft.from, maxTextPos));
  const to = Math.max(from, Math.min(draft.to, maxTextPos));
  const block = resolveTextBlock(doc, draft.blockPos, from);
  return { ...draft, from, to, blockPos: block?.pos ?? draft.blockPos };
}

function mapAnchor<T extends CommentAnchor>(anchor: T, tr: Transaction): T {
  const from = tr.mapping.map(anchor.from, 1);
  const to = Math.max(from, tr.mapping.map(anchor.to, -1));
  return {
    ...anchor,
    from,
    to,
    blockPos: tr.mapping.map(anchor.blockPos, 1),
    quote: to > from ? tr.doc.textBetween(from, to, '\n') : anchor.quote,
  };
}

/** 从当前选区创建批注；无选区时以光标所在的整个文本块为目标 */
function createAnchorFromView(view: EditorView): CommentDraft | null {
  const fileKey = getCurrentCommentFileKey();
  if (!fileKey) return null;

  const { doc, selection } = view.state;
  let from = selection.from;
  let to = selection.to;
  let block = resolveTextBlock(doc, -1, selection.head);

  if (selection.empty) {
    if (!block || block.node.textContent.trim().length === 0) return null;
    from = block.pos + 1;
    to = block.pos + block.node.nodeSize - 1;
  } else {
    block = resolveTextBlock(doc, block?.pos ?? -1, selection.head);
  }

  if (!block || to <= from) return null;
  return {
    fileKey,
    from,
    to,
    blockPos: block.pos,
    quote: doc.textBetween(from, to, '\n'),
  };
}

/** 从编辑器当前选区或光标行开始新建批注 */
export function beginCommentFromView(view: EditorView): boolean {
  const draft = createAnchorFromView(view);
  if (!draft) return false;
  useCommentStore.getState().beginComment(draft);
  return true;
}

function createAddIcon(): string {
  // 与浮动工具栏（tooltip）批注入口图标保持一致：对话气泡 + 加号
  return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"/><path d="M12 7v6M9 10h6"/></svg>';
}

function preventEditorMouseDown(event: MouseEvent): void {
  event.preventDefault();
  event.stopPropagation();
}

function getCommentTargetId(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  return (
    target.closest('.lanismd-comment-target[data-comment-id]')?.getAttribute('data-comment-id') ??
    null
  );
}

/** 创建正文右侧的数字标记和当前行添加按钮 */
function createMarginWidget(
  blockPos: number,
  commentIds: string[],
  showAdd: boolean,
  addDisabled: boolean,
  activeId: string | null,
  hoveredId: string | null,
  floatingInTable: boolean,
): HTMLElement {
  const container = document.createElement('span');
  container.className = `lanismd-comment-margin${floatingInTable ? ' is-table-floating' : ''}`;
  container.contentEditable = 'false';
  container.dataset.blockPos = String(blockPos);

  if (commentIds.length > 0) {
    const marker = document.createElement('button');
    const isActive = activeId !== null && commentIds.includes(activeId);
    const isHovered = hoveredId !== null && commentIds.includes(hoveredId);
    marker.type = 'button';
    marker.className = `lanismd-comment-count${isActive ? ' is-active' : ''}${isHovered ? ' is-hovered' : ''}`;
    marker.title = `查看 ${commentIds.length} 条批注`;
    marker.setAttribute('aria-label', marker.title);
    marker.textContent = String(commentIds.length);
    marker.addEventListener('mousedown', preventEditorMouseDown);
    marker.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      useCommentStore.getState().openCommentGroup(commentIds);
    });
    container.appendChild(marker);
  }

  if (showAdd) {
    const addButton = document.createElement('button');
    addButton.type = 'button';
    addButton.className = 'lanismd-comment-add';
    addButton.title = '为当前行添加批注';
    addButton.setAttribute('aria-label', addButton.title);
    addButton.disabled = addDisabled;
    addButton.innerHTML = createAddIcon();
    addButton.addEventListener('mousedown', preventEditorMouseDown);
    addButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const view = useEditorStore.getState().wysiwygView;
      if (view) beginCommentFromView(view);
    });
    container.appendChild(addButton);
  }

  return container;
}

/** 查找实际承担编辑区滚动的容器，用于悬浮标记的可见范围判断 */
function findScrollContainer(element: HTMLElement): HTMLElement | null {
  let container = element.parentElement;
  while (container) {
    const { overflow, overflowY } = getComputedStyle(container);
    if (
      (overflow === 'auto' ||
        overflow === 'scroll' ||
        overflowY === 'auto' ||
        overflowY === 'scroll') &&
      container.scrollHeight > container.clientHeight
    ) {
      return container;
    }
    container = container.parentElement;
  }
  return null;
}

/** 表格滚动容器会裁剪绝对定位，批注标记改用 fixed 悬浮到表格可视区域右侧 */
function positionTableCommentMargins(view: EditorView): void {
  const margins = view.dom.querySelectorAll<HTMLElement>(
    '.lanismd-comment-margin.is-table-floating',
  );
  if (margins.length === 0) return;

  const clipRect = findScrollContainer(view.dom)?.getBoundingClientRect();
  const clipTop = clipRect?.top ?? 0;
  const clipBottom = clipRect?.bottom ?? window.innerHeight;

  margins.forEach((margin) => {
    const blockPos = Number(margin.dataset.blockPos);
    const blockElement = view.nodeDOM(blockPos);
    if (!(blockElement instanceof HTMLElement)) {
      margin.style.visibility = 'hidden';
      return;
    }

    const table = blockElement.closest('table');
    const wrap = blockElement.closest('.lanismd-table-wrap');
    if (!table || !wrap) {
      margin.style.visibility = 'hidden';
      return;
    }

    const blockRect = blockElement.getBoundingClientRect();
    const tableRect = table.getBoundingClientRect();
    const wrapRect = wrap.getBoundingClientRect();
    margin.style.left = `${Math.min(tableRect.right, wrapRect.right) + 5}px`;
    margin.style.top = `${blockRect.top}px`;
    margin.style.visibility =
      blockRect.bottom > clipTop && blockRect.top < clipBottom ? 'visible' : 'hidden';
  });
}

function buildDecorations(
  doc: ProseNode,
  sourceComments: CommentItem[],
  sourceDraft: CommentDraft | null,
  activeId: string | null,
  hoveredId: string | null,
  selectionHead: number,
) {
  const comments = sourceComments.map((comment) => normalizeComment(doc, comment));
  const draft = sourceDraft ? normalizeDraft(doc, sourceDraft) : null;
  const decorations: Decoration[] = [];
  const blockComments = new Map<number, string[]>();

  comments.forEach((comment) => {
    if (comment.to > comment.from) {
      decorations.push(
        Decoration.inline(comment.from, comment.to, {
          class: `lanismd-comment-target${comment.id === activeId ? ' is-active' : ''}${comment.id === hoveredId ? ' is-hovered' : ''}`,
          'data-comment-id': comment.id,
        }),
      );
    }
    const ids = blockComments.get(comment.blockPos) ?? [];
    ids.push(comment.id);
    blockComments.set(comment.blockPos, ids);
  });

  if (draft && draft.to > draft.from) {
    decorations.push(
      Decoration.inline(draft.from, draft.to, {
        class: 'lanismd-comment-target is-active is-draft',
        'data-comment-draft': 'true',
      }),
    );
  }

  const cursorBlock = resolveTextBlock(doc, -1, selectionHead);
  const widgetBlocks = new Set<number>(blockComments.keys());
  if (cursorBlock) widgetBlocks.add(cursorBlock.pos);

  widgetBlocks.forEach((blockPos) => {
    const block = resolveTextBlock(doc, blockPos, selectionHead);
    if (!block) return;
    const ids = blockComments.get(block.pos) ?? [];
    const isCursorBlock = cursorBlock?.pos === block.pos;
    const addDisabled = !isCursorBlock || block.node.textContent.trim().length === 0;

    decorations.push(
      Decoration.node(block.pos, block.pos + block.node.nodeSize, {
        class: 'lanismd-comment-block',
      }),
    );
    const activeMarkerId = activeId && ids.includes(activeId) ? activeId : '';
    const hoveredMarkerId = hoveredId && ids.includes(hoveredId) ? hoveredId : '';
    const widgetKey = [
      'comment-margin',
      block.pos,
      ids.join(','),
      isCursorBlock ? 'cursor' : 'idle',
      activeMarkerId,
      hoveredMarkerId,
    ].join('-');

    decorations.push(
      Decoration.widget(
        block.pos + block.node.nodeSize - 1,
        () =>
          createMarginWidget(
            block.pos,
            ids,
            isCursorBlock,
            addDisabled,
            activeId,
            hoveredId,
            isInsideTable(doc, block.pos),
          ),
        { side: 1, key: widgetKey, ignoreSelection: true },
      ),
    );
  });

  decorations.sort((a, b) => a.from - b.from || a.to - b.to);
  return {
    comments,
    draft,
    decorations: DecorationSet.create(doc, decorations),
  };
}

function createPluginState(
  doc: ProseNode,
  fileKey: string | null,
  selectionHead: number,
  anchorsDirty = false,
): CommentPluginState {
  const store = useCommentStore.getState();
  const comments = getVisibleFileComments(store.comments, fileKey);
  const draft = store.draft?.fileKey === fileKey ? store.draft : null;
  return {
    fileKey,
    ...buildDecorations(doc, comments, draft, store.activeId, store.hoveredId, selectionHead),
    anchorsDirty,
  };
}

/** 将批注卡片与正文目标关联，切换时滚动到可见区域 */
export function scrollCommentIntoView(id: string): void {
  const view = useEditorStore.getState().wysiwygView;
  const comment = useCommentStore.getState().comments.find((item) => item.id === id);
  if (!view || !comment) return;

  requestAnimationFrame(() => {
    try {
      const pos = clampPosition(view.state.doc, comment.from);
      const coords = view.coordsAtPos(pos);
      const container = findScrollContainer(view.dom);
      if (!container) return;

      const rect = container.getBoundingClientRect();
      const offset = coords.top - rect.top;
      if (offset < 48 || offset > rect.height - 96) {
        container.scrollBy({ top: offset - rect.height / 3, behavior: 'smooth' });
      }
    } catch {
      // 文档正在切换或目标已被删除时忽略本次定位
    }
  });
}

export const commentPlugin = $prose(() => {
  return new Plugin({
    key: commentPluginKey,

    state: {
      init(_, state): CommentPluginState {
        return createPluginState(state.doc, getCurrentCommentFileKey(), state.selection.head);
      },

      apply(tr, previous, _oldState, newState): CommentPluginState {
        const fileKey = getCurrentCommentFileKey();
        const sameFile = fileKey === previous.fileKey;
        const store = useCommentStore.getState();

        let comments = getVisibleFileComments(store.comments, fileKey);
        let draft = store.draft?.fileKey === fileKey ? store.draft : null;

        // 同一文档内编辑时先映射旧坐标，避免批注目标在输入后漂移
        if (tr.docChanged && sameFile) {
          comments = previous.comments.map((comment) => mapAnchor(comment, tr));
          draft = previous.draft ? mapAnchor(previous.draft, tr) : null;
        }

        return {
          fileKey,
          ...buildDecorations(
            newState.doc,
            comments,
            draft,
            store.activeId,
            store.hoveredId,
            newState.selection.head,
          ),
          anchorsDirty: tr.docChanged && sameFile,
        };
      },
    },

    view(editorView) {
      let destroyed = false;
      let syncScheduled = false;
      let repositionFrame: number | null = null;

      const scheduleTableMarginReposition = () => {
        if (destroyed || repositionFrame !== null) return;
        repositionFrame = requestAnimationFrame(() => {
          repositionFrame = null;
          if (!destroyed) positionTableCommentMargins(editorView);
        });
      };
      document.addEventListener('scroll', scheduleTableMarginReposition, true);
      window.addEventListener('resize', scheduleTableMarginReposition);
      scheduleTableMarginReposition();

      const unsubscribeComments = useCommentStore.subscribe((state, previous) => {
        if (
          state.comments === previous.comments &&
          state.draft === previous.draft &&
          state.activeId === previous.activeId &&
          state.hoveredId === previous.hoveredId &&
          state.panelOpen === previous.panelOpen
        ) {
          return;
        }
        if (!destroyed) {
          editorView.dispatch(editorView.state.tr.setMeta(commentPluginKey, { refresh: true }));
        }
      });

      const unsubscribeFile = useFileStore.subscribe((state, previous) => {
        const current = state.currentFile;
        const old = previous.currentFile;
        const currentKey = current?.filePath ?? current?.id ?? null;
        const oldKey = old?.filePath ?? old?.id ?? null;
        if (currentKey === oldKey) return;
        useCommentStore.getState().closePanel();
        if (!destroyed) {
          editorView.dispatch(editorView.state.tr.setMeta(commentPluginKey, { refresh: true }));
        }
      });

      return {
        update(view) {
          scheduleTableMarginReposition();
          const pluginState = commentPluginKey.getState(view.state) as
            CommentPluginState | undefined;
          if (!pluginState?.anchorsDirty || !pluginState.fileKey || syncScheduled) return;
          syncScheduled = true;
          queueMicrotask(() => {
            syncScheduled = false;
            if (destroyed) return;
            const latest = commentPluginKey.getState(view.state) as CommentPluginState | undefined;
            if (!latest?.fileKey) return;
            const anchors: Record<string, CommentAnchor> = {};
            latest.comments.forEach((comment) => {
              anchors[comment.id] = {
                from: comment.from,
                to: comment.to,
                blockPos: comment.blockPos,
                quote:
                  comment.to > comment.from
                    ? view.state.doc.textBetween(comment.from, comment.to, '\n')
                    : comment.quote,
              };
            });
            useCommentStore.getState().syncAnchors(latest.fileKey, anchors, latest.draft);
          });
        },
        destroy() {
          destroyed = true;
          if (repositionFrame !== null) cancelAnimationFrame(repositionFrame);
          document.removeEventListener('scroll', scheduleTableMarginReposition, true);
          window.removeEventListener('resize', scheduleTableMarginReposition);
          unsubscribeComments();
          unsubscribeFile();
        },
      };
    },

    props: {
      decorations(state) {
        const pluginState = this.getState(state) as CommentPluginState | undefined;
        return pluginState?.decorations ?? DecorationSet.empty;
      },
      handleDOMEvents: {
        click(_view, event) {
          const id = getCommentTargetId(event.target);
          if (!id) return false;
          event.preventDefault();
          useCommentStore.getState().openComment(id);
          return true;
        },
        mouseover(_view, event) {
          const id = getCommentTargetId(event.target);
          if (id) useCommentStore.getState().setHoveredComment(id);
          return false;
        },
        mouseout(_view, event) {
          const id = getCommentTargetId(event.target);
          if (!id || getCommentTargetId(event.relatedTarget) === id) return false;
          useCommentStore.getState().setHoveredComment(null);
          return false;
        },
      },
    },
  });
});
