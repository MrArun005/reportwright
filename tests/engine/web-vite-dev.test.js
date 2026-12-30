// The viewer in a Vite dev server with no Vite config. Vite's optimizer rewrites a dependency into .vite/deps, which broke
// two things: an import of sharp (Node only) that a folded constant made resolvable (Vite 8: the page was dead), and the
// render worker's file, which stays behind (Vite 7: a 404, everything on the main thread).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { build } from 'esbuild';
import { createServer } from 'vite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { root, common, readable, ENTRIES } from '../../scripts/embed-options.mjs';

const DEPS = ['@pdf-lib/fontkit', 'bwip-js', 'bidi-js', '@reportwright/pdf'];
let tmp, files;
beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rl-vite-dev-')));
  const pkg = path.join(tmp, 'node_modules/@reportleaf/viewer'), dist = path.join(pkg, 'dist');
  const o = { ...common, format: 'esm', ...readable, sourcemap: false, external: DEPS };
  const r = await build({ ...o, entryPoints: ENTRIES, splitting: true, outdir: dist, entryNames: '[name]', chunkNames: 'chunk-[hash]' , metafile: true });
  files = Object.keys(r.metafile.outputs).map(f => path.resolve(f));
  fs.writeFileSync(path.join(dist, 'engine.worker.js'), '// the worker file');
  // the engine as its package has it
  const engine = path.join(tmp, 'node_modules/@reportleaf/engine');
  await build({ entryPoints: [path.join(root, 'packages/engine/entry.js')], bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', outfile: path.join(engine, 'index.js'), external: DEPS, logLevel: 'silent', mainFields: ['module', 'main'] });
  fs.writeFileSync(path.join(engine, 'package.json'), JSON.stringify({ name: '@reportleaf/engine', version: '1.0.0', type: 'module', exports: './index.js' }));
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: '@reportleaf/viewer', version: '1.0.0', type: 'module', exports: { '.': './dist/viewer.js', './designer': './dist/designer.js' } }));
  for (const d of DEPS) { fs.mkdirSync(path.dirname(path.join(tmp, 'node_modules', d)), { recursive: true }); fs.symlinkSync(fs.realpathSync(path.join(root, 'node_modules', d)), path.join(tmp, 'node_modules', d)); }
  fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
}, 120000);
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('the viewer in a dev server', () => {
  it('the browser build imports no sharp', () => {
    for (const f of files) expect(/import\(\s*(\/\*.*?\*\/\s*)*(["']sharp["']|name)\s*\)/s.test(fs.readFileSync(f, 'utf8')), path.basename(f)).toBe(false);
  });

  it('Vite serves every optimized chunk of the viewer, the designer and the engine, and the worker has a module that moves with them', async () => {
    const server = await createServer({ root: tmp, configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom',
      optimizeDeps: { noDiscovery: true, include: ['@reportleaf/viewer', '@reportleaf/viewer/designer', '@reportleaf/engine'] } });
    try {
      const deps = path.join(tmp, 'node_modules/.vite/deps');
      await expect.poll(() => fs.existsSync(path.join(deps, '_metadata.json')), { timeout: 60000 }).toBe(true);
      const bad = [];
      const js = fs.readdirSync(deps).filter(f => f.endsWith('.js'));
      expect(js.length).toBeGreaterThan(5);
      const hash = JSON.parse(fs.readFileSync(path.join(deps, '_metadata.json'), 'utf8')).browserHash;
      let starters = 0;
      for (const f of js) {
        try { const r = await server.transformRequest(`/node_modules/.vite/deps/${f}?v=${hash}`); if (/url = import\.meta\.url/.test(r?.code || '')) starters++; } catch (e) { bad.push(`${f}: ${e.message.split('\n')[0]}`); }
      }
      expect(bad).toEqual([]);
      expect(starters).toBe(1); // src/worker/dev.worker.js: engineClient.js starts the worker from its address
    } finally { await server.close(); }
  }, 120000);
});
