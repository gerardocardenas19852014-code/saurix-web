import { ChangeDetectionStrategy, Component, ElementRef, HostListener, ViewChild, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { LicenciaModulosService } from '../../../core/services/licencia-modulos.service';
import { PermisosSeguridadService } from '../../../core/services/permisos-seguridad.service';
import { DESTINOS, DestinoPaleta } from '../../utils/navegacion-destinos.util';
import { ReportesDisponiblesService } from '../../reportes/reportes-disponibles.service';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';

/** Mandato 91.2.2 · H.3 — módulo vendible al que pertenece una ruta (mismo criterio que
 *  moduloGuard en app.routes.ts). Rutas fuera de estos prefijos no se gatean por licencia. */
const MODULO_POR_PREFIJO: ReadonlyArray<[string, string]> = [
  ['/wikidocs', 'wikidocs'],
  ['/proyectos', 'proyectos'],
  ['/inventario', 'inventario'],
  ['/ventas', 'ventas'],
  ['/clientes', 'clientes'],
];

/** Paleta de comandos (Ctrl/Cmd+K) para saltar de una pantalla a otra sin
 *  pasar por la barra lateral — a pedido del usuario, alcance acotado a
 *  NAVEGACIÓN entre pantallas (no busca datos dentro de cada módulo). Se
 *  abre/cierra sola (su propio HostListener global), así que en el shell
 *  solo hace falta poner <app-comando-paleta /> una vez. El fondo usa la
 *  misma clase ".modal-overlay" que el resto de los modales de la app, así
 *  que Escape la cierra gratis vía el listener centralizado que ya existe
 *  en ShellComponent (cerrarModalConEscape) — no hace falta duplicar esa
 *  lógica aquí. */
@Component({
  selector: 'app-comando-paleta',
  standalone: true,
  templateUrl: './comando-paleta.component.html',
  styleUrl: './comando-paleta.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ComandoPaletaComponent {
  private readonly router = inject(Router);
  private readonly licencias = inject(LicenciaModulosService);
  private readonly auth = inject(AuthService);
  private readonly reportes = inject(ReportesDisponiblesService);

  @ViewChild('inputBuscador') private inputBuscadorRef?: ElementRef<HTMLInputElement>;

  private readonly permisos = inject(PermisosSeguridadService);

  protected readonly abierta = signal(false);
  protected readonly consulta = signal('');
  protected readonly indiceActivo = signal(0);

  protected readonly resultados = computed<DestinoPaleta[]>(() => {
    const termino = this.normalizar(this.consulta());
    // Mandato 91.2.2 · H.3: solo destinos autorizados (licencia de la empresa y, para Empresas,
    // superadministrador — mismo criterio que el menú lateral). Los guards siguen siendo la
    // segunda barrera; el servidor (RLS) la tercera.
    const autorizados = DESTINOS.filter((d) => this.autorizado(d));
    const lista = !termino
      ? autorizados
      : autorizados.filter((d) => this.normalizar(`${d.grupo} ${d.label}`).includes(termino));
    return lista.slice(0, 30);
  });

  private autorizado(d: DestinoPaleta): boolean {
    if (d.ruta === '/seguridad' && !this.permisos.seguridad()) return false;
    if (d.ruta === '/seguridad/usuarios' && !this.permisos.usuarios()) return false;
    if (d.ruta === '/seguridad/almacenamiento') return this.permisos.almacenamiento();
    if (d.ruta.startsWith('/seguridad/empresas') && !this.auth.usuarioActual()?.esSuperadmin) return false;
    if (d.ruta === '/seguridad/roles') { const u = this.auth.usuarioActual(); return FUNCIONES_SERVIDOR.rolesPermisos && (u?.role === 'admin' || u?.esSuperadmin === true); }
    if (d.ruta.startsWith('/clientes') && !FUNCIONES_SERVIDOR.moduloClientes) return false;
    // Mandato 91.4.3: módulo interno, solo administradores de Saurix (no depende de licencias).
    if (d.ruta.startsWith('/catalogos-generales')) {
      return FUNCIONES_SERVIDOR.catalogoGeografico && this.auth.usuarioActual()?.esSuperadmin === true;
    }
    if (!this.reportes.visible(d.ruta)) return false;
    const modulo = MODULO_POR_PREFIJO.find(([prefijo]) => d.ruta === prefijo || d.ruta.startsWith(prefijo + '/'));
    return !modulo || this.licencias.habilitado(modulo[1]);
  }

  private normalizar(texto: string): string {
    return texto
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  @HostListener('document:keydown', ['$event'])
  protected manejarTecla(evento: KeyboardEvent): void {
    const esAtajoAbrir = (evento.key === 'k' || evento.key === 'K') && (evento.ctrlKey || evento.metaKey);
    if (esAtajoAbrir) {
      evento.preventDefault();
      this.abrir();
      return;
    }

    if (!this.abierta()) return;

    if (evento.key === 'ArrowDown') {
      evento.preventDefault();
      this.moverIndice(1);
    } else if (evento.key === 'ArrowUp') {
      evento.preventDefault();
      this.moverIndice(-1);
    } else if (evento.key === 'Enter') {
      evento.preventDefault();
      this.irAResultado(this.indiceActivo());
    }
  }

  protected abrir(): void {
    this.abierta.set(true);
    this.consulta.set('');
    this.indiceActivo.set(0);
    setTimeout(() => this.inputBuscadorRef?.nativeElement.focus(), 0);
  }

  protected cerrar(): void {
    this.abierta.set(false);
  }

  protected onConsultaCambia(valor: string): void {
    this.consulta.set(valor);
    this.indiceActivo.set(0);
  }

  private moverIndice(delta: number): void {
    const total = this.resultados().length;
    if (total === 0) return;
    this.indiceActivo.update((i) => (i + delta + total) % total);
  }

  protected irAResultado(indice: number): void {
    const destino = this.resultados()[indice];
    if (!destino) return;
    void this.router.navigateByUrl(destino.ruta);
    this.cerrar();
  }
}
