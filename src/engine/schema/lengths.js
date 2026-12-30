// @ts-check
// Sizes in a definition are numbers of points. People also write "2cm", "1in" or "40": read here as the points they
// are, before anything measures with them (a page header "2cm" high made the body vanish without a word).
import { UNITS } from '../units.js';

const KEYS = new Set(['x', 'y', 'w', 'h', 'width', 'height', 'minHeight', 'fontSize', 'margins', 'x1', 'y1', 'x2', 'y2']);
const LENGTH = /^\s*(-?\d+(?:\.\d+)?|-?\.\d+)\s*(pt|px|in|cm|mm)?\s*$/i;
/** Never walked: rows, and expressions about data. */
const SKIP = new Set(['data', 'dataSources', 'dataSets', 'parameters', 'functions', 'images', 'params', 'value', 'action']);
/** "2cm" → 56.7; anything else as it is. @param {any} v */
export function points(v) {
  const m = typeof v === 'string' ? LENGTH.exec(v) : null;
  return m ? Math.round(Number(m[1]) * UNITS[/** @type {keyof UNITS} */ ((m[2] || 'pt').toLowerCase())] * 1000) / 1000 : v;
}
/**
 * The definition with every size in points: def itself when all are numbers already, else a copy of the parts that change.
 * @template T @param {T} def @returns {T}
 */
export function inPoints(def) {
  const walk = (/** @type {any} */ n, /** @type {number} */ depth) => {
    if (!n || typeof n !== 'object' || depth > 300) return n;
    let out = n;
    const set = (/** @type {any} */ k, /** @type {any} */ v) => { if (v !== n[k]) { if (out === n) out = Array.isArray(n) ? n.slice() : { ...n }; out[k] = v; } };
    if (Array.isArray(n)) { for (let i = 0; i < n.length; i++) if (n[i] && typeof n[i] === 'object') set(i, walk(n[i], depth + 1)); return out; }
    for (const k of Object.keys(n)) {
      const v = n[k];
      if (k === 'margins') { if (v && typeof v === 'object') { const m = Array.isArray(v) ? v : [v.top, v.right, v.bottom, v.left]; if (!Array.isArray(v) || m.some(x => typeof x === 'string')) set(k, m.map(x => points(x ?? 0))); } else set(k, points(v)); }
      else if (KEYS.has(k) && typeof v === 'string') set(k, points(v));
      else if (KEYS.has(k) && (v === Infinity || v === -Infinity)) set(k, v > 0 ? 1e6 : -1e6); // 1e309 in a file: a PDF has no word for it
      else if (v && typeof v === 'object' && !SKIP.has(k)) set(k, walk(v, depth + 1));
    }
    return out;
  };
  return walk(def, 0);
}
/** Sizes that are still no number after inPoints: errors (a render with them loses content). @param {any} def @returns {string[]} */
export function lengthErrors(def) {
  /** @type {string[]} */
  const out = [];
  const bad = (/** @type {string} */ at, /** @type {any} */ v) => { if (v != null && v !== '' && (typeof v !== 'number' || !Number.isFinite(v)) && !(typeof v === 'string' && v.startsWith('='))) out.push(`${at} must be a number of points (or a size such as "2cm" or "1in"), not ${JSON.stringify(v)?.slice(0, 40)}`); };
  const s = def.sections || {};
  for (const [k, v] of [['width', def.page?.width], ['height', def.page?.height]]) bad(`page.${k}`, v);
  for (const m of Array.isArray(def.page?.margins) ? def.page.margins : []) bad('page.margins', m);
  const bodies = Array.isArray(s.body) ? s.body : [s.body];
  for (const [at, b] of [['pageHeader', s.pageHeader], ['pageFooter', s.pageFooter], ...bodies.flatMap((/** @type {any} */ x) => [['pageHeader', x?.pageHeader], ['pageFooter', x?.pageFooter]])]) if (b) bad(`${at}.height`, b.height);
  const items = (/** @type {any} */ list, /** @type {number} */ depth) => {
    for (const it of Array.isArray(list) ? list : []) {
      if (!it || typeof it !== 'object' || depth > 64) continue;
      const who = it.name || it.type;
      if (it.type === 'table') {
        (Array.isArray(it.columns) ? it.columns : []).forEach((/** @type {any} */ c, /** @type {number} */ i) => bad(`${who}: the width of column ${i + 1}`, c?.width));
        for (const k of ['header', 'detail', 'footer']) (Array.isArray(it[k]) ? it[k] : []).forEach((/** @type {any} */ r) => bad(`${who}: the height of a ${k} row`, r?.height));
      }
      items(it.items, depth + 1);
    }
  };
  for (const b of [s.pageHeader, s.pageFooter, ...bodies]) items(b?.items, 0);
  return [...new Set(out)];
}
