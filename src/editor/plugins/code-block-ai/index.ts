/**
 * 代码块 AI 工具栏（CodeMirror 扩展）
 *
 * 代码块内部是独立的 CodeMirror 6 实例，其选区与 ProseMirror 选区彼此隔离，
 * 因此「选中代码后出现 AI 工具栏」必须在 CodeMirror 层实现，无法复用
 * ProseMirror 的 tooltip-toolbar。
 *
 * 交互形态沿用正文 tooltip 的 AI 入口：悬浮工具栏展示 AI 图标 + 下拉箭头，
 * 悬停/点击展开子菜单（生成注释 / 解释代码 / 代码纠错 / 代码格式化）。
 * 点击动作后：把选中代码作为参考内容加入 AI 对话、预填内置指令、打开对话面板。
 *
 * 写回（注释/纠错/格式化）在回复完成后触发 diff 预览，确认后写回对应代码块；
 * 「解释代码」复用对话的 explain 动作，只展示、不写回。
 *
 * @changelog
 * | 版本   | 变更说明                                      | 关联              |
 * | v1.0.0 | 代码块选区 AI 工具栏与动作分发                | REQ: 代码块 AI 工具栏 |
 * | v1.1.0 | 锚点记录选区偏移，支持片段结果安全合并回完整代码块 | REQ: 代码块 AI Diff 优化 |
 * | v1.2.0 | 选区非空期间工具栏常驻，鼠标移开仅收起子菜单不再隐藏工具栏 | REQ: 代码块 AI 工具栏常驻 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { EditorView } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import type { EditorView as PMView } from '@milkdown/kit/prose/view';

import { aiIconSvg } from '@/constants/ai-icon';
import { useAiChatStore } from '@/stores/ai-chat-store';
import { useEditorStore } from '@/stores/editor-store';
import { useFileStore } from '@/stores/file-store';
import { useSettingsStore } from '@/stores/settings-store';
import { useUIStore } from '@/stores/ui-store';
import type { AiChatActionId, AiCodeTarget } from '@/types/ai';

import { buildCodeTarget } from './anchor';

// ---------------------------------------------------------------------------
// 图标（16x16 lucide 风格，与 tooltip AI 下拉一致）
// ---------------------------------------------------------------------------

/** 下拉箭头 */
const ARROW_ICON =
  '<svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="6 9 12 15 18 9"/></svg>';

// ---------------------------------------------------------------------------
// 常量
// ---------------------------------------------------------------------------

/** 代码块 AI 动作：id 对应对话快捷操作，writeback 标记是否需要写回代码块 */
interface CodeBlockAiAction {
  id: AiChatActionId;
  label: string;
  writeback: boolean;
}

/** 下拉动作项（解释复用 explain，其余为代码写回动作） */
const CODE_BLOCK_ACTIONS: CodeBlockAiAction[] = [
  {
    id: 'code-comment',
    label: '注释',
    writeback: true,
  },
  {
    id: 'explain',
    label: '解释',
    writeback: false,
  },
  {
    id: 'code-fix',
    label: '纠错',
    writeback: true,
  },
  {
    id: 'code-format',
    label: '格式化',
    writeback: true,
  },
];

// ---------------------------------------------------------------------------
// 状态
// ---------------------------------------------------------------------------

/** 每个 CM 实例各自的工具栏实例（随 CM view 销毁） */
const toolbarByView = new WeakMap<EditorView, CodeBlockAiToolbar>();

/** 清除所有已挂载的工具栏（编辑器切换文档等场景兜底） */
function clearAllToolbars(): void {
  // WeakMap 无法遍历，改由 toolbar 自身在 CM destroy 时自清理；
  // 此处仅处理「悬浮到 body 上的子菜单」残留。
  document.querySelectorAll('.lanismd-code-ai-submenu').forEach((el) => el.remove());
  document.querySelectorAll('.lanismd-code-ai-toolbar').forEach((el) => el.remove());
}

// ---------------------------------------------------------------------------
// 工具栏（DOM 浮层）
// ---------------------------------------------------------------------------

