import { Routes } from '@angular/router';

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
  // Mandato 91.4.3 (D-82): los catálogos geográficos pasaron al módulo interno Catálogos generales.
  // Redirección compatible de las rutas anteriores; el destino conserva su guard de administrador global.
  { path: 'catalogos/:clave', redirectTo: '/catalogos-generales/:clave' },
];
