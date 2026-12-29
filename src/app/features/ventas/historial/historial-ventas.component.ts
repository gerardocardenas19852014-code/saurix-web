import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { DataClientService } from '../../../core/services/data-client.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { AuthService } from '../../../core/services/auth.service';
import { ColumnaTabla, DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ToastService } from '../../../shared/services/toast.service';
import { PreferenciasGridService } from '../../../shared/services/preferencias-grid.service';
import { imprimirHtml } from '../../../shared/utils/imprimir.util';
import { MetodoPago, METODOS_PAGO, Venta, VentaItem, VentaPago } from '../venta/venta.model';
import { VentaService } from '../venta/venta.service';
import { Devolucion, DevolucionItem } from '../devolucion/devolucion.model';
import { CuentaPorCobrar } from '../cuenta-por-cobrar/cuenta-por-cobrar.model';
import { CuentaPorCobrarService } from '../cuenta-por-cobrar/cuenta-por-cobrar.service';
import {
  calcularSubtotalDevolucion,
  cantidadDisponibleParaDevolver,
  DevolucionService,
  EfectosDevolucion,
  LineaDevolucionEntrada,
  lineaDevolucionEnCeros,
} from '../devolucion/devolucion.service';
import { construirTicketHtml, estiloTicket, etiquetaEstadoVenta, formatMoneda, redondear } from '../ventas.util';
import { exportarCsv } from '../../../shared/utils/csv.util';
import { exportarTablaPdf } from '../../../shared/utils/pdf-tabla.util';
import { fechaLocalISO, zonaComercial, formatearFechaHoraComercial } from '../../../shared/utils/dia-comercial.util';
import { MotivosService } from '../../../shared/motivos/motivos.service';
import { MotivoElegido, SelectorMotivoComponent, faltaMotivo } from '../../../shared/motivos/selector-motivo.component';
import { VentaResumenComponent } from '../venta/venta-resumen.component';

/** Cada renglón del listado — ya resuelto por el servidor (cliente/vendedor
 *  por nombre, total, etc. vía ventas.fn_historial_ventas_listar()), nunca
 *  por un lookup en memoria contra tablas completas de Cliente/Usuario. */
interface FilaHistorialVenta {
  id: number;
  folio: string;
  fecha: string;
  clienteId: number;
  clienteNombre: string;
  vendedorUsuarioId: number;
  vendedorNombre: string;
  total: number;
  estado: string;
  canal: string | null;
  /** 91.4.3.12 (H-06): importe reembolsado por devoluciones (0 si no hay) y neto = total − devuelto. */
  devuelto?: number;
  neto?: number;
}

/** CSV exporta TODO lo que cumple el filtro actual (no solo la página
 *  visible), en lotes — nunca en una sola petición gigante. Mismo criterio
 *  que UsuariosListComponent.exportarUsuariosCsv() / MovimientosBodega
 *  Component.exportarCsvHistorial(). */
const TAMANO_LOTE_EXPORTAR = 1000;
/** PDF es un reporte acotado, no un volcado completo — mismo criterio que
 *  MovimientosBodegaComponent.exportarPdfHistorial() / ValorStockComponent. */
const TOPE_FILAS_PDF = 200;

/**
 * Historial de ventas — todas las ventas registradas (de cualquier turno),
 * con filtro por fecha/estado/búsqueda, detalle de cada una (renglones +
 * pagos) y, desde ahí, Cancelar (ver VentaService.cancelar(), ya existía
 * desde que se construyó el módulo pero no tenía pantalla que lo usara) e
 * Imprimir ticket (reimpresión — el mismo ticket que ya se puede imprimir
 * justo al cobrar en CobroComponent).
 *
 * Mismo criterio de "pantalla de solo consulta con una acción propia" que
 * otros históricos del proyecto (ver ColumnaTabla.subfila/ocultarEditarEliminar
 * en data-table.component.ts): la fila no se edita ni se borra directo
 * desde el grid, todo pasa por el modal de detalle.
 *
 * HOMOLOGACIÓN DE RENDIMIENTO (Fase 1, "Prompt maestro" nov-2026): esta
 * pantalla descargaba `list('Venta')` + `list('Cliente')` + `list('Usuario')`
 * COMPLETOS (sin filtro ni paginación server-side) y filtraba/ordenaba/
 * resolvía nombres todo en memoria vía `ventasFiltradas()` — con mucho
 * historial eso significaba traer TRES tablas enteras para mostrar 20
 * filas. Ahora sigue el mismo patrón ya homologado en Órdenes de compra
 * (ver OrdenesCompraComponent.cargarListado()/cargarListadoSupabase()):
 * una función de PostgreSQL (`ventas.fn_historial_ventas_listar`) hace el
 * join con Cliente/Usuario, filtra (folio/cliente por texto, estado, rango
 * de fecha), ordena, pagina con OFFSET/LIMIT y regresa el total real
 * (`count(*) over()`) en una sola consulta. Un botón "🔍 Buscar" + Enter es
 * el único disparador de una consulta nueva — ningún filtro (fecha, estado,
 * texto) dispara nada por sí solo — y la paginación es real contra el
 * servidor (Anterior/Siguiente), protegida contra respuestas fuera de orden
 * con `secuenciaListado` (mismo patrón que MovimientosBodegaComponent).
 */