class CodeBlockAiToolbar {
  /** 所属的 CodeMirror view */
  private readonly cmView: EditorView;
  /** 工具栏根元素（挂到 body，fixed 定位） */
  private readonly el: HTMLDivElement;
  /** AI 图标按钮 */
  private readonly aiBtn: HTMLButtonElement;
  /** 下拉箭头 */
  private readonly arrow: HTMLSpanElement;
  /** 当前展开的子菜单 */
  private submenu: HTMLElement | null = null;
  /** 隐藏定时器 */
  private hideTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(cmView: EditorView) {
    this.cmView = cmView;

    this.el = document.createElement('div');
    this.el.className = 'lanismd-code-ai-toolbar';
    this.el.addEventListener('mousedown', (e) => e.preventDefault());

    this.aiBtn = document.createElement('button');
    this.aiBtn.type = 'button';
    this.aiBtn.className = 'lanismd-code-ai-btn';
    this.aiBtn.innerHTML = aiIconSvg(16);
    this.aiBtn.title = 'AI 助手';

    this.arrow = document.createElement('span');
    this.arrow.className = 'lanismd-code-ai-arrow';
    this.arrow.innerHTML = ARROW_ICON;

    this.el.appendChild(this.aiBtn);
    this.el.appendChild(this.arrow);

    this.bindEvents();
  }

  /** 是否处于可见状态 */
  get visible(): boolean {
    return this.el.isConnected;
  }

  /** 显示工具栏（定位到选区上方） */
  show(): void {
    this.cancelHide();
    if (!this.el.isConnected) document.body.appendChild(this.el);
    this.position();
  }

  /** 隐藏工具栏（延迟，给用户移动到子菜单的时间） */
  hide(delay = 0): void {
    if (this.submenu) return;
    this.cancelHide();
    const doHide = () => {
      if (this.submenu?.matches(':hover')) return;
      this.el.remove();
    };
    if (delay > 0) {
      this.hideTimer = setTimeout(doHide, delay);
    } else {
      doHide();
    }
  }

  /** 销毁工具栏与子菜单 */
  destroy(): void {
    this.cancelHide();
    this.closeSubmenu();
    this.el.remove();
  }

  private cancelHide(): void {
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }

  /** 依据选区定位工具栏 */
  private position(): void {
    const { state } = this.cmView;
    const { from, to } = state.selection.main;
    if (from === to) return;

    // 优先定位到选区头部对应的屏幕坐标
    const headCoords = this.cmView.coordsAtPos(from);
    const anchorEl = this.cmView.dom;
    const fallback = anchorEl.getBoundingClientRect();

    const top = headCoords ? headCoords.top : fallback.top;
    const left = headCoords ? headCoords.left : fallback.left;

    this.el.style.top = `${top - 40}px`;
    this.el.style.left = `${left}px`;
  }

  private bindEvents(): void {
    // 主体（AI 图标）：点击直接执行第一个动作（生成注释）？否——保持与 tooltip 一致：
    // 点击主体展开子菜单更直观（代码块场景无「默认动作」语义）。
    this.aiBtn.addEventListener('click', () => this.toggleSubmenu());

    this.arrow.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleSubmenu();
    });

    this.aiBtn.addEventListener('mouseenter', () => this.showSubmenu());
    this.arrow.addEventListener('mouseenter', () => this.showSubmenu());

    // 鼠标离开工具栏区域后仅延迟收起子菜单；
    // 工具栏本身在选区非空期间保持显示，由选区清空/失焦时统一隐藏
    this.el.addEventListener('mouseleave', () => {
      this.hideTimer = setTimeout(() => {
        if (this.submenu?.matches(':hover')) return;
        this.closeSubmenu();
      }, 120);
    });
  }

  private toggleSubmenu(): void {
    if (this.submenu) this.closeSubmenu();
    else this.showSubmenu();
  }

  private showSubmenu(): void {
    if (this.submenu) return;
    const submenu = document.createElement('div');
    submenu.className = 'lanismd-code-ai-submenu';

    for (const action of CODE_BLOCK_ACTIONS) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'lanismd-code-ai-submenu-item';
      item.innerHTML = `<span>${action.label}</span>`;
      item.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.run(action);
        this.destroy();
      });
      submenu.appendChild(item);
    }

    submenu.addEventListener('mouseleave', () => {
      setTimeout(() => {
        if (!submenu.matches(':hover')) {
          // 只收起子菜单，工具栏随选区存续保持显示
          this.closeSubmenu();
        }
      }, 120);
    });

    document.body.appendChild(submenu);
    this.submenu = submenu;

    // 定位到工具栏下方
    requestAnimationFrame(() => {
      const btnRect = this.el.getBoundingClientRect();
      const menuRect = submenu.getBoundingClientRect();
      let top = btnRect.bottom + 4;
      let left = btnRect.left;
      // 底部溢出时翻转到上方
      if (top + menuRect.height > window.innerHeight) {
        top = btnRect.top - menuRect.height - 4;
      }
      // 右侧溢出时向左收
      if (left + menuRect.width > window.innerWidth) {
        left = window.innerWidth - menuRect.width - 8;
      }
      submenu.style.top = `${top}px`;
      submenu.style.left = `${Math.max(8, left)}px`;
    });
  }

  private closeSubmenu(): void {
    if (this.submenu) {
      this.submenu.remove();
      this.submenu = null;
    }
  }

  /** 执行某个动作：取选中代码，加入对话并预填指令 */
  private run(action: CodeBlockAiAction): void {
    const { state } = this.cmView;
    const { from, to } = state.selection.main;
    if (from === to) return;

    const code = state.sliceDoc(from, to);
    if (!code.trim()) return;

    const pmView = useEditorStore.getState().wysiwygView as PMView | null;
    const file = useFileStore.getState().currentFile;

    // 写回动作：采集代码块锚点；解释动作无需锚点
    let codeTarget = null;
    if (action.writeback && pmView) {
      codeTarget = buildCodeTarget(pmView, code, file?.filePath ?? null, { from, to });
      if (!codeTarget) {
        useUIStore.getState().addToast({ type: 'info', message: '未定位到所属代码块，请重试' });
        return;
      }
    }

    attachCodeAction(code, action, file?.fileName ?? '未命名', file?.filePath ?? null, codeTarget);
  }
}

