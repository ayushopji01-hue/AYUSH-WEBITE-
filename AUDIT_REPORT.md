# SwiftPDF Repository Audit

**Audit date:** 2026-11-04  
**Scope:** First-party source, configuration, and scripts in this workspace. Generated output (`.next`, `.open-next`, `.wrangler`, `freebuff-sites-build`), `node_modules`, screenshots, and audit output were treated as build/test artifacts rather than application source.

## Executive summary

The application builds and the broad browser smoke audit completed all 25 listed tools successfully on the recorded mobile run. TypeScript passes and the export smoke test passes after creating the Windows-compatible output directory.

There are, however, several confirmed bugs that should be fixed before calling the editor production-ready:

1. Editor redo is broken for mutations, and most property changes are not undoable.
2. Shape and freehand annotation hit areas cover the entire page, so existing content becomes difficult or impossible to select correctly.
3. The HTML-to-PDF tool executes uploaded HTML in an unsandboxed same-origin iframe.
4. Export catches annotation failures and still reports a successful PDF, silently dropping edits.
5. The “Form fields only” flatten mode removes all page annotations.
6. Lint fails because generated OpenNext output is linted and contains rules unavailable in the project configuration.
7. Cloudflare configuration references Durable Object classes that the worker does not export.
8. The database/schema configuration is split between D1/SQLite and PostgreSQL; the seed script is PostgreSQL syntax and cannot seed the D1 schema.
9. `.env` is tracked and is not ignored, creating a direct credential-commit risk.

## Verification performed

| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm run build` | Pass, with Cloudflare Durable Object warnings |
| `npm run lint` | Fail: 17 errors in generated `.open-next` output; authored source has 0 errors and 13 warnings |
| `npx tsx scripts/smoke-export.mts` | Pass after creating `C:\tmp`; first run exposed a Windows path/output-directory bug in the script |
| Recorded mobile audit | 25 tools returned successful outputs with no browser console errors; editor rendered and downloaded, but the scripted annotation check returned false |

## Confirmed bugs

### AUD-01 — Editor redo does not restore edits (High)

**Files:** `src/store/editorStore.ts:139-160`, `:174-212`, `:265-329`; `src/components/editor/PageView.tsx:308-347`; `src/components/editor/PropsPanel.tsx:59-93`

Mutation methods call `snapshot()` before applying the mutation. The snapshot therefore contains the pre-edit state. Undo reaches the pre-edit state, but redo restores that same pre-edit snapshot instead of the changed state. This affects adding, deleting, duplicating, moving, resizing, reordering, rotating, and page operations.

Property controls call `updateElement()` directly, while `updateElement()` never snapshots. Font, color, opacity, dimensions, rotation, and text changes therefore cannot be undone at all.

**User impact:** Undo appears partly functional, but redo does not redo the operation and property edits can be permanently lost from history.

### AUD-02 — Shape and drawing overlays capture the entire page (High)

**File:** `src/components/editor/PageView.tsx:424-435`

`drawing` and `shape` elements set `fullBleed = true`, then render a wrapper at `left: 0`, `top: 0`, `width: W`, `height: H`. The wrapper has pointer events enabled in select/eraser mode and is above the creation surface. Any click on the page can therefore hit the first full-page shape/drawing wrapper, even when the pointer is nowhere near the visible annotation.

**User impact:** Selecting another annotation or moving content becomes unreliable after adding a shape or freehand mark; eraser mode can delete an annotation when clicking unrelated page content.

### AUD-03 — Uploaded HTML executes in the application origin (Critical security issue)

**File:** `src/tools/processors-extra.ts:305-343`

The HTML-to-PDF processor creates a normal iframe and writes user-controlled HTML into it with `idoc.write(html)`. The iframe is not sandboxed. A malicious HTML file can execute script in the inherited same-origin `about:blank` document and potentially access the parent application context, including browser-stored signatures or other same-origin state.

**Fix direction:** Use a sandboxed iframe with the minimum required permissions, or parse/render HTML without executing scripts. Disable script execution and carefully control external resource loading.

### AUD-04 — Export silently drops failed annotations (High)

**File:** `src/pdfkit/exportPdf.ts:154-161`

Each element export is wrapped in a `try/catch` that logs the error and continues. The function then returns a PDF and the UI tells the user export succeeded. A failed image decode, unsupported font/path, invalid color, or other element error produces a PDF missing that edit with no user-visible warning.

**Fix direction:** Collect failed element IDs and reject the export or show a clear partial-export warning.

### AUD-05 — Horizontal and vertical lines cannot be created (Medium)

**File:** `src/components/editor/PageView.tsx:189-210`

All shape tools require both `Math.abs(w) > 4` and `Math.abs(h) > 4`. A horizontal line has `h === 0`, and a vertical line has `w === 0`, so both are discarded. The line and arrow tools should use an OR condition while rectangle/ellipse tools retain the current condition.

### AUD-06 — “Form fields only” flattening deletes every annotation (High)

**File:** `src/tools/processors.ts:574-595`

In `fields` mode the processor flattens form fields and then deletes the page’s entire `/Annots` entry. That removes comments, highlights, stamps, links, and other annotations, despite the UI describing the mode as form-fields-only and saying page text remains selectable.

### AUD-07 — Compare can miss differences outside the shared raster area (Medium)

**File:** `src/tools/processors-extra.ts:411-452`

The comparison uses `W = Math.min(pa.width, pb.width)` and `H = Math.min(pa.height, pb.height)`, then compares only that intersection. Content present in the extra width/height of one page is ignored. The renderer also explicitly requests rotation `0`, so intrinsic page rotation is not compared in the same displayed orientation.

**User impact:** PDFs with different page dimensions, margins, or rotations can be reported as identical or receive incomplete difference boxes.

### AUD-08 — PDF.js documents are retained after most tool runs (Medium)

**Files:** `src/components/tools/PagePicker.tsx:73-85`; `src/components/tools/CropSelector.tsx:45-57`; `src/tools/processors.ts:50-75`, `:241-264`, `:284-302`; `src/components/editor/EditorShell.tsx:27-38`

`loadPdfBytes()` creates a PDF.js document, but the page picker, crop selector, raster processors, and editor file replacement do not consistently call `source.pdf.destroy()`. Repeated large-document operations can retain worker/document memory and eventually make the tab slow or unstable.

### AUD-09 — The advertised 200 MB limit is not enforced (Medium)

**Files:** `src/components/landing/Landing.tsx:148-150`; `src/components/editor/EditorShell.tsx:125-129`; `src/components/tools/ToolRunner.tsx:53-58`

The UI advertises a 200 MB limit, but file selection and drag/drop do not validate size. Oversized files are read into memory immediately and can trigger browser memory pressure or a tab crash. Drag/drop also bypasses the input accept filter.

### AUD-10 — Lint command is broken by generated output (Medium, tooling)

**Files:** `eslint.config.mjs:4-8`; generated `.open-next/**`

`npm run lint` runs `eslint .`, but the configured ignores omit `.open-next/**` and other generated directories. After a build, ESLint scans generated OpenNext files containing `@typescript-eslint` directives and hook code that the project configuration does not support. The command fails with 17 errors even though authored source has zero lint errors.

**Fix direction:** Ignore `.open-next/**`, `.wrangler/**`, `freebuff-sites-build/**`, and other generated output, or lint only first-party directories.

### AUD-11 — Cloudflare worker references missing Durable Object exports (High deployment risk)

**File:** `freebuff.wrangler.jsonc:34-52`

The build reports that `DOQueueHandler` and `DOShardedTagCache` are referenced by the Wrangler configuration but are not exported by the worker. The build completes, but calls to those namespaces can fail at runtime, and a future workerd version may reject startup entirely.

### AUD-12 — Database configuration and seed format disagree (High deployment/tooling risk)

**Files:** `src/db/schema.ts:1-25`; `src/db/index.ts:1-57`; `drizzle.config.json:1-7`; `scripts/seed.sql:1-11`

Runtime code uses Cloudflare D1 and `sqliteTable`, while Drizzle config declares PostgreSQL and a local PostgreSQL URL. The seed file uses PostgreSQL-only `NOW() - INTERVAL` syntax. Running the seed against the D1/SQLite database will fail, and Drizzle CLI commands use the wrong dialect/schema assumptions.

### AUD-13 — `.env` is tracked and not ignored (Critical repository security risk)

**Files:** `.env`; `.gitignore:1-3`

`.env` is present in the repository index and contains `DATABASE_URL`. `.gitignore` does not ignore `.env`, `.next`, `node_modules`, or TypeScript build info. A database credential can therefore be committed or distributed with the project. The actual value is intentionally omitted from this report.

**Fix direction:** Remove secrets from version control, rotate any exposed credential, add `.env*` rules with an explicit `.env.example`, and add generated/dependency ignores.

### AUD-14 — Telemetry endpoint accepts unbounded public writes (Medium security/availability risk)

**Files:** `src/app/api/activity/route.ts:8-25`; `src/components/editor/EditorShell.tsx:487-496`; `src/components/tools/ToolRunner.tsx:101-103`

The public POST endpoint has no authentication, rate limit, origin check, quota, or retention enforcement. Anyone can submit valid-looking events and grow the D1 table indefinitely, corrupt the activity counts, and increase storage/query cost. `fileName` is also sent to the server, although the privacy copy says no personal data is collected; filenames can contain names, client identifiers, or confidential document titles.

### AUD-15 — Smoke script is not portable on Windows (Low tooling bug)

**File:** `scripts/smoke-export.mts:41`

The script writes to `/tmp/smoke-export.pdf`. On this Windows workspace that resolves to `C:\tmp\smoke-export.pdf`, and the first run failed because the directory did not exist. The export logic itself passed once the directory was created.

### AUD-16 — Footer social links are dead actions (Low UX bug)

**File:** `src/components/site/SiteFooter.tsx:41-45`

Twitter, GitHub, and YouTube anchors all use `href="#"`. Clicking them only navigates to the top of the current page instead of opening a real destination.

## Additional warnings and risks

- `src/components/editor/PageView.tsx:69` and `src/components/editor/PagesSidebar.tsx:108` have incomplete React effect dependency arrays. The current scalar dependencies usually trigger rerenders, but the lint warnings indicate stale-page risk during rapid page/source changes.
- The recorded mobile audit reports `annotationAdded: false` for the editor flow. The test script clicks the last canvas rather than a semantic page overlay, so this is not conclusive proof of an editor defect; it is an unverified mobile interaction path that needs a focused test.
- `exportPdf` and the smoke test emitted PDF.js warnings about missing `standardFontDataUrl`. Text extraction still passed, but the PDF.js runtime should provide standard font data explicitly to avoid browser/version-dependent font fallback.
- `src/pdfkit/exportPdf.ts`, `src/pdfkit/pdfjs.ts`, and `src/pdfkit/types.ts` contain stale `eslint-disable` comments; these are cleanup warnings, not functional failures.
- The repository has no committed baseline (the current branch has no commits), so this report identifies defects in the current workspace rather than regressions against a known-good revision.

## File-by-file review index

### Application routes

- `src/app/layout.tsx` — reviewed; metadata and global font setup are coherent.
- `src/app/page.tsx` — reviewed; delegates to landing page.
- `src/app/editor/layout.tsx` — reviewed; metadata only.
- `src/app/editor/page.tsx` — reviewed; client-only dynamic editor loading is appropriate.
- `src/app/tools/page.tsx` — reviewed; category listing and links are coherent.
- `src/app/tools/[slug]/page.tsx` — reviewed; static params and not-found handling are coherent.
- `src/app/privacy/page.tsx` — reviewed; privacy wording conflicts with telemetry filename collection (AUD-14).
- `src/app/terms/page.tsx` — reviewed; no code defect found.
- `src/app/globals.css` — reviewed; no confirmed functional defect found.

### Components

- `src/components/landing/Landing.tsx` — reviewed; size enforcement and privacy wording issues noted.
- `src/components/site/SiteHeader.tsx` — reviewed; no confirmed functional defect found.
- `src/components/site/SiteFooter.tsx` — reviewed; dead social links (AUD-16).
- `src/components/editor/EditorShell.tsx` — reviewed; telemetry, size validation, and lifecycle issues noted.
- `src/components/editor/PageView.tsx` — reviewed; hit-area, line creation, history integration, and effect dependency issues noted.
- `src/components/editor/PagesSidebar.tsx` — reviewed; PDF lifecycle and effect dependency issues noted.
- `src/components/editor/PropsPanel.tsx` — reviewed; property edits bypass history (AUD-01).
- `src/components/editor/SignatureModal.tsx` — reviewed; no confirmed functional defect found.
- `src/components/tools/ToolRunner.tsx` — reviewed; upload validation and telemetry issues noted.
- `src/components/tools/ToolPageClient.tsx` — reviewed; no confirmed functional defect found.
- `src/components/tools/PagePicker.tsx` — reviewed; PDF lifecycle issue noted.
- `src/components/tools/CropSelector.tsx` — reviewed; PDF lifecycle issue noted.

### PDF/editor engine

- `src/pdfkit/types.ts` — reviewed; shared model/helpers coherent.
- `src/pdfkit/coords.ts` — reviewed; coordinate mapping agrees with export smoke coverage.
- `src/pdfkit/pdfjs.ts` — reviewed; loading/rendering works, but standard-font configuration and lifecycle cleanup need attention.
- `src/pdfkit/render.ts` — reviewed; raster helpers worked in the mobile audit.
- `src/pdfkit/exportPdf.ts` — reviewed; silent partial export and stale lint directives noted.
- `src/pdfkit/pending.ts` — reviewed; IndexedDB handoff catches storage errors.
- `src/store/editorStore.ts` — reviewed; history/redo defects are the primary editor bug.

### Tool processors

- `src/tools/registry.ts` — reviewed; registry routes all listed tools.
- `src/tools/processors.ts` — reviewed; flattening, size validation, and processor lifecycle issues noted.
- `src/tools/processors-extra.ts` — reviewed; HTML sandbox, compare behavior, OCR/conversion behavior, and lifecycle issues noted.

### Data/API

- `src/db/schema.ts` — reviewed; D1/SQLite schema is internally coherent.
- `src/db/index.ts` — reviewed; D1 lazy binding/schema creation is coherent but conflicts with Drizzle config.
- `src/app/api/activity/route.ts` — reviewed; public unbounded telemetry and filename collection issues noted.
- `src/app/api/health/route.ts` — reviewed; basic health query is coherent.

### Configuration and scripts

- `package.json` — reviewed; no test script; dependencies include both PostgreSQL and D1-oriented setup.
- `package-lock.json` — reviewed as dependency lockfile; no source defect identified.
- `tsconfig.json` — reviewed; strict configuration passes.
- `eslint.config.mjs` — reviewed; generated-output ignore gap causes lint failure.
- `next.config.ts` — reviewed; local allowed origins are coherent.
- `postcss.config.mjs` — reviewed; no confirmed defect found.
- `drizzle.config.json` — reviewed; PostgreSQL dialect conflicts with runtime D1/SQLite.
- `freebuff.open-next.config.ts` — reviewed; generated config is syntactically valid.
- `freebuff.wrangler.jsonc` — reviewed; missing Durable Object exports warning (AUD-11).
- `.gitignore` — reviewed; missing secret/dependency/build ignores (AUD-13).
- `.env` — reviewed for presence/key names only; tracked credential risk (AUD-13).
- `scripts/seed.sql` — reviewed; PostgreSQL syntax conflicts with D1 (AUD-12).
- `scripts/smoke-export.mts` — reviewed; Windows output path bug, export checks pass after directory setup.
- `scripts/mobile-audit.mjs` — reviewed; broad mobile/tool coverage, but extract thumbnail timing and editor annotation check need stronger synchronization.
- `scripts/editor-mobile-audit.mjs` — reviewed; diagnostic-only script; no application code defect identified.

## Recommended repair order

1. Remove/rotate the tracked database credential and correct ignore rules.
2. Sandbox HTML conversion and make export fail visibly on dropped annotations.
3. Repair editor history semantics and annotation hit testing.
4. Correct flatten mode, line creation, compare dimensions/rotation, and PDF.js cleanup.
5. Fix D1/Drizzle/seed alignment and Cloudflare Durable Object exports.
6. Fix lint scope and make smoke/audit scripts portable and deterministic.
