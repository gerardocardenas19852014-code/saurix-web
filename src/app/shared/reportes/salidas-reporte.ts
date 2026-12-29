import { jsPDF } from 'jspdf';
import { formatearFechaHoraComercial } from '../utils/dia-comercial.util';
import { escaparHtml, imprimirHtml } from '../utils/imprimir.util';
import { exportarCsv } from '../utils/csv.util';
import { ColumnaReporte, FilaReporte, FormatoReporte, formatearValor, numeroODato } from './reporte.models';
import { CeldaXlsx, EstiloXlsx, crearXlsx, serieExcel } from './xlsx.util';

/** SAURIX-REP-001 — Excel, PDF e impresión de una búsqueda completa, con el mismo encabezado y los mismos totales. */
export interface DocumentoReporte {
  titulo: string; vista: string; empresa: string; usuario: string; generado: string; filtros: string; columnas: ColumnaReporte[]; filas: FilaReporte[];
  totales: Record<string, number | null>; notas: string[]; zona: string; archivo: string;
}

const NUMERICOS: FormatoReporte[] = ['dinero', 'costo', 'numero', 'entero', 'porcentaje'];
const esNumero = (c: ColumnaReporte) => NUMERICOS.includes(c.formato ?? 'texto');
const texto = (v: unknown, c: ColumnaReporte) => formatearValor(v, c.formato, formatearFechaHoraComercial);
const encabezado = (d: DocumentoReporte) => [d.empresa, `Generado: ${d.generado}${d.usuario ? ` · ${d.usuario}` : ''}`, d.filtros].filter(Boolean);
const tituloDe = (d: DocumentoReporte) => (d.vista ? `${d.titulo} · ${d.vista}` : d.titulo);

/** Fecha y hora en la zona de la empresa, para que Excel muestre lo mismo que la pantalla. */
function fechaZona(v: string, zona: string): string {
  try { return new Intl.DateTimeFormat('sv-SE', { timeZone: zona, dateStyle: 'short', timeStyle: 'medium' }).format(new Date(v)); } catch { return v; }
}

export function celdaExcel(v: unknown, c: ColumnaReporte, zona: string): CeldaXlsx {
  if (v === null || v === undefined || v === '') return { v: null, e: 'texto' };
  if (esNumero(c)) { const n = numeroODato(v); return n === null ? { v: String(v), e: 'texto' } : { v: c.formato === 'dinero' ? Math.round((n + Math.sign(n) * 1e-9) * 100) / 100 : n, e: c.formato as EstiloXlsx }; }
  if (c.formato === 'fecha' || c.formato === 'dia') { const s = serieExcel(c.formato === 'fecha' ? fechaZona(String(v), zona) : String(v)); return s === null ? { v: String(v), e: 'texto' } : { v: s, e: c.formato }; }
  return { v: texto(v, c), e: 'texto' };
}

export function libroExcel(d: DocumentoReporte): Blob {
  const filas: CeldaXlsx[][] = [[{ v: tituloDe(d), e: 'titulo' }], ...encabezado(d).map((t): CeldaXlsx[] => [{ v: t, e: 'texto' }]), []];
  filas.push(d.columnas.map((c) => ({ v: c.etiqueta, e: 'encabezado' })));
  const cab = filas.length;
  for (const f of d.filas) filas.push(d.columnas.map((c) => celdaExcel(f[c.campo], c, d.zona)));
  filas.push(d.columnas.map((c, i): CeldaXlsx => { const n = numeroODato(d.totales[c.campo]); return n !== null ? { v: c.formato === 'dinero' ? Math.round(n * 100) / 100 : n, e: c.formato === 'dinero' ? 'total_dinero' : 'total_numero' } : { v: i === 0 ? 'Totales' : null, e: 'total_texto' }; }));
  for (const n of d.notas) filas.push([], [{ v: n, e: 'texto' }]);
  return crearXlsx(d.titulo, filas, d.columnas.map((c) => (c.ancho ? 34 : c.formato === 'fecha' ? 18 : Math.max(13, c.etiqueta.length + 3))), cab, cab + d.filas.length);
}

