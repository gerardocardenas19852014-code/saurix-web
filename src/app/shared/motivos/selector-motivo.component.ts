import { ChangeDetectionStrategy, Component, computed, effect, inject, input, model } from '@angular/core';
import { EntidadMotivo, MotivosService } from './motivos.service';

export interface MotivoElegido { motivoId: number | null; observacion: string }

/** 020/021 — motivo del catálogo y observación (obligatoria solo si el motivo la pide). Lo usan cancelación y salidas. */
@Component({
  selector: 'app-selector-motivo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `:host { display: contents; }`,
  template: `
    <label class="full-span">
      {{ etiqueta() }}
      <select [value]="valor().motivoId ?? ''" (change)="cambiar({ motivoId: +$any($event.target).value || null })">
        <option value="">Elige un motivo…</option>
        @for (m of motivos(); track m.id) {<option [value]="m.id" [selected]="m.id === valor().motivoId">{{ m.nombre }}</option>}
      </select>
    </label>
    <label class="full-span">
      Observación {{ exigeObservacion() ? '' : '(opcional)' }}
      <input type="text" maxlength="500" [value]="valor().observacion" (input)="cambiar({ observacion: $any($event.target).value })" [placeholder]="exigeObservacion() ? 'Explica qué pasó' : ''" />
    </label>
  `,
})
export class SelectorMotivoComponent {
  private readonly servicio = inject(MotivosService);
  readonly entidad = input.required<EntidadMotivo>();
  readonly etiqueta = input('Motivo');
  readonly valor = model<MotivoElegido>({ motivoId: null, observacion: '' });
  protected readonly motivos = computed(() => this.servicio.activos(this.entidad()));
  protected readonly exigeObservacion = computed(() => this.motivos().find((m) => m.id === this.valor().motivoId)?.requiereObservacion === true);
  constructor() { effect(() => void this.servicio.cargar(this.entidad()).catch(() => undefined)); }
  protected cambiar(c: Partial<MotivoElegido>): void { this.valor.update((v) => ({ ...v, ...c })); }
}

/** Qué falta para continuar; null si está completo. El servidor valida lo mismo. */
export function faltaMotivo(v: MotivoElegido, motivos: { id: number; requiereObservacion: boolean }[]): string | null {
  const m = motivos.find((x) => x.id === v.motivoId);
  if (!m) return 'Elige el motivo.';
  if (m.requiereObservacion && v.observacion.trim().length < 3) return 'Escribe la observación: este motivo la necesita.';
  return null;
}
