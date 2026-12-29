import { OrigenUbicacion, SituacionSolicitud } from '../../../shared/geografia/geografia.models';
/**
 * Mandato 91.4 — Modelos del módulo Clientes.
 *
 * Reflejan EXACTAMENTE los contratos de las funciones del esquema `clientes`
 * implementadas en el Mandato 91.3 (y ajustadas por el script 70 del 91.4).
 * Los nombres van en snake_case porque así los devuelve PostgREST: este
 * módulo no pasa por el mapeo camelCase de DataClientService.
 */

// ── Catálogos ──────────────────────────────────────────────────────────────

export type ClaveCatalogo = 'tipo_cliente' | 'clasificacion' | 'origen' | 'tipo_domicilio' | 'tipo_contacto';

export const FINALIDADES_DOMICILIO = [
  'particular',
  'fiscal',
  'entrega',
  'comercial',
  'cobranza',
  'sucursal',
  'servicio',
  'otro',
] as const;
export type FinalidadDomicilio = (typeof FINALIDADES_DOMICILIO)[number];

export interface CatalogoFila {
  id: number;
  clave: string;
  nombre: string;
  descripcion: string | null;
  orden: number;
  activo: boolean;
  /** Solo tipo_domicilio. */
  finalidad?: FinalidadDomicilio;
}

export type CatalogoCaptura = Omit<CatalogoFila, 'id'> & { id?: number };

/** Opción mínima de un catálogo para selects de captura. */
export interface OpcionCatalogo {
  id: number;
  nombre: string;
  activo: boolean;
  finalidad?: FinalidadDomicilio;
}

export interface ResultadoCargaPredeterminados {
  [catalogo: string]: { insertados: number; existentes: number };
}

// ── Búsqueda ─────────────────────────────────────────────────────────────────

export type EstadoFiltro = 'activos' | 'inactivos' | 'todos';

/** Lista blanca de `fn_clientes_buscar` (p_orden). */
export const ORDENES_BUSQUEDA = [
  'clave',
  'nombre',
  'razon_social',
  'rfc',
  'telefono',
  'correo',
  'fecha_creacion',
  'tipo_persona',
  'activo',
] as const;
export type OrdenBusqueda = (typeof ORDENES_BUSQUEDA)[number];

/** Lista blanca de `fn_clientes_exportar_lote` (keyset). */
export const ORDENES_EXPORTACION = ['clave', 'nombre', 'fecha_creacion', 'id'] as const;
export type OrdenExportacion = (typeof ORDENES_EXPORTACION)[number];

/** Claves admitidas en `p_filtros` (solo se envían las aplicadas). */
export interface FiltrosClientes {
  estado?: EstadoFiltro;
  clave?: string;
  nombre?: string;
  rfc?: string;
  telefono?: string;
  correo?: string;
  tipo_persona?: 'fisica' | 'moral';
  es_extranjero?: boolean;
  con_rfc?: boolean;
  tipo_cliente_id?: number;
  clasificacion_id?: number;
  origen_id?: number;
  responsable_usuario_id?: number;
  vendedor_usuario_id?: number;
  /** {clave_campo: valor} — máx. 5, solo campos filtrables. */
  campos?: Record<string, ValorCampo>;
}

export interface ConsultaClientes {
  texto: string | null;
  filtros: FiltrosClientes;
  orden: OrdenBusqueda;
  desc: boolean;
}

export interface ClienteListado {
  id: number;
  clave: string;
  nombre: string;
  razon_social: string | null;
  rfc: string | null;
  tipo_persona: 'fisica' | 'moral' | null;
  telefono: string | null;
  correo: string | null;
  activo: boolean;
  es_generico: boolean;
  tipo_cliente: string | null;
  clasificacion: string | null;
  origen: string | null;
  responsable_usuario_id: number | null;
  campos_grid: Record<string, ValorCampo> | null;
  version: string;
  total_filas: number;
}

export interface PaginaClientes {
  filas: ClienteListado[];
  total: number;
}

