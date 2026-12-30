import { describe, expect, it } from 'vitest';
import { Medicion, inicioPeriodo, mesesParaLlenar, nivelDe, porPeriodo, rebanadas, tendencia } from './uso.util';

const m = (dia: string, archivos: number | null, base: number | null = null, documentos: number | null = 0): Medicion => ({ dia, archivos, base, documentos, cantidad: 1 });

describe('Almacenamiento y uso (004)', () => {
  it('niveles en los límites exactos, también arriba de 100', () => {
    expect([null, 0, 69.9, 70, 84.9, 85, 94.9, 95, 119.2].map(nivelDe)).toEqual(['sin_capacidad', 'normal', 'normal', 'preventivo', 'preventivo', 'advertencia', 'advertencia', 'critico', 'critico']);
  });

  it('dona: suma por módulo, 100% en total y color fijo por módulo', () => {
    const r = rebanadas([{ modulo: 'Empresa', bytes: 100 }, { modulo: 'Tienda', bytes: 200 }, { modulo: 'Tienda', bytes: 100 }, { modulo: 'Clientes', bytes: 0 }]);
    expect(r.map((x) => [x.modulo, x.bytes, x.inicio])).toEqual([['Tienda', 300, 0], ['Empresa', 100, 75]]);
    expect(rebanadas([{ modulo: 'Empresa', bytes: 1 }])[0].color).toBe(r[1].color); expect(rebanadas([])).toEqual([]);
  });

  it('semana desde el lunes y mes desde el día 1, sin depender de la zona horaria', () => {
    expect(inicioPeriodo('2027-01-03', 'semana')).toBe('2026-12-28'); expect(inicioPeriodo('2027-01-04', 'semana')).toBe('2027-01-04'); expect(inicioPeriodo('2027-01-31', 'mes')).toBe('2027-01-01');
  });

  it('historial: última medición de cada periodo, sin inventar los que faltan', () => {
    const h = [m('2027-03-02', 500), m('2027-01-20', 300), m('2027-01-05', 100), m('2027-02-10', null)];
    expect(porPeriodo(h, 'archivos', 'mes')).toEqual([{ periodo: '2027-01-01', dia: '2027-01-20', valor: 300, cambio: null }, { periodo: '2027-03-01', dia: '2027-03-02', valor: 500, cambio: 200 }]);
  });

  it('tendencia solo con 28 días o más; proyección solo si crece y hay capacidad', () => {
    expect(tendencia([m('2027-01-01', 0)], 'archivos')).toBeNull(); expect(tendencia([m('2027-01-01', 0), m('2027-01-28', 900)], 'archivos')).toBeNull();
    const t = tendencia([m('2027-01-01', 0), m('2027-03-02', 1200)], 'archivos')!; expect(t).toEqual({ mensual: 600, dias: 60, mediciones: 2 });
    expect(mesesParaLlenar(1800, t)).toBe(3); expect(mesesParaLlenar(null, t)).toBeNull(); expect(mesesParaLlenar(1800, { ...t, mensual: -5 })).toBeNull();
  });
});
