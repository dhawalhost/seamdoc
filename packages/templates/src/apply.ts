/**
 * Puts generated content into a Word template. The template file is the
 * base and generated parts are merged into it, so its headers, footers,
 * cover page, theme, fonts, and images carry over untouched.
 */

import type { ExportTemplate } from '@seamdoc/types';
import { mergeNumbering } from './numbering.js';
import { DocxPackage, relationshipKind, resolveTarget, type Relationship } from './package.js';
import { analyzeTemplateBody, join, splitBody } from './placement.js';
import {
  addDefaultReference,
  applyGeometry,
  defaultReferenceId,
  inheritReferences,
} from './section.js';
import { mergeStyles } from './styles.js';
import { mergeNamespaces, splitContainer } from './xml.js';

const DOCUMENT = 'word/document.xml';
const STYLES = 'word/styles.xml';
const NUMBERING = 'word/numbering.xml';
const CORE_PROPERTIES = 'docProps/core.xml';
const NOTES = { footnotes: 'w:footnote', endnotes: 'w:endnote' } as const;

const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006/relationships/metadata';
const WORD_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
const CORE_TYPE = 'application/vnd.openxmlformats-package.core-properties+xml';

/** Package-level parts to keep; drops thumbnails, signatures, and ribbons. */
const ROOT_KINDS = new Set([
  'officeDocument',
  'core-properties',
  'extended-properties',
  'custom-properties',
]);

/** Document parts Word finds by type; others must be referenced by id. */
const IMPLICIT_KINDS = new Set([
  'styles',
  'stylesWithEffects',
  'numbering',
  'settings',
  'webSettings',
  'fontTable',
  'theme',
  'footnotes',
  'endnotes',
  'glossaryDocument',
  'customXml',
]);

const COMMENT_KINDS = new Set([
  'comments',
  'commentsExtended',
  'commentsIds',
  'commentsExtensible',
  'people',
]);

export async function applyTemplate(
  generatedData: ArrayBuffer,
  template: ExportTemplate,
): Promise<ArrayBuffer> {
  const generated = await DocxPackage.load(generatedData);
  if (template.docx === undefined) {
    return applyStylesOnly(generated, template.stylesXml);
  }
  const target = await DocxPackage.load(template.docx);

  const templateXml = await readPart(target, DOCUMENT);
  const generatedXml = await readPart(generated, DOCUMENT);
  const body = analyzeTemplateBody(templateXml);
  const generatedBody = splitBody(generatedXml);
  const container = splitContainer(templateXml, 'w:body');
  if (container === null || generatedBody.sectPr === null) {
    throw new Error('The template or generated document has no body.');
  }

  const parts = new PartImporter(generated, target, await target.relationships(DOCUMENT));
  await parts.load();

  // Later sections keep their own setup when content goes before them.
  const contentIsInFinalSection = !body.after.includes('<w:sectPr');
  let sectPr = body.sectPr ?? '<w:sectPr></w:sectPr>';
  const chrome: string[] = [];
  sectPr = inheritReferences(sectPr, templateXml);
  if (contentIsInFinalSection) {
    sectPr = applyGeometry(sectPr, generatedBody.sectPr);
    for (const kind of ['header', 'footer'] as const) {
      const id = defaultReferenceId(generatedBody.sectPr, kind);
      if (id !== null && defaultReferenceId(sectPr, kind) === null) {
        const imported = await parts.importById(id);
        sectPr = addDefaultReference(sectPr, kind, imported.id);
        chrome.push(imported.path);
      }
    }
  }

  let content = join(generatedBody.blocks);
  content = await parts.importReferences(content);
  content = await mergeNumberingPart(generated, target, parts, content);

  const styles = mergeStyles(await readPart(target, STYLES), await readPart(generated, STYLES));
  content = styles.adopt(content);
  for (const path of chrome) {
    target.write(path, styles.adopt(await readPart(target, path)));
  }
  target.write(STYLES, styles.toXml());

  const documentXml = mergeNamespaces(
    `${container.open}${body.before}${content}${body.after}${sectPr}${container.close}`,
    generatedXml,
    'w:document',
  );
  target.write(DOCUMENT, documentXml);
  // Also turns .dotx/.docm packages into the regular document being saved.
  await target.setContentType(DOCUMENT, `${WORD_TYPE}.document.main+xml`);

  await writeProperties(generated, target);
  target.setRelationships(DOCUMENT, liveRelationships(parts.relationships, documentXml));
  await removeUnusedNotes(target, documentXml);
  await target.removeUnreachableParts();
  return target.toArrayBuffer();
}

/** Profiles without the template file only contribute their styles. */
async function applyStylesOnly(generated: DocxPackage, stylesXml: string): Promise<ArrayBuffer> {
  const styles = mergeStyles(stylesXml, await readPart(generated, STYLES));
  const relationships = await generated.relationships(DOCUMENT);
  const chrome = relationships
    .filter((relationship) => ['header', 'footer'].includes(relationshipKind(relationship)))
    .map((relationship) => resolveTarget(DOCUMENT, relationship.target));
  for (const path of [DOCUMENT, ...chrome]) {
    generated.write(path, styles.adopt(await readPart(generated, path)));
  }
  generated.write(STYLES, styles.toXml());
  return generated.toArrayBuffer();
}

async function readPart(source: DocxPackage, path: string): Promise<string> {
  const xml = await source.read(path);
  if (xml === null) {
    throw new Error(`The document is missing "${path}".`);
  }
  return xml;
}

