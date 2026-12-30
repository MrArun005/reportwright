# Embedding the viewer (and designer) in your app

Show a ReportLeaf report inside your own web app, with your users' sign-in. Use it when reports belong in your product, not on a separate site. The viewer and designer run in a Shadow DOM, so your page styles do not change them.

There are two ways: the npm components, with no ReportLeaf server (next section), or the script and reports of your own ReportLeaf server (the rest of this page).

## Without a server: the npm components

```bash
npm i @reportleaf/react @reportleaf/viewer @reportleaf/fonts
node -e "require('fs').cpSync('node_modules/@reportleaf/fonts/public','public/pw',{recursive:true})"
```

```jsx
import { ReportLeafViewer, ReportLeafDesigner } from '@reportleaf/react';

<ReportLeafViewer definition={definition} data={{ orders }} fontsUrl="/pw/fonts/" style={{ height: 720 }} />
<ReportLeafDesigner definition={definition} data={{ orders }} fontsUrl="/pw/fonts/" onSave={setDefinition} style={{ height: 760 }} />
```

- `definition` is the report JSON, `data` your rows by data source name, `fontsUrl` the copied fonts folder.
- Any page: `mountViewer('#report', { definition, data, fontsUrl })` from `@reportleaf/viewer`. Vue, Svelte and Angular have the same components.
- A working app in one command: [create-reportleaf](create-reportleaf.md). All options: [`@reportleaf/viewer`](../../packages/viewer/README.md).

## In the UI

Not a UI feature. With a ReportLeaf server, embedding is code you add to your own app. Set `PW_EMBED_ORIGINS` on the ReportLeaf server, and build it, so your site may read reports (see Notes).

## From the CLI

Not available in the CLI.

## Through the API

Not available in the API. The embed uses the viewer script, `/embed/reportleaf-viewer.js`, which reads reports from the server. Your app may also call the API (see [render-a-report](render-a-report.md)).

## Code

Script tag:

```html
<div id="report"></div>
<script src="https://reports.example.com/embed/reportleaf-viewer.js"></script>
<script>
  ReportLeaf.mountViewer('#report', {
    server: 'https://reports.example.com',
    report: 'loan-statement',
    params: { accountId: 'LN-2025-001982' },
    lang: 'en',
    viewMode: 'continuous',
    toolbar: { hide: ['excel', 'word'] },
  });
</script>
```

Designer, in the same page: `const designer = await ReportLeaf.mountDesigner('#designer', { server, report: 'id', onSave: (def) => … })`.

React:

```jsx
import { ReportLeafViewer } from '@reportleaf/react';
<ReportLeafViewer server="https://reports.example.com" report="invoice" params={{ id: '42' }} style={{ height: 720 }} />
```

Vue:

```html
<ReportLeafViewer :options="{ server, report }" />
```

Svelte:

```html
<div use:reportLeafViewer={{ server, report }}></div>
```

Angular: call `defineReportLeafElements()`, then use `<reportleaf-viewer [options]="…">` with `CUSTOM_ELEMENTS_SCHEMA`.

Templates to start from: [create-reportleaf](create-reportleaf.md).

## Notes

- Options: `server`, `report`, `params`, `lang` (`en`, `hi`, `es`, `fr`, `de`, `ja`, `zh`, `pt-BR`, `ar`), `viewMode` (`single`, `continuous`, `galley`), `toolbar` (`hide`, `add`).
- Toolbar ids: `parameters`, `documentMap`, `run`, `firstPage`, `previousPage`, `pageNumber`, `nextPage`, `lastPage`, `zoomOut`, `zoomValue`, `zoomIn`, `fitWidth`, `viewMode`, `fullScreen`, `stats`, `search`, `print`, `pdf`, `excel`, `word`, `powerpoint`, `html`, `csv`, `json`, `exportOptions`.
- Add your own button with `toolbar.add`. A new id that matches a built-in is ignored. Hide the built-in first to replace it.
- `PW_EMBED_ORIGINS` (set at build time too) lets your site read reports and sample data. With accounts on, set it at run time as well.
- Designer options: `onSave`, `onOpen`, `readOnly`, `toolbox.hide`, `panels`, `dataSourceTemplates`, `data`, `height`.
- Packages: `@reportleaf/viewer`, `@reportleaf/react`, `@reportleaf/vue`, `@reportleaf/svelte`, `@reportleaf/angular`, `@reportleaf/engine` (see `docs/API.md`, Framework packages).
