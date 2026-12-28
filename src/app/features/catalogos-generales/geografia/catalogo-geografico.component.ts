import { ChangeDetectionStrategy, Component, HostListener, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { AccionFila, ColumnaTabla, DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ProgresoExportacionComponent } from '../../../shared/components/progreso-exportacion/progreso-exportacion.component';
import { PreferenciasColumnasComponent, ColumnaElegible } from '../../../shared/components/preferencias-columnas/preferencias-columnas.component';
import { ToastService } from '../../../shared/services/toast.service';
import { PreferenciasGridService } from '../../../shared/services/preferencias-grid.service';
import { ExportacionLotes } from '../../../shared/utils/exportacion-lotes';
import { ControlConsulta, huellaConsulta } from '../../../shared/utils/control-consulta';
import { GeografiaApiService } from '../../../shared/geografia/geografia-api.service';
import { mensajeErrorGeo } from '../../../shared/geografia/geografia-errores';
import {
  CambioAdminGeo, ConsultaCp, CorreccionesRegistroGeo, CpAsentamientoGeo, DependenciasGeo, DetalleAdminGeo, FilaAdminGeo, FiltrosAdminGeo,
  LocalidadSugerida, OpcionGeo, PaisGeo, ResultadoEdicionGeo, ResultadoPredeterminados, TipoGeo,
} from '../../../shared/geografia/geografia.models';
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
  /** Estabilización 002: registros con corrección administrativa o en conflicto con una versión oficial. */
  correccion: '' | 'corregido' | 'conflicto';
}
const FILTROS_VACIOS: FiltrosEdicion = { texto: '', situacion: 'vigente', origen: '', estado_id: null, municipio_id: null, codigo_postal: '', sin_cp: false, correccion: '' };
/** Estabilización 002: nombres legibles de los campos para correcciones e historial. */
const ETIQUETA_CAMPO: Record<string, string> = {
  nombre: 'Nombre', abreviatura: 'Abreviatura', cp_regex: 'Formato de C.P.', cp_ejemplo: 'Ejemplo de C.P.', orden: 'Orden', ambito: 'Ámbito', zona: 'Zona',
  tipo_asentamiento_id: 'Tipo de asentamiento', localidad_id: 'Localidad', codigo_postal_id: 'Código postal principal', codigo_postal: 'Código postal',
  codigo_postal_adicional: 'Código postal adicional', situacion: 'Situación', observaciones: 'Observaciones', procedencia: 'Procedencia',
  referencia_verificacion: 'Referencia de verificación', justificacion: 'Motivo / evidencia', fuente_detalle: 'Fuente o evidencia',
};
const ETIQUETA_OPERACION: Record<string, string> = {
  alta: 'Alta', editar: 'Edición', corregir_oficial: 'Corrección de dato oficial', inactivar: 'Inactivación', reactivar: 'Reactivación', restaurar: 'Restauración del dato oficial',
  asignar_cp: 'Asignación de C.P.', quitar_cp: 'Retiro de C.P.', conflicto_oficial: 'Conflicto con versión oficial', conflicto_mantener: 'Conflicto: se mantuvo la corrección',
  conflicto_aceptar: 'Conflicto: se aceptó el dato oficial',
};
interface EdicionEnCurso {
  fila: FilaAdminGeo;
  origen: 'oficial' | 'complementario';
  version: string;
  datos: Record<string, unknown>;
  originales: Record<string, unknown>;
  motivo: string;
  municipioId: number | null;
  localidadTexto: string;
}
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

  /** Estabilización 002 (script 181): edición de oficiales y complementarios, inactivación, historial y C.P. manual. */
  protected readonly edicionHabilitada = FUNCIONES_SERVIDOR.geografiaEdicion && this.ruta.edicion.length > 0;
  private readonly columnasRuta = this.edicionHabilitada && this.ruta.catalogo !== 'tipo_vialidad'
    ? [...this.ruta.columnas.slice(0, -2), { campo: 'correccion', etiqueta: 'Ajuste' }, ...this.ruta.columnas.slice(-2)]
    : this.ruta.columnas;
  private readonly idGrid = `seguridad.geografia.${this.ruta.catalogo}`;
  protected readonly columnasElegibles: ColumnaElegible[] = this.columnasRuta.map((c, i) => ({ clave: c.campo, etiqueta: c.etiqueta, fija: i < 2 }));
  private readonly porDefecto = this.columnasElegibles.map((c) => c.clave);
  protected readonly visibles = signal<string[]>(this.preferenciasGrid.leerColumnasVisibles(this.idGrid, this.porDefecto, this.porDefecto));
  protected readonly columnas = computed<ColumnaTabla<FilaAdminGeo>[]>(() => {
    const v = new Set(this.visibles());
    return this.columnasRuta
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
              : c.campo === 'correccion'
                ? (f: FilaAdminGeo) => (f['correccion'] === 'conflicto' ? 'grid-badge-danger' : f['correccion'] === 'corregido' ? 'grid-badge-neutral' : 'grid-badge-sin-ajuste')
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
    if (this.temporizadorLocalidad) clearTimeout(this.temporizadorLocalidad);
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
    if (campo === 'correccion') return v === 'conflicto' ? 'Conflicto' : 'Corregido';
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
      correccion: this.edicionHabilitada && f.correccion ? f.correccion : undefined,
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
    const columnas = this.columnasRuta.map((c) => ({ clave: c.campo, etiqueta: c.etiqueta }));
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
    this.correcciones.set(null);
    this.cargandoProcedencia.set(true);
    try {
      const [d, c] = await Promise.all([
        this.api.adminDetalle(this.ruta.catalogo, f.id),
        this.edicionHabilitada && this.ruta.catalogo !== 'tipo_vialidad' ? this.api.adminCorrecciones(this.ruta.catalogo, f.id).catch(() => null) : Promise.resolve(null),
      ]);
      if (this.detalle()?.id === f.id) {
        this.procedencia.set(d);
        this.correcciones.set(c);
      }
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

  // ── Estabilización 002 · edición administrativa (script 181) ──────────────────────────────────────────────────────

  protected readonly etiquetaCampo = ETIQUETA_CAMPO;
  /** Nombre del registro para títulos («asentamiento», sin el texto de ayuda de la búsqueda). */
  protected readonly nombreRegistro = this.ruta.singular.replace(/ por clave o nombre$/, '');
  protected readonly etiquetaOperacion = ETIQUETA_OPERACION;
  /** Correcciones del registro abierto en Consultar (original, corregido, efectivo y conflicto). */
  protected readonly correcciones = signal<CorreccionesRegistroGeo | null>(null);
  protected readonly motivoCorreccion = signal('');
  protected readonly edicion = signal<EdicionEnCurso | null>(null);
  protected readonly dependencias = signal<DependenciasGeo | null>(null);
  protected readonly localidadesSug = signal<LocalidadSugerida[]>([]);
  protected readonly situacionModal = signal<{ fila: FilaAdminGeo; destino: 'vigente' | 'retirado'; motivo: string } | null>(null);
  protected readonly historial = signal<{ fila: FilaAdminGeo; pagina: number; total: number; filas: CambioAdminGeo[]; cargando: boolean } | null>(null);
  protected readonly tamanoHistorial = 20;
  protected readonly cpModal = signal<{
    fila: FilaAdminGeo; version: string; codigos: CpAsentamientoGeo[]; codigo: string; como: 'principal' | 'adicional'; motivo: string; relacionados: ConsultaCp | null;
  } | null>(null);
  protected readonly ocupado = signal(false);

  /** Acciones aplicables a cada renglón (permisos los valida el servidor; aquí solo se muestran las que proceden). */
  protected readonly accionesFila = (f: FilaAdminGeo): AccionFila[] => {
    const a: AccionFila[] = [{ clave: 'consultar', icono: '🔎', titulo: 'Consultar detalle, procedencia y correcciones' }];
    if (!this.edicionHabilitada) return a;
    if (f.situacion === 'vigente') a.push({ clave: 'editar', icono: '✏️', titulo: f.origen === 'oficial' ? 'Editar (corrección administrativa; conserva el dato oficial)' : 'Editar' });
    if (this.ruta.catalogo === 'asentamiento' && f.situacion === 'vigente') a.push({ clave: 'cp', icono: '📮', titulo: 'Asignar o corregir código postal' });
    if (f.situacion === 'vigente') a.push({ clave: 'inactivar', icono: '🚫', titulo: 'Inactivar (no se ofrece en nuevas capturas; se conserva en los históricos)', peligro: true });
    if (f.situacion === 'retirado') a.push({ clave: 'reactivar', icono: '✅', titulo: 'Reactivar' });
    a.push({ clave: 'historial', icono: '🕘', titulo: 'Historial de modificaciones' });
    return a;
  };

  protected accionFila(e: { clave: string; fila: FilaAdminGeo }): void {
    switch (e.clave) {
      case 'consultar': void this.ver(e.fila); break;
      case 'editar': void this.abrirEdicion(e.fila); break;
      case 'cp': void this.abrirCp(e.fila); break;
      case 'inactivar': void this.abrirSituacion(e.fila, 'retirado'); break;
      case 'reactivar': void this.abrirSituacion(e.fila, 'vigente'); break;
      case 'historial': void this.abrirHistorial(e.fila, 1); break;
    }
  }

  protected campoEditable(c: CampoFormularioGeo, origen: 'oficial' | 'complementario'): boolean {
    return !c.soloComplementario || origen === 'complementario';
  }

  protected async abrirEdicion(f: FilaAdminGeo): Promise<void> {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    try {
      const [d, dep] = await Promise.all([this.api.adminDetalle(this.ruta.catalogo, f.id), this.api.adminDependencias(this.ruta.catalogo, f.id).catch(() => null)]);
      if (this.ruta.edicion.some((c) => c.tipo === 'tipo_asentamiento') && !this.tiposAsentamiento().length) {
        this.tiposAsentamiento.set(await this.api.tiposAsentamiento().catch(() => []));
      }
      const origen = (d.origen ?? f.origen ?? 'oficial') as 'oficial' | 'complementario';
      const datos: Record<string, unknown> = {};
      for (const c of this.ruta.edicion) if (this.campoEditable(c, origen)) datos[c.clave] = d[c.clave] ?? null;
      this.dependencias.set(dep);
      this.localidadesSug.set([]);
      this.detalle.set(null);
      this.edicion.set({
        fila: f, origen, version: String(d['fecha_modificacion'] ?? d['fecha_creacion'] ?? this.version(f)), datos, originales: { ...datos }, motivo: '',
        municipioId: (d['municipio_id'] as number | null) ?? null, localidadTexto: String(f['localidad'] ?? ''),
      });
    } catch (e) {
      this.toast.error(mensajeErrorGeo(e));
    } finally {
      this.ocupado.set(false);
    }
  }

  protected cambiarEdicion(clave: string, v: unknown): void {
    this.edicion.update((e) => (e ? { ...e, datos: { ...e.datos, [clave]: v } } : e));
  }

  protected cambiarMotivo(v: string): void {
    this.edicion.update((e) => (e ? { ...e, motivo: v } : e));
  }

  private temporizadorLocalidad: ReturnType<typeof setTimeout> | null = null;
  protected escribirLocalidad(texto: string): void {
    const e = this.edicion();
    if (!e) return;
    this.edicion.set({ ...e, localidadTexto: texto, datos: { ...e.datos, localidad_id: texto.trim() ? e.datos['localidad_id'] : null } });
    if (this.temporizadorLocalidad) clearTimeout(this.temporizadorLocalidad);
    if (texto.trim().length < 3 || !e.municipioId) { this.localidadesSug.set([]); return; }
    const mun = e.municipioId;
    this.temporizadorLocalidad = setTimeout(() => {
      void this.api.buscarLocalidades(mun, texto.trim()).then((r) => this.localidadesSug.set(r)).catch(() => this.localidadesSug.set([]));
    }, 300);
  }

  protected elegirLocalidad(l: LocalidadSugerida): void {
    this.edicion.update((e) => (e ? { ...e, localidadTexto: l.nombre, datos: { ...e.datos, localidad_id: l.id } } : e));
    this.localidadesSug.set([]);
  }

  /** Solo se envían los campos que cambiaron. */
  protected cambiosEdicion(e: EdicionEnCurso): Record<string, unknown> {
    const norm = (v: unknown) => (typeof v === 'string' ? v.trim() || null : v ?? null);
    return Object.fromEntries(Object.entries(e.datos).filter(([k, v]) => norm(v) !== norm(e.originales[k])).map(([k, v]) => [k, norm(v)]));
  }

  protected async guardarEdicion(): Promise<void> {
    const e = this.edicion();
    if (!e || this.guardando()) return;
    const cambios = this.cambiosEdicion(e);
    if (!Object.keys(cambios).length) { this.toast.info('No hay cambios que guardar.'); return; }
    for (const c of this.ruta.edicion) {
      if (!(c.clave in cambios)) continue;
      const v = cambios[c.clave];
      if (c.obligatorio && (v === null || String(v).trim() === '')) { this.toast.advertencia(`${c.etiqueta} es obligatorio.`); return; }
    }
    if (e.motivo.trim().length < 3) { this.toast.advertencia('Escribe el motivo de la modificación (queda en el historial).'); return; }
    this.guardando.set(true);
    try {
      const r = await this.api.adminEditar(this.ruta.catalogo, e.fila.id, cambios, e.motivo.trim(), e.version);
      if (this.atenderConflicto(r)) { this.edicion.set(null); return; }
      this.toast.exito(e.origen === 'oficial' ? 'Corrección guardada. El dato oficial original se conserva y puede restaurarse.' : 'Registro actualizado.');
      this.edicion.set(null);
      this.api.invalidarCache();
      if (this.haBuscado()) void this.cargar(true);   // misma página, filtros y orden
    } catch (err) {
      this.toast.error(mensajeErrorGeo(err));
    } finally {
      this.guardando.set(false);
    }
  }

  private atenderConflicto(r: ResultadoEdicionGeo): boolean {
    if (r.ok === false && r.motivo === 'CONFLICTO_CONCURRENCIA') {
      this.toast.advertencia('Otro administrador modificó el registro mientras lo editabas. No se sobrescribió nada; se recargó la búsqueda.');
      if (this.haBuscado()) void this.cargar(true);
      return true;
    }
    return false;
  }

  // Inactivar / reactivar con impacto
  protected async abrirSituacion(f: FilaAdminGeo, destino: 'vigente' | 'retirado'): Promise<void> {
    this.dependencias.set(null);
    this.situacionModal.set({ fila: f, destino, motivo: '' });
    try {
      const d = await this.api.adminDependencias(this.ruta.catalogo, f.id);
      if (this.situacionModal()?.fila.id === f.id) this.dependencias.set(d);
    } catch {
      /* el impacto es informativo */
    }
  }

  protected async confirmarSituacion(): Promise<void> {
    const s = this.situacionModal();
    if (!s || this.guardando()) return;
    if (s.motivo.trim().length < 3) { this.toast.advertencia('Escribe el motivo (queda en el historial).'); return; }
    this.guardando.set(true);
    try {
      const r = await this.api.adminSituacion(this.ruta.catalogo, s.fila.id, s.destino, s.motivo.trim(), this.version(s.fila));
      this.situacionModal.set(null);
      if (this.atenderConflicto(r)) return;
      this.toast.exito(s.destino === 'retirado' ? 'Registro inactivado: ya no se ofrece en nuevas capturas; los domicilios existentes lo conservan.' : 'Registro reactivado.');
      this.api.invalidarCache();
      void this.cargar(true);
    } catch (err) {
      this.toast.error(mensajeErrorGeo(err));
    } finally {
      this.guardando.set(false);
    }
  }

  protected resumenDependencias(d: DependenciasGeo | null): string[] {
    if (!d) return [];
    const r: string[] = [];
    const add = (n: number | undefined, texto: string) => { if (n) r.push(`${n.toLocaleString('es-MX')} ${texto}`); };
    add(d.clientes_fiscales, 'cliente(s) con domicilio fiscal que lo usan');
    add(d.domicilios_adicionales, 'domicilio(s) adicional(es) que lo usan');
    add(d.solicitudes, 'solicitud(es) de alta vinculadas');
    add(d.estados_vigentes, 'estado(s) vigentes dependientes');
    add(d.municipios_vigentes, 'municipio(s) vigentes dependientes');
    add(d.localidades_vigentes, 'localidad(es) vigentes dependientes');
    add(d.asentamientos_vigentes, 'asentamiento(s) vigentes relacionados');
    return r;
  }

  // Correcciones: restaurar y resolver conflictos (desde Consultar)
  protected async restaurarCampo(campo: string): Promise<void> {
    const d = this.detalle();
    const c = this.correcciones();
    if (!d || !c || this.guardando()) return;
    if (this.motivoCorreccion().trim().length < 3) { this.toast.advertencia('Escribe el motivo de la restauración.'); return; }
    this.guardando.set(true);
    try {
      const r = await this.api.adminRestaurar(this.ruta.catalogo, d.id, campo, this.motivoCorreccion().trim(), c.version);
      if (this.atenderConflicto(r)) { this.detalle.set(null); return; }
      this.toast.exito('Se restauró el dato oficial.');
      this.motivoCorreccion.set('');
      this.api.invalidarCache();
      this.detalle.set(null);
      void this.cargar(true);
    } catch (err) {
      this.toast.error(mensajeErrorGeo(err));
    } finally {
      this.guardando.set(false);
    }
  }

  protected async resolverConflicto(id: number, accion: 'mantener' | 'aceptar_oficial'): Promise<void> {
    if (this.guardando()) return;
    if (this.motivoCorreccion().trim().length < 3) { this.toast.advertencia('Escribe el motivo de la decisión (queda en el historial).'); return; }
    this.guardando.set(true);
    try {
      await this.api.adminResolverConflicto(id, accion, this.motivoCorreccion().trim());
      this.toast.exito(accion === 'mantener' ? 'Se mantiene la corrección.' : 'Se aplicó el dato oficial nuevo.');
      this.motivoCorreccion.set('');
      this.api.invalidarCache();
      this.detalle.set(null);
      void this.cargar(true);
    } catch (err) {
      this.toast.error(mensajeErrorGeo(err));
    } finally {
      this.guardando.set(false);
    }
  }

  protected valorLegible(campo: string, v: unknown): string {
    if (v === null || v === undefined || v === '') return '(vacío)';
    if (campo === 'situacion') return ETIQUETA_SITUACION[String(v)] ?? String(v);
    if (campo === 'ambito' && (v === 'U' || v === 'R')) return v === 'U' ? 'Urbano' : 'Rural';
    if (campo === 'tipo_asentamiento_id') return this.tiposAsentamiento().find((t) => t.id === Number(v))?.nombre ?? `#${v}`;
    const d = this.detalle();
    if (campo === 'localidad_id' && d && Number(v) === Number(d['localidad_id']) && d['localidad']) return `${d['localidad']} (#${v})`;
    if (campo.endsWith('_id')) return `#${v}`;
    if (typeof v === 'object') return JSON.stringify(v);
    return String(v);
  }

  // Historial (paginado en servidor)
  protected async abrirHistorial(f: FilaAdminGeo, pagina: number): Promise<void> {
    const actual = this.historial();
    this.historial.set({ fila: f, pagina, total: actual?.fila.id === f.id ? actual.total : 0, filas: actual?.fila.id === f.id ? actual.filas : [], cargando: true });
    try {
      const r = await this.api.adminHistorial(this.ruta.catalogo, f.id, (pagina - 1) * this.tamanoHistorial, this.tamanoHistorial);
      if (this.historial()?.fila.id === f.id) this.historial.set({ fila: f, pagina, total: r.total_filas, filas: r.filas, cargando: false });
    } catch (err) {
      this.toast.error(mensajeErrorGeo(err));
      this.historial.update((h) => (h ? { ...h, cargando: false } : h));
    }
  }

  protected paginasHistorial(total: number): number {
    return Math.max(1, Math.ceil(total / this.tamanoHistorial));
  }

  // Código postal manual (asentamientos)
  protected async abrirCp(f: FilaAdminGeo): Promise<void> {
    try {
      const r = await this.api.adminCpAsentamiento(f.id);
      this.cpModal.set({ fila: f, version: r.version, codigos: r.codigos, codigo: '', como: r.codigos.some((c) => c.principal) ? 'adicional' : 'principal', motivo: '', relacionados: null });
    } catch (err) {
      this.toast.error(mensajeErrorGeo(err));
    }
  }

  protected editarCp(campo: 'codigo' | 'como' | 'motivo', v: string): void {
    this.cpModal.update((m) => (m ? { ...m, [campo]: campo === 'codigo' ? v.replace(/\D/g, '').slice(0, 5) : v } : m));
  }

  protected async verRelacionados(codigo: string): Promise<void> {
    const mx = this.paises().find((p) => p.iso2 === 'MX');
    if (!mx || !/^\d{5}$/.test(codigo)) { this.toast.advertencia('Captura un código postal de 5 dígitos.'); return; }
    try {
      const r = await this.api.consultarCp(mx.id, codigo);
      this.cpModal.update((m) => (m ? { ...m, relacionados: r } : m));
    } catch (err) {
      this.toast.error(mensajeErrorGeo(err));
    }
  }

  protected async aplicarCp(como: 'principal' | 'adicional' | 'quitar', codigo?: string): Promise<void> {
    const m = this.cpModal();
    if (!m || this.guardando()) return;
    const cp = codigo ?? m.codigo;
    if (!/^\d{5}$/.test(cp)) { this.toast.advertencia('El código postal debe tener 5 dígitos (se conservan los ceros iniciales).'); return; }
    if (m.motivo.trim().length < 3) { this.toast.advertencia('Escribe el motivo o la evidencia de la asignación.'); return; }
    this.guardando.set(true);
    try {
      const r = await this.api.adminAsignarCp(m.fila.id, cp, como, m.motivo.trim(), m.version);
      if (this.atenderConflicto(r)) { this.cpModal.set(null); return; }
      const lista = await this.api.adminCpAsentamiento(m.fila.id);
      this.cpModal.set({ ...m, version: lista.version, codigos: lista.codigos, codigo: '', relacionados: null });
      this.toast.exito(como === 'quitar' ? `Se retiró el C.P. ${cp}.` : `C.P. ${r.codigo ?? cp} asignado (${r.asentamientos_con_cp ?? 0} asentamiento(s) con ese C.P.).`);
      this.api.invalidarCache();
      if (this.haBuscado()) void this.cargar(true);
    } catch (err) {
      this.toast.error(mensajeErrorGeo(err));
    } finally {
      this.guardando.set(false);
    }
  }

  @HostListener('keydown', ['$event'])
  protected atajos(e: KeyboardEvent): void {
    if (e.altKey && !this.formulario() && !this.detalle() && !this.edicion() && !this.situacionModal() && !this.historial() && !this.cpModal()) {
      const t = e.key.toLowerCase();
      if (t === 'b') { e.preventDefault(); this.buscar(); }
      if (t === 'l') { e.preventDefault(); this.limpiar(); }
      if (t === 'n' && this.ruta.permiteAlta) { e.preventDefault(); void this.nuevo(); }
    }
  }
}
