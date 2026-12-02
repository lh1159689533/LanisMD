/**
 * Table Block - 导出与快照
 *
 * 把编辑器中的表格转为独立 SVG 快照，同一份快照既可写成 SVG，也可光栅化为 PNG，
 * 放大查看同样复用它：
 * - 以页面中已排版的表格为测量依据，单元格底色 / 边框 / 文字 / 图片逐一转为原生图元，
 *   不使用 foreignObject（WebKit 会污染 canvas，且脱离页面后样式丢失）
 * - 快照期间在编辑器根节点挂上 TABLE_SNAPSHOT_CLASS，屏蔽行列选中与悬停底色；
 *   类名挂在 ProseMirror 视图之外，不会触发 DOMObserver 重新解析文档
 *
 * @changelog
 * | 版本   | 变更说明                         | 关联                     |
 * | v1.0.0 | 初始实现：表格快照与 PNG / SVG 导出 | FEAT: 表格放大/导出/删除 |
 * /@changelog
 *
 * @author hhhuilli
 */

import {
  DiagramExportError,
  exportDiagram,
  resolveBackgroundColor,
  serializeSvg,
  snapshotHtmlContent,
  svgToPngBytes,
  type DiagramExportFormat,
} from '@/utils/diagram-export';

import { TABLE_SNAPSHOT_CLASS } from './types';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** 快照四周留白（px）；合并边框模型下外框有一半落在表格盒子之外，需留出空间 */
const SNAPSHOT_PADDING = 16;

/** 导出默认文件名中的类型名 */
const EXPORT_LABEL = '表格';

/** 表格快照 */
export interface TableSnapshot {
  svg: SVGSVGElement;
  width: number;
  height: number;
  background: string;
}

/**
 * 生成表格的独立 SVG 快照（含底色）。
 *
 * @throws DiagramExportError 表格未完成排版（如不可见）时抛出
 */
export function createTableSnapshot(table: HTMLTableElement): TableSnapshot {
  const root = table.closest('.milkdown-editor-root');
  // 测量为同步过程，类名挂上到移除之间不会发生绘制，用户无感知
  root?.classList.add(TABLE_SNAPSHOT_CLASS);
  try {
    return buildSnapshot(table);
  } finally {
    root?.classList.remove(TABLE_SNAPSHOT_CLASS);
  }
}

function buildSnapshot(table: HTMLTableElement): TableSnapshot {
  const rect = table.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    throw new DiagramExportError('表格尚未完成排版，无法生成图片');
  }

  const width = Math.ceil(rect.width + SNAPSHOT_PADDING * 2);
  const height = Math.ceil(rect.height + SNAPSHOT_PADDING * 2);
  // 底色写进 SVG 本身：暗色主题的浅色文字在透明底的查看器里不可读
  const background = resolveBackgroundColor(table);

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));

  const backgroundRect = document.createElementNS(SVG_NS, 'rect');
  backgroundRect.setAttribute('width', String(width));
  backgroundRect.setAttribute('height', String(height));
  backgroundRect.setAttribute('fill', background);
  svg.appendChild(backgroundRect);

  // 以表格左上角为原点：横向滚动只平移排版矩形，不影响相对位置，滚出可视区的列照常输出
  const toUser = (x: number, y: number) =>
    new DOMPoint(x - rect.left + SNAPSHOT_PADDING, y - rect.top + SNAPSHOT_PADDING);
  svg.appendChild(snapshotHtmlContent(table, toUser, { includeBorders: true }));

  return { svg, width, height, background };
}

/**
 * 导出表格为 PNG 或 SVG。用户取消保存时静默返回。
 *
 * 快照在 render 的同步阶段生成，保证此时表格仍挂在页面上。
 */
export async function exportTable(
  table: HTMLTableElement,
  format: DiagramExportFormat,
): Promise<void> {
  await exportDiagram({
    label: EXPORT_LABEL,
    format,
    render: async () => {
      const snapshot = createTableSnapshot(table);
      if (format === 'svg') return serializeSvg(snapshot.svg);
      const { svg, width, height, background } = snapshot;
      return svgToPngBytes(svg, { width, height, scale: 2, background });
    },
  });
}
