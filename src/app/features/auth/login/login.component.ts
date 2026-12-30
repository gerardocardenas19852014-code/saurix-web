import { ChangeDetectionStrategy, Component, ElementRef, HostListener, Injector, afterNextRender, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { rutaSolicitada } from '../../../core/guards/auth.guard';
import { AuthService, mensajeSinServicio } from '../../../core/services/auth.service';
import { CONEXIONES, conexionActual, guardarConexion } from '../../../core/services/conexion';
import { SupabaseService } from '../../../core/services/supabase.service';
import { VERSION_TEXTO, enlaceSoporte } from '../../../core/version';
import { IconoComponent } from '../../../shared/components/icono/icono.component';
import { NombreIcono } from '../../../shared/components/icono/iconos';
import { OpcionesModulosService } from '../modulos/opciones-modulos.service';

const USUARIO_RECORDADO_KEY = 'saurix.usuarioRecordado';

function leerUsuarioRecordado(): string {
  try {
    return localStorage.getItem(USUARIO_RECORDADO_KEY) ?? '';
  } catch {
    return '';
  }
}

/** 001.03 — presentación comercial: informativa, no da acceso a nada. */
const MODULOS: { icono: NombreIcono; nombre: string }[] = [
  { icono: 'box', nombre: 'Inventario' },
  { icono: 'ticket', nombre: 'Ventas' },
  { icono: 'users', nombre: 'Clientes' },
  { icono: 'store', nombre: 'Tienda en línea' },
];

/** 001 — inicio de sesión. La autenticación vive en AuthService; aquí solo se presenta y se informa. */
@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule, IconoComponent],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly ruta = inject(ActivatedRoute);
  private readonly fb = inject(FormBuilder);
  private readonly injector = inject(Injector);
  private readonly panel = inject(OpcionesModulosService);
  private readonly sb = inject(SupabaseService).cliente;

  protected readonly conexiones = CONEXIONES;
  protected readonly conexion = conexionActual();
  protected readonly version = VERSION_TEXTO;
  protected readonly soporte = enlaceSoporte('acceso');
  protected readonly modulos = MODULOS;

  protected readonly enviando = signal(false);
  protected readonly mensajeError = signal('');
  /** Campos vacíos al intentar entrar; se limpian al escribir. */
  protected readonly faltaUsuario = signal(false);
  protected readonly faltaPassword = signal(false);
  protected readonly verPassword = signal(false);
  protected readonly bloqMayus = signal(false);
  protected readonly sinConexion = signal(typeof navigator !== 'undefined' && navigator.onLine === false);

  // ¿Olvidaste tu contraseña?
  protected readonly modoRecuperar = signal(false);
  protected readonly enviandoRecuperacion = signal(false);
  protected readonly recuperacionEnviada = signal(false);

  private readonly campoUsuario = viewChild<ElementRef<HTMLInputElement>>('campoUsuario');
  private readonly campoPassword = viewChild<ElementRef<HTMLInputElement>>('campoPassword');

  protected readonly form = this.fb.nonNullable.group({
    usuario: [leerUsuarioRecordado(), Validators.required],
    password: ['', Validators.required],
    recordarUsuario: [leerUsuarioRecordado() !== ''],
  });

  constructor() {
    this.enfocar();
  }

  /** Con el usuario ya recordado, el cursor va a la contraseña. */
  private enfocar(): void {
    afterNextRender(() => {
      const conUsuario = this.form.controls.usuario.value.trim() !== '';
      ((conUsuario && this.campoPassword()) || this.campoUsuario())?.nativeElement.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  @HostListener('window:online') protected conRed(): void { this.sinConexion.set(false); }
  @HostListener('window:offline') protected sinRed(): void { this.sinConexion.set(true); }

  /** Cambia de proyecto de Supabase (solo aparece si hay más de uno). */
  cambiarConexion(clave: string): void {
    if (clave === this.conexion.clave) return;
    this.auth.cerrarSesion();
    guardarConexion(clave);
    window.location.reload();
  }

  /** Detecta Bloq Mayús al escribir o hacer clic en la contraseña. */
  revisarMayusculas(evento: KeyboardEvent | MouseEvent): void {
    // El autocompletado del navegador dispara «keydown» sin esta función.
    if (typeof evento.getModifierState === 'function') this.bloqMayus.set(evento.getModifierState('CapsLock'));
  }

  entrar(): void {
    if (this.enviando()) return; // doble clic o Enter repetido: una sola solicitud
    this.mensajeError.set('');
    const { usuario, password, recordarUsuario } = this.form.getRawValue();
    this.faltaUsuario.set(!usuario.trim());
    this.faltaPassword.set(!password);
    if (this.faltaUsuario() || this.faltaPassword()) {
      (this.faltaUsuario() ? this.campoUsuario() : this.campoPassword())?.nativeElement.focus();
      return;
    }
    this.enviando.set(true);
    this.auth.iniciarSesion(usuario, password).subscribe({
      next: () => {
        try {
          if (recordarUsuario) localStorage.setItem(USUARIO_RECORDADO_KEY, usuario.trim());
          else localStorage.removeItem(USUARIO_RECORDADO_KEY);
        } catch {
          /* localStorage no disponible; se ignora */
        }
        void this.continuar();
      },
      error: (error: Error) => {
        this.enviando.set(false);
        this.mensajeError.set(error.message || 'No fue posible iniciar sesión.');
        afterNextRender(() => this.campoPassword()?.nativeElement.select(), { injector: this.injector });
      },
    });
  }

  /** 002.09 — a la dirección solicitada, al único módulo disponible o al panel. Los guards vuelven a validar el acceso. */
  private async continuar(): Promise<void> {
    await this.panel.adelantar().catch(() => undefined);
    const destino = this.panel.destinoInicial(rutaSolicitada(this.ruta.snapshot.queryParamMap.get('volver')));
    const llego = await this.router.navigateByUrl(destino).catch(() => false);
    if (!llego && destino !== '/modulos') await this.router.navigateByUrl('/modulos');
  }

  // ── ¿Olvidaste tu contraseña? ─────────────────────────────────────
  abrirRecuperar(): void {
    this.limpiarAvisos();
    this.recuperacionEnviada.set(false);
    this.modoRecuperar.set(true);
    afterNextRender(() => this.campoUsuario()?.nativeElement.focus({ preventScroll: true }), { injector: this.injector });
  }

  cerrarRecuperar(): void {
    this.limpiarAvisos();
    this.modoRecuperar.set(false);
    this.enfocar();
  }

  private limpiarAvisos(): void {
    this.mensajeError.set(''); this.faltaUsuario.set(false); this.faltaPassword.set(false);
  }

  /**
   * Manda el correo de Supabase con el enlace para elegir una contraseña
   * nueva (pantalla /restablecer). Siempre responde lo mismo, exista o no el
   * usuario, para no revelar qué cuentas hay.
   */
  async enviarRecuperacion(): Promise<void> {
    if (this.enviandoRecuperacion()) return;
    this.mensajeError.set('');
    const usuario = this.form.controls.usuario.value.trim();
    this.faltaUsuario.set(!usuario);
    if (!usuario) { this.campoUsuario()?.nativeElement.focus(); return; }
    this.enviandoRecuperacion.set(true);
    try {
      // El correo se resuelve en el servidor (Edge acceso-usuarios); la respuesta es la misma exista o no la cuenta.
      const destino = new URL('restablecer', document.baseURI).href;
      const { error } = await this.sb.functions.invoke('acceso-usuarios', { body: { accion: 'recuperar', usuario, redirectTo: destino } });
      const estado = error ? ((error as { context?: { status?: number } }).context?.status ?? 0) : 200;
      if (estado === 429) this.mensajeError.set('Demasiados intentos. Espera unos minutos e inténtalo de nuevo.');
      else if (estado === 0 || estado >= 500) this.mensajeError.set(mensajeSinServicio());
      else this.recuperacionEnviada.set(true);
    } catch {
      this.mensajeError.set(mensajeSinServicio());
    } finally {
      this.enviandoRecuperacion.set(false);
    }
  }
}
