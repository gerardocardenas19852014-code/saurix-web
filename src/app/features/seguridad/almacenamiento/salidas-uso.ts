import type { DocumentoReporte } from '../../../shared/reportes/salidas-reporte';
import { formatearFechaHoraComercial, fechaLocalISO, zonaComercial } from '../../../shared/utils/dia-comercial.util';

export type DatosExportar = Pick<DocumentoReporte, 'vista' | 'columnas' | 'totales' | 'notas'> & { filas: Record<string, unknown>[]; archivo: string };

/** Excel o PDF con el mismo formato de los reportes (SAURIX-REP-001). La biblioteca se descarga solo al exportar. */
export async function exportarUso(tipo: 'excel' | 'pdf', empresa: string, usuario: string, d: DatosExportar, filtros = ''): Promise<void> {
  const doc: DocumentoReporte = {
    titulo: 'Almacenamiento y uso', empresa, usuario, filtros, generado: formatearFechaHoraComercial(new Date().toISOString()), zona: zonaComercial(),
    ...d, filas: d.filas.map((f, i) => ({ ...f, id: i + 1 })), archivo: `${d.archivo}_${fechaLocalISO()}`,
  };
  const m = await import('../../../shared/reportes/salidas-reporte');
  if (tipo === 'excel') m.descargarExcel(doc); else m.descargarPdf(doc);
}
