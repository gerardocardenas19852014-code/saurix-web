import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { AuthService } from '../../../core/services/auth.service';
import { LicenciaModulosService } from '../../../core/services/licencia-modulos.service';
import { ToastService } from '../../../shared/services/toast.service';
import { ClientesApiService } from '../servicios/clientes-api.service';
import { ClienteFichaComponent } from './cliente-ficha.component';
import { DOCUMENTOS_POR_PAGINA, DocumentosSeccionComponent, tamanoLegible, tipoDeArchivo } from './documentos-seccion.component';

/** Mandato 91.4.3.4 — correcciones 119–129 (resumen comercial) y 130–144 (documentos). */

const banderas = FUNCIONES_SERVIDOR as unknown as Record<string, boolean>;
const llamadas: { k: string; a: unknown[] }[] = [];
let respuestas: Record<string, (...a: unknown[]) => unknown> = {};
const api = new Proxy({} as Record<string, unknown>, {
  get: (_t, k: string) => async (...a: unknown[]) => {
    llamadas.push({ k, a });
    const r = respuestas[k];
    return r ? r(...a) : null;
  },
});
const avisos: string[] = [];
const toast = { error: (m: string) => avisos.push(m), advertencia: (m: string) => avisos.push(m), info: () => undefined, exito: () => undefined };
const proveedores = (licencias: string[]) => [
  provideRouter([]),
  { provide: ClientesApiService, useValue: api },
  { provide: ToastService, useValue: toast },
  { provide: AuthService, useValue: { usuarioActual: () => ({ id: 5, role: 'usuario' }) } },
  { provide: LicenciaModulosService, useValue: { habilitado: (m: string) => licencias.includes(m) } },
];
async function asentar(f: { detectChanges(): void }) {
  for (let i = 0; i < 6; i++) {
    await new Promise((r) => setTimeout(r, 0));
    f.detectChanges();
  }
}
const nombres = (a: { k: string }[]) => a.map((x) => x.k);

