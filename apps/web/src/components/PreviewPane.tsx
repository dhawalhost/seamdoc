/**
 * Theme-aware live preview. Renders the same Render Tree that exporters
 * consume, so the preview matches exported documents as closely as possible.
 */

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { renderMarkdown } from '@seamdoc/core';
import { useAppStore } from '../store';
import { resolvePluginRegistry } from '../lib/plugins';
import type {
  RenderBlock,
  RenderDocument,
  RenderImage,
  RenderListItem,
  TextRun,
} from '@seamdoc/renderer';
import type { DocumentSettings } from '@seamdoc/types';
import { getBuiltinTheme, withThemeDefaults, type Theme } from '@seamdoc/themes';
import { imagePlaceholderLabel, isEmbeddableImageSrc } from '../lib/imagePolicy';

interface PreviewPaneProps {
  markdown: string;
  theme: Theme | string;
  settings: DocumentSettings;
  zoom: number;
  printPreview: boolean;
  refreshNonce: number;
  onScrollRatio?: (ratio: number) => void;
}

function runStyle(run: TextRun): CSSProperties {
  return {
    fontFamily: run.style.fontFamily,
    fontSize: `${run.style.fontSize}pt`,
    fontWeight: run.style.fontWeight,
    fontStyle: run.style.italic ? 'italic' : 'normal',
    color: run.style.color,
    textDecoration: run.style.underline ? 'underline' : 'none',
  };
}

function Runs({ runs }: { runs: readonly TextRun[] }) {
  return (
    <>
      {runs.map((run, index) =>
        run.style.link !== '' ? (
          <a key={index} href={run.style.link} style={runStyle(run)}>
            {run.text}
          </a>
        ) : (
          <span key={index} style={runStyle(run)}>
            {run.text}
          </span>
        ),
      )}
    </>
  );
}

function ListItems({
  items,
  ordered,
  start,
}: {
  items: readonly RenderListItem[];
  ordered: boolean;
  start: number | undefined;
}) {
  const style = { margin: 0, paddingLeft: '1.5em' };
  const children = (
    <>
      {items.map((item) => (
        <li key={item.id}>
          {item.children.map((child) => (
            <Block key={child.id} block={child} />
          ))}
        </li>
      ))}
    </>
  );
  return ordered ? (
    <ol start={start} style={style}>
      {children}
    </ol>
  ) : (
    <ul style={style}>{children}</ul>
  );
}

function ImageBlock({ block, spacing }: { block: RenderImage; spacing: CSSProperties }): ReactNode {
  if (isEmbeddableImageSrc(block.src)) {
    return (
      <div style={{ ...spacing, textAlign: block.alignment }} data-preview="image">
        <img
          src={block.src}
          alt={block.alt}
          style={{ maxWidth: '100%', display: 'inline-block' }}
        />
      </div>
    );
  }

  return (
    <div style={{ ...spacing, textAlign: block.alignment }} data-preview="image">
      <div
        data-preview="image-placeholder"
        role="img"
        aria-label={block.alt === '' ? 'Image' : block.alt}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: `${block.bounds.width}pt`,
          maxWidth: '100%',
          minHeight: `${block.bounds.height}pt`,
          border: '1pt solid #999',
          color: '#666',
          fontStyle: 'italic',
          fontSize: '10pt',
          boxSizing: 'border-box',
          padding: '8pt',
        }}
      >
        {imagePlaceholderLabel(block.alt)}
      </div>
    </div>
  );
}

