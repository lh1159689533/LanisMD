/**
 * 版本历史服务层：对应 Rust `services/version_service.rs` 与 `commands/version_commands.rs`
 *
 * @changelog
 * | 版本   | 变更说明                                 | 关联                                      |
 * | v1.0.0 | 初始实现：列表/读取/快照/恢复/固定/清理调用 | REQ: 版本历史产品需求方案 TECH: Tauri 命令 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { invoke } from '@tauri-apps/api/core';
import type {
  HistoryConfig,
  VersionMeta,
  VersionRestoreResult,
  VersionSource,
  VersionStats,
} from '@/types/version';

export const versionService = {
  /** 读取当前文件的版本元数据列表（时间倒序） */
  list(path: string): Promise<VersionMeta[]> {
    return invoke<VersionMeta[]>('version_list', { path });
  },

  /** 读取指定版本的文本内容 */
  read(path: string, versionId: string): Promise<string> {
    return invoke<string>('version_read', { path, versionId });
  },

  /** 主动提交一份旧内容快照（外部变更重载前等场景） */
  snapshotContent(params: {
    path: string;
    content: string;
    source?: VersionSource;
  }): Promise<VersionMeta | null> {
    return invoke<VersionMeta | null>('version_snapshot_content', { params });
  },

  /** 恢复到指定版本（恢复前自动留档当前内容） */
  restore(path: string, versionId: string): Promise<VersionRestoreResult> {
    return invoke<VersionRestoreResult>('version_restore', { path, versionId });
  },

  /** 删除单个版本 */
  delete(path: string, versionId: string): Promise<void> {
    return invoke<void>('version_delete', { path, versionId });
  },

  /** 固定或取消固定版本 */
  setPinned(path: string, versionId: string, pinned: boolean): Promise<void> {
    return invoke<void>('version_set_pinned', { path, versionId, pinned });
  },

  /** 清空全部历史 */
  clearAll(): Promise<void> {
    return invoke<void>('version_clear_all');
  },

  /** 立即执行清理（保留天数/条数/容量上限） */
  cleanup(): Promise<VersionStats> {
    return invoke<VersionStats>('version_cleanup');
  },

  /** 读取全局存储统计 */
  stats(): Promise<VersionStats> {
    return invoke<VersionStats>('version_stats');
  },

  /** 同步捕获策略配置并执行一次清理 */
  syncConfig(config: HistoryConfig): Promise<VersionStats> {
    return invoke<VersionStats>('version_sync_config', { config });
  },
};
