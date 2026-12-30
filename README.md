<h1 align="center">ReportWright</h1>

<p align="center">
  <b>Design a report in the browser. Ship it as PDF, Excel, Word or PowerPoint.</b><br>
  An open-source report designer, embeddable viewer and JavaScript engine. No Chromium, no Java, no licence keys.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@reportwright/engine"><img alt="npm" src="https://img.shields.io/npm/v/%40reportwright%2Fengine?label=npm&color=c8321a"></a>
  <a href="https://github.com/MrArun005/reportwright/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/MrArun005/reportwright/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="license: MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <a href="docs/guide/pdf-a-and-accessible-pdf.md"><img alt="PDF/A and PDF/UA checked with veraPDF" src="https://img.shields.io/badge/PDF%2FA%20%2B%20PDF%2FUA-veraPDF%20checked-6f42c1"></a>
</p>

<p align="center">
  <a href="https://mrarun005.github.io/reportwright-demo/"><b>Live demo</b></a> ·
  <a href="https://mrarun005.github.io/reportwright-demo/play.html"><b>Playground</b></a> ·
  <a href="docs/QUICKSTART.md">Quick start</a> ·
  <a href="docs/guide/README.md">Feature guide</a> ·
  <a href="#coming-from-another-tool">Migrate</a> ·
  <a href="#benchmarks">Benchmarks</a>
</p>

<p align="center">
  <a href="https://mrarun005.github.io/reportwright-demo/play.html"><img src="docs/screenshots/demo.gif" alt="The ReportWright designer: selecting a chart on a sales dashboard, previewing the finished page, then opening the export menu" width="100%"></a>
</p>

## Why ReportWright

