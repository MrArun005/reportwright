# Coming from JasperReports

ReportLeaf is a JavaScript report engine: no JVM, no compile step, the same definition renders in Node and in the
browser. A report is JSON (`*.pw.json`) instead of JRXML, and expressions are SSRS/VB style instead of Java.

## Convert a report

```bash
npx -p @reportleaf/cli pw import invoice.jrxml -o invoice.pw.json   # also .rdl (SSRS) and .rptdesign (BIRT)
npx -p @reportleaf/cli pw render invoice.pw.json -d main=rows.json -f pdf -o invoice.pdf
```

The import prints what it could not map (a warning each), and how many elements were mapped, approximated or dropped.
A file that gives no report prints `FAILED` and exits non-zero. `pw render` prints its warnings too (up to 20).

Sort fields, crosstabs (values, headers and totals by position), `isPrintRepeatedValues="false"` and bands or elements
that print nothing are carried over. Read the notes for what is not: Java formatters such as `Currency.getInstance(...)`
show as text, and a crosstab keeps one header text per level, so further texts in a header cell are named and left out.
Typical follow-ups: point the data source at your data (Jasper gets rows from Java code), replace relative image paths
with URLs.

A table component (`jr:table`) becomes a table: columns and column groups, table and column headers and footers, group
headers and footers, cell styles, `printWhenExpression` of a column, the no-data cell. A component's data set runs once in
ReportLeaf, so each distinct set of values passed to it is a data set of its own; rows from a bean collection in a field
(`new JRBeanCollectionDataSource($F{lines})`) are a nested data set, so the data holds them in that field; a value of the
row around it (`$P{id}` = `$F{id}`) becomes a filter when the query has one plain `column = $P{id}` condition, else a note
names it.

The last page footer prints on the last page in place of the page footer (every page keeps the higher one's space). In a
subreport, the page and column headers and footers print once, around its rows. Elements that lie over each other keep the
file's order. A chart legend is under the chart (a note says when it was elsewhere). A subreport named by an expression
(`$P{DIR} + "lines.jasper"`) points at the file named in it, or gets an id of its own when only the running report knows it.

## Concepts side by side

| JasperReports | ReportLeaf |
|---|---|
| JRXML, compiled to `.jasper` | JSON definition, rendered as is (`@reportleaf/engine/schema.json`) |
| `JasperFillManager.fillReport(report, params, dataSource)` | `render(def, { parameters, fontStore })`; data in `dataSources` (JSON, CSV, XML, REST, GraphQL, or SQL on the server) |
| `JasperExportManager.exportReportToPdf` | `exportPdf(model, { fonts })`; also `exportXlsx`, `exportDocx`, `exportPptx`, `exportHtml`, `exportCsv` |
| Bands: title, page header, column header, detail, column footer, page footer, summary | `sections.pageHeader` / `body` / `pageFooter`; tables with `header`, `groups`, `detail`, `footer` |
| Groups (`<group>`) | table `groups` with `header`/`footer`, `pageBreak`, `newSection` |
| Subreports | `subreport` items (`report` + `params`) |
| Crosstab | `matrix` (row and column groups, totals) |
| Variables (`$V{total}`, calculation Sum) | aggregates in expressions: `=Sum(Fields.amount)`, `=RunningValue(Fields.x, "Sum")` |
| `$F{amount}`, `$P{id}` | `Fields.amount`, `Parameters.id` |
| `$V{PAGE_NUMBER}` | `Globals.PageNumber`, `Globals.TotalPages` (page header and footer) |
| Java expressions `$F{qty} > 10 ? "bulk" : "single"` | `=IIF(Fields.qty > 10, "bulk", "single")` ([FUNCTIONS.md](FUNCTIONS.md)) |
| Java number patterns `#,##0.00` | the same patterns, or .NET ones (`N2`, `C2`, `P1`); `java:` prefix keeps Java semantics |
| Font extensions | `@reportleaf/fonts` (Inter, Noto scripts), `@reportleaf/fonts-cjk`, or your own `FontStore` |
| PDF/A, encryption | `exportPdf(model, { pdfa: true })`, `{ encrypt: { userPassword, ownerPassword, permissions } }` |
| JasperReports Server | the self-hosted ReportLeaf server (this repository, Docker): saved reports, SQL, schedules, users |
| Many reports in parallel (thread pool) | `createPool({ workers })` from `@reportleaf/engine/pool` |

Arithmetic follows SSRS (decimal) by default; an imported Jasper report gets `"arithmetic": "double"` and Java's null
ordering and collation, so totals and sort order match what Jasper printed. One difference is not noted by the import:
`$F{x} == 0` is true for a null field in ReportLeaf and not in Jasper; write `Not IsNothing(Fields.x) And Fields.x = 0`.
Compare every imported report with the original before you use it.
