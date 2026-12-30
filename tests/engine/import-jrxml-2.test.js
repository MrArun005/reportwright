// JRXML import, bugs an independent tester found on real files: crosstab values and headers, group order, repeated values, hidden bands.
import { describe, it, expect } from 'vitest';
import { importJrxml } from '../../src/importers/jrxml.js';
import { validate } from '../../src/engine/schema/validate.js';
import { render } from '../../src/engine/index.js';
import { fontStore, texts } from '../helpers.js';

const jr = (fields, body, more = '') => `<jasperReport xmlns="http://jasperreports.sourceforge.net/jasperreports" name="x" pageWidth="595" pageHeight="842" columnWidth="555" leftMargin="20" rightMargin="20" topMargin="20" bottomMargin="20"${more}>
<queryString><![CDATA[select 1]]></queryString>${Object.entries(fields).map(([n, c]) => `<field name="${n}" class="java.lang.${c}"/>`).join('')}${body}</jasperReport>`;
const at = (x, y, w, h = 15) => `<reportElement x="${x}" y="${y}" width="${w}" height="${h}"/>`;
const tf = (pos, e, a = '') => `<textField${a}>${pos}<textFieldExpression><![CDATA[${e}]]></textFieldExpression></textField>`;
const st = (pos, t) => `<staticText>${pos}<text><![CDATA[${t}]]></text></staticText>`;
const run = async (src, rows, parameters) => {
  const r = importJrxml(src, { name: 'x' });
  expect(r.error).toBeUndefined();
  expect(validate(r.definition).errors).toEqual([]);
  const m = await render(r.definition, { fontStore, parameters, sources: { JasperDataSource: rows } });
  return { r, m, text: m.pages.map(p => texts(p).join(' ')), notes: r.warnings.filter(w => !/PW_DB/.test(w)) };
};

describe('crosstab values', () => {
  const crosstab = (cells, header, measure = 'Integer') => jr({ stu: 'String', term: 'String', grade: 'Integer', absent: 'Integer' }, `<summary><band height="60"><crosstab>${at(0, 0, 400, 60)}
    <rowGroup name="stu" width="80"><bucket class="java.lang.String"><bucketExpression><![CDATA[$F{stu}]]></bucketExpression></bucket><crosstabRowHeader><cellContents>${tf(at(0, 0, 80), '$V{stu}')}</cellContents></crosstabRowHeader></rowGroup>
    <columnGroup name="term" height="30"><bucket class="java.lang.String"><bucketExpression><![CDATA[$F{term}]]></bucketExpression></bucket><crosstabColumnHeader><cellContents>${header}</cellContents></crosstabColumnHeader></columnGroup>
    <measure name="gradeM" class="java.lang.${measure}" calculation="Sum"><measureExpression><![CDATA[$F{grade}]]></measureExpression></measure>
    <measure name="absentM" class="java.lang.${measure}" calculation="Sum"><measureExpression><![CDATA[$F{absent}]]></measureExpression></measure>
    <crosstabCell width="100" height="15"><cellContents>${cells}</cellContents></crosstabCell></crosstab></band></summary>`);
  const rows = [{ stu: 'Ana', term: 'T1', grade: 90, absent: 2 }, { stu: 'Bia', term: 'T1', grade: 70, absent: 5 }];
  const g = tf(at(0, 0, 50), '$V{gradeM}'), a = tf(at(50, 0, 50), '$V{absentM}');
  const names = st(at(50, 15, 50), 'Absences') + st(at(0, 15, 50), 'Grade'), term = tf(at(0, 0, 100), '$V{term}');

  it('each value stands under its own header text, whatever the order of the cells or measures in the file', async () => {
    for (const cells of [g + a, a + g]) {
      const { text, notes } = await run(crosstab(cells, names + term), rows);
      expect(text[0]).toBe('T1 Grade Absences Ana 90 2 Bia 70 5'); // whole numbers: the measures are Integers
      expect(notes).toEqual([]);
    }
  });
  it('without header texts the measure each cell shows names it, and that is said; a Double sum keeps its decimals', async () => {
    const { text, notes } = await run(crosstab(a + tf(at(0, 0, 50), '$V{absentM}').replace('absentM', 'gradeM'), term, 'Double'), rows);
    expect(text[0]).toBe('T1 gradeM absentM Ana 90.0 2.0 Bia 70.0 5.0');
    expect(notes.join()).toMatch(/value column 1 has no header text in the design; it is headed "gradeM"/);
  });
  it('header texts with no place are named; a group header that does not print its value stays without it', async () => {
    const { text, notes } = await run(crosstab(g + a, names + tf(at(200, 0, 50), '"Marks"') + st(at(300, 30, 10), 'Extra')), rows);
    expect(text[0]).toBe('Grade Absences Ana 90 2 Bia 70 5');
    expect(notes.join()).toMatch(/2 texts of its headers are not shown .*"Marks".*"Extra"/);
  });
});

