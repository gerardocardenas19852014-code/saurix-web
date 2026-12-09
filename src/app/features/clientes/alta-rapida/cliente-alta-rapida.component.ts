import { ChangeDetectionStrategy, Component, ElementRef, HostListener, OnInit, inject, output, signal, viewChild } from '@angular/core';
import { ToastService } from '../../../shared/services/toast.service';
import { ClientesApiService } from '../servicios/clientes-api.service';
import { esResultadoIncierto, mensajeErrorClientes } from '../servicios/clientes-errores';
import { nuevaClaveOperacion } from '../servicios/clientes-sesion';
import { DuplicadosDialogoComponent } from '../duplicados/duplicados-dialogo.component';
import { Coincidencia, ResultadoDuplicados } from '../modelos/clientes.models';

export interface ClienteSeleccionado {
  id: number;
  clave: string;
  nombre: string;
  existente: boolean;
}

/**
 * Mandato 91.4 (Bloque N.1) — alta rápida COMÚN (Cobro, Cotizaciones y, por
 * medio de Cobro, Pedidos web; reutilizable por Servicios en el Mandato 92).
 *
 * - Crea en el núcleo central con `clientes.fn_cliente_alta_rapida`: misma
 *   tabla, sin catálogos duplicados en Ventas; solo exige la licencia del
 *   núcleo (ventas ∨ clientes ∨ servicios), no el módulo avanzado.
 * - Solo nombre, teléfono y correo; nunca exige campos avanzados ni
 *   personalizados (el servidor no crea extensión en esta ruta).
 * - «Guardar y seleccionar» devuelve el cliente al proceso que lo pidió.
 * - Idempotente: la clave de operación se genera al abrir y se conserva en
 *   reintentos; un doble clic o una respuesta perdida nunca crean dos.
 * - Posibles duplicados: se puede «Usar este» (selecciona el existente) o
 *   confirmar el alta; el bloqueo de RFC no aplica (no se captura RFC aquí).
 */
@Component({
  selector: 'app-cliente-alta-rapida',
  standalone: true,
  imports: [DuplicadosDialogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="modal-overlay show" style="z-index:350;">
      <form class="modal-box" style="max-width:520px;" role="dialog" aria-modal="true" aria-labelledby="ar-titulo" (submit)="$event.preventDefault(); guardar(false)">
        <h3 id="ar-titulo">Nuevo cliente (alta rápida)</h3>
        <div class="edit-form" style="max-width:none;margin-bottom:14px;gap:12px;">
          <label>
            Nombre *
            <input #nombreInput type="text" maxlength="200" autocomplete="off" [value]="nombre()" (input)="nombre.set($any($event.target).value)" />
          </label>
          <label>
            Teléfono (opcional)
            <input type="tel" maxlength="30" inputmode="tel" [value]="telefono()" (input)="telefono.set($any($event.target).value)" />
          </label>
          <label>
            Correo (opcional)
            <input type="email" maxlength="254" inputmode="email" [value]="correo()" (input)="correo.set($any($event.target).value)" />
          </label>
        </div>
        <p class="hint" style="margin:-4px 0 12px;">
          Se registra en el catálogo central de clientes con su clave automática. Los datos fiscales y adicionales se completan después.
        </p>
        @if (incierto()) {
          <p class="form-error" style="margin:0 0 10px;">No se pudo confirmar el guardado. Reintenta: no se creará un duplicado.</p>
        }
        <div class="modal-actions">
          <button type="button" class="btn-secondary" [disabled]="guardando()" (click)="cancelado.emit()">Cancelar</button>
          <button type="submit" class="btn-primary" [disabled]="guardando() || !nombre().trim()">
            {{ guardando() ? 'Guardando…' : incierto() ? 'Reintentar' : 'Guardar y seleccionar' }}
          </button>
        </div>
      </form>
    </div>
    @if (duplicados(); as d) {
      <app-duplicados-dialogo
        [resultado]="d"
        modo="REQUIERE_CONFIRMACION"
        [permiteUsar]="true"
        (usar)="usarExistente($event)"
        (abrir)="toast.info('Abre la ficha desde Clientes; aquí puedes usar el cliente existente.')"
        (continuar)="duplicados.set(null); guardar(true)"
        (cancelar)="duplicados.set(null)"
      />
    }
  `,
})
export class ClienteAltaRapidaComponent implements OnInit {
  private readonly api = inject(ClientesApiService);
  protected readonly toast = inject(ToastService);
  readonly seleccionado = output<ClienteSeleccionado>();
  readonly cancelado = output<void>();

  protected readonly nombre = signal('');
  protected readonly telefono = signal('');
  protected readonly correo = signal('');
  protected readonly guardando = signal(false);
  protected readonly incierto = signal(false);
  protected readonly duplicados = signal<ResultadoDuplicados | null>(null);
  private readonly claveOperacion = nuevaClaveOperacion();
  private readonly nombreInput = viewChild<ElementRef<HTMLInputElement>>('nombreInput');

  ngOnInit(): void {
    queueMicrotask(() => this.nombreInput()?.nativeElement.focus());
  }

  protected async guardar(confirmar: boolean): Promise<void> {
    if (this.guardando() || !this.nombre().trim()) return;
    this.guardando.set(true);
    try {
      const r = await this.api.altaRapida(
        this.nombre().trim(),
        this.telefono().trim() || null,
        this.correo().trim() || null,
        this.claveOperacion,
        confirmar,
      );
      this.incierto.set(false);
      if (!r.ok) {
        if (r.coincidencias) this.duplicados.set(r.coincidencias);
        return;
      }
      this.seleccionado.emit({ id: r.id!, clave: r.clave!, nombre: r.nombre ?? this.nombre().trim(), existente: !!r.repetida });
    } catch (e) {
      if (esResultadoIncierto(e)) this.incierto.set(true);
      else this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected usarExistente(c: Coincidencia): void {
    this.duplicados.set(null);
    this.seleccionado.emit({ id: c.id, clave: c.clave, nombre: c.nombre, existente: true });
  }

  @HostListener('keydown.escape')
  protected escape(): void {
    if (!this.duplicados() && !this.guardando()) this.cancelado.emit();
  }
}
