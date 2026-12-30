import { ChangeDetectionStrategy, Component, HostListener, OnDestroy, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, firstValueFrom, map } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { ComandoPaletaComponent } from '../../shared/components/comando-paleta/comando-paleta.component';
import { ConfirmDialogComponent } from '../../shared/components/confirm-dialog/confirm-dialog.component';
import { ReportesDisponiblesService } from '../../shared/reportes/reportes-disponibles.service';
import { DESTINOS } from '../../shared/utils/navegacion-destinos.util';
import { DataClientService, FILTRO_BUSQUEDA } from '../../core/services/data-client.service';
import { FUNCIONES_SERVIDOR } from '../../core/config/funciones-servidor';
import { GRUPOS_CATALOGOS_GENERALES } from '../../features/catalogos-generales/catalogos-generales.menu';
import { LicenciaModulosService } from '../../core/services/licencia-modulos.service';
import { SupabaseService } from '../../core/services/supabase.service';
import { MiPerfilComponent } from '../../shared/components/mi-perfil/mi-perfil.component';
import { ToastComponent } from '../../shared/components/toast/toast.component';
import { ConfiguracionAparienciaService } from '../../shared/services/configuracion-apariencia.service';
import { Ticket } from '../../features/proyectos/kanban/ticket.model';
import { ProyectoOpcion } from '../../features/proyectos/tableros/tablero-columna.model';
import { Usuario, nombreCompletoUsuario } from '../../features/seguridad/usuarios/usuario.model';
import { PermisosGerencialesService } from '../../core/services/permisos-gerenciales.service';
import { PermisosSeguridadService } from '../../core/services/permisos-seguridad.service';
import { VERSION_TEXTO } from '../../core/version';

/** Un resultado de búsqueda del asistente, clicable: navega directo a esa
 *  pantalla con el registro ya abierto (mismo patrón de deep link que
 *  Kanban ya usaba con ?ticket=, extendido ahora a Movimientos/Documentos/
 *  Miembros — ver cada *.component.ts). Sin queryParams, el enlace solo
 *  lleva a la pantalla del catálogo (caso de Cuentas/Categorías). */
interface AiEnlace {
  texto: string;
  ruta: string;
  queryParams?: Record<string, number | string>;
}

interface AiSeccion {
  titulo: string;
  enlaces: AiEnlace[];
}

interface AiMensaje {
  rol: 'user' | 'bot' | 'pending';
  texto: string;
  /** Presente solo en resultados de búsqueda con coincidencias (ver buscarRespuesta). */
  secciones?: AiSeccion[];
}

interface DocumentoBuscable {
  id: number;
  titulo?: string;
  contenido?: string;
  activo?: boolean;
}

