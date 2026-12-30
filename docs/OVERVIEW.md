# Overview

Everything ReportWright does, on one page. To try it first: the [playground](https://mrarun005.github.io/reportwright-demo/play.html) or the [quick start](QUICKSTART.md).

## Packages

| Package | What it is |
|---|---|
| [`@reportwright/engine`](../packages/engine) | definition + data → pages → PDF, XLSX, DOCX, PPTX, HTML, CSV, in Node or the browser |
| [`@reportwright/viewer`](../packages/viewer) | embeddable viewer and drag-and-drop designer (shadow root, Web Worker rendering) |
| [`react`](../packages/react) · [`vue`](../packages/vue) · [`svelte`](../packages/svelte) · [`angular`](../packages/angular) | framework wrappers for the viewer and designer |
| [`@reportwright/cli`](../packages/cli) | `pw render`, `pw test`, `pw diff`, `pw import` |
| [`@reportwright/fonts`](../packages/fonts) · [`fonts-cjk`](../packages/fonts-cjk) | bundled fonts, HarfBuzz shaper and subsetter; CJK and emoji |
| [`@reportwright/pdf`](https://github.com/MrArun005/reportwright-pdf) | the zero-dependency PDF library underneath, usable on its own |

## Features

| Area | What you get |
|---|---|
| Design | Drag-and-drop designer with toolbox, data panel, inspector, outline, live preview, undo; master reports, part libraries and themes |
| Layout | Page header and footer, bands, tables with groups, subtotals, keep-together and page breaks; matrices (pivot); lists; subreports |
| Items | Text and rich text, images, lines and shapes, charts, sparklines, data bars, bullets, barcodes and QR codes, maps, form fields |
| Data | Inline JSON, REST, GraphQL, SOAP, OData, CSV, XML; SQL through your own callback (server: see [docs/DATA-SQL.md](DATA-SQL.md)) |
| Text | HarfBuzz shaping (Arabic, Hebrew, Indic, Thai), bidi, font subsetting; CJK and emoji with `@reportwright/fonts-cjk` |
| Output | PDF, PDF/A-2b and 2a, PDF/UA-1 (checked with veraPDF), AES-256 passwords; Excel, Word, PowerPoint, HTML, CSV, SVG |
| Viewer | Paging, thumbnails, document map, search, zoom, parameters, interactive sort, drill-down and drill-through, export, print |
| Import | JasperReports `.jrxml`, SSRS `.rdl`/`.rdlc`, BIRT `.rptdesign`, ActiveReports `.rdlx-json` (`pw import`) |
| Scale | Streaming PDF, Word and Excel export; disk-spilling sort; worker pool |
| Testing | `pw test` snapshot tests and `pw diff` between two versions of a report |

The full list, with what is not done yet, is in [docs/FEATURES.md](FEATURES.md) and [docs/STATUS.md](STATUS.md).

## How it works

- A report is a JSON file (`*.pw.json`, schema `reportwright/report@1`): page setup, parameters, data sources, data sets and the items in each band.
- `render()` fetches and binds the data, evaluates the `=Fields.x` / `=Sum(...)` expressions and paginates into a page model: positioned text runs, boxes, lines and images.
- The text layer shapes every run with HarfBuzz (WebAssembly) and measures it with the real font, so the page breaks are the same in Node and the browser.
- Exporters turn the page model into files: PDF through [`@reportwright/pdf`](https://www.npmjs.com/package/@reportwright/pdf) with subset fonts, and XLSX, DOCX, PPTX, HTML and CSV from the same model.
- The viewer and designer run the same engine in a Web Worker inside a shadow root; the optional Next.js server adds storage, versions, users and roles, schedules and an automation API ([docs/API.md](API.md)).

## Screenshots

Page 1 of reports in [`reports/`](../reports), rendered to PDF by this engine with `pw render`, then rasterised with `pdftoppm`.

| | | |
|---|---|---|
| ![Sales dashboard](screenshots/sales-dashboard.png)<br>**Sales dashboard**: stacked columns, donut, line, matrix, sparklines, data bars, QR code | ![Charts showcase](screenshots/charts-showcase.png)<br>**Charts**: combo with a second axis, 100% stacked, range band, step line, log scale, bubble | ![Disbursements by region](screenshots/sales-by-region.png)<br>**Grouped table** with drill-down toggles and subtotals |
| ![Loan statement](screenshots/loan-statement.png)<br>**Loan statement**: a repayment schedule over 8 pages | ![Loan statement in Hindi](screenshots/loan-statement-hindi.png)<br>**The same statement in Hindi**: Devanagari shaped with HarfBuzz | ![Tablix showcase](screenshots/tablix-showcase.png)<br>**Pivots**: row and column groups, recursive hierarchy, merged cells |
| ![Invoice](screenshots/invoice-gallery.png)<br>**Invoice**: one table plain, one grouped with subtotals | ![Designer](screenshots/ui-designer.jpg)<br>**Designer** (live demo) | ![Viewer](screenshots/ui-viewer.jpg)<br>**Viewer** (live demo gallery) |

## Stability and versioning

From 1.0.0, ReportWright follows [semantic versioning](https://semver.org). All `@reportwright/*` packages share one
version.

- **What is covered:** exactly what [docs/PUBLIC-API.md](PUBLIC-API.md) lists: the report JSON format, the
  packages' exports and types, the CLI commands, flags and exit codes, the REST routes and headers, and the `PW_*`
  settings. Names marked `@internal`, undocumented options and anything under `src/` are not covered.
- **Breaking changes only in a major release**, each listed in the CHANGELOG with its replacement. Before removal a
  feature is deprecated (typed `@deprecated`, a console warning or a note in the CHANGELOG) for at least one minor
  release.
- **Security fixes may change behaviour in a patch release** when that is what closes the hole (for example refusing
  input that used to be accepted); the CHANGELOG says so.
- Report files saved by any 1.x release open in every later 1.x release.

<details>
<summary><b>Renamed from Pagewright</b> (0.9.0)</summary>

**Renamed from Pagewright** in 0.9.0 (the npm packages moved from `@pagewrightjs/*` to `@reportwright/*`; the old
packages are deprecated), finished in 0.13.2. What did not change, so deployments and stored data keep working:

- settings keep the `PW_` prefix (`PW_AUTH`, `PW_BASE_URL`, …), and the CLI is still `pw` (`reportwright` works too);
- cookie names and storage table names, and report files keep the `.pw.json` extension.

Removed in 1.0 (see the CHANGELOG's 1.0.0 section for each replacement): the `<pagewright-*>` tags, the
`Pagewright*` / `pagewright*` component and function names, `window.Pagewright`, the `/embed/pagewright-*.js` files,
the `x-pagewright-*` HTTP headers and the `pagewright_*` metrics.

Still read, and documented as part of 1.0: a saved report with `"$schema": "pagewright/report@1"` is the same format,
read and normalised to `reportwright/report@1` (it is saved under the new name).

</details>

## Renamed from Pagewright

**Renamed from Pagewright** in 0.9.0 (the npm packages moved from `@pagewrightjs/*` to `@reportwright/*`; the old
packages are deprecated), finished in 0.13.2. What did not change, so deployments and stored data keep working:

- settings keep the `PW_` prefix (`PW_AUTH`, `PW_BASE_URL`, …), and the CLI is still `pw` (`reportwright` works too);
- cookie names and storage table names, and report files keep the `.pw.json` extension.

Removed in 1.0 (see the CHANGELOG's 1.0.0 section for each replacement): the `<pagewright-*>` tags, the
`Pagewright*` / `pagewright*` component and function names, `window.Pagewright`, the `/embed/pagewright-*.js` files,
the `x-pagewright-*` HTTP headers and the `pagewright_*` metrics.

Still read, and documented as part of 1.0: a saved report with `"$schema": "pagewright/report@1"` is the same format,
read and normalised to `reportwright/report@1` (it is saved under the new name).
