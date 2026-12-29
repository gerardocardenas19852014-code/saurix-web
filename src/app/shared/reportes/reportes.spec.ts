import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { anotarCambio } from '../../core/utils/cambios-servidor.util';
import { SupabaseService } from '../../core/services/supabase.service';
import { ToastService } from '../services/toast.service';
import * as V from '../../features/ventas/reportes/definiciones';
import * as O from '../../features/ventas/reportes/definiciones-operacion';
import * as I from '../../features/inventario/reportes/definiciones';
import { rangoPeriodo } from './periodos.util';
import { DefinicionReporte, formatearValor, mensajeReporte } from './reporte.models';
import { ReporteComponent } from './reporte.component';
import { REPORTES } from './reportes-disponibles.service';
import { DocumentoReporte, celdaExcel, documentoPdf, filasCsv, htmlImpresion, libroExcel } from './salidas-reporte';
import { columnaExcel, serieExcel } from './xlsx.util';

const DEFS: DefinicionReporte[] = [...Object.values(V), ...Object.values(I), ...Object.values(O)];
const id = (x: unknown) => String(x);

describe('SAURIX-REP-001 · utilidades', () => {
  it('periodos rápidos por día de la empresa, con semana en lunes y cambio de año', () => {
    const h = '2026-12-28'; // lunes
    expect(rangoPeriodo('ayer', h)).toEqual({ desde: '2026-12-27', hasta: '2026-12-27' });
    expect(rangoPeriodo('semana', h)).toEqual({ desde: h, hasta: h });
    expect(rangoPeriodo('semana_anterior', h)).toEqual({ desde: '2026-12-21', hasta: '2026-12-27' });
    expect(rangoPeriodo('mes_anterior', '2027-01-04')).toEqual({ desde: '2026-12-01', hasta: '2026-12-31' });
    expect(rangoPeriodo('ultimos7', '2027-01-04')).toEqual({ desde: '2026-12-29', hasta: '2027-01-04' });
    expect(rangoPeriodo('anio', '2027-01-04')).toEqual({ desde: '2027-01-01', hasta: '2027-01-04' });
    expect(rangoPeriodo('personalizado', h)).toBeNull();
  });
  it('«sin dato» nunca se muestra como cero, y no aparece −$0.00', () => {
    expect(formatearValor(null, 'dinero', id)).toBe('—');
    expect(formatearValor(-0.0001, 'dinero', id)).toBe('$0.00');
    expect(formatearValor('2026-12-28', 'dia', id)).toBe('28/12/2026');
  });
  it('los errores del servidor se explican', () => {
    expect(mensajeReporte({ message: 'SIN_PERMISO: x' })).toContain('permiso');
    expect(mensajeReporte({ code: '57014', message: 'canceling statement' })).toContain('demasiada información');
    expect(mensajeReporte({ message: 'algo interno: tabla x' })).not.toContain('tabla');
  });
  it('columnas y fechas de Excel', () => {
    expect([0, 25, 26, 701, 702].map(columnaExcel)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
    expect(serieExcel('2027-01-04')).toBe(46391);
    expect(serieExcel('2027-01-04 12:00:00')).toBe(46391.5);
  });
});

describe('SAURIX-REP-001 · definiciones 006 a 013 y 059', () => {
  it('diez reportes; cada orden inicial y total existe como columna', () => {
    expect(DEFS.length).toBe(10);
    expect(new Set(DEFS.map((d) => d.id)).size).toBe(10);
    for (const d of DEFS) for (const v of d.vistas) {
      const c = v.columnas.map((x) => x.campo);
      expect(c, `${d.id}/${v.clave}`).toContain(v.orden);
      expect(new Set(c).size).toBe(c.length);
      for (const x of v.columnas.filter((y) => /costo/.test(y.campo) && d.id !== 'utilidad')) expect(x.costo, `${d.id}/${x.campo}`).toBe(true);
    }
  });
  it('en PRODUCCIÓN las ocho banderas están activas', async () => {
    const { environment } = await import('../../../environments/environment.production');
    expect(Object.keys(environment.reportes).length).toBe(8);
    expect(Object.values(environment.reportes).every(Boolean)).toBe(true);
    expect(REPORTES.length).toBe(8);
  });
});

describe('SAURIX-REP-001 · Excel, PDF e impresión', () => {
  const doc: DocumentoReporte = {
    titulo: 'Ventas por producto', vista: 'Por producto', empresa: 'Demo', usuario: 'Ana', generado: '28/12/26, 10:00', filtros: 'Periodo: 01/12/2026 a 28/12/2026',
    columnas: [{ campo: 'nombre', etiqueta: 'Producto' }, { campo: 'neto', etiqueta: 'Venta neta', formato: 'dinero' }, { campo: 'fecha', etiqueta: 'Fecha', formato: 'fecha' }],
    filas: [{ id: 1, nombre: '=HYPERLINK("http://x","ver")', neto: '76.005', fecha: '2026-12-29T03:00:00Z' }, { id: 2, nombre: '<b>Coco</b> & más', neto: null, fecha: null }],
    totales: { neto: 76.005 }, notas: ['Nota final'], zona: 'America/Mexico_City', archivo: 'x',
  };
  it('Excel: números reales, fechas en la zona de la empresa y textos que no se evalúan', async () => {
    expect(celdaExcel('76.005', doc.columnas[1], doc.zona)).toEqual({ v: 76.01, e: 'dinero' });
    expect(celdaExcel(doc.filas[0]['fecha'], doc.columnas[2], doc.zona).v).toBeCloseTo(serieExcel('2026-12-28 21:00:00')!, 6);
    const t = new TextDecoder().decode(await new Response(libroExcel(doc)).arrayBuffer());
    expect(t.startsWith('PK')).toBe(true);
    expect(t).toContain('t="inlineStr"><is><t xml:space="preserve">=HYPERLINK(&quot;http://x&quot;');
    expect(t).not.toContain('<f>');
    expect(t).toContain('&lt;b&gt;Coco&lt;/b&gt; &amp; más');
    expect(t).toContain('Totales');
  });
  it('059 · CSV: importes como número y textos que una hoja no evalúa', () => {
    const f = filasCsv(doc);
    expect(f[0]['neto']).toBe(76.005); expect(f[0]['nombre']).toBe('\'=HYPERLINK("http://x","ver")'); expect(f[1]).toMatchObject({ neto: '', fecha: '' });
  });
  it('impresión escapa HTML y lleva filtros, usuario y totales; el PDF pagina', () => {
    const h = htmlImpresion(doc);
    expect(h).toContain('&lt;b&gt;Coco&lt;/b&gt;');
    for (const x of ['Demo', 'Ana', 'Periodo: 01/12/2026', 'Totales', 'Nota final']) expect(h).toContain(x);
    expect(documentoPdf({ ...doc, filas: Array.from({ length: 200 }, (_, i) => ({ ...doc.filas[1], id: i })) }).getNumberOfPages()).toBeGreaterThan(3);
  });
});

describe('SAURIX-REP-001 · ventana', () => {
  type Llamada = { fn: string; args: { p_vista: string; p_filtros: Record<string, unknown>; p_orden: string; p_desc: boolean; p_desde: number; p_cantidad: number; p_resumen: boolean } };
  let rpcs: Llamada[]; let costos: boolean; let fallo: object | null;
  const sb = { cliente: { schema: () => ({ rpc: (fn: string, args: Llamada['args']) => {
    rpcs.push({ fn, args });
    return Promise.resolve(fallo ? { data: null, error: fallo } : { error: null, data: { total: 60, filas: [{ nombre: `P${args.p_desde}`, codigo: 'c', existencia: 5, por_bodega: { 7: 5 }, valor_costo: costos ? 10 : null }], totales: { existencia: 300, valor_costo: costos ? 600 : null },
      permisos: { costos }, bodegas: [{ id: 7, nombre: 'Bodega Centro' }], ...(args.p_resumen ? { indicadores: { existencia: 300, valor_costo: costos ? 600 : null }, grafica: [{ etiqueta: 'Bodega Centro', valor: 300 }] } : {}) } });
  } }) } };
  async function crear(def: DefinicionReporte) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ imports: [ReporteComponent], providers: [{ provide: SupabaseService, useValue: sb }, { provide: AuthService, useValue: { usuarioActual: () => ({ id: 1, empresaId: 2, nombre: 'Ana', role: 'admin' }) } },
      { provide: ToastService, useValue: { error: () => undefined, advertencia: () => undefined, exito: () => undefined } }, { provide: ActivatedRoute, useValue: { snapshot: { data: { reporte: def } } } }] });
    return abrir();
  }
  async function abrir() {
    const f = TestBed.createComponent(ReporteComponent); const el = f.nativeElement as HTMLElement;
    const estable = async () => { for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r)); f.detectChanges(); } };
    f.detectChanges();
    return { f, el, estable, boton: (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(t) || b.textContent!.trim().endsWith(t))! };
  }
  const escribir = (el: HTMLElement, k: string, v: string) => { const i = el.querySelector<HTMLInputElement>(`[data-filtro=${k}]`)!; i.value = v; i.dispatchEvent(new Event('input')); };
  beforeEach(() => { rpcs = []; costos = true; fallo = null; localStorage.clear(); });

  it('no consulta al abrir ni al cambiar filtros; avisa que hay filtros pendientes', async () => {
    const { el, estable, boton } = await crear(I.EXISTENCIAS);
    expect(el.textContent).toContain('Presiona Buscar para consultar información');
    escribir(el, 'texto', 'mango'); await estable();
    expect(rpcs.length).toBe(0);
    boton('Buscar').click(); await estable();
    expect(rpcs.length).toBe(1);
    expect(rpcs[0].args).toMatchObject({ p_vista: 'consolidado', p_filtros: { texto: 'mango' }, p_desde: 0, p_cantidad: 25, p_resumen: true });
    escribir(el, 'texto', 'coco'); await estable();
    expect(rpcs.length).toBe(1);
    expect(el.textContent).toContain('todavía no se aplican');
  });
  it('página y orden usan la última búsqueda aplicada y no recalculan el resumen', async () => {
    const { f, el, estable, boton } = await crear(I.EXISTENCIAS);
    escribir(el, 'texto', 'mango'); boton('Buscar').click(); await estable();
    escribir(el, 'texto', 'coco');
    const c = f.componentInstance as unknown as { cambiarPagina(n: number): void; cambiarOrden(e: object): void };
    c.cambiarPagina(2); await estable(); c.cambiarOrden({ campo: 'existencia', direccion: 'desc' }); await estable();
    expect(rpcs[1].args).toMatchObject({ p_filtros: { texto: 'mango' }, p_desde: 25, p_resumen: false });
    expect(rpcs[2].args).toMatchObject({ p_filtros: { texto: 'mango' }, p_desde: 0, p_orden: 'existencia', p_desc: true, p_resumen: false });
    expect(el.textContent).toContain('Mostrando 1 a 25 de 60 registros');
    expect(el.querySelector('.rep-indicadores')).not.toBeNull();
  });
  it('bodegas como columnas; el costo solo aparece si el servidor confirma el permiso', async () => {
    let x = await crear(I.EXISTENCIAS); x.boton('Buscar').click(); await x.estable();
    expect(x.el.querySelector('table')!.textContent).toContain('Bodega Centro');
    expect(x.el.textContent).toContain('Valor a costo');
    costos = false; x = await crear(I.EXISTENCIAS); x.boton('Buscar').click(); await x.estable();
    expect(x.el.textContent).not.toContain('Valor a costo');
  });
  it('al volver conserva filtros, página y resultados sin consultar otra vez', async () => {
    const a = await crear(I.EXISTENCIAS); escribir(a.el, 'texto', 'mango'); a.boton('Buscar').click(); await a.estable(); a.f.destroy();
    const b = await abrir(); await b.estable();
    expect(rpcs.length).toBe(1);
    expect(b.el.querySelector<HTMLInputElement>('[data-filtro=texto]')!.value).toBe('mango');
    expect(b.el.textContent).toContain('de 60 registros');
  });
  it('058: si después se guardó algo, lo avisa; perder el permiso a media paginación retira lo consultado', async () => {
    const { f, el, estable, boton } = await crear(I.EXISTENCIAS); boton('Buscar').click(); await estable();
    expect(el.querySelector('[data-desactualizada]')).toBeNull();
    anotarCambio(['inventario'], Date.now() + 5); await estable(); expect(el.textContent).toContain('Hubo operaciones después de esta consulta');
    expect(rpcs.length).toBe(1);
    fallo = { code: '42501', message: 'SIN_PERMISO: x' }; (f.componentInstance as unknown as { cambiarPagina(n: number): void }).cambiarPagina(2); await estable();
    expect(el.querySelector('table')).toBeNull(); expect(el.querySelector('.rep-indicadores')).toBeNull();
  });
  it('periodo invertido no consulta; un error del servidor se explica y no deja datos viejos', async () => {
    const { el, estable, boton } = await crear(V.UTILIDAD);
    escribir(el, 'desde', '2026-12-31'); escribir(el, 'hasta', '2026-12-01'); boton('Buscar').click(); await estable();
    expect(rpcs.length).toBe(0); expect(el.textContent).toContain('anterior a la inicial');
    escribir(el, 'desde', '2026-12-01'); fallo = { code: '42501', message: 'SIN_PERMISO: x' }; boton('Buscar').click(); await estable();
    expect(el.textContent).toContain('No tienes permiso'); expect(el.querySelector('table')).toBeNull();
  });

  it('059 · Historial: si el servidor aún no tiene la función nueva usa la anterior, y rechaza los filtros que no puede aplicar', async () => {
    const pedidas: string[] = [];
    const viejo = { schema: () => ({ rpc: (fn: string) => { pedidas.push(fn); return Promise.resolve({ error: null, data: [{ id: 7, folio: 'VTA-7', fecha: '2026-12-01T12:00:00Z', cliente_nombre: 'Ana', vendedor_nombre: 'Luis', total: 50, estado: 'Completada', canal: null, total_filas: 1 }] }); } }) } as never;
    const base = { vista: 'ventas', orden: 'fecha', desc: true, desde: 0, cantidad: 25 };
    const x = await O.HISTORIAL.respaldo!(viejo, { ...base, filtros: { desde: '2026-12-01', hasta: '2026-12-31', texto: 'VTA' } });
    expect(x).toMatchObject({ total: 1, respaldo: true }); expect(x.filas[0]).toMatchObject({ venta_id: 7, cliente: 'Ana', canal: 'Mostrador' }); expect(O.HISTORIAL.avisos!(x, 'ventas')[0]).toContain('Vista reducida');
    await expect(O.HISTORIAL.respaldo!(viejo, { ...base, filtros: { metodo: 'Tarjeta' } })).rejects.toMatchObject({ message: 'FILTRO_NO_DISPONIBLE' }); expect(pedidas.length).toBe(1);
  });
  it('059 · Limpiar no consulta y conserva lo que se ve', async () => {
    const { el, estable, boton } = await crear(O.HISTORIAL); expect(rpcs.length).toBe(0);
    expect([...el.querySelectorAll('.rep-acciones button')].map((b) => b.textContent!.trim())).toEqual(expect.arrayContaining(['🔍 Buscar', 'Limpiar', 'Más filtros', 'Excel', 'CSV', 'PDF', 'Imprimir', 'Ocultar gráficas']));
    escribir(el, 'texto', 'ana'); boton('Buscar').click(); await estable(); expect(rpcs.length).toBe(1); expect(rpcs[0]).toMatchObject({ fn: 'fn_rep_historial_ventas', args: { p_filtros: { texto: 'ana' }, p_resumen: true } });
    boton('Limpiar').click(); await estable(); expect(rpcs.length).toBe(1); expect(el.querySelector('table')).not.toBeNull();
  });
});
