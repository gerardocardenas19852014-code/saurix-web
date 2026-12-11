import { FuenteCatalogo } from '../../../shared/geografia/geografia.models';
import { Sha256Incremental } from './sha256-incremental';

/**
 * Mandato 91.4.2 (Bloque M) — lectura por TROZOS de archivos oficiales: el archivo nacional nunca
 * se carga completo en memoria. Primera pasada: SHA-256, codificación, conteo, validación de
 * formato y vista previa. Segunda pasada (ya confirmada): envío por lotes al servidor.
 */
export interface DefinicionFuente {
  fuente: FuenteCatalogo;
  nombre: string;
  organismo: string;
  url: string;
  codificacion: 'latin1' | 'utf8';
  separador: '|' | ',';
  /** Líneas antes del encabezado (SEPOMEX trae una leyenda en la 1.ª línea). */
  lineasPrevias: number;
  columnas: string[];
  /** Solo estas columnas viajan al servidor. */
  columnasEnvio: string[];
  validar: (f: Record<string, string>) => string | null;
  /** 91.4.3 (D-77): descarga oficial directa, formato esperado e instrucciones paso a paso. */
  descarga: string;
  formato: string;
  instrucciones: string[];
  /** Condiciones de reutilización verificadas. 'bloqueada' = el servidor rechaza la importación. */
  autorizacion: 'libre' | 'bloqueada';
  licencia: string;
  atribucion?: string;
  /** 91.4.3.1 (G): tabla HTML con extensión .xls (exportación web): encabezado visible → columna. */
  mapeoHtml?: Record<string, string>;
  /** Avisos fijos cuando el archivo llega como tabla HTML (p. ej. claves oficiales ausentes). */
  avisoHtml?: string;
}

/** 91.4.3.1 (puntos 48 y 53): formato REAL del archivo, sin confiar en la extensión. */
export type FormatoArchivo = 'texto' | 'html-tabla' | 'xlsx' | 'xls' | 'desconocido';

/** Detecta el formato por los primeros bytes (firma), no por la extensión. El contenido se trata como datos. */
export async function detectarFormato(archivo: Blob): Promise<FormatoArchivo> {
  const b = new Uint8Array(await archivo.slice(0, 4096).arrayBuffer());
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return 'xlsx'; // ZIP (Office Open XML)
  if (b.length >= 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return 'xls'; // OLE2 (Excel 97-2003)
  const inicio = new TextDecoder('iso-8859-1').decode(b).replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (/^<(!doctype html|html|table|meta|head|body|\?xml)/.test(inicio) || /<table[\s>]/.test(inicio.slice(0, 2048))) return 'html-tabla';
  if (b.some((x) => x === 0)) return 'desconocido'; // binario no reconocido
  return 'texto';
}

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Texto plano de una celda HTML: sin etiquetas, entidades básicas decodificadas, espacios colapsados. */
export function textoCelda(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }
      return ENTIDADES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** Extrae las filas COMPLETAS (<tr>…</tr>) de un fragmento y devuelve el texto sobrante para el siguiente trozo. */
export function extraerFilasHtml(texto: string): { filas: string[][]; resto: string } {
  const filas: string[][] = [];
  const re = /<tr[\s>][\s\S]*?<\/tr\s*>/gi;
  let ultimo = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto))) {
    const celdas: string[] = [];
    const rc = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]\s*>/gi;
    let c: RegExpExecArray | null;
    while ((c = rc.exec(m[0]))) celdas.push(textoCelda(c[1]));
    filas.push(celdas);
    ultimo = re.lastIndex;
  }
  const resto = texto.slice(ultimo);
  // Si el sobrante no contiene una fila abierta, se descarta (evita crecer sin límite con texto sin tablas).
  const abierta = resto.search(/<tr[\s>]/i);
  return { filas, resto: abierta >= 0 ? resto.slice(abierta) : resto.slice(-16) };
}

const LICENCIA_INEGI = 'Términos de libre uso de la información del INEGI: uso comercial permitido citando la fuente.';
const ATRIBUCION_INEGI = 'Fuente: INEGI, Catálogo Único de Claves Geoestadísticas.';