- **One definition, every output.** A report is a JSON file you can commit, review and diff. The same file opens in the designer, renders in the viewer and exports to PDF, Excel, Word, PowerPoint, HTML and CSV.
- **No browser on the server.** The engine is JavaScript and WebAssembly. A 1,000-row grouped report takes 399 ms from process start to finished PDF; Puppeteer takes 1,861 ms ([how it was measured](#benchmarks)).
- **Real report features.** Groups, subtotals, pivots, subreports, drill-down, charts, barcodes, page headers, keep-together: what a report writer has and a PDF library does not.
- **Bring your old reports.** Import JasperReports, SSRS, BIRT and ActiveReports files.
- **Documents that pass audits.** PDF/A, PDF/UA and digital signatures, with Arabic, Hebrew, Indic, Thai and CJK text shaped correctly.
- **MIT, all of it.** Embed it in your product or self-host the server.

## Quick start

Start an app with a sample report (Node, React, Vue, Svelte or Angular):

```bash
npm create reportwright@latest my-app
```

Or render a PDF from an empty folder:

```bash
npm init -y && npm pkg set type=module
npm i @reportwright/engine @reportwright/fonts
```

Save as `report.mjs` and run `node report.mjs`:

```js
import { render, defaultFontStore, exportPdf } from '@reportwright/engine';
import fs from 'node:fs';

const report = {
  $schema: 'reportwright/report@1', name: 'Invoice', page: { size: 'A4', margins: [48, 48, 48, 48] },
  dataSources: [{ name: 'src', type: 'json', data: { rows: [{ item: 'Design', amount: 1200 }, { item: 'Hosting', amount: 99.5 }, { item: 'Support', amount: 450 }] } }],
  dataSets: [{ name: 'Lines', source: 'src', path: '$.rows' }],
  sections: { body: { items: [
    { type: 'textbox', name: 'Title', x: 0, y: 0, w: 400, h: 28, value: 'Invoice #1042', style: { fontSize: 20, fontWeight: 'bold' } },
    { type: 'table', name: 'Lines', x: 0, y: 44, w: 400, h: 60, dataSet: 'Lines', columns: [{ width: 280 }, { width: 120 }],
      header: [{ height: 20, cells: [{ value: 'Item', style: { fontWeight: 'bold' } }, { value: 'Amount', style: { fontWeight: 'bold', textAlign: 'right' } }] }],
      detail: [{ height: 20, cells: [{ value: '=Fields.item' }, { value: '=Fields.amount', style: { format: 'C2', textAlign: 'right' } }] }],
      footer: [{ height: 20, cells: [{ value: 'Total', style: { fontWeight: 'bold' } }, { value: '=Sum(Fields.amount)', style: { format: 'C2', textAlign: 'right', fontWeight: 'bold' } }] }] },
  ] } },
};

const fonts = defaultFontStore();
fs.writeFileSync('invoice.pdf', await exportPdf(await render(report, { fontStore: fonts }), { fonts }));
```

<img src="docs/img/quickstart-invoice.png" alt="The invoice this script writes: three lines and a total of $1,749.50" width="640">

Next: [show it in a web page](docs/QUICKSTART.md#4-show-it-in-a-web-page), or paste your own JSON or CSV into the [playground](https://mrarun005.github.io/reportwright-demo/play.html).

## Packages

| Package | What it is |
|---|---|
| [`@reportwright/engine`](packages/engine) | definition + data → pages → PDF, XLSX, DOCX, PPTX, HTML, CSV, in Node or the browser |
| [`@reportwright/viewer`](packages/viewer) | embeddable viewer and drag-and-drop designer (shadow root, Web Worker rendering) |
| [`react`](packages/react) · [`vue`](packages/vue) · [`svelte`](packages/svelte) · [`angular`](packages/angular) | framework wrappers for the viewer and designer |
| [`@reportwright/cli`](packages/cli) | `pw render`, `pw test`, `pw diff`, `pw import` |
| [`@reportwright/fonts`](packages/fonts) · [`fonts-cjk`](packages/fonts-cjk) | bundled fonts, HarfBuzz shaper and subsetter; CJK and emoji |
| [`@reportwright/pdf`](https://github.com/MrArun005/reportwright-pdf) | the zero-dependency PDF library underneath, usable on its own |

## Screenshots

Page 1 of reports in [`reports/`](reports), rendered to PDF by this engine with `pw render`, then rasterised with `pdftoppm`.

| | | |
|---|---|---|
| ![Sales dashboard](docs/screenshots/sales-dashboard.png)<br>**Sales dashboard**: stacked columns, donut, line, matrix, sparklines, data bars, QR code | ![Charts showcase](docs/screenshots/charts-showcase.png)<br>**Charts**: combo with a second axis, 100% stacked, range band, step line, log scale, bubble | ![Disbursements by region](docs/screenshots/sales-by-region.png)<br>**Grouped table** with drill-down toggles and subtotals |
| ![Loan statement](docs/screenshots/loan-statement.png)<br>**Loan statement**: a repayment schedule over 8 pages | ![Loan statement in Hindi](docs/screenshots/loan-statement-hindi.png)<br>**The same statement in Hindi**: Devanagari shaped with HarfBuzz | ![Tablix showcase](docs/screenshots/tablix-showcase.png)<br>**Pivots**: row and column groups, recursive hierarchy, merged cells |
| ![Invoice](docs/screenshots/invoice-gallery.png)<br>**Invoice**: one table plain, one grouped with subtotals | ![Designer](docs/screenshots/ui-designer.jpg)<br>**Designer** (live demo) | ![Viewer](docs/screenshots/ui-viewer.jpg)<br>**Viewer** (live demo gallery) |

## Features

| Area | What you get |
|---|---|
| Design | Drag-and-drop designer with toolbox, data panel, inspector, outline, live preview, undo; master reports, part libraries and themes |
| Layout | Page header and footer, bands, tables with groups, subtotals, keep-together and page breaks; matrices (pivot); lists; subreports |
| Items | Text and rich text, images, lines and shapes, charts, sparklines, data bars, bullets, barcodes and QR codes, maps, form fields |
| Data | Inline JSON, REST, GraphQL, SOAP, OData, CSV, XML; SQL through your own callback (server: see [docs/DATA-SQL.md](docs/DATA-SQL.md)) |
| Text | HarfBuzz shaping (Arabic, Hebrew, Indic, Thai), bidi, font subsetting; CJK and emoji with `@reportwright/fonts-cjk` |
| Output | PDF, PDF/A-2b and 2a, PDF/UA-1 (checked with veraPDF), AES-256 passwords; Excel, Word, PowerPoint, HTML, CSV, SVG |
| Viewer | Paging, thumbnails, document map, search, zoom, parameters, interactive sort, drill-down and drill-through, export, print |
| Import | JasperReports `.jrxml`, SSRS `.rdl`/`.rdlc`, BIRT `.rptdesign`, ActiveReports `.rdlx-json` (`pw import`) |
| Scale | Streaming PDF, Word and Excel export; disk-spilling sort; worker pool |
| Testing | `pw test` snapshot tests and `pw diff` between two versions of a report |

The full list, with what is not done yet, is in [docs/FEATURES.md](docs/FEATURES.md) and [docs/STATUS.md](docs/STATUS.md).

## Coming from another tool

`pw import` converts the file and tells you what did not carry over. You can [try it in the browser](https://mrarun005.github.io/reportwright-demo/switch.html) first.

| From | Read |
|---|---|
| JasperReports (`.jrxml`) | [What carries over, and numbers](docs/compare/jasperreports.md) |
| SSRS / Report Builder (`.rdl`, `.rdlc`) | [What carries over, and numbers](docs/compare/ssrs.md) |
| BIRT (`.rptdesign`), ActiveReports (`.rdlx-json`) | [Import guide](docs/guide/import-ssrs-jasper-birt-activereports.md) |
| Puppeteer | [PDF without Chromium](docs/compare/puppeteer.md) |
| pdfmake, @react-pdf/renderer, jsPDF | [Comparison](docs/compare/pdfmake-react-pdf.md) |
| WeasyPrint, ReportLab and other Python libraries | [Comparison](docs/compare/python.md) |

## Benchmarks

Measured on the 1.0 code (`main@944e09eb`) on GitHub's `ubuntu-latest` runners (4 vCPU), every contestant interleaved in the same job, median of 5 runs after a warm-up, every output checked (qpdf, MuPDF, pdf.js, veraPDF, text). Time is wall time from process start to exit (warm invoice: in-process median). Comparison run [38317309719](https://github.com/MrArun005/reportwright/actions/runs/38317309719); full tables in its `qa-engines-bench-deep-results` and `qa-pdf-libs-bench-deep-results` artifacts.

| Report engines (run [38317309719](https://github.com/MrArun005/reportwright/actions/runs/38317309719)) | ReportWright | QuestPDF (.NET) | JasperReports 6.21 | pdfmake | Puppeteer |
|---|---|---|---|---|---|
| Grouped report, 100 rows | **271 ms** | 397 ms | 2,278 ms | 564 ms | 911 ms |
| Grouped report, 1,000 rows | **399 ms** | 698 ms | 2,921 ms | 1,439 ms | 1,861 ms |
| Grouped report, 10,000 rows | **1,132 ms** | 3,111 ms | 5,372 ms | 8,150 ms | 20.3 s |
| Plain text, 100 pages | **354 ms** | 542 ms | — | 1,111 ms | 1,428 ms |
| Invoice, cold (new process) | **188 ms** | 255 ms | — | 285 ms | 583 ms |
| Invoice, warm (one process) | 9.0 ms | **4.6 ms** | — | 52 ms | 102 ms |
| Hindi, Arabic, CJK | **186 ms** | 211 ms | — | output failed the check | 668 ms |

- **Where we win.** First among report engines on grouped reports, plain text, the cold invoice, Unicode and PDF/A-2b (pdfmake 1.36× slower there). On Windows against SSRS (ReportViewer LocalReport, run [38312325290](https://github.com/MrArun005/reportwright/actions/runs/38312325290)): 250 ms vs 1,810 ms at 100 rows, 6.3 s vs 50.1 s at 100,000 rows. Bulk, 1,000 grouped-report files (same run): 158.9 files/s with the worker pool, 128.5 in one process; QuestPDF 41.5, JasperReports 30.3. At 1,000,000 rows (streamed, run [38312329287](https://github.com/MrArun005/reportwright/actions/runs/38312329287)): 48.0 s with parallel paint (1,560 MB) or 52.4 s at 718 MB without; 0.13.1 took 74.4 s.
- **Where we lose.** QuestPDF re-renders a one-page invoice in a warm process in 4.6 ms against our 9.0 ms, and writes 1,000 separate invoices at 162.7 files/s against our 136.8 (pool) and 83.2 (one process). As a low-level writer, `@reportwright/pdf` is 2.1× to 3.3× slower than Go's fpdf and Rust's printpdf on small writes, 3.1× slower than pdfcpu at AES-256 encryption and 2.7× slower at merging 100 files; pdftotext and pdfium are faster at text extraction and splitting. On the rivals' own showcases fpdf's 200-page plain text is 6.4× faster than ours. ReportWright has no HTML/CSS input, so Puppeteer's HTML fidelity page cannot be reproduced.
- **Server load** (run [38317241055](https://github.com/MrArun005/reportwright/actions/runs/38317241055)): steady 20 users p95 219 ms, 0 errors; a 20-minute soak at 10 users held RSS within ×1.04. See [docs/SERVER-LOAD.md](docs/SERVER-LOAD.md).

## How it works

- A report is a JSON file (`*.pw.json`, schema `reportwright/report@1`): page setup, parameters, data sources, data sets and the items in each band.
- `render()` fetches and binds the data, evaluates the `=Fields.x` / `=Sum(...)` expressions and paginates into a page model: positioned text runs, boxes, lines and images.
- The text layer shapes every run with HarfBuzz (WebAssembly) and measures it with the real font, so the page breaks are the same in Node and the browser.
- Exporters turn the page model into files: PDF through [`@reportwright/pdf`](https://www.npmjs.com/package/@reportwright/pdf) with subset fonts, and XLSX, DOCX, PPTX, HTML and CSV from the same model.
- The viewer and designer run the same engine in a Web Worker inside a shadow root; the optional Next.js server adds storage, versions, users and roles, schedules and an automation API ([docs/API.md](docs/API.md)).

## Docker

The self-hosted server adds report storage, versions, users and roles, single sign-on, schedules and an automation API.

```bash
docker build -t reportwright .
docker run -p 3000:3000 -e PW_BASIC_AUTH=admin:change-me \
  -v pw-data:/app/data -v pw-reports:/app/reports reportwright
```

Open http://localhost:3000. In production the server refuses requests until you choose a sign-in; [docs/SERVER.md](docs/SERVER.md) covers that and every other setting. For a VPS with HTTPS, backups and upgrades, use the [compose setup](deploy/compose/README.md).

## Documentation

- [Feature guide](docs/guide/README.md): one page per feature, with the UI steps, the CLI command and the API call
- [Quick start](docs/QUICKSTART.md) · [Report format](docs/SCHEMA.md) · [Expression functions](docs/FUNCTIONS.md) · [Exports](docs/EXPORTS.md)
- [Server, data and CLI reference](docs/SERVER.md) · [Settings](docs/CONFIG.md) · [REST API](docs/API.md) · [SQL data sources](docs/DATA-SQL.md)
- [Architecture](docs/ARCHITECTURE.md) · [Status and known gaps](docs/STATUS.md) · [Changelog](CHANGELOG.md)

## Contributing

Bug reports are most useful with the `.pw.json` file and a few rows of data: [open an issue](https://github.com/MrArun005/reportwright/issues/new/choose). To change code, start with [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems [privately](SECURITY.md).

## Stability and versioning

From 1.0.0, ReportWright follows [semantic versioning](https://semver.org). All `@reportwright/*` packages share one
version.

- **What is covered:** exactly what [docs/PUBLIC-API.md](docs/PUBLIC-API.md) lists: the report JSON format, the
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

## License

[MIT](LICENSE). Bundled fonts and third-party code keep their own licences: [NOTICE](NOTICE), [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
