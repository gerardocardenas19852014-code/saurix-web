import { ChangeDetectionStrategy, Component, OnInit, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { DataClientService } from '../../../core/services/data-client.service';
import { Cotizacion } from '../cotizacion/cotizacion.model';
import { Venta } from './venta.model';

/** 018 — «Origen: Cotización COT-0002» en el detalle de una venta, con acceso al documento. Las reglas de acceso del servidor
 *  deciden si el usuario puede verlo; en las demás ventas no muestra ni consulta nada. */
@Component({
  selector: 'app-venta-origen',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (cotizacion(); as c) {
    <p class="hint">Origen: Cotización {{ c.folio }} · <a routerLink="/ventas/cotizaciones" [queryParams]="{ cotizacion: c.id }">Ver cotización</a></p>
  }`,
})
export class VentaOrigenComponent implements OnInit {
  readonly venta = input.required<Venta>();
  private readonly data = inject(DataClientService);
  protected readonly cotizacion = signal<Pick<Cotizacion, 'id' | 'folio'> | null>(null);

  async ngOnInit(): Promise<void> {
    const v = this.venta();
    if (!/cotizaci[oó]n/i.test(`${v.canal ?? ''} ${v.notas ?? ''}`)) return;
    try {
      const r = await firstValueFrom(this.data.listarPagina<Cotizacion>('Cotizacion', { ventaConvertidaId: v.id }, 0, 1, undefined, { columnas: ['id', 'folio'], conteo: 'ninguno' }));
      this.cotizacion.set(r.filas[0] ?? null);
    } catch {
      // Sin acceso o sin conexión: el detalle de la venta se muestra igual.
    }
  }
}
