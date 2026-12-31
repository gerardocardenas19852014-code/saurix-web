import { describe, expect, it } from 'vitest';
import { BorradorCobro, BorradorCobroService } from './borrador-cobro.service';
import { subtotalLineasCentavos, totalLineasCentavos } from './ventas.util';

const borrador = (): BorradorCobro => ({
  carrito: [{ productoId: 1, descripcion: 'A', cantidad: 1, precioUnitario: 15, descuentoPct: 0, bodegaId: 1 }], pagos: [], cliente: null, canal: '', puntos: 0,
  listaPrecioId: null, bodegaId: 1, pedidoId: null, cotizacion: null, clave: null,
});

describe('Venta en captura (018)', () => {
  it('la recupera una sola vez el mismo usuario en la misma empresa', () => {
    const s = new BorradorCobroService(); const b = borrador();
    s.guardar('2:14', b);
    expect(s.tomar('2:14')).toBe(b);
    expect(s.tomar('2:14')).toBeNull();
  });

  it('otro usuario u otra empresa no la recibe, y se descarta', () => {
    const s = new BorradorCobroService();
    for (const otro of ['3:14', '2:12']) { s.guardar('2:14', borrador()); expect(s.tomar(otro)).toBeNull(); expect(s.tomar('2:14')).toBeNull(); }
  });

  it('una cotización de $699.00 con 28.47 % se cobra en $499.99 exactos', () => {
    const l = [{ cantidad: 1, precioUnitario: 699, descuentoPct: 28.47 }];
    expect([subtotalLineasCentavos(l), totalLineasCentavos(l)]).toEqual([69900, 49999]);
  });
});
