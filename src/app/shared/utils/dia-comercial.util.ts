/**
 * Día comercial (H-03 · P-03).
 *
 * 91.4.3.13 (D-ZONA): el día comercial depende de la zona horaria de la EMPRESA, no del dispositivo de quien
 * consulta. El servidor la resuelve (seguridad.fn_dia_comercial → empresa → zona predeterminada del sistema) y la
 * interfaz la usa para calcular «hoy» y mostrar horas. Así el mismo movimiento cae en el mismo día desde cualquier
 * dispositivo o ubicación. Nunca se suman o restan horas fijas: la zona IANA resuelve cambios de horario.
 */

/** Zona predeterminada mientras no se ha leído la de la empresa (igual que privado.parametro_sistema). */
export const ZONA_PREDETERMINADA = 'America/Mexico_City';

let zonaActual: string | null = null;
let origenActual: 'empresa' | 'predeterminada' | 'sin_configurar' | 'local' = 'local';

/** Establece la zona comercial de la empresa de la sesión (la llama AuthService al iniciar o restaurar sesión). */
export function establecerZonaComercial(zona: string | null | undefined, origen: typeof origenActual = 'empresa'): void {
  zonaActual = zonaValida(zona) ? (zona as string) : null;
  origenActual = zonaActual ? origen : 'local';
}

/** Zona IANA del día comercial de la empresa. Sin dato del servidor, la predeterminada del sistema. */
export function zonaComercial(): string {
  return zonaActual ?? ZONA_PREDETERMINADA;
}

/** De dónde salió la zona vigente (para avisos en configuración). */
export function origenZonaComercial(): typeof origenActual {
  return origenActual;
}

function zonaValida(zona: string | null | undefined): boolean {
  if (!zona) return false;
  try {
    new Intl.DateTimeFormat('es-MX', { timeZone: zona });
    return true;
  } catch {
    return false;
  }
}

/** Lee la zona comercial de la empresa de la sesión (seguridad.fn_dia_comercial, script 171 v2). Si el servidor
 *  todavía no la tiene, conserva la predeterminada. No lanza errores. */
export async function cargarZonaComercial(sb: { schema(s: string): { rpc(fn: string, args?: object): PromiseLike<{ data: unknown; error: unknown }> } }): Promise<void> {
  try {
    const { data, error } = await sb.schema('seguridad').rpc('fn_dia_comercial', {});
    const d = (data ?? null) as { zona?: string; origen?: 'empresa' | 'predeterminada' | 'sin_configurar' } | null;
    if (!error && d?.zona) establecerZonaComercial(d.zona, d.origen ?? 'empresa');
  } catch {
    // sin la función (servidor anterior) o sin red: se usa la zona predeterminada.
  }
}

/** Fecha «YYYY-MM-DD» del día comercial del instante dado (por omisión, ahora) en la zona de la empresa.
 *  (No `toISOString()`, que da el día UTC: a las 23:31 del 18 en México ya es el 19.) */
export function fechaLocalISO(fecha: Date = new Date(), zona: string = zonaComercial()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(fecha);
  } catch {
    const a = fecha.getFullYear();
    return `${a}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`;
  }
}

/** Primer día del mes comercial vigente, en YYYY-MM-DD. */
export function inicioMesLocalISO(fecha: Date = new Date(), zona: string = zonaComercial()): string {
  return fechaLocalISO(fecha, zona).slice(0, 8) + '01';
}

/** Instante UTC (ISO) en que empieza el día comercial «YYYY-MM-DD», más `sumarDias`: para acotar columnas con hora.
 *  2026-12-30 en México → 2026-12-30T06:00:00.000Z. */
