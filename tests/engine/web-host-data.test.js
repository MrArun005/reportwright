// What the host page gives the npm viewer and designer: rows by data source name, a definition that is none, a missing
// font, its own site's API, and its styles.
import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { withData, designData, isReport } from '../../src/viewer/hostData.js';
import { dataNameProblem } from '../../src/viewer/dataNames.js';
import { definitionError } from '../../src/embed/noReport.js';
import { fontError } from '../../src/viewer/fontHelp.js';
import { reportFetch, setFetchPolicy } from '../../src/viewer/dataFetch.js';
import { common } from '../../scripts/embed-options.mjs';
import { newDesignerStore, activateStore } from '../../src/designer/store.js';
import { loadSample } from '../../src/designer/DataPanel.jsx';

const def = () => ({ $schema: 'reportleaf/report@1', name: 'R', page: { size: 'A4' }, dataSources: [{ name: 'orders', type: 'json', data: { rows: [] } }],
  dataSets: [{ name: 'Orders', source: 'orders', path: '$.rows' }], sections: { body: { height: 100, items: [] } } });
const root = path.resolve(import.meta.dirname, '../..');

describe('data by data source name', () => {
  it('the designer reads it for fields and preview; its definition never holds it', async () => {
    vi.stubGlobal('window', { location: { origin: 'https://app.example.com' } });
    vi.stubGlobal('location', { origin: 'https://app.example.com' });
    const st = newDesignerStore(); activateStore(st);
    st.getState().init('r', def());
    st.setState({ embed: { data: { orders: { rows: [{ qty: 1 }, { qty: 2 }] } } } });
    await loadSample(st);
    expect(st.getState().sample.error).toBeUndefined();
    expect(st.getState().sample.dataSets.Orders).toHaveLength(2);
    expect(st.getState().def.dataSources).toEqual(def().dataSources);
    vi.unstubAllGlobals();
  });
  it('data that fits no source: an error in the viewer, left out in the designer (sources come and go)', () => {
    const d = { ...def(), dataSources: [] };
    expect(() => withData(d, { a: [] })).toThrow(/keyed by data source name/);
    expect(designData(d, { a: [] })).toBe(d);
  });
  it('a name no source has is said, with the known ones', () => {
    expect(dataNameProblem(def(), { order: { rows: [] } })).toMatch(/"order", which is no data source.*its data sources: orders/);
    expect(dataNameProblem(def(), { orders: {}, extra: {} })).toMatch(/"extra"/);
    expect(dataNameProblem(def(), { orders: {} })).toBeNull();
    expect(dataNameProblem(def(), { rows: [{ qty: 1 }] })).toBeNull(); // one source: the JSON itself
    expect(dataNameProblem(def(), undefined)).toBeNull();
  });
});

describe('a definition that is no report', () => {
  it('is told from a report, with a reason', () => {
    for (const bad of ['x', 5, [], { hello: 1 }, { sections: 'x' }, { sections: {} }]) {
      expect(isReport(bad), JSON.stringify(bad)).toBe(false);
      expect(definitionError(bad)).toMatch(/not an object|must be an object|sections\.body/);
    }
    for (const ok of [def(), { sections: { content: [] } }, { master: 'm' }]) expect(isReport(ok)).toBe(true);
  });
});

describe('a missing font file', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  it.each([
    ['index.html with status 200', () => new Response('<!doctype html><html>', { headers: { 'content-type': 'text/html' } }), /returned a web page, not a font file/],
    ['a page with no content type', () => new Response(new TextEncoder().encode('<!doctype html>')), /returned a web page, not a font file/],
    ['404', () => new Response('no', { status: 404 }), /HTTP 404/],
  ])('%s: the message has the address and what went wrong', async (_n, answer, why) => {
    vi.stubGlobal('fetch', async () => answer());
    const { loadFontStore } = await import('../../src/viewer/engineClient.js');
    const e = await (await loadFontStore()).load(['Inter-Regular']).then(() => null, (x) => x);
    expect(e?.message).toMatch(why);
    expect(e.message).toMatch(/Inter-Regular\.ttf/);
  });
  it('the npm viewer also says how to copy the fonts', () => {
    expect(fontError('Inter-Regular', '/pw/fonts/Inter-Regular.ttf', undefined, true).message).toMatch(/Copy the folder node_modules\/@reportleaf\/fonts\/public/);
    expect(fontError('Inter-Regular', '/fonts/Inter-Regular.ttf', 404, false).message).not.toMatch(/Copy/);
  });
});

