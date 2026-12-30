import { inject } from '@angular/core';
import { CanActivateFn, RedirectCommand, Router } from '@angular/router';
import { PermisosSeguridadService } from '../services/permisos-seguridad.service';

export type AccesoSeguridad = 'seguridad' | 'usuarios' | 'almacenamiento' | 'admin' | 'superadmin';

/** Ventana «sin permiso» sin cambiar la dirección: al recargar se vuelve a comprobar el acceso y no se forma un ciclo. */
export const avisoSinPermiso = (router: Router): RedirectCommand => new RedirectCommand(router.parseUrl('/sin-permiso'), { skipLocationChange: true });

/** 005 — evita abrir por dirección directa una ventana de Seguridad sin permiso. La protección real está en el servidor. */
export function permisoGuard(acceso: AccesoSeguridad): CanActivateFn {
  return async () => {
    const permisos = inject(PermisosSeguridadService); const router = inject(Router);
    if (acceso === 'superadmin' ? permisos.esSuperadmin() : acceso === 'admin' && permisos.esAdmin()) return true;
    if (acceso === 'admin' || acceso === 'superadmin') return avisoSinPermiso(router);
    if (acceso !== 'almacenamiento' && permisos.esAdmin()) return true;
    await permisos.cargar();
    return permisos[acceso]() || avisoSinPermiso(router);
  };
}
