# Historial de versiones de Saurix

**Regla.** Cada paquete que se publica es una versión y sube solo el tercer número, sin tope (v1.0.9 → v1.0.10). El primero y el segundo cambian únicamente con autorización del propietario. La versión visible sale de `src/app/core/version.ts`; no depende de Angular, npm, el commit ni el service worker. Antes de publicar: subir el número ahí, poner la fecha de actualización y anotar aquí los cambios.

## v1.0.7 — pendiente de publicación

Preparada el 31 de diciembre de 2026. Requiere el SQL de esta versión solo para la mejora de velocidad de Cobro.

- **Confirmaciones.** El botón dice lo que hace: «Resetear», «Cancelar cotización» y «Descartar»; antes los tres decían «Eliminar».
- **Imprimir etiquetas.** Busca con el botón Buscar o Enter; ya no consulta mientras se escribe. Lo que se escribe sin buscar no cambia la paginación ni «Seleccionar los filtrados».
- **Cobro.** Abre y busca más rápido con catálogos grandes; mismos productos, orden y permisos.
- **Lotes y caducidad.** La ventana aclara que vender en Cobro no descuenta el lote.
- **Limpieza.** Se retiraron la ventana «Nuevo movimiento», que ya no tenía botón (se usa Movimiento masivo), y dos componentes sin uso.

## v1.0.6 — 31 de diciembre de 2026

Sin SQL.

- **Celular y tableta (019).** Imprimir etiquetas rediseñada para celular: tarjetas compactas, «Seleccionar esta página», paginación separada y pie con el resumen y las acciones. Las etiquetas impresas no cambian.
- **Cobro en celular.** Un producto con un código largo sin espacios dejaba la lista en blanco; corregido.
- **Todas las ventanas.** Revisadas en 19 tamaños: ventanas que quedaban debajo de la franja de soporte, botones y filtros cortados, avisos incompletos, menú de columnas fuera de la pantalla, datos sin etiqueta y botones chicos para el dedo.
- **Cobro: bodega de venta (018-B).** Al cambiar la bodega, todo el ticket se descuenta de la nueva; antes, lo ya agregado salía de la anterior. Si algo no alcanza en esa bodega, el ticket lo dice y no deja cobrar.

## v1.0.5 — 31 de diciembre de 2026

Requiere el SQL de esta versión.

- **Tienda: tarjetas de producto (017).** Nombre completo, descripción con «Ver más», precio con la unidad de Inventario y subtotal. Las tarjetas de cada fila quedan alineadas. También en lista, en «Los favoritos» y en «Tu pedido».
- **Cotizaciones: «Cargar a venta» (018).** Abre Cobro con el cliente, los renglones, los precios y los descuentos cotizados; la cotización se marca convertida solo al registrar la venta. Cobro muestra de qué cotización viene, avisa existencia insuficiente, precio distinto, producto inactivo o cotización vencida, e impide convertirla dos veces. La venta y la cotización se enlazan entre sí.
- **Cobro.** La venta en captura se conserva al cambiar de ventana y nunca se reemplaza sin preguntar.

## v1.0.4 — 31 de diciembre de 2026

Requiere el SQL de esta versión.

- **Pedidos web e historial de conteos.** El filtro de fechas usa el día de la empresa; antes, lo hecho después de las 6:00 p.m. aparecía hasta el día siguiente.
- **Bitácora.** Mismo ajuste en Desde y Hasta.
- **Tienda: entrega y ubicación (016).** Botón «Usar mi ubicación actual» legible con cualquier color de tienda, confirmación con «Cambiar ubicación» y «Quitar», avisos al pulsar «Siguiente», un solo campo de dirección y referencias debajo. «Pasar a recoger» ya no envía ubicación ni dirección.
- **Tienda.** El mensaje de WhatsApp ya no lleva símbolos que en Windows se veían como «�».
- **Empresas eliminadas.** La confirmación acepta mayúsculas y espacios de más.

## v1.0.3 — 31 de diciembre de 2026

Requiere el SQL de esta versión.

- **Tienda en línea.** La tarjeta del panel abre la tienda pública de la empresa en otra pestaña; Pedidos web sigue en Ventas.
- **Almacenamiento y uso.** Panel global para el administrador de Saurix: indicadores, gráficas, comparativo con detalle, límites del plan y capacidad configurada. «Editar empresa» muestra solo esa empresa. Las capacidades se muestran en MiB.
- **Empresas.** Eliminar es recuperable: conserva todo y se puede reactivar. La eliminación definitiva pide revisión previa y no deja archivos ni capacidades sueltas. Bitácora de operaciones.
- **Usuarios.** El último acceso es el último inicio de sesión correcto.
- **Historial técnico.** Consulta y depuración manual de los registros de tareas internas.
- **Contraste.** Textos, botones y etiquetas cumplen el nivel AA en los seis temas.
- **Panel.** Una cuenta de una empresa desactivada recibe un aviso claro.

## v1.0.2 — 30 de diciembre de 2026

- **Almacenamiento y uso.** En «Base de datos», la columna «Registros» muestra la cantidad real de clientes, cotizaciones, compras, conteos y devoluciones; antes sumaba también sus partes internas. Los documentos eliminados van en su propio renglón. Requiere el SQL de esta versión.

## v1.0.1 — 30 de diciembre de 2026

- **Soporte.** WhatsApp oficial de Saurix en el inicio de sesión, en «Nueva contraseña» y en el panel principal.
- **Ayudas.** Los signos «?» muestran siempre el texto completo, con el cursor, el teclado o un toque.
- **Almacenamiento y uso.** Consumo por empresa: capacidad, archivos por módulo, base de datos estimada, usuarios, historial y capacidad global. Requiere el SQL de esta versión.
- **Seguridad.** Quien no tiene permiso ya no recibe la lista de usuarios, roles ni permisos; dos permisos nuevos: «Consultar usuarios» y «Consultar almacenamiento y uso». Requiere el SQL de esta versión.
- **Sesión.** Recargar sin internet ya no cierra la sesión.
- **Nueva contraseña.** Identidad 2027, sin etiqueta NUBE; un enlace vencido ya no permite cambiar la contraseña de otra sesión abierta.
- **Versión.** Una sola fuente para el inicio de sesión, el panel y el pie de los módulos.

## v1.0.0

- Identidad visual 2027 en el inicio de sesión y el panel principal de módulos.
