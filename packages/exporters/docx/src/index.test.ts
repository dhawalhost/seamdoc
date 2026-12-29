import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { renderMarkdown } from '@seamdoc/core';
import { DEFAULT_DOCUMENT_METADATA, DEFAULT_DOCUMENT_SETTINGS } from '@seamdoc/shared';
import { docxExporter } from './index.js';

const FIXTURE_MARKDOWN = `# Seamdoc Golden Document

An introduction paragraph with **bold**, *italic*, \`inline code\`, and a
[link](https://example.com).

## Lists

1. First
2. Second

- Bullet one
- Bullet two

## Table

| Name | Role |
| :--- | ---: |
| Ada  | Engineer |

> A block quote to verify quote styling.

\`\`\`typescript
const answer = 42;
\`\`\`

---

![Golden diagram](https://example.com/diagram.png)

Final paragraph.
`;

async function exportFixture(theme = 'minimal') {
  const outcome = renderMarkdown(FIXTURE_MARKDOWN, {
    theme,
    metadata: { title: 'Golden' },
    settings: { header: 'Seamdoc', footer: '', pageNumbers: true },
  });
  return docxExporter.export(outcome.renderDocument, {
    filename: 'golden',
    metadata: { ...DEFAULT_DOCUMENT_METADATA, title: 'Golden' },
  });
}

/**
 * Relationship IDs (r:id) are generated randomly by the docx library and are
 * Word-internal identifiers with no user-visible effect; they are normalized
 * before comparison (see docs/03-decisions/0001-docx-relationship-ids.md).
 */
function normalizeRelationshipIds(xml: string): string {
  return xml
    .replace(/r:id="rId[^"]*"/g, 'r:id="rId-NORMALIZED"')
    .replace(/Id="rId[^"]*"/g, 'Id="rId-NORMALIZED"');
}

async function extractDocumentXml(data: ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(data);
  const file = zip.file('word/document.xml');
  expect(file).not.toBeNull();
  return normalizeRelationshipIds(await file!.async('string'));
}

async function extractRels(data: ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(data);
  const file = zip.file('word/_rels/document.xml.rels');
  expect(file).not.toBeNull();
  return file!.async('string');
}

