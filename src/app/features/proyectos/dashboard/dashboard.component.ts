import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { Usuario, nombreCompletoUsuario } from '../../seguridad/usuarios/usuario.model';
import { DataClientService } from '../../../core/services/data-client.service';
import { exportarCsv } from '../../../shared/utils/csv.util';
import { Ticket, TicketEtiqueta, TicketSeguidor, UsuarioOpcion, COLUMNAS_TICKET_VISTAS } from '../kanban/ticket.model';
import { TicketPrioridad } from '../ticket-prioridades/ticket-prioridad.model';
import { TicketModulo } from '../ticket-modulos/ticket-modulo.model';
import { ProyectoOpcion, TableroColumna } from '../tableros/tablero-columna.model';
import { Sprint, nombreSprintCorto } from '../sprints/sprint.model';
import {
  ConteosTickets,
  FiltrosTicketsServidor,
  LIMITE_LISTA_TICKETS,
  ProyectosServidorService,
  TicketServidor,
} from '../shared/proyectos-servidor.service';

type ClaseSla = 'sla-ok' | 'sla-warning' | 'sla-expired';

type CampoOrdenPendientes =
  | 'folio'
  | 'folioInterno'
  | 'titulo'
  | 'proyecto'
  | 'modulo'
  | 'sprint'
  | 'asignado'
  | 'estado'
  | 'prioridad'
  | 'vigencia';

type CampoOrdenSeguidos = 'folio' | 'titulo' | 'proyecto' | 'estado' | 'vigencia';

interface TicketResumen {
  ticket: Ticket;
  proyectoClave: string;
  proyectoNombre: string;
  columnaNombre: string;
  moduloNombre: string;
  prioridadNombre: string;
  prioridadColor: string;
  /** Nombre del sprint al que pertenece el ticket, o 'Backlog' si no tiene
   *  ninguno asignado — a pedido del usuario, para saber de un vistazo si
   *  algo de lo que trae entre manos ya quedó metido en un sprint o sigue
   *  suelto en el Backlog, sin tener que ir a esa pantalla a buscarlo. */
  sprintNombre: string;
  /** Solo se muestra en la tabla cuando se está viendo "Todos" (ver ID_TODOS) —
   *  si no, es redundante: ya se sabe de quién son todos los tickets listados. */
  asignadoNombre: string;
  clase: ClaseSla | null;
  texto: string;
  /** true si la Prioridad de este ticket está marcada como "crítica" en su catálogo
   *  (p.ej. "DETIENE OPERACION") — se resalta en Mi Dashboard sin importar su SLA. */
  critica: boolean;
}

/**
 * "Mi Dashboard" (Gestión de Proyectos) — igual que en el prototipo original:
 * resumen de los tickets asignados a un usuario (por defecto, quien tiene la
 * sesión iniciada, pero se puede "ver" el de cualquier otro desde el selector
 * "Viendo tareas de"), en todos los proyectos. Se agrega "Tickets que sigo"
 * al final (TicketSeguidor no existía en el prototipo original en esta
 * pantalla, pero sin una vista así el seguimiento de tickets quedaría sin
 * forma de consultarse). Todo se calcula del lado del cliente a partir de
 * los GetList ya disponibles (Ticket, TicketSeguidor) — no requiere ningún
 * SP de agregación (ver esquema-tablas-saurix.md).
 */
