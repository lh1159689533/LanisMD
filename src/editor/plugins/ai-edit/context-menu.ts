/**
 * 编辑器自定义右键菜单
 *
 * 完全替换浏览器原生右键菜单，包含：
 * - 常规编辑操作：剪切、复制、粘贴、全选
 * - AI 操作（需有选中文本且 AI 功能启用）：
 *   - AI 润色（仅选中）
 *   - AI 润色（完整上下文）
 *   - AI 翻译为 X（X 为记住的语言或按原文自动判断的语言）
 *   - AI 解释
 *   - 出现在右键菜单的自定义指令
 * - 添加到 AI 对话（AI 功能启用即显示，沉浸式阅读下同样可用）：
 *   - 有选中：添加选中片段
 *   - 无选中：添加当前文档
 *   - 代码块内：添加当前完整代码块，并隐藏沉浸式阅读切换项
 *
 * @changelog
 * | 版本   | 变更说明                                      | 关联                      |
 * | v1.1.0 | 翻译项显示实际目标语言；接入自定义指令         | REQ: AI 体验短板-翻译方向 |
 * | v1.2.0 | 新增「添加到 AI 对话」（选中片段 / 当前文档）   | REQ: AI 对话框            |
 * | v1.3.0 | AI 菜单项图标统一为 AI 助手指令弹窗图标        | REQ: AI 图标统一          |
 * | v1.4.0 | 代码块右键添加当前代码，隐藏沉浸式阅读切换项   | REQ: 代码块右键菜单       |
 * /@changelog
 *
 * @author hhhuilli
 */

import type { EditorView } from '@milkdown/kit/prose/view';
import { TextSelection } from '@milkdown/kit/prose/state';
import { readText } from '@tauri-apps/plugin-clipboard-manager';

import { aiIconSvg } from '@/constants/ai-icon';
import { AI_COMMANDS } from '@/services/ai/commands';
import { buildCustomCommand, customPromptsFor } from '@/services/ai/custom-commands';
import { useSettingsStore } from '@/stores/settings-store';
import { useUIStore } from '@/stores/ui-store';
import { toggleImmersiveReading } from '@/utils/immersive-reading';
import { buildWysiwygChatMenuItems } from './chat-bridge';
import { getLanguageLabel, resolveTargetLanguage } from './context/language';
import { runAiCommand } from './generator';
import { showContextMenu, closeActiveMenu, type ContextMenuItem } from '../context-menu/renderer';

/**
 * 在编辑器上注册自定义右键菜单。
 * 返回销毁函数（取消监听）。
 */
export function registerContextMenu(view: EditorView): () => void {
  function handleContextMenu(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    closeActiveMenu();

    // 右键时 macOS WebKit 会自动选中光标下的词（英文整词、中文单字），
    // 但它只改了 DOM 选区、未同步到编辑器 state。此处清掉该自动选词，
    // 让屏幕高亮与「编辑器内部无选中」保持一致，菜单据此正确显示为无选中。
    if (view.state.selection.empty) {
      const domSelection = window.getSelection();
      if (domSelection && !domSelection.isCollapsed) {
        domSelection.removeAllRanges();
      }
    }

    const codeBlock =
      e.target instanceof Element ? e.target.closest<HTMLElement>('.milkdown-code-block') : null;
    const items = buildMenuItems(view, codeBlock);
    showContextMenu(items, e.clientX, e.clientY);
  }

  view.dom.addEventListener('contextmenu', handleContextMenu);

  return () => {
    view.dom.removeEventListener('contextmenu', handleContextMenu);
    closeActiveMenu();
  };
}

// ---------------------------------------------------------------------------
// 菜单项构建
// ---------------------------------------------------------------------------

/** 剪切图标 */
const ICON_CUT =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></svg>';

/** 复制图标 */
const ICON_COPY =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';

/** 粘贴图标 */
const ICON_PASTE =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg>';

/** 全选图标 */
const ICON_SELECT_ALL =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 12h8"/><path d="M12 8v8"/></svg>';

/** AI 图标（全局统一，见 constants/ai-icon.ts） */
const ICON_AI = aiIconSvg(14);

/** 沉浸式阅读图标（书本） */
const ICON_BOOK =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>';

