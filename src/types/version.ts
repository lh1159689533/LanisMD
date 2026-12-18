/**
 * 版本历史类型定义
 *
 * @changelog
 * | 版本   | 变更说明                                 | 关联                                      |
 * | v1.0.0 | 初始实现：版本元数据、恢复结果、统计与配置 | REQ: 版本历史产品需求方案 TECH: 前后端契约 |
 * /@changelog
 *
 * @author hhhuilli
 */

import type { FileMetadata } from './file';

/** 版本来源标记 */
export type VersionSource =
  | 'auto'
  | 'manual'
  | 'ai'
  | 'external'
  | 'git'
  | 'beforeRestore';

/** 单个历史版本元数据 */
export interface VersionMeta {
  id: string;
  /** 创建时间，Unix 毫秒 */
  createdAt: number;
  source: VersionSource;
  sizeBytes: number;
  hash: string;
  pinned: boolean;
}

/** 恢复结果 */
export interface VersionRestoreResult {
  content: string;
  encoding: string;
  metadata: FileMetadata;
  snapshot: VersionMeta | null;
}

/** 全局存储统计 */
export interface VersionStats {
  totalBytes: number;
  totalVersions: number;
  pinnedVersions: number;
}

/** 版本历史配置（AppConfig.history） */
export interface HistoryConfig {
  enabled: boolean;
  /** 最小快照间隔（分钟） */
  minIntervalMinutes: number;
  /** 保留天数 */
  retentionDays: number;
  /** 单文件最大版本数 */
  maxVersionsPerFile: number;
  /** 全局存储上限（字节） */
  maxTotalBytes: number;
}

/** 版本历史默认配置 */
export const DEFAULT_HISTORY_CONFIG: HistoryConfig = {
  enabled: true,
  minIntervalMinutes: 5,
  retentionDays: 30,
  maxVersionsPerFile: 50,
  maxTotalBytes: 100 * 1024 * 1024,
};
