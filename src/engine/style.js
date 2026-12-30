// @ts-check
import { evalValue, isDynamic } from './expr/evaluate.js';
import { normBox } from './units.js';
import { namedColor } from './colors.js';

export const BASE_STYLE = {
  fontFamily: 'Inter',
  fontSize: 9,
  fontWeight: 'normal',
  fontStyle: 'normal',
  color: '#1f2328',
  backgroundColor: null,
  backgroundImage: null,  // URL or data URI (an expression is fine)
  backgroundFit: 'cover', // cover | contain | fill
  textAlign: 'auto',      // auto = numbers right, text left
  verticalAlign: 'top',
  padding: 2,
  lineHeight: 1.25,
  border: null,           // "1 solid #ccc" for all sides
  borderTop: null, borderRight: null, borderBottom: null, borderLeft: null,
  format: null,
  wrap: true,
  textDecoration: 'none', // underline | line-through | both
  textDecorationColor: null, // the line's colour; null = the text colour
  writingMode: 'lr-tb',   // tb-rl = vertical: columns right to left, CJK upright, other text turned 90°
  // shapes and lines
  fill: null,
  stroke: '#1f2328',
  strokeWidth: 1,
  strokeDash: 'solid',
  radius: 0,
};

/**
 * Merge style layers. Later layers win. Values that hold expressions
 * are evaluated in the given context (conditional formatting).
 * @param {(object|null|undefined)[]} layers @param {any} ctx
 */
export function resolveStyle(layers, ctx) {
  // Fast path: every layer is static → reuse one merged object per layer combination.
  let node = null, allStatic = true;
  for (const l of layers) {
    if (!l || typeof l !== 'object') continue; // a style that is not an object ("bold") is ignored; validate() says so
    if (hasDynamic(l)) { allStatic = false; break; }
  }
  if (allStatic) {
    let map = CACHE;
    for (const l of layers) {
      if (!l || typeof l !== 'object') continue; // a style that is not an object ("bold") is ignored; validate() says so
      let next = map.get(l);
      if (!next) { next = { map: new WeakMap(), value: null }; map.set(l, next); }
      node = next;
      map = next.map;
    }
    if (node?.value) return node.value;
  }
  const out = {};
  let key = allStatic ? null : ''; // expression layers: the evaluated values, while they are all plain
  for (const l of layers) {
    if (!l || typeof l !== 'object') continue; // a style that is not an object ("bold") is ignored; validate() says so
    for (const k in l) {
      const v = l[k];
      if (v === undefined) continue;
      if (!isDynamic(v)) { out[k] = v; continue; }
      let x = safe(v, ctx);
      if (COLOR_KEYS.has(k)) x = namedColor(x); // a name from the data: every export reads #rrggbb
      out[k] = x;
      if (key === null) continue;
      const t = typeof x;
      if (t === 'string') key += `${k}${JSON.stringify(x)},`;
      else if (x == null || t === 'boolean' || (t === 'number' && !Object.is(x, -0))) key += `${k}:${x},`;
      else key = null; // a date, an object: not kept
    }
  }
  if (allStatic) { if (node) node.value = Object.freeze(out); return out; }
  if (key === null) return out;
  // the same values: one frozen style shared by every row that gives them (a zebra row: two), so the styles built on
  // it take the static path above; a layer combination keeps at most DYN_KEEP of them (a colour per row is not kept)
  let map = CACHE;
  for (const l of layers) {
    if (!l || typeof l !== 'object') continue;
    let next = map.get(l);
    if (!next) { next = { map: new WeakMap(), value: null }; map.set(l, next); }
    node = next;
    map = next.map;
  }
  if (!node) return out;
  const kept = (node.dyn ||= new Map());
  const hit = kept.get(key);
  if (hit) return hit;
  if (kept.size >= DYN_KEEP) return out;
  kept.set(key, Object.freeze(out));
  return out;
}
const DYN_KEEP = 64;
const COLOR_KEYS = new Set(['color', 'backgroundColor', 'fill', 'stroke', 'textDecorationColor']);
const CACHE = new WeakMap();
const DYN = new WeakMap();
function hasDynamic(l) {
  let d = DYN.get(l);
  if (d === undefined) {
    d = false;
    for (const k in l) if (isDynamic(l[k])) { d = true; break; }
    DYN.set(l, d);
  }
  return d;
}
function safe(v, ctx) {
  try { return evalValue(v, ctx); } catch { return undefined; }
}

/** "1 solid #ccc" | "none" | {width, style, color} → {width, style, color} | null */
export function parseBorder(b) {
  if (!b || b === 'none') return null;
  if (typeof b === 'object') return b.width > 0 ? { width: b.width, style: b.style || 'solid', color: b.color || '#000' } : null;
  const parts = String(b).trim().split(/\s+/);
  let width = 1, style = 'solid', color = '#000000';
  for (const p of parts) {
    if (/^[\d.]+(pt)?$/.test(p)) width = parseFloat(p);
    else if (['solid', 'dashed', 'dotted', 'double'].includes(p)) style = p;
    else if (p !== 'none') color = p;
  }
  return width > 0 ? { width, style, color } : null;
}

/** Four borders after side overrides. */
export function borders(st) {
  const all = parseBorder(st.border);
  const side = (k) => (st[k] != null ? parseBorder(st[k]) : all);
  return { top: side('borderTop'), right: side('borderRight'), bottom: side('borderBottom'), left: side('borderLeft') };
}

/** [top, right, bottom, left]. A frozen (static, shared) style's is computed once: treat the array as read-only. */
export const padding = (st) => {
  if (!Object.isFrozen(st)) return normBox(st.padding ?? 0);
  let p = PADS.get(st);
  if (!p) { p = Object.freeze(normBox(st.padding ?? 0)); PADS.set(st, p); }
  return p;
};
const PADS = new WeakMap();

export const DASH = { solid: null, dashed: [4, 3], dotted: [1, 2] };

/** @type {Map<string, { color?: string, bg?: string, align?: string, italic?: boolean } | null>} */
const LOOKS = new Map();
/**
 * What a spreadsheet cell keeps of a style: its colours, alignment and italics, or null when it has nothing of its own.
 * The same object for the same style, so a million cells hold a few.
 * @param {any} st @param {any} base the report's base style: its text colour is no cell's own
 */
export function cellLook(st, base) {
  const color = st.color && st.color !== base?.color ? st.color : '', bg = st.backgroundColor || '', italic = st.fontStyle === 'italic';
  const align = ['left', 'center', 'right', 'justify'].includes(st.textAlign) ? st.textAlign : '';
  if (!color && !bg && !align && !italic) return null;
  const k = `${color}|${bg}|${align}|${italic}`;
  let o = LOOKS.get(k);
  if (o === undefined) { if (LOOKS.size > 5000) LOOKS.clear(); LOOKS.set(k, o = { ...(color && { color }), ...(bg && { bg }), ...(align && { align }), ...(italic && { italic }) }); }
  return o;
}
