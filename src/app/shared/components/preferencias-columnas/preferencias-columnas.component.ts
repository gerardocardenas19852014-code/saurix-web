import { ChangeDetectionStrategy, Component, ElementRef, HostListener, inject, input, output, signal } from '@angular/core';

export interface ColumnaElegible {
  clave: string;
  etiqueta: string;
  /** Columnas principales que no se pueden ocultar. */
  fija?: boolean;
}

/**
 * Mandato 91.4 — selector de columnas visibles de un grid (preferencia por
 * usuario en este navegador, ver PreferenciasGridService). Cambiar columnas
 * NUNCA dispara una consulta: solo cambia qué se pinta de la página actual.
 */
@Component({
  selector: 'app-preferencias-columnas',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pc-wrap">
      <button
        type="button"
        class="btn-secondary small"
        title="Columnas visibles"
        aria-label="Elegir columnas visibles"
        [attr.aria-expanded]="abierto()"
        (click)="abierto.set(!abierto())"
      >
        ☰ Columnas
      </button>
      @if (abierto()) {
        <div class="pc-menu" role="menu">
          @for (c of columnas(); track c.clave) {
            <label class="pc-item">
              <input
                type="checkbox"
                [checked]="c.fija || visibles().includes(c.clave)"
                [disabled]="c.fija"
                (change)="alternar(c.clave, $any($event.target).checked)"
              />
              {{ c.etiqueta }}
            </label>
          }
          <button type="button" class="btn-secondary small" style="margin-top:6px;" (click)="restablecer.emit()">Restablecer</button>
        </div>
      }
    </div>
  `,
  styles: `
    .pc-wrap { position: relative; display: inline-flex; }
    .pc-menu { position: absolute; top: calc(100% + 6px); right: 0; z-index: 50; background: var(--paper-raised); border: 1px solid var(--line);
      border-radius: 10px; padding: 10px 12px; min-width: 220px; max-height: 60vh; overflow-y: auto; box-shadow: 0 12px 28px -12px rgba(0,0,0,.35);
      display: flex; flex-direction: column; gap: 6px; }
    .pc-item { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--text-strong); cursor: pointer; }
    @media (max-width: 640px) { .pc-menu { right: auto; left: 0; } }
  `,
})
export class PreferenciasColumnasComponent {
  private readonly host = inject(ElementRef<HTMLElement>);
  readonly columnas = input.required<ColumnaElegible[]>();
  readonly visibles = input.required<string[]>();
  readonly cambio = output<string[]>();
  readonly restablecer = output<void>();
  protected readonly abierto = signal(false);

  protected alternar(clave: string, marcada: boolean): void {
    const actual = new Set(this.visibles());
    if (marcada) actual.add(clave);
    else actual.delete(clave);
    // Conserva el orden definido por la pantalla.
    this.cambio.emit(this.columnas().map((c) => c.clave).filter((c) => actual.has(c)));
  }

  @HostListener('document:click', ['$event'])
  protected alClicFuera(evento: MouseEvent): void {
    if (this.abierto() && !this.host.nativeElement.contains(evento.target as Node)) this.abierto.set(false);
  }
}
