# Sample templates

See **[User guide — Creating a Word template](../../docs/01-product/user-guide.md#creating-a-word-template-to-upload)** for style names, requirements, and import steps.

Place a corporate `.docx` template here for manual testing. The template
engine (`@seamdoc/templates`) will:

1. Extract styles from `word/styles.xml`
2. Auto-map conventional names (Heading 1, Normal, Quote, …) to semantic nodes
3. Preserve page size, orientation, and margins
4. Build DOCX exports on a copy of the file, keeping headers, footers, images,
   and the cover page

Import a template in the web app via the layout-template toolbar button, or
call `importTemplate()` from `@seamdoc/templates` in a script.

The original file is never modified (read-only import).
