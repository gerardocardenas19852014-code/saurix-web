import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { Coincidencia, MotivoCoincidencia, ResultadoDuplicados } from '../modelos/clientes.models';

export type ModoDuplicados = 'REQUIERE_CONFIRMACION' | 'DUPLICADO_CONFIRMADO' | 'VERIFICACION';

const ETIQUETA_MOTIVO: Record<MotivoCoincidencia, string> = {
  clave: 'misma clave',
  rfc: 'mismo RFC',
  telefono: 'mismo teléfono',
  correo: 'mismo correo',
  nombre: 'mismo nombre',
  nombre_similar: 'nombre parecido',
  id_fiscal: 'misma identificación fiscal',
};

/**
 * Mandato 91.4 (Bloque K) — resultado de duplicados del servidor.
 * Distingue: duplicado BLOQUEADO (RFC con política «bloquear»; ningún botón
 * lo omite, solo una excepción administrativa auditada), POSIBLE duplicado
 * (continuar requiere confirmación explícita, que se envía al servidor como
 * `p_confirmar_posible_duplicado`), coincidencias LEGÍTIMAS (informativas) y
 * advertencias. Nunca fusiona clientes.
 */
@Component({
  selector: 'app-duplicados-dialogo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="modal-overlay show" style="z-index:400;">
      <div class="modal-box" style="max-width:760px;width:96%;" role="dialog" aria-modal="true" aria-labelledby="dup-titulo">
        <h3 id="dup-titulo">{{ titulo() }}</h3>
        @if (modo() === 'DUPLICADO_CONFIRMADO') {
          <p class="form-error" style="margin:0 0 12px;">
            Duplicado bloqueado: ya existe un cliente con el mismo RFC y tu configuración bloquea RFC repetidos (D-14). No se puede continuar
            desde aquí.
          </p>
        } @else if (modo() === 'REQUIERE_CONFIRMACION') {
          <p style="margin:0 0 12px;">Encontramos clientes parecidos. Revisa antes de continuar: no se fusionará ni modificará ningún cliente.</p>
        }
        @if (resultado().total === 0) {
          <p class="empty">No se encontraron coincidencias.</p>
        }
        @for (grupo of grupos(); track grupo.clase) {
          @if (grupo.filas.length) {
            <h4 class="dup-grupo dup-{{ grupo.clase }}">{{ grupo.titulo }} ({{ grupo.filas.length }})</h4>
            <ul class="dup-lista">
              @for (c of grupo.filas; track c.id) {
                <li>
                  <div class="dup-datos">
                    <strong>{{ c.clave }} · {{ c.nombre }}</strong>
                    @if (!c.activo) {<span class="grid-badge grid-badge-muted">inactivo</span>}
                    <small>
                      {{ c.rfc || 'sin RFC' }} · {{ c.telefono || 'sin teléfono' }} · {{ c.correo || 'sin correo' }}
                    </small>
                    <small class="dup-motivos">{{ motivos(c) }}</small>
                  </div>
                  <div class="dup-acciones">
                    <button type="button" class="btn-secondary small" (click)="abrir.emit(c.id)">Abrir</button>
                    @if (permiteUsar() && c.activo) {
                      <button type="button" class="btn-primary small" (click)="usar.emit(c)">Usar este</button>
                    }
                  </div>
                </li>
              }
            </ul>
          }
        }

        @if (modo() === 'DUPLICADO_CONFIRMADO' && puedeExcepcion()) {
          <div class="panel" style="padding:12px 16px;margin-top:10px;">
            <strong style="font-size:13px;">Excepción administrativa de RFC</strong>
            <p class="hint" style="margin:4px 0 8px;">
              Permite registrar otro cliente con este RFC (p.ej. sucursales de una misma razón social). Queda auditada con tu usuario.
            </p>
            <textarea rows="2" maxlength="500" placeholder="Motivo (mínimo 10 caracteres)" [value]="motivoExcepcion()" (input)="motivoExcepcion.set($any($event.target).value)"></textarea>
            <button
              type="button"
              class="btn-danger small"
              style="margin-top:8px;"
              [disabled]="motivoExcepcion().trim().length < 10"
              (click)="excepcion.emit(motivoExcepcion().trim())"
            >
              Registrar excepción y reintentar
            </button>
          </div>
        }

        <div class="modal-actions">
          <button type="button" class="btn-secondary" (click)="cancelar.emit()">{{ modo() === 'VERIFICACION' ? 'Cerrar' : 'Cancelar' }}</button>
          @if (modo() === 'REQUIERE_CONFIRMACION') {
            <button type="button" class="btn-primary" (click)="continuar.emit()">Guardar de todos modos</button>
          }
        </div>
      </div>
    </div>
  `,
  styles: `
    .dup-grupo { font-family: 'Montserrat', sans-serif; font-size: 13.5px; margin: 12px 0 6px; }
    .dup-bloqueado { color: var(--danger-texto); }
    .dup-posible { color: var(--amber-texto); }
    .dup-legitimo { color: var(--ink-soft); }
    .dup-lista { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
    .dup-lista li { display: flex; justify-content: space-between; gap: 12px; align-items: center; border: 1px solid var(--line); border-radius: 10px; padding: 8px 12px; flex-wrap: wrap; }
    .dup-datos { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .dup-datos small { color: var(--ink-soft); overflow-wrap: anywhere; }
    .dup-motivos { font-style: italic; }
    .dup-acciones { display: flex; gap: 6px; }
  `,
})
export class DuplicadosDialogoComponent {
  readonly resultado = input.required<ResultadoDuplicados>();
  readonly modo = input<ModoDuplicados>('VERIFICACION');
  readonly permiteUsar = input(false);
  readonly puedeExcepcion = input(false);
  readonly abrir = output<number>();
  readonly usar = output<Coincidencia>();
  readonly continuar = output<void>();
  readonly excepcion = output<string>();
  readonly cancelar = output<void>();
  protected readonly motivoExcepcion = signal('');

  protected readonly titulo = computed(() =>
    this.modo() === 'DUPLICADO_CONFIRMADO' ? 'Cliente duplicado' : this.modo() === 'REQUIERE_CONFIRMACION' ? 'Posibles duplicados' : 'Verificación de duplicados',
  );
  protected readonly grupos = computed(() => [
    { clase: 'bloqueado', titulo: 'Duplicado confirmado (mismo RFC)', filas: this.resultado().confirmados ?? [] },
    { clase: 'posible', titulo: 'Posibles coincidencias', filas: this.resultado().posibles ?? [] },
    { clase: 'legitimo', titulo: 'Coincidencias legítimas (informativas)', filas: this.resultado().legitimos ?? [] },
  ]);

  protected motivos(c: Coincidencia): string {
    return (c.motivos ?? []).map((m) => ETIQUETA_MOTIVO[m] ?? m).join(', ');
  }
}
