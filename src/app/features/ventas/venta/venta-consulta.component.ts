import { ChangeDetectionStrategy, Component, HostListener, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DataClientService } from '../../../core/services/data-client.service';
import { Devolucion, DevolucionItem } from '../devolucion/devolucion.model';
import { etiquetaEstadoVenta, redondear } from '../ventas.util';
import { formatearFechaHoraComercial } from '../../../shared/utils/dia-comercial.util';
import { VentaResumenComponent } from './venta-resumen.component';
import { Venta, VentaItem, VentaPago } from './venta.model';

/** 026 — ficha de una venta en solo consulta, para abrirla desde un reporte. No ofrece cancelar, devolver ni editar; el servidor decide qué ventas puede ver el usuario. */
@Component({
  selector: 'app-venta-consulta',
  standalone: true,
  imports: [VentaResumenComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="modal-overlay show" (click)="cerrar.emit()">
      <div class="modal-box" role="dialog" aria-modal="true" aria-label="Venta" style="max-width: 640px; width: 94%;" (click)="$event.stopPropagation()">
        @if (venta(); as v) {
          <div class="page-header" style="margin-bottom: 12px;">
            <h3>Venta {{ v.folio }}</h3>
            <span class="grid-badge" [class]="v.estado === 'Completada' && devuelto() < v.total ? 'grid-badge-success' : 'grid-badge-muted'">{{ estado() }}</span>
          </div>
          <p class="hint" style="margin-top:-6px;">{{ fecha(v.fecha) }} · {{ cliente() }}</p>
          <app-venta-resumen [venta]="v" [items]="items()" [pagos]="pagos()" [devoluciones]="devoluciones()" />
        } @else {
          <p class="empty" role="status">{{ error() ? 'No se pudo abrir la venta, o no tienes acceso a ella.' : 'Cargando…' }}</p>
        }
        <div class="modal-actions"><button type="button" class="btn-secondary" data-cerrar-venta (click)="cerrar.emit()">{{ textoCerrar() }}</button></div>
      </div>
    </div>
  `,
})
export class VentaConsultaComponent implements OnInit {
  private readonly data = inject(DataClientService);
  readonly ventaId = input.required<number>();
  readonly textoCerrar = input('Volver al reporte');
  readonly cerrar = output<void>();
  protected readonly venta = signal<Venta | null>(null);
  protected readonly items = signal<VentaItem[]>([]);
  protected readonly pagos = signal<VentaPago[]>([]);
  protected readonly devoluciones = signal<DevolucionItem[]>([]);
  protected readonly cliente = signal('—');
  protected readonly error = signal(false);
  protected readonly fecha = formatearFechaHoraComercial;
  protected readonly devuelto = computed(() => redondear(this.devoluciones().reduce((a, d) => a + d.subtotal, 0)));
  protected readonly estado = computed(() => { const v = this.venta(); return v ? etiquetaEstadoVenta(v.estado, v.total, this.devuelto()) : ''; });

  async ngOnInit(): Promise<void> {
    const id = this.ventaId();
    try {
      const [venta, items, pagos, devs] = await Promise.all([
        firstValueFrom(this.data.getById<Venta>('Venta', id)), firstValueFrom(this.data.list<VentaItem>('VentaItem', { ventaId: id })),
        firstValueFrom(this.data.list<VentaPago>('VentaPago', { ventaId: id })), firstValueFrom(this.data.list<Devolucion>('Devolucion', { ventaId: id })),
      ]);
      if (!venta) throw new Error('sin acceso');
      this.items.set(items); this.pagos.set(pagos);
      const [cli, ...dev] = await Promise.all([
        firstValueFrom(this.data.listarPagina<{ nombre: string }>('Cliente', { id: [venta.clienteId] }, 0, 1, undefined, { columnas: ['id', 'nombre'], conteo: 'ninguno' })).then((r) => r.filas[0]?.nombre ?? '—'),
        ...devs.map((d) => firstValueFrom(this.data.list<DevolucionItem>('DevolucionItem', { devolucionId: d.id }))),
      ]);
      this.cliente.set(cli as string); this.devoluciones.set((dev as DevolucionItem[][]).flat()); this.venta.set(venta);
    } catch { this.error.set(true); }
  }
  @HostListener('document:keydown.escape') protected escape(): void { this.cerrar.emit(); }
}
