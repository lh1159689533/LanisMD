/**
 * 插件市场面板：浏览、安装、卸载、启用主题插件
 *
 * 布局：单一主题列表占满侧边栏，点击主题后由主内容区放大展示预览与操作
 * （参见 ThemeMarketPreview）。避免在侧边栏内左右分栏造成拥挤。
 *
 * @changelog
 * | 版本   | 变更说明                                                     | 关联                                              |
 * | v1.0.0 | 初始实现：市场列表、安装/卸载、一键启用                       | REQ: 主题插件市场实现方案 TECH: React 组件         |
 * | v1.1.0 | 重构为左右分栏：左列表(名称+介绍)、右详情(预览+操作)          | REQ: 插件市场滚动/安装问题修复 TECH: React 组件    |
 * | v1.2.0 | 改为单列表布局，点击主题由主内容区预览（类 VS Code）          | REQ: 主题点击预览到右侧内容区 TECH: React 组件     |
 * /@changelog
 *
 * @author hhhuilli
 */

import { useEffect, useCallback, useMemo, useState } from 'react';
import { RiStore2Line, RiRefreshLine } from 'react-icons/ri';
import { usePluginStore } from '@/stores/plugin-store';
import { useSettingsStore } from '@/stores/settings-store';
import { cn } from '@/utils/cn';

import '../../styles/plugins/plugin-market.css';

export function PluginMarketPanel() {
  const { marketPlugins, installed, loading, error, refresh, previewingId, setPreviewingId } =
    usePluginStore();
  const config = useSettingsStore((s) => s.config);

  // 打开面板时加载市场数据，并重置选中状态（每次打开默认不选择主题）
  useEffect(() => {
    setPreviewingId(null);
    refresh();
  }, [refresh, setPreviewingId]);

  // 列表变化后，若已选中项已不存在，清除选中状态（不自动选中第一项）
  useEffect(() => {
    if (marketPlugins.length === 0) {
      setPreviewingId(null);
      return;
    }
    if (previewingId && !marketPlugins.some((p) => p.id === previewingId)) {
      setPreviewingId(null);
    }
  }, [marketPlugins, previewingId, setPreviewingId]);

  // 判断主题是否已安装（在列表项上以角标展示）
  const isInstalled = useCallback(
    (id: string) => installed.some((t) => t.id === id),
    [installed],
  );

  // 判断主题是否当前启用（在列表项上以角标展示）
  const isEnabled = useCallback(
    (id: string) => config.theme === `custom:${id}`,
    [config.theme],
  );

  return (
    <div className="plugin-market">
      <div className="plugin-market-header">
        <span className="plugin-market-title">插件市场</span>
        <button
          onClick={refresh}
          className="plugin-market-refresh"
          title="刷新"
          disabled={loading}
        >
          <RiRefreshLine size={14} className={cn(loading && 'spinning')} />
        </button>
      </div>

      <div className="plugin-market-hint">主题插件（声明式 CSS，点击在右侧预览）</div>

      {error && <div className="plugin-market-error">{error}</div>}

      {loading && marketPlugins.length === 0 ? (
        <div className="plugin-market-loading">正在加载市场...</div>
      ) : marketPlugins.length === 0 ? (
        <div className="plugin-market-empty">
          <RiStore2Line size={24} />
          <span>暂无可用主题</span>
        </div>
      ) : (
        <div className="plugin-market-list">
          {marketPlugins.map((plugin) => {
            const selected = plugin.id === previewingId;
            const installed = isInstalled(plugin.id);
            const enabled = isEnabled(plugin.id);
            return (
              <button
                key={plugin.id}
                type="button"
                className={cn('plugin-list-item', selected && 'selected')}
                onClick={() => setPreviewingId(plugin.id)}
              >
                <span className="plugin-list-item-name">
                  <span className="plugin-list-item-name-text">{plugin.name}</span>
                  {enabled && <span className="plugin-list-item-badge is-enabled">已启用</span>}
                  {!enabled && installed && (
                    <span className="plugin-list-item-badge is-installed">已安装</span>
                  )}
                </span>
                <span className="plugin-list-item-desc">
                  {plugin.description || '暂无介绍'}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
