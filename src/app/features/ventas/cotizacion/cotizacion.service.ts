import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { DataClientService } from '../../../core/services/data-client.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { ToastService } from '../../../shared/services/toast.service';
import { mensajeMotivo } from '../../../shared/motivos/motivos.service';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { Cotizacion, CotizacionItem } from './cotizacion.model';

/** Folio autogenerado 'COT-0001' — mismo patrón que folioSugeridoVenta()
 *  (ver venta.service.ts). */
export function folioSugeridoCotizacion(cotizaciones: Cotizacion[]): string {
  const numeros = cotizaciones.map((c) => Number(c.folio.replace(/\D/g, '')) || 0);
  const siguiente = (numeros.length ? Math.max(...numeros) : 0) + 1;
  return `COT-${String(siguiente).padStart(4, '0')}`;
}

/** Mismo criterio que folioSugeridoDespuesDe() en venta.service.ts: calcula
 *  el siguiente folio a partir de UN folio ya conocido (el de la última
 *  cotización, pedida con listarPagina(...,0,1,{columna:'id',direccion:'desc'}))
 *  en vez de descargar la tabla Cotizacion completa solo para esto (Fase 4,
 *  optimización de Cotizaciones, 2026-11). Si no existe ninguna cotización
 *  todavía, folioPrevio es null y el siguiente es COT-0001. */
export function folioSugeridoCotizacionDespuesDe(folioPrevio: string | null): string {
  const numero = folioPrevio ? Number(folioPrevio.replace(/\D/g, '')) || 0 : 0;
  return `COT-${String(numero + 1).padStart(4, '0')}`;
}

export interface LineaCotizacionEntrada {
  productoId: number | null;
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
  descuentoPct: number;
}

/**
 * Generar y cancelar cotizaciones. generar() NO toca inventario ni caja (ver cotizacion.model.ts). La venta se hace en Cobro
 * con «Cargar a venta» (018); el servidor la marca Convertida al registrar la venta (ventas.fn_venta_registrar).
 */
@Injectable({ providedIn: 'root' })
export class CotizacionService {
  private readonly data = inject(DataClientService);
  private readonly sb = inject(SupabaseService).cliente;
  private readonly toast = inject(ToastService);

  async generar(params: {
    clienteId: number;
    vendedorUsuarioId: number;
    fechaVigencia: string | null;
    notas: string | null;
    lineas: LineaCotizacionEntrada[];
    /** 045: una por captura; reintentar con la misma no crea otra cotización. */
    claveOperacion?: string;
  }): Promise<Pick<Cotizacion, 'id' | 'folio'>> {
    if (FUNCIONES_SERVIDOR.reintentoSeguro && params.claveOperacion) {
      // Encabezado y partidas en una sola transacción; el servidor asigna el folio y calcula los totales.
      const { data, error } = await this.sb.schema('ventas').rpc('fn_cotizacion_generar', {
        p_cliente_id: params.clienteId, p_fecha_vigencia: params.fechaVigencia, p_notas: params.notas, p_clave_operacion: params.claveOperacion,
        p_lineas: params.lineas.map((l) => ({ producto_id: l.productoId, descripcion: l.descripcion, cantidad: l.cantidad, precio_unitario: l.precioUnitario, descuento_pct: l.descuentoPct })),
      });
      // PGRST202: el servidor aún no tiene el script 214 y no ejecutó nada; se guarda como hasta hoy.
      if (error?.code !== 'PGRST202') {
      if (error) { this.toast.error(mensajeMotivo(error, 'No se pudo guardar la cotización.')); throw error; }
      return data as Pick<Cotizacion, 'id' | 'folio'>;
      }
    }
    // Antes descargaba la tabla Cotizacion COMPLETA solo para calcular el
    // siguiente folio (ver folioSugeridoCotizacion(), que sigue existiendo
    // para quien ya tenga el arreglo completo en memoria) -- ahora pide
    // UNA sola fila (la de mayor id) y calcula a partir de ese folio, mismo
    // criterio que folioSugeridoDespuesDe() en venta.service.ts (Fase 4,
    // 2026-11).
    const ultima = await firstValueFrom(
      this.data.listarPagina<Cotizacion>('Cotizacion', undefined, 0, 1, { columna: 'id', direccion: 'desc' }),
    );
    const folio = folioSugeridoCotizacionDespuesDe(ultima.filas[0]?.folio ?? null);

    const subtotal = params.lineas.reduce((acc, l) => acc + l.cantidad * l.precioUnitario, 0);
    const descuento = params.lineas.reduce(
      (acc, l) => acc + l.cantidad * l.precioUnitario * (l.descuentoPct / 100),
      0,
    );
    const total = subtotal - descuento;

    const cotizacion = await firstValueFrom(
      this.data.alta<Cotizacion>('Cotizacion', {
        folio,
        fecha: new Date().toISOString(),
        fechaVigencia: params.fechaVigencia,
        clienteId: params.clienteId,
        vendedorUsuarioId: params.vendedorUsuarioId,
        subtotal,
        descuento,
        total,
        estado: 'Vigente',
        notas: params.notas,
        ventaConvertidaId: null,
        activo: true,
      }),
    );

    // Fase 4 (2026-11): antes, si un renglón fallaba a mitad del ciclo (p.ej.
    // por una restricción de la base que un dato inválido del lado de
    // Angular no detectó -- ver Validators agregados a descuentoPct en
    // CotizacionesComponent), el encabezado de Cotizacion ya creado quedaba
    // huérfano (una cotización con 0 o solo algunos renglones, visible en el
    // listado). Ahora, si CUALQUIER renglón falla, se intenta borrar ese
    // encabezado (best-effort: si el borrado también fallara, no se vuelve a
    // mostrar un segundo error -- el que importa es el original) y luego se
    // vuelve a lanzar el error original, para que se siga viendo el MISMO
    // aviso de siempre (conToast() ya se encarga de mostrarlo una sola vez).
    try {
      for (const linea of params.lineas) {
        const lineaSubtotal = linea.cantidad * linea.precioUnitario * (1 - linea.descuentoPct / 100);
        await firstValueFrom(
          this.data.alta<CotizacionItem>('CotizacionItem', {
            cotizacionId: cotizacion.id,
            productoId: linea.productoId,
            descripcion: linea.descripcion,
            cantidad: linea.cantidad,
            precioUnitario: linea.precioUnitario,
            descuentoPct: linea.descuentoPct,
            subtotal: lineaSubtotal,
            activo: true,
          }),
        );
      }
    } catch (error) {
      try {
        await firstValueFrom(this.data.baja('Cotizacion', cotizacion.id));
      } catch {
        // Mejor esfuerzo: si tampoco se pudo borrar el encabezado huérfano,
        // no se interrumpe el manejo del error original por esto.
      }
      throw error;
    }

    return cotizacion;
  }

  async cancelar(cotizacion: Cotizacion): Promise<Cotizacion> {
    // 018: se relee antes de escribir — si otra caja ya la convirtió en venta, no se pisa su estado ni la venta vinculada.
    const actual = await firstValueFrom(this.data.getById<Cotizacion>('Cotizacion', cotizacion.id));
    if (actual.estado !== 'Vigente') return actual;
    return firstValueFrom(this.data.modificacion<Cotizacion>('Cotizacion', { ...actual, estado: 'Cancelada' }));
  }
}