@Component({
  selector: 'app-proyectos-dashboard',
  standalone: true,
  imports: [],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProyectosDashboardComponent implements OnInit {
  // Pantalla a ancho completo (html[data-wide='grid'] en styles.scss).
  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
  }

  private readonly data = inject(DataClientService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  /** Mandato 90.6 (SQL B7, bandera proyectosAgregados): conteos y listas
   *  calculados en el servidor; no se descargan todos los tickets. */
  private readonly srv = inject(ProyectosServidorService);
  protected readonly modoServidor = this.srv.activo;
  protected readonly conteosSrv = signal<ConteosTickets | null>(null);
  private readonly pendientesSrv = signal<TicketServidor[]>([]);
  protected readonly totalPendientesSrv = signal(0);
  private readonly resueltosSrv = signal<TicketServidor[]>([]);
  private readonly seguidosSrv = signal<TicketServidor[]>([]);
  protected readonly totalSeguidosSrv = signal(0);
  protected readonly errorSrv = signal<string | null>(null);
  private consultaSrvVigente = 0;
  private temporizadorSrv: ReturnType<typeof setTimeout> | null = null;

  protected readonly cargando = signal(false);
  protected readonly proyectos = signal<ProyectoOpcion[]>([]);
  protected readonly columnas = signal<TableroColumna[]>([]);
  protected readonly tickets = signal<Ticket[]>([]);
  protected readonly prioridades = signal<TicketPrioridad[]>([]);
  protected readonly usuarios = signal<UsuarioOpcion[]>([]);
  protected readonly modulos = signal<TicketModulo[]>([]);
  protected readonly seguidos = signal<TicketSeguidor[]>([]);
  protected readonly sprints = signal<Sprint[]>([]);
  protected readonly nombreSprintCorto = nombreSprintCorto;
  /** Todas las etiquetas de todos los tickets (no solo las de "Todos" filtrado) —
   *  para poder buscar por etiqueta, igual que en Kanban/Lista de tickets. */
  protected readonly etiquetasPorTicket = signal<Map<number, TicketEtiqueta[]>>(new Map());

  /** A quién se le está viendo el dashboard — por defecto, quien tiene la sesión iniciada. */
  protected readonly usuarioViendoId = signal<number>(this.auth.usuarioActual()?.id ?? 0);

  /** 'asignado' (por defecto): tickets ASIGNADOS a la persona seleccionada — igual
   *  que siempre. 'reportado': tickets que esa persona DIO DE ALTA (Ticket.reportadoPorUsuarioId),
   *  sin importar a quién se le asignaron — para poder darle seguimiento a lo que uno
   *  reportó para otra persona, sin depender de seguirlo manualmente (TicketSeguidor). */
  protected readonly modoAsignacion = signal<'asignado' | 'reportado'>('asignado');

  cambiarModoAsignacion(modo: 'asignado' | 'reportado'): void {
    this.modoAsignacion.set(modo);
  }

  // Filtros adicionales — mismo criterio que en Kanban/Lista de tickets (proyecto,
  // prioridad y texto libre), para poder acotar el dashboard cuando "Todos" o un
  // usuario con muchos tickets asignados hacen la lista larga de revisar.
  protected readonly filtroProyectoId = signal<number>(0);
  protected readonly filtroModuloId = signal<number>(0);
  protected readonly filtroPrioridadId = signal<number>(0);
  protected readonly filtroTexto = signal('');
  protected readonly hayFiltros = computed(
    () =>
      !!(this.filtroProyectoId() || this.filtroModuloId() || this.filtroPrioridadId() || this.filtroTexto().trim()),
  );

  limpiarFiltros(): void {
    this.filtroProyectoId.set(0);
    this.filtroModuloId.set(0);
    this.filtroPrioridadId.set(0);
    this.filtroTexto.set('');
  }

  /** Admite varios términos separados por coma (folio, folio interno o título),
   *  igual que el buscador de Kanban/Lista de tickets. */
  private coincideFiltros(ticket: Ticket): boolean {
    const proyectoId = this.filtroProyectoId();
    const moduloId = this.filtroModuloId();
    const prioridadId = this.filtroPrioridadId();
    const terminos = this.filtroTexto()
      .toLowerCase()
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    return (
      (!proyectoId || Number(ticket.proyectoId) === proyectoId) &&
      // moduloId === 0 es "Todos" (sin filtro); -1 es el centinela de "Sin módulo"
      // (tickets sin ticketModuloId); cualquier otro valor filtra por ese módulo.
      (!moduloId || (moduloId === -1 ? !ticket.ticketModuloId : Number(ticket.ticketModuloId) === moduloId)) &&
      (!prioridadId || Number(ticket.ticketPrioridadId) === prioridadId) &&
      (!terminos.length ||
        terminos.some(
          (termino) =>
            ticket.numeroTicket.toLowerCase().includes(termino) ||
            (ticket.folioInterno ?? '').toLowerCase().includes(termino) ||
            ticket.titulo.toLowerCase().includes(termino) ||
            this.etiquetasDe(ticket.id).some((e) => e.texto.toLowerCase().includes(termino)) ||
            this.nombreSprintDeTicket(ticket).toLowerCase().includes(termino),
        ))
    );
  }

  private get usuarioActualId(): number {
    return this.auth.usuarioActual()?.id ?? 0;
  }

  ngOnInit(): void {
    document.documentElement.setAttribute('data-wide', 'grid'); // ancho completo
    this.cargando.set(true);
    this.data.list<TableroColumna>('TableroColumna').subscribe((c) => this.columnas.set(c));
    this.data.list<TicketPrioridad>('TicketPrioridad').subscribe((p) => this.prioridades.set(p));
    this.data.list<TicketModulo>('TicketModulo').subscribe((m) => this.modulos.set(m));
    this.data.list<Sprint>('Sprint').subscribe((s) => this.sprints.set(s));
    // 'Usuario' no trae un campo nombreCompleto propio — hay que armarlo con
    // nombreCompletoUsuario(), si no el selector "Viendo tareas de" queda en blanco.
    this.data
      .list<Usuario>('Usuario')
      .subscribe((u) => this.usuarios.set(u.map((x) => ({ id: x.id, nombreCompleto: nombreCompletoUsuario(x) }))));
    // Se pide primero Proyecto para poder filtrar Ticket a solo los proyectos
    // "reales" (no esPrueba) — un proyecto de prueba de rendimiento puede
    // tener decenas de miles de tickets sintéticos, y sin este filtro este
    // Dashboard (que combina TODOS los proyectos) intentaría traerlos todos,
    // con el mismo riesgo de 504/ERR_INSUFFICIENT_RESOURCES visto antes al
    // traer tickets sin filtrar.
    this.data.list<ProyectoOpcion>('Proyecto').subscribe((p) => {
      this.proyectos.set(p);
      if (this.modoServidor) {
        // Las listas y conteos los trae el effect de modo servidor.
        this.proyectosListos.set(true);
        return;
      }
      const idsProyectosReales = p.filter((x) => !x.esPrueba).map((x) => x.id);
      this.data.listarColumnas<Ticket>('Ticket', { proyectoId: idsProyectosReales }, COLUMNAS_TICKET_VISTAS).subscribe({
        next: (tickets) => {
        this.tickets.set(tickets);
        this.cargando.set(false);
        // TicketEtiqueta es una tabla "multiplicador" (muchas filas por
        // ticket, de TODOS los proyectos): se acota a solo los tickets que
        // existen, en vez de traer la tabla completa de la empresa — mismo
        // riesgo de 504 Gateway Timeout que ya se corrigió en el dashboard
        // de ventas.
        const idsTickets = tickets.map((t) => t.id);
        if (idsTickets.length === 0) {
          this.etiquetasPorTicket.set(new Map());
          return;
        }
        this.data.listarPorIds<TicketEtiqueta>('TicketEtiqueta', 'ticketId', idsTickets).subscribe((etiquetas) => {
          const mapa = new Map<number, TicketEtiqueta[]>();
          for (const e of etiquetas) {
            const arr = mapa.get(e.ticketId) ?? [];
            arr.push(e);
            mapa.set(e.ticketId, arr);
          }
          this.etiquetasPorTicket.set(mapa);
        });
        },
        error: () => this.cargando.set(false),
      });
    });
    if (!this.modoServidor) {
      this.data
        .list<TicketSeguidor>('TicketSeguidor', { usuarioId: this.usuarioActualId })
        .subscribe((seguidos) => this.seguidos.set(seguidos));
    }
  }

  private readonly proyectosListos = signal(false);

  /** Filtros del servidor equivalentes a los de la pantalla (persona vista,
   *  modo asignado/reportado, proyecto, módulo, prioridad y texto). El texto
   *  busca en folio, folio interno y título (las etiquetas y el nombre de
   *  sprint solo se buscan en la ruta sin bandera). */
  private filtrosBaseSrv(): FiltrosTicketsServidor {
    const id = this.usuarioViendoId();
    // solo_activos: false — igual que la ruta sin bandera, que tampoco
    // excluye los tickets dados de baja (comportamiento vigente; ver informe).
    const f: FiltrosTicketsServidor = { excluir_prueba: true, solo_activos: false };
    if (id !== this.ID_TODOS) {
      if (this.modoAsignacion() === 'reportado') f.reportado_por_usuario_id = id;
      else f.asignado_usuario_id = id;
    }
    if (this.filtroProyectoId()) f.proyecto_ids = [this.filtroProyectoId()];
    const modulo = this.filtroModuloId();
    if (modulo) f.modulo_id = modulo === -1 ? 0 : modulo;
    if (this.filtroPrioridadId()) f.prioridad_id = this.filtroPrioridadId();
    const texto = this.filtroTexto().trim();
    if (texto) f.texto = texto;
    return f;
  }

  private readonly _efectoServidor = effect(() => {
    if (!this.modoServidor || !this.proyectosListos()) return;
    const base = this.filtrosBaseSrv();
    if (this.temporizadorSrv) clearTimeout(this.temporizadorSrv);
    // Pausa corta para no consultar en cada tecla del buscador.
    this.temporizadorSrv = setTimeout(() => untracked(() => void this.cargarServidor(base)), 350);
  });

  private async cargarServidor(base: FiltrosTicketsServidor, masPendientes = false): Promise<void> {
    const vigente = ++this.consultaSrvVigente;
    this.cargando.set(!masPendientes);
    this.errorSrv.set(null);
    try {
      if (masPendientes) {
        const pagina = await this.srv.consulta({ ...base, resuelto: false }, 'sla', 'asc', this.pendientesSrv().length);
        if (vigente !== this.consultaSrvVigente) return;
        this.pendientesSrv.update((a) => [...a, ...pagina.tickets]);
        this.totalPendientesSrv.set(pagina.total);
        return;
      }
      const { asignado_usuario_id, reportado_por_usuario_id, ...sinPersona } = base;
      void asignado_usuario_id;
      void reportado_por_usuario_id;
      const [conteos, pendientes, resueltos, seguidos] = await Promise.all([
        this.srv.conteos(base),
        this.srv.consulta({ ...base, resuelto: false }, 'sla'),
        this.srv.consulta({ ...base, resuelto: true }, 'fechaCreacion', 'desc', 0, 8),
        this.srv.consulta({ ...sinPersona, seguidor_usuario_id: this.usuarioActualId }, 'sla'),
      ]);
      if (vigente !== this.consultaSrvVigente) return;
      this.conteosSrv.set(conteos);
      this.pendientesSrv.set(pendientes.tickets);
      this.totalPendientesSrv.set(pendientes.total);
      this.resueltosSrv.set(resueltos.tickets);
      this.seguidosSrv.set(seguidos.tickets);
      this.totalSeguidosSrv.set(seguidos.total);
    } catch (e) {
      if (vigente === this.consultaSrvVigente) this.errorSrv.set((e as Error).message);
    } finally {
      if (vigente === this.consultaSrvVigente) this.cargando.set(false);
    }
  }

  /** "Cargar más" de Tareas pendientes (modo servidor, de 200 en 200). */
  cargarMasPendientes(): void {
    void this.cargarServidor(this.filtrosBaseSrv(), true);
  }

  protected readonly LIMITE_LISTA = LIMITE_LISTA_TICKETS;

  private etiquetasDe(ticketId: number): TicketEtiqueta[] {
    return this.etiquetasPorTicket().get(ticketId) ?? [];
  }

  cambiarUsuarioViendo(id: string | number): void {
    this.usuarioViendoId.set(Number(id));
  }

  /** id 0 es el valor centinela de "Todos" en el selector "Viendo tareas de"
   *  (misma convención que filtroAsignadoId en KanbanComponent) — NO se resuelve
   *  aquí adentro de nombreUsuario(), porque esa misma función también se usa
   *  para pintar el "asignado a" de un ticket individual (donde 0/sin asignar
   *  debe seguir mostrando "—", nunca "Todos"). */
  protected readonly ID_TODOS = 0;

  nombreUsuario(id: number): string {
    return this.usuarios().find((u) => Number(u.id) === Number(id))?.nombreCompleto ?? '—';
  }

  /** Etiqueta para "a quién se está viendo" en el encabezado/selector — a diferencia
   *  de nombreUsuario(), aquí sí resuelve el centinela ID_TODOS a "Todos". */
  protected etiquetaUsuarioViendo(id: number): string {
    return Number(id) === this.ID_TODOS ? 'Todos' : this.nombreUsuario(id);
  }

  esUsuarioActual(id: number): boolean {
    return Number(id) === this.usuarioActualId;
  }

  /** Abre el ticket directo en el tablero Kanban de su proyecto (misma pestaña). Ya no se
   *  dispara al hacer clic en cualquier parte de la fila (ver columna "Acciones" del
   *  grid) — así conviven sin ambigüedad con el ordenamiento por columna y no hay dos
   *  formas distintas de "activar" la misma fila. */
  abrirTicket(ticket: Ticket): void {
    this.router.navigate(['/proyectos/tablero'], { queryParams: { ticket: ticket.id } });
  }

  protected readonly viendoAMi = computed(() => this.usuarioViendoId() === this.usuarioActualId);

  /** Última columna (por orden) del tablero de cada proyecto — se considera "resuelto" al llegar ahí. */
  private readonly ultimaColumnaPorProyecto = computed(() => {
    const porProyecto = new Map<number, TableroColumna[]>();
    for (const c of this.columnas()) {
      const id = Number(c.proyectoId);
      const arr = porProyecto.get(id) ?? [];
      arr.push(c);
      porProyecto.set(id, arr);
    }
    const mapa = new Map<number, number>();
    for (const [proyectoId, cols] of porProyecto) {
      const ordenadas = [...cols].sort((a, b) => a.orden - b.orden);
      const ultima = ordenadas[ordenadas.length - 1];
      if (ultima) mapa.set(proyectoId, Number(ultima.id));
    }
    return mapa;
  });

  private estaResuelto(ticket: Ticket): boolean {
    if (this.modoServidor && 'resuelto' in ticket) return (ticket as TicketServidor).resuelto;
    return this.ultimaColumnaPorProyecto().get(Number(ticket.proyectoId)) === Number(ticket.tableroColumnaId);
  }

  /** Igual que en KanbanComponent: por debajo de 1h en minutos, por debajo de 24h en horas
   *  y a partir de ahí en días + horas (p.ej. "faltan 3d 12h"), más fácil de leer que un
   *  número grande de horas. */
  private tiempoRestante(totalMinutos: number): string {
    if (totalMinutos < 60) return `faltan ${totalMinutos}min`;

    const totalHoras = Math.round(totalMinutos / 60);
    if (totalHoras < 24) return `faltan ${totalHoras}h`;

    const dias = Math.floor(totalHoras / 24);
    const horas = totalHoras % 24;
    return horas > 0 ? `faltan ${dias}d ${horas}h` : `faltan ${dias}d`;
  }

  private slaDe(ticket: Ticket): { clase: ClaseSla | null; texto: string } {
    const prioridad = this.prioridades().find((p) => Number(p.id) === Number(ticket.ticketPrioridadId));
    if (!prioridad?.vigenciaHoras || !ticket.fechaCreacion || this.estaResuelto(ticket)) {
      return { clase: null, texto: '' };
    }
    const creado = new Date(ticket.fechaCreacion).getTime();
    const deadline = creado + prioridad.vigenciaHoras * 3600000;
    const warnAt = deadline - (prioridad.avisoHoras || 0) * 3600000;
    const ahora = Date.now();
    if (ahora >= deadline) return { clase: 'sla-expired', texto: '🔥 Vencido' };
    if (ahora >= warnAt) return { clase: 'sla-warning', texto: '⏰ Por vencer' };
    const totalMin = Math.round((deadline - ahora) / 60000);
    const texto = `🕐 ${this.tiempoRestante(totalMin)}`;
    return { clase: 'sla-ok', texto };
  }

  /** Nombre del sprint de un ticket, o 'Backlog' si no tiene ninguno asignado —
   *  mismo criterio que Kanban/Lista de tickets (kanban.component.ts::nombreSprint),
   *  reutilizado aquí también para poder buscar por sprint en el filtro de texto. */
  protected nombreSprintDeTicket(ticket: Ticket): string {
    if (!ticket.sprintId) return 'Backlog';
    return this.sprints().find((s) => Number(s.id) === Number(ticket.sprintId))?.nombre ?? 'Backlog';
  }

  private aResumen(ticket: Ticket): TicketResumen {
    const proyecto = this.proyectos().find((p) => Number(p.id) === Number(ticket.proyectoId));
    const columna = this.columnas().find((c) => Number(c.id) === Number(ticket.tableroColumnaId));
    const prioridad = this.prioridades().find((p) => Number(p.id) === Number(ticket.ticketPrioridadId));
    const modulo = this.modulos().find((m) => Number(m.id) === Number(ticket.ticketModuloId));
    const sla = this.slaDe(ticket);
    return {
      ticket,
      proyectoClave: proyecto?.clave ?? '—',
      proyectoNombre: proyecto?.nombre ?? '—',
      columnaNombre: columna?.nombre ?? '—',
      moduloNombre: modulo ? `${modulo.icono} ${modulo.nombre}`.trim() : 'Sin módulo',
      prioridadNombre: prioridad?.nombre ?? '—',
      prioridadColor: prioridad?.codigoHex ?? '#999',
      asignadoNombre: this.nombreUsuario(Number(ticket.asignadoUsuarioId)),
      clase: sla.clase,
      texto: sla.texto,
      critica: prioridad?.critica === true,
      sprintNombre: this.nombreSprintDeTicket(ticket),
    };
  }

  /** Todos los tickets asignados a (o, en modo "reportado", dados de alta por) la
   *  persona que se está viendo (resueltos y pendientes), o de TODOS los usuarios
   *  si se eligió "Todos" en el selector. */
  protected readonly ticketsDeUsuarioViendo = computed(() => {
    const id = this.usuarioViendoId();
    const campo: keyof Pick<Ticket, 'asignadoUsuarioId' | 'reportadoPorUsuarioId'> =
      this.modoAsignacion() === 'reportado' ? 'reportadoPorUsuarioId' : 'asignadoUsuarioId';
    return this.tickets()
      .filter((t) => (id === this.ID_TODOS || Number(t[campo]) === id) && this.coincideFiltros(t))
      .map((t) => this.aResumen(t));
  });

  protected readonly pendientes = computed(() =>
    this.modoServidor
      ? this.pendientesSrv().map((t) => this.aResumen(t))
      : this.ticketsDeUsuarioViendo().filter((r) => !this.estaResuelto(r.ticket)),
  );
  protected readonly resueltos = computed(() =>
    this.modoServidor
      ? this.resueltosSrv().map((t) => this.aResumen(t))
      : this.ticketsDeUsuarioViendo().filter((r) => this.estaResuelto(r.ticket)),
  );
  protected readonly porVencer = computed(() => this.ticketsDeUsuarioViendo().filter((r) => r.clase === 'sla-warning'));
  protected readonly vencidos = computed(() => this.ticketsDeUsuarioViendo().filter((r) => r.clase === 'sla-expired'));
  /** Tickets con Prioridad crítica (p.ej. "DETIENE OPERACION") que aún no están resueltos —
   *  igual que "Vencidos"/"Por vencer", es un subconjunto de ticketsDeUsuarioViendo(). */
  protected readonly criticos = computed(() =>
    this.ticketsDeUsuarioViendo().filter((r) => r.critica && !this.estaResuelto(r.ticket)),
  );

  /** Números de las tarjetas: en modo servidor vienen de fn_tickets_conteos
   *  (todo el conjunto filtrado, no solo lo cargado). */
  protected readonly nCriticos = computed(() => (this.modoServidor ? (this.conteosSrv()?.criticos ?? 0) : this.criticos().length));
  protected readonly nAsignados = computed(() =>
    this.modoServidor ? (this.conteosSrv()?.tickets ?? 0) : this.ticketsDeUsuarioViendo().length,
  );
  protected readonly nPendientes = computed(() =>
    this.modoServidor ? (this.conteosSrv()?.pendientes ?? 0) : this.pendientes().length,
  );
  protected readonly nPorVencer = computed(() => (this.modoServidor ? (this.conteosSrv()?.porVencer ?? 0) : this.porVencer().length));
  protected readonly nVencidos = computed(() => (this.modoServidor ? (this.conteosSrv()?.vencidos ?? 0) : this.vencidos().length));
  protected readonly nResueltos = computed(() => (this.modoServidor ? (this.conteosSrv()?.resueltos ?? 0) : this.resueltos().length));

  private readonly pesoSla: Record<'sla-expired' | 'sla-warning' | 'sla-ok' | 'sin-sla', number> = {
    'sla-expired': 0,
    'sla-warning': 1,
    'sla-ok': 2,
    'sin-sla': 3,
  };

  /** Columnas por las que se puede ordenar manualmente la tabla "Tareas pendientes"
   *  (clic en el encabezado, mismo patrón/iconos ↕ ↑ ↓ que app-data-table). */
  protected readonly campoOrdenPendientes = signal<CampoOrdenPendientes | null>(null);
  protected readonly direccionOrdenPendientes = signal<'asc' | 'desc'>('asc');

  ordenarPendientesPor(campo: CampoOrdenPendientes): void {
    if (this.campoOrdenPendientes() === campo) {
      this.direccionOrdenPendientes.update((direccion) => (direccion === 'asc' ? 'desc' : 'asc'));
    } else {
      this.campoOrdenPendientes.set(campo);
      this.direccionOrdenPendientes.set('asc');
    }
  }

  indicadorOrdenPendientes(campo: CampoOrdenPendientes): string {
    if (this.campoOrdenPendientes() !== campo) return '↕';
    return this.direccionOrdenPendientes() === 'asc' ? '↑' : '↓';
  }

  private valorOrdenPendientes(r: TicketResumen, campo: CampoOrdenPendientes): string {
    switch (campo) {
      case 'folio':
        return r.ticket.numeroTicket ?? '';
      case 'folioInterno':
        return r.ticket.folioInterno ?? '';
      case 'titulo':
        return r.ticket.titulo ?? '';
      case 'proyecto':
        return `${r.proyectoClave} ${r.proyectoNombre}`;
      case 'modulo':
        return r.moduloNombre ?? '';
      case 'sprint':
        return r.sprintNombre ?? '';
      case 'asignado':
        return r.asignadoNombre ?? '';
      case 'estado':
        return r.columnaNombre ?? '';
      case 'prioridad':
        return r.prioridadNombre ?? '';
      case 'vigencia':
        return r.texto ?? '';
    }
  }

  /** Pendientes ordenados: por defecto, primero lo más urgente (SLA) y luego lo más
   *  reciente (igual que el prototipo); si el usuario le da clic a un encabezado de
   *  columna, se ordena por ese campo en su lugar (asc/desc, alternando con cada clic). */
  protected readonly pendientesOrdenados = computed(() => {
    const base = this.pendientes();
    const campo = this.campoOrdenPendientes();
    if (!campo) {
      return [...base].sort(
        (a, b) =>
          this.pesoSla[a.clase ?? 'sin-sla'] - this.pesoSla[b.clase ?? 'sin-sla'] ||
          (b.ticket.fechaCreacion ?? '').localeCompare(a.ticket.fechaCreacion ?? ''),
      );
    }
    const direccion = this.direccionOrdenPendientes() === 'asc' ? 1 : -1;
    return base
      .map((r, indice) => ({ r, indice }))
      .sort((a, b) => {
        const resultado = this.valorOrdenPendientes(a.r, campo).localeCompare(
          this.valorOrdenPendientes(b.r, campo),
          undefined,
          { numeric: true, sensitivity: 'base' },
        );
        return resultado === 0 ? a.indice - b.indice : resultado * direccion;
      })
      .map(({ r }) => r);
  });

  /** Resueltos: solo los 8 más recientes, igual que el prototipo. */
  protected readonly resueltosMostrados = computed(() =>
    [...this.resueltos()]
      .sort((a, b) => (b.ticket.fechaCreacion ?? '').localeCompare(a.ticket.fechaCreacion ?? ''))
      .slice(0, 8),
  );

  exportarPendientesCsv(): void {
    const nombre = this.etiquetaUsuarioViendo(this.usuarioViendoId());
    const filas = this.pendientesOrdenados().map((r) => ({
      folio: r.ticket.numeroTicket,
      titulo: r.ticket.titulo,
      proyecto: `${r.proyectoClave} — ${r.proyectoNombre}`,
      modulo: r.moduloNombre,
      estado: r.columnaNombre,
      prioridad: r.prioridadNombre,
    }));

    exportarCsv(
      `tareas-${nombre}.csv`,
      [
        { clave: 'folio', etiqueta: 'Folio' },
        { clave: 'titulo', etiqueta: 'Título' },
        { clave: 'proyecto', etiqueta: 'Proyecto' },
        { clave: 'modulo', etiqueta: 'Módulo' },
        { clave: 'estado', etiqueta: 'Estado' },
        { clave: 'prioridad', etiqueta: 'Prioridad' },
      ],
      filas,
    );
  }

  protected readonly ticketsQueSigo = computed(() => {
    if (this.modoServidor) return this.seguidosSrv().map((t) => this.aResumen(t));
    const idsSeguidos = new Set(this.seguidos().map((s) => Number(s.ticketId)));
    return this.tickets()
      .filter((t) => idsSeguidos.has(Number(t.id)) && this.coincideFiltros(t))
      .map((t) => this.aResumen(t));
  });

  /** "Tickets que sigo" es una lista de tarjetas, no una tabla — el orden se elige
   *  con un selector "Ordenar por" en vez de encabezados clicables. Por defecto,
   *  igual criterio de urgencia que "Tareas pendientes". */
  protected readonly campoOrdenSeguidos = signal<CampoOrdenSeguidos>('vigencia');
  protected readonly direccionOrdenSeguidos = signal<'asc' | 'desc'>('asc');

  cambiarCampoOrdenSeguidos(valor: string): void {
    this.campoOrdenSeguidos.set(valor as CampoOrdenSeguidos);
  }

  alternarDireccionOrdenSeguidos(): void {
    this.direccionOrdenSeguidos.update((direccion) => (direccion === 'asc' ? 'desc' : 'asc'));
  }

  private valorOrdenSeguidos(r: TicketResumen, campo: CampoOrdenSeguidos): string {
    switch (campo) {
      case 'folio':
        return r.ticket.numeroTicket ?? '';
      case 'titulo':
        return r.ticket.titulo ?? '';
      case 'proyecto':
        return `${r.proyectoClave} ${r.proyectoNombre}`;
      case 'estado':
        return r.columnaNombre ?? '';
      case 'vigencia':
        return String(this.pesoSla[r.clase ?? 'sin-sla']);
    }
  }

  protected readonly ticketsQueSigoOrdenados = computed(() => {
    const campo = this.campoOrdenSeguidos();
    const direccion = this.direccionOrdenSeguidos() === 'asc' ? 1 : -1;
    return this.ticketsQueSigo()
      .map((r, indice) => ({ r, indice }))
      .sort((a, b) => {
        const resultado = this.valorOrdenSeguidos(a.r, campo).localeCompare(
          this.valorOrdenSeguidos(b.r, campo),
          undefined,
          { numeric: true, sensitivity: 'base' },
        );
        return resultado === 0 ? a.indice - b.indice : resultado * direccion;
      })
      .map(({ r }) => r);
  });
}
