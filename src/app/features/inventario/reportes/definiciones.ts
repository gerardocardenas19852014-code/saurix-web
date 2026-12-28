import { ColumnaReporte, DefinicionReporte, FiltroReporte, IndicadorReporte } from '../../../shared/reportes/reporte.models';

/** SAURIX-REP-001 — definiciones 011 a 013 (script 187). Las columnas a costo solo llegan con permiso de costos. */
const TEXTO: FiltroReporte = { clave: 'texto', etiqueta: 'Producto', tipo: 'texto', principal: true, ayuda: 'Nombre o código exacto…' };
const BODEGA: FiltroReporte = { clave: 'bodega', etiqueta: 'Bodega', tipo: 'opciones', catalogo: 'bodegas' };
const CATEGORIA: FiltroReporte = { clave: 'categoria', etiqueta: 'Categoría', tipo: 'opciones', catalogo: 'categorias' };
const INACTIVOS: FiltroReporte = { clave: 'inactivos', etiqueta: 'Incluir productos inactivos', tipo: 'casilla' };
const PRODUCTO: ColumnaReporte[] = [{ campo: 'codigo', etiqueta: 'Código' }, { campo: 'nombre', etiqueta: 'Producto', fija: true, ancho: 220 }, { campo: 'categoria', etiqueta: 'Categoría' }];
const COSTO: ColumnaReporte = { campo: 'valor_costo', etiqueta: 'Valor a costo', formato: 'dinero', costo: true };

const indExist: IndicadorReporte[] = [
  { clave: 'existencia', etiqueta: 'Existencia total', formato: 'numero' }, { clave: 'productos', etiqueta: 'Productos', formato: 'entero' }, { clave: 'valor_costo', etiqueta: 'Valor a costo', formato: 'dinero', costo: true }, { clave: 'valor_venta', etiqueta: 'Valor a precio de venta', formato: 'dinero' },
  { clave: 'bajo_minimo', etiqueta: 'Bajo mínimo', formato: 'entero' }, { clave: 'negativas', etiqueta: 'Existencias negativas', formato: 'entero' },
];
const graficaExist = { titulo: 'Unidades por bodega', formato: 'numero' as const };

export const EXISTENCIAS: DefinicionReporte = {
  id: 'existencias-bodega', esquema: 'inventario', rpc: 'fn_rep_existencias_bodega', titulo: 'Existencias por bodega', descripcion: 'Existencia de este momento, valuada con el costo y el precio actuales. Los servicios no aparecen.',
  filtros: [TEXTO, BODEGA, CATEGORIA, { clave: 'situacion', etiqueta: 'Situación', tipo: 'opciones', opciones: [{ valor: 'con', etiqueta: 'Con existencia' }, { valor: 'agotado', etiqueta: 'Agotados' }, { valor: 'minimo', etiqueta: 'En o bajo el mínimo' }, { valor: 'negativa', etiqueta: 'Negativas' }] }, INACTIVOS],
  vistas: [
    { clave: 'consolidado', titulo: 'Consolidado', orden: 'nombre', desc: false, sinPeriodo: true, indicadores: indExist, grafica: graficaExist, columnas: [
      ...PRODUCTO, { campo: 'por_bodega', etiqueta: 'Bodegas', formato: 'numero', sinOrden: true }, { campo: 'sin_asignar', etiqueta: 'Sin bodega', formato: 'numero', oculta: true }, { campo: 'existencia', etiqueta: 'Total', formato: 'numero', fija: true },
      { campo: 'en_transito', etiqueta: 'En tránsito', formato: 'numero' }, COSTO, { campo: 'valor_venta', etiqueta: 'Valor de venta', formato: 'dinero' }] },
    { clave: 'detalle', titulo: 'Detalle', orden: 'nombre', desc: false, sinPeriodo: true, indicadores: indExist, grafica: graficaExist, columnas: [
      ...PRODUCTO, { campo: 'bodega', etiqueta: 'Bodega', fija: true }, { campo: 'ubicacion', etiqueta: 'Ubicación' }, { campo: 'existencia', etiqueta: 'Existencia', formato: 'numero', fija: true }, { campo: 'minimo', etiqueta: 'Mínimo', formato: 'numero' }, { campo: 'situacion', etiqueta: 'Situación' },
      { campo: 'costo', etiqueta: 'Costo unitario', formato: 'dinero', costo: true, oculta: true }, COSTO, { campo: 'valor_venta', etiqueta: 'Valor de venta', formato: 'dinero' }] },
    { clave: 'bodega', titulo: 'Resumen por bodega', orden: 'bodega', desc: false, sinPeriodo: true, indicadores: indExist, grafica: graficaExist, columnas: [
      { campo: 'bodega', etiqueta: 'Bodega', fija: true }, { campo: 'productos', etiqueta: 'Productos', formato: 'entero' }, { campo: 'con_existencia', etiqueta: 'Con existencia', formato: 'entero' }, { campo: 'bajo_minimo', etiqueta: 'Bajo mínimo', formato: 'entero' }, { campo: 'existencia', etiqueta: 'Unidades', formato: 'numero', fija: true }, COSTO, { campo: 'valor_venta', etiqueta: 'Valor de venta', formato: 'dinero' }] },
  ],
};

