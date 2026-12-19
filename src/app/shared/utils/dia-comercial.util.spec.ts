import { fechaLocalISO, funcionNoDisponible, inicioMesLocalISO } from './dia-comercial.util';

describe('Día comercial (91.4.3.12 · H-03)', () => {
  it('usa el día local y no el UTC', () => {
    // 18/12/2026 23:31 hora local del equipo de prueba, sin importar su zona.
    expect(fechaLocalISO(new Date(2026, 11, 18, 23, 31))).toBe('2026-12-18');
    expect(fechaLocalISO(new Date(2026, 11, 19, 0, 0))).toBe('2026-12-19');
  });
  it('primer día del mes local', () => {
    expect(inicioMesLocalISO(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-01');
  });
  it('detecta función inexistente para caer a la versión anterior', () => {
    expect(funcionNoDisponible({ code: 'PGRST202' })).toBe(true);
    expect(funcionNoDisponible({ code: '42501' })).toBe(false);
    expect(funcionNoDisponible(null)).toBe(false);
  });
});

describe('formatearFechaDia (91.4.3.12 · H-03)', () => {
  it('no corre la fecha un día hacia atrás', async () => {
    const { formatearFechaDia } = await import('./dia-comercial.util');
    expect(formatearFechaDia('2026-12-18')).toBe('18/12/2026');
    expect(formatearFechaDia('')).toBe('');
  });
});
