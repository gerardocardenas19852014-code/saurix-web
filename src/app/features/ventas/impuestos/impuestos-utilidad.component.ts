import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DataClientService } from '../../../core/services/data-client.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { mensajeMotivo } from '../../../shared/motivos/motivos.service';
import { ToastService } from '../../../shared/services/toast.service';
import { OPCIONES_IMPUESTO, textoAImpuesto } from '../../../shared/utils/impuesto.util';
import { CategoriaProducto } from '../../inventario/categorias-producto/categoria-producto.model';

interface Configuracion { separa: boolean; precios_incluyen: boolean | null; costos_incluyen: boolean | null; puede_cambiar: boolean; productos: number; sin_definir: number }

/** 038 (script 205) — decide si la utilidad se calcula sin impuestos. No cambia precios, cobros ni ventas guardadas. */
@Component({
  selector: 'app-impuestos-utilidad', standalone: true, changeDetection: ChangeDetectionStrategy.OnPush, templateUrl: './impuestos-utilidad.component.html',
  styles: [`.imp-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; align-items: start; } fieldset { border: 1px solid var(--line); border-radius: 10px; padding: 8px 14px 12px; margin: 12px 0 0; }
    legend { font-weight: 600; font-size: 14px; padding: 0 6px; } fieldset label { display: flex; gap: 8px; align-items: center; min-height: 34px; } .imp-asignar { display: grid; gap: 12px; } .imp-asignar label { display: flex; flex-direction: column; gap: 4px; } .imp-asignar label.checkbox-inline { flex-direction: row; }`],
})
export class ImpuestosUtilidadComponent implements OnInit, OnDestroy {
  private readonly sb = inject(SupabaseService).cliente;
  private readonly data = inject(DataClientService);
  private readonly toast = inject(ToastService);
  protected readonly opciones = OPCIONES_IMPUESTO.filter((o) => o.valor);
  protected readonly guardada = signal<Configuracion | null>(null);
  protected readonly separa = signal(false);
  protected readonly precios = signal<boolean | null>(null);
  protected readonly costos = signal<boolean | null>(null);
  protected readonly categorias = signal<CategoriaProducto[]>([]);
  protected readonly impuesto = signal('');
  protected readonly categoria = signal(0);
  protected readonly soloSinDefinir = signal(true);
  protected readonly confirmar = signal(false);
  protected readonly ocupado = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly puede = computed(() => this.guardada()?.puede_cambiar === true);
  protected readonly cambios = computed(() => { const g = this.guardada(); return !!g && (g.separa !== this.separa() || g.precios_incluyen !== this.precios() || g.costos_incluyen !== this.costos()); });
  protected readonly etiquetaImpuesto = computed(() => this.opciones.find((o) => o.valor === this.impuesto())?.etiqueta ?? '');
  protected readonly etiquetaCategoria = computed(() => (this.categoria() ? `los productos de «${this.categorias().find((c) => c.id === this.categoria())?.nombre ?? ''}»` : 'todos los productos'));

  ngOnInit(): void { document.documentElement.setAttribute('data-wide', 'grid'); void this.cargar(); }
  ngOnDestroy(): void { document.documentElement.removeAttribute('data-wide'); }

  protected async cargar(): Promise<void> {
    this.error.set(null);
    const { data, error } = await this.sb.schema('ventas').rpc('fn_impuestos_configuracion');
    if (error) { this.error.set(mensajeMotivo(error, 'No se pudo leer la configuración.')); return; }
    this.aplicar(data as Configuracion);
    if (this.puede() && !this.categorias().length) this.categorias.set(await firstValueFrom(this.data.list<CategoriaProducto>('CategoriaProducto', { activo: true })).catch(() => []));
  }
  private aplicar(c: Configuracion): void { this.guardada.set(c); this.separa.set(c.separa); this.precios.set(c.precios_incluyen); this.costos.set(c.costos_incluyen); }

  protected async guardar(): Promise<void> {
    if (this.ocupado()) return;
    if (this.separa() && (this.precios() === null || this.costos() === null)) { this.toast.advertencia('Indica si tus precios y tus costos incluyen el impuesto.'); return; }
    this.ocupado.set(true);
    const { data, error } = await this.sb.schema('ventas').rpc('fn_impuestos_configurar', { p_separa: this.separa(), p_precios_incluyen: this.precios(), p_costos_incluyen: this.costos() });
    this.ocupado.set(false);
    if (error) { this.toast.error(mensajeMotivo(error, 'No se pudo guardar.')); return; }
    this.aplicar(data as Configuracion);
    this.toast.exito(this.separa() ? 'Listo: las ventas nuevas entran en la utilidad sin impuestos.' : 'Configuración guardada.');
  }

  protected async asignar(): Promise<void> {
    if (this.ocupado() || !this.impuesto()) return;
    const i = textoAImpuesto(this.impuesto());
    this.ocupado.set(true);
    const { data, error } = await this.sb.schema('ventas').rpc('fn_impuestos_asignar', { p_tratamiento: i.impuestoTratamiento, p_tasa: i.impuestoTasa, p_categoria_id: this.categoria() || null, p_solo_sin_definir: this.soloSinDefinir() });
    this.ocupado.set(false); this.confirmar.set(false);
    if (error) { this.toast.error(mensajeMotivo(error, 'No se pudo asignar.')); return; }
    this.toast.exito(`${data} producto${data === 1 ? '' : 's'} con ${this.etiquetaImpuesto()}.`);
    await this.cargar();
  }
}
