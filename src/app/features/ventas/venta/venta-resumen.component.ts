import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { formatMoneda, redondear } from '../ventas.util';
import { DevolucionItem } from '../devolucion/devolucion.model';
import { Venta, VentaItem, VentaPago } from './venta.model';
import { VentaOrigenComponent } from './venta-origen.component';

/** Renglones, totales y pagos de una venta. La usan el detalle de Historial y «Ver venta» de los reportes: solo muestra. */
@Component({
  selector: 'app-venta-resumen',
  standalone: true,
  imports: [VentaOrigenComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = venta();
    <app-venta-origen [venta]="v" />
    <div class="pos-ticket-lineas" style="margin-bottom: 14px;">
      @for (item of items(); track item.id) {
        <div class="pos-ticket-item">
          <div class="pos-ticket-item-info">
            <span class="pos-ticket-item-desc">{{ item.cantidad }} x {{ item.descripcion }}</span>
            <span class="pos-ticket-item-precio">{{ formatMoneda(item.precioUnitario) }} c/u</span>
          </div>
          <span class="pos-ticket-item-subtotal">{{ formatMoneda(item.subtotal) }}</span>
        </div>
      }
    </div>
    <div class="pos-ticket-totales" style="margin-bottom: 14px;">
      @if (v.descuento > 0) {
        <div class="pos-ticket-total-linea"><span>Subtotal</span><span>{{ formatMoneda(v.subtotal) }}</span></div>
        <div class="pos-ticket-total-linea"><span>Descuento</span><span>-{{ formatMoneda(v.descuento) }}</span></div>
      }
      <div class="pos-ticket-total-linea pos-ticket-total-grande"><span>Total</span><span>{{ formatMoneda(v.total) }}</span></div>
      @if (devuelto() > 0) {
        <div class="pos-ticket-total-linea" style="color: var(--danger-texto);"><span>Devuelto</span><span>-{{ formatMoneda(devuelto()) }}</span></div>
        <div class="pos-ticket-total-linea"><span>Neto</span><span>{{ formatMoneda(v.total - devuelto()) }}</span></div>
      }
    </div>
    <p class="hint" style="margin-bottom:6px;">Pagos</p>
    <div class="pos-ticket-lineas" style="margin-bottom: 14px;">
      @for (pago of pagos(); track pago.id) {
        <div class="pos-ticket-item">
          <div class="pos-ticket-item-info">
            <span class="pos-ticket-item-desc">{{ pago.metodoPago }}</span>
            @if (pago.cambio) {<span class="pos-ticket-item-precio">Cambio: {{ formatMoneda(pago.cambio) }}</span>}
          </div>
          <span class="pos-ticket-item-subtotal">{{ formatMoneda(pago.monto) }}</span>
        </div>
      }
    </div>
  `,
})
export class VentaResumenComponent {
  readonly venta = input.required<Venta>();
  readonly items = input.required<VentaItem[]>();
  readonly pagos = input.required<VentaPago[]>();
  readonly devoluciones = input<DevolucionItem[]>([]);
  protected readonly devuelto = computed(() => redondear(this.devoluciones().reduce((a, d) => a + d.subtotal, 0)));
  protected readonly formatMoneda = formatMoneda;
}
