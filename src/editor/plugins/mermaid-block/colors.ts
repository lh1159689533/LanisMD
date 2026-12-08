/**
 * Mermaid Block - 主题配色解析
 *
 * Mermaid 会把 themeVariables 里的色值直接写进 SVG 的 <style>，因此只能给它
 * 具体颜色（var() 在导出成图片后无法解析）。这里从当前主题的 CSS 变量读取
 * 编辑器底色 / 文字 / 边框，解析成 RGB 后派生出整套图表配色，让节点、子图、
 * 画布与页面底色同源，并随主题自动适配（含 bloom 系的 oklch 色彩空间）。
 *
 * @changelog
 * | 版本   | 变更说明                                 | 关联           |
 * | v1.0.0 | 初始实现：按主题派生 Mermaid 配色         | FEAT: 文本绘图 |
 * /@changelog
 *
 * @author hhhuilli
 */

// ---------------------------------------------------------------------------
// 颜色基础运算
// ---------------------------------------------------------------------------

interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** 限制到 [0, 1] */
function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** 线性分量转 sRGB */
function gammaEncode(value: number): number {
  const v = clamp01(value);
  return v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
}

/** 解析百分比或小数形式的通道值 */
function parseComponent(token: string, scale: number): number | null {
  const isPercent = token.endsWith('%');
  const value = Number.parseFloat(token);
  if (!Number.isFinite(value)) return null;
  return isPercent ? (value / 100) * scale : value;
}

/** OKLCH 转 sRGB（主题里 bloom 系全部使用 oklch 定义） */
function oklchToRgb(lightness: number, chroma: number, hueDeg: number): Rgb {
  const hue = (hueDeg * Math.PI) / 180;
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);

  const lPrime = lightness + 0.3963377774 * a + 0.2158037573 * b;
  const mPrime = lightness - 0.1055613458 * a - 0.0638541728 * b;
  const sPrime = lightness - 0.0894841775 * a - 1.291485548 * b;

  const l = lPrime ** 3;
  const m = mPrime ** 3;
  const s = sPrime ** 3;

  return {
    r: gammaEncode(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) * 255,
    g: gammaEncode(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) * 255,
    b: gammaEncode(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s) * 255,
  };
}

/**
 * 解析 CSS 颜色
 *
 * 只覆盖主题中实际出现的写法：hex、rgb()/rgba()（含空格与百分比写法）、
 * oklch()。无法解析（例如 color-mix()）时返回 null，由调用方回退。
 */
export function parseColor(input: string): Rgb | null {
  const value = input.trim().toLowerCase();
  if (!value || value === 'transparent' || value === 'currentcolor') return null;

  if (value.startsWith('#')) {
    const hex = value.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const expanded = hex
        .slice(0, 3)
        .split('')
        .map((c) => Number.parseInt(c + c, 16));
      if (expanded.some((n) => Number.isNaN(n))) return null;
      return { r: expanded[0], g: expanded[1], b: expanded[2] };
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = Number.parseInt(hex.slice(0, 2), 16);
      const g = Number.parseInt(hex.slice(2, 4), 16);
      const b = Number.parseInt(hex.slice(4, 6), 16);
      if ([r, g, b].some((n) => Number.isNaN(n))) return null;
      return { r, g, b };
    }
    return null;
  }

  const match = value.match(/^([a-z]+)\(([^)]*)\)$/);
  if (!match) return null;

  const fn = match[1];
  const tokens = match[2]
    .split(/[\s,/]+/)
    .map((token) => token.trim())
    .filter(Boolean);

  if (fn === 'rgb' || fn === 'rgba') {
    if (tokens.length < 3) return null;
    const channels = tokens.slice(0, 3).map((token) => parseComponent(token, 255));
    if (channels.some((n) => n === null)) return null;
    return { r: channels[0] as number, g: channels[1] as number, b: channels[2] as number };
  }

  if (fn === 'oklch') {
    if (tokens.length < 3) return null;
    const lightness = parseComponent(tokens[0], 1);
    const chroma = tokens[1] === 'none' ? 0 : Number.parseFloat(tokens[1]);
    const hue = tokens[2] === 'none' ? 0 : Number.parseFloat(tokens[2]);
    if (lightness === null || !Number.isFinite(chroma) || !Number.isFinite(hue)) return null;
    return oklchToRgb(lightness, chroma, hue);
  }

  return null;
}

