/**
 * 主题插件市场状态管理：市场列表、已安装列表、安装/卸载操作
 *
 * @changelog
 * | 版本   | 变更说明                                     | 关联                                        |
 * | v1.0.0 | 初始实现：市场加载、安装/卸载、启用主题        | REQ: 主题插件市场实现方案 TECH: Zustand 状态 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { create } from 'zustand';
import { pluginService } from '@/services/plugin-service';
import { useUIStore } from './ui-store';
import { useSettingsStore } from './settings-store';
import type { PluginManifest, InstalledTheme } from '@/types/plugin';

function toast(type: 'info' | 'success' | 'warning' | 'error', message: string): void {
  useUIStore.getState().addToast({
    type,
    message,
    duration: type === 'error' || type === 'warning' ? 0 : 2500,
  });
}

interface PluginState {
  /** 市场主题列表 */
  marketPlugins: PluginManifest[];
  /** 已安装主题（id 集合，用于判断安装状态） */
  installed: InstalledTheme[];
  /** 市场加载中 */
  loading: boolean;
  /** 正在安装的主题 id（用于按钮 loading 态） */
  installingId: string | null;
  /** 错误信息 */
  error: string | null;
  /** 当前在主内容区预览的主题 id（null 表示无预览） */
  previewingId: string | null;

  /** 并发拉取市场列表 + 已安装列表 */
  refresh: () => Promise<void>;
  /** 仅拉取已安装主题列表（供右下角菜单/设置页挂载时用，避免拉市场索引） */
  loadInstalled: () => Promise<void>;
  /** 安装主题 */
  install: (manifest: PluginManifest) => Promise<boolean>;
  /** 卸载主题 */
  uninstall: (id: string) => Promise<boolean>;
  /** 设置主内容区预览的主题 id */
  setPreviewingId: (id: string | null) => void;
}

let refreshSeq = 0;

export const usePluginStore = create<PluginState>()((set, get) => ({
  marketPlugins: [],
  installed: [],
  loading: false,
  installingId: null,
  error: null,
  previewingId: null,

  refresh: async () => {
    const seq = ++refreshSeq;
    set({ loading: true, error: null });
    try {
      const [index, installed] = await Promise.all([
        pluginService.fetchIndex(),
        pluginService.listInstalled(),
      ]);
      if (seq !== refreshSeq) return;
      set({
        marketPlugins: index.plugins,
        installed,
        loading: false,
      });
    } catch (err) {
      if (seq !== refreshSeq) return;
      const message = err instanceof Error ? err.message : String(err);
      set({ loading: false, error: message });
      console.error('[plugin] 加载插件市场失败:', err);
    }
  },

  loadInstalled: async () => {
    try {
      const installed = await pluginService.listInstalled();
      set({ installed });
    } catch (err) {
      console.error('[plugin] 加载已安装主题失败:', err);
    }
  },

  install: async (manifest) => {
    if (get().installingId) return false;
    set({ installingId: manifest.id });
    try {
      await pluginService.install(manifest);
      // 刷新已安装列表与市场列表
      await get().refresh();
      toast('success', `已安装「${manifest.name}」`);
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      toast('error', `安装失败：${message}`);
      return false;
    } finally {
      set({ installingId: null });
    }
  },

  uninstall: async (id) => {
    try {
      await pluginService.uninstall(id);
      await get().refresh();
      // 若卸载的正是当前启用的主题，重置为跟随系统，避免「已启用」角标残留、
      // 且已删除的主题文件仍被 useTheme 引用导致主题不失效。
      const { config, setConfig } = useSettingsStore.getState();
      if (config.theme === `custom:${id}`) {
        setConfig('theme', 'system');
      }
      toast('success', '已卸载主题');
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      toast('error', `卸载失败：${message}`);
      return false;
    }
  },

  setPreviewingId: (id) => set({ previewingId: id }),
}));
