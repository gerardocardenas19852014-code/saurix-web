import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { AuthService } from '../../../core/services/auth.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { bytesLegibles } from '../../../shared/components/indicador-almacenamiento/indicador-almacenamiento.component';
import { ToastService } from '../../../shared/services/toast.service';
import { formatearFechaHoraComercial } from '../../../shared/utils/dia-comercial.util';
import { nombreCompletoUsuario } from '../usuarios/usuario.model';
import { retirarArchivos } from './retirar-archivos.util';
import { mensajeUso } from './mensaje-uso';
import { exportarUso } from './salidas-uso';

interface Resto {
  empresa_id: number; nombre: string | null; tiene_cuota: boolean; cuota_bytes: number | null; archivos: number; bytes: number; recuperables: number; recuperable_bytes: number;
  detalle: { ruta: string; privado: boolean; bytes: number; tipo: string | null; fecha: string; compartido: boolean }[];
}
interface Restos { fecha: string; empresas: Resto[]; sin_carpeta: { archivos: number; bytes: number }; cuentas_sin_perfil: number }
interface Anotacion { id: number; fecha: string; accion: string; empresa_id: number | null; empresa_nombre: string | null; usuario_nombre: string | null; detalle: Record<string, unknown> }
const ACCIONES: Record<string, string> = { baja: 'Eliminada (recuperable)', reactivada: 'Reactivada', eliminada_definitiva: 'Eliminada definitivamente', limpieza_autorizada: 'Retiro de archivos autorizado', cuota_retirada: 'Capacidad retirada', capacidad: 'Cambio de capacidad', activada: 'Activada', desactivada: 'Desactivada', historial_tecnico: 'Historial técnico depurado' };
const PAGINA = 20;