export const ROTACION: DefinicionReporte = {
  id: 'rotacion', esquema: 'inventario', rpc: 'fn_rep_rotacion', titulo: 'Productos sin movimiento y rotación', descripcion: 'Mercancía detenida y qué tan rápido se vende la demás.',
  filtros: [
    { clave: 'dias', etiqueta: 'Días sin movimiento', tipo: 'numero', inicial: 30, principal: true, vistas: ['sin_movimiento'] },
    { clave: 'criterio', etiqueta: 'Contar desde', tipo: 'opciones', principal: true, vistas: ['sin_movimiento'], inicial: 'venta', opciones: [{ valor: 'venta', etiqueta: 'La última venta' }, { valor: 'movimiento', etiqueta: 'El último movimiento' }] },
    TEXTO, BODEGA, CATEGORIA, { clave: 'sin_existencia', etiqueta: 'Incluir productos sin existencia', tipo: 'casilla', vistas: ['sin_movimiento'] }, INACTIVOS,
  ],
  vistas: [
    { clave: 'sin_movimiento', titulo: 'Sin movimiento', orden: 'dias', desc: true, sinPeriodo: true, grafica: (costos) => (costos ? { titulo: 'Los 10 con más dinero detenido', formato: 'dinero' } : { titulo: 'Los 10 con más unidades detenidas', formato: 'numero' }),
      nota: 'Si un producto nunca se ha vendido, los días cuentan desde que se dio de alta.',
      indicadores: [{ clave: 'productos', etiqueta: 'Productos detenidos', formato: 'entero' }, { clave: 'nunca', etiqueta: 'Nunca vendidos o movidos', formato: 'entero' }, { clave: 'existencia', etiqueta: 'Unidades detenidas', formato: 'numero' }, { clave: 'valor_costo', etiqueta: 'Dinero detenido a costo', formato: 'dinero', costo: true }],
      columnas: [...PRODUCTO, { campo: 'existencia', etiqueta: 'Existencia', formato: 'numero' }, { campo: 'ultima_venta', etiqueta: 'Última venta', formato: 'fecha' }, { campo: 'ultimo_movimiento', etiqueta: 'Último movimiento', formato: 'fecha' }, { campo: 'dias', etiqueta: 'Días', formato: 'entero', fija: true }, COSTO] },
    { clave: 'rotacion', titulo: 'Rotación', orden: 'rotacion', desc: true, grafica: { titulo: 'Los 10 con mayor rotación (veces en el periodo)', formato: 'numero' },
      nota: 'Rotación = unidades netas vendidas ÷ promedio entre la existencia inicial y la final. La inicial se calcula hacia atrás con los movimientos registrados.',
      indicadores: [{ clave: 'productos', etiqueta: 'Productos', formato: 'entero' }, { clave: 'unidades', etiqueta: 'Unidades netas vendidas', formato: 'numero' }, { clave: 'sin_venta', etiqueta: 'Sin venta en el periodo', formato: 'entero' }, { clave: 'no_calculable', etiqueta: 'Sin rotación calculable', formato: 'entero', ayuda: 'No tuvo existencia, o sus movimientos no cuadran con la existencia' }],
      columnas: [...PRODUCTO, { campo: 'unidades', etiqueta: 'Vendidas', formato: 'numero' }, { campo: 'inicial', etiqueta: 'Existencia inicial', formato: 'numero' }, { campo: 'final', etiqueta: 'Existencia final', formato: 'numero' }, { campo: 'promedio', etiqueta: 'Promedio', formato: 'numero', oculta: true },
        { campo: 'rotacion', etiqueta: 'Rotación', formato: 'numero', fija: true }, { campo: 'dias_inventario', etiqueta: 'Días de inventario', formato: 'entero' }, COSTO] },
  ],
  avisos: (r, v) => (v === 'sin_movimiento' && r.permisos?.ventas === false ? ['Tu empresa no tiene el módulo Ventas: los días cuentan desde el último movimiento.'] : []),
};

