/**
 * Identidad comercial de Saurix: la ÚNICA fuente de nombre, versión, fechas y soporte que se muestran al usuario.
 *
 * Regla de versiones (006, fijada por el propietario): cada paquete publicado sube SOLO el tercer número, sin tope
 * (1.0.9 → 1.0.10). El segundo y el primero cambian únicamente con su autorización. Cada versión se anota en CHANGELOG.md.
 * No es la versión de Angular, de npm, del commit ni del service worker: la detección de versiones nuevas del sitio es
 * independiente (ActualizacionService y ngsw.json).
 */
export const VERSION_APP = {
  nombre: 'Saurix',
  version: '1.0.7',
  /** Lanzamiento comercial, fijado por el propietario: no es la fecha de compilación ni la del dispositivo. */
  lanzamiento: '2027-01-01',
  /** Última actualización del código de esta versión. */
  actualizada: '2026-12-31',
  /** WhatsApp oficial de soporte de Saurix: lada de país y 10 dígitos. Es propio de Saurix: no se toma de ninguna empresa
   *  ni tienda, aunque hoy coincida con el de alguna. Vacío = el acceso a soporte no se muestra. */
  soporteWhatsApp: '528444429195',
  /** Dirección vigente del sitio. */
  sitio: 'https://saurix.pages.dev/',
} as const;

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** «2027-01-01» → «1 de enero de 2027». Sin Date: el resultado no depende de la zona horaria. */
export function fechaLarga(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number);
  return `${d} de ${MESES[m - 1]} de ${a}`;
}

/** «Saurix v1.0.1 · 1 de enero de 2027» */
export const VERSION_TEXTO = `${VERSION_APP.nombre} v${VERSION_APP.version} · ${fechaLarga(VERSION_APP.lanzamiento)}`;

const MENSAJES = {
  acceso: 'Hola, necesito ayuda para acceder a Saurix.',
  sistema: 'Hola, necesito ayuda con el sistema Saurix.',
} as const;

/** 007 — tienda pública de una empresa. Usa el sitio donde se está trabajando, salvo en la dirección anterior de GitHub Pages. */
export function enlaceTienda(clave: string, base: string = document.baseURI): string {
  return new URL(`tienda/${encodeURIComponent(clave)}`, new URL(base).hostname.endsWith('.github.io') ? VERSION_APP.sitio : base).href;
}

/** Enlace a WhatsApp de soporte, o null si no hay un número válido. Solo se abre al pulsarlo y no incluye datos del usuario. */
export function enlaceSoporte(desde: keyof typeof MENSAJES, numero: string = VERSION_APP.soporteWhatsApp): string | null {
  const digitos = numero.replace(/\D/g, '');
  return /^\d{11,15}$/.test(digitos) ? `https://wa.me/${digitos}?text=${encodeURIComponent(MENSAJES[desde])}` : null;
}
