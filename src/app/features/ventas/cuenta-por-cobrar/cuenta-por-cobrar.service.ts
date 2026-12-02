import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { DataClientService } from '../../../core/services/data-client.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { MetodoPagoCobrado, Venta } from '../venta/venta.model';
import { AbonoCuentaPorCobrar, CuentaPorCobrar } from './cuenta-por-cobrar.model';

/**
 * Único lugar que escribe CuentaPorCobrar/AbonoCuentaPorCobrar — mismo
 * criterio de "servicio único" que VentaService/DevolucionService. Se crea
 * UNA cuenta por cada VentaPago con metodoPago: 'Crédito' (normalmente solo
 * una por venta, pero no se asume: una venta podría en teoría tener parte
 * en Efectivo y parte a Crédito).
 */
@Injectable({ providedIn: 'root' })
export class CuentaPorCobrarService {
  private readonly data = inject(DataClientService);
  private readonly sb = inject(SupabaseService).cliente;

  async crearDesdeVenta(venta: Venta, clienteId: number, montoCredito: number): Promise<CuentaPorCobrar> {
    return firstValueFrom(
      this.data.alta<CuentaPorCobrar>('CuentaPorCobrar', {
        ventaId: venta.id,
        clienteId,
        fecha: venta.fecha,
        montoOriginal: montoCredito,
        saldoPendiente: montoCredito,
        estado: 'Pendiente',
        activo: true,
      }),
    );
  }

  async porVenta(ventaId: number): Promise<CuentaPorCobrar[]> {
    return firstValueFrom(this.data.list<CuentaPorCobrar>('CuentaPorCobrar', { ventaId }));
  }

  async porCliente(clienteId: number): Promise<CuentaPorCobrar[]> {
    return firstValueFrom(this.data.list<CuentaPorCobrar>('CuentaPorCobrar', { clienteId }));
  }

  async abonos(cuentaPorCobrarId: number): Promise<AbonoCuentaPorCobrar[]> {
    return firstValueFrom(this.data.list<AbonoCuentaPorCobrar>('AbonoCuentaPorCobrar', { cuentaPorCobrarId }));
  }

  /** Abona contra una cuenta pendiente; el abono entra al arqueo del turno
   *  ABIERTO en este momento (turnoCajaId), no al turno de la venta
   *  original (ver comentario en el modelo). Marca la cuenta 'Pagada' en
   *  cuanto el saldo llega a 0 (o menos, por redondeo). */
  async registrarAbono(params: {
    cuenta: CuentaPorCobrar;
    monto: number;
    metodoPago: MetodoPagoCobrado;
    turnoCajaId: number;
    usuarioId: number;
    notas: string | null;
    /** Mandato 90.6 — identificador ÚNICO de la operación, generado al abrir
     *  el abono y conservado en los reintentos: si la respuesta se pierde y
     *  el usuario vuelve a guardar, PostgreSQL devuelve el abono original en
     *  vez de registrar otro (idempotencia en la base, no solo en el botón). */
    claveOperacion: string;
  }): Promise<CuentaPorCobrar> {
    const { monto, metodoPago, turnoCajaId, usuarioId, notas } = params;

    // Mandato 90.5 (Bloque B) — con la RPC autorizada, el abono y la
    // actualización del saldo ocurren en UNA transacción con la cuenta
    // bloqueada (SELECT … FOR UPDATE): dos abonos simultáneos a la misma
    // cuenta nunca pueden pisarse el saldo.
    if (FUNCIONES_SERVIDOR.cxcAbonoAtomico) {
      const { data, error } = await this.sb.schema('ventas').rpc('fn_cxc_registrar_abono', {
        p_cuenta_id: params.cuenta.id,
        p_monto: monto,
        p_metodo_pago: metodoPago,
        p_turno_caja_id: turnoCajaId,
        p_notas: notas,
        p_clave_operacion: params.claveOperacion,
      });
      if (error) throw error;
      const fila = ((data ?? []) as Array<Record<string, unknown>>)[0];
      return firstValueFrom(this.data.getById<CuentaPorCobrar>('CuentaPorCobrar', Number(fila?.['cuenta_id'] ?? params.cuenta.id)));
    }

    // Ruta compatible (sin SQL nuevo): se RELEE la cuenta justo antes de
    // abonar, en vez de confiar en la copia que mostraba el grid (que pudo
    // quedar vieja si otro usuario abonó mientras tanto). Reduce, pero no
    // elimina, la ventana de carrera — la garantía completa es la RPC.
    const cuenta = await firstValueFrom(this.data.getById<CuentaPorCobrar>('CuentaPorCobrar', params.cuenta.id));
    if (cuenta.estado !== 'Pendiente') {
      throw new Error('La cuenta ya no está pendiente (otro usuario pudo haberla liquidado).');
    }
    // Mandato 90.6: sin tolerancias (antes +0.01 permitía sobrepagar un centavo).
    // Con el bloque SQL B3 aplicado, PostgreSQL además rechaza el sobrepago y
    // recalcula el saldo aunque esta ruta lo mande distinto.
    if (Math.round(monto * 100) > Math.round(cuenta.saldoPendiente * 100)) {
      throw new Error(`El abono supera el saldo pendiente actual (${cuenta.saldoPendiente.toFixed(2)}).`);
    }

    await firstValueFrom(
      this.data.alta<AbonoCuentaPorCobrar>('AbonoCuentaPorCobrar', {
        cuentaPorCobrarId: cuenta.id,
        fecha: new Date().toISOString(),
        monto,
        metodoPago,
        turnoCajaId,
        usuarioId,
        notas,
        activo: true,
      }),
    );

    const nuevoSaldo = (Math.round(cuenta.saldoPendiente * 100) - Math.round(monto * 100)) / 100;
    return firstValueFrom(
      this.data.modificacion<CuentaPorCobrar>('CuentaPorCobrar', {
        ...cuenta,
        saldoPendiente: nuevoSaldo,
        estado: nuevoSaldo === 0 ? 'Pagada' : 'Pendiente',
      }),
    );
  }

  // Mandato 90.6: se eliminó cancelarPorVenta() — código muerto (sin usos)
  // que escribía un estado que la base rechazaba; la cancelación la hace
  // ventas.fn_venta_cancelar en el servidor.
}
