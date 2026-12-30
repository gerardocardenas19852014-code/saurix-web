import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { SupabaseService } from '../../../core/services/supabase.service';
import { bytesLegibles } from '../../../shared/components/indicador-almacenamiento/indicador-almacenamiento.component';
import { formatearFechaHoraComercial } from '../../../shared/utils/dia-comercial.util';
import { mensajeUso } from './mensaje-uso';

interface ArchivoMayor { empresa: string; modulo: string; nombre: string | null; reservado: boolean; tipo: string | null; bytes: number; fecha: string | null; usuario: string | null; estado: string }
const PAGINA = 20;
const ESTADOS: Record<string, string> = {
  en_uso: 'En uso', disponible: 'En uso', pendiente: 'Pendiente de validación', eliminacion_pendiente: 'Por eliminar', eliminado: 'Eliminado', rechazado: 'Rechazado',
  sin_referencia: 'Sin referencia', empresa_eliminada: 'Empresa eliminada',
};

/** 004.10 — archivos de mayor tamaño. Solo al pedirlos y solo sus datos: no descarga contenido ni permite borrar. */
@Component({
  selector: 'app-archivos-mayores',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './uso.scss',
  template: `
    @if (!abierto()) {
      <button type="button" class="btn-secondary small" (click)="abrir()">Ver archivos de mayor tamaño</button>
    } @else {
      <h4>Archivos de mayor tamaño</h4>
      @if (error()) {<p class="nota mal" role="alert">{{ error() }}</p>}
      <div class="tabla"><table>
        <thead><tr>@if (empresaId() === null) {<th>Empresa</th>}<th>Módulo</th><th>Archivo</th><th>Tipo</th><th class="n">Tamaño</th><th>Fecha</th><th>Usuario</th><th>Estado</th></tr></thead>
        <tbody>
          @for (f of filas(); track $index) {
            <tr>
              @if (empresaId() === null) {<td>{{ f.empresa }}</td>}
              <td>{{ f.modulo }}</td><td class="largo">{{ f.reservado ? 'Nombre reservado' : f.nombre }}</td><td>{{ f.tipo ?? '—' }}</td><td class="n">{{ b(f.bytes) }}</td><td>{{ f.fecha ? fecha(f.fecha) : '—' }}</td><td>{{ f.usuario ?? '—' }}</td><td>{{ estado(f.estado) }}</td>
            </tr>
          } @empty {<tr><td colspan="8" class="vacio">{{ cargando() ? 'Consultando…' : 'No hay archivos guardados.' }}</td></tr>}
        </tbody>
      </table></div>
      @if (total() > pagina) {
        <div class="paginas">
          <button type="button" class="btn-secondary small" [disabled]="!desde() || cargando()" (click)="leer(desde() - pagina)">Anteriores</button>
          <span>{{ desde() + 1 }}–{{ desde() + filas().length }} de {{ total().toLocaleString('es-MX') }}</span>
          <button type="button" class="btn-secondary small" [disabled]="desde() + pagina >= total() || cargando()" (click)="leer(desde() + pagina)">Siguientes</button>
        </div>
      }
      <p class="nota">Solo se consultan los datos del archivo, no su contenido. El nombre de un documento privado se muestra únicamente dentro de su empresa.</p>
    }
  `,
})
export class ArchivosMayoresComponent {
  private readonly sb = inject(SupabaseService).cliente;
  /** null = todas las empresas (administrador global). */
  readonly empresaId = input.required<number | null>();
  protected readonly pagina = PAGINA;
  protected readonly abierto = signal(false);
  protected readonly cargando = signal(false);
  protected readonly error = signal('');
  protected readonly filas = signal<ArchivoMayor[]>([]);
  protected readonly total = signal(0);
  protected readonly desde = signal(0);
  protected readonly b = bytesLegibles;
  protected readonly fecha = formatearFechaHoraComercial;
  protected estado(e: string): string { return ESTADOS[e] ?? e; }

  protected abrir(): void { this.abierto.set(true); void this.leer(0); }
  protected async leer(desde: number): Promise<void> {
    if (this.cargando()) return;
    this.cargando.set(true); this.error.set('');
    const { data, error } = await this.sb.schema('seguridad').rpc('fn_archivos_mayores', { p_empresa_id: this.empresaId(), p_desde: Math.max(0, desde), p_cantidad: PAGINA });
    this.cargando.set(false);
    if (error) return void this.error.set(mensajeUso(error));
    const d = data as { total: number; filas: ArchivoMayor[] };
    this.filas.set(d.filas); this.total.set(d.total); this.desde.set(Math.max(0, desde));
  }
}
