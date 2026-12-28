import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { ToastService } from '../../../shared/services/toast.service';
import { GeografiaApiService } from '../../../shared/geografia/geografia-api.service';
import { FilaAdminGeo } from '../../../shared/geografia/geografia.models';
import { CatalogoGeograficoComponent } from './catalogo-geografico.component';

/** Estabilización 002 — acciones del grid, edición (solo cambios + motivo), concurrencia, inactivación y C.P. manual. */
describe('Estabilización 002 · edición de catálogos geográficos', () => {
  const llamadas: { fn: string; args: unknown[] }[] = [];
  const avisos: string[] = [];
  let respuestaEditar: Record<string, unknown> = { ok: true, id: 6811, cambios: 1, version: '2026-12-25T10:00:00Z' };
  const api = {
    paises: async () => [{ id: 1, iso2: 'MX', nombre: 'México', catalogo_postal: true }],
    estados: async () => [],
    municipios: async () => [],
    tiposAsentamiento: async () => [{ id: 69, nombre: 'Colonia' }, { id: 76, nombre: 'Fraccionamiento' }],
    invalidarCache: () => undefined,
    adminBuscar: async (...args: unknown[]) => { llamadas.push({ fn: 'buscar', args }); return { total_filas: 0, filas: [] }; },
    adminDetalle: async () => ({ id: 6811, nombre: '26 de marzo', origen: 'oficial', situacion: 'vigente', municipio_id: 66, tipo_asentamiento_id: 76, zona: null, localidad_id: null, fecha_creacion: '2026-12-19T13:40:07Z', fecha_modificacion: null, version: null }),
    adminDependencias: async () => ({ clientes_fiscales: 2, domicilios_adicionales: 0 }),
    adminCorrecciones: async () => ({ origen: 'oficial', correcciones: [], version: '2026-12-19T13:40:07Z' }),
    adminEditar: async (...args: unknown[]) => { llamadas.push({ fn: 'editar', args }); return respuestaEditar; },
    adminSituacion: async (...args: unknown[]) => { llamadas.push({ fn: 'situacion', args }); return { ok: true, cambios: 1 }; },
    adminCpAsentamiento: async () => ({ asentamiento_id: 6814, origen: 'oficial', codigos: [], version: '2026-12-19T13:40:07Z' }),
    adminAsignarCp: async (...args: unknown[]) => { llamadas.push({ fn: 'cp', args }); return { ok: true, codigo: String(args[1]), asentamientos_con_cp: 2 }; },
    adminHistorial: async (...args: unknown[]) => { llamadas.push({ fn: 'historial', args }); return { total_filas: 45, filas: [] }; },
  };
  const toast = { error: (m: string) => avisos.push('E:' + m), advertencia: (m: string) => avisos.push('A:' + m), info: (m: string) => avisos.push('I:' + m), exito: (m: string) => avisos.push('X:' + m) };
  const fila = (p: Partial<FilaAdminGeo>): FilaAdminGeo => ({ id: 6811, clave: '0500500010001', nombre: '26 de marzo', origen: 'oficial', situacion: 'vigente', fecha_creacion: '2026-12-19T13:40:07Z', fecha_modificacion: null, ...p });

  async function crear(clave = 'asentamientos', edicion = true) {
    (FUNCIONES_SERVIDOR as { geografiaEdicion: boolean }).geografiaEdicion = edicion;
    llamadas.length = 0;
    avisos.length = 0;
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [CatalogoGeograficoComponent],
      providers: [
        { provide: GeografiaApiService, useValue: api },
        { provide: ToastService, useValue: toast },
        { provide: ActivatedRoute, useValue: { snapshot: { data: { clave } } } },
      ],
    }).compileComponents();
    const f = TestBed.createComponent(CatalogoGeograficoComponent);
    f.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    return { f, c: f.componentInstance as unknown as Record<string, any> };
  }

  afterEach(() => {
    (FUNCIONES_SERVIDOR as { geografiaEdicion: boolean }).geografiaEdicion = false;
  });

  it('acciones por renglón según estado del registro (y solo Consultar sin el script 181)', async () => {
    let { c } = await crear();
    expect(c['accionesFila'](fila({})).map((a: { clave: string }) => a.clave)).toEqual(['consultar', 'editar', 'cp', 'inactivar', 'historial']);
    expect(c['accionesFila'](fila({ situacion: 'retirado' })).map((a: { clave: string }) => a.clave)).toEqual(['consultar', 'reactivar', 'historial']);
    expect(c['accionesFila'](fila({})).every((a: { titulo: string }) => a.titulo.length > 3)).toBe(true);
    ({ c } = await crear('asentamientos', false));
    expect(c['accionesFila'](fila({})).map((a: { clave: string }) => a.clave)).toEqual(['consultar']);
  });

  it('la columna «Ajuste» y el filtro solo existen con la edición habilitada; no se consulta al abrir', async () => {
    const { c } = await crear();
    expect(c['columnas']().some((x: { campo: string }) => x.campo === 'correccion')).toBe(true);
    expect(llamadas.filter((x) => x.fn === 'buscar').length).toBe(0);
  });

  it('editar un oficial envía SOLO los campos cambiados, exige motivo y usa la versión leída', async () => {
    const { c } = await crear();
    await c['abrirEdicion'](fila({}));
    expect(c['edicion']().origen).toBe('oficial');
    expect(Object.keys(c['edicion']().datos)).not.toContain('justificacion'); // solo complementarios
    c['cambiarEdicion']('nombre', '26 de Marzo');
    await c['guardarEdicion']();
    expect(llamadas.some((x) => x.fn === 'editar')).toBe(false);
    expect(avisos.some((m) => m.startsWith('A:') && m.includes('motivo'))).toBe(true);
    c['cambiarMotivo']('Mayúsculas del nombre oficial');
    await c['guardarEdicion']();
    const e = llamadas.find((x) => x.fn === 'editar')!;
    expect(e.args).toEqual(['asentamiento', 6811, { nombre: '26 de Marzo' }, 'Mayúsculas del nombre oficial', '2026-12-19T13:40:07Z']);
    expect(c['edicion']()).toBeNull();
  });

  it('edición simultánea: el conflicto no cierra en silencio ni sobrescribe (avisa y recarga)', async () => {
    const { c } = await crear();
    respuestaEditar = { ok: false, motivo: 'CONFLICTO_CONCURRENCIA' };
    await c['abrirEdicion'](fila({}));
    c['cambiarEdicion']('zona', 'Urbano');
    c['cambiarMotivo']('Zona urbana verificada');
    await c['guardarEdicion']();
    expect(avisos.some((m) => m.includes('Otro administrador'))).toBe(true);
    respuestaEditar = { ok: true, id: 6811, cambios: 1 };
  });

  it('inactivar pide motivo, muestra el impacto y envía la versión del renglón', async () => {
    const { c } = await crear();
    await c['abrirSituacion'](fila({}), 'retirado');
    expect(c['resumenDependencias'](c['dependencias']())).toEqual(['2 cliente(s) con domicilio fiscal que lo usan']);
    await c['confirmarSituacion']();
    expect(llamadas.some((x) => x.fn === 'situacion')).toBe(false);
    c['situacionModal'].set({ ...c['situacionModal'](), motivo: 'Duplicado de otro asentamiento' });
    await c['confirmarSituacion']();
    expect(llamadas.find((x) => x.fn === 'situacion')!.args).toEqual(['asentamiento', 6811, 'retirado', 'Duplicado de otro asentamiento', '2026-12-19T13:40:07Z']);
  });

  it('C.P. manual: conserva ceros a la izquierda, exige 5 dígitos y motivo', async () => {
    const { c } = await crear();
    await c['abrirCp'](fila({ id: 6814 }));
    c['editarCp']('codigo', '06-000');
    expect(c['cpModal']().codigo).toBe('06000');
    await c['aplicarCp']('principal');
    expect(llamadas.some((x) => x.fn === 'cp')).toBe(false);
    c['editarCp']('motivo', 'Comprobante de domicilio');
    await c['aplicarCp']('principal');
    expect(llamadas.find((x) => x.fn === 'cp')!.args).toEqual([6814, '06000', 'principal', 'Comprobante de domicilio', '2026-12-19T13:40:07Z']);
  });

  it('historial paginado en servidor (20 por página)', async () => {
    const { c } = await crear();
    await c['abrirHistorial'](fila({}), 2);
    expect(llamadas.find((x) => x.fn === 'historial')!.args).toEqual(['asentamiento', 6811, 20, 20]);
    expect(c['paginasHistorial'](45)).toBe(3);
  });
});
