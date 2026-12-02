/**
 * Mandato 90.5 — control de consultas de un listado (SAURIX-CAT-001 v1.1):
 *
 * 1. Descarta respuestas obsoletas: cada consulta recibe un número de
 *    secuencia; solo la más reciente puede pintar resultados.
 * 2. Evita solicitudes idénticas simultáneas: si se pide exactamente la
 *    misma consulta (misma "huella": filtro + página + tamaño + orden)
 *    mientras otra igual sigue en vuelo, no se envía una segunda.
 *    `forzar` (p.ej. refresco después de un alta/edición/baja) se salta esta
 *    regla, porque ahí los datos ya cambiaron.
 *
 * Uso:
 *   const n = this.control.iniciar(huella, forzar); if (n === null) return;
 *   …subscribe(r => { if (!this.control.vigente(n)) return; …; this.control.terminar(n); })
 */
export class ControlConsulta {
  private secuencia = 0;
  private huellaEnCurso: string | null = null;

  /** Devuelve el número de esta consulta, o null si es idéntica a una que
   *  sigue en vuelo (y no se forzó). */
  iniciar(huella: string, forzar = false): number | null {
    if (!forzar && this.huellaEnCurso === huella) return null;
    this.huellaEnCurso = huella;
    return ++this.secuencia;
  }

  /** true si `n` sigue siendo la consulta más reciente. */
  vigente(n: number): boolean {
    return n === this.secuencia;
  }

  /** Marca la consulta `n` como terminada (éxito o error). */
  terminar(n: number): void {
    if (n === this.secuencia) this.huellaEnCurso = null;
  }

  /** Invalida cualquier consulta en vuelo (p.ej. al salir de la pantalla). */
  invalidar(): void {
    this.secuencia++;
    this.huellaEnCurso = null;
  }
}

/** Huella estable de una consulta para ControlConsulta. */
export function huellaConsulta(...partes: unknown[]): string {
  return JSON.stringify(partes);
}
