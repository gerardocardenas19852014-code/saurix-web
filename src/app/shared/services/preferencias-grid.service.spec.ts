import { PreferenciasGridService } from './preferencias-grid.service';

describe('Mandato 91.4 · preferencias de columnas', () => {
  beforeEach(() => localStorage.clear());

  it('sin preferencia guardada devuelve las columnas por omisión', () => {
    const s = new PreferenciasGridService();
    expect(s.leerColumnasVisibles('g', ['a', 'b', 'c'], ['a', 'b'])).toEqual(['a', 'b']);
  });

  it('ignora columnas que ya no existen (campo personalizado desactivado) sin fallar', () => {
    const s = new PreferenciasGridService();
    s.guardarColumnasVisibles('g', ['a', 'campo:viejo', 'c']);
    expect(s.leerColumnasVisibles('g', ['a', 'b', 'c'], ['a'])).toEqual(['a', 'c']);
  });

  it('un valor corrupto en localStorage no rompe la pantalla', () => {
    localStorage.setItem('saurix.columnasGrid.g', '{no-json');
    const s = new PreferenciasGridService();
    expect(s.leerColumnasVisibles('g', ['a'], ['a'])).toEqual(['a']);
  });
});
