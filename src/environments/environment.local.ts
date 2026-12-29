/**
 * Mandato 91.4 — configuración LOCAL AISLADA (solo pruebas del módulo Clientes).
 *
 * Apunta a la pasarela local (127.0.0.1:54321) que reenvía a PostgREST REAL
 * sobre una réplica local de la base. NUNCA a PRODUCCIÓN ni a STAGING:
 * scripts/verificar-entorno.mjs detiene el build si esta URL no es local.
 * La llave es un marcador: la pasarela local no la usa.
 */
export const environment = {
  production: false,
  apiUrl: '',
  /** Habilita el módulo Clientes (esquema `clientes` expuesto) — solo aquí. */
  moduloClientes: true,
  /** Mandato 91.4.2 — catálogo geográfico central (réplica local). */
  catalogoGeografico: true,
  /** Mandato 91.4.3.3 — GPS del domicilio fiscal (script 130 en la réplica local). */
  gpsDomicilioFiscal: true,
  /** Mandato 91.4.3.4 — documentos (script 142 + función de validación en la réplica local). */
  documentosServidor: true,
  documentosCarga: true,
  /** Mandato 91.4.3.5 — capacidad de almacenamiento por empresa (script 145 en la réplica local). */
  cuotasAlmacenamiento: true,
  /** Mandato 91.4.3.6 — adjuntos de WikiDocs y Proyectos homologados (script 147 en la réplica local). */
  adjuntosServidor: true,
  /** Estabilización 001/002 — scripts 180 y 181 en la réplica local. */
  portadaOpciones: true,
  geografiaEdicion: true,
  /** Estabilización 01.03 — reportes 006 a 013 (scripts 185 a 187). */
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
  /** Estabilización 01.04 (scripts 190 a 197 en la réplica local). */
  estabilizacion: { motivosOperacion: true, cierreCaja: true, diasCredito: true, conteoAtomico: true, dashboardUtilidad: true, reportesDetalle: true, costosPorPermiso: true, rolesPermisos: true, inventarioProtegido: true, impuestosUtilidad: true, valuacionHistorica: true, reintentoSeguro: true },
  conexiones: [
    {
      clave: 'local',
      nombre: 'Saurix (LOCAL aislado)',
      supabaseUrl: 'http://127.0.0.1:54321',
      supabaseKey: 'local-sin-llave',
    },
  ],
};
