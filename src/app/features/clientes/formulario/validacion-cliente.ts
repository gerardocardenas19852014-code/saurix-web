/**
 * Mandato 91.4.3.2 (correcciones 101–105 y 108) — validación integral del formulario de cliente.
 *
 * El formulario se organiza por pestañas y el botón «Guardar cliente» funciona desde cualquiera:
 * antes de llamar al servidor se validan TODAS las pestañas (no solo la visible), se marcan las
 * que tienen errores y se lleva al usuario al primer campo inválido. Es una ayuda de captura: el
 * servidor sigue siendo la autoridad (R-1: obligatorios, formatos, duplicados y concurrencia).
 *
 * Función pura (sin Angular) para poder probarla de forma aislada.
 */

export type PestanaCliente = 'general' | 'fiscal' | 'domfiscal' | 'domicilios' | 'contactos' | 'adicionales';

/** Orden de navegación de las pestañas (el primer error se busca en este orden). */
export const ORDEN_PESTANAS: PestanaCliente[] = ['general', 'fiscal', 'domfiscal', 'domicilios', 'contactos', 'adicionales'];

export interface ErrorCampo {
  pestana: PestanaCliente;
  /** Identificador del campo en la plantilla (`data-campo`). */
  campo: string;
  mensaje: string;
}

/** Subconjunto del modelo del formulario que se valida. */
export interface DatosValidables {
  nombre: string;
  telefono: string;
  correo: string;
  tipo_persona: string | null;
  tipo_cliente_id: number | null;
  clasificacion_id: number | null;
  origen_id: number | null;
  responsable_usuario_id: number | null;
  es_extranjero: boolean;
  rfc: string;
  razon_social: string;
  regimen_fiscal_clave: string | null;
  uso_cfdi_clave: string;
  correo_facturacion: string;
  pais: string;
  codigo_postal: string;
  dias_credito?: number | null;
}

export interface ContextoValidacion {
  obligatorios: readonly string[];
  licClientes: boolean;
  /** Campos personalizados / información adicional (pestaña Adicionales). */
  camposDefinidos: readonly { clave: string; nombre: string; obligatorio: boolean }[];
  valoresCampos: Readonly<Record<string, unknown>>;
  /** Público en General: nombre y RFC protegidos (no se validan contra la captura). */
  esGenerico: boolean;
}

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RFC = /^[A-ZÑ&]{3,4}\d{6}[A-Z\d]{3}$/;
const USO_CFDI = /^[A-Z]{1,2}\d{2}$/;
const CP_MX = /^\d{5}$/;
const RFC_GENERICOS = ['XAXX010101000', 'XEXX010101000'];

const vacio = (v: unknown): boolean =>
  v === null || v === undefined || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && v.length === 0);

const esMexico = (pais: string): boolean => {
  const p = (pais ?? '').trim().toLowerCase();
  return !p || p === 'méxico' || p === 'mexico' || p === 'mx';
};