export interface ClienteExportado {
  id: number;
  clave: string;
  nombre: string;
  razon_social: string | null;
  rfc: string | null;
  tipo_persona: string | null;
  es_extranjero: boolean;
  id_fiscal_extranjero: string | null;
  regimen_fiscal_clave: string | null;
  uso_cfdi_clave: string | null;
  correo_facturacion: string | null;
  telefono: string | null;
  correo: string | null;
  pais: string | null;
  codigo_postal: string | null;
  estado: string | null;
  municipio: string | null;
  localidad: string | null;
  colonia: string | null;
  calle: string | null;
  numero_exterior: string | null;
  numero_interior: string | null;
  tipo_cliente_id: number | null;
  clasificacion_id: number | null;
  origen_id: number | null;
  responsable_usuario_id: number | null;
  campos: Record<string, ValorCampo> | null;
  activo: boolean;
  fecha_creacion: string;
}

export interface LoteExportacion {
  filas: ClienteExportado[];
  cursor: { valor: string | number; id: number } | null;
  fin: boolean;
}

// ── Duplicados ───────────────────────────────────────────────────────────────

export type MotivoCoincidencia = 'clave' | 'rfc' | 'telefono' | 'correo' | 'nombre' | 'nombre_similar' | 'id_fiscal';

export interface Coincidencia {
  id: number;
  clave: string;
  nombre: string;
  rfc: string | null;
  telefono: string | null;
  correo: string | null;
  activo: boolean;
  motivos: MotivoCoincidencia[];
}

export interface ResultadoDuplicados {
  confirmados: Coincidencia[];
  posibles: Coincidencia[];
  legitimos: Coincidencia[];
  total: number;
}

// ── Captura ─────────────────────────────────────────────────────────────────

export type ValorCampo = string | number | boolean | string[] | null;

export interface DomicilioCaptura {
  id?: number;
  tipo_domicilio_id: number;
  etiqueta?: string | null;
  calle?: string | null;
  numero_exterior?: string | null;
  numero_interior?: string | null;
  colonia?: string | null;
  codigo_postal?: string | null;
  localidad?: string | null;
  municipio?: string | null;
  estado?: string | null;
  pais?: string | null;
  referencias?: string | null;
  latitud?: number | null;
  longitud?: number | null;
  es_principal?: boolean;
  // Mandato 91.4.2 — vínculo con el catálogo geográfico central y geolocalización (script 91).
  pais_id?: number | null;
  estado_id?: number | null;
  municipio_id?: number | null;
  ciudad?: string | null;
  ciudad_id?: number | null;
  localidad_id?: number | null;
  asentamiento_id?: number | null;
  solicitud_alta_id?: number | null;
  tipo_vialidad_id?: number | null;
  precision_metros?: number | null;
  origen_ubicacion?: OrigenUbicacion | null;
  /** Solo lectura (servidor). */
  asentamiento_provisional?: boolean;
  solicitud_situacion?: SituacionSolicitud | null;
  fecha_geolocalizacion?: string | null;
  tipo_vialidad?: string | null;
}

export interface ContactoCaptura {
  id?: number;
  tipo_contacto_id: number;
  nombre: string;
  puesto?: string | null;
  telefono?: string | null;
  pais?: string | null;
  correo?: string | null;
  es_principal?: boolean;
  recibe_facturas?: boolean;
  autorizado_entrega?: boolean;
  notas?: string | null;
}

/** Claves aceptadas por `fn_cliente_alta` / `fn_cliente_actualizar` (p_datos). */
export interface DatosCliente {
  nombre?: string;
  rfc?: string | null;
  es_extranjero?: boolean;
  tipo_persona?: 'fisica' | 'moral' | null;
  razon_social?: string | null;
  regimen_fiscal_clave?: string | null;
  uso_cfdi_clave?: string | null;
  correo_facturacion?: string | null;
  id_fiscal_extranjero?: string | null;
  pais?: string | null;
  codigo_postal?: string | null;
  colonia?: string | null;
  calle?: string | null;
  numero_exterior?: string | null;
  numero_interior?: string | null;
  estado?: string | null;
  municipio?: string | null;
  localidad?: string | null;
  correo?: string | null;
  telefono?: string | null;
  lista_precio_predeterminada_id?: number | null;
  dias_credito?: number | null;
  tipo_cliente_id?: number | null;
  clasificacion_id?: number | null;
  origen_id?: number | null;
  responsable_usuario_id?: number | null;
  vendedor_usuario_id?: number | null;
  campos?: Record<string, ValorCampo>;
  domicilios?: DomicilioCaptura[];
  contactos?: ContactoCaptura[];
  nota?: string | null;
}

export type MotivoNoGuardado = 'REQUIERE_CONFIRMACION' | 'DUPLICADO_CONFIRMADO' | 'CONFLICTO_CONCURRENCIA';

