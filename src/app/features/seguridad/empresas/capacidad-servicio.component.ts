import { ChangeDetectionStrategy, Component, OnInit, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SupabaseService } from '../../../core/services/supabase.service';
import { ToastService } from '../../../shared/services/toast.service';
import { mensajeErrorClientes } from '../../clientes/servicios/clientes-errores';

/** Resumen global del servidor (`seguridad.fn_almacenamiento_proyecto`, script 153). */
export interface ResumenCapacidadServicio {
  capacidad_bytes: number | null;
  margen_bytes: number;
  operativa_bytes: number | null;
  otros_buckets_bytes: number;
  ocupado_bytes: number;
  disponible_operativo_bytes: number | null;
  asignado_logico_bytes: number;
  empresas_con_cuota: number;
  diferencia_asignado_operativo_bytes: number | null;
  sobreasignacion: boolean | null;
  porcentaje: number | null;
  fecha_conciliacion: string | null;
  fecha_modificacion: string;
  diferencia_contadores_storage_bytes?: number;
}

/** El proveedor mide en unidades decimales (1 GB = 10^9 bytes); las cuotas de empresa usan MiB (2^20). */
export function bytesDecimales(b: number | null | undefined): string {
  if (b === null || b === undefined) return '—';
  const abs = Math.abs(b);
  const signo = b < 0 ? '−' : '';
  if (abs >= 1e9) return `${signo}${(abs / 1e9).toLocaleString('es-MX', { maximumFractionDigits: 3 })} GB`;
  if (abs >= 1e6) return `${signo}${(abs / 1e6).toLocaleString('es-MX', { maximumFractionDigits: 1 })} MB`;
  return `${signo}${Math.ceil(abs / 1e3).toLocaleString('es-MX')} KB`;
}

/**
 * Mandato 91.4.3.9 (196, 200) — capacidad FÍSICA del servicio, solo para el administrador global.
 * El servidor es la autoridad (`seguridad.fn_almacenamiento_proyecto*` exige administrador global); si responde
 * SIN_PERMISO el bloque no se muestra. Se consulta al abrir la pestaña, nunca de forma periódica.
 */
