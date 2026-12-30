import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BitacoraService } from '../../shared/services/bitacora.service';
import { ToastService } from '../../shared/services/toast.service';
import { AuthService } from './auth.service';
import { DataClientService } from './data-client.service';
import { LicenciaModulosService } from './licencia-modulos.service';
import { SupabaseService } from './supabase.service';

const GUARDADO = { id: 7, nombreUsuario: 'x', nombre: 'X', role: 'viewer', activo: true, fechaInicioVigencia: '2020-01-01', fechaFinVigencia: '2099-12-31' };
let sesion: { data: { session: unknown }; error: unknown }; let perfil: { data: unknown; error: unknown; status: number }; const signOut = vi.fn(async () => ({})); const advertencia = vi.fn();

function crear(): AuthService {
  TestBed.resetTestingModule(); const q = { select: () => q, eq: () => q, maybeSingle: async () => perfil };
  TestBed.configureTestingModule({ providers: [
    { provide: SupabaseService, useValue: { cliente: { auth: { onAuthStateChange: () => undefined, getSession: async () => sesion, signOut }, schema: () => ({ from: () => q, rpc: async () => ({ data: null, error: null }) }) } } },
    { provide: DataClientService, useValue: {} }, { provide: BitacoraService, useValue: {} }, { provide: LicenciaModulosService, useValue: { cargar: async () => undefined, limpiar: () => undefined } }, { provide: ToastService, useValue: { advertencia } },
  ] });
  return TestBed.inject(AuthService);
}

describe('H2 · recargar sin servidor no cierra la sesión', () => {
  beforeEach(() => {
    localStorage.setItem('saurix.sesion', JSON.stringify(GUARDADO)); signOut.mockClear(); advertencia.mockClear();
    sesion = { data: { session: { user: { id: 'u' } } }, error: null }; perfil = { data: { id: 7, nombre_usuario: 'x', activo: true, fecha_inicio_vigencia: '2020-01-01', fecha_fin_vigencia: '2099-12-31' }, error: null, status: 200 };
  });

  it('sin respuesta del servidor: conserva al usuario y avisa', async () => {
    for (const status of [0, 503]) { perfil = { data: null, error: { message: 'Failed to fetch' }, status }; const a = crear(); await a.restaurarSesion(); expect(a.usuarioActual()?.id).toBe(7); }
    sesion = { data: { session: null }, error: { name: 'AuthRetryableFetchError', status: 0 } }; const a = crear(); await a.restaurarSesion(); expect(a.usuarioActual()?.id).toBe(7);
    expect(signOut).not.toHaveBeenCalled(); expect(advertencia).toHaveBeenCalledTimes(3);
  });

  it('el servidor rechaza la cuenta o ya no hay sesión: sí la cierra', async () => {
    perfil.data = { ...(perfil.data as object), activo: false }; let a = crear(); await a.restaurarSesion(); expect(a.usuarioActual()).toBeNull(); expect(signOut).toHaveBeenCalledTimes(1);
    localStorage.setItem('saurix.sesion', JSON.stringify(GUARDADO)); perfil = { data: null, error: { message: 'JWT expired' }, status: 401 }; a = crear(); await a.restaurarSesion(); expect(a.usuarioActual()).toBeNull();
    localStorage.setItem('saurix.sesion', JSON.stringify(GUARDADO)); sesion = { data: { session: null }, error: null }; a = crear(); await a.restaurarSesion(); expect(a.usuarioActual()).toBeNull();
  });
});