export function descargarExcel(d: DocumentoReporte): void {
  const url = URL.createObjectURL(libroExcel(d)); const a = document.createElement('a');
  a.href = url; a.download = `${d.archivo}.xlsx`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 059: tabla simple, con los importes como número y sin textos que una hoja de cálculo pueda evaluar. */
export function filasCsv(d: DocumentoReporte): Record<string, unknown>[] {
  return d.filas.map((f) => Object.fromEntries(d.columnas.map((c) => { const v = f[c.campo]; const n = esNumero(c) ? numeroODato(v) : null; const t = v === null || v === undefined ? '' : texto(v, c); return [c.campo, n ?? (/^[=+@\t\r]|^-(?!\d)/.test(t) ? `'${t}` : t)]; })));
}
export function descargarCsv(d: DocumentoReporte): void { exportarCsv(`${d.archivo}.csv`, d.columnas.map((c) => ({ clave: c.campo, etiqueta: c.etiqueta })), filasCsv(d)); }

/** La letra del PDF no trae el signo menos tipográfico; se escribe con guion. */
const paraPdf = (t: string) => t.replace(/\u2212/g, '-');

export function documentoPdf(d: DocumentoReporte): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });
  const x0 = 12; const ancho = doc.internal.pageSize.getWidth() - 24; const alto = doc.internal.pageSize.getHeight() - 14;
  const tam = d.columnas.length > 10 ? 6.5 : 8; const pesos = d.columnas.map((c) => (c.ancho ? 2.2 : c.formato === 'texto' || !c.formato ? 1.3 : 1)); const suma = pesos.reduce((a, b) => a + b, 0); const w = pesos.map((p) => (p / suma) * ancho);
  let y = 14;
  doc.setFont('helvetica', 'bold').setFontSize(13).text(tituloDe(d), x0, y); y += 5;
  doc.setFont('helvetica', 'normal').setFontSize(8);
  for (const t of encabezado(d)) for (const l of doc.splitTextToSize(t, ancho) as string[]) { doc.text(l, x0, y); y += 3.8; }
  y += 2;
  const fila = (v: string[], negrita: boolean): void => {
    doc.setFont('helvetica', negrita ? 'bold' : 'normal').setFontSize(tam);
    const lineas = v.map((t, i) => (doc.splitTextToSize(t, w[i] - 2) as string[]).slice(0, 3)); const h = Math.max(1, ...lineas.map((l) => l.length)) * tam * 0.42 + 1.4;
    if (y + h > alto) { doc.addPage(); y = 14; if (!negrita) { cabecera(); doc.setFont('helvetica', 'normal').setFontSize(tam); } }
    let x = x0;
    lineas.forEach((l, i) => { const der = esNumero(d.columnas[i]); l.forEach((t, k) => doc.text(t, der ? x + w[i] - 2 : x, y + tam * 0.35 + k * tam * 0.42, { align: der ? 'right' : 'left' })); x += w[i]; });
    y += h;
  };
  const linea = (): void => { doc.setDrawColor(150).setLineWidth(0.2).line(x0, y, x0 + ancho, y); y += 0.8; };
  const cabecera = (): void => { fila(d.columnas.map((c) => c.etiqueta), true); linea(); };
  cabecera();
  for (const f of d.filas) fila(d.columnas.map((c) => texto(f[c.campo], c)), false);
  linea(); fila(d.columnas.map((c, i) => (numeroODato(d.totales[c.campo]) !== null ? texto(d.totales[c.campo], c) : i === 0 ? 'Totales' : '')), true);
  doc.setFont('helvetica', 'normal').setFontSize(7.5); y += 2;
  for (const n of d.notas) for (const l of doc.splitTextToSize(paraPdf(n), ancho) as string[]) { if (y > alto) { doc.addPage(); y = 14; } doc.text(l, x0, y); y += 3.6; }
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) { doc.setPage(p); doc.setFont('helvetica', 'normal').setFontSize(7.5).text(`Página ${p} de ${n}`, x0 + ancho, alto + 7, { align: 'right' }); }
  return doc;
}
export function descargarPdf(d: DocumentoReporte): void { documentoPdf(d).save(`${d.archivo}.pdf`); }

export function htmlImpresion(d: DocumentoReporte): string {
  const td = (t: string, c: ColumnaReporte) => `<td${esNumero(c) ? ' class="n"' : ''}>${escaparHtml(t)}</td>`;
  return `<h1>${escaparHtml(tituloDe(d))}</h1>${encabezado(d).map((t) => `<p>${escaparHtml(t)}</p>`).join('')}<table><thead><tr>${d.columnas.map((c) => `<th${esNumero(c) ? ' class="n"' : ''}>${escaparHtml(c.etiqueta)}</th>`).join('')}</tr></thead><tbody>${
    d.filas.map((f) => `<tr>${d.columnas.map((c) => td(texto(f[c.campo], c), c)).join('')}</tr>`).join('')}<tr class="t">${d.columnas.map((c, i) => td(numeroODato(d.totales[c.campo]) !== null ? texto(d.totales[c.campo], c) : i === 0 ? 'Totales' : '', c)).join('')}</tr></tbody></table>${d.notas.map((n) => `<p>${escaparHtml(n)}</p>`).join('')}`;
}
export function imprimirReporte(d: DocumentoReporte): void {
  imprimirHtml(tituloDe(d), htmlImpresion(d), `@page{size:letter landscape;margin:12mm} body{font-family:Arial,sans-serif;font-size:${d.columnas.length > 10 ? 8 : 9.5}px} h1{font-size:16px;margin:0 0 4px} p{margin:2px 0;color:#444} table{width:100%;border-collapse:collapse;margin:8px 0} thead{display:table-header-group} tr{break-inside:avoid} th,td{border-bottom:1px solid #ccc;padding:3px 4px;text-align:left;vertical-align:top;overflow-wrap:anywhere} th{border-bottom:1px solid #000} .n{text-align:right} .t td{font-weight:bold;border-top:1px solid #000}`, 1000);
}
