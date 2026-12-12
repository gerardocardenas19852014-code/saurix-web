import { ChangeDetectionStrategy, Component, HostListener, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { ColumnaTabla, DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ProgresoExportacionComponent } from '../../../shared/components/progreso-exportacion/progreso-exportacion.component';
import { PreferenciasColumnasComponent, ColumnaElegible } from '../../../shared/components/preferencias-columnas/preferencias-columnas.component';
import { ToastService } from '../../../shared/services/toast.service';
import { PreferenciasGridService } from '../../../shared/services/preferencias-grid.service';
import { ExportacionLotes } from '../../../shared/utils/exportacion-lotes';
import { ControlConsulta, huellaConsulta } from '../../../shared/utils/control-consulta';
import { GeografiaApiService } from '../../../shared/geografia/geografia-api.service';
import { mensajeErrorGeo } from '../../../shared/geografia/geografia-errores';
import { DetalleAdminGeo, FilaAdminGeo, FiltrosAdminGeo, OpcionGeo, PaisGeo, ResultadoPredeterminados, TipoGeo } from '../../../shared/geografia/geografia.models';
import { CATALOGOS_GEOGRAFICOS, CampoFormularioGeo, DatosRutaGeo } from './catalogos-geograficos.config';

type Orden = 'nombre' | 'clave' | 'fecha' | 'situacion';
interface FiltrosEdicion {
  texto: string;
  situacion: string;
  origen: '' | 'oficial' | 'complementario';
  estado_id: number | null;
  municipio_id: number | null;
  codigo_postal: string;
  sin_cp: boolean;
}
const FILTROS_VACIOS: FiltrosEdicion = { texto: '', situacion: 'vigente', origen: '', estado_id: null, municipio_id: null, codigo_postal: '', sin_cp: false };
const TIPO_CLAVE: Record<string, string> = { oficial_inegi: 'Oficial INEGI', oficial_postal: 'Oficial postal', interna: 'Interna Saurix' };
const ETIQUETA_SITUACION: Record<string, string> = { vigente: 'Vigente', pendiente: 'Pendiente', rechazado: 'Rechazado', retirado: 'Inactivo / retirado' };

/**
 * Mandato 91.4.2 (Bloque E, D-52/D-53) — Catálogos generales (módulo interno desde 91.4.3, D-79/D-82). UNA ventana para los nueve
 * catálogos geográficos globales, configurada por la ruta. Solo administradores de Saurix (el servidor
 * lo exige en cada RPC; la ruta además la oculta).
 * SAURIX-CAT-001: inicia vacía, consulta solo con Buscar/Enter, filtros en edición separados de los
 * aplicados, paginación/orden/conteo en servidor, respuestas obsoletas descartadas, exportación por lotes.
 * Los registros OFICIALES solo se consultan (cambian con una versión oficial); los COMPLEMENTARIOS se dan
 * de alta, editan e inactivan aquí. Sin borrado físico.
 */
@Component({
  selector: 'app-catalogo-geografico',
  standalone: true,
  imports: [FormsModule, DatePipe, DataTableComponent, ConfirmDialogComponent, ProgresoExportacionComponent, PreferenciasColumnasComponent],
  templateUrl: './catalogo-geografico.component.html',
  styleUrl: './geografia-admin.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogoGeograficoComponent implements OnInit, OnDestroy {
  private readonly api = inject(GeografiaApiService);
  private readonly toast = inject(ToastService);
  protected readonly preferenciasGrid = inject(PreferenciasGridService);
  protected readonly ruta: DatosRutaGeo = CATALOGOS_GEOGRAFICOS[inject(ActivatedRoute).snapshot.data['clave'] as string];
  protected readonly etiquetaSituacion = ETIQUETA_SITUACION;

  protected readonly filas = signal<FilaAdminGeo[]>([]);
  protected readonly total = signal(0);
  /** 91.4.3.2 (punto 99): la última búsqueda no tuvo coincidencias porque el catálogo no tiene registros. */
  protected readonly catalogoVacio = signal(false);
  /** Municipios del estado elegido en el FILTRO (lista acotada por estado; no consulta el grid). */
  protected readonly municipiosFiltro = signal<OpcionGeo[]>([]);
  protected readonly pagina = signal(1);
  protected readonly cargando = signal(false);
  protected readonly haBuscado = signal(false);
  protected readonly orden = signal<Orden>('nombre');
  protected readonly direccion = signal<'asc' | 'desc'>('asc');
  protected readonly exportacion = new ExportacionLotes();
  private readonly control = new ControlConsulta();

  protected readonly enEdicion = signal<FiltrosEdicion>({ ...FILTROS_VACIOS });
  private aplicado: FiltrosEdicion = { ...FILTROS_VACIOS };

  protected readonly paises = signal<PaisGeo[]>([]);
  protected readonly estados = signal<OpcionGeo[]>([]);
  protected readonly municipiosForm = signal<OpcionGeo[]>([]);
  protected readonly ciudadesForm = signal<OpcionGeo[]>([]);
  protected readonly tiposAsentamiento = signal<TipoGeo[]>([]);

  private readonly idGrid = `seguridad.geografia.${this.ruta.catalogo}`;
  protected readonly columnasElegibles: ColumnaElegible[] = this.ruta.columnas.map((c, i) => ({ clave: c.campo, etiqueta: c.etiqueta, fija: i < 2 }));
  private readonly porDefecto = this.columnasElegibles.map((c) => c.clave);
  protected readonly visibles = signal<string[]>(this.preferenciasGrid.leerColumnasVisibles(this.idGrid, this.porDefecto, this.porDefecto));
  protected readonly columnas = computed<ColumnaTabla<FilaAdminGeo>[]>(() => {
    const v = new Set(this.visibles());
    return this.ruta.columnas
      .filter((c, i) => i < 2 || v.has(c.campo))
      .map((c) => ({
        campo: c.campo as keyof FilaAdminGeo & string,
        etiqueta: c.etiqueta,
        ordenable: !!c.ordenable,
        formatear: (f: FilaAdminGeo) => this.formatear(c.campo, f[c.campo]),
        claseValor:
          c.campo === 'situacion'
            ? (f: FilaAdminGeo) => (f.situacion === 'vigente' ? 'grid-badge-success' : f.situacion === 'pendiente' ? 'grid-badge-warning' : 'grid-badge-muted')
            : c.campo === 'origen'
              ? (f: FilaAdminGeo) => (f.origen === 'oficial' ? 'grid-badge-muted' : 'grid-badge-warning')
              : undefined,
      }));
  });
  protected readonly campoOrden = computed(() => this.ruta.columnas.find((c) => c.ordenable === this.orden())?.campo ?? null);

  // Detalle / edición
  protected readonly detalle = signal<FilaAdminGeo | null>(null);
  protected readonly formulario = signal<{ id: number | null; version: string | null; datos: Record<string, unknown> } | null>(null);
  protected readonly guardando = signal(false);
  protected readonly porCambiarSituacion = signal<FilaAdminGeo | null>(null);

  ngOnInit(): void {
    document.documentElement.setAttribute('data-wide', 'grid');
    void this.cargarApoyo();
  }

  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
    this.control.invalidar();
  }

  /** Catálogos pequeños para filtros y formulario (estados de México, países); nunca municipios completos. */
  private async cargarApoyo(): Promise<void> {
    try {
      const paises = await this.api.paises();
      this.paises.set(paises);
      const mx = paises.find((p) => p.iso2 === 'MX');
      if (mx && (this.ruta.filtroEstado || this.ruta.formulario.some((c) => c.tipo === 'estado'))) this.estados.set(await this.api.estados(mx.id));
    } catch (e) {
      this.toast.error(mensajeErrorGeo(e));
    }
  }

  private formatear(campo: string, v: unknown): string {
    if ((v === null || v === undefined || v === '') && campo === 'codigo_postal' && this.ruta.catalogo === 'asentamiento') return 'Sin asignar';
    if (v === null || v === undefined || v === '') return '—';
    if (campo === 'situacion') return ETIQUETA_SITUACION[String(v)] ?? String(v);
    if (campo === 'origen') return v === 'oficial' ? 'Oficial' : 'Complementario';
    if (campo === 'tipo_clave') return TIPO_CLAVE[String(v)] ?? String(v);
    if (typeof v === 'boolean') return v ? 'Sí' : 'No';
    return String(v);
  }

  // ── Búsqueda ──────────────────────────────────────────────────────────────────────

  protected editarFiltro<K extends keyof FiltrosEdicion>(k: K, v: FiltrosEdicion[K]): void {
    this.enEdicion.update((f) => ({ ...f, [k]: v, ...(k === 'estado_id' ? { municipio_id: null } : {}) }));
    if (k === 'estado_id' && this.ruta.filtroMunicipio) {
      // Solo actualiza las opciones acotadas del selector; la búsqueda principal sigue siendo Buscar/Enter.
      this.municipiosFiltro.set([]);
      if (v) void this.api.municipios(Number(v)).then((m) => this.municipiosFiltro.set(m)).catch((e) => this.toast.error(mensajeErrorGeo(e)));
    }
  }

  protected buscar(): void {
    this.haBuscado.set(true);
    this.aplicado = { ...this.enEdicion() };
    this.pagina.set(1);
    void this.cargar();
  }

  protected limpiar(): void {
    this.enEdicion.set({ ...FILTROS_VACIOS });
    this.municipiosFiltro.set([]);
  }

  private filtrosServidor(f: FiltrosEdicion): FiltrosAdminGeo {
    return {
      texto: f.texto.trim() || undefined,
      situacion: f.situacion || undefined,
      origen: f.origen || undefined,
      estado_id: this.ruta.filtroEstado && f.estado_id ? f.estado_id : undefined,
      municipio_id: this.ruta.filtroMunicipio && f.municipio_id ? f.municipio_id : undefined,
      sin_cp: this.ruta.filtroSinCp && f.sin_cp ? true : undefined,
      codigo_postal: this.ruta.filtroCp && f.codigo_postal.trim() ? f.codigo_postal.trim() : undefined,
    };
  }

  protected cambiarPagina(p: number): void {
    this.pagina.set(p);
    void this.cargar();
  }

  protected cambiarOrden(e: { campo: string; direccion: 'asc' | 'desc' }): void {
    const o = this.ruta.columnas.find((c) => c.campo === e.campo)?.ordenable;
    if (!o) return;
    this.orden.set(o);
    this.direccion.set(e.direccion);
    this.pagina.set(1);
    void this.cargar();
  }

  private async cargar(forzar = false): Promise<void> {
    const tam = Math.min(200, Math.max(1, this.preferenciasGrid.tamanoPagina()));
    const desde = (this.pagina() - 1) * tam;
    const n = this.control.iniciar(huellaConsulta(this.aplicado, desde, tam, this.orden(), this.direccion()), forzar);
    if (n === null) return;
    this.cargando.set(true);
    try {
      const r = await this.api.adminBuscar(this.ruta.catalogo, this.filtrosServidor(this.aplicado), this.orden(), this.direccion() === 'desc', desde, tam);
      if (!this.control.vigente(n)) return;
      this.filas.set(r.filas);
      this.total.set(r.total_filas);
      this.catalogoVacio.set(r.catalogo_vacio === true);
    } catch (e) {
      if (this.control.vigente(n)) this.toast.error(mensajeErrorGeo(e));
    } finally {
      if (this.control.vigente(n)) this.cargando.set(false);
      this.control.terminar(n);
    }
  }

  protected cambiarColumnas(cols: string[]): void {
    this.visibles.set(cols);
    this.preferenciasGrid.guardarColumnasVisibles(this.idGrid, cols);
  }

  protected restablecerColumnas(): void {
    this.cambiarColumnas(this.porDefecto);
  }

  protected async exportar(): Promise<void> {
    if (!this.haBuscado() || this.exportacion.activa()) return;
    const f = this.filtrosServidor(this.aplicado);
    const orden = this.orden();
    const desc = this.direccion() === 'desc';
    const columnas = this.ruta.columnas.map((c) => ({ clave: c.campo, etiqueta: c.etiqueta }));
    const archivo = `geografia-${this.ruta.catalogo}.csv`;
    const n = await this.exportacion.ejecutar({
      nombreArchivo: archivo,
      tamanoLote: 200,
      columnas,
      obtenerLote: async (desde, cantidad) => {
        const r = await this.api.adminBuscar(this.ruta.catalogo, f, orden, desc, desde, cantidad);
        return { filas: r.filas, total: r.total_filas };
      },
      transformar: (fila: FilaAdminGeo) => Object.fromEntries(columnas.map((c) => [c.clave, this.formatear(c.clave, fila[c.clave])])),
    });
    if (n !== null) this.toast.exito(`Se descargó ${archivo} (${n} registro${n === 1 ? '' : 's'}).`);
  }

  // ── Detalle, alta y edición de complementarios ────────────────────────────────────

  /** Procedencia del registro abierto (fuente, clave oficial, vigencia y versión; 91.4.3 C.4). Bajo demanda. */
  protected readonly procedencia = signal<DetalleAdminGeo | null>(null);
  protected readonly cargandoProcedencia = signal(false);

  protected async ver(f: FilaAdminGeo): Promise<void> {
    this.detalle.set(f);
    this.procedencia.set(null);
    this.cargandoProcedencia.set(true);
    try {
      const d = await this.api.adminDetalle(this.ruta.catalogo, f.id);
      if (this.detalle()?.id === f.id) this.procedencia.set(d);
    } catch {
      /* el detalle básico sigue visible; la procedencia es complementaria */
    } finally {
      this.cargandoProcedencia.set(false);
    }
  }

  protected esInegi(d: DetalleAdminGeo | null): boolean {
    return !!d?.version?.fuente?.startsWith('INEGI');
  }

  // ── Tipos de asentamiento predeterminados (D-73) ─────────────────────────────────
  protected readonly confirmarPredeterminados = signal(false);
  protected readonly resultadoPredeterminados = signal<ResultadoPredeterminados | null>(null);
  protected readonly cargandoPredeterminados = signal(false);

  protected async cargarPredeterminados(): Promise<void> {
    this.confirmarPredeterminados.set(false);
    if (this.cargandoPredeterminados()) return;
    this.cargandoPredeterminados.set(true);
    try {
      const r = await this.api.tiposAsentamientoPredeterminados();
      this.resultadoPredeterminados.set(r);
      this.tiposAsentamiento.set([]);
      this.api.invalidarCache();
      if (this.haBuscado()) await this.cargar(true);
    } catch (e) {
      this.toast.error(mensajeErrorGeo(e));
    } finally {
      this.cargandoPredeterminados.set(false);
    }
  }

  protected version(f: FilaAdminGeo): string {
    return f.fecha_modificacion ?? f.fecha_creacion;
  }

  protected async nuevo(): Promise<void> {
    await this.prepararFormulario();
    this.formulario.set({ id: null, version: null, datos: {} });
  }

  protected async editar(f: FilaAdminGeo): Promise<void> {
    await this.prepararFormulario();
    const datos: Record<string, unknown> = {};
    for (const c of this.ruta.formulario) if (!c.soloAlta) datos[c.clave] = f[c.clave] ?? (c.clave === 'tipo_asentamiento_id' ? null : '');
    if (this.ruta.catalogo === 'pais') datos['cp_regex'] = f['cp_regex'] ?? '';
    if (this.ruta.formulario.some((c) => c.tipo === 'ciudad') && f['estado_id']) {
      this.ciudadesForm.set(await this.api.ciudades(Number(f['estado_id'])).catch(() => []));
    }
    this.detalle.set(null);
    this.formulario.set({ id: f.id, version: this.version(f), datos });
  }

  private async prepararFormulario(): Promise<void> {
    if (this.ruta.formulario.some((c) => c.tipo === 'tipo_asentamiento') && !this.tiposAsentamiento().length) {
      this.tiposAsentamiento.set(await this.api.tiposAsentamiento().catch(() => []));
    }
    this.municipiosForm.set([]);
    this.ciudadesForm.set([]);
  }

  protected cambiarCampo(c: CampoFormularioGeo, v: unknown): void {
    const f = this.formulario();
    if (!f) return;
    const datos = { ...f.datos, [c.clave]: c.tipo === 'texto' && c.patron && typeof v === 'string' && c.clave !== 'codigo_postal' ? v.toUpperCase() : v };
    if (c.tipo === 'estado') {
      datos['municipio_id'] = null;
      datos['ciudad_id'] = null;
      this.municipiosForm.set([]);
      this.ciudadesForm.set([]);
      if (v) void this.api.municipios(Number(v)).then((m) => this.municipiosForm.set(m)).catch((e) => this.toast.error(mensajeErrorGeo(e)));
      if (v && this.ruta.formulario.some((x) => x.tipo === 'ciudad')) void this.api.ciudades(Number(v)).then((c) => this.ciudadesForm.set(c)).catch(() => undefined);
    }
    this.formulario.set({ ...f, datos });
  }

  protected visibleEnFormulario(c: CampoFormularioGeo): boolean {
    return !c.soloAlta || this.formulario()?.id === null;
  }

  protected async guardar(): Promise<void> {
    const f = this.formulario();
    if (!f || this.guardando()) return;
    for (const c of this.ruta.formulario.filter((x) => this.visibleEnFormulario(x))) {
      const v = f.datos[c.clave];
      if (c.obligatorio && (v === null || v === undefined || String(v).trim() === '')) {
        this.toast.advertencia(`${c.etiqueta} es obligatorio.`);
        return;
      }
      if (c.patron && v && !c.patron.test(String(v))) {
        this.toast.advertencia(`${c.etiqueta}: formato no válido.`);
        return;
      }
    }
    const datos = Object.fromEntries(
      Object.entries(f.datos)
        .filter(([k]) => k !== 'estado_id' || this.ruta.catalogo !== 'asentamiento')
        .filter(([k]) => k !== 'estado_id' || this.ruta.catalogo !== 'localidad')
        .map(([k, v]) => [k, typeof v === 'string' ? v.trim() || null : v]),
    );
    this.guardando.set(true);
    try {
      const r = await this.api.adminGuardar(this.ruta.catalogo, f.id, datos, f.version);
      if (r.ok === false && r.motivo === 'CONFLICTO_CONCURRENCIA') {
        this.toast.advertencia('Otro administrador modificó el registro. Se recargó la búsqueda.');
        this.formulario.set(null);
        if (this.haBuscado()) void this.cargar(true);
        return;
      }
      this.toast.exito(f.id ? 'Registro complementario actualizado.' : 'Registro complementario creado.');
      this.formulario.set(null);
      this.api.invalidarCache();
      if (this.haBuscado()) void this.cargar(true);
    } catch (e) {
      this.toast.error(mensajeErrorGeo(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected async cambiarSituacion(): Promise<void> {
    const f = this.porCambiarSituacion();
    this.porCambiarSituacion.set(null);
    if (!f) return;
    try {
      const r = await this.api.adminGuardar(this.ruta.catalogo, f.id, { situacion: f.situacion === 'vigente' ? 'retirado' : 'vigente' }, this.version(f));
      if (r.ok === false) this.toast.advertencia('Otro administrador modificó el registro. Se recargó la búsqueda.');
      else this.toast.exito(f.situacion === 'vigente' ? 'Registro inactivado (se conserva para los históricos).' : 'Registro reactivado.');
      this.detalle.set(null);
      this.api.invalidarCache();
      void this.cargar(true);
    } catch (e) {
      this.toast.error(mensajeErrorGeo(e));
    }
  }

  @HostListener('keydown', ['$event'])
  protected atajos(e: KeyboardEvent): void {
    if (e.altKey && !this.formulario() && !this.detalle()) {
      const t = e.key.toLowerCase();
      if (t === 'b') { e.preventDefault(); this.buscar(); }
      if (t === 'l') { e.preventDefault(); this.limpiar(); }
      if (t === 'n' && this.ruta.permiteAlta) { e.preventDefault(); void this.nuevo(); }
    }
  }
}
