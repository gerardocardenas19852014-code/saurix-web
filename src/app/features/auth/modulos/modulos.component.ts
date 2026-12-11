import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { LicenciaModulosService } from '../../../core/services/licencia-modulos.service';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';

interface ModuloTile {
  ruta: string;
  icono: string;
  etiqueta: string;
  clase: string;
  /** Clave de licencia (ver licencia-modulos.service.ts). Ausente = módulo
   *  base, no se gatea (Seguridad, Panel de control). */
  clave?: string;
  /** Mandato 91.4.3: módulo administrativo INTERNO (no comercial). Solo administradores de Saurix;
   *  nunca depende de licencias de la empresa. */
  interno?: boolean;
}

const MODULOS: ModuloTile[] = [
  { ruta: '/wikidocs', icono: '📚', etiqueta: 'WikiDocs', clase: 'module-tile-green', clave: 'wikidocs' },
  { ruta: '/seguridad', icono: '🔒', etiqueta: 'Seguridad', clase: 'module-tile-slate' },
  { ruta: '/panel-control', icono: '⚙️', etiqueta: 'Panel de control', clase: 'module-tile-navy' },
  { ruta: '/proyectos', icono: '📋', etiqueta: 'Gestión de Proyectos', clase: 'module-tile-indigo', clave: 'proyectos' },
  { ruta: '/inventario', icono: '📦', etiqueta: 'Inventario', clase: 'module-tile-accent', clave: 'inventario' },
  { ruta: '/ventas', icono: '🧾', etiqueta: 'Ventas', clase: 'module-tile-danger', clave: 'ventas' },
  // Mandato 91.4: solo con el esquema `clientes` expuesto (bandera) y la licencia.
  ...(FUNCIONES_SERVIDOR.moduloClientes
    ? [{ ruta: '/clientes', icono: '👥', etiqueta: 'Clientes', clase: 'module-tile-teal', clave: 'clientes' }]
    : []),
  // Mandato 91.4.3 (D-79/D-80): catálogos transversales de Saurix (geografía hoy).
  ...(FUNCIONES_SERVIDOR.catalogoGeografico
    ? [{ ruta: '/catalogos-generales', icono: '🗃️', etiqueta: 'Catálogos generales', clase: 'module-tile-slate', interno: true }]
    : []),
];

@Component({
  selector: 'app-modulos',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './modulos.component.html',
  styleUrl: './modulos.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModulosComponent {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly licencia = inject(LicenciaModulosService);

  /** Solo los módulos que la empresa en sesión tiene contratados (los
   *  módulos base, sin "clave", siempre se muestran). */
  protected readonly modulos = computed(() =>
    MODULOS.filter((m) =>
      m.interno ? this.auth.usuarioActual()?.esSuperadmin === true : !m.clave || this.licencia.habilitado(m.clave),
    ),
  );

  salir(): void {
    this.auth.cerrarSesion();
    this.router.navigateByUrl('/login');
  }
}
