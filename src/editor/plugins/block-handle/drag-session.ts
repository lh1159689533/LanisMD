/**
 * 块手柄的自绘拖拽会话
 *
 * 不使用浏览器原生拖拽：原生拖影的样式、光标（Tauri 在 macOS 上会显示绿色加号）
 * 与放置/取消动画都无法控制。这里直接跟踪指针：
 *   pending（按下未移动） -> dragging（越过阈值） -> settling（放置/取消动画） -> done
 * 未越过阈值就松开时不做任何事，交给手柄的 click 打开菜单。
 *
 * @changelog
 * | 版本   | 变更说明               | 关联                                               |
 * | v1.0.0 | 初始实现：自绘块拖拽 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * | v1.1.0 | 原块隐藏，原位置改为迷你条标记 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * /@changelog
 *
 * @author hhhuilli
 */

import type { ActiveNode } from '@milkdown/kit/plugin/block';
import type { Node } from '@milkdown/kit/prose/model';
import { NodeSelection } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';

import { createAutoScroller, findScrollContainer } from './auto-scroll';
import type { AutoScroller } from './auto-scroll';
import { handleDebug } from './debug';
import { createDragPreview, flashDroppedBlock } from './drag-preview';
import type { DragPreview } from './drag-preview';
import {
  getOriginMarkerRect,
  getPlaceholderRect,
  markDragDecorations,
  setDragDecorations,
} from './drop-placeholder';
import { resolveDropTarget } from './drop-target';
import type { DragSource, DropTarget, Point } from './drop-target';
import { getNodeRect } from './geometry';

/** 越过该位移才进入拖拽，以下视为单击 */
const DRAG_THRESHOLD = 4;

/** 占位框最大高度 */
const PLACEHOLDER_MAX_HEIGHT = 120;

const DROP_DURATION = 150;
const CANCEL_DURATION = 200;

/** 拖拽结束后屏蔽紧随其后的 click 的时长 */
const CLICK_SUPPRESS_MS = 300;

const BODY_CLASS = 'lanismd-block-dragging';
const INVALID_CLASS = 'lanismd-block-dragging--invalid';

/** 与 prosemirror-view 一致：macOS 按住 Option、其他平台按住 Ctrl 表示复制 */
const COPY_KEY: 'altKey' | 'ctrlKey' =
  typeof navigator !== 'undefined' && /Mac|iP(hone|[oa]d)/.test(navigator.platform)
    ? 'altKey'
    : 'ctrlKey';

type Phase = 'pending' | 'dragging' | 'settling' | 'done';

export interface BlockDragOptions {
  view: EditorView;
  active: ActiveNode;
  handleEl: HTMLElement;
  event: PointerEvent;
  kind: { icon: string; label: string };
  /** 真正进入拖拽时调用（关闭菜单、冻结手柄等） */
  onStart: () => void;
  /** 会话结束时调用；started 表示是否进入过拖拽 */
  onEnd: (started: boolean) => void;
}

export class BlockDragSession {
  private phase: Phase = 'pending';
  private point: Point;
  private readonly origin: Point;
  private readonly startDoc: Node;
  private readonly source: DragSource | null;
  private target: DropTarget | null = null;
  private copy = false;
  private placeholderHeight = 0;
  private preview: DragPreview | null = null;
  private scroller: AutoScroller | null = null;
  private container: HTMLElement | null = null;

  constructor(private readonly options: BlockDragOptions) {
    const { view, active, event } = options;
    this.point = { x: event.clientX, y: event.clientY };
    this.origin = this.point;
    this.startDoc = view.state.doc;
    this.source = BlockDragSession.readSource(view, active);

    window.addEventListener('pointermove', this.onPointerMove, true);
    window.addEventListener('pointerup', this.onPointerUp, true);
    window.addEventListener('pointercancel', this.onPointerCancel, true);
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('keyup', this.onKey, true);
    window.addEventListener('blur', this.onBlur);
  }

  /** 是否处于拖拽或收尾动画中（期间手柄不跟随鼠标） */
  get isDragging(): boolean {
    return this.phase === 'dragging' || this.phase === 'settling';
  }

  /** 立即终止（编辑器销毁等），不播放动画 */
  abort(): void {
    if (this.phase === 'done') return;
    if (this.phase === 'pending') return this.dispose(false);
    this.finishCancel();
  }

  private static readSource(view: EditorView, active: ActiveNode): DragSource | null {
    const pos = active.$pos.pos;
    const node = view.state.doc.nodeAt(pos);
    if (!node || node !== active.node) return null;
    return { pos, node, parent: view.state.doc.resolve(pos).parent };
  }

