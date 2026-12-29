import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { DataClientService, FILTRO_BUSQUEDA, FILTRO_O_EN } from '../../../core/services/data-client.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { CuentaPorCobrar, EstadoCuentaPorCobrar } from './cuenta-por-cobrar.model';

/** Fila del grid de Cuentas por cobrar: la cuenta + los datos de cliente y
 *  venta que se muestran (resueltos SOLO para la página visible). */
export interface FilaCuentaPorCobrar extends CuentaPorCobrar {
  clienteNombre: string;
  clienteRfc: string;
  ventaFolio: string;
}

export type FiltroEstadoCxc = 'Pendiente' | 'Pagada' | 'Cancelada' | 'Todas';

/** Columnas que se pueden ordenar de verdad en el servidor. */
export type ColumnaOrdenCxc = 'fecha' | 'montoOriginal' | 'saldoPendiente' | 'estado';

/** Filtros APLICADOS (congelados al presionar Buscar). En la ruta sin RPC,
 *  la búsqueda de texto se resuelve UNA vez al buscar a ids candidatos de
 *  cliente/venta, y paginación/orden/exportación reutilizan esos mismos ids. */
export interface FiltrosCxcAplicados {
  texto: string;
  estado: FiltroEstadoCxc;
  candidatos: { clienteIds: number[]; ventaIds: number[] } | null;
}

/** Totales e indicadores del filtro aplicado (solo con la RPC activa). */
export interface ResumenCxc {
  cuentas: number;
  montoOriginal: number;
  saldoPendiente: number;
  saldo0a30: number;
  saldo31a60: number;
  saldo61a90: number;
  saldoMas90: number;
}

/** Tope de ids candidatos por tabla en la ruta sin RPC: mantiene la URL de
 *  PostgREST acotada. Si se alcanza, la pantalla avisa que la búsqueda es
 *  demasiado amplia (con la RPC activa este tope no existe). */
export const TOPE_CANDIDATOS_CXC = 200;

const COLUMNAS_CUENTA = ['id', 'ventaId', 'clienteId', 'fecha', 'montoOriginal', 'saldoPendiente', 'estado', 'activo', ...(FUNCIONES_SERVIDOR.diasCredito ? ['diasCredito', 'fechaVencimiento'] : [])];

/**
 * Mandato 90.5 (Bloque B) — consulta de Cuentas por cobrar sin descargar
 * tablas completas. Antes la pantalla hacía list() de CuentaPorCobrar,
 * Cliente y Venta COMPLETOS y filtraba/ordenaba/paginaba en memoria.
 *
 * Ruta activa hoy (sin SQL nuevo, compatible con producción):
 *  1. Búsqueda (solo al presionar Buscar): ids de clientes cuyo nombre/RFC
 *     coincide y de ventas cuyo folio coincide (máx. TOPE_CANDIDATOS_CXC
 *     cada uno, solo la columna id).
 *  2. Página de cuentas en el servidor (filtro de estado + OR de esos ids,
 *     orden por columna real, `count` exacto, solo 8 columnas).
 *  3. Nombre/RFC y folio SOLO de las filas visibles: 2 consultas `IN` por
 *     página (nunca una por fila → sin N+1).
 *
 * Ruta con RPC (FUNCIONES_SERVIDOR.cxcListar, pendiente de autorización
 * SQL): una sola llamada con join en servidor + `fn_cxc_resumen` para
 * totales/antigüedad del filtro completo.
 */
@Injectable({ providedIn: 'root' })
export class CuentasPorCobrarConsultaService {
  private readonly data = inject(DataClientService);
  private readonly sb = inject(SupabaseService).cliente;

  get conRpc(): boolean {
    return FUNCIONES_SERVIDOR.cxcListar;
  }

  /** Resuelve el texto de búsqueda a ids candidatos (ruta sin RPC). */
  async resolverCandidatos(texto: string): Promise<{ clienteIds: number[]; ventaIds: number[]; truncado: boolean }> {
    const limpio = texto.trim();
    const [clientes, ventas] = await Promise.all([
      firstValueFrom(
        this.data.listarPagina<{ id: number }>(
          'Cliente',
          { [FILTRO_BUSQUEDA]: { columnas: ['nombre', 'rfc'], texto: limpio } },
          0,
          TOPE_CANDIDATOS_CXC,
          { columna: 'id' },
          { columnas: ['id'], conteo: 'ninguno' },
        ),
      ),
      firstValueFrom(
        this.data.listarPagina<{ id: number }>('Venta', { folio: limpio }, 0, TOPE_CANDIDATOS_CXC, { columna: 'id', direccion: 'desc' }, {
          columnas: ['id'],
          conteo: 'ninguno',
        }),
      ),
    ]);
    return {
      clienteIds: clientes.filas.map((c) => c.id),
      ventaIds: ventas.filas.map((v) => v.id),
      truncado: clientes.filas.length >= TOPE_CANDIDATOS_CXC || ventas.filas.length >= TOPE_CANDIDATOS_CXC,
    };
  }

  async listar(
    filtros: FiltrosCxcAplicados,
    desde: number,
    cantidad: number,
    orden: { columna: ColumnaOrdenCxc; direccion: 'asc' | 'desc' },
  ): Promise<{ filas: FilaCuentaPorCobrar[]; total: number }> {
    if (this.conRpc) return this.listarRpc(filtros, desde, cantidad, orden);

    const filtro: Record<string, unknown> = {};
    if (filtros.estado !== 'Todas') filtro['estado'] = filtros.estado;
    if (filtros.candidatos) {
      filtro[FILTRO_O_EN] = { clienteId: filtros.candidatos.clienteIds, ventaId: filtros.candidatos.ventaIds };
    }
    const { filas, total } = await firstValueFrom(
      this.data.listarPagina<CuentaPorCobrar>('CuentaPorCobrar', filtro, desde, cantidad, orden, { columnas: COLUMNAS_CUENTA }),
    );
    // estado es texto: el filtro simple de DataClientService es ilike; los
    // valores posibles no se traslapan, pero se confirma la igualdad exacta.
    const exactas = filtros.estado === 'Todas' ? filas : filas.filter((f) => f.estado === filtros.estado);
    return { filas: await this.completar(exactas), total };
  }

