# Examples

Tiny apps that use the published packages (1.1.0) with no ReportLeaf server. Each shows `report.pw.json` with `data.json`.

| Folder | Run |
|---|---|
| `node` | `npm i && npm start` → orders.pdf, orders.xlsx |
| `react` | `npm i && npm run dev` (Vite): the viewer and the designer; Save keeps the report in this browser |
| `vue` | `npm i && npm run dev` (Vite) |
| `svelte` | `npm i && npm run dev` (Vite) |
| `angular` | `npm i && npm run dev` (Vite, Angular in JIT mode: no Angular CLI needed) |

The browser examples copy `@reportleaf/fonts/public` to `public/pw` before they start or build (`copy-fonts.mjs`, on every system), and pass
`fontsUrl: '/pw/fonts/'`.
