import { describe, expect, it } from 'vitest';
import { EntornoRecarga, esErrorDeVersion, recargarSiVersionAnterior } from './recarga-version.util';

function entorno(t = 1_000) {
  const datos = new Map<string, string>();
  const recargas: string[] = [];
  let reloj = t;
  const e: EntornoRecarga = {
    ahora: () => reloj,
    leer: (c) => datos.get(c) ?? null,
    guardar: (c, v) => void datos.set(c, v),
    recargar: (u) => void recargas.push(u),
  };
  return { e, recargas, avanzar: (ms: number) => (reloj += ms) };
}

const errorChunk = new TypeError(
  'Failed to fetch dynamically imported module: https://x.github.io/saurix-web/chunk-DLIBpVQn.js',
);

describe('recarga por versión anterior (N-08)', () => {
  it('reconoce los errores de fragmento de Chrome, Firefox y Safari', () => {
    expect(esErrorDeVersion(errorChunk)).toBe(true);
    expect(esErrorDeVersion(new TypeError('error loading dynamically imported module'))).toBe(true);
    expect(esErrorDeVersion(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(esErrorDeVersion(new Error('NG04002: Cannot match any routes'))).toBe(false);
  });

  it('recarga una sola vez la ruta solicitada', () => {
    const { e, recargas } = entorno();
    expect(recargarSiVersionAnterior(errorChunk, '/ventas/cobro', e)).toBe(true);
    expect(recargarSiVersionAnterior(errorChunk, '/ventas/cobro', e)).toBe(false);
    expect(recargas).toEqual(['/ventas/cobro']);
  });

  it('permite otra recarga para otra ruta o pasado el intervalo', () => {
    const { e, recargas, avanzar } = entorno();
    recargarSiVersionAnterior(errorChunk, '/ventas/cobro', e);
    expect(recargarSiVersionAnterior(errorChunk, '/inventario/kardex', e)).toBe(true);
    avanzar(31_000);
    expect(recargarSiVersionAnterior(errorChunk, '/inventario/kardex', e)).toBe(true);
    expect(recargas.length).toBe(3);
  });

  it('no recarga por errores ajenos ni sin almacenamiento', () => {
    const { e, recargas } = entorno();
    expect(recargarSiVersionAnterior(new Error('otro'), '/x', e)).toBe(false);
    const sinAlmacen: EntornoRecarga = { ...e, guardar: () => { throw new Error('bloqueado'); } };
    expect(recargarSiVersionAnterior(errorChunk, '/x', sinAlmacen)).toBe(false);
    expect(recargas).toEqual([]);
  });
});
