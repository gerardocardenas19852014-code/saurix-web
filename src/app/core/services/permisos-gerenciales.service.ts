import { Injectable, computed, inject, signal } from '@angular/core';
import { FUNCIONES_SERVIDOR } from '../config/funciones-servidor';
import { AuthService } from './auth.service';
import { SupabaseService } from './supabase.service';

export interface PermisosGerenciales { costos: boolean; caja: boolean; veCostos: boolean; inventarioOperar?: boolean; inventarioCatalogos?: boolean }

/**
 * 025 — permisos «reportes.costos» y «reportes.caja» del usuario, consultados UNA vez por sesión y empresa.
 * Solo decide qué mostrar: el servidor vuelve a validar cada consulta. Mientras no se conocen, no se muestran costos.
 */
@Injectable({ providedIn: 'root' })
export class PermisosGerencialesService {
  private readonly auth = inject(AuthService);
  private readonly sb = inject(SupabaseService).cliente;
  private readonly leidos = signal<{ clave: string; p: PermisosGerenciales } | null>(null);
  private enCurso: { clave: string; promesa: Promise<PermisosGerenciales> } | null = null;

  private readonly clave = computed(() => { const u = this.auth.usuarioActual(); return u ? `${u.id}:${u.empresaId ?? 0}:${u.role}` : ''; });
  readonly esAdmin = computed(() => { const u = this.auth.usuarioActual(); return u?.role === 'admin' || u?.esSuperadmin === true; });
  private readonly actuales = computed(() => { const l = this.leidos(); return l && l.clave === this.clave() ? l.p : null; });
  readonly costos = computed(() => this.esAdmin() || this.actuales()?.costos === true);
  readonly caja = computed(() => this.esAdmin() || this.actuales()?.caja === true);
  /** Pantallas de Inventario y Compras: respeta si la restricción de costos ya está activada en el servidor. */
  readonly veCostos = computed(() => !FUNCIONES_SERVIDOR.costosPorPermiso || this.esAdmin() || this.actuales()?.veCostos === true);

  /** 037 — solo para avisar antes de capturar; mientras no se conoce no estorba: el servidor decide. */
  readonly inventarioOperar = computed(() => this.esAdmin() || this.actuales()?.inventarioOperar !== false);
  readonly inventarioCatalogos = computed(() => this.esAdmin() || this.actuales()?.inventarioCatalogos !== false);

  async cargar(): Promise<PermisosGerenciales> {
    const clave = this.clave(); const nada = { costos: false, caja: false, veCostos: false };
    if (!clave) return nada;
    if (this.esAdmin()) return { costos: true, caja: true, veCostos: true };
    if (this.actuales()) return this.actuales()!;
    if (this.enCurso?.clave === clave) return this.enCurso.promesa;
    const promesa = (async () => {
      const { data, error } = await this.sb.schema('ventas').rpc('fn_rep_permisos');
      if (error) return nada; // no se guarda: la siguiente pantalla vuelve a preguntar
      const d = data as { costos?: boolean; caja?: boolean; ve_costos?: boolean; inventario_operar?: boolean; inventario_catalogos?: boolean } | null;
      // Sin «ve_costos» el servidor aún no tiene la restricción (script 197): todos ven costos, como hasta hoy.
      const p = { costos: d?.costos === true, caja: d?.caja === true, veCostos: d?.ve_costos ?? true, inventarioOperar: d?.inventario_operar ?? true, inventarioCatalogos: d?.inventario_catalogos ?? true };
      this.leidos.set({ clave, p });
      return p;
    })();
    this.enCurso = { clave, promesa };
    try { return await promesa; } finally { this.enCurso = null; }
  }
}
