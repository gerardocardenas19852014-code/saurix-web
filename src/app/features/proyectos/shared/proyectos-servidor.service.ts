import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../../core/services/supabase.service';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { Ticket } from '../kanban/ticket.model';

/**
 * Mandato 90.6 (SQL B7) — acceso a los indicadores y listas de Proyectos
 * calculados en PostgreSQL. Todas las RPC son SECURITY INVOKER (RLS de
 * ticket: empresa + módulo). Solo se usa con
 * FUNCIONES_SERVIDOR.proyectosAgregados = true; con la bandera apagada las
 * pantallas siguen con su ruta actual.
 *
 * Reglas (idénticas a las de las pantallas):
 * - Resuelto = el ticket está en la última columna de su tablero
 *   (ticket.resuelto lo mantiene la base con esa misma regla).
 * - SLA: solo pendientes con prioridad.vigencia_horas > 0, desde
 *   fecha_creacion; "por vencer" desde límite − aviso_horas.
 */
export interface FiltrosTicketsServidor {
  proyecto_ids?: number[];
  excluir_prueba?: boolean;
  solo_activos?: boolean;
  resuelto?: boolean;
  /** 0 = sin asignar. */
  asignado_usuario_id?: number;
  reportado_por_usuario_id?: number;
  seguidor_usuario_id?: number;
  sla?: 'vencido' | 'por_vencer' | 'en_tiempo' | 'sin_sla';
  critica?: boolean;
  /** 0 = sin módulo. */
  modulo_id?: number;
  prioridad_id?: number;
  tipo_id?: number;
  /** 0 = backlog. */
  sprint_id?: number;
  columna_id?: number;
  ticket_ids?: number[];
  /** Folio, folio interno o título (contiene; % y _ literales). */
  texto?: string;
  inicio_hasta?: string;
  fin_desde?: string;
}

export interface ConteosTickets {
  tickets: number;
  pendientes: number;
  resueltos: number;
  vencidos: number;
  porVencer: number;
  criticos: number;
  minutosEstimados: number;
}

export type ClaseSlaServidor = 'vencido' | 'por_vencer' | 'en_tiempo' | 'sin_sla';

export interface TicketServidor extends Ticket {
  resuelto: boolean;
  critica: boolean;
  slaClase: ClaseSlaServidor;
  slaLimite: string | null;
}

export interface PaginaTickets {
  tickets: TicketServidor[];
  total: number;
}

export type DimensionTickets =
  | 'proyecto'
  | 'columna'
  | 'prioridad'
  | 'tipo'
  | 'modulo'
  | 'responsable'
  | 'sprint'
  | 'responsable_prioridad';

export interface DistribucionTickets {
  clave: number | null;
  clave2: number | null;
  tickets: number;
  pendientes: number;
  resueltos: number;
  vencidos: number;
  porVencer: number;
  criticos: number;
  minutosEstimados: number;
  minutosReales: number;
  finEstimadoMax: string | null;
}

export interface HorasResumenFila {
  dimension: 'total' | 'usuario' | 'proyecto' | 'modulo' | 'ticket';
  clave: number | null;
  minutos: number;
  numeroTicket: string | null;
  titulo: string | null;
}

/** Filas como las devuelve fn_tickets_consulta (snake_case). */
interface FilaTicketRpc {
  id: number;
  proyecto_id: number;
  tablero_columna_id: number;
  ticket_tipo_id: number;
  ticket_prioridad_id: number;
  ticket_modulo_id: number | null;
  asignado_usuario_id: number | null;
  reportado_por_usuario_id: number;
  numero_ticket: string;
  folio_interno: string | null;
  titulo: string;
  tiempo_estimado_min: number | null;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  sprint_id: number | null;
  activo: boolean;
  resuelto: boolean;
  fecha_creacion: string;
  fecha_modificacion: string | null;
  critica: boolean;
  sla_clase: ClaseSlaServidor;
  sla_limite: string | null;
  total_filas: number;
}

/** Tope de filas por lista en las vistas operativas ("N de M" + cargar más). */
export const LIMITE_LISTA_TICKETS = 200;

@Injectable({ providedIn: 'root' })
export class ProyectosServidorService {
  private readonly sb = inject(SupabaseService).cliente;

