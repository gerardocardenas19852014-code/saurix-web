/**
 * 038 — tratamiento del IVA de un producto, en un solo valor de lista. Son las opciones generales del impuesto en México; ninguna
 * se elige por omisión: «Sin definir» es un dato válido y el reporte de utilidad lo dice.
 */
export interface ImpuestoProducto { impuestoTratamiento?: 'tasa' | 'exento' | 'no_objeto' | null; impuestoTasa?: number | null }
export const OPCIONES_IMPUESTO = [
  { valor: '', etiqueta: 'Sin definir' }, { valor: 'tasa:0.16', etiqueta: 'IVA 16 %' }, { valor: 'tasa:0.08', etiqueta: 'IVA 8 % (región fronteriza)' }, { valor: 'tasa:0', etiqueta: 'Tasa 0 %' },
  { valor: 'exento', etiqueta: 'Exento' }, { valor: 'no_objeto', etiqueta: 'No objeto de impuesto' },
];
export function impuestoATexto(p: ImpuestoProducto): string { return !p.impuestoTratamiento ? '' : p.impuestoTratamiento === 'tasa' ? `tasa:${Number(p.impuestoTasa ?? 0)}` : p.impuestoTratamiento; }
export function textoAImpuesto(t: string): Required<ImpuestoProducto> {
  if (!t) return { impuestoTratamiento: null, impuestoTasa: null };
  const [k, v] = t.split(':');
  return { impuestoTratamiento: k as 'tasa' | 'exento' | 'no_objeto', impuestoTasa: k === 'tasa' ? Number(v) : null };
}
