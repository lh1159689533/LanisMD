/**
 * @changelog
 * | 版本   | 变更说明                           | 关联                                      |
 * | v1.0.0 | 初始实现：批注卡片、新建、切换与归档 | REQ: 20261221-批注功能 TECH: 用户交互稿 §1-6 |
 * | v1.1.0 | 卡片 hover 联动正文目标与数量徽标 | REQ: 20261221-批注功能优化 TECH: 用户交互稿 §3 |
 * | v1.2.0 | 导航边界禁用并展示批注目标文本 | REQ: 20261221-批注功能优化 TECH: 批注面板交互 |
 * | v1.3.0 | 点击面板外部清除激活批注焦点 | REQ: 20261221-批注功能 TECH: 批注面板交互 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RiArchiveLine,
  RiArrowDownLine,
  RiArrowUpLine,
  RiChat1Line,
  RiCloseLine,
} from 'react-icons/ri';
import { ResizeHandle } from '@/components/common/ResizeHandle';
import { useResizable } from '@/hooks/useResizable';
import { scrollCommentIntoView } from '@/editor/plugins/comment';
import {
  getCurrentCommentFileKey,
  getVisibleFileComments,
  useCommentStore,
} from '@/stores/comment-store';
import { useUIStore } from '@/stores/ui-store';
import { cn } from '@/utils/cn';
import '@/styles/layout/comment-panel.css';

/** 批注面板最小宽度，低于此值拖拽收起面板 */
const MIN_WIDTH = 260;
/** 批注面板宽度占窗口的最大比例 */
const MAX_WIDTH_RATIO = 0.6;