  /** Nombre/RFC de cliente y folio de venta SOLO de estas filas (2 consultas IN). */
  private async completar(cuentas: CuentaPorCobrar[]): Promise<FilaCuentaPorCobrar[]> {
    if (cuentas.length === 0) return [];
    const clienteIds = [...new Set(cuentas.map((c) => c.clienteId))];
    const ventaIds = [...new Set(cuentas.map((c) => c.ventaId))];
    const [clientes, ventas] = await Promise.all([
      firstValueFrom(
        this.data.listarPagina<{ id: number; nombre: string; rfc: string }>('Cliente', { id: clienteIds }, 0, clienteIds.length, undefined, {
          columnas: ['id', 'nombre', 'rfc'],
          conteo: 'ninguno',
        }),
      ),
      firstValueFrom(
        this.data.listarPagina<{ id: number; folio: string }>('Venta', { id: ventaIds }, 0, ventaIds.length, undefined, {
          columnas: ['id', 'folio'],
          conteo: 'ninguno',
        }),
      ),
    ]);
    const porCliente = new Map(clientes.filas.map((c) => [c.id, c]));
    const porVenta = new Map(ventas.filas.map((v) => [v.id, v]));
    return cuentas.map((c) => ({
      ...c,
      clienteNombre: porCliente.get(c.clienteId)?.nombre ?? '—',
      clienteRfc: porCliente.get(c.clienteId)?.rfc ?? '',
      ventaFolio: porVenta.get(c.ventaId)?.folio ?? '—',
    }));
  }

  // ── Ruta con RPC (inactiva hasta aplicar el SQL autorizado) ─────────────

  private async listarRpc(
    filtros: FiltrosCxcAplicados,
    desde: number,
    cantidad: number,
    orden: { columna: ColumnaOrdenCxc; direccion: 'asc' | 'desc' },
  ): Promise<{ filas: FilaCuentaPorCobrar[]; total: number }> {
    const { data, error } = await this.sb.schema('ventas').rpc('fn_cxc_listar', {
      p_busqueda: filtros.texto.trim() || null,
      p_estado: filtros.estado === 'Todas' ? null : filtros.estado,
      p_orden: orden.columna,
      p_direccion: orden.direccion,
      p_desde: desde,
      p_cantidad: cantidad,
    });
    if (error) throw error;
    const filas = (data ?? []) as Array<Record<string, unknown>>;
    const plazos = await this.plazos(filas.map((f) => Number(f['id'])));
    return {
      total: filas.length ? Number(filas[0]['total_filas']) : 0,
      filas: filas.map((f) => ({
        ...plazos.get(Number(f['id'])),
        id: Number(f['id']),
        ventaId: Number(f['venta_id']),
        clienteId: Number(f['cliente_id']),
        fecha: String(f['fecha']),
        montoOriginal: Number(f['monto_original']),
        saldoPendiente: Number(f['saldo_pendiente']),
        estado: f['estado'] as EstadoCuentaPorCobrar,
        activo: f['activo'] !== false,
        clienteNombre: String(f['cliente_nombre'] ?? '—'),
        clienteRfc: String(f['cliente_rfc'] ?? ''),
        ventaFolio: String(f['venta_folio'] ?? '—'),
      })),
    };
  }

  /** 024: vencimiento de las cuentas visibles (una consulta por página; fn_cxc_listar conserva su contrato). */
  private async plazos(ids: number[]): Promise<Map<number, Pick<CuentaPorCobrar, 'diasCredito' | 'fechaVencimiento'>>> {
    if (!FUNCIONES_SERVIDOR.diasCredito || !ids.length) return new Map();
    const { filas } = await firstValueFrom(
      this.data.listarPagina<CuentaPorCobrar>('CuentaPorCobrar', { id: ids }, 0, ids.length, undefined, { columnas: ['id', 'diasCredito', 'fechaVencimiento'], conteo: 'ninguno' }),
    );
    return new Map(filas.map((c) => [c.id, { diasCredito: c.diasCredito, fechaVencimiento: c.fechaVencimiento }]));
  }

  /** Totales del filtro aplicado — solo existe con la RPC activa. */
  async resumen(filtros: FiltrosCxcAplicados): Promise<ResumenCxc | null> {
    if (!this.conRpc) return null;
    const { data, error } = await this.sb.schema('ventas').rpc('fn_cxc_resumen', {
      p_busqueda: filtros.texto.trim() || null,
      p_estado: filtros.estado === 'Todas' ? null : filtros.estado,
    });
    if (error) throw error;
    const f = ((data ?? []) as Array<Record<string, unknown>>)[0];
    if (!f) return null;
    return {
      cuentas: Number(f['cuentas'] ?? 0),
      montoOriginal: Number(f['monto_original'] ?? 0),
      saldoPendiente: Number(f['saldo_pendiente'] ?? 0),
      saldo0a30: Number(f['saldo_0_30'] ?? 0),
      saldo31a60: Number(f['saldo_31_60'] ?? 0),
      saldo61a90: Number(f['saldo_61_90'] ?? 0),
      saldoMas90: Number(f['saldo_mas_90'] ?? 0),
    };
  }
}
