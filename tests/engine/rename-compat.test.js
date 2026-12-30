// ReportWright became ReportLeaf in 1.1.0. What people already have must keep working: saved reports, the sign-in
// proxy's header, webhook receivers, the fonts folder setting.
import { it, expect, afterEach } from 'vitest';
import { upgrade, CURRENT } from '../../src/engine/schema/upgrade.js';
import { validate } from '../../src/engine/schema/validate.js';
import { render } from '../../src/engine/index.js';
import { proxySecretOk } from '../../src/server/session.js';
import { rwHeaders } from '../../src/server/headers.js';
import { cacheDir } from '../../packages/fonts-cjk/src/index.mjs';
import { fontStore } from '../helpers.js';

const report = ($schema) => ({ $schema, name: 'Old', page: { size: 'A4', margins: [36, 36, 36, 36] },
  sections: { body: { items: [{ type: 'textbox', name: 'T', x: 0, y: 0, w: 200, h: 14, value: 'hello' }] } } });
const env = { ...process.env };
afterEach(() => { process.env = { ...env }; });

it.each(['reportwright/report@1', 'pagewright/report@1'])('a report saved as %s opens, validates and renders', async (old) => {
  expect(CURRENT).toBe('reportleaf/report@1');
  expect(upgrade(report(old)).$schema).toBe(CURRENT);
  const v = validate(report(old));
  expect([v.errors, v.warnings]).toEqual([[], []]);
  expect((await render(report(old), { fontStore })).pages.length).toBe(1);
});
it('a report from a newer version is refused under the old name too', () => {
  expect(() => upgrade(report('reportwright/report@2'))).toThrow(/newer ReportLeaf/);
});
it('the proxy secret is read from both headers, and a wrong one is refused in both', () => {
  Object.assign(process.env, { PW_AUTH: 'proxy', PW_PROXY_SECRET: 's'.repeat(24) });
  const ok = (h) => proxySecretOk(new Request('http://x.local/', { headers: h }));
  for (const n of ['x-reportleaf-proxy-secret', 'x-reportwright-proxy-secret']) {
    expect(ok({ [n]: 's'.repeat(24) }), n).toBe(true);
    expect(ok({ [n]: 'wrong' }), n).toBe(false);
  }
  expect(ok({})).toBe(false);
});
it('answer headers carry both names; the old fonts folder setting still counts', () => {
  expect(rwHeaders({ pages: '3' })).toEqual({ 'x-reportleaf-pages': '3', 'x-reportwright-pages': '3' });
  expect(cacheDir({ REPORTWRIGHT_FONTS_DIR: '/f' }, 'linux', '/h')).toBe('/f');
  expect(cacheDir({ REPORTLEAF_FONTS_DIR: '/new', REPORTWRIGHT_FONTS_DIR: '/f' }, 'linux', '/h')).toBe('/new');
});
