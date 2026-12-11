/**
 * @changelog
 * | 版本   | 变更说明                                                     | 关联 |
 * | v1.0.0 | 新增：WYSIWYG 模式光标行列号同步，修复状态栏行列号恒为 1     | REQ: 状态栏行列号 |
 * /@changelog
 *
 * @author hhhuilli
 */
/**
 * 光标状态同步 ProseMirror 插件（WYSIWYG 模式）
 *
 * 源码模式下由 SourceEditor 的 updateListener 更新行列号，
 * 而 WYSIWYG（默认）模式此前未实现，导致状态栏「行/列」恒为初始值 1。
 * 本插件在每次视图更新（含光标移动）时，把光标位置写入 editor-store。
 */

import { $prose } from '@milkdown/kit/utils';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { useEditorStore } from '@/stores/editor-store';

export const cursorStatusPluginKey = new PluginKey('cursorStatus');

/** 从 ProseMirror 视图同步光标行列号到全局 store */
function syncCursorToStore(view: EditorView): void {
  const { doc, selection } = view.state;
  // 取选区头部（光标位置），与源码模式的约定保持一致
  const pos = selection.head;

  // 与源码模式口径一致：行号 = 光标前换行符数量 + 1，列号 = 当前行内偏移 + 1。
  // 基于文档纯文本计算，而非顶层块序号，避免 front-matter、嵌套列表等节点
  // 使「块序号」与「视觉行号」错位。
  const textBeforeCursor = doc.textBetween(0, pos, '\n', '\n');
  const line = textBeforeCursor.split('\n').length;
  const column = textBeforeCursor.length - textBeforeCursor.lastIndexOf('\n');
  useEditorStore.getState().updateCursor(line, column);
}

/**
 * 光标状态同步插件
 */
export const cursorStatusPlugin = $prose(() => {
  return new Plugin({
    key: cursorStatusPluginKey,

    view(editorView) {
      // 初始化时同步一次，覆盖默认的 1,1
      syncCursorToStore(editorView);

      return {
        update(view) {
          // 光标移动或内容变化都会触发视图 update，直接同步即可
          syncCursorToStore(view);
        },
      };
    },
  });
});
