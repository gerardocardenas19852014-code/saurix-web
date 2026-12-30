import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { PermisosSeguridadService } from '../../../core/services/permisos-seguridad.service';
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

@Component({
  selector: 'app-seguridad-landing',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './seguridad-landing.component.html',
  styleUrl: './seguridad-landing.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SeguridadLandingComponent {
  private readonly permisos = inject(PermisosSeguridadService);

  /** Solo las ventanas que el usuario puede abrir (005). */
  protected readonly grupos = computed<GrupoModulo[]>(() => {
    const p = this.permisos;
    const usuarios: EnlaceModulo[] = [
      ...(p.usuarios() ? [{ ruta: 'usuarios', icono: '👤', color: 'indigo' as const, titulo: 'Usuarios', descripcion: 'Alta, edición y baja de usuarios del sistema.' }] : []),
      ...(FUNCIONES_SERVIDOR.rolesPermisos && p.esAdmin() ? [{ ruta: 'roles', icono: '🔑', color: 'indigo' as const, titulo: 'Roles y permisos', descripcion: 'Quién puede ver costos, utilidad y la caja de todos.' }] : []),
    ];
    const empresa: EnlaceModulo[] = [
      ...(p.esSuperadmin() ? [{ ruta: 'empresas', icono: '🏢', color: 'indigo' as const, titulo: 'Empresas', descripcion: 'Clientes del sistema: alta, primer admin y entrar a trabajar dentro de una empresa.' }] : []),
      ...(p.almacenamiento() ? [{ ruta: 'almacenamiento', icono: '💾', color: 'teal' as const, titulo: 'Almacenamiento y uso', descripcion: 'Cuánto espacio ocupa la empresa y en qué.' }] : []),
    ];
    return [{ titulo: 'Usuarios', enlaces: usuarios }, { titulo: p.esSuperadmin() ? 'Empresas' : 'Empresa', enlaces: empresa }].filter((g) => g.enlaces.length);
  });
}
