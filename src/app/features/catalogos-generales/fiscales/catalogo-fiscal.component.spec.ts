import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { SupabaseService } from '../../../core/services/supabase.service';
import { ToastService } from '../../../shared/services/toast.service';
import { CatalogoFiscalComponent, mensajeFiscal } from './catalogo-fiscal.component';
import { GRUPOS_CATALOGOS_GENERALES } from '../catalogos-generales.menu';
import { DESTINOS } from '../../../shared/utils/navegacion-destinos.util';

const FILA = { id: 7, clave: '601', nombre: 'General de Ley Personas Morales', aplica_fisica: false, aplica_moral: true, vigencia_inicio: '2022-01-01', vigencia_fin: null, activo: true, fuente: 'SAT · Anexo 20 · x.xls · sha256 abc', regimenes: null, version: 'v1' };

async function crear() {
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const sb = { cliente: { schema: () => ({ rpc: (fn: string, args: Record<string, unknown>) => {
    rpcs.push({ fn, args });
    return Promise.resolve({ error: null, data: fn === 'fn_fiscal_admin_buscar' ? { total_filas: 1, filas: [FILA], catalogo_vacio: false } : fn === 'fn_fiscal_admin_dependencias' ? { clientes: 3 } : { ok: true } });
  } }) } };
  const toast = { error: () => undefined, exito: () => undefined, advertencia: () => undefined };
  TestBed.configureTestingModule({ imports: [CatalogoFiscalComponent], providers: [{ provide: SupabaseService, useValue: sb }, { provide: ToastService, useValue: toast }, { provide: ActivatedRoute, useValue: { snapshot: { data: { catalogo: 'regimen_fiscal' } } } }] });
  const f = TestBed.createComponent(CatalogoFiscalComponent);
  const estable = async () => { await new Promise((r) => setTimeout(r)); await f.whenStable(); f.detectChanges(); };
  f.detectChanges();
  return { el: f.nativeElement as HTMLElement, rpcs, estable };
}
const boton = (el: HTMLElement, texto: string) => Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.includes(texto))!;

describe('Catálogos generales › Fiscales (004)', () => {
  it('no consulta al abrir ni al escribir; Buscar manda los filtros aplicados', async () => {
    const { el, rpcs, estable } = await crear();
    expect(el.textContent).toContain('Presiona Buscar');
    const i = el.querySelector<HTMLInputElement>('input[type=search]')!; i.value = 'moral'; i.dispatchEvent(new Event('input')); await estable();
    expect(rpcs.length).toBe(0);
    boton(el, 'Buscar').click(); await estable();
    expect(rpcs[0].args).toMatchObject({ p_catalogo: 'regimen_fiscal', p_filtros: { texto: 'moral' }, p_orden: 'clave', p_desde: 0 });
    expect(el.textContent).toContain('General de Ley Personas Morales');
    expect(el.textContent).not.toContain('+ Nuevo'); // las claves solo entran del archivo del SAT
  });
  it('inactivar exige motivo, informa el impacto y manda la versión leída', async () => {
    const { el, rpcs, estable } = await crear();
    boton(el, 'Buscar').click(); await estable();
    el.querySelector<HTMLButtonElement>('[data-accion=situacion]')!.click(); await estable();
    expect(el.textContent).toContain('3 cliente(s) la usan');
    const ok = () => Array.from(el.querySelectorAll<HTMLButtonElement>('.modal-actions button')).at(-1)!;
    expect(ok().disabled).toBe(true);
    const m = el.querySelector<HTMLInputElement>('.geo-motivo input')!; m.value = 'ya no se usa'; m.dispatchEvent(new Event('input')); await estable();
    ok().click(); await estable();
    expect(rpcs.find((r) => r.fn === 'fn_fiscal_admin_situacion')!.args).toMatchObject({ p_id: 7, p_activo: false, p_version: 'v1', p_motivo: 'ya no se usa' });
  });
  it('navegación: está en Catálogos generales y ya no en Ventas', () => {
    expect(GRUPOS_CATALOGOS_GENERALES.map((g) => g.titulo)).toEqual(['Geografía', 'Fiscales', 'Administración']);
    expect(DESTINOS.filter((d) => /fiscales/i.test(d.label)).map((d) => d.ruta)).toEqual(['/catalogos-generales/regimenes-fiscales']);
    expect(mensajeFiscal({ message: 'SIN_PERMISO: x' })).toContain('administrador de Saurix');
  });
});
