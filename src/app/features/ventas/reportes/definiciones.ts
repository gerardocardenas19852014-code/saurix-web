import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { ColumnaReporte, DefinicionReporte, FilaReporte, FiltroReporte, IndicadorReporte, VistaReporte, numeroODato } from '../../../shared/reportes/reporte.models';

/** SAURIX-REP-001 — definiciones 006 a 010 (script 186). Los importes son los cobrados; la utilidad se separa del impuesto solo si la empresa lo activa (205). */
/** 01.04: lo que necesita los scripts 191, 192 y 195 (desglose, conteo de caja, vencimientos y motivos) solo se define con la bandera. */
const D = FUNCIONES_SERVIDOR.reportesDetalle;
const si = <T>(x: T[]): T[] => (D ? x : []);
const dinero = (campo: string, etiqueta: string, mas: Partial<ColumnaReporte> = {}): ColumnaReporte => ({ campo, etiqueta, formato: 'dinero', ...mas });
const clave = (f: FilaReporte) => String(f['clave']);
/** Desglose de un renglón agregado de ventas o utilidad en sus partidas. */
const desglosar = (filtro: string, etiqueta: string): Pick<VistaReporte, 'desglose'> => (D
  ? { desglose: { vista: 'detalle', titulo: 'Ver ventas', filtros: (f) => (filtro === 'dia' ? { desde: clave(f), hasta: clave(f) } : { [filtro]: clave(f) }), etiqueta: (f) => `${etiqueta}: ${filtro === 'dia' ? clave(f).split('-').reverse().join('/') : f['nombre']}` } }
  : {});
const TEXTO: FiltroReporte = { clave: 'texto', etiqueta: 'Producto', tipo: 'texto', principal: true, ayuda: 'Nombre o código exacto…' };
const COMUNES: FiltroReporte[] = [
  { clave: 'categoria', etiqueta: 'Categoría', tipo: 'opciones', catalogo: 'categorias' }, { clave: 'bodega', etiqueta: 'Bodega', tipo: 'opciones', catalogo: 'bodegas' },
  { clave: 'vendedor', etiqueta: 'Vendedor', tipo: 'opciones', catalogo: 'usuarios' },
];
const nombreSegun = (producto: boolean, etiqueta: string): ColumnaReporte[] => producto
  ? [{ campo: 'codigo', etiqueta: 'Código' }, { campo: 'nombre', etiqueta: 'Producto', fija: true, ancho: 220 }, { campo: 'categoria', etiqueta: 'Categoría' }]
  : [{ campo: 'nombre', etiqueta, fija: true, formato: etiqueta === 'Día' ? 'dia' : 'texto' }];

const colVentas: ColumnaReporte[] = [
  { campo: 'tickets', etiqueta: 'Ventas', formato: 'entero' }, { campo: 'unidades', etiqueta: 'Vendidas', formato: 'numero' }, { campo: 'unidades_devueltas', etiqueta: 'Devueltas', formato: 'numero' },
  { campo: 'unidades_netas', etiqueta: 'Unidades netas', formato: 'numero', oculta: true }, { campo: 'bruto', etiqueta: 'Venta bruta', formato: 'dinero' }, { campo: 'descuentos', etiqueta: 'Descuentos', formato: 'dinero' },
  { campo: 'devoluciones', etiqueta: 'Devoluciones', formato: 'dinero' }, { campo: 'neto', etiqueta: 'Venta neta', formato: 'dinero', fija: true }, { campo: 'participacion', etiqueta: '% del total', formato: 'porcentaje' },
  { campo: 'precio_promedio', etiqueta: 'Precio promedio', formato: 'dinero', oculta: true },
];
const indVentas: IndicadorReporte[] = [
  { clave: 'neto', etiqueta: 'Venta neta', formato: 'dinero' }, { clave: 'tickets', etiqueta: 'Ventas', formato: 'entero' }, { clave: 'unidades', etiqueta: 'Unidades netas', formato: 'numero' },
  { clave: 'descuentos', etiqueta: 'Descuentos', formato: 'dinero' }, { clave: 'devoluciones', etiqueta: 'Devoluciones', formato: 'dinero' },
];

