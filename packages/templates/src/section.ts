/** Section properties (`w:sectPr`): headers, footers, and page geometry. */

import { PAGE_SIZES } from '@seamdoc/shared';
import { readAttributes, splitContainer, splitElements } from './xml.js';

const TWIPS_PER_POINT = 20;

/** Leading children in schema order; Word rejects misplaced elements. */
const CHILD_ORDER = [
  'w:headerReference',
  'w:footerReference',
  'w:footnotePr',
  'w:endnotePr',
  'w:type',
  'w:pgSz',
  'w:pgMar',
];

const REFERENCE = /<w:(?:header|footer)Reference\s[^>]*>/g;

export type HeaderFooterKind = 'header' | 'footer';

/** Id of the regular (not first/even page) header or footer, if any. */
export function defaultReferenceId(sectPr: string, kind: HeaderFooterKind): string | null {
  for (const [tag] of sectPr.matchAll(REFERENCE)) {
    const attributes = readAttributes(tag);
    if (tag.startsWith(`<w:${kind}Reference`) && attributes['w:type'] === 'default') {
      return attributes['r:id'] ?? null;
    }
  }
  return null;
}

/**
 * Word omits a header/footer reference when a section repeats the previous
 * one. Spells those out, so the final section can stand on its own.
 */
export function inheritReferences(sectPr: string, documentXml: string): string {
  const key = (tag: string) => `${tag.slice(0, 5)}:${readAttributes(tag)['w:type']}`;
  const inherited = new Map<string, string>();
  for (const [tag] of documentXml.matchAll(REFERENCE)) {
    inherited.set(key(tag), tag);
  }
  for (const [tag] of sectPr.matchAll(REFERENCE)) {
    inherited.delete(key(tag));
  }
  return addChildren(sectPr, [...inherited.values()]);
}

export function addDefaultReference(sectPr: string, kind: HeaderFooterKind, id: string): string {
  return addChildren(sectPr, [`<w:${kind}Reference w:type="default" r:id="${id}"/>`]);
}

/**
 * Applies the exported document's page size and margins. Values Seamdoc's
 * settings cannot represent (custom paper, fixed negative margins) could not
 * have been imported, so the template's own are kept.
 */
export function applyGeometry(sectPr: string, generatedSectPr: string): string {
  const template = childrenOf(sectPr);
  const generated = childrenOf(generatedSectPr);
  const find = (children: readonly { name: string; xml: string }[], name: string) =>
    children.find((child) => child.name === name)?.xml;

  const size = find(template, 'w:pgSz');
  const newSize = find(generated, 'w:pgSz');
  const margins = find(template, 'w:pgMar');
  const newMargins = find(generated, 'w:pgMar');

  const replacements: string[] = [];
  const replaced = new Set<string>();
  if (newSize !== undefined && (size === undefined || isNamedSize(size))) {
    replacements.push(newSize);
    replaced.add('w:pgSz');
  }
  if (newMargins !== undefined && (margins === undefined || hasPlainMargins(margins))) {
    // Header/footer distance and gutter have no Seamdoc setting.
    const {
      'w:header': header,
      'w:footer': footer,
      'w:gutter': gutter,
    } = {
      ...readAttributes(newMargins),
      ...readAttributes(margins ?? ''),
    };
    const sides = readAttributes(newMargins);
    replacements.push(
      `<w:pgMar w:top="${sides['w:top']}" w:right="${sides['w:right']}" w:bottom="${sides['w:bottom']}" w:left="${sides['w:left']}" w:header="${header ?? '708'}" w:footer="${footer ?? '708'}" w:gutter="${gutter ?? '0'}"/>`,
    );
    replaced.add('w:pgMar');
  }
  const kept = template.filter((child) => !replaced.has(child.name)).map((child) => child.xml);
  return addChildren(rebuild(sectPr, kept), replacements);
}

function isNamedSize(pgSz: string): boolean {
  const attributes = readAttributes(pgSz);
  const sides = [Number(attributes['w:w']), Number(attributes['w:h'])]
    .map((twips) => twips / TWIPS_PER_POINT)
    .sort((a, b) => a - b);
  return Object.values(PAGE_SIZES).some(
    ({ width, height }) => Math.abs(width - sides[0]!) < 2 && Math.abs(height - sides[1]!) < 2,
  );
}

function hasPlainMargins(pgMar: string): boolean {
  const attributes = readAttributes(pgMar);
  return ['w:top', 'w:right', 'w:bottom', 'w:left'].every((side) =>
    /^\d+$/.test(attributes[side] ?? ''),
  );
}

function childrenOf(sectPr: string) {
  // Tracked section changes would describe a layout that no longer exists.
  return splitElements(splitContainer(sectPr, 'w:sectPr')?.inner ?? '').filter(
    (child) => child.name !== 'w:sectPrChange',
  );
}

function rebuild(sectPr: string, children: readonly string[]): string {
  const container = splitContainer(sectPr, 'w:sectPr');
  return container === null ? sectPr : `${container.open}${children.join('')}${container.close}`;
}

function addChildren(sectPr: string, additions: readonly string[]): string {
  const rank = (xml: string) => {
    const index = CHILD_ORDER.findIndex((name) => new RegExp(`^<${name}[\\s/>]`).test(xml));
    return index === -1 ? CHILD_ORDER.length : index;
  };
  const children = [...childrenOf(sectPr).map((child) => child.xml), ...additions];
  return rebuild(
    sectPr,
    children.sort((a, b) => rank(a) - rank(b)),
  );
}