@Component({
  selector: 'app-historial-ventas',
  standalone: true,
  imports: [ReactiveFormsModule, DataTableComponent, ConfirmDialogComponent, SelectorMotivoComponent, VentaResumenComponent],
  templateUrl: './historial-ventas.component.html',
  styleUrl: './historial-ventas.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HistorialVentasComponent implements OnInit, OnDestroy {
  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
  }

  private readonly data = inject(DataClientService);
  private readonly sb = inject(SupabaseService).cliente;
  private readonly ventaService = inject(VentaService);
  private readonly devolucionService = inject(DevolucionService);
  private readonly cuentaPorCobrarService = inject(CuentaPorCobrarService);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder);
  protected readonly toast = inject(ToastService);
  protected readonly preferenciasGrid = inject(PreferenciasGridService);
  protected readonly formatMoneda = formatMoneda;
  protected readonly metodosPago = METODOS_PAGO;

  /** Solo la página actual, ya filtrada/ordenada/recortada y con nombres
   *  resueltos por el servidor — ver cargarListado(). */
  protected readonly ventasPagina = signal<FilaHistorialVenta[]>([]);
  /** false hasta que termine una búsqueda -- nunca arranca en true: ya no se
   *  consulta nada al abrir la pantalla (ver ngOnInit() y sección "Búsqueda
   *  manual" del mandato de corrección, nov-2026: "mostrar los filtros sin
   *  consultar ni cargar resultados" al abrir). */
  protected readonly cargando = signal(false);
  /** true en cuanto el usuario presiona "Buscar" por primera vez -- antes de
   *  eso la tabla no debe mostrar "sin resultados" (sería confuso, todavía
   *  no se buscó nada) sino una invitación a buscar. */
  protected readonly haBuscado = signal(false);

  /** Filtros EN EDICIÓN — nunca disparan una consulta por sí solos. Solo
   *  cambiarFiltro() (botón "🔍 Buscar" o Enter) los aplica de verdad. */
  protected readonly busqueda = signal('');
  protected readonly fechaDesde = signal(this.hoyISO());
  protected readonly fechaHasta = signal(this.hoyISO());
  protected readonly filtroEstado = signal<'Todas' | 'Completada' | 'Cancelada'>('Todas');

  /** Filtros APLICADOS -- la foto de los filtros tal como estaban cuando se
   *  presionó "Buscar" por última vez. cargarListadoSupabase()/exportarCsv()/
   *  exportarPdf() y la paginación (irAPaginaAnterior()/irAPaginaSiguiente())
   *  leen SIEMPRE de aquí, nunca de los signals "en edición" de arriba --
   *  así, si el usuario cambia un filtro después de buscar pero no presiona
   *  Buscar otra vez, paginar/exportar sigue usando la búsqueda anterior,
   *  no el filtro a medio editar (requisito explícito del mandato de
   *  corrección, nov-2026: "La paginación debe utilizar los filtros de la
   *  última búsqueda ejecutada, no los filtros que todavía se están
   *  editando" / "Las exportaciones CSV/PDF deben corresponder a la última
   *  búsqueda ejecutada"). null = todavía no se ejecutó ninguna búsqueda. */
  private filtrosAplicados: {
    busqueda: string;
    estado: 'Todas' | 'Completada' | 'Cancelada';
    desde: string;
    hasta: string;
  } | null = null;

  protected readonly paginaActual = signal(1);
  /** Total real de ventas que cumplen el filtro actual (antes de recortar
   *  a la página) — lo da el propio servidor (fn_historial_ventas_listar,
   *  columna total_filas vía count(*) over()); nunca se calcula contando
   *  filas ya traídas. */
  protected readonly totalVentasFiltradas = signal(0);
  protected readonly totalPaginas = computed(() =>
    Math.max(1, Math.ceil(this.totalVentasFiltradas() / Math.max(1, this.preferenciasGrid.tamanoPagina()))),
  );
  /** Evita que una respuesta vieja (petición lenta) pise el resultado de
   *  una búsqueda/página más reciente — mismo patrón que
   *  OrdenesCompraComponent.secuenciaListado. */
  private secuenciaListado = 0;

  /** Mandato 90.6 (SQL B10, bandera historialVentasV2): orden por columna
   *  en el servidor (fn_historial_ventas_listar_v2) y fechas del filtro en
   *  la zona horaria del navegador. Con la bandera apagada se usa la v1 de
   *  siempre (orden fijo fecha DESC). */
  protected readonly v2 = FUNCIONES_SERVIDOR.historialVentasV2;
  protected readonly campoOrden = signal<keyof FilaHistorialVenta & string>('fecha');
  protected readonly direccionOrden = signal<'asc' | 'desc'>('desc');
  private static readonly ORDEN_V2: Partial<Record<keyof FilaHistorialVenta, string>> = {
    fecha: 'fecha',
    folio: 'folio',
    total: 'total',
    estado: 'estado',
    clienteNombre: 'cliente',
  };

  /** Llama a la v1 o a la v2 con los mismos filtros aplicados. */
  private listarRpc(
    f: { busqueda: string; estado: 'Todas' | 'Completada' | 'Cancelada'; desde: string; hasta: string },
    desde: number,
    cantidad: number,
  ) {
    const base = {
      p_busqueda: f.busqueda.trim() || null,
      p_estado: f.estado === 'Todas' ? null : f.estado,
      p_desde_fecha: f.desde || null,
      p_hasta_fecha: f.hasta || null,
      p_desde: desde,
      p_cantidad: cantidad,
    };
    if (!this.v2) return this.sb.schema('ventas').rpc('fn_historial_ventas_listar', base);
    return this.sb.schema('ventas').rpc('fn_historial_ventas_listar_v2', {
      ...base,
      p_orden: HistorialVentasComponent.ORDEN_V2[this.campoOrden()] ?? 'fecha',
      p_direccion: this.direccionOrden(),
      p_zona: zonaComercial(),
    });
  }

  /** v2: clic en un encabezado ordenable → vuelve a la página 1 con el
   *  nuevo orden y los filtros APLICADOS. */
  protected onOrdenCambio(evento: { campo: keyof FilaHistorialVenta & string; direccion: 'asc' | 'desc' }): void {
    if (!HistorialVentasComponent.ORDEN_V2[evento.campo]) return;
    this.campoOrden.set(evento.campo);
    this.direccionOrden.set(evento.direccion);
    if (!this.filtrosAplicados) return;
    this.paginaActual.set(1);
    void this.cargarListado();
  }

  /** v2: paginación desde el pie de la tabla. */
  protected onPaginaCambio(pagina: number): void {
    if (!this.filtrosAplicados) return;
    this.paginaActual.set(Math.max(1, pagina));
    void this.cargarListado();
  }

  protected readonly columnas: ColumnaTabla<FilaHistorialVenta>[] = [
    { campo: 'folio', etiqueta: 'Folio' },
    { campo: 'fecha', etiqueta: 'Fecha', formatear: (v) => this.formatearFecha(v.fecha) },
    { campo: 'clienteNombre', etiqueta: 'Cliente' },
    { campo: 'vendedorNombre', etiqueta: 'Vendedor', ordenable: FUNCIONES_SERVIDOR.historialVentasV2 ? false : undefined },
    { campo: 'total', etiqueta: 'Total', formatear: (v) => formatMoneda(v.total) },
    // 91.4.3.12 (H-06): el reembolso ya no queda oculto en el detalle: devuelto y neto en el listado.
    { campo: 'devuelto', etiqueta: 'Devuelto', ordenable: false, formatear: (v) => (v.devuelto ? '-' + formatMoneda(v.devuelto) : '—') },
    { campo: 'neto', etiqueta: 'Neto', ordenable: false, formatear: (v) => (v.estado === 'Cancelada' ? formatMoneda(0) : formatMoneda(v.neto ?? v.total)) },
    {
      campo: 'estado',
      etiqueta: 'Estado',
      formatear: (v) => etiquetaEstadoVenta(v.estado, v.total, v.devuelto ?? 0),
      claseValor: (v) => (v.estado === 'Completada' && !(v.devuelto && v.devuelto >= v.total) ? 'grid-badge-success' : 'grid-badge-muted'),
    },
    {
      campo: 'canal',
      etiqueta: 'Canal',
      formatear: (v) => v.canal || 'Mostrador',
      ordenable: FUNCIONES_SERVIDOR.historialVentasV2 ? false : undefined,
    },
  ];

  protected readonly ventaDetalle = signal<Venta | null>(null);
  /** Nombre de cliente/vendedor del renglón que abrió el detalle — ya
   *  venían resueltos por el servidor en el listado, así que el modal no
   *  necesita volver a consultar Cliente/Usuario por separado. */
  protected readonly clienteNombreDetalle = signal('—');
  protected readonly vendedorNombreDetalle = signal('—');
  protected readonly itemsDetalle = signal<VentaItem[]>([]);
  protected readonly pagosDetalle = signal<VentaPago[]>([]);
  protected readonly devolucionItemsDetalle = signal<DevolucionItem[]>([]);
  protected readonly cuentasPorCobrarDetalle = signal<CuentaPorCobrar[]>([]);
  protected readonly cargandoDetalle = signal(false);
  protected readonly ventaACancelar = signal<Venta | null>(null);

  protected readonly totalDevueltoDetalle = computed(() =>
    redondear(this.devolucionItemsDetalle().reduce((acc, di) => acc + di.subtotal, 0)),
  );

  /** Cancelar anula TODA la venta reponiendo la existencia completa de cada
   *  renglón (ver VentaService.cancelar()) — si ya se devolvió parte antes,
   *  esa existencia ya se repuso, así que Cancelar encima duplicaría la
   *  reposición. Por eso solo se permite cancelar una venta que todavía no
   *  tiene ninguna devolución registrada. */
  protected readonly puedeCancelarDetalle = computed(
    () =>
      this.ventaDetalle()?.estado === 'Completada' &&
      this.devolucionItemsDetalle().length === 0 &&
      // Mandato 90.6 (SAURIX-FIN-001): comparación exacta en centavos, sin
      // tolerancia de 0.01 — solo cuentas sin ningún abono (igual que la
      // regla de ventas.fn_venta_cancelar).
      this.cuentasPorCobrarDetalle().every(
        (c) => c.estado === 'Pendiente' && Math.round(c.saldoPendiente * 100) === Math.round(c.montoOriginal * 100),
      ),
  );

  protected readonly puedeDevolverDetalle = computed(
    () => this.ventaDetalle()?.estado === 'Completada' && this.itemsDevolvibles().length > 0,
  );

  // ── Devolución ───────────────────────────────────────────────────────
  protected readonly modalDevolucionAbierto = signal(false);
  protected readonly cantidadesDevolucion = signal<Record<number, number>>({});
  protected readonly guardandoDevolucion = signal(false);
  /** Mandato 91.2.3 (D-35/D-36): efectos calculados por el servidor para las cantidades/método actuales.
   *  Con devolucionIntegral = true la devolución se confirma en dos pasos: revisar efectos → confirmar. */
  protected readonly efectosDevolucion = signal<EfectosDevolucion | null>(null);
  protected readonly devolucionConVistaPrevia = FUNCIONES_SERVIDOR.devolucionIntegral && FUNCIONES_SERVIDOR.devolucionAtomica;

  protected readonly devolucionForm = this.fb.nonNullable.group({
    motivo: [''],
    metodoReembolso: ['Efectivo' as MetodoPago, Validators.required],
  });

  protected readonly itemsDevolvibles = computed(() =>
    this.itemsDetalle().filter((item) => this.disponibleParaDevolver(item) > 0),
  );

  protected readonly totalDevolucionActual = computed(() => {
    const cantidades = this.cantidadesDevolucion();
    return redondear(
      this.itemsDetalle().reduce((acc, item) => {
        const cantidad = cantidades[item.id] ?? 0;
        if (cantidad <= 0 || item.cantidad <= 0) return acc;
        const precioNeto = item.subtotal / item.cantidad;
        return acc + cantidad * precioNeto;
      }, 0),
    );
  });

  private hoyISO(): string {
    return fechaLocalISO(); // 91.4.3.12 (H-03): día local, no UTC
  }

  private formatearFecha(fecha: string): string {
    return formatearFechaHoraComercial(fecha); // 91.4.3.13 (D-ZONA): misma hora en cualquier dispositivo
  }

  ngOnInit(): void {
    document.documentElement.setAttribute('data-wide', 'grid'); // ancho completo
    // NO se consulta nada al abrir -- solo se muestran los filtros, en
    // espera de que el usuario presione "Buscar" (ver cambiarFiltro() y
    // haBuscado()/filtrosAplicados más arriba).
  }

  /** Trae SOLO la página actual del historial que cumple el filtro
   *  aplicado — nunca el histórico completo. Mismo patrón que
   *  OrdenesCompraComponent.cargarListado(). */
  async cargarListado(): Promise<void> {
    this.cargando.set(true);
    const miSecuencia = ++this.secuenciaListado;
    const resultado = await this.cargarListadoSupabase();
    if (miSecuencia !== this.secuenciaListado) return; // ya respondió una búsqueda/página más nueva — descartar esta
    const tamanio = Math.max(1, this.preferenciasGrid.tamanoPagina());
    // Si la página en la que estábamos quedó vacía (p.ej. un filtro nuevo
    // tiene menos páginas que la posición actual), retrocede a la última
    // página real en vez de dejar la tabla en blanco.
    if (resultado.filas.length === 0 && this.paginaActual() > 1 && resultado.total > 0) {
      this.paginaActual.set(Math.max(1, Math.ceil(resultado.total / tamanio)));
      this.cargando.set(false);
      await this.cargarListado();
      return;
    }
    this.ventasPagina.set(resultado.filas);
    this.totalVentasFiltradas.set(resultado.total);
    this.cargando.set(false);
    void this.completarDevoluciones(resultado.filas, miSecuencia);
  }

  /** 91.4.3.12 (H-06): suma lo devuelto SOLO de las ventas de la página visible (una consulta acotada por ids). */
  private async completarDevoluciones(filas: FilaHistorialVenta[], secuencia: number): Promise<void> {
    const ids = filas.map((f) => f.id);
    if (ids.length === 0) return;
    try {
      const pagina = await firstValueFrom(
        this.data.listarPagina<Devolucion>('Devolucion', { ventaId: ids }, 0, Math.max(50, ids.length * 10), undefined, { conteo: 'ninguno' }),
      );
      if (secuencia !== this.secuenciaListado) return;
      const devuelto = new Map<number, number>();
      for (const d of pagina.filas) devuelto.set(d.ventaId, (devuelto.get(d.ventaId) ?? 0) + Number(d.totalReembolsado ?? 0));
      this.ventasPagina.update((lista) =>
        lista.map((f) => {
          const dev = redondear(devuelto.get(f.id) ?? 0);
          return { ...f, devuelto: dev, neto: redondear(f.total - dev) };
        }),
      );
    } catch {
      // no crítico: el detalle sigue mostrando la devolución.
    }
  }

  /** ventas.fn_historial_ventas_listar() hace TODO el trabajo en
   *  PostgreSQL: filtra (folio/cliente por texto, estado, rango de fecha),
   *  resuelve nombre de cliente y vendedor (join), ordena fecha DESC/id
   *  DESC, pagina con OFFSET/LIMIT y calcula el conteo real de filas
   *  (count(*) over(), columna total_filas) en una sola consulta. */
  private async cargarListadoSupabase(): Promise<{ filas: FilaHistorialVenta[]; total: number }> {
    const f = this.filtrosAplicados;
    if (!f) return { filas: [], total: 0 }; // defensivo: no debería llamarse sin una búsqueda ya ejecutada.
    const tamanio = Math.max(1, this.preferenciasGrid.tamanoPagina());
    const desde = (this.paginaActual() - 1) * tamanio;
    const { data, error } = await this.listarRpc(f, desde, tamanio);
    if (error) {
      this.toast.error('No se pudo cargar el historial de ventas: ' + error.message);
      return { filas: [], total: 0 };
    }
    const filas = (data ?? []) as Record<string, unknown>[];
    return { filas: filas.map((f) => this.mapearFila(f)), total: Number(filas[0]?.['total_filas'] ?? 0) };
  }

  private mapearFila(f: Record<string, unknown>): FilaHistorialVenta {
    return {
      id: Number(f['id']),
      folio: String(f['folio']),
      fecha: String(f['fecha']),
      clienteId: Number(f['cliente_id']),
      clienteNombre: (f['cliente_nombre'] as string | null) || '—',
      vendedorUsuarioId: Number(f['vendedor_usuario_id']),
      vendedorNombre: (f['vendedor_nombre'] as string | null) || '—',
      total: Number(f['total']) || 0,
      estado: String(f['estado']),
      canal: (f['canal'] as string | null) ?? null,
    };
  }

  /** Único disparador de una consulta nueva (botón "🔍 Buscar" o Enter en
   *  la caja de búsqueda) — cambiar fecha/estado/texto nunca consulta por
   *  sí solo. Vuelve a la página 1: quedarse en una página de un filtro
   *  nuevo casi siempre cae fuera de rango. */
  protected cambiarFiltro(): void {
    this.filtrosAplicados = {
      busqueda: this.busqueda(),
      estado: this.filtroEstado(),
      desde: this.fechaDesde(),
      hasta: this.fechaHasta(),
    };
    this.haBuscado.set(true);
    this.paginaActual.set(1);
    this.cargarListado();
  }

  protected irAPaginaAnterior(): void {
    if (this.paginaActual() <= 1) return;
    this.paginaActual.update((p) => p - 1);
    this.cargarListado();
  }

  protected irAPaginaSiguiente(): void {
    if (this.paginaActual() >= this.totalPaginas()) return;
    this.paginaActual.update((p) => p + 1);
    this.cargarListado();
  }

  async verDetalle(fila: FilaHistorialVenta): Promise<void> {
    this.clienteNombreDetalle.set(fila.clienteNombre);
    this.vendedorNombreDetalle.set(fila.vendedorNombre);
    this.cargandoDetalle.set(true);
    const venta = await firstValueFrom(this.data.getById<Venta>('Venta', fila.id));
    this.ventaDetalle.set(venta);
    await this.cargarDetalle(venta);
    this.cargandoDetalle.set(false);
  }

  /** Separado de verDetalle() para poder refrescar el detalle (p.ej. justo
   *  después de registrar una devolución) sin parpadear "Cargando…" otra
   *  vez ni perder el modal abierto. */
  private async cargarDetalle(venta: Venta): Promise<void> {
    const [items, pagos, devoluciones, cuentasPorCobrar] = await Promise.all([
      firstValueFrom(this.data.list<VentaItem>('VentaItem', { ventaId: venta.id })),
      firstValueFrom(this.data.list<VentaPago>('VentaPago', { ventaId: venta.id })),
      firstValueFrom(this.data.list<Devolucion>('Devolucion', { ventaId: venta.id })),
      this.cuentaPorCobrarService.porVenta(venta.id),
    ]);
    this.itemsDetalle.set(items);
    this.pagosDetalle.set(pagos);
    this.cuentasPorCobrarDetalle.set(cuentasPorCobrar);

    if (devoluciones.length === 0) {
      this.devolucionItemsDetalle.set([]);
      return;
    }
    const itemsPorDevolucion = await Promise.all(
      devoluciones.map((d) => firstValueFrom(this.data.list<DevolucionItem>('DevolucionItem', { devolucionId: d.id }))),
    );
    this.devolucionItemsDetalle.set(itemsPorDevolucion.flat());
  }

  cerrarDetalle(): void {
    this.ventaDetalle.set(null);
    this.clienteNombreDetalle.set('—');
    this.vendedorNombreDetalle.set('—');
    this.itemsDetalle.set([]);
    this.pagosDetalle.set([]);
    this.devolucionItemsDetalle.set([]);
    this.cuentasPorCobrarDetalle.set([]);
  }

  disponibleParaDevolver(item: VentaItem): number {
    return cantidadDisponibleParaDevolver(item, this.devolucionItemsDetalle());
  }

  cantidadDevolucion(ventaItemId: number): number {
    return this.cantidadesDevolucion()[ventaItemId] ?? 0;
  }

  actualizarCantidadDevolucion(item: VentaItem, valor: string): void {
    const disponible = this.disponibleParaDevolver(item);
    const cantidad = Math.min(disponible, Math.max(0, Math.round(Number(valor) || 0)));
    this.cantidadesDevolucion.update((actual) => ({ ...actual, [item.id]: cantidad }));
    this.efectosDevolucion.set(null); // cambió la devolución: hay que volver a revisar sus efectos
  }

  /** Mandato 91.2.2: clave de operación de la devolución, congelada al abrir el formulario
   *  (SAURIX-UX-001 contexto congelado): un doble envío o reintento no duplica la devolución. */
  private claveOperacionDevolucion = '';

  abrirDevolucion(): void {
    this.claveOperacionDevolucion = crypto.randomUUID();
    this.cantidadesDevolucion.set({});
    this.efectosDevolucion.set(null);
    this.devolucionForm.reset({ motivo: '', metodoReembolso: 'Efectivo' });
    this.modalDevolucionAbierto.set(true);
  }

  cerrarDevolucion(): void {
    this.modalDevolucionAbierto.set(false);
  }

  /** Trae los DevolucionItem MÁS RECIENTES de esta venta directo del
   *  servidor — nunca lo que ya esté en devolucionItemsDetalle(), que se
   *  cargó cuando se abrió el detalle y puede haber quedado desactualizado
   *  si, mientras el modal de Devolución estaba abierto, se registró otra
   *  devolución sobre la misma venta desde otra pestaña/sesión. Se usa
   *  justo antes de escribir, como última línea de defensa contra devolver
   *  más de lo disponible por una condición de carrera (ver
   *  confirmarDevolucion() y el comentario de DevolucionService.registrar()
   *  sobre la validación real en el servidor, pendiente del RPC atómico
   *  propuesto). */
  private async obtenerDevolucionItemsFrescos(ventaId: number): Promise<DevolucionItem[]> {
    const devoluciones = await firstValueFrom(this.data.list<Devolucion>('Devolucion', { ventaId }));
    if (devoluciones.length === 0) return [];
    const itemsPorDevolucion = await Promise.all(
      devoluciones.map((d) => firstValueFrom(this.data.list<DevolucionItem>('DevolucionItem', { devolucionId: d.id }))),
    );
    return itemsPorDevolucion.flat();
  }

  async confirmarDevolucion(): Promise<void> {
    // Guarda de reentrada: el botón ya se deshabilita con
    // [disabled]="guardandoDevolucion()", pero esta comprobación es
    // síncrona e inmediata (no depende de que Angular vuelva a pintar el
    // DOM), así que también cubre un doble Enter/clic disparado en el
    // mismo tick — ver hallazgo QA "evitar devoluciones duplicadas".
    if (this.guardandoDevolucion()) return;

    const venta = this.ventaDetalle();
    const usuario = this.auth.usuarioActual();
    if (!venta || !usuario) return;

    const cantidades = this.cantidadesDevolucion();
    const lineas: LineaDevolucionEntrada[] = this.itemsDetalle()
      .filter((item) => (cantidades[item.id] ?? 0) > 0)
      .map((item) => {
        const cantidad = cantidades[item.id];
        return {
          ventaItemId: item.id,
          productoId: item.productoId,
          descripcion: item.descripcion,
          cantidad,
          precioUnitario: item.precioUnitario,
          subtotal: calcularSubtotalDevolucion(item, cantidad),
          bodegaId: item.bodegaId,
        };
      });

    if (lineas.length === 0) {
      this.toast.advertencia('Indica al menos una cantidad a devolver.');
      return;
    }
    // Nunca procesar un renglón con cantidad positiva pero importe
    // calculado en $0 (o negativo) — el síntoma exacto del hallazgo QA
    // "Devolución parcial: total a reembolsar en $0". DevolucionService
    // repite esta misma guarda del lado del servicio (defensa en
    // profundidad), pero validar aquí también evita el viaje de red.
    const lineaEnCeros = lineaDevolucionEnCeros(lineas);
    if (lineaEnCeros) {
      this.toast.error(
        `El importe a reembolsar de "${lineaEnCeros.descripcion}" quedó en $0.00 — revisa la cantidad antes de confirmar.`,
      );
      return;
    }
    if (this.devolucionForm.invalid) {
      this.devolucionForm.markAllAsTouched();
      return;
    }

    this.guardandoDevolucion.set(true);
    try {
      // Revalida contra el servidor justo antes de escribir (ver
      // obtenerDevolucionItemsFrescos()) — limita la cantidad al saldo
      // pendiente de devolución REAL, no al que se calculó cuando se abrió
      // el detalle.
      const devolucionItemsFrescos = await this.obtenerDevolucionItemsFrescos(venta.id);
      const excedida = lineas.find((l) => {
        const item = this.itemsDetalle().find((i) => i.id === l.ventaItemId);
        if (!item) return true;
        return l.cantidad > cantidadDisponibleParaDevolver(item, devolucionItemsFrescos);
      });
      if (excedida) {
        this.toast.error(
          'La disponibilidad para devolver cambió mientras el formulario estaba abierto. Cierra y vuelve a abrir el detalle para intentarlo de nuevo.',
        );
        return;
      }

      const valor = this.devolucionForm.getRawValue();
      if (this.devolucionConVistaPrevia && this.efectosDevolucion() === null) {
        // Paso 1: efectos validados por el servidor (reembolso, cuenta por cobrar y puntos) — nada se escribe.
        this.efectosDevolucion.set(
          await this.devolucionService.calcularEfectos({ ventaId: venta.id, lineas, metodoReembolso: valor.metodoReembolso, motivo: valor.motivo || null }),
        );
        return;
      }
      const devolucion = await this.devolucionService.registrar({
        ventaId: venta.id,
        usuarioId: usuario.id,
        motivo: valor.motivo || null,
        lineas,
        metodoReembolso: valor.metodoReembolso,
        claveOperacion: this.claveOperacionDevolucion,
      });
      this.toast.exito(`Devolución ${devolucion.folio} registrada — existencia repuesta.`);
      this.modalDevolucionAbierto.set(false);
      await this.cargarDetalle(venta);
      await this.cargarListado();
    } catch (error) {
      // DevolucionService ya revierte lo que se haya alcanzado a escribir
      // (ver su comentario de clase) — aquí solo falta avisar al usuario,
      // porque un throw de validación (p.ej. importe en ceros) no pasa por
      // conToast() y no habría mostrado ningún mensaje por su cuenta.
      this.toast.error(error instanceof Error ? error.message : 'No se pudo registrar la devolución.');
    } finally {
      this.guardandoDevolucion.set(false);
    }
  }

  /** 91.4.3.12 (H-06): etiqueta de estado para el detalle (misma regla que el listado). */
  protected etiquetaEstado(estado: string, total: number, devuelto: number): string {
    return etiquetaEstadoVenta(estado, total, devuelto);
  }

  /** 91.4.3.12 (H-12): la confirmación identifica folio, importe y el efecto real en inventario. */
  protected readonly mensajeCancelacion = computed(() => {
    const venta = this.ventaACancelar();
    if (!venta) return '';
    const conProducto = this.itemsDetalle().filter((i) => i.productoId !== null && i.cantidad > 0);
    const piezas = conProducto.reduce((acc, i) => acc + Number(i.cantidad), 0);
    const detalle = conProducto.map((i) => `${i.cantidad} × ${i.descripcion}`).join(', ');
    const efecto = piezas > 0 ? `Se repondrán ${piezas} pieza(s) a inventario (${detalle}).` : 'No hay productos de inventario que reponer.';
    return `Se cancelará la venta ${venta.folio} por ${formatMoneda(venta.total)}. ${efecto} El folio se conserva con estado Cancelada y no se puede deshacer.`;
  });

  /** 020 — motivo de la cancelación (con la bandera activa, el servidor lo valida y lo guarda). */
  protected readonly conMotivos = FUNCIONES_SERVIDOR.motivosOperacion;
  protected readonly motivo = signal<MotivoElegido>({ motivoId: null, observacion: '' });
  protected readonly cancelando = signal(false);
  private readonly motivos = inject(MotivosService);

  pedirCancelar(venta: Venta): void {
    this.motivo.set({ motivoId: null, observacion: '' });
    this.ventaACancelar.set(venta);
  }

  async confirmarCancelar(): Promise<void> {
    const venta = this.ventaACancelar();
    if (!venta || this.cancelando()) return;
    if (this.conMotivos) {
      const falta = faltaMotivo(this.motivo(), this.motivos.activos('MotivoCancelacion'));
      if (falta) { this.toast.advertencia(falta); return; }
    }

    this.cancelando.set(true);
    try {
      const ventaCancelada = await this.ventaService.cancelar(venta, this.conMotivos ? this.motivo() : undefined);
      this.toast.exito(`Venta ${venta.folio} cancelada — existencia repuesta.`);
      this.ventaACancelar.set(null);
      this.ventaDetalle.set(ventaCancelada);
      await this.cargarListado();
    } catch (error) {
      this.ventaACancelar.set(null);
      this.toast.error(error instanceof Error ? error.message : 'No se pudo cancelar la venta.');
    } finally {
      this.cancelando.set(false);
    }
  }

  /** Exporta TODAS las ventas que cumplen el filtro actual (no solo la
   *  página visible), pidiéndolas en lotes de TAMANO_LOTE_EXPORTAR — nunca
   *  en una sola petición gigante ni descargando de más. Mismo patrón que
   *  UsuariosListComponent.exportarUsuariosCsv(). */
  async exportarCsv(): Promise<void> {
    const f = this.filtrosAplicados;
    if (!f) {
      this.toast.advertencia('Presiona "Buscar" antes de exportar.');
      return;
    }
    const todas: FilaHistorialVenta[] = [];
    let desde = 0;
    let total = Infinity;
    while (desde < total) {
      const { data, error } = await this.listarRpc(f, desde, TAMANO_LOTE_EXPORTAR);
      if (error) {
        this.toast.error('No se pudo exportar el historial: ' + error.message);
        return;
      }
      const filas = (data ?? []) as Record<string, unknown>[];
      if (filas.length === 0) break;
      todas.push(...filas.map((f) => this.mapearFila(f)));
      total = Number(filas[0]?.['total_filas'] ?? 0);
      desde += TAMANO_LOTE_EXPORTAR;
    }

    exportarCsv(
      'historial_ventas.csv',
      [
        { clave: 'folio', etiqueta: 'Folio' },
        { clave: 'fecha', etiqueta: 'Fecha' },
        { clave: 'cliente', etiqueta: 'Cliente' },
        { clave: 'vendedor', etiqueta: 'Vendedor' },
        { clave: 'total', etiqueta: 'Total' },
        { clave: 'estado', etiqueta: 'Estado' },
      ],
      todas.map((v) => ({
        folio: v.folio,
        fecha: this.formatearFecha(v.fecha),
        cliente: v.clienteNombre,
        vendedor: v.vendedorNombre,
        total: v.total,
        estado: v.estado,
      })),
    );
  }

  /** PDF es un reporte acotado a TOPE_FILAS_PDF (no un volcado completo) —
   *  mismo criterio que MovimientosBodegaComponent.exportarPdfHistorial().
   *  Si hay más filas que las mostradas, lo dice explícitamente (exporta
   *  CSV para el detalle completo). */
  async exportarPdf(): Promise<void> {
    const f = this.filtrosAplicados;
    if (!f) {
      this.toast.advertencia('Presiona "Buscar" antes de exportar.');
      return;
    }
    const { data, error } = await this.listarRpc(f, 0, TOPE_FILAS_PDF);
    if (error) {
      this.toast.error('No se pudo exportar el historial: ' + error.message);
      return;
    }
    const filas = (data ?? []) as Record<string, unknown>[];
    const filasListado = filas.map((f) => this.mapearFila(f));
    const totalFiltrado = Number(filas[0]?.['total_filas'] ?? filasListado.length);
    const notaListado =
      totalFiltrado > filasListado.length
        ? `Mostrando las primeras ${filasListado.length} de ${totalFiltrado} ventas filtradas (exporta CSV para el detalle completo).`
        : undefined;

    exportarTablaPdf({
      nombreArchivo: 'historial_ventas.pdf',
      titulo: 'Historial de ventas',
      subtitulo: notaListado ?? `Del ${f.desde} al ${f.hasta}`,
      columnas: [
        { etiqueta: 'Folio', ancho: 26 },
        { etiqueta: 'Fecha', ancho: 32 },
        { etiqueta: 'Cliente', ancho: 50 },
        { etiqueta: 'Vendedor', ancho: 40 },
        { etiqueta: 'Total', ancho: 24 },
        { etiqueta: 'Estado' },
      ],
      filas: filasListado.map((v) => [
        v.folio,
        this.formatearFecha(v.fecha),
        v.clienteNombre,
        v.vendedorNombre,
        formatMoneda(v.total),
        v.estado,
      ]),
    });
  }

  imprimirTicket(venta: Venta, items: VentaItem[], pagos: VentaPago[]): void {
    const cuerpo = construirTicketHtml({
      venta,
      items,
      pagos,
      clienteNombre: this.clienteNombreDetalle(),
      cajeroNombre: this.vendedorNombreDetalle(),
    });
    try {
      imprimirHtml(`Ticket ${venta.folio}`, cuerpo, estiloTicket('80mm'));
    } catch {
      this.toast.error('No se pudo preparar la impresión del ticket.');
    }
  }
}
