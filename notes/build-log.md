# Seamdoc Build Log

One lesson per entry, newest first. Records corrections and confirmed approaches
that git history alone doesn't explain.

## Security overrides, and when to drop them

`pnpm.overrides` in the root `package.json` covers two packages whose latest
releases still ask for vulnerable versions: `vitepress` 1 (Vite 5) and
`pptxgenjs` 3 (`image-size` 1, which its code never loads). Remove each one when
the parent package catches up. Vitest 4 also stopped ignoring `dist/`, so test
scripts pass `--dir src`; without it, stale compiled tests run too.

## Keep `engines.node` closed at the top

Vercel builds with the newest Node.js that `engines.node` allows, so `>=22.12`
moved deployments to Node 26 without a commit. `better-sqlite3` 11 has no
prebuilt binary for it and does not compile, so `pnpm install` failed there
while CI (Node 22.12) stayed green. Test a new major before adding it. Version 13
bundles binaries that work across Node versions, which made Node 26 possible. It needs Node-API 10, though, and crashes
without an error message on Node 22.12 and 22.13, so the minimum is 22.14. CI runs
that exact version on purpose.

## Templates: merge into the file, don't copy pieces out of it

Copying `styles.xml` through the `docx` library duplicated its built-in styles
and lost everything else. Exports now start from the template package (ADR 0012).
When removing body content, also remove what only it referenced, or the
template's sample text and images stay hidden inside the exported file.

## DOCX: never turn estimated pages into Word sections

The exporter used to write one section per render-tree page. Those pages are
estimates (`measure.ts`), so Word showed forced breaks in the wrong places. The
exporter now writes a single section and only honors pages flagged
`explicitBreak`. Headings use the built-in `Heading N` styles and lists use
Word numbering; assert on the exported XML structure, not just on its text.

## Shiki highlights code blocks at layout time

Fenced code blocks resolve to per-token `TextRun` colors via `@seamdoc/highlighter`
(ADR 0007). Call `initHighlighter()` before the first render in the browser and
in Vitest setup; preview and exporters share the same highlighted lines.

## Live preview: zoom, print preview, bidirectional scroll sync

Preview toolbar controls zoom (50–200%), toggles print-preview layout (editor hidden),
and exposes `window.print()` with `@media print` styles that isolate `[data-print-area]`.
Editor ↔ preview scroll sync uses imperative handles and a source guard to avoid loops.

## Preview: remote images are placeholders, not `<img src>`

## Plugin isolation: clone SDM before each transform

Plugins receive a deep clone of the working document so in-place mutation
cannot corrupt the pipeline if the plugin throws. SDM validation walks the
full tree (nested blocks and inlines) so malformed plugin output is caught
at Stage 7 instead of failing later in layout.

## Playwright serves the built app, so build before e2e

`playwright.config.ts` uses `vite preview`, which serves `dist/`. New UI won't
exist in the test run until `pnpm build`; symptoms look like missing elements,
not build errors.

## pdf-lib standard fonts only encode WinAnsi

`drawText` throws on characters outside WinAnsi with the 14 standard fonts.
The PDF exporter sanitizes text (unencodable chars become `?`); ADR 0003 also
covers font substitution and image placeholders (privacy doctrine forbids
fetching remote images at export time).

## Playwright: addInitScript wipes storage on in-test reloads

Clearing localStorage via `addInitScript` re-runs on every navigation and
breaks persistence tests. Clear once via `page.evaluate` + reload in
beforeEach instead.

## Feature-list conflict: theme import/export is P0 but roadmapped to v0.2

Resolved via ADR 0002 (roadmap wins as the more specific statement); v0.1 has
no theme import/export UI.

## Determinism: docx library randomizes relationship IDs

The `docx` npm package generates random `r:id` relationship identifiers, so
whole-file byte determinism is impossible without patching the library.
ADR 0001 (docs/03-decisions/) scopes the determinism guarantee to content;
tests normalize `r:id` before golden/determinism comparisons.

## Layout: pagination uses heuristic text measurement

Exact glyph metrics are unavailable outside a rendering surface. The layout
engine estimates heights with a fixed average-char-width model
(packages/renderer/src/measure.ts). DOCX reflows text natively, so estimates
only affect page grouping in the render tree, not visible output.

## exactOptionalPropertyTypes: build optional-field objects conditionally

The strict tsconfig flag rejects passing `{ foo: maybeUndefined }` to a type
with optional `foo`. Spread conditionals (`...(x ? { foo: x } : {})`) are the
pattern used across core and the DOCX exporter.

## Toolchain: pnpm 9 pinned because host Node is 22.12

pnpm 10 requires Node >= 22.13 and corepack's bundled signature keys are stale
on this machine (signature verification error). Installed pnpm 9 via
`npm install -g pnpm@9 --force`. `packageManager` field pins `pnpm@9.15.9`.
If the host Node is upgraded past 22.13, pnpm 10 becomes an option.

## Workspace layout: exporters are nested workspace packages

`pnpm-workspace.yaml` includes `packages/exporters/*` as a separate glob so each
export format (docx, pdf, ...) is its own package per
`docs/02-architecture/folder-structure.md`.

## Bin resolution: root devDeps provide tsc/eslint/vitest to all packages

Packages don't declare their own devDependencies on the toolchain; pnpm puts
ancestor `node_modules/.bin` on PATH when running scripts, and Node module
resolution walks up to the root `node_modules` for ESLint config imports.
