import { formatMoneda } from '../../features/inventario/productos/producto.util';

/** 015 — un costo que el servidor no entrega (sin permiso) se muestra con guion; nunca como $0.00. */
export function monedaODato(valor: number | null | undefined): string { return valor === null || valor === undefined ? '—' : formatMoneda(valor); }
export function numeroONulo(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v); return Number.isFinite(n) ? n : null;
}
