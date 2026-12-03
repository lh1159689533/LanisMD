import { useRef, useEffect, useCallback } from 'react';
import { editorViewCtx } from '@milkdown/kit/core';
import { TextSelection } from '@milkdown/kit/prose/state';
import { useEditor } from '../hooks/use-editor';
import { useSettingsStore } from '@/stores/settings-store';
import { useEditorStore } from '@/stores/editor-store';
import { useUIStore } from '@/stores/ui-store';
import { useSearchStore } from '@/stores/search-store';
import { SearchReplace } from '@/components/editor/SearchReplace';
import { SourceEditor } from './SourceEditor';
import { searchHighlightPluginKey } from '../plugins/search-highlight';
import '@/styles/editor/index.css';

/** 骨架条类型：标题 / 小标题 / 正文行 / 列表行 */
type SkeletonBarKind = 'title' | 'heading' | 'line' | 'list';

/**
 * 大文档切换时的骨架屏布局（模拟“标题 + 段落 + 小标题 + 列表”的常见文档结构）
 * 静态常量，避免每次渲染重新创建
 */
const SKELETON_BARS: ReadonlyArray<{ kind: SkeletonBarKind; width: string }> = [
  { kind: 'title', width: '42%' },
  { kind: 'line', width: '100%' },
  { kind: 'line', width: '96%' },
  { kind: 'line', width: '88%' },
  { kind: 'line', width: '64%' },
  { kind: 'heading', width: '28%' },
  { kind: 'line', width: '100%' },
  { kind: 'line', width: '92%' },
  { kind: 'list', width: '46%' },
  { kind: 'list', width: '52%' },
  { kind: 'list', width: '38%' },
  { kind: 'heading', width: '34%' },
  { kind: 'line', width: '100%' },
  { kind: 'line', width: '95%' },
  { kind: 'line', width: '72%' },
];

/**
 * 编辑器骨架屏：常驻 DOM 但默认隐藏，
 * 仅当前一个兄弟节点（编辑器根）带有 data-switching 时由 CSS 显示（见 loading.css）。
 * 这样切换状态无需经过 React 渲染，可在同一帧内立即生效。
 */
function EditorSkeleton() {
  return (
    <div className="lanismd-editor-skeleton" aria-hidden="true">
      {SKELETON_BARS.map((bar, index) => (
        <div
          key={index}
          className={`lanismd-editor-skeleton__bar lanismd-editor-skeleton__bar--${bar.kind}`}
          style={{ width: bar.width }}
        />
      ))}
    </div>
  );
}

/**
 * 获取 Milkdown 编辑器内部的 ProseMirror EditorView
 */
function getMilkdownView(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  editorRef: React.RefObject<any>,
): import('@milkdown/kit/prose/view').EditorView | null {
  const editor = editorRef.current;
  if (!editor) return null;

  let view: import('@milkdown/kit/prose/view').EditorView | null = null;
  try {
    editor.action((ctx: import('@milkdown/kit/ctx').Ctx) => {
      view = ctx.get(editorViewCtx);
    });
  } catch {
    // 编辑器可能还没初始化完成
  }
  return view;
}

/**
 * 向上查找真正的滚动容器（overflow: auto/scroll）
 *
 * 注意：CSS 规范中，当 overflow-x/overflow-y 其中一个设为非 visible 值时，
 * 另一个会自动从 visible 变为 auto。因此仅检查 computed overflow 不够，
 * 还需验证元素确实拥有可滚动的内容区域（scrollHeight > clientHeight）。
 */
function findScrollContainer(el: HTMLElement | null): HTMLElement | null {
  while (el) {
    const { overflow, overflowY } = getComputedStyle(el);
    const hasOverflowStyle =
      overflow === 'auto' ||
      overflow === 'scroll' ||
      overflowY === 'auto' ||
      overflowY === 'scroll';

    // 除了 overflow 属性匹配外，还要确认元素确实有可滚动区域
    if (hasOverflowStyle && el.scrollHeight > el.clientHeight) {
      return el;
    }
    el = el.parentElement;
  }
  return null;
}

