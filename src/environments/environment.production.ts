export const environment = {
  production: true,
  apiUrl: 'https://api.saurix.local',
  /** Mandato 91.4.1 — módulo Clientes habilitado (esquema `clientes` expuesto, R-1 cerrado).
   *  Aplica a todas las empresas con Ventas; las funciones avanzadas exigen además la licencia `clientes`. */
  moduloClientes: true,
  /** Mandato 91.4.2 — catálogo geográfico central (esquema `geografia` expuesto, D-72 / A-07). */
  catalogoGeografico: true,
  /** Mandato 91.4.3.3 — GPS del domicilio fiscal (script 130 aplicado y verificado con 133, A-19). */
  gpsDomicilioFiscal: true,
  /** Mandato 91.4.3.5 — documentos de clientes: consulta de metadatos con paginación del servidor (script 142 aplicado y
   *  verificado, A-24). La CARGA sigue deshabilitada: `documentosCarga` no se declara (false) y el servidor la rechaza
   *  mientras `clientes_documentos_habilitados = 'no'`. */
  documentosServidor: true,
  /** Mandato 91.4.3.6 — administración de almacenamiento por empresa (script 145 aplicado y verificado, A-27).
   *  91.4.3.7: capacidad inicial de 500 MB asignada a las empresas activas desde Seguridad › Empresas. */
  cuotasAlmacenamiento: true,
  /** Mandato 91.4.3.7 — adjuntos de WikiDocs y Proyectos por RPC con permisos del registro padre (script 147, DOC-PROD).
   *  Se publica JUNTO con el 147: el script retira las escrituras directas que usaba el panel anterior. */
  adjuntosServidor: true,
  /** Estabilización 001 y 002 — SOLO publicar después de aplicar y verificar los scripts 180 y 181 en PRODUCCIÓN. */
  portadaOpciones: true,
  geografiaEdicion: true,
  /** Estabilización 01.03 — reportes 006 a 013 (scripts 185 a 187): activos con los scripts aplicados. */
  reportes: {
    reporteVentasProducto: true,
    reporteUtilidad: true,
    reporteCortesCaja: true,
    reporteCancelacionesDevoluciones: true,
    reporteAntiguedadSaldos: true,
    reporteExistenciasBodega: true,
    reporteRotacionInventario: true,
    reporteMermasAjustes: true,
  },
  /** Estabilización 01.04 — SOLO activar cada una después de aplicar y verificar su script (190 a 197). */
  estabilizacion: {
    rolesPermisos: true,
    motivosOperacion: true,
    cierreCaja: true,
    diasCredito: true,
    conteoAtomico: true,
    dashboardUtilidad: true,
    reportesDetalle: true,
    costosPorPermiso: true,
    inventarioProtegido: true,
    impuestosUtilidad: true,
    valuacionHistorica: true,
    reintentoSeguro: true,
  },
  // Proyectos de Supabase disponibles (ver core/services/conexion.ts).
  // Hoy uno solo: todos los clientes ahí, separados por empresa. Para darle
  // a un cliente su propia base, agrega otra entrada con su proyecto.
  // Las llaves son las públicas ("publishable"); lo que protege los datos
  // son las reglas RLS. NUNCA pongas aquí una service_role key.
  conexiones: [
    {
      clave: 'principal',
      nombre: 'Saurix',
      supabaseUrl: 'https://fcumlscwxcmzxkknjjgo.supabase.co',
      supabaseKey: 'sb_publishable_ndUhAol8g2w4wz17GX70cQ_So2LwGag',
    },
  ],
};
