// What a first-time user writes, and what they are told: sizes with units, missing arguments, dropped content.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { render } from '../../src/engine/index.js';
import { validate } from '../../src/engine/schema/validate.js';
import { inPoints, points } from '../../src/engine/schema/lengths.js';
import { SIGNATURES, tooFew } from '../../src/engine/expr/signatures.js';
import { FUNCTION_NAMES } from '../../src/engine/expr/evaluate.js';
import { excelFormat, exportXlsx } from '../../src/exporters/xlsx.js';
import { functionsMd } from '../../scripts/gen-docs.mjs';
import { fontStore } from '../helpers.js';

const def = (items, over = {}) => ({ $schema: 'reportleaf/report@1', page: { size: 'A4', margins: [36, 36, 36, 36] },
  dataSources: [{ name: 's', type: 'json', data: [{ a: 'abc', n: 1 }, { a: 'abcdef', n: -2 }] }], dataSets: [{ name: 'd', source: 's' }],
  sections: { body: { items } }, ...over });
const box = (value, o = {}) => ({ type: 'textbox', name: 'T', x: 0, y: 0, w: 300, h: 20, value, ...o });
const table = (o = {}) => ({ type: 'table', name: 'tb', x: 0, y: 0, w: 200, h: 40, dataSet: 'd', columns: [{ width: 100 }, { width: 100 }],
  detail: [{ height: 18, cells: [{ value: '=Fields.a' }, { value: '=Fields.n' }] }], ...o });
const texts = (m) => m.pages.flatMap(p => p.items.flatMap(i => (i.lines || []).map(l => l.text)));

describe('sizes with units', () => {
  it('reads cm, mm, in, px, pt and a bare number', () => {
    expect([points('2cm'), points('10mm'), points('1in'), points('96px'), points('12pt'), points('40'), points('-1in'), points('wide'), points('=Fields.w')])
      .toEqual([56.693, 28.346, 72, 72, 12, 40, -72, 'wide', '=Fields.w']);
  });
  it('leaves a report in points alone (the same object) and never touches data', () => {
    const d = def([box('x')]); expect(inPoints(d)).toBe(d);
    const e = def([box('2cm')]); e.dataSources[0].data = [{ width: '2cm' }]; expect(inPoints(e)).toBe(e);
  });
  it('a header "2cm" high keeps the body (it vanished)', async () => {
    const m = await render(def([box('BODY', { x: '1cm', w: '5cm', h: '20', style: { fontSize: '12pt' } })], { page: { size: 'A4', margins: { top: '1in', left: '1in', right: 20, bottom: 20 } },
      sections: { pageHeader: { height: '2cm', items: [box('HEAD', { name: 'H' })] }, body: { items: [box('BODY', { x: '1cm', w: '5cm', h: '20' })] } } }), { fontStore });
    expect(texts(m)).toEqual(expect.arrayContaining(['HEAD', 'BODY']));
  });
  it.each([[{ columns: [{ width: 'wide' }] }, 'width of column 1'], [{ detail: [{ height: {}, cells: [] }] }, 'height of a detail row']])('says what is no size: %j', (o, what) => {
    expect(validate(def([table(o)])).errors.join()).toContain(what);
  });
});

