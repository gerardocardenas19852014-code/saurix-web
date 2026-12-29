import { ChangeDetectionStrategy, Component, HostListener, Injector, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { SupabaseService } from '../../core/services/supabase.service';
import { nombreCompletoUsuario } from '../../features/seguridad/usuarios/usuario.model';
import { ColumnaTabla, DataTableComponent } from '../components/data-table/data-table.component';
import { ColumnaElegible, PreferenciasColumnasComponent } from '../components/preferencias-columnas/preferencias-columnas.component';
import { VentaAccionesComponent } from '../../features/ventas/venta/venta-acciones.component';
import { VentaConsultaComponent } from '../../features/ventas/venta/venta-consulta.component';
import { ToastService } from '../services/toast.service';
import { fechaLocalISO, formatearFechaHoraComercial, zonaComercial } from '../utils/dia-comercial.util';
import { ultimoCambio } from '../../core/utils/cambios-servidor.util';
import { MemoriaReportesService, restaurarDesplazamiento } from './memoria-reportes.service';
import { ClavePeriodo, PERIODOS, rangoPeriodo } from './periodos.util';
import { ColumnaReporte, DefinicionReporte, FilaReporte, FiltroReporte, RespuestaReporte, VistaReporte, formatearValor, mensajeReporte, numeroODato } from './reporte.models';

type Valores = Record<string, string | number | boolean>;
interface Busqueda { vista: string; filtros: Valores }
/** 026: filtros que vienen del renglón que se desglosó; el usuario los ve como una etiqueta, no como campos. */
interface Contexto { etiqueta: string; filtros: Record<string, string> }
interface EstadoReporte { contexto: Contexto | null; origen: EstadoReporte | null; desplazamiento: number; vista: string; edicion: Valores; periodo: ClavePeriodo; aplicada: Busqueda | null; respuesta: RespuestaReporte | null; filas: FilaReporte[]; pagina: number; orden: string; desc: boolean; masFiltros: boolean; graficas: boolean; momento: number }

const LOTE = 1000;
const TOPE_EXCEL = 100_000;
const TOPE_PAPEL = 5_000;

@Component({
  selector: 'app-reporte',
  standalone: true,
  imports: [FormsModule, NgTemplateOutlet, DataTableComponent, PreferenciasColumnasComponent, VentaConsultaComponent, VentaAccionesComponent],
  templateUrl: './reporte.component.html',
  styleUrl: './reporte.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReporteComponent implements OnInit, OnDestroy {
  private readonly sb = inject(SupabaseService).cliente;
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);
  private readonly memoria = inject(MemoriaReportesService);
  private readonly injector = inject(Injector);
  protected readonly def = inject(ActivatedRoute).snapshot.data['reporte'] as DefinicionReporte;
  protected readonly periodos = PERIODOS;
  protected readonly tamanos = [25, 50, 100];

  private readonly usuario = this.auth.usuarioActual();
  private readonly idBase = `rep.${this.def.id}.u${this.usuario?.id ?? 0}.e${this.usuario?.empresaId ?? 0}`;

  protected readonly claveVista = signal(this.def.vistas[0].clave);
  protected readonly vista = computed<VistaReporte>(() => this.def.vistas.find((v) => v.clave === this.claveVista())!);
  protected readonly edicion = signal<Valores>(this.valoresIniciales());
  protected readonly periodo = signal<ClavePeriodo>('mes');
  protected readonly aplicada = signal<Busqueda | null>(null);
  protected readonly respuesta = signal<RespuestaReporte | null>(null);
  protected readonly filas = signal<FilaReporte[]>([]);
  protected readonly pagina = signal(1);
  protected readonly tamano = signal(this.leerTamano());
  protected readonly orden = signal(this.def.vistas[0].orden);
  protected readonly desc = signal(this.def.vistas[0].desc);
  protected readonly cargando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly masFiltros = signal(false);
  protected readonly graficas = signal(true);
  protected readonly contexto = signal<Contexto | null>(null);
  /** 026: la vista desde la que se abrió el desglose, tal como estaba. */
  protected readonly origen = signal<EstadoReporte | null>(null);
  protected readonly tituloOrigen = computed(() => { const o = this.origen(); return o ? this.def.vistas.find((v) => v.clave === o.vista)?.titulo ?? '' : ''; });
  protected readonly ventaAbierta = signal<{ id: number; cliente: string; vendedor: string } | null>(null);
  /** Una acción por renglón: ver la venta, o ver el desglose que la contiene. */
  protected readonly accionRenglon = computed(() => { const v = this.vista(); return v.verVenta ? (f: FilaReporte) => (f['venta_id'] ? '🧾' : '') : v.desglose ? () => '🔎' : undefined; });
  protected readonly catalogos = signal<Record<string, { valor: string; etiqueta: string }[]>>({});
  protected readonly salida = signal<{ texto: string; hechas: number; total: number } | null>(null);
  protected readonly impresionLista = signal<(() => void) | null>(null);
  /** 058: cuándo se hizo la consulta que se ve, y si después se guardó algo que pudo cambiarla. */
  protected readonly momento = signal(0);
  protected readonly desactualizada = computed(() => !!this.respuesta() && !this.cargando() && ultimoCambio()[this.def.esquema] > this.momento());
  private cancelar = false;
  private secuencia = 0;

  private readonly filtrosVista = computed(() => this.def.filtros.filter((f) => !f.vistas || f.vistas.includes(this.claveVista())));
  protected readonly principales = computed(() => this.filtrosVista().filter((f) => f.principal));
  protected readonly secundarios = computed(() => this.filtrosVista().filter((f) => !f.principal));
  protected readonly usados = computed(() => this.secundarios().filter((f) => !!this.edicion()[f.clave]).length);
  protected readonly pendientes = computed(() => { const a = this.aplicada(); return !!a && JSON.stringify(a) !== JSON.stringify(this.busquedaActual()); });

  /** Columnas posibles de la vista: las de costo solo si el servidor confirmó el permiso; las bodegas, según la respuesta. */
  private readonly disponibles = computed<ColumnaReporte[]>(() => {
    const r = this.respuesta();
    return this.vista().columnas.filter((c) => !c.costo || r?.permisos?.costos === true)
      .flatMap((c) => c.campo === 'por_bodega' ? (r?.bodegas ?? []).map((b): ColumnaReporte => ({ campo: `b_${b.id}`, etiqueta: b.nombre, formato: 'numero', sinOrden: true })) : [c]);
  });
  protected readonly elegibles = computed<ColumnaElegible[]>(() => this.disponibles().map((c) => ({ clave: c.campo, etiqueta: c.etiqueta, fija: !!c.fija })));
  private readonly ocultas = signal<Record<string, string[]>>({});
  protected readonly visibles = computed(() => {
    const o = this.ocultas()[this.claveVista()] ?? this.vista().columnas.filter((c) => c.oculta).map((c) => c.campo);
    return this.disponibles().filter((c) => c.fija || !o.includes(c.campo)).map((c) => c.campo);
  });
  protected readonly columnasActivas = computed(() => this.disponibles().filter((c) => this.visibles().includes(c.campo)));
  protected readonly columnas = computed<ColumnaTabla<FilaReporte>[]>(() => this.columnasActivas().map((c) => ({ campo: c.campo, etiqueta: c.etiqueta, ordenable: !c.sinOrden, anchoColumna: c.ancho, claseValor: c.clase, formatear: (f) => this.formato(f[c.campo], c.formato) })));
  protected readonly indicadores = computed(() => { const r = this.respuesta(); return r?.indicadores ? this.vista().indicadores.filter((i) => !i.costo || r.permisos?.costos === true).map((i) => ({ ...i, valor: this.formato(r.indicadores![i.clave], i.formato) })) : []; });
  protected readonly totales = computed(() => { const t = this.respuesta()?.totales ?? {}; return this.columnasActivas().filter((c) => t[c.campo] !== undefined && t[c.campo] !== null).map((c) => ({ etiqueta: c.etiqueta, valor: this.formato(t[c.campo], c.formato) })); });
  protected readonly defGrafica = computed(() => { const g = this.vista().grafica; return typeof g === 'function' ? g(this.respuesta()?.permisos?.costos === true) : g; });
  protected readonly barras = computed(() => {
    const d = (this.respuesta()?.grafica ?? []).map((x) => ({ etiqueta: x.etiqueta, n: numeroODato(x.valor) ?? 0 })); const m = Math.max(0, ...d.map((x) => x.n));
    return m > 0 ? d.map((x) => ({ etiqueta: x.etiqueta, valor: this.formato(x.n, this.defGrafica().formato), ancho: (100 * x.n) / m })) : [];
  });
  protected readonly avisos = computed(() => { const r = this.respuesta(); return r && this.def.avisos ? this.def.avisos(r, this.claveVista()) : []; });
  protected readonly rangoFilas = computed(() => { const t = this.respuesta()?.total ?? 0; const a = (this.pagina() - 1) * this.tamano(); return `Mostrando ${this.formato(Math.min(a + 1, t), 'entero')} a ${this.formato(Math.min(a + this.tamano(), t), 'entero')} de ${this.formato(t, 'entero')} registros`; });

  constructor() {
    const o: Record<string, string[]> = {};
    for (const v of this.def.vistas) { const x = this.leerLocal(`${this.idBase}.ocultas.${v.clave}`); if (Array.isArray(x)) o[v.clave] = x.filter((y): y is string => typeof y === 'string'); }
    this.ocultas.set(o);
    const e = this.memoria.leer<EstadoReporte>(this.idBase);
    if (e) this.restaurar(e);
  }
  /** Al salir de la ventana la página ya se encogió: vale la última posición que tuvo el usuario. */
  private ultimaPosicion = 0;
  @HostListener('window:scroll') protected alDesplazar(): void { this.ultimaPosicion = window.scrollY; }
  private estado(desplazamiento = window.scrollY): EstadoReporte {
    return { vista: this.claveVista(), edicion: this.edicion(), periodo: this.periodo(), ...(this.respuesta() && !this.cargando() ? { aplicada: this.aplicada(), respuesta: this.respuesta(), filas: this.filas() } : { aplicada: null, respuesta: null, filas: [] }), momento: this.momento(), pagina: this.pagina(), orden: this.orden(), desc: this.desc(), masFiltros: this.masFiltros(), graficas: this.graficas(), contexto: this.contexto(), origen: this.origen(), desplazamiento };
  }
  private restaurar(e: EstadoReporte): void {
    this.claveVista.set(e.vista); this.edicion.set(e.edicion); this.periodo.set(e.periodo); this.aplicada.set(e.aplicada); this.respuesta.set(e.respuesta); this.filas.set(e.filas);
    this.pagina.set(e.pagina); this.orden.set(e.orden); this.desc.set(e.desc); this.graficas.set(e.graficas); this.contexto.set(e.contexto); this.origen.set(e.origen); this.momento.set(e.momento);
    if (e.masFiltros !== this.masFiltros()) this.alternarFiltros();
    restaurarDesplazamiento(e.desplazamiento, this.injector);
  }
  ngOnInit(): void {
    document.documentElement.setAttribute('data-wide', 'grid');
    if (this.principales().some((f) => f.catalogo)) void this.cargarCatalogos(); // solo llena el selector; no consulta el reporte
  }
  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
    this.cancelar = true; this.secuencia++;
    this.memoria.guardar(this.idBase, this.estado(this.ultimaPosicion));
  }

  protected formato(v: unknown, f?: ColumnaReporte['formato']): string { return formatearValor(v, f, formatearFechaHoraComercial); }
  private leerLocal(k: string): unknown { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } }
  private guardarLocal(k: string, v: unknown): void { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento: no se recuerda */ } }
  private leerTamano(): number { const n = Number(this.leerLocal(`${this.idBase}.tamano`)); return [25, 50, 100].includes(n) ? n : 25; }

  private valoresIniciales(): Valores {
    const v: Valores = { ...rangoPeriodo('mes', fechaLocalISO())! };
    for (const f of this.def.filtros) v[f.clave] = f.inicial ?? (f.tipo === 'casilla' ? false : f.tipo === 'corte' ? fechaLocalISO() : '');
    return v;
  }
  /** Solo los filtros de la vista y con valor: es exactamente lo que se manda al servidor. */
  private busquedaActual(): Busqueda {
    const e = this.edicion(); const filtros: Valores = {};
    if (!this.vista().sinPeriodo) { filtros['desde'] = e['desde']; filtros['hasta'] = e['hasta']; }
    for (const f of this.filtrosVista()) { const x = typeof e[f.clave] === 'string' ? (e[f.clave] as string).trim() : e[f.clave]; if (x !== '' && x !== false && x !== null && x !== undefined) filtros[f.clave] = x; }
    return { vista: this.claveVista(), filtros: { ...filtros, ...(this.contexto()?.filtros ?? {}) } };
  }

  protected editar(k: string, v: string | number | boolean): void { this.edicion.update((e) => ({ ...e, [k]: v })); if (k === 'desde' || k === 'hasta') this.periodo.set('personalizado'); }
  protected elegirPeriodo(p: ClavePeriodo): void { this.periodo.set(p); const r = rangoPeriodo(p, fechaLocalISO()); if (r) this.edicion.update((e) => ({ ...e, ...r })); }
  protected limpiar(): void { this.edicion.set(this.valoresIniciales()); this.periodo.set('mes'); }

  /** 026: en un agregado primero se ve el desglose filtrado; en un renglón de venta, su ficha de solo consulta. */
  protected accion(f: FilaReporte): void {
    const v = this.vista(); const a = this.aplicada();
    if (v.verVenta) { this.ventaAbierta.set({ id: Number(f['venta_id']), cliente: String(f['cliente'] ?? '—'), vendedor: String(f['vendedor'] ?? '—') }); return; }
    if (!v.desglose || !a) return;
    const previo = this.estado(); const propios = v.desglose.filtros(f);
    // El desglose parte de lo APLICADO, no de los filtros a medio editar.
    const edicion = { ...this.valoresIniciales(), ...a.filtros, ...(propios['desde'] ? { desde: propios['desde'], hasta: propios['hasta'] } : {}) };
    const { desde: _d, hasta: _h, ...filtros } = propios; void _d; void _h;
    this.claveVista.set(v.desglose.vista); this.orden.set(this.vista().orden); this.desc.set(this.vista().desc);
    this.edicion.set(edicion); this.periodo.set(propios['desde'] ? 'personalizado' : this.periodo());
    this.contexto.set({ etiqueta: v.desglose.etiqueta(f), filtros: { ...(this.contexto()?.filtros ?? {}), ...filtros } });
    this.respuesta.set(null); this.filas.set([]); this.origen.set(previo);
    this.buscar(); window.scrollTo({ top: 0, behavior: 'instant' });
  }
  protected volver(): void { const o = this.origen(); if (!o) return; this.secuencia++; this.cargando.set(false); this.error.set(null); this.restaurar(o); }

  protected cambiarVista(v: string): void {
    if (v === this.claveVista()) return;
    const habia = !!this.aplicada() && !this.pendientes();
    this.contexto.set(null); this.origen.set(null);
    this.claveVista.set(v); this.orden.set(this.vista().orden); this.desc.set(this.vista().desc);
    this.secuencia++; this.cargando.set(false); this.respuesta.set(null); this.filas.set([]); this.aplicada.set(null); this.error.set(null); this.pagina.set(1);
    if (habia) this.buscar(); // la pestaña es otra vista de la misma búsqueda; con filtros sin aplicar espera a Buscar
  }

  protected alternarFiltros(): void { this.masFiltros.update((x) => !x); if (this.masFiltros()) void this.cargarCatalogos(); }

  private async cargarCatalogos(): Promise<void> {
    const faltan = [...new Set(this.def.filtros.map((f) => f.catalogo).filter((c): c is NonNullable<FiltroReporte['catalogo']> => !!c && !this.catalogos()[c]))];
    const tablas = { categorias: ['inventario', 'categoria_producto', 'id,nombre'], bodegas: ['inventario', 'bodega', 'id,nombre'], usuarios: ['seguridad', 'usuario', 'id,nombre,apellido_paterno,apellido_materno'], motivos: ['ventas', 'motivo_cancelacion', 'id,nombre'] } as const;
    await Promise.all(faltan.map(async (c) => {
      const [esquema, tabla, campos] = tablas[c];
      const { data } = await this.sb.schema(esquema).from(tabla).select(campos).order('nombre').limit(500);
      if (data) this.catalogos.update((x) => ({ ...x, [c]: (data as unknown as Record<string, string | number | null>[]).map((r) => ({ valor: String(c === 'motivos' ? r['nombre'] : r['id']), etiqueta: [r['nombre'], r['apellido_paterno'], r['apellido_materno']].filter(Boolean).join(' ') })) }));
    }));
  }
  protected opciones(f: FiltroReporte): { valor: string; etiqueta: string }[] { return f.opciones ?? this.catalogos()[f.catalogo!] ?? []; }

  protected buscar(): void {
    const b = this.busquedaActual();
    if (!this.vista().sinPeriodo && !(b.filtros['desde'] && b.filtros['hasta'])) { this.error.set('Elige la fecha inicial y la final.'); return; }
    if (!this.vista().sinPeriodo && b.filtros['desde'] > b.filtros['hasta']) { this.error.set('La fecha final es anterior a la inicial.'); return; }
    this.aplicada.set(b); this.pagina.set(1);
    void this.consultarPagina(true);
  }
  protected cambiarPagina(p: number): void { this.pagina.set(p); void this.consultarPagina(false); }
  protected cambiarTamano(n: number): void { this.tamano.set(Number(n)); this.guardarLocal(`${this.idBase}.tamano`, Number(n)); if (this.respuesta()) { this.pagina.set(1); void this.consultarPagina(false); } }
  protected cambiarOrden(e: { campo: string; direccion: 'asc' | 'desc' }): void { this.orden.set(e.campo); this.desc.set(e.direccion === 'desc'); this.pagina.set(1); void this.consultarPagina(false); }

  private async pedir(b: Busqueda, desde: number, cantidad: number, resumen: boolean, orden = this.orden(), desc = this.desc()): Promise<RespuestaReporte> {
    const { data, error } = await this.sb.schema(this.def.esquema).rpc(this.def.rpc, { p_vista: b.vista, p_filtros: b.filtros, p_orden: orden, p_desc: desc, p_desde: desde, p_cantidad: cantidad, p_resumen: resumen });
    if (error?.code === 'PGRST202' && this.def.respaldo) return this.def.respaldo(this.sb, { vista: b.vista, filtros: b.filtros, orden, desc, desde, cantidad });
    if (error) throw error;
    return data as RespuestaReporte;
  }
  /** Siempre con la última búsqueda aplicada. El resumen (indicadores y gráfica) solo se calcula al buscar. */
  private async consultarPagina(resumen: boolean): Promise<void> {
    const b = this.aplicada(); if (!b) return;
    const s = ++this.secuencia; const desde = (this.pagina() - 1) * this.tamano();
    const inicio = Date.now(); this.cargando.set(true); this.error.set(null);
    try {
      const r = await this.pedir(b, desde, this.tamano(), resumen);
      if (s !== this.secuencia) return;
      if (!r.filas.length && r.total > 0 && this.pagina() > 1) { this.pagina.set(Math.ceil(r.total / this.tamano())); void this.consultarPagina(resumen); return; } // la página quedó vacía
      this.respuesta.update((a) => (resumen || !a ? r : { ...r, indicadores: a.indicadores, grafica: a.grafica, costos: a.costos, unidades_distintas: a.unidades_distintas, totales: { ...a.totales, ...r.totales } }));
      this.filas.set(this.aFilas(r, desde));
      if (resumen) this.momento.set(inicio); // los indicadores son de la búsqueda, no de la página
    } catch (e) {
      if (s !== this.secuencia) return;
      if (resumen || /SIN_PERMISO|SIN_LICENCIA|SESION_INVALIDA/.test((e as { message?: string })?.message ?? '')) { this.respuesta.set(null); this.filas.set([]); }
      this.error.set(mensajeReporte(e));
    } finally { if (s === this.secuencia) this.cargando.set(false); }
  }
  private aFilas(r: RespuestaReporte, desde: number): FilaReporte[] {
    return r.filas.map((f, i) => {
      const x: FilaReporte = { ...f, id: desde + i + 1 };
      if (r.bodegas) for (const b of r.bodegas) x[`b_${b.id}`] = (f['por_bodega'] as Record<string, number> | undefined)?.[b.id] ?? 0;
      return x;
    });
  }

  protected cambiarColumnas(v: string[]): void {
    const o = this.disponibles().filter((c) => !c.fija && !v.includes(c.campo)).map((c) => c.campo);
    this.ocultas.update((x) => ({ ...x, [this.claveVista()]: o })); this.guardarLocal(`${this.idBase}.ocultas.${this.claveVista()}`, o);
  }
  protected restablecerColumnas(): void { this.ocultas.update((x) => { const y = { ...x }; delete y[this.claveVista()]; return y; }); try { localStorage.removeItem(`${this.idBase}.ocultas.${this.claveVista()}`); } catch { /* sin almacenamiento */ } }

  // ---- Excel, PDF e impresión: toda la última búsqueda, por lotes
  protected cancelarSalida(): void { this.cancelar = true; }

  /** 059: se canceló o devolvió desde la ficha: misma búsqueda, página y orden, con los importes al día. */
  protected actualizar(): void { void this.consultarPagina(true); }

  protected async exportar(tipo: 'excel' | 'csv' | 'pdf' | 'imprimir'): Promise<void> {
    const b = this.aplicada(); const r0 = this.respuesta();
    if (!b || !r0 || this.salida()) return;
    const hoja = tipo === 'excel' || tipo === 'csv'; const tope = hoja ? TOPE_EXCEL : TOPE_PAPEL;
    if (r0.total > tope) { this.toast.advertencia(hoja ? `Son ${this.formato(r0.total, 'entero')} registros y el máximo es ${this.formato(tope, 'entero')}. Usa filtros o un periodo menor.` : `Son ${this.formato(r0.total, 'entero')} registros: demasiados para papel. Usa Excel o agrega filtros.`); return; }
    const inicio = Date.now(); const cols = this.columnasActivas(); const [orden, desc] = [this.orden(), this.desc()];
    this.cancelar = false; this.impresionLista.set(null);
    this.salida.set({ texto: tipo === 'excel' ? 'Preparando Excel' : tipo === 'csv' ? 'Preparando CSV' : tipo === 'pdf' ? 'Preparando PDF' : 'Preparando impresión', hechas: 0, total: r0.total });
    try {
      const filas: FilaReporte[] = [];
      for (let d = 0; d < r0.total; d += LOTE) {
        const r = await this.pedir(b, d, LOTE, false, orden, desc);
        if (this.cancelar) { this.toast.advertencia('Se canceló: no se generó ningún archivo.'); return; }
        filas.push(...this.aFilas(r, d));
        this.salida.update((s) => s && { ...s, hechas: Math.min(filas.length, s.total) });
        if (r.filas.length < LOTE) break;
      }
      const doc = { titulo: this.def.titulo, vista: this.def.vistas.length > 1 ? this.vista().titulo : '', empresa: await this.nombreEmpresa(), usuario: this.usuario ? nombreCompletoUsuario(this.usuario) : '', generado: formatearFechaHoraComercial(new Date().toISOString()), filtros: this.textoFiltros(b), columnas: cols, filas, totales: r0.totales, notas: [...this.avisos(), ...(this.vista().nota ? [this.vista().nota!] : [])], zona: zonaComercial(), archivo: `${this.def.id}_${b.vista}_${b.filtros['corte'] ?? (b.filtros['desde'] ? `${b.filtros['desde']}_${b.filtros['hasta']}` : fechaLocalISO())}` };
      const m = await import('./salidas-reporte');
      if (tipo === 'excel') m.descargarExcel(doc);
      else if (tipo === 'csv') m.descargarCsv(doc);
      else if (tipo === 'pdf') m.descargarPdf(doc);
      else {
        const imprimir = () => { this.impresionLista.set(null); m.imprimirReporte(doc); };
        if (Date.now() - inicio < 4000) imprimir(); else this.impresionLista.set(imprimir); // el navegador exige un clic reciente
      }
    } catch (e) { this.toast.error(`${mensajeReporte(e)} No se generó ningún archivo.`); } finally { this.salida.set(null); }
  }
  private async nombreEmpresa(): Promise<string> {
    const { data } = await this.sb.schema('seguridad').rpc('empresa_sesion');
    return (data as { nombre?: string }[] | null)?.[0]?.nombre ?? '';
  }
  private textoFiltros(b: Busqueda): string {
    const p = b.filtros['desde'] ? [`Periodo: ${this.formato(b.filtros['desde'], 'dia')} a ${this.formato(b.filtros['hasta'], 'dia')}`] : [];
    return [...p, ...(this.contexto() ? [this.contexto()!.etiqueta] : []), ...this.filtrosVista().filter((f) => !this.contexto()?.filtros[f.clave]).filter((f) => b.filtros[f.clave] !== undefined).map((f) => `${f.etiqueta}: ${f.tipo === 'corte' ? this.formato(b.filtros[f.clave], 'dia') : f.tipo === 'casilla' ? 'Sí' : f.tipo === 'opciones' ? (this.opciones(f).find((o) => o.valor === String(b.filtros[f.clave]))?.etiqueta ?? b.filtros[f.clave]) : b.filtros[f.clave]}`)].join(' · ');
  }

  @HostListener('document:keydown', ['$event'])
  protected atajos(e: KeyboardEvent): void {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key.toLowerCase() === 'b') { e.preventDefault(); this.buscar(); }
    if (e.key.toLowerCase() === 'l') { e.preventDefault(); this.limpiar(); }
  }
}
