/**
 * Minimal OpenXML helpers. They work on strings so the template engine runs
 * the same in browsers and Node, and so untouched markup stays byte-identical.
 */

const TOKEN =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;

export interface XmlElement {
  readonly name: string;
  readonly xml: string;
}

/** Splits markup into its top-level elements, dropping text between them. */
export function splitElements(xml: string): XmlElement[] {
  const elements: XmlElement[] = [];
  let depth = 0;
  let start = 0;
  let name = '';
  for (const match of xml.matchAll(TOKEN)) {
    const tag = match[2];
    if (tag === undefined) {
      continue;
    }
    const closing = match[1] === '/';
    const selfClosing = match[4] === '/';
    if (!closing && depth === 0) {
      start = match.index;
      name = tag;
    }
    if (closing) {
      depth -= 1;
    } else if (!selfClosing) {
      depth += 1;
    }
    if (depth === 0) {
      elements.push({ name, xml: xml.slice(start, match.index + match[0].length) });
    }
  }
  return elements;
}

export interface XmlContainer {
  /** Everything up to and including the opening tag. */
  readonly open: string;
  readonly inner: string;
  /** The closing tag and everything after it. */
  readonly close: string;
}

/** Splits a document around the first element called `name`. */
export function splitContainer(xml: string, name: string): XmlContainer | null {
  const opening = new RegExp(`<${name}(?=[\\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>`).exec(xml);
  if (opening === null) {
    return null;
  }
  const start = opening.index + opening[0].length;
  if (opening[0].endsWith('/>')) {
    return {
      open: `${xml.slice(0, opening.index)}${opening[0].slice(0, -2)}>`,
      inner: '',
      close: `</${name}>${xml.slice(start)}`,
    };
  }
  const end = xml.lastIndexOf(`</${name}>`);
  return end < start
    ? null
    : { open: xml.slice(0, start), inner: xml.slice(start, end), close: xml.slice(end) };
}

/** Reads the attributes of the first tag in `xml`. */
export function readAttributes(xml: string): Record<string, string> {
  const tag = /<[\w:.-]+((?:[^>"']|"[^"]*"|'[^']*')*)>/.exec(xml)?.[1] ?? '';
  const attributes: Record<string, string> = {};
  for (const match of tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attributes[match[1]!] = match[2] ?? match[3] ?? '';
  }
  return attributes;
}

/** Concatenated visible text (`w:t`) of a WordprocessingML fragment. */
export function readText(xml: string): string {
  return [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((match) => match[1]).join('');
}

/** Adds namespace declarations `target` lacks to its root element. */
export function mergeNamespaces(target: string, source: string, root: string): string {
  const rootTag = new RegExp(`<${root}(?=[\\s>/])(?:[^>"']|"[^"]*"|'[^']*')*>`);
  const existing = readAttributes(rootTag.exec(target)?.[0] ?? '');
  const missing = Object.entries(readAttributes(rootTag.exec(source)?.[0] ?? ''))
    .filter(([name]) => name.startsWith('xmlns:') && existing[name] === undefined)
    .map(([name, value]) => ` ${name}="${value}"`)
    .join('');
  return target.replace(rootTag, (tag) => tag.replace(`<${root}`, () => `<${root}${missing}`));
}