/** 按比例混合两个颜色（ratio=0 取 a，ratio=1 取 b） */
function mix(a: Rgb, b: Rgb, ratio: number): Rgb {
  return {
    r: a.r + (b.r - a.r) * ratio,
    g: a.g + (b.g - a.g) * ratio,
    b: a.b + (b.b - a.b) * ratio,
  };
}

/** 转 #rrggbb */
function toHex(color: Rgb): string {
  const channel = (value: number) =>
    Math.round(clamp01(value / 255) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${channel(color.r)}${channel(color.g)}${channel(color.b)}`;
}

/** 相对亮度，用于判断深色/浅色主题 */
function relativeLuminance(color: Rgb): number {
  const linear = (value: number) => {
    const s = value / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(color.r) + 0.7152 * linear(color.g) + 0.0722 * linear(color.b);
}

// ---------------------------------------------------------------------------
// 主题变量读取
// ---------------------------------------------------------------------------

/** 读取根节点上的 CSS 变量原始值 */
function readVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** 按优先级取第一个可解析的颜色 */
function pickColor(names: string[]): Rgb | null {
  for (const name of names) {
    const parsed = parseColor(readVar(name));
    if (parsed) return parsed;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 对外接口
// ---------------------------------------------------------------------------

/** 图表配色（全部为可直接内联的具体色值） */
export interface MermaidPalette {
  /** 是否为深色主题（由底色亮度判定，兼容自定义主题） */
  isDark: boolean;
  /** 主题签名，主题变化时用于失效渲染缓存 */
  signature: string;
  /** 画布底色，与页面编辑器底色一致 */
  bg: string;
  /** 正文文字色 */
  text: string;
  /** 标题色（子图标题） */
  heading: string;
  /** 次要文字色 */
  muted: string;
  /** 节点描边 */
  border: string;
  /** 节点底色 */
  surface: string;
  /** 次级节点底色（时序图激活块等） */
  surfaceAlt: string;
  /** 子图底色，几乎与画布同色，只保留极淡的层次 */
  clusterBkg: string;
  /** 连线颜色 */
  line: string;
  /** 注释块底色 */
  noteBg: string;
  /** 字体族（取自主题变量） */
  fontFamily: string;
}

/**
 * 依据当前主题解析图表配色
 *
 * 所有色值都从底色派生：节点/子图只是底色与文字色的低比例混合，
 * 因此换任何主题（sepia、nord、bloom 系、自定义）都不会出现冷灰蓝底
 * 压在暖色页面上的情况。
 */
export function resolveMermaidPalette(): MermaidPalette {
  const bg = pickColor(['--lanismd-editor-bg', '--lanismd-bg-color']) ?? { r: 255, g: 255, b: 255 };
  const text =
    pickColor(['--lanismd-editor-text', '--lanismd-text-color']) ??
    (relativeLuminance(bg) < 0.35 ? { r: 230, g: 232, b: 235 } : { r: 30, g: 41, b: 59 });
  const isDark = relativeLuminance(bg) < 0.35;

  const borderVar =
    pickColor(['--lanismd-editor-border', '--lanismd-border-color']) ?? mix(bg, text, 0.14);
  const muted =
    pickColor(['--lanismd-text-muted', '--lanismd-text-secondary']) ?? mix(text, bg, 0.45);
  const heading = pickColor(['--lanismd-heading-color']) ?? text;
  const accent = pickColor(['--lanismd-accent']) ?? mix(text, bg, 0.2);

  const palette: MermaidPalette = {
    isDark,
    signature: '',
    bg: toHex(bg),
    text: toHex(text),
    heading: toHex(heading),
    muted: toHex(muted),
    border: toHex(mix(borderVar, text, isDark ? 0.08 : 0.12)),
    surface: toHex(mix(bg, text, isDark ? 0.1 : 0.055)),
    surfaceAlt: toHex(mix(bg, text, isDark ? 0.17 : 0.1)),
    clusterBkg: toHex(mix(bg, text, isDark ? 0.05 : 0.03)),
    line: toHex(mix(bg, text, isDark ? 0.52 : 0.5)),
    noteBg: toHex(mix(bg, accent, isDark ? 0.2 : 0.12)),
    fontFamily: readVar('--lanismd-font-sans') || 'sans-serif',
  };

  palette.signature = [
    document.documentElement.className,
    palette.bg,
    palette.text,
    palette.border,
    palette.fontFamily,
  ].join('|');

  return palette;
}
