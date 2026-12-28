import { ColumnaReporte, DefinicionReporte, FiltroReporte, IndicadorReporte, numeroODato } from '../../../shared/reportes/reporte.models';

/** SAURIX-REP-001 — definiciones 006 a 010 (script 186). Los importes son los cobrados; Saurix no separa IVA. */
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

export const VENTAS_PRODUCTO: DefinicionReporte = {
  id: 'ventas-producto', esquema: 'ventas', rpc: 'fn_rep_ventas_producto', titulo: 'Ventas por producto', descripcion: 'Qué vendes más. Las ventas cuentan en su fecha y las devoluciones en la suya; las canceladas no cuentan.',
  filtros: [TEXTO, ...COMUNES],
  vistas: [
    { clave: 'producto', titulo: 'Por producto', orden: 'neto', desc: true, columnas: [...nombreSegun(true, 'Producto'), ...colVentas], indicadores: indVentas, grafica: { titulo: 'Los 10 productos con mayor venta neta', formato: 'dinero' } },
    { clave: 'categoria', titulo: 'Por categoría', orden: 'neto', desc: true, columnas: [...nombreSegun(false, 'Categoría'), ...colVentas], indicadores: indVentas, grafica: { titulo: 'Las 10 categorías con mayor venta neta', formato: 'dinero' } },
  ],
};

const colUtilidad: ColumnaReporte[] = [
  { campo: 'unidades', etiqueta: 'Unidades netas', formato: 'numero' }, { campo: 'neto', etiqueta: 'Venta neta', formato: 'dinero' }, { campo: 'neto_sin_costo', etiqueta: 'Venta sin costo', formato: 'dinero' },
  { campo: 'neto_con_costo', etiqueta: 'Venta con costo', formato: 'dinero' }, { campo: 'costo', etiqueta: 'Costo', formato: 'dinero' }, { campo: 'utilidad', etiqueta: 'Utilidad', formato: 'dinero', fija: true }, { campo: 'margen', etiqueta: 'Margen', formato: 'porcentaje', fija: true },
];
const indUtilidad: IndicadorReporte[] = [
  { clave: 'utilidad', etiqueta: 'Utilidad bruta', formato: 'dinero' }, { clave: 'margen', etiqueta: 'Margen', formato: 'porcentaje' }, { clave: 'neto_con_costo', etiqueta: 'Venta con costo conocido', formato: 'dinero' },
  { clave: 'costo', etiqueta: 'Costo de lo vendido', formato: 'dinero' }, { clave: 'cobertura', etiqueta: 'Venta cubierta por costo', formato: 'porcentaje', ayuda: 'Parte de la venta neta de la que se conoce el costo' },
];
const vistaUtilidad = (clave: string, titulo: string, columna: string, orden: string, grafica: string) => ({
  clave, titulo, orden, desc: true, columnas: [...nombreSegun(clave === 'producto', columna), ...colUtilidad], indicadores: indUtilidad, grafica: { titulo: grafica, formato: 'dinero' as const },
});