const VENTANAS_OPERACION = new Set(['movimientos-bodega', 'ordenes-compra', 'conteo-fisico', 'lotes-caducidad']);
const VENTANAS_CATALOGO = new Set(['productos', 'bodegas', 'proveedores', 'categorias-producto', 'unidades-medida', 'tipos-lista-precio', 'listas-precio', 'motivos-salida']);

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    ToastComponent,
    MiPerfilComponent,
    ComandoPaletaComponent,
    ConfirmDialogComponent,
  ],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShellComponent implements OnDestroy {
  protected readonly versionTexto = VERSION_TEXTO;
  protected readonly permisosSeguridad = inject(PermisosSeguridadService);

  /** Cierra el modal/diálogo abierto con Escape, igual que ya hace el clic
   *  afuera de la caja (.modal-overlay) en cada pantalla — a pedido del
   *  usuario. Un solo listener aquí, en vez de tocar los 30+ archivos que
   *  traen su propio ".modal-overlay": se busca el overlay visible y se le
   *  dispara un click de verdad, así cada pantalla sigue decidiendo con su
   *  propio (click) si eso la cierra o no (algunos modales de Kanban, por
   *  ejemplo, deliberadamente NO cierran con clic afuera para no perder un
   *  formulario largo a medias — con Escape pasa exactamente lo mismo, sin
   *  tener que duplicar esa regla aquí). Si hay más de un overlay en el DOM
   *  (poco común), se usa el último — el más reciente en abrirse. */
  @HostListener('document:keydown.escape')
  protected cerrarModalConEscape(): void {
    const overlays = document.querySelectorAll<HTMLElement>('.modal-overlay');
    overlays[overlays.length - 1]?.click();
  }

  // ── Aviso de cambios sin guardar al cerrar un modal ──────────────────
  // Cubre los dos caminos que YA cierran cualquier modal de forma
  // centralizada (clic afuera de la caja y Escape, ver
  // cerrarModalConEscape arriba: Escape termina disparando un .click()
  // real sobre el overlay, así que interceptar el clic alcanza para los
  // dos casos con un solo mecanismo). NO cubre un botón "Cancelar" o "✕"
  // propio de cada pantalla que cierre el modal sin pasar por el overlay
  // — son 30+ archivos con su propio marcado, y detectarlos todos de forma
  // genérica es mucho más frágil; se dejó fuera de alcance a propósito.
  //
  // "Sucio" se decide comparando, campo por campo, el valor que tenía un
  // input/textarea/select AL MOMENTO DE ABRIRSE el modal (capturado por el
  // MutationObserver de abajo apenas aparece el overlay en el DOM) contra
  // su valor actual. Los campos se identifican por referencia de elemento
  // (WeakMap), nunca por nombre/posición: un campo que aparece después
  // (p.ej. al cambiar de pestaña dentro de un modal con tabs, como el de
  // Ticket en Kanban) simplemente no tiene valor inicial registrado y se
  // ignora — así un cambio de pestaña nunca se confunde con una edición
  // real, aunque eso también signifique que una edición hecha en una
  // pestaña que ya no está montada puede pasar desapercibida (se prefirió
  // no molestar de más antes que interrumpir de más).
  private readonly valoresInicialesPorCampo = new WeakMap<Element, string>();
  private readonly overlaysConSnapshot = new WeakSet<Element>();
  private readonly cerrandoSinAviso = new WeakSet<Element>();
  private observadorModales?: MutationObserver;
  private overlayPendienteDeCierre: HTMLElement | null = null;
  protected readonly avisoCierreVisible = signal(false);

  private registrarSnapshotSiEsOverlay(nodo: Node): void {
    if (!(nodo instanceof HTMLElement)) return;
    const overlays = nodo.classList.contains('modal-overlay')
      ? [nodo]
      : Array.from(nodo.querySelectorAll<HTMLElement>('.modal-overlay'));
    for (const overlay of overlays) {
      if (this.overlaysConSnapshot.has(overlay)) continue;
      this.overlaysConSnapshot.add(overlay);
      this.camposDe(overlay).forEach((campo) =>
        this.valoresInicialesPorCampo.set(campo, this.valorDeCampo(campo)),
      );
    }
  }

  private camposDe(raiz: Element): (HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement)[] {
    return Array.from(raiz.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      'input, textarea, select',
    ));
  }

  private valorDeCampo(campo: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): string {
    if (campo instanceof HTMLInputElement && (campo.type === 'checkbox' || campo.type === 'radio')) {
      return String(campo.checked);
    }
    return campo.value;
  }

  private hayFormularioSucio(overlay: HTMLElement): boolean {
    for (const campo of this.camposDe(overlay)) {
      const inicial = this.valoresInicialesPorCampo.get(campo);
      if (inicial === undefined) continue;
      if (this.valorDeCampo(campo) !== inicial) return true;
    }
    return false;
  }

  private readonly interceptarCierreDeModal = (evento: MouseEvent): void => {
    const objetivo = evento.target;
    if (!(objetivo instanceof HTMLElement) || !objetivo.classList.contains('modal-overlay')) return;
    if (this.cerrandoSinAviso.delete(objetivo)) return;
    if (!this.hayFormularioSucio(objetivo)) return;

    evento.preventDefault();
    evento.stopPropagation();
    this.overlayPendienteDeCierre = objetivo;
    this.avisoCierreVisible.set(true);
  };

  protected confirmarCierrePendiente(): void {
    const overlay = this.overlayPendienteDeCierre;
    this.avisoCierreVisible.set(false);
    this.overlayPendienteDeCierre = null;
    if (!overlay) return;
    this.cerrandoSinAviso.add(overlay);
    overlay.click();
  }

  protected cancelarCierrePendiente(): void {
    this.avisoCierreVisible.set(false);
    this.overlayPendienteDeCierre = null;
  }

  /** Atajo "/" para saltar directo al buscador de texto de la pantalla
   *  activa (Ctrl/Cmd+K queda reservado para la futura paleta de comandos,
   *  tarea aparte). Todas las pantallas con un buscador principal usan
   *  <input type="search"> — es la convención ya existente en toda la app
   *  (Movimientos, Kanban, Dashboard, Backlog, catálogos vía
   *  CatalogoSimpleComponent, Usuarios, WikiDocs, etc.) — así que no hace
   *  falta tocar cada pantalla una por una: se busca el primer
   *  input[type="search"] visible, priorizando uno que no esté dentro de
   *  un modal abierto. Si el foco ya está en otro campo de texto (el
   *  usuario está escribiendo), no se interfiere. */
  @HostListener('document:keydown', ['$event'])
  protected enfocarBuscadorConBarra(evento: KeyboardEvent): void {
    if (evento.key !== '/' || evento.ctrlKey || evento.metaKey || evento.altKey) return;

    const activo = document.activeElement;
    const escribiendo =
      activo instanceof HTMLElement &&
      (activo.tagName === 'INPUT' ||
        activo.tagName === 'TEXTAREA' ||
        activo.tagName === 'SELECT' ||
        activo.isContentEditable);
    if (escribiendo) return;

    const buscadores = Array.from(
      document.querySelectorAll<HTMLInputElement>('input[type="search"]'),
    ).filter((input) => input.offsetParent !== null);
    if (buscadores.length === 0) return;

    const objetivo = buscadores.find((input) => !input.closest('.modal-overlay')) ?? buscadores[0];

    evento.preventDefault();
    objetivo.focus();
    objetivo.select();
  }

  private readonly data = inject(DataClientService);
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly configuracionApariencia = inject(ConfiguracionAparienciaService);
  /** Reportes activos y permitidos para este usuario (SAURIX-REP-001). */
  protected readonly reportes = inject(ReportesDisponiblesService);
  protected readonly permisosGerenciales = inject(PermisosGerencialesService);
  protected readonly funciones = FUNCIONES_SERVIDOR;
  /** Gatea el botón flotante del Asistente IA (ver ai-fab/ai-panel en la plantilla):
   *  si está apagado en Apariencia, el asistente no se muestra en ningún módulo. */
  protected readonly asistenteIaActivo = this.configuracionApariencia.asistenteIaActivo;

  constructor() {
    // Restaura la posición del botón del asistente si el usuario ya lo
    // había arrastrado antes en este navegador (ver aiFabPos arriba).
    this.cargarPosicionAiGuardada();

    // Trae y aplica Tema/Asistente IA/Tamaño de página guardados en la
    // "base de datos" del usuario actual cada vez que se entra al shell
    // (login fresco o sesión restaurada) — no solo lo que había en
    // localStorage de este navegador.
    void this.configuracionApariencia.cargarParaUsuarioActual();
    this.mediaQuerySidebarAngosta.addEventListener('change', this.onCambioSidebarAngosta);
    effect(() => {
      this.urlActual();
      this.menuMovilAbierto.set(false);
    });
    effect(() => { if (this.moduloActivo() === 'ventas') void this.reportes.confirmarPermisos(); });
    effect(() => { if (this.moduloActivo() === 'seguridad') void this.permisosSeguridad.cargar(); }); // 005
    effect(() => { if (FUNCIONES_SERVIDOR.costosPorPermiso && this.moduloActivo() === 'inventario') void this.permisosGerenciales.cargar(); }); // 015
    effect(() => {
      if (!this.asistenteIaActivo() && this.aiAbierto()) {
        this.aiAbierto.set(false);
      }
    });

    // Aviso de cambios sin guardar (ver comentario largo junto a
    // hayFormularioSucio más abajo): hay que escuchar el clic en fase de
    // CAPTURA (tercer argumento `true`) para poder interceptarlo antes de
    // que llegue al propio (click) del overlay que ya cierra cada modal.
    document.addEventListener('click', this.interceptarCierreDeModal, true);
    this.observadorModales = new MutationObserver((mutaciones) => {
      for (const mutacion of mutaciones) {
        mutacion.addedNodes.forEach((nodo) => this.registrarSnapshotSiEsOverlay(nodo));
      }
    });
    this.observadorModales.observe(document.body, { childList: true, subtree: true });
  }

  ngOnDestroy(): void {
    this.mediaQuerySidebarAngosta.removeEventListener('change', this.onCambioSidebarAngosta);
    document.removeEventListener('click', this.interceptarCierreDeModal, true);
    this.observadorModales?.disconnect();
  }

  // ── Menú lateral: cada módulo muestra solo su propia sección, nunca la
  // de otro módulo (p.ej. estando en Catálogos no debe verse "Seguridad"). ──
  private readonly urlActual = toSignal(
    this.router.events.pipe(
      filter((evento): evento is NavigationEnd => evento instanceof NavigationEnd),
      map((evento) => evento.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  /** El Tablero Kanban (y su vista Lista), Mi Dashboard, Proyectos, Reportes
   *  de horas, Gantt, Resumen ejecutivo y Backlog se ahogan en el ancho de
   *  lectura de 980px que usan el resto de pantallas — con varias columnas o
   *  tablas anchas, ese límite obliga a hacer scroll horizontal sin
   *  necesidad, así que a todas se les da todo el ancho disponible, igual
   *  que a Ticket (ver .content-wide). Backlog se agregó a pedido del
   *  usuario, para que ocupe el mismo ancho que Reportes de horas. Tipos de
   *  Ticket, Prioridades y Módulos se agregaron también a pedido del
   *  usuario — sus tablas (hasta 8 columnas en Prioridades) se veían igual
   *  de apretadas en 980px. */
  private static readonly RUTAS_ANCHO_COMPLETO = [
    '/proyectos/tablero',
    '/proyectos/dashboard',
    '/proyectos/proyectos',
    '/proyectos/reportes-horas',
    '/proyectos/gantt',
    '/proyectos/resumen-ejecutivo',
    '/proyectos/backlog',
    '/proyectos/gestor-estados',
    '/proyectos/balanceo',
    '/proyectos/reportes-ejecutivos',
    '/proyectos/tipos-ticket',
    '/proyectos/prioridades',
    '/proyectos/modulos',
    '/inventario/productos',
    '/inventario/valor-stock',
    '/inventario/movimientos-bodega',
    '/inventario/bodegas',
    '/inventario/categorias-producto',
    '/inventario/unidades-medida',
    '/inventario/tipos-lista-precio',
    '/ventas/cobro',
    '/ventas/clientes',
    '/clientes/',
    '/catalogos-generales/',
  ];
  protected readonly contenidoAncho = computed(() =>
    ShellComponent.RUTAS_ANCHO_COMPLETO.some((ruta) => this.urlActual().startsWith(ruta)),
  );

  /** Breadcrumb genérico "de vuelta al Inicio del módulo", derivado de la
   *  misma lista de destinos que ya usa la paleta de comandos (Ctrl/Cmd+K)
   *  — nada que mantener por separado. Solo se muestra en una pantalla
   *  "anidada" (cualquiera que no sea el Inicio del módulo): en el propio
   *  Inicio mostrar "Inventario › Inicio" no aporta nada, ya que
   *  ese Inicio ES la raíz. */
  protected readonly migajaActual = computed(() => {
    const url = this.urlActual();
    const destino = DESTINOS.find((d) => d.ruta === url);
    if (!destino || destino.label === 'Inicio') return null;
    const inicioModulo = DESTINOS.find((d) => d.grupo === destino.grupo && d.label === 'Inicio');
    return { ...destino, rutaInicioModulo: inicioModulo?.ruta ?? null };
  });

  /** 050 — el perfil solo puede consultar la ventana abierta: se avisa antes de capturar. El servidor es quien lo impide. */
  protected readonly avisoPermisoInventario = computed(() => {
    const ventana = /^\/inventario\/([a-z-]+)/.exec(this.urlActual())?.[1];
    if (!ventana || !FUNCIONES_SERVIDOR.inventarioProtegido) return null;
    const falta = VENTANAS_OPERACION.has(ventana) && !this.permisosGerenciales.inventarioOperar() ? 'registrar operaciones de inventario'
      : VENTANAS_CATALOGO.has(ventana) && !this.permisosGerenciales.inventarioCatalogos() ? 'cambiar productos y catálogos' : null;
    return falta && `Solo consulta: tu perfil no tiene permiso para ${falta}. Pídelo al administrador de tu empresa.`;
  });

  /** Menús laterales con muchos enlaces (Gestión de Proyectos, Catálogos,
   *  Inventario, Ventas) agrupan sus enlaces en
   *  secciones colapsables, igual que "Inicio" de Gestión de Proyectos ya
   *  lo hacía (grupos "Procesos", "Configuración" y "Reportes"). La clave
   *  es `modulo:titulo` para que un mismo nombre de grupo en dos módulos
   *  (p.ej. "Reportes" en Proyectos y en Inventario) no comparta estado.
   *  TODOS los grupos de TODOS los módulos empiezan CERRADOS (pedido
   *  explícito del usuario — antes había una lista fija de excepciones que
   *  arrancaban abiertas, p.ej. "Operación" de Inventario y "Proceso" de
   *  Ventas; se quitó esa lista para que ninguno quede abierto por
   *  default) — por eso este Set guarda lo OPUESTO que antes: ya no son
   *  los grupos colapsados, son los que el usuario abrió a mano durante
   *  esta sesión. No se persiste entre sesiones (se reinicia al recargar,
   *  igual que sprintsExpandidos en Backlog). */
  protected readonly gruposAbiertosManualmente = signal<Set<string>>(new Set());

  /** Mismo punto de corte que el @media de src/styles.scss que oculta
   *  .sidebar-group-toggle (la barra lateral pasa a ser una barra superior
   *  horizontal). Si un grupo arranca cerrado (ver gruposAbiertosManualmente) y su
   *  único botón para abrirlo desaparece por CSS en ese ancho, sus enlaces
   *  quedan inalcanzables para siempre en pantallas angostas — por eso
   *  grupoAbierto() ignora el colapso y muestra todo expandido ahí abajo. */
  private static readonly BREAKPOINT_SIDEBAR_ANGOSTA = '(max-width: 860px)';
  private readonly mediaQuerySidebarAngosta = window.matchMedia(
    ShellComponent.BREAKPOINT_SIDEBAR_ANGOSTA,
  );
  protected readonly sidebarAngosta = signal(this.mediaQuerySidebarAngosta.matches);
  private readonly onCambioSidebarAngosta = (evento: MediaQueryListEvent): void => {
    this.sidebarAngosta.set(evento.matches);
  };

  /** Menú lateral completo, escondido detrás de un botón "☰" en pantallas
   *  angostas (ver .sidebar-menu-toggle en styles.scss): antes, en celular,
   *  TODOS los enlaces de un módulo (más de 10 en algunos módulos) quedaban
   *  siempre visibles y empujaban el contenido real fuera de la pantalla —
   *  había que hacer scroll por todo el menú antes de ver nada. Arranca
   *  cerrado y se cierra solo al navegar (abajo), para no taparle la
   *  pantalla completa al usuario después de elegir una opción. En
   *  escritorio (sidebarAngosta() === false) esta bandera no tiene efecto:
   *  el menú siempre se ve, como antes. */
  protected readonly menuMovilAbierto = signal(false);

  /** Mandato 91.4.3 — menú del módulo interno Catálogos generales (misma fuente que su Inicio). */
  protected readonly gruposCatalogosGenerales = GRUPOS_CATALOGOS_GENERALES;

  toggleMenuMovil(): void {
    this.menuMovilAbierto.update((v) => !v);
  }

  grupoAbierto(modulo: string, titulo: string): boolean {
    if (this.sidebarAngosta()) return true;
    return this.gruposAbiertosManualmente().has(`${modulo}:${titulo}`);
  }

  toggleGrupo(modulo: string, titulo: string): void {
    this.gruposAbiertosManualmente.update((set) => {
      const nuevo = new Set(set);
      const clave = `${modulo}:${titulo}`;
      if (nuevo.has(clave)) {
        nuevo.delete(clave);
      } else {
        nuevo.add(clave);
      }
      return nuevo;
    });
  }

  protected readonly moduloActivo = computed<
    | 'seguridad'
    | 'wikidocs'
    | 'proyectos'
    | 'panel-control'
    | 'inventario'
    | 'ventas'
    | 'clientes'
    | 'catalogos-generales'
    | null
  >(() => {
    const url = this.urlActual();
    if (url.startsWith('/seguridad')) return 'seguridad';
    if (url.startsWith('/wikidocs')) return 'wikidocs';
    if (url.startsWith('/proyectos')) return 'proyectos';
    if (url.startsWith('/panel-control')) return 'panel-control';
    if (url.startsWith('/inventario')) return 'inventario';
    if (url.startsWith('/ventas')) return 'ventas';
    if (url.startsWith('/clientes')) return 'clientes';
    if (url.startsWith('/catalogos-generales')) return 'catalogos-generales';
    return null;
  });

  salir(): void {
    this.auth.cerrarSesion();
    this.router.navigateByUrl('/login');
  }

  // ── Asistente de IA (chat flotante) ──────────────────────────────
  protected readonly aiAbierto = signal(false);
  protected readonly aiMensajes = signal<AiMensaje[]>([]);
  protected readonly aiPregunta = signal('');
  protected readonly aiOcupado = signal(false);

  /** Posición del botón flotante (en px, viewport). null = sin arrastrar
   *  todavía: usa la posición fija de siempre (esquina inferior derecha,
   *  definida en styles.scss). Se guarda en localStorage de este navegador
   *  (es solo una conveniencia visual de este dispositivo, no un dato de
   *  negocio) para que no "se le olvide" dónde la dejó el usuario. */
  private static readonly CLAVE_POSICION_AI = 'saurix.ai.fab.pos';
  private static readonly AI_FAB_PX = 54;
  private static readonly AI_MARGEN_PX = 8;
  protected readonly aiFabPos = signal<{ left: number; top: number } | null>(null);

  /** Dónde debe abrir el panel del chat dada la posición actual del botón:
   *  se recalcula sola (es un computed) cada vez que aiFabPos cambia, y
   *  "voltea" hacia el lado con espacio (arriba/abajo, izquierda/derecha)
   *  para que el panel nunca quede cortado fuera de la pantalla. */
  protected readonly aiPanelPos = computed(() => {
    const fab = this.aiFabPos();
    if (!fab) return null;

    const gap = 12;
    const anchoPanel = Math.min(360, window.innerWidth - 32);
    const altoPanel = Math.min(480, window.innerHeight - 32);

    const espacioAbajo = window.innerHeight - (fab.top + ShellComponent.AI_FAB_PX);
    const top =
      espacioAbajo >= altoPanel + gap
        ? fab.top + ShellComponent.AI_FAB_PX + gap // cabe abajo del botón
        : fab.top - gap - altoPanel; // no cabe: se abre hacia arriba

    let left = fab.left + ShellComponent.AI_FAB_PX - anchoPanel; // alinea el borde derecho del panel con el del botón
    left = Math.min(Math.max(left, ShellComponent.AI_MARGEN_PX), window.innerWidth - anchoPanel - ShellComponent.AI_MARGEN_PX);
    const topClamp = Math.min(
      Math.max(top, ShellComponent.AI_MARGEN_PX),
      window.innerHeight - altoPanel - ShellComponent.AI_MARGEN_PX,
    );

    return { left, top: topClamp };
  });

  private arrastrandoAi = false;
  private aiSeArrastro = false;
  private arrastreAiInicio = { x: 0, y: 0, left: 0, top: 0 };

  private cargarPosicionAiGuardada(): void {
    try {
      const guardada = localStorage.getItem(ShellComponent.CLAVE_POSICION_AI);
      if (!guardada) return;
      const pos = JSON.parse(guardada) as { left: number; top: number };
      if (typeof pos?.left === 'number' && typeof pos?.top === 'number') {
        this.aiFabPos.set(this.clampPosicionAi(pos.left, pos.top));
      }
    } catch {
      // Posición guardada corrupta o localStorage no disponible: se usa la posición por defecto.
    }
  }

  /** Limita una posición propuesta para que el botón (54x54) quede siempre
   *  completo dentro de la ventana actual, con un pequeño margen. */
  private clampPosicionAi(left: number, top: number): { left: number; top: number } {
    const maxLeft = window.innerWidth - ShellComponent.AI_FAB_PX - ShellComponent.AI_MARGEN_PX;
    const maxTop = window.innerHeight - ShellComponent.AI_FAB_PX - ShellComponent.AI_MARGEN_PX;
    return {
      left: Math.min(Math.max(left, ShellComponent.AI_MARGEN_PX), Math.max(maxLeft, ShellComponent.AI_MARGEN_PX)),
      top: Math.min(Math.max(top, ShellComponent.AI_MARGEN_PX), Math.max(maxTop, ShellComponent.AI_MARGEN_PX)),
    };
  }

  /** Mantener presionado el botón y arrastrar lo mueve a cualquier parte de
   *  la pantalla (para sacarlo de encima de algo que tape); un clic normal
   *  (sin moverse) lo sigue abriendo/cerrando como siempre — ver
   *  aiSeArrastro en toggleAiChat(). */
  protected iniciarArrastreAi(evento: PointerEvent): void {
    const boton = evento.currentTarget as HTMLElement;
    const rect = boton.getBoundingClientRect();
    this.arrastrandoAi = true;
    this.aiSeArrastro = false;
    this.arrastreAiInicio = { x: evento.clientX, y: evento.clientY, left: rect.left, top: rect.top };
  }

  @HostListener('document:pointermove', ['$event'])
  protected onArrastreAiMover(evento: PointerEvent): void {
    if (!this.arrastrandoAi) return;
    const dx = evento.clientX - this.arrastreAiInicio.x;
    const dy = evento.clientY - this.arrastreAiInicio.y;
    if (!this.aiSeArrastro && Math.hypot(dx, dy) < 4) return; // umbral: todavía podría ser un clic
    this.aiSeArrastro = true;
    this.aiFabPos.set(this.clampPosicionAi(this.arrastreAiInicio.left + dx, this.arrastreAiInicio.top + dy));
  }

  @HostListener('document:pointerup')
  protected onArrastreAiSoltar(): void {
    if (!this.arrastrandoAi) return;
    this.arrastrandoAi = false;
    const pos = this.aiFabPos();
    if (this.aiSeArrastro && pos) {
      try {
        localStorage.setItem(ShellComponent.CLAVE_POSICION_AI, JSON.stringify(pos));
      } catch {
        // localStorage puede fallar (modo privado, cuota llena, etc.) — no es crítico, solo no se recuerda la posición.
      }
    }
  }

  @HostListener('window:resize')
  protected onResizeReclampAi(): void {
    const pos = this.aiFabPos();
    if (pos) this.aiFabPos.set(this.clampPosicionAi(pos.left, pos.top));
  }

  toggleAiChat(): void {
    if (this.aiSeArrastro) {
      // El clic que sigue a un arrastre no debe abrir/cerrar el panel.
      this.aiSeArrastro = false;
      return;
    }
    this.aiAbierto.update((v) => !v);
  }

  enviarPreguntaAi(): void {
    const pregunta = this.aiPregunta().trim();
    if (!pregunta || this.aiOcupado()) return;

    this.aiMensajes.update((m) => [...m, { rol: 'user', texto: pregunta }, { rol: 'pending', texto: '' }]);
    this.aiPregunta.set('');
    this.aiOcupado.set(true);

    // Mandato 91.2.2 · BLOQUE H: el asistente ya NO descarga Proyecto/Documento/Ticket/
    // TableroColumna/Usuario completos. Cada pregunta hace solo las consultas que necesita,
    // filtradas en el servidor (RLS: empresa, usuario activo, licencia), con proyección de
    // columnas y un tope explícito por palabra que se informa en la respuesta.
    this.consultarAsistente(pregunta)
      .then((respuesta) => {
        this.aiMensajes.update((m) => [...m.slice(0, -1), { rol: 'bot', texto: respuesta.texto, secciones: respuesta.secciones }]);
        this.aiOcupado.set(false);
      })
      .catch(() => {
        this.aiMensajes.update((m) => [...m.slice(0, -1), { rol: 'bot', texto: 'No pude buscar en el sistema en este momento.' }]);
        this.aiOcupado.set(false);
      });
  }

  private readonly sbAsistente = inject(SupabaseService).cliente;
  private readonly licenciasAsistente = inject(LicenciaModulosService);
  /** Tope de coincidencias por palabra y fuente (se avisa al usuario si se alcanza). */
  private static readonly AI_TOPE_POR_PALABRA = 20;

  private async consultarAsistente(pregunta: string): Promise<{ texto: string; secciones?: AiSeccion[] }> {
    const calculo = await this.calcularRespuestaAi(pregunta);
    return calculo ?? this.buscarRespuesta(pregunta);
  }

  /** Reconoce un pequeño número de preguntas de cálculo (no es un modelo de
   *  lenguaje: son patrones fijos) y devuelve la respuesta ya calculada sobre
   *  datos reales; null si la pregunta no encaja en ninguno, para que
   *  enviarPreguntaAi() caiga a la búsqueda por palabra clave normal. Todas
   *  requieren una palabra interrogativa ("cuant...") para no dispararse con
   *  una búsqueda de texto normal que simplemente contenga "ticket". */
  private async calcularRespuestaAi(pregunta: string): Promise<{ texto: string; secciones?: AiSeccion[] } | null> {
    const normalizar = (valor: string | null | undefined): string =>
      (valor ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
    const p = normalizar(pregunta);
    const esInterrogativa = /\bcuant|\bcual\b|\bque tanto/.test(p);
    if (!esInterrogativa) return null;

    if (/ticket/.test(p) && /abiert|pendient|hay/.test(p)) {
      if (!this.licenciasAsistente.habilitado('proyectos')) {
        return { texto: 'Tu empresa no tiene habilitado el módulo Gestión de Proyectos.' };
      }
      // Conteo agregado en el servidor (proyectos.fn_tickets_conteos, ya en PRODUCCIÓN): pendientes =
      // tickets activos no resueltos (resuelto = llegó a la última columna), sin proyectos de prueba.
      const { data, error } = await this.sbAsistente
        .schema('proyectos')
        .rpc('fn_tickets_conteos', { p_filtros: { excluir_prueba: true } });
      if (error) throw error;
      const abiertos = Number((data as { pendientes: number }[] | null)?.[0]?.pendientes ?? 0);
      return {
        texto: `Tienes ${abiertos} ticket${abiertos === 1 ? '' : 's'} abierto${abiertos === 1 ? '' : 's'} (sin contar los que ya llegaron a la última columna de su tablero ni los proyectos de prueba).`,
      };
    }

    return null;
  }

  private async buscarRespuesta(pregunta: string): Promise<{ texto: string; secciones?: AiSeccion[] }> {
    // Insensible a acentos AL ORDENAR (en el navegador, solo sobre los candidatos ya acotados).
    // El filtro del servidor usa la palabra tal como se escribió (ilike), sin quitar acentos:
    // PostgreSQL no tiene la extensión unaccent instalada (ver informe 91.2.2, hallazgo H-02).
    const normalizar = (valor: string | null | undefined): string =>
      (valor ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();

    const palabrasOriginales = [...new Set(pregunta.toLowerCase().split(/\s+/).filter((p) => p.length > 3))]
      .sort((a, b) => b.length - a.length)
      .slice(0, 3);
    const palabras = palabrasOriginales.map((p) => normalizar(p));

    if (palabras.length === 0) {
      return { texto: 'Cuéntame un poco más para poder buscar en el sistema.' };
    }

    const tope = ShellComponent.AI_TOPE_POR_PALABRA;
    let acotado = false;
    const candidatos = async <T extends { id: number }>(
      entidad: string,
      columnasBusqueda: string[],
      proyeccion: string[],
      filtroBase: Record<string, unknown>,
    ): Promise<T[]> => {
      const paginas = await Promise.all(
        palabrasOriginales.map((texto) =>
          firstValueFrom(
            this.data.listarPagina<T>(
              entidad,
              { ...filtroBase, [FILTRO_BUSQUEDA]: { columnas: columnasBusqueda, texto } },
              0,
              tope,
              { columna: 'id', direccion: 'desc' },
              { columnas: proyeccion, conteo: 'ninguno' },
            ),
          ),
        ),
      );
      const porId = new Map<number, T>();
      for (const pagina of paginas) {
        if (pagina.filas.length >= tope) acotado = true;
        for (const fila of pagina.filas) porId.set(fila.id, fila);
      }
      return [...porId.values()];
    };

    // Con la bandera, documentos y tickets se buscan con las RPC del Mandato 91.2.2 (índice trigram);
    // mismo tope por palabra y mismas columnas.
    const porRpc = async <T extends { id: number }>(esquema: string, funcion: string, mapear: (r: Record<string, unknown>) => T): Promise<T[]> => {
      const paginas = await Promise.all(
        palabrasOriginales.map(async (texto) => {
          const { data, error } = await this.sbAsistente.schema(esquema).rpc(funcion, { p_texto: texto, p_tope: tope });
          if (error) throw error;
          return ((data ?? []) as Record<string, unknown>[]).map(mapear);
        }),
      );
      const porId = new Map<number, T>();
      for (const pagina of paginas) {
        if (pagina.length >= tope) acotado = true;
        for (const fila of pagina) porId.set(fila.id, fila);
      }
      return [...porId.values()];
    };
    const servidor = FUNCIONES_SERVIDOR.asistenteBusquedaServidor;
    await this.permisosSeguridad.cargar(); // usuarios: solo con permiso (005)
    const conWiki = this.licenciasAsistente.habilitado('wikidocs');
    const conProyectos = this.licenciasAsistente.habilitado('proyectos');
    const [documentosCandidatos, ticketsCandidatos, usuariosCandidatos, proyectosPrueba] = await Promise.all([
      !conWiki
        ? Promise.resolve([] as DocumentoBuscable[])
        : servidor
          ? porRpc<DocumentoBuscable>('wikidocs', 'fn_asistente_documentos', (r) => ({ id: Number(r['id']), titulo: String(r['titulo'] ?? ''), activo: true }))
          : candidatos<DocumentoBuscable>('Documento', ['titulo'], ['id', 'titulo', 'activo'], { activo: true }),
      !conProyectos
        ? Promise.resolve([] as Ticket[])
        : servidor
          ? porRpc<Ticket>('proyectos', 'fn_asistente_tickets', (r) => ({
              id: Number(r['id']), titulo: String(r['titulo'] ?? ''), numeroTicket: String(r['numero_ticket'] ?? ''),
              proyectoId: Number(r['proyecto_id']), activo: true,
            }) as unknown as Ticket)
          : candidatos<Ticket>('Ticket', ['titulo', 'numeroTicket'], ['id', 'titulo', 'numeroTicket', 'proyectoId', 'activo'], { activo: true }),
      !this.permisosSeguridad.usuarios() ? Promise.resolve([] as Usuario[]) : candidatos<Usuario>('Usuario', ['nombre', 'apellidoPaterno', 'apellidoMaterno', 'nombreUsuario'],
        ['id', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'nombreUsuario', 'activo'], { activo: true }),
      conProyectos
        ? firstValueFrom(this.data.listarPagina<ProyectoOpcion>('Proyecto', { esPrueba: true }, 0, 500, { columna: 'id' }, { columnas: ['id'], conteo: 'ninguno' }))
            .then((r) => new Set(r.filas.map((x) => Number(x.id))))
        : Promise.resolve(new Set<number>()),
    ]);
    const fuentes = {
      documentos: documentosCandidatos,
      tickets: ticketsCandidatos.filter((t) => !proyectosPrueba.has(Number(t.proyectoId))),
      usuarios: usuariosCandidatos,
    };

    // Cuenta cuántas palabras de la pregunta coinciden (no solo si coincide
    // alguna) — sirve para ordenar los resultados por relevancia antes de
    // quedarnos solo con los 3 primeros de cada sección.
    const puntuar = (...valores: (string | null | undefined)[]): number =>
      palabras.filter((p) => valores.some((v) => normalizar(v).includes(p))).length;

    const estaActivo = (activo?: boolean): boolean => activo !== false;

    function top3<T>(registros: T[], puntuarRegistro: (r: T) => number): T[] {
      return registros
        .map((r) => ({ r, puntos: puntuarRegistro(r) }))
        .filter((x) => x.puntos > 0)
        .sort((a, b) => b.puntos - a.puntos)
        .slice(0, 3)
        .map((x) => x.r);
    }

    const documentosEncontrados = top3(
      fuentes.documentos.filter((d) => estaActivo(d.activo)),
      (d) => puntuar(d.titulo),
    );
    const ticketsEncontrados = top3(
      fuentes.tickets.filter((t) => estaActivo(t.activo)),
      (t) => puntuar(t.titulo, t.numeroTicket),
    );
    const usuariosEncontrados = top3(
      fuentes.usuarios.filter((u) => estaActivo(u.activo)),
      (u) => puntuar(u.nombre, u.apellidoPaterno, u.apellidoMaterno, u.nombreUsuario),
    );

    const secciones: AiSeccion[] = [];
    if (documentosEncontrados.length > 0) {
      secciones.push({
        titulo: '📚 WikiDocs',
        enlaces: documentosEncontrados.map((d) => ({
          texto: d.titulo ?? 'Documento sin título',
          ruta: '/wikidocs/documentos',
          queryParams: { documento: d.id },
        })),
      });
    }
    if (ticketsEncontrados.length > 0) {
      secciones.push({
        titulo: '🎫 Proyectos',
        enlaces: ticketsEncontrados.map((t) => ({
          texto: `${t.numeroTicket} — ${t.titulo}`,
          ruta: '/proyectos/tablero',
          queryParams: { ticket: t.id },
        })),
      });
    }
    if (usuariosEncontrados.length > 0) {
      secciones.push({
        titulo: '🧑‍💻 Seguridad — usuarios',
        enlaces: usuariosEncontrados.map((u) => ({
          texto: nombreCompletoUsuario(u),
          ruta: '/seguridad/usuarios',
        })),
      });
    }

    if (secciones.length === 0) {
      return {
        texto:
          'No encontré nada relacionado en WikiDocs, Proyectos ni Usuarios. Prueba con otras palabras.',
      };
    }
    return {
      texto: acotado
        ? `Encontré esto (busqué en títulos; la búsqueda se acotó a las ${tope} coincidencias más recientes por palabra — si no ves lo que buscas, usa palabras más específicas):`
        : 'Encontré esto (busqué en títulos de documentos y tickets, y en nombres de usuario):',
      secciones,
    };
  }
}
