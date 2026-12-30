// @ts-check
/**
 * JasperReports importer: a .jrxml design (JasperReports 3 to 6, and the 7.x format with <element kind="…">) becomes a
 * ReportLeaf report definition.
 *
 * Like rdl.js, a front end: the XML (read safely, see xml.js) is rewritten into the RDLX-JSON shape and rdlx.js does the
 * mapping, the expression translation, the notes and the stats. The bands map as Jasper prints them:
 *   title, then the detail and the groups as a banded list (group header and footer bands around the detail), then
 *   the summary: the body;  page header with the column header below it: the page header;  column footer above the
 *   page footer: the page footer.
 * Java and Groovy expressions become VB (java.js); variables are inlined as aggregates with their reset scope (a sum
 * that resets per group is Sum(…, "Group"); in the detail band it is the running value Jasper prints there).
 * Charts become ReportLeaf charts directly (their datasets have no RDLX shape); crosstabs become matrices. Tables and other
 * components are noted and left out; lists and barcodes are kept.
 *
 * Pure JavaScript, no Node APIs and no DOM. It never throws: whatever it cannot map becomes a warning.
 */
import { parseXml, XmlError } from './xml.js';
import { importRdlx, guarded, stoppedEarly, crosstabTablix, translateExpression, ImportBudgetError, OUTPUT_LIMITS, reportId, safeName, rewordItems } from './rdlx.js';
import { jasperMarkup, rtfMarkup } from './markup.js';
import { javaToVb, javaPattern, halfEvenDigits, kindOf, integral, Untranslatable } from './java.js';

const MAX_EXPR = 20_000;
const MAX_DEPTH = 32; // frames in frames
const MAIN = 'Main'; // the report's own data set
const DETAILS = 'Details'; // the banded list: the scope of report totals

/**
 * Convert a JasperReports design.
 * @param {string} input the .jrxml text
 * @param {{ name?: string, resolve?: (kind: 'template', ref: string) => string | null | undefined }} [opts]
 *   resolve: the text of a style template (.jrtx) a <template> names, when the caller has it (pw import <folder>)
 * @returns {{ definition: any, warnings: string[], stats: { items: number, mapped: number, approximated: number, dropped: number }, items: import('./rdlx.js').ImportedItem[], error?: string }}
 */
export function importJrxml(input, opts = {}) {
  const name = opts.name || 'Imported JasperReports report';
  let root;
  try {
    root = parseXml(stripJasperDoctype(String(input ?? '')));
  } catch (e) {
    const error = e instanceof XmlError ? `The file is not readable XML: ${e.message}` : `The file could not be read (${e instanceof Error ? e.message : e})`;
    return { ...importRdlx({}, { name }), warnings: [`${error}, so the report is empty.`], error };
  }
  if (root.name !== 'jasperReport') {
    const error = `The file is not a JasperReports design: its root is <${root.name}>, not <jasperReport>`;
    return { ...importRdlx({}, { name }), warnings: [`${error}, so the report is empty.`], error };
  }
  /** @type {string[]} */
  const notes = [];
  /** @type {Map<string, any>} chart placeholders → ReportLeaf charts */
  const charts = new Map();
  let ar;
  try { ar = toRdlx(root, notes, charts, opts.name || root.attrs.name, opts.resolve); } catch (e) {
    if (e instanceof ImportBudgetError) {
      const error = `The report is too large to import: ${e.message}`;
      return { ...importRdlx({}, { name }), warnings: [`${error}.`], error };
    }
    const error = stoppedEarly(e);
    return { ...importRdlx({}, { name }), warnings: [`${error}, so the report is empty.`, ...notes], error };
  }
  const r = importRdlx(ar, { name });
  if (r.error) return r;
  // groups break on every change of the key, in the data's order (Jasper does not sort them): inner bands take the
  // rows of their group, not every row with the same key
  const banded = (items, depth) => { for (const i of items || []) { if (i.type === 'list' && i.dataSet === MAIN && (depth > 0 || i.name === DETAILS)) { if (i.groupBy) i.groupAdjacent = true; if (depth > 0) i.inheritRows = true; banded(i.items, depth + 1); } else banded(i.items, depth); } };
  banded(r.definition.sections?.body?.items, 0);
  r.definition.collation = 'java'; // text sorts as the source engine compares it (ground truth: tests/diff)
  r.definition.nullOrder = 'low'; // a null sorts first ascending, as Java comparators and BIRT do
  r.definition.arithmetic = 'double'; // Java computes with IEEE doubles: 1.005 * 100 is 100.49999999999999
  placeCharts(r.definition, charts);
  // JasperReports prints the page and column headers and footers of a subreport too
  for (const s of [r.definition.sections?.pageHeader, r.definition.sections?.pageFooter]) if (s?.items?.length) s.printInSubreport = true;
  const reword = (w) => w.replace(/ActiveReports/g, 'JasperReports').replace(/pwchart§\d+/g, k => charts.get(k)?.name ?? k);
  const warnings = [...notes, ...r.warnings].map(reword);
  return { definition: r.definition, warnings: [...new Set(warnings)], stats: r.stats, items: rewordItems(r.items, reword) };
}

/**
 * Old designs start with <!DOCTYPE jasperReport PUBLIC "…" "…jasperreport.dtd">. A DOCTYPE with no internal subset
 * ("[…]") defines no entities (the external DTD is never fetched), so that one is dropped before the safe reader,
 * which refuses every DOCTYPE. Anything else is left for the reader to refuse.
 */
export function stripJasperDoctype(s) {
  const i = s.indexOf('<!DOCTYPE');
  if (i < 0 || i > 2000) return s;
  const e = s.indexOf('>', i);
  if (e < 0) return s;
  const decl = s.slice(i, e + 1);
  if (decl.includes('[') || !/^<!DOCTYPE\s+jasperReport\s/.test(decl)) return s;
  return s.slice(0, i) + decl.replace(/[^\n]/g, ' ') + s.slice(e + 1); // blanked, not cut: positions (line, column) stay the file's
}

/* ================================================================ the design → RDLX-JSON */

/**
 * @param {import('./xml.js').XmlElement} root @param {string[]} notes @param {Map<string, any>} charts @param {string} reportName
 * @param {((kind: 'template', ref: string) => string | null | undefined)} [resolve]
 */