describe('DocxExporter', () => {
  it('declares the exporter SDK contract', () => {
    expect(docxExporter.id).toBe('docx');
    expect(docxExporter.supports('docx')).toBe(true);
    expect(docxExporter.supports('pdf')).toBe(false);
  });

  it('produces a valid DOCX package', async () => {
    const result = await exportFixture();
    expect(result.filename).toBe('golden.docx');
    expect(result.mimeType).toContain('wordprocessingml');
    // DOCX files are ZIP archives: PK magic bytes.
    const bytes = new Uint8Array(result.data.slice(0, 2));
    expect([...bytes]).toEqual([0x50, 0x4b]);

    const zip = await JSZip.loadAsync(result.data);
    expect(zip.file('word/document.xml')).not.toBeNull();
    expect(zip.file('[Content_Types].xml')).not.toBeNull();
  });

  it('serializes every fixture node type into document.xml', async () => {
    const result = await exportFixture();
    const xml = await extractDocumentXml(result.data);
    expect(xml).toContain('Seamdoc Golden Document');
    expect(xml).toContain('<w:tbl>');
    expect(xml).toContain('const');
    expect(xml).toContain('answer');
    expect(xml).toContain('42');
    expect(xml).toContain('<w:hyperlink');
    expect(xml).toContain('Final paragraph.');
    expect(xml).toContain('Golden diagram');
    // Hyperlink targets live in the relationships part of the package.
    const rels = await extractRels(result.data);
    expect(rels).toContain('https://example.com');
  });

  it('is deterministic: same input produces identical document.xml', async () => {
    const [a, b] = await Promise.all([exportFixture(), exportFixture()]);
    const [xmlA, xmlB] = await Promise.all([
      extractDocumentXml(a.data),
      extractDocumentXml(b.data),
    ]);
    expect(xmlA).toBe(xmlB);
  });

  it('matches the golden snapshot of document.xml', async () => {
    const result = await exportFixture();
    const xml = await extractDocumentXml(result.data);
    expect(xml).toMatchSnapshot();
  });

  it('themes change styling without changing content', async () => {
    const minimal = await extractDocumentXml((await exportFixture('minimal')).data);
    const github = await extractDocumentXml((await exportFixture('github')).data);
    expect(minimal).not.toBe(github);
    expect(github).toContain('Seamdoc Golden Document');
  });

  it('applies a template: embedded styles.xml and mapped paragraph styles', async () => {
    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="AcmeHeading1"><w:name w:val="Acme Heading 1"/></w:style>
  <w:style w:type="paragraph" w:styleId="AcmeBody"><w:name w:val="Acme Body"/></w:style>
  <w:style w:type="paragraph" w:styleId="AcmeHeader"><w:name w:val="Acme Header"/></w:style>
  <w:style w:type="paragraph" w:styleId="AcmeFooter"><w:name w:val="Acme Footer"/></w:style>
</w:styles>`;
    const outcome = renderMarkdown(FIXTURE_MARKDOWN, {
      theme: 'minimal',
      settings: { header: 'MyHeader', footer: 'MyFooter', pageNumbers: true },
    });
    const result = await docxExporter.export(outcome.renderDocument, {
      filename: 'templated',
      metadata: DEFAULT_DOCUMENT_METADATA,
      template: {
        stylesXml,
        mapping: {
          h1: 'AcmeHeading1',
          paragraph: 'AcmeBody',
          header: 'AcmeHeader',
          footer: 'AcmeFooter',
        },
      },
    });

    const zip = await JSZip.loadAsync(result.data);
    const embeddedStyles = await zip.file('word/styles.xml')!.async('string');
    expect(embeddedStyles).toContain('AcmeHeading1');

    const headerXml = await zip.file('word/header1.xml')!.async('string');
    const footerXml = await zip.file('word/footer1.xml')!.async('string');
    expect(headerXml).toContain('<w:pStyle w:val="AcmeHeader"/>');
    expect(footerXml).toContain('<w:pStyle w:val="AcmeFooter"/>');

    const xml = await extractDocumentXml(result.data);
    expect(xml).toContain('<w:pStyle w:val="AcmeHeading1"/>');
    expect(xml).toContain('<w:pStyle w:val="AcmeBody"/>');
    // Template-styled paragraphs must not carry direct font formatting.
    const headingChunk = xml.slice(xml.indexOf('AcmeHeading1'), xml.indexOf('Golden Document'));
    expect(headingChunk).not.toContain('<w:rFonts');
    // List item paragraphs also follow the mapped paragraph style.
    const bulletIndex = xml.indexOf('Bullet one');
    const bulletChunk = xml.slice(xml.lastIndexOf('<w:p>', bulletIndex), bulletIndex);
    expect(bulletChunk).toContain('<w:pStyle w:val="AcmeBody"/>');
  });

  it('rejects render trees with a wrong version', async () => {
    const outcome = renderMarkdown('x');
    const broken = { ...outcome.renderDocument, version: 99 };
    await expect(
      docxExporter.export(broken, {
        filename: 'x',
        metadata: DEFAULT_DOCUMENT_METADATA,
      }),
    ).rejects.toThrow('Unsupported render tree version');
  });

  it('exports DOCX with brand logo and watermark text', async () => {
    const outcome = renderMarkdown('Testing watermark logo in Word', {
      theme: 'minimal',
      settings: {
        ...DEFAULT_DOCUMENT_SETTINGS,
        activeBrandPackId: 'acme',
      },
    });
    const result = await docxExporter.export(outcome.renderDocument, {
      filename: 'branded',
      metadata: DEFAULT_DOCUMENT_METADATA,
    });
    expect(result.data.byteLength).toBeGreaterThan(1000);
    const zip = await JSZip.loadAsync(result.data);
    const headerXml = await zip.file('word/header1.xml')!.async('string');
    expect(headerXml).toContain('ACME');
  });

  describe('native Word structure', () => {
    const TEMPLATE_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="AcmeBody"><w:name w:val="Acme Body"/></w:style>
</w:styles>`;

    async function exportParts(markdown: string, templated = false) {
      const outcome = renderMarkdown(markdown, { theme: 'minimal' });
      const result = await docxExporter.export(outcome.renderDocument, {
        filename: 'x',
        metadata: DEFAULT_DOCUMENT_METADATA,
        ...(templated
          ? { template: { stylesXml: TEMPLATE_STYLES, mapping: { paragraph: 'AcmeBody' } } }
          : {}),
      });
      const zip = await JSZip.loadAsync(result.data);
      const read = (path: string) => zip.file(path)!.async('string');
      return {
        pages: outcome.renderDocument.pages.length,
        xml: await read('word/document.xml'),
        styles: await read('word/styles.xml'),
        numbering: await read('word/numbering.xml'),
      };
    }

    /** The `<w:p>` element whose text contains `text`. */
    function paragraphWith(xml: string, text: string): string {
      const match = [...xml.matchAll(/<w:p>.*?<\/w:p>/gs)].find(([p]) => p.includes(text));
      expect(match, `paragraph containing "${text}"`).toBeDefined();
      return match![0];
    }

    /** Resolves a list paragraph to its numbering level definition. */
    function listLevel(parts: { xml: string; numbering: string }, text: string) {
      const paragraph = paragraphWith(parts.xml, text);
      const level = /<w:ilvl w:val="(\d+)"/.exec(paragraph)![1]!;
      const numId = /<w:numId w:val="(\d+)"/.exec(paragraph)![1]!;
      const num = new RegExp(`<w:num w:numId="${numId}".*?</w:num>`, 's').exec(parts.numbering)![0];
      const abstractId = /<w:abstractNumId w:val="(\d+)"/.exec(num)![1]!;
      const abstract = new RegExp(
        `<w:abstractNum [^>]*w:abstractNumId="${abstractId}".*?</w:abstractNum>`,
        's',
      ).exec(parts.numbering)![0];
      const definition = new RegExp(`<w:lvl w:ilvl="${level}".*?</w:lvl>`, 's').exec(abstract)![0];
      return {
        level: Number(level),
        numId,
        format: /<w:numFmt w:val="(\w+)"/.exec(definition)![1],
        start: Number(/<w:start w:val="(\d+)"/.exec(definition)![1]),
      };
    }

    it('uses the built-in heading styles and puts theme formatting in them', async () => {
      const { xml, styles } = await exportParts('# One\n\n## Two\n\n###### Six');
      expect(paragraphWith(xml, 'One')).toContain('<w:pStyle w:val="Heading1"/>');
      expect(paragraphWith(xml, 'Two')).toContain('<w:pStyle w:val="Heading2"/>');
      expect(paragraphWith(xml, 'Six')).toContain('<w:pStyle w:val="Heading6"/>');
      // Direct formatting would override the style and block restyling.
      expect(paragraphWith(xml, 'One')).not.toContain('<w:rPr>');
      const heading1 = /<w:style [^>]*w:styleId="Heading1".*?<\/w:style>/s.exec(styles)![0];
      expect(heading1).toContain('w:ascii="Inter"');
      expect(heading1).toContain('<w:keepNext/>');
      expect(heading1).toContain('<w:outlineLvl w:val="0"/>');
    });

    it('keeps inline formatting inside headings', async () => {
      const { xml } = await exportParts('# Use `npm` and [docs](https://example.com)');
      const heading = paragraphWith(xml, 'Use ');
      expect(heading).toContain('<w:hyperlink');
      expect(heading).toContain('w:ascii="Courier New"');
    });

    it('marks headings by outline level when the template maps no heading style', async () => {
      const { xml } = await exportParts('## Two', true);
      expect(paragraphWith(xml, 'Two')).toContain('<w:outlineLvl w:val="1"/>');
    });

    it.each([false, true])('writes real Word lists (template: %s)', async (templated) => {
      const parts = await exportParts('- apple\n- pear\n\n1. one\n2. two', templated);
      expect(listLevel(parts, 'apple')).toMatchObject({ level: 0, format: 'bullet' });
      expect(listLevel(parts, 'one')).toMatchObject({ level: 0, format: 'decimal', start: 1 });
      expect(listLevel(parts, 'one').numId).toBe(listLevel(parts, 'two').numId);
      expect(parts.xml).not.toContain('• ');
      expect(parts.xml).not.toContain('1. ');
    });

    it('restarts separate lists, honors start numbers, and nests levels', async () => {
      const parts = await exportParts(
        '1. first\n\n   5. nested\n      - deep\n2. second\n\nBetween.\n\n7. seventh',
      );
      expect(listLevel(parts, 'nested')).toMatchObject({ level: 1, format: 'decimal', start: 5 });
      expect(listLevel(parts, 'deep')).toMatchObject({ level: 2, format: 'bullet' });
      expect(listLevel(parts, 'seventh')).toMatchObject({ level: 0, start: 7 });
      expect(listLevel(parts, 'second').numId).toBe(listLevel(parts, 'first').numId);
      expect(listLevel(parts, 'seventh').numId).not.toBe(listLevel(parts, 'first').numId);
    });

    it('indents continuation paragraphs without giving them a marker', async () => {
      const { xml } = await exportParts('- item\n\n  continued');
      const continued = paragraphWith(xml, 'continued');
      expect(continued).not.toContain('<w:numPr>');
      expect(continued).toMatch(/<w:ind w:left="[1-9]\d*"/);
    });

    it('lets Word paginate: estimated pages add no sections or breaks', async () => {
      const long = Array.from({ length: 80 }, (_, i) => `Paragraph ${i} ${'words '.repeat(60)}`);
      const { pages, xml } = await exportParts(long.join('\n\n'));
      expect(pages).toBeGreaterThan(3);
      expect(xml.match(/<w:sectPr/g)).toHaveLength(1);
      expect(xml).not.toContain('<w:pageBreakBefore/>');
    });

    it.each([
      ['paragraph', 'After'],
      ['heading', '# After'],
      ['list', '- After'],
      ['table', '| After |\n| --- |\n| x |'],
    ])('starts a new page at an explicit break before a %s', async (_kind, next) => {
      const { xml } = await exportParts(`Before\n\n<!-- pagebreak -->\n\n${next}\n\nLast`);
      expect(paragraphWith(xml, 'After')).toContain('<w:pageBreakBefore/>');
      expect(xml.match(/<w:pageBreakBefore\/>/g)).toHaveLength(1);
      expect(xml.match(/<w:sectPr/g)).toHaveLength(1);
    });

    it('exports reference links with their text', async () => {
      const { xml } = await exportParts('See [the docs][d].\n\n[d]: https://example.com');
      expect(paragraphWith(xml, 'the docs')).toContain('<w:hyperlink');
    });
  });
});
