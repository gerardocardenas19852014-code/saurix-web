import { describe, expect, it, vi } from 'vitest';
import { barras, conEquivalente, verificacion } from './panel.util';
import { retirarArchivos } from './retirar-archivos.util';

describe('Panel global (015) y límites (012)', () => {
  it('las barras ordenan, agrupan el resto y no cuentan dos veces', () => {
    const filas = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, nombre: `E${i + 1}`, valores: [i * 10, 5] }));
    const r = barras(filas, ['s1', 's2'], 5);
    expect(r.length).toBe(5); expect(r[0].nombre).toBe('E12'); expect(r[4].nombre).toBe('Otras 8 empresas');
    expect(r.reduce((n, x) => n + x.total, 0)).toBe(filas.reduce((n, x) => n + x.valores[0] + 5, 0));
    expect(r.reduce((n, x) => n + x.parte, 0)).toBeCloseTo(100); expect(Math.max(...r.map((x) => x.partes[0].porcentaje + x.partes[1].porcentaje))).toBeCloseTo(100);
    expect(barras([{ id: 1, nombre: 'A', valores: [0] }], ['s1'])).toEqual([]);
  });
  it('los límites caducan a los 90 días y un dato ausente no se inventa', () => {
    expect(verificacion('2026-12-31', '2027-01-04')).toEqual({ fecha: '31/12/2026', vigente: true });
    expect(verificacion('2026-12-31', '2027-04-15')?.vigente).toBe(false); expect(verificacion(undefined, '2027-01-04')).toBeNull();
    expect(conEquivalente(null)).toBe('Pendiente de verificación'); expect(conEquivalente(1e9)).toBe('1 GB (954 MiB)'); expect(conEquivalente(5e8)).toBe('500 MB (476.8 MiB)');
  });
  it('retira solo la lista que autoriza el servidor, por lotes, y avisa si el almacén no la completa', async () => {
    const archivos = Array.from({ length: 150 }, (_, i) => `empresa_9/${i}.jpg`); const remove = vi.fn(async (l: string[]) => ({ data: l.map((name) => ({ name })), error: null as unknown }));
    const sb = { schema: () => ({ rpc: async () => ({ data: { archivos }, error: null }) }), storage: { from: (b: string) => { expect(b).toBe('catalogo-publico'); return { remove }; } } } as never;
    expect(await retirarArchivos(sb, 9)).toBe(150); expect(remove.mock.calls.map((c) => c[0].length)).toEqual([100, 50]);
    remove.mockImplementation(async () => ({ data: [], error: null })); await expect(retirarArchivos(sb, 9)).rejects.toThrow('0 de 150');
  });
});