export const FUENTES: DefinicionFuente[] = [
  {
    fuente: 'INEGI_AGEE',
    nombre: 'Entidades federativas (INEGI · Catálogo Único de Claves Geoestadísticas)',
    organismo: 'INEGI',
    url: 'https://www.inegi.org.mx/app/ageeml/',
    codificacion: 'utf8',
    separador: ',',
    lineasPrevias: 0,
    columnas: ['CVE_ENT', 'NOM_ENT', 'NOM_ABR'],
    columnasEnvio: ['CVE_ENT', 'NOM_ENT', 'NOM_ABR'],
    validar: (f) => (/^[0-9]{2}$/.test(f['CVE_ENT'] ?? '') && f['NOM_ENT'] ? null : 'CVE_ENT (2 dígitos) y NOM_ENT obligatorios'),
    descarga: 'https://www.inegi.org.mx/contenidos/app/ageeml/catun_entidad.zip',
    formato: 'CSV UTF-8 con encabezados (CVE_ENT, NOM_ENT, NOM_ABR…) · 32 filas',
    instrucciones: [
      'Descarga catun_entidad.zip desde el enlace oficial.',
      'Descomprime el ZIP y elige el archivo AGEEML_…_utf.csv (versión UTF-8).',
      'Captura la fecha de la versión (aparece en el nombre del archivo o en el sitio del INEGI).',
    ],
    autorizacion: 'libre',
    licencia: LICENCIA_INEGI,
    atribucion: ATRIBUCION_INEGI,
  },
  {
    fuente: 'INEGI_AGEM',
    nombre: 'Municipios y alcaldías (INEGI · Catálogo Único de Claves Geoestadísticas)',
    organismo: 'INEGI',
    url: 'https://www.inegi.org.mx/app/ageeml/',
    codificacion: 'utf8',
    separador: ',',
    lineasPrevias: 0,
    columnas: ['CVE_ENT', 'CVE_MUN', 'NOM_MUN'],
    columnasEnvio: ['CVE_ENT', 'CVE_MUN', 'NOM_MUN'],
    validar: (f) =>
      /^[0-9]{2}$/.test(f['CVE_ENT'] ?? '') && /^[0-9]{3}$/.test(f['CVE_MUN'] ?? '') && f['NOM_MUN'] ? null : 'CVE_ENT, CVE_MUN y NOM_MUN obligatorios',
    descarga: 'https://www.inegi.org.mx/contenidos/app/ageeml/catun_municipio.zip',
    formato: 'CSV UTF-8 con encabezados (CVE_ENT, CVE_MUN, NOM_MUN…) · ~2 478 filas',
    instrucciones: [
      'Importa primero las entidades federativas (los municipios dependen de ellas).',
      'Descarga catun_municipio.zip desde el enlace oficial.',
      'Descomprime el ZIP y elige el archivo AGEEML_…_utf8.csv (versión UTF-8).',
    ],
    autorizacion: 'libre',
    licencia: LICENCIA_INEGI,
    atribucion: ATRIBUCION_INEGI,
  },
  {
    fuente: 'INEGI_LOC',
    nombre: 'Localidades (INEGI · Catálogo Único de Claves Geoestadísticas)',
    organismo: 'INEGI',
    url: 'https://www.inegi.org.mx/app/ageeml/',
    codificacion: 'latin1',
    separador: ',',
    lineasPrevias: 0,
    columnas: ['CVE_ENT', 'CVE_MUN', 'CVE_LOC', 'NOM_LOC', 'AMBITO'],
    columnasEnvio: ['CVE_ENT', 'CVE_MUN', 'CVE_LOC', 'NOM_LOC', 'AMBITO'],
    validar: (f) =>
      /^[0-9]{2}$/.test(f['CVE_ENT'] ?? '') && /^[0-9]{3}$/.test(f['CVE_MUN'] ?? '') && /^[0-9]{4}$/.test(f['CVE_LOC'] ?? '') &&
      (f['NOM_LOC'] ?? '').trim() && ['U', 'R', ''].includes(f['AMBITO'] ?? '')
        ? null
        : 'CVE_ENT, CVE_MUN, CVE_LOC, NOM_LOC o AMBITO con formato no válido',
    descarga: 'https://www.inegi.org.mx/contenidos/app/ageeml/catun_localidad.zip',
    formato: 'CSV ISO-8859-1 (Latin-1) con encabezados (CVEGEO, CVE_ENT, CVE_MUN, CVE_LOC, NOM_LOC, AMBITO…) · ~296 814 filas, ~56 MB',
    instrucciones: [
      'Importa antes entidades y municipios (cada localidad debe tener su municipio vigente).',
      'Descarga catun_localidad.zip (≈ 91 MB) desde el enlace oficial.',
      'Descomprime el ZIP y elige el archivo AGEEML_…csv (NO el .txt, .xlsx, .dbf ni .kml).',
      'Deja el alcance en «Nacional». El archivo se procesa por trozos en tu equipo y se envía en lotes de 2 000 filas.',
      'La aplicación se hace por bloques de 2 000 localidades; puedes pausar y reanudar sin duplicar registros.',
    ],
    autorizacion: 'libre',
    licencia: LICENCIA_INEGI,
    atribucion: ATRIBUCION_INEGI,
  },
  {
    fuente: 'SEPOMEX_CP',
    nombre: 'Códigos postales y asentamientos (Correos de México · formato TXT)',
    organismo: 'Correos de México (SEPOMEX)',
    url: 'https://www.correosdemexico.gob.mx/SSLServicios/ConsultaCP/CodigoPostal_Exportar.aspx',
    codificacion: 'latin1',
    separador: '|',
    lineasPrevias: 1,
    columnas: ['d_codigo', 'd_asenta', 'd_tipo_asenta', 'D_mnpio', 'd_estado', 'd_ciudad', 'c_estado', 'c_tipo_asenta', 'c_mnpio', 'id_asenta_cpcons', 'd_zona', 'c_cve_ciudad'],
    columnasEnvio: ['d_codigo', 'd_asenta', 'd_tipo_asenta', 'D_mnpio', 'd_estado', 'd_ciudad', 'c_estado', 'c_tipo_asenta', 'c_mnpio', 'id_asenta_cpcons', 'd_zona', 'c_cve_ciudad'],
    validar: (f) =>
      /^[0-9]{5}$/.test(f['d_codigo'] ?? '') && /^[0-9]{2}$/.test(f['c_estado'] ?? '') && /^[0-9]{3}$/.test(f['c_mnpio'] ?? '') &&
      /^[0-9]{1,6}$/.test(f['id_asenta_cpcons'] ?? '') && (f['d_asenta'] ?? '').trim()
        ? null
        : 'd_codigo, c_estado, c_mnpio, id_asenta_cpcons o d_asenta con formato no válido',
    descarga: 'https://www.correosdemexico.gob.mx/SSLServicios/ConsultaCP/CodigoPostal_Exportar.aspx',
    formato: 'TXT delimitado por «|», ISO-8859-1, con una línea de leyenda previa',
    instrucciones: ['Fuente bloqueada: pendiente de autorización de reutilización de Correos de México (D-67).'],
    autorizacion: 'bloqueada',
    licencia: 'Correos de México indica que el catálogo no puede comercializarse total o parcialmente. Importación bloqueada en el servidor hasta contar con autorización.',
    // Estructura de la exportación web «CodigosPostales.xls» (tabla HTML): solo se usa como referencia de mapeo.
    mapeoHtml: {
      'Código Postal': 'd_codigo', Estado: 'd_estado', Municipio: 'D_mnpio', Ciudad: 'd_ciudad',
      'Tipo de Asentamiento': 'd_tipo_asenta', Asentamiento: 'd_asenta', 'Clave de Oficina': 'd_CP',
    },
    avisoHtml:
      'Archivo de consulta web (tabla HTML con extensión .xls): no incluye las claves oficiales c_estado, c_mnpio ni id_asenta_cpcons, ' +
      'así que no puede relacionarse de forma inequívoca con estados y municipios. Usa el TXT nacional con claves.',
  },
];

