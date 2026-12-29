import { signal } from '@angular/core';

/**
 * 058 — cuándo se guardó desde esta pestaña la última operación que pudo cambiar un reporte. Lo anota el fetch del cliente de
 * Supabase; no consulta nada ni usa temporizadores. Los cambios hechos por otras personas se ven al presionar Buscar.
 */
export type AreaReporte = 'ventas' | 'inventario';
export const ultimoCambio = signal<Readonly<Record<AreaReporte, number>>>({ ventas: 0, inventario: 0 });

const ESCRIBE = /(registrar|cancelar|guardar|recibir|eliminar|confirmar|enviar|importar|abrir|cerrar|caja_movimiento|asignar|configurar|cargar_a_venta|inactivar|reactivar|actualizar|alta)/;

/** Áreas que toca una petición, o ninguna si solo consulta. Una venta también mueve inventario. */
export function areasDe(url: string, metodo: string, esquema: string | null, cuerpo?: unknown): AreaReporte[] {
  const ruta = /\/rest\/v1\/(rpc\/)?([A-Za-z0-9_]+)/.exec(url);
  if (!ruta || /^(GET|HEAD|OPTIONS)$/i.test(metodo)) return [];
  if (ruta[1] && (!ESCRIBE.test(ruta[2]) || (typeof cuerpo === 'string' && /"p_solo_calcular"\s*:\s*true/.test(cuerpo)))) return [];
  return esquema === 'ventas' ? ['ventas', 'inventario'] : esquema === 'inventario' ? ['inventario'] : esquema === 'clientes' ? ['ventas'] : [];
}
export function anotarCambio(areas: AreaReporte[], ahora = Date.now()): void {
  if (areas.length) ultimoCambio.update((u) => ({ ...u, ...Object.fromEntries(areas.map((a) => [a, ahora])) }));
}
