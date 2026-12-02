import { ChangeDetectionStrategy, Component, HostListener, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { Observable, firstValueFrom, from } from 'rxjs';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { SupabaseService } from '../../../core/services/supabase.service';
import { DataClientService, FiltroBusqueda, FILTRO_BUSQUEDA } from '../../../core/services/data-client.service';
import { ColumnaTabla, DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ToastService } from '../../../shared/services/toast.service';
import { PreferenciasGridService } from '../../../shared/services/preferencias-grid.service';
import { ExportacionLotes } from '../../../shared/utils/exportacion-lotes';
import { ProgresoExportacionComponent } from '../../../shared/components/progreso-exportacion/progreso-exportacion.component';
import { ClienteFormModalComponent } from './cliente-form-modal.component';
import { Cliente } from './cliente.model';

const ENTIDAD = 'Cliente';
/** Columnas sobre las que busca la caja de texto (server-side, OR + ilike
 *  vía FILTRO_BUSQUEDA): nombre/razón social y RFC — lo que pide el
 *  estándar — más correo y teléfono, que la pantalla ya buscaba antes de
 *  esta homologación y se conservan para no quitarle nada al usuario. */
const COLUMNAS_BUSQUEDA: (keyof Cliente & string)[] = ['nombre', 'rfc', 'correo', 'telefono'];
/** Mismo tamaño de lote que el resto de exportaciones homologadas
 *  (tipo-sistema-list, usuarios-list) — exportar trae TODO lo que cumple el
 *  filtro aplicado en lotes, nunca solo la página visible ni una sola
 *  petición gigante. */
const TAMANO_LOTE_EXPORTAR = 1000;
/** Clave de PreferenciasGridService para los anchos de columna de ESTA
 *  pantalla (mismo mecanismo que la Lista de tickets). */
const ID_GRID = 'ventas-clientes';

/** Mandato 90.4: el grid pide SOLO estas columnas (antes `select('*')`
 *  traía las 25 columnas del cliente: domicilio fiscal completo, régimen,
 *  puntos, auditoría…). `esGenerico` es necesaria para la columna Tipo y
 *  para proteger "Público en General" al eliminar. */
const COLUMNAS_GRID = ['id', 'nombre', 'rfc', 'correo', 'telefono', 'esGenerico', 'activo'] as const;
/** Fila del grid — un subconjunto de Cliente. El tipo impide pasar una
 *  fila parcial al formulario: para editar se pide el registro completo
 *  por id (ver editar()). */
type ClienteFila = Pick<Cliente, (typeof COLUMNAS_GRID)[number]>;

/** Catálogo de clientes de Ventas. El formulario vive aparte
 *  (ClienteFormModalComponent) porque Cobro también lo usa — por eso esta
 *  homologación NO lo toca: validación de RFC, campos fiscales, protección
 *  del cliente genérico dentro del formulario y alta rápida desde Cobro
 *  quedan exactamente igual.
 *
 * Mandato 90.3 / Adicional 3 — homologación a SAURIX-CAT-001 v1.1 (misma
 * mecánica que Categorías de producto + búsqueda manual de los catálogos
 * v1.1 de Inventario/WikiDocs):
 * - Búsqueda manual: el grid arranca vacío con la invitación a buscar
 *   (`haBuscado`); antes, ngOnInit() cargaba la página 1 de inmediato. Solo
 *   "Buscar"/Enter consulta. Escribir, marcar "Mostrar inactivos" o
 *   "Limpiar filtros" nunca consultan.
 * - Filtros en edición (`busquedaEnEdicion`/`mostrarInactivosEnEdicion`)
 *   separados de los aplicados (`busquedaAplicada`/`mostrarInactivosAplicado`):
 *   paginación, orden, exportación y el refresco tras alta/edición/baja
 *   usan SIEMPRE los aplicados.
 * - Se elimina la paginación superior propia (Anterior/Siguiente encima de
 *   la tabla) y se usa la paginación estándar de <app-data-table> en modo
 *   servidor (pie debajo del grid), con orden server-side por columna.
 * - Guardia de secuencia contra respuestas tardías (dos búsquedas seguidas
 *   nunca pintan la vieja encima de la nueva).
 * - Exportación CSV con los filtros/orden aplicados y anchos de columna
 *   redimensionables persistidos (PreferenciasGridService).
 *
 * Mandato 90.4:
 * - Al entrar ya NO se ejecuta ninguna consulta ni escritura: se retiró la
 *   llamada a obtenerOCrearGenerico() de ngOnInit(). "Público en General"
 *   lo siguen sembrando Cobro (al abrir la pantalla) y Cotizaciones (al
 *   abrir una nueva), que son quienes lo necesitan para vender.
 * - El grid pide solo las columnas que muestra (COLUMNAS_GRID); editar pide
 *   el registro completo por id justo antes de abrir el formulario.
 * - Solicitudes duplicadas: una consulta idéntica a la que ya está en vuelo
 *   no se repite; editar/eliminar/exportar tienen su propia bandera de
 *   "en curso"; el formulario solo se monta mientras está abierto (sus
 *   catálogos de listas de precio y regímenes ya no se piden al entrar). */
@Component({
  selector: 'app-clientes',
  standalone: true,
  imports: [DataTableComponent, ConfirmDialogComponent, ClienteFormModalComponent, ProgresoExportacionComponent],
  templateUrl: './clientes.component.html',
  styleUrl: './clientes.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientesComponent implements OnInit, OnDestroy {
  private readonly data = inject(DataClientService);
  private readonly sb = inject(SupabaseService).cliente;
  protected readonly toast = inject(ToastService);
  protected readonly preferenciasGrid = inject(PreferenciasGridService);

  // ── Listado paginado en servidor ─────────────────────────────────────────
  /** Solo la página actual, ya filtrada/ordenada/recortada por el servidor. */
  protected readonly clientesPagina = signal<ClienteFila[]>([]);
  /** Total real (count del servidor) que cumple el filtro aplicado. */
  protected readonly totalFiltrado = signal(0);
  protected readonly paginaActual = signal(1);
  protected readonly cargando = signal(false);
  /** false hasta la primera búsqueda — nunca se consulta el grid al entrar. */
  protected readonly haBuscado = signal(false);
  protected readonly exportacion = new ExportacionLotes();
  /** Bandera de "abriendo edición" (pidiendo el registro completo) y de
   *  "eliminando" — evitan una segunda petición por doble clic. */
  private abriendoEdicion = false;
  protected readonly eliminando = signal(false);

  protected readonly columnaOrden = signal<keyof ClienteFila & string>('nombre');
  protected readonly direccionOrden = signal<'asc' | 'desc'>('asc');

  /** Filtros EN EDICIÓN — lo que el usuario escribe/marca; nunca consultan. */
  protected readonly busquedaEnEdicion = signal('');
  protected readonly mostrarInactivosEnEdicion = signal(false);
  /** Filtros APLICADOS — lo que de verdad se consultó con "Buscar". */
  private busquedaAplicada = '';
  private mostrarInactivosAplicado = false;

  /** Guardia de secuencia anti-respuestas-tardías. */
  private secuencia = 0;
  /** Huella de la consulta en vuelo (filtro + página + tamaño + orden):
   *  si se pide exactamente la misma mientras sigue en curso (doble clic en
   *  Buscar, Enter repetido), no se envía otra. */
  private consultaEnCurso: string | null = null;

  /** Anchos de columna personalizados (redimensionado manual). */
  protected readonly anchosColumnas = signal<Record<string, number>>(this.preferenciasGrid.leerAnchosColumnas(ID_GRID));

  protected readonly modalAbierto = signal(false);
  protected readonly clienteEnEdicion = signal<Cliente | null>(null);
  protected readonly clienteAEliminar = signal<ClienteFila | null>(null);

  protected readonly columnas: ColumnaTabla<ClienteFila>[] = [
    { campo: 'nombre', etiqueta: 'Nombre / Razón social', anchoMinimo: 160 },
    { campo: 'rfc', etiqueta: 'RFC', anchoMinimo: 110 },
    { campo: 'correo', etiqueta: 'Correo', formatear: (fila) => fila.correo ?? '—', anchoMinimo: 120 },
    { campo: 'telefono', etiqueta: 'Teléfono', formatear: (fila) => fila.telefono ?? '—', anchoMinimo: 100 },
    {
      campo: 'esGenerico',
      etiqueta: 'Tipo',
      formatear: (fila) => (fila.esGenerico ? 'Genérico' : 'Cliente'),
      claseValor: (fila) => (fila.esGenerico ? 'grid-badge-warning' : 'grid-badge-muted'),
      anchoMinimo: 90,
    },
    {
      campo: 'activo',
      etiqueta: 'Activo',
      formatear: (fila) => (fila.activo !== false ? 'Sí' : 'No'),
      claseValor: (fila) => (fila.activo !== false ? 'grid-badge-success' : 'grid-badge-muted'),
      anchoMinimo: 80,
    },
  ];

  ngOnInit(): void {
    document.documentElement.setAttribute('data-wide', 'grid');
    // Ninguna consulta ni escritura al entrar (Mandato 90.4): ni el grid
    // (arranca vacío hasta "Buscar") ni la siembra de "Público en General"
    // (la hacen Cobro y Cotizaciones, ver encabezado).
  }

  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
  }

  // ── Búsqueda, orden y paginación ─────────────────────────────────────────

  /** Filtro construido SOLO con los valores aplicados. `activo` solo se
   *  manda cuando NO se quieren inactivos (omitirlo trae ambos). */
  private filtroActual(): Record<string, unknown> {
    const filtro: Record<string, unknown> = {};
    const texto = this.busquedaAplicada.trim();
    if (texto) {
      filtro[FILTRO_BUSQUEDA] = { columnas: COLUMNAS_BUSQUEDA, texto } satisfies FiltroBusqueda;
    }
    if (!this.mostrarInactivosAplicado) filtro['activo'] = true;
    return filtro;
  }

  private ordenActual(): { columna: keyof ClienteFila & string; direccion: 'asc' | 'desc' } {
    return { columna: this.columnaOrden(), direccion: this.direccionOrden() };
  }

  /** Trae SOLO la página actual que cumple el filtro aplicado (con count
   *  real) — nunca la tabla completa. */
  /** `forzar`: para el refresco tras alta/edición/baja — ahí los datos
   *  cambiaron, así que nunca se descarta aunque coincida con la consulta
   *  en vuelo (la guardia de secuencia se queda con la respuesta nueva). */
  private cargar(forzar = false): void {
    const tamanio = Math.max(1, this.preferenciasGrid.tamanoPagina());
    const desde = (this.paginaActual() - 1) * tamanio;
    const filtro = this.filtroActual();
    const orden = this.ordenActual();
    const huella = JSON.stringify([filtro, desde, tamanio, orden]);
    if (!forzar && this.cargando() && huella === this.consultaEnCurso) return;

    this.consultaEnCurso = huella;
    this.cargando.set(true);
    const miSecuencia = ++this.secuencia;

    this.consultarPagina(filtro, desde, tamanio, orden)
      .subscribe({
      next: ({ filas, total }) => {
        if (miSecuencia !== this.secuencia) return;
        // Si la página quedó vacía (p.ej. se eliminó el último cliente de la
        // última página), retrocede a la última página real en vez de dejar
        // la tabla en blanco — comportamiento previo, se conserva.
        // (Con la RPC el total viaja en cada fila: una página vacía trae
        // total 0, así que se vuelve a la página 1.)
        if (filas.length === 0 && this.paginaActual() > 1 && (total > 0 || FUNCIONES_SERVIDOR.clientesBuscar)) {
          this.paginaActual.set(total > 0 ? Math.max(1, Math.ceil(total / tamanio)) : 1);
          this.cargar(true);
          return;
        }
        this.clientesPagina.set(filas);
        this.totalFiltrado.set(total);
        this.consultaEnCurso = null;
        this.cargando.set(false);
      },
      error: () => {
        if (miSecuencia !== this.secuencia) return;
        this.consultaEnCurso = null;
        this.cargando.set(false);
      },
    });
  }

  /** Una página de clientes con el filtro/orden APLICADOS.
   *  - Ruta compatible (hoy): listarPagina con solo COLUMNAS_GRID y count.
   *  - Ruta RPC (FUNCIONES_SERVIDOR.clientesBuscar, SQL A.3 pendiente de
   *    autorización): ventas.fn_clientes_buscar — mismos 4 campos de
   *    búsqueda, mismo orden permitido, mismas columnas. */
  private consultarPagina(
    filtro: Record<string, unknown>,
    desde: number,
    cantidad: number,
    orden: { columna: keyof ClienteFila & string; direccion: 'asc' | 'desc' },
  ): Observable<{ filas: ClienteFila[]; total: number }> {
    if (!FUNCIONES_SERVIDOR.clientesBuscar) {
      return this.data.listarPagina<ClienteFila>(ENTIDAD, filtro, desde, cantidad, orden, { columnas: [...COLUMNAS_GRID] });
    }
    const texto = (filtro[FILTRO_BUSQUEDA] as FiltroBusqueda | undefined)?.texto ?? null;
    return from(
      (async () => {
        const { data, error } = await this.sb.schema('ventas').rpc('fn_clientes_buscar', {
          p_busqueda: texto,
          p_mostrar_inactivos: filtro['activo'] !== true,
          p_orden: orden.columna,
          p_direccion: orden.direccion,
          p_desde: desde,
          p_cantidad: cantidad,
        });
        if (error) {
          this.toast.error('No se pudo consultar los clientes.');
          throw error;
        }
        const filas = (data ?? []) as Array<Record<string, unknown>>;
        return {
          total: filas.length ? Number(filas[0]['total_filas']) : 0,
          filas: filas.map((f) => ({
            id: Number(f['id']),
            nombre: String(f['nombre'] ?? ''),
            rfc: String(f['rfc'] ?? ''),
            correo: (f['correo'] as string | null) ?? null,
            telefono: (f['telefono'] as string | null) ?? null,
            esGenerico: f['es_generico'] === true,
            activo: f['activo'] !== false,
          }) as ClienteFila),
        };
      })(),
    );
  }

  private reiniciarYCargar(): void {
    this.paginaActual.set(1);
    this.cargar();
  }

  /** Único disparador de una búsqueda nueva ("🔍 Buscar" o Enter): congela
   *  los filtros en edición como aplicados y vuelve a la página 1. */
  protected buscar(): void {
    this.haBuscado.set(true);
    this.busquedaAplicada = this.busquedaEnEdicion();
    this.mostrarInactivosAplicado = this.mostrarInactivosEnEdicion();
    this.reiniciarYCargar();
  }

  /** Solo restablece los campos "en edición" — no dispara ninguna consulta. */
  protected limpiarFiltros(): void {
    this.busquedaEnEdicion.set('');
    this.mostrarInactivosEnEdicion.set(false);
  }

  protected onPaginaCambio(pagina: number): void {
    this.paginaActual.set(pagina);
    this.cargar();
  }

  protected onOrdenCambio(evento: { campo: keyof ClienteFila & string; direccion: 'asc' | 'desc' }): void {
    this.columnaOrden.set(evento.campo);
    this.direccionOrden.set(evento.direccion);
    this.reiniciarYCargar();
  }

  protected onAnchoColumnaCambio(evento: { clave: string; ancho: number }): void {
    this.preferenciasGrid.guardarAnchoColumna(ID_GRID, evento.clave, evento.ancho);
    this.anchosColumnas.update((actuales) => ({ ...actuales, [evento.clave]: evento.ancho }));
  }

  // ── Exportar CSV ─────────────────────────────────────────────────────────

  /** Exporta TODO lo que cumple el filtro y orden APLICADOS (no solo la
   *  página visible), en lotes. Deshabilitado hasta la primera búsqueda y
   *  mientras otra exportación esté en curso (evita solicitudes duplicadas). */
  async exportarCsvArchivo(): Promise<void> {
    if (!this.haBuscado() || this.exportacion.activa()) return;
    // Mandato 90.5 (§17): filtros/orden APLICADOS congelados al iniciar, en
    // lotes de TAMANO_LOTE_EXPORTAR, con progreso y cancelación
    // (ExportacionLotes + <app-progreso-exportacion>).
    const filtro = this.filtroActual();
    const orden = this.ordenActual();
    const exportadas = await this.exportacion.ejecutar({
      nombreArchivo: 'clientes.csv',
      tamanoLote: TAMANO_LOTE_EXPORTAR,
      columnas: [
        { clave: 'nombre', etiqueta: 'Nombre / Razón social' },
        { clave: 'rfc', etiqueta: 'RFC' },
        { clave: 'correo', etiqueta: 'Correo' },
        { clave: 'telefono', etiqueta: 'Teléfono' },
        { clave: 'tipo', etiqueta: 'Tipo' },
        { clave: 'activo', etiqueta: 'Activo' },
      ],
      obtenerLote: (desde, cantidad) => firstValueFrom(this.consultarPagina(filtro, desde, cantidad, orden)),
      transformar: (f: ClienteFila) => ({
        nombre: f.nombre,
        rfc: f.rfc ?? '',
        correo: f.correo ?? '',
        telefono: f.telefono ?? '',
        tipo: f.esGenerico ? 'Genérico' : 'Cliente',
        activo: f.activo !== false ? 'Sí' : 'No',
      }),
    });
    if (exportadas !== null) {
      this.toast.exito(`Se descargó clientes.csv (${exportadas} registro${exportadas === 1 ? '' : 's'}).`);
    }
  }

  // ── Alta / edición / baja (sin cambios de comportamiento) ───────────────

  nuevo(): void {
    this.clienteEnEdicion.set(null);
    this.modalAbierto.set(true);
  }

  /** El grid solo trae 7 columnas; el formulario necesita el cliente
   *  completo (datos fiscales, domicilio, lista de precio) — se pide por id
   *  justo antes de abrirlo, una sola vez aunque se haga doble clic. */
  editar(fila: ClienteFila): void {
    if (this.abriendoEdicion) return;
    this.abriendoEdicion = true;
    this.data.getById<Cliente>(ENTIDAD, fila.id).subscribe({
      next: (cliente) => {
        this.abriendoEdicion = false;
        this.clienteEnEdicion.set(cliente);
        this.modalAbierto.set(true);
      },
      error: () => {
        this.abriendoEdicion = false;
      },
    });
  }

  alGuardar(): void {
    this.modalAbierto.set(false);
    // Refresca la página actual con los filtros APLICADOS (nunca con lo que
    // esté escrito sin buscar). Si aún no se había buscado, el grid sigue
    // vacío: el alta no dispara una búsqueda que el usuario no pidió.
    if (this.haBuscado()) this.cargar(true);
  }

  pedirEliminar(cliente: ClienteFila): void {
    if (cliente.esGenerico) {
      this.toast.advertencia('El contacto "Público en General" no se puede eliminar.');
      return;
    }
    this.clienteAEliminar.set(cliente);
  }

  confirmarEliminar(): void {
    const cliente = this.clienteAEliminar();
    if (!cliente || this.eliminando()) return;
    this.eliminando.set(true);

    this.data.baja(ENTIDAD, cliente.id).subscribe({
      next: () => {
        this.eliminando.set(false);
        this.toast.exito('Cliente eliminado.');
        this.clienteAEliminar.set(null);
        if (this.haBuscado()) this.cargar(true);
      },
      error: () => this.eliminando.set(false),
    });
  }

  // ── Atajos de teclado (mismo esquema que Categorías de producto) ────────
  /** Alt+N = Nuevo, Alt+B = Buscar, Alt+L = Limpiar filtros — solo con el
   *  formulario y el diálogo de confirmación cerrados. Escucha en el
   *  elemento raíz de este componente (no en document). */
  @HostListener('keydown', ['$event'])
  protected onAtajoTeclado(evento: KeyboardEvent): void {
    if (!evento.altKey || evento.ctrlKey || evento.metaKey) return;
    if (this.modalAbierto() || this.clienteAEliminar() !== null) return;
    const tecla = evento.key.toLowerCase();
    if (tecla === 'n') {
      evento.preventDefault();
      this.nuevo();
    } else if (tecla === 'b') {
      evento.preventDefault();
      this.buscar();
    } else if (tecla === 'l') {
      evento.preventDefault();
      this.limpiarFiltros();
    }
  }
}
