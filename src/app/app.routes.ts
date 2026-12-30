import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { moduloGuard } from './core/guards/modulo.guard';
import { clientesGuard } from './features/clientes/clientes.guard';
import { ShellComponent } from './layout/shell/shell.component';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'modulos' },
  {
    path: 'login',
    loadComponent: () => import('./features/auth/login/login.component').then((m) => m.LoginComponent),
  },
  {
    // Enlace del correo "¿Olvidaste tu contraseña?" (Nube).
    path: 'restablecer',
    loadComponent: () =>
      import('./features/auth/restablecer/restablecer.component').then((m) => m.RestablecerComponent),
  },
  {
    // Tienda pública (SIN login) — portal /tienda y catálogo /tienda/:clave,
    // ver tienda.routes.ts. Mismo nivel que login/restablecer a propósito:
    // NO va dentro de ShellComponent/authGuard.
    path: 'tienda',
    loadChildren: () => import('./features/tienda/tienda.routes').then((m) => m.TIENDA_ROUTES),
  },
  {
    path: 'modulos',
    canActivate: [authGuard],
    loadComponent: () => import('./features/auth/modulos/modulos.component').then((m) => m.ModulosComponent),
  },
  {
    path: 'sin-permiso',
    canActivate: [authGuard],
    loadComponent: () => import('./features/auth/sin-permiso/sin-permiso.component').then((m) => m.SinPermisoComponent),
  },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      {
        path: 'seguridad',
        loadChildren: () => import('./features/seguridad/seguridad.routes').then((m) => m.SEGURIDAD_ROUTES),
      },
      {
        path: 'wikidocs',
        canActivate: [moduloGuard('wikidocs')],
        loadChildren: () => import('./features/wikidocs/wikidocs.routes').then((m) => m.WIKIDOCS_ROUTES),
      },
      {
        path: 'panel-control',
        loadChildren: () =>
          import('./features/panel-control/panel-control.routes').then((m) => m.PANEL_CONTROL_ROUTES),
      },

      {
        path: 'proyectos',
        canActivate: [moduloGuard('proyectos')],
        loadChildren: () => import('./features/proyectos/proyectos.routes').then((m) => m.PROYECTOS_ROUTES),
      },

      {
        path: 'inventario',
        canActivate: [moduloGuard('inventario')],
        loadChildren: () =>
          import('./features/inventario/inventario.routes').then((m) => m.INVENTARIO_ROUTES),
      },

      {
        path: 'ventas',
        canActivate: [moduloGuard('ventas')],
        loadChildren: () => import('./features/ventas/ventas.routes').then((m) => m.VENTAS_ROUTES),
      },

      {
        // Mandato 91.4.3 — módulo INTERNO Catálogos generales (no comercial; solo administradores de Saurix).
        path: 'catalogos-generales',
        loadChildren: () =>
          import('./features/catalogos-generales/catalogos-generales.routes').then((m) => m.CATALOGOS_GENERALES_ROUTES),
      },

      {
        // Mandato 91.4 — módulo Clientes (funciones avanzadas, licencia 'clientes').
        path: 'clientes',
        canActivate: [clientesGuard],
        loadChildren: () => import('./features/clientes/clientes.routes').then((m) => m.CLIENTES_ROUTES),
      },
    ],
  },
  { path: '**', redirectTo: 'modulos' },
];
