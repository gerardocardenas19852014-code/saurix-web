/**
 * Forma genérica de un "adjunto" del panel publicado — TicketAdjunto (Proyectos) y DocumentoAdjunto (WikiDocs).
 * Con `adjuntosServidor` (91.4.3.6) el panel usa `AdjuntoServidor` (adjuntos.service.ts) y no esta forma.
 * El campo FK hacia el padre (p.ej. `ticketId`) es dinámico,
 * por eso no aparece explícito aquí — ver AdjuntosPanelComponent.
 */
export interface AdjuntoGenerico {
  id: number;
  nombreArchivo: string;
  tipoContenido: string;
  /** Al dar de alta: el archivo como data URL (el cliente lo sube a Storage). Al listar: enlace firmado de descarga. */
  contenido: string;
  /** Comentario/leyenda opcional del adjunto (p.ej. TicketAdjunto.Comentario).
   *  Solo se pide/muestra cuando el panel se usa con [soportaComentario]="true". */
  comentario?: string | null;
  fechaCreacion?: string;
  [campoFk: string]: unknown;
}
