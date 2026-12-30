# Status — all phases

4 Oct 2026. Everything below runs and is covered by tests unless the line says otherwise. Phase 1 detail: [`PHASE1.md`](PHASE1.md).

## Test results at this commit

| Check | Result |
|---|---|
| Vitest (engine unit + golden + security) | 11 files, **109 tests pass**; dates checked in 4 time zones |
| e2e: build-from-scratch, smoke, expr-editor, phase2, phase3, phase4, api | **all pass**, 0 console errors |
| PDF matches page model (300-row sample) | 2,237 lines on 8 pages, **0 mismatches**, 260 KB |
| Engine boundary | no React, Next or DOM in `src/engine` |
| Performance | **50,000 rows → 1,112 pages in 1.6 s** (one Node process) |

## Phase 1 — foundations

Engine, expressions, data sources, text box / image / line / shape / table, paginator, page bands, viewer, designer, PDF export, server PDF route. See `PHASE1.md`.

## Phase 2 — real-world reports

| Area | Delivered |
|---|---|
| Groups | Nested table groups with group header / footer rows, subtotals by scope, sort groups, page break between groups, keep together, keep with next |
| Drill-down | Collapsible groups with ▼/▶ toggles; the state goes back to the engine, so pages and totals stay correct |
| Interactive sort | Click a header to sort detail rows |
| List, container, check box | List repeats per record or per group; tables in a list filter by `Parent` |
| Parameters | Options lists, options from a data set, multi-value (check boxes), cascading parameters |
| Links | Hyperlinks, bookmarks, drill-through to another report; links and an outline in the PDF |
| Viewer | Document map, search with highlights, Excel / HTML / CSV export, Hindi UI (`?lang=hi`) |
| Data | GraphQL source; filters with `in` for multi-value parameters |
| Designer | Groups editor, sort / filter editor, action editor, list and container nesting, copy / paste |

## Phase 3 — visual and advanced items

| Area | Delivered |
|---|---|
| Charts | Column, bar, line, area, pie, donut, scatter; series editor; nice axis scales; live preview in the designer. Parity Phase 5 (4 Oct 2026, `docs/superpowers/plans/2026-10-04-p5-charts.md`): bubble, radar, polar, candlestick, OHLC, gauge, funnel; combo charts on two value axes; 100% stacks, range series, smooth and step lines; axis min/max/log/format/titles/grid lines/label angle/reversed; trend lines, moving averages, reference lines and bands; label templates, positions and collision avoidance; 12 palettes; viewer-only animations; sparkline area/win-loss/bands, icon sets, range bars. Showcase: `reports/charts-showcase.pw.json` |
| Matrix | Pivot rows × columns with totals |
| Barcodes | Code 128, QR, EAN-13 and others via bwip-js, drawn as vector paths (sharp in PDF) |
| Data visuals | Sparkline, data bar and bullet in table cells, with colour expressions |
| Subreports | Child report per row with parameters; guard against loops and deep nesting |
| Server | Render to every format on the server (`/api/reports/<id>/pdf?format=`) |

## Phase 4 — polish, scale, automation

| Area | Delivered |
|---|---|
| Designer | Smart guides while dragging (Alt turns them off), rulers, align / distribute, shortcuts dialog (`?`), themes and named styles, version history with restore |
| Layout | Multi-column body (newspaper columns), table of contents with final page numbers |
| Embedding | `reportwright-viewer.js`: one script and one call; Shadow DOM, so host styles do not leak in; CORS by `PW_EMBED_ORIGINS` |
| Performance | Style cache and windowed paginator: 50k rows in 1.6 s |
| Automation API | Render API with pushed data; batches (zip / merged PDF / folder / PUT upload); data list from a URL; signed webhooks; cron schedules with time zones; API keys. See [`API.md`](API.md) |

## ActiveReports parity, Phase 4 — tables, pivot tables, pagination (branch `feat/p4-tablix`)

