import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { DataClientService } from '../../core/services/data-client.service';

export type EntidadMotivo = 'MotivoCancelacion' | 'MotivoSalida';
export interface Motivo { id: number; nombre: string; clasificacion?: string; requiereObservacion: boolean; activo: boolean }

/** 021 — la clasificación es explícita: solo «Merma» cuenta como pérdida en los reportes. */
export const CLASIFICACIONES_SALIDA: { valor: string; etiqueta: string }[] = [
  { valor: 'merma', etiqueta: 'Merma' }, { valor: 'consumo_interno', etiqueta: 'Consumo interno' }, { valor: 'muestra', etiqueta: 'Muestra' },
  { valor: 'donacion', etiqueta: 'Donación' }, { valor: 'ajuste_administrativo', etiqueta: 'Ajuste administrativo' }, { valor: 'otro', etiqueta: 'Otro' },
];

/** Motivos activos de la empresa: se piden la primera vez que se necesitan y se olvidan al cambiar el catálogo o la empresa. */
@Injectable({ providedIn: 'root' })
export class MotivosService {
  private readonly data = inject(DataClientService);
  private readonly auth = inject(AuthService);
  private readonly cache = signal<Record<string, Motivo[]>>({});
  private clave(e: EntidadMotivo): string { const u = this.auth.usuarioActual(); return `${e}:${u?.id ?? 0}:${u?.empresaId ?? 0}`; }

  activos(e: EntidadMotivo): Motivo[] { return this.cache()[this.clave(e)] ?? []; }
  async cargar(e: EntidadMotivo): Promise<Motivo[]> {
    if (this.activos(e).length) return this.activos(e);
    const { filas } = await firstValueFrom(this.data.listarPagina<Motivo>(e, { activo: true }, 0, 200, { columna: 'nombre' }));
    // «Otro» al final: es el último recurso.
    const lista = [...filas].sort((a, b) => Number(a.nombre === 'Otro') - Number(b.nombre === 'Otro') || a.nombre.localeCompare(b.nombre, 'es'));
    this.cache.update((c) => ({ ...c, [this.clave(e)]: lista }));
    return lista;
  }
  olvidar(): void { this.cache.set({}); }
}

const MENSAJES: [RegExp, string][] = [
  [/MOTIVO_INVALIDO/, 'Elige un motivo vigente.'],
  [/OBSERVACION_REQUERIDA/, 'Este motivo necesita una observación.'],
  [/VERSION_DESACTUALIZADA/, 'Saurix se actualizó. Recarga la página para continuar; no se registró nada.'],
  [/permission denied for/, 'No tienes permiso para esta operación, o esta pestaña tiene una versión anterior. Recarga la página y vuelve a intentarlo.'],
];
export function mensajeMotivo(e: unknown, omision: string): string {
  const t = (e as { message?: string } | null)?.message ?? '';
  return MENSAJES.find(([r]) => r.test(t))?.[1] ?? (t.replace(/^[A-Z_]{6,}:\s*/, '') || omision);
}
