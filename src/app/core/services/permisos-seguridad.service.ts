import { Injectable, computed, inject, signal } from '@angular/core';
import { funcionNoDisponible } from '../../shared/utils/dia-comercial.util';
import { AuthService } from './auth.service';
import { EmpresaSesionService } from './empresa-sesion.service';
import { SupabaseService } from './supabase.service';

/** 007 — tienda pública de la empresa activa; '' = no se pudo saber. */
export type EstadoTienda = 'publicada' | 'apagada' | 'sin_licencia' | '';
export interface DatosPanel { tienda: EstadoTienda; usuarios: boolean; almacenamiento: boolean }

/**
 * 005 — qué puede ver el usuario en Seguridad y si su empresa tiene tienda publicada, en una sola consulta (`seguridad.fn_panel`).
 * Solo decide qué se ofrece y qué ruta se abre: el servidor vuelve a validar cada lectura.
 */
@Injectable({ providedIn: 'root' })
export class PermisosSeguridadService {
  private readonly auth = inject(AuthService);
  private readonly sesion = inject(EmpresaSesionService);
  private readonly sb = inject(SupabaseService).cliente;
  private readonly leidos = signal<{ usuario: number; datos: DatosPanel } | null>(null);
  private enCurso: { usuario: number; promesa: Promise<DatosPanel> } | null = null;

  readonly esSuperadmin = computed(() => this.auth.usuarioActual()?.esSuperadmin === true);
  readonly esAdmin = computed(() => this.esSuperadmin() || this.auth.usuarioActual()?.role === 'admin');
  private readonly actuales = computed(() => { const l = this.leidos(); return l && l.usuario === this.auth.usuarioActual()?.id ? l.datos : null; });
  readonly usuarios = computed(() => this.esAdmin() || this.actuales()?.usuarios === true);
  /** También indica si el servidor ya ofrece «Almacenamiento y uso» (script 231). */
  readonly almacenamiento = computed(() => this.actuales()?.almacenamiento === true);
  readonly seguridad = computed(() => this.usuarios() || this.almacenamiento());

  /** Lo ya leído en esta sesión, o lo pregunta. Si el servidor no contesta no se guarda: la siguiente pantalla vuelve a preguntar. */
  async cargar(): Promise<DatosPanel> { return this.actuales() ?? this.leer(); }

  /** Vuelve a preguntar (el panel principal, por si cambió la configuración de la empresa). */
  leer(): Promise<DatosPanel> {
    const usuario = this.auth.usuarioActual()?.id ?? 0;
    if (!usuario) return Promise.resolve({ tienda: '', usuarios: false, almacenamiento: false });
    if (this.enCurso?.usuario === usuario) return this.enCurso.promesa;
    const promesa = this.pedir().then((datos): DatosPanel => { if (datos) this.leidos.set({ usuario, datos }); return datos ?? { tienda: '', usuarios: this.esAdmin(), almacenamiento: false }; })
      .finally(() => { this.enCurso = null; });
    this.enCurso = { usuario, promesa };
    return promesa;
  }

  private async pedir(): Promise<DatosPanel | null> {
    const seguridad = this.sb.schema('seguridad');
    const { data, error } = await seguridad.rpc('fn_panel');
    if (!error) {
      const d = data as { tienda?: EstadoTienda | null; recibe_pedidos?: boolean; usuarios?: boolean; almacenamiento?: boolean } | null;
      // Sin el script 233 el servidor solo informa si la tienda recibe pedidos.
      return { tienda: d?.tienda ?? (d?.recibe_pedidos === true ? 'publicada' : ''), usuarios: d?.usuarios === true, almacenamiento: d?.almacenamiento === true };
    }
    if (!funcionNoDisponible(error)) return null;
    // El servidor todavía no tiene el script 230: la tienda se lee de la empresa y los usuarios los consulta el administrador.
    const { data: e, error: falla } = await seguridad.from('empresa').select('catalogo_publico_activo').eq('id', (await this.sesion.obtener())?.id ?? 0).maybeSingle();
    return falla ? null : { tienda: !e ? '' : e['catalogo_publico_activo'] === true ? 'publicada' : 'apagada', usuarios: this.esAdmin(), almacenamiento: false };
  }
}
