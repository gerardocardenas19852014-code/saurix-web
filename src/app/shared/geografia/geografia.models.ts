/**
 * Mandato 91.4.2 — Sistema central de domicilios (SAURIX-DOM-001 / SAURIX-GEO-001).
 * Modelos que corresponden 1:1 a las respuestas reales de las RPC del esquema `geografia`
 * (script 90) y a las columnas geográficas que el script 91 agrega a los domicilios.
 */

export type OrigenRegistro = 'oficial' | 'complementario';
export type SituacionRegistro = 'vigente' | 'pendiente' | 'rechazado' | 'retirado';
export type SituacionSolicitud = 'pendiente' | 'en_revision' | 'aprobada' | 'rechazada' | 'duplicada';
export type OrigenUbicacion = 'gps' | 'manual' | 'proveedor';

/** Contexto de uso del componente universal (mismo componente en todos los módulos). */
export type ContextoDomicilio =
  | 'fiscal'
  | 'particular'
  | 'comercial'
  | 'entrega'
  | 'cobranza'
  | 'sucursal'
  | 'bodega'
  | 'proveedor'
  | 'servicio'
  | 'empresa'
  | 'otro';

/** geografia.fn_paises() */
export interface PaisGeo {
  id: number;
  iso2: string;
  nombre: string;
  catalogo_postal: boolean;
  cp_regex: string | null;
  cp_ejemplo: string | null;
}

/** geografia.fn_estados(p_pais_id) / fn_municipios(...) */
export interface OpcionGeo {
  id: number;
  clave: string | null;
  nombre: string;
  origen: OrigenRegistro;
}

/** Elemento de geografia.fn_cp_consultar(...).combinaciones */
export interface CombinacionCp {
  asentamiento_id: number;
  nombre: string;
  tipo_asentamiento_id: number | null;
  tipo_asentamiento: string | null;
  zona: string | null;
  origen: OrigenRegistro;
  municipio_id: number;
  municipio: string;
  estado_id: number;
  estado: string;
  ciudad_id: number | null;
  ciudad: string | null;
  localidad_id: number | null;
  localidad: string | null;
  clave?: string | null;
}

/** geografia.fn_cp_consultar(p_pais_id, p_codigo) */
export interface ConsultaCp {
  codigo: string;
  existe: boolean;
  total: number;
  combinaciones: CombinacionCp[];
}

/** geografia.fn_asentamientos_buscar(...) */
export interface AsentamientoSugerido {
  asentamiento_id: number;
  nombre: string;
  tipo_asentamiento: string | null;
  /** null = asentamiento sin información postal (p. ej. oficial INEGI) — 91.4.3.2. */
  codigo_postal: string | null;
  codigos_postales?: number;
  sin_codigo_postal?: boolean;
  ciudad: string | null;
  /** Para distinguir homónimos: localidad y clave oficial (91.4.3.2, punto 86). */
  localidad?: string | null;
  clave?: string | null;
  origen: OrigenRegistro;
}

/** geografia.fn_localidades_buscar(p_municipio_id, p_texto, p_limite) */
export interface LocalidadSugerida {
  id: number;
  clave: string | null;
  nombre: string;
  ambito: 'U' | 'R' | null;
  origen: OrigenRegistro;
}

/** geografia.fn_tipos('vialidad' | 'asentamiento') */
export interface TipoGeo {
  id: number;
  clave?: string;
  nombre: string;
  ambito?: 'urbano' | 'rural' | 'ambos' | null;
  origen?: OrigenRegistro;
}

/**
 * Valor del componente universal: columnas estándar de cualquier tabla de domicilios
 * (texto histórico + vínculo con el catálogo + geolocalización opcional).
 */
export interface DomicilioGeo {
  pais: string | null;
  pais_id: number | null;
  codigo_postal: string | null;
  estado: string | null;
  estado_id: number | null;
  municipio: string | null;
  municipio_id: number | null;
  ciudad: string | null;
  ciudad_id: number | null;
  localidad: string | null;
  localidad_id: number | null;
  colonia: string | null;
  asentamiento_id: number | null;
  solicitud_alta_id: number | null;
  tipo_vialidad_id: number | null;
  calle: string | null;
  numero_exterior: string | null;
  numero_interior: string | null;
  referencias?: string | null;
  latitud?: number | null;
  longitud?: number | null;
  precision_metros?: number | null;
  origen_ubicacion?: OrigenUbicacion | null;
  /** Solo lectura (servidor). */
  asentamiento_provisional?: boolean;
  solicitud_situacion?: SituacionSolicitud | null;
  fecha_geolocalizacion?: string | null;
  tipo_vialidad?: string | null;
}

