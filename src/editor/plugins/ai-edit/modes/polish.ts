/**
 * 润色模式：状态弹窗 + 生成完成后在原文位置内联标记 diff
 *
 * 风格由 prompt.options.style 指定（纠错 / 精简 / 扩写 / 正式 / 口语 / 学术，缺省为通用润色）。
 * 每处改动可单独接受或拒绝，最终按各处的选择拼出结果写回。
 *
 * diff 通过 ProseMirror Decoration 内联到正文，用户在原位逐处点击接受 / 拒绝。
 * 展示定位基于选区纯文本（textBetween）与润色结果纯文本的 diff，保证位置精确；
 * 全部接受时直接写回润色结果的 Markdown（无损保留格式），存在拒绝时才按纯文本拼接。
 *
 * @changelog
 * | 版本   | 变更说明                              | 关联                  |
 * | v1.0.0 | 从 generator.ts 拆出，改用 AiSession | REQ: AI 架构改造#3    |
 * | v2.0.0 | 润色风格；分块 diff 逐处取舍          | REQ: AI 体验短板-润色 |
 * | v3.0.0 | 内联 Decoration 标记 diff，原位取舍   | REQ: 润色内联 diff 标记 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { getPolishStyle } from '@/services/ai/commands';
import { recordAiHistory } from '@/services/ai/history';
import { startCommand } from '@/services/ai/generation';
import { createAiSession } from '@/services/ai/session';

import { cleanOutput } from '../commit/clean-output';
import { markdownToPlainText, replaceRangeWithMarkdown } from '../commit/markdown-bridge';
import type { AiModeInput } from '../types';
import { openDiffSession, type DiffSession } from '../ui/diff-decorations';
import { createPolishPopup } from '../ui/polish-popup';
import { clearSelectionHighlight, highlightSelection } from '../ui/selection-highlight';

export function runPolishMode({ ctx, runtime, prompt }: AiModeInput): void {
  const { view, command } = ctx;
  const style = getPolishStyle(prompt.options?.style);
  let diffSession: DiffSession | null = null;
  let revisedMarkdown = '';

  // 高亮本次 AI 操作的目标选区，结束时统一清除
  highlightSelection(view, ctx.from, ctx.to);

  const session = createAiSession(runtime, {
    onDelta: () => popup.setStreaming(),
    onReasoning: () => {
      if (!session.text) popup.setThinking();
    },
    onDone: (full, _info, usage) => {
      revisedMarkdown = cleanOutput(command.insertMode, full);
      const originalPlain = view.state.doc.textBetween(ctx.from, ctx.to, '\n', '\n');
      const revisedPlain = markdownToPlainText(view, revisedMarkdown);
      diffSession = openDiffSession(view, ctx.from, originalPlain, revisedPlain);
      diffSession.onDecisionChange((summary) => popup.setSummary(summary));
      popup.setDone(diffSession.summary());
      popup.setUsage(usage);
      // diff 装饰渲染后会撑高选区内容，重新对齐弹窗到选区实际最后一行下方
      const anchor = diffSession.getEndAnchor();
      if (anchor) popup.placeBelow(anchor);
    },
    onError: (message) => {
      clearSelectionHighlight(view);
      popup.setError(message);
    },
    onCanceled: () => {
      clearSelectionHighlight(view);
      popup.destroy();
    },
  });

  const popup = createPolishPopup({
    view,
    from: ctx.from,
    to: ctx.to,
    styleLabel: style.label,
    onAccept: () => {
      if (!diffSession) return;
      // 先取统计，再应用（accept 会清空装饰状态）
      const summary = diffSession.summary();
      const finalPlain = diffSession.accept();
      // 没有拒绝项时直接用润色结果的 Markdown 写回，无损保留格式；
      // 有拒绝项时按纯文本拼接结果写回（行内格式会退化为纯文本）
      const finalText = summary.rejected === 0 ? revisedMarkdown : finalPlain;
      replaceRangeWithMarkdown(view, ctx.from, ctx.to, finalText);
      clearSelectionHighlight(view);
      recordAiHistory({ id: command.id, label: style.label }, session.text, ctx.selection);
    },
    onReject: () => {
      diffSession?.reject();
      clearSelectionHighlight(view);
      session.cancel();
    },
  });

  void startCommand(session, command, prompt);
}