const graficaMermas = (costos: boolean) => (costos ? { titulo: 'Los 10 productos con mayor faltante a costo', formato: 'dinero' as const } : { titulo: 'Los 10 productos con mayor faltante en unidades', formato: 'numero' as const });
const indMermas: IndicadorReporte[] = [
  { clave: 'registros', etiqueta: 'Registros', formato: 'entero' }, { clave: 'faltante', etiqueta: 'Unidades que salieron', formato: 'numero' }, { clave: 'sobrante', etiqueta: 'Unidades que entraron', formato: 'numero' },
  { clave: 'valor_costo', etiqueta: 'Efecto a costo actual', formato: 'dinero', costo: true }, { clave: 'sin_nota', etiqueta: 'Sin nota', formato: 'entero' },
];
const indSalidas = indMermas.filter((i) => i.clave !== 'sobrante');
const FECHA: ColumnaReporte = { campo: 'fecha', etiqueta: 'Fecha', formato: 'fecha', fija: true };
const FINAL: ColumnaReporte[] = [{ campo: 'nota', etiqueta: 'Nota', ancho: 220 }, { campo: 'usuario', etiqueta: 'Lo registró' }, COSTO];

export const MERMAS: DefinicionReporte = {
  id: 'mermas-ajustes', esquema: 'inventario', rpc: 'fn_rep_mermas_ajustes', titulo: 'Mermas, ajustes y diferencias', descripcion: 'Dónde se pierde mercancía. No incluye ventas, cancelaciones, devoluciones, compras ni traspasos. Se valúa con el costo actual.',
  filtros: [{ ...TEXTO, etiqueta: 'Producto o nota', ayuda: 'Nombre, código exacto o nota…' }, BODEGA, CATEGORIA, { clave: 'usuario', etiqueta: 'Usuario que lo registró', tipo: 'opciones', catalogo: 'usuarios' },
    { clave: 'sentido', etiqueta: 'Diferencia', tipo: 'opciones', vistas: ['ajustes', 'conteos'], opciones: [{ valor: 'faltante', etiqueta: 'Faltantes' }, { valor: 'sobrante', etiqueta: 'Sobrantes' }] }, { clave: 'sin_diferencia', etiqueta: 'Incluir productos sin diferencia', tipo: 'casilla', vistas: ['conteos'] }],
  vistas: [
    { clave: 'salidas', titulo: 'Salidas manuales (mermas)', orden: 'fecha', desc: true, indicadores: indSalidas, grafica: graficaMermas, nota: 'Saurix no pide un motivo al registrar una salida. Aquí están todas las salidas manuales con su nota: pueden ser merma, uso interno u otra causa.', columnas: [FECHA, ...PRODUCTO, { campo: 'bodega', etiqueta: 'Bodega' }, { campo: 'cantidad', etiqueta: 'Cantidad', formato: 'numero', fija: true }, ...FINAL] },
    { clave: 'ajustes', titulo: 'Ajustes', orden: 'fecha', desc: true, indicadores: indMermas, grafica: graficaMermas, nota: 'Entradas y salidas manuales, y ajustes por conteo físico. La carga inicial de inventario también es una entrada manual.', columnas: [FECHA, { campo: 'origen', etiqueta: 'Origen', fija: true }, ...PRODUCTO, { campo: 'bodega', etiqueta: 'Bodega' }, { campo: 'cantidad', etiqueta: 'Cantidad', formato: 'numero', fija: true }, ...FINAL] },
    { clave: 'conteos', titulo: 'Diferencias de conteo', orden: 'fecha', desc: true, indicadores: indMermas, grafica: graficaMermas, columnas: [FECHA, { campo: 'origen', etiqueta: 'Conteo' }, ...PRODUCTO, { campo: 'bodega', etiqueta: 'Bodega' }, { campo: 'sistema', etiqueta: 'Sistema', formato: 'numero' }, { campo: 'contado', etiqueta: 'Contado', formato: 'numero' }, { campo: 'cantidad', etiqueta: 'Diferencia', formato: 'numero', fija: true }, ...FINAL] },
  ],
};
