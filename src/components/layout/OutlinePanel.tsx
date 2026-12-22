import { useEffect, useMemo, useRef } from 'react';
import { useFileStore } from '@/stores/file-store';
import { useEditorStore } from '@/stores/editor-store';
import { parseOutline } from '@/utils/toc';
import { scrollToHeadingByIndex, scrollToHeadingInSource } from '@/editor/plugins/outline-sync';
import { cn } from '@/utils/cn';
import type { OutlineItem } from '@/types';

/**
 * 跳转到指定标题位置（自动根据编辑模式选择 WYSIWYG 或源码模式跳转方式）
 */
function handleScrollToHeading(item: OutlineItem) {
  const mode = useEditorStore.getState().mode;

  if (mode === 'source') {
    scrollToHeadingInSource(item.index);
  } else {
    scrollToHeadingByIndex(item.index);
  }

  // 手动设置激活标题
  useEditorStore.getState().setActiveHeadingId(item.id);
}

/**
 * 递归扁平化大纲树，用于滚动到激活项
 */
function flattenOutline(items: OutlineItem[]): OutlineItem[] {
  const result: OutlineItem[] = [];
  for (const item of items) {
    result.push(item);
    if (item.children.length > 0) {
      result.push(...flattenOutline(item.children));
    }
  }
  return result;
}

