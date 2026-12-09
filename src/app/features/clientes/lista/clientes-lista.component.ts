import { ChangeDetectionStrategy, Component, HostListener, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ColumnaTabla, DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ProgresoExportacionComponent } from '../../../shared/components/progreso-exportacion/progreso-exportacion.component';
import { ColumnaElegible, PreferenciasColumnasComponent } from '../../../shared/components/preferencias-columnas/preferencias-columnas.component';
import { ToastService } from '../../../shared/services/toast.service';
import { PreferenciasGridService } from '../../../shared/services/preferencias-grid.service';
import { ExportacionLotes } from '../../../shared/utils/exportacion-lotes';
import { ControlConsulta, huellaConsulta } from '../../../shared/utils/control-consulta';
import { ClientesApiService } from '../servicios/clientes-api.service';
import { mensajeErrorClientes } from '../servicios/clientes-errores';
import { contextoClientes } from '../servicios/clientes-sesion';
import { ClienteFormularioComponent } from '../formulario/cliente-formulario.component';
import { CampoValorComponent } from '../campos/campo-valor.component';
import {
  CampoPersonalizado,
  ClienteExportado,
  ClienteListado,
  ConsultaClientes,
  EstadoFiltro,
  FiltrosClientes,
  LoteExportacion,
  OpcionCatalogo,
  ORDENES_BUSQUEDA,
  ORDENES_EXPORTACION,
  OrdenBusqueda,
  OrdenExportacion,
  UsuarioOpcion,
  ValorCampo,
} from '../modelos/clientes.models';

interface FiltrosEdicion {
  texto: string;
  clave: string;
  nombre: string;
  rfc: string;
  telefono: string;
  correo: string;
  estado: EstadoFiltro;
  tipo_cliente_id: number | null;
  clasificacion_id: number | null;
  origen_id: number | null;
  responsable_usuario_id: number | null;
  campos: Record<string, ValorCampo>;
}

const FILTROS_VACIOS: FiltrosEdicion = {
  texto: '', clave: '', nombre: '', rfc: '', telefono: '', correo: '', estado: 'activos',
  tipo_cliente_id: null, clasificacion_id: null, origen_id: null, responsable_usuario_id: null, campos: {},
};

type Fila = ClienteListado & { responsable: string };

/**
 * Mandato 91.4 (Bloque I) — ventana principal de Clientes.
 *
 * SAURIX-CAT-001: inicia vacía («Presiona Buscar…»); escribir, cambiar
 * filtros, «Mostrar inactivos» o Limpiar NO consultan; solo Buscar/Enter.
 * Filtros en edición ≠ filtros aplicados; paginación, orden y exportación
 * usan la última búsqueda; respuestas obsoletas se descartan (y la petición
 * anterior se aborta). Todo en servidor con `clientes.fn_clientes_buscar`
 * (página + conteo real en una llamada).
 *
 * Contexto «ventas» (empresa solo con Ventas): misma pantalla, solo filtros y
 * columnas del núcleo; no hay ficha avanzada ni filtros de catálogos.
 */
