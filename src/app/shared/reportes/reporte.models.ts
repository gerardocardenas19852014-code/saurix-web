/**
 * SAURIX-REP-001 — estándar de reportes. Un reporte se DEFINE (este archivo + su definición) y lo dibuja ReporteComponent:
 * no consulta al abrir, busca solo con Buscar o Enter, filtros en edición vs. aplicados, y página, orden, gráfica, Excel,
 * PDF e impresión usan siempre la última búsqueda. Permisos, licencia y aislamiento se validan en el servidor (186/187).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type FormatoReporte = 'texto' | 'dinero' | 'costo' | 'numero' | 'entero' | 'porcentaje' | 'fecha' | 'dia' | 'si_no';

export interface ColumnaReporte {
  campo: string;
  etiqueta: string;
  formato?: FormatoReporte;
  /** Siempre visible. */
  fija?: boolean;
  /** Oculta de inicio (se agrega desde Columnas). */
  oculta?: boolean;
  /** Solo se muestra si el servidor confirma el permiso de costos. */
  costo?: boolean;
  /** El servidor no ordena por ella. */
  sinOrden?: boolean;
  ancho?: number;
  /** Se dibuja como etiqueta con esta clase (por ejemplo, el estado de la venta). */
  clase?: (f: FilaReporte) => string;
}

export interface FiltroReporte {
  clave: string;
  etiqueta: string;
  tipo: 'texto' | 'opciones' | 'casilla' | 'numero' | 'corte';
  opciones?: { valor: string; etiqueta: string }[];
  /** Catálogo que se consulta la primera vez que se abre «Más filtros». */
  catalogo?: 'categorias' | 'bodegas' | 'usuarios' | 'motivos';
  ayuda?: string;
  inicial?: string | number | boolean;
  /** Vistas donde aplica; sin este dato, todas. */
  vistas?: string[];
  /** true = siempre visible; las demás van en «Más filtros». */
  principal?: boolean;
}

export interface IndicadorReporte { clave: string; etiqueta: string; formato: FormatoReporte; costo?: boolean; ayuda?: string }

export interface VistaReporte {
  clave: string;
  titulo: string;
  orden: string;
  desc: boolean;
  columnas: ColumnaReporte[];
  /** Vistas sin periodo (existencias, saldos a una fecha). */
  sinPeriodo?: boolean;
  indicadores: IndicadorReporte[];
  grafica: { titulo: string; formato: FormatoReporte } | ((costos: boolean) => { titulo: string; formato: FormatoReporte });
  nota?: string;
  /** 026: abre el desglose del renglón en otra vista del mismo reporte; al volver, todo queda como estaba. */
  desglose?: { vista: string; titulo: string; /** Filtro del servidor → valor del renglón. */ filtros: (f: FilaReporte) => Record<string, string>; etiqueta: (f: FilaReporte) => string };
  /** 026: el renglón corresponde a una venta (venta_id) y puede abrir su ficha: de solo consulta o, con 'acciones', con cancelar, devolver e imprimir. */
  verVenta?: boolean | 'acciones';
}

export interface DefinicionReporte {
  id: string;
  esquema: 'ventas' | 'inventario';
  rpc: string;
  titulo: string;
  descripcion: string;
  vistas: VistaReporte[];
  filtros: FiltroReporte[];
  /** Avisos que dependen de lo que respondió el servidor. */
  avisos?: (r: RespuestaReporte, vista: string) => string[];
  /** 059: ofrece también CSV. */
  csv?: boolean;
  /** 059: consulta anterior, solo mientras el servidor no tenga la función nueva. */
  respaldo?: (sb: SupabaseClient, c: ConsultaReporte) => Promise<RespuestaReporte>;
}
export interface ConsultaReporte { vista: string; filtros: Record<string, string | number | boolean>; orden: string; desc: boolean; desde: number; cantidad: number }

export type FilaReporte = Record<string, unknown> & { id: number };

export interface RespuestaReporte {
  total: number;
  filas: Record<string, unknown>[];
  totales: Record<string, number | null>;
  indicadores?: Record<string, number | null>;
  grafica?: { etiqueta: string; valor: number }[];
  permisos?: { costos?: boolean; caja?: boolean; ventas?: boolean };
  bodegas?: { id: number; nombre: string }[];
  /** 030: venta neta que no entra en la utilidad, separada por causa (script 195). */
  /** 038 (script 205): la empresa separa el impuesto de la utilidad. */
  costos?: { indeterminado: number; faltante: number; sin_captura: number; no_aplica: number; renglones_faltantes: number };
  /** Unidades de medida distintas en la búsqueda (script 196). */
  unidades_distintas?: number;
  /** Respondió la consulta anterior: faltan indicadores y filtros. */
  respaldo?: boolean;
}

const DINERO = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const COSTO = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 6 });
const NUMERO = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 2 });
const ENTERO = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 });

/** Valor numérico real o null (nunca convierte «sin dato» en cero). */
export function numeroODato(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function formatearValor(v: unknown, f: FormatoReporte | undefined, fechaHora: (x: string) => string): string {
  if (v === null || v === undefined || v === '') return '—';
  if (f === 'si_no') return v ? 'Sí' : 'No';
  if (f === 'dia') return String(v).slice(0, 10).split('-').reverse().join('/');
  if (f === 'fecha') return fechaHora(String(v));
  if (!f || f === 'texto') return String(v);
  const n = numeroODato(v);
  if (n === null) return String(v);
  if (f === 'costo') return COSTO.format(n);
  const cero = Math.abs(n) < 0.005 ? 0 : n; // evita «-$0.00»
  return f === 'dinero' ? DINERO.format(cero) : f === 'porcentaje' ? `${NUMERO.format(cero)} %` : f === 'entero' ? ENTERO.format(cero) : NUMERO.format(cero);
}

export const MENSAJES_REPORTE: [RegExp, string][] = [
  [/SIN_PERMISO/, 'No tienes permiso para ver costos y utilidad. Pídelo al administrador de tu empresa.'],
  [/SIN_LICENCIA_VENTAS/, 'La rotación necesita el módulo Ventas, que tu empresa no tiene habilitado.'],
  [/SIN_LICENCIA/, 'Este módulo no está habilitado para tu empresa.'],
  [/FILTRO_NO_DISPONIBLE/, 'Ese filtro todavía no está disponible en el servidor. Quítalo y vuelve a buscar.'],
  [/SESION_INVALIDA|JWT/, 'Tu sesión terminó. Vuelve a iniciar sesión.'],
  [/PERIODO_EXCEDIDO/, 'Consulta como máximo un año a la vez.'],
  [/PERIODO_INVALIDO/, 'Revisa las fechas del periodo.'],
  [/PARAMETRO_INVALIDO|VISTA_INVALIDA|ORDEN_INVALIDO|22P02/, 'Revisa los filtros y vuelve a intentar.'],
];

export function mensajeReporte(e: unknown): string {
  const x = e as { message?: string; code?: string } | null;
  if (x?.code === '57014') return 'El periodo tiene demasiada información para una sola consulta. Elige menos días o agrega un filtro.';
  if (x?.code === 'PGRST202' || x?.code === '42883') return 'Este reporte todavía no está disponible en el servidor.';
  const t = `${x?.code ?? ''} ${x?.message ?? ''}`;
  return MENSAJES_REPORTE.find(([r]) => r.test(t))?.[1] ?? 'No se pudo consultar el reporte. Intenta de nuevo.';
}
