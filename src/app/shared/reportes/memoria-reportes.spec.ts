import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { anotarCambio, areasDe, ultimoCambio } from '../../core/utils/cambios-servidor.util';
import { crearFetchVigilado } from '../../core/utils/estado-version.util';
import { MemoriaReportesService, conservarVentana, propio } from './memoria-reportes.service';

const U = 'https://x.supabase.co/rest/v1/';
const usuario = signal<Record<string, unknown> | null>(null);

@Component({ selector: 'app-prueba', standalone: true, template: '' })
class VentanaPrueba {
  readonly texto = signal(''); readonly filas = signal<number[]>([]); readonly pagina = signal(1); readonly cargando = signal(false);
  aplicados = { texto: '' };
  readonly c = conservarVentana('prueba', {
    area: 'ventas', consulta: this.filas, ocupado: () => this.cargando(), filtros: { texto: this.texto },
    resultados: { aplicados: propio(() => this.aplicados, (v) => (this.aplicados = v)), filas: this.filas, pagina: this.pagina },
  });
}
const abrir = () => { const f = TestBed.createComponent(VentanaPrueba); f.detectChanges(); return f; };

describe('058 · memoria de reportes', () => {
  beforeEach(() => {
    usuario.set({ id: 1, empresaId: 2, role: 'admin' }); ultimoCambio.set({ ventas: 0, inventario: 0 });
    TestBed.configureTestingModule({ imports: [VentanaPrueba], providers: [{ provide: AuthService, useValue: { usuarioActual: usuario } }] });
  });
  const consultar = () => { const f = abrir(); const v = f.componentInstance; v.texto.set('editado'); v.aplicados = { texto: 'buscado' }; v.filas.set([1, 2]); v.pagina.set(3); f.detectChanges(); return f; };

  it('conserva por separado los filtros en edición y los aplicados, la página y las filas', () => {
    consultar().destroy(); const v = abrir().componentInstance;
    expect([v.c.restaurada, v.texto(), v.aplicados.texto, v.pagina(), v.filas()]).toEqual([true, 'editado', 'buscado', 3, [1, 2]]);
  });
  it('si se sale a media consulta vuelven los filtros, sin resultados a medias', () => {
    const f = consultar(); f.componentInstance.cargando.set(true); f.destroy(); const v = abrir().componentInstance;
    expect([v.c.restaurada, v.texto(), v.filas()]).toEqual([false, 'editado', []]);
  });
  it.each([['cerrar sesión', null], ['otro usuario', { id: 9, empresaId: 2, role: 'admin' }], ['otra empresa', { id: 1, empresaId: 3, role: 'admin' }], ['otro rol', { id: 1, empresaId: 2, role: 'Cajero' }]])('se vacía al cambiar: %s', (_n, u) => {
    consultar().destroy(); usuario.set(u); TestBed.tick(); usuario.set({ id: 1, empresaId: 2, role: 'admin' });
    expect(TestBed.inject(MemoriaReportesService).leer('prueba')).toBeUndefined();
  });
  it('no guarda nada en el navegador', () => {
    localStorage.clear(); sessionStorage.clear(); consultar().destroy();
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });
  it('avisa cuando se guardó algo después de la consulta y deja de avisar al consultar de nuevo', async () => {
    const f = consultar(); const v = f.componentInstance; expect(v.c.desactualizada()).toBe(false);
    anotarCambio(['inventario'], Date.now() + 5); expect(v.c.desactualizada()).toBe(false);
    anotarCambio(['ventas'], Date.now() + 5); expect(v.c.desactualizada()).toBe(true);
    await new Promise((r) => setTimeout(r, 15)); v.filas.set([3]); f.detectChanges(); expect(v.c.desactualizada()).toBe(false);
  });
});

describe('058 · qué operaciones cambian un reporte', () => {
  it('una venta toca ventas e inventario; consultar o calcular no toca nada', () => {
    expect(areasDe(U + 'rpc/fn_venta_registrar', 'POST', 'ventas', '{}')).toEqual(['ventas', 'inventario']);
    expect(areasDe(U + 'rpc/fn_movimiento_masivo_registrar', 'POST', 'inventario', '{}')).toEqual(['inventario']);
    expect(areasDe(U + 'producto?id=eq.1', 'PATCH', 'inventario')).toEqual(['inventario']);
    expect(areasDe(U + 'rpc/fn_devolucion_registrar', 'POST', 'ventas', '{"p_solo_calcular":true}')).toEqual([]);
    for (const f of ['fn_rep_ventas_producto', 'fn_historial_ventas_listar_v2', 'fn_caja_cierres', 'fn_impuestos_configuracion', 'fn_kardex_listar', 'fn_movimientos_historial_v2', 'fn_costos_leer', 'fn_ordenes_compra_listar']) expect(areasDe(U + 'rpc/' + f, 'POST', 'ventas', '{}'), f).toEqual([]);
    expect(areasDe(U + 'venta?select=id', 'GET', null)).toEqual([]);
    expect(areasDe(U + 'bitacora', 'POST', 'seguridad')).toEqual([]);
  });
  it('el cliente lo anota solo si el servidor aceptó, o si no se sabe qué pasó', async () => {
    const opc = { method: 'POST', body: '{}', headers: { 'Content-Profile': 'ventas' } };
    ultimoCambio.set({ ventas: 0, inventario: 0 });
    await crearFetchVigilado(async () => new Response('{}', { status: 400 }), () => 'u', null)(U + 'rpc/fn_venta_cancelar', opc); expect(ultimoCambio().ventas).toBe(0);
    await crearFetchVigilado(async () => new Response('{}'), () => 'u', null)(U + 'rpc/fn_venta_cancelar', opc); expect(ultimoCambio().ventas).toBeGreaterThan(0);
    ultimoCambio.set({ ventas: 0, inventario: 0 });
    await expect(crearFetchVigilado(async () => { throw new TypeError('x'); }, () => 'u', null)(U + 'rpc/fn_venta_cancelar', opc)).rejects.toThrow(); expect(ultimoCambio().ventas).toBeGreaterThan(0);
  });
});
