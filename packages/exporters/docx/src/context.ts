/**
 * Per-export state shared by the serializers: the template mapping, list
 * numbering definitions, and pending page breaks. One instance is created
 * for each export, so the exporter itself stays stateless.
 */

import { AlignmentType, LevelFormat, Paragraph } from 'docx';
import type { ILevelsOptions, INumberingOptions, IParagraphOptions } from 'docx';
import { pointsToHalfPoints, pointsToTwips } from '@seamdoc/utils';
import type { ExportTemplate } from '@seamdoc/types';
import type { RenderHeading, RenderList, RunStyle } from '@seamdoc/renderer';
import { toColor } from './format.js';

export type StyleMapping = ExportTemplate['mapping'];
export type HeadingLevelNumber = RenderHeading['level'];

/** Word supports nine list levels (ilvl 0-8). */
const MAX_LIST_LEVEL = 8;
const BULLET = '•';

export class SerializerContext {
  readonly mapping: StyleMapping;
  readonly hasTemplate: boolean;
  /** Base run style of each `Heading N` Word style; empty with a template. */
  readonly headingStyles: ReadonlyMap<HeadingLevelNumber, RenderHeading>;

  private readonly numberingConfig: INumberingOptions['config'][number][] = [];
  private pageBreakPending = false;

  constructor(
    template: ExportTemplate | undefined,
    headingStyles: ReadonlyMap<HeadingLevelNumber, RenderHeading>,
  ) {
    this.mapping = template?.mapping ?? {};
    this.hasTemplate = template !== undefined;
    this.headingStyles = this.hasTemplate ? new Map() : headingStyles;
  }

  get numbering(): INumberingOptions {
    return { config: this.numberingConfig };
  }

  /** The next paragraph created through `paragraph()` starts a new page. */
  requestPageBreak(): void {
    this.pageBreakPending = true;
  }

  /** Creates a paragraph, applying a pending page break exactly once. */
  paragraph(options: IParagraphOptions): Paragraph {
    const pageBreakBefore = this.pageBreakPending;
    this.pageBreakPending = false;
    return new Paragraph(pageBreakBefore ? { ...options, pageBreakBefore } : options);
  }

  /**
   * Registers a Word numbering definition for one list and returns its
   * reference. Each list gets its own definition so ordered lists restart
   * independently and keep their own start number.
   */
  registerList(node: RenderList, depth: number): { reference: string; level: number } {
    const reference = `seamdoc-list-${this.numberingConfig.length + 1}`;
    const level = Math.min(depth, MAX_LIST_LEVEL);
    const markerStyle = this.mapping.paragraph === undefined ? firstRunStyle(node) : undefined;
    const indent = pointsToTwips(node.indent);

    // All nine levels are defined so Tab/Shift+Tab work when editing in Word.
    const levels = Array.from({ length: MAX_LIST_LEVEL + 1 }, (_, index): ILevelsOptions => {
      return {
        level: index,
        format: node.ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET,
        text: node.ordered ? `%${index + 1}.` : BULLET,
        alignment: AlignmentType.LEFT,
        start: index === level ? (node.start ?? 1) : 1,
        style: {
          paragraph: { indent: { left: indent * (index + 1), hanging: indent } },
          ...(markerStyle === undefined
            ? {}
            : {
                run: {
                  font: markerStyle.fontFamily,
                  size: pointsToHalfPoints(markerStyle.fontSize),
                  color: toColor(markerStyle.color),
                },
              }),
        },
      };
    });

    this.numberingConfig.push({ reference, levels });
    return { reference, level };
  }
}

/** Marker typography follows the list's first text, ignoring inline code/links. */
function firstRunStyle(node: RenderList): RunStyle | undefined {
  for (const item of node.items) {
    for (const child of item.children) {
      if (child.type === 'paragraph') {
        const run = child.runs.find((entry) => !entry.style.code && entry.style.link === '');
        if (run !== undefined) {
          return run.style;
        }
      }
    }
  }
  return undefined;
}
