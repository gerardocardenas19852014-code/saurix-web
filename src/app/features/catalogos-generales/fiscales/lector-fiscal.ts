import { detectarFormato, recorrerXlsx } from '../geografia/lector-catalogo';

/** Estabilización 004 — lee la hoja oficial `c_RegimenFiscal` o `c_UsoCFDI` del catálogo CFDI del SAT guardada como CSV o XLSX.
 *  Las seis primeras columnas son iguales en las dos hojas; el uso agrega los regímenes del receptor. */
export type CatalogoFiscal = 'regimen_fiscal' | 'uso_cfdi';

export interface FilaFiscalOficial {
  clave: string;
  descripcion: string;
  fisica: boolean | null;
  moral: boolean | null;
  inicio: string | null;
  fin: string | null;
  regimenes?: string[];
}

const HOJA: Record<CatalogoFiscal, { encabezado: string; clave: RegExp }> = {
  regimen_fiscal: { encabezado: 'c_regimenfiscal', clave: /^[0-9]{3}$/ },
  uso_cfdi: { encabezado: 'c_usocfdi', clave: /^[A-Z]{1,2}[0-9]{2}$/ },
};

/** CSV con comillas y saltos dentro de comillas. */
export function filasCsv(texto: string): string[][] {
  const filas: string[][] = [];
  let fila: string[] = [];
  let celda = '';
  let comillas = false;
  const t = texto.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (comillas) {
      if (c === '"' && t[i + 1] === '"') { celda += '"'; i++; }
      else if (c === '"') comillas = false;
      else celda += c;
    } else if (c === '"') comillas = true;
    else if (c === ',') { fila.push(celda); celda = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      fila.push(celda); filas.push(fila); fila = []; celda = '';
    } else celda += c;
  }
  if (celda || fila.length) { fila.push(celda); filas.push(fila); }
  return filas;
}

/** ISO, dd/mm/aaaa o número de serie de Excel → aaaa-mm-dd. */
export function fechaSat(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  if (/^\d{5}(\.0+)?$/.test(t)) return new Date(Date.UTC(1899, 11, 30) + Number(t) * 86_400_000).toISOString().slice(0, 10);
  throw new Error(`Fecha no reconocida: «${t}».`);
}

const siNo = (v: string): boolean | null => (/^s[ií]$/i.test(v.trim()) ? true : /^no$/i.test(v.trim()) ? false : null);

export function interpretarFilas(filas: string[][], catalogo: CatalogoFiscal): FilaFiscalOficial[] {
  const def = HOJA[catalogo];
  const inicio = filas.findIndex((f) => (f[0] ?? '').trim().toLowerCase() === def.encabezado);
  if (inicio < 0) throw new Error(`El archivo no contiene la hoja ${catalogo === 'regimen_fiscal' ? 'c_RegimenFiscal' : 'c_UsoCFDI'} del catálogo del SAT.`);
  const res: FilaFiscalOficial[] = [];
  for (const f of filas.slice(inicio + 1)) {
    const clave = (f[0] ?? '').trim().replace(/\.0+$/, '').toUpperCase();
    if (!clave) continue; // segunda fila del encabezado («Física», «Moral») o renglones vacíos
    if (!def.clave.test(clave)) throw new Error(`Clave no reconocida: «${clave}».`);
    res.push({
      clave, descripcion: (f[1] ?? '').replace(/\s+/g, ' ').trim(), fisica: siNo(f[2] ?? ''), moral: siNo(f[3] ?? ''), inicio: fechaSat(f[4] ?? ''), fin: fechaSat(f[5] ?? ''),
      ...(catalogo === 'uso_cfdi' ? { regimenes: (f[6] ?? '').replace(/\.0+$/, '').split(',').map((x) => x.trim()).filter(Boolean) } : {}),
    });
  }
  return res;
}

export async function leerArchivoFiscal(archivo: File, catalogo: CatalogoFiscal): Promise<{ filas: FilaFiscalOficial[]; sha256: string }> {
  const formato = await detectarFormato(archivo);
  if (formato === 'xls') throw new Error('El SAT publica un .xls muy grande: ábrelo en Excel, ve a la hoja indicada y guárdala como CSV UTF-8 o como .xlsx con solo esa hoja.');
  if (archivo.size > 5 * 1024 * 1024) throw new Error('El archivo es demasiado grande: guarda solo la hoja indicada (CSV UTF-8 o .xlsx).');
  const filas: string[][] = [];
  if (formato === 'xlsx') await recorrerXlsx(archivo, (c) => { filas.push(c); });
  else if (formato === 'texto') filas.push(...filasCsv(new TextDecoder('utf-8', { fatal: true }).decode(await archivo.arrayBuffer())));
  else throw new Error('Formato no reconocido. Usa CSV UTF-8 o .xlsx.');
  const huella = new Uint8Array(await crypto.subtle.digest('SHA-256', await archivo.arrayBuffer()));
  return { filas: interpretarFilas(filas, catalogo), sha256: Array.from(huella, (b) => b.toString(16).padStart(2, '0')).join('') };
}
