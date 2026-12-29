/** Template engine: DOCX template import, style extraction, and mapping. */

export { applyTemplate } from './apply.js';
export { CONTENT_PLACEHOLDER } from './placement.js';
export {
  autoMapStyles,
  extractPageSettings,
  extractStyles,
  importTemplate,
  TemplateImportError,
  validateTemplateProfile,
  type ImportTemplateOptions,
} from './import.js';
export type {
  ContentPlacement,
  MappableNode,
  StyleMapping,
  TemplateMetadata,
  TemplateProfile,
  TemplateValidationIssue,
  WordStyle,
  WordStyleType,
} from './types.js';
