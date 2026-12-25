/**
 * 润色行内 diff 装饰插件（ProseMirror Decoration 版）
 *
 * 润色完成后，不改动文档，直接用 Decoration 在原文位置标记改动：
 * - 删除的原文 -> `Decoration.inline` 红色删除线（文档内真实文本）
 * - 新增的文本 -> `Decoration.widget` 绿色片段（纯视觉，不进文档）
 * - 每处改动末尾 -> `Decoration.widget` 的「接受 / 拒绝」按钮
 *
 * diff 在纯文本层计算（original 为选区纯文本，revised 为润色结果的纯文本），
 * 位置相对 [from, to] 精确映射，因此装饰能稳定落在正文原位。
 * 用户逐处点击接受 / 拒绝，决策保存在 PluginState 并触发重绘；
 * 最终「接受」按决策拼出纯文本结果，交由上层 replaceRangeWithMarkdown 写回。
 *
 * 与旧的 inline-diff.ts（fixed 覆盖层）不同：本实现直接落在编辑器正文内，
 * 随文档滚动、与原文同排版，是真正的「内容内 diff 标记」。
 *
 * @changelog
 * | 版本   | 变更说明                                          | 关联                      |
 * | v1.0.0 | 用 Decoration 内联标记润色改动，原位逐处接受/拒绝 | REQ: 润色内联 diff 标记 |
 * /@changelog
 *
 * @author hhhuilli
 */

import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

export type HunkDecision = 'pending' | 'accepted' | 'rejected';

/** 一处改动：deleted 为被删除原文，inserted 为新增文本 */
export interface DiffHunk {
  /** 删除原文在文档中的起止位置 */
  deletedFrom: number;
  deletedTo: number;
  deleted: string;
  inserted: string;
  decision: HunkDecision;
}

export interface DiffSummary {
  total: number;
  accepted: number;
  rejected: number;
}

interface DiffPluginState {
  hunks: DiffHunk[];
}

/** 通过 meta 触发的状态变更 */
type DiffMeta =
  | { type: 'begin'; hunks: DiffHunk[] }
  | { type: 'set-decision'; index: number; decision: HunkDecision }
  | { type: 'clear' };

type DiffOp = { type: 'keep' | 'delete' | 'insert'; text: string };
type DiffSegment =
  | { kind: 'keep'; text: string }
  | { kind: 'hunk'; deleted: string; inserted: string };

const MERGE_GAP_CHARS = 2;

export const diffDecorationsPluginKey = new PluginKey<DiffPluginState>('lanismd-ai-diff-decorations');

// ---------------------------------------------------------------------------
// 插件
// ---------------------------------------------------------------------------

const diffDecorationsRawPlugin = new Plugin<DiffPluginState>({
  key: diffDecorationsPluginKey,

  state: {
    init(): DiffPluginState {
      return { hunks: [] };
    },
    apply(tr, prev): DiffPluginState {
      const meta = tr.getMeta(diffDecorationsPluginKey) as DiffMeta | undefined;
      if (!meta) {
        // 没有 meta 的文档改动：装饰失效，清空
        if (tr.docChanged && prev.hunks.length > 0) return { hunks: [] };
        return prev;
      }
      switch (meta.type) {
        case 'begin':
          return { hunks: meta.hunks };
        case 'set-decision':
          return {
            hunks: prev.hunks.map((h, i) =>
              i === meta.index ? { ...h, decision: meta.decision } : h,
            ),
          };
        case 'clear':
          return { hunks: [] };
      }
    },
  },

  props: {
    decorations(state) {
      const pluginState = diffDecorationsPluginKey.getState(state);
      if (!pluginState || pluginState.hunks.length === 0) return DecorationSet.empty;
      return buildDecorations(state.doc, pluginState.hunks);
    },
    handleDOMEvents: {
      mousedown(view, event) {
        const target = event.target as HTMLElement | null;
        const btn = target?.closest<HTMLElement>('[data-diff-hunk-index]');
        if (!btn) return false;
        const index = Number(btn.dataset.diffHunkIndex);
        const action = btn.dataset.diffAction as 'accept' | 'reject';
        if (Number.isNaN(index) || !action) return false;
        event.preventDefault();
        event.stopPropagation();
        setHunkDecision(view, index, action === 'accept' ? 'accepted' : 'rejected');
        return true;
      },
    },
  },
});