/** 008 — lo que dejaron las empresas que ya no existen y la bitácora de operaciones. Solo el administrador global. Nada se retira sin confirmarlo. */
@Component({
  selector: 'app-empresas-eliminadas',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './uso.scss',
  template: `
    @if (error()) {<p class="nota mal" role="alert">{{ error() }} <button type="button" class="btn-secondary small" (click)="leer()">Reintentar</button></p>}
    <section class="bloque">
      <h3>Restos de empresas que ya no existen</h3>
      @if (r(); as x) {
        <dl class="datos">
          <div><dt>Espacio recuperable</dt><dd>{{ b(recuperable()) }}<small>{{ archivos() }} archivos sin uso</small></dd></div>
          <div><dt>Capacidades sin empresa</dt><dd>{{ cuotas() }}<small>no cuentan en la suma de cuotas</small></dd></div>
          <div><dt>Cuentas de acceso sin perfil</dt><dd>{{ x.cuentas_sin_perfil }}<small>no pueden entrar a Saurix</small></dd></div>
          <div><dt>Archivos sin empresa identificable</dt><dd>{{ x.sin_carpeta.archivos }}</dd></div>
        </dl>
        <div class="acciones"><button type="button" class="btn-secondary small" [disabled]="!filas().length" (click)="exportar('excel')">Lista en Excel</button><button type="button" class="btn-secondary small" [disabled]="!filas().length" (click)="exportar('pdf')">Lista en PDF</button></div>
        <div class="tabla"><table>
          <thead><tr><th>Empresa</th><th class="n">Archivos</th><th class="n">Tamaño</th><th class="n">Capacidad que conserva</th><th>Acciones</th></tr></thead>
          <tbody>
            @for (e of x.empresas; track e.empresa_id) {
              <tr><td>{{ nombre(e) }}</td><td class="n">{{ e.archivos }}</td><td class="n">{{ e.archivos ? b(e.bytes) : '—' }}</td><td class="n">{{ e.tiene_cuota ? (e.cuota_bytes === null ? 'Sin configurar' : b(e.cuota_bytes)) : '—' }}</td>
                <td><div class="acciones">
                  @if (e.archivos) {<button type="button" class="btn-secondary small" [attr.aria-expanded]="abierta() === e.empresa_id" (click)="abierta.set(abierta() === e.empresa_id ? 0 : e.empresa_id)">{{ abierta() === e.empresa_id ? 'Ocultar lista' : 'Ver lista' }}</button>}
                  @if (e.recuperables) {<button type="button" class="btn-secondary small" [disabled]="ocupado()" (click)="pedir('archivos', e)">Retirar archivos…</button>}
                  @if (e.tiene_cuota) {<button type="button" class="btn-secondary small" [disabled]="ocupado()" (click)="pedir('cuota', e)">Quitar capacidad…</button>}
                </div></td></tr>
              @if (confirmar(); as c) {@if (c.empresa.empresa_id === e.empresa_id) {
                <tr><td colspan="5"><div class="confirmar" role="group" aria-label="Confirmar">
                  <p>{{ c.que === 'archivos' ? 'Se eliminarán para siempre ' + e.recuperables + ' archivos (' + b(e.recuperable_bytes) + '). No se pueden recuperar.' : 'Se quitará la capacidad asignada a esta empresa. No afecta a ninguna empresa vigente ni a sus archivos.' }}</p>
                  <label>Escribe <b>{{ palabra(c) }}</b> para confirmar <input type="text" autocomplete="off" [value]="texto()" (input)="texto.set($any($event.target).value)" /></label>
                  <div class="acciones"><button type="button" class="btn-secondary small" (click)="confirmar.set(null)">Cancelar</button><button type="button" class="btn-danger" [disabled]="ocupado() || !coincide(c)" (click)="ejecutar(c)">{{ ocupado() ? 'Procesando…' : c.que === 'archivos' ? 'Eliminar archivos' : 'Quitar capacidad' }}</button></div>
                </div></td></tr>
              }}
              @if (abierta() === e.empresa_id) {
                @for (f of e.detalle; track f.ruta) {<tr class="sub"><td class="largo">{{ f.ruta }}</td><td class="n">{{ f.tipo ?? '—' }}</td><td class="n">{{ b(f.bytes) }}</td><td class="n">{{ fecha(f.fecha) }}</td><td>{{ f.compartido ? 'La usa otra empresa: no se retira' : f.privado ? 'Documento privado: no se retira desde aquí' : 'Sin uso' }}</td></tr>}
                @if (e.archivos > e.detalle.length) {<tr class="sub"><td colspan="5">Se muestran los primeros {{ e.detalle.length.toLocaleString('es-MX') }} de {{ e.archivos.toLocaleString('es-MX') }}.</td></tr>}
              }
            } @empty {<tr><td colspan="5" class="vacio">No quedan archivos ni capacidades de empresas eliminadas.</td></tr>}
          </tbody>
        </table></div>
      } @else if (!error()) {<p class="vacio">Consultando…</p>}
      <p class="nota">Para eliminar, reactivar o revisar una empresa que todavía existe, usa Seguridad › Empresas.</p>
    </section>
    <section class="bloque">
      <h3>Bitácora de empresas</h3>
      <div class="tabla"><table>
        <thead><tr><th>Fecha</th><th>Operación</th><th>Empresa</th><th>Responsable</th><th>Detalle</th></tr></thead>
        <tbody>@for (a of bitacora(); track a.id) {<tr><td>{{ fecha(a.fecha) }}</td><td>{{ acciones[a.accion] ?? a.accion }}</td><td>{{ a.empresa_nombre ?? (a.empresa_id ? 'Empresa ' + a.empresa_id : '—') }}</td><td>{{ a.usuario_nombre ?? '—' }}</td><td class="largo">{{ explicar(a) }}</td></tr>} @empty {<tr><td colspan="5" class="vacio">Todavía no hay operaciones registradas.</td></tr>}</tbody>
      </table></div>
      @if (total() > pagina) {<div class="paginas"><button type="button" class="btn-secondary small" [disabled]="!desde()" (click)="leerBitacora(desde() - pagina)">Anteriores</button><span>{{ desde() + 1 }}–{{ desde() + bitacora().length }} de {{ total() }}</span><button type="button" class="btn-secondary small" [disabled]="desde() + pagina >= total()" (click)="leerBitacora(desde() + pagina)">Siguientes</button></div>}
    </section>
  `,
  styles: `
    .confirmar { display: grid; gap: 10px; max-width: 640px; white-space: normal; p { margin: 0; color: var(--danger-texto); font-weight: 600; } label { display: grid; gap: 4px; } input { max-width: 260px; min-height: 36px; padding: 6px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--paper-raised); color: var(--text-strong); font: inherit; } }
    .sub td { color: var(--ink-soft); font-size: 12.5px; }
  `,
})
export class EmpresasEliminadasComponent implements OnInit {
  private readonly sb = inject(SupabaseService).cliente;
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  protected readonly b = bytesLegibles; protected readonly fecha = formatearFechaHoraComercial; protected readonly acciones = ACCIONES; protected readonly pagina = PAGINA;
  protected readonly r = signal<Restos | null>(null); protected readonly error = signal(''); protected readonly ocupado = signal(false);
  protected readonly abierta = signal(0); protected readonly texto = signal('');
  protected readonly confirmar = signal<{ que: 'archivos' | 'cuota'; empresa: Resto } | null>(null);
  protected readonly bitacora = signal<Anotacion[]>([]); protected readonly total = signal(0); protected readonly desde = signal(0);