export function inicioDiaComercialUTC(dia: string, sumarDias = 0, zona: string = zonaComercial()): string {
  const [a, m, d] = dia.split('-').map(Number);
  const pared = Date.UTC(a, m - 1, d + sumarDias);
  const formato = new Intl.DateTimeFormat('en-US', { timeZone: zona, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const desfase = (t: number): number => {
    const p = Object.fromEntries(formato.formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p['year'], p['month'] - 1, p['day'], p['hour'], p['minute'], p['second']) - t;
  };
  return new Date(pared - desfase(pared - desfase(pared))).toISOString();
}

/** ¿El error de PostgREST indica que la función todavía no existe en el servidor? (para caer a la versión anterior). */
export function funcionNoDisponible(error: { code?: string } | null | undefined): boolean {
  return error?.code === 'PGRST202' || error?.code === '42883';
}

/** «YYYY-MM-DD» (fecha sin hora) → «dd/mm/aaaa» sin pasar por Date: `new Date('2026-12-18')` es medianoche UTC
 *  y en México se mostraría como 17/12. Con fecha y hora, muestra el día en la zona de la empresa. */
export function formatearFechaDia(valor: string | null | undefined): string {
  if (!valor) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return valor;
  try {
    return d.toLocaleDateString('es-MX', { timeZone: zonaComercial(), day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch {
    return d.toLocaleDateString('es-MX');
  }
}

/** Fecha y hora de una marca de tiempo en la zona de la empresa (p. ej. «18/12/26, 23:31»), igual en cualquier dispositivo. */
export function formatearFechaHoraComercial(valor: string | null | undefined): string {
  if (!valor) return '';
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return valor;
  try {
    return d.toLocaleString('es-MX', { timeZone: zonaComercial(), dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return d.toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
  }
}

/** Zonas IANA de México para la configuración de la empresa (Seguridad → Empresas). */
export const ZONAS_HORARIAS_MEXICO: { zona: string; etiqueta: string }[] = [
  { zona: 'America/Mexico_City', etiqueta: 'Centro (Ciudad de México, Guadalajara)' },
  { zona: 'America/Monterrey', etiqueta: 'Centro · Monterrey, Coahuila (Saltillo, Ramos Arizpe)' },
  { zona: 'America/Merida', etiqueta: 'Centro · Mérida' },
  { zona: 'America/Matamoros', etiqueta: 'Centro con horario de EE. UU. · Matamoros, frontera noreste' },
  { zona: 'America/Bahia_Banderas', etiqueta: 'Centro · Bahía de Banderas' },
  { zona: 'America/Cancun', etiqueta: 'Sureste (Quintana Roo)' },
  { zona: 'America/Chihuahua', etiqueta: 'Chihuahua' },
  { zona: 'America/Ciudad_Juarez', etiqueta: 'Ciudad Juárez (horario de EE. UU.)' },
  { zona: 'America/Ojinaga', etiqueta: 'Ojinaga (horario de EE. UU.)' },
  { zona: 'America/Mazatlan', etiqueta: 'Pacífico (Sinaloa, Nayarit, Baja California Sur)' },
  { zona: 'America/Hermosillo', etiqueta: 'Sonora' },
  { zona: 'America/Tijuana', etiqueta: 'Noroeste (Baja California)' },
];

/** 91.4.3.13: llama la versión v2 (día comercial de la empresa, 171 v2) y, si el servidor todavía no la tiene,
 *  la versión anterior con los mismos argumentos — sin ocultar ningún otro error. */
export async function rpcDiaComercial<T = unknown>(
  sb: { schema(s: string): { rpc(fn: string, args?: object): PromiseLike<{ data: unknown; error: unknown }> } },
  esquema: string,
  funcionV2: string,
  funcionV1: string,
  args: object,
): Promise<{ data: T | null; error: { message: string; code?: string } | null }> {
  let r = await sb.schema(esquema).rpc(funcionV2, args);
  if (funcionNoDisponible(r.error as { code?: string } | null)) r = await sb.schema(esquema).rpc(funcionV1, args);
  return { data: (r.data ?? null) as T | null, error: (r.error ?? null) as { message: string; code?: string } | null };
}