export const UTILIDAD: DefinicionReporte = {
  id: 'utilidad', esquema: 'ventas', rpc: 'fn_rep_utilidad', titulo: 'Utilidad y margen de ganancia', descripcion: 'Venta neta menos el costo que tenía el producto al venderlo. No incluye renta, sueldos ni otros gastos.',
  filtros: [TEXTO, ...COMUNES],
  vistas: [
    vistaUtilidad('producto', 'Por producto', 'Producto', 'utilidad', 'Los 10 productos con mayor utilidad'), vistaUtilidad('categoria', 'Por categoría', 'Categoría', 'utilidad', 'Las 10 categorías con mayor utilidad'),
    vistaUtilidad('dia', 'Por día', 'Día', 'nombre', 'Los 10 días con mayor utilidad'), vistaUtilidad('vendedor', 'Por vendedor', 'Vendedor', 'utilidad', 'Los 10 vendedores con mayor utilidad'),
  ],
  avisos: (r) => {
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
    { clave: 'usuario', etiqueta: 'Usuario', tipo: 'opciones', catalogo: 'usuarios' }, { clave: 'metodo', etiqueta: 'Forma de pago', tipo: 'opciones', opciones: METODOS },
    { clave: 'tipo', etiqueta: 'Movimiento', tipo: 'opciones', vistas: ['movimientos'], opciones: ['Venta', 'Abono', 'Reembolso', 'Cancelación', 'Devolución a crédito', 'Fondo de apertura'].map((v) => ({ valor: v, etiqueta: v })) },
  ],
  vistas: [
    { clave: 'formas', titulo: 'Formas de pago', orden: 'metodo', desc: false, indicadores: indCaja, grafica: graficaCaja, nota: 'El crédito aparece en su renglón, pero no entra en los totales.', columnas: [
      { campo: 'metodo', etiqueta: 'Forma de pago', fija: true }, { campo: 'es_dinero', etiqueta: 'Dinero recibido', formato: 'si_no', sinOrden: true }, { campo: 'operaciones', etiqueta: 'Ventas', formato: 'entero' }, { campo: 'ventas', etiqueta: 'Por ventas', formato: 'dinero' }, { campo: 'abonos', etiqueta: 'Por abonos', formato: 'dinero' },
      { campo: 'reembolsos', etiqueta: 'Reembolsos', formato: 'dinero' }, { campo: 'cancelaciones', etiqueta: 'Cancelaciones', formato: 'dinero' }, { campo: 'fondo', etiqueta: 'Fondo de apertura', formato: 'dinero', oculta: true }, { campo: 'neto', etiqueta: 'Neto', formato: 'dinero', fija: true }] },
    { clave: 'corte', titulo: 'Corte por día y usuario', orden: 'dia', desc: true, indicadores: indCaja, grafica: graficaCaja, nota: 'Efectivo contado y diferencia: Saurix todavía no los registra, por eso no se muestran. Compara el efectivo esperado con tu conteo.', columnas: [
      { campo: 'dia', etiqueta: 'Día', formato: 'dia', fija: true }, { campo: 'usuario', etiqueta: 'Usuario', fija: true }, { campo: 'fondo', etiqueta: 'Fondo de apertura', formato: 'dinero', oculta: true }, { campo: 'efectivo_ventas', etiqueta: 'Efectivo por ventas', formato: 'dinero' }, { campo: 'efectivo_abonos', etiqueta: 'Efectivo por abonos', formato: 'dinero' },
      { campo: 'efectivo_reembolsos', etiqueta: 'Reembolsos en efectivo', formato: 'dinero' }, { campo: 'efectivo_cancelaciones', etiqueta: 'Cancelaciones en efectivo', formato: 'dinero' }, { campo: 'efectivo_esperado', etiqueta: 'Efectivo esperado', formato: 'dinero', fija: true }, { campo: 'tarjeta', etiqueta: 'Tarjeta', formato: 'dinero' },
      { campo: 'transferencia', etiqueta: 'Transferencia', formato: 'dinero' }, { campo: 'otros', etiqueta: 'Sin especificar', formato: 'dinero', oculta: true }, { campo: 'total', etiqueta: 'Total recibido', formato: 'dinero' }, { campo: 'credito', etiqueta: 'Crédito otorgado', formato: 'dinero', oculta: true }] },
    { clave: 'movimientos', titulo: 'Movimientos', orden: 'fecha', desc: true, indicadores: indCaja, grafica: graficaCaja, nota: 'El total no incluye los movimientos a crédito.', columnas: [
      { campo: 'fecha', etiqueta: 'Fecha', formato: 'fecha', fija: true }, { campo: 'tipo', etiqueta: 'Movimiento', fija: true }, { campo: 'referencia', etiqueta: 'Folio' }, { campo: 'usuario', etiqueta: 'Usuario' }, { campo: 'metodo', etiqueta: 'Forma de pago' }, { campo: 'monto', etiqueta: 'Importe', formato: 'dinero', fija: true }] },
  ],
  avisos: (r) => (r.permisos?.caja === false ? ['Solo ves tus propios movimientos. El administrador puede ver los de todos los usuarios.'] : []),
};

