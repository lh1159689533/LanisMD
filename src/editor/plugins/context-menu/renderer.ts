/**
 * 通用右键菜单渲染器
 *
 * 提供统一的菜单 DOM 构建、定位与关闭处理，供以下调用方复用，避免重复实现：
 * - ai-edit：编辑器默认右键菜单（剪切/复制/粘贴/全选 + AI 操作）
 * - image-block：图片专属右键菜单（编辑/对齐/删除）
 * - block-handle：块手柄菜单（类型切换网格/在下方插入/删除）
 *
 * @changelog
 * | 版本   | 变更说明                                   | 关联                                                  |
 * | v1.0.0 | 初始实现：统一右键菜单渲染                 | REQ: 20261104-node-context-menu TECH: 节点右键菜单      |
 * | v1.1.0 | 新增：菜单项支持 hover 展开的子菜单         | REQ: 20261120-block-handle-menu TECH: 块手柄操作菜单    |
 * | v1.2.0 | 新增：斜杠命令风格子菜单；菜单内滚动不关闭  | REQ: 20261120-block-handle-menu TECH: 块手柄操作菜单    |
 * | v1.3.0 | 新增：图标网格项、关闭回调、斜杠子菜单嵌套  | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化      |
 * | v1.4.0 | 支持忽略指定锚点元素的外部点击               | REQ: 20261126-block-handle-ux TECH: 块手柄体验优化      |
 * /@changelog
 *
 * @author hhhuilli
 */

/** 菜单项定义 */
export interface ContextMenuItem {
  label: string;
  icon?: string;
  /** 分隔线标记 */
  separator?: boolean;
  /** 是否禁用 */
  disabled?: boolean;
  /** 是否为当前激活项（如当前对齐方式，右侧显示勾选标记） */
  active?: boolean;
  /** 危险操作（如删除，红色显示） */
  danger?: boolean;
  /** 点击回调（存在 children 时不会执行） */
  action?: () => void;
  /** 子菜单项；存在时本项仅作为 hover 展开入口 */
  children?: ContextMenuItem[];
  /**
   * 子菜单渲染风格：
   * - default：紧凑列表（小图标 + 文字）
   * - slash：与斜杠命令菜单一致（彩色方块大图标 + 右侧 Markdown 语法提示）
   */
  submenuVariant?: 'default' | 'slash';
  /** 右侧 Markdown 语法提示：slash 风格子菜单展示在右侧，网格项展示在悬停提示中 */
  markdown?: string;
  /** 名称下方的说明文字，仅 slash 风格子菜单展示 */
  description?: string;
  /**
   * 图标网格：存在时本项渲染为一组仅含图标的按钮（如块类型切换），
   * 本项 label 只作为无障碍名称，单元格的 label 显示在悬停提示中。
   */
  grid?: ContextMenuItem[];
}

/** showContextMenu 的可选配置 */
export interface ShowContextMenuOptions {
  /** 菜单关闭时回调（无论是点击菜单项、点击外部、Esc 还是滚动导致的关闭） */
  onClose?: () => void;
  /**
   * 这些元素上的 mousedown 不算「点击外部」。
   * 用于菜单锚点（如块手柄）：锚点上的按下可能是拖拽起点，由锚点自己决定如何关闭。
   */
  ignoreOutsideClick?: HTMLElement[];
}

/** 当前显示的右键菜单（全局唯一） */
let activeMenu: HTMLElement | null = null;
/** 当前菜单注册的全局监听清理函数 */
let cleanupListeners: (() => void) | null = null;
/** 当前菜单的关闭回调 */
let activeOnClose: (() => void) | null = null;

/** 关闭当前活跃的右键菜单，解除它注册的全局监听并触发关闭回调 */
export function closeActiveMenu(): void {
  if (activeMenu) {
    activeMenu.remove();
    activeMenu = null;
  }
  cleanupListeners?.();
  cleanupListeners = null;

  // 先置空再调用，防止回调里再次关闭菜单导致重入
  const onClose = activeOnClose;
  activeOnClose = null;
  onClose?.();
}

