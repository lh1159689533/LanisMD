/**
 * 技能 ZIP 包导入：解析包含 SKILL.md 的技能包，提取指令与附带文本文件
 *
 * 常见技能包结构：
 * ```
 * my-skill/
 *   SKILL.md
 *   references/guide.md
 *   scripts/run.py
 *   assets/logo.png   // 二进制资源无法内联到提示词，跳过
 * ```
 * 支持 ZIP 根目录或任意层级包含 SKILL.md；包内有多个 SKILL.md 时各自作为一个技能。
 *
 * @changelog
 * | 版本   | 变更说明                       | 关联         |
 * | v1.0.0 | 初始实现：ZIP 技能包解析与导入 | REQ: AI 技能 |
 * /@changelog
 *
 * @author hhhuilli
 */

import JSZip from 'jszip';

import type { AiSkillFile } from '@/types/ai';

import { parseSkillMarkdown, type ParsedSkill } from './skills';

/** ZIP 包最大体积（字节），防止误选超大压缩包 */
export const MAX_SKILL_ZIP_BYTES = 10 * 1024 * 1024;
/** 单个附带文件最多保留的字符数 */
export const MAX_SKILL_FILE_CHARS = 20_000;
/** 所有附带文件合计最多保留的字符数 */
export const MAX_SKILL_FILES_CHARS = 50_000;
/** 单个技能最多保留的附带文件数 */
export const MAX_SKILL_FILES = 40;

const SKILL_ENTRY_RE = /(^|\/)skill\.md$/i;

/** 二进制文件扩展名：无法作为文本发送给模型，导入时跳过 */
const BINARY_EXT_RE =
  /\.(png|jpe?g|gif|webp|bmp|ico|tiff?|avif|pdf|zip|gz|tgz|bz2|xz|7z|rar|tar|mp3|mp4|mov|avi|mkv|wav|flac|ogg|woff2?|ttf|otf|eot|docx?|xlsx?|pptx?|exe|dll|so|dylib|bin|class|jar|wasm)$/i;

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

/** 文件是否为 ZIP 包 */
export function isZipFile(file: File): boolean {
  return /\.zip$/i.test(file.name) || /zip/i.test(file.type);
}

/** 归档元数据、版本控制目录与隐藏文件不参与导入 */
function isIgnoredPath(path: string): boolean {
  return path
    .split('/')
    .some(
      (segment) =>
        !segment || segment === '__MACOSX' || segment === 'Thumbs.db' || segment.startsWith('.'),
    );
}

/** SKILL.md 所在的目录前缀，根目录为空串 */
function rootDir(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index + 1);
}

/** 读取文本文件内容；二进制或非 UTF-8 文件返回 null */
async function readTextEntry(entry: JSZip.JSZipObject): Promise<string | null> {
  const bytes = await entry.async('uint8array');
  // 含 NUL 字节的一律按二进制处理
  if (bytes.includes(0)) return null;
  try {
    return utf8Decoder.decode(bytes);
  } catch {
    return null;
  }
}

/** 收集某个技能根目录下除 SKILL.md 之外的文本文件 */
async function collectSkillFiles(
  entries: JSZip.JSZipObject[],
  root: string,
  skillEntries: JSZip.JSZipObject[],
): Promise<AiSkillFile[]> {
  // 嵌套在更内层目录的其他技能文件归内层技能所有，不重复附带
  const nestedRoots = skillEntries
    .map((entry) => rootDir(entry.name))
    .filter((other) => other.length > root.length && other.startsWith(root));

  const picked = entries
    .filter((entry) => {
      if (SKILL_ENTRY_RE.test(entry.name)) return false;
      if (!entry.name.startsWith(root)) return false;
      if (nestedRoots.some((nested) => entry.name.startsWith(nested))) return false;
      return !BINARY_EXT_RE.test(entry.name);
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const files: AiSkillFile[] = [];
  let remaining = MAX_SKILL_FILES_CHARS;
  for (const entry of picked) {
    if (files.length >= MAX_SKILL_FILES || remaining <= 0) break;
    const content = await readTextEntry(entry);
    if (content === null || !content.trim()) continue;
    const kept = content.slice(0, Math.min(remaining, MAX_SKILL_FILE_CHARS));
    const file: AiSkillFile = {
      path: entry.name.slice(root.length),
      content: kept,
    };
    if (kept.length < content.length) file.truncated = true;
    files.push(file);
    remaining -= kept.length;
  }
  return files;
}

/**
 * 解析 ZIP 技能包，返回其中找到的全部技能（每个 SKILL.md 对应一个）。
 *
 * @throws ZIP 包超过体积上限或无法解压时抛出异常
 */
export async function parseSkillZip(buffer: ArrayBuffer): Promise<ParsedSkill[]> {
  if (buffer.byteLength > MAX_SKILL_ZIP_BYTES) {
    throw new Error('ZIP 包超过 10 MB 上限');
  }
  const zip = await JSZip.loadAsync(buffer);
  const entries = Object.values(zip.files).filter(
    (entry) => !entry.dir && !isIgnoredPath(entry.name),
  );
  const skillEntries = entries
    .filter((entry) => SKILL_ENTRY_RE.test(entry.name))
    .sort(
      (a, b) => a.name.split('/').length - b.name.split('/').length || a.name.localeCompare(b.name),
    );

  const skills: ParsedSkill[] = [];
  for (const entry of skillEntries) {
    const root = rootDir(entry.name);
    const fallbackName = root ? (root.slice(0, -1).split('/').pop() ?? entry.name) : entry.name;
    const parsed = parseSkillMarkdown(await entry.async('string'), fallbackName);
    if (!parsed) continue;
    const files = await collectSkillFiles(entries, root, skillEntries);
    if (files.length > 0) parsed.files = files;
    skills.push(parsed);
  }
  return skills;
}
