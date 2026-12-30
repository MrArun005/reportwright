// A table row may leave out the cells a colSpan covers. The designer finds a cell by its column, so it fills such rows
// with null by the engine's rule; before, the cells after the span showed blank and "Column right" then Save dropped them.
import { describe, it, expect } from 'vitest';
import { newDesignerStore, activateStore, normalize, tableInsertColumn, cloneWithIds } from '../../src/designer/store.js';
import { rowCells } from '../../src/engine/items/cells.js';

const total = (label) => ({ height: 20, cells: [{ value: label, colSpan: 3 }, { value: '=Sum(Fields.qty)' }, { value: '=Sum(Fields.total)' }] });
const table = () => ({
  type: 'table', name: 'T', x: 0, y: 0, w: 500, h: 100, dataSet: 'D', columns: Array.from({ length: 5 }, () => ({ width: 100 })),
  header: [total('Header')], detail: [total('Detail')], footer: [total('Grand total')],
  groups: [{ name: 'G', expr: '=Fields.g', header: [total('Group')], footer: [total('Subtotal')] }],
});
const report = (t) => ({ $schema: 'reportleaf/report@1', name: 'R', page: { size: 'A4' }, dataSources: [], dataSets: [], sections: { body: { height: 200, items: [t] } } });
const rows = (t) => ({ header: t.header[0], detail: t.detail[0], footer: t.footer[0], groupHeader: t.groups[0].header[0], groupFooter: t.groups[0].footer[0] });
const values = (row) => row.cells.map(c => c?.value ?? null);

describe('designer: rows that leave out the cells under a colSpan', () => {
  it('every kind of row gets a null per covered column, where the engine draws the cells', () => {
    const before = rows(table()), after = rows(normalize(report(table())).sections.body.items[0]);
    for (const k of Object.keys(before)) {
      expect(values(after[k]), k).toEqual([before[k].cells[0].value, null, null, '=Sum(Fields.qty)', '=Sum(Fields.total)']);
      expect(rowCells(after[k].cells, 5).at.map(c => c?.value), k).toEqual(rowCells(before[k].cells, 5).at.map(c => c?.value));
    }
  });
  it('a column added inside the span keeps the amounts, in every row', () => {
    const st = newDesignerStore(); activateStore(st);
    st.getState().init('r', report(table()));
    tableInsertColumn(st.getState().def.sections.body.items[0].id, 2);
    const t = st.getState().def.sections.body.items[0];
    expect(t.columns).toHaveLength(6);
    for (const [k, row] of Object.entries(rows(t))) {
      expect(values(row).slice(-2), k).toEqual(['=Sum(Fields.qty)', '=Sum(Fields.total)']);
      expect(row.cells, k).toHaveLength(6);
      expect(row.cells[0].colSpan, k).toBe(4);
    }
  });
  it('a pasted table too', () => {
    expect(values(rows(cloneWithIds(table(), new Set())).groupFooter)).toEqual(['Subtotal', null, null, '=Sum(Fields.qty)', '=Sum(Fields.total)']);
  });
  it('rows with null placeholders, short rows without spans and cells past the last column keep all they have', () => {
    const t = table();
    t.header = [{ height: 20, cells: [{ value: 'a', colSpan: 3 }, null, null, { value: 'b' }, { value: 'c' }] }];
    t.detail = [{ height: 20, cells: [{ value: 'only' }] }];
    t.footer = [{ height: 20, cells: [{ value: 'wide', colSpan: 5 }, { value: 'never drawn' }] }];
    const r = rows(normalize(report(t)).sections.body.items[0]);
    expect(values(r.header)).toEqual(['a', null, null, 'b', 'c']);
    expect(values(r.detail)[0]).toBe('only');
    expect(values(r.footer)).toContain('never drawn');
    expect(normalize(normalize(report(table())))).toEqual(normalize(report(table())));
  });
});
