// What strangers with no knowledge of the project hit in their first hour (Dec 2026): each printed something wrong
// without a word. The cases are theirs.
import { it, expect, describe } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { render, exportCsv, exportDocx, exportXlsx } from '../../packages/engine/entry.js';
import { fontStore } from '../helpers.js';

const table = (values, extra = {}) => ({ type: 'table', name: 'T', x: 0, y: 0, w: 400, h: 20, dataSet: 'D', columns: values.map(() => ({ width: 400 / values.length })),
  detail: [{ height: 18, cells: values.map(v => (typeof v === 'string' ? { value: v } : v)) }], ...extra });
const report = (items, rows, { ds = {}, ...def } = {}) => ({ $schema: 'reportleaf/report@1', name: 'R', page: { size: 'A4', margins: [36, 36, 36, 36] },
  dataSources: [{ name: 's', type: 'json', data: { rows } }], dataSets: [{ name: 'D', source: 's', path: '$.rows', ...ds }], sections: { body: { items } }, ...def });
const run = (def, opt) => render(def, { fontStore, exportData: true, timeZone: 'UTC', ...opt });
const words = (m) => m.pages.flatMap(p => p.items.flatMap(i => (i.lines || []).map(l => l.text)));
const show = async (value, rows = [{ x: 1 }], extra) => words(await run(report([table([value])], rows, extra)));

describe('dates against dates written as text', () => {
  const rows = [{ d: '2024-01-10' }, { d: '2024-01-20' }, { d: '2024-01-31' }];
  const kept = async (f) => (await show({ value: '=Fields.d', style: { format: 'yyyy-MM-dd' } }, rows, { ds: { filters: [{ expr: '=Fields.d', ...f }] } })).map(s => s.slice(8));
  it.each([
    ['>', ['20', '31']], ['>=', ['20', '31'], '2024-01-20'], ['<', ['10']], ['<=', ['10', '20'], '2024-01-20'], ['=', ['20'], '2024-01-20'], ['<>', ['10', '31'], '2024-01-20'],
    ['in', ['10', '31'], ['2024-01-10', '2024-01-31']], ['>', [], 'not a date'], ['=', [], 'not a date'],
  ])('filter %s keeps %j', async (op, want, value = '2024-01-15') => { expect(await kept({ op, value })).toEqual(want); });
  it('between', async () => { expect(await kept({ op: 'between', value: '2024-01-01', value2: '2024-01-20' })).toEqual(['10', '20']); });
  it('in expressions', async () => {
    expect(await show('=IIF(Fields.d > "2024-01-15", "late", "early")', rows)).toEqual(['early', 'late', 'late']);
    expect(await show('=IIF(Fields.d = "2024-01-20", "that", "other")', rows)).toEqual(['other', 'that', 'other']);
  });
  it('plus and minus days', async () => {
    expect(await show({ value: '=Fields.d + 1', style: { format: 'yyyy-MM-dd' } }, rows)).toEqual(['2024-01-11', '2024-01-21', '2024-02-01']);
    expect(await show({ value: '=Fields.d - 10', style: { format: 'yyyy-MM-dd' } }, rows.slice(0, 1))).toEqual(['2023-12-31']);
  });
});

