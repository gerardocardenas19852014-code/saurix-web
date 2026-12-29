import { signal } from '@angular/core';

/**
 * 034 (N-08) — estado compartido de «esta pestaña tiene una versión anterior» y de las operaciones de dinero o inventario
 * cuya respuesta se perdió. Sin dependencias, para que lo usen el cliente de Supabase, el enrutador y la interfaz.
 */
/** El servidor respondió VERSION_DESACTUALIZADA, o falta un fragmento de la compilación. Nunca recarga solo: muestra el aviso. */
export const versionDesactualizada = signal(false);
/** La pantalla visible tiene una captura que se perdería al recargar (por ejemplo, un ticket con productos). */
export const capturaEnCurso = signal(false);

const CLAVE = 'saurix.operaciones-pendientes';
const CADUCA_MS = 24 * 3600_000;

export interface OperacionPendiente { funcion: string; clave: string; momento: number; usuario: string }
interface DestinoOperacion { esquema: 'ventas' | 'inventario'; tabla: string; columna: string; nombre: string; detalle: string; parametro?: string }

/** Operaciones con clave propia: dónde comprobar si quedaron registradas. */
export const OPERACIONES_CON_CLAVE: Record<string, DestinoOperacion> = {
  fn_venta_registrar: { esquema: 'ventas', tabla: 'venta', columna: 'clave_operacion', nombre: 'La venta', detalle: 'folio,total' },
  fn_pedido_tienda_cargar_a_venta: { esquema: 'ventas', tabla: 'venta', columna: 'clave_operacion', nombre: 'La venta del pedido', detalle: 'folio,total' },
  fn_cxc_registrar_abono: { esquema: 'ventas', tabla: 'abono_cuenta_por_cobrar', columna: 'clave_operacion', nombre: 'El abono', detalle: 'monto' },
  fn_devolucion_registrar: { esquema: 'ventas', tabla: 'devolucion', columna: 'clave_operacion', nombre: 'La devolución', detalle: 'folio,total_reembolsado' },
  fn_caja_movimiento: { esquema: 'ventas', tabla: 'movimiento_caja', columna: 'clave_operacion', nombre: 'El movimiento de caja', detalle: 'concepto,monto' },
  fn_caja_cerrar: { esquema: 'ventas', tabla: 'turno_caja', columna: 'clave_cierre', nombre: 'El cierre de caja', detalle: 'monto_cierre_contado' },
  fn_conteo_fisico_guardar: { esquema: 'inventario', tabla: 'conteo_fisico', columna: 'clave_operacion', nombre: 'El conteo físico', detalle: 'total_productos' },
  fn_movimiento_masivo_registrar: { esquema: 'inventario', tabla: 'movimiento_inventario', columna: 'operacion_masiva_id', nombre: 'El movimiento de inventario', detalle: 'cantidad', parametro: 'p_operacion_id' },
  fn_orden_compra_recibir: { esquema: 'inventario', tabla: 'orden_compra_recepcion_operacion', columna: 'operacion_id', nombre: 'La recepción de compra', detalle: 'orden_compra_id', parametro: 'p_operacion_id' },
};

export interface AlmacenSesion { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
const almacen = (): AlmacenSesion | null => { try { return globalThis.sessionStorage ?? null; } catch { return null; } };

export function leerPendientes(a = almacen(), ahora = Date.now()): OperacionPendiente[] {
  try {
    const x = JSON.parse(a?.getItem(CLAVE) ?? '[]') as OperacionPendiente[];
    return Array.isArray(x) ? x.filter((o) => !!OPERACIONES_CON_CLAVE[o?.funcion] && typeof o.clave === 'string' && ahora - o.momento < CADUCA_MS) : [];
  } catch { return []; }
}
function guardar(lista: OperacionPendiente[], a: AlmacenSesion | null): void {
  try { if (lista.length) a?.setItem(CLAVE, JSON.stringify(lista.slice(-10))); else a?.removeItem(CLAVE); } catch { /* sin almacenamiento: solo se pierde el aviso */ }
}
export function olvidarPendiente(clave: string, a = almacen()): void { guardar(leerPendientes(a).filter((o) => o.clave !== clave), a); }

/** Clave de operación de una llamada RPC que mueve dinero o inventario; null si no aplica (consultas y vistas previas). */
export function operacionDe(url: string, cuerpo: unknown): { funcion: string; clave: string } | null {
  const funcion = /\/rpc\/([a-z0-9_]+)/.exec(url)?.[1] ?? '';
  if (!OPERACIONES_CON_CLAVE[funcion] || typeof cuerpo !== 'string') return null;
  try {
    const c = JSON.parse(cuerpo) as Record<string, unknown>;
    const clave = c[OPERACIONES_CON_CLAVE[funcion].parametro ?? 'p_clave_operacion'];
    return typeof clave === 'string' && c['p_solo_calcular'] !== true ? { funcion, clave } : null;
  } catch { return null; }
}

/** fetch del cliente de Supabase: anota la operación antes de enviarla y la olvida solo cuando el servidor contestó. */
export function crearFetchVigilado(base: typeof fetch, usuario: () => string, a = almacen()): typeof fetch {
  return async (entrada, opciones) => {
    const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
    const op = operacionDe(url, opciones?.body);
    if (op) guardar([...leerPendientes(a).filter((o) => o.clave !== op.clave), { ...op, momento: Date.now(), usuario: usuario() }], a);
    const r = await base(entrada, opciones); // si falla la red, la operación queda anotada como incierta
    if (op && r.status < 500) olvidarPendiente(op.clave, a);
    if (r.status >= 400 && r.status < 500 && url.includes('/rpc/')) {
      void r.clone().text().then((t) => { if (t.includes('VERSION_DESACTUALIZADA')) versionDesactualizada.set(true); }).catch(() => undefined);
    }
    return r;
  };
}
