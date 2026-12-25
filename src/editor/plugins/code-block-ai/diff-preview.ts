/**
 * 代码块 diff 预览（编辑器内联 diff）
 *
 * AI 生成完代码后，在目标代码块上覆盖一层内联 diff 视图：
 * - 删除的旧代码以红底 + 删除线标注（被删字符），新增代码以绿底 + 蓝色高亮强调具体变更字符
 * - 变更按「变更组（hunk）」划分，每个 hunk 右下角提供「拒绝 / 接受」按钮，可单独处理
 * - 底部悬浮工具条：变更计数 + 上下导航 + 全部拒绝 / 全部接受
 * - 逐组决策后按各组决策重建最终代码，一次性写回代码块；全部拒绝则保持原样
 *
 * 采用「行级 LCS → 变更组 → 配对行内字符级 diff」三级策略，
 * 比纯行级 diff 更能体现「行内局部改动」的语义（例如仅新增注释、仅补全括号等）。
 *
 * @changelog
 * | 版本   | 变更说明                                      | 关联              |
 * | v1.0.0 | 代码块 diff 预览与接受/拒绝写回               | REQ: 代码块 AI 工具栏 |
 * | v1.1.0 | 改为编辑器内联 diff：字符级高亮 + 变更分组 + 行内按钮 + 底部悬浮工具条 | REQ: 代码块 AI 工具栏 |
 * | v1.2.0 | 选区结果先合并回完整代码块，修改行固定按删除后新增展示 | REQ: 代码块 AI Diff 优化 |
 * | v1.2.1 | 低代码块按 Diff 内容临时撑高，关闭后恢复       | REQ: 代码块 AI Diff 优化 |
 * /@changelog
 *
 * @author hhhuilli
 */

import type { EditorView } from '@milkdown/kit/prose/view';

import { useUIStore } from '@/stores/ui-store';
import type { AiCodeTarget } from '@/types/ai';

import { locateCodeBlock, writeCodeBlockContent } from './anchor';

// ---------------------------------------------------------------------------
// diff 数据模型
// ---------------------------------------------------------------------------

/** 字符级 diff 片段 */
type CharOp = { type: 'equal' | 'delete' | 'insert'; text: string };

/** diff 中的一行（变更行附带逐字符标注） */
interface DiffLine {
  /** 行文本（不含换行符） */
  text: string;
  /** 逐字符标注（仅变更行有值） */
  chars: CharOp[];
}

/**
 * 一个变更组（hunk）：连续的删除行与新增行配对。
 * deleted 与 inserted 至少一方非空。
 */
interface DiffHunk {
  /** 在 hunks 数组中的稳定下标（用于决策映射，splice 后仍保持唯一） */
  index: number;
  /** 删除的旧行 */
  deleted: DiffLine[];
  /** 新增的新行 */
  inserted: DiffLine[];
}

/** 行级操作（equal 行用于上下文与最终重建） */
interface LineOperation {
  type: 'equal' | 'delete' | 'insert';
  text: string;
  /** 所属变更组下标；equal 行为 -1 */
  hunkIndex: number;
  /** 变更行对应的完整行数据（含字符级标注）；equal 行为 undefined */
  line?: DiffLine;
}

