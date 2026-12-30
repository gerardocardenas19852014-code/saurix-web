import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, effect, inject, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { CONEXIONES, conexionActual } from '../../../core/services/conexion';
import { EmpresaSesionService } from '../../../core/services/empresa-sesion.service';
import { IconoComponent } from '../icono/icono.component';

const TITULO_NUBE = '☁️ Nube · Saurix';

/**
 * Dónde se están guardando los datos. Se monta una sola vez en App:
 *  - una línea de color en el borde superior de toda la app;
 *  - en los módulos, la etiqueta NUBE con la empresa de la sesión. El acceso (inicio de sesión y nueva contraseña) y el panel de módulos no la llevan
 *    (001.06, 002.01), salvo en ambientes de prueba, donde el aviso siempre se ve;
 *  - 002.10: en modo soporte, una franja morada con la empresa atendida y el regreso. Ocupa su propio espacio (--alto-soporte)
 *    en vez de flotar, así no tapa encabezados, buscadores ni formularios. En la tienda pública, que tiene su propio
 *    encabezado fijo, se conserva la etiqueta.
 */
@Component({
  selector: 'app-indicador-ambiente',
  standalone: true,
  imports: [IconoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (franjaSoporte()) {
      <div #barra class="soporte-barra" role="status">
        <span class="soporte-texto"><app-icono nombre="life-buoy" /><strong>Modo soporte</strong><span class="soporte-empresa">{{ empresa()?.nombre }}</span></span>
        <button type="button" (click)="salirDeSoporte()">Volver a mi empresa</button>
      </div>
    } @else {
      <div class="ambiente-franja" [class.corporativa]="renovada()" [class.soporte]="empresa()?.es_soporte" aria-hidden="true"></div>
    }
    @if (etiqueta()) {
      <div class="ambiente-etiqueta" [class.soporte]="empresa()?.es_soporte" role="status" [attr.title]="detalle">
        {{ empresa()?.es_soporte ? '🛟 SOPORTE' : '☁️ NUBE' }}
        <span class="ambiente-sub">{{ subtitulo() }}</span>
        @if (empresa()?.es_soporte) {
          <button type="button" class="ambiente-salir" (click)="salirDeSoporte()">Volver a mi empresa</button>
        }
      </div>
    }
  `,
  styles: `
    :host { display: contents; }
    .ambiente-franja {
      position: fixed; top: 0; left: 0; right: 0; height: 4px; z-index: 1000;
      background: #2e7d5b; pointer-events: none;
    }
    .corporativa { background: #12a05b; }
    .ambiente-etiqueta {
      position: fixed; top: 0; left: 50%; transform: translateX(-50%); z-index: 1000;
      display: flex; align-items: center; gap: 6px;
      padding: 3px 12px 4px; border-radius: 0 0 10px 10px;
      background: #2e7d5b; color: #fff;
      font: 700 11px/1.2 'Montserrat', sans-serif; letter-spacing: .06em;
      box-shadow: 0 4px 12px -4px rgba(0, 0, 0, .35);
      white-space: nowrap; user-select: none;
    }
    .ambiente-sub { font-weight: 500; letter-spacing: 0; opacity: .9; }
    .soporte { background: #7c3aed; }
    .ambiente-salir {
      margin-left: 4px; border: 1px solid rgba(255, 255, 255, .7); border-radius: 999px;
      background: transparent; color: #fff; font: inherit; font-weight: 600; letter-spacing: 0;
      padding: 1px 8px; cursor: pointer;
    }
    .ambiente-salir:hover { background: rgba(255, 255, 255, .15); }
    @media (max-width: 640px) { .ambiente-sub { display: none; } }

    .soporte-barra {
      position: fixed; top: 0; left: 0; right: 0; z-index: 1000;
      display: flex; align-items: center; justify-content: center; gap: 4px 20px; min-height: 44px; padding: 5px 16px;
      background: #6d28d9; color: #fff; font: 500 14px/1.3 'Montserrat', sans-serif;
    }
    .soporte-texto { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .soporte-texto app-icono { font-size: 20px; }
    .soporte-texto strong { white-space: nowrap; }
    .soporte-empresa { min-width: 0; padding-left: 10px; border-left: 1px solid rgba(255, 255, 255, .5); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .soporte-barra button { flex: 0 0 auto; min-height: 34px; padding: 4px 14px; border: 0; border-radius: 9px; background: #fff; color: #4c1d95; font: inherit; font-weight: 600; cursor: pointer; }
    .soporte-barra button:hover { background: #ede9fe; }
    .soporte-barra button:focus-visible { outline: 3px solid #c4b5fd; outline-offset: 2px; }
    @media (max-width: 640px) {
      .soporte-barra { justify-content: space-between; padding: 5px 12px; font-size: 13px; }
      .soporte-texto { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0 10px; line-height: 1.25; }
      .soporte-texto app-icono { grid-row: span 2; align-self: center; }
      .soporte-empresa { padding: 0; border: 0; }
    }
    @media print { .soporte-barra, .ambiente-franja, .ambiente-etiqueta { display: none; } }
  `,
})
export class IndicadorAmbienteComponent implements OnDestroy {
  private readonly conexion = conexionActual();
  private readonly sesion = inject(EmpresaSesionService);
  private readonly router = inject(Router);
  protected readonly empresa = this.sesion.empresa;

  /** Primer segmento de la dirección; null mientras no termina la primera navegación. */
  private readonly ventana = toSignal(
    this.router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd), map((e) => e.urlAfterRedirects.split(/[/?#]/)[1] ?? '')),
    { initialValue: null },
  );
  protected readonly renovada = computed(() => { const v = this.ventana(); return v === 'login' || v === 'restablecer' || v === 'modulos' || v === 'sin-permiso'; });
  protected readonly franjaSoporte = computed(() => this.empresa()?.es_soporte === true && this.ventana() !== null && this.ventana() !== 'tienda');
  protected readonly etiqueta = computed(() => this.ventana() !== null && !this.franjaSoporte() && (!environment.production || !this.renovada()));

  private readonly barra = viewChild<ElementRef<HTMLElement>>('barra');
  private medidor?: ResizeObserver;

  protected subtitulo(): string {
    const partes: string[] = [];
    if (CONEXIONES.length > 1 || !environment.production) partes.push(this.conexion.nombre);
    const empresa = this.empresa();
    if (empresa) partes.push(empresa.nombre);
    return partes.length ? partes.join(' · ') : 'Saurix';
  }

  protected readonly detalle =
    'Trabajando en la nube. Los datos se comparten entre dispositivos y quedan en la empresa indicada.';

  constructor() {
    void this.sesion.obtener();
    // La tienda pública pone su propio título: solo se cambia el de Saurix.
    document.title = 'Saurix';
    effect(() => {
      const titulo = this.renovada() || this.ventana() === null ? 'Saurix' : TITULO_NUBE;
      if (document.title === 'Saurix' || document.title === TITULO_NUBE) document.title = titulo;
    });
    effect(() => {
      const barra = this.barra()?.nativeElement; const raiz = document.documentElement;
      this.medidor?.disconnect();
      if (!barra) { raiz.style.removeProperty('--alto-soporte'); return; }
      const medir = (): void => raiz.style.setProperty('--alto-soporte', `${barra.offsetHeight}px`);
      medir();
      this.medidor = new ResizeObserver(medir);
      this.medidor.observe(barra);
    });
  }

  ngOnDestroy(): void { this.medidor?.disconnect(); }

  protected salirDeSoporte(): void { void this.sesion.salirDeSoporte(); }
}
