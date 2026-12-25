/**
 * AI 选区高亮装饰插件（ProseMirror Decoration 版）
 *
 * AI 操作（润色 / 翻译 / 解释）开始时，对目标选区 [from, to] 施加荧光绿背景，
 * 让用户一眼识别「当前正在被 AI 处理的内容」；操作结束（完成 / 出错 / 取消 / 关闭）
 * 时清除。属临时标记，不写入文档，仅作视觉提示。
 *
 * 实现与 diff-decorations 一致：通过 PluginKey 持有选区，Decorations 用
 * `Decoration.inline` 覆盖正文，随文档滚动、与原文同排版。
 *
 * @changelog
 * | 版本   | 变更说明                                       | 关联                    |
 * | v1.0.0 | 初始实现：AI 操作目标选区荧光绿临时高亮        | REQ: AI 操作内容标记    |
 * /@changelog
 *
 * @author hhhuilli
 */

import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

interface SelectionHighlightState {
  /** 高亮选区，为空表示无高亮 */
  from: number;
  to: number;
}

/** 通过 meta 触发的状态变更 */
type SelectionHighlightMeta =
  | { type: 'set'; from: number; to: number }
  | { type: 'clear' };

export const selectionHighlightPluginKey = new PluginKey<SelectionHighlightState>(
  'lanismd-ai-selection-highlight',
);

// ---------------------------------------------------------------------------
// 插件
// ---------------------------------------------------------------------------

const selectionHighlightRawPlugin = new Plugin<SelectionHighlightState>({
  key: selectionHighlightPluginKey,

  state: {
    init(): SelectionHighlightState {
      return { from: 0, to: 0 };
    },
    apply(tr, prev): SelectionHighlightState {
      const meta = tr.getMeta(selectionHighlightPluginKey) as
        | SelectionHighlightMeta
        | undefined;
      if (!meta) {
        // 文档被外部改动（如键入、粘贴）时清除高亮，避免位置失效后错标内容
        if (tr.docChanged && prev.to > prev.from) return { from: 0, to: 0 };
        return prev;
      }
      switch (meta.type) {
        case 'set':
          return { from: meta.from, to: meta.to };
        case 'clear':
          return { from: 0, to: 0 };
      }
    },
  },

  props: {
    decorations(state) {
      const pluginState = selectionHighlightPluginKey.getState(state);
      if (!pluginState || pluginState.to <= pluginState.from) return DecorationSet.empty;
      return DecorationSet.create(state.doc, [
        Decoration.inline(pluginState.from, pluginState.to, {
          class: 'lanismd-ai-selection',
        }),
      ]);
    },
  },
});

/** 供 Milkdown 编排注册的插件（$prose 包装） */
export const selectionHighlightPlugin = $prose(() => selectionHighlightRawPlugin);

// ---------------------------------------------------------------------------
// 对外 API
// ---------------------------------------------------------------------------

/**
 * 对选区 [from, to] 施加荧光绿临时高亮（AI 操作开始时调用）。
 */
export function highlightSelection(view: EditorView, from: number, to: number): void {
  if (to <= from) return;
  const meta: SelectionHighlightMeta = { type: 'set', from, to };
  view.dispatch(view.state.tr.setMeta(selectionHighlightPluginKey, meta));
}

/**
 * 清除当前选区高亮（AI 操作结束 / 取消 / 出错 / 关闭时调用）。
 */
export function clearSelectionHighlight(view: EditorView): void {
  const state = selectionHighlightPluginKey.getState(view.state);
  if (!state || state.to <= state.from) return;
  const meta: SelectionHighlightMeta = { type: 'clear' };
  view.dispatch(view.state.tr.setMeta(selectionHighlightPluginKey, meta));
}
