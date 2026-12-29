/**
 * Builds Word's built-in `Heading 1`-`Heading 6` styles from the render tree,
 * so headings show up in the navigation pane, feed automatic tables of
 * contents, and can be restyled in one place.
 */

import type { IBaseParagraphStyleOptions } from 'docx';
import { pointsToHalfPoints, pointsToTwips } from '@seamdoc/utils';
import type { RenderBlock, RenderDocument, RenderHeading, RunStyle } from '@seamdoc/renderer';
import type { HeadingLevelNumber } from './context.js';
import { ALIGNMENT, toColor } from './format.js';

/** The first heading of each level defines that level's Word style. */
export function collectHeadingStyles(
  document: RenderDocument,
): ReadonlyMap<HeadingLevelNumber, RenderHeading> {
  const headings = new Map<HeadingLevelNumber, RenderHeading>();
  const visit = (block: RenderBlock): void => {
    switch (block.type) {
      case 'heading':
        if (!headings.has(block.level) && block.runs.length > 0) {
          headings.set(block.level, block);
        }
        break;
      case 'quote':
        block.children.forEach(visit);
        break;
      case 'list':
        block.items.forEach((item) => item.children.forEach(visit));
        break;
      case 'columns':
        block.columns.forEach((column) => column.children.forEach(visit));
        break;
      default:
        break;
    }
  };
  document.pages.forEach((page) => page.children.forEach(visit));
  return headings;
}

/** The run style a heading's Word style carries. */
export function headingBaseStyle(heading: RenderHeading): RunStyle | undefined {
  // Links and inline code carry their own typography, so prefer plain text.
  const plain = heading.runs.find((run) => !run.style.code && run.style.link === '');
  return (plain ?? heading.runs[0])?.style;
}

export function buildHeadingStyles(
  headings: ReadonlyMap<HeadingLevelNumber, RenderHeading>,
): Record<string, IBaseParagraphStyleOptions> {
  const styles: Record<string, IBaseParagraphStyleOptions> = {};
  for (const [level, heading] of headings) {
    const base = headingBaseStyle(heading);
    if (base === undefined) {
      continue;
    }
    styles[`heading${level}`] = {
      run: {
        font: base.fontFamily,
        size: pointsToHalfPoints(base.fontSize),
        bold: base.fontWeight >= 600,
        italics: base.italic,
        color: toColor(base.color),
      },
      paragraph: {
        alignment: ALIGNMENT[heading.alignment],
        spacing: {
          before: pointsToTwips(heading.spacing.before),
          after: pointsToTwips(heading.spacing.after),
        },
        outlineLevel: level - 1,
        keepNext: true,
        keepLines: true,
      },
    };
  }
  return styles;
}
