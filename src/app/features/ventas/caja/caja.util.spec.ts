import { describe, expect, it } from 'vitest';
import { centavos, diferenciaCaja, htmlComprobante, mensajeCaja, textoDiferencia } from './caja.util';

describe('022 — Caja', () => {
  it('caso del mandato: esperado $4,000 y contado $3,950 → −$50, faltante', () => {
    const d = diferenciaCaja('3950', 500 + 3500 + 300 - 200 - 100);
    expect(d).toBe(-50); expect(textoDiferencia(d)).toBe('Faltante');
  });
  it('trabaja en centavos: 0.30 contra 0.1 + 0.2 cuadra', () => { expect(diferenciaCaja('0.30', 0.1 + 0.2)).toBe(0); expect(textoDiferencia(0)).toBe('Cuadra'); });
  it('vacío no es cero y no acepta tres decimales, negativos ni texto', () => { for (const x of ['', ' ', '1.234', '-5', 'abc', null]) expect(centavos(x)).toBeNull(); expect(centavos('0')).toBe(0); expect(centavos('12,5')).toBe(1250); });
  it('un turno sin conteo dice «Sin captura», nunca $0.00', () => {
    const h = htmlComprobante({ turno_id: 1, usuario: '<b>Ana</b>', fecha_apertura: '2026-12-28T15:00:00Z', fecha_cierre: null, desglose: null, esperado: null, contado: null, diferencia: null, observacion: null }, 'A & B');
    expect(h).toContain('Sin captura'); expect(h).not.toContain('$0.00'); expect(h).toContain('&lt;b&gt;Ana'); expect(h).toContain('A &amp; B');
  });
  it('sin código de error el resultado es incierto', () => { expect(mensajeCaja(new TypeError('Failed to fetch'))).toMatch(/no se duplica/); expect(mensajeCaja({ code: '23514', message: 'CAJA_YA_CERRADA: x' })).toMatch(/ya se cerró/); });
});
