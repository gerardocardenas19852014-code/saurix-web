import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { SupabaseService } from '../../../core/services/supabase.service';
import { bytesLegibles } from '../../../shared/components/indicador-almacenamiento/indicador-almacenamiento.component';
import { ToastService } from '../../../shared/services/toast.service';
import { formatearFechaHoraComercial, funcionNoDisponible } from '../../../shared/utils/dia-comercial.util';
import { retirarArchivos } from '../almacenamiento/retirar-archivos.util';

interface Previa { bloqueos: string[]; archivos: number; archivos_bytes: number; cuota_bytes: number | null; usuarios: number; por_cobrar: number; registros: { modulo: string; concepto: string; registros: number }[] }

/**
 * 008 — eliminar una empresa en dos pasos: primero se elimina de forma recuperable (se apaga y conserva todo) y solo después, con
 * revisión previa y clave escrita, se puede eliminar para siempre. El servidor valida cada paso y lo anota en la bitácora.
 */
@Component({
  selector: 'app-empresa-ciclo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let e = empresa();
    <div class="modal-overlay modal show d-block" (click)="!ocupado() && cerrar.emit()">
      <div class="modal-box modal-dialog modal-content" role="dialog" aria-modal="true" aria-labelledby="t-ciclo" (click)="$event.stopPropagation()">
        @if (!e.fechaBaja) {
          <h3 id="t-ciclo" class="modal-title mb-3">Eliminar {{ e.nombre }}</h3>
          <p>Sus usuarios dejarán de entrar y su tienda se cerrará de inmediato. <b>Se conservan todos sus datos</b>: usuarios, inventario, ventas, clientes, archivos, capacidad y licencias. Podrás reactivarla cuando quieras.</p>
          <label>Motivo (opcional)<input type="text" class="form-control" maxlength="300" [value]="motivo()" (input)="motivo.set($any($event.target).value)" /></label>
          <label>Escribe la clave de la empresa para confirmar: <strong>{{ e.clave }}</strong><input type="text" class="form-control" autocomplete="off" [value]="texto()" (input)="texto.set($any($event.target).value)" /></label>
          <div class="modal-actions">
            <button type="button" class="btn-secondary" [disabled]="ocupado()" (click)="cerrar.emit()">Cancelar</button>
            <button type="button" class="btn-danger" [disabled]="!coincide() || ocupado()" (click)="baja()">{{ ocupado() || 'Eliminar (recuperable)' }}</button>
          </div>
        } @else {
          <h3 id="t-ciclo" class="modal-title mb-3">{{ e.nombre }}</h3>
          <p>Conserva todos sus datos. Eliminada: {{ fecha(e.fechaBaja) }}</p>
          @if (previa(); as p) {
            <h4>Lo que se perdería para siempre</h4>
            <ul class="lista">
              <li>Usuarios y sus accesos<b>{{ p.usuarios }}</b></li>
              <li>Archivos públicos<b>{{ p.archivos }}{{ p.archivos ? ' · ' + b(p.archivos_bytes) : '' }}</b></li>
              <li>Capacidad asignada<b>{{ p.cuota_bytes === null ? 'Sin configurar' : b(p.cuota_bytes) }}</b></li>
              @if (p.por_cobrar) {<li>Saldo por cobrar<b>{{ p.por_cobrar.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }) }}</b></li>}
              @for (r of p.registros; track r.modulo + r.concepto) {<li>{{ r.modulo }}: {{ r.concepto }}<b>{{ r.registros.toLocaleString('es-MX') }}</b></li>}
            </ul>
            @if (p.bloqueos.length) {
              @for (x of p.bloqueos; track x) {<p class="peligro" role="alert">{{ x }}</p>}
            } @else {
              <p class="peligro">No hay forma de deshacerlo. Saurix no guarda respaldo.</p>
              <label>Escribe la clave de la empresa para confirmar: <strong>{{ e.clave }}</strong><input type="text" class="form-control" autocomplete="off" [value]="texto()" (input)="texto.set($any($event.target).value)" /></label>
            }
          }
          <div class="modal-actions">
            <button type="button" class="btn-secondary" [disabled]="ocupado()" (click)="cerrar.emit()">Cerrar</button>
            @if (!previa()) {
              <button type="button" class="btn-secondary" [disabled]="ocupado()" (click)="revisar()">Revisar eliminación definitiva…</button>
              <button type="button" class="btn-primary" [disabled]="ocupado()" (click)="reactivar()">{{ ocupado() || 'Reactivar empresa' }}</button>
            } @else if (!previa()!.bloqueos.length) {
              <button type="button" class="btn-danger" [disabled]="!coincide() || ocupado()" (click)="definitiva()">{{ ocupado() || 'Eliminar para siempre' }}</button>
            }
          </div>
        }
      </div>
    </div>
  `,
  styles: `
    p { margin: 0 0 12px; line-height: 1.5; } label { display: grid; gap: 4px; margin-bottom: 12px; } h4 { margin: 0 0 6px; font-size: 14px; }
    .peligro { color: var(--danger-texto); font-weight: 600; }
    .lista { max-height: 260px; margin: 0 0 12px; padding: 0; overflow-y: auto; border: 1px solid var(--line); border-radius: 10px; list-style: none; li { display: flex; justify-content: space-between; gap: 12px; padding: 7px 12px; font-size: 13px; } li + li { border-top: 1px solid var(--line); } b { white-space: nowrap; font-variant-numeric: tabular-nums; } }
    .modal-actions { flex-wrap: wrap; }
  `,
})
export class EmpresaCicloComponent {
  private readonly sb = inject(SupabaseService).cliente;
  private readonly toast = inject(ToastService);
  readonly empresa = input.required<{ id: number; clave: string; nombre: string; fechaBaja?: string | null }>();
  readonly cerrar = output<void>();
  readonly cambio = output<void>();
  protected readonly b = bytesLegibles; protected readonly fecha = formatearFechaHoraComercial;
  protected readonly texto = signal(''); protected readonly motivo = signal(''); protected readonly ocupado = signal(''); protected readonly previa = signal<Previa | null>(null);
  protected readonly coincide = computed(() => this.texto().trim().toLowerCase() === this.empresa().clave.toLowerCase());

  private async pedir(funcion: string, args: object): Promise<unknown> {
    const { data, error } = await this.sb.schema('seguridad').rpc(funcion, args);
    if (error) throw funcionNoDisponible(error) ? new Error('Esta opción estará disponible cuando se aplique la actualización del servidor.') : error;
    return data;
  }
  private async hacer(texto: string, accion: () => Promise<void>): Promise<void> {
    if (this.ocupado()) return;
    this.ocupado.set(texto);
    try { await accion(); } catch (x) { this.toast.error((x as Error).message || 'No se pudo completar. Inténtalo de nuevo.'); } finally { this.ocupado.set(''); }
  }
  private terminar(mensaje: string): void { this.toast.exito(mensaje); this.cambio.emit(); this.cerrar.emit(); }

  protected baja(): Promise<void> { return this.hacer('Eliminando…', async () => { await this.pedir('fn_empresa_baja', { p_empresa: this.empresa().id, p_motivo: this.motivo().trim() || null }); this.terminar('Empresa eliminada. Puedes reactivarla cuando quieras.'); }); }
  protected reactivar(): Promise<void> { return this.hacer('Reactivando…', async () => { await this.pedir('fn_empresa_reactivar', { p_empresa: this.empresa().id }); this.terminar('Empresa reactivada.'); }); }
  protected revisar(): Promise<void> { return this.hacer('Revisando…', async () => { this.texto.set(''); this.previa.set((await this.pedir('fn_empresa_eliminacion_previa', { p_empresa: this.empresa().id })) as Previa); }); }
  protected definitiva(): Promise<void> {
    return this.hacer('Eliminando…', async () => {
      if (!this.coincide()) return;
      if (this.previa()!.archivos) await retirarArchivos(this.sb, this.empresa().id); // primero los archivos: así nunca quedan huérfanos
      await this.pedir('eliminar_empresa', { p_empresa: this.empresa().id });
      this.terminar('Empresa eliminada para siempre.');
    });
  }
}
