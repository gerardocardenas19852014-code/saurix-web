import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, inject, input, signal, viewChild } from '@angular/core';

/** 017 — descripción de la tarjeta: tres líneas y «Ver más» solo cuando de verdad no cabe. Es un componente aparte para que
 *  abrirla o cerrarla repinte esa tarjeta y no todo el catálogo; la altura de la fila la ajusta el CSS. */
@Component({
  selector: 'app-descripcion-producto',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p #parrafo [class.abierta]="abierta()">{{ texto() }}</p>
    @if (excede() || abierta()) {
      <button type="button" [attr.aria-expanded]="abierta()" [attr.aria-label]="(abierta() ? 'Ver menos de ' : 'Ver más de ') + producto()" (click)="alternar()">{{ abierta() ? 'Ver menos' : 'Ver más' }}</button>
    }
  `,
  styles: `
    :host { display: block; }
    p { margin: 0; font-size: 0.88rem; line-height: 1.4; color: var(--tienda-gris, #4b5563); overflow-wrap: anywhere; }
    p:not(.abierta) { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
    button { min-height: 32px; padding: 4px 0; border: 0; background: none; color: var(--store-primary-texto); font: inherit; font-size: 0.84rem; font-weight: 600; text-decoration: underline; cursor: pointer; }
  `,
})
export class DescripcionProductoComponent {
  readonly texto = input.required<string>();
  readonly producto = input.required<string>();
  protected readonly abierta = signal(false);
  protected readonly excede = signal(false);
  private readonly parrafo = viewChild.required<ElementRef<HTMLElement>>('parrafo');

  constructor() {
    const destruir = inject(DestroyRef);
    // Solo se observa el propio párrafo; con menos de 45 caracteres nunca pasa de tres líneas, ni en la tarjeta más angosta.
    afterNextRender(() => {
      if (this.texto().length < 45 || typeof ResizeObserver === 'undefined') return;
      const el = this.parrafo().nativeElement;
      const ro = new ResizeObserver(() => { if (!this.abierta()) this.excede.set(el.scrollHeight > el.clientHeight + 1); });
      ro.observe(el);
      destruir.onDestroy(() => ro.disconnect());
    });
  }

  protected alternar(): void {
    this.abierta.update((v) => !v);
  }
}