const colDetalle: ColumnaReporte[] = [
  { campo: 'fecha', etiqueta: 'Fecha', formato: 'fecha', fija: true }, { campo: 'tipo', etiqueta: 'Tipo' }, { campo: 'folio', etiqueta: 'Folio', fija: true }, { campo: 'cliente', etiqueta: 'Cliente', sinOrden: true }, { campo: 'vendedor', etiqueta: 'Vendedor' },
  { campo: 'codigo', etiqueta: 'Código', oculta: true }, { campo: 'nombre', etiqueta: 'Producto', ancho: 200 }, { campo: 'cantidad', etiqueta: 'Cantidad', formato: 'numero' }, dinero('bruto', 'Venta bruta', { oculta: true }), dinero('descuento', 'Descuento', { oculta: true }), dinero('neto', 'Venta neta', { fija: true }),
];

export const VENTAS_PRODUCTO: DefinicionReporte = {
  id: 'ventas-producto', esquema: 'ventas', rpc: 'fn_rep_ventas_producto', titulo: 'Ventas por producto', descripcion: 'Qué vendes más. Las ventas cuentan en su fecha y las devoluciones en la suya; las canceladas no cuentan.',
  filtros: [TEXTO, ...COMUNES],
  vistas: [
    { clave: 'producto', titulo: 'Por producto', orden: 'neto', desc: true, columnas: [...nombreSegun(true, 'Producto'), ...colVentas], indicadores: indVentas, grafica: { titulo: 'Los 10 productos con mayor venta neta', formato: 'dinero' }, ...desglosar('producto', 'Producto') },
    { clave: 'categoria', titulo: 'Por categoría', orden: 'neto', desc: true, columnas: [...nombreSegun(false, 'Categoría'), ...colVentas], indicadores: indVentas, grafica: { titulo: 'Las 10 categorías con mayor venta neta', formato: 'dinero' }, ...desglosar('categoria', 'Categoría') },
    ...si<VistaReporte>([{ clave: 'detalle', titulo: 'Detalle', orden: 'fecha', desc: true, verVenta: true, columnas: colDetalle, indicadores: indVentas, grafica: { titulo: 'Los 10 productos con mayor venta neta', formato: 'dinero' } }]),
  ],
};

const F = FUNCIONES_SERVIDOR.impuestosUtilidad;
const colUtilidad: ColumnaReporte[] = [
  { campo: 'unidades', etiqueta: 'Unidades netas', formato: 'numero' }, { campo: 'neto', etiqueta: 'Venta neta', formato: 'dinero' }, { campo: 'neto_sin_costo', etiqueta: 'Venta sin costo', formato: 'dinero' },
  { campo: 'neto_con_costo', etiqueta: 'Venta con costo', formato: 'dinero', oculta: D }, ...(F ? [{ campo: 'impuestos', etiqueta: 'Impuesto separado', formato: 'dinero' as const, sinOrden: true, oculta: true }, { campo: 'neto_sin_fiscal', etiqueta: 'Venta sin información fiscal', formato: 'dinero' as const, sinOrden: true, oculta: true }] : []), { campo: 'costo', etiqueta: 'Costo', formato: 'dinero' }, { campo: 'utilidad', etiqueta: 'Utilidad', formato: 'dinero', fija: true }, { campo: 'margen', etiqueta: 'Margen', formato: 'porcentaje', fija: true },
];
const indUtilidad: IndicadorReporte[] = [
  { clave: 'utilidad', etiqueta: 'Utilidad bruta', formato: 'dinero' }, { clave: 'margen', etiqueta: 'Margen', formato: 'porcentaje' }, { clave: 'neto_con_costo', etiqueta: 'Venta con costo conocido', formato: 'dinero' },
  { clave: 'costo', etiqueta: 'Costo de lo vendido', formato: 'dinero' }, ...si<IndicadorReporte>([{ clave: 'rendimiento', etiqueta: 'Rendimiento sobre costo', formato: 'porcentaje', ayuda: 'Utilidad ÷ costo de lo vendido' }]), { clave: 'cobertura', etiqueta: 'Venta cubierta por costo', formato: 'porcentaje', ayuda: 'Parte de la venta neta de la que se conoce el costo' },
];
const NOTA_UTILIDAD = 'Utilidad = venta neta − costo guardado al vender. Margen = utilidad ÷ venta con costo. Rendimiento = utilidad ÷ costo. Los porcentajes salen de los totales, no de promediar renglones.'
  + (F ? ' Si tu empresa separa impuestos, venta y costo se comparan sin el IVA que cada uno incluya.' : '');
const vistaUtilidad = (vista: string, titulo: string, columna: string, orden: string, grafica: string): VistaReporte => ({
  clave: vista, titulo, orden, desc: true, columnas: [...nombreSegun(vista === 'producto', columna), ...colUtilidad], indicadores: indUtilidad, grafica: { titulo: grafica, formato: 'dinero' as const },
  ...(D ? { nota: NOTA_UTILIDAD } : {}), ...desglosar(vista, columna),
});

