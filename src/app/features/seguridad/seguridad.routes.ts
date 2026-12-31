import { Routes } from '@angular/router';
import { permisoGuard } from '../../core/guards/permiso.guard';
import { FUNCIONES_SERVIDOR } from '../../core/config/funciones-servidor';

export const SEGURIDAD_ROUTES: Routes = [
  {
    path: '',
    canActivate: [permisoGuard('seguridad')],
    loadComponent: () =>
      import('./landing/seguridad-landing.component').then((m) => m.SeguridadLandingComponent),
  },
  {
    path: 'empresas',
    canActivate: [permisoGuard('superadmin')],
    loadComponent: () => import('./empresas/empresas.component').then((m) => m.EmpresasComponent),
  },
  {
    path: 'usuarios',
    canActivate: [permisoGuard('usuarios')],
    loadComponent: () =>
      import('./usuarios/usuarios-list.component').then((m) => m.UsuariosListComponent),
  },
  {
    // 004 y 015: consumo de la propia empresa, o de todas para el administrador global.
    path: 'almacenamiento',
    canActivate: [permisoGuard('almacenamiento')],
    loadComponent: () => import('./almacenamiento/almacenamiento-ventana.component').then((m) => m.AlmacenamientoVentanaComponent),
  },
  // 025: el servidor solo deja escribir roles y permisos a administradores de la empresa.
  ...(FUNCIONES_SERVIDOR.rolesPermisos ? [{ path: 'roles', canActivate: [permisoGuard('admin')], loadComponent: () => import('./roles-permisos/roles-permisos.component').then((m) => m.RolesPermisosComponent) }] : []),
  // Mandato 91.4.3 (D-82): los catálogos geográficos pasaron al módulo interno Catálogos generales.
  // Redirección compatible de las rutas anteriores; el destino conserva su guard de administrador global.
  { path: 'catalogos/:clave', redirectTo: '/catalogos-generales/:clave' },
];
