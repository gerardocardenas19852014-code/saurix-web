/**
 * Generador mínimo de .xlsx (SAURIX-REP-001) sin dependencias: ZIP sin compresión con una hoja.
 * Los números y fechas viajan como números de Excel. Los textos van como «inlineStr»: Excel nunca los evalúa, así que un
 * nombre como =HYPERLINK(...) se ve como texto (sin inyección de fórmulas).
 */
export type EstiloXlsx = 'texto' | 'titulo' | 'encabezado' | 'dinero' | 'numero' | 'entero' | 'porcentaje' | 'fecha' | 'dia' | 'total_texto' | 'total_dinero' | 'total_numero' | 'costo';
export interface CeldaXlsx { v: string | number | null; e: EstiloXlsx }

const ESTILOS: EstiloXlsx[] = ['texto', 'titulo', 'encabezado', 'dinero', 'numero', 'entero', 'porcentaje', 'fecha', 'dia', 'total_texto', 'total_dinero', 'total_numero', 'costo'];
const MAX_TEXTO = 32767;

const xml = (t: string) => t.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function columnaExcel(i: number): string { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; }
/** «AAAA-MM-DD[ HH:mm[:ss]]» (ya en la zona de la empresa) → número de serie de Excel. */
export function serieExcel(d: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(d);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)) / 86400000 + 25569 : null;
}

const HOJA_ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="5"><numFmt numFmtId="168" formatCode="&quot;$&quot;#,##0.00####"/><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00;[Red]\\-&quot;$&quot;#,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy\\ hh:mm"/><numFmt numFmtId="166" formatCode="dd/mm/yyyy"/><numFmt numFmtId="167" formatCode="0.00&quot; %&quot;"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE6E8EB"/></patternFill></fill></fills><borders count="2"><border/><border><top style="thin"/></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="13">${[
  [0, 0, 0, 0], [0, 1, 0, 0], [0, 2, 2, 0], [164, 0, 0, 0], [4, 0, 0, 0], [3, 0, 0, 0], [167, 0, 0, 0], [165, 0, 0, 0], [166, 0, 0, 0], [0, 2, 0, 1], [164, 2, 0, 1], [4, 2, 0, 1], [168, 0, 0, 0],
].map(([n, f, l, b]) => `<xf numFmtId="${n}" fontId="${f}" fillId="${l}" borderId="${b}" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>`).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

export function crearXlsx(hoja: string, filas: CeldaXlsx[][], anchos: number[], filaEncabezado: number, ultimaFila: number): Blob {
  const cuerpo = filas.map((f, r) => `<row r="${r + 1}">${f.map((c, i) => {
    if (c.v === null || c.v === '') return '';
    const ref = `r="${columnaExcel(i)}${r + 1}" s="${ESTILOS.indexOf(c.e)}"`;
    return typeof c.v === 'number' && Number.isFinite(c.v) ? `<c ${ref}><v>${c.v}</v></c>` : `<c ${ref} t="inlineStr"><is><t xml:space="preserve">${xml(String(c.v).slice(0, MAX_TEXTO))}</t></is></c>`;
  }).join('')}</row>`).join('');
  const ultima = columnaExcel(Math.max(0, anchos.length - 1));
  const nombre = xml(hoja.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Reporte');
  const cab = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return zip([
    ['[Content_Types].xml', `${cab}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `${cab}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${cab}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${nombre}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${cab}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', HOJA_ESTILOS],
    ['xl/worksheets/sheet1.xml', `${cab}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${filaEncabezado}" topLeftCell="A${filaEncabezado + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${anchos.map((a, i) => `<col min="${i + 1}" max="${i + 1}" width="${a}" customWidth="1"/>`).join('')}</cols><sheetData>${cuerpo}</sheetData><autoFilter ref="A${filaEncabezado}:${ultima}${Math.max(filaEncabezado, ultimaFila)}"/></worksheet>`],
  ]);
}

let tabla: Uint32Array | null = null;
function crc32(b: Uint8Array): number {
  tabla ??= Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  let c = 0xffffffff;
  for (const x of b) c = tabla[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(archivos: [string, string][]): Blob {
  const cod = new TextEncoder(); const partes: BlobPart[] = []; const central: BlobPart[] = []; let pos = 0; let tamCentral = 0;
  for (const [nombre, texto] of archivos) {
    const n = cod.encode(nombre); const d = cod.encode(texto); const crc = crc32(d);
    const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 0x21, true);
    h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, n.length, true);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true); c.setUint16(14, 0x21, true);
    c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, n.length, true); c.setUint32(42, pos, true);
    partes.push(h.buffer as ArrayBuffer, n, d); central.push(c.buffer as ArrayBuffer, n); pos += 30 + n.length + d.length; tamCentral += 46 + n.length;
  }
  const f = new DataView(new ArrayBuffer(22)); f.setUint32(0, 0x06054b50, true); f.setUint16(8, archivos.length, true); f.setUint16(10, archivos.length, true); f.setUint32(12, tamCentral, true); f.setUint32(16, pos, true);
  return new Blob([...partes, ...central, f.buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
