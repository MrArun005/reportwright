// The React, Vue, Svelte and Angular wrappers around the designer: the definition the app gives back from onSave is the
// one on screen (no remount: undo and what was typed since stay), other content mounts again, other data goes in with
// setData. React: the unmount waits for React's own work. The sources run here with stand-ins for the frameworks.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const tick = () => new Promise(r => setTimeout(r, 0));
/** The mounts made by the wrapper under test. */
let mounts;
const mount = (el, opts) => {
  const m = { opts, live: true, data: opts.data, handle: { unmount: () => { m.live = false; }, setData: (d) => { m.data = d; } } };
  mounts.push(m);
  return m.handle;
};
/** A wrapper's module, with the framework import replaced by `g.fw` and the viewer package by the mount above. */
async function wrapper(name, fw, exportName) {
  const g = globalThis.__wrap = { fw, mod: { mountViewer: mount, mountDesigner: mount } };
  const src = fs.readFileSync(path.join(root, 'packages', name, 'src/index.js'), 'utf8')
    .replace(/^import \{([^}]*)\} from '[^']+';/m, 'const {$1} = globalThis.__wrap.fw;')
    .replace(/import\('@reportleaf\/viewer[^']*'\)/g, 'Promise.resolve(globalThis.__wrap.mod)');
  const m = await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(`${src}\n// ${name} ${Math.random()}`).toString('base64')}`);
  expect(g.fw).toBe(fw);
  return exportName ? m[exportName] : m;
}
const element = () => ({ setAttribute() {}, removeAttribute() {}, shadowRoot: null });

/** Each driver: render(props) as the app would, and unmount(). */
const drivers = {
  async react() {
    const cells = []; let i = 0, queue = [];
    const same = (a, b) => a && b && a.length === b.length && a.every((x, k) => Object.is(x, b[k]));
    const fw = {
      createElement: (type, props) => { if (props.ref) props.ref.current ||= element(); return { type, props }; },
      forwardRef: (f) => (p) => f(p, null),
      useRef: (v) => (cells[i++] ||= { current: v }),
      useEffect: (fn, deps) => { const c = (cells[i++] ||= {}); if (!same(c.deps, deps)) { queue.push(() => { c.stop?.(); c.stop = fn(); }); c.deps = deps; } },
    };
    const C = await wrapper('react', fw, 'ReportLeafDesigner');
    return {
      render: (p) => { i = 0; queue = []; C(p); queue.forEach(f => f()); },
      unmount: () => cells.forEach(c => c.stop?.()),
    };
  },
  async svelte() {
    const action = await wrapper('svelte', {}, 'reportLeafDesigner');
    let a = null;
    return { render: (p) => { if (a) a.update(p); else a = action(element(), p); }, unmount: () => a.destroy() };
  },
  async vue() {
    let start, stop; const watches = [];
    const fw = {
      defineComponent: (c) => c, h: () => null, ref: () => ({ value: element() }),
      onMounted: (f) => { start = f; }, onBeforeUnmount: (f) => { stop = f; },
      watch: (get, f) => watches.push({ get, f, last: get() }),
    };
    const C = await wrapper('vue', fw, 'ReportLeafDesigner');
    const props = { options: {} };
    return {
      render: (p) => {
        props.options = p;
        if (!start) { C.setup(props, { emit() {} }); start(); return; }
        for (const w of watches) { const v = w.get(); if (v !== w.last) { w.last = v; w.f(v); } }
      },
      unmount: () => stop(),
    };
  },
  async angular() {
    vi.stubGlobal('HTMLElement', class { isConnected = true; hasAttribute() { return false; } setAttribute() {} removeAttribute() {} dispatchEvent() {} });
    const found = {};
    vi.stubGlobal('customElements', { get: () => undefined, define: (n, c) => { found[n] = c; } });
    (await wrapper('angular', {})).defineReportLeafElements();
    const el = new found['reportleaf-designer']();
    return { render: (p) => { el.options = p; }, unmount: () => el.disconnectedCallback() };
  },
};
const A = { name: 'A' }, B = { name: 'B' }, C = { name: 'C' };

describe.each(Object.keys(drivers))('%s designer', (name) => {
  let d, onSave;
  beforeEach(async () => {
    mounts = []; onSave = vi.fn();
    d = await drivers[name]();
    d.render({ definition: A, onSave });
    await tick();
    expect(mounts).toHaveLength(1);
  });
  it('keeps the designer when the app gives back what it saved, at once or later', async () => {
    mounts[0].opts.onSave(B);
    expect(onSave.mock.calls[0][0]).toBe(B);
    d.render({ definition: { ...B }, onSave });
    await tick();
    expect(mounts).toHaveLength(1);
    mounts[0].opts.onSave(C);
    await tick();
    d.render({ definition: C, onSave });
    await tick();
    expect(mounts).toHaveLength(1);
    expect(mounts[0].live).toBe(true);
  });
  it('mounts again for other content: a revert, and what an earlier designer saved', async () => {
    mounts[0].opts.onSave(B); mounts[0].opts.onSave(B);
    d.render({ definition: B, onSave });
    d.render({ definition: A, onSave });
    await tick(); await tick();
    expect(mounts).toHaveLength(2);
    expect(mounts[0].live).toBe(false);
    d.render({ definition: B, onSave });
    await tick(); await tick();
    expect(mounts).toHaveLength(3);
    expect(mounts.at(-1).opts.definition).toEqual(B);
  });
  it('other data goes into the designer on screen', async () => {
    const rows = { orders: [{ q: 1 }] };
    d.render({ definition: A, data: rows, onSave });
    await tick();
    expect(mounts).toHaveLength(1);
    expect(mounts[0].data).toEqual(rows);
  });
  it('unmounts', async () => {
    d.unmount();
    await tick();
    expect(mounts[0].live).toBe(false);
  });
});

it('react: the unmount waits until React is done', async () => {
  mounts = [];
  const d = await drivers.react();
  d.render({ definition: A });
  await tick();
  d.unmount();
  expect(mounts[0].live).toBe(true); // still in React's commit
  await Promise.resolve();
  expect(mounts[0].live).toBe(false);
});
