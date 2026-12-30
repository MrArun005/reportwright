// One bad part of a source report costs that part only, by name; an import that gives nothing is a failure, not a success.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { importRdl } from '../../src/importers/rdl.js';
import { importRdlx } from '../../src/importers/rdlx.js';
import { importJrxml } from '../../src/importers/jrxml.js';
import { importXmlReport, importFailure } from '../../src/importers/index.js';
import { assessFolder } from '../../src/cli/assess.js';
import { validate } from '../../src/engine/schema/validate.js';

const ROOT = path.join(import.meta.dirname, '..', '..');
const NS = (y) => `http://schemas.microsoft.com/sqlserver/reporting/${y}/01/reportdefinition`;
const box = '<Textbox Name="Hello"><Paragraphs><Paragraph><TextRuns><TextRun><Value>Hello</Value></TextRun></TextRuns></Paragraph></Paragraphs><Height>20pt</Height><Width>100pt</Width></Textbox>';
const rdl = (head, items = box, y = 2016) => `<Report xmlns="${NS(y)}">${head}<ReportSections><ReportSection><Body><ReportItems>${items}</ReportItems><Height>1in</Height></Body><Width>5in</Width><Page/></ReportSection></ReportSections></Report>`;
const old = `<Report xmlns="${NS(2003)}"><Body><ReportItems><Textbox Name="T"><Value>Title</Value><Height>20pt</Height><Width>90pt</Width></Textbox><Table Name="Sales"/></ReportItems><Height>1in</Height></Body><Width>5in</Width></Report>`;

describe('one bad part', () => {
  it('a default that cannot be translated costs the default only', () => {
    for (const d of ['=User!UserID', '=DateTime.UtcNow', '=Code.X()', '=RGB(1,2,3)']) {
      const r = importRdl(rdl(`<ReportParameters><ReportParameter Name="P"><DataType>String</DataType><DefaultValue><Values><Value>${d}</Value></Values></DefaultValue></ReportParameter></ReportParameters>`));
      expect(r.stats.mapped).toBe(1);
      expect(r.definition.parameters).toEqual([{ name: 'P', type: 'string', required: true }]);
      expect(r.warnings.join()).toMatch(/Parameter "P": .* no ReportLeaf equivalent; its default value is left out/);
    }
  });
  it('an unexpected error in a parameter, a data set or an item leaves the others', () => {
    const param = Object.defineProperty({ Name: 'P' }, 'Prompt', { get() { throw new Error('boom'); } });
    const box2 = (n) => ({ Type: 'textbox', Name: n, Value: 'x', Width: '50pt', Height: '20pt' });
    const r = importRdlx({ ReportParameters: [param, { Name: 'Q' }], Body: { Height: '1in', ReportItems: [Object.defineProperty(box2('B1'), 'Style', { get() { throw new Error('boom'); } }), box2('B2')] } });
    expect(r.error).toBeUndefined();
    expect(r.definition.parameters.map(p => p.name)).toEqual(['P', 'Q']);
    expect(r.definition.sections.body.items.map(i => i.name)).toEqual(['B2']);
    expect(r.warnings.join('\n')).toMatch(/Parameter "P": its settings could not be read \(boom\)[\s\S]*B1: it could not be converted \(boom\)/);
    // a data set
    let n = 0;
    const once = Object.defineProperty({ Name: 'Bad', Fields: [{ Name: 'a', DataField: 'a' }] }, 'Query', { get() { if (++n > 1) throw new Error('boom'); return {}; } });
    const s = importRdlx({ DataSets: [once, { Name: 'Good', Query: {}, Fields: [] }], Body: { ReportItems: [box2('B')] } });
    expect(s.definition.dataSets.map(d => [d.name, d.fields.length])).toEqual([['Bad', 1], ['Good', 0]]);
    expect(validate(s.definition).errors).toEqual([]);
    expect(s.warnings.join()).toMatch(/Data set "Bad": it could not be converted \(boom\), so it has no rows/);
  });
});

describe('failures are failures', () => {
  let dir;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-fail-'));
    fs.mkdirSync(path.join(dir, 'in'));
    fs.writeFileSync(path.join(dir, 'in', 'good.rdl'), rdl(''));
    fs.writeFileSync(path.join(dir, 'in', 'old.rdl'), old);
    fs.writeFileSync(path.join(dir, 'in', 'none.rdl'), rdl('', '<Unknown Name="A"/><Other Name="B"/>'));
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pw = (...a) => spawnSync(process.execPath, [path.join(ROOT, 'bin', 'pw.mjs'), ...a], { encoding: 'utf8' });

  it('says why an import gave nothing', () => {
    const why = (s) => importFailure(importXmlReport(s), s);
    expect(why(rdl(''))).toBeNull();
    expect(why(rdl('', ''))).toBeNull(); // an empty report has nothing to lose
    expect(why(old)).toMatch(/^This is an RDL 2003 report, a version ReportLeaf does not convert/);
    expect(why(rdl('', '<Unknown Name="A"/>'))).toBe('none of its 1 report items could be converted');
    expect(importFailure({ stats: { items: 0, mapped: 0, approximated: 0 } }, '<jasperReport><title><band><staticText/></band></title></jasperReport>')).toMatch(/none was found/);
    expect(importJrxml('<jasperReport name="x"/>').error).toBeUndefined();
  });
  it('an RDL 2003 text box keeps its text', () => {
    expect(importRdl(old).definition.sections.body.items[0].value).toBe('Title');
  });
  it('pw import FILE exits with an error, says FAILED and writes nothing', () => {
    const out = path.join(dir, 'o.pw.json');
    const r = pw('import', path.join(dir, 'in', 'old.rdl'), '-o', out);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/FAILED: .*old\.rdl was not imported and nothing was written\. This is an RDL 2003 report/);
    expect(fs.existsSync(out)).toBe(false);
  });
  it('pw import FOLDER and pw assess count them as failed, with the reason', async () => {
    const r = pw('import', path.join(dir, 'in'), '-o', path.join(dir, 'out'));
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/none\.rdl: FAILED: none of its 2 report items/);
    expect(r.stderr).toMatch(/1 of 3 reports imported, 2 failed/);
    const a = await assessFolder(path.join(dir, 'in'));
    expect(a.summary).toMatchObject({ failed: 2, simple: 1 });
    expect(a.reports.find(x => x.file === 'old.rdl')).toMatchObject({ status: 'failed', tier: 'Complex' });
    expect(a.reports.find(x => x.file === 'old.rdl').issues.join()).toMatch(/RDL 2003/);
  });
});