export interface AnalisisArchivo {
  sha256: string;
  filas: number;
  errores: { linea: number; motivo: string }[];
  totalErrores: number;
  vistaPrevia: Record<string, string>[];
  columnasFaltantes: string[];
  estados: string[];
  /** 91.4.3.1: formato real detectado y avisos de estructura. */
  formato: FormatoArchivo;
  avisos: string[];
}

/** Separa una línea CSV sencilla (comillas dobles) o pipe. */
function partir(linea: string, sep: '|' | ','): string[] {
  if (sep === '|') return linea.split('|');
  const r: string[] = [];
  let actual = '';
  let comillas = false;
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i];
    if (comillas) {
      if (c === '"' && linea[i + 1] === '"') { actual += '"'; i++; }
      else if (c === '"') comillas = false;
      else actual += c;
    } else if (c === '"') comillas = true;
    else if (c === ',') { r.push(actual); actual = ''; }
    else actual += c;
  }
  r.push(actual);
  return r;
}

/**
 * Recorre el archivo por trozos y entrega cada fila (objeto con las columnas de envío).
 * `alHash` recibe los bytes crudos (huella del archivo tal cual se descargó).
 */
async function recorrer(
  archivo: File,
  def: DefinicionFuente,
  alFila: (fila: Record<string, string>, linea: number) => void | Promise<void>,
  alHash?: (bytes: Uint8Array) => void,
  cancelado?: () => boolean,
  formato: FormatoArchivo = 'texto',
): Promise<{ encabezado: string[] }> {
  if (formato === 'html-tabla') return recorrerHtml(archivo, def, alFila, alHash, cancelado);
  const lector = archivo.stream().getReader();
  const decodificador = new TextDecoder(def.codificacion === 'latin1' ? 'iso-8859-1' : 'utf-8');
  let resto = '';
  let linea = 0;
  let encabezado: string[] | null = null;
  const procesarLinea = async (texto: string) => {
    linea++;
    if (linea <= def.lineasPrevias) return;
    const limpia = texto.replace(/\r$/, '').replace(/^﻿/, '');
    if (!encabezado) {
      encabezado = partir(limpia, def.separador).map((x) => x.trim());
      return;
    }
    if (!limpia.trim()) return;
    const valores = partir(limpia, def.separador);
    const fila: Record<string, string> = {};
    for (const c of def.columnasEnvio) {
      const i = encabezado.indexOf(c);
      fila[c] = i >= 0 ? (valores[i] ?? '').trim() : '';
    }
    await alFila(fila, linea);
  };
  for (;;) {
    if (cancelado?.()) throw new Error('CANCELADO');
    const { done, value } = await lector.read();
    if (done) break;
    alHash?.(value);
    resto += decodificador.decode(value, { stream: true });
    const lineas = resto.split('\n');
    resto = lineas.pop() ?? '';
    for (const l of lineas) await procesarLinea(l);
  }
  resto += decodificador.decode();
  if (resto) await procesarLinea(resto);
  return { encabezado: encabezado ?? [] };
}