export interface AdvertenciaFiscal {
  codigo: string;
  mensaje: string;
}

export interface ResultadoGuardado {
  ok: boolean;
  id?: number;
  clave?: string;
  nombre?: string;
  repetida?: boolean;
  version?: string;
  version_actual?: string;
  motivo?: MotivoNoGuardado;
  coincidencias?: ResultadoDuplicados;
  advertencias?: ResultadoDuplicados | null;
  advertencias_fiscales?: (AdvertenciaFiscal | string)[];
}

/** Respuesta de fn_domicilio_* / fn_contacto_* (91.4.1). `version` = fecha_modificacion ?? fecha_creacion. */
export interface ResultadoEscrituraSeccion {
  ok: boolean;
  id?: number;
  version?: string;
  version_actual?: string;
  sin_cambios?: boolean;
  motivo?: 'CONFLICTO_CONCURRENCIA';
}

export interface ResultadoSimple {
  ok: boolean;
  id: number;
  sin_cambios?: boolean;
  ya_existia?: boolean;
}

// ── Ficha ───────────────────────────────────────────────────────────────────

export type SeccionFicha = 'general' | 'fiscal' | 'domicilios' | 'contactos' | 'notas' | 'documentos' | 'campos' | 'ventas';

export interface CampoInformacionAdicional {
  clave: string;
  nombre: string;
  tipo: TipoCampo;
  ayuda: string | null;
  obligatorio: boolean;
  opciones: OpcionCampo[];
  valor: ValorCampo;
}

export interface FichaGeneral {
  id: number;
  clave: string;
  nombre: string;
  telefono: string | null;
  correo: string | null;
  activo: boolean;
  es_generico: boolean;
  version: string;
  fecha_creacion: string;
  fecha_inactivacion: string | null;
  motivo_inactivacion: string | null;
  licencia_clientes: boolean;
  /** 023 (script 192); ausente con el servidor anterior. */
  dias_credito?: number | null;
  tipo_cliente?: string | null;
  tipo_cliente_id?: number | null;
  clasificacion?: string | null;
  clasificacion_id?: number | null;
  origen?: string | null;
  origen_id?: number | null;
  responsable_usuario_id?: number | null;
  vendedor_usuario_id?: number | null;
  informacion_adicional?: CampoInformacionAdicional[];
}

export interface DomicilioFiscal {
  pais: string | null;
  calle: string | null;
  estado: string | null;
  colonia: string | null;
  localidad: string | null;
  municipio: string | null;
  codigo_postal: string | null;
  numero_exterior: string | null;
  numero_interior: string | null;
  // Mandato 91.4.2 (script 91): vínculo geográfico del domicilio fiscal (sin geolocalización).
  pais_id?: number | null;
  estado_id?: number | null;
  municipio_id?: number | null;
  ciudad?: string | null;
  ciudad_id?: number | null;
  localidad_id?: number | null;
  asentamiento_id?: number | null;
  tipo_vialidad_id?: number | null;
  tipo_vialidad?: string | null;
  solicitud_alta_id?: number | null;
  asentamiento_provisional?: boolean;
  solicitud_situacion?: SituacionSolicitud | null;
  // Mandato 91.4.3.3 (D-85, script 130): ubicación del domicilio fiscal en el núcleo.
  latitud?: number | null;
  longitud?: number | null;
  precision_metros?: number | null;
  origen_ubicacion?: 'gps' | 'manual' | 'proveedor' | null;
  fecha_geolocalizacion?: string | null;
  usuario_geolocalizacion_id?: number | null;
}

export interface FichaFiscal {
  rfc: string | null;
  version: string;
  razon_social: string | null;
  tipo_persona: 'fisica' | 'moral' | null;
  es_extranjero: boolean;
  regimen_fiscal: string | null;
  regimen_fiscal_clave: string | null;
  uso_cfdi_clave: string | null;
  /** Descripción del uso (script 182); ausente con el servidor anterior. */
  uso_cfdi?: string | null;
  correo_facturacion: string | null;
  id_fiscal_extranjero: string | null;
  domicilio_fiscal: DomicilioFiscal;
}

export interface Domicilio extends Required<Omit<DomicilioCaptura, 'id'>> {
  id: number;
  cliente_id: number;
  finalidad: FinalidadDomicilio;
  tipo_domicilio: string;
  activo: boolean;
  fecha_creacion: string;
  fecha_modificacion: string | null;
}

