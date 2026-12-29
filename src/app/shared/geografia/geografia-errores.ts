/**
 * Mandato 91.4.2 — textos de los errores controlados del sistema central de domicilios
 * (esquema `geografia` y trigger de domicilios). Los reutiliza cualquier módulo que guarde
 * domicilios (Clientes hoy; Proveedores, Empresas, Servicios… después).
 */
export const MENSAJES_GEO: Record<string, string> = {
  NO_AUTENTICADO: 'Tu sesión terminó. Vuelve a iniciar sesión.',
  PAIS_REQUERIDO: 'Selecciona el país.',
  PAIS_INVALIDO: 'El país no existe en el catálogo.',
  PAIS_NO_CORRESPONDE: 'El asentamiento no pertenece al país elegido.',
  CP_INVALIDO: 'El código postal no tiene el formato del país (México: 5 dígitos).',
  CP_NO_CORRESPONDE: 'La colonia elegida no pertenece a ese código postal. Vuelve a buscar el código postal.',
  ESTADO_REQUERIDO: 'Selecciona el estado.',
  ESTADO_NO_CORRESPONDE: 'El estado no corresponde al país elegido.',
  MUNICIPIO_REQUERIDO: 'Selecciona el municipio.',
  MUNICIPIO_NO_CORRESPONDE: 'El municipio no corresponde al estado elegido.',
  CIUDAD_NO_CORRESPONDE: 'La ciudad no corresponde a la ubicación elegida.',
  LOCALIDAD_NO_CORRESPONDE: 'La localidad no corresponde al municipio elegido.',
  ASENTAMIENTO_INVALIDO: 'La colonia o asentamiento ya no existe en el catálogo.',
  ASENTAMIENTO_NO_VIGENTE: 'La colonia elegida ya no está vigente en el catálogo. Busca de nuevo el código postal.',
  ASENTAMIENTO_NO_CORRESPONDE: 'El asentamiento debe ser vigente, del mismo municipio y código postal.',
  TIPO_VIALIDAD_INVALIDO: 'El tipo de vialidad no está vigente.',
  SOLICITUD_INVALIDA: 'La solicitud de alta no existe o no pertenece a tu empresa.',
  SOLICITUD_NO_CORRESPONDE: 'El domicilio no coincide con la solicitud de alta (municipio o código postal).',
  SOLICITUD_NO_ENCONTRADA: 'La solicitud ya no existe.',
  SOLICITUD_CERRADA: 'La solicitud ya fue resuelta.',
  YA_EXISTE: 'Ya existe un asentamiento vigente equivalente.',
  TEXTO_CORTO: 'Escribe al menos 3 caracteres.',
  SIN_PERMISO: 'No tienes permiso para esta operación.',
  ORIGEN_UBICACION_RESERVADO: 'La geocodificación por proveedor externo no está habilitada.',
  REGISTRO_OFICIAL: 'Los registros oficiales solo cambian con una versión oficial del catálogo.',
  REGISTRO_DERIVADO: 'Los códigos postales complementarios se crean junto con su asentamiento.',
  REGISTRO_NO_ENCONTRADO: 'El registro ya no existe.',
  CATALOGO_INVALIDO: 'Catálogo no válido.',
  SITUACION_INVALIDA: 'Situación no válida.',
  ACCION_INVALIDA: 'Acción no válida.',
  FUENTE_BLOQUEADA: 'La importación de esta fuente está bloqueada hasta autorizar sus condiciones de uso.',
  FUENTE_NO_SOPORTADA: 'Fuente de catálogo no soportada.',
  CARGA_EN_CURSO: 'Hay una carga abierta de esta fuente: termínala o cancélala.',
  CARGA_INCOMPLETA: 'La carga está incompleta; vuelve a seleccionar el archivo para continuar.',
  LOTE_INVALIDO: 'Lote no válido (máximo 5 000 filas).',
  VERSION_NO_ENCONTRADA: 'La versión ya no existe.',
  VERSION_CERRADA: 'La versión ya no admite cambios.',
  VERSION_NO_VALIDADA: 'Valida la versión antes de aplicarla.',
  VERSION_CON_ERRORES: 'La versión tiene errores; corrige el archivo.',
  VERSION_NO_CANCELABLE: 'La versión ya se aplicó total o parcialmente; no se puede cancelar.',
  FALTA_PAIS_MX: 'Falta el país México en el catálogo de países.',
  // Estabilización 002 (script 181)
  CAMPO_OBLIGATORIO: 'Falta un dato obligatorio (motivo, nombre o procedencia).',
  CAMPO_NO_EDITABLE: 'Ese dato está protegido: las claves oficiales y los identificadores no se editan.',
  VALOR_INVALIDO: 'Uno de los valores no es válido para este catálogo.',
  TIPO_ASENTAMIENTO_INVALIDO: 'El tipo de asentamiento no está vigente.',
  DUPLICADO: 'Ya existe otro registro vigente con ese nombre en el mismo ámbito.',
  REGISTRO_PROTEGIDO: 'Este registro está protegido y no se puede inactivar.',
  SITUACION_NO_REACTIVABLE: 'Solo se reactivan registros inactivos.',
  SIN_CORRECCION: 'El campo ya no tiene una corrección vigente.',
  SIN_CONFLICTO: 'El conflicto ya se resolvió.',
  CP_NO_EXISTE: 'Ese código postal no está en el catálogo. Regístralo primero en Códigos postales como complementario.',
  CP_NO_CORRESPONDE_ESTADO: 'Según el catálogo, ese código postal pertenece a otra entidad federativa.',
  SIN_RELACION: 'El asentamiento no tiene ese código postal.',
  ASENTAMIENTO_INACTIVO: 'El asentamiento está inactivo; reactívalo antes de asignarle un código postal.',
  PAGINACION_INVALIDA: 'Paginación no válida.',
};

export function mensajeErrorGeo(error: unknown): string {
  const e = error as { code?: string; message?: string } | null;
  const mensaje = e?.message ?? '';
  if (/Failed to fetch|NetworkError|fetch failed|^Sin conexión/i.test(mensaje)) return 'Sin conexión con el servidor. Revisa tu conexión e inténtalo de nuevo.';
  if (e?.code === 'PGRST106' || e?.code === 'PGRST202' || e?.code === '42883') {
    return 'El servidor todavía no tiene habilitado el catálogo geográfico.';
  }
  if (e?.code === '42501' && !/^[A-Z_]{3,}/.test(mensaje)) return 'No tienes permiso para esta operación.';
  if (e?.code === '23505') return 'Ya existe un registro equivalente.';
  const m = /^([A-Z][A-Z0-9_]{2,})\b/.exec(mensaje);
  if (m && MENSAJES_GEO[m[1]]) return MENSAJES_GEO[m[1]];
  return mensaje || 'Ocurrió un error inesperado.';
}
