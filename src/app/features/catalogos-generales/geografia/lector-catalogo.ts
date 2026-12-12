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

export const COLUMNAS_ASEN = ['cvegeo', 'cve_ent', 'cve_mun', 'cve_loc', 'cve_asen', 'nom_asen', 'tipo_asen', 'periodo'];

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
    fuente: 'INEGI_ASEN',
    nombre: 'Asentamientos humanos (INEGI · Marco Geoestadístico, sin código postal)',
    organismo: 'INEGI',
    url: 'https://www.inegi.org.mx/servicios/catalogoUnico.html',
    codificacion: 'utf8',
    separador: ',',
    lineasPrevias: 0,
    columnas: COLUMNAS_ASEN,
    columnasEnvio: COLUMNAS_ASEN,
    validar: (f) =>
      /^[0-9]{13}$/.test(f['cvegeo'] ?? '') && f['cvegeo'] === `${f['cve_ent']}${f['cve_mun']}${f['cve_loc']}${f['cve_asen']}` && (f['nom_asen'] ?? '').trim()
        ? null
        : 'cvegeo (13 dígitos = entidad+municipio+localidad+asentamiento) o nom_asen con formato no válido',
    descarga: 'https://gaia.inegi.org.mx/wscatgeo/v2/asentamientos/{cve_ent}/{cve_mun}',
    formato: 'Servicio web JSON del INEGI por municipio; Saurix lo convierte a CSV UTF-8 (cvegeo, cve_ent, cve_mun, cve_loc, cve_asen, nom_asen, tipo_asen, periodo)',
    instrucciones: [
      'Importa antes estados, municipios, localidades y los tipos oficiales de asentamiento (script 121).',
      'Pulsa «Descargar del servicio oficial de INEGI»: se consultan los 2 478 municipios (4 a la vez) desde este navegador y se arma el archivo; o elige un CSV con esas columnas.',
      'Los asentamientos INEGI no traen código postal: quedan «Sin asignar» hasta relacionarlos con una fuente postal autorizada.',
      'La aplicación es por bloques de 2 000 filas; puedes pausar y reanudar sin duplicar registros.',
    ],
    autorizacion: 'libre',
    licencia: LICENCIA_INEGI,
    atribucion: 'Fuente: INEGI, Marco Geoestadístico — asentamientos humanos (Censo de Población y Vivienda 2020 y actualizaciones).',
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
  if (formato === 'xlsx') return recorrerHojaXlsx(archivo, def, alFila, alHash, cancelado);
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
  if (formato === 'xls') {
    // Excel 97-2003 (BIFF/OLE2): formato binario propietario; no se interpreta en el navegador por seguridad y tamaño.
    throw new Error('FORMATO_NO_ADMITIDO: el archivo es un libro de Excel 97-2003 (.xls binario). Ábrelo en Excel y guárdalo como .xlsx o .csv.');
  }
  if (formato === 'xlsx') avisos.push('Formato detectado: libro de Excel (.xlsx); se lee la primera hoja por flujo, solo valores.');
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
      const ce = def.fuente === 'SEPOMEX_CP' ? f['c_estado'] : def.fuente === 'INEGI_LOC' ? f['CVE_ENT'] : def.fuente === 'INEGI_ASEN' ? f['cve_ent'] : null;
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

