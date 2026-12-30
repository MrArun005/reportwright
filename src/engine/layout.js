// @ts-check
import { ITEMS, withPartProps } from './items/index.js';
import { shiftItems } from './items/paint.js';

const EPS = 0.01;
const FIGURES = new Set(['image', 'chart', 'map', 'barcode', 'shape', 'line', 'sparkline', 'databar', 'bullet', 'iconset', 'rangebar']);

const HOLDS = new WeakMap();
/** Is there a subreport in this item (its items, cells, groups…)? Remembered per item object. @param {any} it */
function holdsSubreport(it) {
  let h = HOLDS.get(it);
  if (h === undefined) {
    /** @param {any} n @param {number} d @returns {boolean} */
    const find = (n, d) => !!n && typeof n === 'object' && d < 64 && (n.type === 'subreport' || Object.values(n).some(v => v && typeof v === 'object' && find(v, d + 1)));
    h = find(it, 0);
    HOLDS.set(it, h);
  }
  return h;
}

/**
 * Lay out a set of free-positioned items (a band body, a container, one list row).
 * Applies the RDL push rule: when an item grows by Δ, every item below it that
 * overlaps it horizontally moves down by Δ.
 *
 * @param {any[]} items
 * @param {any} lc  layout context
 * @param {{ dx?: number, layered?: boolean }} [opt]  x offset of the parent; layered: items that lie over each other are
 *   one block, drawn in the order of the list
 * @returns {{ units: any[], tables: any[], height: number }}
 *   units and tables in coordinates relative to the top of this set
 */
export function layoutItems(items, lc, { dx = 0, layered = false } = {}) {
  // items on a layer that is hidden, or not for this render's target (screen, print, export), take no part
  const shown = lc.layerOff ? (items || []).filter(it => !lc.layerOff(it)) : items || [];
  const sorted = [...shown].sort((a, b) => a.y - b.y || a.x - b.x);
  const laid = sorted.map((it0) => {
    const it = dx ? { ...it0, x: it0.x + dx } : it0;
    const spec = ITEMS[it.type];
    if (!spec) { lc.warn(`Unknown item type "${it.type}"`); return { it, res: { height: 0, units: [] } }; }
    // the pass that only collects subreport requests skips what holds none (a 5,000-row table was laid out for nothing)
    if (lc.subreports?.mode === 'collect' && !holdsSubreport(it0)) return { it, res: { height: it.h, units: [] } };
    // a copy of a report part: its expressions read PartProperties
    return { it, res: spec.layout(it, it.partProps && typeof it.partProps === 'object' ? withPartProps(lc, it.partProps) : lc) };
  });

  const shift = new Array(laid.length).fill(0);
  let units = [];
  const tables = [];
  let height = 0;
  laid.forEach((L, i) => {
    const it = L.it;
    let s = 0;
    for (let j = 0; j < i; j++) {
      const J = laid[j].it;
      const jw = J.type === 'matrix' ? Math.max(J.w, laid[j].res.width || 0) : J.w; // a matrix grows to the right with its data
      const overlapX = J.x < it.x + Math.max(it.w, 1) - EPS && it.x < J.x + Math.max(jw, 1) - EPS;
      if (overlapX && J.y + J.h <= it.y + EPS) {
        let delta = J.type === 'line' ? 0 : laid[j].res.height - J.h; // a line's thickness is not growth
        if (delta < 0 && !(J.canShrink || laid[j].res.units.length === 0)) delta = 0;
        s = Math.max(s, shift[j] + delta);
      }
    }
    shift[i] = s;
    const top = it.y + s;
    const x0 = it.x, x1 = it.x + (L.res.width ?? it.w);
    const own = L.res.table ? { id: lc.nextId(), ...L.res.table } : null;
    const us = L.res.units;
    // tag ids come from the render's counter: they tell two figures apart in a page model that went through JSON
    const alt = it.alt || L.res.alt; // an author's alt text, else the item's own description (a chart's, a barcode's)
    const tag = alt || it.headingLevel || FIGURES.has(it.type) ? { k: it.type, id: lc.nextId(), alt: alt ? String(alt).slice(0, 2000) : undefined, h: Number(it.headingLevel) || undefined } : null; // exports (Word, PowerPoint, tagged PDF): what drew these items
    // units are fresh from the item's layout and used once: placed in this set's coordinates in place, not copied
    for (let k = 0; k < us.length; k++) {
      const u = us[k];
      u.x0 = u.x0 ?? x0; u.x1 = u.x1 ?? x1;
      u.top = top + u.top;
      u.tableId = own ? own.id : u.tableId;
      u.breakBefore = u.breakBefore || (k === 0 && !!it.pageBreakBefore);
      u.breakAfter = u.breakAfter || (k === us.length - 1 && !!it.pageBreakAfter);
      if (tag) for (const d of u.items) d.tag ??= tag;
      units.push(u);
    }
    if (own) tables.push({ ...own, top, bottom: top + L.res.height, x0, x1 });
    for (const t of L.res.tables || []) tables.push({ ...t, top: t.top + top, bottom: t.bottom + top });
    height = Math.max(height, top + (us.length ? L.res.height : 0), L.res.units.length ? 0 : 0);
  });
  // keep the designed extent of the set (its lowest item) unless items collapsed
  for (let i = 0; i < laid.length; i++) {
    const L = laid[i];
    if (L.res.units.length) height = Math.max(height, L.it.y + shift[i] + L.res.height);
  }
  if (layered && units.length > 1) {
    // items that lie over each other: one unit, drawn in the order of the list (the last on top), not from the top down
    const z = new Map(laid.map((L, i) => [L, shown.indexOf(sorted[i])]));
    const all = [...laid].sort((a, b) => (z.get(a) || 0) - (z.get(b) || 0)).flatMap(L => L.res.units);
    units = [{ top: 0, height, items: all.flatMap(u => shiftItems(u.items, 0, u.top)), x0: units.reduce((m, u) => Math.min(m, u.x0), Infinity), x1: units.reduce((m, u) => Math.max(m, u.x1), 0) }];
  }
  units.sort((a, b) => a.top - b.top);
  return { units, tables, height };
}

/**
 * Which items a render leaves out because of their layer: `layers: [{ name, target, visible }]`. Targets follow
 * ActiveReports' TargetDevice: all, screen, print (paper), export, design (none: the designer only).
 * @returns {((it: any) => boolean) | null}
 */
export function layerFilter(layers, target) {
  const off = new Set();
  for (const l of Array.isArray(layers) ? layers : []) {
    if (!l || typeof l.name !== 'string') continue;
    const t = l.target || 'all';
    if (l.visible === false || t === 'design' || (t !== 'all' && t !== target)) off.add(l.name);
  }
  return off.size ? (it) => it.layer != null && off.has(it.layer) : null;
}
