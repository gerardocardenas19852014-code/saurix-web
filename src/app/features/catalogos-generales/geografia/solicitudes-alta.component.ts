import { ChangeDetectionStrategy, Component, HostListener, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { ColumnaTabla, DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { ToastService } from '../../../shared/services/toast.service';
import { PreferenciasGridService } from '../../../shared/services/preferencias-grid.service';
import { ControlConsulta, huellaConsulta } from '../../../shared/utils/control-consulta';
import { SupabaseService } from '../../../core/services/supabase.service';
import { GeografiaApiService } from '../../../shared/geografia/geografia-api.service';
import { mensajeErrorGeo } from '../../../shared/geografia/geografia-errores';
import { AccionSolicitud, CombinacionCp, FilaAdminGeo, OpcionGeo, SituacionSolicitud, TipoGeo } from '../../../shared/geografia/geografia.models';

interface FiltrosSolicitud {
  texto: string;
  situacion: '' | SituacionSolicitud;
  empresa_id: number | null;
  estado_id: number | null;
  codigo_postal: string;
  fecha_desde: string;
  fecha_hasta: string;
}
const VACIOS: FiltrosSolicitud = { texto: '', situacion: 'pendiente', empresa_id: null, estado_id: null, codigo_postal: '', fecha_desde: '', fecha_hasta: '' };
export const ETIQUETA_SOLICITUD: Record<SituacionSolicitud, string> = {
  pendiente: 'Pendiente', en_revision: 'En revisión', aprobada: 'Aprobada', rechazada: 'Rechazada', duplicada: 'Duplicada',
};

interface Resolucion {
  accion: AccionSolicitud;
  ciudad_id: number | null;
  nombre: string;
  tipo_asentamiento_id: number | null;
  resolucion: string;
  observaciones: string;
  asentamiento_id: number | null;
}

/**
 * Mandato 91.4.2 (Bloque F) — administración de solicitudes de alta de asentamientos.
 * Solo administradores de Saurix. Sin notificaciones, correos ni polling: se consulta con Buscar.
 * Aprobar crea el asentamiento COMPLEMENTARIO (disponible para todas las empresas); vincular/duplicada
 * lo enlazan con uno existente del mismo municipio y CP. Nunca se modifican domicilios de empresas:
 * cada empresa vincula su domicilio provisional cuando lo edita.
 */
@Component({
  selector: 'app-solicitudes-alta',
  standalone: true,
  imports: [FormsModule, DatePipe, DataTableComponent],
  templateUrl: './solicitudes-alta.component.html',
  styleUrl: './geografia-admin.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SolicitudesAltaComponent implements OnInit, OnDestroy {
  private readonly api = inject(GeografiaApiService);
  private readonly sb = inject(SupabaseService).cliente;
  private readonly toast = inject(ToastService);
  protected readonly preferenciasGrid = inject(PreferenciasGridService);
  protected readonly etiqueta = ETIQUETA_SOLICITUD;

  protected readonly filas = signal<FilaAdminGeo[]>([]);
  protected readonly total = signal(0);
  protected readonly pagina = signal(1);
  protected readonly cargando = signal(false);
  protected readonly haBuscado = signal(false);
  protected readonly direccion = signal<'asc' | 'desc'>('desc');
  private readonly control = new ControlConsulta();
  protected readonly enEdicion = signal<FiltrosSolicitud>({ ...VACIOS });
  private aplicado: FiltrosSolicitud = { ...VACIOS };

  protected readonly empresas = signal<{ id: number; nombre: string }[]>([]);
  protected readonly estados = signal<OpcionGeo[]>([]);
  protected readonly tipos = signal<TipoGeo[]>([]);
  private readonly nombresEmpresa = computed(() => new Map(this.empresas().map((e) => [e.id, e.nombre])));

  protected readonly columnas = computed<ColumnaTabla<FilaAdminGeo>[]>(() => [
    { campo: 'id', etiqueta: 'Folio', formatear: (f) => `#${f.id}` },
    { campo: 'nombre', etiqueta: 'Asentamiento solicitado' },
    { campo: 'tipo_asentamiento', etiqueta: 'Tipo', ordenable: false, formatear: (f) => String(f['tipo_asentamiento'] ?? '—') },
    { campo: 'codigo_postal', etiqueta: 'C.P.', ordenable: false },
    { campo: 'municipio', etiqueta: 'Municipio', ordenable: false },
    { campo: 'estado', etiqueta: 'Estado', ordenable: false },
    { campo: 'empresa_id', etiqueta: 'Empresa', ordenable: false, formatear: (f) => this.nombresEmpresa().get(f['empresa_id'] as number) ?? (f['empresa_id'] ? `#${f['empresa_id']}` : '—') },
    {
      campo: 'situacion', etiqueta: 'Situación', formatear: (f) => ETIQUETA_SOLICITUD[f.situacion as SituacionSolicitud] ?? f.situacion,
      claseValor: (f) => (f.situacion === 'aprobada' ? 'grid-badge-success' : f.situacion === 'pendiente' || f.situacion === 'en_revision' ? 'grid-badge-warning' : 'grid-badge-muted'),
    },
    { campo: 'fecha_creacion', etiqueta: 'Fecha', formatear: (f) => new Date(f.fecha_creacion).toLocaleDateString('es-MX') },
  ]);

  protected readonly detalle = signal<FilaAdminGeo | null>(null);
  protected readonly resolucion = signal<Resolucion | null>(null);
  protected readonly candidatos = signal<CombinacionCp[]>([]);
  protected readonly ciudades = signal<OpcionGeo[]>([]);
  protected readonly guardando = signal(false);

  ngOnInit(): void {
    document.documentElement.setAttribute('data-wide', 'grid');
    void this.cargarApoyo();
  }

  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
    this.control.invalidar();
  }

  private async cargarApoyo(): Promise<void> {
    try {
      const [{ data: empresas }, paises] = await Promise.all([
        this.sb.schema('seguridad').from('empresa').select('id,nombre').order('nombre').limit(1000),
        this.api.paises(),
      ]);
      this.empresas.set((empresas ?? []) as { id: number; nombre: string }[]);
      const mx = paises.find((p) => p.iso2 === 'MX');
      if (mx) this.estados.set(await this.api.estados(mx.id));
    } catch (e) {
      this.toast.error(mensajeErrorGeo(e));
    }
  }

  protected editarFiltro<K extends keyof FiltrosSolicitud>(k: K, v: FiltrosSolicitud[K]): void {
    this.enEdicion.update((f) => ({ ...f, [k]: v }));
  }

  protected buscar(): void {
    this.haBuscado.set(true);
    this.aplicado = { ...this.enEdicion() };
    this.pagina.set(1);
    void this.cargar();
  }

  protected limpiar(): void {
    this.enEdicion.set({ ...VACIOS });
  }

  protected cambiarPagina(p: number): void {
    this.pagina.set(p);
    void this.cargar();
  }

  protected cambiarOrden(e: { campo: string; direccion: 'asc' | 'desc' }): void {
    this.direccion.set(e.direccion);
    this.pagina.set(1);
    void this.cargar();
  }

  private async cargar(forzar = false): Promise<void> {
    const tam = Math.min(200, Math.max(1, this.preferenciasGrid.tamanoPagina()));
    const desde = (this.pagina() - 1) * tam;
    const n = this.control.iniciar(huellaConsulta(this.aplicado, desde, tam, this.direccion()), forzar);
    if (n === null) return;
    const a = this.aplicado;
    this.cargando.set(true);
    try {
      const r = await this.api.adminBuscar(
        'solicitud',
        {
          texto: a.texto.trim() || undefined, situacion: a.situacion || undefined, empresa_id: a.empresa_id ?? undefined,
          estado_id: a.estado_id ?? undefined, codigo_postal: a.codigo_postal.trim() || undefined,
          fecha_desde: a.fecha_desde || undefined, fecha_hasta: a.fecha_hasta || undefined,
        },
        'fecha',
        this.direccion() === 'desc',
        desde,
        tam,
      );
      if (!this.control.vigente(n)) return;
      this.filas.set(r.filas);
      this.total.set(r.total_filas);
    } catch (e) {
      if (this.control.vigente(n)) this.toast.error(mensajeErrorGeo(e));
    } finally {
      if (this.control.vigente(n)) this.cargando.set(false);
      this.control.terminar(n);
    }
  }

  protected etiquetaDe(s: unknown): string {
    return ETIQUETA_SOLICITUD[s as SituacionSolicitud] ?? String(s ?? '');
  }

  protected nombreEmpresa(id: unknown): string {
    return this.nombresEmpresa().get(id as number) ?? (id ? `#${id}` : '—');
  }

  protected abierta(d: FilaAdminGeo): boolean {
    return d.situacion === 'pendiente' || d.situacion === 'en_revision';
  }

  // ── Resolución ────────────────────────────────────────────────────────────────────

  protected async iniciarResolucion(accion: AccionSolicitud): Promise<void> {
    const d = this.detalle();
    if (!d) return;
    if (!this.tipos().length) this.tipos.set(await this.api.tiposAsentamiento().catch(() => []));
    this.candidatos.set([]);
    if (accion === 'aprobar' && d['estado_id']) this.ciudades.set(await this.api.ciudades(Number(d['estado_id'])).catch(() => []));
    if (accion === 'vincular' || accion === 'duplicada') {
      try {
        const paises = await this.api.paises();
        const mx = paises.find((p) => p.iso2 === 'MX');
        const r = await this.api.consultarCp(mx!.id, String(d['codigo_postal']));
        this.candidatos.set(r.combinaciones.filter((c) => c.municipio_id === d['municipio_id']));
      } catch (e) {
        this.toast.error(mensajeErrorGeo(e));
      }
    }
    this.resolucion.set({
      accion, ciudad_id: null, nombre: String(d.nombre ?? ''), tipo_asentamiento_id: (d['tipo_asentamiento_id'] as number) ?? null,
      resolucion: '', observaciones: String(d['observaciones'] ?? ''), asentamiento_id: null,
    });
  }

  protected cambiarResolucion<K extends keyof Resolucion>(k: K, v: Resolucion[K]): void {
    const r = this.resolucion();
    if (r) this.resolucion.set({ ...r, [k]: v });
  }

  protected async confirmarResolucion(): Promise<void> {
    const d = this.detalle();
    const r = this.resolucion();
    if (!d || !r || this.guardando()) return;
    if ((r.accion === 'rechazar' || r.accion === 'duplicada') && !r.resolucion.trim()) {
      this.toast.advertencia('Escribe el motivo de la resolución.');
      return;
    }
    if (r.accion === 'vincular' && !r.asentamiento_id) {
      this.toast.advertencia('Elige el asentamiento existente.');
      return;
    }
    const datos: Record<string, unknown> = { resolucion: r.resolucion.trim() || null, observaciones: r.observaciones.trim() || null };
    if (r.accion === 'aprobar') Object.assign(datos, { nombre: r.nombre.trim(), tipo_asentamiento_id: r.tipo_asentamiento_id, ciudad_id: r.ciudad_id });
    if (r.accion === 'vincular' || r.accion === 'duplicada') datos['asentamiento_id'] = r.asentamiento_id;
    this.guardando.set(true);
    try {
      const x = await this.api.resolverSolicitud(d.id, r.accion, datos, d.fecha_modificacion ?? d.fecha_creacion);
      if (x.ok === false && x.motivo === 'CONFLICTO_CONCURRENCIA') {
        this.toast.advertencia('Otro administrador modificó la solicitud. Se recargó la búsqueda.');
      } else {
        const v = x.vinculacion;
        const vinc = v
          ? ` Domicilios vinculados: ${v.domicilios + v.fiscales}` +
            (v.requieren_revision ? `; ${v.requieren_revision} requieren revisión (se conservan provisionales)` : '') +
            (v.inactivos ? `; ${v.inactivos} inactivos sin cambios` : '') + '.'
          : '';
        this.toast.exito(`Solicitud #${d.id}: ${ETIQUETA_SOLICITUD[x.situacion as SituacionSolicitud] ?? x.situacion}.${vinc}`);
        this.api.invalidarCache();
      }
      this.resolucion.set(null);
      this.detalle.set(null);
      void this.cargar(true);
    } catch (e) {
      this.toast.error(mensajeErrorGeo(e));
    } finally {
      this.guardando.set(false);
    }
  }

  @HostListener('keydown', ['$event'])
  protected atajos(e: KeyboardEvent): void {
    if (e.altKey && !this.detalle()) {
      const t = e.key.toLowerCase();
      if (t === 'b') { e.preventDefault(); this.buscar(); }
      if (t === 'l') { e.preventDefault(); this.limpiar(); }
    }
  }
}
