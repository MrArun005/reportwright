// Silent wrong results found in a fresh sweep at 1.0.1: number columns of a CSV source read as text (Max of 9, 10,
// 100 was 9), arithmetic on text that is not a number printed NaN, and VB's InStr(start, text, find) returned 0.
import { describe, it, expect } from 'vitest';
import { render } from '../../src/engine/index.js';
import { planStream } from '../../src/engine/stream.js';
import { writeCsvStream } from '../../src/exporters/csv.js';
import { detectFields } from '../../src/engine/data/index.js';
import { parseNumber } from '../../src/engine/expr/format.js';
import { fontStore, texts, report } from '../helpers.js';

const csvDef = (text, table, { ds = {}, src = {}, def = {} } = {}) => ({
  $schema: 'reportwright/report@1',
  name: 'T',
  page: { size: 'A4', margins: [36, 36, 36, 36] },
  dataSources: [{ name: 'src', type: 'csv', data: text, ...src }],
  dataSets: [{ name: 'Rows', source: 'src', ...ds }],
  sections: {
    body: {
      items: [
        { type: 'table', name: 'T', x: 0, y: 0, w: 500, h: 20, dataSet: 'Rows', columns: [{ width: 500 }], ...table },
      ],
    },
  },
  ...def,
});
const row = (value, style) => [{ height: 14, cells: [{ value, ...(style ? { style } : {}) }] }];
const run = async (def) => {
  const r = await render(def, { fontStore });
  return { text: r.pages.flatMap(texts), warnings: r.warnings.map((w) => w.message || w) };
};
const SALES = 'name,amount,qty\nann,9,1\nbob,10,2\ncat,100,3\ndan,25.50,4';

