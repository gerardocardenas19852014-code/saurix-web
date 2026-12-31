import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconoComponent } from '../../../shared/components/icono/icono.component';

/** 005 — destino único de los accesos sin permiso. No consulta nada. */
@Component({
  selector: 'app-sin-permiso',
  standalone: true,
  imports: [RouterLink, IconoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="hoja">
      <span class="signo"><app-icono nombre="lock" [grosor]="1.8" /></span>
      <h1>Sección sin acceso</h1>
      <p>No tienes permisos para acceder a esta sección. Comunícate con el administrador de tu empresa.</p>
      <a routerLink="/modulos"><app-icono nombre="arrow-left" />Volver al panel principal</a>
    </main>
  `,
  styles: `
    @use '../identidad' as id;
    :host { @include id.identidad; background: var(--fondo); }
    .hoja { display: grid; align-content: center; justify-items: center; gap: 14px; min-height: calc(100dvh - var(--alto-soporte, 0px)); padding: 32px 20px; text-align: center; }
    .signo { display: grid; place-items: center; width: 84px; height: 84px; border-radius: 50%; background: #dff1e8; color: var(--verde); font-size: 38px; }
    h1 { margin: 6px 0 0; color: var(--texto); font-size: 1.75rem; line-height: 1.2; }
    p { max-width: 30em; margin: 0; color: var(--texto-2); font-size: 1.05rem; line-height: 1.5; }
    a { display: inline-flex; align-items: center; gap: 10px; min-height: 48px; margin-top: 10px; padding: 0 22px; border-radius: 10px; background: #046a3c; color: #fff; font-weight: 600; text-decoration: none; }
    a:hover { background: #035430; }
    a:focus-visible { @include id.foco; }
  `,
})
export class SinPermisoComponent {}
