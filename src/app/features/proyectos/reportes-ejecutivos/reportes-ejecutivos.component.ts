import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { DataClientService } from '../../../core/services/data-client.service';
import { PreferenciasGridService } from '../../../shared/services/preferencias-grid.service';
import { ColumnaCsv, exportarCsv } from '../../../shared/utils/csv.util';
import { colorBadgeFondo, colorBadgeTexto } from '../kanban/avatar.util';
import { Ticket, TicketHistorialEstado, UsuarioOpcion, COLUMNAS_TICKET_VISTAS } from '../kanban/ticket.model';
import { Sprint } from '../sprints/sprint.model';
import { ProyectoOpcion, TableroColumna } from '../tableros/tablero-columna.model';
import { ProyectosServidorService, ReportesEjecutivosServidor } from '../shared/proyectos-servidor.service';
import { TicketPrioridad } from '../ticket-prioridades/ticket-prioridad.model';
import { TicketModulo } from '../ticket-modulos/ticket-modulo.model';
import { Usuario, nombreCompletoUsuario } from '../../seguridad/usuarios/usuario.model';

type Pestana = 'hecho' | 'pendiente' | 'sprint' | 'velocidad' | 'cfd' | 'control';
type Metrica = 'tickets' | 'horas';
type OrdenSprint = 'nombre' | 'estado' | 'fecha' | 'tickets' | 'horas';
type OrdenTicket = 'folio' | 'folioInterno' | 'titulo' | 'estado' | 'prioridad' | 'modulo' | 'asignado' | 'horas';

interface PuntoBarra {
  etiqueta: string;
  valor: number;
}

interface SegmentoColumna {
  columnaId: number;
  inicioMs: number;
  finMs: number;
}

interface PuntoControl {
  fecha: string;
  dias: number;
  folio: string;
  titulo: string;
}

interface SerieCfd {
  nombre: string;
  color: string;
  valores: number[];
}

const COLORES_SERIE = ['var(--indigo)', 'var(--amber)', 'var(--teal)', 'var(--danger)', 'var(--accent)', 'var(--client)', 'var(--technical)'];

/**
 * "Reportes ejecutivos" (Gestión de Proyectos → Reportes) — 6 gráficas pensadas
 * para nivel directivo, todo calculado del lado del cliente a partir de los
 * GetList ya disponibles (mismo criterio que Resumen Ejecutivo, sin requerir
 * ningún SP de agregación):
 *
 *  1. Trabajo hecho     — tickets resueltos por mes (conteo u horas estimadas).
 *  2. Trabajo pendiente — tickets pendientes por columna del tablero.
 *  3. Reporte de sprint — resumen de un sprint (completado vs. total).
 *  4. Velocidad         — trabajo completado por sprint cerrado (clásica de Scrum).
 *  5. Diagrama de flujo acumulado (CFD) — cuántos tickets había en cada etapa
 *     cada día, reconstruido a partir de TicketHistorialEstado (el log de
 *     cambios de columna que ya se genera en KanbanComponent.moverTicketAColumna).
 *     OJO: como ese historial solo tiene los movimientos hechos desde que existe
 *     ese campo, entre más reciente sea un proyecto/columna, más "plano" se verá
 *     el diagrama al principio — se va enriqueciendo solo con el uso diario.
 *  6. Gráfica de control — tiempo de ciclo (días de creación a resolución) de
 *     cada ticket resuelto, con promedio y percentil 85 — mismo TicketHistorialEstado.
 *
 * CFD y Control chart reconstruyen, para cada ticket, en qué columna estuvo y
 * durante qué rango de tiempo (segmentosDeTicket) encadenando TicketHistorialEstado
 * en orden; el primer tramo (antes del primer movimiento registrado) usa
 * Ticket.fechaCreacion como inicio.
 */
