import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { OpcionCampo, TipoCampo, ValorCampo } from '../modelos/clientes.models';

/**
 * Mandato 91.4 — control de captura de UN campo personalizado según su tipo.
 * Se reutiliza en: vista previa del administrador de campos, sección General
 * del formulario del cliente (D-22) y filtros personalizados del listado.
 * Solo convierte tipos (número, booleano, arreglo); la validación definitiva
 * la hace el servidor (privado.fn_campo_valor_valido).
 */
@Component({
  selector: 'app-campo-valor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (tipo()) {
      @case ('texto_largo') {
        <textarea rows="2" maxlength="4000" [disabled]="deshabilitado()" [value]="texto()" (input)="emitir($any($event.target).value)"></textarea>
      }
      @case ('entero') {
        <input type="number" step="1" [disabled]="deshabilitado()" [value]="texto()" (input)="emitirNumero($any($event.target).value, true)" />
      }
      @case ('decimal') {
        <input type="number" step="any" [disabled]="deshabilitado()" [value]="texto()" (input)="emitirNumero($any($event.target).value, false)" />
      }
      @case ('fecha') {
        <input type="date" [disabled]="deshabilitado()" [value]="texto()" (input)="emitir($any($event.target).value)" />
      }
      @case ('booleano') {
        @if (paraFiltro()) {
          <select [disabled]="deshabilitado()" [value]="texto()" (change)="emitirBooleano($any($event.target).value)">
            <option value="">(cualquiera)</option>
            <option value="true">Sí</option>
            <option value="false">No</option>
          </select>
        } @else {
          <span class="cv-check"><input type="checkbox" [disabled]="deshabilitado()" [checked]="valor() === true" (change)="cambio.emit($any($event.target).checked)" /> Sí</span>
        }
      }
      @case ('lista') {
        <select [disabled]="deshabilitado()" [value]="texto()" (change)="emitir($any($event.target).value)">
          <option value="">{{ paraFiltro() ? '(cualquiera)' : '(sin valor)' }}</option>
          @for (o of opcionesVisibles(); track o.valor) {
            <option [value]="o.valor">{{ o.etiqueta }}{{ o.activo === false ? ' (inactiva)' : '' }}</option>
          }
        </select>
      }
      @case ('lista_multiple') {
        @if (paraFiltro()) {
          <select [disabled]="deshabilitado()" [value]="texto()" (change)="emitir($any($event.target).value)">
            <option value="">(cualquiera)</option>
            @for (o of opcionesVisibles(); track o.valor) {
              <option [value]="o.valor">{{ o.etiqueta }}</option>
            }
          </select>
        } @else {
          <span class="cv-multi">
            @for (o of opcionesVisibles(); track o.valor) {
              <label class="cv-check">
                <input type="checkbox" [disabled]="deshabilitado() || o.activo === false" [checked]="seleccionados().includes(o.valor)" (change)="alternar(o.valor, $any($event.target).checked)" />
                {{ o.etiqueta }}
              </label>
            }
          </span>
        }
      }
      @case ('correo') {
        <input type="email" maxlength="254" [disabled]="deshabilitado()" [value]="texto()" (input)="emitir($any($event.target).value)" />
      }
      @case ('url') {
        <input type="url" maxlength="2048" placeholder="https://" [disabled]="deshabilitado()" [value]="texto()" (input)="emitir($any($event.target).value)" />
      }
      @case ('telefono') {
        <input type="tel" maxlength="30" [disabled]="deshabilitado()" [value]="texto()" (input)="emitir($any($event.target).value)" />
      }
      @default {
        <input type="text" maxlength="500" [disabled]="deshabilitado()" [value]="texto()" (input)="emitir($any($event.target).value)" />
      }
    }
  `,
  styles: `
    :host { display: block; min-width: 0; }
    input, select, textarea { width: 100%; box-sizing: border-box; font-family: 'Montserrat', sans-serif; font-size: 15px; padding: 10px 12px;
      border: 1px solid var(--line); border-radius: 8px; background: var(--paper-raised); color: var(--text-strong); }
    input[type='checkbox'] { width: auto; padding: 0; }
    .cv-multi { display: flex; flex-wrap: wrap; gap: 6px 14px; }
    .cv-check { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text-strong); }
    .cv-check input { width: auto; }
  `,
})
export class CampoValorComponent {
  readonly tipo = input.required<TipoCampo>();
  readonly opciones = input<OpcionCampo[]>([]);
  readonly valor = input<ValorCampo>(null);
  readonly deshabilitado = input(false);
  /** En filtros: booleano y selección múltiple se filtran por un solo valor. */
  readonly paraFiltro = input(false);
  readonly cambio = output<ValorCampo>();

  protected readonly texto = computed(() => {
    const v = this.valor();
    if (v === null || v === undefined) return '';
    return Array.isArray(v) ? '' : String(v);
  });
  protected readonly seleccionados = computed(() => {
    const v = this.valor();
    return Array.isArray(v) ? v : [];
  });
  /** Inactivas solo si ya estaban elegidas (históricos). */
  protected readonly opcionesVisibles = computed(() => {
    const elegidos = new Set([...this.seleccionados(), this.texto()]);
    return this.opciones().filter((o) => o.activo !== false || elegidos.has(o.valor));
  });

  protected emitir(v: string): void {
    this.cambio.emit(v === '' ? null : v);
  }

  protected emitirNumero(v: string, entero: boolean): void {
    if (v === '') return this.cambio.emit(null);
    const n = Number(v);
    this.cambio.emit(Number.isFinite(n) ? (entero ? Math.trunc(n) : n) : null);
  }

  protected emitirBooleano(v: string): void {
    this.cambio.emit(v === '' ? null : v === 'true');
  }

  protected alternar(valor: string, marcado: boolean): void {
    const s = new Set(this.seleccionados());
    if (marcado) s.add(valor);
    else s.delete(valor);
    const lista = this.opciones().map((o) => o.valor).filter((x) => s.has(x));
    this.cambio.emit(lista.length ? lista : null);
  }
}
