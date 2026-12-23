/**
 * 只读预览编辑器：用于主题市场预览等「只需渲染、不需编辑」的场景
 *
 * 与主编辑器 createEditor 的区别：
 * - 只注册渲染所需的 schema / NodeView / 视图组件（commonmark、gfm、列表、
 *   代码块、表格、数学公式、mermaid、front-matter 等），保证预览的 DOM 结构与
 *   真实编辑器一致，主题排版样式能完整命中。
 * - 不注册任何交互插件（slash、block-handle、tooltip、link-tooltip、table-handle、
 *   图片工具栏、右键菜单、搜索、AI 等），避免预览里出现手柄/悬浮菜单/可编辑选区。
 * - 创建后即通过 view.setProps 设为只读（editable 恒为 false）。
 *
 * @changelog
 * | 版本   | 变更说明                                             | 关联                          |
 * | v1.0.0 | 初始实现：只读预览编辑器，替代 marked 手写 DOM 包装   | REQ: 主题预览独立 Milkdown 实例 |
 * /@changelog
 *
 * @author hhhuilli
 */

import {
  Editor,
  rootCtx,
  defaultValueCtx,
} from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import {
  schema as commonmarkSchema,
  inputRules as commonmarkInputRules,
  markInputRules as commonmarkMarkInputRules,
  commands as commonmarkCommands,
  keymap as commonmarkKeymap,
  plugins as commonmarkPlugins,
  inlineCodeSchema,
  inlineCodeAttr,
  inlineCodeInputRule,
  inlineCodeKeymap,
  toggleInlineCodeCommand,
  headingKeymap,
} from '@milkdown/kit/preset/commonmark';
import {
  remarkGFMPlugin,
  schema as gfmSchema,
  inputRules as gfmInputRules,
  pasteRules as gfmPasteRules,
  keymap as gfmKeymap,
  commands as gfmCommands,
  plugins as gfmPlugins,
  strikethroughSchema,
  wrapInTaskListInputRule,
} from '@milkdown/kit/preset/gfm';
import { markRule } from '@milkdown/kit/prose';
import { $inputRule } from '@milkdown/kit/utils';
import { listItemBlockConfig } from '@milkdown/kit/component/list-item-block';
import { listItemBlockComponent, renderListItemLabel } from './plugins/list-item-block';
import { taskListInputRule } from './plugins/task-list-input-rule';
import {
  imageBlockComponent,
  extendedImageBlockSchema,
} from './plugins/image-block';
import { imageInlineComponent } from '@milkdown/kit/component/image-inline';
import { codeBlockComponent } from './plugins/code-block';
import { extendedTableSchema } from './plugins/table-block';
import { remarkGfmAlertPlugin, gfmAlertSchema } from './plugins/gfm-alert';
import { blockquoteSplitPlugin } from './plugins/blockquote-split';
import { mermaidBlockPlugin } from './plugins/mermaid-block';
import {
  remarkMathInline,
  mathInlineSchema,
  mathInlineView,
} from './plugins/math-inline';
import {
  remarkMathBlock,
  mathBlockSchema,
  mathBlockView,
} from './plugins/math-block';
import {
  remarkFrontMatter,
  frontMatterSchema,
  frontMatterView,
} from './plugins/front-matter';
import { underlineMarkSchema, remarkUnderlinePlugin } from './plugins/underline-mark';
import { highlightMarkSchema, remarkHighlightPlugin } from './plugins/highlight-mark';
import {
  superscriptMarkSchema,
  remarkSuperscriptPlugin,
} from './plugins/superscript-mark';
import {
  subscriptMarkSchema,
  remarkSubscriptPlugin,
} from './plugins/subscript-mark';
import { inlineCodeNodeSchema, inlineCodeDelimiterMarkSchema } from './plugins/inline-code';
import '@milkdown/kit/prose/view/style/prosemirror.css';
import 'katex/dist/katex.min.css';

