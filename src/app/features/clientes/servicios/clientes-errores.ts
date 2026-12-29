/**
 * Mandato 91.4 — Traducción de los errores controlados del esquema `clientes`.
 *
 * Las funciones del servidor lanzan excepciones cuyo mensaje empieza con un
 * CÓDIGO de negocio (p.ej. "RFC_DUPLICADO: …"). Aquí se convierten en textos
 * comprensibles; si el código no está en la tabla se muestra el detalle que
 * mandó el servidor (nunca se inventa un motivo).
 */
import { MENSAJES_GEO } from '../../../shared/geografia/geografia-errores';

const MENSAJES: Record<string, string> = {
  REGIMEN_NO_COMPATIBLE: 'El régimen fiscal no corresponde al tipo de persona según el SAT. Elige otro o corrige el tipo de persona',
  USO_CFDI_NO_COMPATIBLE: 'El uso de CFDI no es compatible con el régimen fiscal y el tipo de persona. Elige uno de la lista',
  ...MENSAJES_GEO,
  SIN_SESION: 'Tu sesión terminó. Vuelve a iniciar sesión.',
  USUARIO_INACTIVO: 'Tu usuario está inactivo o fuera de vigencia.',
  EMPRESA_INACTIVA: 'La empresa está inactiva.',
  SIN_LICENCIA: 'Tu empresa no tiene contratado un módulo que permita usar el catálogo de clientes.',
  SIN_LICENCIA_CLIENTES: 'Esta función requiere el módulo Clientes.',
  SIN_LICENCIA_VENTAS: 'Esta información requiere el módulo Ventas.',
  SIN_PERMISO: 'Solo un administrador puede realizar esta acción.',
  NOMBRE_REQUERIDO: 'El nombre es obligatorio.',
  CAMPO_OBLIGATORIO: 'Falta un dato obligatorio',
  CAMPO_NO_PERMITIDO: 'Se envió un dato que no está permitido.',
  RFC_INVALIDO: 'El RFC no tiene un formato válido.',
  RFC_TIPO_PERSONA: 'El RFC no corresponde al tipo de persona (12 caracteres moral, 13 física).',
  RFC_DUPLICADO: 'Ya existe otro cliente con ese RFC.',
  CORREO_INVALIDO: 'El correo electrónico no es válido.',
  TELEFONO_INVALIDO: 'El teléfono no es válido.',
  CODIGO_POSTAL_INVALIDO: 'El código postal no es válido.',
  USO_CFDI_INVALIDO: 'El uso de CFDI no es válido para este cliente.',
  CATALOGO_INACTIVO: 'Elegiste un valor de catálogo que está inactivo.',
  DOMICILIO_FISCAL_EN_NUCLEO: 'El domicilio fiscal se captura en la pestaña Domicilio fiscal.',
  RESPONSABLE_INVALIDO: 'El responsable elegido no es un usuario vigente de tu empresa.',
  CAMPO_DESCONOCIDO: 'Un campo personalizado ya no existe.',
  CAMPO_VALOR_INVALIDO: 'Un campo personalizado tiene un valor no válido',
  CAMPO_INACTIVO: 'Un campo personalizado está inactivo y no admite cambios.',
  CLIENTE_NO_ENCONTRADO: 'El cliente no existe o no pertenece a tu empresa.',
  CLIENTE_INACTIVO: 'El cliente está inactivo; reactívalo antes de modificarlo.',
  CLIENTE_GENERICO_PROTEGIDO: '"Público en General" está protegido y no admite este cambio.',
  VERSION_REQUERIDA: 'Recarga el cliente antes de guardar.',
  MOTIVO_REQUERIDO: 'Escribe un motivo (mínimo 5 caracteres).',
  ALTA_RAPIDA_DESHABILITADA: 'El alta rápida está deshabilitada en Parámetros generales.',
  ORDEN_NO_PERMITIDO: 'No se puede ordenar por esa columna.',
  CANTIDAD_INVALIDA: 'Tamaño de página no válido.',
  DESDE_INVALIDO: 'Página no válida.',
  FILTRO_NO_PERMITIDO: 'Filtro no permitido.',
  FILTRO_ESTADO_INVALIDO: 'Estado no válido.',
  CAMPO_NO_FILTRABLE: 'Ese campo personalizado no está configurado como filtrable.',
  LIMITE_FILTROS_CAMPOS: 'Máximo 5 filtros de campos personalizados a la vez.',
  CURSOR_INVALIDO: 'La exportación se interrumpió; inténtalo de nuevo.',
  SECCION_INVALIDA: 'Sección no válida.',
  LIMITE_CAMPOS: 'Se alcanzó el máximo de 50 campos personalizados activos.',
  LIMITE_CAMPOS_GRID: 'Máximo 5 campos visibles en el grid.',
  LIMITE_CAMPOS_FILTRO: 'Máximo 5 campos filtrables.',
  OPCIONES_INVALIDAS: 'Cada opción requiere un valor y una etiqueta únicos (máx. 100 opciones).',
  OPCION_NO_ELIMINABLE: 'Las opciones existentes no se eliminan: desactívalas.',
  CAMBIO_TIPO_DESTRUCTIVO: 'El campo ya tiene valores; ese cambio de tipo perdería información.',
  CAMPO_CLAVE_INMUTABLE: 'La clave de un campo no se puede cambiar.',
  VALOR_PREDETERMINADO_INVALIDO: 'El valor predeterminado no corresponde al tipo del campo.',
  PERFIL_INVALIDO: 'Perfil no válido.',
  DOCUMENTOS_DESHABILITADOS: 'La carga de documentos todavía no está disponible.',
  FORMATO_NO_PERMITIDO: 'Formato no permitido. Solo se aceptan PDF, JPG y PNG, con la extensión que corresponde al archivo.',
  NOMBRE_ARCHIVO_INVALIDO: 'El nombre del archivo no es válido (evita dobles extensiones como «.exe.pdf»).',
  TAMANO_INVALIDO: 'El archivo está vacío o supera el máximo de 10 MB.',
  CUOTA_EXCEDIDA: 'No hay espacio de almacenamiento suficiente para este documento.',
  CAPACIDAD_PROYECTO_INSUFICIENTE: 'La capacidad general del servicio es temporalmente insuficiente. Intenta más tarde o avisa al administrador.',
  CAPACIDAD_INVALIDA: 'La capacidad debe ser de al menos 0.11 GB, o vacía para no controlar.',
  MARGEN_INVALIDO: 'El margen de seguridad debe ser menor que la capacidad.',
  CUOTA_INVALIDA: 'La capacidad debe estar entre 1 MB y 1 TB, o vacía para dejarla sin configurar.',
  EMPRESA_NO_ENCONTRADA: 'La empresa ya no existe.',
  CLAVE_OPERACION_REUTILIZADA: 'La operación ya se registró con otros datos. Vuelve a elegir el archivo.',
  LIMITE_PENDIENTES: 'Hay demasiadas cargas sin terminar. Espera a que concluyan o revísalas.',
  LIMITE_DOCUMENTOS: 'El cliente alcanzó el máximo de documentos.',
  DOCUMENTO_NO_ENCONTRADO: 'El documento ya no existe o no está disponible.',
  DOCUMENTO_NO_DISPONIBLE: 'El documento todavía no está disponible.',
  ORDEN_INVALIDO: 'No se puede ordenar por esa columna.',
  TIPO_INVALIDO: 'Tipo de archivo no válido.',
  TAMANO_EXCEDIDO: 'El archivo supera el máximo de 10 MB.',
  NO_AUTENTICADO: 'Tu sesión terminó. Vuelve a iniciar sesión.',
  ERROR_VALIDACION: 'No se pudo validar el archivo. Vuelve a intentarlo.',
  ERROR_REGISTRO: 'No se pudo registrar el resultado de la validación. Vuelve a intentarlo.',
  ARCHIVO_NO_ENCONTRADO: 'El archivo no llegó completo al servidor. Vuelve a intentarlo.',
  ESTADO_INVALIDO: 'El documento cambió de estado. Actualiza la lista.',
  ARCHIVO_AUN_EXISTE: 'El archivo todavía no se pudo retirar del almacenamiento. Vuelve a intentarlo.',
  CLAVE_INMUTABLE: 'La clave no se puede cambiar.',
  EMPRESA_INMUTABLE: 'No se puede cambiar la empresa de un registro.',
  PRINCIPAL_DUPLICADO: 'Ya existe un principal para ese tipo.',
  CONFLICTO_CONCURRENCIA: 'Otro usuario modificó este registro. Se recargó la información; revisa y vuelve a intentarlo.',
  DOMICILIO_INACTIVO: 'El domicilio está inactivo; reactívalo antes de modificarlo.',
  CONTACTO_INACTIVO: 'El contacto está inactivo; reactívalo antes de modificarlo.',
  DOMICILIO_NO_ENCONTRADO: 'El domicilio ya no existe.',
  CONTACTO_NO_ENCONTRADO: 'El contacto ya no existe.',
  DATOS_INVALIDOS: 'Los datos enviados no son válidos.',
  APLICACION_DESACTUALIZADA: 'Esta versión de Saurix está desactualizada. Recarga la página e intenta de nuevo.',
};

