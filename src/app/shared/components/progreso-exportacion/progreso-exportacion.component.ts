import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ExportacionLotes } from '../../utils/exportacion-lotes';

/** Mandato 90.5 — indicador "Exportando N de M · Cancelar" para
 *  ExportacionLotes. Solo se muestra mientras hay una exportación activa.
 *  Mandato 90.6 (SAURIX-EXP-001): al terminar SIN archivo muestra el motivo
 *  (cancelada por el usuario, o error de red/sesión/servidor) — nunca se
 *  descarga un archivo incompleto. */
@Component({
  selector: 'app-progreso-exportacion',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (control().activa()) {
      <div class="hint progreso-exportacion" role="status" aria-live="polite">
        Exportando {{ control().procesadas() }}{{ control().total() ? ' de ' + control().total() : '' }} registros…
        <button type="button" class="btn-secondary small" (click)="control().cancelar()">Cancelar</button>
      </div>
    } @else if (control().resultado(); as r) {
      <div class="hint progreso-exportacion" [class.form-error]="r.tipo === 'error'" role="status" aria-live="polite">
        {{ r.texto }}
        <button type="button" class="btn-secondary small" aria-label="Cerrar aviso" (click)="control().descartarResultado()">✕</button>
      </div>
    }
  `,
  styles: [
    `.progreso-exportacion { display:flex; align-items:center; gap:10px; margin: -8px 0 12px; }`,
  ],
})
export class ProgresoExportacionComponent {
  readonly control = input.required<ExportacionLotes>();
}
