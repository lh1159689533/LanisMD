/**
 * 版本历史展示辅助函数
 *
 * @changelog
 * | 版本   | 变更说明                                 | 关联                                      |
 * | v1.0.0 | 初始实现：时间、大小与来源标签格式化       | REQ: 版本历史产品需求方案 TECH: 面板展示   |
 * /@changelog
 *
 * @author hhhuilli
 */

import type { VersionSource } from '@/types/version';

/** 版本来源中文标签 */
export const VERSION_SOURCE_LABEL: Record<VersionSource, string> = {
  auto: '自动快照',
  manual: '手动保存',
  ai: 'AI 修改前',
  external: '外部变更前',
  git: 'Git 操作前',
  beforeRestore: '恢复前',
};

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 格式化为 `YYYY-MM-DD HH:mm` */
export function formatVersionDateTime(timestamp: number): string {
  const d = new Date(timestamp);
  return `${dayKey(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 只显示 `HH:mm` */
export function formatVersionTime(timestamp: number): string {
  const d = new Date(timestamp);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 按天分组标题：今天 / 昨天 / YYYY年M月D日 */
export function formatVersionDay(timestamp: number): string {
  const d = new Date(timestamp);
  const now = new Date();
  const key = dayKey(d);
  if (key === dayKey(now)) return '今天';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (key === dayKey(yesterday)) return '昨天';
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

/** 格式化字节大小 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

/** 提取错误信息文本 */
export function versionErrorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}
