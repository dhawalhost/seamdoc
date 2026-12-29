/**
 * Decides which parts of a template's body survive and where generated
 * content goes. Shared by import (validation) and export (merging).
 */

import type { ContentPlacement } from './types.js';
import { readText, splitContainer, splitElements, type XmlElement } from './xml.js';

/** Users type this in its own paragraph to mark where content goes. */
export const CONTENT_PLACEHOLDER = '{{content}}';

const PLACEHOLDER = /\{\{\s*content\s*\}\}/gi;
const ONLY_PLACEHOLDER = /^\s*\{\{\s*content\s*\}\}\s*$/i;
const COVER_PAGE = /<w:docPartGallery\s+w:val="Cover Pages"\s*\/>/;
const PAGE_BREAK = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';

export class ContentPlaceholderError extends Error {}

export interface TemplateBody {
  readonly placement: ContentPlacement;
  /** Template markup kept before and after the generated content. */
  readonly before: string;
  readonly after: string;
  /** The document's final section properties; null when it has none. */
  readonly sectPr: string | null;
}

/** Separates body content from the document's final section properties. */
export function splitBody(documentXml: string): {
  readonly blocks: readonly XmlElement[];
  readonly sectPr: string | null;
} {
  const elements = splitElements(splitContainer(documentXml, 'w:body')?.inner ?? '');
  const last = elements.at(-1);
  return last?.name === 'w:sectPr'
    ? { blocks: elements.slice(0, -1), sectPr: last.xml }
    : { blocks: elements, sectPr: null };
}

export function analyzeTemplateBody(documentXml: string): TemplateBody {
  const { blocks, sectPr } = splitBody(documentXml);

  const placeholder = findPlaceholder(blocks);
  if (placeholder !== null) {
    // A paragraph can also carry a section break, which must survive.
    const section = splitContainer(blocks[placeholder]!.xml, 'w:sectPr');
    const sectionTag = /<w:sectPr[\s>]/.exec(section?.open ?? '');
    const sectionBreak =
      section === null || sectionTag === null
        ? ''
        : `<w:p><w:pPr>${section.open.slice(sectionTag.index)}${section.inner}</w:sectPr></w:pPr></w:p>`;
    return {
      placement: 'placeholder',
      before: join(blocks.slice(0, placeholder)),
      after: sectionBreak + join(blocks.slice(placeholder + 1)),
      sectPr,
    };
  }

  const cover = blocks.find((block) => block.name === 'w:sdt' && COVER_PAGE.test(block.xml));
  if (cover !== undefined) {
    const endsPage = /<w:br\s[^>]*w:type="page"|<w:sectPr[\s>]/.test(cover.xml);
    return {
      placement: 'cover',
      before: cover.xml + (endsPage ? '' : PAGE_BREAK),
      after: '',
      sectPr,
    };
  }
  return { placement: 'body', before: '', after: '', sectPr };
}

function findPlaceholder(blocks: readonly XmlElement[]): number | null {
  const mentions = blocks.reduce(
    (count, block) => count + (readText(block.xml).match(PLACEHOLDER)?.length ?? 0),
    0,
  );
  if (mentions === 0) {
    return null;
  }
  const index = blocks.findIndex(
    (block) => block.name === 'w:p' && ONLY_PLACEHOLDER.test(readText(block.xml)),
  );
  if (mentions > 1 || index === -1) {
    throw new ContentPlaceholderError(
      `${CONTENT_PLACEHOLDER} must appear once, alone in its own paragraph outside tables and text boxes.`,
    );
  }
  return index;
}

export function join(blocks: readonly XmlElement[]): string {
  return blocks.map((block) => block.xml).join('');
}