| Area | Delivered |
|---|---|
| Pivot (tablix) | `matrix` with `rowGroups` / `columnGroups` / `values`: nested groups, totals before or after any group, several values, % of total / row / column, expand/collapse on row and column instances, repeated column headers and row headers. Older matrices render exactly as before. |
| Tables | `rowSpan` merged cells (label repeated after a page break), items inside cells scoped to the row, recursive groups (`parent`, `Level()`, indent, `Recursive` aggregates, drill-down by level), `printAtBottom` footers |
| Pagination | wide tables and pivots continue sideways (`overflow: 'paginate'`, down or across), `newSection` restarts page numbers per group or list row, `sections.body` as an array of sections with their own page sizes |
| Lists | `columns` for grid lists |
| Import / export | importer maps nested tablixes, `Parent`, `RowSpan`, `ResetPageNumber`, `ReportSections`; Word `vMerge` and section page sizes; Excel merged header cells; PDF/HTML/viewer per-page sizes |
| Proof | `reports/tablix-showcase.pw.json` (snapshots, hand-checked numbers, PDF position check); `tests/e2e/tablix.mjs` |

## Roadmap increments

| Week | Increment | State |
|---|---|---|
| 2 | Response explorer | Done. "Explore the response" in the data set dialog lists every list in the response with its path, row count and fields, suggests the likely rows, and fills the path and fields on one click. Proof: `tests/e2e/data-setup.mjs` builds a data set from the loan API with no JSONPath typed. |
| 3 | SQL on the server + connection test | Done (SQL sources were Phase C1). The data panel has a SQL source type, a connection picker (names only) and a Test button; unsaved queries preview for designers (accounts on) or behind `PW_BASIC_AUTH`. |
| 4 | Table and matrix gallery; drag a data set → table | Done. Inserting a table or matrix opens a gallery (list, grouped with subtotals, summary per group, matrix) drawn live with the report's rows; dragging a data set onto the page makes a table with labels, formats and totals (only for fields that add up). Proof: `reports/invoice-gallery.pw.json`, built from blank by `tests/e2e/galleries.mjs`. |
| 9 | CLI `pw render / test / diff` + GitHub Action | Done. Proof: `reports/__tests__/loan-statement.test.json`; changing one instalment fails `pw test` and shows the moved total on page 8. The Action and CI workflow are checked for syntax only (not run on GitHub yet). |
| 11 | AI builder: describe → preview → insert | Done. Home page: "Describe a report (AI)" drafts, saves and opens a new report. Designer: "Ask AI" sends the report and its loaded data, shows what changes and a rendered page 1, and applies as one undoable step. Every draft passes validate() and a trial render first (3 tries). Proof: `tests/e2e/ai.mjs` runs both flows through the real SDK against a local mock of the Messages API; no live API call has been made. |
| 12a | First page fast | Done. The viewer's worker first lays out only enough rows for 2 pages (no totals, "Page 1 of …", "2+" pages in the toolbar), shows them, then the whole report. 50,000 rows: page 1 after 464–768 ms (was 1.7–2.1 s), measured with Playwright (`ROWS=50000 node tests/e2e/progressive.mjs`). |
| 12b | Word export | Done. `.docx` from the page model: text as paragraphs in reading order, tables as real Word tables (cell text is tagged with its table, row and column) with the header row repeating and the cells' fills; page size and breaks as in the report. Charts, images and shapes are left out (use PDF for an exact copy). In the viewer (Word button), `?format=docx`, `/api/v1/render`, batches and `pw render -f docx`. Checked by reading it back with macOS `textutil`; not opened in Microsoft Word here. PDF/A was Phase C4. |
| 7a | Smaller embed | Done (partly). The script tag loads a tiny loader; the viewer comes as ES modules in chunks. First load 1.33 MB (was 2.66 MB); PDF export (383 KB) and barcodes (944 KB) load only when used. The 400 KB target is not met: fontkit (962 KB with the engine) is needed to measure text; replacing it with HarfBuzz metrics is the next step. The offline interactive HTML export uses the single-file build (`reportwright-viewer.full.js`). |
| 7b | Docker image | Written (`Dockerfile`, `.dockerignore`; standalone output only when `PW_STANDALONE=1`). Checked by running the standalone server exactly as the image does: PDF, PDF/A, Excel, Word, barcodes, SQL test, signing (pdfsig valid, veraPDF PASS), and the smoke, api and phase4 e2e suites. The image itself was not built here (Docker is not running on this machine). |
| 7c | npm packages | Published to npm: `@reportwright/engine`, `viewer`, `cli`, `fonts` and the framework wrappers (`latest` 1.0.0); `@reportwright/pdf` 1.0.0. `npm run build:packages` makes `@reportwright/engine` (engine, exporters, `pw` CLI, OFL fonts; 1.3 MB packed) and `@reportwright/viewer` (the viewer as ES modules). Proof: a fresh `npm create vite` app shows the loan statement with 3 lines (`import`, a div, `mountViewer`), checked in a browser; a fresh Node project renders PDF and Word with `npx pw` and the library API. Licence: MIT (`LICENSE`), fonts OFL. |
| 1 | Any font; Hindi, Arabic, Hebrew, CJK | Done. HarfBuzz shaping and Unicode bidi in measurement, SVG and PDF; bundled Noto Devanagari/Arabic/Hebrew as fallback; upload TTF/OTF/WOFF/WOFF2 (designer role). Proof: `reports/loan-statement-hindi.pw.json`, checked visually (PDF raster vs viewer: 0.10% ink difference). Gaps: other Indic scripts and Thai need an uploaded font; Hindi inside PDF form fields shows boxes; perf +9% on 50k rows. |
| 5–6 | ActiveReports importer | Done. `.rdlx-json` (both layouts, FixedPage, tablix, banded lists, charts, expressions) → 40 real files (9 MESCIUS samples + 30 from GitHub) import, validate and render; 100% of items kept, notes list what changed. Not done: SSRS/XML `.rdl`, repeating group headers, custom `Code.`. Proof: `reports/imported-regional-sales.pw.json`. |
| 10 | Queue and scheduler across servers | Done (database leases instead of Redis). Proof: `tests/e2e/replicas.mjs`. OIDC sign-in is built (`app/api/auth/oidc`). |

