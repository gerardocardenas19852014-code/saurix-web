import { ExportacionLotes, escaparCsvSeguro } from './exportacion-lotes';

describe('Mandato 91.4 · exportación por cursor y protección de fórmulas', () => {
  it('neutraliza fórmulas (= + - @ tab cr) y escapa comillas', () => {
    expect(escaparCsvSeguro('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(escaparCsvSeguro('+52 55')).toBe("'+52 55");
    expect(escaparCsvSeguro('-5')).toBe("'-5");
    expect(escaparCsvSeguro('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(escaparCsvSeguro('Ferretería, S.A.')).toBe('"Ferretería, S.A."');
    expect(escaparCsvSeguro(null)).toBe('');
  });

  it('recorre todos los lotes por cursor y descarga una sola vez', async () => {
    const urls: string[] = [];
    URL.createObjectURL = () => {
      urls.push('blob:x');
      return 'blob:x';
    };
    URL.revokeObjectURL = () => undefined;
    const exp = new ExportacionLotes();
    const lotes = [
      { filas: [{ n: 'a' }, { n: '=b' }], cursor: { id: 2 }, fin: false },
      { filas: [{ n: 'c' }], cursor: null, fin: true },
    ];
    let i = 0;
    const n = await exp.ejecutarPorCursor<{ n: string }, { n: string }, { id: number }>({
      nombreArchivo: 'x.csv',
      columnas: [{ clave: 'n', etiqueta: 'N' }],
      obtenerLote: async () => lotes[i++],
      transformar: (f) => f,
      protegerFormulas: true,
    });
    expect(n).toBe(3);
    expect(urls.length).toBe(1);
    expect(exp.procesadas()).toBe(3);
  });

  it('si un lote falla no descarga archivo parcial', async () => {
    let descargas = 0;
    URL.createObjectURL = () => {
      descargas++;
      return 'blob:x';
    };
    const exp = new ExportacionLotes();
    let i = 0;
    const n = await exp.ejecutarPorCursor<{ n: string }, { n: string }, number>({
      nombreArchivo: 'x.csv',
      columnas: [{ clave: 'n', etiqueta: 'N' }],
      obtenerLote: async () => {
        if (i++ === 1) throw new Error('red');
        return { filas: [{ n: 'a' }], cursor: 1, fin: false };
      },
      transformar: (f) => f,
    });
    expect(n).toBeNull();
    expect(descargas).toBe(0);
    expect(exp.resultado()?.tipo).toBe('error');
  });

  it('cancelar detiene sin descargar', async () => {
    let descargas = 0;
    URL.createObjectURL = () => {
      descargas++;
      return 'blob:x';
    };
    const exp = new ExportacionLotes();
    const n = await exp.ejecutarPorCursor<{ n: string }, { n: string }, number>({
      nombreArchivo: 'x.csv',
      columnas: [{ clave: 'n', etiqueta: 'N' }],
      obtenerLote: async () => {
        exp.cancelar();
        return { filas: [{ n: 'a' }], cursor: 1, fin: false };
      },
      transformar: (f) => f,
    });
    expect(n).toBeNull();
    expect(descargas).toBe(0);
    expect(exp.resultado()?.tipo).toBe('cancelada');
  });
});