export interface FichaDomicilios {
  fiscal: DomicilioFiscal;
  adicionales: Domicilio[];
}

export interface Contacto {
  id: number;
  cliente_id: number;
  tipo_contacto_id: number;
  tipo_contacto: string;
  nombre: string;
  puesto: string | null;
  telefono: string | null;
  pais: string | null;
  correo: string | null;
  es_principal: boolean;
  recibe_facturas: boolean;
  autorizado_entrega: boolean;
  notas: string | null;
  activo: boolean;
  fecha_creacion: string;
  fecha_modificacion: string | null;
}

export interface Nota {
  id: number;
  cliente_id: number;
  texto: string;
  fijada: boolean;
  activo: boolean;
  creado_por: number | null;
  fecha_creacion: string;
  fecha_modificacion: string | null;
}

export interface FichaNotas {
  notas: Nota[];
  total: number;
}

export interface DocumentoCliente {
  id: number;
  nombre_archivo: string;
  tipo_mime: string;
  tamano_bytes: number;
  categoria: string | null;
  descripcion: string | null;
  estado: 'pendiente' | 'disponible' | 'incompleto' | 'eliminacion_pendiente' | 'eliminado';
  fecha_creacion: string;
}

export interface FichaDocumentos {
  documentos: DocumentoCliente[];
}

/** Mandato 91.4.3.4 — fila del grid de documentos (`clientes.fn_documentos_buscar`). Solo metadatos: el archivo
 *  nunca se descarga para pintar el grid. */
export interface DocumentoFila extends DocumentoCliente {
  usuario: string | null;
  /** Solo para el autor o quien puede recuperar, cuando la validación rechazó el archivo. */
  motivo_validacion: string | null;
  puede_eliminar: boolean;
}

export interface PaginaDocumentos {
  total: number;
  filas: DocumentoFila[];
}

export type OrdenDocumentos = 'fecha' | 'nombre' | 'tamano' | 'tipo';
export const TIPOS_DOCUMENTO = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export type TipoDocumento = (typeof TIPOS_DOCUMENTO)[number];
/** Debe coincidir con el límite del servidor (script 142) y del bucket. */
export const TAMANO_MAXIMO_DOCUMENTO = 10 * 1024 * 1024;

export interface DocumentoPreparado {
  ok: boolean;
  id: number;
  bucket: string;
  ruta: string;
  estado: string;
  repetida: boolean;
}

export interface ResultadoValidacionDocumento {
  ok: boolean;
  estado: 'disponible' | 'incompleto' | string;
  motivo?: string;
  repetida?: boolean;
}

export interface FichaVentas {
  lista_precio: string | null;
  lista_precio_predeterminada_id: number | null;
  puntos_acumulados: number;
  saldo_pendiente: number;
  /** devuelto: 91.4.3.12 (H-06), lo calcula la ficha en el navegador (no viene del servidor). */
  ultimas_ventas: { id: number; folio: string; fecha: string; total: number; estado: string; devuelto?: number }[];
  ultimas_cotizaciones: { id: number; folio: string; fecha: string; total: number; estado: string }[];
}

// ── Campos personalizados ────────────────────────────────────────────────────

export const TIPOS_CAMPO = [
  'texto',
  'texto_largo',
  'entero',
  'decimal',
  'fecha',
  'lista',
  'lista_multiple',
  'booleano',
  'url',
  'correo',
  'telefono',
] as const;
export type TipoCampo = (typeof TIPOS_CAMPO)[number];

export const ETIQUETAS_TIPO_CAMPO: Record<TipoCampo, string> = {
  texto: 'Texto corto',
  texto_largo: 'Texto largo',
  entero: 'Número entero',
  decimal: 'Número decimal',
  fecha: 'Fecha',
  lista: 'Selección única',
  lista_multiple: 'Selección múltiple',
  booleano: 'Sí/No',
  url: 'URL',
  correo: 'Correo electrónico',
  telefono: 'Teléfono',
};

/** Cambios de tipo que el servidor admite cuando ya hay valores guardados. */
export const CAMBIOS_TIPO_SEGUROS: ReadonlyArray<[TipoCampo, TipoCampo]> = [
  ['texto', 'texto_largo'],
  ['entero', 'decimal'],
  ['lista', 'texto'],
  ['url', 'texto'],
];

export type AlcanceCampo = 'cliente' | 'prospecto' | 'ambos';

