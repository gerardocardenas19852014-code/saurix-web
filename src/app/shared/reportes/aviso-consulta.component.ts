import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** 058 — aviso único: se guardó algo después de la consulta que se está viendo. Nunca consulta solo. */
@Component({
  selector: 'app-aviso-consulta',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (ver()) {<p role="status" data-desactualizada>Hubo operaciones después de esta consulta. Presiona Buscar para actualizarla.</p>}`,
  styles: `p { margin: 10px 0; padding: 9px 12px; border-radius: 8px; font-size: 13px; color: var(--text-strong); background: var(--amber-soft); border: 1px solid var(--amber); }`,
})
export class AvisoConsultaComponent { readonly ver = input.required<boolean>(); }