export const UTILIDAD: DefinicionReporte = {
  id: 'utilidad', esquema: 'ventas', rpc: 'fn_rep_utilidad', titulo: 'Utilidad y margen de ganancia', descripcion: 'Venta neta menos el costo que tenía el producto al venderlo. No incluye renta, sueldos ni otros gastos.',
  filtros: [TEXTO, ...COMUNES],
  vistas: [
    vistaUtilidad('producto', 'Por producto', 'Producto', 'utilidad', 'Los 10 productos con mayor utilidad'), vistaUtilidad('categoria', 'Por categoría', 'Categoría', 'utilidad', 'Las 10 categorías con mayor utilidad'),
    vistaUtilidad('dia', 'Por día', 'Día', 'nombre', 'Los 10 días con mayor utilidad'), vistaUtilidad('vendedor', 'Por vendedor', 'Vendedor', 'utilidad', 'Los 10 vendedores con mayor utilidad'),
    ...si<VistaReporte>([{ clave: 'detalle', titulo: 'Detalle', orden: 'fecha', desc: true, verVenta: true, indicadores: indUtilidad, grafica: { titulo: 'Los 10 productos con mayor utilidad', formato: 'dinero' }, nota: NOTA_UTILIDAD,
      columnas: [...colDetalle, { campo: 'costo_unitario', etiqueta: 'Costo unitario', formato: 'costo', sinOrden: true, oculta: true }, dinero('costo', 'Costo', { sinOrden: true }), dinero('utilidad', 'Utilidad', { sinOrden: true, fija: true }), { campo: 'situacion_costo', etiqueta: 'Origen del costo', sinOrden: true }] }]),
  ],
  avisos: (r) => {
    const c = r.costos;
    if (c) {
      const $ = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
      const i = r.indicadores ?? {};
      return [
        ...(!F || !r.indicadores ? [] : (i['separa_impuestos'] as unknown) === true
          ? [`Utilidad sin impuestos: se separaron ${$(i['impuestos'] ?? 0)} de impuesto cobrado.`, ...((i['neto_sin_fiscal'] ?? 0) > 0.005 ? [`${$(i['neto_sin_fiscal'] ?? 0)} de venta no tiene información fiscal (ventas anteriores a activarlo, o productos con impuesto sin definir) y no entra en la utilidad.`] : [])]
          : ['Utilidad antes de separar impuestos: si tus precios incluyen IVA, la utilidad real es menor. El administrador puede separarlo en Ventas › Impuestos en la utilidad.']),
        ...(c.renglones_faltantes > 0 ? [`Atención: ${c.renglones_faltantes} renglones vendidos (${$(c.faltante)}) debían tener costo y no lo tienen. No entran en la utilidad. Avisa a soporte de Saurix.`] : []),
        ...(c.sin_captura > 0.005 ? [`${$(c.sin_captura)} de venta es de fechas en que Saurix no guardaba el costo. No se rellena con el costo actual.`] : []),
        ...(c.indeterminado > 0.005 ? [`${$(c.indeterminado)} de venta es de productos con costo en $0.00 sin confirmar. Si de verdad no cuestan, confírmalo en Productos; si no, captura su costo.`] : []),
        ...(c.no_aplica > 0.005 ? [`${$(c.no_aplica)} de venta es de cobros libres, que no tienen costo.`] : []),
      ];
    }
    const sin = numeroODato(r.totales['neto_sin_costo']) ?? 0;
    return sin > 0.005 ? ['Una parte de la venta no tiene costo conocido y no entra en la utilidad ni en el margen: ventas anteriores a que Saurix guardara el costo, cobros libres o productos con costo en cero. No se usa el costo actual para rellenarlas.'] : [];
  },
};

const METODOS = ['Efectivo', 'Tarjeta', 'Transferencia', 'Crédito'].map((v) => ({ valor: v, etiqueta: v }));
const indCaja: IndicadorReporte[] = [
  { clave: 'recibido', etiqueta: 'Dinero recibido', formato: 'dinero', ayuda: 'Ventas y abonos menos reembolsos y cancelaciones' }, { clave: 'efectivo', etiqueta: 'Efectivo esperado', formato: 'dinero' },
  { clave: 'tarjeta', etiqueta: 'Tarjeta', formato: 'dinero' }, { clave: 'transferencia', etiqueta: 'Transferencia', formato: 'dinero' }, { clave: 'credito', etiqueta: 'Crédito otorgado', formato: 'dinero', ayuda: 'No es dinero recibido' },
];
const graficaCaja = { titulo: 'Dinero recibido por forma de pago', formato: 'dinero' as const };

