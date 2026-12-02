/**
 * Mermaid Block - 放大查看
 *
 * 点击预览区中的图表时，把内联 SVG 克隆一份交给图片预览层，以全屏遮罩放大查看：
 * - 进入预览前光标是放大镜，退出后恢复
 * - 复用图片预览层的滚轮缩放 / 拖拽平移 / 适应窗口 / 实际尺寸，任意倍率下矢量清晰
 *
 * 为什么不转成图片再预览：Mermaid（htmlLabels）把节点文字画在 foreignObject 里，
 * 转成 <img> 后 foreignObject 依赖的页面 CSS 与字体全部失效，文字会错位或消失。
 * 克隆原件挂到遮罩层里，样式与字体照常生效，缩放也不失真。
 *
 * @changelog
 * | 版本   | 变更说明                                       | 关联                                    |
 * | v1.0.0 | 初始实现：预览态单击放大查看，接入图片预览层     | FEAT: 文本绘图/导图/画板导出            |
 * | v1.0.1 | 修复放大后样式丢失：改为重写 id 而非删除；加底板 | FEAT: 文本绘图/导图/画板导出            |
 * /@changelog
 *
 * @author hhhuilli
 */

import { resolveBackgroundColor } from '@/utils/diagram-export';
import { showImagePreview } from '../image-preview';
import { CSS_PREFIX } from './types';

/** 克隆节点上需要清掉的原始尺寸样式，交给外层容器接管 */
const SIZED_STYLE_KEYS = ['width', 'height', 'max-width', 'max-height', 'min-width'] as const;

/** 放大层中图表四周的留白（px），与编辑器内预览区的观感保持一致 */
const ZOOM_PADDING = 24;

/** 克隆节点 id 的后缀，避免与编辑器中的原图重名 */
const ZOOM_ID_SUFFIX = '-zoom';

/** 没有 viewBox 时的兜底尺寸 */
const FALLBACK_SIZE = { width: 800, height: 600 };

/**
 * 读取 SVG 的逻辑尺寸
 *
 * Mermaid 输出为 width="100%" + viewBox，脱离原容器后按 viewBox 取尺寸最稳。
 */
export function readSvgSize(svg: SVGSVGElement): { width: number; height: number } {
  const viewBox = svg
    .getAttribute('viewBox')
    ?.split(/[\s,]+/)
    .map(Number);
  const width = viewBox?.[2];
  const height = viewBox?.[3];
  if (width && height && Number.isFinite(width) && Number.isFinite(height)) {
    return { width, height };
  }
  const fallbackWidth = Number.parseFloat(svg.getAttribute('width') ?? '');
  const fallbackHeight = Number.parseFloat(svg.getAttribute('height') ?? '');
  if (Number.isFinite(fallbackWidth) && Number.isFinite(fallbackHeight)) {
    return { width: fallbackWidth, height: fallbackHeight };
  }
  return FALLBACK_SIZE;
}

/**
 * 把克隆树里的 id 统一换成新前缀
 *
 * Mermaid 的 <style> 全部以 `#<svgId> .node rect` 这种 id 选择器限定作用域，
 * 箭头也通过 `url(#<svgId>_xxx-pointEnd)` 引用 marker。直接删 id 会让样式全部失效
 * （矩形回落为黑色填充、连线无描边），保留原 id 又会和编辑器里的原图重名，
 * 因此对属性值与 <style> 文本做同一套替换。
 */
function rescopeIds(clone: SVGSVGElement): void {
  const oldId = clone.id;
  if (!oldId) return;
  // 负向前瞻避免 mermaid-render-1 误伤 mermaid-render-12
  const pattern = new RegExp(`${oldId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![0-9])`, 'g');
  const replacement = `${oldId}${ZOOM_ID_SUFFIX}`;

  [clone, ...Array.from(clone.querySelectorAll('*'))].forEach((el) => {
    Array.from(el.attributes).forEach((attr) => {
      if (attr.value.includes(oldId))
        el.setAttribute(attr.name, attr.value.replace(pattern, replacement));
    });
    if (el.tagName.toLowerCase() === 'style' && el.textContent) {
      el.textContent = el.textContent.replace(pattern, replacement);
    }
  });
}

/**
 * 复制图表 SVG，去掉会与容器冲突的尺寸约束，并包一层与编辑器同色的底板
 *
 * 预览遮罩是深色的，Mermaid 浅色主题的连线与文字直接放上去几乎看不清，
 * 底板让放大后的观感与编辑器内保持一致。
 */
function cloneSvg(
  svg: SVGSVGElement,
  background: string,
): { container: HTMLDivElement; size: { width: number; height: number } } {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const svgSize = readSvgSize(clone);

  rescopeIds(clone);
  clone.setAttribute('width', String(svgSize.width));
  clone.setAttribute('height', String(svgSize.height));
  clone.style.display = 'block';
  SIZED_STYLE_KEYS.forEach((key) => clone.style.removeProperty(key));

  const container = document.createElement('div');
  container.className = `${CSS_PREFIX}-zoom`;
  container.style.padding = `${ZOOM_PADDING}px`;
  container.style.background = background;
  container.appendChild(clone);

  // 预览层按 natural 尺寸布局与缩放，需把留白计入
  const size = {
    width: svgSize.width + ZOOM_PADDING * 2,
    height: svgSize.height + ZOOM_PADDING * 2,
  };
  return { container, size };
}

/**
 * 以放大查看的方式打开图表
 *
 * @param svg 预览区中的图表根节点
 * @param trigger 触发元素，用于展开 / 收起动画定位
 * @returns 无法放大时返回 false
 */
export function openMermaidPreview(svg: SVGSVGElement | null, trigger: Element): boolean {
  if (!svg) return false;

  const { container, size } = cloneSvg(svg, resolveBackgroundColor(trigger));
  if (size.width <= 0 || size.height <= 0) return false;

  // 展开动画锚点优先用图表自身（图表常窄于预览容器，用容器会把图拉扁），
  // 图表不在可视区时退回触发元素
  const anchor = isMeasurable(svg) ? svg : trigger;

  showImagePreview({
    items: [{ source: anchor, vector: container, name: '文本绘图', natural: size }],
    index: 0,
  });
  return true;
}

/** 元素是否已在页面上完成排版 */
function isMeasurable(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}