/**
 * 绑定菜单项的执行动作：先关闭菜单再执行。
 *
 * 用 mousedown 而非 click，并阻止默认行为，避免编辑器失焦导致选区丢失。
 */
function bindAction(el: HTMLElement, item: ContextMenuItem): void {
  if (item.disabled || !item.action) return;
  el.addEventListener('mousedown', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    closeActiveMenu();
    item.action!();
  });
}

/** 右侧展开箭头（与 board-block 菜单保持一致的字形） */
const SUBMENU_ARROW =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>';

/**
 * 构建斜杠命令风格的菜单项。
 *
 * 直接复用斜杠菜单的类名（milkdown-slash-*），图标尺寸、悬停底色、语法提示
 * 胶囊与斜杠菜单保持同一套样式来源，后续调整斜杠菜单时这里自动跟随。
 */
function createSlashStyleItem(item: ContextMenuItem): HTMLElement {
  if (item.separator) {
    const sep = document.createElement('div');
    sep.className = 'milkdown-slash-separator';
    return sep;
  }

  const hasChildren = !!item.children?.length;
  // 带嵌套子菜单的项用 div：button 内不允许嵌套可交互元素
  const el = document.createElement(hasChildren ? 'div' : 'button');
  if (el instanceof HTMLButtonElement) el.type = 'button';
  el.className = 'milkdown-slash-item lanismd-context-menu-slash-item';

  const iconSpan = document.createElement('span');
  iconSpan.className = 'milkdown-slash-icon';
  iconSpan.innerHTML = item.icon ?? '';
  el.appendChild(iconSpan);

  const info = document.createElement('div');
  info.className = 'milkdown-slash-info';
  const labelSpan = document.createElement('span');
  labelSpan.className = 'milkdown-slash-label';
  labelSpan.textContent = item.label;
  info.appendChild(labelSpan);
  if (item.description) {
    const descSpan = document.createElement('span');
    descSpan.className = 'milkdown-slash-desc';
    descSpan.textContent = item.description;
    info.appendChild(descSpan);
  }
  el.appendChild(info);

  if (hasChildren) {
    const arrow = document.createElement('span');
    arrow.className = 'milkdown-slash-arrow';
    arrow.innerHTML = SUBMENU_ARROW;
    el.appendChild(arrow);
    attachNestedSubmenu(el, item.children!);
    return el;
  }

  if (item.markdown) {
    const markdownSpan = document.createElement('span');
    markdownSpan.className = 'milkdown-slash-markdown';
    markdownSpan.textContent = item.markdown;
    el.appendChild(markdownSpan);
  }

  bindAction(el, item);
  return el;
}

/** 鼠标离开嵌套子菜单父项后延迟隐藏的时长，给斜向移入子菜单留出余量 */
const NESTED_HIDE_DELAY = 150;
/** 嵌套子菜单与父项、视口边缘的间距 */
const NESTED_GAP = 4;
const VIEWPORT_MARGIN = 8;

/**
 * 给斜杠风格菜单项挂载 hover 展开的嵌套子菜单（如「提示块」的五种类型）。
 *
 * 父级斜杠子菜单可滚动（overflow-y: auto），绝对定位的后代会被裁剪，
 * 因此嵌套子菜单使用 fixed 定位，在 hover 时按父项矩形计算位置。
 * 嵌套子菜单仍是父项的 DOM 后代：移入时父项保持 :hover，外部点击判定也不会误关。
 */
