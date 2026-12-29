/** Read/write access to the parts and relationships of a DOCX package. */

import JSZip from 'jszip';
import { readAttributes, splitContainer, splitElements } from './xml.js';

const CONTENT_TYPES = '[Content_Types].xml';
const RELS_NAMESPACE = 'http://schemas.openxmlformats.org/package/2006/relationships';
const TYPES_NAMESPACE = 'http://schemas.openxmlformats.org/package/2006/content-types';
const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

export interface Relationship {
  readonly id: string;
  readonly type: string;
  readonly target: string;
  readonly external: boolean;
}

/** `http://…/relationships/header` → `header` (also for Microsoft's URIs). */
export function relationshipKind(relationship: Relationship): string {
  return relationship.type.slice(relationship.type.lastIndexOf('/') + 1);
}

export class DocxPackage {
  private constructor(private readonly zip: JSZip) {}

  static async load(data: ArrayBuffer | Uint8Array | string): Promise<DocxPackage> {
    // Strings are base64, the JSON-safe form template profiles use.
    return new DocxPackage(await JSZip.loadAsync(data, { base64: typeof data === 'string' }));
  }

  async read(path: string): Promise<string | null> {
    return (await this.zip.file(path)?.async('string')) ?? null;
  }

  write(path: string, content: string): void {
    this.zip.file(path, content);
  }

  async copyPart(source: DocxPackage, from: string, to: string): Promise<void> {
    const data = await source.zip.file(from)?.async('uint8array');
    if (data === undefined) {
      throw new Error(`The generated document is missing "${from}".`);
    }
    this.zip.file(to, data);
    const contentType = await source.contentType(from);
    if (contentType !== null) {
      await this.setContentType(to, contentType);
    }
  }

  async relationships(part: string): Promise<Relationship[]> {
    const xml = await this.read(relsPath(part));
    const inner = splitContainer(xml ?? '', 'Relationships')?.inner ?? '';
    return splitElements(inner).map((element) => {
      const attributes = readAttributes(element.xml);
      return {
        id: attributes['Id'] ?? '',
        type: attributes['Type'] ?? '',
        // Kept XML-escaped, since it is only ever written back.
        target: attributes['Target'] ?? '',
        external: attributes['TargetMode'] === 'External',
      };
    });
  }

  setRelationships(part: string, relationships: readonly Relationship[]): void {
    const items = relationships
      .map(
        ({ id, type, target, external }) =>
          `<Relationship Id="${id}" Type="${type}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`,
      )
      .join('');
    this.write(
      relsPath(part),
      `${XML_HEADER}<Relationships xmlns="${RELS_NAMESPACE}">${items}</Relationships>`,
    );
  }

  async contentType(path: string): Promise<string | null> {
    const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
    let fallback: string | null = null;
    for (const entry of await this.contentTypeEntries()) {
      const attributes = readAttributes(entry);
      if (attributes['PartName']?.toLowerCase() === `/${path}`.toLowerCase()) {
        return attributes['ContentType'] ?? null;
      }
      if (attributes['Extension']?.toLowerCase() === extension) {
        fallback = attributes['ContentType'] ?? null;
      }
    }
    return fallback;
  }

  async setContentType(path: string, contentType: string): Promise<void> {
    const entries = await this.entriesExcept(new Set([`/${path}`.toLowerCase()]));
    entries.push(`<Override PartName="/${path}" ContentType="${contentType}"/>`);
    this.writeContentTypes(entries);
  }

  /** Deletes every part that can no longer be reached from the package root. */
  async removeUnreachableParts(): Promise<void> {
    const reachable = new Set<string>([CONTENT_TYPES.toLowerCase(), relsPath('').toLowerCase()]);
    const queue = [''];
    for (let part = queue.pop(); part !== undefined; part = queue.pop()) {
      for (const relationship of await this.relationships(part)) {
        const target = resolveTarget(part, relationship.target);
        if (!relationship.external && !reachable.has(target.toLowerCase())) {
          reachable.add(target.toLowerCase());
          reachable.add(relsPath(target).toLowerCase());
          queue.push(target);
        }
      }
    }
    const removed = new Set<string>();
    for (const [path, entry] of Object.entries(this.zip.files)) {
      if (!entry.dir && !reachable.has(path.toLowerCase())) {
        this.zip.remove(path);
        removed.add(`/${path}`.toLowerCase());
      }
    }
    this.writeContentTypes(await this.entriesExcept(removed));
  }

  async toArrayBuffer(): Promise<ArrayBuffer> {
    return this.zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
  }

  async toBase64(): Promise<string> {
    return this.zip.generateAsync({ type: 'base64', compression: 'DEFLATE' });
  }

  private async contentTypeEntries(): Promise<string[]> {
    const xml = await this.read(CONTENT_TYPES);
    const inner = splitContainer(xml ?? '', 'Types')?.inner ?? '';
    return splitElements(inner).map((element) => element.xml);
  }

  private async entriesExcept(partNames: ReadonlySet<string>): Promise<string[]> {
    return (await this.contentTypeEntries()).filter(
      (entry) => !partNames.has(readAttributes(entry)['PartName']?.toLowerCase() ?? ''),
    );
  }

  private writeContentTypes(entries: readonly string[]): void {
    this.write(
      CONTENT_TYPES,
      `${XML_HEADER}<Types xmlns="${TYPES_NAMESPACE}">${entries.join('')}</Types>`,
    );
  }
}

/** `word/document.xml` → `word/_rels/document.xml.rels`; '' is the package. */
function relsPath(part: string): string {
  const slash = part.lastIndexOf('/') + 1;
  return `${part.slice(0, slash)}_rels/${part.slice(slash)}.rels`;
}

/** Resolves a relationship target against the part that owns it. */
export function resolveTarget(part: string, target: string): string {
  const segments = target.startsWith('/') ? [] : part.split('/').slice(0, -1);
  for (const segment of target.split('/')) {
    if (segment === '..') {
      segments.pop();
    } else if (segment !== '' && segment !== '.') {
      segments.push(segment);
    }
  }
  return segments.join('/');
}