// ---------------------------------------------------------------------------
// 动作发起（与对话桥接）
// ---------------------------------------------------------------------------

/**
 * 把选中代码作为参考内容加入 AI 对话，并按动作预填指令后打开对话面板。
 *
 * 写回动作会把代码块锚点（AiCodeTarget）写入附件的 codeTarget 字段，
 * 并把动作 id 写入草稿的 actionId（发送时由输入区读取），供回复完成后
 * 触发 diff 预览定位使用。
 */
function attachCodeAction(
  code: string,
  action: CodeBlockAiAction,
  fileName: string,
  filePath: string | null,
  codeTarget: AiCodeTarget | null,
): void {
  const { ensureActive, addAttachment, setDraftInput, setDraftActionId, setHistoryOpen } =
    useAiChatStore.getState();
  const id = ensureActive();
  addAttachment(id, {
    id: crypto.randomUUID(),
    kind: 'selection',
    fileName,
    filePath,
    content: code,
    ...(codeTarget ? { codeTarget } : {}),
  });
  setDraftInput(id, actionInstruction(action));
  setDraftActionId(id, action.id);
  setHistoryOpen(false);
  useUIStore.getState().openAiChat();
}

/** 各动作预填到输入框的内置指令 */
function actionInstruction(action: CodeBlockAiAction): string {
  switch (action.id) {
    case 'code-comment':
      return '请为上面的代码生成中文注释，直接输出带注释的完整代码。';
    case 'explain':
      return '请解释上面的代码做了什么。';
    case 'code-fix':
      return '请检查并修复上面代码中的错误，直接输出修复后的完整代码。';
    case 'code-format':
      return '请格式化上面的代码，直接输出格式化后的完整代码。';
    default:
      return '';
  }
}

// ---------------------------------------------------------------------------
// CM 扩展
// ---------------------------------------------------------------------------

/**
 * 代码块 AI 工具栏扩展。
 * 监听 CodeMirror 选区：存在非空选区时浮出工具栏，清空选区时隐藏。
 */
export function codeBlockAiExtension(): Extension {
  return [
    EditorView.updateListener.of((update) => {
      if (!update.selectionSet && !update.docChanged) return;
      const cmView = update.view;
      const { from, to } = cmView.state.selection.main;
      const hasSelection = from !== to;

      if (hasSelection) {
        if (!isAiEnabled()) return;
        let toolbar = toolbarByView.get(cmView);
        if (!toolbar) {
          toolbar = new CodeBlockAiToolbar(cmView);
          toolbarByView.set(cmView, toolbar);
        }
        toolbar.show();
      } else {
        toolbarByView.get(cmView)?.hide();
      }
    }),
    // 失焦时隐藏工具栏
    EditorView.domEventHandlers({
      blur() {
        // 经 setTimeout 延迟，避免点击工具栏自身触发 blur 立即隐藏
        setTimeout(() => {
          // 若焦点仍在工具栏或子菜单内则不隐藏
          const active = document.activeElement;
          if (
            active?.closest('.lanismd-code-ai-toolbar') ||
            active?.closest('.lanismd-code-ai-submenu')
          ) {
            return;
          }
          clearAllToolbars();
        }, 150);
      },
    }),
  ];
}

/** 检查 AI 功能是否启用 */
function isAiEnabled(): boolean {
  return Boolean(useSettingsStore.getState().config.ai?.enabled);
}
