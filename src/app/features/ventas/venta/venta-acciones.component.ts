import { ChangeDetectionStrategy, Component, HostListener, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { DataClientService } from '../../../core/services/data-client.service';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { AuthService } from '../../../core/services/auth.service';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ToastService } from '../../../shared/services/toast.service';
import { imprimirHtml } from '../../../shared/utils/imprimir.util';
import { MetodoPago, METODOS_PAGO, Venta, VentaItem, VentaPago } from './venta.model';
import { VentaService } from './venta.service';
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
import { MotivosService } from '../../../shared/motivos/motivos.service';
import { MotivoElegido, SelectorMotivoComponent, faltaMotivo } from '../../../shared/motivos/selector-motivo.component';
import { VentaResumenComponent } from './venta-resumen.component';

/**
 * 059 — ficha de una venta CON sus acciones (cancelar, devolver, imprimir ticket). La abre el Historial de ventas; los demás
 * reportes usan VentaConsultaComponent, de solo consulta. Es el mismo código que estaba en la ventana del Historial.
 */
@Component({
  selector: 'app-venta-acciones',
  standalone: true,
  imports: [ReactiveFormsModule, ConfirmDialogComponent, SelectorMotivoComponent, VentaResumenComponent],
  templateUrl: './venta-acciones.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VentaAccionesComponent implements OnInit {
  readonly ventaId = input.required<number>();
  readonly clienteNombre = input('—');
  readonly vendedorNombre = input('—');
  readonly cerrar = output<void>();
  /** Se canceló o se devolvió: quien la abrió vuelve a consultar. */
  readonly cambio = output<void>();
  protected readonly sinAcceso = signal(false);

  private readonly data = inject(DataClientService);
  private readonly ventaService = inject(VentaService);
  private readonly devolucionService = inject(DevolucionService);
  private readonly cuentaPorCobrarService = inject(CuentaPorCobrarService);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder);
  protected readonly toast = inject(ToastService);
  protected readonly formatMoneda = formatMoneda;
  protected readonly metodosPago = METODOS_PAGO;

  protected readonly ventaDetalle = signal<Venta | null>(null);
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

  async ngOnInit(): Promise<void> {
    this.cargandoDetalle.set(true);
    try {
      const venta = await firstValueFrom(this.data.getById<Venta>('Venta', this.ventaId()));
      if (!venta) { this.sinAcceso.set(true); return; }
      this.ventaDetalle.set(venta);
      await this.cargarDetalle(venta);
    } catch { if (!this.ventaDetalle()) this.sinAcceso.set(true); } finally { this.cargandoDetalle.set(false); }
  }

  @HostListener('document:keydown.escape') protected escape(): void {
    if (this.guardandoDevolucion() || this.cancelando()) return;
    if (this.ventaACancelar()) this.ventaACancelar.set(null); else if (this.modalDevolucionAbierto()) this.cerrarDevolucion(); else this.cerrar.emit();
  }

  /** Separado para poder refrescar el detalle (p.ej. justo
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
      this.cambio.emit();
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
      this.cambio.emit();
    } catch (error) {
      this.ventaACancelar.set(null);
      this.toast.error(error instanceof Error ? error.message : 'No se pudo cancelar la venta.');
    } finally {
      this.cancelando.set(false);
    }
  }

  imprimirTicket(venta: Venta, items: VentaItem[], pagos: VentaPago[]): void {
    const cuerpo = construirTicketHtml({
      venta,
      items,
      pagos,
      clienteNombre: this.clienteNombre(),
      cajeroNombre: this.vendedorNombre(),
    });
    try {
      imprimirHtml(`Ticket ${venta.folio}`, cuerpo, estiloTicket('80mm'));
    } catch {
      this.toast.error('No se pudo preparar la impresión del ticket.');
    }
  }
}