/** 完整 diff 结果 */
interface DiffResult {
  hunks: DiffHunk[];
  operations: LineOperation[];
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------

/** 每个代码块宿主当前挂载的预览，用于替换预览时恢复临时高度 */
const activePreviews = new WeakMap<HTMLElement, InlineDiffPreview>();

/**
 * 展示代码块内联 diff 预览。
 *
 * @param view - ProseMirror view
 * @param target - 写回锚点
 * @param original - 发起时选中的原始代码片段
 * @param revised - AI 生成的选中片段修订结果
 */
export function showCodeDiffPreview(
  view: EditorView,
  target: AiCodeTarget,
  original: string,
  revised: string,
): void {
  const located = locateCodeBlock(view, target);
  if (!located) {
    useUIStore.getState().addToast({ type: 'warning', message: '未定位到目标代码块，无法预览差异' });
    return;
  }

  // 通过节点位置找到对应的 DOM 元素，作为浮层定位锚点。
  //
  // 代码块被懒加载包装层（createLazyCodeBlockNodeView）包裹：
  // - view.nodeDOM(pos) 返回的是包装层 container（类名 code-block-lazy-*），
  //   真正的 .milkdown-code-block 是它的「子节点」，而非祖先；
  // - 因此仅靠 closest 向上查找会失败。需先向上找、再向下兜底，
  //   并兼容尚未升级的占位态（此时没有 .milkdown-code-block，直接以容器为宿主）。
  const nodeDom = view.nodeDOM(located.pos) as HTMLElement | null;
  const hostEl =
    nodeDom?.closest<HTMLElement>('.milkdown-code-block') ??
    nodeDom?.querySelector<HTMLElement>('.milkdown-code-block') ??
    nodeDom;
  if (!hostEl) {
    useUIStore.getState().addToast({ type: 'warning', message: '未找到代码块元素，无法预览差异' });
    return;
  }

  // 关闭同代码块上已存在的预览，同时恢复其临时高度
  activePreviews.get(hostEl)?.dispose();

  // AI 只改写选区，先在完整代码块中替换该选区，再计算 diff 与写回。
  // 否则接受结果时会把“修订后的片段”误当成“完整代码块”，导致其余代码被覆盖。
  const fullOriginal = located.node.textContent;
  const fullRevised = mergeRevisedSelection(fullOriginal, original, revised, target);
  if (fullRevised === null) {
    useUIStore.getState().addToast({
      type: 'warning',
      message: '无法准确定位原选区，请重新选择代码后再发起 AI 操作',
    });
    return;
  }

  const diff = buildDiff(fullOriginal, fullRevised);
  if (diff.hunks.length === 0) {
    useUIStore.getState().addToast({ type: 'info', message: 'AI 输出与原代码无差异' });
    return;
  }

  const preview = new InlineDiffPreview(hostEl, diff, fullOriginal, (accepted, finalCode) => {
    preview.dispose();
    if (accepted) {
      const ok = writeCodeBlockContent(view, target, finalCode);
      if (!ok) {
        useUIStore.getState().addToast({ type: 'warning', message: '代码块已变化，写回失败' });
      }
    }
  });
  activePreviews.set(hostEl, preview);
  preview.mount();
}

// ---------------------------------------------------------------------------
// diff 计算：选区合并 → 行级 LCS → 变更组 → 配对行内字符级 diff
// ---------------------------------------------------------------------------

/**
 * 把 AI 返回的选区修订结果合并回完整代码块。
 *
 * 新锚点使用精确偏移，并校验偏移处的原文，避免代码块变化后误替换；
 * 旧对话没有偏移时，仅在选中文本唯一出现的情况下回退合并，重复片段不做猜测。
 */
function mergeRevisedSelection(
  fullOriginal: string,
  originalSelection: string,
  revisedSelection: string,
  target: AiCodeTarget,
): string | null {
  const replaceRange = (from: number, to: number) =>
    fullOriginal.slice(0, from) + revisedSelection + fullOriginal.slice(to);

  if (
    target.selectionFrom !== undefined &&
    target.selectionTo !== undefined &&
    target.selectionFrom >= 0 &&
    target.selectionTo >= target.selectionFrom &&
    target.selectionTo <= fullOriginal.length &&
    fullOriginal.slice(target.selectionFrom, target.selectionTo) === originalSelection
  ) {
    return replaceRange(target.selectionFrom, target.selectionTo);
  }

  const firstIndex = fullOriginal.indexOf(originalSelection);
  if (firstIndex < 0) return null;
  const secondIndex = fullOriginal.indexOf(originalSelection, firstIndex + 1);
  if (secondIndex >= 0) return null;
  return replaceRange(firstIndex, firstIndex + originalSelection.length);
}

/** 通用 LCS：把两个序列 diff 为 equal / delete / insert 三类片段 */
function lcsDiff<T>(
  a: T[],
  b: T[],
  equal: (x: T, y: T) => boolean,
): Array<{ type: 'equal' | 'delete' | 'insert'; value: T }> {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = equal(a[i - 1], b[j - 1])
        ? dp[i - 1][j - 1] + 1
        : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }

