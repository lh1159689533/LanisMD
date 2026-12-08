/**
 * AI 对话图片附件卡片
 *
 * 以文件卡片形式展示图片（图标 + 文件名），鼠标 hover 时浮出大图预览弹层。
 * 与普通参考内容标签（AttachmentChip）区分：图片不进文本流，单独成卡片。
 *
 * 预览弹层使用 position: fixed 定位到视口，避免被对话列表的滚动容器裁剪，
 * 并根据卡片位置自动向上/向下翻转、水平约束在视口内。
 *
 * @changelog
 * | 版本   | 变更说明                | 关联               |
 * | v1.0.0 | 初始实现：图片卡片与 hover 预览 | REQ: AI 对话框支持图片 |
 * | v1.1.0 | 预览弹层改为 fixed 定位并支持翻转，修复顶部被裁剪 | REQ: AI 对话框支持图片 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import { convertFileSrc } from '@tauri-apps/api/core';
import { RiCloseLine, RiImageLine } from 'react-icons/ri';

import type { AiChatAttachment } from '@/types/ai';
import { isTauri } from '@/utils/platform';

/** 预览弹层最大尺寸（CSS 中同步调整） */
const PREVIEW_MAX_WIDTH = 280;
const PREVIEW_MAX_HEIGHT = 240;

/** 把附件路径解析为可直接加载的图片 URL */
function resolveImageSrc(attachment: AiChatAttachment): string {
  const path = attachment.filePath;
  if (!path) return '';
  if (isTauri() && !path.startsWith('http') && !path.startsWith('blob:')) {
    return convertFileSrc(path);
  }
  return path;
}

/** 预览弹层的视口定位信息 */
interface PreviewPlacement {
  top: number;
  left: number;
  /** 弹层相对卡片的水平偏移（对齐卡片左缘） */
  originLeft: number;
  /** 弹层相对卡片的垂直方向：向上 or 向下 */
  direction: 'up' | 'down';
}

/** 图片卡片（用于输入区草稿，可移除） */
export function ImageChip({
  attachment,
  onRemove,
}: {
  attachment: AiChatAttachment;
  onRemove?: () => void;
}) {
  return (
    <ImageCard attachment={attachment} onRemove={onRemove} />
  );
}

/** 图片卡片（用于已发送的用户消息，不可移除，可 hover 预览） */
export function ImageAttachment({ attachment }: { attachment: AiChatAttachment }) {
  return <ImageCard attachment={attachment} />;
}

/** 图片卡片通用实现：图标 + 文件名 + hover 预览 */
function ImageCard({
  attachment,
  onRemove,
}: {
  attachment: AiChatAttachment;
  onRemove?: () => void;
}) {
  const chipRef = useRef<HTMLSpanElement>(null);
  const [placement, setPlacement] = useState<PreviewPlacement | null>(null);
  const src = useMemo(() => resolveImageSrc(attachment), [attachment]);

  const show = useCallback(() => {
    const el = chipRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 8;
    // 向上弹出所需的空间：弹层高度 + gap；不足时向下
    const direction: PreviewPlacement['direction'] =
      rect.top >= PREVIEW_MAX_HEIGHT + gap ? 'up' : 'down';
    const top =
      direction === 'up'
        ? rect.top - gap
        : rect.bottom + gap;
    // 水平：优先对齐卡片左缘，超出右边界时向左收
    const left = Math.min(rect.left, window.innerWidth - PREVIEW_MAX_WIDTH - 8);
    setPlacement({ top, left: Math.max(8, left), originLeft: rect.left, direction });
  }, []);

  const hide = useCallback(() => setPlacement(null), []);

  return (
    <span
      ref={chipRef}
      className="lanismd-ai-chat-image-chip"
      onMouseEnter={show}
      onMouseLeave={hide}
    >
      <RiImageLine size={12} className="lanismd-ai-chat-image-chip-icon" />
      <span className="lanismd-ai-chat-chip-label">{attachment.fileName}</span>
      {onRemove && (
        <button
          type="button"
          className="lanismd-ai-chat-chip-remove"
          onClick={onRemove}
          title="移除"
        >
          <RiCloseLine size={12} />
        </button>
      )}
      {placement && (
        <ImagePreview
          attachment={attachment}
          src={src}
          top={placement.top}
          left={placement.left}
          direction={placement.direction}
        />
      )}
    </span>
  );
}

/** hover 时浮出的大图预览弹层（position: fixed，按视口坐标定位） */
function ImagePreview({
  attachment,
  src,
  top,
  left,
  direction,
}: {
  attachment: AiChatAttachment;
  src: string;
  top: number;
  left: number;
  direction: 'up' | 'down';
}) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return null;
  return (
    <span
      className="lanismd-ai-chat-image-preview"
      style={{
        position: 'fixed',
        top,
        left,
        transform: direction === 'up' ? 'translateY(-100%)' : 'none',
      }}
    >
      <img
        src={src}
        alt={attachment.fileName}
        draggable={false}
        onError={() => setFailed(true)}
      />
    </span>
  );
}