export const CAJA: DefinicionReporte = {
  id: 'caja', esquema: 'ventas', rpc: 'fn_rep_caja', titulo: 'Cortes de caja y formas de pago', descripcion: 'Entradas y salidas de dinero en la fecha en que ocurrieron. El crédito y los puntos no son dinero recibido.',
  filtros: [
    { clave: 'usuario', etiqueta: 'Usuario', tipo: 'opciones', catalogo: 'usuarios' }, { clave: 'metodo', etiqueta: 'Forma de pago', tipo: 'opciones', opciones: METODOS, ...(D ? { vistas: ['formas', 'corte', 'movimientos'] } : {}) },
    { clave: 'tipo', etiqueta: 'Movimiento', tipo: 'opciones', vistas: ['movimientos'], opciones: ['Venta', 'Abono', 'Reembolso', 'Cancelación', 'Devolución a crédito', 'Fondo de apertura', ...si(['Entrada de efectivo', 'Salida de efectivo'])].map((v) => ({ valor: v, etiqueta: v })) },
    ...si<FiltroReporte>([{ clave: 'situacion', etiqueta: 'Resultado del conteo', tipo: 'opciones', vistas: ['turnos'], opciones: ['Abierta', 'Sin captura', 'Cuadrada', 'Faltante', 'Sobrante'].map((v) => ({ valor: v, etiqueta: v })) }]),
  ],
  vistas: [
    { clave: 'formas', titulo: 'Formas de pago', orden: 'metodo', desc: false, indicadores: indCaja, grafica: graficaCaja, nota: 'El crédito aparece en su renglón, pero no entra en los totales.', ...(D ? { desglose: { vista: 'movimientos', titulo: 'Ver movimientos', filtros: (f) => ({ metodo: clave(f) }), etiqueta: (f) => `Forma de pago: ${f['metodo']}` } } satisfies Partial<VistaReporte> : {}), columnas: [
      { campo: 'metodo', etiqueta: 'Forma de pago', fija: true }, { campo: 'es_dinero', etiqueta: 'Dinero recibido', formato: 'si_no', sinOrden: true }, { campo: 'operaciones', etiqueta: 'Ventas', formato: 'entero' }, { campo: 'ventas', etiqueta: 'Por ventas', formato: 'dinero' }, { campo: 'abonos', etiqueta: 'Por abonos', formato: 'dinero' },
      { campo: 'reembolsos', etiqueta: 'Reembolsos', formato: 'dinero' }, { campo: 'cancelaciones', etiqueta: 'Cancelaciones', formato: 'dinero' }, { campo: 'fondo', etiqueta: 'Fondo de apertura', formato: 'dinero', oculta: true }, ...si([dinero('otros_movimientos', 'Entradas y salidas', { sinOrden: true })]), { campo: 'neto', etiqueta: 'Neto', formato: 'dinero', fija: true }] },
    { clave: 'corte', titulo: 'Corte por día y usuario', orden: 'dia', desc: true, indicadores: indCaja, grafica: graficaCaja, nota: D ? 'Movimientos del día calendario. El efectivo contado y la diferencia están en «Cierres de caja».' : 'Efectivo contado y diferencia: Saurix todavía no los registra, por eso no se muestran. Compara el efectivo esperado con tu conteo.',
      ...(D ? { desglose: { vista: 'movimientos', titulo: 'Ver movimientos', filtros: (f) => ({ desde: String(f['dia']), hasta: String(f['dia']), ...(clave(f).split(':')[1] ? { usuario: clave(f).split(':')[1] } : {}) }), etiqueta: (f) => `${String(f['dia']).split('-').reverse().join('/')} · ${f['usuario']}` } } satisfies Partial<VistaReporte> : {}), columnas: [
      { campo: 'dia', etiqueta: 'Día', formato: 'dia', fija: true }, { campo: 'usuario', etiqueta: 'Usuario', fija: true }, { campo: 'fondo', etiqueta: 'Fondo de apertura', formato: 'dinero', oculta: true }, { campo: 'efectivo_ventas', etiqueta: 'Efectivo por ventas', formato: 'dinero' }, { campo: 'efectivo_abonos', etiqueta: 'Efectivo por abonos', formato: 'dinero' },
      { campo: 'efectivo_reembolsos', etiqueta: 'Reembolsos en efectivo', formato: 'dinero' }, { campo: 'efectivo_cancelaciones', etiqueta: 'Cancelaciones en efectivo', formato: 'dinero' }, ...si([dinero('efectivo_entradas', 'Entradas de efectivo', { oculta: true }), dinero('efectivo_salidas', 'Salidas de efectivo')]), { campo: 'efectivo_esperado', etiqueta: 'Efectivo esperado', formato: 'dinero', fija: true }, { campo: 'tarjeta', etiqueta: 'Tarjeta', formato: 'dinero' },
      { campo: 'transferencia', etiqueta: 'Transferencia', formato: 'dinero' }, { campo: 'otros', etiqueta: 'Sin especificar', formato: 'dinero', oculta: true }, { campo: 'total', etiqueta: 'Total recibido', formato: 'dinero' }, { campo: 'credito', etiqueta: 'Crédito otorgado', formato: 'dinero', oculta: true }] },
    ...si<VistaReporte>([{ clave: 'turnos', titulo: 'Cierres de caja', orden: 'fecha', desc: true, nota: 'Efectivo esperado = fondo + ventas + abonos + entradas − devoluciones − cancelaciones − salidas, solo en efectivo. Los turnos cerrados antes de esta función muestran «Sin captura»: no se inventa un conteo.',
      indicadores: [{ clave: 'cierres', etiqueta: 'Cajas', formato: 'entero' }, { clave: 'contado', etiqueta: 'Efectivo contado', formato: 'dinero' }, { clave: 'faltante', etiqueta: 'Faltantes', formato: 'dinero' }, { clave: 'sobrante', etiqueta: 'Sobrantes', formato: 'dinero' }, { clave: 'sin_captura', etiqueta: 'Sin captura', formato: 'entero' }],
      grafica: { titulo: 'Diferencia por usuario', formato: 'dinero' }, columnas: [
        { campo: 'fecha_apertura', etiqueta: 'Apertura', formato: 'fecha' }, { campo: 'fecha_cierre', etiqueta: 'Cierre', formato: 'fecha', fija: true }, { campo: 'usuario', etiqueta: 'Usuario', fija: true }, dinero('fondo', 'Fondo', { sinOrden: false }), dinero('ventas', 'Ventas', { sinOrden: true }), dinero('abonos', 'Abonos', { sinOrden: true }),
        dinero('entradas', 'Entradas', { sinOrden: true, oculta: true }), dinero('reembolsos', 'Devoluciones', { sinOrden: true, oculta: true }), dinero('cancelaciones', 'Cancelaciones', { sinOrden: true, oculta: true }), dinero('salidas', 'Salidas', { sinOrden: true }), dinero('esperado', 'Esperado', { fija: true }), dinero('contado', 'Contado', { fija: true }), dinero('diferencia', 'Diferencia', { fija: true }), { campo: 'situacion', etiqueta: 'Resultado' }, { campo: 'observacion', etiqueta: 'Observación', sinOrden: true, ancho: 180 }] }]),
    { clave: 'movimientos', titulo: 'Movimientos', orden: 'fecha', desc: true, ...(D ? { verVenta: true } : {}), indicadores: indCaja, grafica: graficaCaja, nota: 'El total no incluye los movimientos a crédito.', columnas: [
      { campo: 'fecha', etiqueta: 'Fecha', formato: 'fecha', fija: true }, { campo: 'tipo', etiqueta: 'Movimiento', fija: true }, { campo: 'referencia', etiqueta: 'Folio' }, { campo: 'usuario', etiqueta: 'Usuario' }, { campo: 'metodo', etiqueta: 'Forma de pago' }, { campo: 'monto', etiqueta: 'Importe', formato: 'dinero', fija: true }] },
  ],
  avisos: (r) => (r.permisos?.caja === false ? ['Solo ves tus propios movimientos. El administrador puede ver los de todos los usuarios.'] : []),
};

