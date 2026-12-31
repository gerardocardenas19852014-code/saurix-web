import { bytesDecimales } from '../empresas/capacidad-servicio.component';
import type { Nivel } from './uso.util';

/** Respuesta de `seguridad.fn_capacidad_servicio` (script 231). */
export interface Capacidad {
  proveedor: Record<string, string> | null;
  base: { usado: number; grupos: { grupo: string; datos: number; indices: number; contenido: number; bytes: number }[]; sin_clasificar: number; atribuido_empresas: number | null };
  archivos: { usado: number; cantidad: number; reservado: number };
  configurada: { capacidad_bytes: number | null; margen_bytes: number; operativa_bytes: number | null; ocupado_bytes: number; asignado_logico_bytes: number; empresas_con_cuota: number; cuotas_sin_empresa: number; cuotas_sin_empresa_bytes: number };
  usuarios_mes: number; fecha: string;
}
/** Respuesta de `seguridad.fn_uso_global` (script 233). Los importes sin medición llegan en null, nunca en cero. */
export interface UsoGlobal {
  fecha: string; ultima_medicion: string | null;
  empresas: { activas: number; inactivas: number; eliminadas: number }; usuarios_activos: number;
  documentos: { capacidad: number | null; utilizado: number; disponible: number | null; sin_capacidad: number; preventivo: number; advertencia: number; critico: number };
  reservado: number; archivos: number | null; archivos_n: number | null; base: number | null; medidas: number; sin_medir: number;
  crecimiento: { bytes: number; empresas: number } | null;
  por_empresa: { id: number; nombre: string; archivos: number; base: number }[];
  por_modulo: { modulo: string; archivos: number; base: number }[];
  historico: { mes: string; archivos: number | null; base: number | null; empresas: number }[];
  restos: { archivos: number; bytes: number; cuotas: number; recuperable_baja: number };
}
export type Situacion = 'activa' | 'inactiva' | 'eliminada';
export const SITUACIONES: Record<Situacion, string> = { activa: 'Activa', inactiva: 'Inactiva', eliminada: 'Eliminada (recuperable)' };
export interface FilaEmpresa {
  id: number; nombre: string; situacion: Situacion; cuota: number | null; documentos: number; porcentaje: number | null; estado: Nivel; archivos: number | null; base: number | null;
  usuarios: number; licencia: number | null; crecimiento: number | null; medicion: string | null; acceso: string | null;
}

export function limiteProveedor(c: Capacidad | null, clave: string): number | null { const n = Number(c?.proveedor?.[clave]); return Number.isFinite(n) && n > 0 ? n : null; }

const VIGENCIA_DIAS = 90;
/** 012 — los límites se copian de la documentación del proveedor; pasados 90 días hay que volver a comprobarlos. */
export function verificacion(iso: string | undefined, hoy: string): { fecha: string; vigente: boolean } | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  return { fecha: iso.split('-').reverse().join('/'), vigente: (Date.parse(hoy) - Date.parse(iso)) / 86_400_000 <= VIGENCIA_DIAS };
}

export interface Barra { id: number; nombre: string; partes: { valor: number; porcentaje: number; clase: string }[]; total: number; parte: number }
/** Mayores primero; lo que no cabe se agrupa en «Otras». `porcentaje` es el ancho respecto a la mayor; `parte`, respecto al total. */
export function barras(filas: { id: number; nombre: string; valores: number[] }[], clases: string[], tope = 8): Barra[] {
  const suma = (v: number[]) => v.reduce((a, b) => a + b, 0);
  const orden = filas.filter((f) => suma(f.valores) > 0).sort((a, b) => suma(b.valores) - suma(a.valores)); const total = suma(orden.map((f) => suma(f.valores)));
  const visibles = orden.length > tope ? [...orden.slice(0, tope - 1), { id: 0, nombre: `Otras ${orden.length - tope + 1} empresas`, valores: clases.map((_, i) => suma(orden.slice(tope - 1).map((f) => f.valores[i]))) }] : orden;
  const max = Math.max(1, ...visibles.map((f) => suma(f.valores)));
  return visibles.map((f) => ({ id: f.id, nombre: f.nombre, total: suma(f.valores), parte: total ? (100 * suma(f.valores)) / total : 0, partes: f.valores.map((valor, i) => ({ valor, porcentaje: (100 * valor) / max, clase: clases[i] })) }));
}

/** «1 GB» del proveedor no es «1 GiB»: se informa el equivalente para compararlo con las capacidades de las empresas. */
export function conEquivalente(b: number | null): string {
  if (b === null) return 'Pendiente de verificación';
  return `${bytesDecimales(b)} (${(b / 1048576).toLocaleString('es-MX', { maximumFractionDigits: b < 1e9 ? 1 : 0 })} MiB)`;
}
