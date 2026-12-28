import { Routes } from '@angular/router';
import { catalogosGeneralesGuard } from './catalogos-generales.guard';
import { CATALOGOS_GEO } from './catalogos-generales.menu';

/** Mandato 91.4.3 — módulo interno Catálogos generales (las ventanas se trasladaron desde Seguridad, D-82). */
export const CATALOGOS_GENERALES_ROUTES: Routes = [
  {
    path: '',
    canActivate: [catalogosGeneralesGuard],
    children: [
      {
        path: '',
        loadComponent: () => import('./landing/catalogos-generales-landing.component').then((m) => m.CatalogosGeneralesLandingComponent),
      },
      ...CATALOGOS_GEO.map((clave) => ({
        path: clave,
        data: { clave },
        loadComponent: () => import('./geografia/catalogo-geografico.component').then((m) => m.CatalogoGeograficoComponent),
      })),
      ...([['regimenes-fiscales', 'regimen_fiscal'], ['usos-cfdi', 'uso_cfdi']] as const).map(([path, catalogo]) => ({
        path,
        data: { catalogo },
        loadComponent: () => import('./fiscales/catalogo-fiscal.component').then((m) => m.CatalogoFiscalComponent),
      })),
      {
        path: 'solicitudes-alta',
        loadComponent: () => import('./geografia/solicitudes-alta.component').then((m) => m.SolicitudesAltaComponent),
      },
      {
        path: 'actualizacion',
        loadComponent: () => import('./geografia/actualizacion-catalogos.component').then((m) => m.ActualizacionCatalogosComponent),
      },
    ],
  },
];