describe('values as databases and APIs send them', () => {
  it('numbers as text take number formats; codes stay codes', async () => {
    const extra = { locale: 'de-DE', currency: 'EUR' };
    expect((await show({ value: '=Fields.n', style: { format: 'C2' } }, [{ n: '1234.50' }, { n: '-3' }], extra)).map(s => s.replace(/\s/g, ' '))).toEqual(['1.234,50 €', '-3,00 €']);
    expect(await show({ value: '=Fields.n', style: { format: 'N2' } }, [{ n: '00123' }, { n: 'A1' }])).toEqual(['00123', 'A1']);
  });
  it('Max and Min read them as Sum does', async () => {
    for (const rows of [[{ n: 9 }, { n: 100 }, { n: '10' }], [{ n: '9' }, { n: '100' }, { n: '10' }]]) {
      expect(words(await run(report([{ type: 'textbox', name: 'B', x: 0, y: 0, w: 200, h: 18, dataSet: 'D', value: '=Max(Fields.n) & "/" & Min(Fields.n) & "/" & Sum(Fields.n)' }], rows)))).toEqual(['100/9/119']);
    }
  });
  it('true, 0 and 1 in one column are yes and no', async () => {
    expect(await show('=IIF(Fields.paid, "PAID", "DUE")', [{ paid: true }, { paid: 0 }, { paid: false }, { paid: 1 }])).toEqual(['PAID', 'DUE', 'DUE', 'PAID']);
  });
  it('a nested object: =Fields.customer.name', async () => {
    const m = await run(report([table(['=Fields.customer.name', '=Fields.no'])], [{ no: 'R1', customer: { name: 'Müller' } }]));
    expect([words(m), m.warnings]).toEqual([['Müller', 'R1'], []]);
  });
  it('arithmetic on text says so instead of NaN', async () => {
    const m = await run(report([table(['=Fields.q * Fields.p'])], [{ q: 2, p: 'N/A' }]));
    expect(words(m)).toEqual(['#Error']);
    expect(m.warnings.join()).toMatch(/"N\/A" \* a number: the text is not a number/);
  });
});

describe('exports', () => {
  it('CSV keeps the time the page shows, and negative numbers in text', async () => {
    const m = await run(report([table([{ value: '=Fields.at', style: { format: 'yyyy-MM-dd HH:mm' } }, { value: '=Fields.at', style: { format: 'dd MMM yyyy' } }, '=Fields.n'])], [{ at: '2024-01-31T10:15:30Z', n: '-12.50' }]));
    expect(exportCsv(m).split('\r\n')[1]).toBe('2024-01-31 10:15:30,2024-01-31,-12.50');
  });
  const doc = async (value, style, w) => strFromU8(unzipSync(await exportDocx(await run(report([{ type: 'textbox', name: 'B', x: 0, y: 0, w: w || 300, h: 18, canGrow: true, value, style }], [{}]))))['word/document.xml']);
  it('Word: line breaks stay, wrapped lines join, nothing is put inside Japanese or a long word', async () => {
    const x = await doc('="Acme GmbH" & Chr(10) & "Street 1" & Chr(10) & Chr(10) & "Berlin"');
    expect(x.match(/<w:br\/>/g)).toHaveLength(3);
    expect(await doc('one two three four five six seven', {}, 60)).toContain('>one two three four five six seven<');
    expect(await doc('合計金額を確認してください。処理を確認します', {}, 60)).toContain('>合計金額を確認してください。処理を確認します<');
    expect(await doc('DE89370400440532013000370400440532013000', {}, 60)).toContain('>DE89370400440532013000370400440532013000<');
  });
  it('Word: bold and size also for complex scripts; no character XML cannot hold', async () => {
    const x = await doc('a\u000bb\u0000\uffffc', { bold: true, fontSize: 12, fontWeight: 'bold' });
    expect(x).toContain('>abc<');
    expect(x).toMatch(/<w:b\/><w:bCs\/>.*<w:sz w:val="24"\/><w:szCs w:val="24"\/>/);
  });
  it('Excel: a ratio of sums is not turned into an average of ratios', async () => {
    const rows = [{ a: 50, b: 100 }, { a: 51, b: 100 }, { a: 153, b: 301 }];
    const f = (value, format) => ({ value, style: { format } });
    const m = await run(report([table([f('=Fields.a / Fields.b', 'P1'), f('=Fields.a', 'N0')], { footer: [{ height: 18, cells: [f('=Sum(Fields.a) / Sum(Fields.b)', 'P1'), f('=Sum(Fields.a)', 'N0')] }] })], rows));
    const x = strFromU8(unzipSync(await exportXlsx(m))['xl/worksheets/sheet1.xml']);
    expect(x.match(/<f>[^<]*<\/f>/g)).toEqual(['<f>SUBTOTAL(9,B1:B3)</f>']);
  });
});
