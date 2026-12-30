import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DataClientService, FiltroRango } from '../../../core/services/data-client.service';
import { exportarCsv } from '../../../shared/utils/csv.util';
import { DirectorioUsuariosService, PersonaDirectorio } from '../../../core/services/directorio-usuarios.service';
import { nombreCompletoUsuario } from '../../seguridad/usuarios/usuario.model';
import { colorAvatar } from '../kanban/avatar.util';
import { Ticket, TicketActividad, COLUMNAS_TICKET_VISTAS } from '../kanban/ticket.model';
import { ProyectoOpcion } from '../tableros/tablero-columna.model';
import { TicketModulo } from '../ticket-modulos/ticket-modulo.model';
import { HorasResumenFila, ProyectosServidorService } from '../shared/proyectos-servidor.service';

type PeriodoId = 'todo' | 'mes-actual' | 'mes-anterior' | 'anio-actual' | 'anio-anterior';

interface RangoFecha {
  inicio: Date;
  fin: Date;
}

interface HorasAgrupadas {
  id: number;
  nombre: string;
  subtitulo?: string;
  minutos: number;
  horas: number;
  pct: number;
  color: string;
}

/**
 * "Reportes de horas" (Gestión de Proyectos) — agrega TicketActividad (la
 * bitácora de tiempo trabajado) por usuario, por proyecto y por ticket.
 * Igual que el resto de pantallas de "Reportes" del sistema, toda la
 * suma/agrupación se hace en el cliente — pero TicketActividad SÍ se pide ya
 * acotada por fecha al servidor (fechaCreacion gte/lte del periodo/rango
 * vigente), no completa: es una tabla "multiplicador" (muchas filas por
 * ticket) que crece sin límite, y traerla entera arriesgaba el mismo 504
 * Gateway Timeout que ya se corrigió en el dashboard de ventas. Cambiar
 * Periodo o Desde/Hasta dispara una nueva consulta acotada (cargarActividades()),
 * no un filtro local — solo "todo el historial" es, a propósito, sin acotar.
 */