const indCancel: IndicadorReporte[] = [
  { clave: 'cancelaciones', etiqueta: 'Cancelaciones', formato: 'entero' }, { clave: 'importe_cancelado', etiqueta: 'Importe cancelado', formato: 'dinero' }, { clave: 'devoluciones', etiqueta: 'Devoluciones', formato: 'entero' },
  { clave: 'importe_devuelto', etiqueta: 'Importe devuelto', formato: 'dinero' }, { clave: 'sin_motivo', etiqueta: D ? 'Sin motivo registrado' : 'Devoluciones sin motivo', formato: 'entero' },
];
const graficaCancel = { titulo: 'Importe por usuario que lo registró', formato: 'dinero' as const };

export const CANCELACIONES: DefinicionReporte = {
  id: 'cancelaciones', esquema: 'ventas', rpc: 'fn_rep_cancelaciones_devoluciones', titulo: 'Cancelaciones y devoluciones', descripcion: 'Por la fecha en que se canceló o devolvió, no por la fecha de la venta.',
  filtros: [
    { clave: 'texto', etiqueta: 'Folio', tipo: 'texto', principal: true, ayuda: 'Folio exacto de venta o devolución…' }, { clave: 'tipo', etiqueta: 'Tipo', tipo: 'opciones', opciones: [{ valor: 'Cancelación', etiqueta: 'Cancelaciones' }, { valor: 'Devolución', etiqueta: 'Devoluciones' }] },
    { clave: 'usuario', etiqueta: 'Usuario que lo registró', tipo: 'opciones', catalogo: 'usuarios' }, ...si<FiltroReporte>([{ clave: 'motivo', etiqueta: 'Motivo de cancelación', tipo: 'opciones', catalogo: 'motivos' }]),
  ],
  vistas: [
    { clave: 'detalle', titulo: 'Detalle', orden: 'fecha', desc: true, indicadores: indCancel, grafica: graficaCancel, ...(D ? { verVenta: true } : {}), nota: D ? 'Las cancelaciones anteriores a esta función no tienen motivo y se muestran así; no se les asigna uno.' : 'Saurix no pide motivo al cancelar una venta; solo las devoluciones lo tienen.', columnas: [
      { campo: 'fecha', etiqueta: 'Fecha', formato: 'fecha', fija: true }, { campo: 'tipo', etiqueta: 'Tipo', fija: true }, { campo: 'folio', etiqueta: 'Folio' }, { campo: 'folio_venta', etiqueta: 'Venta' }, { campo: 'fecha_venta', etiqueta: 'Fecha de la venta', formato: 'fecha', oculta: true }, { campo: 'dias', etiqueta: 'Días después', formato: 'entero' },
      { campo: 'cliente', etiqueta: 'Cliente' }, { campo: 'usuario', etiqueta: 'Lo registró' }, { campo: 'motivo', etiqueta: 'Motivo' }, ...si<ColumnaReporte>([{ campo: 'observacion', etiqueta: 'Observación', sinOrden: true, oculta: true }, { campo: 'regreso_inventario', etiqueta: 'Regresó a inventario', formato: 'numero', sinOrden: true }, dinero('credito', 'Efecto en crédito', { sinOrden: true, oculta: true }), { campo: 'puntos', etiqueta: 'Efecto en puntos', formato: 'numero', sinOrden: true, oculta: true }]), { campo: 'metodo', etiqueta: 'Forma de pago o reembolso' }, { campo: 'importe', etiqueta: 'Importe', formato: 'dinero', fija: true }] },
    { clave: 'usuario', titulo: 'Por usuario', orden: 'importe', desc: true, indicadores: indCancel, grafica: graficaCancel, ...(D ? { desglose: { vista: 'detalle', titulo: 'Ver detalle', filtros: (f) => ({ usuario: clave(f) }), etiqueta: (f) => `Usuario: ${f['usuario']}` } } satisfies Partial<VistaReporte> : {}), columnas: [
      { campo: 'usuario', etiqueta: 'Usuario', fija: true }, { campo: 'cancelaciones', etiqueta: 'Cancelaciones', formato: 'entero' }, { campo: 'importe_cancelado', etiqueta: 'Importe cancelado', formato: 'dinero' }, { campo: 'devoluciones', etiqueta: 'Devoluciones', formato: 'entero' }, { campo: 'importe_devuelto', etiqueta: 'Importe devuelto', formato: 'dinero' }, { campo: 'importe', etiqueta: 'Total', formato: 'dinero', fija: true }] },
    ...si<VistaReporte>([{ clave: 'motivo', titulo: 'Por motivo', orden: 'importe', desc: true, indicadores: indCancel, grafica: graficaCancel, desglose: { vista: 'detalle', titulo: 'Ver detalle', filtros: (f) => ({ motivo: clave(f) }), etiqueta: (f) => `Motivo: ${f['motivo']}` }, columnas: [
      { campo: 'motivo', etiqueta: 'Motivo', fija: true, ancho: 200 }, { campo: 'cancelaciones', etiqueta: 'Cancelaciones', formato: 'entero' }, dinero('importe_cancelado', 'Importe cancelado'), { campo: 'devoluciones', etiqueta: 'Devoluciones', formato: 'entero' }, dinero('importe_devuelto', 'Importe devuelto'), dinero('importe', 'Total', { fija: true })] }]),
    { clave: 'producto', titulo: 'Por producto', orden: 'importe', desc: true, indicadores: indCancel, grafica: graficaCancel, columnas: [
      { campo: 'codigo', etiqueta: 'Código' }, { campo: 'nombre', etiqueta: 'Producto', fija: true, ancho: 220 }, { campo: 'unidades_canceladas', etiqueta: 'Unidades canceladas', formato: 'numero' }, { campo: 'unidades_devueltas', etiqueta: 'Unidades devueltas', formato: 'numero' }, { campo: 'unidades', etiqueta: 'Unidades', formato: 'numero' }, { campo: 'importe', etiqueta: 'Importe', formato: 'dinero', fija: true }] },
  ],
};

