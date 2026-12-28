/**
 * Mandato 91.4.3 (D-79 a D-82) — Catálogos generales: módulo administrativo INTERNO de Saurix
 * (no comercial, `seguridad.modulo_catalogo.vendible = false`). Una sola definición para el Inicio
 * (mosaicos) y el menú lateral, para que siempre muestren las mismas opciones autorizadas.
 *
 * Crecimiento futuro (B.4): los grupos Fiscales, Comerciales, Bancarios, Unidades de medida… se
 * agregan aquí como nuevos `GrupoCatalogos` cuando existan sus pantallas. No se muestran grupos vacíos
 * ni opciones «Próximamente».
 */
export type ColorCatalogo = 'teal' | 'slate' | 'indigo';

export interface EnlaceCatalogo {
  /** Ruta relativa a /catalogos-generales. */
  ruta: string;
  icono: string;
  color: ColorCatalogo;
  titulo: string;
  descripcion: string;
}

export interface GrupoCatalogos {
  titulo: string;
  enlaces: EnlaceCatalogo[];
}

export const RUTA_CATALOGOS_GENERALES = '/catalogos-generales';

export const GRUPOS_CATALOGOS_GENERALES: GrupoCatalogos[] = [
  {
    titulo: 'Geografía',
    enlaces: [
      { ruta: 'paises', icono: '🌎', color: 'teal', titulo: 'Países', descripcion: 'ISO 3166-1 y formato de código postal.' },
      { ruta: 'estados', icono: '🗺️', color: 'teal', titulo: 'Estados', descripcion: 'Entidades federativas (INEGI).' },
      { ruta: 'municipios', icono: '🏛️', color: 'teal', titulo: 'Municipios', descripcion: 'Municipios y alcaldías (INEGI).' },
      // 91.4.3.2 (puntos 91-92): Ciudades se oculta del Inicio y del menú; su ruta protegida, tablas y relaciones se conservan.
      { ruta: 'localidades', icono: '📍', color: 'teal', titulo: 'Localidades', descripcion: 'Localidades geográficas (INEGI).' },
      { ruta: 'codigos-postales', icono: '📮', color: 'teal', titulo: 'Códigos postales', descripcion: 'Códigos postales y sus asentamientos.' },
      { ruta: 'asentamientos', icono: '🏘️', color: 'teal', titulo: 'Asentamientos', descripcion: 'Colonias, fraccionamientos, ejidos…' },
      { ruta: 'tipos-asentamiento', icono: '🏷️', color: 'teal', titulo: 'Tipos de asentamiento', descripcion: 'Colonia, fraccionamiento, ejido…' },
      { ruta: 'tipos-vialidad', icono: '🛣️', color: 'teal', titulo: 'Tipos de vialidad', descripcion: 'Calle, avenida, privada, carretera…' },
    ],
  },
  {
    // Estabilización 004: catálogos del SAT (scripts 182 y 184). Se administran solo aquí; Clientes y Ventas los consultan.
    titulo: 'Fiscales',
    enlaces: [
      { ruta: 'regimenes-fiscales', icono: '🧾', color: 'indigo', titulo: 'Regímenes fiscales', descripcion: 'Catálogo c_RegimenFiscal del SAT.' },
      { ruta: 'usos-cfdi', icono: '📄', color: 'indigo', titulo: 'Usos de CFDI', descripcion: 'Catálogo c_UsoCFDI del SAT y sus regímenes.' },
    ],
  },
  {
    titulo: 'Administración',
    enlaces: [
      { ruta: 'solicitudes-alta', icono: '📨', color: 'slate', titulo: 'Solicitudes de alta', descripcion: 'Asentamientos que las empresas no encontraron.' },
      { ruta: 'actualizacion', icono: '⬆️', color: 'slate', titulo: 'Actualización de catálogos', descripcion: 'Importación manual y versionada de catálogos oficiales.' },
    ],
  },
];

/** Claves de las ventanas de catálogo geográfico (una sola ventana configurable, ver catalogos-geograficos.config.ts). */
export const CATALOGOS_GEO = ['paises', 'estados', 'municipios', 'ciudades', 'localidades', 'codigos-postales', 'asentamientos', 'tipos-asentamiento', 'tipos-vialidad'];
