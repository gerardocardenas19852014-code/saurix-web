import { signal } from '@angular/core';
import { ColumnaCsv } from './csv.util';

/**
 * Mandato 90.5 — exportación CSV de grandes volúmenes (SAURIX-CAT-001 v1.1,
 * sección "Exportaciones"):
 *
 * - Acción explícita del usuario; respeta los filtros y el orden APLICADOS
 *   (la pantalla los congela en `obtenerLote`).
 * - Pide los datos en lotes (nunca una petición gigante ni solo la página
 *   visible) y convierte cada lote a texto CSV en cuanto llega: en memoria
 *   solo queda el texto, nunca el arreglo completo de objetos.
 * - Expone progreso (`procesadas`/`total`) y permite cancelar; al cancelar
 *   no se descarga nada.
 * - Una sola exportación a la vez por pantalla (evita solicitudes
 *   duplicadas por doble clic).
 * - El aislamiento por empresa lo sigue dando RLS en cada lote.
 */
export class ExportacionLotes {
  readonly activa = signal(false);
  readonly procesadas = signal(0);
  readonly total = signal(0);
  /** Mandato 90.6: motivo por el que la última exportación NO descargó
   *  archivo (cancelada o error). null si terminó bien o no ha corrido. */
  readonly resultado = signal<{ tipo: 'cancelada' | 'error'; texto: string } | null>(null);
  private cancelada = false;

  cancelar(): void {
    this.cancelada = true;
  }

  descartarResultado(): void {
    this.resultado.set(null);
  }

  /**
   * @param obtenerLote  pide las filas [desde, desde+cantidad) con los filtros
   *                     y orden aplicados; devuelve filas + total real.
   * @param transformar  convierte una fila de servidor a la fila del CSV.
   * @returns cantidad exportada, o null si se canceló / ya había una en curso.
   */
  async ejecutar<F, C extends Record<string, unknown>>(opciones: {
    nombreArchivo: string;
    columnas: ColumnaCsv<C>[];
    obtenerLote: (desde: number, cantidad: number) => Promise<{ filas: F[]; total: number }>;
    transformar: (fila: F) => C;
    tamanoLote?: number;
  }): Promise<number | null> {
    if (this.activa()) return null;
    const tamanoLote = opciones.tamanoLote ?? 1000;
    this.cancelada = false;
    this.resultado.set(null);
    this.activa.set(true);
    this.procesadas.set(0);
    this.total.set(0);
    try {
      const partes: string[] = ['﻿' + opciones.columnas.map((c) => escaparCsv(c.etiqueta)).join(',')];
      let desde = 0;
      let total = Infinity;
      const avisarCancelada = () => {
        this.resultado.set({ tipo: 'cancelada', texto: 'Exportación cancelada: no se descargó ningún archivo.' });
        return null;
      };
      while (desde < total) {
        if (this.cancelada) return avisarCancelada();
        const { filas, total: totalReal } = await opciones.obtenerLote(desde, tamanoLote);
        if (this.cancelada) return avisarCancelada();
        total = totalReal;
        this.total.set(totalReal);
        if (filas.length === 0) break;
        for (const fila of filas) {
          const c = opciones.transformar(fila);
          partes.push(opciones.columnas.map((col) => escaparCsv(c[col.clave])).join(','));
        }
        desde += filas.length;
        this.procesadas.set(Math.min(desde, totalReal));
      }
      descargarTexto(opciones.nombreArchivo, partes.join('\r\n'));
      return partes.length - 1;
    } catch (e) {
      // Un lote falló (red, sesión vencida, servidor): NO se descarga un
      // archivo parcial; se informa y la pantalla queda lista para reintentar.
      const detalle = e instanceof Error && e.message ? ` (${e.message})` : '';
      this.resultado.set({
        tipo: 'error',
        texto: `No se pudo completar la exportación${detalle}. No se descargó ningún archivo; intenta de nuevo.`,
      });
      return null;
    } finally {
      this.activa.set(false);
    }
  }
  /**
   * Mandato 91.4 — variante por CURSOR (keyset) para RPC que devuelven
   * `{filas, cursor, fin}` sin total (p.ej. clientes.fn_clientes_exportar_lote).
   * El progreso muestra registros procesados; `totalEstimado` (si se conoce,
   * p.ej. el conteo de la última búsqueda) solo sirve de referencia visual.
   * `protegerFormulas`: antepone un apóstrofo a los valores que empiezan con
   * = + - @ TAB o CR (inyección de fórmulas en Excel/LibreOffice).
   * Nunca descarga un archivo parcial: si un lote falla o se cancela, no hay archivo.
   */
  async ejecutarPorCursor<F, C extends Record<string, unknown>, K>(opciones: {
    nombreArchivo: string;
    columnas: ColumnaCsv<C>[];
    obtenerLote: (cursor: K | null) => Promise<{ filas: F[]; cursor: K | null; fin: boolean }>;
    transformar: (fila: F) => C;
    totalEstimado?: number;
    protegerFormulas?: boolean;
    maximoLotes?: number;
  }): Promise<number | null> {
    if (this.activa()) return null;
    const escapar = opciones.protegerFormulas ? escaparCsvSeguro : escaparCsv;
    this.cancelada = false;
    this.resultado.set(null);
    this.activa.set(true);
    this.procesadas.set(0);
    this.total.set(opciones.totalEstimado ?? 0);
    try {
      const partes: string[] = ['\uFEFF' + opciones.columnas.map((c) => escapar(c.etiqueta)).join(',')];
      let cursor: K | null = null;
      let procesadas = 0;
      const maximo = opciones.maximoLotes ?? 10000;
      for (let lote = 0; lote < maximo; lote++) {
        if (this.cancelada) return this.marcarCancelada();
        const r = await opciones.obtenerLote(cursor);
        if (this.cancelada) return this.marcarCancelada();
        for (const fila of r.filas) {
          const c = opciones.transformar(fila);
          partes.push(opciones.columnas.map((col) => escapar(c[col.clave])).join(','));
        }
        procesadas += r.filas.length;
        this.procesadas.set(procesadas);
        if (procesadas > this.total()) this.total.set(procesadas);
        if (r.fin || r.cursor === null || r.filas.length === 0) {
          this.total.set(procesadas);
          descargarTexto(opciones.nombreArchivo, partes.join('\r\n'));
          return procesadas;
        }
        cursor = r.cursor;
      }
      throw new Error('se alcanzó el máximo de lotes sin terminar');
    } catch (e) {
      const detalle = e instanceof Error && e.message ? ` (${e.message})` : '';
      this.resultado.set({
        tipo: 'error',
        texto: `No se pudo completar la exportación${detalle}. No se descargó ningún archivo; intenta de nuevo.`,
      });
      return null;
    } finally {
      this.activa.set(false);
    }
  }

  private marcarCancelada(): null {
    this.resultado.set({ tipo: 'cancelada', texto: 'Exportación cancelada: no se descargó ningún archivo.' });
    return null;
  }
}

/** Mandato 91.4: escape CSV + neutralización de fórmulas (CWE-1236). */
export function escaparCsvSeguro(valor: unknown): string {
  let texto = valor === null || valor === undefined ? '' : String(valor);
  if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  return /[",\n\r]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}


function escaparCsv(valor: unknown): string {
  const texto = valor === null || valor === undefined ? '' : String(valor);
  return /[",\n\r]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

function descargarTexto(nombreArchivo: string, contenido: string): void {
  const blob = new Blob([contenido], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombreArchivo;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
