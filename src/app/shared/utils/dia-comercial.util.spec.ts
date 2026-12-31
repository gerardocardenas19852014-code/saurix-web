import {
  establecerZonaComercial,
  fechaLocalISO,
  formatearFechaDia,
  formatearFechaHoraComercial,
  funcionNoDisponible,
  inicioDiaComercialUTC, inicioMesLocalISO,
  zonaComercial,
} from './dia-comercial.util';

/** 91.4.3.13 (D-ZONA · H-03): el día comercial depende de la zona de la empresa, no del dispositivo. */
describe('Día comercial por zona de la empresa', () => {
  // 05:31 UTC del 19/12 = 23:31 del 18/12 en Ciudad de México = 21:31 del 18/12 en Tijuana (VTA-0003).
  const vta0003 = new Date('2026-12-19T05:31:25Z');
  afterEach(() => establecerZonaComercial(null));

  it('sin dato del servidor usa la zona predeterminada (Ciudad de México)', () => {
    establecerZonaComercial(null);
    expect(zonaComercial()).toBe('America/Mexico_City');
    expect(fechaLocalISO(vta0003)).toBe('2026-12-18');
  });

  it('el mismo instante da el mismo día comercial sin importar el dispositivo', () => {
    establecerZonaComercial('America/Monterrey');
    expect(fechaLocalISO(vta0003)).toBe('2026-12-18');
    expect(formatearFechaHoraComercial('2026-12-19T05:31:25Z')).toContain('18/12');
  });

  it('respeta la zona propia de la empresa y la medianoche', () => {
    establecerZonaComercial('America/Tijuana');
    expect(fechaLocalISO(new Date('2026-12-19T07:59:59Z'))).toBe('2026-12-18');
    expect(fechaLocalISO(new Date('2026-12-19T08:00:00Z'))).toBe('2026-12-19');
  });

  it('ignora zonas inválidas', () => {
    establecerZonaComercial('GMT-6 fijo');
    expect(zonaComercial()).toBe('America/Mexico_City');
  });

  it('primer día del mes comercial', () => {
    establecerZonaComercial('America/Mexico_City');
    expect(inicioMesLocalISO(new Date('2027-01-01T05:00:00Z'))).toBe('2026-12-01');
    expect(inicioMesLocalISO(new Date('2027-01-01T06:00:00Z'))).toBe('2027-01-01');
  });

  it('inicio del día comercial en UTC, con y sin horario de verano', () => {
    establecerZonaComercial('America/Mexico_City');
    expect(inicioDiaComercialUTC('2026-12-30')).toBe('2026-12-30T06:00:00.000Z');
    expect(inicioDiaComercialUTC('2026-12-31', 1)).toBe('2027-01-01T06:00:00.000Z');
    expect(inicioDiaComercialUTC('2026-07-01', 0, 'America/Tijuana')).toBe('2026-07-01T07:00:00.000Z');
    expect(inicioDiaComercialUTC('2026-03-08', 1, 'America/Tijuana')).toBe('2026-03-09T07:00:00.000Z');
    expect(inicioDiaComercialUTC('2026-11-01', 0, 'America/Tijuana')).toBe('2026-11-01T07:00:00.000Z');
  });

  it('detecta función inexistente para caer a la versión anterior', () => {
    expect(funcionNoDisponible({ code: 'PGRST202' })).toBe(true);
    expect(funcionNoDisponible({ code: '42501' })).toBe(false);
    expect(funcionNoDisponible(null)).toBe(false);
  });

  it('una fecha sin hora no se corre un día', () => {
    expect(formatearFechaDia('2026-12-18')).toBe('18/12/2026');
    expect(formatearFechaDia('')).toBe('');
  });
});