function formatCommentTime(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function CommentPanel() {
  const panelRef = useRef<HTMLDivElement>(null);
  const [draftContent, setDraftContent] = useState('');
  const fileKey = getCurrentCommentFileKey();
  const previousFileKeyRef = useRef(fileKey);

  const comments = useCommentStore((state) => state.comments);
  const draft = useCommentStore((state) => state.draft);
  const activeId = useCommentStore((state) => state.activeId);
  const setHoveredComment = useCommentStore((state) => state.setHoveredComment);
  const cancelDraft = useCommentStore((state) => state.cancelDraft);
  const saveDraft = useCommentStore((state) => state.saveDraft);
  const openComment = useCommentStore((state) => state.openComment);
  const clearActive = useCommentStore((state) => state.clearActive);
  const closePanel = useCommentStore((state) => state.closePanel);
  const archiveComment = useCommentStore((state) => state.archiveComment);
  const navigateComment = useCommentStore((state) => state.navigateComment);

  const width = useUIStore((state) => state.commentPanelWidth);
  const setWidth = useUIStore((state) => state.setCommentPanelWidth);

  const visibleComments = useMemo(
    () => getVisibleFileComments(comments, fileKey),
    [comments, fileKey],
  );
  const activeIndex = visibleComments.findIndex((comment) => comment.id === activeId);

  const { isDragging, resizerRef, handleMouseDown, handleResizerMouseMove } = useResizable({
    width,
    minWidth: MIN_WIDTH,
    maxWidth: useCallback(() => document.body.clientWidth * MAX_WIDTH_RATIO, []),
    calcWidth: useCallback((clientX: number) => {
      const container = panelRef.current?.closest('.editor-container');
      const rect = container?.getBoundingClientRect();
      return rect ? rect.right - clientX : 0;
    }, []),
    onWidthChange: useCallback((w: number) => {
      if (panelRef.current) panelRef.current.style.width = `${w}px`;
    }, []),
    onCollapse: closePanel,
    onCommit: useCallback(
      (w: number) => {
        if (panelRef.current) panelRef.current.style.width = `${w}px`;
        setWidth(w);
      },
      [setWidth],
    ),
  });

  // 文件切换时不把上一文件的卡片和激活高亮带入新文件
  useEffect(() => {
    if (previousFileKeyRef.current === fileKey) return;
    previousFileKeyRef.current = fileKey;
    closePanel();
  }, [fileKey, closePanel]);

  // 点击批注面板之外的区域时清除当前激活的批注（焦点），保留面板本身
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (!panelRef.current) return;
      if (event.target instanceof Node && panelRef.current.contains(event.target)) return;
      clearActive();
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [clearActive]);

  // 点击卡片或切换上下条时，同步定位正文与当前卡片
  useEffect(() => {
    if (!activeId) return;
    scrollCommentIntoView(activeId);
    panelRef.current
      ?.querySelector(`[data-comment-card-id="${activeId}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activeId]);

  const handleSaveDraft = () => {
    if (!draftContent.trim()) return;
    saveDraft(draftContent);
    setDraftContent('');
  };

  return (
    <aside
      ref={panelRef}
      className={cn('lanismd-comment-panel', isDragging && 'no-transition')}
      style={{ width: `${width}px` }}
      aria-label="批注列表"
    >
      <ResizeHandle
        elRef={resizerRef}
        isDragging={isDragging}
        onMouseDown={handleMouseDown}
        onMouseMove={handleResizerMouseMove}
      />

      <div className="lanismd-comment-panel-inner">
        <div className="lanismd-comment-panel-header">
          <div className="lanismd-comment-panel-title">
            <RiChat1Line size={15} />
            <span>批注</span>
            <span className="lanismd-comment-panel-count">{visibleComments.length}</span>
          </div>
          <button
            type="button"
            className="lanismd-comment-icon-btn"
            title="关闭批注"
            onClick={closePanel}
          >
            <RiCloseLine size={17} />
          </button>
        </div>

        <div className="lanismd-comment-panel-body">
          {draft && (
            <section className="lanismd-comment-card is-draft" aria-label="新建批注">
              <div className="lanismd-comment-card-header">
                <span className="lanismd-comment-quote" title={draft.quote}>
                  {draft.quote}
                </span>
                <span className="lanismd-comment-time">新批注</span>
              </div>
              <textarea
                autoFocus
                className="lanismd-comment-input"
                placeholder="输入批注内容"
                value={draftContent}
                onChange={(event) => setDraftContent(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    cancelDraft();
                  }
                  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                    event.preventDefault();
                    handleSaveDraft();
                  }
                }}
              />
              <div className="lanismd-comment-draft-actions">
                <button type="button" className="lanismd-comment-btn" onClick={cancelDraft}>
                  取消
                </button>
                <button
                  type="button"
                  className="lanismd-comment-btn is-primary"
                  disabled={!draftContent.trim()}
                  onClick={handleSaveDraft}
                >
                  确定
                </button>
              </div>
            </section>
          )}

          {visibleComments.map((comment) => {
            const isActive = comment.id === activeId;
            return (
              <article
                key={comment.id}
                data-comment-card-id={comment.id}
                className={cn('lanismd-comment-card', isActive && 'is-active')}
                title={comment.quote}
                onClick={() => openComment(comment.id)}
                onMouseEnter={() => setHoveredComment(comment.id)}
                onMouseLeave={() => setHoveredComment(null)}
              >
                <div className="lanismd-comment-card-header">
                  <span className="lanismd-comment-quote" title={comment.quote}>
                    {comment.quote}
                  </span>
                  <time className="lanismd-comment-time">
                    {formatCommentTime(comment.createdAt)}
                  </time>
                </div>
                <div className="lanismd-comment-content">{comment.content}</div>

                {isActive && (
                  <div className="lanismd-comment-card-actions">
                    <span className="lanismd-comment-position">
                      {activeIndex + 1} / {visibleComments.length}
                    </span>
                    <div className="lanismd-comment-card-action-buttons">
                      <button
                        type="button"
                        className="lanismd-comment-icon-btn"
                        title="上一条批注"
                        disabled={activeIndex <= 0}
                        onClick={(event) => {
                          event.stopPropagation();
                          navigateComment(-1);
                        }}
                      >
                        <RiArrowUpLine size={16} />
                      </button>
                      <button
                        type="button"
                        className="lanismd-comment-icon-btn"
                        title="下一条批注"
                        disabled={activeIndex >= visibleComments.length - 1}
                        onClick={(event) => {
                          event.stopPropagation();
                          navigateComment(1);
                        }}
                      >
                        <RiArrowDownLine size={16} />
                      </button>
                      <button
                        type="button"
                        className="lanismd-comment-icon-btn"
                        title="归档批注"
                        onClick={(event) => {
                          event.stopPropagation();
                          archiveComment(comment.id);
                        }}
                      >
                        <RiArchiveLine size={15} />
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
