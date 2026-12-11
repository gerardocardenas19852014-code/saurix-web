import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { GRUPOS_CATALOGOS_GENERALES } from '../catalogos-generales.menu';

/**
 * Inicio de Catálogos generales (A.2): mosaicos agrupados, mismo estándar visual que los demás Inicios.
 * No es un dashboard: no consulta datos al entrar.
 */
@Component({
  selector: 'app-catalogos-generales-landing',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './catalogos-generales-landing.component.html',
  styleUrl: './catalogos-generales-landing.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogosGeneralesLandingComponent {
  protected readonly grupos = GRUPOS_CATALOGOS_GENERALES;
}