  private onPointerMove = (event: PointerEvent) => {
    this.point = { x: event.clientX, y: event.clientY };
    if (this.phase === 'pending') {
      const moved =
        Math.abs(this.point.x - this.origin.x) > DRAG_THRESHOLD ||
        Math.abs(this.point.y - this.origin.y) > DRAG_THRESHOLD;
      if (moved) this.begin();
      return;
    }
    if (this.phase !== 'dragging') return;
    event.preventDefault();
    this.updateCopy(event[COPY_KEY]);
    this.preview?.move(this.point);
    this.scroller?.update(this.point.y);
    this.refreshTarget();
  };

  private onPointerUp = (event: PointerEvent) => {
    if (this.phase === 'pending') return this.dispose(false);
    if (this.phase !== 'dragging') return;
    event.preventDefault();
    this.updateCopy(event[COPY_KEY]);
    void this.drop();
  };

  private onPointerCancel = () => {
    if (this.phase === 'pending') return this.dispose(false);
    if (this.phase === 'dragging') void this.cancel();
  };

  private onKey = (event: KeyboardEvent) => {
    if (this.phase !== 'dragging') return;
    if (event.type === 'keydown' && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      void this.cancel();
      return;
    }
    this.updateCopy(event[COPY_KEY]);
  };

  private onBlur = () => {
    if (this.phase === 'pending') return this.dispose(false);
    if (this.phase === 'dragging') void this.cancel();
  };

  private onScroll = () => {
    if (this.phase === 'dragging') this.refreshTarget();
  };

  private updateCopy(copy: boolean): void {
    if (copy === this.copy) return;
    this.copy = copy;
    this.preview?.setCopy(copy);
  }

  /** 越过阈值：生成卡片，原块隐藏并在原位置显示迷你条 */
  private begin(): void {
    const { view, active, handleEl, kind } = this.options;
    const source = this.source;
    if (!source || view.state.doc !== this.startDoc || !view.dom.parentElement) {
      return this.dispose(false);
    }
    this.phase = 'dragging';
    this.options.onStart();

    const sourceRect = getNodeRect(active.el);
    // 在隐藏原块之前复制并测量，卡片保持原样
    this.preview = createDragPreview({
      host: view.dom.parentElement,
      sourceEl: active.el,
      sourceRect,
      handleEl,
      pointer: this.origin,
      kind,
    });
    this.preview.move(this.point);
    document.body.classList.add(BODY_CLASS);

    this.target = { pos: source.pos, node: source.node };
    this.placeholderHeight = Math.min(Math.round(sourceRect.height), PLACEHOLDER_MAX_HEIGHT);
    this.renderDecorations();

    this.container = findScrollContainer(view.dom);
    this.scroller = createAutoScroller(this.container);
    this.container.addEventListener('scroll', this.onScroll, { passive: true });
    handleDebug('drag begin', { pos: source.pos, node: source.node.type.name });
    this.refreshTarget();
  }

  private renderDecorations(): void {
    const source = this.source;
    if (!source) return;
    const atOrigin = !!this.target && this.isOriginalSlot(this.target);
    setDragDecorations(this.options.view, {
      sourceFrom: source.pos,
      sourceTo: source.pos + source.node.nodeSize,
      // 落点就是原位时由原位置迷你条高亮表示，不再额外显示占位框
      targetPos: this.target && !atOrigin ? this.target.pos : null,
      height: this.placeholderHeight,
      origin: this.options.kind,
      originActive: atOrigin,
    });
  }

  /** 落点是否就是原块所在的位置 */
  private isOriginalSlot(target: DropTarget): boolean {
    const source = this.source;
    return !!source && target.pos === source.pos && target.node === source.node;
  }

  /** 原块当前的视口矩形（拖拽期间原块隐藏，仅在清除装饰后有效） */
  private sourceRect(): DOMRect | null {
    const { view } = this.options;
    const source = this.source;
    const dom = source && !view.isDestroyed ? view.nodeDOM(source.pos) : null;
    return dom instanceof HTMLElement ? getNodeRect(dom) : null;
  }

  /** 按最新指针位置重算落点，变化时更新占位框与光标 */
  private refreshTarget(): void {
    const { view } = this.options;
    if (!this.source || view.isDestroyed || view.state.doc !== this.startDoc) {
      // 拖拽期间文档被外部修改（如重新加载），原位置已失效，直接终止
      return this.finishCancel();
    }
    const next = resolveDropTarget(
      view,
      this.point,
      this.source,
      this.target ? this.target.pos : null,
      getPlaceholderRect(view),
    );
    const unchanged =
      next === this.target ||
      (next !== null && this.target !== null && next.pos === this.target.pos);
    if (unchanged) return;
    this.target = next;
    document.body.classList.toggle(INVALID_CLASS, next === null);
    this.renderDecorations();
  }