@Component({
  selector: 'app-reportes-ejecutivos',
  standalone: true,
  imports: [],
  templateUrl: './reportes-ejecutivos.component.html',
  styleUrl: './reportes-ejecutivos.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReportesEjecutivosComponent implements OnInit {
  // Pantalla a ancho completo (html[data-wide='grid'] en styles.scss).
  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
  }

  private readonly data = inject(DataClientService);
  protected readonly preferenciasGrid = inject(PreferenciasGridService);
  private readonly MS_POR_DIA = 86400000;

  protected readonly cargando = signal(false);

  /** Mandato 90.6 (SQL B7, bandera proyectosAgregados): las 6 gráficas salen
   *  de proyectos.fn_reportes_ejecutivos (un JSON acotado) y la tabla de
   *  tickets del sprint elegido de fn_tickets_consulta. No se descargan los
   *  tickets ni el historial de toda la empresa. Corrige además el CFD del
   *  día de HOY, que en la ruta sin bandera sale en cero (hallazgo 90.6-P07). */
  private readonly srv = inject(ProyectosServidorService);
  protected readonly modoServidor = this.srv.activo;
  private readonly reporteSrv = signal<ReportesEjecutivosServidor>({});
  private readonly ticketsSprintSrv = signal<{ sprintId: number; tickets: Ticket[] } | null>(null);
  protected readonly errorSrv = signal<string | null>(null);
  private readonly proyectosListos = signal(false);
  private consultaReporteVigente = 0;
  private consultaSprintVigente = 0;

  private readonly _efectoReporteSrv = effect(() => {
    if (!this.modoServidor || !this.proyectosListos()) return;
    const proyectoId = this.proyectoId();
    const dias = this.diasCfd();
    const vigente = ++this.consultaReporteVigente;
    this.cargando.set(true);
    this.errorSrv.set(null);
    this.srv
      .reportesEjecutivos(proyectoId || null, dias, null)
      .then((r) => {
        if (vigente === this.consultaReporteVigente) this.reporteSrv.set(r);
      })
      .catch((e: Error) => {
        if (vigente === this.consultaReporteVigente) this.errorSrv.set(e.message);
      })
      .finally(() => {
        if (vigente === this.consultaReporteVigente) this.cargando.set(false);
      });
  });

  /** Sprint mostrado en el detalle (el elegido o el más reciente). */
  private readonly sprintDetalleId = computed(() => {
    const disponibles = this.sprintsDelProyecto();
    return Number(this.sprintSeleccionadoId() || disponibles[0]?.id || 0);
  });

  private readonly _efectoSprintSrv = effect(() => {
    if (!this.modoServidor || !this.proyectosListos()) return;
    const proyectoId = this.proyectoId();
    const sprintId = this.sprintDetalleId();
    const vigente = ++this.consultaSprintVigente;
    if (!proyectoId || !sprintId) {
      this.ticketsSprintSrv.set(null);
      return;
    }
    this.srv
      .consultaCompleta({ proyecto_ids: [proyectoId], sprint_id: sprintId, excluir_prueba: true, solo_activos: true }, 'numeroTicket')
      .then((pagina) => {
        if (vigente === this.consultaSprintVigente) this.ticketsSprintSrv.set({ sprintId, tickets: pagina.tickets });
      })
      .catch((e: Error) => {
        if (vigente === this.consultaSprintVigente) this.errorSrv.set(e.message);
      });
  });
  protected readonly pestana = signal<Pestana>('hecho');
  protected readonly metrica = signal<Metrica>('tickets');
  /** 0 = "Todos los proyectos" — válido para Trabajo hecho/pendiente/Control;
   *  Sprint/Velocidad/CFD necesitan un proyecto concreto (columnas y sprints
   *  son propios de cada proyecto, no comparables entre sí). */
  protected readonly proyectoId = signal<number>(0);
  protected readonly sprintSeleccionadoId = signal<number>(0);
  protected readonly diasCfd = signal<number>(30);

  protected readonly proyectos = signal<ProyectoOpcion[]>([]);
  protected readonly columnas = signal<TableroColumna[]>([]);
  protected readonly tickets = signal<Ticket[]>([]);
  protected readonly sprints = signal<Sprint[]>([]);
  protected readonly historial = signal<TicketHistorialEstado[]>([]);
  protected readonly prioridades = signal<TicketPrioridad[]>([]);
  protected readonly modulos = signal<TicketModulo[]>([]);
  protected readonly usuarios = signal<UsuarioOpcion[]>([]);

  /** Orden de la tabla "Todos los sprints" — por defecto el más reciente primero
   *  (mismo orden que ya traía sprintsDelProyecto), pero cualquier columna se
   *  puede usar para ordenar (mismo patrón th-ordenable que Balanceo). */
  protected readonly ordenSprintPor = signal<OrdenSprint>('fecha');
  protected readonly ordenSprintDireccion = signal<'desc' | 'asc'>('desc');

  ngOnInit(): void {
    document.documentElement.setAttribute('data-wide', 'grid'); // ancho completo
    this.cargando.set(true);
    this.data.list<TableroColumna>('TableroColumna').subscribe((c) => this.columnas.set(c));
    this.data.list<Sprint>('Sprint').subscribe((s) => this.sprints.set(s));
    this.data.list<TicketPrioridad>('TicketPrioridad').subscribe((p) => this.prioridades.set(p));
    this.data.list<TicketModulo>('TicketModulo').subscribe((m) => this.modulos.set(m));
    // 'Usuario' no trae un campo nombreCompleto propio — hay que armarlo con
    // nombreCompletoUsuario(), igual que en Mi Dashboard/Resumen ejecutivo/Kanban.
    this.data
      .list<Usuario>('Usuario')
      .subscribe((u) => this.usuarios.set(u.map((x) => ({ id: x.id, nombreCompleto: nombreCompletoUsuario(x) }))));
    // Se pide primero Proyecto para poder filtrar Ticket a solo los proyectos
    // "reales" (no esPrueba) — un proyecto de prueba de rendimiento puede
    // tener decenas de miles de tickets sintéticos, y sin este filtro este
    // reporte (que combina TODOS los proyectos) intentaría traerlos todos, con
    // el mismo riesgo de 504/ERR_INSUFFICIENT_RESOURCES visto antes al traer
    // tickets sin filtrar.
    this.data.list<ProyectoOpcion>('Proyecto').subscribe((p) => {
      this.proyectos.set(p);
      if (this.modoServidor) {
        this.proyectosListos.set(true);
        return;
      }
      const idsProyectosReales = p.filter((x) => !x.esPrueba).map((x) => x.id);
      this.data.listarColumnas<Ticket>('Ticket', { proyectoId: idsProyectosReales }, COLUMNAS_TICKET_VISTAS).subscribe((t) => {
      this.tickets.set(t);
      this.cargando.set(false);
      // TicketHistorialEstado es una tabla "multiplicador" (muchas filas por
      // ticket, crece sin límite): se acota a solo los tickets que existen, en
      // vez de traer el historial de cambios de columna de TODA la empresa —
      // mismo riesgo de 504 Gateway Timeout que ya se corrigió en el dashboard
      // de ventas.
      const idsTickets = t.map((x) => x.id);
      if (idsTickets.length === 0) {
        this.historial.set([]);
        return;
      }
      this.data
        .listarPorIds<TicketHistorialEstado>('TicketHistorialEstado', 'ticketId', idsTickets)
        .subscribe((h) => this.historial.set(h));
      });
    });
  }

  protected ordenarSprintsPor(campo: OrdenSprint): void {
    if (this.ordenSprintPor() === campo) {
      this.ordenSprintDireccion.update((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      this.ordenSprintPor.set(campo);
      // Nombre/Estatus se leen mejor de A-Z por defecto; Fecha/Tickets/Horas, de
      // mayor a menor (lo más reciente o lo más avanzado primero).
      this.ordenSprintDireccion.set(campo === 'nombre' || campo === 'estado' ? 'asc' : 'desc');
    }
  }

  protected indicadorOrdenSprint(campo: OrdenSprint): string {
    if (this.ordenSprintPor() !== campo) return '';
    return this.ordenSprintDireccion() === 'desc' ? ' ▾' : ' ▴';
  }

  protected nombreUsuario(id: number | null): string {
    if (!id) return 'Sin asignar';
    return this.usuarios().find((u) => Number(u.id) === Number(id))?.nombreCompleto ?? '—';
  }

  protected nombrePrioridad(id: number): string {
    return this.prioridades().find((p) => Number(p.id) === Number(id))?.nombre ?? '—';
  }

  private colorPrioridad(id: number): string | undefined {
    return this.prioridades().find((p) => Number(p.id) === Number(id))?.codigoHex;
  }

  protected textoPrioridad(id: number): string {
    return colorBadgeTexto(this.colorPrioridad(id));
  }

  protected fondoPrioridad(id: number): string {
    return colorBadgeFondo(this.colorPrioridad(id));
  }

  protected nombreColumna(id: number): string {
    return this.columnas().find((c) => Number(c.id) === Number(id))?.nombre ?? '—';
  }

  /** Módulo/área del sistema del ticket (Catálogos → Módulos de ticket,
   *  ver ticket-modulos/ticket-modulo.model.ts) — opcional: un ticket sin
   *  módulo asignado se ve como "—", igual que Folio interno vacío. */
  protected nombreModulo(id: number | null): string {
    if (!id) return '—';
    return this.modulos().find((m) => Number(m.id) === Number(id))?.nombre ?? '—';
  }

  protected iconoModulo(id: number | null): string | null {
    if (!id) return null;
    return this.modulos().find((m) => Number(m.id) === Number(id))?.icono ?? null;
  }

  /** Página actual de la lista de tickets del sprint — mismo footer/paginación
   *  (◂ Anterior · Página X de Y · Siguiente ▸) que <app-data-table>, con el
   *  tamaño de página que diga la preferencia "Registros por página" (Panel de
   *  Control → Apariencia → Tablas y listados / PreferenciasGridService). El CSV
   *  exporta siempre TODOS los tickets, sin importar la página en pantalla. */
  protected readonly paginaTicketsSprint = signal(1);
  protected readonly ordenTicketsPor = signal<OrdenTicket | null>(null);
  protected readonly ordenTicketsDireccion = signal<'asc' | 'desc'>('asc');

  protected totalPaginasTickets(totalTickets: number): number {
    return Math.max(1, Math.ceil(totalTickets / this.preferenciasGrid.tamanoPagina()));
  }

  /** Página realmente aplicada — nunca mayor al total actual, por si el sprint
   *  cambió o la preferencia de tamaño de página se redujo mientras se veía
   *  una página más adelante. */
  protected paginaActualTickets(totalTickets: number): number {
    return Math.min(this.paginaTicketsSprint(), this.totalPaginasTickets(totalTickets));
  }

  protected ticketsVisibles(tickets: Ticket[]): Ticket[] {
    const tamano = this.preferenciasGrid.tamanoPagina();
    const ordenados = this.ordenarTickets(tickets);
    const inicio = (this.paginaActualTickets(tickets.length) - 1) * tamano;
    return ordenados.slice(inicio, inicio + tamano);
  }

  protected irAPaginaTickets(pagina: number): void {
    this.paginaTicketsSprint.set(pagina);
  }

  /** Ordenar la tabla "Tickets del sprint" por cualquier columna (mismo patrón
   *  th-ordenable que "Todos los sprints" y Balanceo) — reinicia a la página 1
   *  para no quedar viendo una página que ya no corresponde al nuevo orden. */
  protected ordenarTicketsPor(campo: OrdenTicket): void {
    if (this.ordenTicketsPor() === campo) {
      this.ordenTicketsDireccion.update((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      this.ordenTicketsPor.set(campo);
      this.ordenTicketsDireccion.set('asc');
    }
    this.paginaTicketsSprint.set(1);
  }

  protected indicadorOrdenTickets(campo: OrdenTicket): string {
    if (this.ordenTicketsPor() !== campo) return '';
    return this.ordenTicketsDireccion() === 'desc' ? ' ▾' : ' ▴';
  }

  private ordenarTickets(tickets: Ticket[]): Ticket[] {
    const campo = this.ordenTicketsPor();
    if (!campo) return tickets;
    const direccion = this.ordenTicketsDireccion() === 'desc' ? -1 : 1;
    const valorDe = (t: Ticket): number | string => {
      switch (campo) {
        case 'folio':
          return t.numeroTicket.toLowerCase();
        case 'folioInterno':
          return (t.folioInterno ?? '').toLowerCase();
        case 'titulo':
          return t.titulo.toLowerCase();
        case 'estado':
          return this.nombreColumna(t.tableroColumnaId).toLowerCase();
        case 'prioridad':
          return this.nombrePrioridad(t.ticketPrioridadId).toLowerCase();
        case 'modulo':
          return this.nombreModulo(t.ticketModuloId).toLowerCase();
        case 'asignado':
          return this.nombreUsuario(t.asignadoUsuarioId).toLowerCase();
        case 'horas':
          return this.horasDeTicket(t);
      }
    };
    return [...tickets].sort((a, b) => {
      const va = valorDe(a);
      const vb = valorDe(b);
      const cmp = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
      return direccion * cmp || a.numeroTicket.localeCompare(b.numeroTicket);
    });
  }

  protected exportarTicketsSprintCsv(sprint: Sprint, tickets: Ticket[]): void {
    const filas = tickets.map((t) => ({
      ...t,
      estadoTexto: this.nombreColumna(t.tableroColumnaId),
      prioridadTexto: this.nombrePrioridad(t.ticketPrioridadId),
      moduloTexto: this.nombreModulo(t.ticketModuloId),
      asignadoTexto: this.nombreUsuario(t.asignadoUsuarioId),
      horasTexto: this.horasDeTicket(t),
    }));

    const columnas: ColumnaCsv<(typeof filas)[number]>[] = [
      { clave: 'numeroTicket', etiqueta: 'Folio' },
      { clave: 'folioInterno', etiqueta: 'Folio interno' },
      { clave: 'titulo', etiqueta: 'Título' },
      { clave: 'estadoTexto', etiqueta: 'Estado' },
      { clave: 'prioridadTexto', etiqueta: 'Prioridad' },
      { clave: 'moduloTexto', etiqueta: 'Módulo' },
      { clave: 'asignadoTexto', etiqueta: 'Asignado a' },
      { clave: 'horasTexto', etiqueta: 'Horas est.' },
    ];

    const nombreArchivo = `sprint-${sprint.nombre}-tickets.csv`.replace(/[^a-z0-9.\-]+/gi, '-');
    exportarCsv(nombreArchivo, columnas, filas);
  }

  protected cambiarPestana(p: Pestana): void {
    this.pestana.set(p);
  }

  protected cambiarMetrica(m: Metrica): void {
    this.metrica.set(m);
  }

  protected cambiarProyecto(idTexto: string): void {
    this.proyectoId.set(Number(idTexto) || 0);
    this.sprintSeleccionadoId.set(0);
    this.paginaTicketsSprint.set(1);
    this.ordenTicketsPor.set(null);
  }

  protected cambiarSprintSeleccionado(idTexto: string): void {
    this.sprintSeleccionadoId.set(Number(idTexto) || 0);
    this.paginaTicketsSprint.set(1);
    this.ordenTicketsPor.set(null);
  }

  protected cambiarDiasCfd(diasTexto: string): void {
    this.diasCfd.set(Math.max(7, Math.min(180, Number(diasTexto) || 30)));
  }

  protected nombreProyecto(id: number): string {
    return this.proyectos().find((p) => Number(p.id) === Number(id))?.nombre ?? '—';
  }

  // ---------------------------------------------------------------------
  // Helpers compartidos (mismo criterio que Resumen Ejecutivo/Mi Dashboard)
  // ---------------------------------------------------------------------

  private readonly ultimaColumnaPorProyecto = computed(() => {
    const porProyecto = new Map<number, TableroColumna[]>();
    for (const c of this.columnas()) {
      const arr = porProyecto.get(Number(c.proyectoId)) ?? [];
      arr.push(c);
      porProyecto.set(Number(c.proyectoId), arr);
    }
    const mapa = new Map<number, number>();
    for (const [proyectoId, cols] of porProyecto) {
      const ordenadas = [...cols].sort((a, b) => b.orden - a.orden);
      if (ordenadas[0]) mapa.set(proyectoId, Number(ordenadas[0].id));
    }
    return mapa;
  });

  protected estaResuelto(ticket: Ticket): boolean {
    if (this.modoServidor && 'resuelto' in ticket) return Boolean((ticket as Ticket & { resuelto: boolean }).resuelto);
    return this.ultimaColumnaPorProyecto().get(Number(ticket.proyectoId)) === Number(ticket.tableroColumnaId);
  }

  private readonly historialPorTicket = computed(() => {
    const mapa = new Map<number, TicketHistorialEstado[]>();
    for (const h of this.historial()) {
      const arr = mapa.get(Number(h.ticketId)) ?? [];
      arr.push(h);
      mapa.set(Number(h.ticketId), arr);
    }
    for (const arr of mapa.values()) {
      arr.sort((a, b) => (a.fechaCreacion ?? '').localeCompare(b.fechaCreacion ?? ''));
    }
    return mapa;
  });

  /** Reconstruye, para un ticket, la lista de tramos {columna, desde, hasta} que
   *  ha recorrido — encadenando TicketHistorialEstado en orden. El primer tramo
   *  (antes del primer movimiento registrado, o si nunca se ha movido) empieza en
   *  Ticket.fechaCreacion. El último tramo llega hasta "ahora" (un ticket resuelto
   *  se queda contando en su columna final, no "desaparece" del diagrama). */
  private segmentosDeTicket(ticket: Ticket): SegmentoColumna[] {
    if (!ticket.fechaCreacion) return [];
    const entradas = this.historialPorTicket().get(Number(ticket.id)) ?? [];
    const segmentos: SegmentoColumna[] = [];
    let cursorMs = new Date(ticket.fechaCreacion).getTime();
    let columnaActual = entradas[0]
      ? Number(entradas[0].tableroColumnaAnteriorId ?? entradas[0].tableroColumnaNuevaId)
      : Number(ticket.tableroColumnaId);

    for (const entrada of entradas) {
      if (!entrada.fechaCreacion) continue;
      const finMs = new Date(entrada.fechaCreacion).getTime();
      if (finMs > cursorMs) segmentos.push({ columnaId: columnaActual, inicioMs: cursorMs, finMs });
      columnaActual = Number(entrada.tableroColumnaNuevaId);
      cursorMs = finMs;
    }
    segmentos.push({ columnaId: columnaActual, inicioMs: cursorMs, finMs: Date.now() });
    return segmentos;
  }

  private columnaEnMomento(segmentos: SegmentoColumna[], momentoMs: number): number | null {
    for (const seg of segmentos) {
      if (momentoMs >= seg.inicioMs && momentoMs <= seg.finMs) return seg.columnaId;
    }
    return null;
  }

  protected horasDeTicket(t: Ticket): number {
    return t.tiempoEstimadoMin ? t.tiempoEstimadoMin / 60 : 0;
  }

  /** Tickets del proyecto elegido, o todos si proyectoId() es 0 ("Todos los proyectos"). */
  private ticketsFiltrados(): Ticket[] {
    const id = this.proyectoId();
    const activos = this.tickets().filter((t) => t.activo !== false);
    return id ? activos.filter((t) => Number(t.proyectoId) === id) : activos;
  }

  private redondear(valor: number): number {
    return Math.round(valor * 10) / 10;
  }

  private ultimosMeses(n: number): { clave: string; etiqueta: string }[] {
    const resultado: { clave: string; etiqueta: string }[] = [];
    const ahora = new Date();
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(ahora.getFullYear(), ahora.getMonth() - i, 1);
      const clave = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const etiqueta = d.toLocaleDateString('es-MX', { month: 'short', year: '2-digit' }).replace('.', '');
      resultado.push({ clave, etiqueta });
    }
    return resultado;
  }

  // ---------------------------------------------------------------------
  // 1. Trabajo hecho — tickets resueltos por mes, últimos 6 meses.
  // ---------------------------------------------------------------------

  /** Fecha en que un ticket llegó a su columna final: la entrada de historial más
   *  reciente hacia esa columna; si no hay historial (se creó ya resuelto, o el
   *  historial no alcanza a cubrir ese movimiento) usa fechaModificacion. */
  private fechaResolucion(ticket: Ticket): string | null {
    const entradas = (this.historialPorTicket().get(Number(ticket.id)) ?? []).filter(
      (h) => Number(h.tableroColumnaNuevaId) === Number(ticket.tableroColumnaId),
    );
    const ultima = entradas[entradas.length - 1];
    return ultima?.fechaCreacion ?? ticket.fechaModificacion ?? ticket.fechaCreacion ?? null;
  }

  protected readonly trabajoHecho = computed<PuntoBarra[]>(() => {
    const meses = this.ultimosMeses(6);
    if (this.modoServidor) {
      const porMesSrv = new Map((this.reporteSrv().trabajo_hecho ?? []).map((f) => [f.mes, f]));
      return meses.map((m) => {
        const f = porMesSrv.get(m.clave);
        return { etiqueta: m.etiqueta, valor: this.redondear(f ? (this.metrica() === 'horas' ? Number(f.horas) : Number(f.tickets)) : 0) };
      });
    }
    const resueltos = this.ticketsFiltrados().filter((t) => this.estaResuelto(t));
    const porMes = new Map<string, number>();
    for (const t of resueltos) {
      const fecha = this.fechaResolucion(t);
      if (!fecha) continue;
      const clave = fecha.slice(0, 7);
      const valor = this.metrica() === 'horas' ? this.horasDeTicket(t) : 1;
      porMes.set(clave, (porMes.get(clave) ?? 0) + valor);
    }
    return meses.map((m) => ({ etiqueta: m.etiqueta, valor: this.redondear(porMes.get(m.clave) ?? 0) }));
  });

  protected readonly maxTrabajoHecho = computed(() => Math.max(1, ...this.trabajoHecho().map((p) => p.valor)));
  protected readonly totalTrabajoHecho = computed(() => this.redondear(this.trabajoHecho().reduce((s, p) => s + p.valor, 0)));

  // ---------------------------------------------------------------------
  // 2. Trabajo pendiente — tickets pendientes por columna del tablero.
  // ---------------------------------------------------------------------

  protected readonly trabajoPendiente = computed<PuntoBarra[]>(() => {
    const proyectoId = this.proyectoId();
    if (this.modoServidor) {
      const filas = this.reporteSrv().trabajo_pendiente ?? [];
      const valorDe = (f: { tickets: number; horas: number }) => (this.metrica() === 'horas' ? Number(f.horas) : Number(f.tickets));
      if (proyectoId) {
        const porColumna = new Map(filas.map((f) => [Number(f.columna_id), f]));
        return this.columnas()
          .filter((c) => Number(c.proyectoId) === proyectoId)
          .sort((a, b) => a.orden - b.orden)
          .map((c) => {
            const f = porColumna.get(Number(c.id));
            return { etiqueta: c.nombre, valor: this.redondear(f ? valorDe(f) : 0) };
          });
      }
      const columnasPorIdSrv = new Map(this.columnas().map((c) => [Number(c.id), c]));
      const porNombreSrv = new Map<string, number>();
      for (const f of filas) {
        const columna = columnasPorIdSrv.get(Number(f.columna_id));
        if (!columna) continue;
        porNombreSrv.set(columna.nombre, (porNombreSrv.get(columna.nombre) ?? 0) + valorDe(f));
      }
      return [...porNombreSrv.entries()]
        .map(([nombre, valor]) => ({ etiqueta: nombre, valor: this.redondear(valor) }))
        .sort((a, b) => b.valor - a.valor);
    }
    const pendientes = this.ticketsFiltrados().filter((t) => !this.estaResuelto(t));

    if (proyectoId) {
      const columnas = this.columnas()
        .filter((c) => Number(c.proyectoId) === proyectoId)
        .sort((a, b) => a.orden - b.orden);
      return columnas.map((c) => {
        const deEstaColumna = pendientes.filter((t) => Number(t.tableroColumnaId) === Number(c.id));
        const valor = this.metrica() === 'horas' ? deEstaColumna.reduce((s, t) => s + this.horasDeTicket(t), 0) : deEstaColumna.length;
        return { etiqueta: c.nombre, valor: this.redondear(valor) };
      });
    }

    // "Todos los proyectos": las columnas no son comparables entre sí (cada
    // Proyecto tiene las suyas), así que se agrupan por NOMBRE de columna —
    // convención habitual (Backlog/Análisis/Desarrollo/…) aunque sean
    // registros distintos en cada proyecto.
    const columnasPorId = new Map(this.columnas().map((c) => [Number(c.id), c]));
    const porNombre = new Map<string, number>();
    for (const t of pendientes) {
      const columna = columnasPorId.get(Number(t.tableroColumnaId));
      if (!columna) continue;
      const valor = this.metrica() === 'horas' ? this.horasDeTicket(t) : 1;
      porNombre.set(columna.nombre, (porNombre.get(columna.nombre) ?? 0) + valor);
    }
    return [...porNombre.entries()]
      .map(([nombre, valor]) => ({ etiqueta: nombre, valor: this.redondear(valor) }))
      .sort((a, b) => b.valor - a.valor);
  });

  protected readonly maxTrabajoPendiente = computed(() => Math.max(1, ...this.trabajoPendiente().map((p) => p.valor)));
  protected readonly totalTrabajoPendiente = computed(() => this.redondear(this.trabajoPendiente().reduce((s, p) => s + p.valor, 0)));

  // ---------------------------------------------------------------------
  // 3. Reporte de sprint — resumen de un sprint (completado vs. total).
  // ---------------------------------------------------------------------

  protected readonly sprintsDelProyecto = computed(() => {
    const proyectoId = this.proyectoId();
    if (!proyectoId) return [];
    return this.sprints()
      .filter((s) => Number(s.proyectoId) === proyectoId)
      .sort((a, b) => (b.fechaInicio ?? '').localeCompare(a.fechaInicio ?? ''));
  });

  /** Mismo cálculo que antes tenía sprintReporte() en línea, ahora factorizado para
   *  poder aplicarlo a UN sprint (sprintReporte, drill-down de abajo) o a TODOS los
   *  del proyecto a la vez (resumenSprints, la tabla de arriba). */
  private resumenDeSprint(sprint: Sprint) {
    if (this.modoServidor) {
      const datos = (this.reporteSrv().sprints ?? []).find((x) => Number(x.sprint_id) === Number(sprint.id));
      const detalle = this.ticketsSprintSrv();
      const ticketsSrv =
        detalle && detalle.sprintId === Number(sprint.id)
          ? [...detalle.tickets].sort(
              (a, b) => Number(this.estaResuelto(a)) - Number(this.estaResuelto(b)) || a.numeroTicket.localeCompare(b.numeroTicket),
            )
          : [];
      const total = Number(datos?.tickets ?? 0);
      const resueltosN = Number(datos?.resueltos ?? 0);
      const horasT = Number(datos?.horas ?? 0);
      const horasR = Number(datos?.horas_resueltas ?? 0);
      return {
        sprint,
        tickets: ticketsSrv,
        totalTickets: total,
        resueltos: resueltosN,
        pendientes: total - resueltosN,
        horasTotales: this.redondear(horasT),
        horasResueltas: this.redondear(horasR),
        porcentajeTickets: total ? Math.round((resueltosN / total) * 100) : 0,
        porcentajeHoras: horasT ? Math.round((horasR / horasT) * 100) : 0,
      };
    }
    const ticketsSprint = this.tickets()
      .filter((t) => t.activo !== false && Number(t.sprintId) === Number(sprint.id))
      // Pendientes primero (lo que falta es lo que más le importa a quien revisa
      // el sprint); dentro de cada grupo, por folio — orden estable y predecible.
      .sort((a, b) => Number(this.estaResuelto(a)) - Number(this.estaResuelto(b)) || a.numeroTicket.localeCompare(b.numeroTicket));
    const resueltos = ticketsSprint.filter((t) => this.estaResuelto(t));
    const horasTotales = ticketsSprint.reduce((s, t) => s + this.horasDeTicket(t), 0);
    const horasResueltas = resueltos.reduce((s, t) => s + this.horasDeTicket(t), 0);

    return {
      sprint,
      tickets: ticketsSprint,
      totalTickets: ticketsSprint.length,
      resueltos: resueltos.length,
      pendientes: ticketsSprint.length - resueltos.length,
      horasTotales: this.redondear(horasTotales),
      horasResueltas: this.redondear(horasResueltas),
      porcentajeTickets: ticketsSprint.length ? Math.round((resueltos.length / ticketsSprint.length) * 100) : 0,
      porcentajeHoras: horasTotales ? Math.round((horasResueltas / horasTotales) * 100) : 0,
    };
  }

  protected readonly sprintReporte = computed(() => {
    const disponibles = this.sprintsDelProyecto();
    const id = this.sprintSeleccionadoId() || disponibles[0]?.id || 0;
    const sprint = disponibles.find((s) => Number(s.id) === Number(id));
    if (!sprint) return null;
    return this.resumenDeSprint(sprint);
  });

  /** Tabla con TODOS los sprints del proyecto (no solo el elegido en el selector) —
   *  para poder ver de un vistazo cuáles hay y su avance antes de decidir cuáles
   *  reportar a nivel directivo, sin tener que ir eligiéndolos uno por uno. Se puede
   *  reordenar por cualquier columna (ordenarSprintsPor/ordenSprintPor). */
  protected readonly resumenSprints = computed(() => {
    const campo = this.ordenSprintPor();
    const direccion = this.ordenSprintDireccion() === 'desc' ? -1 : 1;
    const valorDe = (r: ReturnType<typeof this.resumenDeSprint>): number | string => {
      switch (campo) {
        case 'nombre':
          return r.sprint.nombre.toLowerCase();
        case 'estado':
          return r.sprint.estado;
        case 'tickets':
          return r.porcentajeTickets;
        case 'horas':
          return r.porcentajeHoras;
        case 'fecha':
        default:
          return r.sprint.fechaInicio ?? '';
      }
    };
    return this.sprintsDelProyecto()
      .map((s) => this.resumenDeSprint(s))
      .sort((a, b) => {
        const va = valorDe(a);
        const vb = valorDe(b);
        const cmp = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
        return direccion * cmp || a.sprint.nombre.localeCompare(b.sprint.nombre);
      });
  });

  // ---------------------------------------------------------------------
  // 4. Velocidad — trabajo completado por sprint cerrado (últimos 8).
  // ---------------------------------------------------------------------

  protected readonly velocidad = computed<PuntoBarra[]>(() => {
    const proyectoId = this.proyectoId();
    if (!proyectoId) return [];
    const cerrados = this.sprints()
      .filter((s) => s.estado === 'cerrado' && Number(s.proyectoId) === proyectoId)
      .sort((a, b) => (a.fechaFin ?? a.fechaInicio ?? '').localeCompare(b.fechaFin ?? b.fechaInicio ?? ''))
      .slice(-8);
    if (this.modoServidor) {
      const porSprint = new Map((this.reporteSrv().sprints ?? []).map((x) => [Number(x.sprint_id), x]));
      return cerrados.map((s) => {
        const x = porSprint.get(Number(s.id));
        const valor = this.metrica() === 'horas' ? Number(x?.horas_resueltas ?? 0) : Number(x?.resueltos ?? 0);
        return { etiqueta: s.nombre, valor: this.redondear(valor) };
      });
    }
    return cerrados.map((s) => {
      const resueltosDelSprint = this.tickets().filter(
        (t) => t.activo !== false && Number(t.sprintId) === Number(s.id) && this.estaResuelto(t),
      );
      const valor =
        this.metrica() === 'horas'
          ? resueltosDelSprint.reduce((acc, t) => acc + this.horasDeTicket(t), 0)
          : resueltosDelSprint.length;
      return { etiqueta: s.nombre, valor: this.redondear(valor) };
    });
  });

  protected readonly maxVelocidad = computed(() => Math.max(1, ...this.velocidad().map((p) => p.valor)));
  protected readonly promedioVelocidad = computed(() => {
    const puntos = this.velocidad();
    if (!puntos.length) return 0;
    return this.redondear(puntos.reduce((s, p) => s + p.valor, 0) / puntos.length);
  });

  // ---------------------------------------------------------------------
  // 5. Diagrama de flujo acumulado (CFD) — requiere un proyecto concreto.
  // ---------------------------------------------------------------------

  protected readonly cfd = computed<{ dias: string[]; series: SerieCfd[] }>(() => {
    const proyectoId = this.proyectoId();
    if (!proyectoId) return { dias: [], series: [] };
    const columnas = this.columnas()
      .filter((c) => Number(c.proyectoId) === proyectoId)
      .sort((a, b) => a.orden - b.orden);
    if (!columnas.length) return { dias: [], series: [] };

    if (this.modoServidor) {
      const valores = new Map<string, number>();
      for (const f of this.reporteSrv().cfd ?? []) valores.set(`${f.dia_atras}|${f.columna_id}`, Number(f.tickets));
      const numDiasSrv = this.diasCfd();
      const hoySrv = new Date();
      const etiquetas: string[] = [];
      for (let i = numDiasSrv - 1; i >= 0; i--) {
        const momento = new Date(hoySrv);
        momento.setDate(momento.getDate() - i);
        etiquetas.push(momento.toLocaleDateString('es-MX', { day: '2-digit', month: 'short' }).replace('.', ''));
      }
      return {
        dias: etiquetas,
        series: columnas.map((c, idx) => {
          const serie: number[] = [];
          for (let i = numDiasSrv - 1; i >= 0; i--) serie.push(valores.get(`${i}|${Number(c.id)}`) ?? 0);
          return { nombre: c.nombre, color: COLORES_SERIE[idx % COLORES_SERIE.length], valores: serie };
        }),
      };
    }
    const ordenPorColumna = new Map(columnas.map((c) => [Number(c.id), c.orden]));
    const ticketsProyecto = this.tickets().filter((t) => t.activo !== false && Number(t.proyectoId) === proyectoId);
    const segmentosPorTicket = ticketsProyecto.map((t) => this.segmentosDeTicket(t)).filter((s) => s.length > 0);

    const numDias = this.diasCfd();
    const hoy = new Date();
    hoy.setHours(23, 59, 59, 999);
    const etiquetasDias: string[] = [];
    const valoresPorSerie: number[][] = columnas.map(() => []);

    for (let i = numDias - 1; i >= 0; i--) {
      const momento = new Date(hoy);
      momento.setDate(momento.getDate() - i);
      const momentoMs = momento.getTime();
      etiquetasDias.push(momento.toLocaleDateString('es-MX', { day: '2-digit', month: 'short' }).replace('.', ''));

      columnas.forEach((col, idx) => {
        let cuenta = 0;
        for (const segmentos of segmentosPorTicket) {
          const columnaId = this.columnaEnMomento(segmentos, momentoMs);
          if (columnaId === null) continue;
          const ordenTicket = ordenPorColumna.get(columnaId);
          if (ordenTicket !== undefined && ordenTicket >= col.orden) cuenta++;
        }
        valoresPorSerie[idx].push(cuenta);
      });
    }

    return {
      dias: etiquetasDias,
      series: columnas.map((c, idx) => ({
        nombre: c.nombre,
        color: COLORES_SERIE[idx % COLORES_SERIE.length],
        valores: valoresPorSerie[idx],
      })),
    };
  });

  protected readonly cfdMaximo = computed(() => Math.max(1, ...this.cfd().series.flatMap((s) => s.valores)));

  /** true si CADA valor de CADA serie es 0 — el proyecto no tiene ni un solo
   *  movimiento de columna registrado en el rango elegido (historial vacío para
   *  este proyecto en este rango; se muestra un aviso en vez de un diagrama
   *  plano en blanco, para que quede claro que es falta de datos, no un error). */
  protected readonly cfdSinDatos = computed(() => this.cfd().series.every((s) => s.valores.every((v) => v === 0)));

  /** Genera el "path" SVG de la serie i como área sólida desde la base (0) hasta
   *  su curva — dibujando las series MÁS GRANDES primero (columnas tempranas,
   *  p.ej. "Backlog o después" = prácticamente el total) y las MÁS CHICAS encima
   *  (columnas tardías, p.ej. "Terminado"), cada área sólida oculta el pedazo
   *  correspondiente de la anterior: lo que queda visible de una serie alrededor
   *  de la siguiente es exactamente el WIP (trabajo en proceso) de esa etapa —
   *  el mismo resultado visual que un stacked-area clásico, con mucho menos
   *  matemática (sin necesidad de calcular el área ENTRE dos curvas). */
  protected pathSerieCfd(valores: number[], anchoSvg: number, altoSvg: number): string {
    const maximo = this.cfdMaximo();
    const n = valores.length;
    if (n === 0) return '';
    const pasoX = n > 1 ? anchoSvg / (n - 1) : 0;
    const y = (v: number) => altoSvg - (v / maximo) * altoSvg;
    let d = `M 0 ${altoSvg}`;
    valores.forEach((v, i) => {
      d += ` L ${this.redondear(i * pasoX)} ${this.redondear(y(v))}`;
    });
    d += ` L ${anchoSvg} ${altoSvg} Z`;
    return d;
  }

  // ---------------------------------------------------------------------
  // 6. Gráfica de control — tiempo de ciclo por ticket resuelto.
  // ---------------------------------------------------------------------

  protected readonly control = computed<PuntoControl[]>(() => {
    if (this.modoServidor) {
      return (this.reporteSrv().control ?? []).map((f) => ({
        fecha: f.fecha,
        dias: this.redondear(Number(f.dias)),
        folio: f.folio,
        titulo: f.titulo,
      }));
    }
    const resueltos = this.ticketsFiltrados().filter((t) => this.estaResuelto(t));
    const puntos: PuntoControl[] = [];
    for (const t of resueltos) {
      const segmentos = this.segmentosDeTicket(t);
      if (segmentos.length < 1) continue;
      const inicioMs = segmentos[0].inicioMs;
      const finMs = segmentos[segmentos.length - 1].inicioMs;
      if (finMs <= inicioMs) continue;
      puntos.push({
        fecha: new Date(finMs).toISOString().slice(0, 10),
        dias: this.redondear((finMs - inicioMs) / this.MS_POR_DIA),
        folio: t.numeroTicket,
        titulo: t.titulo,
      });
    }
    return puntos.sort((a, b) => a.fecha.localeCompare(b.fecha)).slice(-80);
  });

  protected readonly controlPromedio = computed(() => {
    const puntos = this.control();
    if (!puntos.length) return 0;
    return this.redondear(puntos.reduce((s, p) => s + p.dias, 0) / puntos.length);
  });

  protected readonly controlP85 = computed(() => {
    const valores = this.control()
      .map((p) => p.dias)
      .sort((a, b) => a - b);
    if (!valores.length) return 0;
    const idx = Math.min(valores.length - 1, Math.ceil(0.85 * valores.length) - 1);
    return this.redondear(valores[idx]);
  });

  protected readonly controlMaximo = computed(() => Math.max(1, ...this.control().map((p) => p.dias)));

  protected posicionControl(indice: number, dias: number, anchoSvg: number, altoSvg: number): { x: number; y: number } {
    const puntos = this.control();
    const n = puntos.length;
    const pasoX = n > 1 ? anchoSvg / (n - 1) : anchoSvg / 2;
    const x = n > 1 ? indice * pasoX : anchoSvg / 2;
    const y = altoSvg - (dias / this.controlMaximo()) * altoSvg;
    return { x: this.redondear(x), y: this.redondear(y) };
  }
}