function attachNestedSubmenu(parent: HTMLElement, children: ContextMenuItem[]): void {
  const nested = document.createElement('div');
  nested.className = 'lanismd-context-menu-nested lanismd-context-menu-submenu--slash';
  children.forEach((child) => nested.appendChild(createSlashStyleItem(child)));
  parent.appendChild(nested);

  let hideTimer: number | undefined;

  const position = () => {
    const rect = parent.getBoundingClientRect();
    const width = nested.offsetWidth;
    const height = nested.offsetHeight;
    let left = rect.right + NESTED_GAP;
    if (left + width > window.innerWidth - VIEWPORT_MARGIN) left = rect.left - width - NESTED_GAP;
    const top = Math.min(rect.top - NESTED_GAP, window.innerHeight - height - VIEWPORT_MARGIN);
    nested.style.left = `${Math.max(VIEWPORT_MARGIN, left)}px`;
    nested.style.top = `${Math.max(VIEWPORT_MARGIN, top)}px`;
  };

  parent.addEventListener('mouseenter', () => {
    window.clearTimeout(hideTimer);
    if (nested.style.display === 'block') return;
    nested.style.display = 'block';
    position();
  });
  parent.addEventListener('mouseleave', () => {
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      nested.style.display = '';
    }, NESTED_HIDE_DELAY);
  });
}

/** 构建图标网格：每个单元格是仅含图标的按钮，名称与语法提示放在悬停提示中 */
function createGrid(item: ContextMenuItem): HTMLElement {
  const grid = document.createElement('div');
  grid.className = 'lanismd-context-menu-grid';
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', item.label);

  item.grid!.forEach((cell) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lanismd-context-menu-grid-item';
    btn.innerHTML = cell.icon ?? '';
    btn.title = cell.markdown ? `${cell.label}  ${cell.markdown}` : cell.label;
    btn.setAttribute('aria-label', cell.label);
    if (cell.active) {
      btn.classList.add('lanismd-context-menu-grid-item-active');
      btn.setAttribute('aria-pressed', 'true');
    }
    if (cell.disabled) btn.disabled = true;
    bindAction(btn, cell);
    grid.appendChild(btn);
  });

  return grid;
}

/**
 * 构建单个菜单项。
 *
 * 带子菜单的父项用 div 而非 button：button 内不允许嵌套可交互元素，
 * 否则子菜单里的按钮在部分浏览器下无法触发点击事件。
 */
function createMenuItem(item: ContextMenuItem): HTMLElement {
  if (item.separator) {
    const sep = document.createElement('div');
    sep.className = 'lanismd-context-menu-separator';
    return sep;
  }
  if (item.grid?.length) return createGrid(item);

  const hasChildren = !!item.children?.length;
  const el = document.createElement(hasChildren ? 'div' : 'button');
  el.className = 'lanismd-context-menu-item';
  if (item.disabled) {
    el.classList.add('lanismd-context-menu-item-disabled');
    if (el instanceof HTMLButtonElement) el.disabled = true;
  }
  if (item.active) {
    el.classList.add('lanismd-context-menu-item-active');
  }
  if (item.danger) {
    el.classList.add('lanismd-context-menu-item-danger');
  }
  if (!hasChildren && el instanceof HTMLButtonElement) {
    el.type = 'button';
  }

  if (item.icon) {
    const iconSpan = document.createElement('span');
    iconSpan.className = 'lanismd-context-menu-icon';
    iconSpan.innerHTML = item.icon;
    el.appendChild(iconSpan);
  }

  const labelSpan = document.createElement('span');
  labelSpan.textContent = item.label;
  el.appendChild(labelSpan);

  if (hasChildren) {
    el.classList.add('lanismd-context-menu-item--submenu');

    const arrow = document.createElement('span');
    arrow.className = 'lanismd-context-menu-arrow';
    arrow.innerHTML = SUBMENU_ARROW;
    el.appendChild(arrow);

    const submenu = document.createElement('div');
    submenu.className = 'lanismd-context-menu-submenu';
    const slashStyle = item.submenuVariant === 'slash';
    if (slashStyle) submenu.classList.add('lanismd-context-menu-submenu--slash');
    item.children!.forEach((child) =>
      submenu.appendChild(slashStyle ? createSlashStyleItem(child) : createMenuItem(child)),
    );
    el.appendChild(submenu);
  } else {
    bindAction(el, item);
  }

  return el;
}

