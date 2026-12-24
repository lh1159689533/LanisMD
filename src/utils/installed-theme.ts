/**
 * 已安装插件主题 → 统一主题展示信息 的工具函数
 *
 * 设置「外观」页与右下角主题菜单都需要把插件市场安装的主题（InstalledTheme）
 * 与内置主题（ThemeInfo）放在一起按浅色/深色分组展示。InstalledTheme 携带的是
 * manifest 的三色 preview（background/foreground/accent），而内置主题 ThemeInfo
 * 使用五色 preview（editorBg/editorText/sidebarBg/accent/codeBg），这里做一次
 * 字段映射与 isDark 兜底，产出可直接交给 ThemeCard / 菜单项渲染的统一结构。
 *
 * @changelog
 * | 版本   | 变更说明                                     | 关联                                  |
 * | v1.0.0 | 初始实现：InstalledTheme → ThemeInfo 映射      | REQ: 主题浅深分组统一展示 TECH: 工具函数 |
 * /@changelog
 *
 * @author hhhuilli
 */

import type { InstalledTheme } from '@/types/plugin';
import type { ThemeInfo, ThemePreviewColors, ThemeMode } from '@/types/config';

/** 根据 id 兜底判断是否深色：优先 isDark 字段，缺失时按 -dark 后缀推断 */
export function resolveInstalledThemeIsDark(theme: InstalledTheme): boolean {
  if (typeof theme.isDark === 'boolean') return theme.isDark;
  const lower = theme.id.toLowerCase();
  return lower.endsWith('-dark') || lower.endsWith('_dark') || lower === 'dark';
}

/**
 * 将 InstalledTheme 映射为与内置主题一致的 ThemeInfo。
 * preview 三色 → 五色：sidebarBg/codeBg 缺数据，用 background 近似，
 * 保证预览卡片与选中态渲染不缺失关键字段。
 */
export function toThemeInfo(theme: InstalledTheme): ThemeInfo {
  const preview = theme.preview;
  const colors: ThemePreviewColors = {
    editorBg: preview?.background ?? '#ffffff',
    editorText: preview?.foreground ?? '#1e293b',
    sidebarBg: preview?.background ?? '#f8fafc',
    accent: preview?.accent ?? '#2563eb',
    codeBg: preview?.background ?? '#f6f8fa',
  };

  return {
    id: `custom:${theme.id}` as ThemeMode,
    name: theme.name ?? theme.id,
    nameZh: theme.nameZh ?? theme.name ?? theme.id,
    description: '插件主题',
    isDark: resolveInstalledThemeIsDark(theme),
    preview: colors,
  };
}

/** 将已安装主题按浅色/深色分组 */
export function partitionInstalledThemes(
  themes: InstalledTheme[],
): { light: ThemeInfo[]; dark: ThemeInfo[] } {
  const light: ThemeInfo[] = [];
  const dark: ThemeInfo[] = [];
  for (const theme of themes) {
    const info = toThemeInfo(theme);
    if (info.isDark) dark.push(info);
    else light.push(info);
  }
  return { light, dark };
}