function toRdlx(root, notes, charts, reportName, resolve) {
  const kid = (e, n) => e?.children.find(c => c.name === n);
  const kids = (e, n) => (e ? e.children.filter(c => n == null || c.name === n) : []);
  const txt = (e, n) => { const c = kid(e, n); return c ? c.text : undefined; };
  const A = root.attrs;
  const note = (m) => { if (!notes.includes(m)) notes.push(m); };
  let produced = 0;
  const budget = (s) => { produced += s.length; if (produced > OUTPUT_LIMITS.chars) throw new ImportBudgetError(`its expressions grow past ${OUTPUT_LIMITS.chars / 1e6} million characters`); return s; };

  /* ---------------------------------------------------------------- data: fields, parameters, variables, groups */
  const lang = String(A.language || 'java').toLowerCase();
  if (lang !== 'java' && lang !== 'groovy') note(`Expressions are written in ${A.language}; they are read as Java, so some may show as text.`);
  if (A.scriptletClass || kids(root, 'scriptlet').length) note('The report uses scriptlets (Java code that runs while it fills); ReportLeaf does not run them, so values they set are missing.');
  if (A.resourceBundle) note(`Texts come from the resource bundle "${A.resourceBundle}"; ReportLeaf shows the keys instead (put the texts in the report or in parameters).`);

  // what $F{}, $P{} and $V{} mean: the report's, or a sub data set's while a component that reads it is converted (inSet)
  let fieldKinds = new Map(), ints = new Set(); // ints: 'F:name' / 'P:name' of an integral class
  const paramKinds = new Map();
  let curSet = MAIN, region = DETAILS; // the data set, and the scope of its totals
  /** @type {((n: string) => any) | null} a sub data set's parameter: what the component passes for it */
  let paramOf = null;
  const fields = kids(root, 'field');
  for (const f of fields) { fieldKinds.set(f.attrs.name, kindOf(f.attrs.class)); if (integral(f.attrs.class)) ints.add(`F:${f.attrs.name}`); }
  const params = kids(root, 'parameter');
  for (const p of params) { paramKinds.set(p.attrs.name, kindOf(p.attrs.class)); if (integral(p.attrs.class)) ints.add(`P:${p.attrs.name}`); }
  const intDivision = lang === 'java'; // Groovy divides integers exactly (7 / 2 is 3.5)
  let vars = new Map(kids(root, 'variable').map(v => [v.attrs.name, v]));
  let groups = kids(root, 'group');
  let groupNames = new Set(groups.map(g => g.attrs.name));

  /** an expression element's text: JR7 <expression>, JR6 <…Expression> */
  const exprOf = (e, ...names) => { for (const n of names) { const t = txt(e, n); if (t != null && t.trim() !== '') return t; } return undefined; };

  /**
   * Java → VB in a band context. inDetail: a sum shows the running value; evalLater: evaluated at the end of the
   * report or a group (totals, TotalPages).
   * @param {string} src @param {{ inDetail?: boolean, evalLater?: boolean, chart?: boolean, page?: boolean }} c
   */
  function vb(src, c = {}) { return vbT(src, c).s; }
  /** vb(), with the value's kind: { s, t: 'num'|'str'|'bool'|'date'|'any', i: an integral number } */
  function vbT(src, c = {}) {
    if (src.length > MAX_EXPR) throw new Untranslatable(`an expression of ${src.length} characters`);
    const env = {
      notes: [], intDivision,
      field: (n) => {
        const f = fieldRef(n, fieldKinds.get(n));
        if (!c.page) return f;
        firstRow = true; // a page band has no current row in ReportLeaf
        return { ...f, s: `First(${f.s}, "${curSet}")` };
      },
      param: (n) => paramRef(n),
      variable: (n) => varRef(n, c, 0),
      resource: (k) => { note('Texts from the resource bundle ($R{…}, str(…)) show their keys.'); return { s: `"${String(k).replace(/"/g, '""')}"`, t: 'str', p: 9 }; },
    };
    let firstRow = false;
    const v = javaToVb(src, env);
    if (firstRow) v.firstRow = true;
    if (v.s.length > MAX_EXPR) throw new Untranslatable('an expression that grows too long once its variables are filled in');
    budget(v.s);
    return v;
  }
  const fieldRef = (n, k) => ({ s: /^[A-Za-z_]\w*$/.test(n) ? `Fields!${n}.Value` : `Fields("${n.replace(/"/g, '""')}").Value`, t: k || 'any', p: 9, i: ints.has(`F:${n}`) });
  function paramRef(n) {
    if (n === 'REPORT_LOCALE' || n === 'REPORT_TIME_ZONE' || n === 'REPORT_CONNECTION' || n === 'REPORT_DATA_SOURCE' || n === 'REPORT_PARAMETERS_MAP' || n === 'REPORT_SCRIPTLET' || n === 'REPORT_RESOURCE_BUNDLE' || n === 'JASPER_REPORT' || n === 'REPORT_CONTEXT') throw new Untranslatable(`the built-in parameter ${n}`);
    const own = paramOf?.(n);
    if (own) return own;
    return { s: /^[A-Za-z_]\w*$/.test(n) ? `Parameters!${n}.Value` : `Parameters("${n.replace(/"/g, '""')}").Value`, t: paramKinds.get(n) || 'any', p: 9, i: ints.has(`P:${n}`) };
  }
  const CALC = { Sum: 'Sum', Count: 'Count', DistinctCount: 'CountDistinct', Average: 'Avg', Lowest: 'Min', Highest: 'Max', StandardDeviation: 'StDev', Variance: 'Var', First: 'First' };
  const scopeOf = (v) => {
    const rt = v.attrs.resetType || 'Report';
    if (rt === 'Group' && groupNames.has(v.attrs.resetGroup)) return v.attrs.resetGroup;
    if (rt === 'Page' || rt === 'Column') note(`Variables that restart on each ${rt.toLowerCase()} (${v.attrs.name}) add up over their band's rows instead: ReportLeaf has no page totals over data rows.`);
    return rt === 'Report' ? region : null;
  };
  /** the groups' keys as VB, outermost first (JasperValue reads them to find where groups break); null if one cannot be read */
  let keysVb;
  const groupKeys = () => {
    if (keysVb === undefined) { try { keysVb = groups.map(g => vb(exprOf(g, 'expression', 'groupExpression') ?? '""', {})); } catch (e) { if (!(e instanceof Untranslatable)) throw e; keysVb = null; } }
    return keysVb;
  };
  const BAND_AT = { detail: 'detail', gh: 'header', gf: 'footer', title: 'start', summary: 'end' };
  /**
   * A variable as Jasper prints it (JasperValue in the engine: the value at the band's time, or at the end of the
   * report or of a group for evaluationTime Report, Group or Auto). null where it does not apply: page and column
   * bands, charts, page and column resets.
   */
  function jasper(calc, inner, reset, c) {
    const at = BAND_AT[c.band];
    const keys = at && reset != null && !c.perRow ? groupKeys() : null;
    if (!keys) return null;
    let end = -1;
    if (c.evalTime === 'Report') end = 0;
    else if (c.evalTime === 'Group') { const k = groups.findIndex(g => g.attrs.name === c.evalGroup); end = k >= 0 ? k + 1 : -1; }
    else if (c.evalTime === 'Auto') end = reset;
    return `JasperValue("${curSet}", "${calc}", ${inner}, "${at}", ${reset}, ${end}${keys.map(k => `, ${k}`).join('')})`;
  }
  /** @type {Map<string, any> | null} the bucket and measure variables of the crosstab being converted */
  let xtab = null;
  const depthOf = (gname) => { const k = groups.findIndex(g => g.attrs.name === gname); return k >= 0 ? k + 1 : null; };
  /** $V{name} as VB: built-ins, then the report's variables (inlined) */
  function varRef(n, c, depth) {
    if (depth > 16) throw new Untranslatable('variables that use each other more than 16 deep');
    if (xtab?.has(n)) return xtab.get(n); // a crosstab's bucket or measure, read in its cells
    // evaluated at report end, PAGE_NUMBER is the last page (the total); at Page, Column or Auto it is the current page
    if (n === 'PAGE_NUMBER' || n === 'MASTER_CURRENT_PAGE') {
      if (c.evalTime === 'Group') note('A page number evaluated at the end of a group ($V{PAGE_NUMBER}, evaluationTime="Group") shows the page it is printed on.');
      // Report and Auto (PAGE_NUMBER resets with the report) print the last page number: the total (Jasper's "Page 2 of")
      return { s: c.evalTime === 'Report' || c.evalTime === 'Auto' ? 'Globals!TotalPages' : 'Globals!PageNumber', t: 'num', p: 9, i: true };
    }
    if (n === 'MASTER_TOTAL_PAGES') return { s: 'Globals!TotalPages', t: 'num', p: 9, i: true };
    if (n === 'REPORT_COUNT') {
      const j = jasper('Rows', '1', 0, c);
      if (j) return { s: j, t: 'num', p: 9, i: true };
      if (!(c.inDetail && !c.evalLater)) return { s: `CountRows("${region}")`, t: 'num', p: 9, i: true };
      if (groups.length && !c.table) note('Row numbers and running totals over the whole report restart at each group here (REPORT_COUNT, report-wide sums in the detail band).');
      return { s: `RowNumber("${region}")`, t: 'num', p: 9, i: true };
    }
    const gc = /^(.+)_COUNT$/.exec(n);
    if (gc && groupNames.has(gc[1]) && !vars.has(n) && jasper('Rows', '1', depthOf(gc[1]), c)) return { s: jasper('Rows', '1', depthOf(gc[1]), c), t: 'num', p: 9, i: true };
    if (gc && groupNames.has(gc[1]) && !vars.has(n)) return { s: c.inDetail && !c.evalLater ? `RowNumber("${gc[1]}")` : `CountRows("${gc[1]}")`, t: 'num', p: 9, i: true };
    if (n === 'PAGE_COUNT' || n === 'COLUMN_COUNT' || n === 'COLUMN_NUMBER') throw new Untranslatable(`the built-in variable ${n}`);
    const v = vars.get(n);
    if (!v) throw new Untranslatable(`the variable ${n}, which is not in the report`);
    const calc = v.attrs.calculation || 'Nothing';
    const e = exprOf(v, 'expression', 'variableExpression');
    if (!e) {
      const init = exprOf(v, 'initialValueExpression');
      if (init && calc === 'Nothing') return sub(init, c, depth);
      if (calc === 'System') throw new Untranslatable(`the variable ${n}, which a scriptlet or subreport sets`);
      throw new Untranslatable(`the variable ${n}, which has no expression`);
    }
    if (calc === 'Nothing') return sub(e, c, depth);
    if (calc === 'System') throw new Untranslatable(`the variable ${n}, which a scriptlet or subreport sets`);
    const agg = CALC[calc];
    if (!agg) throw new Untranslatable(`the ${calc} calculation of ${n}`);
    const inner = sub(e, { ...c, inDetail: false }, depth);
    if (/\b(Sum|Count|CountDistinct|Avg|Min|Max|StDev|Var|First|RunningValue|RowNumber|CountRows)\(/.test(inner.s)) throw new Untranslatable(`the variable ${n}, a total of other totals`);
    if (v.attrs.incrementType && v.attrs.incrementType !== 'None' && v.attrs.incrementType !== 'Group') note(`Variables that add up only at a group or page end (${n}) add up every row in ReportLeaf.`);
    // Count and DistinctCount are Longs; a Sum, Highest… has the variable's class (Integer: no ".0" when printed)
    const ik = agg === 'Count' || agg === 'CountDistinct' || integral(v.attrs.class);
    if (c.chart) return { s: `${agg}(${inner.s})`, t: 'num', p: 9 };
    const rt = v.attrs.resetType || 'Report';
    const reset = rt === 'Report' ? 0 : rt === 'Group' ? depthOf(v.attrs.resetGroup) : rt === 'None' ? 0 : null;
    const J = { Sum: 'Sum', Count: 'Count', Average: 'Average', Lowest: 'Lowest', Highest: 'Highest', DistinctCount: 'DistinctCount', First: 'First' }[calc];
    const inc = v.attrs.incrementType === 'Group' ? depthOf(v.attrs.incrementGroup) : !v.attrs.incrementType || v.attrs.incrementType === 'None' ? 0 : null;
    const jv = J && inc != null && jasper(inc ? `${J}@${inc}` : J, inner.s, reset, c);
    if (jv) return { s: jv, t: agg === 'First' ? inner.t : 'num', p: 9, i: ik };
    const scope = scopeOf(v);
    const sc = scope ? `, "${scope}"` : '';
    if (c.inDetail && !c.evalLater) {
      // the detail rows of a group are their own region in ReportLeaf: a report-wide running total restarts per group
      if (scope === region && groups.length && !c.table) note('Row numbers and running totals over the whole report restart at each group here (REPORT_COUNT, report-wide sums in the detail band).');
      return { s: `RunningValue(${inner.s}, ${agg}${sc || `, "${region}"`})`, t: 'num', p: 9, i: ik };
    }
    return { s: `${agg}(${inner.s}${sc})`, t: agg === 'First' ? inner.t : 'num', p: 9, i: ik };
  }
  function sub(src, c, depth) {
    const env = {
      notes: [], intDivision,
      field: (n) => fieldRef(n, fieldKinds.get(n)),
      param: (n) => paramRef(n),
      variable: (n) => varRef(n, c, depth + 1),
    };
    const v = javaToVb(src, env);
    return { ...v, s: `(${v.s})`, p: 9 };
  }

  /** "=vb" for an expression, or the literal text of a string-literal expression; on failure, notes and the source as text */
  function value(src, item, c) {
    if (src == null) return '';
    const s = String(src).trim();
    const lit = /^"((?:[^"\\]|\\.)*)"$/.exec(s);
    if (lit && !/\\u|\$\{/.test(lit[1])) { const t = lit[1].replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\(.)/g, '$1'); return t.startsWith('=') ? `="${t.replace(/"/g, '""')}"` : t; }
    try { const v = vbT(s, c); item.__kind = v; if (v.firstRow) (item.__notes ||= []).push('it shows a value of the page\'s current row in JasperReports; page headers and footers have no rows here, so it shows the first row\'s on every page.'); return '=' + v.s; } catch (e) {
      if (!(e instanceof Untranslatable)) throw e;
      (item.__exprs ||= []).push(s);
      (item.__notes ||= []).push(`${e.message} has no ReportLeaf equivalent, so the expression ${s.length > 200 ? s.slice(0, 200) + '…' : s} is shown as text.`);
      return s.startsWith('=') ? `="${s.replace(/"/g, '""')}"` : s;
    }
  }
  /** an expression for a setting (visibility, a group key): "=vb", or undefined with a note */
  function setting(src, item, what, c = {}) {
    try { return '=' + vb(String(src).trim(), c); } catch (e) {
      if (!(e instanceof Untranslatable)) throw e;
      (item.__exprs ||= []).push(String(src).trim());
      (item.__notes ||= []).push(`${what} uses ${e.message}, which has no ReportLeaf equivalent, so it is left out.`);
      return undefined;
    }
  }

  /* ---------------------------------------------------------------- styles */

  const styles = new Map(kids(root, 'style').map(s => [s.attrs.name, s]));
  // style templates (.jrtx): their styles, under the report's own (the report's style of the same name wins), nested ones too
  const seenTemplates = new Set();
  (function templates(el, depth) {
    for (const t of kids(el, 'template')) {
      const src = (kid(t, 'expression')?.text ?? t.text).trim();
      const lit = /^"([^"]+)"$/.exec(src);
      const ref = lit ? lit[1] : depth > 0 && !/["$(){}+]/.test(src) ? src : null; // a .jrtx names its templates as plain text
      if (!ref) { if (src) note(`A style template is chosen by an expression (${src.slice(0, 120)}), so its styles are missing.`); continue; }
      if (seenTemplates.has(ref) || seenTemplates.size >= 32) continue;
      seenTemplates.add(ref);
      let text;
      try { text = resolve?.('template', ref); } catch { text = null; }
      if (typeof text !== 'string') { note(`The style template "${ref}" is not in the file, so items that use its styles have the default style.`); continue; }
      let doc;
      try { doc = parseXml(text); } catch (e) { note(`The style template "${ref}" could not be read (${e instanceof Error ? e.message : e}), so its styles are missing.`); continue; }
      if (doc.name !== 'jasperTemplate') { note(`The style template "${ref}" is not a JasperReports template (its root is <${doc.name}>), so its styles are missing.`); continue; }
      for (const s of kids(doc, 'style')) if (s.attrs.name && !styles.has(s.attrs.name)) styles.set(s.attrs.name, s);
      if (depth < 8) templates(doc, depth + 1);
    }
  })(root, 0);
  const defStyle = [...styles.values()].find(s => s.attrs.isDefault === 'true' || s.attrs.default === 'true'); // the report's own first, then its templates'
  /** normalised attributes of a style element (JR6 isBold… and JR7 bold… both read), parents first */
  function styleAttrs(name, seen = 0) {
    const s = styles.get(name);
    if (!s || seen > 10) return {};
    const parent = s.attrs.style ? styleAttrs(s.attrs.style, seen + 1) : {};
    return withOwn(parent, { ...normAttrs(s.attrs), ...boxAttrs(kid(s, 'box')), ...paraAttrs(kid(s, 'paragraph')) }, kids(s, 'conditionalStyle').map(cs => {
      const st1 = kid(cs, 'style');
      return { cond: exprOf(cs, 'conditionExpression'), sets: { ...normAttrs({ ...cs.attrs, ...(st1?.attrs || {}) }), ...boxAttrs(kid(cs, 'box') || kid(st1, 'box')), ...(kid(cs, 'pen') || kid(st1, 'pen') ? { shapePen: true } : {}) } };
    }).reverse());
  }
  /**
   * Attributes set by a style, or by the element, over those it inherits. JasperReports (6.21.3, ground truth): an attribute of
   * its own wins over every inherited one, those of an inherited conditional style too; a style's own conditional styles win
   * over its own attributes; of two conditions that hold, the first one in the file wins. __cond: weakest first.
   */
  function withOwn(from, own, conds = []) {
    const left = (from.__cond || []).map(k => ({ ...k, sets: Object.fromEntries(Object.entries(k.sets).filter(([a]) => own[a] === undefined)) })).filter(k => Object.keys(k.sets).length);
    return { ...from, ...own, __cond: [...left, ...conds] };
  }
  const B = (v) => (v == null ? undefined : v === 'true');
  /** element/style attributes → one vocabulary */
  function normAttrs(a) {
    /** @type {Record<string, any>} */
    const o = {};
    const set = (k, v) => { if (v !== undefined && v !== null && v !== '') o[k] = v; };
    set('forecolor', a.forecolor); set('backcolor', a.backcolor); set('mode', a.mode);
    set('fontName', a.fontName); set('fontSize', a.fontSize ?? a.size);
    set('bold', B(a.bold ?? a.isBold)); set('italic', B(a.italic ?? a.isItalic)); set('underline', B(a.underline ?? a.isUnderline)); set('strike', B(a.strikeThrough ?? a.isStrikeThrough));
    set('hAlign', a.hTextAlign ?? a.textAlignment ?? a.hAlign ?? a.horizontalAlignment ?? a.horizontalTextAlign);
    set('vAlign', a.vTextAlign ?? a.verticalAlignment ?? a.vAlign ?? a.verticalTextAlign);
    set('pattern', a.pattern); set('rotation', a.rotation); set('markup', a.markup ?? (B(a.isStyledText) ? 'styled' : undefined));
    set('radius', a.radius);
    set('blankWhenNull', B(a.blankWhenNull ?? a.isBlankWhenNull));
    return o;
  }
  function boxAttrs(box) {
    if (!box) return {};
    /** @type {Record<string, any>} */
    const o = {};
    const a = box.attrs;
    for (const [k, side] of [['padding', ''], ['topPadding', 'Top'], ['leftPadding', 'Left'], ['bottomPadding', 'Bottom'], ['rightPadding', 'Right']]) if (a[k] != null) o[`pad${side}`] = Number(a[k]);
    const pen = (e) => (e ? { w: e.attrs.lineWidth, s: e.attrs.lineStyle, c: e.attrs.lineColor } : undefined);
    const p = pen(kid(box, 'pen'));
    if (p) o.pen = p;
    for (const side of ['top', 'left', 'bottom', 'right']) { const s = pen(kid(box, `${side}Pen`)); if (s) o[`${side}Pen`] = s; }
    // JR 3: border="Thin" borderColor=…
    if (a.border && a.border !== 'None') o.pen = { w: { Thin: '0.5', '1Point': '1', '2Point': '2', '4Point': '4', Dotted: '1' }[a.border] || '1', s: a.border === 'Dotted' ? 'Dotted' : 'Solid', c: a.borderColor };
    return o;
  }
  function paraAttrs(p) {
    if (!p) return {};
    /** @type {Record<string, any>} */
    const o = {};
    if (p.attrs.lineSpacing && p.attrs.lineSpacing !== 'Single') o.lineSpacing = p.attrs.lineSpacing;
    if (p.attrs.leftIndent || p.attrs.firstLineIndent || p.attrs.rightIndent) o.indent = true;
    return o;
  }
  const pt = (v) => `${Number(v) || 0}pt`;
  const LS = { Dashed: 'Dashed', Dotted: 'Dotted', Double: 'Double', Solid: 'Solid' };
  const border = (p) => {
    if (!p || (p.w == null && p.c == null && p.s == null)) return undefined;
    const w = p.w == null ? 1 : Number(p.w);
    if (!(w > 0)) return { Style: 'None' };
    return { Style: LS[p.s] || 'Solid', Width: pt(w), ...(p.c ? { Color: p.c } : {}) };
  };
  /** an RDLX Style from merged attributes */
  function rdlxStyle(a, kind, item, c) {
    /** @type {Record<string, any>} */
    const st = {};
    if (a.fontName) st.FontFamily = a.fontName;
    if (a.fontSize) st.FontSize = pt(a.fontSize);
    if (a.bold) st.FontWeight = 'Bold';
    if (a.italic) st.FontStyle = 'Italic';
    if (a.underline) st.TextDecoration = 'Underline'; else if (a.strike) st.TextDecoration = 'LineThrough';
    if (a.forecolor) st.Color = a.forecolor;
    const opaque = a.mode ? a.mode === 'Opaque' : kind === 'rectangle' || kind === 'ellipse';
    if (opaque) st.BackgroundColor = a.backcolor || '#FFFFFF';
    if (a.hAlign || kind === 'text') st.TextAlign = { Left: 'Left', Center: 'Center', Right: 'Right', Justified: 'Justify' }[a.hAlign || 'Left'] || undefined; // numbers too are at the left by default
    if (a.vAlign) st.VerticalAlign = { Top: 'Top', Middle: 'Middle', Bottom: 'Bottom', Justified: 'Top' }[a.vAlign] || undefined;
    for (const side of ['', 'Top', 'Left', 'Bottom', 'Right']) {
      const v = a[`pad${side}`];
      if (v != null) { if (side) st[`Padding${side}`] = pt(v); else for (const s of ['Top', 'Left', 'Bottom', 'Right']) st[`Padding${s}`] ??= pt(v); }
    }
    const b = border(a.pen);
    if (b) st.Border = b;
    for (const side of ['top', 'left', 'bottom', 'right']) { const x = border(a[`${side}Pen`]); if (x) st[`${side[0].toUpperCase()}${side.slice(1)}Border`] = x; }
    // conditional styles: colours, size… as IIF(condition, …, …), the strongest outermost
    /** @type {[string, any][]} */
    const grounds = []; // the conditions that change the background: its mode, its colour
    for (const { cond, sets: sa } of a.__cond || []) {
      if (!cond) continue;
      let ce;
      try { ce = vb(cond, c); } catch (e) {
        if (!(e instanceof Untranslatable)) throw e;
        (item.__notes ||= []).push(`a conditional style uses ${e.message}, so it is left out.`);
        continue;
      }
      const iif = (k, v, base) => { st[k] = `=IIF(${ce}, "${v}", ${base == null ? '""' : String(base).startsWith('=') ? String(base).slice(1) : `"${base}"`})`; };
      if (sa.forecolor) iif('Color', sa.forecolor, st.Color ?? '#000000');
      if (sa.backcolor || sa.mode) grounds.push([ce, sa]);
      if (sa.bold != null) iif('FontWeight', sa.bold ? 'Bold' : 'Normal', st.FontWeight ?? 'Normal');
      if (sa.italic != null) iif('FontStyle', sa.italic ? 'Italic' : 'Normal', st.FontStyle ?? 'Normal');
      if (sa.fontSize) iif('FontSize', pt(sa.fontSize), st.FontSize ?? '10pt');
      if (sa.underline != null || sa.strike != null) iif('TextDecoration', sa.underline ? 'Underline' : sa.strike ? 'LineThrough' : 'None', st.TextDecoration ?? 'None');
      if (sa.hAlign) iif('TextAlign', sa.hAlign === 'Justified' ? 'Justify' : sa.hAlign, st.TextAlign ?? 'Left');
      const more = [sa.fontName && 'the font', sa.pattern && 'the pattern', sa.rotation && 'the rotation', sa.vAlign && 'the vertical alignment', Object.keys(sa).some(k => /^pad|[pP]en$/.test(k) && k !== 'shapePen') && 'the borders and padding', sa.shapePen && 'the pen'].filter(Boolean);
      if (more.length) (item.__notes ||= []).push(`a conditional style also changes ${more.join(', ')}, which is left out.`);
    }
    if (grounds.some(([, s]) => s.mode === 'Opaque') || (opaque && grounds.length)) {
      const chain = (k, base) => grounds.reduce((x, [ce, s]) => (s[k] ? `IIF(${ce}, "${s[k]}", ${x})` : x), `"${base}"`);
      const colour = chain('backcolor', a.backcolor || '#FFFFFF');
      st.BackgroundColor = !grounds.some(([, s]) => s.mode) ? `=${colour}` : grounds.length === 1 && grounds[0][1].mode === 'Opaque' && !opaque ? `=IIF(${grounds[0][0]}, "${grounds[0][1].backcolor || a.backcolor || '#FFFFFF'}", "Transparent")`
        : `=IIF(${chain('mode', opaque ? 'Opaque' : 'Transparent')} = "Opaque", ${colour}, "Transparent")`;
    }
    return st;
  }

  /* ---------------------------------------------------------------- elements */

  const JR6_KINDS = new Set(['textField', 'staticText', 'image', 'line', 'rectangle', 'ellipse', 'frame', 'elementGroup', 'subreport', 'break', 'crosstab', 'componentElement', 'genericElement', 'part']);
  const CHART6 = /^(pie|pie3D|bar|bar3D|stackedBar|stackedBar3D|line|area|stackedArea|xyArea|xyBar|xyLine|timeSeries|scatter|bubble|meter|thermometer|candlestick|highLow|gantt|multiAxis)Chart$/;
  /** one element in either format → { kind, a (attributes), el (the element), re (its reportElement or itself), children } */
  function norm(e) {
    if (e.name === 'element') {
      const kind = e.attrs.kind;
      return { kind: kind === 'chart' ? 'chart' : kind, chartType: e.attrs.chartType, a: { ...e.attrs, ...normAttrs(e.attrs) }, el: e, re: e };
    }
    if (e.name === 'part') { // a book's part (sectionType="Part"): a report on pages of its own
      partSeq++;
      return { kind: 'part', a: { ...e.attrs, x: 0, y: (partSeq - 1) * PART_H, width: colW, height: PART_H }, el: e, re: e };
    }
    if (JR6_KINDS.has(e.name) || CHART6.test(e.name)) {
      const re = CHART6.test(e.name) ? kid(kid(e, 'chart'), 'reportElement') : kid(e, 'reportElement');
      const te = kid(e, 'textElement');
      const font = kid(te, 'font');
      const g = kid(e, 'graphicElement');
      /** @type {Record<string, any>} */
      const a = { ...(re?.attrs || {}), ...e.attrs, ...normAttrs({ ...(re?.attrs || {}), ...e.attrs, ...(te?.attrs || {}), ...(font?.attrs || {}) }) };
      if (g?.attrs.pen) a.pen6 = g.attrs.pen;
      const gp = kid(g, 'pen');
      if (gp) a.linePen = { w: gp.attrs.lineWidth, s: gp.attrs.lineStyle, c: gp.attrs.lineColor };
      return { kind: CHART6.test(e.name) ? 'chart' : e.name, chartType: CHART6.test(e.name) ? e.name.replace(/Chart$/, '') : undefined, a, el: e, re: re || e, te };
    }
    return null;
  }
  const elementsOf = (container) => container ? container.children.filter(c => c.name === 'element' || JR6_KINDS.has(c.name) || CHART6.test(c.name)) : [];
  let seq = 0, partSeq = 0;
  const PART_H = 20;
  const NAME_OK = /^[A-Za-z_][\w]{0,60}$/;
  const nameFor = (n, kind) => (n.a.key && NAME_OK.test(n.a.key) ? n.a.key : `${kind[0].toUpperCase()}${kind.slice(1)}${++seq}`);

  /**
   * Elements of a band or frame → RDLX report items.
   * @param {any} container @param {{ inDetail?: boolean, page?: boolean, depth?: number, dataSet?: string }} c
   */
  function items(container, c = {}) {
    const out = [], fixed = new Set();
    for (const e of elementsOf(container)) {
      const n = norm(e);
      if (!n) continue;
      if (n.kind === 'elementGroup') { out.push(...items(e, c)); continue; }
      const it = guarded(() => item(n, c), (why) => ({ __pos: e.pos, Type: n.kind, Name: nameFor(n, n.kind), __drop: `it could not be converted (${why}), so it was left out.` }));
      if (it) {
        if (!it.__drop) printing(n, it, c);
        if (n.a.positionType !== 'Float') fixed.add(it);
        out.push(it);
      }
    }
    return behindTables(out, fixed);
  }
  /**
   * Elements under a table that are not set to float: JasperReports keeps them where they are while the table grows over
   * them (a ruled form behind it, the totals at its foot). Here a growing table moves what is under it, so they go in a
   * box that starts at the table's top, which nothing moves. Not when another table or list is under it: those would
   * print over each other.
   */
  function behindTables(list, fixed) {
    const tb = fixed.size ? list.find(i => i.Type === 'table' && !i.__drop) : null;
    if (!tb) return list;
    const num = (v) => parseFloat(v) || 0;
    const y0 = num(tb.Top), under = list.filter(i => fixed.has(i) && num(i.Top) >= y0 + num(tb.Height) - 0.5);
    if (!under.some(i => i.Type === 'line' || i.Type === 'shape') || list.some(i => i !== tb && num(i.Top) > y0 && GROWS.has(i.Type))) return list; // no ruled form
    const right = under.reduce((m, i) => Math.max(m, num(i.Left) + num(i.Width)), 1), bottom = under.reduce((m, i) => Math.max(m, num(i.Top) + num(i.Height)), y0 + 1);
    const form = { __own: true, Type: 'rectangle', Name: `Under${++seq}`, Left: '0pt', Top: pt(y0), Width: pt(right), Height: pt(bottom - y0), ReportItems: under.map(i => shift(i, -y0)) };
    const gone = new Set(under);
    return [form].concat(list.filter(i => !gone.has(i)));
  }

  const GROWS = new Set(['table', 'list', 'tablix', 'subreport', 'bandedlist']);

  const orElse = (list) => (list.length === 1 ? list[0] : list.map(x => `(${x})`).join(' OrElse '));
  /**
   * isPrintRepeatedValues="false" (a text prints only when its value changes) and isRemoveLineWhenBlank="true" (the line
   * goes when nothing on it prints). __blank: when the element prints nothing ("" never), for stack(), which removes lines.
   */
  function printing(n, it, c) {
    const a = n.a, repeat = a.isPrintRepeatedValues ?? a.printRepeatedValues, remove = (a.isRemoveLineWhenBlank ?? a.removeLineWhenBlank) === 'true';
    const say = (m) => (it.__notes ||= []).push(m);
    const v = it.Type === 'textbox' && typeof it.Value === 'string' && it.Value.startsWith('=') ? it.Value.slice(1) : null;
    const hidden = it.Visibility?.Hidden, when = [];
    if (typeof hidden === 'string') when.push(hidden.slice(1));
    if (repeat === 'false' && !(exprOf(n.re, 'printWhenExpression') ?? exprOf(n.el, 'printWhenExpression'))) { // with a condition of its own, Jasper prints it whenever that holds
      if (v == null || n.kind !== 'textField' || c.page) { if (n.kind !== 'textField' || !c.page) say(n.kind === 'textField' ? 'it prints only when its value changes in JasperReports; here it prints every time.' : 'it is not printed again after the first time in JasperReports (isPrintRepeatedValues is false); here it prints every time.'); }
      else if (a.evaluationTime && a.evaluationTime !== 'Now') say('it prints only when its value changes in JasperReports; it is filled in later, so here it prints every time.');
      else {
        // a row whose band did not print does not count: the value prints again after it (it shows once too often, never too little)
        const seen = c.when ? `Previous(${c.when}) AndAlso ` : '';
        when.push(`${seen}((IsNothing(${v}) AndAlso IsNothing(Previous(${v}))) OrElse Previous(${v}) = (${v}))`);
        it.Visibility = { Hidden: `=${orElse(when)}` };
        if (c.when) say('it prints again after a row whose band is left out; JasperReports compares it with the last row printed.');
        const change = a.printWhenGroupChanges, inner = groups[groups.length - 1];
        const byGroup = groups.some(g => (exprOf(g, 'expression', 'groupExpression') || '').trim() === (exprOf(n.el, 'expression', 'textFieldExpression') || '').trim());
        if (c.inDetail && groups.length && !byGroup && change !== inner.attrs.name) say('it prints when its value changes and at the start of each group; JasperReports prints it only when its value changes.');
        if ((a.isPrintInFirstWholeBand ?? a.printInFirstWholeBand) === 'true') say('JasperReports prints it again at the top of each page; here it prints only when its value changes.');
      }
    }
    if (!remove) return;
    if ((c.depth || 0) > 0 || c.page) { if (when.length || v != null) say('JasperReports removes its line when nothing on it prints; here the line stays, empty.'); return; }
    if (hidden === true) when.push('True');
    if (v != null) when.push(`Len(Trim(JavaStr(${v}))) = 0${it.Style?.NullText ? '' : ` OrElse IsNothing(${v})`}`);
    it.__blank = when.length ? orElse(when) : '';
  }

  /** @param {any} n @param {any} c */
  /** A literal of Jasper markup → a rich text item (the HTML subset), with a note for what is dropped or cut. */
  function rich(it, text, kind) {
    if (kind !== 'html' && kind !== 'styled' && kind !== 'rtf') { (it.__notes ||= []).push(`its text is ${kind} markup; ReportLeaf shows it as plain text.`); return; }
    const r = kind === 'rtf' ? rtfMarkup(text) : jasperMarkup(text, kind);
    it.Type = 'richtext'; it.Html = r.html; delete it.Value;
    if (r.unknown.length) (it.__notes ||= []).push(`its ${kind} markup uses ${r.unknown.slice(0, 8).join(', ')}, which ReportLeaf leaves out (the text is kept).`);
    if (r.cut) (it.__notes ||= []).push(`its ${kind} markup has ${r.cut}; the rest is left out.`);
  }
  /** Jasper's rotation (Left: reads upwards, Right: downwards, UpsideDown) → the ActiveReports angle (counter-clockwise). */
  function rotate(it, r) {
    const angle = { Left: 90, Right: 270, UpsideDown: 180 }[r];
    if (!angle) return;
    if (it.Type === 'richtext') (it.__notes ||= []).push(`its text is rotated (${r}) in JasperReports; rich text is drawn upright here.`);
    else it.Angle = angle;
  }

  /** The id of a subreport whose name an expression gives: one for each expression, told apart from every other. */
  const runTime = new Map();
  const literalSubs = new Set();
  (function walk(e, d) { if (d > 200) return; for (const x of e.children) { const s = /[Ss]ubreport|^element$/.test(e.name) && x.text && /"([^"]+)\.(?:jasper|jrxml)"\s*$/.exec(x.text); if (s) literalSubs.add(reportId(s[1])); walk(x, d + 1); } })(root, 0);
  function runTimeName(src) {
    const key = src.trim();
    if (runTime.has(key)) return runTime.get(key);
    const base = /\$[PFV]\{([^}]+)\}/.exec(key)?.[1] || 'subreport';
    const used = new Set([...runTime.values()].map(reportId).concat([...literalSubs]));
    let name = base, k = 2;
    while (used.has(reportId(name))) name = `${base}_${k++}`;
    runTime.set(key, name);
    return name;
  }

  function item(n, c) {
    const a = n.a, re = n.re, e = n.el;
    const base = { __pos: e.pos, Name: nameFor(n, n.kind), Left: pt(a.x), Top: pt(a.y), Width: pt(a.width), Height: pt(a.height) };
    /** @type {Record<string, any>} */
    const it = { ...base };
    const st = withOwn({ ...(defStyle ? styleAttrs(defStyle.attrs.name) : {}), ...(a.style ? styleAttrs(a.style) : {}) }, { ...stripUndef(normAttrs(re.attrs === e.attrs ? e.attrs : { ...re.attrs, ...e.attrs, ...(n.te?.attrs || {}), ...(kid(n.te, 'font')?.attrs || {}) })), ...boxAttrs(kid(e, 'box')) });
    if (a.style && !styles.has(a.style)) (it.__notes ||= []).push(`its style "${a.style}" is not in the file (a style template?), so it has the default style.`);
    const evalLater = /^(Report|Group|Page|Column|Auto)$/.test(a.evaluationTime || '');
    const ctx = { ...c, evalLater, evalTime: a.evaluationTime || 'Now', evalGroup: a.evaluationGroup };
    const pw = exprOf(re, 'printWhenExpression') ?? exprOf(e, 'printWhenExpression');
    if (pw) { const v = setting(pw, it, 'the condition that prints it', ctx); if (v) it.Visibility = { Hidden: `=Not (${v.slice(1)})` }; }
    if (a.positionType === 'FixRelativeToBottom') (it.__notes ||= []).push('it stays at the bottom of a band that grows in JasperReports; here it keeps its place.');
    switch (n.kind) {
      case 'staticText': {
        it.Type = 'textbox';
        const t = txt(e, 'text') ?? '';
        it.Value = t.startsWith('=') ? `="${t.replace(/"/g, '""')}"` : t;
        it.CanGrow = false;
        it.Style = rdlxStyle(st, 'text', it, ctx);
        if (st.markup && st.markup !== 'none') rich(it, t, st.markup);
        rotate(it, st.rotation ?? a.rotation);
        return it;
      }
      case 'textField': {
        it.Type = 'textbox';
        const src = exprOf(e, 'expression', 'textFieldExpression');
        it.Value = value(src ?? '', it, ctx);
        it.CanGrow = a.isStretchWithOverflow === 'true' || /StretchHeight/.test(a.textAdjust || '') || a.stretchWithOverflow === 'true';
        const style = rdlxStyle(st, 'text', it, ctx);
        const pat = exprOf(e, 'patternExpression');
        const k = it.__kind;
        delete it.__kind;
        // the pattern as Jasper formats it (DecimalFormat / SimpleDateFormat, expr/javafmt.js); no pattern: String.valueOf,
        // so a Double prints 2.0 and a Boolean true (an integral value prints the same either way)
        if (st.pattern) style.Format = `java:${st.pattern}`.replace(/[{}]/g, '$&$&'); // a style value is a template: braces stay text
        else if (k && (k.t === 'bool' || (k.t === 'num' && !k.i))) style.Format = 'java:';
        else if (k?.t === 'date') style.Format = 'icu:@date=short;time=short'; // a date: the locale's short date and time
        if (!st.blankWhenNull) style.NullText = 'null'; // Jasper prints a null value as "null" unless blankWhenNull
        if (pat) (it.__notes ||= []).push('its format is set by an expression (patternExpression); it is left out.');
        it.Style = style;
        if (st.markup && st.markup !== 'none') {
          const lit = /^\s*"((?:[^"\\]|\\.)*)"\s*$/.exec(src ?? '');
          if (lit) rich(it, lit[1].replace(/\\n/g, '\n').replace(/\\(.)/g, '$1'), st.markup);
          else if (st.markup === 'html') {
            it.Type = 'richtext'; it.Html = it.Value; delete it.Value;
            (it.__notes ||= []).push('its HTML comes from the data; ReportLeaf reads b, i, u, sup, sub, br and span styles (a <font> tag in the data is left out, its text kept).');
          } else (it.__notes ||= []).push(`its text is ${st.markup} markup built by an expression; ReportLeaf shows it as plain text.`);
        }
        rotate(it, st.rotation ?? a.rotation);
        link(e, it, ctx);
        return it;
      }
      case 'image': {
        it.Type = 'image';
        const src = exprOf(e, 'expression', 'imageExpression') ?? '';
        const fk = /^\s*\$F\{([^}]+)\}\s*$/.exec(src);
        if (fk) { it.Source = 'Database'; it.Value = `=${fieldRef(fk[1]).s}`; }
        else { it.Source = 'External'; it.Value = value(src, it, ctx); }
        it.Sizing = { RetainShape: 'FitProportional', FillFrame: 'Fit', Clip: 'Clip', RealSize: 'AutoSize', RealHeight: 'AutoSize' }[a.scaleImage || 'RetainShape'] || 'FitProportional';
        it.Style = rdlxStyle(st, 'image', it, ctx);
        link(e, it, ctx);
        return it;
      }
      case 'line': {
        it.Type = 'line';
        const w = Number(a.width) || 0, h = Number(a.height) || 0;
        const x = Number(a.x) || 0, y = Number(a.y) || 0;
        const p = a.linePen || st.pen || {};
        // a 1-point-high line is a horizontal rule (Jasper draws it along the top), a 1-wide one vertical
        if (h <= 1) { it.StartPoint = { X: pt(x), Y: pt(y) }; it.EndPoint = { X: pt(x + w), Y: pt(y) }; }
        else if (w <= 1) { it.StartPoint = { X: pt(x), Y: pt(y) }; it.EndPoint = { X: pt(x), Y: pt(y + h) }; }
        else if (a.direction === 'BottomUp') { it.StartPoint = { X: pt(x), Y: pt(y + h) }; it.EndPoint = { X: pt(x + w), Y: pt(y) }; }
        else { it.StartPoint = { X: pt(x), Y: pt(y) }; it.EndPoint = { X: pt(x + w), Y: pt(y + h) }; }
        it.LineColor = p.c || st.forecolor || '#000000';
        it.LineWidth = pt(p.w ?? 1);
        it.LineStyle = LS[p.s] || 'Solid';
        return it;
      }
      case 'rectangle': case 'ellipse': {
        it.Type = 'shape';
        it.Shape = n.kind === 'ellipse' ? 'Ellipse' : Number(st.radius) > 0 ? 'RoundRect' : 'Rectangle';
        if (Number(st.radius) > 0) it.RoundingRadius = pt(st.radius);
        const style = rdlxStyle(st, n.kind, it, ctx);
        const p = a.linePen || st.pen || {};
        style.Border = Number(p.w ?? 1) > 0 ? { Style: LS[p.s] || 'Solid', Width: pt(p.w ?? 1), Color: p.c || st.forecolor || '#000000' } : { Style: 'None' };
        it.Style = style;
        return it;
      }
      case 'frame': {
        if ((c.depth || 0) >= MAX_DEPTH) { it.Type = 'rectangle'; it.__drop = `frames are nested more than ${MAX_DEPTH} deep, so this one was left out.`; return it; }
        it.Type = 'rectangle';
        it.ReportItems = items(e, { ...c, depth: (c.depth || 0) + 1 });
        it.Style = rdlxStyle(st, 'frame', it, ctx);
        return it;
      }
      case 'subreport': {
        it.Type = 'subreport';
        const src = exprOf(e, 'expression', 'subreportExpression') ?? '';
        const lit = /^\s*"([^"]+)"\s*$/.exec(src);
        // one file name as text, its folder from an expression: $P{SUBREPORT_DIR} + "lines.jasper", getResourceAsStream("lines.jasper")
        // ($F{kind} + "_lines.jasper" and a choice between names are only known at run time)
        const named = lit || src.includes('?') ? [] : src.match(/"[^"]*\.(?:jasper|jrxml)"/g) || [];
        const file = named.length === 1 && !/\$[FV]\{/.test(src) ? /^"((?:[^"]*[\\/])?[A-Za-z0-9][^"\\/]*)"$/.exec(named[0]) : null;
        if (lit || file) it.ReportName = (lit || file)[1];
        else {
          it.ReportName = runTimeName(src);
          (it.__notes ||= []).push(`the subreport is chosen at run time (${src.trim().slice(0, 120)}); it shows the report "${reportId(it.ReportName)}", so import that one under this id.`);
        }
        it.Parameters = [];
        for (const p of [...kids(e, 'subreportParameter'), ...kids(e, 'parameter')]) {
          const pe = exprOf(p, 'expression', 'subreportParameterExpression');
          if (!p.attrs.name || pe == null) continue;
          const v = value(pe, it, ctx);
          it.Parameters.push({ ParameterName: p.attrs.name, Value: v });
        }
        if (exprOf(e, 'dataSourceExpression') || exprOf(e, 'connectionExpression')) (it.__info ||= []).push('JasperReports passes it a data source or connection; in ReportLeaf the subreport reads its own data sets.');
        if (kids(e, 'returnValue').length) (it.__notes ||= []).push('it returns values to the master report (returnValue); ReportLeaf subreports return nothing.');
        return it;
      }
      case 'part': {
        const sp = e.children.find(x => x.name === 'subreportPart') || e.children.find(x => x.name !== 'property' && x.name !== 'partNameExpression');
        if (!sp || sp.name !== 'subreportPart') { it.Type = 'part'; it.__drop = `a book part of the kind "${sp?.name || '?'}" is not supported, so it was left out.`; return it; }
        const r = item({ kind: 'subreport', a, el: sp, re: sp }, c);
        r.PageBreakAtStart = true;
        const label = exprOf(e, 'partNameExpression');
        if (label) r.Label = value(label, r, ctx);
        return r;
      }
      case 'break':
        if (a.type === 'Column') { it.Type = 'rectangle'; it.__drop = 'a column break: ReportLeaf prints one column, so it was left out.'; return it; }
        return { ...base, Type: 'rectangle', Width: '0pt', Height: '0pt', PageBreakAtStart: true, ReportItems: [] };
      case 'chart': return chart(n, it, c);
      case 'crosstab': return crosstab(n, it, c);
      case 'componentElement': case 'component': return component(n, it, c);
      case 'list': case 'table': return component(n, it, c);
      case 'genericElement':
        it.Type = 'genericElement';
        it.__drop = 'a generic element (drawn by an exporter plug-in) has no ReportLeaf equivalent, so it was left out.';
        return it;
    }
    it.Type = String(n.kind);
    it.__drop = `the element "${n.kind}" is not supported, so it was left out.`;
    return it;
  }
  const stripUndef = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  /** the kind of value an expression gives, for its pattern: a field's class, else a guess */
  function kindOfExpr(src) {
    const m = /^\s*\$([FPV])\{([^}]+)\}\s*$/.exec(src || '');
    if (m?.[1] === 'F') return fieldKinds.get(m[2]) || 'any';
    if (m?.[1] === 'P') return paramKinds.get(m[2]) || 'any';
    if (m?.[1] === 'V') { const v = vars.get(m[2]); return v ? kindOf(v.attrs.class) : m[2].endsWith('_COUNT') || m[2] === 'PAGE_NUMBER' ? 'num' : 'any'; }
    return 'any';
  }
  /** hyperlinks, anchors and tooltips */
  function link(e, it, c) {
    const type = e.attrs.hyperlinkType || (kid(e, 'hyperlink')?.attrs.hyperlinkType);
    const ref = exprOf(e, 'hyperlinkReferenceExpression');
    const anchor = exprOf(e, 'hyperlinkAnchorExpression');
    const tip = exprOf(e, 'hyperlinkTooltipExpression');
    const name = exprOf(e, 'anchorNameExpression');
    if ((type === 'Reference' || (!type && ref)) && ref) it.Action = { Hyperlink: value(ref, it, c) };
    else if (type === 'LocalAnchor' && anchor) it.Action = { BookmarkLink: value(anchor, it, c) };
    else if (type && type !== 'None' && type !== 'NullHyperlink') (it.__notes ||= []).push(`its ${type} link is not converted.`);
    if (tip) it.ToolTip = value(tip, it, c);
    if (name) it.Bookmark = value(name, it, c);
    if (e.attrs.bookmarkLevel && name) it.Label = it.Bookmark;
  }

  /* ---------------------------------------------------------------- crosstabs */

  /**
   * A crosstab becomes a tablix with column groups, which rdlx.js maps to a ReportLeaf matrix: each row and column
   * group a dynamic member (its total, when it has one, a static member beside it), each value field of the base cell
   * a value. Inside the crosstab $V{group} is the bucket value and $V{measure} (and $V{measure_group_ALL}) the aggregate.
   */
  function crosstab(n, it, c) {
    const e = n.el;
    const run = kid(kid(kid(e, 'crosstabDataset'), 'dataset') || kid(e, 'dataset'), 'datasetRun');
    const R = runOf(run, it, c, false);
    return inSet(R, it.Name, () => crosstabOf(e, it, c, R.name));
  }
  function crosstabOf(e, it, c, ds) {
    const notes = (it.__notes ||= []);
    if (kids(e, 'crosstabParameter').length || kids(e, 'parameter').length) notes.push('its crosstab parameters are read as report parameters.');
    // an untrusted file: only what the matrix can show is expanded (8 group levels a side, 16 measures): the measure × group
    // totals below stay small whatever the file holds
    const allRows = kids(e, 'rowGroup'), allCols = kids(e, 'columnGroup'), allMs = kids(e, 'measure');
    const rowGs = allRows.slice(0, 8), colGs = allCols.slice(0, 8), measures = allMs.slice(0, 16);
    if (allRows.length > 8 || allCols.length > 8) notes.push('it has more than 8 levels of groups on a side; the deeper levels are left out.');
    if (allMs.length > 16) notes.push(`it has ${allMs.length} measures; the first 16 are kept.`);
    const contentsOf = (x) => kid(x, 'cellContents') || kid(x, 'contents') || x;
    const cells = kids(e, 'crosstabCell').concat(kids(e, 'cell'));
    const saved = xtab;
    xtab = new Map();
    const cc = { ...c, inDetail: false, chart: true, depth: (c.depth || 0) + 1 };
    try {
      for (const g of [...rowGs, ...colGs]) {
        const b = exprOf(kid(g, 'bucket'), 'bucketExpression', 'expression');
        if (b) { try { xtab.set(g.attrs.name, sub(b, cc, 0)); } catch (er) { if (!(er instanceof Untranslatable)) throw er; notes.push(`the group "${g.attrs.name}" uses ${er.message}, so its rows are not split by it (one bucket).`); } }
      }
      for (const m of measures) {
        const calc = m.attrs.calculation || 'Nothing', agg = CALC[calc] || (calc === 'Nothing' ? 'First' : null);
        if (!agg) { notes.push(`the measure "${m.attrs.name}" uses the ${calc} calculation, which ReportLeaf has not; it shows the sum.`); }
        if (m.attrs.percentageOf || m.attrs.percentageType === 'GrandTotal') notes.push(`the measure "${m.attrs.name}" is a percentage of the total in JasperReports; here it shows the value.`);
        const src = exprOf(m, 'measureExpression', 'expression');
        if (!src) continue;
        let v;
        try {
          // the measure's class decides how it prints: an Integer sum has no ".0" (and an Integer average is cut to a whole number)
          const whole = integral(m.attrs.class), s = `${agg || 'Sum'}(${sub(src, cc, 0).s})`;
          v = { s: whole && agg === 'Avg' ? `Fix(${s})` : s, t: agg === 'First' ? kindOf(m.attrs.class) : 'num', p: 9, i: whole || agg === 'Count' || agg === 'CountDistinct' };
        } catch (er) { if (!(er instanceof Untranslatable)) throw er; notes.push(`the measure "${m.attrs.name}" uses ${er.message}, so it is left out.`); continue; }
        xtab.set(m.attrs.name, v);
        for (const g of [...rowGs, ...colGs]) xtab.set(`${m.attrs.name}_${g.attrs.name}_ALL`, v); // a total: the same formula over the total's rows
      }
      let extra = 0;
      /** the text items of a cell's contents (the rest are counted as not shown), its background on each */
      const texts = (x) => {
        if (!x) return [];
        const ct = contentsOf(x);
        const all = items(ct, cc);
        const t = all.filter(i => i.Type === 'textbox');
        extra += all.length - t.length;
        // the cell's own colours and borders, or those of its style; a colour without mode Opaque is not painted
        const ca = withOwn(ct.attrs.style ? styleAttrs(ct.attrs.style) : {}, { ...normAttrs(ct.attrs), ...boxAttrs(kid(ct, 'box')) });
        const bg = ca.mode === 'Opaque' && (ca.backcolor || '#FFFFFF'), own = rdlxStyle({ ...ca, mode: 'Transparent', __cond: undefined }, 'frame', it, cc);
        if (ca.__cond?.length) notes.push('a cell of it has a conditional style, which is left out.');
        for (const i of t) {
          i.Style ||= {};
          i.__behind = bg || 'Transparent'; // what shows when a condition hides the text and its own background
          if (bg && (!i.Style.BackgroundColor || i.Style.BackgroundColor === 'Transparent')) i.Style.BackgroundColor = bg;
          for (const k of ['Border', 'TopBorder', 'LeftBorder', 'BottomBorder', 'RightBorder']) if (own[k]) i.Style[k] ??= own[k];
          i.Style.TextAlign ??= 'Left';
          i.Style.VerticalAlign ??= 'Top';
        }
        return t;
      };
      const cellOf = (rg, cg) => cells.find(x => (x.attrs.rowTotalGroup || null) === rg && (x.attrs.columnTotalGroup || null) === cg);
      const base = cellOf(null, null);
      // left to right, then down: the order of the elements in the file says nothing
      const across = (list) => [...list].sort((p, q) => parseFloat(p.Left) - parseFloat(q.Left) || parseFloat(p.Top) - parseFloat(q.Top));
      const values = across(texts(base));
      if (!values.length) { it.Type = 'crosstab'; it.__drop = 'the crosstab has no value cell, so it was left out.'; return it; }
      const unused = new Map(); // header texts the matrix has no place for
      const words = (i) => String(i.Value ?? '').replace(/^="?|"$/g, '').trim();
      const literal = (i) => { const s = String(i.Value ?? '').trim(); return !s.startsWith('='); };
      const headerEl = (g, which) => kid(g, which === 'row' ? 'crosstabRowHeader' : 'crosstabColumnHeader') || kid(g, 'header');
      /** The text of a group's header that shows the group's value; the others may head the value columns. */
      const header = (g, which) => {
        const list = across(texts(headerEl(g, which))), el = contentsOf(headerEl(g, which) || g);
        for (const i of list) unused.set(i, true);
        const own = new RegExp(`\\$V\\{${String(g.attrs.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\}`);
        const src = new Map(elementsOf(el).map(x => [x.pos, exprOf(x, 'expression', 'textFieldExpression') || '']));
        const wide = (i) => values.filter(v => Math.min(parseFloat(v.Left) + parseFloat(v.Width), parseFloat(i.Left) + parseFloat(i.Width)) - Math.max(parseFloat(v.Left), parseFloat(i.Left)) > 0.5 * parseFloat(v.Width)).length > 1;
        let hit = list.find(i => own.test(src.get(i.__pos) || '')) || list.find(i => !literal(i)) || list.find(wide); // (a text over several value columns heads them all)
        const last = which === 'column' && g === colGs[colGs.length - 1] && values.length > 1; // over several values its texts head the value columns
        if (!hit && !(last && list.length)) hit = list[0];
        if (last) for (const i of list) if (i !== hit) labels.push(i);
        if (hit) { unused.delete(hit); return literal(hit) ? { ...hit, Value: `="${String(hit.Value).replace(/"/g, '""')}"` } : hit; }
        return { Type: 'textbox', Name: `${g.attrs.name}_header`, Value: '=""', __noRow: last && list.length > 0 }; // it shows nothing in JasperReports: the bucket's value is not printed either
      };
      const labels = [];
      const totalHeader = (g, which) => {
        const list = texts(kid(g, which === 'row' ? 'crosstabTotalRowHeader' : 'crosstabTotalColumnHeader') || kid(g, 'totalHeader'));
        const hit = list.find(literal) || list[0];
        for (const i of list) if (i !== hit) unused.set(i, true);
        return hit;
      };
      /** A group's total with no room (cells of height or width 0): JasperReports prints none. */
      const flat = (g, which) => { const own = cells.filter(x => x.attrs[which === 'row' ? 'rowTotalGroup' : 'columnTotalGroup'] === g.attrs.name); return own.length > 0 && own.every(x => Number(x.attrs[which === 'row' ? 'height' : 'width']) === 0); };
      const group = (g, which) => {
        const key = xtab.get(g.attrs.name), tp = flat(g, which) ? 'None' : g.attrs.totalPosition;
        const given = which === 'row' ? g.attrs.width : g.attrs.height;
        return { name: g.attrs.name, key: key && '=' + key.s, desc: kid(g, 'bucket')?.attrs.order === 'Descending', size: pt(Number(given) || (which === 'row' ? (given === '0' ? 1 : 80) : 20)),
          header: header(g, which), total: tp === 'Start' ? 'before' : tp === 'End' ? 'after' : null, totalHeader: tp && tp !== 'None' ? totalHeader(g, which) : undefined };
      };
      const cache = new Map();
      const cellTexts = (rg, cg) => { const key = `${rg}|${cg}`; if (!cache.has(key)) { const x = cellOf(rg, cg); cache.set(key, x ? across(texts(x)) : values); } return cache.get(key); };
      const rows = rowGs.map(g => group(g, 'row')), columns = colGs.map(g => group(g, 'column'));
      // each value column: the header text over it, by position; else the measure its cell shows
      const taken = new Set();
      const labelOf = (v, k) => {
        const l = parseFloat(v.Left), r = l + parseFloat(v.Width);
        const over = (i) => Math.min(r, parseFloat(i.Left) + parseFloat(i.Width)) - Math.max(l, parseFloat(i.Left));
        const h = labels.filter(i => !taken.has(i) && over(i) > 0.5 * Math.min(parseFloat(v.Width), parseFloat(i.Width))).sort((p, q) => over(q) - over(p))[0];
        if (h) { taken.add(h); unused.delete(h); return { label: h.Value, header: h }; }
        const m = measures.find(x => { const y = xtab.get(x.attrs.name); return y && String(v.Value).includes(y.s); });
        if (values.length > 1) notes.push(`its value column ${k + 1} has no header text in the design; it is headed "${m?.attrs.name || `Value ${k + 1}`}" here.`);
        return { label: m?.attrs.name || `Value ${k + 1}` };
      };
      const widths = values.map(v => parseFloat(v.Width) || 0);
      const tx = crosstabTablix({
        dataSet: ds, repeatHeaders: !(e.attrs.isRepeatColumnHeaders === 'false' || e.attrs.repeatColumnHeaders === 'false'),
        rowHeight: pt(Number(base.attrs.height) || 16), columnWidth: pt(values.length > 1 ? widths.reduce((a, b) => Math.max(a, b), 0) || 60 : Number(base.attrs.width) || 60),
        rows, columns, values: values.map(labelOf), 
        cell: (r, cl, k) => { const t = cellTexts(r, cl); return t.find(i => i.Value === values[k].Value) || (t.length === values.length ? t[k] : null) || t[0] || values[k]; },
        cornerAt: Math.max(0, rowGs.findIndex(g => g.attrs.width !== '0')),
        corner: texts(kid(e, 'crosstabHeaderCell') || kid(e, 'headerCell'))[0],
      });
      if (values.length === 1) for (const i of labels) if (!taken.has(i)) unused.set(i, true); // one value has no heading in a matrix
      if (unused.size) notes.push(`${unused.size === 1 ? 'a text' : `${unused.size} texts`} of its headers ${unused.size === 1 ? 'is' : 'are'} not shown (a matrix has one text per header): ${[...unused.keys()].slice(0, 6).map(i => `"${words(i).slice(0, 60)}"`).join(', ')}${unused.size > 6 ? ', …' : ''}.`);
      if (extra) notes.push(`${extra} shapes or other elements in its cells are not shown: a ReportLeaf matrix shows group headers, values and totals.`);
      Object.assign(it, tx, { Name: it.Name, __sumZero: true, __notes: [...notes, ...tx.__notes] });
      return it;
    } finally { xtab = saved; }
  }

  /* ---------------------------------------------------------------- charts */

  const CHART_TYPES = {
    pie: 'pie', pie3D: 'pie', bar: 'column', bar3D: 'column', stackedBar: 'column', stackedBar3D: 'column', line: 'line', area: 'area',
    stackedArea: 'area', xyArea: 'area', xyBar: 'column', xyLine: 'line', timeSeries: 'line', scatter: 'scatter', bubble: 'bubble',
    meter: 'gauge', thermometer: 'gauge', candlestick: 'candlestick', highLow: 'ohlc', gantt: 'gantt',
  };
  const pwExpr = (vbExpr) => { const r = translateExpression(`=${vbExpr}`, {}); return r.ok ? r.value : undefined; };
  function chart(n, it, c) {
    const e = n.el, type = n.chartType;
    it.Type = 'rectangle';
    it.ReportItems = [];
    const pwType = CHART_TYPES[type];
    if (!pwType) { it.__drop = `a ${type} chart has no ReportLeaf equivalent, so it was left out.`; return it; }
    const key = `pwchart§${charts.size + 1}`;
    const chartName = it.Name;
    it.Name = key;
    const plotEl = e.children.find(x => /Plot$/.test(x.name)) || kid(e, 'plot');
    const plot = { ...(kid(plotEl, 'plot')?.attrs || {}), ...(plotEl?.attrs || {}) };
    // the dataset: JR6 <pieDataset>/<categoryDataset>… with <dataset>, JR7 <dataset kind="…">
    const dsEl = e.children.find(x => /Dataset$/.test(x.name)) || kid(e, 'dataset');
    const inner = kid(dsEl, 'dataset') || dsEl;
    const run = kid(inner, 'datasetRun');
    const R = runOf(run, it, c, false);
    return inSet(R, chartName, () => chartOf(e, it, { type, pwType, key, chartName, plot, dsEl, dataSet: R.name }));
  }
  function chartOf(e, it, { type, pwType, key, chartName, plot, dsEl, dataSet }) {
    const seriesEls = dsEl ? dsEl.children.filter(x => /^(categorySeries|xySeries|xyzSeries|timeSeries|timePeriodSeries|ganttSeries|series)$/.test(x.name)) : [];
    if (!seriesEls.length && dsEl) seriesEls.push(dsEl); // a pie: key and value on the dataset itself
    const cc = { chart: true };
    const conv = (src, what) => {
      if (src == null) return undefined;
      try { const x = pwExpr(vb(src, cc)); if (x === undefined) throw new Untranslatable(what); return x; } catch (er) {
        if (!(er instanceof Untranslatable)) throw er;
        (it.__notes ||= []).push(`the chart's ${what} uses ${er.message}, so it is left out.`);
        return undefined;
      }
    };
    /** @type {Record<string, any>} */
    const out = { type: 'chart', name: chartName, chartType: pwType, dataSet, series: [], legend: e.attrs.isShowLegend === 'false' || e.attrs.showLegend === 'false' || kid(e, 'chart')?.attrs.isShowLegend === 'false' ? 'none' : 'bottom' };
    const lg = kid(kid(e, 'chart'), 'chartLegend') || kid(e, 'chartLegend') || kid(e, 'legend');
    const at = lg?.attrs.position || kid(e, 'chart')?.attrs.legendPosition || e.attrs.legendPosition;
    if (out.legend !== 'none' && at && at !== 'Bottom') (it.__notes ||= []).push(`its legend is at the ${at.toLowerCase()} in JasperReports; here it is under the chart.`);
    if (pwType === 'pie') {
      // JFreeChart labels each slice outside the pie: {0} the key, {1} the value, {2} the percentage; the key alone by default
      const lf = plot.labelFormat || '{0}', lf2 = plot.legendLabelFormat;
      if ((plot.isShowLabels ?? plot.showLabels) === 'false') out.showValues = false;
      else {
        out.labelTemplate = lf.replace(/\{([012])\}/g, (_, k) => ['{category}', '{value}', '{percent}'][k]);
        out.labelPosition = 'outside';
        if (/\{value\}/.test(out.labelTemplate)) out.valueFormat = '#,##0.###'; // Java's default number format
        if (/\{3\}/.test(lf)) { out.labelTemplate = out.labelTemplate.replace(/\{3\}/g, ''); (it.__notes ||= []).push(`its slice labels ("${lf.slice(0, 60)}") show the total too; ReportLeaf leaves the total out.`); }
      }
      if (lf2 && lf2 !== '{0}' && out.legend !== 'none') (it.__notes ||= []).push(`its legend shows "${lf2.slice(0, 60)}" ({1} the value, {2} the percentage) in JasperReports; here it shows the names.`);
    }
    if (/^stacked/.test(type)) out.stacked = true;
    if ((type === 'bar' || type === 'bar3D' || type === 'stackedBar' || type === 'stackedBar3D') && /Horizontal/i.test(plot.orientation || '')) out.chartType = 'bar';
    if (/3D/.test(type)) (it.__notes ||= []).push('it is a 3D chart in JasperReports; ReportLeaf draws it flat.');
    const title = exprOf(kid(kid(e, 'chart'), 'chartTitle'), 'titleExpression') ?? exprOf(e, 'titleExpression');
    if (title) { const t = /^\s*"([^"]*)"\s*$/.exec(title); out.title = t ? t[1] : conv(title, 'title') ?? ''; }
    let category, groupBy;
    for (const s of seriesEls) {
      const catSrc = exprOf(s, 'categoryExpression', 'keyExpression', 'xValueExpression', 'timePeriodExpression', 'taskExpression');
      const valSrc = exprOf(s, 'valueExpression', 'yValueExpression', 'closeExpression');
      const serSrc = exprOf(s, 'seriesExpression');
      if (catSrc != null && category == null) category = conv(catSrc, 'category');
      if (valSrc == null) continue;
      let v;
      try {
        const raw = vb(valSrc, cc);
        v = pwExpr(/\b(Sum|Count|CountDistinct|Avg|Min|Max|StDev|Var|First)\(/.test(raw) ? raw : `Sum(${raw})`);
      } catch (er) { if (!(er instanceof Untranslatable)) throw er; (it.__notes ||= []).push(`a series value uses ${er.message}, so that series is left out.`); }
      if (v === undefined) continue;
      const lit = serSrc != null ? /^\s*"([^"]*)"\s*$/.exec(serSrc) : null;
      if (serSrc != null && !lit) { groupBy ??= conv(serSrc, 'series'); }
      out.series.push({ name: lit ? lit[1] : `Series${out.series.length + 1}`, value: v });
      if (pwType === 'bubble') { const z = exprOf(s, 'zValueExpression'); if (z) out.series[out.series.length - 1].size = conv(z, 'bubble size'); }
    }
    if (pwType === 'gauge') {
      const val = exprOf(dsEl, 'valueExpression') ?? exprOf(kid(dsEl, 'valueDataset'), 'valueExpression', 'expression');
      if (val) { const v = conv(val, 'value'); if (v !== undefined) out.series = [{ name: 'Value', value: v }]; }
    }
    if (category !== undefined) {
      if (pwType === 'scatter' || pwType === 'bubble') out.xValue = category;
      else out.category = category;
      if (/^(timeSeries|xyLine|xyArea|xyBar)$/.test(type)) out.categorySort = 'asc';
    }
    if (groupBy !== undefined && out.series.length === 1) out.seriesGroup = groupBy;
    if (!out.series.length) (it.__notes ||= []).push('no series of the chart could be converted, so it is empty.');
    if (/candlestick|highLow|gantt/.test(type)) (it.__notes ||= []).push(`its ${type} values are read as one series; check the chart.`);
    charts.set(key, out);
    return it;
  }

  /* ---------------------------------------------------------------- data set runs: a component's own rows */

  /** @type {Map<string, any>} data sets by name, in the order they are needed: { sd, key, bind, relation?, blank?, main?, by } */
  const runs = new Map();
  const subNodes = kids(root, 'subDataset').concat(kids(root, 'dataset')).filter(d => d.attrs.name); // 7.x: <dataset name>
  const subSets = new Map(subNodes.map(d => [d.attrs.name, d]));
  const only = (src, k) => new RegExp(`^\\s*\\$${k}\\{([^}]+)\\}\\s*$`).exec(src || '')?.[1];
  const literalOf = (src) => { const m = /^\s*(?:new\s+(?:java\.\w+\.)?\w+\s*\(\s*)?(?:"([^"\\]*)"|(-?\d+(?:\.\d+)?)[dDfFlL]?)\s*\)?\s*$/.exec(src || ''); return m ? m[1] ?? Number(m[2]) : undefined; };
  const reEsc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /**
   * What a component passes for each parameter of its data set: { param } (a report parameter), { lit } (a constant),
   * { map } (all parameters), { row } (a value of the row around it), { expr } or null (nothing).
   */
  function bindingsOf(sd, run) {
    const given = new Map(kids(run, 'datasetParameter').concat(kids(run, 'parameter')).map(p => [p.attrs.name, exprOf(p, 'datasetParameterExpression', 'expression')]));
    const mapAll = only(exprOf(run, 'parametersMapExpression'), 'P') === 'REPORT_PARAMETERS_MAP';
    const own = new Map(kids(sd, 'parameter').map(p => [p.attrs.name, p]));
    const known = (n) => params.some(p => p.attrs.name === n);
    const out = new Map();
    const fromMap = (src) => /^\s*(?:\([\w.]+\)\s*)?\$P\{([^}]+)\}\.get\(\s*"([^"]+)"\s*\)\s*$/.exec(src || '');
    const read = (n, depth) => {
      if (out.has(n)) return out.get(n);
      let v = null;
      const src = given.get(n);
      if (src != null) {
        const p = only(src, 'P'), l = literalOf(src), got = fromMap(src);
        v = p === 'REPORT_PARAMETERS_MAP' ? { map: true } : p ? { param: p } : got?.[1] === 'REPORT_PARAMETERS_MAP' ? { param: got[2] } : l !== undefined ? { lit: l } : /\$[FV]\{/.test(src) ? { row: src } : { expr: src };
      } else if (mapAll && known(n)) v = { param: n };
      else if (depth < 8) {
        const d = exprOf(own.get(n), 'defaultValueExpression'), l = literalOf(d), q = only(d, 'P'), got = fromMap(d);
        if (l !== undefined) v = { lit: l };
        else if (got && read(got[1], depth + 1)?.map) v = { param: got[2] };
        else if (q && q !== n) v = read(q, depth + 1);
        else if (d) v = { expr: d };
      }
      out.set(n, v);
      return v;
    };
    for (const n of own.keys()) read(n, 0);
    for (const n of given.keys()) read(n, 0);
    return out;
  }
  const ROW_BANDS = new Set(['detail', 'gh', 'gf']);
  /** The collection a data source expression wraps: new JRBeanCollectionDataSource((List)$F{x}, false) → $F{x}. */
  const wrapped = (ds) => {
    const m = /^new\s+[\w.]*(?:JRBeanCollection|JRBeanArray|JRMapCollection|JRMapArray)DataSource\s*\(([\s\S]*)\)$/.exec(ds);
    return /^\s*(?:\(\s*)?(?:\([\w.<>?, ]+\)\s*)?(\$[FP]\{[^}]+\})\s*\)?\s*(?:,\s*(?:true|false)\s*)?$/.exec(m ? m[1] : ds)?.[1] ?? '';
  };
  /**
   * The ReportLeaf data set of a component's datasetRun. A data set runs once in ReportLeaf, so each distinct set of
   * values passed to it is a data set of its own; rows held by a field (a collection of beans) are a nested data set;
   * a value of the row around it filters the component's rows where the query allows it.
   * filters: can the component filter its rows by the row around it (a table, a list)?
   */
  function runOf(run, it, c, filters) {
    const say = (m) => (it.__notes ||= []).push(m), tell = (m) => (it.__info ||= []).push(m);
    const name = run?.attrs.subDataset, sd = subSets.get(name);
    if (!run || !name || !sd) { if (name) say(`its data set "${name}" is not in the file, so it shows no rows.`); return { name: name || MAIN, perRow: false }; }
    const bind = bindingsOf(sd, run);
    /** @type {any} */
    const R = { sd, bind, by: [] };
    const ds = exprOf(run, 'dataSourceExpression')?.trim() || '';
    const field = only(wrapped(ds), 'F'), blank = /^new\s+[\w.]*JREmptyDataSource\s*\(\s*(\d*)\s*\)$/.exec(ds);
    if (field) {
      R.relation = { parent: curSet, path: /^[A-Za-z_]\w*$/.test(field) ? `$.${field}` : `$['${field.replace(/'/g, '')}']` };
      tell(`its rows are the list in the field "${field}" of the row around it (a nested data set), so the data holds them there.`);
    } else if (blank) R.blank = Math.min(1000, Number(blank[1] || 1));
    else if (only(ds, 'P') === 'REPORT_DATA_SOURCE') { R.main = true; tell("it reads the report's own data source; JasperReports reads those rows once, here the report and it both read all of them."); }
    else if (ds) tell(`its rows come from Java code (${ds.slice(0, 120)}); give them to its data source in ReportLeaf.`);
    /** @type {any[]} */
    const by = [];
    for (const [p, b] of bind) {
      if (!b?.row || !queryUses(sd, p)) continue;
      const col = filters && ROW_BANDS.has(c.band) && !field && correlated(queryOf(sd)?.text || '', p);
      let v;
      if (col) { try { v = translateExpression(`=${vb(b.row, c)}`, { fields: 'Parent' }); } catch (e) { if (!(e instanceof Untranslatable)) throw e; } }
      if (col && v?.ok) {
        R.by.push({ p, col });
        by.push({ expr: `=Fields.${safeName(col.name)}`, op: '=', value: v.value });
        tell(`JasperReports runs its query once per row, with ${p} = ${b.row.trim()}. Here the query runs once: the condition on ${p} is taken out, it also selects ${col.ref}, and the rows are filtered by it.`);
      } else say(`JasperReports runs its data set "${name}" once per row, with ${p} = ${b.row.trim().slice(0, 120)}; ReportLeaf runs a data set once, so it shows the same rows every time and @${safeName(p)} has no value. Select that column in the query, drop the condition and filter by it.`);
    }
    if (by.length) it.__parentFilters = by;
    const perRow = !!field || by.length > 0;
    R.key = JSON.stringify([[...bind].filter(([p]) => queryUses(sd, p)), R.relation, R.blank, R.main, R.by]);
    for (const [k, x] of runs) if (x.sd === sd && x.key === R.key) return { name: k, sd, bind, perRow };
    let nm = name, k = 2;
    while (runs.has(nm) || (nm !== name && subSets.has(nm)) || nm === MAIN) nm = `${name}_${k++}`;
    runs.set(nm, R);
    if (nm !== name) tell(`its data set is "${nm}": "${name}" with the values passed here.`);
    return { name: nm, sd, bind, perRow };
  }
  const queryOf = (ds) => kid(ds, 'queryString') || kid(ds, 'query');
  const queryUses = (sd, p) => new RegExp(`\\$P!?\\{${reEsc(p)}\\}|\\$X\\{[^}]*\\b${reEsc(p)}\\s*\\}`).test(queryOf(sd)?.text || '');
  /**
   * A query with one plain condition column = $P{p}: the condition to take out and the column to select.
   * null for anything the change could alter (grouping, limits, OR, subqueries…).
   */
  function correlated(sql, p) {
    if (/\b(union|group\s+by|distinct|having|limit|top|fetch|offset|with|over|or|intersect|except|minus|rownum)\b|--|\/\*|\b(count|sum|min|max|avg)\s*\(/i.test(sql) || (sql.match(/\bselect\b/gi) || []).length !== 1 || !/^\s*select\s/i.test(sql)) return null;
    const m = new RegExp(`\\b(where|and)(\\s+)((?:\\w+\\.)?(\\w+))\\s*=\\s*\\$P\\{${reEsc(p)}\\}(?=\\s*(?:$|;|and\\b|order\\s+by\\b))`, 'i').exec(sql);
    if (!m || sql.split(`$P{${p}}`).length !== 2 || !/\bwhere\b/i.test(sql.slice(0, m.index + 5))) return null;
    const before = sql.slice(0, m.index);
    if ((before.match(/\(/g) || []).length !== (before.match(/\)/g) || []).length || (before.match(/'/g) || []).length % 2) return null;
    return { ref: m[3], name: m[4], cond: m[0], as: `${m[1]}${m[2]}1 = 1` };
  }
  /** Convert with a sub data set's fields, variables, groups and parameters. */
  function inSet(R, scope, fn) {
    if (!R.sd) return fn();
    const saved = [fieldKinds, ints, vars, groups, groupNames, keysVb, curSet, region, paramOf];
    fieldKinds = new Map(); ints = new Set([...ints].filter(x => x.startsWith('P:')));
    for (const f of kids(R.sd, 'field')) { fieldKinds.set(f.attrs.name, kindOf(f.attrs.class)); if (integral(f.attrs.class)) ints.add(`F:${f.attrs.name}`); }
    vars = new Map(kids(R.sd, 'variable').map(v => [v.attrs.name, v]));
    groups = kids(R.sd, 'group'); groupNames = new Set(groups.map(g => g.attrs.name));
    keysVb = undefined; curSet = R.name; region = scope;
    const reading = new Set();
    /** The report's own parameter, whatever the sub data set calls it. */
    const report = (n) => { const was = paramOf; paramOf = null; try { return paramRef(n); } finally { paramOf = was; } };
    paramOf = (n) => {
      if (n.startsWith('REPORT_') || !R.bind.has(n)) return null;
      const b = R.bind.get(n);
      if (b?.param) return report(b.param);
      if (b?.lit !== undefined) return typeof b.lit === 'number' ? { s: String(b.lit), t: 'num', p: 9, i: Number.isInteger(b.lit) } : { s: `"${b.lit}"`, t: 'str', p: 9 };
      if (b?.expr && !reading.has(n)) { reading.add(n); try { return sub(b.expr, {}, 0); } finally { reading.delete(n); } }
      throw new Untranslatable(b?.row ? `the parameter ${n}, which holds ${b.row.trim().slice(0, 80)} of the row around it` : `the parameter ${n} of the data set "${R.name}", which nothing sets`);
    };
    try { return fn(); } finally { [fieldKinds, ints, vars, groups, groupNames, keysVb, curSet, region, paramOf] = saved; }
  }

  /* ---------------------------------------------------------------- components: tables, lists, barcodes */

  const SIDES = ['Top', 'Left', 'Bottom', 'Right'];
  const side = (st, k) => st[`${k}Border`] ?? st.Border;
  const isGroupCol = (e) => e.name === 'columnGroup' || (e.name === 'column' && e.attrs.kind === 'group');
  const total = (list) => list.reduce((t, x) => t + x, 0);
  /**
   * A table component → an RDLX table. Its columns are a tree (column groups hold columns); each part of the table is a
   * grid of the tree's cells: a group's header stands over its columns, its footer under them.
   */
  function tableComponent(comp, n, it, c) {
    const R = runOf(kid(comp, 'datasetRun'), it, c, true);
    const name = it.Name, say = (m) => { if (!(it.__notes ||= []).includes(m)) it.__notes.push(m); }, tell = (m) => (it.__info ||= []).push(m);
    /** @type {{ width: number, path: any[] }[]} */
    const leaves = [];
    const walk = (e, path) => {
      if (path.length > 16) throw new Untranslatable('column groups nested more than 16 deep');
      for (const col of e.children) {
        if (isGroupCol(col)) walk(col, path.concat(col));
        else if (col.name === 'column') leaves.push({ width: Number(col.attrs.width) || 0, path: path.concat(col) });
      }
    };
    walk(comp, []);
    if (leaves.length > 512) throw new Untranslatable(`a table of ${leaves.length} columns`);
    it.Type = 'table';
    if (!leaves.length) { it.__drop = 'the table has no columns, so it was left out.'; return it; }
    return inSet(R, name, () => tableParts(comp, n, it, { ...c, page: false, when: undefined, table: true, perRow: R.perRow, depth: (c.depth || 0) + 1 }, { R, leaves, name, say, tell }));
  }
  /** One table cell: its text, or a box with its elements. */
  function tableCell(el, w, h, cc, Name, say) {
    const holder = {}, style = el.attrs.style;
    if (style && !styles.has(style)) say(`a cell's style "${style}" is not in the file (a style template?), so it has the default style.`);
    const all = rdlxStyle(withOwn(style ? styleAttrs(style) : {}, boxAttrs(kid(el, 'box'))), 'cell', holder, cc);
    const its = items(el, cc);
    for (const i of its) delete i.__blank;
    for (const m of holder.__notes || []) say(`a cell: ${m}`);
    const P = (k) => parseFloat(all[`Padding${k}`]) || 0;
    /** @type {Record<string, any>} */
    const look = { BackgroundColor: all.BackgroundColor, PaddingTop: '0pt', PaddingRight: '0pt', PaddingBottom: '0pt', PaddingLeft: '0pt' };
    for (const k of SIDES) look[`${k}Border`] = side(all, k);
    if (!its.length) return { Item: { __own: true, Type: 'textbox', Name, Value: '', Style: stripUndef(look) } };
    const one = its.length === 1 && its[0].Type === 'textbox' && !its[0].__drop && !its[0].Angle ? its[0] : null;
    if (!one) {
      const l = P('Left'), right = (o) => (o ? { ...o, X: pt((parseFloat(o.X) || 0) + l) } : o);
      const inside = its.map(i => { const o = shift(i, P('Top')); return l ? stripUndef({ ...o, Left: pt((parseFloat(o.Left) || 0) + l), StartPoint: right(o.StartPoint), EndPoint: right(o.EndPoint) }) : o; });
      return { CellStyle: stripUndef(look), Item: { __own: true, Type: 'rectangle', Name, Width: pt(w), Height: pt(h), ReportItems: inside } };
    }
    // the text's place in the cell becomes the cell's padding; the cell's lines win over the text's
    const st = { ...one.Style }, tp = (k) => parseFloat(st[`Padding${k}`]) || 0, up = (v) => pt(Math.max(0, Math.round(v * 100) / 100));
    const x = parseFloat(one.Left) || 0, y = parseFloat(one.Top) || 0, tw = parseFloat(one.Width) || w, th = parseFloat(one.Height) || h;
    const own = { ...st, PaddingLeft: up(P('Left') + x + tp('Left')), PaddingTop: up(P('Top') + y + tp('Top')), PaddingRight: up(w - P('Left') - x - tw + tp('Right')), PaddingBottom: up(h - P('Top') - y - th + tp('Bottom')), BackgroundColor: st.BackgroundColor ?? all.BackgroundColor };
    for (const k of SIDES) { const b = side(all, k); own[`${k}Border`] = b && b.Style !== 'None' ? b : side(st, k) ?? b; }
    delete own.Border;
    one.Style = stripUndef(own);
    one.__behind = all.BackgroundColor || 'Transparent';
    return { Item: one };
  }
  function tableParts(comp, n, it, tc, { R, leaves, name, say, tell }) {
    let cellNo = 0;
    /** The rows of one part of the table. pick: a column's (or column group's) cell in it. */
    const grid = (pick, cc, footer) => {
      const seen = new Map(); // a column or column group → where its cell stands: { el, r (row), k (column), rs, cs }
      let rows = 0;
      leaves.forEach((leaf, k) => {
        let r = 0;
        for (const node of leaf.path) {
          let p = seen.get(node);
          if (p) p.cs = k - p.k + 1;
          else {
            const el = pick(node);
            if (!el) continue;
            p = { el, r, k, cs: 1, rs: Math.min(32, Math.max(1, Math.floor(Number(el.attrs.rowSpan)) || 1)) };
            seen.set(node, p);
          }
          r = p.r + p.rs;
        }
        rows = Math.max(rows, r);
      });
      const placed = [...seen.values()], H = new Array(rows).fill(0), tall = (p) => Number(p.el.attrs.height) || 0;
      if (footer) for (const p of placed) p.r = rows - p.r - p.rs;
      for (const p of placed) if (p.rs === 1) H[p.r] = Math.max(H[p.r], tall(p));
      for (const p of placed) if (p.rs > 1) { // the height a cell over several rows still needs: its empty rows, else its last one
        const span = H.slice(p.r, p.r + p.rs), left = tall(p) - total(span), open = span.filter(x => !x).length;
        if (left > 0.01) for (let i = p.r; i < p.r + p.rs; i++) if (open ? !H[i] : i === p.r + p.rs - 1) H[i] += left / (open || 1);
      }
      const out = H.map(h => ({ Height: pt(h), TableCells: new Array(leaves.length).fill(null) }));
      for (const p of placed) {
        const w = total(leaves.slice(p.k, p.k + p.cs).map(l => l.width)), h = total(H.slice(p.r, p.r + p.rs));
        out[p.r].TableCells[p.k] = { ...tableCell(p.el, w, h, cc, `${name}_Cell${++cellNo}`, say), ColSpan: p.cs, RowSpan: p.rs };
      }
      return out;
    };
    const part = (nm) => (node) => kid(node, nm);
    const ofGroup = (nm, g) => (node) => { const x = kids(node, nm).find(y => y.attrs.groupName === g || kid(y, 'groupName')?.text.trim() === g); return x && (kid(x, 'cell') || x); };
    it.__cells = true;
    it.DataSetName = R.name;
    const wide = total(leaves.map(l => l.width)), room = colW - (parseFloat(it.Left) || 0);
    it.Width = pt(wide);
    if (tc.depth === 1 && wide > room + 1 && wide <= room * 1.1) { it.__shrink = true; tell(`it is ${Math.round((wide - room) * 10) / 10}pt wider than the page has room for; its columns are narrowed to fit.`); }
    it.TableColumns = leaves.map(l => {
      const when = l.path.map(x => exprOf(x, 'printWhenExpression')).filter(Boolean).map(x => setting(x, it, 'the condition that prints a column', { band: 'start', table: true })).filter(Boolean);
      return { Width: pt(l.width), ...(when.length ? { Visibility: { Hidden: `=${when.map(w => `Not (${w.slice(1)})`).join(' OrElse ')}` } } : {}) };
    });
    const top = grid(part('tableHeader'), { ...tc, band: 'start' }), heads = grid(part('columnHeader'), { ...tc, band: undefined });
    it.Header = { TableRows: top.concat(heads), RepeatOnNewPage: heads.length > 0 };
    if (top.length && heads.length) tell('its table header repeats on each page with the column headers; JasperReports prints it once.');
    it.TableGroups = groups.map((g, gi) => {
      /** @type {Record<string, any>} */
      const G = { Group: { Name: g.attrs.name, GroupExpressions: [] } };
      const key = exprOf(g, 'expression', 'groupExpression'), v = key && setting(key, it, `the group "${g.attrs.name}"`, { table: true });
      if (v) G.Group.GroupExpressions.push(v);
      G.Header = { TableRows: grid(ofGroup('groupHeader', g.attrs.name), { ...tc, band: 'gh', gi: gi + 1 }) };
      G.Footer = { TableRows: grid(ofGroup('groupFooter', g.attrs.name), { ...tc, band: 'gf', gi: gi + 1 }, true) };
      if (g.attrs.isStartNewPage === 'true' || g.attrs.startNewPage === 'true') G.Group.PageBreak = { BreakLocation: 'Between' };
      if (g.attrs.isReprintHeaderOnEachPage === 'true' || g.attrs.reprintHeaderOnEachPage === 'true') G.Header.RepeatOnNewPage = true;
      if (g.attrs.keepTogether === 'true') G.KeepTogether = true;
      return G;
    }).filter(G => G.Header.TableRows.length || G.Footer.TableRows.length || G.Group.PageBreak);
    if (it.TableGroups.length) tell('its groups collect all rows with the same key; JasperReports starts a new group at every change, which is the same when the rows are sorted by it.');
    it.Details = { TableRows: grid(part('detailCell'), { ...tc, band: 'detail', inDetail: true }) };
    const colFoot = grid(part('columnFooter'), { ...tc, band: 'end' }, true);
    it.Footer = { TableRows: colFoot.concat(grid(part('tableFooter'), { ...tc, band: 'end' }, true)) };
    if (colFoot.length) tell('its column footer is printed once, after the last row; JasperReports prints it on each page.');
    const none = comp.attrs.whenNoDataType, noData = kid(comp, 'noData');
    if (noData && none === 'NoDataCell') {
      const its = items(noData, { ...tc, band: 'start' }), t = its.filter(i => i.Type === 'textbox');
      if (t.length === 1) it.NoRowsMessage = t[0].Value;
      if (its.length !== 1 || !t.length) say(`its "no data" cell holds more than one text; ${t.length === 1 ? 'only the text is kept' : 'it is left out'}.`);
    } else if (noData) tell('its "no data" cell is not used in JasperReports either (whenNoDataType).');
    if (!/^(AllSectionsNoDetail|NoDataCell)$/.test(none || '')) {
      if (R.perRow) tell('JasperReports prints nothing of it for a row without data; here its headers print.');
      else { // a table without rows prints nothing in JasperReports
        const h = `CountRows("${R.name}") = 0`, was = it.Visibility?.Hidden;
        it.Visibility = { Hidden: typeof was === 'string' ? `=(${was.slice(1)}) OrElse ${h}` : `=${h}` };
      }
    }
    const frame = n.a.style ? styleAttrs(n.a.style) : {};
    if (Object.keys(frame).some(k => /pen$/i.test(k) && Number(frame[k].w ?? 1) > 0)) say('the border around the table as a whole is not drawn; its cells keep theirs.');
    return it;
  }

  function component(n, it, c) {
    const e = n.el;
    const comp = e.name === 'element' ? (kid(e, 'component') || e) : e.children.find(x => x.name !== 'reportElement');
    const kind = (comp?.attrs.kind || comp?.name || '').toLowerCase();
    if (kind === 'list') {
      const run = kid(comp, 'datasetRun');
      const contents = kid(comp, 'listContents') || kid(comp, 'contents') || comp;
      it.Type = 'list';
      const R = runOf(run, it, c, true);
      it.DataSetName = R.name;
      it.ReportItems = inSet(R, it.Name, () => items(contents, { ...c, page: false, inDetail: true, band: R.sd ? 'detail' : c.band, perRow: R.perRow, table: true, depth: (c.depth || 0) + 1 }));
      if (comp.attrs.printOrder === 'Horizontal') (it.__notes ||= []).push('its rows go across in JasperReports; here they go down.');
      return it;
    }
    if (kind === 'barbecue' || kind === 'barcode4j' || /^(code128|code39|ean13|ean8|upca|qrcode|datamatrix|pdf417|interleaved2of5|codabar|ean128)$/.test(kind)) {
      it.Type = 'barcode';
      const sym = (comp.attrs.type || kind).toLowerCase();
      it.Symbology = { code128: 'Code128', '128': 'Code128', code39: 'Code39', '3of9': 'Code39', ean13: 'EAN_13', ean8: 'EAN_8', upca: 'UPC_A', qrcode: 'QRCode', datamatrix: 'DataMatrix', pdf417: 'PDF417', ean128: 'GS1_128', int2of5: 'ITF14', interleaved2of5: 'ITF14' }[sym.replace(/[^a-z0-9]/g, '')] || 'Code128';
      it.Value = value(exprOf(comp, 'codeExpression', 'expression') ?? '', it, c);
      return it;
    }
    if (kind === 'table') return tableComponent(comp, n, it, c);
    it.Type = kind || 'component';
    it.__drop = `the component "${kind || '?'}" has no ReportLeaf equivalent, so it was left out.`;
    return it;
  }

  /* ---------------------------------------------------------------- bands */

  /** a section element's band (JR6 <title><band>, JR7 <title height>) and its height */
  const bandOf = (sec) => { if (!sec) return null; const b = kid(sec, 'band'); return b || sec; };
  const bandH = (b) => Number(b?.attrs.height) || 0;
  const box = (y, h, its, hidden) => ({ __own: true, Type: 'rectangle', Name: `Band${++seq}`, Left: '0pt', Top: pt(y), Width: pt(colW), Height: pt(h), ReportItems: its, ...(hidden ? { Visibility: { Hidden: hidden } } : {}) });
  const NO_HEIGHT = 0.01; // points: an item needs some height to be drawn
  /**
   * Parts stacked top to bottom: { h, items, hidden } (hidden: the condition that leaves the part out, with its space).
   * A part that can go takes no height in the design: what is below stands at its top and moves down by what it shows.
   * h: the height without the parts that can go; last: nothing follows the last part, so it keeps its place and height.
   */
  function pile(parts, last) {
    let y = 0, moving = false;
    const out = [];
    parts.forEach((p, k) => {
      if (p.hidden) {
        const end = last && k === parts.length - 1;
        out.push(end ? box(y, p.h, p.items, p.hidden) : box(y, NO_HEIGHT, [box(0, p.h, p.items)], p.hidden));
        moving = true;
        y += NO_HEIGHT;
        return;
      }
      if (moving) { if (p.h > 0) out.push(box(y, p.h, p.items)); else for (const i of p.items) out.push(shift(i, y)); } // a box keeps the space below its last item
      else for (const i of p.items) out.push(shift(i, y));
      y += p.h;
    });
    return { h: y, items: out };
  }
  /** A band's items by lines, when lines can go (isRemoveLineWhenBlank): [{ h, items, hidden }], else null. */
  function lines(its, h) {
    if (!its.some(i => i.__blank)) return null;
    const top = (i) => parseFloat(i.Top) || 0, bottom = (i) => top(i) + (parseFloat(i.Height) || 0);
    const parts = [];
    let at = 0, group = [], end = 0;
    const flush = () => {
      if (!group.length) return;
      const t = group.reduce((m, i) => Math.min(m, top(i)), Infinity);
      const goes = group.every(i => i.__blank);
      if (!goes) for (const i of group) if (i.__blank) (i.__notes ||= []).push('JasperReports removes its line when nothing on it prints; other items share the line, so here it stays.');
      const hidden = goes ? `=${group.map(i => `(${i.__blank})`).join(' AndAlso ')}` : undefined;
      if (t > at) parts.push({ h: t - at, items: [] });
      parts.push({ h: end - t, items: group.map(i => shift(i, -t)), hidden });
      at = end; group = [];
    };
    for (const i of [...its].sort((p, q) => top(p) - top(q))) {
      if (group.length && top(i) >= end - 0.01) flush();
      if (!group.length) end = 0;
      group.push(i); end = Math.max(end, bottom(i));
    }
    flush();
    if (h > at) parts.push({ h: h - at, items: [] });
    return parts;
  }
  /**
   * The bands of a section (detail, group header and footer can hold more than one) as one. A band whose
   * printWhenExpression is false takes no space; in the page header and footer, whose height is fixed, it leaves its space.
   */
  function stack(sec, c) {
    const bands = sec ? (kids(sec, 'band').length ? kids(sec, 'band') : [sec]) : [];
    const parts = bands.map(b => {
      partSeq = 0;
      const pw = exprOf(b, 'printWhenExpression');
      const holder = {}, v = pw ? setting(pw, holder, 'the condition that prints the band', c) : undefined;
      const its = items(b, v ? { ...c, when: `(${v.slice(1)})` } : c);
      const h = bandH(b) || partSeq * PART_H;
      const ls = c.page ? null : lines(its, h);
      const inner = ls ? pile(ls, false) : { h, items: its };
      for (const i of its) delete i.__blank;
      if (pw && !v) { const o = box(0, inner.h, inner.items); Object.assign(o, holder); return { h: inner.h, items: [o] }; }
      return { h: inner.h, items: inner.items, hidden: v && `=Not (${v.slice(1)})` };
    });
    if (!c.page) return { ...pile(parts, c.last), full: bands.reduce((t, b) => t + bandH(b), 0) };
    let y = 0;
    const out = [];
    for (const p of parts) {
      if (p.hidden) { const o = box(y, p.h, p.items, p.hidden); o.__info = ['its band leaves its space empty when it does not print.']; out.push(o); } else for (const i of p.items) out.push(shift(i, y));
      y += p.h;
    }
    return { h: y, items: out, full: y };
  }
  /** a copy of an item tree with fresh names (names are unique in a report) */
  const rename = (i) => ({ ...i, Name: `${i.Name}_1`, ...(Array.isArray(i.ReportItems) ? { ReportItems: i.ReportItems.map(rename) } : {}) });
  const shift = (i, dy) => {
    if (!dy) return i;
    const add = (v) => pt((parseFloat(v) || 0) + dy);
    const o = { ...i, Top: add(i.Top) };
    if (i.StartPoint) { o.StartPoint = { ...i.StartPoint, Y: add(i.StartPoint.Y) }; o.EndPoint = { ...i.EndPoint, Y: add(i.EndPoint.Y) }; }
    return o;
  };

  const pageW = Number(A.pageWidth) || 595, pageH = Number(A.pageHeight) || 842;
  const lm = Number(A.leftMargin ?? 20), rm = Number(A.rightMargin ?? 20), tm = Number(A.topMargin ?? 30), bm = Number(A.bottomMargin ?? 30);
  const colW = Number(A.columnWidth) || pageW - lm - rm;
  const cols = Number(A.columnCount) || 1;
  if (cols > 1) note(`The detail prints in ${cols} columns in JasperReports; it prints in ${cols} columns here too, filled down the page first.`);
  if (A.printOrder === 'Horizontal') note('Columns fill across in JasperReports; here they fill down.');

  const title = stack(kid(root, 'title'), { band: 'title' });
  const pageHeader = stack(kid(root, 'pageHeader'), { page: true });
  const colHeader = stack(kid(root, 'columnHeader'), { page: true });
  const colFooter = stack(kid(root, 'columnFooter'), { page: true });
  let pageFooter = stack(kid(root, 'pageFooter'), { page: true });
  if (kid(root, 'lastPageFooter')) {
    // the last page has a footer of its own in the place of the page footer: both are in the band, one shows
    const last = stack(kid(root, 'lastPageFooter'), { page: true }), h = Math.max(pageFooter.h, last.h);
    const IS_LAST = 'Globals!PageNumber = Globals!TotalPages';
    if (last.h > 0) {
      if (last.h > pageFooter.h) note(`The last page footer is ${last.h - pageFooter.h} points higher than the page footer; every page keeps that space.`);
      pageFooter = { h, full: h, items: [...(pageFooter.items.length ? [box(h - pageFooter.h, pageFooter.h, pageFooter.items, `=${IS_LAST}`)] : []), ...(last.items.length ? [box(h - last.h, last.h, last.items, `=Not (${IS_LAST})`)] : [])] };
    }
  }
  const summary = stack(kid(root, 'summary'), { band: 'summary', last: true });
  const detail = stack(kid(root, 'detail'), { inDetail: true, band: 'detail', last: true });
  for (const [k, what] of [['background', 'The background band (a watermark)'], ['noData', 'The "no data" band']]) if (kid(root, k) && bandH(bandOf(kid(root, k)))) note(`${what} is not converted.`);
  if (colHeader.items.length) note('The column header is printed at the top of every page, as part of the page header.');

  /** @type {any[]} */
  const Groups = groups.map((g, gi) => {
    const key = exprOf(g, 'expression', 'groupExpression');
    /** @type {Record<string, any>} */
    const G = { Group: { Name: g.attrs.name, GroupExpressions: [] } };
    if (key) {
      const v = setting(key, G, `The group "${g.attrs.name}"`, {});
      if (v) G.Group.GroupExpressions.push(v);
      for (const n of G.__notes || []) note(n);
    }
    const h = stack(kid(g, 'groupHeader'), { band: 'gh', gi: gi + 1 });
    const f = stack(kid(g, 'groupFooter'), { band: 'gf', gi: gi + 1, last: true });
    G.Header = { Height: pt(h.h), ReportItems: h.items };
    G.Footer = { Height: pt(f.h), ReportItems: f.items };
    if (g.attrs.isStartNewPage === 'true' || g.attrs.startNewPage === 'true') G.Group.PageBreak = { BreakLocation: 'Between' };
    if (g.attrs.isReprintHeaderOnEachPage === 'true' || g.attrs.reprintHeaderOnEachPage === 'true') G.Header.RepeatOnNewPage = true;
    if (g.attrs.keepTogether === 'true') G.KeepTogether = true;
    if (g.attrs.isStartNewColumn === 'true' || g.attrs.startNewColumn === 'true') note(`The group "${g.attrs.name}" starts a new column in JasperReports; here it does not.`);
    return G;
  });
  /** The sort fields of the report or of a sub data set: its rows are sorted before anything reads them. */
  const sortsOf = (ds) => kids(ds, 'sortField').map(s => {
    if (s.attrs.type === 'Variable') { note(`Rows are sorted by the variable ${s.attrs.name} in JasperReports; that sort is left out.`); return null; }
    return { Value: `=${fieldRef(s.attrs.name).s}`, Direction: s.attrs.order === 'Descending' ? 'Descending' : 'Ascending' };
  }).filter(Boolean);

  /** @type {any[]} */
  const body = [];
  let y = 0;
  for (const i of title.items) body.push(shift(i, y));
  y += title.h;
  const titleNewPage = A.isTitleNewPage === 'true' || A.titleNewPage === 'true';
  if (titleNewPage) body.push({ Type: 'rectangle', Name: `Break${++seq}`, Left: '0pt', Top: pt(y), Width: '0pt', Height: '0pt', PageBreakAtStart: true, ReportItems: [] });
  // Jasper prints the title above the page header on page 1: there the page and column headers follow the title in the
  // body (a copy), and the page header band starts on page 2
  const headFirst = title.full > 0 && !titleNewPage && pageHeader.h + colHeader.h > 0;
  if (headFirst) {
    const copy = (list, dy) => list.map(i => shift(rename(i), dy));
    body.push(...copy(pageHeader.items, y), ...copy(colHeader.items, y + pageHeader.h));
    y += pageHeader.h + colHeader.h;
  }
  const listH = detail.h + Groups.reduce((s, g) => s + (parseFloat(g.Header.Height) || 0) + (parseFloat(g.Footer.Height) || 0), 0);
  if (detail.items.length || Groups.length) {
    body.push({ Type: 'bandedlist', Name: DETAILS, DataSetName: MAIN, Left: '0pt', Top: pt(y), Width: pt(colW), Height: pt(listH),
      Details: { Height: pt(detail.h), ReportItems: detail.items }, Groups });
    y += listH;
  }
  const sumNewPage = A.isSummaryNewPage === 'true' || A.summaryNewPage === 'true';
  if (summary.items.length) {
    body.push({ Type: 'rectangle', Name: 'Summary', Left: '0pt', Top: pt(y), Width: pt(colW), Height: pt(summary.h), ReportItems: summary.items, ...(sumNewPage ? { PageBreakAtStart: true } : {}) });
    y += summary.h;
  }
  if (cols > 1 && Groups.length + detail.items.length === 0) note('Columns apply to the detail only.');

  /* ---------------------------------------------------------------- data sources and sets */

  const DataSources = [], DataSets = [];
  const addSet = (name, ds, R) => {
    const q = queryOf(R?.main ? root : ds);
    const ql = String(q?.attrs.language || 'sql').toLowerCase();
    const sql = q && q.text.trim() && (ql === 'sql' || ql === 'hql' || ql === 'plsql');
    const xpath = ql === 'xpath' || ql === 'xpath2'; // an XML data source: the query picks the rows, fieldDescription the fields
    const srcName = name === MAIN ? 'JasperDataSource' : `${name}Source`;
    /** @type {Record<string, any>} */
    const set = { Name: name, Fields: kids(ds, 'field').map(f => {
      const desc = txt(f, 'fieldDescription') ?? txt(f, 'description');
      const k = kindOf(f.attrs.class);
      // str too: an untyped field reads "" as null, and Java tests $F{s} == null strictly
      const t = { num: /Integer|Long|Short|Byte/.test(f.attrs.class || '') ? 'Integer' : 'Float', date: 'Date', bool: 'Boolean', str: 'String' }[k];
      return { Name: f.attrs.name, DataField: (!sql && desc ? desc.trim() : f.attrs.name) + (t ? `[${t}]` : '') };
    }), Query: { DataSourceName: srcName, CommandText: '' } };
    if (R?.relation) {
      set.Query.DataSourceName = '';
      set.Relation = R.relation;
    } else if (R?.blank != null) {
      DataSources.push({ Name: srcName, ConnectionProperties: { DataProvider: 'JSON', ConnectString: `jsondata=${JSON.stringify(Array.from({ length: R.blank }, () => ({})))}` } });
    } else if (R?.main && !sql && !xpath) {
      set.Query.DataSourceName = 'JasperDataSource';
    } else if (sql) {
      let text = q.text.trim();
      for (const { col } of R?.by || []) {
        text = text.replace(col.cond, () => col.as);
        if (set.Fields.some(f => f.Name.toLowerCase() === col.name.toLowerCase())) continue;
        text = text.replace(/^\s*select\s+/i, (m) => `${m}${col.ref}, `);
        set.Fields.push({ Name: col.name, DataField: col.name });
      }
      for (const [p, b] of R?.bind || []) {
        const here = `$P{${p}}`;
        if (!text.includes(here) || b?.row) continue;
        if (b?.param) text = text.split(here).join(`$P{${b.param}}`);
        else if (typeof b?.lit === 'number') text = text.split(here).join(String(b.lit));
        else if (typeof b?.lit === 'string' && !/[\\\x00-\x1f?:@$]/.test(b.lit)) text = text.split(here).join(`'${b.lit.replace(/'/g, "''")}'`);
        else note(`Data set "${name}": its query parameter ${p} ${b ? `is ${String(b.expr ?? b.lit ?? 'a map').trim().slice(0, 120)}` : 'is not passed a value'}; ReportLeaf binds @${safeName(p)} to the report parameter of that name, so add one.`);
      }
      if (/\$P!\{/.test(text)) note(`Data set "${name}": its SQL pastes parameters in as text ($P!{…}); ReportLeaf binds @parameters only, so check the query.`);
      if (/\$X\{/.test(text)) note(`Data set "${name}": its SQL uses $X{…} clauses; rewrite them with @parameters.`);
      text = text.replace(/\$P\{([^}]+)\}/g, (_, p) => `@${safeName(p)}`);
      set.Query.CommandText = text;
      DataSources.push({ Name: srcName, ConnectionProperties: { DataProvider: 'SQL', ConnectString: '' } });
    } else if (xpath) {
      set.Query.CommandText = q?.text.trim() || '';
      const at = String(root.children.find(c => c.name === 'property' && c.attrs.name === 'net.sf.jasperreports.xml.source')?.attrs.value || '').trim();
      if (!at) note(`Data set "${name}": JasperReports gets its XML from Java code; set the XML source's URL in ReportLeaf.`);
      DataSources.push({ Name: srcName, ConnectionProperties: { DataProvider: 'XML', ConnectString: at ? `XmlDoc=${at}` : '' } });
    } else {
      if (q && q.text.trim()) note(`Data set "${name}": its ${q.attrs.language || 'query'} query is not converted; point the data source at the data (JSON or CSV) and set its path.`);
      else note(`Data set "${name}": JasperReports gets its rows from Java code (a data source); point the ReportLeaf data source at the data.`);
      DataSources.push({ Name: srcName, ConnectionProperties: { DataProvider: 'JSON', ConnectString: 'jsondata=[]' } });
    }
    const filter = exprOf(ds, 'filterExpression');
    if (filter) {
      /** @type {Record<string, any>} */
      const holder = {};
      const v = setting(filter, holder, `The filter of data set "${name}"`, {});
      for (const n of holder.__notes || []) note(n);
      if (v) set.Filters = [{ FilterExpression: v, Operator: 'Equal', FilterValues: ['=True'] }];
    }
    const sorts = sortsOf(ds);
    if (sorts.length) set.SortExpressions = sorts;
    DataSets.push(set);
  };
  const safeSet = (name, ds, R) => guarded(() => addSet(name, ds, R), (why) => note(`Data set "${name}": it could not be read (${why}); set its source and fields.`));
  safeSet(MAIN, root);
  const used = new Set();
  for (const [nm, R] of runs) { used.add(R.sd); safeSet(nm, R.sd, R); }
  for (const sd of subNodes) if (!used.has(sd)) safeSet(sd.attrs.name, sd);

  /* ---------------------------------------------------------------- parameters */

  const SKIP = /^(java\.awt\.Image|java\.io\.\w+|java\.util\.(Map|Collection|List|Locale|TimeZone|ResourceBundle)|java\.sql\.Connection|net\.sf\.jasperreports\..+|java\.lang\.Object|java\.net\.URL)$/;
  const ReportParameters = [];
  for (const p of params) if (p.attrs.name) guarded(() => parameter(p, p.attrs.name), (why) => { note(`The settings of parameter "${p.attrs.name}" could not be read (${why}).`); ReportParameters.push({ Name: p.attrs.name }); });
  function parameter(p, nm) {
    if (SKIP.test(p.attrs.class || '')) { note(`The parameter "${nm}" holds a ${String(p.attrs.class).split('.').pop()} (passed by Java code); it is not a report parameter in ReportLeaf.`); return; }
    const k = kindOf(p.attrs.class);
    /** @type {Record<string, any>} */
    const rp = { Name: nm, DataType: { num: /Integer|Long|Short|Byte/.test(p.attrs.class || '') ? 'Integer' : 'Float', bool: 'Boolean', date: 'DateTime' }[k] || 'String', Prompt: (txt(p, 'parameterDescription') ?? txt(p, 'description') ?? nm).trim() || nm };
    if (p.attrs.isForPrompting === 'false' || p.attrs.forPrompting === 'false') rp.Hidden = true;
    const d = exprOf(p, 'defaultValueExpression');
    if (d) {
      const lit = /^\s*(?:new\s+(?:java\.lang\.)?\w+\s*\(\s*)?(?:"([^"]*)"|(-?\d+(?:\.\d+)?)[dDfFlL]?|(true|false))\s*\)?\s*$/.exec(d);
      if (lit) rp.DefaultValue = { Values: [lit[1] ?? lit[2] ?? lit[3]] };
      else {
        /** @type {Record<string, any>} */
        const holder = {};
        const v = setting(d, holder, `The default of parameter "${nm}"`, {});
        for (const n of holder.__notes || []) note(n);
        if (v) rp.DefaultValue = { Values: [v] };
      }
    } else rp.Nullable = true;
    ReportParameters.push(rp);
  }

  /** @param {number} h @param {any[]} its */
  const band = (h, its) => ({ Height: pt(h), PrintOnFirstPage: true, PrintOnLastPage: true, ReportItems: its });
  const page = {
    PageWidth: pt(pageW), PageHeight: pt(pageH), LeftMargin: pt(lm), RightMargin: pt(rm), TopMargin: pt(tm), BottomMargin: pt(bm),
    PageOrientation: A.orientation === 'Landscape' ? 'Landscape' : 'Portrait',
    ...(cols > 1 ? { Columns: cols, ColumnSpacing: pt(Number(A.columnSpacing) || 0) } : {}),
  };
  return {
    Name: reportName, Page: page, DataSources, DataSets, ReportParameters,
    Body: { Height: pt(y), ReportItems: body },
    PageHeader: { ...band(pageHeader.h + colHeader.h, [...pageHeader.items, ...colHeader.items.map(i => shift(i, pageHeader.h))]), ...(headFirst ? { PrintOnFirstPage: false } : {}) },
    PageFooter: band(colFooter.h + pageFooter.h, [...colFooter.items, ...pageFooter.items.map(i => shift(i, colFooter.h))]),
  };
}

/** The chart placeholders (containers named pwchart§n) → the ReportLeaf charts, at their place and size. */
export function placeCharts(def, charts) {
  if (!charts.size) return;
  const names = new Set();
  const all = (list, fn) => { for (const it of list || []) { if (!it || typeof it !== 'object') continue; fn(it); all(it.items, fn); for (const r of [...(it.header || []), ...(it.detail || []), ...(it.footer || [])]) for (const cl of r?.cells || []) if (cl?.item) all([cl.item], fn); } };
  const secs = Object.values(def.sections || {}).flatMap(s => (Array.isArray(s) ? s : [s]));
  for (const s of secs) all(s?.items, (it) => { if (it.name) names.add(it.name); });
  const swap = (list) => {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (!it || typeof it !== 'object') continue;
      const c = typeof it.name === 'string' && charts.get(it.name);
      if (c) {
        let nm = c.name, k = 2;
        while (names.has(nm)) nm = `${c.name}_${k++}`;
        names.add(nm);
        list[i] = { ...c, name: nm, x: it.x, y: it.y, w: it.w, h: it.h, ...(it.hidden !== undefined ? { hidden: it.hidden } : {}), ...(it.pageBreakBefore ? { pageBreakBefore: true } : {}), ...(it.pageBreakAfter ? { pageBreakAfter: true } : {}), ...(it.layer ? { layer: it.layer } : {}) };
        continue;
      }
      swap(it.items);
    }
  };
  for (const s of secs) swap(s?.items);
}
