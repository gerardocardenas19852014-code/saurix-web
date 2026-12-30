import { Injectable, inject, signal } from '@angular/core';
import { Observable, firstValueFrom, from } from 'rxjs';
import { DataClientService } from './data-client.service';
import { Usuario } from '../../features/seguridad/usuarios/usuario.model';
import { BitacoraService } from '../../shared/services/bitacora.service';
import { hashPassword } from '../../shared/utils/password.util';
import { SupabaseService } from './supabase.service';
import { filaACamel } from './supabase-data-client.service';
import { LicenciaModulosService } from './licencia-modulos.service';
import { ToastService } from '../../shared/services/toast.service';
import { capturaEnCurso } from '../utils/estado-version.util';
import { cargarZonaComercial, establecerZonaComercial } from '../../shared/utils/dia-comercial.util';

const STORAGE_KEY = 'saurix.sesion';

/** 001.05 — el servidor no respondió. No dice nada de la cuenta (V11). */
export function mensajeSinServicio(): string {
  return typeof navigator !== 'undefined' && navigator.onLine === false
    ? 'No hay conexión a internet. Revisa tu red e inténtalo de nuevo.'
    : 'Saurix no está disponible en este momento. Inténtalo de nuevo en unos minutos.';
}

/** Supabase Auth: sin respuesta (estado 0) o falla del servidor; no es un rechazo de la contraseña. */
const sinRespuesta = (e: { name?: string; status?: number }): boolean => e.name === 'AuthRetryableFetchError' || !e.status || e.status >= 500;
/** El servidor no contestó: no dice nada de la cuenta, así que no es motivo para cerrar la sesión (H2). */
class ServidorSinRespuesta extends Error {}
const MODULO_BITACORA = 'Seguridad / Usuarios';