## Honest gaps

1. **Accounts, roles, permissions, audit log and SSO (enterprise track, 4 Oct 2026, `docs/superpowers/plans/2026-10-04-enterprise.md`).** Folders and grants per report and folder (`src/server/perms.js`) are enforced on every route and page that reads or lists reports; `/api/v1` keys can act as a user (`email|key`). The audit log (`src/server/audit.js`, admin page `/admin/audit`) records sign-ins, changes, sharing, renders and exports. OIDC and SAML sign-in (`src/server/sso.js`). SQL Server connections refuse a login that can write. Each was attacked by an independent reviewer and the findings fixed with tests (a second hardening pass on 4 Oct 2026, eight reviewer rounds, the last with no material finding: SSO identities bound per IdP, `email_verified` always required, the SAML request id kept only in the signed browser cookie; route levels; one renewed, write-fenced storage lease for every check and its write, user and schedule writes included; fail-closed principals; thumbnails in a worker thread keyed by the current permissions; schedules and batches owned per API key, re-checked before every item, delivery URLs checked when saved and run; one deadline per server fetch; CSRF under `PW_BASIC_AUTH`; API, thumbnail and designer reads audited). Open: SQL Server's deadline, memory cap and cross-database read-only check (needs the `pw-mssql` container). Thumbnails need `src/` beside the build for their worker thread; the standalone Docker image falls back to rendering them on the main thread. Gaps: the audit log trusts the browser for viewer exports; scheduled-run failures inside a job's items are in the job record, not the log.
2. **Shared storage for records and output files.** `PW_STORAGE=sqlite:… | postgres://… | mysql://…` keeps reports, versions, schedules, job records and users in one database, so several servers can share them (checked on SQLite and Postgres; MySQL is written but not run against a server). The default is still files on one server (`reports/`, `data/`). Batch output files (zip, merged PDF, folders) always go to `data/` on the server that ran the batch: several servers need a shared volume for them. The scheduler should still run on one server only (`PW_SCHEDULER=off` on the others). Switching storage does not copy existing reports.
3. **Batch queue uses database leases.** A job whose server dies is taken over by another server once its lease (`PW_JOB_LEASE_MS`) runs out. No Redis.
4. **ActiveReports importer for `.rdlx-json` only** (the XML form is not imported; SSRS, JasperReports and BIRT importers are built). `POST /api/reports/import` (home page: Import ActiveReports file) converts ActiveReportsJS JSON reports. All 40 real files tried (9 MESCIUS samples, 30 from GitHub) import, validate and render with no item dropped; what changes is listed as notes (see README). SSRS XML (`.rdl`/`.rdlx`) is not read yet; `ReportItems!`, custom code and a few functions stay as text.
5. **Embed bundle is 2.6 MB** (plus 0.9 MB ExcelJS, loaded only on Excel export). Fonts and the HarfBuzz WASM load from the server. Code splitting can make this smaller.
6. **Digital signatures (PKCS#12, `PW_SIGN_P12`) and PDF/A are built.** Form fields: the engine writes them (see FEATURES, PDF form fields). Authoring interactive forms is not listed as built.
7. **No first-page streaming.** The viewer shows pages after the full render. 50k rows take about 1.6 s, so this is acceptable for most reports.
8. **OData** works as a REST source with query parameters. There is no OData-specific editor.
9. **No visual regression tests in the browser.** The PDF is checked against the page model; the SVG viewer is checked by e2e text assertions, not pixel compares.
11. **Fonts and scripts: any uploaded font (TTF/OTF/WOFF/WOFF2); Hindi, Arabic, Hebrew shaped by HarfBuzz with bidi, CJK through an uploaded font** — viewer SVG and PDF match within 1 px on the Hindi proof report (`reports/loan-statement-hindi.pw.json`). Not yet: other Indic scripts have no bundled fallback (upload a font). Vertical CJK (`tb-rl`) is built.
10. **Some sample reports were made by scripts** (`scripts/make-*.mjs`), not by hand in the designer. All features they use are in the designer, and the e2e tests build reports through the UI.

## Snapshot of 5 Oct 2026 (before 1.0, moved from the README)

Earlier numbers from a local harness (`~/pw-bench`, not in this repository, so not reproducible from here); the [GitHub-run benchmark in the README](../README.md#benchmarks) is the reference.

**Measured against other engines** (same reports, same data, same Apple M2 laptop; harness in `~/pw-bench`, numbers indicative, not a published benchmark):

| 50,000-row report | ReportWright (Node) | JasperReports | BIRT |
|---|---|---|---|
| PDF end to end | ~1.0–1.2 s | ~2.2–2.4 s | ~2.3–2.9 s |
| Pagination only | ~0.45–0.56 s | ~0.51–0.60 s | – |
| PDF size (962 pages) | 2.28 MB | 3.70 MB | 3.47 MB |
| Peak memory (after the memory work) | ~0.76–0.83 GB | ~0.8–0.95 GB | ~0.57–0.69 GB |

ActiveReportsJS did not finish the 50,000-row reports within 10 minutes; ReportWright renders its charts report ~60× faster and invoices ~25× faster. Telerik, DevExpress, Bold Reports and Stimulsoft were not tested: their licences forbid benchmarking by a competitor.

**Independent code-only review (5 Oct):** 6.7 / 10 on features, 6.3 overall (no outside users yet). Strong: speed, PDF output, embedding, deny-by-default security. The ranked fix list from five specialist reviews (security, engine correctness, architecture, UX) is being worked through.

**In progress on `main`:** server stability (SQLite isolation, login throttling, safe default report permissions, memory-aware render pool, logging and health checks), 21 silent wrong-result fixes against SSRS semantics, Designer and viewer accessibility and usability, a conditional formatting wizard, a visual SQL query builder and native Excel charts.

**Not released:** SQL Server, PostgreSQL, Oracle, Snowflake and BigQuery data sources and stored procedures (Oracle is experimental, BigQuery is tested against an emulator only, Snowflake is built, not live-tested; see `docs/DATA-SQL.md`); the audit log's hash chain is beta. **Deferred:** running SSRS custom VB `Code`, and page-at-a-time streaming layout for millions of rows.

**Breaking change:** `render()` keeps table data for Excel, CSV, Word, interactive HTML and accessible PDF only with `render(def, { exportData: true })`; the built-in server, CLI and viewer pass it. After upgrading, re-save SQL reports once in the Designer.