/** Campo CSV con comillas cuando hace falta (RFC 4180). */
function campoCsv(v: string): string {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/**
 * 91.4.3.2 (D-83): descarga los asentamientos del servicio oficial del INEGI (CORS abierto) municipio por municipio,
 * con concurrencia acotada y reintentos, y arma un CSV UTF-8 ordenado por CVEGEO (huella estable para el SHA-256).
 * Un municipio sin asentamientos responde 404 «no existe información»: se registra como vacío, no como error.
 */
export async function descargarAsentamientosInegi(
  municipios: { ent: string; mun: string }[],
  progreso: (hechos: number, total: number) => void,
  cancelado: () => boolean,
  consultar: (url: string) => Promise<Response> = (u) => fetch(u, { cache: 'no-store' }),
): Promise<{ archivo: File; filas: number; municipiosConDatos: number; fallidos: string[] }> {
  const filas: string[][] = [];
  const fallidos: string[] = [];
  let hechos = 0;
  let conDatos = 0;
  const cola = [...municipios];
  const trabajador = async () => {
    for (;;) {
      if (cancelado()) throw new Error('CANCELADO');
      const m = cola.shift();
      if (!m) return;
      let ok = false;
      for (let intento = 0; intento < 3 && !ok; intento++) {
        try {
          const r = await consultar(`https://gaia.inegi.org.mx/wscatgeo/v2/asentamientos/${m.ent}/${m.mun}`);
          const j = (await r.json()) as { datos?: Record<string, string>[]; result?: string };
          if (Array.isArray(j.datos)) {
            if (j.datos.length) conDatos++;
            for (const x of j.datos) filas.push(COLUMNAS_ASEN.map((c) => String(x[c] ?? '').trim()));
            ok = true;
          } else if (j.result === '404') ok = true; // municipio sin asentamientos en el Marco Geoestadístico
          else throw new Error('respuesta inesperada');
        } catch {
          if (intento < 2) await new Promise((res) => setTimeout(res, 800 * (intento + 1)));
        }
      }
      if (!ok) fallidos.push(`${m.ent}${m.mun}`);
      progreso(++hechos, municipios.length);
    }
  };
  await Promise.all(Array.from({ length: 4 }, trabajador));
  filas.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const texto = [COLUMNAS_ASEN.join(','), ...filas.map((f) => f.map(campoCsv).join(','))].join('\n') + '\n';
  const archivo = new File([texto], `asentamientos_inegi_${new Date().toISOString().slice(0, 10)}.csv`, { type: 'text/csv' });
  return { archivo, filas: filas.length, municipiosConDatos: conDatos, fallidos };
}

// ── 91.4.3.2 (puntos 82 y 85): XLSX real con memoria acotada ─────────────────────────────────────
// Un .xlsx es un ZIP: se lee el directorio central con Blob.slice (sin cargar el archivo), y la hoja se descomprime
// como flujo (DecompressionStream) y se recorre por filas. Solo las cadenas compartidas (sharedStrings) quedan en
// memoria, porque las celdas las referencian por índice. Sin macros ni fórmulas: solo valores.

interface EntradaZip { nombre: string; metodo: number; comprimido: number; offset: number }

async function directorioZip(archivo: Blob): Promise<EntradaZip[]> {
  const cola = Math.min(archivo.size, 65557);
  const fin = new DataView(await archivo.slice(archivo.size - cola).arrayBuffer());
  let eocd = -1;
  for (let i = fin.byteLength - 22; i >= 0; i--) if (fin.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('ARCHIVO_DANADO: el XLSX no tiene directorio ZIP válido.');
  const n = fin.getUint16(eocd + 10, true);
  const tam = fin.getUint32(eocd + 12, true);
  const ini = fin.getUint32(eocd + 16, true);
  if (ini === 0xffffffff || ini + tam > archivo.size) throw new Error('ARCHIVO_NO_ADMITIDO: ZIP64 o directorio fuera de rango.');
  const dv = new DataView(await archivo.slice(ini, ini + tam).arrayBuffer());
  const dec = new TextDecoder();
  const r: EntradaZip[] = [];
  let p = 0;
  for (let k = 0; k < n && p + 46 <= dv.byteLength; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('ARCHIVO_DANADO: directorio ZIP inconsistente.');
    const fl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    r.push({ metodo: dv.getUint16(p + 10, true), comprimido: dv.getUint32(p + 20, true), offset: dv.getUint32(p + 42, true),
             nombre: dec.decode(new Uint8Array(dv.buffer, dv.byteOffset + p + 46, fl)) });
    p += 46 + fl + xl + cl;
  }
  return r;
}

async function flujoEntrada(archivo: Blob, e: EntradaZip): Promise<ReadableStream<Uint8Array>> {
  const h = new DataView(await archivo.slice(e.offset, e.offset + 30).arrayBuffer());
  if (h.getUint32(0, true) !== 0x04034b50) throw new Error('ARCHIVO_DANADO: encabezado local ZIP inválido.');
  const datos = e.offset + 30 + h.getUint16(26, true) + h.getUint16(28, true);
  const crudo = archivo.slice(datos, datos + e.comprimido).stream() as ReadableStream<Uint8Array>;
  if (e.metodo === 0) return crudo;
  if (e.metodo !== 8) throw new Error('ARCHIVO_NO_ADMITIDO: compresión ZIP no soportada.');
  return crudo.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
}

/** Recorre un XML por elementos completos «<etq …>…</etq>» sin retenerlo entero. */
async function recorrerXml(flujo: ReadableStream<Uint8Array>, etiqueta: string, alElemento: (xml: string) => void | Promise<void>, cancelado?: () => boolean) {
  const lector = flujo.getReader();
  const dec = new TextDecoder('utf-8');
  const re = new RegExp(`<${etiqueta}[\\s>][\\s\\S]*?</${etiqueta}>|<${etiqueta}[^>]*/>`, 'g');
  let resto = '';
  for (;;) {
    if (cancelado?.()) throw new Error('CANCELADO');
    const { done, value } = await lector.read();
    resto += done ? dec.decode() : dec.decode(value, { stream: true });
    re.lastIndex = 0;
    let ultimo = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(resto))) { await alElemento(m[0]); ultimo = re.lastIndex; }
    resto = resto.slice(ultimo);
    if (resto.length > 4_000_000) throw new Error('ARCHIVO_NO_ADMITIDO: fila XLSX demasiado grande.');
    if (done) break;
  }
}

