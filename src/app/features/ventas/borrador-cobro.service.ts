import { Injectable } from '@angular/core';
import { Cliente } from './clientes/cliente.model';
import { MetodoPago } from './venta/venta.model';

/** Un renglón del carrito, antes de convertirse en VentaItem (ver venta.model.ts).
 *  `productoId: null` = renglón de "Venta simple". */
export interface ItemCarrito {
  productoId: number | null;
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
  descuentoPct: number;
  bodegaId: number | null;
  /** 018: vino de la cotización cargada; al cambiar la bodega de venta se surte de la nueva. */
  deCotizacion?: true;
}

export interface PagoUI {
  metodoPago: MetodoPago;
  monto: number;
  montoRecibido: number | null;
  cambio: number | null;
}

/** 018: cotización de la que viene el ticket. */
export interface OrigenCotizacion {
  id: number;
  folio: string;
  cliente: string;
  total: number;
  notas: string | null;
  vendedorId: number;
  vendedor: string | null;
  /** Lo que el vendedor debe saber antes de cobrar y no cambia con el ticket (vencida, precio actual distinto, producto inactivo). */
  avisos: string[];
  /** Otra operación ya la convirtió: no se puede cobrar otra vez. */
  convertidaEn: { id: number; folio: string } | null;
}

export interface BorradorCobro {
  carrito: ItemCarrito[];
  pagos: PagoUI[];
  cliente: Cliente | null;
  canal: string;
  puntos: number;
  listaPrecioId: number | null;
  bodegaId: number | null;
  pedidoId: number | null;
  cotizacion: OrigenCotizacion | null;
  clave: { clave: string; huella: string } | null;
}

/**
 * 018 — la venta que quedó en captura al salir de Cobro. Vive solo en la memoria de esta pestaña (al recargar se pierde, como
 * siempre) y solo la recupera el mismo usuario en la misma empresa. No reserva existencia ni registra nada en el servidor.
 */
@Injectable({ providedIn: 'root' })
export class BorradorCobroService {
  private guardado: { dueno: string; borrador: BorradorCobro } | null = null;

  guardar(dueno: string, borrador: BorradorCobro): void {
    this.guardado = { dueno, borrador };
  }

  tomar(dueno: string): BorradorCobro | null {
    const g = this.guardado;
    this.guardado = null;
    return g?.dueno === dueno ? g.borrador : null;
  }
}
