import { ChangeDetectionStrategy, Component, OnInit, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CapacidadServicioComponent } from './capacidad-servicio.component';
import { SupabaseService } from '../../../core/services/supabase.service';
import { ToastService } from '../../../shared/services/toast.service';
import { mensajeErrorClientes } from '../../clientes/servicios/clientes-errores';
import {
  IndicadorAlmacenamientoComponent,
  ResumenAlmacenamiento,
  bytesLegibles,
} from '../../../shared/components/indicador-almacenamiento/indicador-almacenamiento.component';

interface Reconciliacion {
  contador_bytes: number;
  calculado_bytes: number;
  storage_bytes: number;
  storage_objetos: number;
  objetos_sin_documento: number;
  documentos_sin_objeto: number;
  diferencia_bytes: number;
  corregido: boolean;
}

/**
 * Mandato 91.4.3.5 (145) — Seguridad › Empresas › pestaña «Almacenamiento» (solo administradores GLOBALES).
 * Capacidad asignada a la empresa para documentos de la infraestructura segura (hoy: documentos de clientes).
 * El servidor vuelve a exigir administrador global (`seguridad.fn_empresa_almacenamiento*`): una empresa no puede
 * ampliar su propia capacidad. Se consulta al abrir la pestaña (bajo demanda), nunca de forma periódica.
 */
@Component({
  selector: 'app-almacenamiento-empresa',
  standalone: true,
  imports: [FormsModule, IndicadorAlmacenamientoComponent, CapacidadServicioComponent],
  template: `
    <div class="ae">
      @if (!soloCapacidad()) {<p class="hint ae-alcance">
        Alcance actual: documentos de clientes. No incluye adjuntos de WikiDocs, Proyectos ni imágenes públicas de la tienda.
      </p>}
      @if (cargando()) {
        <p class="empty">Cargando…</p>
      } @else if (resumen(); as r) {
        @if (!soloCapacidad()) {<app-indicador-almacenamiento [resumen]="r" [detalle]="true" titulo="Almacenamiento de documentos" />}
        <div class="edit-form ae-form">
          <label>
            Capacidad asignada (MB)
            <input type="number" min="1" max="1048576" step="1" placeholder="Sin configurar" [ngModel]="capacidadMb()" (ngModelChange)="capacidadMb.set($event)" />
          </label>
          <div class="ae-acciones">
            <button type="button" class="btn-primary small" [disabled]="guardando()" (click)="guardar()">Guardar capacidad</button>
            <button type="button" class="btn-secondary small" [disabled]="guardando()" (click)="capacidadMb.set(null)">Dejar sin configurar</button>
            <button type="button" class="btn-secondary small" [disabled]="guardando()" (click)="reconciliar(false)">Revisar contador</button>
          </div>
          <small class="hint">
            Reducir la capacidad por debajo del uso no elimina documentos: solo impide nuevas cargas hasta liberar espacio.
          </small>
        </div>
        @if (revision(); as v) {
          <div class="ae-revision" role="status">
            <span>Contador: {{ b(v.contador_bytes) }} · Calculado: {{ b(v.calculado_bytes) }} · Storage: {{ b(v.storage_bytes) }} ({{ v.storage_objetos }} objetos)</span>
            <span>Objetos sin documento: {{ v.objetos_sin_documento }} · Documentos sin archivo: {{ v.documentos_sin_objeto }}</span>
            @if (v.diferencia_bytes !== 0 && !v.corregido) {
              <button type="button" class="btn-secondary small" [disabled]="guardando()" (click)="reconciliar(true)">Corregir contador</button>
            } @else {
              <span>{{ v.corregido ? 'Contador corregido.' : 'El contador coincide con los documentos.' }}</span>
            }
          </div>
        }
      }
      @if (!soloCapacidad()) {<app-capacidad-servicio />}
    </div>
  `,
  styles: [`
    .ae { display: flex; flex-direction: column; gap: 12px; }
    .ae-alcance { margin: 0; }
    .ae-form { max-width: none; display: grid; grid-template-columns: minmax(160px, 240px) 1fr; gap: 8px 14px; align-items: end; }
    .ae-form small { grid-column: 1 / -1; }
    .ae-acciones { display: flex; flex-wrap: wrap; gap: 6px; }
    .ae-revision { display: flex; flex-direction: column; gap: 4px; font-size: 13px; padding: 8px 12px; border: 1px dashed var(--line); border-radius: 8px; }
    @media (max-width: 560px) { .ae-form { grid-template-columns: 1fr; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AlmacenamientoEmpresaComponent implements OnInit {
  private readonly sb = inject(SupabaseService).cliente;
  private readonly toast = inject(ToastService);
  readonly empresaId = input.required<number>();
  /** 004: dentro de «Almacenamiento y uso» solo aporta los controles de capacidad; el resumen ya está arriba. */
  readonly soloCapacidad = input(false);
  readonly cambio = output<void>();

  protected readonly cargando = signal(true);
  protected readonly guardando = signal(false);
  protected readonly resumen = signal<ResumenAlmacenamiento | null>(null);
  protected readonly capacidadMb = signal<number | null>(null);
  protected readonly revision = signal<Reconciliacion | null>(null);
  protected b = bytesLegibles;

  ngOnInit(): void {
    void this.cargar();
  }

  private aplicar(r: ResumenAlmacenamiento): void {
    this.resumen.set(r);
    this.capacidadMb.set(r.cuota_origen === 'empresa' && r.cuota_bytes ? Math.round(r.cuota_bytes / 1048576) : null);
  }

  private async cargar(): Promise<void> {
    this.cargando.set(true);
    const { data, error } = await this.sb.schema('seguridad').rpc('fn_empresa_almacenamiento', { p_empresa_id: this.empresaId() }, { get: true });
    this.cargando.set(false);
    if (error) return void this.toast.error(mensajeErrorClientes(error));
    this.aplicar(data as ResumenAlmacenamiento);
  }

  protected async guardar(): Promise<void> {
    const mb = this.capacidadMb();
    if (mb !== null && (!Number.isInteger(Number(mb)) || mb < 1 || mb > 1048576)) {
      this.toast.error('La capacidad debe estar entre 1 MB y 1 TB, o vacía para dejarla sin configurar.');
      return;
    }
    this.guardando.set(true);
    const { data, error } = await this.sb.schema('seguridad').rpc('fn_empresa_almacenamiento_configurar', {
      p_empresa_id: this.empresaId(),
      p_cuota_mb: mb === null ? null : Number(mb),
      p_fecha_cuota: this.resumen()?.fecha_cuota ?? null, // concurrencia optimista entre administradores
    });
    this.guardando.set(false);
    if (error) {
      this.toast.error(mensajeErrorClientes(error));
      if (/CONFLICTO_CONCURRENCIA/.test(error.message)) void this.cargar();
      return;
    }
    this.aplicar(data as ResumenAlmacenamiento);
    this.cambio.emit();
    this.toast.exito(mb === null ? 'Capacidad sin configurar.' : 'Capacidad guardada.');
  }

  protected async reconciliar(aplicar: boolean): Promise<void> {
    this.guardando.set(true);
    const { data, error } = await this.sb.schema('seguridad').rpc('fn_empresa_almacenamiento_reconciliar', { p_empresa_id: this.empresaId(), p_aplicar: aplicar });
    this.guardando.set(false);
    if (error) return void this.toast.error(mensajeErrorClientes(error));
    this.revision.set(data as Reconciliacion);
    if (aplicar) { void this.cargar(); this.cambio.emit(); }
  }
}