/**
 * Sesión de la app contra Supabase Auth, con reglas reales de acceso:
 *  - la contraseña SÍ se valida (hash SHA-256 vía password.util);
 *  - un usuario marcado "Activo: No" no puede iniciar sesión;
 *  - un usuario fuera de su rango de vigencia tampoco puede iniciar sesión.
 * Cualquier usuario se da de alta desde el módulo de Usuarios o desde
 * Empresas (primer admin), nunca desde la pantalla de login.
 *
 * La sesión se guarda en localStorage (clave `saurix.sesion`) para que
 * sobreviva a un refresh, pero es solo un espejo del registro real en
 * Supabase (tabla seguridad.usuario) — nunca la fuente de verdad.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly data = inject(DataClientService);
  // BitacoraService NO depende de AuthService (a propósito, ver bitacora.service.ts),
  // así que esta inyección es de un solo sentido y no forma un ciclo.
  private readonly bitacora = inject(BitacoraService);
  private readonly licencia = inject(LicenciaModulosService);
  private readonly avisos = inject(ToastService);

  readonly usuarioActual = signal<Usuario | null>(this.leerSesionGuardada());

  private readonly sb = inject(SupabaseService).cliente;

  constructor() {
    // Si Supabase cierra la sesión por su cuenta (token vencido, cierre en
    // otra pestaña), la app también la cierra.
    this.sb.auth.onAuthStateChange((evento) => {
      if (evento === 'SIGNED_OUT') this.limpiarSesionLocal();
    });
  }

  iniciarSesion(nombreUsuario: string, password: string): Observable<Usuario> {
    return from(this.iniciarSesionSupabase(nombreUsuario, password));
  }

  /**
   * Al arrancar la app: confirma que la sesión de Auth guardada sigue viva
   * y recarga el perfil (rol, activo, vigencia pueden haber cambiado). Si
   * no hay sesión válida, deja la app sin usuario.
   *
   * H2: si el servidor no contesta (sin internet, falla temporal) la sesión se conserva; solo se cierra cuando el
   * servidor responde que ya no vale. Sin respuesta no se puede leer ni guardar nada: cada consulta la valida la base.
   */
  async restaurarSesion(): Promise<void> {
    // Sin red, renovar la sesión se reintenta durante medio minuto con la pantalla en blanco: no se intenta.
    if (navigator.onLine === false && this.usuarioActual()) { this.esperarServidor(); return; }
    const { data, error } = await this.sb.auth.getSession();
    if (!data.session) {
      // Sesión por renovar y sin respuesta: Supabase la conserva y la renueva al volver la conexión.
      if (error && sinRespuesta(error) && this.usuarioActual()) this.esperarServidor();
      else this.limpiarSesionLocal();
      return;
    }
    try {
      const perfil = await this.cargarPerfilSupabase(data.session.user.id);
      this.validarAcceso(perfil);
      this.establecerSesion(perfil);
      await this.licencia.cargar();
      await cargarZonaComercial(this.sb); // 91.4.3.13 (D-ZONA): zona del día comercial de la empresa
    } catch (e) {
      if (e instanceof ServidorSinRespuesta && this.usuarioActual()) { this.esperarServidor(); return; }
      await this.sb.auth.signOut();
      this.limpiarSesionLocal();
    }
  }

  /** Se abrió sin servidor: avisa y, al volver la red, recarga una vez para validar la cuenta y leer los datos. */
  private esperarServidor(): void {
    this.avisos.advertencia(`${mensajeSinServicio()} Tu sesión sigue abierta.`);
    window.addEventListener('online', () => { if (!capturaEnCurso()) window.location.reload(); }, { once: true });
  }

  /**
   * Refresca la sesión guardada con un registro de Usuario ya actualizado
   * (p.ej. después de que el propio usuario cambia su contraseña en "Mi
   * Perfil") — sin esto, `usuarioActual()` se quedaría con los datos viejos
   * hasta el próximo login.
   */
  actualizarSesion(usuario: Usuario): void {
    this.establecerSesion(usuario);
  }

  cerrarSesion(): void {
    this.limpiarSesionLocal();
    this.licencia.limpiar();
    void this.sb.auth.signOut();
  }

  private limpiarSesionLocal(): void {
    establecerZonaComercial(null);
    this.usuarioActual.set(null);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* localStorage no disponible; se ignora */
    }
  }

  // ── Modo Supabase ─────────────────────────────────────────────────────
  // La contraseña la valida Supabase Auth (con su propio límite de
  // intentos). La app guarda en Auth el hash SHA-256 de la contraseña —el
  // mismo que ya producen Usuarios y Mi Perfil—, así que aquí también se
  // envía el hash. Si la cuenta se creó desde el panel de Supabase con la
  // contraseña en claro, se acepta una vez y se migra al formato de la app.
  private async iniciarSesionSupabase(nombreUsuario: string, password: string): Promise<Usuario> {
    const sb = this.sb;
    const generico = 'Usuario o contraseña incorrectos.';
    const demasiados = 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.';
    const usuario = nombreUsuario.trim();
    const hash = await hashPassword(password);
    let intento: Awaited<ReturnType<typeof sb.auth.signInWithPassword>>;

    if (usuario.includes('@')) {
      // Con correo: Supabase Auth directamente (no hay nada que resolver).
      intento = await sb.auth.signInWithPassword({ email: usuario, password: hash });
      if (intento.error) {
        if (sinRespuesta(intento.error)) throw new Error(mensajeSinServicio());
        const enClaro = await sb.auth.signInWithPassword({ email: usuario, password });
        if (enClaro.error) {
          if (intento.error.status === 429 || enClaro.error.status === 429) throw new Error(demasiados);
          if (sinRespuesta(enClaro.error)) throw new Error(mensajeSinServicio());
          throw new Error(generico);
        }
        intento = enClaro;
        await sb.auth.updateUser({ password: hash });
      }
    } else {
      // Con nombre de usuario: el correo se resuelve EN EL SERVIDOR (Edge acceso-usuarios, Mandato 91.4.3.11 · V11).
      // El navegador nunca recibe el correo de la cuenta; usuario inexistente y contraseña incorrecta responden igual.
      const { data, error } = await sb.functions.invoke('acceso-usuarios', {
        body: { accion: 'iniciar', usuario, password_hash: hash, password },
      });
      if (error) {
        const estado = (error as { context?: { status?: number } }).context?.status;
        if (estado === 429) throw new Error(demasiados);
        if (estado === 401) throw new Error(generico);
        throw new Error(mensajeSinServicio());
      }
      const respuesta = data as { access_token?: string; refresh_token?: string; migrar?: boolean };
      if (!respuesta?.access_token || !respuesta.refresh_token) throw new Error(generico);
      const sesion = await sb.auth.setSession({ access_token: respuesta.access_token, refresh_token: respuesta.refresh_token });
      if (sesion.error || !sesion.data.user) throw new Error(generico);
      intento = { data: { user: sesion.data.user, session: sesion.data.session! }, error: null } as typeof intento;
      if (respuesta.migrar) await sb.auth.updateUser({ password: hash });
    }

    let perfil: Usuario;
    try {
      perfil = await this.cargarPerfilSupabase(intento.data.user!.id);
      this.validarAcceso(perfil);
    } catch (error) {
      await sb.auth.signOut();
      throw error;
    }

    const actualizado = await firstValueFrom(
      this.data.modificacion<Usuario>('Usuario', { id: perfil.id, ultimoAcceso: new Date().toISOString() }),
    );
    this.bitacora
      .registrar({
        modulo: MODULO_BITACORA,
        entidad: 'Usuario',
        accion: 'Inicio de sesión',
        registroId: actualizado.id,
        usuario: actualizado.nombreUsuario,
      })
      .subscribe({ error: () => undefined });
    this.establecerSesion(actualizado);
    await this.licencia.cargar();
    await cargarZonaComercial(this.sb); // 91.4.3.13 (D-ZONA): zona del día comercial de la empresa
    return actualizado;
  }

  private async cargarPerfilSupabase(authUserId: string): Promise<Usuario> {
    const { data, error, status } = await this.sb
      .schema('seguridad')
      .from('usuario')
      .select('*')
      .eq('auth_user_id', authUserId)
      .maybeSingle();
    if (error) throw new (!status || status >= 500 ? ServidorSinRespuesta : Error)(mensajeSinServicio());
    if (!data) throw new Error('Tu cuenta no tiene un perfil de usuario en Saurix.');
    return filaACamel(data) as unknown as Usuario;
  }

  private validarAcceso(usuario: Usuario): void {
    const hoy = new Date().toISOString().slice(0, 10);
    if (!usuario.activo) throw new Error('Este usuario está inactivo. Contacta a un administrador.');
    if (hoy < usuario.fechaInicioVigencia || hoy > usuario.fechaFinVigencia) {
      throw new Error('La vigencia de este usuario no está activa.');
    }
  }

  private establecerSesion(usuario: Usuario): void {
    this.usuarioActual.set(usuario);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(usuario));
    } catch {
      /* localStorage no disponible; se ignora */
    }
  }

  private leerSesionGuardada(): Usuario | null {
    try {
      const crudo = localStorage.getItem(STORAGE_KEY);
      return crudo ? (JSON.parse(crudo) as Usuario) : null;
    } catch {
      return null;
    }
  }
}
