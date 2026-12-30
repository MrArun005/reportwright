# Benchmarks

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
- **Server load** (run [38317241055](https://github.com/MrArun005/reportwright/actions/runs/38317241055)): steady 20 users p95 219 ms, 0 errors; a 20-minute soak at 10 users held RSS within ×1.04. See [docs/SERVER-LOAD.md](SERVER-LOAD.md).

Comparisons with one tool at a time: [JasperReports](compare/jasperreports.md) · [SSRS](compare/ssrs.md) · [Puppeteer](compare/puppeteer.md) · [pdfmake, react-pdf, jsPDF](compare/pdfmake-react-pdf.md) · [Python](compare/python.md)
