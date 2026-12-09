import { ChangeDetectionStrategy, Component, computed, effect, inject, input, untracked, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ToastService } from '../../../shared/services/toast.service';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ClientesApiService } from '../servicios/clientes-api.service';
import { mensajeErrorClientes } from '../servicios/clientes-errores';
import { contextoClientes } from '../servicios/clientes-sesion';
import { Nota } from '../modelos/clientes.models';

/**
 * Mandato 91.4 (Bloque L) — notas del cliente. Las 200 más recientes vienen
 * de fn_cliente_ficha('notas') (con el total). Crear: cualquier usuario con
 * licencia (si «Notas habilitadas»); editar / fijar / inactivar: autor o
 * administrador (política RLS solo_autor_o_admin_modifica). Sin
 * notificaciones. El autor se resuelve con UNA consulta acotada a los ids.
 */
@Component({
  selector: 'app-notas-seccion',
  standalone: true,
  imports: [DatePipe, ConfirmDialogComponent],
  styleUrl: '../clientes-comun.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (cargando()) {
      <p class="empty">Cargando notas…</p>
    } @else {
      @if (!habilitadas()) {
        <p class="hint">Las notas están deshabilitadas en Parámetros generales: se muestran las existentes, pero no se pueden agregar.</p>
      } @else if (!soloLectura()) {
        <div class="panel" style="padding:12px 14px;margin-bottom:10px;">
          <textarea rows="3" maxlength="4000" placeholder="Escribe una nota…" aria-label="Nueva nota" [value]="nueva()" (input)="nueva.set($any($event.target).value)"></textarea>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;gap:8px;">
            <small class="hint">{{ nueva().length }}/4000</small>
            <button type="button" class="btn-primary small" [disabled]="!nueva().trim() || guardando()" (click)="crear()">
              {{ guardando() ? 'Guardando…' : 'Agregar nota' }}
            </button>
          </div>
        </div>
      }
      <div class="grid-toolbar" style="margin-bottom:8px;">
        <span class="hint">{{ total() }} nota(s){{ total() > notas().length ? ' · se muestran las ' + notas().length + ' más recientes' : '' }}</span>
        <label class="board-filter-field board-filter-checkbox" style="margin:0;">
          <input type="checkbox" [checked]="mostrarInactivas()" (change)="mostrarInactivas.set($any($event.target).checked)" />
          Mostrar inactivas
        </label>
      </div>
      @if (!visibles().length) {
        <p class="empty">Sin notas.</p>
      }
      <ul class="sec-lista">
        @for (n of visibles(); track n.id) {
          <li [class.sec-inactivo]="!n.activo">
            <div class="sec-datos" style="flex:1;">
              <strong>
                {{ autores().get(n.creado_por ?? 0) ?? 'Usuario #' + n.creado_por }}
                <small>{{ n.fecha_creacion | date: 'dd/MM/yyyy HH:mm' }}{{ n.fecha_modificacion ? ' · editada' : '' }}</small>
                @if (n.fijada) {<span class="grid-badge grid-badge-warning">📌 Fijada</span>}
                @if (!n.activo) {<span class="grid-badge grid-badge-muted">Inactiva</span>}
              </strong>
              @if (enEdicion()?.id === n.id) {
                <textarea rows="3" maxlength="4000" [value]="enEdicion()!.texto" (input)="enEdicion.set({ id: n.id, texto: $any($event.target).value })"></textarea>
                <div style="display:flex;gap:6px;margin-top:6px;">
                  <button type="button" class="btn-secondary small" (click)="enEdicion.set(null)">Cancelar</button>
                  <button type="button" class="btn-primary small" [disabled]="!enEdicion()!.texto.trim() || guardando()" (click)="guardarEdicion(n)">Guardar</button>
                </div>
              } @else {
                <span style="white-space:pre-wrap;color:var(--text-strong);font-size:14px;">{{ n.texto }}</span>
              }
            </div>
            @if (puedeModificar(n) && !soloLectura()) {
              <div class="sec-acciones">
                @if (n.activo) {
                  <button type="button" class="grid-action-btn grid-action-icon" title="Editar" aria-label="Editar nota" (click)="enEdicion.set({ id: n.id, texto: n.texto })">✏️</button>
                  <button type="button" class="grid-action-btn grid-action-icon" [title]="n.fijada ? 'Desfijar' : 'Fijar'" (click)="actualizar(n, { fijada: !n.fijada })">📌</button>
                }
                <button type="button" class="grid-action-btn grid-action-icon" [title]="n.activo ? 'Inactivar' : 'Reactivar'" (click)="n.activo ? porInactivar.set(n) : actualizar(n, { activo: true })">
                  {{ n.activo ? '🚫' : '✅' }}
                </button>
              </div>
            }
          </li>
        }
      </ul>
    }
    <app-confirm-dialog
      [visible]="porInactivar() !== null"
      titulo="Inactivar nota"
      mensaje="La nota dejará de mostrarse (se conserva en el historial y se puede reactivar)."
      textoConfirmar="Inactivar"
      (confirmar)="actualizar(porInactivar()!, { activo: false }); porInactivar.set(null)"
      (cancelar)="porInactivar.set(null)"
    />
  `,
})
export class NotasSeccionComponent {
  private readonly api = inject(ClientesApiService);
  private readonly toast = inject(ToastService);
  private readonly ctx = contextoClientes();
  readonly clienteId = input.required<number>();
  readonly soloLectura = input(false);

  protected readonly notas = signal<Nota[]>([]);
  protected readonly total = signal(0);
  protected readonly autores = signal(new Map<number, string>());
  protected readonly cargando = signal(true);
  protected readonly guardando = signal(false);
  protected readonly habilitadas = signal(true);
  protected readonly nueva = signal('');
  protected readonly mostrarInactivas = signal(false);
  protected readonly enEdicion = signal<{ id: number; texto: string } | null>(null);
  protected readonly porInactivar = signal<Nota | null>(null);

  protected readonly visibles = computed(() =>
    this.notas()
      .filter((n) => this.mostrarInactivas() || n.activo)
      .sort((a, b) => Number(b.fijada) - Number(a.fijada) || b.fecha_creacion.localeCompare(a.fecha_creacion)),
  );

  /** Cambia cuando la ficha invalida su caché (p.ej. tras editar el cliente): recarga la sección. */
  readonly version = input(0);

  constructor() {
    effect(() => {
      this.version();
      untracked(() => void this.iniciar());
    });
  }

  private async iniciar(): Promise<void> {
    this.cargando.set(true);
    try {
      const p = await this.api.parametros().catch(() => null);
      this.habilitadas.set(p?.notas_habilitadas ?? true);
      await this.recargar();
    } finally {
      this.cargando.set(false);
    }
  }

  private async recargar(): Promise<void> {
    try {
      const r = await this.api.fichaNotas(this.clienteId());
      this.notas.set(r.notas ?? []);
      this.total.set(r.total ?? 0);
      const faltan = (r.notas ?? []).map((n) => n.creado_por ?? 0).filter((id) => id && !this.autores().has(id));
      if (faltan.length) {
        const nombres = await this.api.nombresUsuarios(faltan);
        this.autores.set(new Map([...this.autores(), ...nombres]));
      }
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    }
  }

  protected puedeModificar(n: Nota): boolean {
    return this.ctx.esAdmin || n.creado_por === this.ctx.usuarioId;
  }

  protected async crear(): Promise<void> {
    const texto = this.nueva().trim();
    if (!texto || this.guardando()) return;
    this.guardando.set(true);
    try {
      await this.api.crearNota(this.clienteId(), texto);
      this.nueva.set('');
      await this.recargar();
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected async guardarEdicion(n: Nota): Promise<void> {
    const e = this.enEdicion();
    if (!e) return;
    await this.actualizar(n, { texto: e.texto.trim() });
    this.enEdicion.set(null);
  }

  protected async actualizar(n: Nota, cambios: Partial<Pick<Nota, 'texto' | 'fijada' | 'activo'>>): Promise<void> {
    if (this.guardando()) return;
    this.guardando.set(true);
    try {
      await this.api.actualizarNota({ id: n.id, cliente_id: n.cliente_id, ...cambios });
      await this.recargar();
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.guardando.set(false);
    }
  }
}
