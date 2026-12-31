import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { SupabaseService } from '../../../core/services/supabase.service';
import { bytesLegibles } from '../../../shared/components/indicador-almacenamiento/indicador-almacenamiento.component';
import { ToastService } from '../../../shared/services/toast.service';
import { formatearFechaHoraComercial } from '../../../shared/utils/dia-comercial.util';
import { ArchivosMayoresComponent } from './archivos-mayores.component';
import { mensajeUso } from './mensaje-uso';

interface Diferencia { clave: string; cantidad: number; bytes: number }
interface Historial {
  registros: number; desde: string | null; bytes: number; dias_exito: number; dias_error: number; depurables: number; de_tareas_retiradas: number;
  tareas: { nombre: string; horario: string; activa: boolean; registros: number; ultimas_24h: number; errores: number; ms: number | null; ms_max: number | null; ultima: string | null }[];
}
const DIFERENCIAS: Record<string, string> = {
  contador: 'Empresas con el contador de documentos distinto de sus registros', archivo_sin_referencia: 'Archivos que ningún registro usa', referencia_sin_archivo: 'Imágenes de productos o empresas sin su archivo',
  documento_sin_archivo: 'Documentos registrados sin su archivo', reserva_vencida: 'Cargas reservadas hace más de 24 horas', pendiente_validacion: 'Documentos pendientes de validación', duplicado: 'Copias idénticas dentro de una empresa',
  tamano_distinto: 'Archivos con tamaño distinto al registrado', sin_empresa: 'Archivos de empresas que ya no existen', cuota_sin_empresa: 'Capacidades de empresas que ya no existen',
};
const TAREAS: Record<string, string> = { expirar_ordenes_menu_qr: 'Vence los pedidos del menú QR que nadie atendió en 2 horas' };

/** 004.11 y 010 — conciliación manual, archivos de mayor tamaño e historial técnico de tareas internas. Todo a petición. */
@Component({
  selector: 'app-revisiones',
  standalone: true,
  imports: [ArchivosMayoresComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './uso.scss',
  template: `
    <section class="bloque">
      <h3>Diferencias</h3>
      <div class="acciones"><button type="button" class="btn-secondary small" [disabled]="ocupado()" (click)="revisar()">Buscar diferencias</button></div>
      @if (diferencias(); as l) {
        <div class="tabla"><table><thead><tr><th>Revisión</th><th class="n">Cantidad</th><th class="n">Tamaño</th></tr></thead>
          <tbody>@for (x of l; track x.clave) {<tr><td>{{ textos[x.clave] ?? x.clave }}</td><td class="n">{{ x.cantidad }}</td><td class="n">{{ x.cantidad && x.bytes ? b(x.bytes) : '—' }}</td></tr>}</tbody></table></div>
      }
      <p class="nota">Solo informa: no corrige contadores ni elimina archivos.</p>
    </section>
    <section class="bloque"><h3>Archivos</h3><app-archivos-mayores [empresaId]="null" /></section>
    <section class="bloque">
      <h3>Historial técnico de tareas internas</h3>
      <div class="acciones"><button type="button" class="btn-secondary small" [disabled]="ocupado()" (click)="historial()">Consultar historial técnico</button></div>
      @if (h(); as x) {
        <div class="tabla" tabindex="0" role="region" aria-label="Tabla"><table>
          <thead><tr><th>Tarea</th><th>Horario</th><th class="n">Últimas 24 h</th><th class="n">Registros</th><th class="n">Errores</th><th class="n">Duración media</th><th class="n">Máxima</th><th>Última ejecución</th></tr></thead>
          <tbody>@for (t of x.tareas; track t.nombre) {<tr><td>{{ tareas[t.nombre] ?? t.nombre }}{{ t.activa ? '' : ' (detenida)' }}</td><td>{{ t.horario === '*/15 * * * *' ? 'Cada 15 minutos' : t.horario }}</td><td class="n">{{ t.ultimas_24h }}</td><td class="n">{{ t.registros.toLocaleString('es-MX') }}</td><td class="n">{{ t.errores }}</td><td class="n">{{ t.ms === null ? '—' : t.ms + ' ms' }}</td><td class="n">{{ t.ms_max === null ? '—' : t.ms_max + ' ms' }}</td><td>{{ t.ultima ? fecha(t.ultima) : '—' }}</td></tr>} @empty {<tr><td colspan="8" class="vacio">No hay tareas internas.</td></tr>}</tbody>
        </table></div>
        <p class="nota">{{ x.registros.toLocaleString('es-MX') }} registros técnicos desde {{ x.desde ? fecha(x.desde) : '—' }}, {{ b(x.bytes) }}.@if (x.de_tareas_retiradas) { {{ x.de_tareas_retiradas.toLocaleString('es-MX') }} son de tareas que ya no existen.} Se conservan {{ x.dias_exito }} días de ejecuciones correctas y {{ x.dias_error }} de errores.</p>
        @if (x.depurables && !confirmando()) {<div class="acciones"><button type="button" class="btn-secondary small" [disabled]="ocupado()" (click)="confirmando.set(true)">Depurar {{ x.depurables.toLocaleString('es-MX') }} registros antiguos…</button></div>}
        @if (confirmando()) {
          <p class="nota mal">Se eliminarán para siempre {{ x.depurables.toLocaleString('es-MX') }} registros técnicos de ejecución. No toca pedidos, ventas, folios, mesas ni códigos QR, y la tarea sigue igual.</p>
          <div class="acciones"><button type="button" class="btn-secondary small" (click)="confirmando.set(false)">Cancelar</button><button type="button" class="btn-danger" [disabled]="ocupado()" (click)="depurar()">Eliminar registros técnicos</button></div>
        }
      } @else if (sinHistorial()) {<p class="nota">El servidor no guarda historial de tareas.</p>}
    </section>
  `,
})
export class RevisionesComponent {
  private readonly sb = inject(SupabaseService).cliente;
  private readonly toast = inject(ToastService);
  protected readonly b = bytesLegibles; protected readonly fecha = formatearFechaHoraComercial; protected readonly textos = DIFERENCIAS; protected readonly tareas = TAREAS;
  protected readonly ocupado = signal(false); protected readonly diferencias = signal<Diferencia[] | null>(null);
  protected readonly h = signal<Historial | null>(null); protected readonly sinHistorial = signal(false); protected readonly confirmando = signal(false);

  private async pedir<T>(funcion: string, args: object = {}): Promise<T | undefined> {
    this.ocupado.set(true);
    const { data, error } = await this.sb.schema('seguridad').rpc(funcion, args);
    this.ocupado.set(false);
    if (error) { this.toast.error(mensajeUso(error)); return undefined; }
    return data as T;
  }
  protected async revisar(): Promise<void> { const d = await this.pedir<{ filas: Diferencia[] }>('fn_almacenamiento_diferencias'); if (d) this.diferencias.set(d.filas); }
  protected async historial(): Promise<void> { const d = await this.pedir<Historial | null>('fn_tareas_historial'); if (d === undefined) return; this.confirmando.set(false); this.h.set(d); this.sinHistorial.set(d === null); }
  protected async depurar(): Promise<void> {
    const d = await this.pedir<{ eliminados: number }>('fn_tareas_historial_depurar', { p_confirmar: true });
    if (d) { this.toast.exito(`Se eliminaron ${d.eliminados.toLocaleString('es-MX')} registros técnicos.`); await this.historial(); }
  }
}
