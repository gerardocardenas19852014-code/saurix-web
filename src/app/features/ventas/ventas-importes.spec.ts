import { aCentavos, subtotalLineasCentavos, totalLineasCentavos } from './ventas.util';

/** 91.4.3.12 · H-01/H-02: importes en centavos y total exacto igual al servidor (ventas.fn_venta_registrar). */
describe('Importes de cobro en centavos (91.4.3.12)', () => {
  it('convierte a centavos sin errores de punto flotante', () => {
    expect(aCentavos(22.49)).toBe(2249);
    expect(aCentavos(22.5)).toBe(2250);
    expect(aCentavos(0.1 + 0.2)).toBe(30);
    expect(aCentavos(null)).toBe(0);
  });

  it('$22.50 recibido $22.49 deja un faltante de 1 centavo (no «Pagado»)', () => {
    expect(aCentavos(22.5) - aCentavos(22.49)).toBe(1);
  });

  it('$50 con $20 efectivo y $30.01 crédito excede por 1 centavo', () => {
    expect(aCentavos(20) + aCentavos(30.01) - aCentavos(50)).toBe(1);
  });

  it('total con descuento: 1 × $25 al 10 % = $22.50', () => {
    expect(totalLineasCentavos([{ cantidad: 1, precioUnitario: 25, descuentoPct: 10 }])).toBe(2250);
  });

  it('cantidad fraccionaria: 1.5 × $6.67 = $10.005 → $10.01 como el servidor (con flotantes la pantalla anterior calculaba $10.00)', () => {
    expect(totalLineasCentavos([{ cantidad: 1.5, precioUnitario: 6.67, descuentoPct: 0 }])).toBe(1001);
  });

  it('sin redondeos intermedios: 1.5 × $6.67 al 10 % = $9.0045 → $9.00', () => {
    const lineas = [{ cantidad: 1.5, precioUnitario: 6.67, descuentoPct: 10 }];
    expect(totalLineasCentavos(lineas)).toBe(900);
    expect(subtotalLineasCentavos(lineas)).toBe(1001);
  });

  it('suma varias líneas exactas: 2 × $30 + 1 × $10 = $70.00', () => {
    expect(
      totalLineasCentavos([
        { cantidad: 2, precioUnitario: 30, descuentoPct: 0 },
        { cantidad: 1, precioUnitario: 10, descuentoPct: 0 },
      ]),
    ).toBe(7000);
  });

  it('descuento del 95 %: 2 × $30 = $3.00 (folio VTA-0004 de La Reyna)', () => {
    expect(totalLineasCentavos([{ cantidad: 2, precioUnitario: 30, descuentoPct: 95 }])).toBe(300);
  });
});