/** Tabla HTML por trozos (exportaciones web «.xls»): mismas filas/columnas de envío que el texto delimitado. */
async function recorrerHtml(
  archivo: File,
  def: DefinicionFuente,
  alFila: (fila: Record<string, string>, linea: number) => void | Promise<void>,
  alHash?: (bytes: Uint8Array) => void,
  cancelado?: () => boolean,
): Promise<{ encabezado: string[] }> {
  const mapeo = def.mapeoHtml ?? {};
  const lector = archivo.stream().getReader();
  const decodificador = new TextDecoder(def.codificacion === 'latin1' ? 'iso-8859-1' : 'utf-8');
  let resto = '';
  let n = 0;
  let encabezado: string[] | null = null;
  const procesar = async (filas: string[][]) => {
    for (const celdas of filas) {
      if (!encabezado) {
        // El encabezado es la primera fila cuyas celdas coinciden con el mapeo (se ignoran leyendas previas).
        if (celdas.filter((c) => c in mapeo).length >= 2) encabezado = celdas.map((c) => mapeo[c] ?? c);
        continue;
      }
      if (!celdas.some((c) => c)) continue;
      n++;
      const fila: Record<string, string> = {};
      for (const c of def.columnasEnvio) {
        const i = encabezado.indexOf(c);
        fila[c] = i >= 0 ? (celdas[i] ?? '').trim() : '';
      }
      await alFila(fila, n);
    }
  };
  for (;;) {
    if (cancelado?.()) throw new Error('CANCELADO');
    const { done, value } = await lector.read();
    if (done) break;
    alHash?.(value);
    resto += decodificador.decode(value, { stream: true });
    const r = extraerFilasHtml(resto);
    resto = r.resto;
    await procesar(r.filas);
  }
  resto += decodificador.decode();
  await procesar(extraerFilasHtml(resto).filas);
  return { encabezado: encabezado ?? [] };
}