const indCancel: IndicadorReporte[] = [
  { clave: 'cancelaciones', etiqueta: 'Cancelaciones', formato: 'entero' }, { clave: 'importe_cancelado', etiqueta: 'Importe cancelado', formato: 'dinero' }, { clave: 'devoluciones', etiqueta: 'Devoluciones', formato: 'entero' },
  { clave: 'importe_devuelto', etiqueta: 'Importe devuelto', formato: 'dinero' }, { clave: 'sin_motivo', etiqueta: 'Devoluciones sin motivo', formato: 'entero' },
];
const graficaCancel = { titulo: 'Importe por usuario que lo registró', formato: 'dinero' as const };

export const CANCELACIONES: DefinicionReporte = {
  id: 'cancelaciones', esquema: 'ventas', rpc: 'fn_rep_cancelaciones_devoluciones', titulo: 'Cancelaciones y devoluciones', descripcion: 'Por la fecha en que se canceló o devolvió, no por la fecha de la venta.',
  filtros: [
    { clave: 'texto', etiqueta: 'Folio', tipo: 'texto', principal: true, ayuda: 'Folio exacto de venta o devolución…' }, { clave: 'tipo', etiqueta: 'Tipo', tipo: 'opciones', opciones: [{ valor: 'Cancelación', etiqueta: 'Cancelaciones' }, { valor: 'Devolución', etiqueta: 'Devoluciones' }] },
    { clave: 'usuario', etiqueta: 'Usuario que lo registró', tipo: 'opciones', catalogo: 'usuarios' },
  ],
  vistas: [
    { clave: 'detalle', titulo: 'Detalle', orden: 'fecha', desc: true, indicadores: indCancel, grafica: graficaCancel, nota: 'Saurix no pide motivo al cancelar una venta; solo las devoluciones lo tienen.', columnas: [
      { campo: 'fecha', etiqueta: 'Fecha', formato: 'fecha', fija: true }, { campo: 'tipo', etiqueta: 'Tipo', fija: true }, { campo: 'folio', etiqueta: 'Folio' }, { campo: 'folio_venta', etiqueta: 'Venta' }, { campo: 'fecha_venta', etiqueta: 'Fecha de la venta', formato: 'fecha', oculta: true }, { campo: 'dias', etiqueta: 'Días después', formato: 'entero' },
      { campo: 'cliente', etiqueta: 'Cliente' }, { campo: 'usuario', etiqueta: 'Lo registró' }, { campo: 'motivo', etiqueta: 'Motivo' }, { campo: 'metodo', etiqueta: 'Forma de pago o reembolso' }, { campo: 'importe', etiqueta: 'Importe', formato: 'dinero', fija: true }] },
    { clave: 'usuario', titulo: 'Por usuario', orden: 'importe', desc: true, indicadores: indCancel, grafica: graficaCancel, columnas: [
      { campo: 'usuario', etiqueta: 'Usuario', fija: true }, { campo: 'cancelaciones', etiqueta: 'Cancelaciones', formato: 'entero' }, { campo: 'importe_cancelado', etiqueta: 'Importe cancelado', formato: 'dinero' }, { campo: 'devoluciones', etiqueta: 'Devoluciones', formato: 'entero' }, { campo: 'importe_devuelto', etiqueta: 'Importe devuelto', formato: 'dinero' }, { campo: 'importe', etiqueta: 'Total', formato: 'dinero', fija: true }] },
    { clave: 'producto', titulo: 'Por producto', orden: 'importe', desc: true, indicadores: indCancel, grafica: graficaCancel, columnas: [
      { campo: 'codigo', etiqueta: 'Código' }, { campo: 'nombre', etiqueta: 'Producto', fija: true, ancho: 220 }, { campo: 'unidades_canceladas', etiqueta: 'Unidades canceladas', formato: 'numero' }, { campo: 'unidades_devueltas', etiqueta: 'Unidades devueltas', formato: 'numero' }, { campo: 'unidades', etiqueta: 'Unidades', formato: 'numero' }, { campo: 'importe', etiqueta: 'Importe', formato: 'dinero', fija: true }] },
  ],
};

