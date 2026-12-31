import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rutaSolicitada } from '../../core/guards/auth.guard';
import { AuthService } from '../../core/services/auth.service';
import { EmpresaSesion, EmpresaSesionService } from '../../core/services/empresa-sesion.service';
import { LicenciaModulosService } from '../../core/services/licencia-modulos.service';
import { SupabaseService } from '../../core/services/supabase.service';
import { VERSION_APP, VERSION_TEXTO, enlaceSoporte, enlaceTienda } from '../../core/version';
import { OpcionesModulosService } from './modulos/opciones-modulos.service';

const usuario = signal<Record<string, unknown> | null>(null);
const empresa = signal<EmpresaSesion | null>(null);
let licencias: string[] | null; let tienda: Record<string, unknown> | null; let consultas: number; let panel: Record<string, unknown> | null;

function crear(): OpcionesModulosService {
  TestBed.resetTestingModule();
  // Servidor sin el script 230: la tienda se lee de la empresa. Con él, fn_panel responde todo.
  const fila = { select: () => fila, eq: () => fila, maybeSingle: async () => { consultas++; return { data: tienda }; } };
  const rpc = async () => (panel ? (consultas++, { data: panel }) : { error: { code: 'PGRST202' } });
  TestBed.configureTestingModule({ providers: [
    { provide: AuthService, useValue: { usuarioActual: usuario } },
    { provide: SupabaseService, useValue: { cliente: { schema: () => ({ from: () => fila, rpc }), auth: { onAuthStateChange: () => undefined } } } },
    { provide: EmpresaSesionService, useValue: { empresa, obtener: async () => empresa() } },
    { provide: LicenciaModulosService, useValue: { habilitado: (c: string) => c === 'panel-control' || licencias === null || licencias.includes(c), confirmada: () => licencias !== null } },
  ] });
  return TestBed.inject(OpcionesModulosService);
}
const ids = (s: OpcionesModulosService): string[] => s.opciones().map((o) => o.id);

describe('Panel de módulos (002)', () => {
  beforeEach(() => {
    localStorage.clear(); consultas = 0; panel = null;
    usuario.set({ id: 7, nombreUsuario: 'x', role: 'viewer' });
    empresa.set({ id: 3, clave: 'negocio', nombre: 'E', es_superadmin: false, es_soporte: false });
    licencias = ['ventas', 'inventario']; tienda = { catalogo_publico_activo: true, modo_tienda: 'pedidos_online' };
  });

  it('Tienda en línea exige Ventas e Inventario, abre la tienda de la empresa activa y avisa si no está publicada', async () => {
    const casos: [Record<string, unknown> | null, boolean][] = [
      [{ catalogo_publico_activo: true, modo_tienda: 'pedidos_online' }, true], [{ catalogo_publico_activo: true, modo_tienda: 'menu_orden' }, true],
      [{ catalogo_publico_activo: true, modo_tienda: 'menu_visual' }, true], [{ catalogo_publico_activo: false, modo_tienda: 'pedidos_online' }, true], [null, false],
    ];
    for (const [t, esperado] of casos) { tienda = t; const s = crear(); await s.preparar(); expect(ids(s).includes('tienda')).toBe(esperado); }
    licencias = ['inventario']; const s = crear(); await s.preparar();
    expect(ids(s)).not.toContain('tienda');
  });

  it('007: el enlace de la tienda sigue a la empresa activa y no existe si no está publicada', async () => {
    panel = { tienda: 'publicada', usuarios: false, almacenamiento: false }; let s = crear(); expect(s.enlaceTienda()).toBeNull();
    await s.preparar(); expect(s.enlaceTienda()).toMatch(/\/tienda\/negocio$/);
    empresa.set({ id: 9, clave: 'otra', nombre: 'O', es_superadmin: true, es_soporte: true }); expect(s.enlaceTienda()).toBeNull(); // cambió la empresa: no se ofrece nada hasta volver a leer
    await s.preparar(); expect(s.enlaceTienda()).toMatch(/\/tienda\/otra$/);
    panel = { tienda: 'apagada', usuarios: false, almacenamiento: false }; s = crear(); await s.preparar(); expect(ids(s)).toContain('tienda'); expect(s.enlaceTienda()).toBeNull();
  });
  it('007: la dirección usa el sitio vigente, también desde GitHub Pages', () => {
    expect(enlaceTienda('mi-tienda', 'https://saurix.pages.dev/')).toBe('https://saurix.pages.dev/tienda/mi-tienda');
    expect(enlaceTienda('mi-tienda', 'https://alguien.github.io/saurix-web/')).toBe('https://saurix.pages.dev/tienda/mi-tienda');
  });

  it('Seguridad solo para administradores y Catálogos generales solo para el superadministrador', async () => {
    const s = crear(); await s.preparar();
    expect(ids(s)).toEqual(['ventas', 'inventario', 'tienda', 'panel-control']);
    usuario.set({ id: 7, role: 'admin' }); expect(ids(s)).toContain('seguridad'); expect(ids(s)).not.toContain('catalogos-generales');
  });

  it('con el script 230: una consulta decide tienda y Seguridad según el permiso', async () => {
    panel = { recibe_pedidos: true, tienda: 'publicada', usuarios: false, almacenamiento: false }; let s = crear(); await s.preparar();
    expect(ids(s)).toContain('tienda'); expect(ids(s)).not.toContain('seguridad'); expect(consultas).toBe(1);
    panel = { recibe_pedidos: false, tienda: 'sin_licencia', usuarios: false, almacenamiento: true }; s = crear(); await s.preparar(); expect(ids(s)).toContain('seguridad'); expect(ids(s)).not.toContain('tienda');
  });

  it('acceso directo solo con un módulo de trabajo y licencias confirmadas', async () => {
    licencias = ['inventario']; let s = crear(); expect(s.destinoInicial(null)).toBe('/modulos'); // todavía no se conoce la empresa
    await s.adelantar(); expect(s.destinoInicial(null)).toBe('/inventario'); expect(s.destinoInicial('/inventario/kardex')).toBe('/inventario/kardex');
    licencias = ['ventas']; s = crear(); await s.adelantar(); expect(s.destinoInicial(null)).toBe('/ventas'); // la tienda se abre aparte: no es un módulo de trabajo
    licencias = []; s = crear(); await s.adelantar(); expect(s.destinoInicial(null)).toBe('/modulos'); expect(s.deTrabajo().length).toBe(0);
    licencias = null; s = crear(); await s.adelantar(); expect(s.destinoInicial(null)).toBe('/modulos'); // el servidor no respondió
  });

  it('el panel aprovecha la lectura que adelantó el inicio de sesión', async () => {
    const s = crear(); await s.adelantar(); await s.preparar(); expect(consultas).toBe(1);
    await s.preparar(); expect(consultas).toBe(2); // al volver al panel se actualiza
  });

  it('favoritos: primero en su sección, separados por usuario y empresa, y se restablecen', async () => {
    const s = crear(); await s.preparar(); const orden = () => s.seccion('principal').map((o) => o.id);
    s.alternarFavorito('tienda'); expect(orden()).toEqual(['tienda', 'ventas', 'inventario']);
    expect(localStorage.getItem('saurix.panel.favoritos.7.3')).toBe('["tienda"]');
    empresa.set({ ...empresa()!, id: 4 }); await s.preparar(); expect(orden()).toEqual(['ventas', 'inventario', 'tienda']);
    empresa.set({ ...empresa()!, id: 3 }); usuario.set({ id: 8, role: 'viewer' }); expect(s.favoritos().size).toBe(0);
    usuario.set({ id: 7, role: 'viewer' }); expect(s.favoritos().has('tienda')).toBe(true);
    s.restablecerOrden(); expect(localStorage.getItem('saurix.panel.favoritos.7.3')).toBeNull();
  });

  it('favoritos dañados o sin permiso no agregan módulos', async () => {
    localStorage.setItem('saurix.panel.favoritos.7.3', '["wikidocs","x",5]'); const s = crear(); await s.preparar();
    expect(ids(s)).not.toContain('wikidocs'); localStorage.setItem('saurix.panel.favoritos.7.4', '{mal'); empresa.set({ ...empresa()!, id: 4 }); expect(s.favoritos().size).toBe(0);
  });
});

