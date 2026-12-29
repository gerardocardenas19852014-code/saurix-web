import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { PermisosGerencialesService } from '../../../core/services/permisos-gerenciales.service';
import { AuthService } from '../../../core/services/auth.service';
import { RouterLink } from '@angular/router';

/** Mismo criterio de color que los demás Inicios de módulo: una de las clases .module-tile-*
 *  definidas en styles.scss, una por grupo. */
type ColorIcono = 'indigo' | 'teal' | 'slate';

interface EnlaceModulo {
  ruta: string;
  icono: string;
  color: ColorIcono;
  titulo: string;
  descripcion: string;
}

interface GrupoModulo {
  titulo: string;
  enlaces: EnlaceModulo[];
}

/**
 * Landing de Seguridad con el mismo esquema visual de tiles agrupados que
 * Proyectos e Inventario (tiles-grid + module-tile-*), en vez de la
 * lista compacta anterior (.catalog-list), a pedido del usuario. Por ahora
 * solo hay un grupo con una sola pantalla (Usuarios).
 */
const GRUPOS: GrupoModulo[] = [
  {
    titulo: 'Usuarios',
    enlaces: [
      {
        ruta: 'usuarios',
        icono: '👤',
        color: 'indigo',
        titulo: 'Usuarios',
        descripcion: 'Alta, edición y baja de usuarios del sistema.',
      },
    ],
  },
];

@Component({
  selector: 'app-seguridad-landing',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './seguridad-landing.component.html',
  styleUrl: './seguridad-landing.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SeguridadLandingComponent {
  private readonly auth = inject(AuthService);

  /** Empresas solo para el superadministrador. */
  private readonly base: GrupoModulo[] = FUNCIONES_SERVIDOR.rolesPermisos && inject(PermisosGerencialesService).esAdmin()
    ? [{ ...GRUPOS[0], enlaces: [...GRUPOS[0].enlaces, { ruta: 'roles', icono: '🔑', color: 'indigo', titulo: 'Roles y permisos', descripcion: 'Quién puede ver costos, utilidad y la caja de todos.' }] }]
    : GRUPOS;
  protected readonly grupos: GrupoModulo[] =
    this.auth.usuarioActual()?.esSuperadmin
      ? [
          ...this.base,
          {
            titulo: 'Empresas',
            enlaces: [
              {
                ruta: 'empresas',
                icono: '🏢',
                color: 'indigo',
                titulo: 'Empresas',
                descripcion: 'Clientes del sistema: alta, primer admin y entrar a trabajar dentro de una empresa.',
              },
            ],
          },
        ]
      : this.base;
}
