/**
 * Recuperación de pestañas abiertas con una versión anterior (91.4.3.13, hallazgo N-08).
 *
 * GitHub Pages sustituye los archivos de la compilación en cada publicación. Una pestaña que se abrió con la
 * versión anterior pide al navegar un fragmento (`chunk-*.js`) que ya no existe y Angular cancela la navegación
 * en silencio: el usuario se queda en la pantalla anterior sin ningún aviso.
 *
 * Al detectar ese error se recarga la página completa en la ruta solicitada para obtener la versión publicada.
 * Una marca en sessionStorage evita ciclos de recarga si el fragmento sigue sin poder descargarse
 * (por ejemplo, sin conexión): en ese caso no se recarga otra vez y Angular conserva su comportamiento.
 */
const CLAVE = 'saurix.recarga-version';
const VENTANA_MS = 30_000;

const PATRONES = [
  'Failed to fetch dynamically imported module',
  'error loading dynamically imported module',
  'Importing a module script failed',
  'ChunkLoadError',
  'Loading chunk',
];

export function esErrorDeVersion(error: unknown): boolean {
  const texto = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? '');
  return PATRONES.some((p) => texto.includes(p));
}

export interface EntornoRecarga {
  ahora: () => number;
  leer: (clave: string) => string | null;
  guardar: (clave: string, valor: string) => void;
  recargar: (url: string) => void;
}

/** Devuelve true si inició la recarga. `url` es la ruta interna solicitada (p. ej. `/ventas/cobro`). */
export function recargarSiVersionAnterior(error: unknown, url: string, entorno: EntornoRecarga): boolean {
  if (!esErrorDeVersion(error)) return false;
  let previa: { url: string; t: number } | null = null;
  try {
    previa = JSON.parse(entorno.leer(CLAVE) ?? 'null');
  } catch {
    previa = null;
  }
  const ahora = entorno.ahora();
  if (previa && previa.url === url && ahora - previa.t < VENTANA_MS) return false;
  try {
    entorno.guardar(CLAVE, JSON.stringify({ url, t: ahora }));
  } catch {
    return false; // sin almacenamiento no hay protección contra ciclos: no se recarga
  }
  entorno.recargar(url);
  return true;
}

export function entornoNavegador(): EntornoRecarga {
  return {
    ahora: () => Date.now(),
    leer: (c) => sessionStorage.getItem(c),
    guardar: (c, v) => sessionStorage.setItem(c, v),
    recargar: (url) => {
      const base = (document.querySelector('base')?.getAttribute('href') ?? '/').replace(/\/$/, '');
      window.location.assign(base + url);
    },
  };
}