  const result: Array<{ type: 'equal' | 'delete' | 'insert'; value: T }> = [];
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    if (equal(a[i - 1], b[j - 1])) {
      result.push({ type: 'equal', value: a[i - 1] });
      i--;
      j--;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      result.push({ type: 'delete', value: a[i - 1] });
      i--;
    } else {
      result.push({ type: 'insert', value: b[j - 1] });
      j--;
    }
  }
  while (i > 0) {
    result.push({ type: 'delete', value: a[i - 1] });
    i--;
  }
  while (j > 0) {
    result.push({ type: 'insert', value: b[j - 1] });
    j--;
  }
  return result.reverse();
}

/** 行内字符级 diff：返回逐字符标注，用于「配对行」的局部改动高亮 */
function inlineCharDiff(oldText: string, newText: string): CharOp[] {
  const ops = lcsDiff(Array.from(oldText), Array.from(newText), (x, y) => x === y);
  const merged: CharOp[] = [];
  for (const op of ops) {
    const last = merged[merged.length - 1];
    if (last && last.type === op.type) {
      last.text += op.value;
    } else {
      merged.push({ type: op.type, text: op.value });
    }
  }
  return merged;
}

/**
 * 计算完整 diff：行级 LCS → 变更组 → 配对行内字符级 diff。
 *
 * 相邻的 delete 段 + insert 段合并为一个变更组；组内删除行与新增行
 * 数量相等时按序做行内字符级 diff，使同一行的局部改动呈现为
 * 「删除部分删除线 + 新增字符蓝色高亮」；数量不等（整段增删）时整行渲染。
 */
function buildDiff(original: string, revised: string): DiffResult {
  const oldLines = original.split('\n');
  const newLines = revised.split('\n');

  const lineOps = lcsDiff(oldLines, newLines, (x, y) => x === y);
  const hunks: DiffHunk[] = [];
  const operations: LineOperation[] = [];

  // 按 equal 行切分为若干「变更段」，每段内 delete 行归 deleted、insert 行归 inserted。
  // LCS 对「行内容替换」可能输出 insert 在 delete 之前的顺序，因此这里不依赖
  // 「先删后增」的假设，统一把段内两类行分组，保证配对正确。
  let current: DiffHunk | null = null;

  const flush = () => {
    if (current && (current.deleted.length > 0 || current.inserted.length > 0)) {
      const hunkIndex = hunks.length;
      // LCS 的输出顺序不稳定，统一按“旧行在前、新行在后”重建操作序列，
      // 让修改展示符合红色删除行在上、绿色新增行在下的阅读习惯。
      for (const line of current.deleted) {
        operations.push({ type: 'delete', text: line.text, hunkIndex, line });
      }
      for (const line of current.inserted) {
        operations.push({ type: 'insert', text: line.text, hunkIndex, line });
      }
      hunks.push(current);
    }
    current = null;
  };

  for (const op of lineOps) {
    if (op.type === 'equal') {
      flush();
      operations.push({ type: 'equal', text: op.value, hunkIndex: -1 });
      continue;
    }
    if (!current) {
      current = { index: hunks.length, deleted: [], inserted: [] };
    }
    const line: DiffLine = { text: op.value, chars: [] };
    if (op.type === 'delete') {
      current.deleted.push(line);
    } else {
      current.inserted.push(line);
    }
  }
  flush();

  // 对每个 hunk 做行内字符级配对
  for (const hunk of hunks) {
    const pairCount = Math.min(hunk.deleted.length, hunk.inserted.length);
    for (let k = 0; k < pairCount; k++) {
      const del = hunk.deleted[k];
      const ins = hunk.inserted[k];
      del.chars = inlineCharDiff(del.text, ins.text);
      ins.chars = inlineCharDiff(del.text, ins.text);
    }
    for (let k = pairCount; k < hunk.deleted.length; k++) {
      hunk.deleted[k].chars = [{ type: 'delete', text: hunk.deleted[k].text }];
    }
    for (let k = pairCount; k < hunk.inserted.length; k++) {
      hunk.inserted[k].chars = [{ type: 'insert', text: hunk.inserted[k].text }];
    }
  }

  return { hunks, operations };
}

