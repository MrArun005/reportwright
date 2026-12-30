# @reportwright/engine

**Invoices, statements and grouped reports as PDF, Excel, Word or PowerPoint, straight from Node or the browser. No Chromium, no Java.**

[![npm](https://img.shields.io/npm/v/%40reportwright%2Fengine)](https://www.npmjs.com/package/@reportwright/engine) [![license](https://img.shields.io/badge/license-MIT-blue)](https://github.com/MrArun005/reportwright/blob/main/LICENSE) [![Socket](https://socket.dev/api/badge/npm/package/@reportwright/engine)](https://socket.dev/npm/package/@reportwright/engine)

[**Try the designer**](https://mrarun005.github.io/reportwright-demo/play.html) · [Live gallery](https://mrarun005.github.io/reportwright-demo/#gallery) · [Reference](https://github.com/MrArun005/reportwright/blob/main/docs/ENGINE.md) · [Feature guide](https://github.com/MrArun005/reportwright/blob/main/docs/guide/README.md)

<a href="https://mrarun005.github.io/reportwright-demo/play.html"><img src="https://raw.githubusercontent.com/MrArun005/reportwright/main/docs/screenshots/demo.gif" alt="The ReportWright designer: selecting a chart on a sales dashboard, previewing the page, then opening the export menu" width="100%"></a>

**You do not have to write the layout by hand.** Draw the report in the [drag-and-drop designer](https://mrarun005.github.io/reportwright-demo/play.html) with your own JSON or CSV, save it as a JSON file, and render that file with this package.

## Quick start

Get a working project with a sample report:

```bash
npm create reportwright@latest my-app
```

Or add it to a project you have (Node 20.16 or later, ES modules):

```bash
npm i @reportwright/engine @reportwright/fonts
```

Save as `report.mjs` and run `node report.mjs`:

```js
import { render, defaultFontStore, exportPdf, exportXlsx } from '@reportwright/engine';
import fs from 'node:fs';

const rows = [{ item: 'Design', amount: 1200 }, { item: 'Hosting', amount: 99.5 }, { item: 'Support', amount: 450 }];

const bold = { fontWeight: 'bold' };
const money = { format: 'C2', textAlign: 'right' };

const report = {
  $schema: 'reportwright/report@1',
  name: 'Invoice',
  page: { size: 'A4', margins: [48, 48, 48, 48] },
  dataSources: [{ name: 'invoice', type: 'json', data: { rows } }],
  dataSets: [{ name: 'Lines', source: 'invoice', path: '$.rows' }],
  sections: { body: { items: [
    { type: 'textbox', name: 'Title', x: 0, y: 0, w: 400, h: 28, value: 'Invoice #1042', style: { ...bold, fontSize: 20 } },
    { type: 'table', name: 'Table', x: 0, y: 44, w: 400, h: 60, dataSet: 'Lines',
      columns: [{ width: 280 }, { width: 120 }],
      header: [{ height: 20, cells: [{ value: 'Item', style: bold }, { value: 'Amount', style: { ...bold, textAlign: 'right' } }] }],
      detail: [{ height: 20, cells: [{ value: '=Fields.item' }, { value: '=Fields.amount', style: money }] }],
      footer: [{ height: 20, cells: [{ value: 'Total', style: bold }, { value: '=Sum(Fields.amount)', style: { ...bold, ...money } }] }] },
  ] } },
};

const fonts = defaultFontStore();
const model = await render(report, { fontStore: fonts, exportData: true }); // exportData: Excel, Word and CSV need it
fs.writeFileSync('invoice.pdf', await exportPdf(model, { fonts }));
fs.writeFileSync('invoice.xlsx', await exportXlsx(model, { fonts }));
```

You get this PDF, and the same table in Excel:

<img src="https://raw.githubusercontent.com/MrArun005/reportwright/main/docs/img/quickstart-invoice.png" alt="The invoice this script writes: three lines and a total of $1,749.50" width="640">

## Is it for you?

**Yes, if** you make invoices, statements, ledgers or dashboards from data, you want one definition for PDF and Office files, or you are leaving a Java or .NET report server.

**No, if** you want to print existing HTML and CSS. There is no HTML input; use Puppeteer or Playwright for that.

## Speed

Grouped report, from process start to finished PDF:

| Rows | ReportWright | QuestPDF (.NET) | JasperReports | pdfmake | Puppeteer |
|---|---|---|---|---|---|
| 1,000 | **0.40 s** | 0.70 s | 2.9 s | 1.4 s | 1.9 s |
| 10,000 | **1.1 s** | 3.1 s | 5.4 s | 8.2 s | 20.3 s |

A million rows stream to a PDF in 52 s. We do not win everything: QuestPDF is about twice as fast at re-rendering one invoice in a warm process. ReportWright 1.0, GitHub `ubuntu-latest`, median of 5 runs: [method, full tables and losses](https://github.com/MrArun005/reportwright/blob/main/docs/BENCHMARKS.md).

## Moving from another report tool

Import JasperReports, SSRS, BIRT and ActiveReports files instead of redrawing them:

```bash
npx -p @reportwright/cli pw import old-report.jrxml -o report.pw.json
```

[Drop a file in the browser](https://mrarun005.github.io/reportwright-demo/switch.html) to see what carries over first, or read the [import guide](https://github.com/MrArun005/reportwright/blob/main/docs/guide/import-ssrs-jasper-birt-activereports.md).

## What you get

- **Layout:** groups, subtotals, pivots, subreports, page headers and footers, keep-together
- **Content:** charts, sparklines, barcodes and QR codes, maps, images, rich text
- **Languages:** Arabic, Hebrew, Indic and Thai shaped correctly; Chinese, Japanese, Korean and emoji with [`fonts-cjk`](https://www.npmjs.com/package/@reportwright/fonts-cjk)
- **Compliance:** PDF/A-2 and PDF/UA-1, checked with veraPDF; AES-256 passwords
- **Scale:** streaming PDF, Word and Excel; a worker pool for many reports

## Go further

| I want to… | Go to |
|---|---|
| use my own data, parameters and filters | [Examples](https://github.com/MrArun005/reportwright/blob/main/docs/ENGINE.md#examples) |
| export very large reports | [Streaming](https://github.com/MrArun005/reportwright/blob/main/docs/ENGINE.md#streaming-pdf-for-large-reports) |
| look up an option, limit or default | [Engine reference](https://github.com/MrArun005/reportwright/blob/main/docs/ENGINE.md) |
| run it in a browser bundle | [Quick start, web page](https://github.com/MrArun005/reportwright/blob/main/docs/QUICKSTART.md#4-show-it-in-a-web-page) |
| put a viewer or designer in my app | [`viewer`](https://www.npmjs.com/package/@reportwright/viewer), [`react`](https://www.npmjs.com/package/@reportwright/react), [`vue`](https://www.npmjs.com/package/@reportwright/vue), [`svelte`](https://www.npmjs.com/package/@reportwright/svelte), [`angular`](https://www.npmjs.com/package/@reportwright/angular) |
| render, test and diff reports in CI | [`cli`](https://www.npmjs.com/package/@reportwright/cli) |

**Report data from untrusted users?** Requests to private and loopback addresses are blocked by default. Read the [network rules](https://github.com/MrArun005/reportwright/blob/main/docs/ENGINE.md#implicit-behaviour-and-how-to-switch-it) before you change that.

Stuck or missing something? [Open an issue](https://github.com/MrArun005/reportwright/issues). MIT.