describe('91.4.3.4 · pestaña Ventas de la ficha (119–129)', () => {
  const general = { id: 7, clave: '000007', nombre: 'Ana', activo: true, es_generico: false, informacion_adicional: [] };
  const mov = (n: number, pref: string) =>
    Array.from({ length: n }, (_, i) => ({ id: 100 - i, folio: `${pref}-${100 - i}`, fecha: '2026-12-10T10:00:00Z', total: 12345.5 * (i + 1), estado: 'Pagada' }));

  async function crear(ventas: unknown) {
    banderas['moduloClientes'] = true;
    llamadas.length = 0;
    avisos.length = 0;
    respuestas = { fichaGeneral: () => general, fichaVentas: () => ventas };
    await TestBed.configureTestingModule({
      imports: [ClienteFichaComponent],
      providers: [...proveedores(['clientes', 'ventas']), { provide: ActivatedRoute, useValue: { paramMap: new BehaviorSubject(convertToParamMap({ id: '7' })) } }],
    }).compileComponents();
    const f = TestBed.createComponent(ClienteFichaComponent);
    f.detectChanges();
    await asentar(f);
    const el: HTMLElement = f.nativeElement;
    const pestana = [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Ventas')!;
    pestana.click();
    await asentar(f);
    return { f, el, c: f.componentInstance as unknown as Record<string, any> };
  }

  it('indicadores con separador de miles y moneda, leyenda de últimas 5 y sin textos internos', async () => {
    const { el } = await crear({ lista_precio: 'Mayoreo', puntos_acumulados: 12500, saldo_pendiente: 1234567.8, ultimas_ventas: mov(5, 'V'), ultimas_cotizaciones: mov(2, 'C') });
    const ind = [...el.querySelectorAll('.cf-indicador')].map((d) => [...d.children].map((x) => x.textContent!.trim()).join(' '));
    expect(ind).toEqual(['Lista de precios Mayoreo', 'Puntos de lealtad 12,500', 'Saldo pendiente $1,234,567.80']);
    expect(el.querySelectorAll('.cf-bloque')[0].querySelectorAll('li').length).toBe(5);
    expect(el.textContent).toContain('Mostrando las últimas 5 ventas');
    expect(el.textContent).toContain('Mostrando las últimas 2 cotizaciones');
    expect(el.querySelector('.cf-importe')!.textContent).toBe('$12,345.50');
    expect(el.textContent).not.toMatch(/Mandato|91\.6|D-4\d|historial consolidado/i);
    // Sin márgenes negativos: el encabezado es un <header> propio, no el antiguo subtítulo.
    expect(el.querySelectorAll('.cf-bloque-encabezado h3').length).toBe(2);
    expect(el.querySelector('.cf-subtitulo')).toBeNull();
  });

  it('valores en cero, sin datos y listas vacías', async () => {
    const { el } = await crear({ lista_precio: null, puntos_acumulados: 0, saldo_pendiente: 0, ultimas_ventas: [], ultimas_cotizaciones: [] });
    const ind = [...el.querySelectorAll('.cf-ind-valor')].map((d) => d.textContent!.trim());
    expect(ind).toEqual(['General', '0', '$0.00']);
    expect(el.textContent).toContain('Sin ventas registradas.');
    expect(el.textContent).toContain('Sin cotizaciones registradas.');
    expect(el.textContent).not.toContain('Mostrando');
    expect(el.querySelector('.cf-ind-alerta')).toBeNull();
  });

  it('se consulta una sola vez por cliente; «Actualizar» vuelve a pedir SOLO el resumen', async () => {
    const { f, el } = await crear({ lista_precio: null, puntos_acumulados: 1, saldo_pendiente: 5, ultimas_ventas: mov(1, 'V'), ultimas_cotizaciones: [] });
    expect(nombres(llamadas).filter((k) => k === 'fichaVentas').length).toBe(1);
    expect(el.textContent).toContain('Mostrando la última venta');
    // Cambiar de pestaña y regresar no vuelve a consultar.
    const boton = (t: string) => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === t)!;
    boton('General').click();
    await asentar(f);
    boton('Ventas').click();
    await asentar(f);
    expect(nombres(llamadas).filter((k) => k === 'fichaVentas').length).toBe(1);
    boton('↻ Actualizar').click();
    await asentar(f);
    expect(nombres(llamadas).filter((k) => k === 'fichaVentas').length).toBe(2);
    expect(nombres(llamadas).filter((k) => k === 'fichaGeneral').length).toBe(1);
  });
});