/**
 * 依据各组决策重建最终代码。
 *
 * @param operations 行级操作序列
 * @param decisions 各变更组决策（下标对应 hunks 顺序，true=接受）
 */
function rebuildCode(operations: LineOperation[], decisions: boolean[]): string {
  const out: string[] = [];
  let i = 0;
  while (i < operations.length) {
    const op = operations[i];
    if (op.type === 'equal') {
      out.push(op.text);
      i++;
      continue;
    }
    // 收集属于同一变更组的 delete/insert 行
    const hunkIndex = op.hunkIndex;
    const deleted: string[] = [];
    const inserted: string[] = [];
    while (i < operations.length && operations[i].type !== 'equal' && operations[i].hunkIndex === hunkIndex) {
      if (operations[i].type === 'delete') deleted.push(operations[i].text);
      else inserted.push(operations[i].text);
      i++;
    }
    const accepted = decisions[hunkIndex] ?? false;
    out.push(...(accepted ? inserted : deleted));
  }
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// 内联 diff 预览视图
// ---------------------------------------------------------------------------

/** 决策回调：accepted 是否写回；finalCode 写回时的最终代码 */
type DecisionCallback = (accepted: boolean, finalCode: string) => void;

/**
 * 内联 diff 预览：覆盖在目标代码块上，展示变更组，提供行内与全局操作。
 */
class InlineDiffPreview {
  /** 覆盖层根元素 */
  private readonly overlay: HTMLElement;
  /** 代码块宿主元素 */
  private readonly hostEl: HTMLElement;
  /** 变更组（动态剔除已决策项） */
  private hunks: DiffHunk[];
  /** 行级操作序列（用于最终重建） */
  private readonly operations: LineOperation[];
  /** 原始代码（用于「全部拒绝」时保持原样） */
  private readonly original: string;
  /** 决策回调 */
  private readonly onDecision: DecisionCallback;
  /** 底部悬浮工具条 */
  private readonly toolbar: HTMLElement;
  /** 各变更组渲染出的 DOM 元素（下标对应初始 hunks 顺序，用于单组决策移除与导航定位） */
  private readonly hunkDoms: HTMLElement[][] = [];
  /** 各变更组的决策结果（下标对应初始 hunks 顺序） */
  private readonly decisions: boolean[];
  /** 当前导航到的变更组下标 */
  private activeIndex = 0;
  /** 变更组计数文本元素 */
  private readonly counterEl: HTMLElement;
  /** 挂载前的行内最小高度，关闭预览时恢复 */
  private readonly originalMinHeight: string;
  /** 是否已销毁，避免重复恢复宿主状态 */
  private disposed = false;

  constructor(
    hostEl: HTMLElement,
    diff: DiffResult,
    original: string,
    onDecision: DecisionCallback,
  ) {
    this.hostEl = hostEl;
    this.hunks = diff.hunks;
    this.operations = diff.operations;
    this.original = original;
    this.onDecision = onDecision;
    this.originalMinHeight = hostEl.style.minHeight;
    this.decisions = new Array<boolean>(diff.hunks.length).fill(false);
    for (let i = 0; i < diff.hunks.length; i++) this.hunkDoms.push([]);

    this.overlay = document.createElement('div');
    this.overlay.className = 'lanismd-code-diff-overlay';

    this.toolbar = document.createElement('div');
    this.toolbar.className = 'lanismd-code-diff-toolbar';

    this.counterEl = document.createElement('span');
    this.counterEl.className = 'lanismd-code-diff-counter';
  }

  mount(): void {
    this.hostEl.style.position = this.hostEl.style.position || 'relative';
    this.hostEl.appendChild(this.overlay);

    this.renderDiff();
    // 工具条作为代码块内部的悬浮元素，挂在 overlay 内（sticky 定位）
    this.overlay.appendChild(this.toolbar);
    this.renderToolbar();
    this.fitHostHeight();
    this.overlay.scrollIntoView({ block: 'nearest' });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.overlay.remove();
    this.hostEl.style.minHeight = this.originalMinHeight;
    if (activePreviews.get(this.hostEl) === this) {
      activePreviews.delete(this.hostEl);
    }
  }

  /**
   * 低代码块临时撑高以展示完整 Diff；超长 Diff 限制在视口高度的 70%，
   * 保留 overlay 内部滚动，避免预览把文档撑得过长。
   */
  private fitHostHeight(): void {
    const viewportLimit = Math.max(160, Math.round(window.innerHeight * 0.7));
    const desiredHeight = Math.min(this.overlay.scrollHeight, viewportLimit);
    this.hostEl.style.minHeight = `${Math.max(this.hostEl.clientHeight, desiredHeight)}px`;
  }

  // -- 渲染变更组 -----------------------------------------------------------

  /**
   * 按 operations 顺序渲染完整行级 diff：keep 行显示原代码上下文，
   * delete 行红底删除线、insert 行绿底蓝色高亮；每个变更组的变更行
   * 渲染完后，紧接插入该组的「拒绝 / 接受」按钮。
   */
  private renderDiff(): void {
    // 当前正在渲染的变更组下标；遇到 equal 行或切换组时收尾上一组的按钮
    let pendingHunkIndex = -1;
    let pendingActions: HTMLElement | null = null;

    const flushActions = () => {
      if (pendingActions) {
        this.overlay.appendChild(pendingActions);
        this.hunkDoms[pendingHunkIndex].push(pendingActions);
        pendingActions = null;
        pendingHunkIndex = -1;
      }
    };

    for (const op of this.operations) {
      if (op.type === 'equal') {
        flushActions();
        this.overlay.appendChild(this.renderKeepLine(op.text));
        continue;
      }

      // 切换到新的变更组：先收尾上一组的按钮
      if (pendingHunkIndex !== op.hunkIndex) {
        flushActions();
        pendingHunkIndex = op.hunkIndex;
        pendingActions = this.renderHunkActions(this.hunks[op.hunkIndex]);
      }

      // 渲染变更行并记录到对应变更组
      const row = this.renderLine(op.type, op.line!);
      this.overlay.appendChild(row);
      this.hunkDoms[op.hunkIndex].push(row);
    }
    flushActions();
  }

  /** 渲染上下文行（原代码，未变更） */
  private renderKeepLine(text: string): HTMLElement {
    const row = document.createElement('div');
    row.className = 'lanismd-code-diff-line is-keep';
    row.textContent = text || ' ';
    return row;
  }

  /** 渲染单行：delete 红底 + 删除线，insert 绿底 + 新增字符蓝色高亮 */
  private renderLine(kind: 'delete' | 'insert', line: DiffLine): HTMLElement {
    const row = document.createElement('div');
    row.className = `lanismd-code-diff-line is-${kind}`;

    if (line.chars.length > 0) {
      for (const op of line.chars) {
        const span = document.createElement('span');
        if (op.type === 'insert') {
          span.className = 'lanismd-code-diff-char is-insert';
        } else if (op.type === 'delete') {
          span.className = 'lanismd-code-diff-char is-delete';
        }
        span.textContent = op.text;
        row.appendChild(span);
      }
    } else {
      row.textContent = line.text || ' ';
    }
    return row;
  }

  /** 渲染单个变更组的「拒绝 / 接受」按钮 */
  private renderHunkActions(hunk: DiffHunk): HTMLElement {
    const actions = document.createElement('div');
    actions.className = 'lanismd-code-diff-hunk-actions';

    const rejectBtn = document.createElement('button');
    rejectBtn.type = 'button';
    rejectBtn.className = 'lanismd-code-diff-btn is-reject';
    rejectBtn.textContent = '拒绝';
    rejectBtn.addEventListener('click', () => this.applyHunk(hunk, false));

    const acceptBtn = document.createElement('button');
    acceptBtn.type = 'button';
    acceptBtn.className = 'lanismd-code-diff-btn is-accept';
    acceptBtn.textContent = '接受';
    acceptBtn.addEventListener('click', () => this.applyHunk(hunk, true));

    actions.appendChild(rejectBtn);
    actions.appendChild(acceptBtn);
    return actions;
  }

  // -- 变更组决策 -----------------------------------------------------------

  /**
   * 处理单个变更组的决策：记录该组结果，从预览移除该组块。
   * 当所有组都决策完毕时，按各组决策重建最终代码并写回。
   */
  private applyHunk(hunk: DiffHunk, accepted: boolean): void {
    const index = this.hunks.indexOf(hunk);
    if (index < 0) return;

    // 记录决策（hunk.index 为稳定下标，splice 后仍指向 decisions 的正确位置）
    this.decisions[hunk.index] = accepted;

    // 移除该变更组渲染出的所有 DOM（变更行 + 按钮）
    for (const el of this.hunkDoms[hunk.index]) el.remove();
    this.hunkDoms[hunk.index] = [];

    this.hunks.splice(index, 1);

    if (this.hunks.length === 0) {
      this.finalize();
    } else {
      if (this.activeIndex >= this.hunks.length) this.activeIndex = 0;
      this.updateCounter();
    }
  }

  /** 全部决策：接受则写回修订版，拒绝则保持原样 */
  private decideAll(accepted: boolean): void {
    this.decisions.fill(accepted);
    this.finalize();
  }

  /** 收尾：重建最终代码并回调 */
  private finalize(): void {
    this.dispose();
    const anyAccepted = this.decisions.some(Boolean);
    const finalCode = anyAccepted ? rebuildCode(this.operations, this.decisions) : this.original;
    this.onDecision(anyAccepted, finalCode);
  }

  // -- 底部悬浮工具条 -------------------------------------------------------

  private renderToolbar(): void {
    this.counterEl.textContent = this.formatCount();
    this.toolbar.appendChild(this.counterEl);

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'lanismd-code-diff-nav';
    prevBtn.innerHTML = NAV_UP;
    prevBtn.title = '上一处变更';
    prevBtn.addEventListener('click', () => this.navigate(-1));

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'lanismd-code-diff-nav';
    nextBtn.innerHTML = NAV_DOWN;
    nextBtn.title = '下一处变更';
    nextBtn.addEventListener('click', () => this.navigate(1));

    this.toolbar.appendChild(prevBtn);
    this.toolbar.appendChild(nextBtn);

    const divider = document.createElement('span');
    divider.className = 'lanismd-code-diff-divider';
    this.toolbar.appendChild(divider);

    const rejectAll = document.createElement('button');
    rejectAll.type = 'button';
    rejectAll.className = 'lanismd-code-diff-btn is-reject';
    rejectAll.textContent = '全部拒绝';
    rejectAll.addEventListener('click', () => this.decideAll(false));

    const acceptAll = document.createElement('button');
    acceptAll.type = 'button';
    acceptAll.className = 'lanismd-code-diff-btn is-accept';
    acceptAll.textContent = '全部接受';
    acceptAll.addEventListener('click', () => this.decideAll(true));

    this.toolbar.appendChild(rejectAll);
    this.toolbar.appendChild(acceptAll);
  }

  private navigate(direction: 1 | -1): void {
    if (this.hunks.length === 0) return;
    this.activeIndex = (this.activeIndex + direction + this.hunks.length) % this.hunks.length;
    const anchor = this.hunkDoms[this.hunks[this.activeIndex].index][0];
    anchor?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  private updateCounter(): void {
    this.counterEl.textContent = this.formatCount();
  }

  private formatCount(): string {
    return `${this.hunks.length} 处变更`;
  }
}

// 导航图标（16x16 上下箭头）
const NAV_UP =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 15 12 9 18 15"/></svg>';
const NAV_DOWN =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>';