/** 供 Milkdown 编排注册的插件（$prose 包装） */
export const diffDecorationsPlugin = $prose(() => diffDecorationsRawPlugin);

/** 决策变化监听器：openDiffSession 注册，用于同步弹窗统计 */
type DecisionListener = (hunks: DiffHunk[]) => void;
const decisionListeners = new Set<DecisionListener>();

function setHunkDecision(view: EditorView, index: number, decision: HunkDecision): void {
  const meta: DiffMeta = { type: 'set-decision', index, decision };
  view.dispatch(view.state.tr.setMeta(diffDecorationsPluginKey, meta));
  const state = diffDecorationsPluginKey.getState(view.state);
  if (state) decisionListeners.forEach((l) => l(state.hunks));
}

// ---------------------------------------------------------------------------
// 装饰构建
// ---------------------------------------------------------------------------

function buildDecorations(doc: ProseNode, hunks: DiffHunk[]): DecorationSet {
  const decorations: Decoration[] = [];

  hunks.forEach((hunk, index) => {
    const decided = hunk.decision;

    // 删除的原文：红色删除线（已接受时不显示，表示该文本将被移除）
    if (hunk.deleted && hunk.deletedFrom < hunk.deletedTo) {
      if (decided !== 'accepted') {
        const cls =
          decided === 'rejected'
            ? 'lanismd-ai-diff-deleted lanismd-ai-diff-deleted-restored'
            : 'lanismd-ai-diff-deleted';
        decorations.push(Decoration.inline(hunk.deletedFrom, hunk.deletedTo, { class: cls }));
      }
    }

    // 新增文本：绿色 widget 片段（已拒绝时不显示；已接受时保留绿色下划线样式）
    if (hunk.inserted && decided !== 'rejected') {
      const span = document.createElement('span');
      span.className =
        decided === 'accepted'
          ? 'lanismd-ai-diff-inserted lanismd-ai-diff-inserted-accepted'
          : 'lanismd-ai-diff-inserted';
      span.textContent = hunk.inserted;
      // 放在删除文本之后（删除文本结束位置），side 默认 0，位于按钮之前
      decorations.push(Decoration.widget(hunk.deletedTo, span, { side: 0 }));
    }

    // 接受 / 拒绝按钮：放在新增文本之后（side: 1 使其排在新增文本 widget 之后）
    decorations.push(Decoration.widget(hunk.deletedTo, createHunkControls(index, decided), { side: 1 }));
  });

  return DecorationSet.create(doc, decorations);
}

const ICON_ACCEPT =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
const ICON_REJECT =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

function createHunkControls(index: number, decision: HunkDecision): HTMLElement {
  const controls = document.createElement('span');
  controls.className = 'lanismd-ai-diff-controls';
  controls.contentEditable = 'false';
  controls.appendChild(createControlButton(ICON_ACCEPT, '接受此处', 'accept', index, decision));
  controls.appendChild(createControlButton(ICON_REJECT, '拒绝此处', 'reject', index, decision));
  return controls;
}

function createControlButton(
  icon: string,
  title: string,
  variant: 'accept' | 'reject',
  index: number,
  decision: HunkDecision,
): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `lanismd-ai-diff-control lanismd-ai-diff-control-${variant}`;
  btn.title = title;
  btn.innerHTML = icon;
  btn.dataset.diffHunkIndex = String(index);
  btn.dataset.diffAction = variant;
  const active = decision === (variant === 'accept' ? 'accepted' : 'rejected');
  if (active) btn.dataset.active = 'true';
  return btn;
}

