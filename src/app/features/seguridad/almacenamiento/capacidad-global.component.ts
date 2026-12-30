import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { AuthService } from '../../../core/services/auth.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { IconoComponent } from '../../../shared/components/icono/icono.component';
import { bytesLegibles } from '../../../shared/components/indicador-almacenamiento/indicador-almacenamiento.component';
import { ToastService } from '../../../shared/services/toast.service';
import { formatearFechaHoraComercial } from '../../../shared/utils/dia-comercial.util';
import { CapacidadServicioComponent, bytesDecimales } from '../empresas/capacidad-servicio.component';
import { nombreCompletoUsuario } from '../usuarios/usuario.model';
import { ArchivosMayoresComponent } from './archivos-mayores.component';
import { mensajeUso } from './mensaje-uso';
import { exportarUso } from './salidas-uso';
import { NIVELES, Nivel, megas, nivelDe } from './uso.util';

interface Capacidad {
  proveedor: Record<string, string> | null;
  base: { usado: number; grupos: { grupo: string; datos: number; indices: number; contenido: number; bytes: number }[]; sin_clasificar: number; atribuido_empresas: number | null };
  archivos: { usado: number; cantidad: number; reservado: number };
  configurada: { capacidad_bytes: number | null; margen_bytes: number; asignado_logico_bytes: number; empresas_con_cuota: number; cuotas_sin_empresa: number; cuotas_sin_empresa_bytes: number };
  usuarios_mes: number; fecha: string;
}
interface FilaEmpresa { id: number; nombre: string; activo: boolean; cuota: number | null; documentos: number; porcentaje: number | null; estado: Nivel; archivos: number | null; base: number | null; usuarios: number; licencia: number | null; crecimiento: number | null; medicion: string | null }
interface Diferencia { clave: string; cantidad: number; bytes: number }

const GRUPOS: Record<string, string> = { geografia: 'Catálogos nacionales compartidos (INEGI y códigos postales)', empresas: 'Tablas de las empresas', sistema: 'Estructura del sistema y del proveedor' };
const DIFERENCIAS: Record<string, string> = {
  contador: 'Empresas con el contador de documentos distinto de sus registros', archivo_sin_referencia: 'Archivos que ningún registro usa', referencia_sin_archivo: 'Imágenes de productos o empresas sin su archivo',
  documento_sin_archivo: 'Documentos registrados sin su archivo', reserva_vencida: 'Cargas reservadas hace más de 24 horas', pendiente_validacion: 'Documentos pendientes de validación', duplicado: 'Copias idénticas dentro de una empresa',
  tamano_distinto: 'Archivos con tamaño distinto al registrado', sin_empresa: 'Archivos de empresas eliminadas', cuota_sin_empresa: 'Capacidades asignadas a empresas eliminadas',
};
const PAGINA = 25;