export const DOMICILIO_GEO_VACIO: DomicilioGeo = {
  pais: 'México',
  pais_id: null,
  codigo_postal: null,
  estado: null,
  estado_id: null,
  municipio: null,
  municipio_id: null,
  ciudad: null,
  ciudad_id: null,
  localidad: null,
  localidad_id: null,
  colonia: null,
  asentamiento_id: null,
  solicitud_alta_id: null,
  tipo_vialidad_id: null,
  calle: null,
  numero_exterior: null,
  numero_interior: null,
  referencias: null,
  latitud: null,
  longitud: null,
  precision_metros: null,
  origen_ubicacion: null,
};

/** Llaves que viajan al servidor (las de solo lectura no se envían). */
export const LLAVES_GEO_ENVIO = [
  'pais', 'pais_id', 'codigo_postal', 'estado', 'estado_id', 'municipio', 'municipio_id', 'ciudad', 'ciudad_id',
  'localidad', 'localidad_id', 'colonia', 'asentamiento_id', 'solicitud_alta_id', 'tipo_vialidad_id', 'calle',
  'numero_exterior', 'numero_interior',
] as const;
export const LLAVES_GEOLOCALIZACION = ['latitud', 'longitud', 'precision_metros', 'origen_ubicacion'] as const;

/** geografia.fn_solicitud_crear(p_datos) */
export interface SolicitudAltaCaptura {
  pais_id: number;
  estado_id: number;
  municipio_id: number;
  localidad_id?: number | null;
  codigo_postal: string;
  nombre: string;
  tipo_asentamiento_id?: number | null;
  ciudad_localidad?: string | null;
  justificacion?: string | null;
}
export interface ResultadoSolicitud {
  ok: boolean;
  id?: number;
  situacion?: SituacionSolicitud;
  repetida?: boolean;
  motivo?: 'YA_EXISTE' | 'CONFLICTO_CONCURRENCIA';
  asentamiento_id?: number;
}

// ── Administración (solo administradores de Saurix) ─────────────────────────────────

export type CatalogoGeo =
  | 'pais'
  | 'estado'
  | 'municipio'
  | 'ciudad'
  | 'localidad'
  | 'codigo_postal'
  | 'asentamiento'
  | 'tipo_asentamiento'
  | 'tipo_vialidad'
  | 'solicitud'
  | 'version';

export interface FiltrosAdminGeo {
  texto?: string;
  situacion?: string;
  origen?: OrigenRegistro;
  pais_id?: number;
  estado_id?: number;
  municipio_id?: number;
  codigo_postal?: string;
  /** 91.4.3.2: solo asentamientos sin código postal (principal ni relacionado). */
  sin_cp?: boolean;
  empresa_id?: number;
  fecha_desde?: string;
  fecha_hasta?: string;
  /** Estabilización 002: solo registros con corrección administrativa vigente o en conflicto con una versión oficial. */
  correccion?: 'corregido' | 'conflicto';
}

/** Fila genérica de geografia.fn_admin_buscar: las columnas dependen del catálogo. */
export interface FilaAdminGeo {
  id: number;
  clave: string | null;
  nombre: string | null;
  origen?: OrigenRegistro;
  situacion: string;
  fecha_creacion: string;
  fecha_modificacion: string | null;
  [columna: string]: unknown;
}

export interface PaginaAdminGeo {
  total_filas: number;
  filas: FilaAdminGeo[];
  /** 91.4.3.2: true solo si no hubo coincidencias y la tabla base no tiene ningún registro. */
  catalogo_vacio?: boolean;
}

export type AccionSolicitud = 'en_revision' | 'aprobar' | 'rechazar' | 'vincular' | 'duplicada';

export type FuenteCatalogo = 'SEPOMEX_CP' | 'INEGI_AGEE' | 'INEGI_AGEM' | 'INEGI_LOC' | 'INEGI_ASEN';

export interface MetaCarga {
  fuente: FuenteCatalogo;
  descripcion: string;
  url_fuente: string;
  fecha_oficial: string | null;
  archivo_nombre: string;
  sha256: string;
  codificacion: 'latin1' | 'utf8';
  alcance: 'nacional' | 'parcial';
  registros_archivo: number;
}

