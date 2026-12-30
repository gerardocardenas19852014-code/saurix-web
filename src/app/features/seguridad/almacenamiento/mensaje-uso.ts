export function mensajeUso(e: unknown): string {
  const x = e as { message?: string; code?: string } | null; const m = x?.message ?? '';
  if (/SIN_PERMISO/.test(m) || x?.code === '42501') return 'No tienes permiso para consultar esta información.';
  if (/MEDICION_EN_CURSO/.test(m)) return 'Otra persona está actualizando el consumo. Inténtalo en unos segundos.';
  if (/EMPRESA_NO_ENCONTRADA/.test(m)) return 'La empresa ya no existe.';
  if (x?.code === '57014') return 'Hay demasiada información para una sola consulta. Inténtalo en un momento de menor uso.';
  return 'No se pudo consultar. Revisa tu conexión e inténtalo de nuevo.';
}
