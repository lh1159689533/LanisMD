/**
 * Table Block - 块级悬浮工具栏
 *
 * hover 表格时在表格外右侧顶部竖排展示三个纯图标按钮（放大 / 下载 / 删除），
 * 文字只出现在 title 提示里，避免工具栏变宽遮挡内容；配色沿用文本绘图工具栏
 * （tooltip 系列变量 + hover 底色）：
 * - 放大：在图片预览层中全屏查看表格快照
 * - 下载：弹出格式菜单，导出为 PNG 或 SVG
 * - 删除：删除整张表格（只读状态下隐藏）
 *
 * 表格节点没有 NodeView（由 schema toDOM 渲染，见 schema-extend.ts），因此全局只维护
 * 一个工具栏实例，挂在编辑器根节点上，随 hover 的表格重新定位；外侧可见空间由
 * .milkdown-editor-root 的右侧缓冲区提供。
 *
 * 按钮统一用 mousedown + preventDefault + stopPropagation，避免抢走编辑器焦点。
 *
 * @changelog
 * | 版本   | 变更说明                                 | 关联                     |
 * | v1.0.0 | 初始实现：放大 / 下载（PNG、SVG）/ 删除 | FEAT: 表格放大/导出/删除 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { $prose } from '@milkdown/kit/utils';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';

import type { DiagramExportFormat } from '@/utils/diagram-export';

import { showContextMenu } from '../context-menu/renderer';
import { resolveTableElement } from './dom-factory';
import { exportTable } from './export';
import { getPositionContainer } from './positioning';
import { openTablePreview } from './preview';
import { TABLE_WRAP_CLASS } from './schema-extend';
import { BLOCK_TOOLBAR_CLASS, BLOCK_TOOLBAR_HIDE_DELAY, blockToolbarIcons } from './types';

/** 工具栏与表格右边缘的间距（px），需与 table-toolbar.css 中的桥接宽度一致 */
const TOOLBAR_GAP = 8;

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------

/** 工具栏回调 */
interface BlockToolbarCallbacks {
  onPreview: () => void;
  /** 参数为按钮自身，用于定位格式菜单 */
  onExport: (anchor: HTMLElement) => void;
  onDelete: () => void;
}

/** 创建一枚纯图标按钮，说明文字只放进 title 提示 */
function createButton(
  modifier: string,
  icon: string,
  title: string,
  onPress: (button: HTMLButtonElement) => void,
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `${BLOCK_TOOLBAR_CLASS}-btn ${BLOCK_TOOLBAR_CLASS}-btn--${modifier}`;
  button.title = title;
  button.setAttribute('aria-label', title);
  button.innerHTML = `<span class="${BLOCK_TOOLBAR_CLASS}-icon">${icon}</span>`;
  button.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onPress(button);
  });
  return button;
}

/** 创建竖排工具栏 DOM（纯图标，文字走 title 提示） */
function createBlockToolbar(callbacks: BlockToolbarCallbacks): HTMLElement {
  const toolbar = document.createElement('div');
  toolbar.className = BLOCK_TOOLBAR_CLASS;
  toolbar.append(
    createButton('zoom', blockToolbarIcons.zoom, '放大查看', () => callbacks.onPreview()),
    createButton('export', blockToolbarIcons.download, '下载为图片', (button) =>
      callbacks.onExport(button),
    ),
    createButton('delete', blockToolbarIcons.delete, '删除表格', () => callbacks.onDelete()),
  );
  return toolbar;
}

// ---------------------------------------------------------------------------
// Controller
// ---------------------------------------------------------------------------

/** 判断事件的关联目标是否落在指定元素内 */
function isInside(target: EventTarget | null, container: Element | null): boolean {
  return !!container && target instanceof Node && container.contains(target);
}

/**
 * 负责工具栏的显隐、定位与按钮动作
 */
class TableBlockToolbarController {
  private readonly toolbar: HTMLElement;
  private readonly deleteButton: HTMLElement | null;
  /** 当前 hover 的表格滚动容器 */
  private activeWrap: HTMLElement | null = null;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  /** 格式菜单打开期间保持工具栏可见 */
  private menuOpen = false;

  constructor(private readonly view: EditorView) {
    this.toolbar = createBlockToolbar({
      onPreview: () => this.preview(),
      onExport: (anchor) => this.showExportMenu(anchor),
      onDelete: () => this.deleteTable(),
    });
    this.deleteButton = this.toolbar.querySelector(`.${BLOCK_TOOLBAR_CLASS}-btn--delete`);

    this.toolbar.addEventListener('pointerenter', this.clearHideTimer);
    this.toolbar.addEventListener('pointerleave', this.handleToolbarLeave);
    view.dom.addEventListener('pointerover', this.handlePointerOver);
    view.dom.addEventListener('pointerleave', this.handleEditorLeave);
    // 捕获阶段监听：编辑区纵向滚动与表格容器横向滚动都需要重算位置
    document.addEventListener('scroll', this.reposition, true);
    window.addEventListener('resize', this.reposition);
  }

  /** 文档或视图更新后校正状态：表格被删除 / 重建时收起，否则重新定位 */
  update(): void {
    if (this.activeWrap && !this.view.dom.contains(this.activeWrap)) {
      this.hide();
      return;
    }
    this.reposition();
  }

  destroy(): void {
    this.clearHideTimer();
    this.toolbar.removeEventListener('pointerenter', this.clearHideTimer);
    this.toolbar.removeEventListener('pointerleave', this.handleToolbarLeave);
    this.view.dom.removeEventListener('pointerover', this.handlePointerOver);
    this.view.dom.removeEventListener('pointerleave', this.handleEditorLeave);
    document.removeEventListener('scroll', this.reposition, true);
    window.removeEventListener('resize', this.reposition);
    this.toolbar.remove();
    this.activeWrap = null;
  }

