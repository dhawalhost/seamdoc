import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { applyTemplate } from './apply.js';
import { importTemplate, TemplateImportError } from './import.js';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const WORD_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml';

type Parts = Record<string, string>;

const p = (text: string, props = '') => `<w:p>${props}<w:r><w:t>${text}</w:t></w:r></w:p>`;
const rel = (id: string, kind: string, target: string, extra = '') =>
  `<Relationship Id="${id}" Type="${OFFICE}/${kind}" Target="${target}"${extra}/>`;
const rels = (...items: string[]) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.join('')}</Relationships>`;
const style = (id: string, name = id, body = '') =>
  `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${body}</w:style>`;

const TEMPLATE_SECTION =
  '<w:sectPr><w:headerReference w:type="default" r:id="rId5"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="2000" w:right="1000" w:bottom="1000" w:left="1000" w:header="300" w:footer="400" w:gutter="50"/><w:titlePg/></w:sectPr>';
const GENERATED_SECTION =
  '<w:sectPr><w:headerReference w:type="default" r:id="rIdH"/><w:footerReference w:type="default" r:id="rIdF"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>';

async function pack(parts: Parts): Promise<ArrayBuffer> {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(parts)) {
    zip.file(path, content);
  }
  return zip.generateAsync({ type: 'arraybuffer' });
}

function templateParts(body: string, overrides: Parts = {}): Parts {
  return {
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="${WORD_TYPE}.template.main+xml"/><Override PartName="/word/comments.xml" ContentType="${WORD_TYPE}.comments+xml"/></Types>`,
    '_rels/.rels': rels(
      rel('rId1', 'officeDocument', 'word/document.xml'),
      rel('rId2', 'metadata/thumbnail', 'docProps/thumbnail.png'),
    ),
    'docProps/thumbnail.png': 'THUMBNAIL',
    'word/document.xml': `<w:document ${W} ${R}><w:body>${body}</w:body></w:document>`,
    'word/_rels/document.xml.rels': rels(
      rel('rId1', 'styles', 'styles.xml'),
      rel('rId2', 'comments', 'comments.xml'),
      rel('rId3', 'image', 'media/sample.png'),
      rel('rId4', 'footnotes', 'footnotes.xml'),
      rel('rId5', 'header', '/word/header1.xml'),
      rel('rId6', 'vbaProject', 'vbaProject.bin'),
    ),
    'word/styles.xml': `<w:styles ${W}>${style('Standard', 'Normal')}${style('Heading1', 'heading 1', '<w:rPr><w:b/></w:rPr>')}</w:styles>`,
    'word/header1.xml': `<w:hdr ${W} ${R}>${p('LETTERHEAD')}</w:hdr>`,
    'word/_rels/header1.xml.rels': rels(rel('rId1', 'image', 'media/logo.png')),
    'word/media/logo.png': 'LOGO',
    'word/media/sample.png': 'SAMPLE IMAGE',
    'word/comments.xml': `<w:comments ${W}>OLD COMMENT</w:comments>`,
    'word/footnotes.xml': `<w:footnotes ${W}><w:footnote w:type="separator" w:id="-1">SEP</w:footnote><w:footnote w:id="2">OLD NOTE</w:footnote></w:footnotes>`,
    'word/vbaProject.bin': 'MACRO',
    ...overrides,
  };
}

const GENERATED: Parts = {
  '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/footer1.xml" ContentType="${WORD_TYPE}.footer+xml"/><Override PartName="/word/header1.xml" ContentType="${WORD_TYPE}.header+xml"/></Types>`,
  '_rels/.rels': rels(rel('rId1', 'officeDocument', 'word/document.xml')),
  'docProps/core.xml': '<core>NEW TITLE</core>',
  'word/document.xml': `<w:document ${W} ${R} xmlns:w15="urn:w15"><w:body>${p('NEW HEADING', '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>')}${p('NEW ITEM {{content}}', '<w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="4"/></w:numPr></w:pPr>')}<w:p><w:hyperlink r:id="rId5"><w:r><w:t>link</w:t></w:r></w:hyperlink></w:p>${GENERATED_SECTION}</w:body></w:document>`,
  'word/_rels/document.xml.rels': rels(
    rel('rId5', 'hyperlink', 'https://example.com/?a=1&amp;b=2', ' TargetMode="External"'),
    rel('rIdH', 'header', 'header1.xml'),
    rel('rIdF', 'footer', 'footer1.xml'),
  ),
  'word/header1.xml': `<w:hdr ${W}>${p('SEAMDOC HEADER')}</w:hdr>`,
  'word/footer1.xml': `<w:ftr ${W}>${p('SEAMDOC FOOTER')}</w:ftr>`,
  'word/styles.xml': `<w:styles ${W}>${style('Heading1', 'Heading 1')}${style('ListParagraph', 'List Paragraph', '<w:basedOn w:val="Normal"/>')}${style('Unused')}</w:styles>`,
  'word/numbering.xml': `<w:numbering ${W} xmlns:w15="urn:w15"><w:abstractNum w:abstractNumId="1"/><w:abstractNum w:abstractNumId="3" w15:restart="0"><w:lvl w:ilvl="0"/></w:abstractNum><w:num w:numId="4"><w:abstractNumId w:val="3"/></w:num></w:numbering>`,
};

