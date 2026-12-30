# @reportleaf/angular

`<reportleaf-viewer>` and `<reportleaf-designer>` custom elements: the ReportLeaf report viewer and drag-and-drop designer in Angular.

[![npm](https://img.shields.io/npm/v/%40reportleaf%2Fangular)](https://www.npmjs.com/package/@reportleaf/angular) [![license](https://img.shields.io/badge/license-MIT-blue)](https://github.com/MrArun005/reportwright/blob/main/LICENSE) [![Socket](https://socket.dev/api/badge/npm/package/@reportleaf/angular)](https://socket.dev/npm/package/@reportleaf/angular)

**Live demo:** [mrarun005.github.io/reportwright-demo](https://mrarun005.github.io/reportwright-demo) ([Embed it](https://mrarun005.github.io/reportwright-demo/#embed) shows the wrapper code; the [designer playground](https://mrarun005.github.io/reportwright-demo/play.html) is the designer these elements mount).

Custom elements need no Angular compiler step, so they work with any Angular version.


<img src="https://raw.githubusercontent.com/MrArun005/reportwright/main/docs/screenshots/ui-viewer.jpg" alt="The viewer" width="60%">

## Install

```bash
npm i @reportleaf/angular @reportleaf/viewer @reportleaf/fonts
```

Serve the fonts as static assets, e.g. in `angular.json` under `assets`:
`{ "glob": "**/*", "input": "node_modules/@reportleaf/fonts/public", "output": "pw" }`, then pass `fontsUrl: '/pw/fonts/'`.

## Quick start (30 seconds)

```ts
// main.ts
import { defineReportLeafElements } from '@reportleaf/angular';
defineReportLeafElements();

// orders.component.ts
import { Component, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import definition from './orders.pw.json';   // copy it from github.com/MrArun005/reportwright/blob/main/examples/report.pw.json (resolveJsonModule)

@Component({
  selector: 'app-orders',
  standalone: true,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `<reportleaf-viewer [options]="options" style="display:block;height:720px"></reportleaf-viewer>`,
})
export class OrdersComponent {
  options = {
    definition,
    data: { orders: { rows: [{ customer: 'Asha Rao', amount: 1200.5 }, { customer: 'Ben Ode', amount: 80 }] } },
    fontsUrl: '/pw/fonts/',
  };
}
```

The elements were verified against this version with Vite 7 in Chromium (created from plain JavaScript, as Angular does).

## Examples

**Get the handle, re-run with parameters, export:**

```ts
@Component({
  selector: 'app-orders',
  standalone: true,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <button (click)="viewer?.setParameters({ minAmount: 100 })">Over 100</button>
    <button (click)="excel()">Excel</button>
    <reportleaf-viewer [options]="options" (pw-ready)="viewer = $event.detail"></reportleaf-viewer>`,
})
export class OrdersComponent {
  viewer?: ViewerHandle;   // import type { ViewerHandle } from '@reportleaf/angular'
  options = { definition, data: { orders }, fontsUrl: '/pw/fonts/' };
  async excel() { open(URL.createObjectURL(await this.viewer!.export('xlsx'))); }
}
```

**Edit a report and save it** (without `onSave` in the options, the designer fires `pw-save`):

```html
<reportleaf-designer [options]="{ definition: def, fontsUrl: '/pw/fonts/' }" (pw-save)="save($event.detail)"></reportleaf-designer>
```

**With a self-hosted ReportLeaf server:**

```html
<reportleaf-viewer [options]="{ server: 'https://reports.example.com', report: 'invoice', params: { id: id } }"></reportleaf-viewer>
<reportleaf-designer [options]="{ server: server, definition: def }" (pw-save)="save($event.detail)"></reportleaf-designer>
```

A runnable app is in the repository's [`examples/angular`](https://github.com/MrArun005/reportwright/tree/main/examples/angular).

## Properties, attributes and events

| | Element | Meaning |
|---|---|---|
| `options` property | both | the options of `mountViewer` / `mountDesigner` (full table in [`@reportleaf/viewer`](https://github.com/MrArun005/reportwright/tree/main/packages/viewer#options-reference)) |
| `server`, `report`, `height`, `lang` attributes | both | the same options as attributes |
| `pw-ready` | both | `detail`: the `ViewerHandle` / `DesignerHandle` |
| `pw-error` | both | `detail`: the error when the viewer's code did not load |
| `pw-save` | designer | `detail`: the definition (only when `options` has no `onSave`) |

Exports: `defineReportLeafElements()`, and the types `ReportLeafViewerElement`, `ReportLeafDesignerElement`, `ReportLeafReadyEvent`, `ViewerHandle`, `DesignerHandle`.

## Support

Angular 14 or later (peer `@angular/core >= 14`). Browsers and limits are the viewer's: see [`@reportleaf/viewer`](https://github.com/MrArun005/reportwright/tree/main/packages/viewer#browser-support-and-limits).

No server needed: pass `definition`, `data` (JSON by data source name) and `fontsUrl` (a copy of `@reportleaf/fonts/public/fonts`). `server` (the [self-hosted ReportLeaf server](https://github.com/MrArun005/reportwright#docker)) is optional: see [what works standalone](https://github.com/MrArun005/reportwright/tree/main/packages/viewer#what-works-standalone-what-needs-the-server).

## Related packages

[`@reportleaf/viewer`](https://github.com/MrArun005/reportwright/tree/main/packages/viewer) (what this wraps), [`@reportleaf/engine`](https://github.com/MrArun005/reportwright/tree/main/packages/engine), [`@reportleaf/fonts`](https://github.com/MrArun005/reportwright/tree/main/packages/fonts), and the [`react`](https://github.com/MrArun005/reportwright/tree/main/packages/react), [`vue`](https://github.com/MrArun005/reportwright/tree/main/packages/vue) and [`svelte`](https://github.com/MrArun005/reportwright/tree/main/packages/svelte) wrappers.

MIT.
