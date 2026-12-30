# @reportleaf/react

The ReportLeaf report viewer and drag-and-drop designer as React components.

[![npm](https://img.shields.io/npm/v/%40reportleaf%2Freact)](https://www.npmjs.com/package/@reportleaf/react) [![license](https://img.shields.io/badge/license-MIT-blue)](https://github.com/MrArun005/reportwright/blob/main/LICENSE) [![Socket](https://socket.dev/api/badge/npm/package/@reportleaf/react)](https://socket.dev/npm/package/@reportleaf/react)

**Live demo:** [mrarun005.github.io/reportwright-demo](https://mrarun005.github.io/reportwright-demo) ([Embed it](https://mrarun005.github.io/reportwright-demo/#embed) shows the wrapper code; the [designer playground](https://mrarun005.github.io/reportwright-demo/play.html) is the designer this package mounts).

React is a peer dependency, and the components use your app's React (through `@reportleaf/viewer/react-peer`), so the page loads React once. The viewer loads on mount, so it is safe in server-rendered apps (Next.js, Remix).


<img src="https://raw.githubusercontent.com/MrArun005/reportwright/main/docs/screenshots/ui-viewer.jpg" alt="The viewer" width="60%">

## Install

```bash
npm i @reportleaf/react @reportleaf/viewer @reportleaf/fonts
node -e "require('fs').cpSync('node_modules/@reportleaf/fonts/public','public/pw',{recursive:true})"     # serve the fonts as static files
```

Vite's dev server needs no settings. For `vite build` with Vite 7 set `worker: { format: 'es' }` in `vite.config.js` (see [`@reportleaf/viewer`'s bundler setup](https://github.com/MrArun005/reportwright/tree/main/packages/viewer#bundler-setup-read-this-first)).

## Quick start (30 seconds)

```jsx
import { createRoot } from 'react-dom/client';
import { ReportLeafViewer } from '@reportleaf/react';
import definition from './orders.pw.json';   // copy it from github.com/MrArun005/reportwright/blob/main/examples/report.pw.json

const orders = { rows: [{ customer: 'Asha Rao', amount: 1200.5 }, { customer: 'Ben Ode', amount: 80 }] };

createRoot(document.getElementById('app')).render(
  <ReportLeafViewer definition={definition} data={{ orders }} fontsUrl="/pw/fonts/" style={{ height: 720 }} />,
);
```

Verified against this version with Vite 7 and 8 and React 19 in Chromium.

## Examples

**Control the viewer through a ref** (the ref gets the same `ViewerHandle` as `onReady`):

```jsx
import { useRef } from 'react';

function Orders({ minAmount }) {
  const viewer = useRef(null);
  return (
    <>
      <button onClick={() => viewer.current?.setParameters({ minAmount })}>Apply</button>
      <button onClick={async () => open(URL.createObjectURL(await viewer.current.export('xlsx')))}>Excel</button>
      <ReportLeafViewer ref={viewer} definition={definition} data={{ orders }} fontsUrl="/pw/fonts/"
        onReady={(h) => h.on('ready', ({ pages }) => console.log(pages, 'pages'))} onError={console.error} style={{ height: 720 }} />
    </>
  );
}
```

**Edit a report and save it to your own API:**

```jsx
import { ReportLeafDesigner } from '@reportleaf/react';

const [definition, setDefinition] = useState(initial);

<ReportLeafDesigner definition={definition} data={{ orders }} fontsUrl="/pw/fonts/" toolbox={{ hide: ['map'] }} style={{ height: 760 }}
  onSave={async (def) => {
    await fetch('/api/reports/orders', { method: 'PUT', body: JSON.stringify(def) });
    setDefinition(def);   // the designer stays as it is, with its undo and anything typed meanwhile
  }} />
```

`data` gives the preview and the field lists your rows; they are not saved into the definition.

**With a self-hosted ReportLeaf server** (saved reports, SQL sources):

```jsx
<ReportLeafViewer server="https://reports.example.com" report="invoice" params={{ id: '42' }} style={{ height: 720 }} />
<ReportLeafDesigner server="https://reports.example.com" definition={def} onSave={(d) => save(d)} toolbox={{ hide: ['map'] }} />
```

A runnable app is in the repository's [`examples/react`](https://github.com/MrArun005/reportwright/tree/main/examples/react).

## Props

Props are the options of `mountViewer` / `mountDesigner` (full table in [`@reportleaf/viewer`](https://github.com/MrArun005/reportwright/tree/main/packages/viewer#options-reference)), plus:

| Prop | Component | Meaning |
|---|---|---|
| `className`, `style` | both | on the host element |
| `onReady(handle)` | both | the `ViewerHandle` / `DesignerHandle` (the viewer's own `onReady(error)` is not passed through) |
| `onError(error)` | both | the viewer's code did not load (the element shows the message) |
| `ref` | viewer | the `ViewerHandle` (`setParameters`, `setDefinition`, `goToPage`, `getPageCount`, `print`, `export`, `on`, `unmount`); `null` after unmount |

The viewer remounts when what it shows changes (compared by content, so inline objects are fine); the designer only for another `report` or a `definition` with different content, so it keeps its edits. A definition it gave to `onSave` is not different content: pass it back as it is, at once or later. If your server changes it (adds a date, say), the designer opens the changed one and unsaved edits are lost: keep such fields outside the definition. New `data` never remounts the designer. A viewer whose `definition` is still `undefined` shows a loading page. Types: `ReportLeafViewerProps`, `ReportLeafDesignerProps`.

## Support

React 18 or later (`react`, `react-dom` peers). Browsers and limits are the viewer's: see [`@reportleaf/viewer`](https://github.com/MrArun005/reportwright/tree/main/packages/viewer#browser-support-and-limits).

No server needed: pass `definition`, `data` (JSON by data source name) and `fontsUrl` (a copy of `@reportleaf/fonts/public/fonts`; Chinese, Japanese, Korean and emoji also need [`@reportleaf/fonts-cjk`](https://www.npmjs.com/package/@reportleaf/fonts-cjk), or they are boxes in the PDF). `server` (the [self-hosted ReportLeaf server](https://github.com/MrArun005/reportwright#docker)) is optional: see [what works standalone](https://github.com/MrArun005/reportwright/tree/main/packages/viewer#what-works-standalone-what-needs-the-server).

## Related packages

[`@reportleaf/viewer`](https://github.com/MrArun005/reportwright/tree/main/packages/viewer) (what this wraps), [`@reportleaf/engine`](https://github.com/MrArun005/reportwright/tree/main/packages/engine) (render the same reports in Node), [`@reportleaf/fonts`](https://github.com/MrArun005/reportwright/tree/main/packages/fonts), and the [`vue`](https://github.com/MrArun005/reportwright/tree/main/packages/vue), [`svelte`](https://github.com/MrArun005/reportwright/tree/main/packages/svelte) and [`angular`](https://github.com/MrArun005/reportwright/tree/main/packages/angular) wrappers.

MIT.
