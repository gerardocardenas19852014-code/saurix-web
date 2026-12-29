import { DestroyRef, Injectable, Injector, Signal, WritableSignal, afterNextRender, computed, effect, inject, signal, untracked } from '@angular/core';
import { AuthService } from '../../core/services/auth.service';
import { AreaReporte, ultimoCambio } from '../../core/utils/cambios-servidor.util';

/**
 * 058 — conserva cada consulta mientras dura la sesión: al volver de otra pantalla está como se dejó, sin consultar de nuevo.
 * Solo en memoria (nunca en localStorage) y solo la página visible. Se vacía al cerrar sesión y al cambiar de usuario, empresa
 * o rol; entrar o salir del modo soporte recarga la aplicación y también la vacía.
 */
@Injectable({ providedIn: 'root' })
export class MemoriaReportesService {
  private readonly estados = new Map<string, unknown>();
  private readonly auth = inject(AuthService);
  private readonly sesion = computed(() => { const u = this.auth.usuarioActual(); return u ? `${u.id}.${u.empresaId ?? 0}.${(u as { empresaActivaId?: number | null }).empresaActivaId ?? 0}.${u.role}.${u.esSuperadmin ? 1 : 0}` : ''; });
  private vigente = this.sesion();
  constructor() { effect(() => this.revisar(this.sesion())); }
  private revisar(s: string): void { if (s !== this.vigente) { this.vigente = s; this.estados.clear(); } }
  leer<T>(clave: string): T | undefined { this.revisar(untracked(this.sesion)); return this.estados.get(clave) as T | undefined; }
  guardar(clave: string, e: unknown): void { const s = untracked(this.sesion); this.revisar(s); if (s) this.estados.set(clave, e); }
  olvidar(clave: string): void { this.estados.delete(clave); }
}

/** Deja la página en `destino`. La tabla se dibuja en los cuadros siguientes: se espera a que vuelva a medir lo suficiente. */
export function restaurarDesplazamiento(destino: number, injector: Injector): void {
  let intentos = 0;
  const ubicar = (): void => {
    const cabe = document.documentElement.scrollHeight - window.innerHeight >= destino;
    if (++intentos < 20 && (intentos < 3 || !cabe)) { requestAnimationFrame(ubicar); return; }
    window.scrollTo({ top: destino, behavior: 'instant' });
  };
  afterNextRender(() => requestAnimationFrame(ubicar), { injector });
}

/** Una propiedad que no es signal (por ejemplo, los filtros aplicados). */
export interface CampoPropio<T> { leer: () => T; poner: (v: T) => void }
export const propio = <T>(leer: () => T, poner: (v: T) => void): CampoPropio<T> => ({ leer, poner });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Campos = Record<string, WritableSignal<any> | CampoPropio<any>>;

export interface OpcionesVentana {
  area: AreaReporte;
  /** Lo que el usuario eligió: siempre se conserva. */
  filtros: Campos;
  /** Lo consultado (filas, totales, página, filtros aplicados): se conserva completo o no se conserva. */
  resultados: Campos;
  /** La señal con las filas: cuando cambia, la consulta es nueva. */
  consulta: Signal<unknown>;
  /** Hay una consulta en curso. Si se sale así, vuelve con los filtros y sin resultados a medias. */
  ocupado: () => boolean;
}

/** Conserva una ventana de consulta que no usa ReporteComponent. Se llama en el constructor o al declarar un campo. */
export function conservarVentana(clave: string, o: OpcionesVentana): { restaurada: boolean; desactualizada: Signal<boolean> } {
  const memoria = inject(MemoriaReportesService); const injector = inject(Injector);
  const leer = (c: Campos) => Object.fromEntries(Object.entries(c).map(([k, x]) => [k, typeof x === 'function' ? untracked(x) : x.leer()]));
  const poner = (c: Campos, v: Record<string, unknown>) => { for (const [k, x] of Object.entries(c)) if (k in v) { if (typeof x === 'function') x.set(v[k]); else x.poner(v[k]); } };
  interface Foto { filtros: Record<string, unknown>; resultados: Record<string, unknown> | null; momento: number; desplazamiento: number }
  const e = memoria.leer<Foto>(clave);
  if (e) { poner(o.filtros, e.filtros); if (e.resultados) poner(o.resultados, e.resultados); restaurarDesplazamiento(e.desplazamiento, injector); }
  const momento = signal(e?.resultados ? e.momento : 0);
  let vista = untracked(o.consulta);
  effect(() => { const c = o.consulta(); if (c !== vista) { vista = c; momento.set(Date.now()); } });
  let posicion = 0; const alDesplazar = () => { posicion = window.scrollY; };
  window.addEventListener('scroll', alDesplazar, { passive: true });
  inject(DestroyRef).onDestroy(() => {
    window.removeEventListener('scroll', alDesplazar);
    memoria.guardar(clave, { filtros: leer(o.filtros), resultados: o.ocupado() ? null : leer(o.resultados), momento: untracked(momento), desplazamiento: posicion } satisfies Foto);
  });
  return { restaurada: !!e?.resultados, desactualizada: computed(() => momento() > 0 && ultimoCambio()[o.area] > momento()) };
}