function OutlineTree({
  items,
  depth = 0,
  activeHeadingId,
}: {
  items: OutlineItem[];
  depth?: number;
  activeHeadingId: string | null;
}) {
  if (!items.length) return null;

  return (
    <div className={cn('outline-tree', depth > 0 && 'outline-tree-level')}>
      {items.map((item) => (
        <div key={item.id}>
          <button
            className={cn(
              'outline-item',
              `level-${Math.min(item.level, 6)}`,
              activeHeadingId === item.id && 'active',
            )}
            title={item.text}
            data-heading-id={item.id}
            onClick={() => handleScrollToHeading(item)}
          >
            <span className="outline-item-marker" />
            {item.text}
          </button>
          {item.children.length > 0 && (
            <OutlineTree
              items={item.children}
              depth={depth + 1}
              activeHeadingId={activeHeadingId}
            />
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * 大纲面板：展示当前文档的标题大纲树，并随编辑器滚动同步高亮激活标题。
 * 由文件树视图（viewMode === 'outline'）渲染，复用 Sidebar 原有的大纲逻辑。
 */
export function OutlinePanel() {
  const currentFile = useFileStore((s) => s.currentFile);
  const editorMode = useEditorStore((s) => s.mode);
  const storeOutline = useEditorStore((s) => s.outline);
  const activeHeadingId = useEditorStore((s) => s.activeHeadingId);

  // WYSIWYG 模式下使用 ProseMirror 插件驱动的大纲数据，
  // 源码模式下回退到从 markdown 文本解析
  const outline = useMemo(() => {
    if (editorMode === 'wysiwyg' && storeOutline.length > 0) {
      return storeOutline;
    }
    if (!currentFile?.content) return [];
    return parseOutline(currentFile.content);
  }, [editorMode, storeOutline, currentFile?.content]);

  // 源码模式下的滚动同步：通过 CodeMirror EditorView API 监听滚动，精确定位当前标题
  useEffect(() => {
    if (editorMode !== 'source') return;
    if (!currentFile?.content) return;

    const syncSourceOutlineActive = (scrollContainer: HTMLElement) => {
      const view = useEditorStore.getState().sourceView;
      if (!view) return;

      // 从当前大纲数据获取扁平列表
      const flatItems = flattenOutline(outline);
      if (flatItems.length === 0) return;

      // 当滚动容器在顶部时，直接激活第一个标题
      if (scrollContainer.scrollTop <= 5) {
        useEditorStore.getState().setActiveHeadingId(flatItems[0].id);
        return;
      }

      // 预计算每个标题在 markdown 中的行号（1-based）
      const lines = currentFile.content.split('\n');
      let headingIdx = 0;
      const headingLineNumbers: { outlineId: string; lineNumber: number }[] = [];

      for (let i = 0; i < lines.length && headingIdx < flatItems.length; i++) {
        if (/^#{1,6}\s+.+$/.test(lines[i])) {
          headingLineNumbers.push({
            outlineId: flatItems[headingIdx].id,
            lineNumber: i + 1,
          });
          headingIdx++;
        }
      }

      // 使用滚动容器的 boundingRect 作为参考系
      const containerRect = scrollContainer.getBoundingClientRect();
      const bufferPx = 20;
      let activeId: string | null = null;

      for (const { outlineId, lineNumber } of headingLineNumbers) {
        try {
          const line = view.state.doc.line(lineNumber);
          const coords = view.coordsAtPos(line.from);
          if (!coords) continue;

          const relativeTop = coords.top - containerRect.top;
          if (relativeTop <= bufferPx) {
            activeId = outlineId;
          } else {
            break;
          }
        } catch {
          continue;
        }
      }

      useEditorStore.getState().setActiveHeadingId(activeId);
    };

    // 查找真正的滚动容器（向上查找 overflow: auto/scroll 的祖先）
    let scrollContainer: HTMLElement | null = null;
    let scrollHandler: (() => void) | null = null;

    // 延迟绑定（等 DOM 和 EditorView 稳定）
    const timer = setTimeout(() => {
      const view = useEditorStore.getState().sourceView;
      if (!view) return;

      // 从 EditorView DOM 向上查找实际的滚动容器
      let el: HTMLElement | null = view.dom.parentElement;
      while (el) {
        const { overflow, overflowY } = getComputedStyle(el);
        if (
          overflow === 'auto' ||
          overflow === 'scroll' ||
          overflowY === 'auto' ||
          overflowY === 'scroll'
        ) {
          scrollContainer = el;
          break;
        }
        el = el.parentElement;
      }

      if (scrollContainer) {
        scrollHandler = () => syncSourceOutlineActive(scrollContainer!);
        scrollContainer.addEventListener('scroll', scrollHandler, { passive: true });
        // 初始同步一次
        syncSourceOutlineActive(scrollContainer);
      }
    }, 150);

    return () => {
      clearTimeout(timer);
      if (scrollContainer && scrollHandler) {
        scrollContainer.removeEventListener('scroll', scrollHandler);
      }
    };
  }, [editorMode, outline, currentFile?.content]);

  // 当 activeHeadingId 变化时，自动滚动大纲面板使激活项可见
  const outlinePanelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!activeHeadingId) return;
    const panel = outlinePanelRef.current;
    if (!panel) return;

    const activeEl = panel.querySelector<HTMLElement>(
      `[data-heading-id="${activeHeadingId}"]`,
    );
    if (!activeEl) return;

    // 定位真正的滚动容器（.file-tree-content）
    const scrollContainer = panel.parentElement;
    if (!scrollContainer) return;

    const containerRect = scrollContainer.getBoundingClientRect();
    const elRect = activeEl.getBoundingClientRect();

    // 激活项超出滚动容器可视区域时，平滑滚动使其回到视野内
    let targetTop: number | null = null;
    if (elRect.top < containerRect.top) {
      targetTop = scrollContainer.scrollTop + elRect.top - containerRect.top - 8;
    } else if (elRect.bottom > containerRect.bottom) {
      targetTop = scrollContainer.scrollTop + elRect.bottom - containerRect.bottom + 8;
    }

    if (targetTop !== null) {
      scrollContainer.scrollTo({ top: targetTop, behavior: 'smooth' });
    }
  }, [activeHeadingId]);

  return (
    <div className="outline-panel" ref={outlinePanelRef}>
      {outline.length > 0 ? (
        <OutlineTree items={outline} activeHeadingId={activeHeadingId} />
      ) : (
        <p className="outline-panel-empty">
          {currentFile ? '未找到标题' : '打开文件以查看大纲'}
        </p>
      )}
    </div>
  );
}