export function EditorCore() {
  const { rootRef, editorRef } = useEditor();
  const containerRef = useRef<HTMLDivElement>(null);

  // 获取当前编辑模式
  const mode = useEditorStore((s) => s.mode);
  const searchIsOpen = useSearchStore((s) => s.isOpen);
  const highlightOnly = useSearchStore((s) => s.highlightOnly);
  // 沉浸式阅读状态：用于在 DOM 上添加 data-immersive 属性，CSS 据此隐藏块级工具栏
  const immersiveReading = useUIStore((s) => s.immersiveReading);

  // 在 body 上同步沉浸式阅读标记，使 floating-ui 等飘出编辑器树的浮层也能被 CSS 命中
  useEffect(() => {
    if (immersiveReading) {
      document.body.setAttribute('data-immersive', 'true');
    } else {
      document.body.removeAttribute('data-immersive');
    }
    return () => {
      document.body.removeAttribute('data-immersive');
    };
  }, [immersiveReading]);

  // 监听代码块设置变化
  const showLineNumbers = useSettingsStore(
    (s) => s.config.editor.codeBlock?.showLineNumbers !== false,
  );
  // 代码块外观样式：classic=经典工具栏，minimal=极简悬浮操作条
  const codeBlockStyle = useSettingsStore((s) => s.config.editor.codeBlock?.style ?? 'classic');

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const resizeObserver = new ResizeObserver(() => {
      // Handle container resize if needed
    });

    resizeObserver.observe(el);
    return () => resizeObserver.disconnect();
  }, []);

  // -------------------------------------------------------------------
  // 搜索相关：监听 store 变化触发 ProseMirror 插件更新
  // -------------------------------------------------------------------

  const searchText = useSearchStore((s) => s.searchText);
  const caseSensitive = useSearchStore((s) => s.caseSensitive);
  const wholeWord = useSearchStore((s) => s.wholeWord);
  const useRegex = useSearchStore((s) => s.useRegex);
  const currentIndex = useSearchStore((s) => s.currentIndex);

  // 当搜索参数变化时，触发 ProseMirror 重新计算装饰
  useEffect(() => {
    if (mode === 'source') return;
    const view = getMilkdownView(editorRef);
    if (!view) return;

    // 通过空事务触发插件的 apply 方法重新读取 store 状态
    const tr = view.state.tr.setMeta(searchHighlightPluginKey, { trigger: true });
    view.dispatch(tr);
  }, [searchText, caseSensitive, wholeWord, useRegex, currentIndex, mode, editorRef]);

  // 搜索面板关闭且非仅高亮模式时清除高亮
  useEffect(() => {
    if (!searchIsOpen && !highlightOnly && mode !== 'source') {
      const view = getMilkdownView(editorRef);
      if (!view) return;
      const tr = view.state.tr.setMeta(searchHighlightPluginKey, { trigger: true });
      view.dispatch(tr);
    }
  }, [searchIsOpen, highlightOnly, mode, editorRef]);

  // -------------------------------------------------------------------
  // 搜索回调：滚动到匹配位置
  // -------------------------------------------------------------------

  const handleScrollToMatch = useCallback(
    (from: number, to: number) => {
      if (mode === 'source') {
        // 源码模式：CodeMirror 跳转
        const sourceView = useEditorStore.getState().sourceView;
        if (!sourceView) return;
        sourceView.dispatch({
          selection: { anchor: from, head: to },
          scrollIntoView: true,
        });
        // 源码模式下也需要滚动外层容器
        requestAnimationFrame(() => {
          const cmDom = sourceView.dom;
          const scrollContainer = findScrollContainer(cmDom.parentElement);
          if (!scrollContainer) return;
          const coords = sourceView.coordsAtPos(from);
          if (!coords) return;
          const containerRect = scrollContainer.getBoundingClientRect();
          const offset = coords.top - containerRect.top;
          // 如果匹配项不在可视区域内，滚动到居中位置
          if (offset < 0 || offset > containerRect.height - 40) {
            scrollContainer.scrollBy({
              top: offset - containerRect.height / 3,
              behavior: 'smooth',
            });
          }
        });
        return;
      }

      // WYSIWYG 模式：ProseMirror 跳转
      const view = getMilkdownView(editorRef);
      if (!view) return;

      try {
        // 设置选区到匹配位置
        const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to));
        view.dispatch(tr);

        // 手动滚动外层 .editor-content 容器到匹配位置
        requestAnimationFrame(() => {
          const scrollContainer = findScrollContainer(view.dom.parentElement);
          if (!scrollContainer) return;
          const coords = view.coordsAtPos(from);
          if (!coords) return;
          const containerRect = scrollContainer.getBoundingClientRect();
          const offset = coords.top - containerRect.top;
          // 如果匹配项不在可视区域内，滚动让其居中偏上
          if (offset < 60 || offset > containerRect.height - 60) {
            scrollContainer.scrollBy({
              top: offset - containerRect.height / 3,
              behavior: 'smooth',
            });
          }
        });
      } catch (e) {
        console.warn('Failed to scroll to search match:', e);
      }
    },
    [mode, editorRef],
  );

  // -------------------------------------------------------------------
  // 替换回调
  // -------------------------------------------------------------------

  const handleReplace = useCallback(
    (from: number, to: number, replaceText: string) => {
      if (mode === 'source') {
        const sourceView = useEditorStore.getState().sourceView;
        if (!sourceView) return;
        sourceView.dispatch({
          changes: { from, to, insert: replaceText },
        });
        return;
      }

      const view = getMilkdownView(editorRef);
      if (!view) return;

      try {
        let tr;
        if (replaceText) {
          tr = view.state.tr.insertText(replaceText, from, to);
        } else {
          tr = view.state.tr.delete(from, to);
        }
        view.dispatch(tr);

        // 触发重新搜索
        setTimeout(() => {
          const newView = getMilkdownView(editorRef);
          if (newView) {
            const refreshTr = newView.state.tr.setMeta(searchHighlightPluginKey, { trigger: true });
            newView.dispatch(refreshTr);
          }
        }, 0);
      } catch (e) {
        console.warn('Failed to replace search match:', e);
      }
    },
    [mode, editorRef],
  );

  const handleReplaceAll = useCallback(
    (replaceText: string) => {
      if (mode === 'source') {
        const sourceView = useEditorStore.getState().sourceView;
        if (!sourceView) return;

        const store = useSearchStore.getState();
        // 从后往前替换，避免位置偏移
        const sortedMatches = [...store.matches].sort((a, b) => b.from - a.from);
        const changes = sortedMatches.map((m) => ({
          from: m.from,
          to: m.to,
          insert: replaceText,
        }));
        sourceView.dispatch({ changes });
        return;
      }

      const view = getMilkdownView(editorRef);
      if (!view) return;

      try {
        const store = useSearchStore.getState();
        // 从后往前替换，避免位置偏移
        const sortedMatches = [...store.matches].sort((a, b) => b.from - a.from);
        let tr = view.state.tr;
        for (const match of sortedMatches) {
          if (replaceText) {
            tr = tr.replaceWith(match.from, match.to, view.state.schema.text(replaceText));
          } else {
            tr = tr.delete(match.from, match.to);
          }
        }
        view.dispatch(tr);

        // 触发重新搜索
        setTimeout(() => {
          const newView = getMilkdownView(editorRef);
          if (newView) {
            const refreshTr = newView.state.tr.setMeta(searchHighlightPluginKey, { trigger: true });
            newView.dispatch(refreshTr);
          }
        }, 0);
      } catch (e) {
        console.warn('Failed to replace all search matches:', e);
      }
    },
    [mode, editorRef],
  );

  // 搜索面板（将在 .editor-content 的相对定位下渲染）
  const searchPanel = searchIsOpen ? (
    <SearchReplace
      onScrollToMatch={handleScrollToMatch}
      onReplace={handleReplace}
      onReplaceAll={handleReplaceAll}
    />
  ) : null;

  // 源码模式：显示 CodeMirror 编辑器
  if (mode === 'source') {
    return (
      <>
        {searchPanel}
        <div
          ref={containerRef}
          className="editor-wrapper relative mx-auto py-6 pl-8 pr-8 outline-none"
          style={{ maxWidth: 'var(--lanismd-editor-max-width)', minHeight: '100%' }}
        >
          <SourceEditor />
        </div>
      </>
    );
  }

  // WYSIWYG 模式：显示 Milkdown 编辑器
  return (
    <>
      {searchPanel}
      <div
        ref={containerRef}
        className="editor-wrapper relative mx-auto py-6 pl-8 pr-8 outline-none"
        style={{
          maxWidth: 'var(--lanismd-editor-max-width)',
          minHeight: '100%',
        }}
      >
        <div
          ref={rootRef}
          className="milkdown-editor-root"
          data-show-line-numbers={showLineNumbers}
          data-code-block-style={codeBlockStyle}
          data-immersive={immersiveReading || undefined}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
        />
        <EditorSkeleton />
      </div>
    </>
  );
}
