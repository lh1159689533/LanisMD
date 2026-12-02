/**
 * Mermaid Block - 悬浮工具栏
 *
 * 在 Mermaid 块上方显示操作按钮：
 * - 预览状态：放大 / 编辑 / PNG / SVG / 删除
 * - 编辑状态：预览 / PNG / SVG / 删除（放大按钮隐藏，图表尚未定稿）
 *
 * 预览状态下 hover 时显示，编辑状态下始终显示
 *
 * @changelog
 * | 版本   | 变更说明                                   | 关联                       |
 * | v1.0.0 | 初始实现：编辑 / PNG / SVG / 删除          | -                          |
 * | v1.1.0 | 新增「放大」按钮，编辑态隐藏               | FEAT: 文本绘图/导图/画板导出 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { ICONS, CSS_PREFIX, type MermaidBlockState } from './types';

// ---------------------------------------------------------------------------
// 工具栏创建
// ---------------------------------------------------------------------------

/** 工具栏回调 */
export interface ToolbarCallbacks {
  onToggleEdit: () => void;
  /** 放大查看：在遮罩层中全屏查看图表 */
  onPreview: () => void;
  onExportPng: () => void;
  onExportSvg: () => void;
  onDelete: () => void;
}

/**
 * 创建悬浮工具栏 DOM
 */
export function createToolbar(callbacks: ToolbarCallbacks): HTMLElement {
  const toolbar = document.createElement('div');
  toolbar.className = `${CSS_PREFIX}-toolbar`;

  // 放大查看按钮
  const zoomBtn = document.createElement('button');
  zoomBtn.className = `${CSS_PREFIX}-toolbar-btn ${CSS_PREFIX}-toolbar-btn-zoom`;
  zoomBtn.type = 'button';
  zoomBtn.innerHTML = `<span class="${CSS_PREFIX}-toolbar-icon">${ICONS.zoom}</span><span class="${CSS_PREFIX}-toolbar-label">放大</span>`;
  zoomBtn.title = '放大查看';
  zoomBtn.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    callbacks.onPreview();
  });

  // 编辑/预览按钮
  const toggleBtn = document.createElement('button');
  toggleBtn.className = `${CSS_PREFIX}-toolbar-btn ${CSS_PREFIX}-toolbar-btn-toggle`;
  toggleBtn.type = 'button';
  toggleBtn.innerHTML = `<span class="${CSS_PREFIX}-toolbar-icon">${ICONS.edit}</span><span class="${CSS_PREFIX}-toolbar-label">编辑</span>`;
  toggleBtn.title = '编辑 Mermaid 代码';
  toggleBtn.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    callbacks.onToggleEdit();
  });

  // PNG 导出按钮
  const pngBtn = document.createElement('button');
  pngBtn.className = `${CSS_PREFIX}-toolbar-btn`;
  pngBtn.type = 'button';
  pngBtn.innerHTML = `<span class="${CSS_PREFIX}-toolbar-icon">${ICONS.png}</span><span class="${CSS_PREFIX}-toolbar-label">PNG</span>`;
  pngBtn.title = '导出为 PNG';
  pngBtn.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    callbacks.onExportPng();
  });

  // SVG 导出按钮
  const svgBtn = document.createElement('button');
  svgBtn.className = `${CSS_PREFIX}-toolbar-btn`;
  svgBtn.type = 'button';
  svgBtn.innerHTML = `<span class="${CSS_PREFIX}-toolbar-icon">${ICONS.svg}</span><span class="${CSS_PREFIX}-toolbar-label">SVG</span>`;
  svgBtn.title = '导出为 SVG';
  svgBtn.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    callbacks.onExportSvg();
  });

  // 删除按钮
  const deleteBtn = document.createElement('button');
  deleteBtn.className = `${CSS_PREFIX}-toolbar-btn ${CSS_PREFIX}-toolbar-btn-delete`;
  deleteBtn.type = 'button';
  deleteBtn.innerHTML = `<span class="${CSS_PREFIX}-toolbar-icon">${ICONS.delete}</span><span class="${CSS_PREFIX}-toolbar-label">删除</span>`;
  deleteBtn.title = '删除此块';
  deleteBtn.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    callbacks.onDelete();
  });

  toolbar.appendChild(zoomBtn);
  toolbar.appendChild(toggleBtn);
  toolbar.appendChild(pngBtn);
  toolbar.appendChild(svgBtn);
  toolbar.appendChild(deleteBtn);

  return toolbar;
}

/**
 * 更新工具栏状态（编辑/预览按钮文字和图标）
 */
export function updateToolbarState(toolbar: HTMLElement, state: MermaidBlockState): void {
  // 放大查看只对已定稿的预览有意义
  const zoomBtn = toolbar.querySelector(`.${CSS_PREFIX}-toolbar-btn-zoom`);
  if (zoomBtn instanceof HTMLElement) {
    zoomBtn.hidden = state === 'editing';
  }

  const toggleBtn = toolbar.querySelector(`.${CSS_PREFIX}-toolbar-btn-toggle`);
  if (!toggleBtn) return;

  if (state === 'editing') {
    toggleBtn.innerHTML = `<span class="${CSS_PREFIX}-toolbar-icon">${ICONS.preview}</span><span class="${CSS_PREFIX}-toolbar-label">预览</span>`;
    toggleBtn.setAttribute('title', '预览图表');
    toolbar.classList.add('is-editing');
  } else {
    toggleBtn.innerHTML = `<span class="${CSS_PREFIX}-toolbar-icon">${ICONS.edit}</span><span class="${CSS_PREFIX}-toolbar-label">编辑</span>`;
    toggleBtn.setAttribute('title', '编辑 Mermaid 代码');
    toolbar.classList.remove('is-editing');
  }
}
