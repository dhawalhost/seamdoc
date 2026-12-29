# ADR 0012: The template file is the base of a templated DOCX export

## Status

Accepted. Supersedes the `externalStyles` approach in ADR 0004.

## Context

Exports copied only `styles.xml` from the template, so letterheads, footers,
logos, and cover pages were lost. The `docx` library also wrote its own
`Heading1`-`Heading6` next to the template's, leaving each style defined twice.
Re-creating every template feature through the library would never be complete.

## Decision

- `ExportTemplate.docx` carries the template file as base64, which keeps
  profiles JSON-serializable. It is optional, because profiles saved in
  browsers before this change only have `stylesXml`; those still export with
  styles only.
- The exporter generates a document as usual, then `applyTemplate()` in
  `@seamdoc/templates` merges its content into the template package. Parts
  Seamdoc does not understand are left alone.
- Content goes to a `{{content}}` paragraph, else after a Word cover page, else
  it replaces the body. Nothing is guessed from page breaks or layout, because
  keeping stale sample text is worse than asking for a marker.
- Template headers, footers, and styles win over generated ones. The exported
  document's metadata, page size, and margins win over the template's.
- Parts the result no longer uses are deleted, so sample text, comments, and
  macros cannot leak into exports.

## Consequences

- Every template feature Word stores outside the body works without
  feature-specific code.
- Seamdoc's logo and watermark are not added when the template has a header.
- Strict Open XML templates use other namespaces and are rejected on import.
