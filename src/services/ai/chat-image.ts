/**
 * AI 对话图片附件服务
 *
 * 处理图片附件的选择、粘贴、保存与 base64 读取：
 * - 图片复制到应用数据目录的 ai-chat-images/ 子目录，对话 JSON 只保存路径
 * - 发送时读取本地图片文件并编码为 base64 data URL，随消息以多模态形式发送
 *
 * @changelog
 * | 版本   | 变更说明                    | 关联               |
 * | v1.0.0 | 初始实现：图片选择/粘贴/保存/读取 | REQ: AI 对话框支持图片 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { readFile } from '@tauri-apps/plugin-fs';
import { open } from '@tauri-apps/plugin-dialog';

import { fileService } from '@/services/tauri';
import type { AiChatAttachment } from '@/types/ai';
import { isTauri } from '@/utils/platform';

/** 支持的图片 MIME 类型集合 */
const IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/svg+xml',
]);

/** 图片附件单张最大体积（字节），超出则拒绝 */
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

/** 由扩展名推断 MIME 类型 */
function mimeFromExtension(fileName: string): string {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'gif':
      return 'image/gif';
    case 'webp':
      return 'image/webp';
    case 'bmp':
      return 'image/bmp';
    case 'svg':
      return 'image/svg+xml';
    default:
      return '';
  }
}

/** 判断一个 File 是否为图片 */
export function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || IMAGE_MIME_TYPES.has(mimeFromExtension(file.name));
}

/**
 * 把一个图片 File（来自文件选择或粘贴）保存到应用数据目录，
 * 返回对应的图片附件；失败时抛出错误由调用方提示。
 */
export async function saveImageAttachment(file: File): Promise<AiChatAttachment> {
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('图片超过 20MB，无法添加');
  }
  const mimeType = file.type || mimeFromExtension(file.name) || 'image/png';
  const data = new Uint8Array(await file.arrayBuffer());

  let filePath: string;
  if (isTauri()) {
    filePath = await fileService.saveChatImage(data, mimeType, file.name);
  } else {
    // 浏览器模式：无后端命令，退化为 blob URL（仅会话内有效）
    filePath = URL.createObjectURL(new Blob([data], { type: mimeType }));
  }

  return {
    id: crypto.randomUUID(),
    kind: 'image',
    fileName: file.name,
    filePath,
    content: '',
    mimeType,
  };
}

/**
 * 打开系统文件选择对话框，选择一张或多张本地图片，返回图片附件列表。
 * 用户取消时返回空数组。
 */
export async function pickChatImages(): Promise<AiChatAttachment[]> {
  const paths = await open({
    multiple: true,
    directory: false,
    filters: [
      {
        name: '图片',
        extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'],
      },
    ],
  });
  if (!paths) return [];
  const selected = Array.isArray(paths) ? paths : [paths];

  const attachments: AiChatAttachment[] = [];
  for (const path of selected) {
    try {
      const bytes = await readFile(path);
      const fileName = path.split(/[\\/]/).pop() ?? 'image';
      const mimeType = mimeFromExtension(fileName) || 'image/png';
      attachments.push(
        await saveImageAttachment(
          new File([bytes as BlobPart], fileName, { type: mimeType }),
        ),
      );
    } catch (err) {
      console.error('[ai-chat] 读取图片失败', path, err);
    }
  }
  return attachments;
}

/**
 * 读取图片附件对应的本地文件，编码为 base64 data URL（不含 `data:` 前缀的部分
 * 与 MIME 类型分开返回，便于构造多模态消息）。
 *
 * 浏览器模式（blob URL）下直接从 blob 读取。
 */
export async function readImageDataUrl(
  attachment: AiChatAttachment,
): Promise<{ mimeType: string; data: string } | null> {
  const mimeType = attachment.mimeType ?? 'image/png';
  if (!attachment.filePath) return null;

  try {
    if (isTauri()) {
      const bytes = await readFile(attachment.filePath);
      const data = bytesToBase64(bytes);
      return { mimeType, data };
    }
    // 浏览器：filePath 为 blob URL
    const resp = await fetch(attachment.filePath);
    const blob = await resp.blob();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return { mimeType: blob.type || mimeType, data: bytesToBase64(bytes) };
  } catch (err) {
    console.error('[ai-chat] 读取图片失败', attachment.filePath, err);
    return null;
  }
}

/** 把 Uint8Array 编码为 base64 字符串 */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
