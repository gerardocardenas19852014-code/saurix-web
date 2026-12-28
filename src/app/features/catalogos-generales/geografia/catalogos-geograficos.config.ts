import { CatalogoGeo } from '../../../shared/geografia/geografia.models';

/** Campo del formulario de alta/edición de un registro COMPLEMENTARIO. */
export interface CampoFormularioGeo {
  clave: string;
  etiqueta: string;
  tipo: 'texto' | 'numero' | 'estado' | 'municipio' | 'ciudad' | 'pais' | 'tipo_asentamiento' | 'ambito' | 'area' | 'ambito_localidad' | 'zona' | 'localidad';
  obligatorio?: boolean;
  soloAlta?: boolean;
  maximo?: number;
  patron?: RegExp;
  ayuda?: string;
  /** Estabilización 002: el campo solo se edita en registros complementarios (en oficiales queda protegido). */
  soloComplementario?: boolean;
}

export interface ColumnaGeo {
  campo: string;
  etiqueta: string;
  ordenable?: 'nombre' | 'clave' | 'fecha' | 'situacion';
}

export interface DatosRutaGeo {
  catalogo: CatalogoGeo;
  titulo: string;
  singular: string;
  descripcion: string;
  /** Filtros disponibles además de texto, situación y origen. */
  filtroEstado?: boolean;
  /** 91.4.3.2: municipio dependiente del estado (lista acotada por estado; no dispara la búsqueda). */
  filtroMunicipio?: boolean;
  filtroCp?: boolean;
  /** 91.4.3.2: casilla «Sin código postal» (asentamientos). */
  filtroSinCp?: boolean;
  /** Mensaje cuando el catálogo aún no tiene registros cargados (distinto de «sin coincidencias»). */
  mensajeVacio?: string;
  permiteAlta: boolean;
  columnas: ColumnaGeo[];
  formulario: CampoFormularioGeo[];
  /** Estabilización 002 (script 181): campos editables de un registro existente (oficial o complementario). Debe coincidir con
   *  geografia.fn_corr_campos en el servidor, que es quien decide. Claves oficiales e identificadores nunca se editan. */
  edicion: CampoFormularioGeo[];
}

