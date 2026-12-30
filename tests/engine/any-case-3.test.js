// What the second round of first-time users ran into: each was wrong or missing without a word
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { render } from '../../src/engine/index.js';
import { validate } from '../../src/engine/schema/validate.js';
import { exportCsv } from '../../src/exporters/csv.js';
import { excelFormat } from '../../src/exporters/xlsx.js';
import { chartTable, chartXml } from '../../src/exporters/xlsxchart.js';
import { exportPdfStream } from '../../src/exporters/pdfstream.js';
import { fontStore } from '../helpers.js';

const report = (values, data, x = {}) => ({ $schema: 'reportleaf/report@1', dataSources: [{ name: 'orders', type: 'json', data }], dataSets: [{ name: 'L', source: 'orders', path: '$' }],
  sections: { body: { items: [{ type: 'table', name: 'T', x: 0, y: 0, w: 60 * values.length, h: 20, dataSet: 'L', columns: values.map(() => ({ width: 60 })), detail: [{ height: 14, cells: values.map(v => (typeof v === 'string' ? { value: v } : v)) }] }] } }, ...x });
const run = async (def, o = {}) => { const m = await render(def, { fontStore, exportData: true, ...o }); return { m, row: exportCsv(m, { layout: true }).trim().split(/\r?\n/).at(-1), w: m.warnings.join('\n') }; };