/** Error de PostgREST/supabase-js, o cualquier otro. */
export interface ErrorServidor {
  code?: string;
  message?: string;
  details?: string | null;
}

export function codigoError(error: unknown): string | null {
  const mensaje = (error as ErrorServidor | null)?.message ?? '';
  const m = /^([A-Z][A-Z0-9_]{2,})\b/.exec(mensaje);
  return m ? m[1] : null;
}

export function mensajeErrorClientes(error: unknown): string {
  const e = error as ErrorServidor | null;
  const mensaje = e?.message ?? '';
  if (e?.code === '23505' && /principal/i.test(`${mensaje} ${e?.details ?? ''}`)) {
    // Dos usuarios marcaron «principal» al mismo tiempo: el índice único deja solo uno.
    return 'Otro usuario marcó un principal al mismo tiempo. Recarga la sección y vuelve a intentarlo.';
  }
  if (e?.code === '23505' && !codigoError(error)) return 'Ya existe un registro con esa clave o nombre.';
  if (e?.code === 'PGRST202' || e?.code === 'PGRST106' || e?.code === '42883') {
    return 'El servidor todavía no tiene habilitadas las funciones del módulo Clientes.';
  }
  if (/Failed to fetch|NetworkError|fetch failed|^Sin conexión/i.test(mensaje)) {
    return 'Sin conexión con el servidor. Revisa tu conexión e inténtalo de nuevo.';
  }
  const codigo = codigoError(error);
  if (codigo && MENSAJES[codigo]) {
    const detalle = mensaje.slice(codigo.length).replace(/^[:\s]+/, '').trim();
    const base = MENSAJES[codigo];
    // Solo se agrega el detalle cuando aporta (p.ej. qué campo falta).
    return detalle && /CAMPO_|RFC_DUPLICADO|LIMITE_/.test(codigo) ? `${base}: ${detalle}` : base;
  }
  return mensaje || 'Ocurrió un error inesperado.';
}

/** true si el error significa "respuesta perdida" (red caída / tiempo agotado):
 *  el resultado de la operación es INCIERTO y se debe reintentar con la MISMA
 *  clave de operación (nunca con una nueva). */
export function esResultadoIncierto(error: unknown): boolean {
  const mensaje = (error as ErrorServidor | null)?.message ?? String(error ?? '');
  return /Failed to fetch|NetworkError|fetch failed|network|timeout|aborted|^Sin conexión/i.test(mensaje);
}