  /** true si la bandera está activa (atajo para las pantallas). */
  get activo(): boolean {
    return FUNCIONES_SERVIDOR.proyectosAgregados;
  }

  private limpiar(f: FiltrosTicketsServidor): Record<string, unknown> {
    const salida: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(f)) {
      if (v === undefined || v === null) continue;
      if (typeof v === 'string' && !v.trim()) continue;
      salida[k] = v;
    }
    return salida;
  }

  private falla(error: { message?: string } | null): never {
    throw new Error(error?.message || 'No se pudo consultar el servidor.');
  }

  async conteos(filtros: FiltrosTicketsServidor): Promise<ConteosTickets> {
    const { data, error } = await this.sb
      .schema('proyectos')
      .rpc('fn_tickets_conteos', { p_filtros: this.limpiar(filtros) });
    if (error) this.falla(error);
    const r = (Array.isArray(data) ? data[0] : data) ?? {};
    return {
      tickets: Number(r.tickets ?? 0),
      pendientes: Number(r.pendientes ?? 0),
      resueltos: Number(r.resueltos ?? 0),
      vencidos: Number(r.vencidos ?? 0),
      porVencer: Number(r.por_vencer ?? 0),
      criticos: Number(r.criticos ?? 0),
      minutosEstimados: Number(r.minutos_estimados ?? 0),
    };
  }

  async consulta(
    filtros: FiltrosTicketsServidor,
    orden: 'sla' | 'fechaCreacion' | 'numeroTicket' | 'titulo' | 'fechaInicio' | 'fechaFin' | 'prioridad' = 'sla',
    direccion: 'asc' | 'desc' = 'asc',
    desde = 0,
    cantidad = LIMITE_LISTA_TICKETS,
  ): Promise<PaginaTickets> {
    const { data, error } = await this.sb.schema('proyectos').rpc('fn_tickets_consulta', {
      p_filtros: this.limpiar(filtros),
      p_orden: orden,
      p_direccion: direccion,
      p_desde: desde,
      p_cantidad: cantidad,
    });
    if (error) this.falla(error);
    const filas = (data ?? []) as FilaTicketRpc[];
    return {
      tickets: filas.map((f) => this.aTicket(f)),
      total: filas.length ? Number(filas[0].total_filas) : 0,
    };
  }

  /** Trae TODAS las páginas de un filtro (para vistas que necesitan el
   *  conjunto completo, p. ej. Kanban/Gantt de un proyecto), en lotes de
   *  1000, con un tope de seguridad. Devuelve también el total real para
   *  mostrar "N de M" si se alcanzó el tope. */
  async consultaCompleta(
    filtros: FiltrosTicketsServidor,
    orden: 'fechaCreacion' | 'numeroTicket' | 'fechaInicio' = 'fechaCreacion',
    tope = 5000,
  ): Promise<PaginaTickets> {
    const acumulado: TicketServidor[] = [];
    let total = 0;
    for (let desde = 0; desde < tope; desde += 1000) {
      const pagina = await this.consulta(filtros, orden, 'asc', desde, Math.min(1000, tope - desde));
      total = pagina.total;
      acumulado.push(...pagina.tickets);
      if (acumulado.length >= total || pagina.tickets.length === 0) break;
    }
    return { tickets: acumulado, total };
  }

  async distribucion(filtros: FiltrosTicketsServidor, dimension: DimensionTickets): Promise<DistribucionTickets[]> {
    const { data, error } = await this.sb
      .schema('proyectos')
      .rpc('fn_tickets_distribucion', { p_filtros: this.limpiar(filtros), p_dimension: dimension });
    if (error) this.falla(error);
    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      clave: r['clave'] == null ? null : Number(r['clave']),
      clave2: r['clave2'] == null ? null : Number(r['clave2']),
      tickets: Number(r['tickets'] ?? 0),
      pendientes: Number(r['pendientes'] ?? 0),
      resueltos: Number(r['resueltos'] ?? 0),
      vencidos: Number(r['vencidos'] ?? 0),
      porVencer: Number(r['por_vencer'] ?? 0),
      criticos: Number(r['criticos'] ?? 0),
      minutosEstimados: Number(r['minutos_estimados'] ?? 0),
      minutosReales: Number(r['minutos_reales'] ?? 0),
      finEstimadoMax: (r['fin_estimado_max'] as string | null) ?? null,
    }));
  }

  async tiempoPorColumna(proyectoId: number): Promise<{ columnaId: number; promedioDias: number; muestras: number }[]> {
    const { data, error } = await this.sb
      .schema('proyectos')
      .rpc('fn_tiempo_por_columna', { p_proyecto_id: proyectoId });
    if (error) this.falla(error);
    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      columnaId: Number(r['tablero_columna_id']),
      promedioDias: Number(r['promedio_dias'] ?? 0),
      muestras: Number(r['muestras'] ?? 0),
    }));
  }

  async horasResumen(
    desde: string | null,
    hasta: string | null,
    proyectoId: number | null,
    moduloId: number | null,
  ): Promise<HorasResumenFila[]> {
    const { data, error } = await this.sb.schema('proyectos').rpc('fn_horas_resumen', {
      p_desde: desde,
      p_hasta: hasta,
      p_proyecto_id: proyectoId,
      p_modulo_id: moduloId,
    });
    if (error) this.falla(error);
    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      dimension: r['dimension'] as HorasResumenFila['dimension'],
      clave: r['clave'] == null ? null : Number(r['clave']),
      minutos: Number(r['minutos'] ?? 0),
      numeroTicket: (r['numero_ticket'] as string | null) ?? null,
      titulo: (r['titulo'] as string | null) ?? null,
    }));
  }

  async reportesEjecutivos(
    proyectoId: number | null,
    diasCfd: number,
    sprintId: number | null,
  ): Promise<ReportesEjecutivosServidor> {
    const { data, error } = await this.sb.schema('proyectos').rpc('fn_reportes_ejecutivos', {
      p_proyecto_id: proyectoId,
      p_dias_cfd: diasCfd,
      p_sprint_id: sprintId,
      p_zona: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Mexico_City',
    });
    if (error) this.falla(error);
    return (data ?? {}) as ReportesEjecutivosServidor;
  }

  private aTicket(f: FilaTicketRpc): TicketServidor {
    return {
      id: Number(f.id),
      proyectoId: Number(f.proyecto_id),
      tableroColumnaId: Number(f.tablero_columna_id),
      ticketTipoId: Number(f.ticket_tipo_id),
      ticketPrioridadId: Number(f.ticket_prioridad_id),
      ticketModuloId: f.ticket_modulo_id == null ? null : Number(f.ticket_modulo_id),
      asignadoUsuarioId: f.asignado_usuario_id == null ? null : Number(f.asignado_usuario_id),
      reportadoPorUsuarioId: Number(f.reportado_por_usuario_id),
      numeroTicket: f.numero_ticket,
      folioInterno: f.folio_interno,
      titulo: f.titulo,
      planeado: false,
      tiempoEstimadoMin: f.tiempo_estimado_min,
      fechaFinAnalisis: null,
      fechaFinDesarrollo: null,
      fechaFinCliente: null,
      fechaInicio: f.fecha_inicio,
      fechaFin: f.fecha_fin,
      activo: f.activo,
      fechaCreacion: f.fecha_creacion,
      fechaModificacion: f.fecha_modificacion ?? undefined,
      sprintId: f.sprint_id,
      resuelto: f.resuelto,
      critica: f.critica,
      slaClase: f.sla_clase,
      slaLimite: f.sla_limite,
    };
  }
}

/** Respuesta de proyectos.fn_reportes_ejecutivos (jsonb). */
export interface ReportesEjecutivosServidor {
  trabajo_hecho?: { mes: string; tickets: number; horas: number }[];
  trabajo_pendiente?: { columna_id: number; tickets: number; horas: number }[];
  sprints?: { sprint_id: number; tickets: number; resueltos: number; horas: number; horas_resueltas: number }[];
  sprint_tickets?: { id: number; numero_ticket: string; titulo: string; columna_id: number; horas: number; resuelto: boolean }[];
  cfd?: { dia_atras: number; columna_id: number; tickets: number }[];
  control?: { fecha: string; dias: number; folio: string; titulo: string }[];
}
