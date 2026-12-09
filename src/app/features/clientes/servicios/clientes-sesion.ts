import { inject } from '@angular/core';
import { AuthService } from '../../../core/services/auth.service';
import { LicenciaModulosService } from '../../../core/services/licencia-modulos.service';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';

/**
 * Mandato 91.4 — contexto de sesión para PRESENTACIÓN (mostrar u ocultar
 * botones). No es frontera de seguridad: cada RPC y política RLS vuelve a
 * validar administrador (privado.puede), licencia y empresa en el servidor.
 */
export function contextoClientes() {
  const auth = inject(AuthService);
  const licencia = inject(LicenciaModulosService);
  const usuario = auth.usuarioActual();
  return {
    esAdmin: usuario?.role === 'admin' || !!usuario?.esSuperadmin,
    usuarioId: usuario?.id ?? null,
    licenciaClientes: () => FUNCIONES_SERVIDOR.moduloClientes && licencia.habilitado('clientes'),
    licenciaVentas: () => licencia.habilitado('ventas'),
  };
}

/** Clave UUID para idempotencia (generada ANTES del primer intento). */
export function nuevaClaveOperacion(): string {
  return crypto.randomUUID();
}
