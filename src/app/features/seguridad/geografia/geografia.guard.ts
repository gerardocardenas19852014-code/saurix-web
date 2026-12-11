import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';

/**
 * Mandato 91.4.2 (D-52) — Catálogos generales: solo administradores autorizados de Saurix y solo cuando
 * el servidor tiene el esquema `geografia`. La frontera real es el servidor (privado.es_superadmin() en
 * cada RPC administrativa y en RLS); este guard evita pantallas vacías al entrar por URL.
 */
export const geografiaAdminGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  if (FUNCIONES_SERVIDOR.catalogoGeografico && auth.usuarioActual()?.esSuperadmin === true) return true;
  return inject(Router).createUrlTree(['/seguridad']);
};