describe('clear messages', () => {
  it.each([['detail', {}], ['columns', 3], ['groups', {}]])('a table whose %s is no list', async (k, v) => {
    expect(validate(def([table({ [k]: v })])).errors[0]).toBe(validate(def([table({ [k]: v })])).errors[0]);
    await expect(render(def([table({ [k]: v })]), { fontStore })).rejects.toThrow(`tb: "${k}" must be a list`);
  });
  it('a definition as text', async () => {
    expect(validate('{"a":1}').errors[0]).toContain('JSON.parse');
    await expect(render('{"a":1}', { fontStore })).rejects.toThrow('JSON.parse');
  });
  it('extra cells and a negative column are said; placeholders are not', () => {
    expect(validate(def([table({ detail: [{ cells: [{ value: 1 }, { value: 2 }, { value: 3 }] }] })])).warnings.join()).toContain('3 cells and the table 2 columns');
    expect(validate(def([table({ columns: [{ width: 9 }, { width: -5 }] })])).warnings.join()).toContain('-5 wide');
    expect(validate(def([table({ detail: [{ cells: [{ value: 1, colSpan: 2 }, null, null] }] })])).warnings).toEqual([]);
  });
  it('a field in another case is no unknown field: it prints', () => {
    expect(validate(def([table({ detail: [{ cells: [{ value: '=Fields.A' }, { value: 1 }] }] })])).warnings).toEqual([]);
  });
  it('en_US is en-US; an unknown locale is said and does not stop the report', async () => {
    const at = async (locale) => render(def([box('=Format(1234.5, "N2")')], { locale }), { fontStore });
    expect(texts(await at('de_DE'))).toContain('1.234,50');
    const m = await at('zz_!!'); expect(texts(m)).toContain('1,234.50'); expect(m.warnings.join()).toContain('zz_!!');
  });
  it('data for some sources: the others keep their own rows; a missing one is named', async () => {
    const two = def([box('=Sum(Fields.n, "d") & "/" & Sum(Fields.n, "e")')]);
    two.dataSources.push({ name: 't', type: 'json', data: [] }); two.dataSets.push({ name: 'e', source: 't' });
    expect(texts(await render(two, { fontStore, sources: { t: [{ n: 7 }] } }))).toContain('-1/7');
    two.dataSources[1] = { name: 't', type: 'rest', url: 'https://example.com/x' };
    await expect(render(two, { fontStore, sources: { T: [] } })).rejects.toThrow('no data was given for its source "t" (sources has "T"');
  });
});

describe('functions', () => {
  it('every function has its arguments, in the docs too', () => {
    for (const n of FUNCTION_NAMES) expect(SIGNATURES.has(n.toLowerCase()), n).toBe(true);
    expect(functionsMd()).toContain('`DateAdd(interval, count, date)`');
    expect([tooFew('left', 1), tooFew('left', 2), tooFew('now', 0), tooFew('lookup', 1)]).toEqual(['Left needs 2 arguments: Left(text, count)', null, null, 'Lookup needs 4 arguments: Lookup(key, theirKey, result, "DataSet")']);
  });
  it.each(['Left("abc")', 'Round()', 'DateAdd("d", 1)', 'Left("abc", -1)'])('%s is an error, not a blank', async (x) => {
    const m = await render(def([box(`=${x}`)]), { fontStore }); expect(texts(m)).toEqual(['#Error']);
  });
  it('vbCrLf breaks the line', async () => { expect(texts(await render(def([box('="a" & vbCrLf & "b"', { h: 40 })]), { fontStore }))).toEqual(['a', 'b']); });
});

describe('nothing left out in silence', () => {
  const pie = (value) => ({ type: 'chart', name: 'P', chartType: 'pie', x: 0, y: 0, w: 200, h: 150, dataSet: 'd', category: '=Fields.a', series: [{ name: 'v', value }] });
  it('a pie with a negative value', async () => { expect((await render(def([pie('=Sum(Fields.n)')]), { fontStore })).warnings.join()).toMatch(/P: 1 of 2 values are below 0/); });
  it('a chart of text', async () => { expect((await render(def([pie('=First(Fields.a)')]), { fontStore })).warnings.join()).toContain('is text, not a number'); });
});

describe('Excel looks like the report', () => {
  it('the currency goes where the locale has it', () => {
    expect([excelFormat('C2', '€', 'de-DE', 1), excelFormat('C2', '$', 'en-US', 1), excelFormat('C2', '€', 'nl-NL', 1)]).toEqual(['#,##0.00 "€"', '"$"#,##0.00', '"€" #,##0.00']);
  });
  it('colours, alignment, italics and wrapping', async () => {
    const m = await render(def([table({ header: [{ cells: [{ value: 'Name', style: { backgroundColor: '#112233', color: 'white' } }, { value: 'N' }] }],
      detail: [{ cells: [{ value: '="a long text that does not fit the width of its column"' }, { value: '=Fields.n', style: { textAlign: 'center', color: '=IIF(Fields.n < 0, "#ff0000", "#00aa00")', fontStyle: 'italic' } }] }] })]), { fontStore, exportData: true });
    const z = unzipSync(await exportXlsx(m, {})), css = strFromU8(z['xl/styles.xml']);
    for (const s of ['FF112233', 'FFFFFFFF', 'FFFF0000', 'FF00AA00', '<i/>', 'horizontal="center"', 'wrapText="1"']) expect(css).toContain(s);
    expect(css).toMatch(/<fonts count="5">/); expect(css).toMatch(/<fills count="4">/);
  });
});

