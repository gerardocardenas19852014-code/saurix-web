/** Periodos rápidos de SAURIX-REP-001. Trabaja con días «AAAA-MM-DD» de la zona de la empresa, sin horas ni husos. */
export type ClavePeriodo = 'hoy' | 'ayer' | 'semana' | 'semana_anterior' | 'mes' | 'mes_anterior' | 'ultimos7' | 'ultimos30' | 'anio' | 'personalizado';

export const PERIODOS: { clave: ClavePeriodo; etiqueta: string }[] = [
  { clave: 'hoy', etiqueta: 'Hoy' }, { clave: 'ayer', etiqueta: 'Ayer' }, { clave: 'semana', etiqueta: 'Esta semana' }, { clave: 'semana_anterior', etiqueta: 'Semana anterior' },
  { clave: 'mes', etiqueta: 'Este mes' }, { clave: 'mes_anterior', etiqueta: 'Mes anterior' }, { clave: 'ultimos7', etiqueta: 'Últimos 7 días' }, { clave: 'ultimos30', etiqueta: 'Últimos 30 días' },
  { clave: 'anio', etiqueta: 'Este año' }, { clave: 'personalizado', etiqueta: 'Personalizado' },
];

const aUtc = (d: string) => { const [a, m, x] = d.split('-').map(Number); return new Date(Date.UTC(a, m - 1, x)); };
const aDia = (d: Date) => d.toISOString().slice(0, 10);
const mover = (d: string, dias: number) => { const x = aUtc(d); x.setUTCDate(x.getUTCDate() + dias); return aDia(x); };

/** Rango [desde, hasta] inclusive. La semana empieza en lunes. */
export function rangoPeriodo(clave: ClavePeriodo, hoy: string): { desde: string; hasta: string } | null {
  const lunes = mover(hoy, -((aUtc(hoy).getUTCDay() + 6) % 7));
  const mes = hoy.slice(0, 8) + '01';
  switch (clave) {
    case 'hoy': return { desde: hoy, hasta: hoy };
    case 'ayer': return { desde: mover(hoy, -1), hasta: mover(hoy, -1) };
    case 'semana': return { desde: lunes, hasta: hoy };
    case 'semana_anterior': return { desde: mover(lunes, -7), hasta: mover(lunes, -1) };
    case 'mes': return { desde: mes, hasta: hoy };
    case 'mes_anterior': { const fin = mover(mes, -1); return { desde: fin.slice(0, 8) + '01', hasta: fin }; }
    case 'ultimos7': return { desde: mover(hoy, -6), hasta: hoy };
    case 'ultimos30': return { desde: mover(hoy, -29), hasta: hoy };
    case 'anio': return { desde: hoy.slice(0, 5) + '01-01', hasta: hoy };
    default: return null;
  }
}