function buildMenuItems(view: EditorView, codeBlock: HTMLElement | null): ContextMenuItem[] {
  const { state } = view;
  const { from, to } = state.selection;
  const hasSelection = from !== to;
  const immersive = useUIStore.getState().immersiveReading;

  const items: ContextMenuItem[] = [];

  // 代码块菜单不提供沉浸式阅读切换，正文菜单仍将其置于顶部
  if (!codeBlock) {
    items.push({
      label: immersive ? '关闭沉浸式阅读' : '开启沉浸式阅读',
      icon: ICON_BOOK,
      action: () => {
        toggleImmersiveReading();
      },
    });
  }

  // 沉浸式阅读开启时：仅保留只读类操作（复制 / 全选），其余编辑类与 AI 操作全部隐藏
  if (immersive) {
    if (items.length > 0) items.push({ label: '', separator: true });
    items.push({
      label: '复制',
      icon: ICON_COPY,
      disabled: !hasSelection,
      action: () => {
        document.execCommand('copy');
        view.focus();
      },
    });
    items.push({
      label: '全选',
      icon: ICON_SELECT_ALL,
      action: () => {
        const { state: s, dispatch } = view;
        const tr = s.tr.setSelection(TextSelection.create(s.doc, 0, s.doc.content.size));
        dispatch(tr);
        view.focus();
      },
    });
    appendChatItems(items, view, codeBlock);
    return items;
  }

  // -- 常规编辑操作（非沉浸式） --
  if (items.length > 0) items.push({ label: '', separator: true });

  items.push({
    label: '剪切',
    icon: ICON_CUT,
    disabled: !hasSelection,
    action: () => {
      document.execCommand('cut');
      view.focus();
    },
  });

  items.push({
    label: '复制',
    icon: ICON_COPY,
    disabled: !hasSelection,
    action: () => {
      document.execCommand('copy');
      view.focus();
    },
  });

  items.push({
    label: '粘贴',
    icon: ICON_PASTE,
    action: () => {
      // 优先走 Tauri 剪贴板插件（Rust 侧读取，不经 WebKit），
      // 避免触发 WKWebView 的原生「Paste」确认按钮
      readText()
        .then((text) => {
          if (text) {
            const { state: s, dispatch } = view;
            const tr = s.tr.insertText(text, s.selection.from, s.selection.to);
            dispatch(tr);
          }
          view.focus();
        })
        .catch(() => {
          // 浏览器环境（pnpm dev）回退到 Clipboard API
          void navigator.clipboard
            .readText()
            .then((text) => {
              if (text) {
                const { state: s, dispatch } = view;
                const tr = s.tr.insertText(text, s.selection.from, s.selection.to);
                dispatch(tr);
              }
              view.focus();
            })
            .catch(() => {
              view.focus();
            });
        });
    },
  });

  items.push({
    label: '全选',
    icon: ICON_SELECT_ALL,
    action: () => {
      const { state: s, dispatch } = view;
      const tr = s.tr.setSelection(TextSelection.create(s.doc, 0, s.doc.content.size));
      dispatch(tr);
      view.focus();
    },
  });

  // -- AI 操作分区 --
  const aiEnabled = isAiEnabled();
  if (aiEnabled && hasSelection) {
    items.push({ label: '', separator: true });

    items.push({
      label: 'AI 润色（仅选中）',
      icon: ICON_AI,
      action: () => {
        void runAiCommand(view, AI_COMMANDS.polish);
      },
    });

    items.push({
      label: 'AI 润色（完整上下文）',
      icon: ICON_AI,
      action: () => {
        // 文档上下文在执行时按模型上下文长度裁剪生成，而非菜单弹出时整篇拼接
        void runAiCommand(view, AI_COMMANDS.polish, undefined, { withDocumentContext: true });
      },
    });

    // 目标语言：记住的语言优先，否则按原文中文占比判断；菜单与实际执行保持一致
    const targetLangId = resolveTargetLanguage(state.doc.textBetween(from, to, '\n', '\n'));
    items.push({
      label: `AI 翻译为${getLanguageLabel(targetLangId)}`,
      icon: ICON_AI,
      action: () => {
        void runAiCommand(view, AI_COMMANDS.translate, { options: { targetLangId } });
      },
    });

    items.push({
      label: 'AI 解释',
      icon: ICON_AI,
      action: () => {
        void runAiCommand(view, AI_COMMANDS.explain);
      },
    });

    for (const prompt of customPromptsFor('context-menu')) {
      const command = buildCustomCommand(prompt);
      items.push({
        label: prompt.label,
        icon: ICON_AI,
        action: () => {
          void runAiCommand(view, command);
        },
      });
    }
  }

  appendChatItems(items, view, codeBlock);
  return items;
}

/** 追加「添加到 AI 对话」分区（AI 未启用时不追加） */
function appendChatItems(
  items: ContextMenuItem[],
  view: EditorView,
  codeBlock: HTMLElement | null,
): void {
  const chatItems = buildWysiwygChatMenuItems(view, codeBlock);
  if (chatItems.length === 0) return;
  items.push({ label: '', separator: true }, ...chatItems);
}

/** 检查 AI 功能是否启用 */
function isAiEnabled(): boolean {
  const { config } = useSettingsStore.getState();
  return Boolean(config.ai?.enabled);
}
