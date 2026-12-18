/**
 * 版本历史主面板：左侧时间线 + 右侧所选版本与当前内容的差异及操作
 *
 * @changelog
 * | 版本   | 变更说明                                 | 关联                                      |
 * | v1.0.0 | 初始实现：时间线、diff、恢复、复制、固定、删除 | REQ: 版本历史产品需求方案 TECH: 主区域面板 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { useEffect, useState } from 'react';
import {
  RiArrowGoBackLine,
  RiCloseLine,
  RiDeleteBinLine,
  RiFileCopyLine,
  RiHistoryLine,
  RiLayoutColumnLine,
  RiLayoutRowLine,
  RiLoader4Line,
  RiPushpinLine,
} from 'react-icons/ri';
import { showConfirmDialog } from '@/services/tauri/dialog-service';
import { useUIStore } from '@/stores/ui-store';
import { useVersionStore } from '@/stores/version-store';
import { cn } from '@/utils/cn';
import {
  VERSION_SOURCE_LABEL,
  formatBytes,
  formatVersionDateTime,
} from '@/utils/version';
import { VersionTimeline } from './VersionTimeline';
import { VersionDiffView } from './VersionDiffView';

import '@/styles/version/version-history.css';

/** 复制文本到剪贴板（含降级方案） */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

