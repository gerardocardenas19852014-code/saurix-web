import { Injectable, computed, inject, signal } from '@angular/core';
import { enlaceTienda } from '../../../core/version';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { AuthService } from '../../../core/services/auth.service';
import { EmpresaSesionService } from '../../../core/services/empresa-sesion.service';
import { LicenciaModulosService } from '../../../core/services/licencia-modulos.service';
import { EstadoTienda, PermisosSeguridadService } from '../../../core/services/permisos-seguridad.service';
import { NombreIcono } from '../../../shared/components/icono/iconos';

export type SeccionModulos = 'principal' | 'administracion' | 'otros';

export interface OpcionModulo {
  id: string;
  ruta: string;
  icono: NombreIcono;
  etiqueta: string;
  descripcion?: string;
  seccion: SeccionModulos;
}

/** Orden predeterminado del panel. Qué se muestra lo decide `permitida()`; el acceso real lo valida el servidor. */
const OPCIONES: readonly OpcionModulo[] = [
  { id: 'ventas', ruta: '/ventas', icono: 'recibo', etiqueta: 'Ventas', descripcion: 'Cobros y cotizaciones', seccion: 'principal' },
  { id: 'inventario', ruta: '/inventario', icono: 'box', etiqueta: 'Inventario', descripcion: 'Productos y existencias', seccion: 'principal' },
  { id: 'clientes', ruta: '/clientes', icono: 'users', etiqueta: 'Clientes', descripcion: 'Datos y contactos', seccion: 'principal' },
  { id: 'tienda', ruta: '', icono: 'store', etiqueta: 'Tienda en línea', descripcion: 'Ver mi tienda', seccion: 'principal' },
  { id: 'seguridad', ruta: '/seguridad', icono: 'shield', etiqueta: 'Seguridad', seccion: 'administracion' },
  { id: 'panel-control', ruta: '/panel-control', icono: 'controles', etiqueta: 'Panel de control', seccion: 'administracion' },
  { id: 'catalogos-generales', ruta: '/catalogos-generales', icono: 'folder', etiqueta: 'Catálogos generales', seccion: 'administracion' },
  { id: 'wikidocs', ruta: '/wikidocs', icono: 'book-open', etiqueta: 'WikiDocs', seccion: 'otros' },
  { id: 'proyectos', ruta: '/proyectos', icono: 'square-kanban', etiqueta: 'Gestión de Proyectos', seccion: 'otros' },
];
const IDS = new Set(OPCIONES.map((o) => o.id));

/**
 * 002 — opciones del panel de módulos según licencia, rol y configuración de la empresa, y favoritos del usuario.
 * No cambia permisos ni licencias. Consulta propia: una (permisos de Seguridad y tienda pública de la empresa activa).
 */
@Injectable({ providedIn: 'root' })
export class OpcionesModulosService {
  private readonly auth = inject(AuthService);
  private readonly licencia = inject(LicenciaModulosService);
  private readonly permisos = inject(PermisosSeguridadService);
  private readonly sesion = inject(EmpresaSesionService);

  private readonly tienda = signal<{ clave: string; estado: EstadoTienda } | null>(null);
  private pendiente: Promise<void> | null = null;

  /** Usuario y empresa atendida: separa los favoritos y la configuración de la tienda. Vacía mientras no se conocen. */
  private readonly clave = computed(() => {
    const usuario = this.auth.usuarioActual(); const empresa = this.sesion.empresa();
    return usuario && empresa ? `${usuario.id}.${empresa.id}` : '';
  });
  /** Ya se sabe todo lo necesario para dibujar el panel sin que las tarjetas salten. */
  readonly lista = computed(() => this.clave() !== '' && this.tienda()?.clave === this.clave());

  readonly opciones = computed(() => OPCIONES.filter((o) => this.permitida(o.id)));
  /** No cuentan como módulo de trabajo: Panel de control (la apariencia de cada quien) ni la tienda, que se abre aparte. */
  readonly deTrabajo = computed(() => this.opciones().filter((o) => o.id !== 'panel-control' && o.id !== 'tienda'));

