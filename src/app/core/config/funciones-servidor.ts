/**
 * Mandatos 90.5 / 90.6 — interruptores de activación de funciones de
 * servidor (RPC / índices / triggers) PREPARADAS pero todavía NO aplicadas en
 * producción. SQL: `claude/saurix-mandato90-6-propuesta-sql-definitiva-2026-11.sql`
 * (proyecto). Matriz completa: `claude/saurix-mandato90-6-matriz-banderas-2026-11.md`.
 *
 * Reglas:
 * - Ningún código Angular depende de una RPC que todavía no existe: con la
 *   bandera en `false` cada pantalla usa su ruta compatible (solo tablas y
 *   RPC que ya existen, con paginación/conteo en el servidor).
 * - Cada bandera se cambia a `true` SOLO después de aplicar y verificar su
 *   bloque SQL (B99), en el mismo despliegue o en uno posterior.
 * - Todas las integraciones están completas (no hay banderas reservadas sin
 *   consumidores).
 */
export const FUNCIONES_SERVIDOR = {
  /** B1 · ventas.fn_clientes_buscar — Clientes: búsqueda en 4 campos con
   *  índices bajo RLS, página, orden y conteo en una llamada. */
  clientesBuscar: false,
  /** B2 · ventas.fn_cliente_generico_obtener — "Público en General" obtenido
   *  o creado en el servidor (ON CONFLICT, sin errores de unicidad). */
  clienteGenericoRpc: false,
  /** B4 · ventas.fn_cxc_listar / fn_cxc_resumen — Cuentas por cobrar: join,
   *  búsqueda sin tope de candidatos, totales y antigüedad del filtro. */
  cxcListar: false,
  /** B3 · ventas.fn_cxc_registrar_abono — abono atómico e idempotente (clave
   *  de operación). BLOQUEO DE LIBERACIÓN COMERCIAL: mientras esté en false
   *  y sin el bloque B3 aplicado, dos abonos simultáneos pueden sobrepagar. */
  cxcAbonoAtomico: false,
  /** B5 · inventario.fn_productos_buscar / fn_productos_buscar_texto —
   *  Productos, Detalle de lista de precio y Productos de proveedor. */
  productosBuscar: false,
  /** B5 · inventario.fn_proveedores_buscar — Proveedores. */
  proveedoresBuscar: false,
  /** B6 · presupuesto.fn_saldos_cuentas / fn_movimientos_agrupados /
   *  fn_movimientos_resumen_mensual — Inicio, Reportes, Calendario,
   *  Proyección y Movimientos (saldos y gráfica) sin descargar movimientos. */
  presupuestoAgregados: false,
  /** B6 · presupuesto.fn_transferencia_guardar / fn_transferencia_eliminar —
   *  transferencias con sus dos piernas en una sola transacción. */
  presupuestoTransferencias: false,
  /** B7 · proyectos.fn_tickets_conteos / fn_tickets_consulta /
   *  fn_tickets_distribucion / fn_tiempo_por_columna / fn_horas_resumen /
   *  fn_reportes_ejecutivos — vistas de Proyectos sin descargar tickets. */
  proyectosAgregados: false,
  /** B10 · ventas.fn_historial_ventas_listar_v2 — Historial con orden por
   *  columna en el servidor y fechas en la zona horaria del usuario. */
  historialVentasV2: false,
} as const;