/** 版本历史面板（覆盖编辑区，编辑器保持挂载） */
export function VersionHistoryPanel() {
  const open = useVersionStore((s) => s.open);
  const fileName = useVersionStore((s) => s.fileName);
  const versions = useVersionStore((s) => s.versions);
  const loading = useVersionStore((s) => s.loading);
  const error = useVersionStore((s) => s.error);
  const selectedId = useVersionStore((s) => s.selectedId);
  const selectedContent = useVersionStore((s) => s.selectedContent);
  const contentLoading = useVersionStore((s) => s.contentLoading);
  const contentError = useVersionStore((s) => s.contentError);
  const baselineContent = useVersionStore((s) => s.baselineContent);
  const baselineNotice = useVersionStore((s) => s.baselineNotice);
  const layout = useVersionStore((s) => s.layout);
  const busy = useVersionStore((s) => s.busy);
  const closePanel = useVersionStore((s) => s.closePanel);
  const selectVersion = useVersionStore((s) => s.selectVersion);
  const setLayout = useVersionStore((s) => s.setLayout);
  const togglePin = useVersionStore((s) => s.togglePin);
  const deleteVersion = useVersionStore((s) => s.deleteVersion);
  const restoreVersion = useVersionStore((s) => s.restoreVersion);

  // 固定/删除/恢复后保持列表滚动位置稳定
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (!open) return null;

  const selected = versions.find((v) => v.id === selectedId) ?? null;
  const sourceLabel = selected
    ? (VERSION_SOURCE_LABEL[selected.source as keyof typeof VERSION_SOURCE_LABEL] ??
      selected.source)
    : '';
  const sameAsCurrent = selectedContent !== null && selectedContent === baselineContent;

  const handleCopy = async () => {
    if (selectedContent === null) return;
    const ok = await copyText(selectedContent);
    if (ok) {
      setCopied(true);
      useUIStore.getState().addToast({ type: 'success', message: '已复制版本内容', duration: 2000 });
    } else {
      useUIStore.getState().addToast({ type: 'error', message: '复制失败', duration: 3000 });
    }
  };

  const handleDelete = async () => {
    if (!selected) return;
    const ok = await showConfirmDialog(
      '删除版本',
      `确定删除 ${formatVersionDateTime(selected.createdAt)} 的版本吗？此操作无法撤销。`,
    );
    if (ok) await deleteVersion(selected.id);
  };

  const handleRestore = async () => {
    if (!selected) return;
    const ok = await showConfirmDialog(
      '恢复到此版本',
      '将用该版本内容覆盖当前文件。当前内容会作为「恢复前」版本保留在版本历史中。恢复后当前编辑器的撤销记录将重置。',
    );
    if (ok) await restoreVersion(selected.id);
  };

  return (
    <div className="lanismd-version">
      <div className="lanismd-version-header">
        <div className="lanismd-version-title">
          <RiHistoryLine size={15} />
          <span className="lanismd-version-title-label">版本历史</span>
          <span className="lanismd-version-sep">·</span>
          <span className="lanismd-version-filename" title={fileName}>
            {fileName}
          </span>
        </div>
        <div className="lanismd-version-header-actions">
          <button
            type="button"
            className={cn('lanismd-version-icon-btn', layout === 'split' && 'is-active')}
            title="并排对比"
            onClick={() => setLayout('split')}
          >
            <RiLayoutColumnLine size={14} />
          </button>
          <button
            type="button"
            className={cn('lanismd-version-icon-btn', layout === 'unified' && 'is-active')}
            title="行内对比"
            onClick={() => setLayout('unified')}
          >
            <RiLayoutRowLine size={14} />
          </button>
          <button
            type="button"
            className="lanismd-version-icon-btn"
            title="关闭"
            onClick={closePanel}
          >
            <RiCloseLine size={16} />
          </button>
        </div>
      </div>

      {baselineNotice && (
        <div className="lanismd-version-notice">
          当前文件保存失败，对比基准为磁盘内容
        </div>
      )}

      <div className="lanismd-version-body">
        <aside className="lanismd-version-sidebar">
          {loading ? (
            <div className="lanismd-version-side-state">
              <RiLoader4Line size={15} className="lanismd-version-spin" />
              <span>正在加载版本...</span>
            </div>
          ) : error ? (
            <div className="lanismd-version-side-state is-error">{error}</div>
          ) : versions.length === 0 ? (
            <div className="lanismd-version-side-state">
              尚无历史版本，编辑并保存后会自动生成
            </div>
          ) : (
            <VersionTimeline
              versions={versions}
              selectedId={selectedId}
              onSelect={(id) => void selectVersion(id)}
            />
          )}
        </aside>

        <section className="lanismd-version-main">
          {selected ? (
            <div className="lanismd-version-toolbar">
              <div className="lanismd-version-meta">
                <div className="lanismd-version-meta-line">
                  <span className="lanismd-version-meta-time">
                    {formatVersionDateTime(selected.createdAt)}
                  </span>
                  <span className="lanismd-version-meta-dot">·</span>
                  <span>{sourceLabel}</span>
                  <span className="lanismd-version-meta-dot">·</span>
                  <span>{formatBytes(selected.sizeBytes)}</span>
                  {selected.pinned && <span className="lanismd-version-pinned-tag">已固定</span>}
                </div>
                <div className="lanismd-version-meta-sub">所选版本 → 当前</div>
              </div>
              <div className="lanismd-version-actions">
                <button
                  type="button"
                  className="lanismd-version-btn is-primary"
                  disabled={busy || contentLoading || selectedContent === null || sameAsCurrent}
                  title={sameAsCurrent ? '该版本与当前内容相同' : '用该版本覆盖当前文件'}
                  onClick={() => void handleRestore()}
                >
                  {busy ? (
                    <RiLoader4Line size={13} className="lanismd-version-spin" />
                  ) : (
                    <RiArrowGoBackLine size={13} />
                  )}
                  <span>恢复到此版本</span>
                </button>
                <button
                  type="button"
                  className="lanismd-version-btn"
                  disabled={contentLoading || selectedContent === null}
                  onClick={() => void handleCopy()}
                >
                  <RiFileCopyLine size={13} />
                  <span>{copied ? '已复制' : '复制内容'}</span>
                </button>
                <button
                  type="button"
                  className={cn('lanismd-version-btn', selected.pinned && 'is-active')}
                  disabled={busy}
                  title={selected.pinned ? '取消固定' : '固定该版本，不参与自动清理'}
                  onClick={() => void togglePin(selected.id)}
                >
                  <RiPushpinLine size={13} />
                  <span>{selected.pinned ? '取消固定' : '固定'}</span>
                </button>
                <button
                  type="button"
                  className="lanismd-version-btn is-danger"
                  disabled={busy}
                  onClick={() => void handleDelete()}
                >
                  <RiDeleteBinLine size={13} />
                  <span>删除</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="lanismd-version-toolbar">
              <div className="lanismd-version-meta-sub">请选择左侧的历史版本查看差异</div>
            </div>
          )}

          <div className="lanismd-version-diff">
            {selected ? (
              contentLoading ? (
                <div className="lanismd-version-empty">
                  <RiLoader4Line size={16} className="lanismd-version-spin" />
                  <span>正在加载版本内容...</span>
                </div>
              ) : contentError ? (
                <div className="lanismd-version-empty is-error">{contentError}</div>
              ) : selectedContent === null ? (
                <div className="lanismd-version-empty">无法读取版本内容</div>
              ) : sameAsCurrent ? (
                <div className="lanismd-version-empty">该版本与当前内容完全一致</div>
              ) : (
                <VersionDiffView
                  original={selectedContent}
                  modified={baselineContent}
                  layout={layout}
                />
              )
            ) : (
              <div className="lanismd-version-empty">
                {versions.length === 0
                  ? '尚无历史版本，编辑并保存后会自动生成'
                  : '请选择左侧的历史版本查看差异'}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
