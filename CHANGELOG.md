# Historial de versiones de Saurix

**Regla.** Cada paquete que se publica es una versión y sube solo el tercer número, sin tope (v1.0.9 → v1.0.10). El primero y el segundo cambian únicamente con autorización del propietario. La versión visible sale de `src/app/core/version.ts`; no depende de Angular, npm, el commit ni el service worker. Antes de publicar: subir el número ahí, poner la fecha de actualización y anotar aquí los cambios.

## v1.0.2 — pendiente de publicación

Preparada el 30 de diciembre de 2026.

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
