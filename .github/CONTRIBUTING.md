# Contributing

Issues and pull requests are welcome at https://github.com/MrArun005/reportwright.

```bash
npm ci
npm test -- --maxWorkers=4        # unit and engine tests
node bin/pw.mjs test reports         # report snapshot tests
npm run lint:engine && npm run typecheck
npm run build:packages               # builds packages/* (then: npm pack ./packages/engine)
```

Write the test first. One change per commit, with a plain message.

## Formatting

New and changed code is formatted with Prettier (`prettier` in `package.json`: 120 columns, single quotes, semicolons).
The existing source predates this config and is **not** reformatted in bulk, so `git blame` keeps its history.

- `npm run format:check` checks only the files changed against `main` (set `FORMAT_BASE` for another base) and the
  untracked ones. It runs Prettier 3.6.2 through `npx`, so nothing extra is installed. Markdown is not checked.
- A new file is formatted from the start. When you change an older file that the check flags, format it in its own
  commit first (`npx prettier@3.6.2 --write <file>`, message "Format <file> with Prettier"), then make your change,
  so the reformat and the real change are separate in history.

## Versioning (semver)

All `@reportwright/*` packages share one version and are released together.

- **Before 1.0**: a **minor** release (0.7 → 0.8) may change the public API; a **patch** release (0.8.0 → 0.8.1)
  only fixes bugs and adds nothing that breaks. Anything removed is first deprecated for one minor release, with a
  console warning that names the replacement (for example the positional `exportPdf(model, fontStore, opt)` form,
  deprecated in 0.8 and removed in 0.9).
- **From 1.0** (now): the usual rules. Breaking changes only in a major release, after at least one minor release of
  deprecation; security fixes may change behaviour in a patch. What is covered: [docs/PUBLIC-API.md](../docs/PUBLIC-API.md).
- **The public API** is what `index.d.ts` / `report.d.ts` of each package declare, and the report JSON schema
  (`@reportwright/engine/schema.json`). A report that validates in a release keeps rendering the same in every later
  release of the same major version (older definitions are upgraded on load, `src/engine/schema/upgrade.js`).
- Every release has a docs/CHANGELOG.md entry.

## Test it

```bash
npm test                                   # unit, golden and security tests (Vitest); needs Node 22+ (PW_TEST_PG=postgres://… adds Postgres tests and PW_TEST_MSSQL=mssql://… SQL Server tests: SQL sources and storage)
./scripts/restart.sh                       # build and start on :3000 with test keys (PORT=3100 ./scripts/restart.sh for another port)
npm run test:e2e                           # all the browser suites against it (BASE=http://localhost:3100 for another port)
node tests/e2e/build-from-scratch.mjs      # Phase 1 exit test: build a report in the designer
node tests/e2e/smoke.mjs                   # viewer smoke test
node tests/e2e/expr-editor.mjs             # CodeMirror expression editor
node tests/e2e/phase2.mjs                  # groups, drill-down, sort, map, search, cascading params, exports
node tests/e2e/phase3.mjs                  # charts, matrix, barcodes, subreports in the designer and viewer
node tests/e2e/phase4.mjs                  # smart guides, shortcuts, themes, history, columns, TOC, embed
node tests/e2e/api.mjs                     # render API, auth, batches, webhooks, schedules
node tests/e2e/users.mjs                   # accounts and roles: start the server as its header says (PW_AUTH=users …)
node scripts/check-pdf-matches-model.mjs   # every page-model line is in the PDF at the same place
node scripts/check-engine-boundary.mjs     # src/engine has no React, Next or DOM
npm run perf                               # 50,000 rows → 1,112 pages
```

The e2e suites need a server that lets them in. `scripts/restart.sh` is the one documented way: a production build with `PW_AUTH=proxy`, behind `scripts/e2e-proxy.mjs` (a stand-in for the signing-in reverse proxy that adds `PW_PROXY_SECRET`), with `PW_BASE_URL`, `PW_API_KEYS=test-key`, `PW_WEBHOOK_SECRET=testsecret`, `PW_INTERNAL_HOSTS=localhost,127.0.0.1` and `PW_EMBED_ORIGINS=http://localhost:4000` (set at build time too). `npm run dev` with the same `PW_API_KEYS`, `PW_WEBHOOK_SECRET`, `PW_INTERNAL_HOSTS` and `PW_EMBED_ORIGINS` also works (no sign-in in development; the suites use `localhost`).

## Layout

```
src/engine/      pure JS engine: expressions, data, text, items, paginator   (no React, no DOM)
src/exporters/   page model → PDF (@reportwright/pdf + HarfBuzz subsetting), SVG, Excel, HTML, CSV
src/viewer/      React viewer + Web Worker client
src/designer/    React designer (Zustand + immer)
src/embed/       entry for the embeddable viewer bundle
src/server/      report storage, versions, renderer, auth, batch jobs, cron, schedules
src/worker/      engine Web Worker
src/app/         Next.js pages and API routes
public/fonts/    bundled OFL fonts (Inter, JetBrains Mono)
reports/         report definitions (+ .history versions)
data/            run-time state: jobs, schedules, folder outputs (not in git)
tests/           unit, golden and end-to-end tests; bench/ (benchmarks), qa/ (load, stress, rivals), config/ (Playwright, Stryker)
```