@Component({
  selector: 'app-reportes-horas',
  standalone: true,
  imports: [],
  templateUrl: './reportes-horas.component.html',
  styleUrl: './reportes-horas.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReportesHorasComponent implements OnInit {
  // Pantalla a ancho completo (html[data-wide='grid'] en styles.scss).
  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
  }

  private readonly data = inject(DataClientService);
  private readonly directorio = inject(DirectorioUsuariosService); // 005: solo nombres

  protected readonly colorAvatar = colorAvatar;

  protected readonly cargando = signal(false);

  /** Mandato 90.6 (SQL B7, bandera proyectosAgregados): totales y
   *  agrupaciones de horas calculados en el servidor (fn_horas_resumen); no
   *  se descargan tickets ni actividades. El CSV de detalle sigue pidiendo
   *  las actividades del periodo, solo al exportar. */
  private readonly srv = inject(ProyectosServidorService);
  protected readonly modoServidor = this.srv.activo;
  private readonly filasSrv = signal<HorasResumenFila[]>([]);
  protected readonly errorSrv = signal<string | null>(null);
  protected readonly exportando = signal(false);
  private consultaSrvVigente = 0;

  private readonly _efectoServidor = effect(() => {
    if (!this.modoServidor) return;
    const rango = this.rangoActivo();
    const proyectoId = this.filtroProyectoId() || null;
    const moduloId = this.filtroModuloId() || null;
    const vigente = ++this.consultaSrvVigente;
    this.cargando.set(true);
    this.errorSrv.set(null);
    this.srv
      .horasResumen(this.isoAcotado(rango?.inicio), this.isoAcotado(rango?.fin), proyectoId, moduloId)
      .then((filas) => {
        if (vigente === this.consultaSrvVigente) this.filasSrv.set(filas);
      })
      .catch((e: Error) => {
        if (vigente === this.consultaSrvVigente) this.errorSrv.set(e.message);
      })
      .finally(() => {
        if (vigente === this.consultaSrvVigente) this.cargando.set(false);
      });
  });

  /** Límite abierto (sin fecha o fuera del rango que entiende PostgreSQL,
   *  p. ej. el "hasta" infinito del rango manual) → null = sin límite. */
  private isoAcotado(fecha: Date | undefined): string | null {
    if (!fecha || Number.isNaN(fecha.getTime())) return null;
    const anio = fecha.getUTCFullYear();
    return anio < 1 || anio > 9999 ? null : fecha.toISOString();
  }

  /** Filas del servidor de una dimensión, con el mismo formato que agrupar(). */
  private agruparSrv(
    dimension: HorasResumenFila['dimension'],
    resolver: (f: HorasResumenFila) => { nombre: string; subtitulo?: string },
  ): HorasAgrupadas[] {
    const totalMin = this.totalMinutos();
    return this.filasSrv()
      .filter((f) => f.dimension === dimension)
      .map((f) => {
        const info = resolver(f);
        return {
          id: Number(f.clave ?? 0),
          nombre: info.nombre,
          subtitulo: info.subtitulo,
          minutos: f.minutos,
          horas: Math.round((f.minutos / 60) * 10) / 10,
          pct: totalMin > 0 ? (f.minutos / totalMin) * 100 : 0,
          color: colorAvatar(info.nombre),
        };
      })
      .sort((a, b) => b.minutos - a.minutos);
  }

  protected readonly hayActividades = computed(() =>
    this.modoServidor ? this.filasSrv().some((f) => f.dimension === 'ticket') : this.actividadesFiltradas().length > 0,
  );
  protected readonly proyectos = signal<ProyectoOpcion[]>([]);
  protected readonly tickets = signal<Ticket[]>([]);
  protected readonly actividades = signal<TicketActividad[]>([]);
  protected readonly usuarios = signal<PersonaDirectorio[]>([]);
  protected readonly modulos = signal<TicketModulo[]>([]);

  protected readonly filtroProyectoId = signal<number>(0);
  protected readonly filtroModuloId = signal<number>(0);
  protected readonly periodo = signal<PeriodoId>('mes-actual');
  /** Rango de fechas manual — siempre visible en el filtro (formato yyyy-mm-dd,
   *  input type=date). En cuanto se llena Desde y/o Hasta, manda sobre el
   *  preset de "Periodo" (que sigue disponible como atajo rápido). */
  protected readonly rangoDesde = signal<string>('');
  protected readonly rangoHasta = signal<string>('');
  protected readonly hayRangoManual = computed(() => !!(this.rangoDesde() || this.rangoHasta()));

  ngOnInit(): void {
    document.documentElement.setAttribute('data-wide', 'grid'); // ancho completo
    this.data.list<TicketModulo>('TicketModulo').subscribe((m) => this.modulos.set(m));
    void this.directorio.listar().then((u) => this.usuarios.set(u)).catch(() => undefined);
    // Se pide primero Proyecto para poder filtrar Ticket a solo los proyectos
    // "reales" (no esPrueba) — un proyecto de prueba de rendimiento puede
    // tener decenas de miles de tickets sintéticos, y sin este filtro este
    // reporte (que combina TODOS los proyectos) intentaría traerlos todos, con
    // el mismo riesgo de 504/ERR_INSUFFICIENT_RESOURCES visto antes al traer
    // tickets sin filtrar.
    this.data.list<ProyectoOpcion>('Proyecto').subscribe((p) => {
      this.proyectos.set(p);
      if (this.modoServidor) return;
      const idsProyectosReales = p.filter((x) => !x.esPrueba).map((x) => x.id);
      this.data.listarColumnas<Ticket>('Ticket', { proyectoId: idsProyectosReales }, [...COLUMNAS_TICKET_VISTAS, 'descripcion']).subscribe((t) => this.tickets.set(t));
    });
    this.cargarActividades();
  }

  /** Vuelve a pedir TicketActividad al servidor, acotada al rango vigente
   *  (rangoActivo(): el manual Desde/Hasta si hay, si no el preset de
   *  Periodo). "todo el historial" es la única opción que de verdad trae
   *  la tabla completa — a propósito, porque el usuario la eligió. */
  private cargarActividades(): void {
    if (this.modoServidor) return; // lo resuelve _efectoServidor
    this.cargando.set(true);
    const rango = this.rangoActivo();
    const filtro: Record<string, unknown> = {};
    if (rango) {
      const rangoFecha: FiltroRango = { gte: rango.inicio.toISOString(), lte: rango.fin.toISOString() };
      filtro['fechaCreacion'] = rangoFecha;
    }
    this.data.list<TicketActividad>('TicketActividad', filtro).subscribe({
      next: (actividades) => {
        this.actividades.set(actividades);
        this.cargando.set(false);
      },
      error: () => this.cargando.set(false),
    });
  }

  protected cambiarPeriodo(id: PeriodoId): void {
    this.periodo.set(id);
    this.cargarActividades();
  }

  protected cambiarRangoDesde(valor: string): void {
    this.rangoDesde.set(valor);
    this.cargarActividades();
  }

  protected cambiarRangoHasta(valor: string): void {
    this.rangoHasta.set(valor);
    this.cargarActividades();
  }

  private rangoDe(id: PeriodoId): RangoFecha | null {
    if (id === 'todo') return null;
    const hoy = new Date();
    if (id === 'mes-actual' || id === 'mes-anterior') {
      const offset = id === 'mes-actual' ? 0 : -1;
      const base = new Date(hoy.getFullYear(), hoy.getMonth() + offset, 1);
      return {
        inicio: new Date(base.getFullYear(), base.getMonth(), 1),
        fin: new Date(base.getFullYear(), base.getMonth() + 1, 0, 23, 59, 59),
      };
    }
    const anio = hoy.getFullYear() + (id === 'anio-actual' ? 0 : -1);
    return { inicio: new Date(anio, 0, 1), fin: new Date(anio, 11, 31, 23, 59, 59) };
  }

  /** Rango efectivo a aplicar: si hay un rango manual (Desde/Hasta) capturado,
   *  ese manda; si no, se usa el preset de "Periodo" como antes. */
  private readonly rangoManual = computed<RangoFecha | null>(() => {
    const desde = this.rangoDesde();
    const hasta = this.rangoHasta();
    if (!desde && !hasta) return null;
    const inicio = desde ? new Date(`${desde}T00:00:00`) : new Date(0);
    const fin = hasta ? new Date(`${hasta}T23:59:59`) : new Date(8640000000000000);
    return { inicio, fin };
  });

  protected readonly rangoActivo = computed<RangoFecha | null>(
    () => this.rangoManual() ?? this.rangoDe(this.periodo()),
  );

  limpiarRangoManual(): void {
    this.rangoDesde.set('');
    this.rangoHasta.set('');
    this.cargarActividades();
  }

  protected readonly etiquetaPeriodo = computed(() => {
    const desde = this.rangoDesde();
    const hasta = this.rangoHasta();
    if (desde || hasta) return `del ${desde || '…'} al ${hasta || '…'}`;
    switch (this.periodo()) {
      case 'todo':
        return 'todo el historial';
      case 'mes-actual':
        return 'este mes';
      case 'mes-anterior':
        return 'el mes anterior';
      case 'anio-actual':
        return 'este año';
      case 'anio-anterior':
        return 'el año anterior';
    }
  });

  private ticketDe(id: number): Ticket | undefined {
    return this.tickets().find((t) => Number(t.id) === Number(id));
  }

  /** Actividades que caen dentro del periodo elegido y, si aplica, del proyecto filtrado. */
  protected readonly actividadesFiltradas = computed(() => {
    const rango = this.rangoActivo();
    const proyectoId = this.filtroProyectoId();
    const moduloId = this.filtroModuloId();
    return this.actividades().filter((a) => {
      if (rango) {
        if (!a.fechaCreacion) return false;
        const f = new Date(a.fechaCreacion);
        if (f < rango.inicio || f > rango.fin) return false;
      }
      if (proyectoId) {
        const ticket = this.ticketDe(a.ticketId);
        if (!ticket || Number(ticket.proyectoId) !== proyectoId) return false;
      }
      if (moduloId) {
        const ticket = this.ticketDe(a.ticketId);
        // moduloId === -1 es el centinela de "Sin módulo" (mismo criterio que en
        // Kanban/Dashboard); cualquier otro valor filtra por ese módulo.
        if (!ticket) return false;
        if (moduloId === -1 ? !!ticket.ticketModuloId : Number(ticket.ticketModuloId) !== moduloId) return false;
      }
      return true;
    });
  });

  protected readonly totalMinutos = computed(() =>
    this.modoServidor
      ? (this.filasSrv().find((f) => f.dimension === 'total')?.minutos ?? 0)
      : this.actividadesFiltradas().reduce((s, a) => s + a.tiempoMin, 0),
  );
  protected readonly totalHoras = computed(() => Math.round((this.totalMinutos() / 60) * 10) / 10);

  private agrupar(claves: (a: TicketActividad) => number | null, resolver: (id: number) => { nombre: string; subtitulo?: string }): HorasAgrupadas[] {
    const porClave = new Map<number, number>();
    for (const a of this.actividadesFiltradas()) {
      const clave = claves(a);
      if (clave === null) continue;
      porClave.set(clave, (porClave.get(clave) ?? 0) + a.tiempoMin);
    }
    const totalMin = this.totalMinutos();
    const filas = [...porClave.entries()].map(([id, minutos]) => {
      const info = resolver(id);
      return {
        id,
        nombre: info.nombre,
        subtitulo: info.subtitulo,
        minutos,
        horas: Math.round((minutos / 60) * 10) / 10,
        pct: totalMin > 0 ? (minutos / totalMin) * 100 : 0,
        color: colorAvatar(info.nombre),
      };
    });
    return filas.sort((a, b) => b.minutos - a.minutos);
  }

  protected readonly horasPorUsuario = computed(() =>
    this.modoServidor
      ? this.agruparSrv('usuario', (f) => ({ nombre: this.nombreUsuarioDe(f.clave) }))
      : this.agrupar(
      (a) => (a.creadoPor ? Number(a.creadoPor) : null),
      (id) => {
        const usuario = this.usuarios().find((u) => Number(u.id) === id);
        return { nombre: usuario ? nombreCompletoUsuario(usuario) : 'Sin usuario' };
      },
    ),
  );

  protected readonly horasPorProyecto = computed(() =>
    this.modoServidor
      ? this.agruparSrv('proyecto', (f) => {
          const proyecto = this.proyectos().find((p) => Number(p.id) === Number(f.clave));
          return { nombre: proyecto ? `${proyecto.clave} — ${proyecto.nombre}` : '—' };
        })
      : this.agrupar(
      (a) => {
        const ticket = this.ticketDe(a.ticketId);
        return ticket ? Number(ticket.proyectoId) : null;
      },
      (id) => {
        const proyecto = this.proyectos().find((p) => Number(p.id) === id);
        return { nombre: proyecto ? `${proyecto.clave} — ${proyecto.nombre}` : '—' };
      },
    ),
  );

  protected readonly horasPorModulo = computed(() =>
    this.modoServidor
      ? this.agruparSrv('modulo', (f) => {
          if (!f.clave) return { nombre: 'Sin módulo' };
          const modulo = this.modulos().find((m) => Number(m.id) === Number(f.clave));
          return { nombre: modulo ? `${modulo.icono} ${modulo.nombre}`.trim() : '—' };
        })
      : this.agrupar(
      (a) => {
        const ticket = this.ticketDe(a.ticketId);
        if (!ticket) return null;
        return ticket.ticketModuloId ? Number(ticket.ticketModuloId) : 0;
      },
      (id) => {
        if (id === 0) return { nombre: 'Sin módulo' };
        const modulo = this.modulos().find((m) => Number(m.id) === id);
        return { nombre: modulo ? `${modulo.icono} ${modulo.nombre}`.trim() : '—' };
      },
    ),
  );

  /** Top 10 tickets con más horas registradas en el periodo/proyecto filtrado. */
  protected readonly horasPorTicket = computed(() =>
    this.modoServidor
      ? this.agruparSrv('ticket', (f) => ({
          nombre: f.numeroTicket ? `#${f.numeroTicket} — ${f.titulo ?? ''}` : 'Ticket eliminado',
        })).slice(0, 10)
      : this.agrupar(
      (a) => Number(a.ticketId),
      (id) => {
        const ticket = this.ticketDe(id);
        return { nombre: ticket ? `#${ticket.numeroTicket} — ${ticket.titulo}` : 'Ticket eliminado' };
      },
    ).slice(0, 10),
  );

  protected readonly maxUsuario = computed(() => Math.max(1, ...this.horasPorUsuario().map((f) => f.minutos)));
  protected readonly maxProyecto = computed(() => Math.max(1, ...this.horasPorProyecto().map((f) => f.minutos)));
  protected readonly maxModulo = computed(() => Math.max(1, ...this.horasPorModulo().map((f) => f.minutos)));
  protected readonly maxTicket = computed(() => Math.max(1, ...this.horasPorTicket().map((f) => f.minutos)));

  private nombreUsuarioDe(id: number | null): string {
    if (!id) return 'Sin usuario';
    const usuario = this.usuarios().find((u) => Number(u.id) === Number(id));
    return usuario ? nombreCompletoUsuario(usuario) : 'Sin usuario';
  }

  /** Exporta el detalle (no solo los agrupados) de las actividades del periodo/proyecto
   *  filtrado — mismo patrón que el CSV de Kanban/Dashboard, vía shared/utils/csv.util. */
  exportarActividadesCsv(): void {
    if (this.modoServidor) {
      void this.exportarActividadesServidor();
      return;
    }
    this.generarCsvActividades(this.actividadesFiltradas(), (id) => this.ticketDe(id));
  }

  /** Modo servidor: el detalle se pide SOLO al exportar — actividades del
   *  periodo y únicamente los tickets que esas actividades mencionan (con los
   *  mismos criterios de proyecto/módulo y sin proyectos de prueba). */
  private async exportarActividadesServidor(): Promise<void> {
    this.exportando.set(true);
    try {
      const rango = this.rangoActivo();
      const filtro: Record<string, unknown> = {};
      if (rango) filtro['fechaCreacion'] = { gte: rango.inicio.toISOString(), lte: rango.fin.toISOString() } as FiltroRango;
      const actividades = await firstValueFrom(this.data.list<TicketActividad>('TicketActividad', filtro));
      const ids = [...new Set(actividades.map((a) => Number(a.ticketId)))];
      const reales = new Set(this.proyectos().filter((p) => !p.esPrueba).map((p) => Number(p.id)));
      const tickets = ids.length
        ? await firstValueFrom(
            this.data.listarPorIds<Ticket>('Ticket', 'id', ids, ['id', 'proyectoId', 'ticketModuloId', 'numeroTicket', 'titulo']),
          )
        : [];
      const mapa = new Map(tickets.filter((t) => reales.has(Number(t.proyectoId))).map((t) => [Number(t.id), t]));
      const proyectoId = this.filtroProyectoId();
      const moduloId = this.filtroModuloId();
      const filtradas = actividades.filter((a) => {
        const ticket = mapa.get(Number(a.ticketId));
        if (proyectoId && (!ticket || Number(ticket.proyectoId) !== proyectoId)) return false;
        if (moduloId) {
          if (!ticket) return false;
          if (moduloId === -1 ? !!ticket.ticketModuloId : Number(ticket.ticketModuloId) !== moduloId) return false;
        }
        return true;
      });
      this.generarCsvActividades(filtradas, (id) => mapa.get(Number(id)));
    } catch (e) {
      this.errorSrv.set('No se pudo exportar: ' + (e as Error).message + ' No se generó ningún archivo.');
    } finally {
      this.exportando.set(false);
    }
  }

  private generarCsvActividades(actividades: TicketActividad[], ticketDe: (id: number) => Ticket | undefined): void {
    const filas = actividades.map((a) => {
      const ticket = ticketDe(a.ticketId);
      return {
        fecha: a.fechaCreacion ? new Date(a.fechaCreacion).toLocaleString('es-MX') : '',
        folio: ticket ? `#${ticket.numeroTicket}` : '—',
        ticket: ticket ? ticket.titulo : 'Ticket eliminado',
        usuario: this.nombreUsuarioDe(a.creadoPor),
        // Igual que en Kanban (formActividad/columnasActividades): se presenta en horas;
        // el dato real (TicketActividad.tiempoMin) sigue en minutos.
        horas: Math.round((a.tiempoMin / 60) * 100) / 100,
        descripcion: a.texto,
      };
    });

    exportarCsv(
      `horas-${this.periodo()}.csv`,
      [
        { clave: 'fecha', etiqueta: 'Fecha' },
        { clave: 'folio', etiqueta: 'Folio' },
        { clave: 'ticket', etiqueta: 'Ticket' },
        { clave: 'usuario', etiqueta: 'Usuario' },
        { clave: 'horas', etiqueta: 'Horas' },
        { clave: 'descripcion', etiqueta: 'Descripción' },
      ],
      filas,
    );
  }
}