/** 004.07 a 004.11 — solo administradores globales (el servidor lo vuelve a exigir). Base de datos y archivos son límites distintos: nunca se suman. */
@Component({
  selector: 'app-capacidad-global',
  standalone: true,
  imports: [IconoComponent, CapacidadServicioComponent, ArchivosMayoresComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './uso.scss',
  template: `
    @if (error()) {<p class="nota mal" role="alert">{{ error() }}</p>}
    @if (c(); as x) {
      <section class="bloque">
        <h3>Límites del plan{{ x.proveedor?.['proveedor_plan'] ? ' ' + x.proveedor!['proveedor_plan'] : '' }}</h3>
        <div class="tabla"><table>
          <thead><tr><th>Recurso</th><th class="n">Usado</th><th class="n">Límite</th><th class="n">%</th><th>Estado</th></tr></thead>
          <tbody>
            @for (l of limites(); track l.nombre) {
              <tr><td>{{ l.nombre }}</td><td class="n">{{ l.usado }}</td><td class="n">{{ l.limite }}</td><td class="n">{{ l.porcentaje === null ? '—' : l.porcentaje.toFixed(1) + '%' }}</td>
                <td>@if (l.porcentaje !== null) {<span class="nivel {{ nivel(l.porcentaje) }}"><app-icono [nombre]="niveles[nivel(l.porcentaje)].icono" />{{ niveles[nivel(l.porcentaje)].texto }}</span>} @else {Se consulta en el panel del proveedor}</td></tr>
            }
          </tbody>
        </table></div>
        <p class="nota">Límites publicados por el proveedor, consultados el {{ dia(x.proveedor?.['proveedor_fecha_consulta']) }}. Los archivos y la transferencia se cuentan sumando todos los proyectos de la organización. 1 GB = 1,000,000,000 bytes.</p>
      </section>

      <section class="bloque">
        <h3>En qué se usa la base de datos</h3>
        <div class="tabla"><table>
          <thead><tr><th>Grupo</th><th class="n">Datos</th><th class="n">Índices</th><th class="n">Textos e imágenes</th><th class="n">Total</th></tr></thead>
          <tbody>
            @for (g of x.base.grupos; track g.grupo) {<tr><td>{{ grupos[g.grupo] }}</td><td class="n">{{ d(g.datos) }}</td><td class="n">{{ d(g.indices) }}</td><td class="n">{{ d(g.contenido) }}</td><td class="n">{{ d(g.bytes) }}</td></tr>}
            <tr><td>Otros archivos internos de la base</td><td class="n">—</td><td class="n">—</td><td class="n">—</td><td class="n">{{ d(x.base.sin_clasificar) }}</td></tr>
          </tbody>
          <tfoot><tr><td colspan="4">Tamaño físico real</td><td class="n">{{ d(x.base.usado) }}</td></tr></tfoot>
        </table></div>
        <p class="nota">Atribuido a empresas en su última medición (estimado): {{ x.base.atribuido_empresas === null ? 'sin mediciones' : d(x.base.atribuido_empresas) }}.</p>
      </section>

      <section class="bloque">
        <app-capacidad-servicio />
        @if (limiteArchivos() && x.configurada.capacidad_bytes !== null && x.configurada.capacidad_bytes !== limiteArchivos()) {
          <p class="nota">La capacidad configurada ({{ d(x.configurada.capacidad_bytes) }}) es un valor capturado a mano y no coincide con el límite de archivos del plan ({{ d(limiteArchivos()!) }}).</p>
        }
        @if (x.configurada.cuotas_sin_empresa) {<p class="nota">Las cuotas asignadas no incluyen {{ d(x.configurada.cuotas_sin_empresa_bytes) }} de {{ x.configurada.cuotas_sin_empresa }} empresas que ya se eliminaron.</p>}
      </section>
    } @else if (!error()) {<p class="vacio">Cargando…</p>}

    <section class="bloque">
      <h3>Comparativo entre empresas</h3>
      <div class="acciones">
        <input type="search" class="buscar" placeholder="Buscar empresa…" aria-label="Buscar empresa" [value]="texto()" (input)="texto.set($any($event.target).value)" (keydown.enter)="$event.preventDefault(); buscar()" />
        <select class="toolbar-select" aria-label="Estado" [value]="estado()" (change)="estado.set($any($event.target).value)">
          <option value="">Todos los estados</option>@for (n of estados; track n) {<option [value]="n">{{ niveles[n].texto }}</option>}
        </select>
        <button type="button" class="btn-primary small" [disabled]="cargando()" (click)="buscar()">Buscar</button>
        <button type="button" class="btn-secondary small" [disabled]="!total() || cargando()" (click)="exportar('excel')">Excel</button>
        <button type="button" class="btn-secondary small" [disabled]="!total() || cargando()" (click)="exportar('pdf')">PDF</button>
      </div>
      <div class="tabla"><table>
        <thead><tr>@for (k of columnas; track k.orden) {<th [class.n]="k.numero" [attr.aria-sort]="orden() === k.orden ? (desc() ? 'descending' : 'ascending') : null"><button type="button" class="orden" [attr.aria-pressed]="orden() === k.orden" (click)="ordenar(k.orden)">{{ k.titulo }}{{ orden() === k.orden ? (desc() ? ' ↓' : ' ↑') : '' }}</button></th>}<th>Estado</th></tr></thead>
        <tbody>
          @for (f of filas(); track f.id) {
            <tr><td>{{ f.nombre }}{{ f.activo ? '' : ' (inactiva)' }}</td><td class="n">{{ f.cuota === null ? '—' : b(f.cuota) }}</td><td class="n">{{ f.porcentaje === null ? '—' : f.porcentaje + '%' }}</td><td class="n">{{ b(f.archivos) }}</td><td class="n">{{ cambio(f.crecimiento) }}</td><td class="n">{{ b(f.base) }}</td><td class="n">{{ f.usuarios }}{{ f.licencia === null ? '' : ' de ' + f.licencia }}</td><td>{{ f.medicion ? fecha(f.medicion) : 'Sin medición' }}</td>
              <td><span class="nivel {{ f.estado }}"><app-icono [nombre]="niveles[f.estado].icono" />{{ niveles[f.estado].texto }}</span></td></tr>
          } @empty {<tr><td colspan="9" class="vacio">{{ cargando() ? 'Consultando…' : 'Ninguna empresa coincide.' }}</td></tr>}
        </tbody>
      </table></div>
      @if (total() > pagina) {
        <div class="paginas"><button type="button" class="btn-secondary small" [disabled]="!desde() || cargando()" (click)="leerEmpresas(desde() - pagina)">Anteriores</button><span>{{ desde() + 1 }}–{{ desde() + filas().length }} de {{ total() }}</span><button type="button" class="btn-secondary small" [disabled]="desde() + pagina >= total() || cargando()" (click)="leerEmpresas(desde() + pagina)">Siguientes</button></div>
      }
      <p class="nota">Capacidad y % son de documentos. Archivos y base de datos vienen de la última medición de cada empresa. Crecimiento compara con una medición de al menos 28 días antes.</p>
    </section>

    <section class="bloque">
      <h3>Diferencias</h3>
      <div class="acciones"><button type="button" class="btn-secondary small" [disabled]="revisando()" (click)="revisar()">{{ revisando() ? 'Revisando…' : 'Buscar diferencias' }}</button></div>
      @if (diferencias(); as l) {
        <div class="tabla"><table><thead><tr><th>Revisión</th><th class="n">Cantidad</th><th class="n">Tamaño</th></tr></thead>
          <tbody>@for (x of l; track x.clave) {<tr><td>{{ textos[x.clave] ?? x.clave }}</td><td class="n">{{ x.cantidad }}</td><td class="n">{{ x.cantidad && x.bytes ? b(x.bytes) : '—' }}</td></tr>}</tbody></table></div>
      }
      <p class="nota">Solo informa: no corrige contadores ni elimina archivos.</p>
    </section>
    <section class="bloque"><app-archivos-mayores [empresaId]="null" /></section>
  `,
  styles: `.buscar { flex: 1 1 220px; max-width: 320px; min-height: 36px; padding: 6px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--paper-raised); color: var(--text-strong); font: inherit; }`,
})
export class CapacidadGlobalComponent implements OnInit {
  private readonly sb = inject(SupabaseService).cliente;
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  protected readonly pagina = PAGINA; protected readonly niveles = NIVELES; protected readonly nivel = nivelDe; protected readonly grupos = GRUPOS; protected readonly textos = DIFERENCIAS;
  protected readonly estados = Object.keys(NIVELES) as Nivel[];
  protected readonly b = bytesLegibles; protected readonly d = bytesDecimales; protected readonly fecha = formatearFechaHoraComercial;
  protected readonly columnas = [
    { orden: 'empresa', titulo: 'Empresa', numero: false }, { orden: 'capacidad', titulo: 'Capacidad', numero: true }, { orden: 'porcentaje', titulo: '% usado', numero: true }, { orden: 'archivos', titulo: 'Archivos', numero: true },
    { orden: 'crecimiento', titulo: 'Crecimiento', numero: true }, { orden: 'base', titulo: 'Base de datos (est.)', numero: true }, { orden: 'usuarios', titulo: 'Usuarios', numero: true }, { orden: 'medicion', titulo: 'Medición', numero: false },
  ];

  protected readonly c = signal<Capacidad | null>(null);
  protected readonly error = signal('');
  protected readonly texto = signal(''); protected readonly estado = signal('');
  protected readonly orden = signal('empresa'); protected readonly desc = signal(false);
  protected readonly filas = signal<FilaEmpresa[]>([]); protected readonly total = signal(0); protected readonly desde = signal(0); protected readonly cargando = signal(false);
  protected readonly diferencias = signal<Diferencia[] | null>(null); protected readonly revisando = signal(false);
  private aplicado = { texto: '', estado: '' };

  private limite(clave: string): number | null { const n = Number(this.c()?.proveedor?.[clave]); return Number.isFinite(n) && n > 0 ? n : null; }
  protected readonly limiteArchivos = computed(() => this.limite('proveedor_archivos_bytes'));
  protected readonly limites = computed(() => {
    const c = this.c(); if (!c) return [];
    const fila = (nombre: string, usado: number | null, clave: string, texto: (n: number) => string = bytesDecimales) => { const l = this.limite(clave); return { nombre, usado: usado === null ? 'Información no disponible.' : texto(usado), limite: l === null ? '—' : texto(l), porcentaje: usado === null || l === null ? null : (100 * usado) / l }; };
    return [fila('Base de datos (por proyecto)', c.base.usado, 'proveedor_bd_bytes'), fila('Archivos', c.archivos.usado, 'proveedor_archivos_bytes'), fila('Usuarios que entraron este mes', c.usuarios_mes, 'proveedor_usuarios_mes', (n) => n.toLocaleString('es-MX')),
      fila('Transferencia mensual', null, 'proveedor_transferencia_bytes'), fila('Transferencia mensual en caché', null, 'proveedor_transferencia_cache_bytes')];
  });

  ngOnInit(): void { void this.leerCapacidad(); void this.leerEmpresas(0); }

  private async leerCapacidad(): Promise<void> {
    const { data, error } = await this.sb.schema('seguridad').rpc('fn_capacidad_servicio');
    if (error) this.error.set(mensajeUso(error)); else this.c.set(data as Capacidad);
  }
  protected buscar(): void { this.aplicado = { texto: this.texto(), estado: this.estado() }; void this.leerEmpresas(0); }
  protected ordenar(o: string): void { if (this.orden() === o) this.desc.update((x) => !x); else { this.orden.set(o); this.desc.set(o !== 'empresa'); } void this.leerEmpresas(0); }
  private pedir(desde: number, cantidad: number) {
    return this.sb.schema('seguridad').rpc('fn_empresas_uso', { p_texto: this.aplicado.texto || null, p_estado: this.aplicado.estado || null, p_orden: this.orden(), p_desc: this.desc(), p_desde: desde, p_cantidad: cantidad });
  }
  private secuencia = 0;
  protected async leerEmpresas(desde: number): Promise<void> {
    const s = ++this.secuencia; this.cargando.set(true);
    const { data, error } = await this.pedir(Math.max(0, desde), PAGINA);
    if (s !== this.secuencia) return;
    this.cargando.set(false);
    if (error) return void this.error.set(mensajeUso(error));
    const r = data as { total: number; filas: FilaEmpresa[] }; this.filas.set(r.filas); this.total.set(r.total); this.desde.set(Math.max(0, desde));
  }
  protected async revisar(): Promise<void> {
    this.revisando.set(true);
    const { data, error } = await this.sb.schema('seguridad').rpc('fn_almacenamiento_diferencias');
    this.revisando.set(false);
    if (error) this.toast.error(mensajeUso(error)); else this.diferencias.set((data as { filas: Diferencia[] }).filas);
  }

  protected dia(iso: string | undefined): string { return iso ? iso.split('-').reverse().join('/') : '—'; }
  protected cambio(n: number | null): string { return n === null ? '—' : n === 0 ? 'Sin cambio' : `${n > 0 ? '+' : '−'}${bytesLegibles(Math.abs(n))}`; }

  /** Todas las empresas de la búsqueda aplicada, por lotes. */
  protected async exportar(tipo: 'excel' | 'pdf'): Promise<void> {
    this.cargando.set(true);
    try {
      const filas: FilaEmpresa[] = [];
      for (;;) { const { data, error } = await this.pedir(filas.length, 500); if (error) throw error; const r = data as { total: number; filas: FilaEmpresa[] }; filas.push(...r.filas); if (!r.filas.length || filas.length >= r.total) break; }
      const u = this.auth.usuarioActual();
      await exportarUso(tipo, 'Saurix', u ? nombreCompletoUsuario(u) : '', {
        vista: 'Comparativo entre empresas', archivo: 'uso_empresas', totales: {}, notas: ['El tamaño de la base de datos es estimado. 1 MB = 1,048,576 bytes.'],
        columnas: [{ campo: 'nombre', etiqueta: 'Empresa', ancho: 34 }, { campo: 'cuota', etiqueta: 'Capacidad (MB)', formato: 'numero' }, { campo: 'porcentaje', etiqueta: '% usado', formato: 'porcentaje' }, { campo: 'archivos', etiqueta: 'Archivos (MB)', formato: 'numero' }, { campo: 'crecimiento', etiqueta: 'Crecimiento (MB)', formato: 'numero' },
          { campo: 'base', etiqueta: 'Base de datos est. (MB)', formato: 'numero' }, { campo: 'usuarios', etiqueta: 'Usuarios', formato: 'entero' }, { campo: 'licencia', etiqueta: 'En licencia', formato: 'entero' }, { campo: 'medicion', etiqueta: 'Medición', formato: 'fecha' }, { campo: 'estadoTexto', etiqueta: 'Estado' }],
        filas: filas.map((f) => ({ ...f, cuota: megas(f.cuota), archivos: megas(f.archivos), base: megas(f.base), crecimiento: megas(f.crecimiento), estadoTexto: NIVELES[f.estado].texto })),
      }, [this.aplicado.texto && `Empresa: ${this.aplicado.texto}`, this.aplicado.estado && `Estado: ${NIVELES[this.aplicado.estado as Nivel].texto}`].filter(Boolean).join(' · '));
    } catch (e) { this.toast.error(`${mensajeUso(e)} No se generó ningún archivo.`); } finally { this.cargando.set(false); }
  }
}
