import { NombreIcono } from '../../../shared/components/icono/iconos';
import { ResumenAlmacenamiento } from '../../../shared/components/indicador-almacenamiento/indicador-almacenamiento.component';

/** Respuestas del script 231. `archivos` y `base` son null mientras nadie haya pulsado «Actualizar consumo». */
export interface DetalleArchivos { modulo: string; tipo: string; /** 'base' = original guardado en la base de datos: no suma en Archivos. */ lugar: 'archivos' | 'base'; archivos: number; bytes: number; fecha: string | null }
export interface DetalleBase { modulo: string; concepto: string; registros: number; bytes: number }
export interface Medicion { dia: string; archivos: number | null; cantidad: number | null; documentos: number | null; base: number | null }
export interface UsoEmpresa {
  empresa: { id: number; nombre: string; activa: boolean };
  documentos: ResumenAlmacenamiento;
  documentos_habilitados: boolean;
  usuarios: { licencia: number | null; registrados: number; activos: number; inactivos: number; vencidos: number; con_actividad: number; nunca: number; ultima_actividad: string | null };
  archivos: { fecha: string; cantidad: number; bytes: number; detalle: DetalleArchivos[] } | null;
  base: { fecha: string; registros: number; bytes: number; detalle: DetalleBase[] } | null;
  historial: Medicion[];
}

export type Nivel = 'sin_capacidad' | 'normal' | 'preventivo' | 'advertencia' | 'critico';
export const NIVELES: Record<Nivel, { texto: string; icono: NombreIcono }> = {
  sin_capacidad: { texto: 'Sin capacidad configurada', icono: 'circle-help' }, normal: { texto: 'Normal', icono: 'circle-check' },
  preventivo: { texto: 'Preventivo', icono: 'circle-alert' }, advertencia: { texto: 'Advertencia', icono: 'triangle-alert' }, critico: { texto: 'Crítico', icono: 'octagon-alert' },
};
/** 004.03 — menos de 70 normal, 70 preventivo, 85 advertencia, 95 crítico. */
export function nivelDe(porcentaje: number | null | undefined): Nivel {
  if (porcentaje === null || porcentaje === undefined) return 'sin_capacidad';
  return porcentaje < 70 ? 'normal' : porcentaje < 85 ? 'preventivo' : porcentaje < 95 ? 'advertencia' : 'critico';
}

/** Color fijo por módulo: no cambia aunque un módulo desaparezca de la gráfica. */
const COLORES: Record<string, number> = { Tienda: 1, Inventario: 2, Clientes: 3, WikiDocs: 4, Proyectos: 5, Empresa: 6, Ventas: 7 };
export const colorModulo = (m: string): string => (COLORES[m] ? `var(--serie-${COLORES[m]})` : 'var(--serie-otros)');

export interface Rebanada { modulo: string; bytes: number; porcentaje: number; color: string; /** Longitud y desplazamiento sobre una circunferencia de 100. */ largo: number; inicio: number }
export function rebanadas(filas: { modulo: string; bytes: number }[]): Rebanada[] {
  const suma = new Map<string, number>();
  for (const f of filas) suma.set(f.modulo, (suma.get(f.modulo) ?? 0) + f.bytes);
  const total = [...suma.values()].reduce((a, b) => a + b, 0); let inicio = 0;
  if (!total) return [];
  return [...suma].filter(([, b]) => b > 0).sort((a, b) => b[1] - a[1]).map(([modulo, bytes]) => {
    const largo = (100 * bytes) / total; const r = { modulo, bytes, porcentaje: largo, color: colorModulo(modulo), largo, inicio }; inicio += largo; return r;
  });
}

const DIA = 86_400_000;
const dias = (iso: string): number => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DIA;
/** Lunes de la semana, o primer día del mes. */
export function inicioPeriodo(dia: string, periodo: 'semana' | 'mes'): string {
  if (periodo === 'mes') return `${dia.slice(0, 7)}-01`;
  const n = dias(dia); return new Date((n - ((n + 3) % 7)) * DIA).toISOString().slice(0, 10);
}

export type Medida = 'archivos' | 'base' | 'documentos';
export interface PuntoHistorial { periodo: string; dia: string; valor: number; cambio: number | null }
/** Última medición de cada semana o mes, de la más antigua a la más reciente. Los periodos sin medición no se inventan. */
export function porPeriodo(historial: readonly Medicion[], medida: Medida, periodo: 'semana' | 'mes'): PuntoHistorial[] {
  const ultimos = new Map<string, Medicion>();
  for (const m of [...historial].sort((a, b) => a.dia.localeCompare(b.dia))) if (m[medida] !== null) ultimos.set(inicioPeriodo(m.dia, periodo), m);
  let previo: number | null = null;
  return [...ultimos].map(([p, m]) => { const valor = m[medida]!; const punto = { periodo: p, dia: m.dia, valor, cambio: previo === null ? null : valor - previo }; previo = valor; return punto; });
}

export interface Tendencia { /** Bytes por cada 30 días. */ mensual: number; dias: number; mediciones: number }
/** Hace falta al menos 28 días entre la primera y la última medición; con menos, null («Historial insuficiente»). */
export function tendencia(historial: readonly Medicion[], medida: Medida): Tendencia | null {
  const h = historial.filter((m) => m[medida] !== null).sort((a, b) => a.dia.localeCompare(b.dia));
  if (h.length < 2) return null;
  const lapso = dias(h[h.length - 1].dia) - dias(h[0].dia);
  return lapso < 28 ? null : { mensual: Math.round(((h[h.length - 1][medida]! - h[0][medida]!) / lapso) * 30), dias: lapso, mediciones: h.length };
}
/** Meses para llenar la capacidad de documentos al ritmo observado; null si no crece, no hay capacidad o falta historial. */
export function mesesParaLlenar(disponible: number | null, t: Tendencia | null): number | null {
  return disponible === null || !t || t.mensual <= 0 ? null : disponible / t.mensual;
}

/** «—» si no hay dato; con signo si es un cambio. */
export function megas(b: number | null | undefined): number | null { return b === null || b === undefined ? null : Math.round((b / 1048576) * 100) / 100; }
