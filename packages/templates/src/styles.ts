/**
 * Resolves the styles generated markup uses against a template. Template
 * styles always win; only styles it lacks are added, so no style id is ever
 * defined twice.
 */

import { readAttributes, splitContainer, splitElements } from './xml.js';

const REFERENCE = /(<w:(pStyle|rStyle|tblStyle|basedOn|next|link) w:val=")([^"]+)"/g;

interface StyleDefinition {
  readonly id: string;
  readonly name: string;
  readonly xml: string;
}

export interface StyleMerger {
  /** Points `xml` at template styles, adding the ones the template lacks. */
  adopt(xml: string): string;
  toXml(): string;
}

export function mergeStyles(templateXml: string, generatedXml: string): StyleMerger {
  const container = splitContainer(templateXml, 'w:styles');
  if (container === null) {
    throw new Error('The template has an invalid styles part.');
  }
  const ids = new Set<string>();
  const idsByName = new Map<string, string>();
  for (const style of readStyles(templateXml)) {
    ids.add(style.id);
    // Localized Word keeps English names but translates ids.
    idsByName.set(style.name.toLowerCase(), style.id);
  }
  const available = new Map(readStyles(generatedXml).map((style) => [style.id, style]));
  const added: string[] = [];

  const resolve = (id: string): string => {
    if (ids.has(id)) {
      return id;
    }
    const style = available.get(id);
    const sameName = idsByName.get((style?.name ?? id).toLowerCase());
    if (sameName !== undefined) {
      return sameName;
    }
    if (style !== undefined) {
      // Registered first: styles may refer to each other in a cycle.
      ids.add(id);
      idsByName.set(style.name.toLowerCase(), id);
      added.push(adopt(style.xml));
    }
    return id;
  };
  const adopt = (xml: string): string =>
    xml.replace(
      REFERENCE,
      (_match, prefix: string, _tag: string, id: string) => `${prefix}${resolve(id)}"`,
    );

  return {
    adopt,
    toXml: () => `${container.open}${container.inner}${added.join('')}${container.close}`,
  };
}

function readStyles(stylesXml: string): StyleDefinition[] {
  return splitElements(splitContainer(stylesXml, 'w:styles')?.inner ?? '')
    .filter((element) => element.name === 'w:style')
    .map((element) => {
      const id = readAttributes(element.xml)['w:styleId'] ?? '';
      return {
        id,
        name: /<w:name\s+w:val="([^"]+)"/.exec(element.xml)?.[1] ?? id,
        xml: element.xml,
      };
    });
}
