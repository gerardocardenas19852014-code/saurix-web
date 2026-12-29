import { celdaExcel } from '../reportes/salidas-reporte';
import { formatearValor } from '../reportes/reporte.models';
import { operacionDe } from '../../core/utils/estado-version.util';
import { costoODato, redondearCosto } from './costo.util';
import { impuestoATexto, textoAImpuesto } from './impuesto.util';

describe('01.05 · costos con 6 decimales, impuestos y operaciones con clave', () => {
  it('039: el costo unitario muestra de 2 a 6 decimales; sin permiso, guion', () => {
    expect(costoODato(6.5)).toBe('$6.50'); expect(costoODato(0.035)).toBe('$0.035'); expect(costoODato(34.722222)).toBe('$34.722222'); expect(costoODato(null)).toBe('—');
    expect(redondearCosto(0.1 * 3)).toBe(0.3); expect(redondearCosto(5 / 144)).toBe(0.034722);
  });
  it('039: en reportes y Excel el costo unitario conserva sus decimales y el dinero sigue en 2', () => {
    const id = (x: string) => x;
    expect(formatearValor(0.034722, 'costo', id)).toBe('$0.034722'); expect(formatearValor(0.034722, 'dinero', id)).toBe('$0.03');
    expect(celdaExcel(0.034722, { campo: 'c', etiqueta: 'C', formato: 'costo' }, 'America/Mexico_City')).toEqual({ v: 0.034722, e: 'costo' });
  });
  it('038: sin definir nunca se convierte en una tasa; ida y vuelta exacta', () => {
    expect(textoAImpuesto('')).toEqual({ impuestoTratamiento: null, impuestoTasa: null }); expect(impuestoATexto({})).toBe('');
    for (const t of ['tasa:0.16', 'tasa:0.08', 'tasa:0', 'exento', 'no_objeto']) expect(impuestoATexto(textoAImpuesto(t))).toBe(t);
  });
  it('037: un movimiento o una recepción sin respuesta se reconoce por su clave', () => {
    expect(operacionDe('x/rpc/fn_movimiento_masivo_registrar', JSON.stringify({ p_operacion_id: 'k1' }))).toEqual({ funcion: 'fn_movimiento_masivo_registrar', clave: 'k1' });
    expect(operacionDe('x/rpc/fn_orden_compra_recibir', JSON.stringify({ p_operacion_id: 'k2' }))?.clave).toBe('k2');
    expect(operacionDe('x/rpc/fn_venta_registrar', JSON.stringify({ p_clave_operacion: 'k3' }))?.clave).toBe('k3');
  });
});