const NOMBRE: CampoFormularioGeo = { clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto', obligatorio: true, maximo: 150 };
const JUSTIFICACION: CampoFormularioGeo = { clave: 'justificacion', etiqueta: 'Motivo / evidencia', tipo: 'texto', maximo: 500, ayuda: 'Fuente o razón del registro complementario.' };

const COL_CLAVE: ColumnaGeo = { campo: 'clave', etiqueta: 'Clave', ordenable: 'clave' };
const COL_TIPO_CLAVE: ColumnaGeo = { campo: 'tipo_clave', etiqueta: 'Tipo de clave' };
const COL_NOMBRE: ColumnaGeo = { campo: 'nombre', etiqueta: 'Nombre', ordenable: 'nombre' };
const COL_ORIGEN: ColumnaGeo = { campo: 'origen', etiqueta: 'Origen' };
const COL_SITUACION: ColumnaGeo = { campo: 'situacion', etiqueta: 'Situación', ordenable: 'situacion' };

/** Mandato 91.4.2 (Bloque E) — una sola ventana configurable para los nueve catálogos generales. */
export const CATALOGOS_GEOGRAFICOS: Record<string, DatosRutaGeo> = {
  paises: {
    catalogo: 'pais', titulo: 'Países', singular: 'país', permiteAlta: true,
    descripcion: 'ISO 3166-1 con nombres en español (Unicode CLDR). Formato de código postal solo donde Saurix lo valida.',
    columnas: [{ campo: 'clave', etiqueta: 'ISO', ordenable: 'clave' }, COL_NOMBRE, { campo: 'cp_regex', etiqueta: 'Formato de C.P.' }, { campo: 'catalogo_postal', etiqueta: 'Catálogo postal' }, COL_ORIGEN, COL_SITUACION],
    edicion: [{ ...NOMBRE, maximo: 100 }, { clave: 'cp_regex', etiqueta: 'Formato de C.P. (expresión regular)', tipo: 'texto', maximo: 100 }, { clave: 'cp_ejemplo', etiqueta: 'Ejemplo de C.P.', tipo: 'texto', maximo: 20 }, { clave: 'orden', etiqueta: 'Orden de presentación', tipo: 'numero' }],
    formulario: [
      { clave: 'iso2', etiqueta: 'Código ISO (2 letras)', tipo: 'texto', obligatorio: true, soloAlta: true, maximo: 2, patron: /^[A-Z]{2}$/ },
      { ...NOMBRE, maximo: 100 },
      { clave: 'cp_regex', etiqueta: 'Formato de C.P. (expresión regular, opcional)', tipo: 'texto', maximo: 100 },
    ],
  },
  estados: {
    catalogo: 'estado', titulo: 'Estados', singular: 'estado', permiteAlta: true,
    descripcion: 'Entidades federativas de México (INEGI) y divisiones complementarias de otros países.',
    columnas: [COL_CLAVE, COL_NOMBRE, { campo: 'abreviatura', etiqueta: 'Abrev.' }, { campo: 'pais', etiqueta: 'País' }, COL_ORIGEN, COL_SITUACION],
    edicion: [{ ...NOMBRE, maximo: 120 }, { clave: 'abreviatura', etiqueta: 'Abreviatura', tipo: 'texto', maximo: 20 }, { ...JUSTIFICACION, soloComplementario: true }],
    formulario: [{ clave: 'pais_id', etiqueta: 'País (distinto de México)', tipo: 'pais', obligatorio: true, soloAlta: true }, { ...NOMBRE, maximo: 120 }, { clave: 'abreviatura', etiqueta: 'Abreviatura', tipo: 'texto', maximo: 20 }, JUSTIFICACION],
  },
  municipios: {
    catalogo: 'municipio', titulo: 'Municipios', singular: 'municipio', permiteAlta: true, filtroEstado: true,
    descripcion: 'Municipios y alcaldías (INEGI). Los complementarios no sustituyen la clave oficial.',
    columnas: [COL_CLAVE, COL_NOMBRE, { campo: 'estado', etiqueta: 'Estado' }, COL_ORIGEN, COL_SITUACION],
    edicion: [NOMBRE, { ...JUSTIFICACION, soloComplementario: true }],
    formulario: [{ clave: 'estado_id', etiqueta: 'Estado', tipo: 'estado', obligatorio: true, soloAlta: true }, NOMBRE, JUSTIFICACION],
  },
  ciudades: {
    catalogo: 'ciudad', titulo: 'Ciudades', singular: 'ciudad', permiteAlta: true, filtroEstado: true,
    descripcion: 'Ciudades del catálogo postal (SEPOMEX). No equivalen automáticamente a una localidad INEGI.',
    columnas: [COL_CLAVE, COL_NOMBRE, { campo: 'estado', etiqueta: 'Estado' }, COL_ORIGEN, COL_SITUACION],
    edicion: [],
    formulario: [{ clave: 'estado_id', etiqueta: 'Estado', tipo: 'estado', obligatorio: true, soloAlta: true }, NOMBRE],
  },
  localidades: {
    catalogo: 'localidad', titulo: 'Localidades', singular: 'localidad', permiteAlta: true, filtroEstado: true, filtroMunicipio: true,
    descripcion: 'Localidades geográficas (INEGI). Pueden quedar sin determinar en un domicilio.',
    columnas: [COL_CLAVE, COL_NOMBRE, { campo: 'municipio', etiqueta: 'Municipio' }, { campo: 'estado', etiqueta: 'Estado' }, { campo: 'ambito', etiqueta: 'Ámbito' }, COL_ORIGEN, COL_SITUACION],
    edicion: [NOMBRE, { clave: 'ambito', etiqueta: 'Ámbito', tipo: 'ambito_localidad' }],
    formulario: [{ clave: 'estado_id', etiqueta: 'Estado', tipo: 'estado', obligatorio: true, soloAlta: true }, { clave: 'municipio_id', etiqueta: 'Municipio', tipo: 'municipio', obligatorio: true, soloAlta: true }, NOMBRE],
  },
  'codigos-postales': {
    catalogo: 'codigo_postal', titulo: 'Códigos postales', singular: 'código postal', permiteAlta: true,
    descripcion: 'Texto de 5 dígitos con ceros a la izquierda. Un código postal puede tener varios asentamientos y municipios. Los complementarios requieren procedencia verificable y nunca se presentan como oficiales.',
    mensajeVacio: 'El catálogo postal todavía no cuenta con registros cargados. Puedes registrar códigos complementarios autorizados con «+ Nuevo complementario».',
    columnas: [{ campo: 'clave', etiqueta: 'Código postal', ordenable: 'clave' }, { campo: 'pais', etiqueta: 'País' }, { campo: 'asentamientos', etiqueta: 'Asentamientos vigentes' }, { campo: 'procedencia', etiqueta: 'Procedencia' }, COL_ORIGEN, COL_SITUACION],
    edicion: [{ clave: 'procedencia', etiqueta: 'Procedencia', tipo: 'texto', obligatorio: true, maximo: 200, soloComplementario: true }, { clave: 'referencia_verificacion', etiqueta: 'Referencia de verificación', tipo: 'area', obligatorio: true, maximo: 500, soloComplementario: true }, { clave: 'observaciones', etiqueta: 'Observaciones', tipo: 'area', maximo: 500 }],
    formulario: [
      { clave: 'pais_id', etiqueta: 'País', tipo: 'pais', obligatorio: true, soloAlta: true },
      { clave: 'codigo', etiqueta: 'Código postal', tipo: 'texto', obligatorio: true, soloAlta: true, maximo: 12, ayuda: 'México: exactamente 5 dígitos (se conservan los ceros iniciales).' },
      { clave: 'procedencia', etiqueta: 'Procedencia', tipo: 'texto', obligatorio: true, maximo: 200, ayuda: 'Fuente legítima y verificable (p. ej. comprobante, oficio, documento oficial).' },
      { clave: 'referencia_verificacion', etiqueta: 'Referencia de verificación', tipo: 'area', obligatorio: true, maximo: 500 },
      { clave: 'observaciones', etiqueta: 'Observaciones', tipo: 'area', maximo: 500 },
    ],
  },
  asentamientos: {
    catalogo: 'asentamiento', titulo: 'Asentamientos', singular: 'asentamiento por clave o nombre', permiteAlta: true, filtroEstado: true, filtroMunicipio: true, filtroCp: true, filtroSinCp: true,
    descripcion: 'Colonias, fraccionamientos, ejidos y demás asentamientos. Los oficiales INEGI pueden no tener código postal todavía («Sin asignar»); eso no los hace inválidos.',
    mensajeVacio: 'El catálogo de asentamientos todavía no cuenta con registros cargados.',
    columnas: [
      COL_CLAVE, COL_NOMBRE, { campo: 'tipo_asentamiento', etiqueta: 'Tipo' }, { campo: 'codigo_postal', etiqueta: 'C.P.' }, { campo: 'localidad', etiqueta: 'Localidad' }, { campo: 'municipio', etiqueta: 'Municipio' },
      { campo: 'estado', etiqueta: 'Estado' }, { campo: 'ciudad', etiqueta: 'Ciudad' }, { campo: 'zona', etiqueta: 'Zona' }, COL_ORIGEN, COL_SITUACION,
    ],
    edicion: [NOMBRE, { clave: 'tipo_asentamiento_id', etiqueta: 'Tipo de asentamiento', tipo: 'tipo_asentamiento' }, { clave: 'zona', etiqueta: 'Zona', tipo: 'zona' }, { clave: 'localidad_id', etiqueta: 'Localidad (del mismo municipio)', tipo: 'localidad' }, { ...JUSTIFICACION, soloComplementario: true }, { clave: 'fuente_detalle', etiqueta: 'Fuente o evidencia', tipo: 'texto', maximo: 300, soloComplementario: true }],
    formulario: [
      { clave: 'estado_id', etiqueta: 'Estado', tipo: 'estado', obligatorio: true, soloAlta: true },
      { clave: 'municipio_id', etiqueta: 'Municipio', tipo: 'municipio', obligatorio: true, soloAlta: true },
      { clave: 'codigo_postal', etiqueta: 'Código postal', tipo: 'texto', obligatorio: true, soloAlta: true, maximo: 5, patron: /^[0-9]{5}$/ },
      NOMBRE,
      { clave: 'ciudad_id', etiqueta: 'Ciudad (opcional)', tipo: 'ciudad', ayuda: 'Solo ciudades del mismo estado.' },
      { clave: 'tipo_asentamiento_id', etiqueta: 'Tipo de asentamiento', tipo: 'tipo_asentamiento' },
      JUSTIFICACION,
      { clave: 'fuente_detalle', etiqueta: 'Fuente o evidencia (opcional)', tipo: 'texto', maximo: 300 },
    ],
  },
  'tipos-asentamiento': {
    catalogo: 'tipo_asentamiento', titulo: 'Tipos de asentamiento', singular: 'tipo de asentamiento', permiteAlta: true,
    descripcion: 'Colonia, fraccionamiento, ejido, barrio… Oficiales: catálogo del Marco Geoestadístico INEGI. Complementarios: claves internas Saurix (SAU-TA). La columna Clave muestra la oficial y, si no existe, la interna.',
    columnas: [COL_CLAVE, COL_TIPO_CLAVE, COL_NOMBRE, COL_ORIGEN, COL_SITUACION],
    edicion: [{ ...NOMBRE, maximo: 60 }],
    formulario: [{ ...NOMBRE, maximo: 60 }],
  },
  'tipos-vialidad': {
    catalogo: 'tipo_vialidad', titulo: 'Tipos de vialidad', singular: 'tipo de vialidad', permiteAlta: true,
    descripcion: 'Calle, avenida, privada, carretera… Claves internas Saurix: la Norma Técnica sobre Domicilios Geográficos (DOF 22/11/2024) solo establece denominaciones (Anexo I); cotejo del anexo pendiente.',
    columnas: [{ campo: 'clave', etiqueta: 'Clave', ordenable: 'clave' }, COL_TIPO_CLAVE, COL_NOMBRE, { campo: 'ambito', etiqueta: 'Ámbito' }, { campo: 'orden', etiqueta: 'Orden' }, COL_ORIGEN, COL_SITUACION],
    edicion: [{ ...NOMBRE, maximo: 60 }, { clave: 'ambito', etiqueta: 'Ámbito', tipo: 'ambito' }, { clave: 'orden', etiqueta: 'Orden de presentación', tipo: 'numero' }],
    formulario: [
      { clave: 'clave', etiqueta: 'Clave', tipo: 'texto', obligatorio: true, soloAlta: true, maximo: 30, patron: /^[A-Z_]{2,30}$/ },
      { ...NOMBRE, maximo: 60 },
      { clave: 'ambito', etiqueta: 'Ámbito', tipo: 'ambito' },
      { clave: 'orden', etiqueta: 'Orden', tipo: 'numero' },
    ],
  },
};
