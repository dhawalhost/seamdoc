/**
 * Render node serializers (docs/02-architecture/docx-exporter.md).
 * Each render node type maps to a Word construct via the docx library.
 * Serializers receive fully resolved styles and never evaluate themes.
 */

import {
  BorderStyle,
  ExternalHyperlink,
  HeadingLevel,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun as DocxTextRun,
  WidthType,
} from 'docx';
import type { IParagraphOptions, IRunOptions, Paragraph } from 'docx';
import { pointsToHalfPoints, pointsToTwips } from '@seamdoc/utils';
import type {
  RenderBlock,
  RenderCodeBlock,
  RenderHeading,
  RenderImage,
  RenderList,
  RenderParagraph,
  RenderQuote,
  RenderRule,
  RenderTable,
  RunStyle,
  TextRun,
} from '@seamdoc/renderer';
import type { SerializerContext } from './context.js';
import { ALIGNMENT, toColor } from './format.js';
import { headingBaseStyle } from './heading-styles.js';

type DocxBlock = Paragraph | Table;

const HEADING_LEVEL = {
  1: HeadingLevel.HEADING_1,
  2: HeadingLevel.HEADING_2,
  3: HeadingLevel.HEADING_3,
  4: HeadingLevel.HEADING_4,
  5: HeadingLevel.HEADING_5,
  6: HeadingLevel.HEADING_6,
} as const;

function serializeRun(run: TextRun, templateStyled = false): DocxTextRun {
  // When a template style drives the paragraph, direct font/size/color
  // formatting is omitted so the Word style's typography wins; semantic
  // emphasis (bold/italic/underline) is preserved.
  const options = templateStyled
    ? {
        text: run.text,
        bold: run.style.fontWeight >= 600,
        italics: run.style.italic,
      }
    : {
        text: run.text,
        font: run.style.fontFamily,
        size: pointsToHalfPoints(run.style.fontSize),
        bold: run.style.fontWeight >= 600,
        italics: run.style.italic,
        color: toColor(run.style.color),
      };
  return new DocxTextRun(run.style.underline ? { ...options, underline: {} } : options);
}

function serializeRuns(
  runs: readonly TextRun[],
  templateStyled = false,
): (DocxTextRun | ExternalHyperlink)[] {
  return runs.map((run) => {
    const text = serializeRun(run, templateStyled);
    if (run.style.link !== '') {
      return new ExternalHyperlink({ children: [text], link: run.style.link });
    }
    return text;
  });
}

/** Emits only what differs from the heading's Word style, so restyling works. */
function serializeHeadingRun(run: TextRun, base: RunStyle): DocxTextRun | ExternalHyperlink {
  const { style } = run;
  const bold = style.fontWeight >= 600;
  const options: IRunOptions = {
    text: run.text,
    ...(style.fontFamily === base.fontFamily ? {} : { font: style.fontFamily }),
    ...(style.fontSize === base.fontSize ? {} : { size: pointsToHalfPoints(style.fontSize) }),
    ...(bold === base.fontWeight >= 600 ? {} : { bold }),
    ...(style.italic === base.italic ? {} : { italics: style.italic }),
    ...(style.color === base.color ? {} : { color: toColor(style.color) }),
    ...(style.underline ? { underline: {} } : {}),
  };
  const text = new DocxTextRun(options);
  return style.link === '' ? text : new ExternalHyperlink({ children: [text], link: style.link });
}

export function serializeHeading(node: RenderHeading, ctx: SerializerContext): DocxBlock[] {
  const templateStyle = ctx.mapping[`h${node.level}`];
  if (templateStyle !== undefined) {
    return [ctx.paragraph({ style: templateStyle, children: serializeRuns(node.runs, true) })];
  }

  const definition = ctx.headingStyles.get(node.level);
  const base = definition === undefined ? undefined : headingBaseStyle(definition);
  if (base !== undefined) {
    return [
      ctx.paragraph({
        heading: HEADING_LEVEL[node.level],
        children: node.runs.map((run) => serializeHeadingRun(run, base)),
      }),
    ];
  }

  // The template has no style mapped for this level: keep the theme's look and
  // set the outline level so Word still recognizes the paragraph as a heading.
  return [
    ctx.paragraph({
      children: serializeRuns(node.runs),
      outlineLevel: node.level - 1,
      alignment: ALIGNMENT[node.alignment],
      spacing: {
        before: pointsToTwips(node.spacing.before),
        after: pointsToTwips(node.spacing.after),
      },
    }),
  ];
}

