import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { DataClientService } from '../../../core/services/data-client.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { MovimientoPresupuesto } from '../movimientos/movimiento.model';

/** Movimiento con SOLO las columnas que necesitan los agregados. */
export interface MovimientoLigero {
  id: number;
  fecha: string;
  tipo: string;
  cuentaPresupuestoId: number;
  categoriaPresupuestoId: number | null;
  monto: number;
  transferenciaId: string | null;
  proyectado: boolean | null;
}

export const COLUMNAS_MOVIMIENTO_LIGERO = [
  'id', 'fecha', 'tipo', 'cuentaPresupuestoId', 'categoriaPresupuestoId', 'monto', 'transferenciaId', 'proyectado',
];

/** Ingreso/gasto de un mes (0-11) — sin transferencias ni proyectados. */
export interface TotalMensual {
  mes: number;
  ingreso: number;
  gasto: number;
}

/**
 * Mandatos 90.5 / 90.6 — agregados de Presupuesto calculados en PostgreSQL.
 *
 * - Con `FUNCIONES_SERVIDOR.presupuestoAgregados` (SQL B6 aplicado): saldos,
 *   totales mensuales y agrupados por período/tipo/cuenta/categoría salen de
 *   presupuesto.fn_saldos_cuentas / fn_movimientos_resumen_mensual /
 *   fn_movimientos_agrupados — Angular recibe cientos de filas agregadas,
 *   nunca los movimientos individuales del historial.
 * - Sin la bandera (versión compatible): mismas reglas sobre movimientos
 *   ligeros leídos en lotes, acotados por fecha cuando se puede.
 * - Reglas contables idénticas en ambos caminos: saldo = ingresos − gastos de
 *   movimientos NO proyectados (transferencias incluidas); ingresos/gastos de
 *   un período sin transferencias. Ninguna ruta filtra "activo" (igual que
 *   las pantallas desde siempre).
 */
@Injectable({ providedIn: 'root' })
export class PresupuestoAgregadosService {
  private readonly data = inject(DataClientService);
  private readonly sb = inject(SupabaseService).cliente;

  get conServidor(): boolean {
    return FUNCIONES_SERVIDOR.presupuestoAgregados;
  }

  /** Movimientos ligeros (8 columnas) que cumplen el filtro, en lotes. */
  async movimientosLigeros(filtro: Record<string, unknown>): Promise<MovimientoLigero[]> {
    return firstValueFrom(this.data.listarColumnas<MovimientoLigero>('MovimientoPresupuesto', filtro, COLUMNAS_MOVIMIENTO_LIGERO));
  }

  /** Saldo por cuenta = ingresos − gastos de movimientos reales; `hasta`
   *  (YYYY-MM-DD, inclusive) acota la fecha — null = todo el historial. */
  async saldosPorCuenta(hasta: string | null = null): Promise<Map<number, number>> {
    if (this.conServidor) {
      const { data, error } = await this.sb.schema('presupuesto').rpc('fn_saldos_cuentas', { p_hasta: hasta });
      if (error) throw error;
      return new Map(
        ((data ?? []) as Array<Record<string, unknown>>).map((f) => [Number(f['cuenta_presupuesto_id']), Number(f['saldo'])]),
      );
    }
    const saldos = new Map<number, number>();
    for (const m of await this.movimientosLigeros(hasta ? { fecha: { lte: hasta } } : {})) {
      if (m.proyectado) continue;
      const id = Number(m.cuentaPresupuestoId);
      saldos.set(id, (saldos.get(id) ?? 0) + (m.tipo === 'Ingreso' ? m.monto : -m.monto));
    }
    return saldos;
  }

  /** Ingresos y gastos por mes del año (sin transferencias ni proyectados). */
  async resumenMensual(anio: number): Promise<TotalMensual[]> {
    const meses: TotalMensual[] = Array.from({ length: 12 }, (_, mes) => ({ mes, ingreso: 0, gasto: 0 }));
    if (this.conServidor) {
      const { data, error } = await this.sb.schema('presupuesto').rpc('fn_movimientos_resumen_mensual', { p_anio: anio });
      if (error) throw error;
      for (const f of (data ?? []) as Array<Record<string, unknown>>) {
        const mes = Number(f['mes']) - 1;
        if (meses[mes]) {
          meses[mes].ingreso = Number(f['ingreso'] ?? 0);
          meses[mes].gasto = Number(f['gasto'] ?? 0);
        }
      }
      return meses;
    }
    const movimientos = await this.movimientosLigeros({ fecha: { gte: `${anio}-01-01`, lte: `${anio}-12-31` } });
    for (const m of movimientos) {
      if (m.proyectado || m.transferenciaId) continue;
      const mes = Number(m.fecha.slice(5, 7)) - 1;
      if (!meses[mes]) continue;
      if (m.tipo === 'Ingreso') meses[mes].ingreso += m.monto;
      else if (m.tipo === 'Gasto') meses[mes].gasto += m.monto;
    }
    return meses;
  }

  /**
   * Movimientos AGRUPADOS por (período, tipo, cuenta, categoría, transferencia
   * sí/no, proyectado sí/no) con forma de MovimientoPresupuesto: `fecha` =
   * inicio del período, `monto` = total del grupo, `transferenciaId` =
   * 'agrupada' si el grupo son transferencias. Las pantallas que SUMAN por
   * esos criterios obtienen el mismo resultado que con los movimientos
   * individuales. Solo con la bandera activa (SQL B6).
   */
  async movimientosAgrupados(
    desde: string,
    hasta: string,
    granularidad: 'dia' | 'mes' | 'anio' | 'total',
  ): Promise<MovimientoPresupuesto[]> {
    const { data, error } = await this.sb.schema('presupuesto').rpc('fn_movimientos_agrupados', {
      p_desde: desde,
      p_hasta: hasta,
      p_granularidad: granularidad,
    });
    if (error) throw error;
    return ((data ?? []) as Array<Record<string, unknown>>).map(
      (f, i) =>
        ({
          id: -(i + 1),
          fecha: String(f['periodo']),
          tipo: f['tipo'] as MovimientoPresupuesto['tipo'],
          cuentaPresupuestoId: Number(f['cuenta_presupuesto_id']),
          categoriaPresupuestoId: f['categoria_presupuesto_id'] === null ? null : Number(f['categoria_presupuesto_id']),
          monto: Number(f['total']),
          descripcion: '',
          transferenciaId: f['es_transferencia'] ? 'agrupada' : null,
          origenRecurrenteId: null,
          proyectado: f['proyectado'] === true,
          creadoPorUsuarioId: 0,
          activo: true,
        }) as MovimientoPresupuesto,
    );
  }
}

/** YYYY-MM-DD local (sin conversión a UTC). */
export function fechaIsoLocal(f: Date): string {
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
}
