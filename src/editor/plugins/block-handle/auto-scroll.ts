/**
 * 块拖拽时的边缘自动滚动
 *
 * 指针进入滚动容器上下边缘 48px 内时逐帧滚动，越靠近边缘越快；
 * 指针越出容器时按最大速度滚动。小数位移累积到整像素再写入，避免低速时被取整为 0。
 *
 * @changelog
 * | 版本   | 变更说明               | 关联                                               |
 * | v1.0.0 | 初始实现：自绘块拖拽 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化 |
 * /@changelog
 *
 * @author hhhuilli
 */

/** 触发滚动的边缘宽度 */
const EDGE_SIZE = 48;

/** 最大滚动速度（像素/秒），约每秒 20 行 */
const MAX_SPEED = 560;

/** 单帧最大时间间隔，避免切回标签页时一次滚过头 */
const MAX_FRAME_MS = 50;

export interface AutoScroller {
  /** 用最新指针位置更新滚动速度 */
  update: (y: number) => void;
  stop: () => void;
}

/** 向上查找编辑区的纵向滚动容器 */
export function findScrollContainer(el: HTMLElement): HTMLElement {
  let node = el.parentElement;
  while (node && node !== document.body) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
    node = node.parentElement;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

/** 根据指针到上下边缘的距离计算速度，负数向上 */
function velocityAt(y: number, rect: DOMRect): number {
  const toTop = y - rect.top;
  const toBottom = rect.bottom - y;
  if (toTop < EDGE_SIZE) return -MAX_SPEED * Math.min(1, (EDGE_SIZE - toTop) / EDGE_SIZE);
  if (toBottom < EDGE_SIZE) return MAX_SPEED * Math.min(1, (EDGE_SIZE - toBottom) / EDGE_SIZE);
  return 0;
}

export function createAutoScroller(container: HTMLElement): AutoScroller {
  let pointerY: number | null = null;
  let frame = 0;
  let lastTime = 0;
  let carry = 0;

  const step = (time: number) => {
    frame = 0;
    if (pointerY === null) return;
    const speed = velocityAt(pointerY, container.getBoundingClientRect());
    if (speed === 0) return;

    const elapsed = lastTime ? Math.min(time - lastTime, MAX_FRAME_MS) : 16;
    lastTime = time;
    carry += (speed * elapsed) / 1000;
    const delta = Math.trunc(carry);
    if (delta !== 0) {
      carry -= delta;
      container.scrollTop += delta;
    }
    frame = requestAnimationFrame(step);
  };

  return {
    update(y) {
      pointerY = y;
      if (frame || velocityAt(y, container.getBoundingClientRect()) === 0) return;
      lastTime = 0;
      carry = 0;
      frame = requestAnimationFrame(step);
    },
    stop() {
      pointerY = null;
      cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}