function textoXml(x: string): string {
  return textoCelda(x.replace(/<rPh[\s\S]*?<\/rPh>/g, ''));
}

function columnaIndice(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/[0-9]/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Filas (arreglos de texto) de la primera hoja de un XLSX, por flujo. */
export async function recorrerXlsx(archivo: Blob, alFila: (celdas: string[]) => void | Promise<void>, cancelado?: () => boolean): Promise<void> {
  const entradas = await directorioZip(archivo);
  const hoja = entradas.filter((e) => /^xl\/worksheets\/sheet[0-9]+\.xml$/.test(e.nombre)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'en', { numeric: true }))[0];
  if (!hoja) throw new Error('ARCHIVO_DANADO: el XLSX no contiene hojas.');
  const compartidas: string[] = [];
  const ss = entradas.find((e) => e.nombre === 'xl/sharedStrings.xml');
  if (ss) await recorrerXml(await flujoEntrada(archivo, ss), 'si', (x) => { compartidas.push(textoXml(x)); }, cancelado);
  await recorrerXml(await flujoEntrada(archivo, hoja), 'row', async (fila) => {
    const celdas: string[] = [];
    const rc = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let c: RegExpExecArray | null;
    let siguiente = 0;
    while ((c = rc.exec(fila))) {
      const attrs = c[1];
      const ref = /\br="([A-Z]+)[0-9]+"/.exec(attrs)?.[1];
      const i = ref ? columnaIndice(ref) : siguiente;
      const tipo = /\bt="([a-zA-Z]+)"/.exec(attrs)?.[1] ?? 'n';
      const cuerpo = c[2] ?? '';
      const v = /<v>([\s\S]*?)<\/v>/.exec(cuerpo)?.[1];
      let texto = '';
      if (tipo === 's' && v !== undefined) texto = compartidas[Number(v)] ?? '';
      else if (tipo === 'inlineStr') texto = textoXml(/<is>([\s\S]*?)<\/is>/.exec(cuerpo)?.[1] ?? '');
      else if (v !== undefined) texto = textoCelda(v);
      celdas[i] = texto;
      siguiente = i + 1;
    }
    for (let k = 0; k < celdas.length; k++) if (celdas[k] === undefined) celdas[k] = '';
    await alFila(celdas);
  }, cancelado);
}

/** XLSX con el mismo contrato que el texto delimitado: encabezado por nombre de columna o por mapeoHtml. */
async function recorrerHojaXlsx(
  archivo: File,
  def: DefinicionFuente,
  alFila: (fila: Record<string, string>, linea: number) => void | Promise<void>,
  alHash?: (bytes: Uint8Array) => void,
  cancelado?: () => boolean,
): Promise<{ encabezado: string[] }> {
  if (alHash) {
    // La huella SHA-256 es del archivo tal cual (segunda lectura en flujo, sin retenerlo).
    const l = archivo.stream().getReader();
    for (;;) { const { done, value } = await l.read(); if (done) break; alHash(value); }
  }
  const mapeo = def.mapeoHtml ?? {};
  let encabezado: string[] | null = null;
  let n = 0;
  await recorrerXlsx(archivo, async (celdas) => {
    if (!encabezado) {
      const limpias = celdas.map((c) => c.trim());
      if (limpias.filter((c) => def.columnas.includes(c) || c in mapeo).length >= 2) encabezado = limpias.map((c) => mapeo[c] ?? c);
      return;
    }
    if (!celdas.some((c) => c.trim())) return;
    n++;
    const fila: Record<string, string> = {};
    for (const c of def.columnasEnvio) {
      const i = encabezado.indexOf(c);
      fila[c] = i >= 0 ? (celdas[i] ?? '').trim() : '';
    }
    await alFila(fila, n);
  }, cancelado);
  return { encabezado: encabezado ?? [] };
}
