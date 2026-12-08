/**
 * 块拖拽时跟随指针的卡片
 *
 * 卡片复制原块的 DOM，放在编辑器容器内以继承正文样式，完整显示块内容。
 * 由运行时渲染成 SVG 的块（文本绘图、画板）以及画布类媒体不复制内容，改用
 * 「类型图标 + 名称」的简洁卡片，避免副本丢失主题变量后变成黑底黑字。
 * 放下与取消时卡片移动到目标位置后淡出；系统开启「减少动态效果」时跳过动画。
 *
 * @changelog
 * | 版本   | 变更说明               | 关联                                               |
 * | v1.0.0 | 初始实现：跟随指针的拖拽卡片 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * | v1.1.0 | 运行时渲染成 SVG 的块（文本绘图/画板）改用类型卡片 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * /@changelog
 *
 * @author hhhuilli
 */

import type { Point } from './drop-target';

/** 卡片内容相对原块的内边距，与样式保持一致 */
const PAD_X = 8;
const PAD_Y = 4;

/** 放置后高亮的持续时间（含淡出），与样式动画一致 */
const FLASH_MS = 600;

const ROOT_CLASS = 'lanismd-block-handle-drag-preview';

/**
 * 复制后内容不可信的块。
 *
 * 粘贴板式的块（图片、视频）复制后是空白；文本绘图（Mermaid）与画板由运行时渲染成
 * SVG，配色写在运行时生成的样式里、依赖编辑区根元素的主题变量，副本拿不到这些变量，
 * 节点会被填成黑色。这些块改用「类型图标 + 名称」的简洁卡片。
 */
const OPAQUE_SELECTOR =
  'canvas, iframe, video, [data-type="board-block"], [data-type="mermaid-block"], .lanismd-mermaid-block';

export interface DragPreviewOptions {
  /** 编辑器容器（.milkdown），卡片挂在其中以继承正文样式 */
  host: HTMLElement;
  sourceEl: HTMLElement;
  sourceRect: DOMRect;
  handleEl: HTMLElement;
  pointer: Point;
  kind: { icon: string; label: string };
}

export interface DragPreview {
  move: (point: Point) => void;
  setCopy: (copy: boolean) => void;
  /** 移动到目标矩形左上角并淡出，动画结束后 resolve */
  settleTo: (rect: DOMRect | null, duration: number) => Promise<void>;
  destroy: () => void;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** 复制原块 DOM，去掉选中态与 id，列表项连同列表外壳一起复制以保留项目符号 */
function cloneBlock(sourceEl: HTMLElement): HTMLElement {
  const clone = sourceEl.cloneNode(true) as HTMLElement;
  clone.classList.remove('ProseMirror-selectednode');
  clone.removeAttribute('id');
  clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));

  const parent = sourceEl.parentElement;
  if (sourceEl.tagName === 'LI' && parent && (parent.tagName === 'UL' || parent.tagName === 'OL')) {
    const list = parent.cloneNode(false) as HTMLElement;
    list.appendChild(clone);
    return list;
  }
  return clone;
}

function buildSimpleCard(kind: DragPreviewOptions['kind']): HTMLElement {
  const card = document.createElement('div');
  card.className = `${ROOT_CLASS}__simple`;
  const icon = document.createElement('span');
  icon.className = `${ROOT_CLASS}__simple-icon`;
  icon.innerHTML = kind.icon;
  const label = document.createElement('span');
  label.textContent = kind.label;
  card.append(icon, label);
  return card;
}

function buildBody(options: DragPreviewOptions): HTMLElement {
  const body = document.createElement('div');
  body.className = `${ROOT_CLASS}__body`;
  body.style.width = `${options.sourceRect.width + PAD_X * 2}px`;

  const isOpaque =
    options.sourceEl.matches(OPAQUE_SELECTOR) || !!options.sourceEl.querySelector(OPAQUE_SELECTOR);
  if (isOpaque) {
    body.appendChild(buildSimpleCard(options.kind));
    return body;
  }
  // 带 ProseMirror 类名才能命中正文的排版样式；挂在 view.dom 之后，不影响按类名查找编辑器
  const content = document.createElement('div');
  content.className = `ProseMirror ${ROOT_CLASS}__content`;
  content.appendChild(cloneBlock(options.sourceEl));
  body.appendChild(content);
  return body;
}

/** 复制手柄放在卡片左侧，相对位置与拖拽开始时一致 */
function buildHandle(options: DragPreviewOptions, origin: Point): HTMLElement {
  const handleRect = options.handleEl.getBoundingClientRect();
  const handle = options.handleEl.cloneNode(true) as HTMLElement;
  handle.removeAttribute('style');
  handle.removeAttribute('draggable');
  handle.classList.add(`${ROOT_CLASS}__handle`);
  handle.style.left = `${handleRect.left - origin.x}px`;
  handle.style.top = `${handleRect.top - origin.y}px`;
  return handle;
}

export function createDragPreview(options: DragPreviewOptions): DragPreview {
  const { sourceRect, pointer } = options;
  // 卡片左上角（含内边距）在视口中的位置，以及指针在卡片内的抓取偏移
  const origin = { x: sourceRect.left - PAD_X, y: sourceRect.top - PAD_Y };
  const grab = { x: pointer.x - origin.x, y: pointer.y - origin.y };

  const root = document.createElement('div');
  root.className = ROOT_CLASS;
  root.setAttribute('aria-hidden', 'true');

  const body = buildBody(options);
  const badge = document.createElement('span');
  badge.className = `${ROOT_CLASS}__copy`;
  badge.textContent = '+';
  root.append(buildHandle(options, origin), body, badge);
  options.host.appendChild(root);

  const place = (x: number, y: number) => {
    root.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  };
  place(origin.x, origin.y);

  return {
    move(point) {
      place(point.x - grab.x, point.y - grab.y);
    },
    setCopy(copy) {
      root.classList.toggle('is-copy', copy);
    },
    settleTo(rect, duration) {
      if (!rect || prefersReducedMotion()) return Promise.resolve();
      root.style.setProperty('--lanismd-drag-settle-duration', `${duration}ms`);
      root.classList.add('is-settling');
      place(rect.left - PAD_X, rect.top - PAD_Y);
      // transitionend 在元素被遮挡或样式被覆盖时可能不触发，用定时器收尾
      return new Promise((resolve) => window.setTimeout(resolve, duration));
    },
    destroy() {
      root.remove();
    },
  };
}

/** 放置完成后在块上短暂高亮 */
export function flashDroppedBlock(rect: DOMRect): void {
  if (rect.width <= 0 || rect.height <= 0) return;
  const flash = document.createElement('div');
  flash.className = 'lanismd-block-handle-drop-flash';
  Object.assign(flash.style, {
    left: `${rect.left - 4}px`,
    top: `${rect.top - 2}px`,
    width: `${rect.width + 8}px`,
    height: `${rect.height + 4}px`,
  });
  document.body.appendChild(flash);
  window.setTimeout(() => flash.remove(), FLASH_MS + 100);
}