const indSaldos: IndicadorReporte[] = [
  { clave: 'saldo', etiqueta: 'Saldo por cobrar', formato: 'dinero' }, { clave: 'clientes', etiqueta: 'Clientes con saldo', formato: 'entero' }, { clave: 'cuentas', etiqueta: 'Cuentas', formato: 'entero' },
  { clave: 'mas_30', etiqueta: 'Con más de 30 días', formato: 'dinero' }, { clave: 'mas_90', etiqueta: 'Con más de 90 días', formato: 'dinero' },
];
const graficaSaldos = { titulo: 'Saldo por antigüedad', formato: 'dinero' as const };
const notaSaldos = D ? 'Los días se cuentan desde la venta: es la edad de la deuda, no indica mora. Para saber qué está vencido usa las pestañas de vencimiento.' : 'Los días se cuentan desde la venta. Saurix no registra fecha de vencimiento ni días de crédito, así que este reporte no indica qué está vencido.';

const indVence: IndicadorReporte[] = [
  { clave: 'saldo', etiqueta: 'Saldo por cobrar', formato: 'dinero' }, { clave: 'vencido', etiqueta: 'Vencido', formato: 'dinero' }, { clave: 'vigente', etiqueta: 'Vigente', formato: 'dinero' }, { clave: 'sin_vencimiento', etiqueta: 'Sin vencimiento registrado', formato: 'dinero' }, { clave: 'clientes', etiqueta: 'Clientes con saldo', formato: 'entero' },
];
const notaVence = 'Vence = fecha de la venta + los días de crédito que tenía el cliente ese día. Cambiar el plazo del cliente no mueve cuentas anteriores. «Sin vencimiento registrado» no significa que esté vencida.';
const porCuenta = (vista: string): Pick<VistaReporte, 'desglose'> => (D ? { desglose: { vista, titulo: 'Ver cuentas', filtros: (f) => ({ cliente: clave(f) }), etiqueta: (f) => `Cliente: ${f['cliente']}` } } : {});