export interface OpcionCampo {
  valor: string;
  etiqueta: string;
  activo?: boolean;
}

export interface CampoPersonalizado {
  id: number;
  clave: string;
  nombre: string;
  descripcion: string | null;
  ayuda: string | null;
  tipo: TipoCampo;
  alcance: AlcanceCampo;
  obligatorio: boolean;
  orden: number;
  valor_predeterminado: ValorCampo;
  visible_ficha: boolean;
  visible_grid: boolean;
  filtrable: boolean;
  opciones: OpcionCampo[];
  activo: boolean;
}

export const LIMITES_CAMPOS = { activos: 50, grid: 5, filtros: 5, opciones: 100 } as const;

// ── Parámetros generales ─────────────────────────────────────────────────────

export const PERFILES = ['Comercio', 'Taller', 'Distribuidor', 'Servicios', 'Emprendedor', 'Personalizado'] as const;
export type PerfilEmpresa = (typeof PERFILES)[number];

export const CAMPOS_OBLIGATORIOS_PERMITIDOS = [
  'nombre',
  'telefono',
  'correo',
  'rfc',
  'razon_social',
  'tipo_persona',
  'regimen_fiscal_clave',
  'codigo_postal',
  'uso_cfdi_clave',
  'correo_facturacion',
  'tipo_cliente_id',
  'clasificacion_id',
  'origen_id',
  'responsable_usuario_id',
] as const;
export type CampoObligatorio = (typeof CAMPOS_OBLIGATORIOS_PERMITIDOS)[number];

export const ETIQUETAS_CAMPO_OBLIGATORIO: Record<CampoObligatorio, string> = {
  nombre: 'Nombre',
  telefono: 'Teléfono',
  correo: 'Correo electrónico',
  rfc: 'RFC',
  razon_social: 'Razón social',
  tipo_persona: 'Tipo de persona',
  regimen_fiscal_clave: 'Régimen fiscal',
  codigo_postal: 'Código postal fiscal',
  uso_cfdi_clave: 'Uso de CFDI',
  correo_facturacion: 'Correo de facturación',
  tipo_cliente_id: 'Tipo de cliente',
  clasificacion_id: 'Clasificación',
  origen_id: 'Origen',
  responsable_usuario_id: 'Responsable',
};

export interface ParametrosGenerales {
  id: number;
  perfil: PerfilEmpresa;
  alta_rapida_habilitada: boolean;
  responsable_predeterminado_usuario_id: number | null;
  notas_habilitadas: boolean;
  clave_prefijo: string;
  clave_longitud: number;
  duplicados_rfc: 'bloquear' | 'advertir';
  duplicados_nombre: 'advertir' | 'ignorar';
  duplicados_telefono: 'advertir' | 'ignorar';
  duplicados_correo: 'advertir' | 'ignorar';
  campos_obligatorios: CampoObligatorio[];
  fecha_creacion: string;
  fecha_modificacion: string | null;
}

export type ParametrosCaptura = Partial<
  Pick<
    ParametrosGenerales,
    | 'alta_rapida_habilitada'
    | 'responsable_predeterminado_usuario_id'
    | 'notas_habilitadas'
    | 'clave_prefijo'
    | 'clave_longitud'
    | 'duplicados_rfc'
    | 'duplicados_nombre'
    | 'duplicados_telefono'
    | 'duplicados_correo'
    | 'campos_obligatorios'
  >
>;

export interface ResultadoPerfil {
  ok: boolean;
  perfil: PerfilEmpresa;
  aplicado: string[];
  no_sobrescrito: boolean;
  catalogos_sugeridos: ClaveCatalogo[];
  nota: string;
}

/** `fn_perfil_vista_previa` (script 71): no escribe nada. */
export interface VistaPreviaPerfil {
  perfil: PerfilEmpresa;
  perfil_actual: PerfilEmpresa;
  campos_obligatorios_actuales: CampoObligatorio[];
  campos_obligatorios_nuevos: CampoObligatorio[];
  cambia_obligatorios: boolean;
  requiere_confirmacion: boolean;
  catalogos_sugeridos: ClaveCatalogo[];
  nota: string;
}

// ── Otros ───────────────────────────────────────────────────────────────────

export interface UsuarioOpcion {
  id: number;
  nombre: string;
}

export type { RegimenFiscalOpcion, UsoCfdiOpcion } from '../../../shared/fiscal/catalogo-fiscal.models';
