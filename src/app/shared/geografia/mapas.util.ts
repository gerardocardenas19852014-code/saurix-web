import { DomicilioGeo } from './geografia.models';

/**
 * Mandato 91.4.2 — Google Maps mediante Maps URLs (D-61, SAURIX-GEO-001).
 * No requieren clave de API ni cuenta de facturación; `api=1` es obligatorio.
 * Saurix nunca envía la ubicación del empleado: en «Cómo llegar» el origen lo decide
 * Google Maps según los permisos del propio usuario.
 */
const BASE = 'https://www.google.com/maps';

export function coordenadasValidas(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
  );
}

/** Coordenadas con 6 decimales (~0.1 m): suficiente y estable para copiar/abrir. */
export function textoCoordenadas(lat: number, lng: number): string {
  return `${lat.toFixed(6)},${lng.toFixed(6)}`;
}

export function urlUbicacion(lat: number, lng: number): string {
  return `${BASE}/search/?api=1&query=${encodeURIComponent(textoCoordenadas(lat, lng))}`;
}

export function urlComoLlegar(lat: number, lng: number): string {
  return `${BASE}/dir/?api=1&destination=${encodeURIComponent(textoCoordenadas(lat, lng))}`;
}

/** Búsqueda por dirección estructurada (aproximada; sin datos personales: ni nombre ni teléfono). */
export function urlBusquedaDireccion(d: Partial<DomicilioGeo>): string | null {
  const texto = direccionEnTexto(d);
  return texto ? `${BASE}/search/?api=1&query=${encodeURIComponent(texto)}` : null;
}

export function urlComoLlegarDireccion(d: Partial<DomicilioGeo>): string | null {
  const texto = direccionEnTexto(d);
  return texto ? `${BASE}/dir/?api=1&destination=${encodeURIComponent(texto)}` : null;
}

/** Dirección legible: calle y números, colonia, C.P., ciudad/localidad, municipio, estado, país. */
export function direccionEnTexto(d: Partial<DomicilioGeo>, incluirPais = true): string {
  const calle = [d.tipo_vialidad && d.calle && !d.calle.toLowerCase().startsWith(d.tipo_vialidad.toLowerCase()) ? d.tipo_vialidad : null, d.calle, d.numero_exterior, d.numero_interior ? `int. ${d.numero_interior}` : null]
    .filter(Boolean)
    .join(' ');
  const ciudad = d.ciudad && d.ciudad !== d.municipio ? d.ciudad : d.localidad && d.localidad !== d.municipio ? d.localidad : null;
  return [calle, d.colonia, d.codigo_postal ? `C.P. ${d.codigo_postal}` : null, ciudad, d.municipio, d.estado, incluirPais ? d.pais : null]
    .filter((x) => !!x && String(x).trim())
    .join(', ');
}

export function abrirEnPestana(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    return false;
  }
}