describe('totals stay together', () => {
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ a: `r${i}`, n: i }));
  const invoice = (n, o) => { const d = def([table({ footer: ['Subtotal', 'Tax', 'Total'].map(v => ({ height: 18, cells: [{ value: v }, { value: '1' }] })), ...o })]); d.dataSources[0].data = rows(n); return d; };
  const pages = async (d) => (await render(d, { fontStore })).pages.map(p => texts({ pages: [p] }));
  it('subtotal, tax and total are never on two pages', async () => {
    for (let n = 36; n < 46; n++) {
      const at = (await pages(invoice(n))).map(t => ['Subtotal', 'Tax', 'Total'].filter(x => t.includes(x)).length).filter(Boolean);
      expect(at, `${n} rows`).toEqual([3]);
    }
  });
  it('keepTogether moves a table that fits a page; a taller one breaks as before', async () => {
    const d = invoice(10, { y: 700, keepTogether: true }); d.sections.body.items.unshift(box('ABOVE'));
    const p = await pages(d); expect(p[0]).toEqual(['ABOVE']); expect(p[1]).toHaveLength(26); expect(p).toHaveLength(2);
    expect(await pages(invoice(60, { keepTogether: true }))).toEqual(await pages(invoice(60)));
  });
});

// the emoji font is optional (npm run fonts:cjk), so is this
describe.skipIf(!fs.existsSync('public/fonts/cjk/NotoEmoji.ttf'))('emoji of several code points are one picture', () => {
  it.each(['👍🏽', '❤️', '👨‍👩‍👧', '👩‍💻', '🇮🇳', '🏴󠁧󠁢󠁥󠁮󠁧󠁿', '1️⃣', '©️'])('%s', async (e) => {
    const m = await render(def([box(`a ${e} b`)]), { fontStore });
    const run = m.pages[0].items.flatMap(i => (i.lines || []).flatMap(l => l.runs || [])).filter(r => r.font === 'NotoEmoji');
    expect(run).toHaveLength(1); expect(run[0].glyphs.filter((g, i) => i % 4 === 0 && g !== 3)).toHaveLength(1); // 3: the font's invisible space (VS16)
    expect(run[0].glyphs[0]).not.toBe(0);
    expect(m.warnings).toEqual([]);
  });
  it('a digit, # and © alone stay in the text font', async () => {
    const m = await render(def([box('1 2 # © 😀')]), { fontStore });
    expect(m.pages[0].items.flatMap(i => (i.lines || []).flatMap(l => l.runs || [])).filter(r => r.font === 'NotoEmoji').map(r => r.text)).toEqual(['😀']);
  });
});

describe('small slips are said', () => {
  const said = (d) => validate(d).warnings.join('\n');
  it.each([[{ textAlign: 'centre' }, 'did you mean "center"'], [{ verticalAlign: 'center' }, 'did you mean "middle"'], [{ fontWeight: 'bolld' }, 'fontWeight "bolld"'], [{ fontSize: 'big' }, 'fontSize "big"'], [{ color: '#12' }, 'not a hex colour']])('style %j', (style, what) => {
    expect(said(def([box('x', { style })]))).toContain(what);
    expect(said(def([table({ detail: [{ cells: [{ value: 1, style }, { value: 2 }] }] })]))).toContain(what);
  });
  it('right ones are not', () => { expect(said(def([box('x', { style: { textAlign: 'right', verticalAlign: 'middle', fontWeight: '600', fontStyle: 'italic', fontSize: '12pt', color: '#1f4e79' } })]))).toBe(''); });
  it('off the page, below the band, no data set of several, a field type', () => {
    expect(said(def([box('x', { x: -400 })]))).toContain('off the left edge');
    expect(said(def([], { sections: { pageHeader: { height: 30, items: [box('x', { y: 50 })] }, body: { items: [] } } }))).toContain('starts below its page header');
    const two = def([table({ dataSet: undefined })]); two.dataSets.push({ name: 'e', source: 's' }); expect(said(two)).toContain('names no dataSet');
    const f = def([table()]); f.dataSets[0].fields = [{ name: 'a', type: 'nummber' }]; expect(said(f)).toContain('did you mean "number"');
  });
});