  /** 松手：卡片飞到占位框，再一次性提交移动 */
  private async drop(): Promise<void> {
    const { view } = this.options;
    const target = this.target;
    const source = this.source;
    if (!target || !source || view.state.doc !== this.startDoc) return this.cancel();

    this.enterSettling();
    // 原块拖拽期间是隐藏的，放回原位时飞向迷你条（其左上角即原块左上角）
    const settleRect = this.isOriginalSlot(target)
      ? getOriginMarkerRect(view)
      : getPlaceholderRect(view);
    await this.preview?.settleTo(settleRect, DROP_DURATION);
    if (view.isDestroyed || view.state.doc !== this.startDoc) return this.finishCancel();

    const noop = !this.copy && this.isOriginalSlot(target);
    const insertedAt = noop ? source.pos : this.commit(source, target);
    if (noop) {
      view.dispatch(
        markDragDecorations(
          view.state.tr.setSelection(NodeSelection.create(view.state.doc, source.pos)),
          null,
        ).setMeta('addToHistory', false),
      );
    }
    view.focus();
    this.finish();

    const dom = view.nodeDOM(insertedAt);
    if (dom instanceof HTMLElement) flashDroppedBlock(getNodeRect(dom));
  }

  /** 提交移动/复制，返回插入后的节点位置；与清除装饰合并为一次可撤销的事务 */
  private commit(source: DragSource, target: DropTarget): number {
    const { view } = this.options;
    const tr = view.state.tr;
    if (!this.copy) {
      // deleteRange 会连带删除因此变空的父容器（如只剩这一项的列表）
      tr.deleteRange(source.pos, source.pos + source.node.nodeSize);
    }
    const pos = tr.mapping.map(target.pos);
    tr.insert(pos, target.node);
    const inserted = tr.doc.nodeAt(pos);
    if (inserted && NodeSelection.isSelectable(inserted)) {
      tr.setSelection(NodeSelection.create(tr.doc, pos));
    }
    view.dispatch(markDragDecorations(tr, null).setMeta('uiEvent', 'drop'));
    handleDebug('drag drop', { from: source.pos, to: pos, copy: this.copy });
    return pos;
  }

  /** 取消：移除占位框与迷你条并恢复显示原块，卡片弹回原位置 */
  private async cancel(): Promise<void> {
    const { view } = this.options;
    this.enterSettling();
    if (!view.isDestroyed) setDragDecorations(view, null);
    await this.preview?.settleTo(this.sourceRect(), CANCEL_DURATION);
    this.finish();
  }

  /** 无动画地取消 */
  private finishCancel(): void {
    const { view } = this.options;
    this.enterSettling();
    if (!view.isDestroyed) setDragDecorations(view, null);
    this.finish();
  }

  /** 停止跟随指针，进入收尾动画 */
  private enterSettling(): void {
    this.phase = 'settling';
    this.removeWindowListeners();
    this.scroller?.stop();
    this.container?.removeEventListener('scroll', this.onScroll);
    document.body.classList.remove(INVALID_CLASS);
    suppressNextClick();
  }

  private finish(): void {
    this.preview?.destroy();
    this.preview = null;
    document.body.classList.remove(BODY_CLASS, INVALID_CLASS);
    this.dispose(true);
  }

  private dispose(started: boolean): void {
    if (this.phase === 'done') return;
    this.phase = 'done';
    this.removeWindowListeners();
    this.options.onEnd(started);
  }

  private removeWindowListeners(): void {
    window.removeEventListener('pointermove', this.onPointerMove, true);
    window.removeEventListener('pointerup', this.onPointerUp, true);
    window.removeEventListener('pointercancel', this.onPointerCancel, true);
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('keyup', this.onKey, true);
    window.removeEventListener('blur', this.onBlur);
  }
}

/**
 * 拖拽松手后浏览器仍会在按下与松开位置的公共祖先上派发 click，
 * 可能落在编辑区上改变光标位置，这里短时间内吞掉一次。
 */
function suppressNextClick(): void {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    release();
  };
  const release = () => {
    window.clearTimeout(timer);
    window.removeEventListener('click', swallow, true);
  };
  const timer = window.setTimeout(release, CLICK_SUPPRESS_MS);
  window.addEventListener('click', swallow, true);
}

/** 手柄按下时开始跟踪；越过阈值才会真正进入拖拽 */
export function startBlockDrag(options: BlockDragOptions): BlockDragSession {
  return new BlockDragSession(options);
}
