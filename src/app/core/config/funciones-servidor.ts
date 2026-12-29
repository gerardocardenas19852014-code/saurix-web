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
import { environment } from '../../../environments/environment';

/** Mandato 91.4 — solo la configuración LOCAL aislada declara `moduloClientes`;
 *  production/staging/development no lo tienen, así que valen `false` sin
 *  modificar sus archivos. Se activa en PRODUCCIÓN en la Fase 3 del plan de
 *  publicación, DESPUÉS de exponer el esquema `clientes` (Fase 2, D-26/D-45). */
const MODULO_CLIENTES = (environment as { moduloClientes?: boolean }).moduloClientes === true;

/** Mandato 91.4.2 — catálogo geográfico central (scripts 90/91/92 + esquema `geografia` expuesto).
 *  Solo la configuración LOCAL lo declara; en PRODUCCIÓN se agrega al environment después de aplicar
 *  los scripts y exponer el esquema (plan de publicación 91.4.2). */
const CATALOGO_GEOGRAFICO = (environment as { catalogoGeografico?: boolean }).catalogoGeografico === true;

/** Mandato 91.4.3.3 (D-85) — coordenadas del domicilio fiscal en el núcleo (script 130). Solo la configuración LOCAL
 *  lo declara; en PRODUCCIÓN se agrega al environment DESPUÉS de aplicar y verificar el script 130 (133). */
const GPS_DOMICILIO_FISCAL = CATALOGO_GEOGRAFICO && (environment as { gpsDomicilioFiscal?: boolean }).gpsDomicilioFiscal === true;

/** Mandato 91.4.3.4 — grid de documentos con paginación/orden del servidor (`clientes.fn_documentos_buscar`,
 *  `fn_documento_acceso`; script 142). Solo la configuración LOCAL lo declara; en PRODUCCIÓN se agrega DESPUÉS de
 *  aplicar y verificar el 142. Con false la ficha conserva la lista de solo lectura anterior. */
const DOCUMENTOS_SERVIDOR = MODULO_CLIENTES && (environment as { documentosServidor?: boolean }).documentosServidor === true;

/** Mandato 91.4.3.4 — CARGA de documentos (D-42). Requiere: 142 aplicado, función `clientes-documento-validar`
 *  desplegada y `clientes_documentos_habilitados = 'si'`. Aunque la bandera se active, el servidor rechaza la carga
 *  mientras el parámetro siga en 'no' (DOCUMENTOS_DESHABILITADOS): la bandera solo muestra el botón. */
const DOCUMENTOS_CARGA = DOCUMENTOS_SERVIDOR && (environment as { documentosCarga?: boolean }).documentosCarga === true;

/** Mandato 91.4.3.5 (145–148) — capacidad de almacenamiento por empresa (script 145, aplicado en PRODUCCIÓN en el
 *  91.4.3.6 bajo A-27; la bandera de PRODUCCIÓN se activó después de verificarlo). */
const CUOTAS_ALMACENAMIENTO = DOCUMENTOS_SERVIDOR && (environment as { cuotasAlmacenamiento?: boolean }).cuotasAlmacenamiento === true;

/** Mandato 91.4.3.6 (163–165) — adjuntos de WikiDocs y Proyectos por RPC con permisos del registro padre (script 147).
 *  En PRODUCCIÓN se activa JUNTO con el script 147 (que retira las escrituras directas a las tablas); con false el panel
 *  conserva el comportamiento anterior (solo útil para revertir junto con 149f). */
const ADJUNTOS_SERVIDOR = (environment as { adjuntosServidor?: boolean }).adjuntosServidor === true;

/** Estabilización 001 (script 180) — opciones de la portada de la tienda (mostrar nombre / descripción). Se declara en
 *  PRODUCCIÓN junto con la publicación, DESPUÉS de aplicar el 180: sin él no se leen ni guardan las columnas nuevas. */
const PORTADA_OPCIONES = (environment as { portadaOpciones?: boolean }).portadaOpciones === true;

/** Estabilización 002 (script 181) — edición administrativa de catálogos geográficos (correcciones con valor original,
 *  historial, asignación manual de C.P.). Sin el 181 los catálogos siguen de solo consulta. */
const GEOGRAFIA_EDICION = CATALOGO_GEOGRAFICO && (environment as { geografiaEdicion?: boolean }).geografiaEdicion === true;

/** Estabilización 01.04 — cada función nueva se activa por separado, DESPUÉS de aplicar su script (190–197). */
const ESTABILIZACION = (environment as { estabilizacion?: Partial<Record<string, boolean>> }).estabilizacion ?? {};

/** Estabilización 01.03 (scripts 185–187) — reportes 006 a 013. Cada uno se activa por separado en el environment, DESPUÉS
 *  de aplicar su script. Con false no existen la ruta, el menú, el mosaico ni la entrada en la paleta. */
const REPORTES = (environment as { reportes?: Partial<Record<string, boolean>> }).reportes ?? {};

