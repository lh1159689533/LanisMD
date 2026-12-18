import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { AppConfig } from '@/types';
import { DEFAULT_HISTORY_CONFIG } from '@/types/version';

const DEFAULT_CONFIG: AppConfig = {
  theme: 'system',
  language: 'system',
  editor: {
    fontSize: 16,
    fontFamily: 'system',
    maxWidth: '80%',
    maxWidthMemory: { px: 800, percent: 80 },
    lineHeight: 1.75,
    wordWrap: 'soft',
    showLineNumbers: true,
    autoSaveDelay: 1000,
    tabSize: 4,
    bracketMatching: true,
    defaultMode: 'wysiwyg',
    defaultTypewriterMode: false,
    defaultFocusMode: false,
    showFloatingOutline: true,
    codeBlock: {
      showLineNumbers: true,
      // 与原先硬编码的 0.875rem / 1.6 保持一致，升级后外观不变
      fontSize: 14,
      lineHeight: 1.6,
      style: 'classic',
      // 默认跟随编辑器主题
      highlightTheme: 'auto',
    },
  },
  recentFiles: { maxCount: 20 },
  recentFolders: { closeOnClickOutside: true },
  restoreSession: false,
  sidebar: { position: 'left', width: 280 },
  image: {
    insertAction: 'copy-to-assets',
    assetsFolderName: 'assets',
  },
  welcome: {
    showOnStartup: true,
  },
  confirmExternalLinkOpen: true,
  attachment: {
    insertAction: 'copy-to-assets',
    assetsFolderName: 'assets',
    previewMode: 'builtin',
  },
  git: {
    cloneDir: '',
    autoSync: {
      enabled: false,
      intervalMinutes: 10,
    },
    autoCommit: {
      enabled: false,
      idleMinutes: 5,
    },
  },
  history: { ...DEFAULT_HISTORY_CONFIG },
  ai: {
    enabled: false,
    showInTooltip: true,
    showInSlash: true,
    customPrompts: [],
    skills: [],
    historyRetentionDays: 30,
  },
};

/** 已废弃的配置字段：旧版本持久化数据中可能残留，加载时移除 */
function dropDeprecatedFields(config: AppConfig): AppConfig {
  const ai = config.ai as AppConfig['ai'] & { maxHistoryCount?: unknown };
  if (ai && 'maxHistoryCount' in ai) delete ai.maxHistoryCount;
  return config;
}

interface SettingsState {
  config: AppConfig;
  setConfig: <K extends keyof AppConfig>(key: K, value: AppConfig[K]) => void;
  setNestedConfig: (path: string, value: unknown) => void;
  resetToDefaults: () => void;
}

/**
 * 深度合并工具：将 source 中缺失的字段用 defaults 填充。
 * 仅处理普通对象，数组和其他类型直接取 source 值。
 */
function deepMergeDefaults<T>(defaults: T, source: Record<string, unknown>): T {
  const result = { ...(defaults as Record<string, unknown>) };
  for (const key of Object.keys(source)) {
    const srcVal = source[key];
    const defVal = (defaults as Record<string, unknown>)[key];
    if (
      srcVal !== null &&
      typeof srcVal === 'object' &&
      !Array.isArray(srcVal) &&
      defVal !== null &&
      typeof defVal === 'object' &&
      !Array.isArray(defVal)
    ) {
      // 递归合并嵌套对象
      result[key] = deepMergeDefaults(
        defVal as Record<string, unknown>,
        srcVal as Record<string, unknown>,
      );
    } else {
      // source 中存在的字段优先使用 source 的值
      result[key] = srcVal;
    }
  }
  return result as T;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      config: DEFAULT_CONFIG,

      setConfig: (key, value) =>
        set((state) => ({
          config: { ...state.config, [key]: value },
        })),

      setNestedConfig: (path, value) =>
        set((state) => {
          const newConfig = JSON.parse(JSON.stringify(state.config));
          const keys = path.split('.');
          let current: Record<string, unknown> = newConfig;
          for (let i = 0; i < keys.length - 1; i++) {
            if (current[keys[i]] === undefined) {
              current[keys[i]] = {};
            }
            current = current[keys[i]] as Record<string, unknown>;
          }
          current[keys[keys.length - 1]] = value;
          return { config: newConfig };
        }),

      resetToDefaults: () => set({ config: DEFAULT_CONFIG }),
    }),
    {
      name: 'settings-store',
      partialize: (state) => ({ config: state.config }),
      merge: (persistedState, currentState) => {
        const persisted = persistedState as { config?: Record<string, unknown> };
        if (!persisted?.config) return currentState;
        return {
          ...currentState,
          config: dropDeprecatedFields(deepMergeDefaults(DEFAULT_CONFIG, persisted.config)),
        };
      },
    },
  ),
);