describe('second round of first-time users', () => {
  it('data under a name no source has is said', async () => {
    const def = report(['=Fields.a'], [{ a: 'sample' }]);
    expect((await run(def, { sources: { order: [{ a: 'mine' }] } })).w).toMatch(/"order", which is no data source.*did you mean "orders"/);
    expect((await run(def, { sources: { orders: [{ a: 'mine' }] } })).w).toBe('');
  });
  it('text functions read a date as its ISO text, in the report time zone', async () => {
    const { row } = await run(report(['=Left(Fields.d, 4)', '=Left(Fields.d, 10)', '=Replace(Fields.d, "-", "/")', '=Len(Fields.d)'], [{ d: '2026-01-31' }], { timeZone: 'Europe/Berlin' }));
    expect(row).toBe('2026,2026-01-31,2026/01/31,10');
  });
  it('a date minus a date is days, also over a clock change', async () => {
    const { row } = await run(report(['=Fields.b - Fields.a', '=Fields.a - Fields.b'], [{ a: '2026-03-01', b: '2026-04-01' }], { timeZone: 'Europe/Berlin' }));
    expect(row).toBe('31,-31');
  });
  it('the month end of no date is empty', async () => {
    expect((await run(report(['="[" & DateSerial(Year(Fields.d), Month(Fields.d) + 1, 0) & "]"'], [{ d: null }]))).row).toBe('[]');
  });
  it('CDbl reads the locale as a number field does', async () => {
    expect((await run(report(['=CDbl("12.345")', '=CDbl("0.125")', '=CDbl("1.5")'], [{ a: 1 }], { locale: 'de-DE' }))).row.replace(/"/g, '')).toMatch(/^12345,/);
  });
  it('a format of only a time stays a time in Excel and CSV', async () => {
    const d = new Date('2026-07-01T14:30:00Z');
    expect(excelFormat('HH:mm', '', 'de-DE', d)).toBe('hh:mm');
    expect(excelFormat('hh:mm tt', '', 'de-DE', d)).toBe('hh:mm AM/PM');
    expect(excelFormat('#,##0.0,"k"')).toBe('#,##0.0"k"');
    expect(excelFormat('#,##0,.0"k"')).toBe('#,##0,.0"k"');
    expect((await run(report([{ value: '=Fields.t', style: { format: 'HH:mm' } }], [{ t: '2026-07-01T14:30:00Z' }], { timeZone: 'UTC' }))).row).toContain('14:30');
  });
  it('a name every object inherits is not a value', async () => {
    expect((await run(report(['=Fields.toString', '=Fields.constructor'], JSON.parse('[{"toString":"a","constructor":"b"},{"z":1}]')))).row).toBe(',');
  });
  it('items off the page and sizes that are none are said; nested rows are known fields', () => {
    const box = (o) => validate({ $schema: 'reportleaf/report@1', sections: { body: { items: [{ type: 'textbox', name: 'B', x: 0, y: 0, w: 200, h: 14, value: 'x', ...o }] } } }).warnings.join('\n');
    expect(box({ x: -100 })).toMatch(/starts off the left edge/);
    expect(box({ y: -100 })).toMatch(/above the top/);
    expect(box({ style: { fontSize: -3 } })).toMatch(/fontSize -3/);
    expect(box({ x: -5 })).toBe('');
    const nested = report(['=Fields.sku'], [{ no: 'A', lines: [{ sku: 'x' }] }]);
    nested.dataSets[0].path = '$[*].lines[*]';
    expect(validate(nested).warnings.join('\n')).not.toMatch(/sku/);
  });
  it('a currency that is no code is named', async () => {
    expect((await run(report([{ value: '=1.5', style: { format: 'C2' } }], [{ a: 1 }], { currency: 'EURO' }))).w).toMatch(/currency "EURO" is not a code/);
  });
  it('the guide for rows inside rows works as written', async () => {
    const def = JSON.parse(/## Rows inside rows[\s\S]*?```json\n([\s\S]*?)```/.exec(fs.readFileSync('docs/guide/data-sources.md', 'utf8'))[1]);
    const m = await render(def, { fontStore });
    expect(m.warnings).toEqual([]);
    expect(JSON.stringify(m.pages).match(/"text":"(Order [AB]|[xyz])"/g)?.map(s => s.slice(8, -1))).toEqual(['Order A', 'x', 'y', 'Order B', 'z']);
  });
  it('an empty text leaves a column of dates dates; other text in it is said', async () => {
    const col = (...d) => report([{ value: '=Fields.d', style: { format: 'dd MMM yyyy' } }], d.map(x => ({ d: x })), { timeZone: 'UTC' });
    const page = async (def) => { const m = await render(def, { fontStore }); return [JSON.stringify(m.pages), m.warnings.join()]; };
    const [text, w] = await page(col('2026-07-07', '', '2026-07-08'));
    expect(text).toContain('07 Jul 2026'); expect(w).toBe('');
    expect((await page(col('2026-07-07', 'TBD')))[1]).toMatch(/field "d": some values are dates and some are not \(for example "TBD"\)/);
    expect((await run(report(['=Sum(Fields.n, "L")'], [{ n: 5 }, { n: '' }, { n: 7 }]))).row).toBe('12');
  });
  it('a date compared with text that is no date in the locale is said', async () => {
    const def = (locale) => report(['=IIF(Fields.d > "15/01/2024", "yes", "no")'], [{ d: '2024-03-01' }], locale ? { locale } : {});
    expect((await run(def())).w).toMatch(/compared with "15\/01\/2024", which is no date in the default locale/);
    const gb = await run(def('en-GB')); expect([gb.row, gb.w]).toEqual(['yes', '']);
  });
  it('an Excel pie leaves out a negative value, as the page does', () => {
    const spec = { type: 'pie', categories: ['a', 'b', 'c'], series: [{ name: 's', values: [50, -20, 30] }] };
    expect(chartTable(spec).map(r => r[1])).toEqual(['s', 50, null, 30]);
    expect(chartXml(spec, 'S')).not.toContain('-20');
  });
  it('a size that is none shows what was written', () => {
    const v = validate({ $schema: 'reportleaf/report@1', sections: { body: { items: [{ type: 'textbox', name: 'Total', x: 0, y: 0, w: '5 cms', h: 14, value: 'x' }] } } });
    expect(v.errors.join()).toMatch(/not "5 cms"/);
  });
  it('a PDF written without streaming says which image it left out', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGP4z8CABzGMSjNgCRYAt8pjnQuW8k0AAAAASUVORK5CYII='; // its CRC is wrong
    const def = { $schema: 'reportleaf/report@1', sections: { body: { items: [{ type: 'image', name: 'Logo', x: 0, y: 0, w: 50, h: 50, src: png }] } } };
    const r = await exportPdfStream(def, { fontStore }, { write: async () => {} });
    expect(r.streamed).toBe(false);
    expect(r.warnings.join('\n')).toMatch(/Image on page 1 .* was left out: the PNG is not usable/);
  });
});
