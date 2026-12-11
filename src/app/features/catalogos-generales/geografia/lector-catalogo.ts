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
): Promise<{ encabezado: string[] }> {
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
  );
  return {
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
  );
  if (lote.length) await enviar(desde, lote);
  return n;
}
