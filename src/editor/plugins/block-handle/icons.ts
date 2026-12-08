/**
 * 块手柄与块操作菜单使用的 SVG 图标
 *
 * 统一使用 currentColor 的单色线性图标，随主题与 hover 状态自动变色。
 * 手柄上的「当前块类型」和菜单里的类型切换网格共用同一套字形，保证两处一致。
 *
 * @changelog
 * | 版本   | 变更说明                                       | 关联                                                 |
 * | v1.0.0 | 初始实现：手柄、加号与菜单图标                 | REQ: 20261120-block-handle-menu TECH: 块手柄操作菜单 |
 * | v1.1.0 | 移除复制/剪切/副本及转为子项图标               | REQ: 20261120-block-handle-menu TECH: 块手柄操作菜单 |
 * | v1.2.0 | 新增块类型字形；六点改为 2x3；移除加号与转为图标 | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化   |
 * | v1.3.0 | 新增链接字形                                     | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化   |
 * | v1.4.0 | 新增思维导图字形，画板字形改为图形组合           | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化   |
 * /@changelog
 *
 * @author hhhuilli
 */

/** 线性图标的公共开头：24x24 画布，描边跟随 currentColor */
const STROKE_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">';

/** 标题字形：H + 右下角级别数字 */
function headingIcon(level: number): string {
  return (
    `${STROKE_SVG}<path d="M4 6v12M13 6v12M4 12h9"/>` +
    `<text x="16.2" y="20" font-size="9" font-weight="600" font-family="system-ui, sans-serif" fill="currentColor" stroke="none">${level}</text></svg>`
  );
}

/** 六点（2 列 x 3 行）：拖拽抓手 */
export const DRAG_ICON =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>';

/** 在下方插入：加号加一条底线 */
export const INSERT_BELOW_ICON = `${STROKE_SVG}<line x1="12" y1="4" x2="12" y2="14"/><line x1="7" y1="9" x2="17" y2="9"/><line x1="4" y1="20" x2="20" y2="20"/></svg>`;

/** 删除 */
export const DELETE_ICON = `${STROKE_SVG}<polyline points="3 6 5 6 21 6"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>`;

/** 各类块的类型字形，键与 block-type.ts 中的 BlockKindId 一一对应 */
export const BLOCK_TYPE_ICONS = {
  paragraph: `${STROKE_SVG}<path d="M5 5h14M12 5v14"/></svg>`,
  heading1: headingIcon(1),
  heading2: headingIcon(2),
  heading3: headingIcon(3),
  heading4: headingIcon(4),
  heading5: headingIcon(5),
  heading6: headingIcon(6),
  bullet: `${STROKE_SVG}<path d="M10 7h10M10 12h10M10 17h10"/><circle cx="5" cy="7" r="1" fill="currentColor"/><circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="5" cy="17" r="1" fill="currentColor"/></svg>`,
  ordered: `${STROKE_SVG}<path d="M11 7h9M11 12h9M11 17h9"/><text x="3" y="9.5" font-size="7" font-weight="600" font-family="system-ui, sans-serif" fill="currentColor" stroke="none">1</text><text x="3" y="19.5" font-size="7" font-weight="600" font-family="system-ui, sans-serif" fill="currentColor" stroke="none">2</text></svg>`,
  task: `${STROKE_SVG}<rect x="4" y="4" width="16" height="16" rx="3"/><polyline points="8.5 12 11 14.5 15.5 9.5"/></svg>`,
  link: `${STROKE_SVG}<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg>`,
  quote:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M7.2 18C5 18 3.5 16.3 3.5 14c0-3.6 2.4-6.8 5.6-8.5l.9 1.3c-1.9 1.3-3 2.9-3.2 4.4 2 0 3.4 1.4 3.4 3.4S8.8 18 7.2 18Zm9.5 0c-2.2 0-3.7-1.7-3.7-4 0-3.6 2.4-6.8 5.6-8.5l.9 1.3c-1.9 1.3-3 2.9-3.2 4.4 2 0 3.4 1.4 3.4 3.4S18.3 18 16.7 18Z"/></svg>',
  code: `${STROKE_SVG}<polyline points="8 7 3 12 8 17"/><polyline points="16 7 21 12 16 17"/><line x1="14" y1="5" x2="10" y2="19"/></svg>`,
  table: `${STROKE_SVG}<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10"/></svg>`,
  image: `${STROKE_SVG}<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><polyline points="20.5 16 15.5 11.5 6 19.5"/></svg>`,
  math: `${STROKE_SVG}<path d="M18 5H6l6 7-6 7h12"/></svg>`,
  divider: `${STROKE_SVG}<path d="M3 12h18"/><path d="M8 7h8M8 17h8" opacity="0.4"/></svg>`,
  diagram: `${STROKE_SVG}<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/></svg>`,
  toc: `${STROKE_SVG}<path d="M4 6h16M8 12h12M8 18h12"/><circle cx="4.5" cy="12" r="0.6" fill="currentColor"/><circle cx="4.5" cy="18" r="0.6" fill="currentColor"/></svg>`,
  mindmap: `${STROKE_SVG}<rect x="2.5" y="9.5" width="6" height="5" rx="1"/><rect x="15.5" y="2.5" width="6" height="5" rx="1"/><rect x="15.5" y="9.5" width="6" height="5" rx="1"/><rect x="15.5" y="16.5" width="6" height="5" rx="1"/><path d="M8.5 12h2.5c1.2 0 1.6-.8 2-.8M11 12v-7c0-.6.3-.8.8-.8M11 12v7c0 .6.3.8.8.8"/></svg>`,
  board: `${STROKE_SVG}<rect x="3" y="4" width="8" height="8" rx="1.5"/><circle cx="17" cy="8" r="4"/><path d="M4 17.5h7l-3.5 4z"/></svg>`,
  file: `${STROKE_SVG}<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><polyline points="14 3 14 8 19 8"/></svg>`,
  alert: `${STROKE_SVG}<circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="12.5"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
  meta: `${STROKE_SVG}<path d="M8 4H7a2 2 0 0 0-2 2v4l-2 2 2 2v4a2 2 0 0 0 2 2h1M16 4h1a2 2 0 0 1 2 2v4l2 2-2 2v4a2 2 0 0 1-2 2h-1"/></svg>`,
  block: `${STROKE_SVG}<rect x="4" y="4" width="16" height="16" rx="3"/></svg>`,
} as const;
