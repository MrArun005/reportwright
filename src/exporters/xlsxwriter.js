// @ts-check
/**
 * A small .xlsx writer: what the Excel export needs and nothing more (typed cells, number formats, bold, a header
 * fill, merges, outline levels, a frozen header, column widths, pictures, formulas with cached results). Each row is
 * written to XML as it is added, so a sheet costs its XML text, not an object per cell (ExcelJS kept ~20 KB a row).
 * Replaces ExcelJS (and its deprecated dependency tree) in the engine.
 */
import { zipSync, strToU8 } from '@reportwright/pdf/fflate';
import { esc } from './xlsxchart.js';

/** Excel's column letters for a 1-based column. */
export const colName = (c) => { let s = ''; for (let n = c; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (list) => `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${type.startsWith('http') ? type : `${R}/${type}`}" Target="${target}"/>`).join('')}</Relationships>`;
const HEADER_FILL = 'FFE8EEF3';
/** The number of k in the list, from `from` on; added when new. @param {Map<string, number>} m @param {string} k @param {number} from */
const nth = (m, k, from) => { let i = m.get(k); if (i === undefined) m.set(k, i = from + m.size); return i; };

/**
 * @typedef {{ numFmt?: string|null, bold?: boolean, italic?: boolean, fill?: boolean|string, color?: string, align?: string, wrap?: boolean }} CellStyle
 * @typedef {{ v?: any, f?: string, style?: CellStyle }} Cell
 */

export class Sheet {
  /** @param {Book} book @param {string} name */
  constructor(book, name) {
    this.book = book; this.name = name;
    /** @type {string[]} */ this.xml = []; // <row> elements, written as rows are added
    /** @type {number[]} */ this.widths = [];
    /** @type {string[]} */ this.merges = [];
    /** @type {{ bytes: Uint8Array, ext: string, col: number, row: number, w: number, h: number }[]} */ this.images = [];
    this.rowCount = 0; this.frozenRows = 0; this.outlineLevelRow = 0;
  }
  /**
   * Add a row (1-based number returned). cells: one per column (null = empty).
   * @param {(Cell|null)[]} cells @param {{ outlineLevel?: number }} [opt]
   */
  addRow(cells, opt = {}) {
    const n = ++this.rowCount;
    let s = `<row r="${n}"${opt.outlineLevel ? ` outlineLevel="${opt.outlineLevel}" hidden="0"` : ''}>`;
    cells.forEach((c, i) => { if (c) s += this.book.cell(`${colName(i + 1)}${n}`, c); });
    this.xml.push(s + '</row>');
    return n;
  }
  /** Merge (1-based, inclusive). */
  merge(r1, c1, r2, c2) { if (r2 > r1 || c2 > c1) this.merges.push(`${colName(c1)}${r1}:${colName(c2)}${r2}`); }
  /** A picture with its top-left at (col, row), 0-based, w × h pixels. */
  addImage(bytes, ext, col, row, w, h) { this.images.push({ bytes, ext, col, row, w, h }); }
  /** @param {number} i */
  toXml(i) { return sheetHead(this) + this.xml.join('') + sheetTail(this.merges, this.images.length > 0); }
}

/** A worksheet's XML up to and including <sheetData> (what must be known before the rows: widths, frozen rows, outline). */
export function sheetHead({ widths, frozenRows, outlineLevelRow }) {
  const cols = widths.map((w, c) => (w ? `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>` : '')).join('');
  const view = frozenRows ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${frozenRows}" topLeftCell="A${frozenRows + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
  return `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheetPr><outlinePr summaryBelow="1"/></sheetPr>${view}<sheetFormatPr defaultRowHeight="15"${outlineLevelRow ? ` outlineLevelRow="${outlineLevelRow}"` : ''}/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>`;
}
/** The rest of a worksheet after its rows: merges (they come after <sheetData>, so they can be gathered while rows stream). */
export function sheetTail(merges, drawing = false) {
  return `</sheetData>${merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>${drawing ? `<drawing r:id="rId1"/>` : ''}</worksheet>`;
}

export class Book {
  constructor({ title = 'Report', creator = 'ReportLeaf' } = {}) {
    this.title = title; this.creator = creator; this.fullCalcOnLoad = false;
    /** @type {Sheet[]} */ this.sheets = [];
    // the default style (no number format, not bold, no fill) is xf 0: a plain cell carries no s="…" (it was seeded with
    // '||', a key no style has, so every plain cell got a second, identical xf)
    /** @type {Map<string, number>} */ this.styles = new Map([['0|0|0', 0]]);
    /** @type {Map<string, number>} */ this.numFmts = new Map();
    /** @type {Map<string, number>} */ this.fonts = new Map();
    /** @type {Map<string, number>} */ this.fills = new Map();
  }
  /** @param {string} name */
  addSheet(name) { const s = new Sheet(this, name); this.sheets.push(s); return s; }
  /** cellXfs index for a style */
  style(/** @type {CellStyle|undefined} */ st) {
    if (!st) return 0;
    let fmt = 0;
    if (st.numFmt) { if (!this.numFmts.has(st.numFmt)) this.numFmts.set(st.numFmt, 164 + this.numFmts.size); fmt = /** @type {number} */ (this.numFmts.get(st.numFmt)); }
    const fill = st.fill === true ? HEADER_FILL : st.fill || 0;
    // the font and fill are numbered in the order they first show (0 plain, 1 bold; 0 none, 2 the header's)
    const font = st.color || st.italic ? nth(this.fonts, `${st.bold ? 1 : 0}|${st.italic ? 1 : 0}|${st.color || ''}`, 2) : st.bold ? 1 : 0;
    const key = `${fmt}|${font}|${fill && fill !== HEADER_FILL ? nth(this.fills, fill, 3) : fill ? 2 : 0}${st.align || st.wrap ? `|${st.align || ''}|${st.wrap ? 1 : ''}` : ''}`;
    if (!this.styles.has(key)) this.styles.set(key, this.styles.size);
    return /** @type {number} */ (this.styles.get(key));
  }
  /** One <c> element. @param {string} ref @param {Cell} c */
  cell(ref, c) {
    const s = this.style(c.style), sa = s ? ` s="${s}"` : '';
    let v = c.v;
    if (v instanceof Date) v = Number.isFinite(v.getTime()) ? v.getTime() / 86400000 + 25569 : null; // Excel's serial (1900 system), from the UTC parts
    if (c.f) return `<c r="${ref}"${sa}${typeof v === 'string' ? ' t="str"' : typeof v === 'boolean' ? ' t="b"' : ''}><f>${esc(c.f)}</f>${v == null ? '' : `<v>${typeof v === 'boolean' ? +v : esc(v)}</v>`}</c>`;
    if (v == null) return s ? `<c r="${ref}"${sa}/>` : '';
    if (typeof v === 'number') return Number.isFinite(v) ? `<c r="${ref}"${sa}><v>${v}</v></c>` : `<c r="${ref}"${sa} t="inlineStr"><is><t>${esc(String(v))}</t></is></c>`;
    if (typeof v === 'boolean') return `<c r="${ref}"${sa} t="b"><v>${+v}</v></c>`;
    return `<c r="${ref}"${sa} t="inlineStr"><is><t xml:space="preserve">${esc(typeof v === 'object' ? JSON.stringify(v) : v)}</t></is></c>`;
  }
  stylesXml() {
    const fmts = [...this.numFmts].map(([f, id]) => `<numFmt numFmtId="${id}" formatCode="${esc(f)}"/>`).join('');
    const xfs = [...this.styles.keys()].map(k => {
      const [fmt, font, fill, align, wrap] = k.split('|');
      const al = align || wrap ? `<alignment${align ? ` horizontal="${align}"` : ''}${wrap ? ' vertical="top" wrapText="1"' : ''}/>` : '';
      return `<xf numFmtId="${fmt}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0"${fmt !== '0' ? ' applyNumberFormat="1"' : ''}${font !== '0' ? ' applyFont="1"' : ''}${fill !== '0' ? ' applyFill="1"' : ''}${al ? ` applyAlignment="1">${al}</xf>` : '/>'}`;
    }).join('');
    const fonts = [...this.fonts.keys()].map((k) => { const [b, i, color] = k.split('|'); return `<font>${b === '1' ? '<b/>' : ''}${i === '1' ? '<i/>' : ''}<sz val="11"/>${color ? `<color rgb="${color}"/>` : ''}<name val="Calibri"/><family val="2"/></font>`; }).join('');
    const fills = [...this.fills.keys()].map(c => `<fill><patternFill patternType="solid"><fgColor rgb="${c}"/><bgColor indexed="64"/></patternFill></fill>`).join('');
    return `${XML}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${fmts ? `<numFmts count="${this.numFmts.size}">${fmts}</numFmts>` : ''}<fonts count="${2 + this.fonts.size}"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>${fonts}</fonts><fills count="${3 + this.fills.size}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="${HEADER_FILL}"/><bgColor indexed="64"/></patternFill></fill>${fills}</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${this.styles.size}">${xfs}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
  /** The .xlsx bytes. */
  write() {
    /** @type {Record<string, Uint8Array>} */
    const files = {};
    const put = (p, s) => { files[p] = typeof s === 'string' ? strToU8(s) : s; };
    const over = [];
    let img = 0;
    this.sheets.forEach((sh, i) => {
      const n = i + 1;
      put(`xl/worksheets/sheet${n}.xml`, sh.toXml(i));
      sh.xml = []; // released as soon as it is in the zip input
      over.push([`/xl/worksheets/sheet${n}.xml`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml']);
      if (!sh.images.length) return;
      put(`xl/worksheets/_rels/sheet${n}.xml.rels`, rels([['rId1', 'drawing', `../drawings/drawing${n}.xml`]]));
      const anchors = sh.images.map((im, k) => {
        img++;
        put(`xl/media/image${img}.${im.ext}`, im.bytes);
        return `<xdr:oneCellAnchor><xdr:from><xdr:col>${im.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${im.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${Math.round(im.w * 9525)}" cy="${Math.round(im.h * 9525)}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${k + 2}" name="Picture ${k + 1}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${k + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(im.w * 9525)}" cy="${Math.round(im.h * 9525)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`;
      });
      let first = img - sh.images.length;
      put(`xl/drawings/_rels/drawing${n}.xml.rels`, rels(sh.images.map((im, k) => [`rId${k + 1}`, 'image', `../media/image${++first}.${im.ext}`])));
      put(`xl/drawings/drawing${n}.xml`, `${XML}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${R}">${anchors.join('')}</xdr:wsDr>`);
      over.push([`/xl/drawings/drawing${n}.xml`, 'application/vnd.openxmlformats-officedocument.drawing+xml']);
    });
    for (const [p, x] of this.bookParts(over)) put(p, x);
    return zipSync(files, { level: 6 });
  }
  /**
   * The workbook's own parts, written after the sheets (their names, the styles they used): styles, workbook,
   * relationships, properties and content types. over: [part, content type] of the sheets and drawings.
   * @param {[string, string][]} over @returns {[string, string][]}
   */
  bookParts(over) {
    const out = [];
    const put = (p, s) => out.push([p, s]);
    put('xl/styles.xml', this.stylesXml());
    put('xl/workbook.xml', `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><bookViews><workbookView/></bookViews><sheets>${this.sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="171027"${this.fullCalcOnLoad ? ' fullCalcOnLoad="1"' : ''}/></workbook>`);
    put('xl/_rels/workbook.xml.rels', rels([...this.sheets.map((s, i) => [`rId${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`]), [`rId${this.sheets.length + 1}`, 'styles', 'styles.xml']]));
    put('docProps/core.xml', `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(this.title)}</dc:title><dc:creator>${esc(this.creator)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</dcterms:created></cp:coreProperties>`);
    put('_rels/.rels', rels([['rId1', 'officeDocument', 'xl/workbook.xml'], ['rId2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml']]));
    put('[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${over.map(([p, t]) => `<Override PartName="${p}" ContentType="${t}"/>`).join('')}</Types>`);
    return out;
  }
}