export function serializeParagraph(
  node: RenderParagraph,
  ctx: SerializerContext,
  indentLeft = 0,
): DocxBlock[] {
  const indent = indentLeft === 0 ? {} : { indent: { left: indentLeft } };
  if (ctx.mapping.paragraph !== undefined) {
    return [
      ctx.paragraph({
        style: ctx.mapping.paragraph,
        children: serializeRuns(node.runs, true),
        ...indent,
      }),
    ];
  }
  return [
    ctx.paragraph({
      children: serializeRuns(node.runs),
      alignment: ALIGNMENT[node.alignment],
      ...indent,
      spacing: {
        before: pointsToTwips(node.spacing.before),
        after: pointsToTwips(node.spacing.after),
        line: Math.round(node.lineHeight * 240),
      },
    }),
  ];
}

export function serializeCodeBlock(node: RenderCodeBlock, ctx: SerializerContext): DocxBlock[] {
  if (ctx.mapping.code !== undefined) {
    const codeStyle = ctx.mapping.code;
    return node.lines.map((runs) =>
      ctx.paragraph({
        style: codeStyle,
        children: [new DocxTextRun({ text: runs.map((run) => run.text).join('') })],
      }),
    );
  }
  return node.lines.map((runs, index) =>
    ctx.paragraph({
      children: runs.map(
        (run) =>
          new DocxTextRun({
            text: run.text,
            font: run.style.fontFamily,
            size: pointsToHalfPoints(run.style.fontSize),
            color: toColor(run.style.color),
            italics: run.style.italic,
            bold: run.style.fontWeight >= 700,
          }),
      ),
      shading: { type: ShadingType.SOLID, color: toColor(node.background) },
      spacing: {
        before: index === 0 ? pointsToTwips(node.spacing.before) : 0,
        after: index === node.lines.length - 1 ? pointsToTwips(node.spacing.after) : 0,
      },
    }),
  );
}

export function serializeQuote(node: RenderQuote, ctx: SerializerContext): DocxBlock[] {
  const indent = pointsToTwips(node.indent);
  const border = {
    left: {
      style: BorderStyle.SINGLE,
      size: Math.round(node.borderWidth * 8),
      color: toColor(node.borderColor),
    },
  };
  return node.children.flatMap((child) => {
    if (child.type === 'paragraph') {
      if (ctx.mapping.quote !== undefined) {
        return [
          ctx.paragraph({ style: ctx.mapping.quote, children: serializeRuns(child.runs, true) }),
        ];
      }
      return [
        ctx.paragraph({
          children: serializeRuns(child.runs),
          alignment: ALIGNMENT[child.alignment],
          indent: { left: indent },
          border,
          spacing: {
            before: pointsToTwips(child.spacing.before),
            after: pointsToTwips(child.spacing.after),
          },
        }),
      ];
    }
    return serializeBlock(child, ctx);
  });
}

