import type { SupabaseClient } from '@supabase/supabase-js';
import { ColumnaReporte, ConsultaReporte, DefinicionReporte, FiltroReporte, IndicadorReporte, RespuestaReporte } from '../../../shared/reportes/reporte.models';
import { METODOS_PAGO } from '../venta/venta.model';
import { CANALES_SUGERIDOS } from '../venta/venta.service';

/** 059 — Historial de ventas y Reporte de comisiones con el estándar de reportes (script 221). Las reglas de importe y comisión son las de siempre. */
const dinero = (campo: string, etiqueta: string, mas: Partial<ColumnaReporte> = {}): ColumnaReporte => ({ campo, etiqueta, formato: 'dinero', ...mas });
const lista = (x: readonly string[]) => x.map((v) => ({ valor: v, etiqueta: v }));
const CANAL: FiltroReporte = { clave: 'canal', etiqueta: 'Canal de venta', tipo: 'opciones', opciones: lista(CANALES_SUGERIDOS) };

/** Mientras el servidor no tenga el 221: las consultas anteriores, sin inventar lo que no entregan. */
const exigir = (c: ConsultaReporte, permitidos: string[]): void => { if (Object.keys(c.filtros).some((k) => !['desde', 'hasta', ...permitidos].includes(k))) throw { message: 'FILTRO_NO_DISPONIBLE' }; };
async function historialAnterior(sb: SupabaseClient, c: ConsultaReporte): Promise<RespuestaReporte> {
  exigir(c, ['texto', 'estado']);
  const { data, error } = await sb.schema('ventas').rpc('fn_historial_ventas_listar_v2', { p_busqueda: c.filtros['texto'] ?? null, p_estado: c.filtros['estado'] ?? null, p_desde_fecha: c.filtros['desde'], p_hasta_fecha: c.filtros['hasta'], p_desde: c.desde, p_cantidad: c.cantidad,
    p_orden: ['folio', 'total', 'estado', 'cliente'].includes(c.orden) ? c.orden : 'fecha', p_direccion: c.desc ? 'desc' : 'asc', p_zona: 'UTC' });
  if (error) throw error;
  const f = (data ?? []) as Record<string, unknown>[];
  return { total: Number(f[0]?.['total_filas'] ?? 0), totales: {}, respaldo: true, filas: f.map((x) => ({ ...x, venta_id: x['id'], cliente: x['cliente_nombre'], vendedor: x['vendedor_nombre'], canal: x['canal'] ?? 'Mostrador' })) };
}
async function comisionesAnterior(sb: SupabaseClient, c: ConsultaReporte): Promise<RespuestaReporte> {
  if (c.vista !== 'vendedor') throw { code: 'PGRST202' };
  exigir(c, ['vendedor']);
  const { data, error } = await sb.schema('ventas').rpc('fn_reporte_comisiones_listar', { p_desde_fecha: c.filtros['desde'], p_hasta_fecha: c.filtros['hasta'], p_vendedor_id: c.filtros['vendedor'] ?? null, p_desde: c.desde, p_cantidad: c.cantidad });
  if (error) throw error;
  const f = (data ?? []) as Record<string, unknown>[]; const suma = Number(f[0]?.['suma_comision_total'] ?? 0);
  return { total: Number(f[0]?.['total_filas'] ?? 0), totales: { comision: suma }, indicadores: { comision: suma }, respaldo: true, filas: f.map((x) => ({ clave: x['usuario_id'], vendedor: x['vendedor_nombre'], ventas: x['numero_ventas'], total: x['total_ventas'], devuelto: x['total_devuelto'], neto: x['ventas_netas'], comision: x['monto_comision'],
    configurada: x['comision_tipo'] ? `${x['comision_valor']}${x['comision_tipo'] === 'Porcentaje' ? '%' : ' por venta'}` : 'Sin comisión' })) };
}
const avisoRespaldo = (r: RespuestaReporte) => (r.respaldo ? ['Vista reducida: faltan indicadores y filtros hasta que se actualice el servidor.'] : []);