async function apply(body: string, overrides: Parts = {}) {
  const profile = await importTemplate(await pack(templateParts(body, overrides)));
  const zip = await JSZip.loadAsync(await applyTemplate(await pack(GENERATED), profile));
  const parts: Parts = {};
  for (const [path, entry] of Object.entries(zip.files)) {
    if (!entry.dir) {
      parts[path] = await entry.async('string');
    }
  }
  return { profile, parts, xml: parts['word/document.xml']!, all: Object.values(parts).join('\n') };
}

describe('applyTemplate', () => {
  it('replaces the body but keeps the letterhead and its images', async () => {
    const { profile, parts, xml } = await apply(p('OLD TEXT') + TEMPLATE_SECTION);
    expect(profile.contentPlacement).toBe('body');
    expect(xml).toContain('NEW HEADING');
    expect(xml).toContain('<w:headerReference w:type="default" r:id="rId5"/>');
    expect(xml).toContain('<w:titlePg/>');
    expect(parts['word/header1.xml']).toContain('LETTERHEAD');
    expect(parts['word/media/logo.png']).toBe('LOGO');
    expect(parts['docProps/core.xml']).toContain('NEW TITLE');
  });

  it('leaves nothing of the replaced body, comments, notes, or macros behind', async () => {
    const image = '<w:p><w:r><a:blip r:embed="rId3"/><w:footnoteReference w:id="2"/></w:r></w:p>';
    const { parts, all } = await apply(p('OLD TEXT') + image + TEMPLATE_SECTION);
    for (const leak of ['OLD', 'SAMPLE IMAGE', 'MACRO', 'THUMBNAIL', 'comments.xml', 'vba']) {
      expect(all).not.toContain(leak);
    }
    expect(parts['word/footnotes.xml']).toContain('SEP');
    expect(parts['[Content_Types].xml']).toContain(`${WORD_TYPE}.document.main+xml`);
  });

  it('keeps a Word cover page and starts content on the next page', async () => {
    const cover = `<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Cover Pages"/></w:docPartObj></w:sdtPr><w:sdtContent>${p('COVER')}</w:sdtContent></w:sdt>`;
    const { profile, xml } = await apply(cover + p('OLD TEXT') + TEMPLATE_SECTION);
    expect(profile.contentPlacement).toBe('cover');
    expect(xml).toMatch(/COVER.*<w:br w:type="page"\/>.*NEW HEADING/s);
    expect(xml).not.toContain('OLD TEXT');
  });

  it('fills a placeholder split across runs and keeps the text and sections around it', async () => {
    const split = `<w:p><w:pPr>${TEMPLATE_SECTION}</w:pPr><w:r><w:t>{{con</w:t></w:r><w:r><w:t>tent}}</w:t></w:r></w:p>`;
    const { profile, xml } = await apply(p('Dear') + split + p('Regards') + '<w:sectPr/>');
    expect(profile.contentPlacement).toBe('placeholder');
    expect(xml).toMatch(/Dear.*NEW HEADING.*<w:sectPr>.*Regards.*<w:sectPr>/s);
    expect(xml).not.toContain('{{con<');
    // Text in the user's own document is content, never a placeholder.
    expect(xml).toContain('NEW ITEM {{content}}');
  });

  it.each([
    ['twice', p('{{content}}') + p('{{content}}')],
    ['inline', p('Hello {{content}}')],
    ['in a table', `<w:tbl><w:tr><w:tc>${p('{{content}}')}</w:tc></w:tr></w:tbl>`],
  ])('rejects a placeholder used %s', async (_name, body) => {
    const data = await pack(templateParts(body + TEMPLATE_SECTION));
    await expect(importTemplate(data)).rejects.toThrow(TemplateImportError);
    await expect(importTemplate(data)).rejects.toThrow('must appear once');
  });

  it('rejects Strict Open XML with a way to fix it', async () => {
    const parts = templateParts(TEMPLATE_SECTION);
    parts['word/document.xml'] = parts['word/document.xml']!.replace(
      'http://schemas.openxmlformats.org/wordprocessingml',
      'http://purl.oclc.org/ooxml/wordprocessingml',
    );
    await expect(importTemplate(await pack(parts))).rejects.toThrow('Strict Open XML');
  });

  it('adds only missing styles, matching translated ids by name', async () => {
    const { parts } = await apply(TEMPLATE_SECTION);
    const styles = parts['word/styles.xml']!;
    expect(styles.match(/w:styleId="Heading1"/g)).toHaveLength(1);
    expect(styles).toContain('<w:rPr><w:b/></w:rPr>');
    expect(styles).toContain('w:styleId="ListParagraph"');
    expect(styles).toContain('<w:basedOn w:val="Standard"/>');
    expect(styles).not.toContain('Unused');
  });

  it('gives generated links ids that do not collide with the template', async () => {
    const { parts, xml } = await apply(TEMPLATE_SECTION);
    const id = /<w:hyperlink r:id="([^"]+)"/.exec(xml)![1]!;
    expect(id).not.toBe('rId5');
    const relationships = parts['word/_rels/document.xml.rels']!;
    expect(relationships).toContain(`Id="${id}"`);
    expect(relationships).toContain('Target="https://example.com/?a=1&amp;b=2"');
  });

  it('adds a generated footer only where the template has none', async () => {
    const { parts, xml, all } = await apply(TEMPLATE_SECTION);
    expect(xml).toContain('<w:footerReference w:type="default"');
    expect(parts['word/seamdoc-footer1.xml']).toContain('SEAMDOC FOOTER');
    expect(all).not.toContain('SEAMDOC HEADER');
  });

  it('carries over headers the final section inherited from a removed one', async () => {
    const first = `<w:p><w:pPr>${TEMPLATE_SECTION}</w:pPr></w:p>`;
    const { xml } = await apply(`${first}${p('OLD')}<w:sectPr><w:cols/></w:sectPr>`);
    expect(xml).toMatch(
      /<w:sectPr><w:headerReference w:type="default" r:id="rId5"\/>.*<w:cols\/>/s,
    );
  });

  it('applies the exported page setup, keeping header distance and gutter', async () => {
    const { xml } = await apply(TEMPLATE_SECTION);
    expect(xml).toContain('<w:pgSz w:w="12240" w:h="15840"/>');
    expect(xml).toContain(
      '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="300" w:footer="400" w:gutter="50"/>',
    );
  });

  it('keeps custom paper and fixed margins that settings cannot express', async () => {
    const custom =
      '<w:sectPr><w:pgSz w:w="9000" w:h="9000"/><w:pgMar w:top="-900" w:right="1" w:bottom="1" w:left="1"/></w:sectPr>';
    const { xml } = await apply(custom);
    expect(xml).toContain('<w:pgSz w:w="9000" w:h="9000"/>');
    expect(xml).toContain('w:top="-900"');
  });

  it('renumbers generated lists after the ones the template defines', async () => {
    const { parts, xml } = await apply(TEMPLATE_SECTION, {
      'word/numbering.xml': `<w:numbering ${W}><w:abstractNum w:abstractNumId="7"/><w:num w:numId="4"><w:abstractNumId w:val="7"/></w:num></w:numbering>`,
      'word/_rels/document.xml.rels': rels(
        rel('rId1', 'styles', 'styles.xml'),
        rel('rId5', 'header', 'header1.xml'),
        rel('rId9', 'numbering', 'numbering.xml'),
      ),
    });
    const numbering = parts['word/numbering.xml']!;
    expect(xml).toContain('<w:numId w:val="5"/>');
    expect(numbering).toMatch(
      /abstractNumId="7"\/>.*abstractNumId="8".*<w:num w:numId="4">.*<w:num w:numId="5"><w:abstractNumId w:val="8"\/>/s,
    );
    expect(numbering).not.toContain('w15:restart');
  });

  it('still applies styles for profiles saved without the template file', async () => {
    const profile = await importTemplate(await pack(templateParts(TEMPLATE_SECTION)));
    const { mapping, stylesXml } = profile;
    const zip = await JSZip.loadAsync(
      await applyTemplate(await pack(GENERATED), { mapping, stylesXml }),
    );
    const styles = await zip.file('word/styles.xml')!.async('string');
    expect(styles.match(/w:styleId="Heading1"/g)).toHaveLength(1);
    expect(await zip.file('word/document.xml')!.async('string')).toContain('NEW HEADING');
  });
});
