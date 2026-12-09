import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { FUNCIONES_SERVIDOR } from '../../core/config/funciones-servidor';
import { LicenciaModulosService } from '../../core/services/licencia-modulos.service';
import { ToastService } from '../../shared/services/toast.service';

/**
 * Mandato 91.4 — entrada al módulo Clientes (funciones avanzadas).
 * Requiere el esquema expuesto (bandera moduloClientes) y la licencia
 * 'clientes'. La frontera de seguridad real es el servidor
 * (privado.licencia_clientes() en RLS y en cada RPC); este guard solo evita
 * pantallas vacías al entrar por URL.
 */
export const clientesGuard: CanActivateFn = () => {
  const licencia = inject(LicenciaModulosService);
  if (FUNCIONES_SERVIDOR.moduloClientes && licencia.habilitado('clientes')) return true;
  inject(ToastService).advertencia('Tu empresa no tiene contratado el módulo Clientes.');
  return inject(Router).createUrlTree(['/modulos']);
};