export function serializeList(node: RenderList, ctx: SerializerContext, depth = 0): DocxBlock[] {
  const numbering = ctx.registerList(node, depth);
  const templateStyled = ctx.mapping.paragraph !== undefined;
  const base: IParagraphOptions = {
    ...(ctx.mapping.paragraph === undefined ? {} : { style: ctx.mapping.paragraph }),
    spacing: {
      before: pointsToTwips(node.spacing.before),
      after: pointsToTwips(node.spacing.after),
    },
  };
  const textIndent = pointsToTwips(node.indent) * (numbering.level + 1);

  return node.items.flatMap((item) => {
    const [first, ...rest] = item.children;
    // Word attaches the marker to a paragraph, so an item that is empty or
    // starts with another block type gets an empty one to hold it.
    const startsWithText = first !== undefined && first.type === 'paragraph';
    const blocks: DocxBlock[] = [
      ctx.paragraph({
        ...base,
        numbering,
        children: startsWithText ? serializeRuns(first.runs, templateStyled) : [],
      }),
    ];
    for (const child of startsWithText ? rest : item.children) {
      if (child.type === 'list') {
        blocks.push(...serializeList(child, ctx, depth + 1));
      } else if (child.type === 'paragraph') {
        blocks.push(...serializeParagraph(child, ctx, textIndent));
      } else {
        blocks.push(...serializeBlock(child, ctx));
      }
    }
    return blocks;
  });
}

export function serializeTable(node: RenderTable, ctx: SerializerContext): DocxBlock[] {
  const borders = {
    style: BorderStyle.SINGLE,
    size: Math.max(1, Math.round(node.borderWidth * 8)),
    color: toColor(node.borderColor),
  };
  return [
    new Table({
      ...(ctx.mapping.table === undefined ? {} : { style: ctx.mapping.table }),
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: node.rows.map(
        (row) =>
          new TableRow({
            tableHeader: row.header,
            children: row.cells.map((cell) => {
              const base = {
                children: [
                  ctx.paragraph({
                    children: serializeRuns(cell.runs),
                    alignment: ALIGNMENT[cell.alignment],
                  }),
                ],
                borders: {
                  top: borders,
                  bottom: borders,
                  left: borders,
                  right: borders,
                },
              };
              return new TableCell(
                cell.background === ''
                  ? base
                  : {
                      ...base,
                      shading: { type: ShadingType.SOLID, color: toColor(cell.background) },
                    },
              );
            }),
          }),
      ),
    }),
  ];
}

export function serializeImage(node: RenderImage, ctx: SerializerContext): DocxBlock[] {
  // Data-URL and binary asset embedding arrives with the asset manager;
  // until then images render as an aligned alt-text placeholder paragraph.
  return [
    ctx.paragraph({
      children: [
        new DocxTextRun({ text: node.alt === '' ? '[image]' : `[${node.alt}]`, italics: true }),
      ],
      alignment: ALIGNMENT[node.alignment],
      spacing: {
        before: pointsToTwips(node.spacing.before),
        after: pointsToTwips(node.spacing.after),
      },
    }),
  ];
}

export function serializeRule(node: RenderRule, ctx: SerializerContext): DocxBlock[] {
  return [
    ctx.paragraph({
      children: [],
      border: {
        bottom: {
          style: BorderStyle.SINGLE,
          size: Math.max(1, Math.round(node.thickness * 8)),
          color: toColor(node.color),
        },
      },
      spacing: {
        before: pointsToTwips(node.spacing.before),
        after: pointsToTwips(node.spacing.after),
      },
    }),
  ];
}

export function serializeBlock(block: RenderBlock, ctx: SerializerContext): DocxBlock[] {
  switch (block.type) {
    case 'heading':
      return serializeHeading(block, ctx);
    case 'paragraph':
      return serializeParagraph(block, ctx);
    case 'codeBlock':
      return serializeCodeBlock(block, ctx);
    case 'quote':
      return serializeQuote(block, ctx);
    case 'list':
      return serializeList(block, ctx);
    case 'table':
      return serializeTable(block, ctx);
    case 'image':
      return serializeImage(block, ctx);
    case 'rule':
      return serializeRule(block, ctx);
    case 'columns':
      return block.columns.flatMap((col) =>
        col.children.flatMap((child) => serializeBlock(child, ctx)),
      );
    case 'pageBreak':
      return [];
    default: {
      const exhaustive: never = block;
      throw new Error(`Unhandled render block: ${JSON.stringify(exhaustive)}`);
    }
  }
}