export interface ResultadoCargaIniciar {
  ok: boolean;
  id: number;
  estado: 'cargando' | 'validada' | 'aplicando' | 'aplicada' | 'cancelada';
  registros_cargados: number;
  repetida: boolean;
}

export interface ResumenValidacion {
  filas: number;
  errores: number;
  nuevos?: number;
  sin_cambios?: number;
  cambios_nombre?: number;
  reactivados?: number;
  retirados?: number;
  duplicados_en_archivo?: number;
  complementarios_equivalentes?: number;
  sin_estado?: number;
  sin_municipio?: number;
  estados?: number;
  municipios?: number;
  codigos_postales?: number;
  ejemplo_errores?: Record<string, string>[];
}

export interface ResultadoAplicar {
  ok: boolean;
  estado: string;
  pendientes?: string[];
  estado_aplicado?: string;
  afectados?: number;
  retirados?: number;
  sin_cambios?: boolean;
}

// ── Mandato 91.4.3 ────────────────────────────────────────────────────────────────────

/** Versión oficial de procedencia de un registro (geografia.fn_admin_detalle). */
export interface VersionProcedencia {
  id: number;
  fuente: FuenteCatalogo;
  descripcion: string | null;
  url_fuente: string | null;
  fecha_oficial: string | null;
  fecha_aplicacion: string | null;
  sha256: string | null;
}

/** Detalle de solo lectura de un registro de catálogo, con su versión de procedencia. */
// ── Estabilización 002 · edición administrativa de catálogos (script 181) ─────────────────────────────────────────

/** Respuesta de fn_admin_editar / fn_admin_situacion / fn_admin_restaurar / fn_admin_asignar_cp. */
export interface ResultadoEdicionGeo {
  ok: boolean;
  id?: number;
  cambios?: number;
  version?: string;
  motivo?: 'CONFLICTO_CONCURRENCIA' | string;
  codigo?: string;
  asentamientos_con_cp?: number;
  dependencias?: DependenciasGeo;
}

/** Impacto de modificar o inactivar un registro (solo conteos; nunca datos de clientes ni de empresas). */
export interface DependenciasGeo {
  clientes_fiscales?: number;
  domicilios_adicionales?: number;
  solicitudes?: number;
  estados_vigentes?: number;
  municipios_vigentes?: number;
  localidades_vigentes?: number;
  asentamientos_vigentes?: number;
}

export interface CorreccionGeo {
  id: number;
  campo: string;
  valor_original: unknown;
  valor_corregido: unknown;
  valor_efectivo: unknown;
  estado: 'vigente' | 'conflicto';
  motivo: string;
  valor_oficial_nuevo: unknown;
  version_origen: string | null;
  version_conflicto: string | null;
  fecha: string;
}

export interface CorreccionesRegistroGeo {
  origen: OrigenRegistro;
  correcciones: CorreccionGeo[];
  version: string;
}

export interface CambioAdminGeo {
  id: number;
  operacion: string;
  campo: string | null;
  valor_anterior: unknown;
  valor_nuevo: unknown;
  motivo: string | null;
  origen_registro: string | null;
  procedencia: string | null;
  version_id: number | null;
  usuario_id: number | null;
  usuario: string | null;
  fecha: string;
}

export interface CpAsentamientoGeo {
  codigo_postal_id: number;
  codigo: string;
  principal: boolean;
  origen: OrigenRegistro;
  manual: boolean;
  fuente?: string | null;
  referencia?: string | null;
  asentamientos: number;
}

export interface CpsDeAsentamientoGeo {
  asentamiento_id: number;
  origen: OrigenRegistro;
  codigos: CpAsentamientoGeo[];
  version: string;
}

export interface DetalleAdminGeo {
  id: number;
  clave_oficial?: string | null;
  clave_interna?: string | null;
  nombre?: string | null;
  origen?: OrigenRegistro;
  situacion: string;
  version: VersionProcedencia | null;
  [columna: string]: unknown;
}

/** Resultado de geografia.fn_tipos_asentamiento_predeterminados (D-73). */
export interface ResultadoPredeterminados {
  ok: boolean;
  nuevos: number;
  existentes: number;
  omitidos: number;
  errores: number;
  detalle: { nombre: string; resultado: string }[];
}

/** Resultado de la vinculación automática de domicilios al resolver una solicitud (D-74). */
export interface ResultadoVinculacion {
  domicilios: number;
  fiscales: number;
  requieren_revision: number;
  inactivos: number;
}