describe('Inicio de sesión (001)', () => {
  it('solo regresa a direcciones internas de Saurix', () => {
    expect(rutaSolicitada('/ventas/historial?x=1')).toBe('/ventas/historial?x=1');
    for (const v of [null, '', '/', '//otro.test', '/\\otro.test', 'https://otro.test', 'javascript:alert(1)', '/login', '/login?volver=/x', '/modulos', '/restablecer', '/sin-permiso']) expect(rutaSolicitada(v)).toBeNull();
  });

  it('versión y fecha comercial fijas, desde una sola fuente', () => {
    vi.useFakeTimers({ now: new Date('2030-05-05') }); expect(VERSION_TEXTO).toBe(`Saurix v${VERSION_APP.version} · 1 de enero de 2027`); vi.useRealTimers();
    expect(VERSION_APP.version).toMatch(/^1\.0\.\d+$/); // solo sube el tercer número (006)
  });

  it('soporte de Saurix: número propio, mensaje según la ventana y sin datos personales', () => {
    expect(enlaceSoporte('acceso')).toBe('https://wa.me/528444429195?text=Hola%2C%20necesito%20ayuda%20para%20acceder%20a%20Saurix.');
    expect(enlaceSoporte('sistema')).toBe('https://wa.me/528444429195?text=Hola%2C%20necesito%20ayuda%20con%20el%20sistema%20Saurix.');
    expect(enlaceSoporte('acceso', '')).toBeNull(); expect(enlaceSoporte('acceso', '4491234567')).toBeNull(); // sin lada de país
  });
});

describe('Empresa de la sesión', () => {
  it('una sola consulta por usuario; el superadministrador sí vuelve a leer al regresar a la pestaña', async () => {
    let evento: (e: string, s: unknown) => void = () => undefined; let n = 0; let superadmin = false;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: SupabaseService, useValue: { cliente: {
      auth: { onAuthStateChange: (f: typeof evento) => { evento = f; }, getSession: async () => ({ data: { session: { user: { id: 'u' } } } }) },
      schema: () => ({ rpc: async () => { n++; return { data: [{ id: 1, nombre: 'E', es_superadmin: superadmin, es_soporte: false }] }; } }),
    } } }] });
    const s = TestBed.inject(EmpresaSesionService); const espera = () => new Promise((r) => setTimeout(r, 5));
    await Promise.all([s.obtener(), s.obtener()]); expect(n).toBe(1);
    evento('SIGNED_IN', { user: { id: 'u' } }); await espera(); expect(n).toBe(1);
    evento('SIGNED_OUT', null); expect(s.empresa()).toBeNull(); superadmin = true; await s.obtener(); expect(n).toBe(2);
    evento('SIGNED_IN', { user: { id: 'u' } }); await espera(); expect(n).toBe(3);
  });
});