// ---------------------------------------------------------------------------
// 会话入口
// ---------------------------------------------------------------------------

/** 当前活动会话（供外部读写最终结果、统计） */
export interface DiffSession {
  /** 读回最新决策并应用结果（清除装饰，返回按决策拼出的纯文本） */
  accept: () => string;
  /** 拒绝全部（清除装饰，不写回） */
  reject: () => void;
  /** 销毁装饰（不写回） */
  destroy: () => void;
  /** 改动处统计（从最新 state 读取） */
  summary: () => DiffSummary;
  /** 注册决策变化回调（返回解绑函数） */
  onDecisionChange: (listener: (summary: DiffSummary) => void) => () => void;
  /** 返回最后一个改动处按钮的 DOM（供弹窗对齐到选区实际最后一行） */
  getEndAnchor: () => HTMLElement | null;
}

/**
 * 打开润色 diff：计算纯文本 diff，在原文位置挂载装饰。
 *
 * 注意：本函数不改动文档，装饰只是视觉覆盖。
 * original / revised 均为纯文本，original 必须与文档 [from, to] 的 textBetween 一致，
 * 才能保证位置映射精确。
 */
export function openDiffSession(
  view: EditorView,
  from: number,
  original: string,
  revised: string,
): DiffSession {
  const segments = buildSegments(computeDiff(original, revised));

  // 逐段映射：deleted 的文档位置 = from + 原文累计偏移
  const hunks: DiffHunk[] = [];
  let offset = 0;
  for (const seg of segments) {
    if (seg.kind === 'keep') {
      offset += seg.text.length;
      continue;
    }
    hunks.push({
      deletedFrom: from + offset,
      deletedTo: from + offset + seg.deleted.length,
      deleted: seg.deleted,
      inserted: seg.inserted,
      decision: 'pending',
    });
    offset += seg.deleted.length;
  }

  // 注入装饰状态（不修改文档）
  view.dispatch(
    view.state.tr.setMeta(diffDecorationsPluginKey, {
      type: 'begin',
      hunks,
    } satisfies DiffMeta),
  );

  return {
    accept: () => {
      const current = readHunks(view);
      const text = composeResult(current);
      clear(view);
      return text;
    },
    reject: () => clear(view),
    destroy: () => clear(view),
    summary: () => summaryOf(readHunks(view)),
    onDecisionChange: (listener) => {
      const wrapped: DecisionListener = (list) => listener(summaryOf(list));
      decisionListeners.add(wrapped);
      return () => decisionListeners.delete(wrapped);
    },
    getEndAnchor: () => {
      const hunks = readHunks(view);
      if (hunks.length === 0) return null;
      const lastIndex = hunks.length - 1;
      const btn = view.dom.querySelector<HTMLElement>(
        `[data-diff-hunk-index="${lastIndex}"]`,
      );
      return btn?.closest<HTMLElement>('.lanismd-ai-diff-controls') ?? btn;
    },
  };
}

function readHunks(view: EditorView): DiffHunk[] {
  return diffDecorationsPluginKey.getState(view.state)?.hunks ?? [];
}

function clear(view: EditorView): void {
  view.dispatch(
    view.state.tr.setMeta(diffDecorationsPluginKey, { type: 'clear' } satisfies DiffMeta),
  );
}

/** 待定视为接受；拒绝处取原文 */
function composeResult(hunks: DiffHunk[]): string {
  let text = '';
  for (const h of hunks) text += h.decision === 'rejected' ? h.deleted : h.inserted;
  return text;
}

function summaryOf(hunks: DiffHunk[]): DiffSummary {
  return {
    total: hunks.length,
    accepted: hunks.filter((h) => h.decision === 'accepted').length,
    rejected: hunks.filter((h) => h.decision === 'rejected').length,
  };
}

// ---------------------------------------------------------------------------
// diff 算法（基于 LCS，中文逐字、英文按词、空白标点独立）
// ---------------------------------------------------------------------------