export function validarCliente(m: DatosValidables, ctx: ContextoValidacion): ErrorCampo[] {
  const req = (c: string) => ctx.obligatorios.includes(c);
  const e: ErrorCampo[] = [];
  const add = (pestana: PestanaCliente, campo: string, mensaje: string) => e.push({ pestana, campo, mensaje });

  // ── General ──────────────────────────────────────────────────────────
  if (!ctx.esGenerico && !m.nombre.trim()) add('general', 'nombre', 'El nombre es obligatorio.');
  if (req('telefono') && !m.telefono.trim()) add('general', 'telefono', 'El teléfono es obligatorio.');
  if (req('correo') && !m.correo.trim()) add('general', 'correo', 'El correo electrónico es obligatorio.');
  else if (m.correo.trim() && !CORREO.test(m.correo.trim())) add('general', 'correo', 'El correo electrónico no es válido.');
  if (req('tipo_persona') && !m.tipo_persona) add('general', 'tipo_persona', 'El tipo de persona es obligatorio.');
  if (ctx.licClientes) {
    if (req('tipo_cliente_id') && m.tipo_cliente_id === null) add('general', 'tipo_cliente_id', 'El tipo de cliente es obligatorio.');
    if (req('clasificacion_id') && m.clasificacion_id === null) add('general', 'clasificacion_id', 'La clasificación es obligatoria.');
    if (req('origen_id') && m.origen_id === null) add('general', 'origen_id', 'El origen es obligatorio.');
    if (req('responsable_usuario_id') && m.responsable_usuario_id === null) add('general', 'responsable_usuario_id', 'El responsable es obligatorio.');
  }

  // ── Datos fiscales ───────────────────────────────────────────────────
  // Mismas reglas que privado.fn_cliente_validar (RFC_INVALIDO / RFC_TIPO_PERSONA).
  const rfc = m.rfc.replace(/[\s-]/g, '').toUpperCase();
  if (!m.es_extranjero && !ctx.esGenerico) {
    if (req('rfc') && !rfc) add('fiscal', 'rfc', 'El RFC es obligatorio.');
    else if (rfc && !RFC_GENERICOS.includes(rfc)) {
      if (!RFC.test(rfc)) add('fiscal', 'rfc', 'El RFC no tiene un formato válido (12 o 13 caracteres).');
      else if ((m.tipo_persona === 'fisica' && rfc.length !== 13) || (m.tipo_persona === 'moral' && rfc.length !== 12))
        add('fiscal', 'rfc', 'El RFC no corresponde al tipo de persona (física: 13, moral: 12).');
    }
  }
  if (req('razon_social') && !m.razon_social.trim()) add('fiscal', 'razon_social', 'La razón social es obligatoria.');
  if (req('regimen_fiscal_clave') && !m.regimen_fiscal_clave) add('fiscal', 'regimen_fiscal_clave', 'El régimen fiscal es obligatorio.');
  const uso = m.uso_cfdi_clave.trim().toUpperCase();
  if (req('uso_cfdi_clave') && !uso) add('fiscal', 'uso_cfdi_clave', 'El uso de CFDI es obligatorio.');
  else if (uso && !USO_CFDI.test(uso)) add('fiscal', 'uso_cfdi_clave', 'El uso de CFDI no tiene un formato válido (p. ej. G03).');
  if (req('correo_facturacion') && !m.correo_facturacion.trim()) add('fiscal', 'correo_facturacion', 'El correo de facturación es obligatorio.');
  else if (m.correo_facturacion.trim() && !CORREO.test(m.correo_facturacion.trim()))
    add('fiscal', 'correo_facturacion', 'El correo de facturación no es válido.');

  // ── Domicilio fiscal (única fuente: núcleo del cliente, D-40 / corrección 108) ─────
  const cp = m.codigo_postal.trim();
  if (req('codigo_postal') && !cp) add('domfiscal', 'codigo_postal', 'El código postal fiscal es obligatorio.');
  else if (cp && esMexico(m.pais) && !CP_MX.test(cp)) add('domfiscal', 'codigo_postal', 'El código postal debe tener 5 dígitos.');

  const dias = m.dias_credito;
  if (dias !== null && dias !== undefined && (!Number.isInteger(dias) || dias < 0 || dias > 3650)) add('adicionales', 'dias_credito', 'Los días de crédito deben ser un número entero entre 0 y 3650, o quedar vacíos.');

  // ── Adicionales: campos personalizados configurados por la empresa (solo con licencia Clientes) ─────
  if (ctx.licClientes) {
    for (const c of ctx.camposDefinidos) {
      if (c.obligatorio && vacio(ctx.valoresCampos[c.clave])) add('adicionales', 'campo:' + c.clave, `«${c.nombre}» es obligatorio.`);
    }
  }

  return e;
}

/** Pestañas con al menos un error. */
export function pestanasConError(errores: readonly ErrorCampo[]): Set<PestanaCliente> {
  return new Set(errores.map((x) => x.pestana));
}

/** Primer error según el orden visual de las pestañas. */
export function primerError(errores: readonly ErrorCampo[]): ErrorCampo | null {
  for (const p of ORDEN_PESTANAS) {
    const x = errores.find((r) => r.pestana === p);
    if (x) return x;
  }
  return null;
}
