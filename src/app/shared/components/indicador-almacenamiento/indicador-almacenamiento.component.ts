import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Mandato 91.4.3.5 (146–148) — resumen del servidor (`privado.fn_almacenamiento_resumen`). Solo presenta datos: nunca
 *  recorre documentos ni objetos de Storage; el contador lo mantiene el servidor. */
export interface ResumenAlmacenamiento {
  cuota_bytes: number | null;
  cuota_origen: 'empresa' | 'global' | null;
  ocupado_bytes: number;
  reservado_bytes: number;
  confirmado_bytes: number;
  disponible_bytes: number | null;
  porcentaje: number | null;
  documentos: number;
  pendientes: number;
  estado: 'sin_configurar' | 'normal' | 'advertencia' | 'lleno' | 'excedida';
  fecha_cuota: string | null;
}

/** 012 — unidades binarias con su nombre correcto: 1 MiB = 1,048,576 bytes (lo que Windows muestra como «MB»). Las cuotas se asignan así.
 *  Los límites del proveedor son decimales y usan `bytesDecimales` (1 MB = 1,000,000 bytes). */
export function bytesLegibles(b: number | null | undefined): string {
  if (b === null || b === undefined) return '—';
  if (b < 1024 * 1024) return `${Math.ceil(b / 1024).toLocaleString('es-MX')} KiB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toLocaleString('es-MX', { maximumFractionDigits: 1 })} MiB`;
  return `${(b / 1024 / 1024 / 1024).toLocaleString('es-MX', { maximumFractionDigits: 2 })} GiB`;
}

/** true cuando el servidor ya no acepta nuevas cargas (consultar, descargar y eliminar siguen permitidos). */
export const sinEspacio = (r: ResumenAlmacenamiento | null | undefined) => r?.estado === 'lleno' || r?.estado === 'excedida';

/** Indicador compacto y reutilizable (Documentos de clientes, Seguridad › Empresas y futuros módulos — SAURIX-DOC-001). */
@Component({
  selector: 'app-indicador-almacenamiento',
  standalone: true,
  template: `
    @if (resumen(); as r) {
      <div class="ia" [class.ia-advertencia]="r.estado === 'advertencia'" [class.ia-lleno]="r.estado === 'lleno' || r.estado === 'excedida'" role="status">
        <div class="ia-cabecera">
          <strong>{{ titulo() }}</strong>
          @if (r.estado === 'sin_configurar') {
            <span class="ia-dato">Capacidad no configurada · usados {{ b(r.ocupado_bytes) }}</span>
          } @else {
            <span class="ia-dato">{{ b(r.ocupado_bytes) }} de {{ b(r.cuota_bytes) }} ({{ r.porcentaje }}%)</span>
          }
        </div>
        @if (r.estado !== 'sin_configurar') {
          <div class="ia-barra" aria-hidden="true"><span [style.width.%]="ancho()"></span></div>
        }
        @if (detalle()) {
          <dl class="ia-detalle">
            <div><dt>Capacidad asignada</dt><dd>{{ r.cuota_bytes === null ? 'No configurada' : b(r.cuota_bytes) }}</dd></div>
            <div><dt>Confirmado</dt><dd>{{ b(r.confirmado_bytes) }}</dd></div>
            <div><dt>Reservado por cargas en curso</dt><dd>{{ b(r.reservado_bytes) }}</dd></div>
            <div><dt>Disponible</dt><dd>{{ r.disponible_bytes === null ? '—' : b(r.disponible_bytes) }}</dd></div>
            <div><dt>Documentos</dt><dd>{{ r.documentos.toLocaleString('es-MX') }}</dd></div>
          </dl>
        }
        @if (r.estado === 'advertencia') {
          <p class="ia-aviso">Estás utilizando el {{ r.porcentaje }}% de tu espacio de almacenamiento.</p>
        } @else if (r.estado === 'lleno') {
          <p class="ia-aviso">Se alcanzó la capacidad de almacenamiento. Puedes consultar, descargar y eliminar documentos.</p>
        } @else if (r.estado === 'excedida') {
          <p class="ia-aviso">El espacio utilizado supera la capacidad asignada. No se pueden agregar documentos; los existentes se conservan.</p>
        }
      </div>
    }
  `,
  styles: [`
    .ia { display: flex; flex-direction: column; gap: 6px; padding: 8px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--paper-raised); font-size: 13px; }
    .ia-cabecera { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; }
    .ia-cabecera strong { font-family: 'Montserrat', sans-serif; color: var(--heading-navy); font-size: 13px; }
    .ia-dato { color: var(--ink-soft); font-variant-numeric: tabular-nums; }
    .ia-barra { height: 6px; border-radius: 3px; background: var(--line); overflow: hidden; }
    .ia-barra span { display: block; height: 100%; background: var(--heading-navy); border-radius: 3px; }
    .ia-advertencia .ia-barra span { background: var(--amber); }
    .ia-lleno .ia-barra span { background: var(--danger, #b42318); }
    .ia-aviso { margin: 0; color: var(--text-strong); }
    .ia-detalle { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 6px 16px; margin: 4px 0 0; }
    .ia-detalle dt { font-size: 11.5px; color: var(--ink-soft); }
    .ia-detalle dd { margin: 0; font-variant-numeric: tabular-nums; color: var(--text-strong); }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IndicadorAlmacenamientoComponent {
  readonly resumen = input<ResumenAlmacenamiento | null>(null);
  readonly titulo = input('Almacenamiento de documentos');
  readonly detalle = input(false);
  protected readonly ancho = computed(() => Math.min(100, Math.max(0, this.resumen()?.porcentaje ?? 0)));
  protected b = bytesLegibles;
}