// ---------------------------------------------------------------------------
// 自定义删除线 InputRule：仅匹配双波浪线 ~~text~~
// ---------------------------------------------------------------------------
// 与主编辑器一致：GFM 自带规则使用 ~{1,2} 会与下标语法冲突，这里只保留双波浪线。
// 预览虽然是只读，但解析依赖 remark，此处保证 schema/remark 与主编辑器一致即可；
// InputRule 本身不影响解析结果，仅为保持组合一致而引入。
const strikethroughDoubleTildeInputRule = $inputRule((ctx) => {
  return markRule(/(?<![\w:/])~~(.+?)~~$/, strikethroughSchema.type(ctx));
});

// 组合 commonmark 插件（与主编辑器一致，排除 inlineCode 与 headingKeymap）
const commonmark = [
  commonmarkSchema.filter(
    (p) => p !== inlineCodeAttr && p !== inlineCodeSchema.ctx && p !== inlineCodeSchema.mark,
  ),
  commonmarkInputRules,
  commonmarkMarkInputRules.filter((p) => p !== inlineCodeInputRule),
  commonmarkCommands.filter((p) => p !== toggleInlineCodeCommand),
  commonmarkKeymap.filter(
    (p) =>
      p !== inlineCodeKeymap.ctx &&
      p !== inlineCodeKeymap.shortcuts &&
      p !== headingKeymap.ctx &&
      p !== headingKeymap.shortcuts,
  ),
  commonmarkPlugins,
].flat();

// 组合 GFM 插件（与主编辑器一致）
const gfm = [
  gfmSchema,
  gfmInputRules.filter((rule) => rule !== wrapInTaskListInputRule),
  gfmPasteRules,
  [strikethroughDoubleTildeInputRule],
  taskListInputRule,
  gfmKeymap,
  gfmCommands,
  gfmPlugins,
].flat();

/**
 * 创建只读预览编辑器。
 *
 * 与主编辑器相比，这里省略了所有交互插件（slash / block / tooltip / link-tooltip /
 * 图片工具栏与缩放 / 表格手柄 / 搜索 / 评论 / AI / keymap / 焦点 / 打字机 / 光标 /
 * 剪贴板 / 缩进 / 上传 / history / listener 等），只保留让节点「画出来」所需的
 * schema、remark 解析插件与 NodeView 组件。
 */
export function createReadonlyPreviewEditor(root: HTMLElement, defaultValue: string) {
  return Editor.make()
    .config((ctx: Ctx) => {
      ctx.set(rootCtx, root);
      ctx.set(defaultValueCtx, defaultValue);
      // 与主编辑器一致：列表项标记渲染
      ctx.set(listItemBlockConfig.key, {
        renderLabel: renderListItemLabel,
      });
      // 禁用 GFM strikethrough 的 singleTilde，与主编辑器一致
      ctx.set(remarkGFMPlugin.options.key, { singleTilde: false });
    })
    .use(commonmark)
    .use(gfm)
    .use(inlineCodeNodeSchema)
    .use(inlineCodeDelimiterMarkSchema)
    .use(frontMatterSchema)
    .use(remarkFrontMatter)
    .use(frontMatterView)
    .use(underlineMarkSchema)
    .use(remarkUnderlinePlugin)
    .use(highlightMarkSchema)
    .use(remarkHighlightPlugin)
    .use(superscriptMarkSchema)
    .use(remarkSuperscriptPlugin)
    .use(subscriptMarkSchema)
    .use(remarkSubscriptPlugin)
    .use(gfmAlertSchema)
    .use(remarkGfmAlertPlugin)
    .use(blockquoteSplitPlugin)
    .use(listItemBlockComponent)
    .use(imageBlockComponent)
    .use(imageInlineComponent)
    .use(extendedImageBlockSchema)
    .use(codeBlockComponent)
    .use(extendedTableSchema)
    .use(mermaidBlockPlugin)
    .use(mathInlineSchema)
    .use(remarkMathInline)
    .use(mathInlineView)
    .use(mathBlockSchema)
    .use(remarkMathBlock)
    .use(mathBlockView);
}
