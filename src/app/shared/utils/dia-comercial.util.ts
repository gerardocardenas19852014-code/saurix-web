/**
 * 91.4.3.12 (H-03 · P-03): día comercial. La base trabaja en UTC; el día de la operación se calcula con la zona
 * horaria del navegador del punto de venta (mismo criterio que Historial de ventas v2). Nunca sumar o restar horas
 * fijas: la zona IANA resuelve cambios de horario y fronteras.
 */

/** Zona IANA del navegador (p. ej. America/Mexico_City); 'UTC' si el navegador no la expone. */
export function zonaComercial(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Fecha YYYY-MM-DD del día LOCAL (no `toISOString()`, que da el día UTC: a las 23:31 del 18 en México ya es el 19). */
export function fechaLocalISO(fecha: Date = new Date()): string {
  const a = fecha.getFullYear();
  const m = String(fecha.getMonth() + 1).padStart(2, '0');
  const d = String(fecha.getDate()).padStart(2, '0');
  return `${a}-${m}-${d}`;
}

/** Primer día del mes local, en YYYY-MM-DD. */
export function inicioMesLocalISO(fecha: Date = new Date()): string {
  return fechaLocalISO(new Date(fecha.getFullYear(), fecha.getMonth(), 1));
}

/** ¿El error de PostgREST indica que la función todavía no existe en el servidor? (para caer a la versión anterior). */
export function funcionNoDisponible(error: { code?: string } | null | undefined): boolean {
  return error?.code === 'PGRST202' || error?.code === '42883';
}

/** «YYYY-MM-DD» (fecha sin hora) → «dd/mm/aaaa» sin pasar por Date: `new Date('2026-12-18')` es medianoche UTC
 *  y en México se mostraría como 17/12. Si recibe fecha con hora, usa la hora local del navegador. */
export function formatearFechaDia(valor: string | null | undefined): string {
  if (!valor) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? valor : d.toLocaleDateString('es-MX');
}
