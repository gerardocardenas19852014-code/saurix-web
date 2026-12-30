import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { avisoSinPermiso } from '../../core/guards/permiso.guard';
import { AuthService } from '../../core/services/auth.service';
import { FUNCIONES_SERVIDOR } from '../../core/config/funciones-servidor';

/** true cuando la sesión puede ver el módulo interno Catálogos generales (D-80): solo administradores
 *  globales de Saurix y solo con el esquema `geografia` disponible. NO depende de licencias de empresa. */
export function puedeVerCatalogosGenerales(auth: AuthService): boolean {
  return FUNCIONES_SERVIDOR.catalogoGeografico && auth.usuarioActual()?.esSuperadmin === true;
}

/**
 * Mandato 91.4.3 (B.3) — la frontera real es el servidor (privado.es_superadmin() en cada RPC administrativa
 * y en RLS); este guard evita pantallas vacías al entrar por URL directa.
 */
export const catalogosGeneralesGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  if (puedeVerCatalogosGenerales(auth)) return true;
  return avisoSinPermiso(inject(Router));
};
