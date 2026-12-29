import { formatMoneda } from '../../features/inventario/productos/producto.util';

/** 015 — un costo que el servidor no entrega (sin permiso) se muestra con guion; nunca como $0.00. */
export function monedaODato(valor: number | null | undefined): string { return valor === null || valor === undefined ? '—' : formatMoneda(valor); }
/** 039 — costo UNITARIO: 2 decimales como mínimo y hasta 6 cuando los tiene ($0.035, $34.722222). Los importes siguen en 2. */
const COSTO_UNITARIO = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 6 });
export function costoODato(valor: number | null | undefined): string { return valor === null || valor === undefined ? '—' : COSTO_UNITARIO.format(valor); }
/** Quita el ruido de coma flotante (0.1 × 3) sin perder los 6 decimales que guarda el servidor. */
export function redondearCosto(valor: number): number { return Math.round((valor + Number.EPSILON) * 1e6) / 1e6; }
export function numeroONulo(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v); return Number.isFinite(n) ? n : null;
}
