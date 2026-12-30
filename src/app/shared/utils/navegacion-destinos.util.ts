import { FUNCIONES_SERVIDOR } from '../../core/config/funciones-servidor';
import { REPORTES } from '../reportes/reportes-disponibles.service';

export interface DestinoPaleta {
  label: string;
  grupo: string;
  ruta: string;
  icono: string;
}

/** Lista plana de todos los destinos "de primer nivel" de cada módulo (los
 *  mismos que ya se listan, agrupados, en la barra lateral de
 *  ShellComponent) — a propósito NO incluye registros individuales (un
 *  ticket puntual, un movimiento puntual, etc.): es un atajo de
 *  NAVEGACIÓN entre pantallas, no un buscador global de datos (eso quedó
 *  fuera de alcance, ver tarea #91/#117 en la lista de mejoras). Si se
 *  agrega una pantalla nueva a algún módulo, hay que sumarla aquí también. */
/** Reportes activos (SAURIX-REP-001), de la misma lista que usan el menú y el Inicio de cada módulo. */
const DESTINOS_REPORTES = (modulo: 'ventas' | 'inventario', grupo: string): DestinoPaleta[] =>
  REPORTES.filter((r) => r.modulo === modulo && r.activo).map((r) => ({ label: r.titulo, grupo, ruta: `/${modulo}/${r.ruta}`, icono: r.icono }));

