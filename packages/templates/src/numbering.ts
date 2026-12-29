/** Merges generated list definitions into a template's numbering part. */

import { mergeNamespaces, readAttributes, splitContainer, splitElements } from './xml.js';

const EMPTY =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"></w:numbering>';

/** Schema order of the part's children; unknown ones go last. */
const ORDER = ['w:numPicBullet', 'w:abstractNum', 'w:num'];

export function mergeNumbering(
  templateXml: string | null,
  generatedXml: string,
  content: string,
): { numberingXml: string; content: string } {
  const container = splitContainer(templateXml ?? EMPTY, 'w:numbering');
  if (container === null) {
    throw new Error('The template has an invalid numbering part.');
  }
  const elements = splitElements(container.inner);
  const generated = splitElements(splitContainer(generatedXml, 'w:numbering')?.inner ?? '');
  const idOf = (xml: string, attribute: string) => readAttributes(xml)[attribute];
  const highest = (name: string, attribute: string) =>
    Math.max(
      0,
      ...elements
        .filter((element) => element.name === name)
        .map((element) => Number(idOf(element.xml, attribute))),
    );
  let nextAbstract = highest('w:abstractNum', 'w:abstractNumId') + 1;
  let nextNum = highest('w:num', 'w:numId') + 1;

  const numIds = new Map<string, number>();
  const abstractIds = new Map<string, number>();
  for (const [, id] of content.matchAll(/<w:numId w:val="(\d+)"/g)) {
    if (numIds.has(id!)) {
      continue;
    }
    const num = generated.find((e) => e.name === 'w:num' && idOf(e.xml, 'w:numId') === id);
    const abstractId = /<w:abstractNumId w:val="(\d+)"/.exec(num?.xml ?? '')?.[1];
    const abstract = generated.find(
      (e) => e.name === 'w:abstractNum' && idOf(e.xml, 'w:abstractNumId') === abstractId,
    );
    if (num === undefined || abstractId === undefined || abstract === undefined) {
      throw new Error(`The generated document has no numbering definition "${id}".`);
    }
    if (!abstractIds.has(abstractId)) {
      abstractIds.set(abstractId, nextAbstract);
      elements.push({
        name: 'w:abstractNum',
        // Extension attributes need an mc:Ignorable the template may lack.
        xml: abstract.xml
          .replace(/ w15:\w+="[^"]*"/g, '')
          .replace(/w:abstractNumId="\d+"/, `w:abstractNumId="${nextAbstract}"`),
      });
      nextAbstract += 1;
    }
    numIds.set(id!, nextNum);
    elements.push({
      name: 'w:num',
      xml: num.xml
        .replace(/w:numId="\d+"/, `w:numId="${nextNum}"`)
        .replace(
          /<w:abstractNumId w:val="\d+"/,
          `<w:abstractNumId w:val="${abstractIds.get(abstractId)}"`,
        ),
    });
    nextNum += 1;
  }

  const rank = (name: string) => (ORDER.includes(name) ? ORDER.indexOf(name) : ORDER.length);
  const inner = elements
    .sort((a, b) => rank(a.name) - rank(b.name))
    .map((element) => element.xml)
    .join('');
  return {
    numberingXml: mergeNamespaces(
      `${container.open}${inner}${container.close}`,
      generatedXml,
      'w:numbering',
    ),
    content: content.replace(
      /<w:numId w:val="(\d+)"/g,
      (_match, id: string) => `<w:numId w:val="${numIds.get(id)}"`,
    ),
  };
}