@Component({
  selector: 'app-clientes-lista',
  standalone: true,
  imports: [
    FormsModule,
    DataTableComponent,
    ConfirmDialogComponent,
    ProgresoExportacionComponent,
    PreferenciasColumnasComponent,
    ClienteFormularioComponent,
    CampoValorComponent,
  ],
  templateUrl: './clientes-lista.component.html',
  styleUrl: './clientes-lista.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientesListaComponent implements OnInit, OnDestroy {
  private readonly api = inject(ClientesApiService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly ruta = inject(ActivatedRoute);
  protected readonly preferenciasGrid = inject(PreferenciasGridService);
  protected readonly ctx = contextoClientes();
  protected readonly licClientes = this.ctx.licenciaClientes();
  protected readonly titulo = this.licClientes ? 'Clientes' : 'Clientes';

  // Resultados
  protected readonly filas = signal<Fila[]>([]);
  protected readonly total = signal(0);
  protected readonly pagina = signal(1);
  protected readonly cargando = signal(false);
  protected readonly haBuscado = signal(false);
  protected readonly orden = signal<OrdenBusqueda>('nombre');
  protected readonly direccion = signal<'asc' | 'desc'>('asc');
  private readonly control = new ControlConsulta();
  private abortador: AbortController | null = null;
  protected readonly exportacion = new ExportacionLotes();

  // Filtros
  protected readonly f = signal<FiltrosEdicion>(structuredClone(FILTROS_VACIOS));
  protected readonly masFiltros = signal(false);
  private aplicada: ConsultaClientes | null = null;

  // Catálogos de filtros (pequeños, acotados)
  protected readonly tipos = signal<OpcionCatalogo[]>([]);
  protected readonly clasificaciones = signal<OpcionCatalogo[]>([]);
  protected readonly origenes = signal<OpcionCatalogo[]>([]);
  protected readonly usuarios = signal<UsuarioOpcion[]>([]);
  protected readonly camposDef = signal<CampoPersonalizado[]>([]);
  protected readonly camposFiltrables = computed(() => this.camposDef().filter((c) => c.activo && c.filtrable && c.alcance !== 'prospecto'));
  private readonly camposGrid = computed(() => this.camposDef().filter((c) => c.activo && c.visible_grid && c.alcance !== 'prospecto'));

  // Columnas
  private readonly idGrid = this.licClientes ? 'clientes.lista' : 'ventas.clientes.lista';
  protected readonly columnasElegibles = computed<ColumnaElegible[]>(() => [
    { clave: 'clave', etiqueta: 'Clave', fija: true },
    { clave: 'nombre', etiqueta: 'Nombre', fija: true },
    ...(this.licClientes
      ? [
          { clave: 'tipo_cliente', etiqueta: 'Tipo de cliente' },
          { clave: 'clasificacion', etiqueta: 'Clasificación' },
        ]
      : []),
    { clave: 'telefono', etiqueta: 'Teléfono' },
    { clave: 'correo', etiqueta: 'Correo' },
    { clave: 'rfc', etiqueta: 'RFC' },
    ...(this.licClientes
      ? [
          { clave: 'origen', etiqueta: 'Origen' },
          { clave: 'responsable', etiqueta: 'Responsable' },
          ...this.camposGrid().map((c) => ({ clave: `campo:${c.clave}`, etiqueta: c.nombre })),
        ]
      : []),
    { clave: 'activo', etiqueta: 'Activo', fija: true },
  ]);
  private readonly porDefecto = this.licClientes
    ? ['clave', 'nombre', 'tipo_cliente', 'clasificacion', 'activo']
    : ['clave', 'nombre', 'telefono', 'rfc', 'activo'];
  protected readonly visibles = signal<string[]>(this.porDefecto);

  protected readonly columnas = computed<ColumnaTabla<Fila>[]>(() => {
    const v = new Set(this.visibles());
    const ordenables = new Set<string>(ORDENES_BUSQUEDA);
    const base: ColumnaTabla<Fila>[] = [
      { campo: 'clave', etiqueta: 'Clave', anchoMinimo: 100 },
      {
        campo: 'nombre',
        etiqueta: 'Nombre',
        // El genérico se identifica en texto (🔒) — sin badge para el resto.
        formatear: (r) => (r.es_generico ? `🔒 ${r.nombre} (genérico, protegido)` : r.nombre),
      },
      { campo: 'tipo_cliente', etiqueta: 'Tipo de cliente', formatear: (r) => r.tipo_cliente ?? '—' },
      { campo: 'clasificacion', etiqueta: 'Clasificación', formatear: (r) => r.clasificacion ?? '—' },
      { campo: 'telefono', etiqueta: 'Teléfono', formatear: (r) => r.telefono ?? '—' },
      { campo: 'correo', etiqueta: 'Correo', formatear: (r) => r.correo ?? '—' },
      { campo: 'rfc', etiqueta: 'RFC', formatear: (r) => r.rfc ?? '—' },
      { campo: 'origen', etiqueta: 'Origen', formatear: (r) => r.origen ?? '—' },
      { campo: 'responsable', etiqueta: 'Responsable', formatear: (r) => r.responsable || '—' },
      ...this.camposGrid().map<ColumnaTabla<Fila>>((c) => ({
        campo: 'campos_grid',
        claveColumna: `campo:${c.clave}`,
        etiqueta: c.nombre,
        ordenable: false,
        formatear: (r) => this.textoCampo(c, r.campos_grid?.[c.clave] ?? null),
      })),
      {
        campo: 'activo',
        etiqueta: 'Activo',
        formatear: (r) => (r.activo ? 'Sí' : 'No'),
        claseValor: (r) => (r.activo ? 'grid-badge-success' : 'grid-badge-muted'),
      },
    ];
    return base
      .filter((c) => v.has(c.claveColumna ?? c.campo) || ['clave', 'nombre', 'activo'].includes(c.campo))
      .map((c) => ({ ...c, ordenable: c.ordenable ?? ordenables.has(c.campo) }));
  });

  // Acciones
  protected readonly formulario = signal<{ id: number | null } | null>(null);
  protected readonly porInactivar = signal<Fila | null>(null);
  protected readonly motivoInactivacion = signal('');
  protected readonly porReactivar = signal<Fila | null>(null);
  protected readonly procesando = signal(false);
  protected readonly etiquetaEstado = (r: Fila) => (r.es_generico ? '🔒' : r.activo ? '🚫' : '✅');

  async ngOnInit(): Promise<void> {
    document.documentElement.setAttribute('data-wide', 'grid');
    if (this.licClientes) {
      // Catálogos pequeños para los filtros (no son clientes; acotados en el servicio).
      try {
        const [t, c, o, u, campos] = await Promise.all([
          this.api.opcionesCatalogo('tipo_cliente'),
          this.api.opcionesCatalogo('clasificacion'),
          this.api.opcionesCatalogo('origen'),
          this.api.usuariosVigentes(),
          this.api.listarCampos(false),
        ]);
        this.tipos.set(t);
        this.clasificaciones.set(c);
        this.origenes.set(o);
        this.usuarios.set(u);
        this.camposDef.set(campos);
      } catch (e) {
        this.toast.error(mensajeErrorClientes(e));
      }
    }
    const todas = this.columnasElegibles().map((c) => c.clave);
    this.visibles.set(this.preferenciasGrid.leerColumnasVisibles(this.idGrid, todas, this.porDefecto));
    // ?nuevo=1 desde otra pantalla abre el alta sin consultar.
    if (this.ruta.snapshot.queryParamMap.get('nuevo') === '1') this.formulario.set({ id: null });
  }

  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
    this.control.invalidar();
    this.abortador?.abort();
  }

  // ── Filtros ─────────────────────────────────────────────────────────────

  protected cambiar<K extends keyof FiltrosEdicion>(campo: K, valor: FiltrosEdicion[K]): void {
    this.f.update((x) => ({ ...x, [campo]: valor }));
  }

  protected cambiarCampoFiltro(clave: string, valor: ValorCampo): void {
    this.f.update((x) => {
      const campos = { ...x.campos };
      if (valor === null || valor === '') delete campos[clave];
      else campos[clave] = valor;
      return { ...x, campos };
    });
  }

  /** Solo los filtros con valor (SAURIX-CAT-001: la consulta recibe únicamente filtros aplicados). */
  private construirConsulta(): ConsultaClientes {
    const x = this.f();
    const filtros: FiltrosClientes = { estado: x.estado };
    for (const k of ['clave', 'nombre', 'rfc', 'telefono', 'correo'] as const) {
      const v = x[k].trim();
      if (v) filtros[k] = v;
    }
    if (this.licClientes) {
      for (const k of ['tipo_cliente_id', 'clasificacion_id', 'origen_id', 'responsable_usuario_id'] as const) {
        if (x[k] !== null) filtros[k] = x[k]!;
      }
      const campos: Record<string, ValorCampo> = {};
      for (const [k, v] of Object.entries(x.campos)) {
        const def = this.camposDef().find((c) => c.clave === k);
        if (!def || v === null || v === '') continue;
        // Selección múltiple: se busca por contención ({"k":["valor"]}).
        campos[k] = def.tipo === 'lista_multiple' && !Array.isArray(v) ? [String(v)] : v;
      }
      if (Object.keys(campos).length) filtros.campos = campos;
    }
    return { texto: x.texto.trim() || null, filtros, orden: this.orden(), desc: this.direccion() === 'desc' };
  }

  protected buscar(): void {
    this.haBuscado.set(true);
    this.aplicada = this.construirConsulta();
    this.pagina.set(1);
    void this.cargar();
  }

  protected limpiar(): void {
    this.f.set(structuredClone(FILTROS_VACIOS));
  }

  protected cambiarPagina(p: number): void {
    this.pagina.set(p);
    void this.cargar();
  }

  protected cambiarOrden(e: { campo: string; direccion: 'asc' | 'desc' }): void {
    if (!(ORDENES_BUSQUEDA as readonly string[]).includes(e.campo)) return;
    this.orden.set(e.campo as OrdenBusqueda);
    this.direccion.set(e.direccion);
    if (!this.aplicada) return;
    this.aplicada = { ...this.aplicada, orden: this.orden(), desc: e.direccion === 'desc' };
    this.pagina.set(1);
    void this.cargar();
  }

  private async cargar(forzar = false): Promise<void> {
    if (!this.aplicada) return;
    const tam = Math.min(100, Math.max(1, this.preferenciasGrid.tamanoPagina()));
    const desde = (this.pagina() - 1) * tam;
    const n = this.control.iniciar(huellaConsulta(this.aplicada, desde, tam), forzar);
    if (n === null) return;
    this.abortador?.abort();
    const abortador = new AbortController();
    this.abortador = abortador;
    this.cargando.set(true);
    try {
      const r = await this.api.buscar(this.aplicada, desde, tam, abortador.signal);
      if (!this.control.vigente(n)) return;
      const nombres = new Map(this.usuarios().map((u) => [u.id, u.nombre]));
      this.filas.set(r.filas.map((x) => ({ ...x, responsable: x.responsable_usuario_id ? nombres.get(x.responsable_usuario_id) ?? `#${x.responsable_usuario_id}` : '' })));
      this.total.set(r.total);
      // Si la página quedó vacía tras inactivar el último registro, retrocede una.
      if (!r.filas.length && this.pagina() > 1 && r.total > 0) {
        this.pagina.update((p) => p - 1);
        this.control.terminar(n);
        return this.cargar(true);
      }
    } catch (e) {
      if (this.control.vigente(n) && !abortador.signal.aborted) this.toast.error(mensajeErrorClientes(e));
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

  private textoCampo(c: CampoPersonalizado, v: ValorCampo): string {
    if (v === null || v === undefined || v === '') return '—';
    if (c.tipo === 'booleano') return v ? 'Sí' : 'No';
    const etiqueta = (x: string) => c.opciones.find((o) => o.valor === x)?.etiqueta ?? x;
    if (Array.isArray(v)) return v.map(etiqueta).join(', ');
    return c.tipo === 'lista' ? etiqueta(String(v)) : String(v);
  }

  // ── Acciones ────────────────────────────────────────────────────────────

  protected verFicha(r: Fila): void {
    void this.router.navigate([r.id], { relativeTo: this.ruta });
  }

  protected editar(r: Fila): void {
    if (!r.activo) {
      this.toast.advertencia('El cliente está inactivo: reactívalo para editarlo.');
      return;
    }
    this.formulario.set({ id: r.id });
  }

  protected alGuardar(e: { id: number; nuevo: boolean }): void {
    this.formulario.set(null);
    // SAURIX-CAT-001 #13/#14: refresca solo si ya existe una búsqueda aplicada.
    if (this.haBuscado()) void this.cargar(true);
    if (e.nuevo && !this.haBuscado()) this.toast.info('Para verlo en el listado, presiona Buscar.');
  }

  protected abrirClienteDesdeFormulario(id: number): void {
    this.formulario.set(null);
    void this.router.navigate([id], { relativeTo: this.ruta });
  }

  protected alternarEstado(r: Fila): void {
    if (r.es_generico) {
      this.toast.info('«Público en General» está protegido: no se puede inactivar.');
      return;
    }
    if (!this.ctx.esAdmin) {
      this.toast.advertencia('Solo un administrador puede inactivar o reactivar clientes.');
      return;
    }
    if (r.activo) {
      this.motivoInactivacion.set('');
      this.porInactivar.set(r);
    } else this.porReactivar.set(r);
  }

  protected async inactivar(): Promise<void> {
    const r = this.porInactivar();
    const motivo = this.motivoInactivacion().trim();
    if (!r || this.procesando()) return;
    if (motivo.length < 5) {
      this.toast.advertencia('Escribe un motivo de al menos 5 caracteres.');
      return;
    }
    this.procesando.set(true);
    try {
      await this.api.inactivar(r.id, motivo);
      this.toast.exito(`${r.clave} inactivado. Su historial (ventas, cotizaciones, saldos, puntos) se conserva.`);
      this.porInactivar.set(null);
      void this.cargar(true);
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.procesando.set(false);
    }
  }

  protected async reactivar(): Promise<void> {
    const r = this.porReactivar();
    this.porReactivar.set(null);
    if (!r) return;
    try {
      await this.api.reactivar(r.id);
      this.toast.exito(`${r.clave} reactivado.`);
      void this.cargar(true);
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    }
  }

  // ── Exportación (D-05: administrador; keyset; filtros aplicados) ────────

  /** El servidor exporta por keyset solo en clave, nombre o fecha de alta;
   *  cualquier otro orden del grid se exporta por nombre (se avisa). */
  protected readonly ordenExportacion = computed<OrdenExportacion>(() =>
    (ORDENES_EXPORTACION as readonly string[]).includes(this.orden()) ? (this.orden() as OrdenExportacion) : 'nombre',
  );

  protected async exportar(): Promise<void> {
    if (!this.aplicada || this.exportacion.activa() || !this.ctx.esAdmin) return;
    const consulta = { ...this.aplicada };
    const orden = this.ordenExportacion();
    if (orden !== consulta.orden) this.toast.info('La exportación se ordena por nombre (el servidor no exporta por la columna elegida).');
    const tipos = new Map(this.tipos().map((t) => [t.id, t.nombre]));
    const clas = new Map(this.clasificaciones().map((t) => [t.id, t.nombre]));
    const ori = new Map(this.origenes().map((t) => [t.id, t.nombre]));
    const usu = new Map(this.usuarios().map((t) => [t.id, t.nombre]));
    const campos = this.camposDef();
    const n = await this.exportacion.ejecutarPorCursor<ClienteExportado, Record<string, unknown>, LoteExportacion['cursor']>({
      nombreArchivo: 'clientes.csv',
      totalEstimado: this.total(),
      protegerFormulas: true,
      columnas: [
        { clave: 'clave', etiqueta: 'Clave' },
        { clave: 'nombre', etiqueta: 'Nombre' },
        { clave: 'telefono', etiqueta: 'Teléfono' },
        { clave: 'correo', etiqueta: 'Correo' },
        { clave: 'tipo_persona', etiqueta: 'Tipo de persona' },
        { clave: 'rfc', etiqueta: 'RFC' },
        { clave: 'razon_social', etiqueta: 'Razón social' },
        { clave: 'regimen_fiscal_clave', etiqueta: 'Régimen fiscal' },
        { clave: 'uso_cfdi_clave', etiqueta: 'Uso CFDI' },
        { clave: 'codigo_postal', etiqueta: 'Código postal fiscal' },
        { clave: 'correo_facturacion', etiqueta: 'Correo de facturación' },
        { clave: 'es_extranjero', etiqueta: 'Extranjero' },
        { clave: 'id_fiscal_extranjero', etiqueta: 'Identificación fiscal extranjera' },
        ...(this.licClientes
          ? [
              { clave: 'tipo_cliente', etiqueta: 'Tipo de cliente' },
              { clave: 'clasificacion', etiqueta: 'Clasificación' },
              { clave: 'origen', etiqueta: 'Origen' },
              { clave: 'responsable', etiqueta: 'Responsable' },
              ...campos.map((c) => ({ clave: `campo:${c.clave}`, etiqueta: c.nombre })),
            ]
          : []),
        { clave: 'activo', etiqueta: 'Activo' },
        { clave: 'fecha_creacion', etiqueta: 'Fecha de alta' },
      ],
      obtenerLote: (cursor) => this.api.exportarLote(consulta.texto, consulta.filtros, orden, consulta.desc, cursor, 500),
      transformar: (r) => {
        const fila: Record<string, unknown> = {
          ...r,
          es_extranjero: r.es_extranjero ? 'Sí' : 'No',
          activo: r.activo ? 'Sí' : 'No',
          tipo_cliente: r.tipo_cliente_id ? tipos.get(r.tipo_cliente_id) ?? r.tipo_cliente_id : '',
          clasificacion: r.clasificacion_id ? clas.get(r.clasificacion_id) ?? r.clasificacion_id : '',
          origen: r.origen_id ? ori.get(r.origen_id) ?? r.origen_id : '',
          responsable: r.responsable_usuario_id ? usu.get(r.responsable_usuario_id) ?? r.responsable_usuario_id : '',
        };
        for (const c of campos) fila[`campo:${c.clave}`] = this.textoCampo(c, r.campos?.[c.clave] ?? null).replace(/^—$/, '');
        return fila;
      },
    });
    if (n !== null) this.toast.exito(`Se descargó clientes.csv (${n} registro${n === 1 ? '' : 's'}).`);
  }

  @HostListener('keydown', ['$event'])
  protected atajos(e: KeyboardEvent): void {
    if (!e.altKey || this.formulario()) return;
    const t = e.key.toLowerCase();
    if (t === 'n') { e.preventDefault(); this.formulario.set({ id: null }); }
    if (t === 'b') { e.preventDefault(); this.buscar(); }
    if (t === 'l') { e.preventDefault(); this.limpiar(); }
  }
}
