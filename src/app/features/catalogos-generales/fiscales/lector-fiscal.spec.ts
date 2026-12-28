import { describe, expect, it } from 'vitest';
import { fechaSat, filasCsv, interpretarFilas } from './lector-fiscal';
import { regimenesAplicables, usoIncompatible, usosCompatibles } from '../../../shared/fiscal/catalogo-fiscal.models';

const REG = 'c_RegimenFiscal,Descripción,Física,Moral,Fecha de inicio de vigencia,Fecha de fin de vigencia\r\n601,General de Ley Personas Morales,No,Sí,2022-01-01,\r\n622,"Actividades Agrícolas, Ganaderas, Silvícolas y Pesqueras",No,Sí,01/01/2022,\r\n626,Régimen Simplificado de Confianza,Sí,Sí,44562,\r\n';

describe('lector de catálogos fiscales del SAT', () => {
  it('lee la hoja c_RegimenFiscal con comas entre comillas y los tres formatos de fecha', () => {
    const f = interpretarFilas(filasCsv('\uFEFF' + REG), 'regimen_fiscal');
    expect(f.map((x) => [x.clave, x.fisica, x.moral, x.inicio])).toEqual([['601', false, true, '2022-01-01'], ['622', false, true, '2022-01-01'], ['626', true, true, '2022-01-01']]);
    expect(f[1].descripcion).toBe('Actividades Agrícolas, Ganaderas, Silvícolas y Pesqueras');
  });
  it('lee c_UsoCFDI con encabezado de dos filas y régimen único como número', () => {
    const f = interpretarFilas([['Catálogo de uso'], ['c_UsoCFDI', 'Descripción', 'Aplica', '', 'Inicio', 'Fin', 'Régimen'], ['', '', 'Física', 'Moral'], ['G03', 'Gastos  en general.', 'Sí', 'Sí', '44562', '', '601, 603,626'], ['CN01', 'Nómina', 'Sí', 'No', '44562', '', '605.0']], 'uso_cfdi');
    expect(f.map((x) => x.regimenes)).toEqual([['601', '603', '626'], ['605']]);
    expect(f[0].descripcion).toBe('Gastos en general.');
  });
  it('rechaza otra hoja, claves extrañas y fechas ilegibles', () => {
    expect(() => interpretarFilas(filasCsv(REG), 'uso_cfdi')).toThrow(/c_UsoCFDI/);
    expect(() => interpretarFilas([['c_RegimenFiscal'], ['60X', 'x', 'Sí', 'No', '2022-01-01', '']], 'regimen_fiscal')).toThrow(/no reconocida/);
    expect(() => fechaSat('ayer')).toThrow();
  });
});

describe('selectores fiscales', () => {
  const hoy = '2026-12-28';
  const regs = [{ clave: '601', nombre: 'General', activo: true, aplica_fisica: false, aplica_moral: true }, { clave: '605', nombre: 'Sueldos', activo: true, aplica_fisica: true, aplica_moral: false }, { clave: '699', nombre: 'Viejo', activo: true, aplica_fisica: true, aplica_moral: true, vigencia_fin: '2025-12-31' }];
  const usos = [{ clave: 'G03', descripcion: 'Gastos', aplica_fisica: true, aplica_moral: true, regimenes_receptor: ['601'] }, { clave: 'CN01', descripcion: 'Nómina', aplica_fisica: true, aplica_moral: false, regimenes_receptor: ['605'] }];
  it('régimen: solo vigentes y aplicables a la persona; el guardado se conserva', () => {
    expect(regimenesAplicables(regs, 'fisica', null, hoy).map((r) => r.clave)).toEqual(['605']);
    expect(regimenesAplicables(regs, 'fisica', '601', hoy).map((r) => r.clave)).toEqual(['601', '605']);
  });
  it('uso: compatible con persona y régimen; el incompatible guardado se conserva y se avisa', () => {
    expect(usosCompatibles(usos, 'fisica', '605', null, hoy).map((u) => u.clave)).toEqual(['CN01']);
    expect(usosCompatibles(usos, 'fisica', '605', 'G03', hoy).map((u) => u.clave)).toEqual(['G03', 'CN01']);
    expect(usoIncompatible(usos, 'fisica', '605', 'G03', hoy)).toBe(true);
    expect(usoIncompatible(usos, 'moral', '601', 'G03', hoy)).toBe(false);
  });
});
