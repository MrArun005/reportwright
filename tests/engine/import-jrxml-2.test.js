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