  // -------------------------------------------------------------------------
  // 显隐
  // -------------------------------------------------------------------------

  private handlePointerOver = (event: PointerEvent): void => {
    const target = event.target instanceof Element ? event.target : null;
    const wrap = target?.closest(`.${TABLE_WRAP_CLASS}`);
    if (wrap instanceof HTMLElement && this.view.dom.contains(wrap)) {
      this.show(wrap);
    } else {
      this.scheduleHide();
    }
  };

  private handleEditorLeave = (event: PointerEvent): void => {
    if (isInside(event.relatedTarget, this.toolbar)) return;
    this.scheduleHide();
  };

  private handleToolbarLeave = (event: PointerEvent): void => {
    if (isInside(event.relatedTarget, this.activeWrap)) return;
    this.scheduleHide();
  };

  private show(wrap: HTMLElement): void {
    this.clearHideTimer();
    if (!this.mount()) return;
    this.activeWrap = wrap;
    if (this.deleteButton) this.deleteButton.hidden = !this.view.editable;
    this.reposition();
    this.toolbar.classList.add('is-visible');
  }

  private hide(): void {
    this.clearHideTimer();
    this.activeWrap = null;
    this.toolbar.classList.remove('is-visible');
  }

  private scheduleHide(): void {
    if (this.menuOpen || !this.activeWrap || this.hideTimer) return;
    this.hideTimer = setTimeout(() => this.hide(), BLOCK_TOOLBAR_HIDE_DELAY);
  }

  private clearHideTimer = (): void => {
    if (!this.hideTimer) return;
    clearTimeout(this.hideTimer);
    this.hideTimer = null;
  };

  // -------------------------------------------------------------------------
  // 定位
  // -------------------------------------------------------------------------

  /** 挂到编辑器根节点；根节点尚未就绪时返回 false */
  private mount(): boolean {
    const container = getPositionContainer(this.view);
    if (!container) return false;
    if (getComputedStyle(container).position === 'static') {
      container.style.position = 'relative';
    }
    if (this.toolbar.parentElement !== container) container.appendChild(this.toolbar);
    return true;
  }

  /** 贴在表格滚动容器外右侧，顶部对齐 */
  private reposition = (): void => {
    const wrap = this.activeWrap;
    const container = this.toolbar.parentElement;
    if (!wrap || !container) return;

    const wrapRect = wrap.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const left = wrapRect.right - containerRect.left + container.scrollLeft + TOOLBAR_GAP;
    const top = wrapRect.top - containerRect.top + container.scrollTop;
    this.toolbar.style.left = `${left}px`;
    this.toolbar.style.top = `${top}px`;
  };

  // -------------------------------------------------------------------------
  // 动作
  // -------------------------------------------------------------------------

  private getActiveTable(): HTMLTableElement | null {
    return resolveTableElement(this.activeWrap);
  }

  private preview(): void {
    const table = this.getActiveTable();
    if (table) openTablePreview(table);
  }

  private showExportMenu(anchor: HTMLElement): void {
    const table = this.getActiveTable();
    if (!table) return;

    const exportAs = (format: DiagramExportFormat) => void exportTable(table, format);
    const rect = anchor.getBoundingClientRect();
    this.menuOpen = true;
    showContextMenu(
      [
        { label: '导出为 PNG', icon: blockToolbarIcons.png, action: () => exportAs('png') },
        { label: '导出为 SVG', icon: blockToolbarIcons.svg, action: () => exportAs('svg') },
      ],
      rect.right + 4,
      rect.top,
      {
        ignoreOutsideClick: [anchor],
        onClose: () => {
          this.menuOpen = false;
          // 菜单关闭时指针已不在表格与工具栏上，则按常规延迟收起
          const hovered = this.toolbar.matches(':hover') || this.activeWrap?.matches(':hover');
          if (!hovered) this.scheduleHide();
        },
      },
    );
  }

  private deleteTable(): void {
    const wrap = this.activeWrap;
    if (!wrap || !this.view.editable) return;

    const range = findTableRange(this.view, wrap);
    if (!range) return;

    this.hide();
    this.view.dispatch(this.view.state.tr.delete(range.from, range.to).scrollIntoView());
    this.view.focus();
  }
}

/** 根据表格 DOM 找到对应 table 节点在文档中的范围 */
function findTableRange(view: EditorView, wrap: HTMLElement): { from: number; to: number } | null {
  let range: { from: number; to: number } | null = null;
  view.state.doc.descendants((node, pos) => {
    if (range) return false;
    if (node.type.name !== 'table') return true;
    const dom = view.nodeDOM(pos);
    if (dom instanceof HTMLElement && (dom === wrap || dom.contains(wrap) || wrap.contains(dom))) {
      range = { from: pos, to: pos + node.nodeSize };
    }
    // 表格内部不会再嵌套表格，无需继续深入
    return false;
  });
  return range;
}

// ---------------------------------------------------------------------------
// Plugin
// ---------------------------------------------------------------------------

const BLOCK_TOOLBAR_KEY = new PluginKey('TABLE_BLOCK_TOOLBAR');

/** 表格块级悬浮工具栏插件 */
export const tableBlockToolbarPlugin = $prose(
  () =>
    new Plugin({
      key: BLOCK_TOOLBAR_KEY,
      view(view) {
        const controller = new TableBlockToolbarController(view);
        return {
          update: () => controller.update(),
          destroy: () => controller.destroy(),
        };
      },
    }),
);