  /** 007 — tienda pública de la empresa ACTIVA (la atendida, en modo soporte); null si todavía no está publicada.
   *  Mientras se vuelve a leer la empresa no hay enlace: nunca apunta a la tienda de otra. */
  readonly enlaceTienda = computed(() => {
    const empresa = this.sesion.empresa(); const t = this.tienda();
    return empresa?.clave && t?.clave === this.clave() && t.estado === 'publicada' ? enlaceTienda(empresa.clave) : null;
  });

  private permitida(id: string): boolean {
    switch (id) {
      case 'tienda': return this.licencia.habilitado('ventas') && this.licencia.habilitado('inventario') && this.tienda()?.clave === this.clave() && ['publicada', 'apagada'].includes(this.tienda()!.estado);
      case 'clientes': return FUNCIONES_SERVIDOR.moduloClientes && this.licencia.habilitado(id);
      case 'seguridad': return this.permisos.seguridad();
      case 'catalogos-generales': return FUNCIONES_SERVIDOR.catalogoGeografico && this.auth.usuarioActual()?.esSuperadmin === true;
      default: return this.licencia.habilitado(id);
    }
  }

  /** Inicio de sesión: adelanta la lectura; el panel aprovecha esa misma en vez de repetirla. */
  adelantar(): Promise<void> {
    return (this.pendiente = this.leer());
  }

  /** Panel: lee lo que falta para dibujarlo (la configuración de la empresa pudo cambiar desde la última vez). */
  preparar(): Promise<void> {
    const previa = this.pendiente; this.pendiente = null;
    return previa ?? this.leer();
  }

  private async leer(): Promise<void> {
    const empresa = await this.sesion.obtener();
    const clave = this.clave();
    if (!empresa || !clave) return;
    const { tienda: estado } = await this.permisos.leer(); // si no se puede confirmar no se ofrece
    if (clave === this.clave()) this.tienda.set({ clave, estado });
  }

  /** 002.09 — a dónde ir al iniciar sesión: lo solicitado, el único módulo de trabajo o el panel. */
  destinoInicial(solicitada: string | null): string {
    if (solicitada) return solicitada;
    const opciones = this.deTrabajo();
    return this.licencia.confirmada() && this.lista() && opciones.length === 1 ? opciones[0].ruta : '/modulos';
  }

  // ── Favoritos (002.08): solo identificadores de módulos, en este navegador ──
  private readonly cambios = signal(0);
  readonly favoritos = computed<ReadonlySet<string>>(() => { this.cambios(); return new Set(this.leerFavoritos(this.clave())); });

  private leerFavoritos(clave: string): string[] {
    if (!clave) return [];
    try {
      const valor: unknown = JSON.parse(localStorage.getItem(`saurix.panel.favoritos.${clave}`) ?? '[]');
      return Array.isArray(valor) ? valor.filter((v): v is string => typeof v === 'string' && IDS.has(v)) : [];
    } catch { return []; }
  }

  private guardarFavoritos(ids: string[]): void {
    const clave = this.clave(); if (!clave) return;
    try {
      if (ids.length) localStorage.setItem(`saurix.panel.favoritos.${clave}`, JSON.stringify(ids));
      else localStorage.removeItem(`saurix.panel.favoritos.${clave}`);
    } catch { /* navegador sin almacenamiento: el orden no se recuerda */ }
    this.cambios.update((n) => n + 1);
  }

  alternarFavorito(id: string): void {
    const actuales = [...this.favoritos()];
    this.guardarFavoritos(actuales.includes(id) ? actuales.filter((x) => x !== id) : [...actuales, id]);
  }

  restablecerOrden(): void { this.guardarFavoritos([]); }

  /** Opciones permitidas de una sección: primero los favoritos; cada grupo en el orden predeterminado. */
  seccion(seccion: SeccionModulos): OpcionModulo[] {
    const favoritos = this.favoritos(); const todas = this.opciones().filter((o) => o.seccion === seccion);
    return [...todas.filter((o) => favoritos.has(o.id)), ...todas.filter((o) => !favoritos.has(o.id))];
  }
}
