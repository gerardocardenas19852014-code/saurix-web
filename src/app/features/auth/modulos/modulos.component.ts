import { ChangeDetectionStrategy, Component, ElementRef, HostListener, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { EmpresaSesionService } from '../../../core/services/empresa-sesion.service';
import { VERSION_TEXTO, enlaceSoporte } from '../../../core/version';
import { IconoComponent } from '../../../shared/components/icono/icono.component';
import { MiPerfilComponent } from '../../../shared/components/mi-perfil/mi-perfil.component';
import { ToastService } from '../../../shared/services/toast.service';
import { ToastComponent } from '../../../shared/components/toast/toast.component';
import { MenuCuentaComponent } from './menu-cuenta.component';
import { OpcionesModulosService } from './opciones-modulos.service';

/** 002 — panel principal: primera ventana después de iniciar sesión. Qué se muestra lo decide OpcionesModulosService. */
@Component({
  selector: 'app-modulos',
  standalone: true,
  imports: [RouterLink, NgTemplateOutlet, IconoComponent, MenuCuentaComponent, MiPerfilComponent, ToastComponent],
  templateUrl: './modulos.component.html',
  styleUrl: './modulos.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModulosComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly panel = inject(OpcionesModulosService);
  protected readonly empresa = inject(EmpresaSesionService).empresa;
  protected readonly sinEmpresa = inject(EmpresaSesionService).sinEmpresa;
  protected readonly version = VERSION_TEXTO;
  protected readonly soporte = enlaceSoporte('sistema');

  private readonly toast = inject(ToastService);

  private readonly leido = signal(false);
  protected readonly listo = computed(() => this.panel.lista() || this.leido());
  protected readonly principales = computed(() => this.panel.seccion('principal'));
  protected readonly administracion = computed(() => this.panel.seccion('administracion'));
  protected readonly otros = computed(() => this.panel.seccion('otros'));
  protected readonly otrosAbierto = signal(false);
  /** El orden solo cambió si hay favoritos entre lo que hoy se muestra. */
  protected readonly ordenPropio = computed(() => this.panel.opciones().some((o) => this.panel.favoritos().has(o.id)));

  private readonly perfil = viewChild(MiPerfilComponent);

  ngOnInit(): void {
    void this.panel.preparar().catch(() => undefined).finally(() => this.leido.set(true));
  }

  protected tiendaSinPublicar(): void {
    const dueno = this.auth.usuarioActual()?.esSuperadmin;
    this.toast.advertencia(`La tienda en línea de ${this.empresa()?.nombre ?? 'tu empresa'} todavía no está activada. ${dueno ? 'Actívala en Seguridad › Empresas › Tienda pública.' : 'Pide a soporte de Saurix que la active.'}`);
  }

  /** «Mi perfil» y «Cambiar contraseña» abren la misma ventana existente: Saurix no tiene otra pantalla de perfil. */
  protected abrirPerfil(): void {
    this.perfil()?.abrir();
  }

  @HostListener('document:keydown.escape')
  protected escape(): void {
    this.host.nativeElement.querySelector<HTMLElement>('.modal-overlay')?.click(); // igual que en los módulos (ShellComponent)
  }

  protected salir(): void {
    this.auth.cerrarSesion();
    void this.router.navigateByUrl('/login');
  }
}