function buildSegments(ops: DiffOp[]): DiffSegment[] {
  const raw: DiffSegment[] = [];
  for (const op of ops) {
    const last = raw[raw.length - 1];
    if (op.type === 'keep') {
      raw.push({ kind: 'keep', text: op.text });
    } else if (last && last.kind === 'hunk') {
      if (op.type === 'delete') last.deleted += op.text;
      else last.inserted += op.text;
    } else {
      raw.push(
        op.type === 'delete'
          ? { kind: 'hunk', deleted: op.text, inserted: '' }
          : { kind: 'hunk', deleted: '', inserted: op.text },
      );
    }
  }

  const merged: DiffSegment[] = [];
  for (let i = 0; i < raw.length; i++) {
    const seg = raw[i];
    const prev = merged[merged.length - 1];
    const next = raw[i + 1];
    const isShortGap =
      seg.kind === 'keep' &&
      prev?.kind === 'hunk' &&
      next?.kind === 'hunk' &&
      seg.text.length <= MERGE_GAP_CHARS &&
      !seg.text.includes('\n');
    if (isShortGap && prev.kind === 'hunk' && next.kind === 'hunk') {
      prev.deleted += seg.text + next.deleted;
      prev.inserted += seg.text + next.inserted;
      i++;
      continue;
    }
    if (seg.kind === 'hunk' && prev?.kind === 'hunk') {
      prev.deleted += seg.deleted;
      prev.inserted += seg.inserted;
      continue;
    }
    merged.push({ ...seg });
  }
  return merged;
}

function computeDiff(original: string, revised: string): DiffOp[] {
  const oldTokens = tokenize(original);
  const newTokens = tokenize(revised);
  const lcs = longestCommonSubsequence(oldTokens, newTokens);

  const ops: DiffOp[] = [];
  let oldIdx = 0;
  let newIdx = 0;
  for (const token of lcs) {
    while (oldIdx < oldTokens.length && oldTokens[oldIdx] !== token) {
      pushOp(ops, 'delete', oldTokens[oldIdx++]);
    }
    while (newIdx < newTokens.length && newTokens[newIdx] !== token) {
      pushOp(ops, 'insert', newTokens[newIdx++]);
    }
    pushOp(ops, 'keep', token);
    oldIdx++;
    newIdx++;
  }
  while (oldIdx < oldTokens.length) pushOp(ops, 'delete', oldTokens[oldIdx++]);
  while (newIdx < newTokens.length) pushOp(ops, 'insert', newTokens[newIdx++]);
  return ops;
}

function pushOp(ops: DiffOp[], type: DiffOp['type'], text: string): void {
  const last = ops[ops.length - 1];
  if (last && last.type === type) last.text += text;
  else ops.push({ type, text });
}

function isAsciiWordChar(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function tokenize(text: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < text.length) {
    if (isAsciiWordChar(text.charCodeAt(i))) {
      let j = i;
      while (j < text.length && isAsciiWordChar(text.charCodeAt(j))) j++;
      tokens.push(text.slice(i, j));
      i = j;
    } else {
      tokens.push(text[i]);
      i++;
    }
  }
  return tokens;
}

function longestCommonSubsequence(a: string[], b: string[]): string[] {
  const m = a.length;
  const n = b.length;
  if (m * n > 1000000) return approximateLCS(a, b);

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }

  const result: string[] = [];
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1]) {
      result.push(a[i - 1]);
      i--;
      j--;
    } else if (dp[i - 1][j] > dp[i][j - 1]) {
      i--;
    } else {
      j--;
    }
  }
  return result.reverse();
}

function approximateLCS(a: string[], b: string[]): string[] {
  const result: string[] = [];
  let j = 0;
  for (let i = 0; i < a.length && j < b.length; i++) {
    const idx = b.indexOf(a[i], j);
    if (idx !== -1) {
      result.push(a[i]);
      j = idx + 1;
    }
  }
  return result;
}