describe('number columns of a CSV source are numbers', () => {
  it('sort, Max and Min go by value', async () => {
    const r = await run(
      csvDef(SALES, {
        detail: row('=Fields.amount'),
        sort: [{ by: '=Fields.amount' }],
        footer: row('=Max(Fields.amount) & " / " & Min(Fields.amount)'),
      }),
    );
    expect(r.text).toEqual(['9', '10', '25.5', '100', '100 / 9']);
    expect(r.warnings).toEqual([]);
  });
  it('+ adds, two columns compare by value, and a number format applies', async () => {
    const r = await run(
      csvDef(SALES, { detail: row('=(Fields.amount + Fields.qty) & " " & (Fields.amount > Fields.qty * 5)') }),
    );
    expect(r.text).toEqual(['10 True', '12 False', '103 True', '29.5 True']);
    const f = await run(csvDef(SALES, { detail: row('=Fields.amount', { format: 'N2' }) }));
    expect(f.text).toEqual(['9.00', '10.00', '100.00', '25.50']);
  });
  it('groups order by value, and an empty value is Nothing (Count and Avg agree)', async () => {
    const g = await run(
      csvDef('v\n10\n9\n100\n9', {
        detail: [],
        groups: [{ name: 'G', expr: '=Fields.v', sort: 'asc', header: row('=Fields.v & "x" & CountRows()') }],
      }),
    );
    expect(g.text).toEqual(['9x2', '10x1', '100x1']);
    const b = await run(
      csvDef('a,b\n1,\n,2\n3,4', {
        detail: [],
        footer: row('=Count(Fields.b) & " " & Sum(Fields.b) & " " & Avg(Fields.b) & " " & IsNothing(First(Fields.b))'),
      }),
    );
    expect(b.text).toEqual(['2 6 3 True']);
  });
  it('text a number would lose stays text', async () => {
    const keep =
      'zip,phone,code,id,mixed,ver\n007,+61400123456,1E5,12345678901234567890,12,1.2.3\n01234,0400 123 456,12E3,9007199254740993,12A,1.10.0';
    const r = await run(
      csvDef(keep, {
        detail: row(
          '=Fields.zip & "|" & Fields.phone & "|" & Fields.code & "|" & Fields.id & "|" & Fields.mixed & "|" & Fields.ver',
        ),
      }),
    );
    expect(r.text).toEqual([
      '007|+61400123456|1E5|12345678901234567890|12|1.2.3',
      '01234|0400 123 456|12E3|9007199254740993|12A|1.10.0',
    ]);
    expect(r.warnings).toEqual([]);
  });
  it('a field declared as string keeps its text, and dates are detected past an empty value', async () => {
    const r = await run(
      csvDef(SALES, { detail: row('=Fields.amount') }, { ds: { fields: [{ name: 'amount', type: 'string' }] } }),
    );
    expect(r.text).toEqual(['9', '10', '100', '25.50']);
    const d = await run(
      csvDef('d\n2026-03-05\n\n2026-01-02', { detail: [], footer: row('=Format(Min(Fields.d), "dd MMM yyyy")') }),
    );
    expect(d.text).toEqual(['02 Jan 2026']);
  });
  it('reads the report locale: 12,5 is a number in de-DE, and text in en-US', async () => {
    const text = 'v;w\n12,5;1.234,5\n7;2';
    const de = await run(
      csvDef(
        text,
        { detail: [], footer: row('=Sum(Fields.v) & " " & Sum(Fields.w)') },
        { src: { separator: ';' }, def: { locale: 'de-DE' } },
      ),
    );
    expect(de.text).toEqual(['19,5 1236,5']);
    expect(detectFields([{ v: '12,5' }], { numbers: true, locale: 'en-US' })).toEqual([{ name: 'v', type: 'string' }]);
  });
  it('JSON text is left alone: a number there is written as a number', () => {
    expect(detectFields([{ a: '12', b: 12 }])).toEqual([
      { name: 'a', type: 'string' },
      { name: 'b', type: 'number' },
    ]);
    expect(
      detectFields(
        [
          { a: '12', b: '' },
          { a: '7', b: '' },
        ],
        { numbers: true },
      ),
    ).toEqual([
      { name: 'a', type: 'number' },
      { name: 'b', type: 'string' },
    ]);
  });
  it('a later value that is not a number is blank, and the data set says so once', async () => {
    const text = 'v\n' + Array.from({ length: 60 }, (_, i) => (i === 55 ? '12A' : String(i))).join('\n');
    const r = await run(csvDef(text, { detail: [], footer: row('=Count(Fields.v) & " " & CountRows()') }));
    expect(r.text).toEqual(['59 60']);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatch(/field "v": 1 value does not read as a number \(for example "12A"\).*row 56/);
  });
  it('the designer lists the same types for a CSV data set', async () => {
    const { detectedFields } = await import('../../src/designer/DataPanel.jsx');
    const def = {
      dataSources: [
        { name: 'src', type: 'csv' },
        { name: 'api', type: 'rest' },
      ],
    };
    const rows = [
      { zip: '007', amount: '9' },
      { zip: '01234', amount: '25.50' },
    ];
    expect(detectedFields({ name: 'D', source: 'src' }, def, rows)).toEqual([
      { name: 'zip', type: 'string' },
      { name: 'amount', type: 'number' },
    ]);
    expect(detectedFields({ name: 'D', source: 'api' }, def, rows)).toEqual([
      { name: 'zip', type: 'string' },
      { name: 'amount', type: 'string' },
    ]);
  });
  it('the streaming CSV export types the columns the same way', async () => {
    const def = csvDef(SALES, {
      header: row('Amount'),
      detail: row('=Fields.amount + Fields.qty'),
      sort: [{ by: '=Fields.amount' }],
    });
    const plan = await planStream(def, { format: 'csv' });
    expect(plan.why).toBeUndefined();
    let s = '';
    await writeCsvStream(
      plan,
      (x) => {
        s += x;
      },
      {},
    );
    expect(
      s
        .replace(/^\uFEFF/, '')
        .trim()
        .split(/\r?\n/),
    ).toEqual(['Amount', '10', '12', '29.5', '103']);
  });
  it('the streaming export blanks the same later value, with the same warning', async () => {
    const late = csvDef('v\n' + Array.from({ length: 60 }, (_, i) => (i === 55 ? '12A' : String(i))).join('\n'), {
      detail: row('=IsNothing(Fields.v)'),
    });
    const plan = await planStream(late, { format: 'csv' });
    expect(plan.why).toBeUndefined();
    let s = '';
    await writeCsvStream(
      plan,
      (x) => {
        s += x;
      },
      {},
    );
    expect(s.split(/\r?\n/).filter((x) => /^true$/i.test(x))).toHaveLength(1);
    expect(plan.warnings.join(' ')).toMatch(/field "v": 1 value does not read as a number \(for example "12A"\)/);
  });
});

