import { inject } from '@angular/core';
import { Routes } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { FUNCIONES_SERVIDOR } from '../../core/config/funciones-servidor';

export const VENTAS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./landing/ventas-landing.component').then((m) => m.VentasLandingComponent),
  },
  {
    path: 'cobro',
    loadComponent: () => import('./cobro/cobro.component').then((m) => m.CobroComponent),
  },
  {
    path: 'historial', // 059: ventana estándar de reportes
    loadComponent: () => import('../../shared/reportes/reporte.component').then((m) => m.ReporteComponent),
    resolve: { reporte: () => import('./reportes/definiciones-operacion').then((m) => m.HISTORIAL) },
  },
  {
    // Mandato 91.4 (N.3): con el esquema clientes expuesto, Ventas usa la MISMA lista y ficha
    // del núcleo central (una sola implementación; filtros/columnas según licencia). Sin la
    // bandera se conserva la pantalla compatible de siempre.
    path: 'clientes',
    loadComponent: () =>
      FUNCIONES_SERVIDOR.moduloClientes
        ? import('../clientes/lista/clientes-lista.component').then((m) => m.ClientesListaComponent)
        : import('./clientes/clientes.component').then((m) => m.ClientesComponent),
  },
  ...(FUNCIONES_SERVIDOR.moduloClientes
    ? [
        {
          path: 'clientes/:id',
          loadComponent: () => import('../clientes/ficha/cliente-ficha.component').then((m) => m.ClienteFichaComponent),
        },
      ]
    : []),
  {
    // Estabilización 004: el catálogo se administra en Catálogos generales; los enlaces guardados siguen funcionando.
    path: 'regimenes-fiscales',
    pathMatch: 'full' as const,
    redirectTo: () => (inject(AuthService).usuarioActual()?.esSuperadmin ? '/catalogos-generales/regimenes-fiscales' : '/ventas'),
  },
  {
    path: 'dashboard',
    loadComponent: () => import('./dashboard/dashboard-ventas.component').then((m) => m.DashboardVentasComponent),
  },
  {
    path: 'cotizaciones',
    loadComponent: () => import('./cotizacion/cotizaciones.component').then((m) => m.CotizacionesComponent),
  },
  {
    path: 'pedidos-tienda',
    loadComponent: () => import('./pedidos-tienda/pedidos-tienda.component').then((m) => m.PedidosTiendaComponent),
  },
  {
    path: 'cuentas-por-cobrar',
    loadComponent: () =>
      import('./cuenta-por-cobrar/cuentas-por-cobrar.component').then((m) => m.CuentasPorCobrarComponent),
  },
  {
    path: 'comisiones-vendedores',
    loadComponent: () =>
      import('./comision-vendedor/comisiones-vendedores.component').then((m) => m.ComisionesVendedoresComponent),
  },
  {
    path: 'reporte-comisiones',
    loadComponent: () => import('../../shared/reportes/reporte.component').then((m) => m.ReporteComponent),
    resolve: { reporte: () => import('./reportes/definiciones-operacion').then((m) => m.COMISIONES) },
  },
  {
    path: 'configuracion-lealtad',
    loadComponent: () =>
      import('./lealtad/configuracion-lealtad.component').then((m) => m.ConfiguracionLealtadComponent),
  },
  // 01.04 — cada ventana existe solo si su bandera está activa.
  ...(FUNCIONES_SERVIDOR.motivosOperacion
    ? [{ path: 'motivos-cancelacion', loadComponent: () => import('../../shared/motivos/motivos.component').then((m) => m.MotivosComponent), data: { entidad: 'MotivoCancelacion' } }]
    : []),
  ...(FUNCIONES_SERVIDOR.impuestosUtilidad ? [{ path: 'impuestos', loadComponent: () => import('./impuestos/impuestos-utilidad.component').then((m) => m.ImpuestosUtilidadComponent) }] : []),
  ...(FUNCIONES_SERVIDOR.cierreCaja ? [{ path: 'caja', loadComponent: () => import('./caja/caja.component').then((m) => m.CajaComponent) }] : []),
  // SAURIX-REP-001 — reportes (estabilización 01.03). Una sola ventana; cada ruta existe solo si su bandera está activa.
  ...(FUNCIONES_SERVIDOR.reporteVentasProducto
    ? [{ path: 'reporte-ventas-producto', loadComponent: () => import('../../shared/reportes/reporte.component').then((m) => m.ReporteComponent), resolve: { reporte: () => import('./reportes/definiciones').then((m) => m.VENTAS_PRODUCTO) } }]
    : []),
  ...(FUNCIONES_SERVIDOR.reporteUtilidad
    ? [{ path: 'reporte-utilidad', loadComponent: () => import('../../shared/reportes/reporte.component').then((m) => m.ReporteComponent), resolve: { reporte: () => import('./reportes/definiciones').then((m) => m.UTILIDAD) } }]
    : []),
  ...(FUNCIONES_SERVIDOR.reporteCortesCaja
    ? [{ path: 'reporte-caja', loadComponent: () => import('../../shared/reportes/reporte.component').then((m) => m.ReporteComponent), resolve: { reporte: () => import('./reportes/definiciones').then((m) => m.CAJA) } }]
    : []),
  ...(FUNCIONES_SERVIDOR.reporteCancelacionesDevoluciones
    ? [{ path: 'reporte-cancelaciones', loadComponent: () => import('../../shared/reportes/reporte.component').then((m) => m.ReporteComponent), resolve: { reporte: () => import('./reportes/definiciones').then((m) => m.CANCELACIONES) } }]
    : []),
  ...(FUNCIONES_SERVIDOR.reporteAntiguedadSaldos
    ? [{ path: 'reporte-antiguedad-saldos', loadComponent: () => import('../../shared/reportes/reporte.component').then((m) => m.ReporteComponent), resolve: { reporte: () => import('./reportes/definiciones').then((m) => m.ANTIGUEDAD) } }]
    : []),
];