export async function analizarArchivo(
  archivo: File,
  def: DefinicionFuente,
  cancelado?: () => boolean,
  progreso?: (bytes: number) => void,
): Promise<AnalisisArchivo> {
  let leidos = 0;
  const hash = new Sha256Incremental();
  const errores: { linea: number; motivo: string }[] = [];
  const vistaPrevia: Record<string, string>[] = [];
  const estados = new Set<string>();
  let filas = 0;
  let totalErrores = 0;
  const formato = await detectarFormato(archivo);
  const avisos: string[] = [];
  if (formato === 'xlsx' || formato === 'xls') {
    throw new Error(`FORMATO_NO_ADMITIDO: el archivo es un libro de Excel (${formato.toUpperCase()}). Descarga el ${def.separador === '|' ? 'TXT' : 'CSV'} oficial indicado en las instrucciones.`);
  }
  if (formato === 'desconocido') throw new Error('FORMATO_NO_ADMITIDO: el archivo no es texto ni una tabla reconocible.');
  if (formato === 'html-tabla') {
    if (!def.mapeoHtml) throw new Error(`FORMATO_NO_ADMITIDO: el archivo es una tabla HTML (posiblemente con extensión .xls). Para esta fuente usa el ${def.separador === '|' ? 'TXT' : 'CSV'} oficial.`);
    avisos.push('Formato detectado: tabla HTML con extensión de hoja de cálculo (exportación web).');
    if (def.avisoHtml) avisos.push(def.avisoHtml);
  }
  const { encabezado } = await recorrer(
    archivo,
    def,
    (f, linea) => {
      filas++;
      if (vistaPrevia.length < 15) vistaPrevia.push(f);
      const ce = def.fuente === 'SEPOMEX_CP' ? f['c_estado'] : def.fuente === 'INEGI_LOC' ? f['CVE_ENT'] : null;
      if (ce) estados.add(ce);
      const e = def.validar(f);
      if (e) {
        totalErrores++;
        if (errores.length < 20) errores.push({ linea, motivo: e });
      }
    },
    (b) => {
      hash.actualizar(b);
      leidos += b.length;
      progreso?.(leidos);
    },
    cancelado,
    formato,
  );
  return {
    formato,
    avisos,
    sha256: hash.hex(),
    filas,
    errores,
    totalErrores,
    vistaPrevia,
    columnasFaltantes: def.columnas.filter((c) => !encabezado.includes(c)),
    estados: [...estados].sort(),
  };
}

/** Segunda pasada: entrega lotes de `tamano` filas (solo se retiene el lote en curso). */
export async function enviarPorLotes(
  archivo: File,
  def: DefinicionFuente,
  tamano: number,
  enviar: (desde: number, filas: Record<string, string>[]) => Promise<void>,
  omitir: number,
  cancelado: () => boolean,
): Promise<number> {
  let lote: Record<string, string>[] = [];
  let n = 0;
  let desde = 0;
  const formato = await detectarFormato(archivo);
  await recorrer(
    archivo,
    def,
    async (f) => {
      n++;
      if (n <= omitir) return; // reanudación: el servidor ya tiene esas filas (además ignora duplicados)
      if (!lote.length) desde = n - 1;
      lote.push(f);
      if (lote.length >= tamano) {
        await enviar(desde, lote);
        lote = [];
      }
    },
    undefined,
    cancelado,
    formato,
  );
  if (lote.length) await enviar(desde, lote);
  return n;
}