const indSaldos: IndicadorReporte[] = [
  { clave: 'saldo', etiqueta: 'Saldo por cobrar', formato: 'dinero' }, { clave: 'clientes', etiqueta: 'Clientes con saldo', formato: 'entero' }, { clave: 'cuentas', etiqueta: 'Cuentas', formato: 'entero' },
  { clave: 'mas_30', etiqueta: 'Con más de 30 días', formato: 'dinero' }, { clave: 'mas_90', etiqueta: 'Con más de 90 días', formato: 'dinero' },
];
const graficaSaldos = { titulo: 'Saldo por antigüedad', formato: 'dinero' as const };
const notaSaldos = 'Los días se cuentan desde la venta. Saurix no registra fecha de vencimiento ni días de crédito, así que este reporte no indica qué está vencido.';

export const ANTIGUEDAD: DefinicionReporte = {
  id: 'antiguedad-saldos', esquema: 'ventas', rpc: 'fn_rep_antiguedad_saldos', titulo: 'Antigüedad de saldos', descripcion: 'Lo que te debían al cierre de la fecha de corte.',
  filtros: [
    { clave: 'corte', etiqueta: 'Fecha de corte', tipo: 'corte', principal: true }, { clave: 'texto', etiqueta: 'Cliente o folio', tipo: 'texto', principal: true, ayuda: 'Nombre del cliente o folio exacto…' },
    { clave: 'rango', etiqueta: 'Antigüedad', tipo: 'opciones', principal: true, opciones: [{ valor: '0-30', etiqueta: '0 a 30 días' }, { valor: '31-60', etiqueta: '31 a 60 días' }, { valor: '61-90', etiqueta: '61 a 90 días' }, { valor: '90+', etiqueta: 'Más de 90 días' }] },
  ],
  vistas: [
    { clave: 'cliente', titulo: 'Por cliente', orden: 'saldo', desc: true, sinPeriodo: true, indicadores: indSaldos, grafica: graficaSaldos, nota: notaSaldos, columnas: [
      { campo: 'cliente', etiqueta: 'Cliente', fija: true, ancho: 200 }, { campo: 'telefono', etiqueta: 'Teléfono' }, { campo: 'cuentas', etiqueta: 'Cuentas', formato: 'entero' }, { campo: 'd0_30', etiqueta: '0 a 30 días', formato: 'dinero' }, { campo: 'd31_60', etiqueta: '31 a 60 días', formato: 'dinero' },
      { campo: 'd61_90', etiqueta: '61 a 90 días', formato: 'dinero' }, { campo: 'd90', etiqueta: 'Más de 90 días', formato: 'dinero' }, { campo: 'saldo', etiqueta: 'Saldo', formato: 'dinero', fija: true }, { campo: 'dias', etiqueta: 'Días de la más antigua', formato: 'entero' }, { campo: 'ultimo_abono', etiqueta: 'Último abono', formato: 'fecha' }] },
    { clave: 'cuenta', titulo: 'Por cuenta', orden: 'dias', desc: true, sinPeriodo: true, indicadores: indSaldos, grafica: graficaSaldos, nota: notaSaldos, columnas: [
      { campo: 'folio', etiqueta: 'Venta', fija: true }, { campo: 'fecha', etiqueta: 'Fecha', formato: 'fecha' }, { campo: 'cliente', etiqueta: 'Cliente', fija: true, ancho: 200 }, { campo: 'monto', etiqueta: 'Crédito', formato: 'dinero' }, { campo: 'abonado', etiqueta: 'Abonado', formato: 'dinero' }, { campo: 'ajustes', etiqueta: 'Devuelto', formato: 'dinero' },
      { campo: 'saldo', etiqueta: 'Saldo', formato: 'dinero', fija: true }, { campo: 'dias', etiqueta: 'Días', formato: 'entero' }, { campo: 'rango', etiqueta: 'Antigüedad' }, { campo: 'ultimo_abono', etiqueta: 'Último abono', formato: 'fecha' }] },
  ],
};
