import { useCallback, useMemo, useRef, useState } from 'react';
import { useEditorStore } from '@/stores/editor-store';
import { useFileStore } from '@/stores/file-store';
import { scrollToHeadingByIndex, scrollToHeadingInSource } from '@/editor/plugins/outline-sync';
import { parseOutline } from '@/utils/toc';
import type { OutlineItem } from '@/types';
import { cn } from '@/utils/cn';
import '@/styles/editor/floating-outline.css';

/**
 * 跳转到指定标题位置（自动根据编辑模式选择 WYSIWYG 或源码模式跳转方式）
 */
function scrollToHeading(item: OutlineItem): void {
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
 * 递归扁平化大纲树，用于生成收起状态的章节指示条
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

/** 收起状态下的章节指示条 */
function CollapsedIndicator({
  items,
  activeHeadingId,
  onMouseEnter,
}: {
  items: OutlineItem[];
  activeHeadingId: string | null;
  onMouseEnter: () => void;
}) {
  return (
    <div className="lanismd-fo-indicator" aria-hidden="true" onMouseEnter={onMouseEnter}>
      {items.map((item) => (
        <span
          key={item.id}
          className={cn(
            'lanismd-fo-indicator-item',
            `level-${Math.min(item.level, 6)}`,
            activeHeadingId === item.id && 'active',
          )}
        />
      ))}
    </div>
  );
}

/** 展开状态下的大纲树 */
function OutlineTree({
  items,
  activeHeadingId,
  onJump,
}: {
  items: OutlineItem[];
  activeHeadingId: string | null;
  onJump: (item: OutlineItem) => void;
}) {
  if (!items.length) return null;

  return (
    <div className="lanismd-fo-tree">
      {items.map((item) => (
        <div key={item.id} className="lanismd-fo-tree-node">
          <button
            type="button"
            className={cn(
              'lanismd-fo-item',
              `level-${Math.min(item.level, 6)}`,
              activeHeadingId === item.id && 'active',
            )}
            title={item.text}
            onClick={() => onJump(item)}
          >
            {item.text}
          </button>
          {item.children.length > 0 && (
            <OutlineTree
              items={item.children}
              activeHeadingId={activeHeadingId}
              onJump={onJump}
            />
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * 悬浮大纲：内容右侧展示，默认收起为章节指示条，hover 时展开为悬浮卡片，失去焦点自动隐藏。
 *
 * - 收起态：一条贴合内容右缘的细长指示条，每个标题对应一段短线，
 *   层级越高缩进越深，当前激活标题以主题强调色高亮。
 * - 展开态：悬浮卡片覆盖在内容上方（不挤压正文布局），显示多级大纲树，
 *   激活项高亮，点击条目平滑滚动到对应标题后自动收起。
 */
export function FloatingOutline() {
  const editorMode = useEditorStore((s) => s.mode);
  const storeOutline = useEditorStore((s) => s.outline);
  const activeHeadingId = useEditorStore((s) => s.activeHeadingId);
  const currentFile = useFileStore((s) => s.currentFile);

  const [expanded, setExpanded] = useState(false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // WYSIWYG 模式下使用 ProseMirror 插件驱动的大纲数据，
  // 源码模式下回退到从 markdown 文本解析
  const outline = useMemo(() => {
    if (editorMode === 'wysiwyg' && storeOutline.length > 0) {
      return storeOutline;
    }
    if (!currentFile?.content) return [];
    return parseOutline(currentFile.content);
  }, [editorMode, storeOutline, currentFile?.content]);

  // 收起态指示条使用扁平化列表，保证层级缩进正确
  const flatItems = useMemo(() => flattenOutline(outline), [outline]);

  /** 清除待执行的隐藏定时器 */
  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  /** 鼠标进入指示条或展开面板：展开，取消可能挂起的隐藏 */
  const handleEnter = useCallback(() => {
    clearHideTimer();
    setExpanded(true);
  }, [clearHideTimer]);

  /** 鼠标离开：延迟隐藏，容忍短暂移出再移回 */
  const handleLeave = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = setTimeout(() => {
      setExpanded(false);
    }, 200);
  }, [clearHideTimer]);

  /** 点击条目：跳转并收起 */
  const handleJump = useCallback((item: OutlineItem) => {
    scrollToHeading(item);
    setExpanded(false);
  }, []);

  // 无大纲内容时不渲染
  if (outline.length === 0) return null;

  return (
    <div
      className={cn('lanismd-floating-outline', expanded && 'expanded')}
      onMouseLeave={handleLeave}
    >
      {expanded ? (
        <div className="lanismd-fo-panel" onMouseEnter={handleEnter}>
          <div className="lanismd-fo-panel-header">大纲</div>
          <div className="lanismd-fo-panel-body">
            <OutlineTree
              items={outline}
              activeHeadingId={activeHeadingId}
              onJump={handleJump}
            />
          </div>
        </div>
      ) : (
        <CollapsedIndicator
          items={flatItems}
          activeHeadingId={activeHeadingId}
          onMouseEnter={handleEnter}
        />
      )}
    </div>
  );
}