  protected readonly recuperable = computed(() => (this.r()?.empresas ?? []).reduce((n, e) => n + e.recuperable_bytes, 0));
  protected readonly archivos = computed(() => (this.r()?.empresas ?? []).reduce((n, e) => n + e.recuperables, 0));
  protected readonly cuotas = computed(() => (this.r()?.empresas ?? []).filter((e) => e.tiene_cuota).length);
  protected readonly filas = computed(() => (this.r()?.empresas ?? []).flatMap((e) => [
    ...e.detalle.map((f) => ({ empresa: this.nombre(e), elemento: 'Archivo', ruta: f.ruta, bytes: f.bytes, fecha: f.fecha, situacion: f.compartido ? 'La usa otra empresa' : f.privado ? 'Documento privado' : 'Sin uso' })),
    ...(e.tiene_cuota ? [{ empresa: this.nombre(e), elemento: 'Capacidad asignada', ruta: '', bytes: e.cuota_bytes ?? 0, fecha: '', situacion: 'Sin empresa' }] : [])]));

  ngOnInit(): void { void this.leer(); void this.leerBitacora(0); }
  protected nombre(e: Resto): string { return e.nombre ?? `Empresa ${e.empresa_id} (eliminada antes de llevar registro)`; }
  protected palabra(c: { empresa: Resto }): string { return `empresa ${c.empresa.empresa_id}`; }
  /** Acepta mayúsculas y espacios de más: «Empresa  9» confirma igual que «empresa 9». */
  protected coincide(c: { empresa: Resto }): boolean { return this.texto().trim().replace(/\s+/g, ' ').toLowerCase() === this.palabra(c); }

  protected async leer(): Promise<void> {
    this.error.set('');
    const { data, error } = await this.sb.schema('seguridad').rpc('fn_empresas_restos');
    if (error) this.error.set(mensajeUso(error)); else this.r.set(data as Restos);
  }
  protected async leerBitacora(desde: number): Promise<void> {
    const { data, error } = await this.sb.schema('seguridad').rpc('fn_empresas_bitacora', { p_desde: Math.max(0, desde), p_cantidad: PAGINA });
    if (error) return;
    const d = data as { total: number; filas: Anotacion[] }; this.bitacora.set(d.filas); this.total.set(d.total); this.desde.set(Math.max(0, desde));
  }
  protected pedir(que: 'archivos' | 'cuota', empresa: Resto): void { this.texto.set(''); this.confirmar.set({ que, empresa }); }
  protected async ejecutar(c: { que: 'archivos' | 'cuota'; empresa: Resto }): Promise<void> {
    if (this.ocupado() || !this.coincide(c)) return;
    this.ocupado.set(true);
    try {
      if (c.que === 'archivos') { const n = await retirarArchivos(this.sb, c.empresa.empresa_id); this.toast.exito(`Se eliminaron ${n} archivos.`); }
      else {
        const { error } = await this.sb.schema('seguridad').rpc('fn_empresa_resto_quitar_cuota', { p_empresa: c.empresa.empresa_id });
        if (error) throw error;
        this.toast.exito('Capacidad retirada.');
      }
      this.confirmar.set(null);
    } catch (e) { this.toast.error((e as Error).message || mensajeUso(e)); } finally { this.ocupado.set(false); void this.leer(); void this.leerBitacora(0); }
  }
  protected explicar(a: Anotacion): string {
    const d = a.detalle; const n = (k: string) => Number(d[k] ?? 0); const cap = (v: unknown) => (v === null || v === undefined ? 'sin configurar' : bytesLegibles(Number(v)));
    switch (a.accion) {
      case 'baja': return d['motivo'] ? `Motivo: ${d['motivo']}` : '';
      case 'limpieza_autorizada': return `${n('archivos')} archivos, ${bytesLegibles(n('bytes'))}`;
      case 'cuota_retirada': return cap(d['cuota_bytes']);
      case 'capacidad': return `De ${cap(d['antes'])} a ${cap(d['despues'])}`;
      case 'eliminada_definitiva': return `${n('usuarios')} usuarios y ${((d['registros'] as { registros: number }[]) ?? []).reduce((s, x) => s + x.registros, 0).toLocaleString('es-MX')} registros`;
      case 'historial_tecnico': return `${n('registros').toLocaleString('es-MX')} registros técnicos`;
      default: return '';
    }
  }
  protected async exportar(tipo: 'excel' | 'pdf'): Promise<void> {
    const u = this.auth.usuarioActual();
    try {
      await exportarUso(tipo, 'Saurix', u ? nombreCompletoUsuario(u) : '', { vista: 'Restos de empresas eliminadas', archivo: 'empresas_eliminadas', totales: {}, notas: ['Lista exacta de lo que se conserva. Nada se elimina sin confirmarlo.'],
        columnas: [{ campo: 'empresa', etiqueta: 'Empresa', ancho: 34 }, { campo: 'elemento', etiqueta: 'Elemento' }, { campo: 'ruta', etiqueta: 'Archivo', ancho: 48 }, { campo: 'bytes', etiqueta: 'Bytes', formato: 'entero' }, { campo: 'fecha', etiqueta: 'Fecha', formato: 'fecha' }, { campo: 'situacion', etiqueta: 'Situación' }], filas: this.filas() });
    } catch { this.toast.error('No se generó ningún archivo.'); }
  }
}
