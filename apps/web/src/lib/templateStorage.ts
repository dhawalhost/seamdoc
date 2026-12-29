import type { TemplateProfile } from '@seamdoc/templates';

/** Characters; browsers allow about 5 million for everything we store. */
const MAX_PERSISTED_TEMPLATE_LENGTH = 2_500_000;

export function canPersistTemplate(template: Pick<TemplateProfile, 'docx' | 'stylesXml'>): boolean {
  const length = template.stylesXml.length + (template.docx?.length ?? 0);
  return length <= MAX_PERSISTED_TEMPLATE_LENGTH;
}