@Component({
  selector: 'app-capacidad-servicio',
  standalone: true,
  imports: [FormsModule],
  template: `
    @if (visible()) {
      <section class="cs" aria-label="Capacidad física del servicio">
        <header class="cs-cab">
          <strong>{{ compacto() ? 'Cuotas asignadas y ajustes' : 'Capacidad física del servicio' }}</strong>
          <span class="hint">Todas las empresas · solo administradores globales</span>
        </header>
        @if (r(); as x) {
          <div class="cs-grid" role="status">
            @if (!compacto()) {<span>Configurada <b>{{ d(x.capacidad_bytes) }}</b></span>
            <span>Margen de seguridad <b>{{ d(x.margen_bytes) }}</b></span>
            <span>Operativa <b>{{ d(x.operativa_bytes) }}</b></span>
            <span>Consumo conocido <b>{{ d(x.ocupado_bytes) }}</b>@if (x.porcentaje !== null) { ({{ x.porcentaje }} %)}</span>
            <span>Disponible <b>{{ d(x.disponible_operativo_bytes) }}</b></span>
            <span>Archivos que no son documentos <b>{{ d(x.otros_buckets_bytes) }}</b></span>}
            <span>Cuotas asignadas <b>{{ d(x.asignado_logico_bytes) }}</b> · {{ x.empresas_con_cuota }} empresas</span>
            <span [class.cs-alerta]="x.sobreasignacion">
              Asignado − operativa <b>{{ d(x.diferencia_asignado_operativo_bytes) }}</b>
            </span>
          </div>
          @if (x.sobreasignacion) {
            <p class="cs-nota">Las cuotas asignadas superan la capacidad operativa. Una cuota es un tope por empresa, no espacio reservado: cuando el servicio se llene, se rechazarán nuevas cargas aunque la empresa tenga cuota disponible.</p>
          }
          <div class="edit-form cs-form">
            <label>Capacidad configurada (GB)
              <input type="number" min="0.11" step="0.001" placeholder="Sin control" [ngModel]="capGb()" (ngModelChange)="capGb.set($event)" />
            </label>
            <label>Margen de seguridad (MB)
              <input type="number" min="0" step="1" [ngModel]="margenMb()" (ngModelChange)="margenMb.set($event)" />
            </label>
            <div class="cs-acciones">
              <button type="button" class="btn-primary small" [disabled]="ocupado()" (click)="guardar()">Guardar capacidad</button>
              <button type="button" class="btn-secondary small" [disabled]="ocupado()" (click)="conciliar()">Conciliar con los archivos</button>
            </div>
          </div>
          @if (x.diferencia_contadores_storage_bytes !== undefined) {
            <small class="hint">Conciliación: diferencia entre los contadores y los archivos guardados {{ d(x.diferencia_contadores_storage_bytes) }}. La conciliación solo informa; no elimina archivos.</small>
          }
        } @else {
          <p class="empty">Cargando…</p>
        }
      </section>
    }
  `,
  styles: [`
    .cs { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; }
    .cs-cab { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; }
    .cs-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 4px 14px; font-size: 13px; }
    .cs-alerta { color: var(--amber-texto); }
    .cs-nota { margin: 0; font-size: 13px; }
    .cs-form { max-width: none; display: grid; grid-template-columns: repeat(2, minmax(150px, 220px)) 1fr; gap: 8px 14px; align-items: end; }
    .cs-acciones { display: flex; flex-wrap: wrap; gap: 6px; }
    @media (max-width: 640px) { .cs-form { grid-template-columns: 1fr; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CapacidadServicioComponent implements OnInit {
  private readonly sb = inject(SupabaseService).cliente;
  private readonly toast = inject(ToastService);
  /** 012: dentro de «Capacidad y límites» las cifras ya están arriba; aquí solo quedan las cuotas y los controles. */
  readonly compacto = input(false);
  readonly cambio = output<void>();
  protected readonly visible = signal(true);
  protected readonly ocupado = signal(false);
  protected readonly r = signal<ResumenCapacidadServicio | null>(null);
  protected readonly capGb = signal<number | null>(null);
  protected readonly margenMb = signal<number>(100);
  protected d = bytesDecimales;

  ngOnInit(): void {
    void this.cargar();
  }

  private aplicar(x: ResumenCapacidadServicio): void {
    this.r.set(x);
    this.capGb.set(x.capacidad_bytes === null ? null : x.capacidad_bytes / 1e9);
    this.margenMb.set(Math.round(x.margen_bytes / 1e6));
  }

  private async cargar(): Promise<void> {
    const { data, error } = await this.sb.schema('seguridad').rpc('fn_almacenamiento_proyecto', {}, { get: true });
    if (error) {
      // Sin permiso (no es administrador global) o servidor sin el control: el bloque no se muestra.
      this.visible.set(false);
      return;
    }
    this.aplicar(data as ResumenCapacidadServicio);
  }

  protected async guardar(): Promise<void> {
    const gb = this.capGb();
    const cap = gb === null || (gb as unknown) === '' ? null : Math.round(Number(gb) * 1e9);
    const margen = Math.round(Number(this.margenMb()) * 1e6);
    if (cap !== null && (!Number.isFinite(cap) || cap < 104857600)) return void this.toast.error('La capacidad debe ser de al menos 0.11 GB, o vacía para no controlar.');
    if (!Number.isFinite(margen) || margen < 0 || (cap !== null && margen >= cap)) return void this.toast.error('El margen debe ser menor que la capacidad.');
    this.ocupado.set(true);
    const { data, error } = await this.sb.schema('seguridad').rpc('fn_almacenamiento_proyecto_configurar', {
      p_capacidad_bytes: cap, p_margen_bytes: margen, p_fecha_modificacion: this.r()?.fecha_modificacion ?? null,
    });
    this.ocupado.set(false);
    if (error) {
      this.toast.error(mensajeErrorClientes(error));
      if (/CONFLICTO_CONCURRENCIA/.test(error.message)) void this.cargar();
      return;
    }
    this.aplicar(data as ResumenCapacidadServicio);
    this.cambio.emit();
    this.toast.exito('Capacidad del servicio guardada.');
  }

  protected async conciliar(): Promise<void> {
    this.ocupado.set(true);
    const { data, error } = await this.sb.schema('seguridad').rpc('fn_almacenamiento_proyecto_conciliar', {});
    this.ocupado.set(false);
    if (error) return void this.toast.error(mensajeErrorClientes(error));
    this.aplicar(data as ResumenCapacidadServicio);
    this.cambio.emit();
  }
}
