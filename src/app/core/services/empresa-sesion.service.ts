import { Injectable, inject, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';

export interface EmpresaSesion {
  id: number;
  clave: string;
  nombre: string;
  es_superadmin: boolean;
  es_soporte: boolean;
}

/**
 * Empresa en la que se está trabajando, según el servidor (`seguridad.empresa_sesion`). La comparten la franja de
 * ambiente y el panel de módulos para no preguntarla dos veces.
 */
@Injectable({ providedIn: 'root' })
export class EmpresaSesionService {
  private readonly sb = inject(SupabaseService).cliente;
  private readonly actual = signal<EmpresaSesion | null>(null);
  readonly empresa = this.actual.asReadonly();
  /** El servidor respondió que la cuenta no tiene una empresa vigente (desactivada o eliminada). Una falla de red no cuenta. */
  readonly sinEmpresa = signal(false);
  private enCurso: { usuario: string; promesa: Promise<EmpresaSesion | null> } | null = null;
  private leida = '';

  constructor() {
    // Al iniciar o cerrar sesión cambia la empresa. Supabase repite SIGNED_IN al volver a la pestaña.
    this.sb.auth.onAuthStateChange((evento, sesion) => {
      if (evento === 'SIGNED_OUT') this.limpiar();
      else if (evento === 'SIGNED_IN' || evento === 'USER_UPDATED') setTimeout(() => {
        // Un superadministrador pudo entrar o salir de soporte en otra pestaña: a él sí se le vuelve a leer la empresa.
        if (this.actual()?.es_superadmin) this.leida = '';
        void this.obtener(sesion?.user.id);
      }, 0);
    });
  }

  private limpiar(): void {
    this.enCurso = null; this.leida = ''; this.actual.set(null); this.sinEmpresa.set(false);
  }

  /** La empresa de la sesión; una sola consulta por usuario aunque la pidan varios a la vez. */
  async obtener(usuarioId?: string): Promise<EmpresaSesion | null> {
    const usuario = usuarioId ?? (await this.sb.auth.getSession()).data.session?.user.id ?? '';
    if (!usuario) { this.limpiar(); return null; }
    if (this.leida === usuario) return this.actual();
    if (this.enCurso?.usuario === usuario) return this.enCurso.promesa;
    const promesa = (async () => {
      const { data, error } = await this.sb.schema('seguridad').rpc('empresa_sesion');
      const empresa = ((data as EmpresaSesion[] | null) ?? [])[0] ?? null;
      if (this.enCurso?.usuario !== usuario) return this.actual(); // entró otro usuario mientras tanto
      this.enCurso = null;
      if (!error && empresa) this.leida = usuario; // si falló, la siguiente pantalla vuelve a preguntar
      this.sinEmpresa.set(!error && !empresa);
      this.actual.set(empresa);
      return empresa;
    })();
    this.enCurso = { usuario, promesa };
    return promesa;
  }

  /** Superadministrador: deja la empresa atendida. Recarga completa para que todo vuelva a leerse. */
  async salirDeSoporte(): Promise<void> {
    await this.sb.schema('seguridad').rpc('cambiar_empresa_activa', { p_empresa: null });
    // Se resuelve con document.baseURI para respetar el <base href> del despliegue (Cloudflare «/», GitHub Pages «/saurix-web/»).
    window.location.assign(new URL('modulos', document.baseURI).toString());
  }
}
