/**
 * 主题插件市场服务层：封装 Tauri IPC 调用，对应 Rust `commands/plugin_commands.rs`
 *
 * @changelog
 * | 版本   | 变更说明                                           | 关联                                        |
 * | v1.0.0 | 初始实现：市场索引/安装/卸载/已安装列表调用         | REQ: 主题插件市场实现方案 TECH: Tauri 服务  |
 * /@changelog
 *
 * @author hhhuilli
 */

import { invoke } from '@tauri-apps/api/core';
import type { PluginIndex, PluginManifest, InstalledTheme } from '@/types/plugin';

export const pluginService = {
  /** 拉取市场索引（后端带 1 小时缓存） */
  fetchIndex(): Promise<PluginIndex> {
    return invoke<PluginIndex>('fetch_plugin_index');
  },

  /** 安装主题插件 */
  install(manifest: PluginManifest): Promise<void> {
    return invoke<void>('install_plugin', { manifest });
  },

  /** 卸载主题插件 */
  uninstall(id: string): Promise<void> {
    return invoke<void>('uninstall_plugin', { id });
  },

  /** 列出已安装主题 */
  listInstalled(): Promise<InstalledTheme[]> {
    return invoke<InstalledTheme[]>('list_installed_plugins');
  },
};