describe("the developer's own site as a REST source (no ReportLeaf server)", () => {
  const site = 'https://app.example.com';
  const run = async (policy, url, init) => {
    const calls = [];
    setFetchPolicy(policy);
    const r = await reportFetch(site, async (u, i) => { calls.push([u, i]); return new Response('{}'); })(url, init).then(() => null, e => e);
    return { calls, error: r };
  };
  afterEach(() => setFetchPolicy({}));
  it('standalone: GET any path, without cookies, no redirect', async () => {
    for (const url of ['/api/orders', `${site}/api/orders`]) {
      const { calls, error } = await run({ standalone: true }, url, { credentials: 'include' });
      expect(error).toBeNull();
      expect(calls[0][0]).toBe(`${site}/api/orders`);
      expect(calls[0][1]).toMatchObject({ credentials: 'omit', redirect: 'error' });
    }
  });
  it('standalone: writing is refused unless the developer sets unsafeFetch', async () => {
    const no = await run({ standalone: true }, '/api/orders', { method: 'POST' });
    expect(no.error.message).toMatch(/pass the rows as data/);
    expect(no.calls).toHaveLength(0);
    expect((await run({ standalone: true, unsafeFetch: true }, '/api/orders', { method: 'POST' })).calls).toHaveLength(1);
  });
  it('standalone does not open private hosts', async () => {
    const { calls, error } = await run({ standalone: true }, 'http://192.168.1.1/rows');
    expect(error.status).toBe(403);
    expect(calls).toHaveLength(0);
  });
  it('with a ReportLeaf server (the hosted app and embeds) its own routes stay closed to definitions', async () => {
    for (const p of [{}, { standalone: false }]) for (const url of ['/api/orders', '/api/users', '/%61pi/users', '//api/users']) {
      const { calls } = await run(p, url.startsWith('//') ? site + url : url);
      expect(calls, url).toHaveLength(0);
    }
  });
  it('only mountViewer and mountDesigner turn it on, by whether there is a server', () => {
    const on = fs.readdirSync(path.join(root, 'src'), { recursive: true }).map(String).filter(f => /\.jsx?$/.test(f) && /setFetchPolicy\([^)]*standalone:/.test(fs.readFileSync(path.join(root, 'src', f), 'utf8')));
    expect(on.map(f => f.replace(/\\/g, '/')).filter(f => f !== 'viewer/dataFetch.js').sort()).toEqual(['embed/designer.js', 'embed/index.js']);
    for (const f of ['embed/designer.js', 'embed/index.js']) expect(fs.readFileSync(path.join(root, 'src', f), 'utf8')).toContain('standalone: !server');
  });
});

it("the host page's inherited styles stop at the component", () => {
  const css = JSON.stringify(common);
  expect(css).toContain(':where(.pw-embed){all:initial');
});

describe('the web starters', () => {
  it.each(['react', 'vue', 'svelte', 'angular'])('%s: scripts run on Windows, and the font copy works', async (n) => {
    const dir = path.join(root, 'examples', n);
    const { scripts } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    for (const s of Object.values(scripts)) expect(s).not.toMatch(/\brm |\bcp |\bmkdir |&&|export |^\w+=/);
    expect(scripts.predev).toBe('node copy-fonts.mjs');
    expect(scripts.prebuild).toBe('node copy-fonts.mjs');
    const { execFileSync } = await import('node:child_process');
    const os = await import('node:os');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-starter-'));
    try {
      fs.mkdirSync(path.join(tmp, 'node_modules/@reportleaf/fonts/public/fonts'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'node_modules/@reportleaf/fonts/public/fonts/a.ttf'), 'x');
      fs.mkdirSync(path.join(tmp, 'public/pw'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'public/pw/old.txt'), 'old');
      fs.copyFileSync(path.join(dir, 'copy-fonts.mjs'), path.join(tmp, 'copy-fonts.mjs'));
      execFileSync(process.execPath, ['copy-fonts.mjs'], { cwd: tmp });
      expect(fs.existsSync(path.join(tmp, 'public/pw/fonts/a.ttf'))).toBe(true);
      expect(fs.existsSync(path.join(tmp, 'public/pw/old.txt'))).toBe(false);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });
});