/** Copies what generated markup refers to, under ids free in the template. */
class PartImporter {
  readonly relationships: Relationship[];
  private available: readonly Relationship[] = [];
  private readonly imported = new Map<string, { id: string; path: string }>();

  constructor(
    private readonly source: DocxPackage,
    private readonly target: DocxPackage,
    relationships: readonly Relationship[],
  ) {
    this.relationships = [...relationships];
  }

  async load(): Promise<void> {
    this.available = await this.source.relationships(DOCUMENT);
  }

  async importById(id: string): Promise<{ id: string; path: string }> {
    const known = this.imported.get(id);
    if (known !== undefined) {
      return known;
    }
    const relationship = this.available.find((entry) => entry.id === id);
    if (relationship === undefined) {
      throw new Error(`The generated document has a dangling reference "${id}".`);
    }
    let path = '';
    let target = relationship.target;
    if (!relationship.external) {
      const from = resolveTarget(DOCUMENT, relationship.target);
      target = `seamdoc-${from.slice(from.lastIndexOf('/') + 1)}`;
      path = `word/${target}`;
      await this.target.copyPart(this.source, from, path);
    }
    const result = { id: this.add(relationship.type, target, relationship.external), path };
    this.imported.set(id, result);
    return result;
  }

  add(type: string, target: string, external = false): string {
    const taken = new Set(this.relationships.map((entry) => entry.id));
    let index = 1;
    while (taken.has(`rIdSeamdoc${index}`)) {
      index += 1;
    }
    const id = `rIdSeamdoc${index}`;
    this.relationships.push({ id, type, target, external });
    return id;
  }

  /** Rewrites every relationship attribute (`r:id`, `r:embed`, …) in `xml`. */
  async importReferences(xml: string): Promise<string> {
    const pattern = /(\sr:(?:id|embed|link)=")([^"]+)"/g;
    for (const match of xml.matchAll(pattern)) {
      await this.importById(match[2]!);
    }
    return xml.replace(
      pattern,
      (_match, prefix: string, id: string) => `${prefix}${this.imported.get(id)!.id}"`,
    );
  }
}

async function mergeNumberingPart(
  generated: DocxPackage,
  target: DocxPackage,
  parts: PartImporter,
  content: string,
): Promise<string> {
  if (!content.includes('<w:numId ')) {
    return content;
  }
  const relationship = parts.relationships.find((entry) => relationshipKind(entry) === 'numbering');
  const path =
    relationship === undefined ? NUMBERING : resolveTarget(DOCUMENT, relationship.target);
  const merged = mergeNumbering(
    relationship === undefined ? null : await target.read(path),
    await readPart(generated, NUMBERING),
    content,
  );
  target.write(path, merged.numberingXml);
  if (relationship === undefined) {
    parts.add(`${OFFICE}/numbering`, 'numbering.xml');
    await target.setContentType(path, `${WORD_TYPE}.numbering+xml`);
  }
  return merged.content;
}

/** The new document's title and author replace the template's. */
async function writeProperties(generated: DocxPackage, target: DocxPackage): Promise<void> {
  const root = (await target.relationships('')).filter((entry) =>
    ROOT_KINDS.has(relationshipKind(entry)),
  );
  const existing = root.find((entry) => relationshipKind(entry) === 'core-properties');
  if (existing === undefined) {
    root.push({
      id: 'rIdSeamdocCore',
      type: `${PACKAGE}/core-properties`,
      target: CORE_PROPERTIES,
      external: false,
    });
    await target.setContentType(CORE_PROPERTIES, CORE_TYPE);
  }
  target.write(
    existing === undefined ? CORE_PROPERTIES : resolveTarget('', existing.target),
    await readPart(generated, CORE_PROPERTIES),
  );
  target.setRelationships('', root);
}

/**
 * Drops relationships the new body no longer uses, so sample text, images,
 * comments, and macros from the template never leak into exports.
 */
function liveRelationships(
  relationships: readonly Relationship[],
  documentXml: string,
): Relationship[] {
  const hasComments = documentXml.includes('<w:commentReference');
  return relationships.filter((relationship) => {
    const kind = relationshipKind(relationship);
    return (
      IMPLICIT_KINDS.has(kind) ||
      (COMMENT_KINDS.has(kind) && hasComments) ||
      documentXml.includes(`"${relationship.id}"`)
    );
  });
}

/** Removes footnotes and endnotes whose reference left with the old body. */
async function removeUnusedNotes(target: DocxPackage, documentXml: string): Promise<void> {
  const relationships = await target.relationships(DOCUMENT);
  for (const [kind, element] of Object.entries(NOTES)) {
    const relationship = relationships.find((entry) => relationshipKind(entry) === kind);
    if (relationship === undefined) {
      continue;
    }
    const path = resolveTarget(DOCUMENT, relationship.target);
    const used = new Set(
      [...documentXml.matchAll(new RegExp(`<${element}Reference\\s[^>]*w:id="(-?\\d+)"`, 'g'))].map(
        (match) => match[1],
      ),
    );
    const notes = (await readPart(target, path)).replace(
      new RegExp(`<${element}\\s([^>]*)>.*?</${element}>`, 'gs'),
      (note: string, attributes: string) => {
        const id = /w:id="(-?\d+)"/.exec(attributes)?.[1];
        // Typed notes are the separator lines Word requires.
        return attributes.includes('w:type=') || used.has(id) ? note : '';
      },
    );
    target.write(path, notes);
    const noteRelationships = await target.relationships(path);
    if (noteRelationships.length > 0) {
      target.setRelationships(
        path,
        noteRelationships.filter((entry) => notes.includes(`"${entry.id}"`)),
      );
    }
  }
}
