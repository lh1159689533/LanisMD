/**
 * 版本历史全局接线：同步捕获策略配置，并在启动后空闲时与每日执行清理
 *
 * @changelog
 * | 版本   | 变更说明                                 | 关联                                      |
 * | v1.0.0 | 初始实现：配置同步与定时清理               | REQ: 版本历史产品需求方案 TECH: Tauri 命令 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { useEffect } from 'react';
import { versionService } from '@/services/tauri/version-service';
import { useSettingsStore } from '@/stores/settings-store';
import { DEFAULT_HISTORY_CONFIG } from '@/types/version';

const DAILY_MS = 24 * 60 * 60 * 1000;
const STARTUP_IDLE_MS = 5000;

export function useVersionHistory() {
  const history = useSettingsStore((s) => s.config.history ?? DEFAULT_HISTORY_CONFIG);

  // 配置变化时同步到后端并立即执行一次清理
  useEffect(() => {
    versionService.syncConfig(history).catch((err) => {
      console.warn('[version] 同步版本历史配置失败:', err);
    });
  }, [
    history.enabled,
    history.minIntervalMinutes,
    history.retentionDays,
    history.maxVersionsPerFile,
    history.maxTotalBytes,
  ]);

  // 启动后空闲时检查一次，并以每日一次频率复查
  useEffect(() => {
    const startupTimer = window.setTimeout(() => {
      versionService.cleanup().catch((err) => {
        console.warn('[version] 启动清理版本历史失败:', err);
      });
    }, STARTUP_IDLE_MS);
    const dailyTimer = window.setInterval(() => {
      versionService.cleanup().catch((err) => {
        console.warn('[version] 每日清理版本历史失败:', err);
      });
    }, DAILY_MS);
    return () => {
      window.clearTimeout(startupTimer);
      window.clearInterval(dailyTimer);
    };
  }, []);
}
