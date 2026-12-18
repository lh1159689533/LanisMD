/**
 * 版本时间线列表：按天分组、时间倒序展示当前文件的历史版本
 *
 * @changelog
 * | 版本   | 变更说明                                 | 关联                                      |
 * | v1.0.0 | 初始实现：按天分组的版本时间线列表         | REQ: 版本历史产品需求方案 TECH: 版本面板   |
 * /@changelog
 *
 * @author hhhuilli
 */

import { useMemo } from 'react';
import { RiPushpinFill } from 'react-icons/ri';
import { cn } from '@/utils/cn';
import {
  VERSION_SOURCE_LABEL,
  formatBytes,
  formatVersionDay,
  formatVersionTime,
} from '@/utils/version';
import type { VersionMeta } from '@/types/version';

interface VersionTimelineProps {
  versions: VersionMeta[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

interface DayGroup {
  label: string;
  items: VersionMeta[];
}

/** 版本时间线：按天分组，倒序展示 */
export function VersionTimeline({ versions, selectedId, onSelect }: VersionTimelineProps) {
  const groups = useMemo<DayGroup[]>(() => {
    const result: DayGroup[] = [];
    for (const version of versions) {
      const label = formatVersionDay(version.createdAt);
      const last = result[result.length - 1];
      if (last && last.label === label) {
        last.items.push(version);
      } else {
        result.push({ label, items: [version] });
      }
    }
    return result;
  }, [versions]);

  return (
    <div className="lanismd-version-timeline">
      {groups.map((group) => (
        <div key={group.label} className="lanismd-version-group">
          <div className="lanismd-version-day">{group.label}</div>
          {group.items.map((version) => {
            const active = version.id === selectedId;
            const sourceLabel =
              VERSION_SOURCE_LABEL[version.source as keyof typeof VERSION_SOURCE_LABEL] ??
              version.source;
            return (
              <button
                key={version.id}
                type="button"
                className={cn('lanismd-version-item', active && 'is-active')}
                onClick={() => onSelect(version.id)}
              >
                <span className="lanismd-version-item-time">
                  {formatVersionTime(version.createdAt)}
                </span>
                <span className="lanismd-version-item-source">{sourceLabel}</span>
                {version.pinned && (
                  <span className="lanismd-version-item-pin" title="已固定">
                    <RiPushpinFill size={11} />
                  </span>
                )}
                <span className="lanismd-version-item-size">
                  {formatBytes(version.sizeBytes)}
                </span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
