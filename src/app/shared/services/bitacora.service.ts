import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, catchError } from 'rxjs';
import { DataClientService, FiltroRango } from '../../core/services/data-client.service';
import { inicioDiaComercialUTC } from '../utils/dia-comercial.util';

export interface BitacoraCambio {
  campo: string;
  anterior: unknown;
  actual: unknown;
}

export interface BitacoraRegistro {
  id: number;
  modulo: string;
  entidad: string;
  accion: string;
  registroId?: number;
  usuario: string;
  fecha: string;
  cambios: BitacoraCambio[];
}

export interface BitacoraEntrada {
  modulo: string;
  entidad: string;
  accion: string;
  /** Quién hizo la acción. Lo da el llamador (no se infiere aquí) para no
   *  depender de AuthService: AuthService también necesita registrar eventos
   *  en la Bitácora (inicio de sesión), y si BitacoraService dependiera de
   *  AuthService se formaría una dependencia circular en el DI de Angular. */
  usuario: string;
  registroId?: number;
  anterior?: Record<string, unknown> | null;
  actual?: Record<string, unknown> | null;
}

const CAMPOS_SENSIBLES = new Set(['password', 'confirmacionPassword']);

@Injectable({ providedIn: 'root' })
export class BitacoraService {
  private readonly data = inject(DataClientService);

  /**
   * `desde`/`hasta` acotan la consulta a un rango de fechas (ISO,
   * 'YYYY-MM-DD...'): Bitacora es el log de auditoría global de TODA la
   * app (una fila por cada alta/baja/modificación/consulta en cualquier
   * módulo) y crece sin límite, así que listarla sin acotar por fecha
   * arriesgaba el mismo 504 Gateway Timeout que ya se corrigió en el
   * dashboard de ventas. BitacoraComponent siempre manda un rango (por
   * defecto, los últimos 90 días) — ver abrir()/cargar() ahí.
   */
  listar(modulo: string, desde?: string, hasta?: string): Observable<BitacoraRegistro[]> {
    const rangoFecha: FiltroRango = {};
    if (desde) rangoFecha.gte = inicioDiaComercialUTC(desde); // día de la empresa, no UTC
    if (hasta) rangoFecha.lte = new Date(Date.parse(inicioDiaComercialUTC(hasta, 1)) - 1).toISOString();
    const filtro: Record<string, unknown> = { modulo };
    if (rangoFecha.gte !== undefined || rangoFecha.lte !== undefined) filtro['fecha'] = rangoFecha;

    return new Observable<BitacoraRegistro[]>((suscriptor) => {
      this.data.list<BitacoraRegistro>('Bitacora', filtro).subscribe({
        next: (registros) => {
          suscriptor.next(registros.sort((a, b) => b.fecha.localeCompare(a.fecha)));
          suscriptor.complete();
        },
        error: (error) => suscriptor.error(error),
      });
    });
  }

  registrar(entrada: BitacoraEntrada): Observable<BitacoraRegistro> {
    const anterior = this.sanitizar(entrada.anterior);
    const actual = this.sanitizar(entrada.actual);
    const cambios = this.comparar(anterior, actual);
    const registro: Partial<BitacoraRegistro> = {
      modulo: entrada.modulo,
      entidad: entrada.entidad,
      accion: entrada.accion,
      registroId: entrada.registroId,
      usuario: entrada.usuario || 'Sistema',
      fecha: new Date().toISOString(),
      cambios,
    };

    // catchError centralizado: así CUALQUIER llamador que haga
    // `bitacora.registrar(...).subscribe()` sin manejar error (patrón repetido
    // en ~20+ archivos) queda protegido en un solo lugar contra un "Uncaught
    // (in promise)" en consola si falla el guardado de bitácora.
    //
    // `{ silencioso: true }` (auditoría nov-2026): un fallo al guardar
    // bitácora es un error de un registro SECUNDARIO (el usuario nunca pidió
    // "guardar auditoría", lo dispara la app sola al entrar a un módulo o
    // guardar algo) — mostrarle un toast de error por esto es confuso y
    // además puede leerse como "no tienes permiso" para la acción real que sí
    // estaba haciendo, cuando esa acción real sí se guardó bien. Mismo
    // criterio que ya usa el resto de la app para fallos no críticos (ver
    // `list()` en SupabaseDataClientService): se reporta por consola, nunca
    // se le oculta al usuario que "algo pasó", pero tampoco se le interrumpe
    // por algo que no rompe su trabajo.
    return this.data.alta<BitacoraRegistro>('Bitacora', registro, { silencioso: true }).pipe(
      catchError((error) => {
        console.warn('No se pudo registrar en la bitácora:', error);
        return EMPTY;
      }),
    );
  }

  registrarConsulta(modulo: string, entidad: string, usuario: string, registroId?: number): Observable<BitacoraRegistro> {
    return this.registrar({ modulo, entidad, accion: 'Consulta de detalle', usuario, registroId });
  }

  private sanitizar(valor: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
    if (!valor) return null;
    return Object.fromEntries(Object.entries(valor).filter(([campo]) => !CAMPOS_SENSIBLES.has(campo)));
  }

  private comparar(
    anterior: Record<string, unknown> | null,
    actual: Record<string, unknown> | null,
  ): BitacoraCambio[] {
    const campos = new Set([...Object.keys(anterior ?? {}), ...Object.keys(actual ?? {})]);
    return [...campos]
      .filter((campo) => !this.iguales(anterior?.[campo], actual?.[campo]))
      .map((campo) => ({ campo, anterior: anterior?.[campo] ?? null, actual: actual?.[campo] ?? null }));
  }

  private iguales(a: unknown, b: unknown): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
  }
}
