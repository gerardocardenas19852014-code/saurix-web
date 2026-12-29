import { ChangeDetectionStrategy, Component, HostListener, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { AuthService } from '../../../core/services/auth.service';
import { ColumnaTabla, DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { ProgresoExportacionComponent } from '../../../shared/components/progreso-exportacion/progreso-exportacion.component';
import { PreferenciasGridService } from '../../../shared/services/preferencias-grid.service';
import { ToastService } from '../../../shared/services/toast.service';
import { ControlConsulta, huellaConsulta } from '../../../shared/utils/control-consulta';
import { ExportacionLotes } from '../../../shared/utils/exportacion-lotes';
import { MetodoPagoCobrado, METODOS_PAGO_COBRADOS } from '../venta/venta.model';
import { TurnoCajaService } from '../turno/turno-caja.service';
import { formatMoneda } from '../ventas.util';
import { AbonoCuentaPorCobrar } from './cuenta-por-cobrar.model';
import { CuentaPorCobrarService } from './cuenta-por-cobrar.service';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { formatearFechaDia } from '../../../shared/utils/dia-comercial.util';
import {
  ColumnaOrdenCxc,
  CuentasPorCobrarConsultaService,
  FilaCuentaPorCobrar,
  FiltroEstadoCxc,
  FiltrosCxcAplicados,
  ResumenCxc,
} from './cuentas-por-cobrar-consulta.service';
import { AvisoConsultaComponent } from '../../../shared/reportes/aviso-consulta.component';
import { conservarVentana, propio } from '../../../shared/reportes/memoria-reportes.service';

const ORDENABLES: ColumnaOrdenCxc[] = ['fecha', 'montoOriginal', 'saldoPendiente', 'estado'];

/**
 * Estado de cuenta de clientes a crédito (CuentaPorCobrar que genera Cobro
 * con el método "Crédito") y registro de abonos.
 *
 * Mandato 90.5 (Bloque B, prioridad crítica) — SAURIX-CAT-001 v1.1:
 * - Antes: al entrar se descargaban CuentaPorCobrar, Cliente y Venta
 *   COMPLETOS y se filtraba/ordenaba/paginaba en memoria; la búsqueda
 *   filtraba en cada tecla.
 * - Ahora: grid vacío hasta "Buscar"/Enter; filtros en edición separados de
 *   los aplicados; página, orden (fecha/montos/estado) y conteo en el
 *   servidor; nombre de cliente y folio solo de las filas visibles (ver
 *   CuentasPorCobrarConsultaService); exportación por lotes con progreso y
 *   cancelación; respuestas obsoletas descartadas y consultas idénticas en
 *   vuelo no repetidas.
 * - Abono: se relee la cuenta antes de abonar y el botón se bloquea desde el
 *   primer clic; con la RPC autorizada el abono es atómico (FOR UPDATE).
 * - Totales/antigüedad de saldos del filtro completo: requieren la RPC
 *   `fn_cxc_resumen` (pendiente de autorización SQL) — mientras tanto no se
 *   muestran (la pantalla nunca los tuvo) y JAMÁS se calculan con la página
 *   visible.
 * - "Nuevo" no aplica: las cuentas solo las crea Cobro al vender a crédito.
 */
@Component({
  selector: 'app-cuentas-por-cobrar',
  standalone: true,
  imports: [ReactiveFormsModule, DataTableComponent, ProgresoExportacionComponent, AvisoConsultaComponent],
  templateUrl: './cuentas-por-cobrar.component.html',
  styleUrl: './cuentas-por-cobrar.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CuentasPorCobrarComponent implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly turnoCajaService = inject(TurnoCajaService);
  private readonly cuentaPorCobrarService = inject(CuentaPorCobrarService);
  private readonly consulta = inject(CuentasPorCobrarConsultaService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);
  protected readonly preferenciasGrid = inject(PreferenciasGridService);
  protected readonly formatMoneda = formatMoneda;
  protected readonly metodosPagoCobrados = METODOS_PAGO_COBRADOS;

  // ── Listado ─────────────────────────────────────────────────────────────
  protected readonly filas = signal<FilaCuentaPorCobrar[]>([]);
  protected readonly totalFiltrado = signal(0);
  protected readonly paginaActual = signal(1);
  protected readonly cargando = signal(false);
  protected readonly haBuscado = signal(false);
  protected readonly busquedaAmplia = signal(false);
  protected readonly resumen = signal<ResumenCxc | null>(null);
  protected readonly columnaOrden = signal<ColumnaOrdenCxc>('fecha');
  protected readonly direccionOrden = signal<'asc' | 'desc'>('desc');
  protected readonly conResumenServidor = this.consulta.conRpc;

  /** Filtros EN EDICIÓN — nunca consultan por sí solos. */
  protected readonly busquedaEnEdicion = signal('');
  protected readonly estadoEnEdicion = signal<FiltroEstadoCxc>('Pendiente');
  /** Filtros APLICADOS — congelados en buscar(). */
  private aplicados: FiltrosCxcAplicados = { texto: '', estado: 'Pendiente', candidatos: null };
  /** 058 — al volver de otra ventana, la última consulta sigue aquí. */
  protected readonly conservada = conservarVentana('ventas.cxc', {
    area: 'ventas', consulta: this.filas, ocupado: () => this.cargando(),
    filtros: { texto: this.busquedaEnEdicion, estado: this.estadoEnEdicion, orden: this.columnaOrden, direccion: this.direccionOrden },
    resultados: { aplicados: propio(() => this.aplicados, (v) => (this.aplicados = v)), buscado: this.haBuscado, amplia: this.busquedaAmplia, resumen: this.resumen, pagina: this.paginaActual, filas: this.filas, total: this.totalFiltrado },
  });

  private readonly control = new ControlConsulta();
  protected readonly exportacion = new ExportacionLotes();

  protected readonly columnas: ColumnaTabla<FilaCuentaPorCobrar>[] = [
    { campo: 'clienteNombre', etiqueta: 'Cliente', ordenable: false, titulo: (c) => c.clienteRfc },
    { campo: 'ventaFolio', etiqueta: 'Venta', ordenable: false },
    { campo: 'fecha', etiqueta: 'Fecha', formatear: (c) => this.formatearFecha(c.fecha) },
    ...(FUNCIONES_SERVIDOR.diasCredito
      ? [{ campo: 'fechaVencimiento', etiqueta: 'Vence', ordenable: false, formatear: (c: FilaCuentaPorCobrar) => (c.fechaVencimiento ? formatearFechaDia(c.fechaVencimiento) : 'Sin vencimiento registrado') } as ColumnaTabla<FilaCuentaPorCobrar>]
      : []),
    { campo: 'montoOriginal', etiqueta: 'Monto original', formatear: (c) => formatMoneda(c.montoOriginal) },
    { campo: 'saldoPendiente', etiqueta: 'Saldo pendiente', formatear: (c) => formatMoneda(c.saldoPendiente) },
    {
      campo: 'estado',
      etiqueta: 'Estado',
      claseValor: (c) => (c.estado === 'Pagada' ? 'grid-badge-success' : c.estado === 'Cancelada' ? 'grid-badge-muted' : 'grid-badge-warning'),
    },
  ];

  // ── Abono ──────────────────────────────────────────────────────────────
  protected readonly cuentaAbonar = signal<FilaCuentaPorCobrar | null>(null);
  protected readonly abonosPrevios = signal<AbonoCuentaPorCobrar[]>([]);
  protected readonly guardandoAbono = signal(false);

  protected readonly abonoForm = this.fb.nonNullable.group({
    monto: [0, [Validators.required, Validators.min(0.01)]],
    metodoPago: ['Efectivo' as MetodoPagoCobrado, Validators.required],
    notas: [''],
  });

  ngOnInit(): void {
    document.documentElement.setAttribute('data-wide', 'grid');
    // Sin consultas al entrar (antes: 3 descargas completas).
  }

  ngOnDestroy(): void {
    this.control.invalidar();
    this.exportacion.cancelar();
    document.documentElement.removeAttribute('data-wide');
  }

  // ── Búsqueda, orden y paginación ────────────────────────────────────────

  protected async buscar(): Promise<void> {
    const texto = this.busquedaEnEdicion().trim();
    const estado = this.estadoEnEdicion();
    this.haBuscado.set(true);
    this.busquedaAmplia.set(false);
    let candidatos: FiltrosCxcAplicados['candidatos'] = null;
    if (texto && !this.consulta.conRpc) {
      this.cargando.set(true);
      try {
        const r = await this.consulta.resolverCandidatos(texto);
        candidatos = { clienteIds: r.clienteIds, ventaIds: r.ventaIds };
        this.busquedaAmplia.set(r.truncado);
      } catch {
        this.cargando.set(false);
        return;
      }
    }
    this.aplicados = { texto, estado, candidatos };
    this.paginaActual.set(1);
    this.cargar(true);
    this.cargarResumen();
  }

  protected limpiarFiltros(): void {
    this.busquedaEnEdicion.set('');
    this.estadoEnEdicion.set('Pendiente');
  }

  protected onPaginaCambio(pagina: number): void {
    this.paginaActual.set(pagina);
    this.cargar();
  }

  protected onOrdenCambio(evento: { campo: keyof FilaCuentaPorCobrar & string; direccion: 'asc' | 'desc' }): void {
    if (!ORDENABLES.includes(evento.campo as ColumnaOrdenCxc)) return;
    this.columnaOrden.set(evento.campo as ColumnaOrdenCxc);
    this.direccionOrden.set(evento.direccion);
    this.paginaActual.set(1);
    this.cargar();
  }

  private cargar(forzar = false): void {
    const tamanio = Math.max(1, this.preferenciasGrid.tamanoPagina());
    const desde = (this.paginaActual() - 1) * tamanio;
    const orden = { columna: this.columnaOrden(), direccion: this.direccionOrden() };
    const n = this.control.iniciar(huellaConsulta(this.aplicados, desde, tamanio, orden), forzar);
    if (n === null) return;
    this.cargando.set(true);
    this.consulta
      .listar(this.aplicados, desde, tamanio, orden)
      .then(({ filas, total }) => {
        if (!this.control.vigente(n)) return;
        if (filas.length === 0 && this.paginaActual() > 1 && total > 0) {
          this.control.terminar(n);
          this.paginaActual.set(Math.max(1, Math.ceil(total / tamanio)));
          this.cargar(true);
          return;
        }
        this.filas.set(filas);
        this.totalFiltrado.set(total);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!this.control.vigente(n)) return;
        this.control.terminar(n);
        this.cargando.set(false);
      });
  }

  /** Totales del filtro COMPLETO — solo con la RPC autorizada. */
  private cargarResumen(): void {
    if (!this.consulta.conRpc) return;
    this.consulta
      .resumen(this.aplicados)
      .then((r) => this.resumen.set(r))
      .catch(() => this.resumen.set(null));
  }

  // ── Exportación ─────────────────────────────────────────────────────────

  protected async exportarCsvArchivo(): Promise<void> {
    if (!this.haBuscado()) return;
    const filtros = this.aplicados;
    const orden = { columna: this.columnaOrden(), direccion: this.direccionOrden() };
    const exportadas = await this.exportacion.ejecutar({
      nombreArchivo: 'cuentas-por-cobrar.csv',
      tamanoLote: 500,
      columnas: [
        { clave: 'cliente', etiqueta: 'Cliente' },
        { clave: 'rfc', etiqueta: 'RFC' },
        { clave: 'folio', etiqueta: 'Venta' },
        { clave: 'fecha', etiqueta: 'Fecha' },
        ...(FUNCIONES_SERVIDOR.diasCredito ? [{ clave: 'vence' as const, etiqueta: 'Vence' }] : []),
        { clave: 'montoOriginal', etiqueta: 'Monto original' },
        { clave: 'saldoPendiente', etiqueta: 'Saldo pendiente' },
        { clave: 'estado', etiqueta: 'Estado' },
      ],
      obtenerLote: (desde, cantidad) => this.consulta.listar(filtros, desde, cantidad, orden),
      transformar: (f: FilaCuentaPorCobrar) => ({
        cliente: f.clienteNombre,
        rfc: f.clienteRfc,
        folio: f.ventaFolio,
        fecha: f.fecha,
        vence: f.fechaVencimiento ?? '',
        montoOriginal: f.montoOriginal.toFixed(2),
        saldoPendiente: f.saldoPendiente.toFixed(2),
        estado: f.estado,
      }),
    });
    if (exportadas !== null) this.toast.exito(`Se descargó cuentas-por-cobrar.csv (${exportadas} registros).`);
  }

  private formatearFecha(fecha: string): string {
    return new Date(fecha).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
  }

  // ── Abono ──────────────────────────────────────────────────────────────

  /** Clave de la operación de abono en curso (se genera al abrir el modal y se
   *  conserva en los reintentos hasta que el abono se confirma). */
  private claveOperacionAbono: string | null = null;

  async abrirAbono(cuenta: FilaCuentaPorCobrar): Promise<void> {
    this.claveOperacionAbono = crypto.randomUUID();
    this.cuentaAbonar.set(cuenta);
    this.abonosPrevios.set(await this.cuentaPorCobrarService.abonos(cuenta.id));
    this.abonoForm.reset({ monto: cuenta.saldoPendiente, metodoPago: 'Efectivo', notas: '' });
  }

  cerrarAbono(): void {
    this.claveOperacionAbono = null;
    this.cuentaAbonar.set(null);
    this.abonosPrevios.set([]);
  }

  async confirmarAbono(): Promise<void> {
    if (this.guardandoAbono()) return; // doble clic / Enter repetido
    const cuenta = this.cuentaAbonar();
    const usuario = this.auth.usuarioActual();
    if (!cuenta || !usuario || this.abonoForm.invalid) {
      this.abonoForm.markAllAsTouched();
      return;
    }

    const valor = this.abonoForm.getRawValue();
    if (Math.round(valor.monto * 100) > Math.round(cuenta.saldoPendiente * 100)) {
      this.toast.advertencia(`El abono no puede ser mayor al saldo pendiente (${this.formatMoneda(cuenta.saldoPendiente)}).`);
      return;
    }

    this.guardandoAbono.set(true);
    try {
      // Mandato 86 (Fase A): el turno se abre siempre en silencio, nunca null.
      const turno = await this.turnoCajaService.turnoAbiertoOCrear(usuario.id);
      await this.cuentaPorCobrarService.registrarAbono({
        cuenta,
        monto: valor.monto,
        metodoPago: valor.metodoPago,
        turnoCajaId: turno.id,
        usuarioId: usuario.id,
        notas: valor.notas || null,
        claveOperacion: this.claveOperacionAbono ?? (this.claveOperacionAbono = crypto.randomUUID()),
      });
      this.toast.exito('Abono registrado.');
      this.cerrarAbono();
      this.cargar(true);
      this.cargarResumen();
    } catch (e) {
      // Error de validación local (Error) o rechazo de PostgreSQL (objeto con
      // code/message: sobrepago, cuenta no pendiente, turno cerrado…).
      if (e instanceof Error && !('code' in e)) this.toast.advertencia(e.message);
      else if (e && typeof e === 'object' && 'message' in e) this.toast.advertencia(String((e as { message: unknown }).message));
    } finally {
      this.guardandoAbono.set(false);
    }
  }

  /** Alt+B = Buscar, Alt+L = Limpiar filtros (sin modal abierto). */
  @HostListener('keydown', ['$event'])
  protected onAtajoTeclado(evento: KeyboardEvent): void {
    if (!evento.altKey || evento.ctrlKey || evento.metaKey || this.cuentaAbonar()) return;
    const tecla = evento.key.toLowerCase();
    if (tecla === 'b') {
      evento.preventDefault();
      void this.buscar();
    } else if (tecla === 'l') {
      evento.preventDefault();
      this.limpiarFiltros();
    }
  }
}