/**
 * 校正子菜单位置：右侧空间不足时翻到左侧，底部溢出时向上对齐。
 *
 * 子菜单默认 display:none，必须先临时显示才能量到尺寸。
 */
function adjustSubmenus(menu: HTMLElement): void {
  const submenus = menu.querySelectorAll<HTMLElement>('.lanismd-context-menu-submenu');
  submenus.forEach((submenu) => {
    const parent = submenu.parentElement;
    if (!parent) return;

    submenu.style.display = 'block';
    submenu.style.visibility = 'hidden';
    const width = submenu.offsetWidth;
    const height = submenu.offsetHeight;
    const parentRect = parent.getBoundingClientRect();

    if (parentRect.right + width > window.innerWidth - 8) {
      submenu.style.left = 'auto';
      submenu.style.right = '100%';
    }
    if (parentRect.top + height > window.innerHeight - 8) {
      submenu.style.top = 'auto';
      submenu.style.bottom = '-4px';
    }

    submenu.style.display = '';
    submenu.style.visibility = '';
  });
}

/**
 * 在指定坐标显示右键菜单
 *
 * @param items 菜单项（含分隔线）；为空时不显示
 * @param x 视口横坐标（clientX）
 * @param y 视口纵坐标（clientY）
 * @param options 可选配置，如关闭回调
 */
export function showContextMenu(
  items: ContextMenuItem[],
  x: number,
  y: number,
  options: ShowContextMenuOptions = {},
): void {
  closeActiveMenu();
  if (items.length === 0) return;
  activeOnClose = options.onClose ?? null;

  const menu = document.createElement('div');
  menu.className = 'lanismd-context-menu';
  items.forEach((item) => menu.appendChild(createMenuItem(item)));

  // 定位菜单（position: fixed 已在 CSS 中设置）
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;

  document.body.appendChild(menu);
  activeMenu = menu;

  // 延迟调整位置确保在视口内
  requestAnimationFrame(() => {
    const rect = menu.getBoundingClientRect();
    if (rect.right > window.innerWidth - 8) {
      menu.style.left = `${window.innerWidth - rect.width - 8}px`;
    }
    if (rect.bottom > window.innerHeight - 8) {
      menu.style.top = `${Math.max(8, window.innerHeight - rect.height - 8)}px`;
    }
    adjustSubmenus(menu);
  });

  // 点击其他位置关闭；锚点元素上的按下交给调用方处理（可能是拖拽起点）
  function handleOutsideClick(ev: MouseEvent) {
    const target = ev.target as Node | null;
    if (target && menu.contains(target)) return;
    if (target && options.ignoreOutsideClick?.some((el) => el === target || el.contains(target))) {
      return;
    }
    closeActiveMenu();
  }

  // Escape 键关闭
  function handleEscape(ev: KeyboardEvent) {
    if (ev.key === 'Escape') closeActiveMenu();
  }

  // 滚动时关闭（菜单自身的滚动除外，如可滚动的长子菜单）
  function handleScroll(ev: Event) {
    if (menu.contains(ev.target as Node)) return;
    closeActiveMenu();
  }

  function cleanup() {
    document.removeEventListener('mousedown', handleOutsideClick, true);
    document.removeEventListener('keydown', handleEscape);
    document.removeEventListener('scroll', handleScroll, true);
  }

  // 延迟绑定，避免当前事件立刻触发；绑定前菜单已被关闭或替换则跳过，防止监听泄漏
  requestAnimationFrame(() => {
    if (activeMenu !== menu) return;
    document.addEventListener('mousedown', handleOutsideClick, true);
    document.addEventListener('keydown', handleEscape);
    document.addEventListener('scroll', handleScroll, true);
    cleanupListeners = cleanup;
  });
}