describe('arithmetic on text', () => {
  const cell = async (value, rows = [{ s: 'abc', n: '12' }], def = {}) => {
    const r = await render(
      report([{ type: 'textbox', name: 'X', x: 0, y: 0, w: 400, h: 16, dataSet: 'Rows', value }], {
        data: { rows },
        def,
      }),
      { fontStore },
    );
    return { text: texts(r.pages[0]).join('|'), warnings: r.warnings.map((w) => w.message || w) };
  };
  it.each([
    '=Fields.s * 2',
    '=Fields.s - 1',
    '=Fields.s / 2',
    '=2 ^ Fields.s',
    '=Fields.s Mod 2',
    '=Fields.s \\ 2',
    '=-Fields.s',
    '=Avg(Fields.s * 1)',
  ])('%s is #Error with a warning, not NaN', async (e) => {
    const r = await cell(e);
    expect(r.text).toBe('#Error');
    expect(r.warnings.join(' ')).toMatch(/"abc" is not a number/);
  });
  it("number text still calculates, the locale's way, and a blank stays a blank", async () => {
    expect(
      (await cell('=(Fields.n * 2) & " " & (Fields.n - 2) & " " & (-Fields.n) & " " & ("1,234.50" * 2)')).text,
    ).toBe('24 10 -12 2469');
    expect((await cell('="1.234,5" * 2', undefined, { locale: 'de-DE' })).text).toBe('2469');
    expect((await cell('=(Fields.e * 2) & "/" & (Fields.e - 1)', [{ e: '' }])).text).toBe('0/-1');
    expect((await cell('=0 / 0')).text).toBe('NaN'); // VB Double: stays NaN
  });
});

describe('InStr with a start position, as VB writes it', () => {
  const cell = async (value) => {
    const r = await render(report([{ type: 'textbox', name: 'X', x: 0, y: 0, w: 400, h: 16, value }]), { fontStore });
    return texts(r.pages[0]).join('|');
  };
  it('InStr(start, text, find)', async () => {
    expect(
      await cell(
        '=InStr(4, "hello", "l") & "," & InStr(1, "hello", "l") & "," & InStr(5, "hello", "l") & "," & InStr(9, "hello", "l") & "," & InStr(2, "hello", "")',
      ),
    ).toBe('4,3,0,0,2');
    expect(await cell('=InStr("hello", "l") & "," & InStr("hello", "z") & "," & InStr("hello", "")')).toBe('3,0,1');
  });
  it('a start below 1 is an error', async () => expect(await cell('=InStr(0, "hello", "l")')).toBe('#Error'));
});

// The number parser read long text in quadratic time (16,000 digits and a letter: seconds; 1 MB: hours). Data values,
// CDbl, IsNumeric, the report comparison and now text arithmetic all reach it, so one long value held a render.
describe('long text that is not a number is refused quickly', () => {
  const N = 300000;
  const hostile = {
    'digits and a letter': '1'.repeat(N) + 'x',
    'an open parenthesis and blanks': '(' + ' '.repeat(N) + '1',
    'letters inside': '1' + 'a'.repeat(N) + '1',
    'blanks inside': '1' + ' '.repeat(N) + '1',
    'grouping signs': '1,'.repeat(N / 2),
    signs: '-'.repeat(N) + '1',
    'currency signs': '$ '.repeat(N / 2) + '1',
  };
  it.each(Object.keys(hostile))('%s', (k) => {
    const t0 = performance.now();
    expect(parseNumber(hostile[k], 'en-US')).toBeNaN();
    expect(parseNumber(hostile[k], 'de-DE')).toBeNaN();
    expect(performance.now() - t0).toBeLessThan(1000);
  });
  it('in an expression and in a number field, within the render', async () => {
    const tb = {
      type: 'textbox',
      name: 'X',
      x: 0,
      y: 0,
      w: 400,
      h: 16,
      dataSet: 'Rows',
      value: '=IsNumeric(Fields.s) & " " & IsNothing(Fields.n)',
    };
    const def = report([tb], {
      data: { rows: [{ s: hostile['digits and a letter'], n: hostile['an open parenthesis and blanks'] }] },
      def: {
        dataSets: [
          {
            name: 'Rows',
            source: 'src',
            path: '$.rows',
            fields: [
              { name: 's', type: 'string' },
              { name: 'n', type: 'number' },
            ],
          },
        ],
      },
    });
    const t0 = performance.now();
    const r = await render(def, { fontStore });
    expect(texts(r.pages[0])).toEqual(['False True']);
    expect(performance.now() - t0).toBeLessThan(5000);
  });
  it('numbers still read: long plain digits, and every written form', () => {
    expect(parseNumber('1' + '0'.repeat(120))).toBe(1e120);
    expect(parseNumber('0.' + '0'.repeat(150) + '1')).toBe(1e-151);
    expect(parseNumber('1'.repeat(400))).toBe(Infinity);
    expect([
      parseNumber('1,234.50'),
      parseNumber('(1,234)'),
      parseNumber('-$5'),
      parseNumber('12.5%'),
      parseNumber('1.234,56', 'de-DE'),
      parseNumber('12,34,567', 'en-IN'),
      parseNumber('Rs. 1,000'),
      parseNumber('1e3'),
      parseNumber('.5'),
      parseNumber('5.'),
    ]).toEqual([1234.5, -1234, -5, 0.125, 1234.56, 1234567, 1000, 1000, 0.5, 5]);
  });
});
