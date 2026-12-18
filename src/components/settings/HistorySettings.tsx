/**
 * 设置 > 版本历史：捕获策略、保留清理策略、存储占用与清空操作
 *
 * @changelog
 * | 版本   | 变更说明                                 | 关联                                      |
 * | v1.0.0 | 初始实现：五项配置、占用统计与清理按钮       | REQ: 版本历史产品需求方案 TECH: 设置页     |
 * /@changelog
 *
 * @author hhhuilli
 */

import { useCallback, useEffect, useState } from 'react';
import { RiDeleteBinLine, RiLoader4Line, RiRefreshLine } from 'react-icons/ri';
import { showConfirmDialog } from '@/services/tauri/dialog-service';
import { versionService } from '@/services/tauri/version-service';
import { useSettingsStore } from '@/stores/settings-store';
import { useUIStore } from '@/stores/ui-store';
import { cn } from '@/utils/cn';
import { formatBytes, versionErrorMessage } from '@/utils/version';
import { DEFAULT_HISTORY_CONFIG, type VersionStats } from '@/types/version';
import { SettingsNumberInput, SettingsSelect } from './SettingsControls';

import '@/styles/version/version-history.css';

const INTERVAL_OPTIONS = [1, 3, 5, 10, 15];

function toast(type: 'info' | 'success' | 'warning' | 'error', message: string): void {
  useUIStore.getState().addToast({
    type,
    message,
    duration: type === 'error' || type === 'warning' ? 0 : 2500,
  });
}

/** 版本历史设置分组 */
export function HistorySettings() {
  const config = useSettingsStore((s) => s.config);
  const setNestedConfig = useSettingsStore((s) => s.setNestedConfig);
  const history = config.history ?? DEFAULT_HISTORY_CONFIG;
  const [stats, setStats] = useState<VersionStats | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshStats = useCallback(async () => {
    try {
      setStats(await versionService.stats());
    } catch (err) {
      console.error('[version] 读取存储统计失败:', err);
    }
  }, []);

  useEffect(() => {
    void refreshStats();
  }, [refreshStats]);

  const handleCleanup = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const next = await versionService.cleanup();
      setStats(next);
      toast('success', '清理完成');
    } catch (err) {
      toast('error', `清理失败：${versionErrorMessage(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleClearAll = async () => {
    if (busy) return;
    const ok = await showConfirmDialog(
      '清空全部历史',
      '确定清空所有文件的版本历史吗？此操作无法撤销。',
    );
    if (!ok) return;
    setBusy(true);
    try {
      await versionService.clearAll();
      await refreshStats();
      toast('success', '已清空全部版本历史');
    } catch (err) {
      toast('error', `清空失败：${versionErrorMessage(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const maxTotalMb = Math.max(1, Math.round(history.maxTotalBytes / (1024 * 1024)));

  return (
    <div className="settings-section">
      <div className="settings-item">
        <label className="settings-item-label">启用版本历史</label>
        <button
          onClick={() => setNestedConfig('history.enabled', !history.enabled)}
          className={cn('settings-toggle', history.enabled && 'checked')}
        >
          <span className="settings-toggle-thumb" />
        </button>
      </div>
      <div className="settings-item-hint">
        <p>
          关闭后不再产生新的快照，已有历史仍可查看、恢复与清理。版本历史独立于 Git，保存在应用数据目录，不写入工作区。
        </p>
      </div>

      <div className="settings-item">
        <label className="settings-item-label">最小快照间隔</label>
        <SettingsSelect
          value={String(history.minIntervalMinutes)}
          options={INTERVAL_OPTIONS.map((m) => ({ value: String(m), label: `${m} 分钟` }))}
          onChange={(v) => setNestedConfig('history.minIntervalMinutes', Number(v))}
        />
      </div>
      <div className="settings-item-hint">
        <p>连续自动保存时，两次快照至少间隔该时长；手动保存、切换文件与恢复前留档不受限制。</p>
      </div>

      <div className="settings-item">
        <label className="settings-item-label">保留天数</label>
        <SettingsNumberInput
          value={history.retentionDays}
          min={1}
          max={365}
          step={1}
          suffix="天"
          onChange={(v) => setNestedConfig('history.retentionDays', v)}
        />
      </div>
      <div className="settings-item-hint">
        <p>超过保留天数的未固定版本会被自动清理。</p>
      </div>

      <div className="settings-item">
        <label className="settings-item-label">单文件最大版本数</label>
        <SettingsNumberInput
          value={history.maxVersionsPerFile}
          min={5}
          max={500}
          step={5}
          suffix="条"
          onChange={(v) => setNestedConfig('history.maxVersionsPerFile', v)}
        />
      </div>
      <div className="settings-item-hint">
        <p>超出时清理该文件最旧的未固定版本。</p>
      </div>

      <div className="settings-item">
        <label className="settings-item-label">全局存储上限</label>
        <SettingsNumberInput
          value={maxTotalMb}
          min={10}
          max={4096}
          step={10}
          suffix="MB"
          onChange={(v) =>
            setNestedConfig('history.maxTotalBytes', Math.max(1, Math.round(v)) * 1024 * 1024)
          }
        />
      </div>
      <div className="settings-item-hint">
        <p>超出时跨文件清理最旧的未固定版本；固定版本不会被自动删除。</p>
      </div>

      <div className="settings-section-title">存储</div>
      <div className="lanismd-version-settings-stats">
        <span>
          {stats
            ? `已使用 ${formatBytes(stats.totalBytes)}，共 ${stats.totalVersions} 个版本（固定 ${stats.pinnedVersions} 个）`
            : '正在读取存储占用...'}
        </span>
        {stats && stats.totalBytes > history.maxTotalBytes && (
          <span className="lanismd-version-settings-warning">
            当前占用已超过存储上限（仅剩固定版本时不会继续自动清理）。
          </span>
        )}
        <div className="lanismd-version-settings-actions">
          <button
            type="button"
            className="settings-button"
            disabled={busy}
            onClick={() => void handleCleanup()}
          >
            {busy ? <RiLoader4Line size={14} /> : <RiRefreshLine size={14} />}
            <span>立即清理</span>
          </button>
          <button
            type="button"
            className="settings-button lanismd-version-settings-danger-btn"
            disabled={busy}
            onClick={() => void handleClearAll()}
          >
            <RiDeleteBinLine size={14} />
            <span>清空全部历史</span>
          </button>
        </div>
      </div>
    </div>
  );
}