describe('91.4.3.4 · documentos (130–144)', () => {
  it('tipo permitido por extensión + MIME; tamaños legibles', () => {
    expect(tipoDeArchivo('a.pdf', 'application/pdf')).toBe('application/pdf');
    expect(tipoDeArchivo('a.JPEG', 'image/jpeg')).toBe('image/jpeg');
    expect(tipoDeArchivo('a.png', 'image/png')).toBe('image/png');
    expect(tipoDeArchivo('a.pdf', 'image/png')).toBeNull(); // MIME falso
    expect(tipoDeArchivo('a.exe', 'application/pdf')).toBeNull(); // extensión falsa
    expect(tipoDeArchivo('a.svg', 'image/svg+xml')).toBeNull();
    expect(tamanoLegible(512)).toBe('512 B');
    expect(tamanoLegible(10 * 1024 * 1024)).toBe('10 MiB');
  });

  const fila = (id: number, extra: Record<string, unknown> = {}) => ({
    id, nombre_archivo: `doc-${id}.png`, tipo_mime: 'image/png', tamano_bytes: 2048, categoria: null, descripcion: null, estado: 'disponible',
    fecha_creacion: '2026-12-10T10:00:00Z', usuario: 'Ana', motivo_validacion: null, puede_eliminar: false, ...extra,
  });

  async function crear(carga: boolean) {
    banderas['moduloClientes'] = true;
    banderas['documentosServidor'] = true;
    banderas['documentosCarga'] = carga;
    llamadas.length = 0;
    avisos.length = 0;
    await TestBed.configureTestingModule({ imports: [DocumentosSeccionComponent], providers: proveedores(['clientes']) }).compileComponents();
    const f = TestBed.createComponent(DocumentosSeccionComponent);
    f.componentRef.setInput('clienteId', 7);
    f.detectChanges();
    await asentar(f);
    return { f, el: f.nativeElement as HTMLElement, c: f.componentInstance as unknown as Record<string, any> };
  }

  it('abrir la pestaña no consulta; cambiar o limpiar filtros no consulta; Buscar pide 20 con paginación del servidor', async () => {
    respuestas = { documentosBuscar: () => ({ total: 45, filas: Array.from({ length: 20 }, (_, i) => fila(i + 1)) }) };
    const { f, el, c } = await crear(false);
    expect(llamadas.length).toBe(0);
    expect(el.textContent).toContain('Presiona Buscar');
    expect(el.textContent).toContain('La carga de documentos todavía no está disponible.');
    expect(el.textContent).not.toMatch(/D-42|Mandato|script/);
    expect(el.textContent).not.toContain('Agregar documento');
    c['cambiar']('texto', 'factura');
    c['cambiar']('tipo', 'application/pdf');
    c['limpiar']();
    await asentar(f);
    expect(llamadas.length).toBe(0);
    c['cambiar']('texto', 'factura');
    c['buscar']();
    await asentar(f);
    expect(llamadas.map((x) => x.k)).toEqual(['documentosBuscar']);
    const [cliente, filtros, orden, desc, desde, cantidad] = llamadas[0].a;
    expect([cliente, filtros, orden, desc, desde, cantidad]).toEqual([7, { texto: 'factura', tipo: null }, 'fecha', true, 0, DOCUMENTOS_POR_PAGINA]);
    expect(el.querySelectorAll('tbody tr').length).toBe(20);
    c['cambiarPagina'](3);
    await asentar(f);
    expect(llamadas[1].a[4]).toBe(40);
    c['cambiarOrden']({ campo: 'nombre_archivo', direccion: 'asc' });
    await asentar(f);
    expect(llamadas[2].a.slice(2, 5)).toEqual(['nombre', false, 0]);
    // El grid nunca descarga archivos: no se pidió ningún enlace.
    expect(llamadas.some((x) => x.k === 'documentoEnlace')).toBe(false);
  });

  it('distingue «sin documentos» de «sin coincidencias»', async () => {
    respuestas = { documentosBuscar: () => ({ total: 0, filas: [] }) };
    const { f, el, c } = await crear(false);
    c['buscar']();
    await asentar(f);
    expect(el.textContent).toContain('Este cliente no tiene documentos.');
    c['cambiar']('texto', 'zzz');
    c['buscar']();
    await asentar(f);
    expect(el.textContent).toContain('No hay documentos que coincidan con la búsqueda.');
  });

  it('vista previa solo de imágenes y bajo demanda; PDF solo descarga; nada si no está disponible', async () => {
    respuestas = {
      documentosBuscar: () => ({ total: 3, filas: [fila(1), fila(2, { tipo_mime: 'application/pdf', nombre_archivo: 'a.pdf' }), fila(3, { estado: 'pendiente' })] }),
      documentoEnlace: (_id: unknown, descargar: unknown) => ({ url: descargar ? 'https://x/descarga' : 'https://x/vista', nombre: 'n', tipo: 't' }),
    };
    const { f, el, c } = await crear(false);
    c['buscar']();
    await asentar(f);
    const filas = c['filas']();
    await c['abrir'](filas[0]);
    await asentar(f);
    expect(llamadas.at(-1)).toEqual({ k: 'documentoEnlace', a: [1, false] });
    expect(el.querySelector<HTMLImageElement>('.doc-vista img')!.src).toBe('https://x/vista');
    c['vistaPrevia'].set(null);
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await c['abrir'](filas[1]);
    expect(llamadas.at(-1)).toEqual({ k: 'documentoEnlace', a: [2, true] });
    expect(clic).toHaveBeenCalledTimes(1);
    clic.mockRestore();
    const antes = llamadas.length;
    await c['abrir'](filas[2]);
    expect(llamadas.length).toBe(antes);
  });

  it('eliminar solo aparece con permiso del servidor', async () => {
    respuestas = { documentosBuscar: () => ({ total: 2, filas: [fila(1, { puede_eliminar: true }), fila(2)] }), documentoEliminar: () => undefined };
    const { f, el, c } = await crear(false);
    c['buscar']();
    await asentar(f);
    const filas = [...el.querySelectorAll('tbody tr')];
    expect(filas[0].querySelector('[title="Eliminar documento"]')).not.toBeNull();
    expect(filas[1].querySelector('[title="Eliminar documento"]')).toBeNull();
    c['pedirEliminar'](c['filas']()[1]);
    expect(c['porEliminar']()).toBeNull();
    c['pedirEliminar'](c['filas']()[0]);
    await c['eliminar']();
    await asentar(f);
    expect(llamadas.map((x) => x.k)).toEqual(['documentosBuscar', 'documentoEliminar', 'documentosBuscar']);
  });

  it('carga: etapas reales, rechazo de formato local, reintento con la MISMA clave de operación', async () => {
    let fallar = true;
    respuestas = {
      documentosBuscar: () => ({ total: 0, filas: [] }),
      documentoPreparar: () => ({ ok: true, id: 9, bucket: 'adjuntos', ruta: 'empresa_1/ClienteDocumento/7/u-a.png', estado: 'pendiente', repetida: false }),
      documentoSubir: (_b: unknown, _r: unknown, archivo: unknown, progreso: unknown) => {
        (progreso as (a: number, b: number) => void)(512, 1024);
        if (fallar) {
          fallar = false;
          throw new Error('Failed to fetch');
        }
        (progreso as (a: number, b: number) => void)(1024, 1024);
        return archivo ? undefined : undefined;
      },
      documentoValidar: () => ({ ok: true, estado: 'disponible' }),
    };
    const { f, el, c } = await crear(true);
    expect(el.textContent).toContain('Agregar documento');
    c['abrirCarga']();
    await asentar(f);
    c['elegirArchivo']({ target: { files: [new File(['x'], 'malo.exe.pdf', { type: 'image/png' })] } });
    expect(c['errorArchivo']()).toContain('Formato no permitido');
    c['elegirArchivo']({ target: { files: [new File([new Uint8Array(1024)], 'foto.png', { type: 'image/png' })] } });
    expect(c['archivo']()).not.toBeNull();
    await c['subir']();
    await asentar(f);
    expect(c['carga']().etapa).toBe('error');
    expect(el.textContent).toContain('Reintentar');
    const clave1 = llamadas.find((x) => x.k === 'documentoPreparar')!.a[3];
    await c['subir']();
    await asentar(f);
    const preparaciones = llamadas.filter((x) => x.k === 'documentoPreparar');
    expect(preparaciones.length).toBe(2);
    expect(preparaciones[1].a[3]).toBe(clave1); // mismo registro: no se duplica
    expect(c['carga']().etapa).toBe('completado');
    expect(el.textContent).toContain('Documento cargado y validado.');
    expect(llamadas.filter((x) => x.k === 'documentoValidar').length).toBe(1);
  });

  it('rechazo del servidor: muestra el motivo y obliga a elegir otro archivo (clave nueva)', async () => {
    respuestas = {
      documentoPreparar: () => ({ ok: true, id: 9, bucket: 'adjuntos', ruta: 'r', estado: 'pendiente', repetida: false }),
      documentoSubir: () => undefined,
      documentoValidar: () => ({ ok: false, estado: 'incompleto', motivo: 'el contenido no corresponde a un PNG' }),
    };
    const { f, el, c } = await crear(true);
    c['abrirCarga']();
    c['elegirArchivo']({ target: { files: [new File([new Uint8Array(10)], 'foto.png', { type: 'image/png' })] } });
    await c['subir']();
    await asentar(f);
    expect(el.textContent).toContain('El servidor rechazó el archivo: el contenido no corresponde a un PNG.');
    expect(c['claveOperacion']).toBeNull();
  });
});

