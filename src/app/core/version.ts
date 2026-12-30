/**
 * Identidad comercial de Saurix: la única fuente de versión, fecha y soporte que se muestran al usuario (inicio de
 * sesión y panel de módulos).
 *
 * La fecha es la del LANZAMIENTO comercial, fijada por el propietario: no es la de compilación ni la del dispositivo.
 * La detección de versiones nuevas del sitio es independiente (ActualizacionService y ngsw.json).
 */
export const VERSION_APP = {
  version: '1.0.0',
  fecha: '1 de enero de 2027',
  /** WhatsApp oficial de soporte de Saurix, con lada de país y solo dígitos (ejemplo: 52 y 10 dígitos). Vacío = el acceso
   *  a soporte no se muestra. NUNCA poner aquí el teléfono de una tienda o empresa cliente. */
  soporteWhatsApp: '',
};

/** Enlace a WhatsApp de soporte, o null si no hay un número válido configurado. No incluye datos del usuario. */
export function enlaceSoporte(numero: string = VERSION_APP.soporteWhatsApp): string | null {
  const digitos = numero.replace(/\D/g, '');
  return /^\d{11,15}$/.test(digitos) ? `https://wa.me/${digitos}?text=${encodeURIComponent('Hola, necesito ayuda con Saurix.')}` : null;
}