export const ANTIGUEDAD: DefinicionReporte = {
  id: 'antiguedad-saldos', esquema: 'ventas', rpc: 'fn_rep_antiguedad_saldos', titulo: 'Antigüedad de saldos', descripcion: 'Lo que te debían al cierre de la fecha de corte.',
  filtros: [
    { clave: 'corte', etiqueta: 'Fecha de corte', tipo: 'corte', principal: true }, { clave: 'texto', etiqueta: 'Cliente o folio', tipo: 'texto', principal: true, ayuda: 'Nombre del cliente o folio exacto…' },
    { clave: 'rango', etiqueta: 'Antigüedad', tipo: 'opciones', principal: true, opciones: [{ valor: '0-30', etiqueta: '0 a 30 días' }, { valor: '31-60', etiqueta: '31 a 60 días' }, { valor: '61-90', etiqueta: '61 a 90 días' }, { valor: '90+', etiqueta: 'Más de 90 días' }], ...(D ? { vistas: ['cliente', 'cuenta'] } : {}) },
    ...si<FiltroReporte>([{ clave: 'vence', etiqueta: 'Vencimiento', tipo: 'opciones', principal: true, vistas: ['vence_cliente', 'vence_cuenta'], opciones: [{ valor: 'vigente', etiqueta: 'Vigente' }, { valor: '1-30', etiqueta: '1 a 30 días vencida' }, { valor: '31-60', etiqueta: '31 a 60 días vencida' }, { valor: '61-90', etiqueta: '61 a 90 días vencida' }, { valor: '90+', etiqueta: 'Más de 90 días vencida' }, { valor: 'sin', etiqueta: 'Sin vencimiento registrado' }] }]),
  ],
  vistas: [
    { clave: 'cliente', titulo: 'Por cliente', orden: 'saldo', desc: true, sinPeriodo: true, indicadores: indSaldos, grafica: graficaSaldos, nota: notaSaldos, ...porCuenta('cuenta'), columnas: [
      { campo: 'cliente', etiqueta: 'Cliente', fija: true, ancho: 200 }, { campo: 'telefono', etiqueta: 'Teléfono' }, { campo: 'cuentas', etiqueta: 'Cuentas', formato: 'entero' }, { campo: 'd0_30', etiqueta: '0 a 30 días', formato: 'dinero' }, { campo: 'd31_60', etiqueta: '31 a 60 días', formato: 'dinero' },
      { campo: 'd61_90', etiqueta: '61 a 90 días', formato: 'dinero' }, { campo: 'd90', etiqueta: 'Más de 90 días', formato: 'dinero' }, { campo: 'saldo', etiqueta: 'Saldo', formato: 'dinero', fija: true }, { campo: 'dias', etiqueta: 'Días de la más antigua', formato: 'entero' }, { campo: 'ultimo_abono', etiqueta: 'Último abono', formato: 'fecha' }] },
    { clave: 'cuenta', titulo: 'Por cuenta', orden: 'dias', desc: true, sinPeriodo: true, ...(D ? { verVenta: true } : {}), indicadores: indSaldos, grafica: graficaSaldos, nota: notaSaldos, columnas: [
      { campo: 'folio', etiqueta: 'Venta', fija: true }, { campo: 'fecha', etiqueta: 'Fecha', formato: 'fecha' }, { campo: 'cliente', etiqueta: 'Cliente', fija: true, ancho: 200 }, { campo: 'monto', etiqueta: 'Crédito', formato: 'dinero' }, { campo: 'abonado', etiqueta: 'Abonado', formato: 'dinero' }, { campo: 'ajustes', etiqueta: 'Devuelto', formato: 'dinero' },
      { campo: 'saldo', etiqueta: 'Saldo', formato: 'dinero', fija: true }, { campo: 'dias', etiqueta: 'Días', formato: 'entero' }, { campo: 'rango', etiqueta: 'Antigüedad' }, { campo: 'ultimo_abono', etiqueta: 'Último abono', formato: 'fecha' }] },
    ...si<VistaReporte>([
      { clave: 'vence_cliente', titulo: 'Vencimiento por cliente', orden: 'vencido', desc: true, sinPeriodo: true, indicadores: indVence, grafica: { titulo: 'Saldo por vencimiento', formato: 'dinero' }, nota: notaVence, ...porCuenta('vence_cuenta'), columnas: [
        { campo: 'cliente', etiqueta: 'Cliente', fija: true, ancho: 200 }, { campo: 'telefono', etiqueta: 'Teléfono' }, { campo: 'cuentas', etiqueta: 'Cuentas', formato: 'entero' }, dinero('vigente', 'Vigente'), dinero('v1_30', '1 a 30 días'), dinero('v31_60', '31 a 60 días'), dinero('v61_90', '61 a 90 días'), dinero('v90', 'Más de 90 días'),
        dinero('sin_vencimiento', 'Sin vencimiento'), dinero('vencido', 'Vencido', { fija: true }), dinero('saldo', 'Saldo', { fija: true }), { campo: 'ultimo_abono', etiqueta: 'Último abono', formato: 'fecha' }] },
      { clave: 'vence_cuenta', titulo: 'Vencimiento por cuenta', orden: 'dias_vencida', desc: true, sinPeriodo: true, verVenta: true, indicadores: indVence, grafica: { titulo: 'Saldo por vencimiento', formato: 'dinero' }, nota: notaVence, columnas: [
        { campo: 'folio', etiqueta: 'Venta', fija: true }, { campo: 'fecha', etiqueta: 'Fecha', formato: 'fecha' }, { campo: 'cliente', etiqueta: 'Cliente', fija: true, ancho: 200 }, dinero('monto', 'Crédito'), dinero('abonado', 'Abonado', { oculta: true }), dinero('ajustes', 'Devuelto', { oculta: true }), dinero('saldo', 'Saldo', { fija: true }),
        { campo: 'dias_credito', etiqueta: 'Días de crédito', formato: 'entero' }, { campo: 'fecha_vencimiento', etiqueta: 'Vence', formato: 'dia' }, { campo: 'dias_vencida', etiqueta: 'Días vencida', formato: 'entero' }, { campo: 'situacion', etiqueta: 'Situación' }, { campo: 'dias', etiqueta: 'Días desde la venta', formato: 'entero' }] },
    ]),
  ],
};