export const DESTINOS: DestinoPaleta[] = [
  { label: 'Selector de módulos', grupo: 'Saurix', ruta: '/modulos', icono: '🏠' },

  { label: 'Inicio', grupo: 'Seguridad', ruta: '/seguridad', icono: '⌂' },
  { label: 'Usuarios', grupo: 'Seguridad', ruta: '/seguridad/usuarios', icono: '👥' },
  { label: 'Roles y permisos', grupo: 'Seguridad', ruta: '/seguridad/roles', icono: '🔑' },
  { label: 'Empresas', grupo: 'Seguridad', ruta: '/seguridad/empresas', icono: '🏢' },
  { label: 'Almacenamiento y uso', grupo: 'Seguridad', ruta: '/seguridad/almacenamiento', icono: '💾' },

  // Mandato 91.4.3 — módulo interno Catálogos generales (solo administradores de Saurix).
  { label: 'Inicio', grupo: 'Catálogos generales', ruta: '/catalogos-generales', icono: '⌂' },
  { label: 'Países', grupo: 'Catálogos generales', ruta: '/catalogos-generales/paises', icono: '🌎' },
  { label: 'Estados', grupo: 'Catálogos generales', ruta: '/catalogos-generales/estados', icono: '🗺️' },
  { label: 'Municipios', grupo: 'Catálogos generales', ruta: '/catalogos-generales/municipios', icono: '🏛️' },
  { label: 'Localidades', grupo: 'Catálogos generales', ruta: '/catalogos-generales/localidades', icono: '📍' },
  { label: 'Códigos postales', grupo: 'Catálogos generales', ruta: '/catalogos-generales/codigos-postales', icono: '📮' },
  { label: 'Asentamientos', grupo: 'Catálogos generales', ruta: '/catalogos-generales/asentamientos', icono: '🏘️' },
  { label: 'Tipos de asentamiento', grupo: 'Catálogos generales', ruta: '/catalogos-generales/tipos-asentamiento', icono: '🏷️' },
  { label: 'Tipos de vialidad', grupo: 'Catálogos generales', ruta: '/catalogos-generales/tipos-vialidad', icono: '🛣️' },
  { label: 'Regímenes fiscales', grupo: 'Catálogos generales', ruta: '/catalogos-generales/regimenes-fiscales', icono: '🧾' },
  { label: 'Usos de CFDI', grupo: 'Catálogos generales', ruta: '/catalogos-generales/usos-cfdi', icono: '📄' },
  { label: 'Solicitudes de alta', grupo: 'Catálogos generales', ruta: '/catalogos-generales/solicitudes-alta', icono: '📨' },
  { label: 'Actualización de catálogos', grupo: 'Catálogos generales', ruta: '/catalogos-generales/actualizacion', icono: '⬆️' },


  { label: 'Inicio', grupo: 'WikiDocs', ruta: '/wikidocs', icono: '⌂' },
  { label: 'Documentos', grupo: 'WikiDocs', ruta: '/wikidocs/documentos', icono: '📚' },
  // Dashboard: corrección prioritaria "Separación definitiva de Inicio y
  // Dashboard" (nov-2026) — antes no existía como ruta propia (compartía
  // "/wikidocs" con Inicio), así que tampoco tenía su propio destino aquí.
  { label: 'Dashboard', grupo: 'WikiDocs', ruta: '/wikidocs/dashboard', icono: '📊' },
  { label: 'Mapa de trazabilidad', grupo: 'WikiDocs', ruta: '/wikidocs/mapa-trazabilidad', icono: '🕸️' },
  { label: 'Tipo de sistema', grupo: 'WikiDocs', ruta: '/wikidocs/tipos-sistema', icono: '🗂️' },
  { label: 'Categoría', grupo: 'WikiDocs', ruta: '/wikidocs/categorias', icono: '📖' },
  { label: 'Secciones', grupo: 'WikiDocs', ruta: '/wikidocs/secciones', icono: '📑' },

  { label: 'Inicio', grupo: 'Gestión de Proyectos', ruta: '/proyectos', icono: '⌂' },
  { label: 'Ticket', grupo: 'Gestión de Proyectos', ruta: '/proyectos/tablero', icono: '🗂️' },
  { label: 'Backlog', grupo: 'Gestión de Proyectos', ruta: '/proyectos/backlog', icono: '📋' },
  { label: 'Gestor de Estados', grupo: 'Gestión de Proyectos', ruta: '/proyectos/gestor-estados', icono: '🧭' },
  { label: 'Proyectos', grupo: 'Gestión de Proyectos', ruta: '/proyectos/proyectos', icono: '📁' },
  { label: 'Tipos de Ticket', grupo: 'Gestión de Proyectos', ruta: '/proyectos/tipos-ticket', icono: '🏳️' },
  { label: 'Prioridades', grupo: 'Gestión de Proyectos', ruta: '/proyectos/prioridades', icono: '🚦' },
  { label: 'Módulos', grupo: 'Gestión de Proyectos', ruta: '/proyectos/modulos', icono: '🧭' },
  { label: 'Mi Dashboard', grupo: 'Gestión de Proyectos', ruta: '/proyectos/dashboard', icono: '📊' },
  { label: 'Reportes de horas', grupo: 'Gestión de Proyectos', ruta: '/proyectos/reportes-horas', icono: '⏱️' },
  { label: 'Gantt', grupo: 'Gestión de Proyectos', ruta: '/proyectos/gantt', icono: '📅' },
  { label: 'Resumen ejecutivo', grupo: 'Gestión de Proyectos', ruta: '/proyectos/resumen-ejecutivo', icono: '📈' },
  { label: 'Balanceo', grupo: 'Gestión de Proyectos', ruta: '/proyectos/balanceo', icono: '⚖️' },
  { label: 'Reportes ejecutivos', grupo: 'Gestión de Proyectos', ruta: '/proyectos/reportes-ejecutivos', icono: '📊' },

  { label: 'Inicio', grupo: 'Panel de Control', ruta: '/panel-control', icono: '⌂' },
  { label: 'Apariencia', grupo: 'Panel de Control', ruta: '/panel-control/apariencia', icono: '🎨' },

  { label: 'Inicio', grupo: 'Inventario', ruta: '/inventario', icono: '⌂' },
  { label: 'Productos y servicios', grupo: 'Inventario', ruta: '/inventario/productos', icono: '📦' },
  { label: 'Dashboard', grupo: 'Inventario', ruta: '/inventario/dashboard', icono: '📊' },
  ...DESTINOS_REPORTES('inventario', 'Inventario'),
  { label: 'Valor de stock', grupo: 'Inventario', ruta: '/inventario/valor-stock', icono: '📊' },
  { label: 'Movimientos entre bodegas', grupo: 'Inventario', ruta: '/inventario/movimientos-bodega', icono: '🚚' },
  { label: 'Sugerencia de reposición', grupo: 'Inventario', ruta: '/inventario/sugerencia-reposicion', icono: '🧾' },
  { label: 'Conteo físico', grupo: 'Inventario', ruta: '/inventario/conteo-fisico', icono: '🧮' },
  { label: 'Órdenes de compra', grupo: 'Inventario', ruta: '/inventario/ordenes-compra', icono: '🛒' },
  { label: 'Kardex', grupo: 'Inventario', ruta: '/inventario/kardex', icono: '📒' },
  { label: 'Lotes y caducidad', grupo: 'Inventario', ruta: '/inventario/lotes-caducidad', icono: '🧪' },
  { label: 'Bodegas', grupo: 'Inventario', ruta: '/inventario/bodegas', icono: '🏬' },
  { label: 'Proveedores', grupo: 'Inventario', ruta: '/inventario/proveedores', icono: '🚛' },
  { label: 'Categorías de producto', grupo: 'Inventario', ruta: '/inventario/categorias-producto', icono: '🏷️' },
  { label: 'Unidades de medida', grupo: 'Inventario', ruta: '/inventario/unidades-medida', icono: '📏' },
  { label: 'Tipos de lista de precio', grupo: 'Inventario', ruta: '/inventario/tipos-lista-precio', icono: '💲' },
  ...(FUNCIONES_SERVIDOR.motivosOperacion ? [{ label: 'Motivos de salida', grupo: 'Inventario', ruta: '/inventario/motivos-salida', icono: '📤' }] : []),
  { label: 'Inicio', grupo: 'Ventas', ruta: '/ventas', icono: '⌂' },
  { label: 'Cobro', grupo: 'Ventas', ruta: '/ventas/cobro', icono: '🧾' },
  ...(FUNCIONES_SERVIDOR.cierreCaja ? [{ label: 'Caja', grupo: 'Ventas', ruta: '/ventas/caja', icono: '💵' }] : []),
  ...(FUNCIONES_SERVIDOR.motivosOperacion ? [{ label: 'Motivos de cancelación', grupo: 'Ventas', ruta: '/ventas/motivos-cancelacion', icono: '🚫' }] : []),
  ...(FUNCIONES_SERVIDOR.impuestosUtilidad ? [{ label: 'Impuestos en la utilidad', grupo: 'Ventas', ruta: '/ventas/impuestos', icono: '🧮' }] : []),
  { label: 'Historial de ventas', grupo: 'Ventas', ruta: '/ventas/historial', icono: '🧾' },
  { label: 'Dashboard de ventas', grupo: 'Ventas', ruta: '/ventas/dashboard', icono: '📊' },
  { label: 'Cotizaciones', grupo: 'Ventas', ruta: '/ventas/cotizaciones', icono: '📝' },
  { label: 'Pedidos web', grupo: 'Ventas', ruta: '/ventas/pedidos-tienda', icono: '🛍️' },
  { label: 'Cuentas por cobrar', grupo: 'Ventas', ruta: '/ventas/cuentas-por-cobrar', icono: '💳' },
  { label: 'Comisiones de vendedores', grupo: 'Ventas', ruta: '/ventas/comisiones-vendedores', icono: '🤝' },
  { label: 'Programa de lealtad', grupo: 'Ventas', ruta: '/ventas/configuracion-lealtad', icono: '🎁' },
  ...DESTINOS_REPORTES('ventas', 'Ventas'),
  { label: 'Reporte de comisiones', grupo: 'Ventas', ruta: '/ventas/reporte-comisiones', icono: '🤝' },
  { label: 'Clientes', grupo: 'Ventas', ruta: '/ventas/clientes', icono: '👤' },

  // Mandato 91.4 — módulo Clientes (sin Prospectos ni reportes: 91.5/91.6).
  { label: 'Inicio', grupo: 'Clientes', ruta: '/clientes', icono: '⌂' },
  { label: 'Clientes', grupo: 'Clientes', ruta: '/clientes/clientes', icono: '👥' },
  { label: 'Tipos de clientes', grupo: 'Clientes', ruta: '/clientes/tipos-clientes', icono: '🏷️' },
  { label: 'Clasificaciones', grupo: 'Clientes', ruta: '/clientes/clasificaciones', icono: '⭐' },
  { label: 'Origen del cliente', grupo: 'Clientes', ruta: '/clientes/origenes', icono: '📣' },
  { label: 'Tipos de domicilios', grupo: 'Clientes', ruta: '/clientes/tipos-domicilios', icono: '🏠' },
  { label: 'Tipos de contactos', grupo: 'Clientes', ruta: '/clientes/tipos-contactos', icono: '📇' },
  { label: 'Parámetros generales', grupo: 'Clientes', ruta: '/clientes/parametros', icono: '⚙️' },
  { label: 'Campos personalizados', grupo: 'Clientes', ruta: '/clientes/campos-personalizados', icono: '🧩' },
];