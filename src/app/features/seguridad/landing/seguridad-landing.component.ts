import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AuthService } from '../../../core/services/auth.service';
import { RouterLink } from '@angular/router';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';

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

const GRUPOS_GEOGRAFIA: GrupoModulo[] = [
  {
    titulo: 'Catálogos generales',
    enlaces: [
      { ruta: 'catalogos/paises', icono: '🌎', color: 'teal', titulo: 'Países', descripcion: 'ISO 3166-1 y formato de código postal.' },
      { ruta: 'catalogos/estados', icono: '🗺️', color: 'teal', titulo: 'Estados', descripcion: 'Entidades federativas (INEGI).' },
      { ruta: 'catalogos/municipios', icono: '🏛️', color: 'teal', titulo: 'Municipios', descripcion: 'Municipios y alcaldías (INEGI).' },
      { ruta: 'catalogos/ciudades', icono: '🏙️', color: 'teal', titulo: 'Ciudades', descripcion: 'Ciudades del catálogo postal.' },
      { ruta: 'catalogos/localidades', icono: '📍', color: 'teal', titulo: 'Localidades', descripcion: 'Localidades geográficas (INEGI).' },
      { ruta: 'catalogos/codigos-postales', icono: '📮', color: 'teal', titulo: 'Códigos postales', descripcion: 'Códigos postales y sus asentamientos.' },
      { ruta: 'catalogos/asentamientos', icono: '🏘️', color: 'teal', titulo: 'Asentamientos', descripcion: 'Colonias, fraccionamientos, ejidos…' },
      { ruta: 'catalogos/tipos-asentamiento', icono: '🏷️', color: 'teal', titulo: 'Tipos de asentamiento', descripcion: 'Colonia, fraccionamiento, ejido…' },
      { ruta: 'catalogos/tipos-vialidad', icono: '🛣️', color: 'teal', titulo: 'Tipos de vialidad', descripcion: 'Calle, avenida, privada, carretera…' },
    ],
  },
  {
    titulo: 'Administración de catálogos',
    enlaces: [
      { ruta: 'catalogos/solicitudes-alta', icono: '📨', color: 'slate', titulo: 'Solicitudes de alta', descripcion: 'Asentamientos que las empresas no encontraron.' },
      { ruta: 'catalogos/actualizacion', icono: '⬆️', color: 'slate', titulo: 'Actualización de catálogos', descripcion: 'Importación manual y versionada de catálogos oficiales.' },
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
  protected readonly grupos: GrupoModulo[] =
    this.auth.usuarioActual()?.esSuperadmin
      ? [
          ...GRUPOS,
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
          // Mandato 91.4.2 (D-52): catálogos geográficos globales, solo administradores de Saurix.
          ...(FUNCIONES_SERVIDOR.catalogoGeografico ? GRUPOS_GEOGRAFIA : []),
        ]
      : GRUPOS;
}