describe('91.4.3.4 · API de documentos', () => {
  it('GET sin filtros: omite los parámetros vacíos (supabase-js enviaría el texto «null»)', async () => {
    const { SupabaseService } = await import('../../../core/services/supabase.service');
    const { ClientesApiService: Real } = await import('../servicios/clientes-api.service');
    const vistos: unknown[] = [];
    const consulta = { abortSignal: () => consulta, then: (r: (x: unknown) => unknown) => r({ data: { total: 0, filas: [] }, error: null }) };
    const sb = { schema: () => ({ rpc: (f: string, a: Record<string, unknown>, o: unknown) => (vistos.push([f, a, o]), consulta) }) };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: { cliente: sb, conexion: {} } }] });
    const real = TestBed.inject(Real);
    await real.documentosBuscar(7, { texto: '  ', tipo: null }, 'fecha', true, 0, 20);
    const [f, a, o] = vistos[0] as [string, Record<string, unknown>, unknown];
    expect(f).toBe('fn_documentos_buscar');
    expect(o).toEqual({ get: true });
    expect(a['p_texto']).toBeUndefined();
    expect(a['p_tipo']).toBeUndefined();
    await real.documentosBuscar(7, { texto: 'acta', tipo: 'application/pdf' }, 'nombre', false, 40, 500);
    expect((vistos[1] as [string, Record<string, unknown>])[1]).toMatchObject({ p_texto: 'acta', p_tipo: 'application/pdf', p_orden: 'nombre', p_desde: 40, p_cantidad: 100 });
  });
});

