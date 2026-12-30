import { ChangeDetectionStrategy, Component, ElementRef, HostListener, OutputEmitterRef, computed, inject, output, signal, viewChild } from '@angular/core';
import { AuthService } from '../../../core/services/auth.service';
import { IconoComponent } from '../../../shared/components/icono/icono.component';
import { nombreCompletoUsuario } from '../../seguridad/usuarios/usuario.model';

/** 002.07 — avatar, nombre y rol del usuario en sesión, con su menú. */
@Component({
  selector: 'app-menu-cuenta',
  standalone: true,
  imports: [IconoComponent],
  templateUrl: './menu-cuenta.component.html',
  styleUrl: './menu-cuenta.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MenuCuentaComponent {
  readonly perfil = output<void>();
  readonly salir = output<void>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly abierto = signal(false);
  private readonly boton = viewChild.required<ElementRef<HTMLButtonElement>>('boton');

  private readonly usuario = inject(AuthService).usuarioActual;
  protected readonly nombre = computed(() => this.usuario()?.nombre?.trim() || this.usuario()?.nombreUsuario || '');
  protected readonly nombreCompleto = computed(() => { const u = this.usuario(); return (u && nombreCompletoUsuario(u)) || this.nombre(); });
  protected readonly cuenta = computed(() => this.usuario()?.nombreUsuario ?? '');
  protected readonly iniciales = computed(() => {
    const u = this.usuario(); const partes = u?.apellidoPaterno ? [u.nombre, u.apellidoPaterno] : this.nombre().split(/\s+/);
    return partes.slice(0, 2).map((p) => p?.trim().charAt(0) ?? '').join('').toUpperCase();
  });
  protected readonly rol = computed(() => {
    const u = this.usuario(); if (!u) return '';
    if (u.esSuperadmin) return 'Superadministrador';
    return u.role === 'admin' ? 'Administrador' : u.role === 'viewer' ? 'Usuario' : u.role;
  });

  protected alternar(): void {
    this.abierto.update((v) => !v);
    if (this.abierto()) setTimeout(() => this.opcionesMenu()[0]?.focus());
  }

  private opcionesMenu(): HTMLElement[] {
    return [...this.host.nativeElement.querySelectorAll<HTMLElement>('[role=menuitem]')];
  }

  protected tecla(evento: KeyboardEvent): void {
    if (evento.key === 'Tab') { this.abierto.set(false); return; }
    const opciones = this.opcionesMenu(); const i = opciones.indexOf(document.activeElement as HTMLElement);
    const destino = { ArrowDown: (i + 1) % opciones.length, ArrowUp: (i - 1 + opciones.length) % opciones.length, Home: 0, End: opciones.length - 1 }[evento.key];
    if (destino === undefined) return;
    evento.preventDefault();
    opciones[destino]?.focus();
  }

  protected elegir(accion: OutputEmitterRef<void>): void {
    this.abierto.set(false);
    accion.emit();
  }

  @HostListener('document:click', ['$event'])
  protected clicFuera(evento: MouseEvent): void {
    if (this.abierto() && !this.host.nativeElement.contains(evento.target as Node | null)) this.abierto.set(false);
  }

  @HostListener('keydown.escape', ['$event'])
  protected escape(evento: Event): void {
    if (!this.abierto()) return;
    evento.stopPropagation();
    this.abierto.set(false);
    this.boton().nativeElement.focus();
  }
}
