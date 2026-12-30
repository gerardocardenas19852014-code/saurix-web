import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

/** Exige sesión iniciada; si no hay, redirige a /login y recuerda la dirección que se pidió (002.09). */
export const authGuard: CanActivateFn = (_ruta, estado) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.usuarioActual() !== null) return true;
  return router.createUrlTree(['/login'], estado.url === '/' || estado.url === '/modulos' ? {} : { queryParams: { volver: estado.url } });
};

/** Dirección a la que se puede volver después de iniciar sesión: solo rutas internas de Saurix; nunca otro sitio. */
export function rutaSolicitada(valor: string | null | undefined): string | null {
  return valor && /^\/(?![/\\])/.test(valor) && !/^\/(login|restablecer|modulos|sin-permiso)?(?:[/?#]|$)/.test(valor) ? valor : null;
}
