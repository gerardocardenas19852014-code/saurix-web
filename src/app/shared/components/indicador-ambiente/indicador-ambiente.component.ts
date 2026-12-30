import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { CONEXIONES, conexionActual } from '../../../core/services/conexion';
import { SupabaseService } from '../../../core/services/supabase.service';

interface EmpresaSesion {
  id: number;
  nombre: string;
  es_superadmin: boolean;
  es_soporte: boolean;
}

/**
 * Indicador SIEMPRE visible de dónde se están guardando los datos:
 *  - una franja de color en el borde superior de toda la app, y
 *  - una etiqueta fija arriba al centro: NUBE (verde) y la empresa de la
 *    sesión. Si el superadmin está trabajando dentro de otra empresa (modo
 *    soporte) se pinta morado y ofrece regresar.
 * Además antepone el ambiente al título de la pestaña del navegador.
 * Se monta una sola vez en App: aparece en login, panel de módulos y en
 * todos los módulos.
 */
@Component({
  selector: 'app-indicador-ambiente',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ambiente-franja" [class.soporte]="empresa()?.es_soporte" aria-hidden="true"></div>
    @if (etiqueta()) {<div class="ambiente-etiqueta" [class.soporte]="empresa()?.es_soporte" role="status" [attr.title]="detalle">
      {{ empresa()?.es_soporte ? '🛟 SOPORTE' : '☁️ NUBE' }}
      <span class="ambiente-sub">{{ subtitulo() }}</span>
      @if (empresa()?.es_soporte) {
        <button type="button" class="ambiente-salir" (click)="salirDeSoporte()">Volver a mi empresa</button>
      }
    </div>}
  `,
  styles: `
    :host { display: contents; }
    .ambiente-franja {
      position: fixed; top: 0; left: 0; right: 0; height: 4px; z-index: 1000;
      background: #2e7d5b; pointer-events: none;
    }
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
  `,
})
export class IndicadorAmbienteComponent implements OnInit {
  private readonly conexion = conexionActual();
  private readonly sb = inject(SupabaseService).cliente;

  protected readonly empresa = signal<EmpresaSesion | null>(null);
  private readonly ventana = toSignal(
    inject(Router).events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd), map((e) => e.urlAfterRedirects.split(/[/?#]/)[1] ?? '')),
    { initialValue: null },
  );
  /** 001.06 — el inicio de sesión no muestra datos técnicos, salvo en ambientes de prueba. */
  protected readonly etiqueta = computed(() => this.ventana() !== null && (!environment.production || this.ventana() !== 'login'));

  protected subtitulo(): string {
    const partes: string[] = [];
    if (CONEXIONES.length > 1) partes.push(this.conexion.nombre);
    const empresa = this.empresa();
    if (empresa) partes.push(empresa.nombre);
    return partes.length ? partes.join(' · ') : 'Supabase';
  }

  protected readonly detalle =
    'Trabajando en la nube (Supabase). Los datos se comparten entre dispositivos y quedan en la empresa indicada.';

  ngOnInit(): void {
    document.title = '☁️ Nube · Saurix';
    void this.cargarEmpresa();
    // Al iniciar o cerrar sesión cambia la empresa que se muestra.
    this.sb.auth.onAuthStateChange((evento) => {
      if (evento === 'SIGNED_IN' || evento === 'SIGNED_OUT' || evento === 'USER_UPDATED') {
        setTimeout(() => void this.cargarEmpresa(), 0);
      }
    });
  }

  private async cargarEmpresa(): Promise<void> {
    const { data: sesion } = await this.sb.auth.getSession();
    if (!sesion.session) {
      this.empresa.set(null);
      return;
    }
    const { data } = await this.sb.schema('seguridad').rpc('empresa_sesion');
    this.empresa.set(((data as EmpresaSesion[] | null) ?? [])[0] ?? null);
  }

  async salirDeSoporte(): Promise<void> {
    await this.sb.schema('seguridad').rpc('cambiar_empresa_activa', { p_empresa: null });
    // '/modulos' a secas se resuelve contra la RAÍZ DEL DOMINIO, no contra
    // el base href de este despliegue (en GitHub Pages la app vive bajo
    // /saurix-web/, no en la raíz) — con eso daba 404. document.baseURI ya
    // trae ese prefijo (Angular lo toma de <base href> en index.html,
    // sobreescrito en build con --base-href), así que se resuelve ahí.
    window.location.assign(new URL('modulos', document.baseURI).toString());
  }
}