describe('91.4.3.5 · capacidad de almacenamiento en Documentos (146–148)', () => {
  it('se consulta solo con la primera búsqueda; sin espacio deshabilita «Agregar» y avisa', async () => {
    banderas['moduloClientes'] = true;
    banderas['documentosServidor'] = true;
    banderas['documentosCarga'] = true;
    banderas['cuotasAlmacenamiento'] = true;
    llamadas.length = 0;
    avisos.length = 0;
    respuestas = {
      documentosBuscar: () => ({ total: 0, filas: [] }),
      almacenamientoResumen: () => ({ cuota_bytes: 1048576, cuota_origen: 'empresa', ocupado_bytes: 1048576, reservado_bytes: 0, confirmado_bytes: 1048576,
        disponible_bytes: 0, porcentaje: 100, documentos: 3, pendientes: 0, estado: 'lleno', fecha_cuota: null }),
    };
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({ imports: [DocumentosSeccionComponent], providers: proveedores(['clientes']) }).compileComponents();
    const f = TestBed.createComponent(DocumentosSeccionComponent);
    f.componentRef.setInput('clienteId', 7);
    f.detectChanges();
    await asentar(f);
    const el = f.nativeElement as HTMLElement;
    const c = f.componentInstance as unknown as Record<string, any>;
    expect(llamadas.length).toBe(0);
    c['buscar']();
    await asentar(f);
    c['buscar']();
    await asentar(f);
    expect(llamadas.filter((x) => x.k === 'almacenamientoResumen').length).toBe(1);
    expect(el.textContent).toContain('Se alcanzó la capacidad de almacenamiento');
    const agregar = [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Agregar documento'))!;
    expect(agregar.disabled).toBe(true);
    c['abrirCarga']();
    expect(avisos.at(-1)).toBe('No hay espacio de almacenamiento suficiente para este documento.');
    banderas['cuotasAlmacenamiento'] = false;
  });
});
