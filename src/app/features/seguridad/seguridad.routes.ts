import { Routes } from '@angular/router';
import { geografiaAdminGuard } from './geografia/geografia.guard';

/** Mandato 91.4.2 — Catálogos generales (una sola ventana configurable, ver catalogos-geograficos.config.ts). */
const CATALOGOS_GEO = ['paises', 'estados', 'municipios', 'ciudades', 'localidades', 'codigos-postales', 'asentamientos', 'tipos-asentamiento', 'tipos-vialidad'];

export const SEGURIDAD_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./landing/seguridad-landing.component').then((m) => m.SeguridadLandingComponent),
  },
  {
    path: 'empresas',
    loadComponent: () => import('./empresas/empresas.component').then((m) => m.EmpresasComponent),
  },
  {
    path: 'usuarios',
    loadComponent: () =>
      import('./usuarios/usuarios-list.component').then((m) => m.UsuariosListComponent),
  },
  ...CATALOGOS_GEO.map((clave) => ({
    path: `catalogos/${clave}`,
    canActivate: [geografiaAdminGuard],
    data: { clave },
    loadComponent: () => import('./geografia/catalogo-geografico.component').then((m) => m.CatalogoGeograficoComponent),
  })),
  {
    path: 'catalogos/solicitudes-alta',
    canActivate: [geografiaAdminGuard],
    loadComponent: () => import('./geografia/solicitudes-alta.component').then((m) => m.SolicitudesAltaComponent),
  },
  {
    path: 'catalogos/actualizacion',
    canActivate: [geografiaAdminGuard],
    loadComponent: () => import('./geografia/actualizacion-catalogos.component').then((m) => m.ActualizacionCatalogosComponent),
  },
];