function Block({ block }: { block: RenderBlock }): ReactNode {
  const spacing =
    block.type === 'table'
      ? {}
      : { marginTop: `${block.spacing.before}pt`, marginBottom: `${block.spacing.after}pt` };

  switch (block.type) {
    case 'heading':
      return (
        <div style={{ ...spacing, textAlign: block.alignment }} data-preview="heading">
          <Runs runs={block.runs} />
        </div>
      );
    case 'paragraph':
      return (
        <div
          style={{ ...spacing, textAlign: block.alignment, lineHeight: block.lineHeight }}
          data-preview="paragraph"
        >
          <Runs runs={block.runs} />
        </div>
      );
    case 'codeBlock':
      return (
        <pre
          data-preview="code"
          style={{
            ...spacing,
            background: block.background,
            padding: `${block.padding}pt`,
            fontFamily: block.style.fontFamily,
            fontSize: `${block.style.fontSize}pt`,
            color: block.style.color,
            overflowX: 'auto',
          }}
        >
          {block.lines.map((lineRuns, lineIndex) => (
            <span key={lineIndex}>
              {lineIndex > 0 ? '\n' : null}
              <Runs runs={lineRuns} />
            </span>
          ))}
        </pre>
      );
    case 'quote':
      return (
        <div
          data-preview="quote"
          style={{
            ...spacing,
            borderLeft: `${block.borderWidth}pt solid ${block.borderColor}`,
            paddingLeft: `${block.indent}pt`,
          }}
        >
          {block.children.map((child) => (
            <Block key={child.id} block={child} />
          ))}
        </div>
      );
    case 'list':
      return (
        <div style={spacing} data-preview="list">
          <ListItems items={block.items} ordered={block.ordered} start={block.start} />
        </div>
      );
    case 'table':
      return (
        <table
          data-preview="table"
          style={{
            borderCollapse: 'collapse',
            width: '100%',
            border: `${block.borderWidth}pt solid ${block.borderColor}`,
          }}
        >
          <tbody>
            {block.rows.map((row) => (
              <tr key={row.id}>
                {row.cells.map((cell) => (
                  <td
                    key={cell.id}
                    style={{
                      border: `${block.borderWidth}pt solid ${block.borderColor}`,
                      padding: `${block.cellPadding}pt`,
                      textAlign: cell.alignment,
                      background: cell.background === '' ? undefined : cell.background,
                    }}
                  >
                    <Runs runs={cell.runs} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case 'image':
      return <ImageBlock block={block} spacing={spacing} />;
    case 'rule':
      return (
        <hr
          data-preview="rule"
          style={{
            ...spacing,
            border: 'none',
            borderTop: `${block.thickness}pt solid ${block.color}`,
          }}
        />
      );
    case 'columns':
      return (
        <div
          data-preview="columns"
          style={{
            ...spacing,
            width: '100%',
            display: 'flex',
            gap: '12pt',
            boxSizing: 'border-box',
          }}
        >
          {block.columns.map((col, idx) => (
            <div
              key={col.id || idx}
              style={{
                width: `${col.width}pt`,
                flexGrow: 0,
                flexShrink: 0,
              }}
            >
              {col.children.map((child) => (
                <Block key={child.id} block={child} />
              ))}
            </div>
          ))}
        </div>
      );
    case 'pageBreak':
      return null;
    default: {
      const exhaustive: never = block;
      throw new Error(`Unhandled preview block: ${JSON.stringify(exhaustive)}`);
    }
  }
}

export interface PreviewPaneHandle {
  scrollToRatio: (ratio: number) => void;
}

export const PreviewPane = forwardRef<PreviewPaneHandle, PreviewPaneProps>(function PreviewPane(
  { markdown, theme, settings, zoom, printPreview, refreshNonce, onScrollRatio }: PreviewPaneProps,
  ref,
) {
  const [debounced, setDebounced] = useState(markdown);
  const suppressScrollEvent = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useImperativeHandle(ref, () => ({
    scrollToRatio(ratio: number) {
      const element = containerRef.current;
      if (element === null) {
        return;
      }
      const range = element.scrollHeight - element.clientHeight;
      if (range <= 0) {
        return;
      }
      suppressScrollEvent.current = true;
      element.scrollTop = ratio * range;
      requestAnimationFrame(() => {
        suppressScrollEvent.current = false;
      });
    },
  }));

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(markdown), 150);
    return () => window.clearTimeout(timer);
  }, [markdown]);

  useEffect(() => {
    if (refreshNonce > 0) {
      setDebounced(markdown);
    }
  }, [refreshNonce, markdown]);

  const { enabledPluginIds } = useAppStore();

  const pluginsRegistry = useMemo(() => {
    return resolvePluginRegistry(enabledPluginIds);
  }, [enabledPluginIds]);

  const rendered = useMemo<RenderDocument | null>(() => {
    try {
      return renderMarkdown(debounced, { theme, settings, plugins: pluginsRegistry })
        .renderDocument;
    } catch {
      return null;
    }
  }, [debounced, theme, settings, pluginsRegistry, refreshNonce]);

  const themeObject = useMemo(() => {
    if (typeof theme !== 'string') {
      return withThemeDefaults(theme);
    }
    const builtin = getBuiltinTheme(theme);
    return builtin === undefined ? null : withThemeDefaults(builtin);
  }, [theme]);

  const branding = themeObject?.branding;
  const logoSrc =
    branding !== undefined &&
    branding.showLogo &&
    branding.logo !== '' &&
    isEmbeddableImageSrc(branding.logo)
      ? branding.logo
      : null;

  if (rendered === null) {
    return (
      <div className="p-6 text-sm text-red-600" data-testid="preview-error">
        Unable to render preview.
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`h-full overflow-y-auto p-6 ${
        printPreview ? 'bg-white dark:bg-neutral-950' : 'bg-neutral-200 dark:bg-neutral-800'
      }`}
      data-testid="preview"
      data-print-area
      role="region"
      aria-label="Document preview"
      data-print-preview={printPreview ? 'true' : 'false'}
      onScroll={(event) => {
        if (suppressScrollEvent.current || onScrollRatio === undefined) {
          return;
        }
        const element = event.currentTarget;
        const range = element.scrollHeight - element.clientHeight;
        if (range > 0) {
          onScrollRatio(Math.min(1, Math.max(0, element.scrollTop / range)));
        }
      }}
    >
      <div
        className="mx-auto flex flex-col items-center gap-6"
        data-testid="preview-scaler"
        style={{
          transform: `scale(${zoom})`,
          transformOrigin: 'top center',
          width: `${100 / zoom}%`,
        }}
      >
        {rendered.pages.map((page, index) => (
          <div
            key={page.id}
            data-testid="preview-page"
            className="shadow-lg"
            style={{
              width: `${page.width}pt`,
              minHeight: `${page.height}pt`,
              maxWidth: '100%',
              paddingTop: `${page.margins.top}pt`,
              paddingRight: `${page.margins.right}pt`,
              paddingBottom: `${page.margins.bottom}pt`,
              paddingLeft: `${page.margins.left}pt`,
              boxSizing: 'border-box',
              position: 'relative',
              background: themeObject?.colors.background ?? '#ffffff',
            }}
          >
            {(page.header !== null || logoSrc !== null) && (
              <div
                data-preview="page-chrome"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8pt',
                  minHeight: '36pt',
                  padding: '6pt 12pt',
                  boxSizing: 'border-box',
                  background: branding?.headerBackground ?? 'transparent',
                  color: branding?.headerTextColor ?? page.header?.style.color,
                  fontFamily: page.header?.style.fontFamily,
                  fontSize: page.header !== null ? `${page.header.style.fontSize}pt` : '10pt',
                }}
              >
                {logoSrc !== null && (
                  <img
                    src={logoSrc}
                    alt=""
                    data-preview="theme-logo"
                    style={{ maxHeight: '22pt', maxWidth: '80pt', objectFit: 'contain' }}
                  />
                )}
                {page.header !== null ? page.header.text : null}
              </div>
            )}
            {page.children.map((block) => (
              <Block key={block.id} block={block} />
            ))}
            {page.footer !== null && (
              <div
                style={{
                  position: 'absolute',
                  bottom: '24pt',
                  left: 0,
                  right: 0,
                  textAlign: 'center',
                  fontFamily: page.footer.style.fontFamily,
                  fontSize: `${page.footer.style.fontSize}pt`,
                  color: page.footer.style.color,
                }}
              >
                {page.footer.text}
                {page.footer.pageNumbers ? ` ${index + 1}` : ''}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
});