export const FUNCIONES_SERVIDOR = {
  /** B1 · ventas.fn_clientes_buscar — Clientes: búsqueda en 4 campos con
   *  índices bajo RLS, página, orden y conteo en una llamada. */
  clientesBuscar: true,
  /** B2 · ventas.fn_cliente_generico_obtener — "Público en General" obtenido
   *  o creado en el servidor (ON CONFLICT, sin errores de unicidad). */
  clienteGenericoRpc: true,
  /** B4 · ventas.fn_cxc_listar / fn_cxc_resumen — Cuentas por cobrar: join,
   *  búsqueda sin tope de candidatos, totales y antigüedad del filtro. */
  cxcListar: true,
  /** B3 · ventas.fn_cxc_registrar_abono — abono atómico e idempotente (clave
   *  de operación). BLOQUEO DE LIBERACIÓN COMERCIAL: mientras esté en false
   *  y sin el bloque B3 aplicado, dos abonos simultáneos pueden sobrepagar. */
  cxcAbonoAtomico: true,
  /** B5 · inventario.fn_productos_buscar / fn_productos_buscar_texto —
   *  Productos, Detalle de lista de precio y Productos de proveedor. */
  productosBuscar: true,
  /** B5 · inventario.fn_proveedores_buscar — Proveedores. */
  proveedoresBuscar: true,
  /** B7 · proyectos.fn_tickets_conteos / fn_tickets_consulta /
   *  fn_tickets_distribucion / fn_tiempo_por_columna / fn_horas_resumen /
   *  fn_reportes_ejecutivos — vistas de Proyectos sin descargar tickets. */
  proyectosAgregados: true,
  /** B10 · ventas.fn_historial_ventas_listar_v2 — Historial con orden por
   *  columna en el servidor y fechas en la zona horaria del usuario. */
  historialVentasV2: true,
  /** Mandato 91.2.2 · BLOQUE E · ventas.fn_devolucion_registrar — devolución en UNA transacción del
   *  servidor (precios/importes desde venta_item, venta bloqueada, clave de operación idempotente).
   *  Requisito para aplicar D.3 (sin escritura financiera directa). */
  devolucionAtomica: true,
  /** Mandato 91.2.2 · BLOQUE D.2 · ventas.fn_turno_abrir — abrir caja en el servidor: el turno es
   *  siempre del usuario de la sesión (hoy se inserta TurnoCaja con usuarioId del navegador).
   *  Requisito para aplicar D.3. */
  turnoCajaRpc: true,
  /** SIN USO desde la estabilización 004: la carga con claves escritas en código se retiró; el catálogo oficial entra por
   *  Catálogos generales › Fiscales (scripts 182 y 184). Se conserva en false para no cambiar las banderas existentes. */
  regimenesRecomendados: false,
  /** Mandato 91.2.2 · BLOQUE H · proyectos.fn_asistente_tickets / wikidocs.fn_asistente_documentos —
   *  búsqueda del Asistente con índice trigram (buscador DEFINER + re-lectura bajo RLS). Con false usa
   *  listarPagina acotado (mismo resultado, sin índice: más lento en empresas grandes). */
  asistenteBusquedaServidor: true,
  /** Mandato 91.2.3 · K1 (D-37) · ventas.fn_venta_registrar / fn_pedido_tienda_cargar_a_venta con
   *  p_clave_operacion — la clave UUID se genera ANTES del primer intento y se conserva en los
   *  reintentos (una sola venta aunque se pierda la respuesta). Con la bandera también la conversión de
   *  cotización es atómica (p_cotizacion_id). Requiere K1 aplicado. */
  ventaIdempotente: true,
  /** Mandato 91.2.3 · K2 (D-35/D-36) · ventas.fn_devolucion_registrar con p_solo_calcular — vista previa
   *  validada en el servidor de los efectos (reembolso, cuenta por cobrar, puntos) antes de confirmar.
   *  Requiere K2 aplicado y devolucionAtomica = true. */
  devolucionIntegral: true,
  /** Mandato 91.4 · esquema `clientes` expuesto en PostgREST (D-26) + script 70/71 aplicados —
   *  habilita el módulo Clientes (menú, rutas, Inicio) y, en Ventas, el alta rápida común
   *  (`clientes.fn_cliente_alta_rapida`) y la lista unificada de clientes. Con false Ventas sigue
   *  leyendo por sus rutas compatibles (`ventas.cliente`, `ventas.fn_clientes_buscar`) y, desde el
   *  Mandato 91.4.1 (R-1), guarda SOLO por `ventas.fn_cliente_guardar` (nunca escritura directa). */
  moduloClientes: MODULO_CLIENTES,
  /** Mandato 91.4.2 · esquema `geografia` (scripts 90/91/92) — componente universal de domicilios con
   *  catálogo postal, solicitudes de alta, geolocalización y la sección Seguridad › Catálogos generales.
   *  Con false los domicilios se capturan en texto libre (como antes) y no se envían las llaves nuevas. */
  catalogoGeografico: CATALOGO_GEOGRAFICO,
  /** Mandato 91.4.3.3 · D-85 (script 130) — GPS del domicilio fiscal (latitud, longitud, precisión y origen en el
   *  núcleo). Con false la pestaña Domicilio fiscal no ofrece geolocalización y no se envían esas llaves. */
  gpsDomicilioFiscal: GPS_DOMICILIO_FISCAL,
  /** Mandato 91.4.3.4 — grid de documentos server-side (script 142). */
  documentosServidor: DOCUMENTOS_SERVIDOR,
  /** Mandato 91.4.3.4 — carga de documentos con validación real en servidor (D-42). */
  documentosCarga: DOCUMENTOS_CARGA,
  /** Mandato 91.4.3.5 — indicador y administración de capacidad de almacenamiento (script 145). */
  cuotasAlmacenamiento: CUOTAS_ALMACENAMIENTO,
  /** Mandato 91.4.3.6 — adjuntos homologados de WikiDocs y Proyectos (script 147). */
  adjuntosServidor: ADJUNTOS_SERVIDOR,
  /** Estabilización 001 — mostrar u ocultar nombre y descripción sobre la portada de la tienda (script 180). */
  portadaOpciones: PORTADA_OPCIONES,
  /** Estabilización 002 — edición administrativa de catálogos geográficos (script 181). */
  geografiaEdicion: GEOGRAFIA_EDICION,
  /** 006 · ventas.fn_rep_ventas_producto. */
  reporteVentasProducto: REPORTES['reporteVentasProducto'] === true,
  /** 007 · ventas.fn_rep_utilidad (necesita también el script 185). */
  reporteUtilidad: REPORTES['reporteUtilidad'] === true,
  /** 008 · ventas.fn_rep_caja. */
  reporteCortesCaja: REPORTES['reporteCortesCaja'] === true,
  /** 009 · ventas.fn_rep_cancelaciones_devoluciones. */
  reporteCancelacionesDevoluciones: REPORTES['reporteCancelacionesDevoluciones'] === true,
  /** 010 · ventas.fn_rep_antiguedad_saldos. */
  reporteAntiguedadSaldos: REPORTES['reporteAntiguedadSaldos'] === true,
  /** 011 · inventario.fn_rep_existencias_bodega. */
  reporteExistenciasBodega: REPORTES['reporteExistenciasBodega'] === true,
  /** 012 · inventario.fn_rep_rotacion. */
  reporteRotacionInventario: REPORTES['reporteRotacionInventario'] === true,
  /** 013 · inventario.fn_rep_mermas_ajustes. */
  reporteMermasAjustes: REPORTES['reporteMermasAjustes'] === true,
  /** 020 y 021 · script 190 — motivos de cancelación y de salida: catálogos, captura y validación en servidor. */
  /** 025 — Seguridad › Roles y permisos (no necesita script: usa tablas y reglas existentes). */
  rolesPermisos: ESTABILIZACION['rolesPermisos'] === true,
  motivosOperacion: ESTABILIZACION['motivosOperacion'] === true,
  /** 022 · script 191 — ventana Caja: fondo, entradas y salidas, conteo, cierre y comprobante. */
  cierreCaja: ESTABILIZACION['cierreCaja'] === true,
  /** 023 y 024 · script 192 — días de crédito del cliente y vencimiento por cuenta. */
  diasCredito: ESTABILIZACION['diasCredito'] === true,
  /** 018 · script 193 — conteo físico en una sola operación, con aviso de conflictos. */
  conteoAtomico: ESTABILIZACION['conteoAtomico'] === true,
  /** 016 y 017 · script 194 — Dashboard de Ventas con utilidad según costo guardado, cobertura y permiso. */
  dashboardUtilidad: ESTABILIZACION['dashboardUtilidad'] === true,
  /** 006–013, 026 y 031 · scripts 195 y 196 — vistas nuevas de los reportes, desglose y «Ver venta». */
  reportesDetalle: ESTABILIZACION['reportesDetalle'] === true,
  /** 015 y 025 · script 197 — costos solo por función con permiso (necesario ANTES de activar la restricción, 198). */
  costosPorPermiso: ESTABILIZACION['costosPorPermiso'] === true,
  /** 037 · script 203 — movimientos, ubicación, compras y conteos solo por función, con clave que evita duplicados. Debe estar
   *  publicado ANTES de cerrar las escrituras directas (210) y de exigir permisos (211). */
  inventarioProtegido: ESTABILIZACION['inventarioProtegido'] === true,
  /** 038 · script 205 — tratamiento de impuesto por producto y utilidad separada del impuesto, por empresa (apagada al inicio). */
  impuestosUtilidad: ESTABILIZACION['impuestosUtilidad'] === true,
  /** 040 · script 206 — rotación en dinero con el costo que tenía el inventario en cada fecha. */
  valuacionHistorica: ESTABILIZACION['valuacionHistorica'] === true,
  /** 045 · script 214 — órdenes de compra y cotizaciones con clave: reintentar no las duplica. Aplicar el 214 ANTES de activarla. */
  reintentoSeguro: ESTABILIZACION['reintentoSeguro'] === true,
} as const;