export const HISTORIAL: DefinicionReporte = {
  id: 'historial-ventas', esquema: 'ventas', rpc: 'fn_rep_historial_ventas', titulo: 'Historial de ventas', descripcion: 'Todas las ventas registradas. Abre una para ver sus productos y pagos, reimprimir el ticket, devolver o cancelar.', csv: true, respaldo: historialAnterior, avisos: avisoRespaldo,
  filtros: [
    { clave: 'texto', etiqueta: 'Folio o cliente', tipo: 'texto', principal: true, ayuda: 'Folio o nombre del cliente…' },
    { clave: 'estado', etiqueta: 'Estado', tipo: 'opciones', principal: true, opciones: [{ valor: 'Completada', etiqueta: 'Completadas' }, { valor: 'Cancelada', etiqueta: 'Canceladas' }] },
    { clave: 'vendedor', etiqueta: 'Vendedor', tipo: 'opciones', catalogo: 'usuarios' }, { clave: 'cliente', etiqueta: 'Cliente', tipo: 'texto', ayuda: 'Nombre del cliente…' }, CANAL,
    { clave: 'metodo', etiqueta: 'Forma de pago', tipo: 'opciones', opciones: lista(METODOS_PAGO) }, { clave: 'bodega', etiqueta: 'Bodega', tipo: 'opciones', catalogo: 'bodegas' }, { clave: 'caja', etiqueta: 'Caja abierta por', tipo: 'opciones', catalogo: 'usuarios' },
    { clave: 'devolucion', etiqueta: 'Solo ventas con devolución', tipo: 'casilla' },
  ],
  vistas: [{
    clave: 'ventas', titulo: 'Ventas', orden: 'fecha', desc: true, verVenta: 'acciones', grafica: { titulo: 'Venta neta de los últimos 10 días con ventas', formato: 'dinero' },
    nota: 'Las devoluciones son las de estas ventas, sin importar cuándo se hicieron. Las canceladas aparecen en la lista, pero no suman.',
    indicadores: [
      { clave: 'ventas', etiqueta: 'Ventas', formato: 'entero', ayuda: 'Ventas completadas; no incluye canceladas' }, { clave: 'bruto', etiqueta: 'Venta bruta', formato: 'dinero' }, { clave: 'descuentos', etiqueta: 'Descuentos', formato: 'dinero' }, { clave: 'devoluciones', etiqueta: 'Devoluciones', formato: 'dinero' },
      { clave: 'neto', etiqueta: 'Venta neta', formato: 'dinero', ayuda: 'Venta bruta − descuentos − devoluciones' }, { clave: 'ticket', etiqueta: 'Ticket promedio', formato: 'dinero', ayuda: 'Total cobrado ÷ ventas, igual que en el Dashboard' }, { clave: 'canceladas', etiqueta: 'Canceladas', formato: 'entero' },
    ],
    columnas: [
      { campo: 'folio', etiqueta: 'Folio', fija: true }, { campo: 'fecha', etiqueta: 'Fecha', formato: 'fecha', fija: true }, { campo: 'cliente', etiqueta: 'Cliente' }, { campo: 'vendedor', etiqueta: 'Vendedor' }, dinero('bruto', 'Venta bruta', { oculta: true, sinOrden: true }), dinero('descuento', 'Descuento', { oculta: true, sinOrden: true }),
      dinero('total', 'Total'), dinero('devuelto', 'Devuelto'), dinero('neto', 'Neto', { fija: true }),
      { campo: 'estado', etiqueta: 'Estado', clase: (f) => (String(f['estado']).startsWith('Completada') && f['estado'] !== 'Completada · devuelta' ? 'grid-badge-success' : 'grid-badge-muted') },
      { campo: 'metodo', etiqueta: 'Forma de pago', sinOrden: true }, { campo: 'canal', etiqueta: 'Canal', oculta: true }, { campo: 'caja', etiqueta: 'Caja abierta por', oculta: true, sinOrden: true },
    ],
  }],
};

const indComision: IndicadorReporte[] = [
  { clave: 'ventas', etiqueta: 'Ventas consideradas', formato: 'entero' }, { clave: 'comisionable', etiqueta: 'Ventas comisionables', formato: 'dinero', ayuda: 'Venta neta de los vendedores que tienen comisión configurada' },
  { clave: 'comision', etiqueta: 'Total de comisiones', formato: 'dinero' }, { clave: 'vendedores', etiqueta: 'Vendedores con comisión', formato: 'entero' },
];
const graficaComision = { titulo: 'Comisión por vendedor', formato: 'dinero' as const };
export const COMISIONES: DefinicionReporte = {
  id: 'comisiones', esquema: 'ventas', rpc: 'fn_rep_comisiones', titulo: 'Reporte de comisiones', descripcion: 'Cuánto pagar a cada vendedor. Se calcula sobre lo vendido menos lo devuelto; las canceladas no generan comisión.', csv: true, respaldo: comisionesAnterior, avisos: avisoRespaldo,
  filtros: [
    { clave: 'vendedor', etiqueta: 'Vendedor', tipo: 'opciones', catalogo: 'usuarios', principal: true }, { clave: 'folio', etiqueta: 'Folio', tipo: 'texto', ayuda: 'Folio de la venta…' }, { clave: 'cliente', etiqueta: 'Cliente', tipo: 'texto', ayuda: 'Nombre del cliente…' }, CANAL,
    { clave: 'devolucion', etiqueta: 'Estado de la venta', tipo: 'opciones', opciones: [{ valor: 'sin', etiqueta: 'Sin devolución' }, { valor: 'con', etiqueta: 'Con devolución' }] },
  ],
  vistas: [
    { clave: 'vendedor', titulo: 'Por vendedor', orden: 'comision', desc: true, indicadores: indComision, grafica: graficaComision, nota: 'Incluye las ventas a crédito aunque no se hayan cobrado. No incluye vendedores inactivos.',
      desglose: { vista: 'detalle', titulo: 'Ver ventas', filtros: (f) => ({ vendedor: String(f['clave']) }), etiqueta: (f) => `Vendedor: ${f['vendedor']}` }, columnas: [
        { campo: 'vendedor', etiqueta: 'Vendedor', fija: true, ancho: 200 }, { campo: 'ventas', etiqueta: 'Ventas', formato: 'entero' }, dinero('total', 'Total vendido'), dinero('devuelto', 'Devuelto'), dinero('neto', 'Ventas netas'), { campo: 'configurada', etiqueta: 'Comisión configurada', sinOrden: true }, dinero('comision', 'A pagar', { fija: true })] },
    { clave: 'detalle', titulo: 'Detalle de ventas', orden: 'fecha', desc: true, verVenta: true, indicadores: indComision, grafica: graficaComision, nota: 'El total a pagar se redondea por vendedor; la suma de los renglones puede variar unos centavos.', columnas: [
      { campo: 'folio', etiqueta: 'Folio', fija: true }, { campo: 'fecha', etiqueta: 'Fecha', formato: 'fecha', fija: true }, { campo: 'vendedor', etiqueta: 'Vendedor' }, { campo: 'cliente', etiqueta: 'Cliente' }, { campo: 'canal', etiqueta: 'Canal', oculta: true }, dinero('total', 'Total'), dinero('devuelto', 'Devuelto'), dinero('neto', 'Venta neta'), { campo: 'configurada', etiqueta: 'Comisión configurada', sinOrden: true }, dinero('comision', 'Comisión', { fija: true })] },
  ],
};
