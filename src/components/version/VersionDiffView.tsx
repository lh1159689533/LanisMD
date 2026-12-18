/**
 * 版本历史只读 diff 视图：展示所选历史版本与当前内容的差异
 *
 * @changelog
 * | 版本   | 变更说明                                 | 关联                                      |
 * | v1.0.0 | 初始实现：并排/行内只读 diff              | REQ: 版本历史产品需求方案 TECH: @codemirror/merge |
 * /@changelog
 *
 * @author hhhuilli
 */

import { useEffect, useRef } from 'react';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, lineNumbers } from '@codemirror/view';
import { markdown } from '@codemirror/lang-markdown';
import { MergeView, unifiedMergeView } from '@codemirror/merge';
import type { VersionDiffLayout } from '@/stores/version-store';

interface VersionDiffViewProps {
  original: string;
  modified: string;
  layout: VersionDiffLayout;
}

/** diff 编辑器主题：消费 CSS 变量，跟随应用主题 */
const diffTheme = EditorView.theme({
  '&': {
    backgroundColor: 'var(--lanismd-editor-bg)',
    color: 'var(--lanismd-editor-text)',
    fontSize: '13px',
  },
  '.cm-content': { fontFamily: 'var(--lanismd-font-mono)' },
  '.cm-gutters': {
    backgroundColor: 'var(--lanismd-editor-bg)',
    color: 'var(--lanismd-text-muted)',
    border: 'none',
  },
});

function baseExtensions(): Extension[] {
  return [
    lineNumbers(),
    markdown(),
    diffTheme,
    EditorView.lineWrapping,
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
  ];
}

const COLLAPSE = { margin: 3, minSize: 6 };

/** 只读 diff：左侧为所选历史版本，右侧为当前内容 */
export function VersionDiffView({ original, modified, layout }: VersionDiffViewProps) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (layout === 'split') {
      const view = new MergeView({
        a: { doc: original, extensions: baseExtensions() },
        b: { doc: modified, extensions: baseExtensions() },
        parent: host,
        gutter: true,
        highlightChanges: true,
        collapseUnchanged: COLLAPSE,
      });
      return () => view.destroy();
    }
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: modified,
        extensions: [
          ...baseExtensions(),
          unifiedMergeView({
            original,
            mergeControls: false,
            gutter: true,
            highlightChanges: true,
            collapseUnchanged: COLLAPSE,
          }),
        ],
      }),
    });
    return () => view.destroy();
  }, [original, modified, layout]);

  return <div ref={hostRef} className="lanismd-version-diff-editor" />;
}