describe('sorts, repeated values, bands and lines that do not print', () => {
  const G = (name, attrs = '', head = tf(at(0, 0, 200), '"Group "+$F{g}')) => `<group name="${name}"${attrs}><groupExpression><![CDATA[$F{g}]]></groupExpression><groupHeader><band height="15">${head}</band></groupHeader><groupFooter><band height="15">${tf(at(0, 0, 200), '"End "+$F{g}')}</band></groupFooter></group>`;
  const rep = (x, y, w, more) => `<reportElement x="${x}" y="${y}" width="${w}" height="15" ${more}/>`;
  const rows = [{ g: 'B', q: 1 }, { g: 'B', q: 2 }, { g: 'B', q: 3 }, { g: 'A', q: 5 }, { g: 'A', q: 4 }];
  const F = { g: 'String', q: 'Integer' };
  const tops = (m) => m.pages[0].items.filter(i => i.t === 'text').map(i => [i.lines ? i.lines.map(l => l.text).join('') : i.text, Math.round(i.lines ? i.lines[0].y : i.y)]);

  it('sortField sorts the data set: groups, details and running values follow', async () => {
    const src = jr(F, `<sortField name="g"/><sortField name="q" order="Descending"/><variable name="run" class="java.lang.Integer" calculation="Sum"><variableExpression><![CDATA[$F{q}]]></variableExpression></variable>${G('G')}<detail><band height="15">${tf(at(0, 0, 50), '$F{q}')}${tf(at(50, 0, 50), '$V{run}')}</band></detail>`);
    const { r, text } = await run(src, rows);
    expect(r.definition.dataSets[0].sort).toEqual([{ by: '=Fields.g', dir: 'asc' }, { by: '=Fields.q', dir: 'desc' }]);
    expect(text[0]).toBe('Group A 5 5 4 9 End A Group B 3 12 2 14 1 15 End B');
  });
  it('isPrintRepeatedValues="false" prints a value when it changes', async () => {
    const src = jr(F, `<detail><band height="15">${tf(rep(0, 0, 50, 'isPrintRepeatedValues="false"'), '$F{g}')}${tf(at(50, 0, 50), '$F{q}')}</band></detail>`);
    const { text, notes } = await run(src, [...rows, { g: null, q: 6 }, { g: null, q: 7 }, { g: 'a', q: 8 }, { g: 'A', q: 9 }]);
    expect(text[0]).toBe('B 1 2 3 A 5 4 null 6 7 a 8 A 9'); // "a" and "A" differ, as in Java
    expect(notes).toEqual([]);
  });
  it('a band whose printWhenExpression is false takes no space, and what follows it moves up', async () => {
    const band = (h, cond, t) => `<band height="${h}">${cond ? `<printWhenExpression><![CDATA[${cond}]]></printWhenExpression>` : ''}${t}</band>`;
    const src = jr(F, `${G('G')}<detail>${band(20, '$F{q}!=2', tf(at(0, 0, 90), '"a"+$F{q}'))}${band(30, '', tf(at(0, 0, 90), '"b"+$F{q}'))}${band(10, '$F{q}==3', st(at(0, 0, 90, 10), 'c'))}</detail>`);
    const { m, notes } = await run(src, rows.slice(0, 3));
    const t = tops(m), y0 = t[0][1];
    expect(t.map(([s, y]) => [s, y - y0])).toEqual([['Group B', 0], ['a1', 15], ['b1', 35], ['b2', 65], ['a3', 95], ['b3', 115], ['c', 145], ['End B', 155]]);
    expect(notes).toEqual([]);
    expect(m.warnings).toEqual([]);
  });
  it('isRemoveLineWhenBlank removes a line on which nothing prints, and says when it cannot', async () => {
    const rm = 'isRemoveLineWhenBlank="true"';
    const src = jr({ a: 'String', b: 'String', c: 'String' }, `<detail><band height="50">${tf(rep(0, 0, 90, rm), '$F{a}', ' isBlankWhenNull="true"')}${tf(rep(0, 15, 90, rm), '$F{b}', ' isBlankWhenNull="true"')}${tf(at(0, 30, 90), '$F{c}')}</band></detail>`);
    const { m, notes } = await run(src, [{ a: 'a1', b: null, c: 'c1' }, { a: '', b: 'b2', c: 'c2' }, { a: 'a3', b: 'b3', c: 'c3' }]);
    const t = tops(m), y0 = t[0][1];
    expect(t.map(([s, y]) => [s, y - y0])).toEqual([['a1', 0], ['c1', 15], ['b2', 35], ['c2', 50], ['a3', 70], ['b3', 85], ['c3', 100]]);
    expect(notes).toEqual([]);
    const two = await run(jr({ a: 'String' }, `<detail><band height="20">${tf(rep(0, 0, 90, rm), '$F{a}')}${st(at(100, 0, 90), 'Label')}</band></detail>`), [{ a: 'x' }]);
    expect(two.notes.join()).toMatch(/removes its line when nothing on it prints; other items share the line/);
  });
});

it('BigDecimal signum, negate and compareTo work on numbers', async () => {
  const { text, notes } = await run(jr({ n: 'Double' }, `<detail><band height="15">${tf(at(0, 0, 50), '$F{n}.signum() < 0 ? $F{n}.negate() : new java.math.BigDecimal("0")')}${tf(at(60, 0, 50), '$F{n}.compareTo(new java.math.BigDecimal("5")) > 0 ? "over" : "not over"')}</band></detail>`), [{ n: -7 }, { n: 9 }]);
  expect(text[0]).toMatch(/^7(\.0+)? not over 0(\.0+)? over$/);
  expect(notes).toEqual([]);
});
