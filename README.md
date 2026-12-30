<div align="center">

<img src="site/favicon.svg" width="72" alt="">

# ReportLeaf

### Beautiful reports from JSON. No Chromium. No Java. No licence fees.

Drag it together in the browser. Ship it as PDF, Excel, Word or PowerPoint.

<sub>Formerly ReportWright. [What changed](docs/CHANGELOG.md#110)</sub>

[**▶ Try it live, no sign-up**](https://mrarun005.github.io/reportwright-demo/play.html) &nbsp;·&nbsp; [Gallery](https://mrarun005.github.io/reportwright-demo/) &nbsp;·&nbsp; [Docs](docs/guide/README.md)

[![npm](https://img.shields.io/npm/v/%40reportleaf%2Fengine?label=npm&color=c8321a)](https://www.npmjs.com/package/@reportleaf/engine)
[![CI](https://github.com/MrArun005/reportwright/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/MrArun005/reportwright/actions/workflows/ci.yml)
[![MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

<a href="https://mrarun005.github.io/reportwright-demo/play.html"><img src="docs/screenshots/demo.gif" alt="In the designer: a chart changes from columns to area to lines, the finished page is previewed, and the export menu opens" width="100%"></a>

</div>

## Start with one command

```bash
npm create reportleaf@latest my-app
```

Node, React, Vue, Svelte or Angular. You get a working report to change. [Prefer to write the code yourself?](docs/QUICKSTART.md)

## What comes out

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/sales-dashboard.png" alt="A sales dashboard with stacked columns, a donut, sparklines and a QR code"></td>
    <td width="33%"><img src="docs/screenshots/loan-statement-hindi.png" alt="A loan statement in Hindi with a repayment table"></td>
    <td width="33%"><img src="docs/screenshots/sales-by-region.png" alt="A table grouped by region and city with subtotals"></td>
  </tr>
  <tr>
    <td align="center"><b>Dashboards</b></td>
    <td align="center"><b>Statements, here in Hindi</b></td>
    <td align="center"><b>Grouped tables</b></td>
  </tr>
</table>

## Fast

<img src="docs/img/speed.png" alt="Seconds to make a 10,000-row grouped PDF: ReportLeaf 1.1, QuestPDF 3.1, JasperReports 5.4, pdfmake 8.2, Puppeteer 20.3" width="100%">

Measured on GitHub Actions, every output checked. [All the numbers, including where we lose](docs/BENCHMARKS.md).

## Why ReportLeaf

| | |
|---|---|
| 🎨 **A real designer** | Drag, drop, preview. Embed it in your own app. |
| 📄 **One file, every format** | The same JSON makes PDF, Excel, Word, PowerPoint, HTML and CSV. |
| 🔁 **Keep your old reports** | Imports JasperReports, SSRS, BIRT and ActiveReports. [Drop one in](https://mrarun005.github.io/reportwright-demo/switch.html). |
| ✅ **Ready for auditors** | PDF/A, PDF/UA and digital signatures. |
| 🌍 **Beyond Latin text** | Arabic, Hebrew, Hindi, Tamil, Thai, Chinese and more. |
| 🆓 **MIT** | The designer, the viewer, the engine and the server. |

## Docker

Want the full server, with users, schedules and an API?

```bash
docker build -t reportleaf -f deploy/Dockerfile . && docker run -p 3000:3000 -e PW_BASIC_AUTH=admin:change-me reportleaf
```

Reports are lost with the container unless you add volumes: [server guide](docs/SERVER.md#docker).

---

<div align="center">

[Overview](docs/OVERVIEW.md) · [Feature guide](docs/guide/README.md) · [API](docs/API.md) · [Changelog](docs/CHANGELOG.md) · [Contributing](.github/CONTRIBUTING.md) · [Security](.github/SECURITY.md)

Just need PDFs, without the reports? See [**@reportwright/pdf**](https://github.com/MrArun005/reportwright-pdf).

**If ReportLeaf saves you a licence fee, [give it a ⭐](https://github.com/MrArun005/reportwright)**

</div>
