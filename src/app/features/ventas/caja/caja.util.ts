import { escaparHtml, imprimirHtml } from '../../../shared/utils/imprimir.util';
import { formatearFechaHoraComercial } from '../../../shared/utils/dia-comercial.util';
import { formatMoneda } from '../ventas.util';

/** 022 — cifras que calcula el servidor (script 191); la pantalla no suma ni corrige nada por su cuenta. */
export interface DesgloseCaja { fondo: number; ventas: number; abonos: number; entradas: number; salidas: number; reembolsos: number; cancelaciones: number; tarjeta: number; transferencia: number; credito: number; operaciones: number; esperado: number }
export interface MovimientoCaja { id: number; tipo: 'entrada' | 'salida'; monto: number; concepto: string; fecha: string }
export interface EstadoCaja { abierta: boolean; turno_id?: number; fecha_apertura?: string; desglose?: DesgloseCaja; movimientos?: MovimientoCaja[] }
export interface ComprobanteCaja { turno_id: number; usuario: string; fecha_apertura: string; fecha_cierre: string | null; desglose: DesgloseCaja | null; esperado: number | null; contado: number | null; diferencia: number | null; observacion: string | null }

export const RENGLONES_CAJA: { clave: keyof DesgloseCaja; etiqueta: string }[] = [
  { clave: 'fondo', etiqueta: 'Fondo inicial' }, { clave: 'ventas', etiqueta: 'Ventas en efectivo' }, { clave: 'abonos', etiqueta: 'Abonos en efectivo' }, { clave: 'entradas', etiqueta: 'Entradas de efectivo' },
  { clave: 'reembolsos', etiqueta: 'Devoluciones en efectivo' }, { clave: 'cancelaciones', etiqueta: 'Cancelaciones en efectivo' }, { clave: 'salidas', etiqueta: 'Salidas de efectivo' },
];
export const OTROS_CAJA: { clave: keyof DesgloseCaja; etiqueta: string }[] = [{ clave: 'tarjeta', etiqueta: 'Tarjeta' }, { clave: 'transferencia', etiqueta: 'Transferencia' }, { clave: 'credito', etiqueta: 'Crédito otorgado' }];

/** Importe escrito por el usuario → centavos enteros; null si está vacío o no es un importe con dos decimales como máximo. */
export function centavos(texto: unknown): number | null {
  const t = String(texto ?? '').trim().replace(',', '.');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}
export function diferenciaCaja(contado: unknown, esperado: number): number | null {
  const c = centavos(contado); return c === null ? null : (c - Math.round(esperado * 100)) / 100;
}
export const textoDiferencia = (d: number | null): string => (d === null ? 'Sin captura' : d === 0 ? 'Cuadra' : d < 0 ? 'Faltante' : 'Sobrante');

const MENSAJES: [RegExp, string][] = [
  [/CAJA_YA_ABIERTA/, 'Esta caja ya tiene fondo u operaciones. Registra una entrada de efectivo o ciérrala primero.'], [/CAJA_YA_CERRADA/, 'Esta caja ya se cerró. No se registró otro cierre.'],
  [/CAJA_NO_ABIERTA/, 'Abre la caja antes de registrar movimientos.'], [/CAJA_NO_ENCONTRADA/, 'Solo puedes cerrar tu propia caja.'], [/OBSERVACION_REQUERIDA/, 'Explica la diferencia de caja en la observación.'],
  [/CONCEPTO_REQUERIDO/, 'Describe el movimiento (al menos 3 letras).'], [/IMPORTE_INVALIDO/, 'Revisa el importe: máximo dos decimales.'], [/CLAVE_REUTILIZADA/, 'Este movimiento ya se registró con otros datos. Actualiza la pantalla.'],
  [/SIN_LICENCIA/, 'El módulo Ventas no está habilitado para tu empresa.'], [/40001|CAJA_CERRADA/, 'La caja se cerró durante la operación. Intenta de nuevo.'],
];
export function mensajeCaja(e: unknown): string {
  const x = e as { message?: string; code?: string } | null; const t = `${x?.code ?? ''} ${x?.message ?? ''}`;
  return MENSAJES.find(([r]) => r.test(t))?.[1] ?? (x?.code ? 'No se pudo completar la operación de caja. Intenta de nuevo.' : 'No hubo respuesta del servidor. Vuelve a intentar: si ya se había registrado, no se duplica.');
}

/** Comprobante de cierre: mismas cifras que guardó el servidor, en papel de ticket. */
export function htmlComprobante(c: ComprobanteCaja, empresa: string): string {
  const f = (t: string, v: string, fuerte = false) => `<div class="r${fuerte ? ' f' : ''}"><span>${escaparHtml(t)}</span><span>${escaparHtml(v)}</span></div>`;
  const d = c.desglose;
  return `<h1>Cierre de caja</h1><p>${escaparHtml(empresa)}</p><p>Caja ${c.turno_id} · ${escaparHtml(c.usuario)}</p><p>Apertura: ${escaparHtml(formatearFechaHoraComercial(c.fecha_apertura))}</p><p>Cierre: ${c.fecha_cierre ? escaparHtml(formatearFechaHoraComercial(c.fecha_cierre)) : '—'}</p><hr>`
    + (d ? RENGLONES_CAJA.filter((r) => r.clave === 'fondo' || d[r.clave] !== 0).map((r) => f(r.etiqueta, formatMoneda(d[r.clave]))).join('') : '')
    + f('Efectivo esperado', c.esperado === null ? '—' : formatMoneda(c.esperado), true) + f('Efectivo contado', c.contado === null ? 'Sin captura' : formatMoneda(c.contado), true) + f(`Diferencia${c.diferencia ? ` (${textoDiferencia(c.diferencia).toLowerCase()})` : ''}`, c.diferencia === null ? 'Sin captura' : formatMoneda(c.diferencia), true)
    + (d ? `<hr><p>No es efectivo:</p>${OTROS_CAJA.map((r) => f(r.etiqueta, formatMoneda(d[r.clave]))).join('')}` : '')
    + (c.observacion ? `<hr><p>Observación: ${escaparHtml(c.observacion)}</p>` : '') + '<div class="firma">Firma</div>';
}
export function imprimirComprobante(c: ComprobanteCaja, empresa: string): void {
  imprimirHtml(`Cierre de caja ${c.turno_id}`, htmlComprobante(c, empresa), '@page{margin:4mm} body{font-size:12px;padding:4px} h1{font-size:15px;margin:0 0 4px;text-align:center} p{margin:2px 0} .r{display:flex;justify-content:space-between;gap:8px;margin:2px 0} .f{font-weight:bold} hr{border:0;border-top:1px dashed #000} .firma{margin-top:40px;border-top:1px solid #000;text-align:center;padding-top:4px}', 320);
}
