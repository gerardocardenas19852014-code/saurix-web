import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ICONOS, NombreIcono } from './iconos';

/** Icono vectorial de línea. Decorativo: el nombre accesible lo pone el botón o enlace que lo contiene. Mide 1em. */
@Component({
  selector: 'app-icono',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" [attr.stroke-width]="grosor()" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">@for (d of trazos(); track $index) {<path [attr.d]="d" />}</svg>`,
  styles: `:host { display: inline-flex; flex: 0 0 auto; width: 1em; height: 1em; } svg { width: 100%; height: 100%; display: block; } :host(.relleno) svg { fill: currentColor; }`,
})
export class IconoComponent {
  readonly nombre = input.required<NombreIcono>();
  readonly grosor = input(2);
  protected readonly trazos = computed<readonly string[]>(() => ICONOS[this.nombre()]);
}
