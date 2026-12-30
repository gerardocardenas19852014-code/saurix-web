import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, viewChild } from '@angular/core';

let consecutivo = 0;
/** Solo una ayuda abierta a la vez en toda la aplicación. */
let abierta: AyudaComponent | null = null;
const MARGEN = 8;

/**
 * 003 — signo «?» con una explicación breve: `<app-ayuda>Texto</app-ayuda>`. Única forma de mostrar ayudas en Saurix.
 *
 * Mientras está abierto, el globo se mueve a <body> con posición fija: así no lo recorta la ventana, la pestaña ni la tabla que
 * contiene al signo (la causa de las ayudas vacías o cortadas), y se acomoda arriba o abajo sin salirse de la pantalla.
 *
 * El signo es un <span role="button"> y no un <button>: dentro de un <label>, un <button> se vuelve el control de esa
 * etiqueta y le quita el clic y el nombre accesible al campo.
 */
@Component({
  selector: 'app-ayuda',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span #signo class="signo" role="button" tabindex="0" aria-label="Ayuda" aria-expanded="false" [attr.aria-describedby]="id"
      (pointerenter)="entra($event)" (pointerleave)="sale()" (focus)="enfoca()" (blur)="cerrar()" (click)="pulsa($event)"
      (keydown.enter)="pulsa($event)" (keydown.space)="pulsa($event)">?</span><span #globo class="globo" role="tooltip" [id]="id" (pointerenter)="espera()" (pointerleave)="sale()"><ng-content /></span>`,
  styles: `
    :host { display: inline-flex; vertical-align: middle; margin-left: 5px; }
    .signo {
      position: relative; display: inline-flex; align-items: center; justify-content: center; width: 17px; height: 17px; border-radius: 50%;
      background: var(--accent-soft, #e3f0ea); color: var(--accent, #0b6b46); font: 700 11px/1 'Montserrat', sans-serif; cursor: help; user-select: none;
    }
    .signo::after { content: ''; position: absolute; inset: -6px; }
    .signo:focus-visible { outline: 2px solid var(--accent, #0b6b46); outline-offset: 2px; }
    .globo { display: none; }
    .globo.visible {
      position: fixed; z-index: 2147483000; display: block; box-sizing: border-box; width: max-content; max-width: min(300px, calc(100vw - 16px));
      max-height: calc(100dvh - 16px); overflow: auto; padding: 9px 12px; border-radius: 8px; background: #0d1b2a; color: #fff;
      font: 400 13px/1.45 'Montserrat', 'Segoe UI', system-ui, sans-serif; letter-spacing: normal; text-align: left; text-transform: none; white-space: normal;
      overflow-wrap: break-word; box-shadow: 0 10px 24px -8px rgba(0, 0, 0, .45); cursor: auto;
    }
    @media print { .signo, .globo.visible { display: none; } }
  `,
})
export class AyudaComponent implements OnDestroy {
  protected readonly id = `ayuda-${++consecutivo}`;
  private readonly signo = viewChild.required<ElementRef<HTMLElement>>('signo');
  private readonly globo = viewChild.required<ElementRef<HTMLElement>>('globo');
  /** Se abrió con un clic o un toque: se queda hasta otro clic, clic fuera o Escape. */
  private fija = false;
  private reloj = 0;
  private escuchas: AbortController | null = null;
  private vigia: IntersectionObserver | null = null;

  protected entra(e: PointerEvent): void { if (e.pointerType === 'mouse') { this.espera(); this.abrir(); } }
  protected sale(): void { if (this.fija) return; this.espera(); this.reloj = window.setTimeout(() => this.cerrar(), 140); }
  protected espera(): void { window.clearTimeout(this.reloj); }
  protected enfoca(): void { if (this.signo().nativeElement.matches(':focus-visible')) this.abrir(); }

  /** También evita que el clic llegue al campo o a la fila que contiene al signo. */
  protected pulsa(e: Event): void {
    e.preventDefault(); e.stopPropagation(); this.espera();
    if (this.fija || (e.type === 'keydown' && this.escuchas)) { this.cerrar(); return; }
    this.fija = true; this.abrir();
  }

  private abrir(): void {
    if (this.escuchas) return;
    if (abierta !== this) abierta?.cerrar();
    abierta = this;
    const globo = this.globo().nativeElement; const signo = this.signo().nativeElement;
    document.body.appendChild(globo); globo.classList.add('visible'); signo.setAttribute('aria-expanded', 'true');
    this.acomodar();
    const signal = (this.escuchas = new AbortController()).signal;
    const opciones = { capture: true, signal };
    // Captura: Escape cierra solo la ayuda, no la ventana que la contiene.
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); this.cerrar(); } }, opciones);
    window.addEventListener('pointerdown', (e) => { const t = e.target as Node; if (!globo.contains(t) && !signo.contains(t)) this.cerrar(); }, opciones);
    window.addEventListener('scroll', (e) => { if (e.target !== globo) this.acomodar(); }, { ...opciones, passive: true });
    window.addEventListener('resize', () => this.acomodar(), opciones);
    // El signo dejó de verse: cambió la pestaña, se cerró la ventana o quedó fuera al desplazarse.
    if (typeof IntersectionObserver !== 'undefined') {
      this.vigia = new IntersectionObserver((x) => { if (!x[x.length - 1].isIntersecting) this.cerrar(); });
      this.vigia.observe(signo);
    }
  }

  private acomodar(): void {
    const globo = this.globo().nativeElement; const s = this.signo().nativeElement.getBoundingClientRect();
    const { offsetWidth: ancho, offsetHeight: alto } = globo; const w = Math.min(document.documentElement.clientWidth, document.body.clientWidth || Infinity); const h = window.innerHeight;
    const arriba = s.top - alto - MARGEN; const abajo = s.bottom + MARGEN;
    const y = arriba >= MARGEN ? arriba : abajo + alto <= h - MARGEN || h - s.bottom >= s.top ? abajo : arriba;
    globo.style.left = `${Math.max(MARGEN, Math.min(s.left + s.width / 2 - ancho / 2, w - ancho - MARGEN))}px`;
    globo.style.top = `${Math.max(MARGEN, Math.min(y, h - alto - MARGEN))}px`;
  }

  cerrar(): void {
    this.espera(); this.fija = false;
    if (abierta === this) abierta = null;
    if (!this.escuchas) return;
    this.escuchas.abort(); this.escuchas = null; this.vigia?.disconnect(); this.vigia = null;
    const globo = this.globo().nativeElement; const signo = this.signo().nativeElement;
    globo.classList.remove('visible'); signo.setAttribute('aria-expanded', 'false');
    signo.after(globo);
  }

  ngOnDestroy(): void { this.cerrar(); }
}
