import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, HostListener, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { SupabaseService } from '../../../core/services/supabase.service';
import { AccionFila, ColumnaTabla, DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { ColumnaElegible, PreferenciasColumnasComponent } from '../../../shared/components/preferencias-columnas/preferencias-columnas.component';
import { ProgresoExportacionComponent } from '../../../shared/components/progreso-exportacion/progreso-exportacion.component';
import { CambioAdminGeo } from '../../../shared/geografia/geografia.models';
import { PreferenciasGridService } from '../../../shared/services/preferencias-grid.service';
import { ToastService } from '../../../shared/services/toast.service';
import { ExportacionLotes } from '../../../shared/utils/exportacion-lotes';
import { CatalogoFiscal, FilaFiscalOficial, leerArchivoFiscal } from './lector-fiscal';

interface FilaFiscal {
  id: number;
  clave: string;
  nombre: string;
  aplica_fisica: boolean;
  aplica_moral: boolean;
  vigencia_inicio: string | null;
  vigencia_fin: string | null;
  activo: boolean;
  fuente: string | null;
  regimenes: string[] | null;
  version: string;
}
interface ResultadoCarga {
  en_archivo: number;
  nuevas: number;
  actualizadas: number;
  sin_cambios: number;
  ausentes_en_archivo: string[];
  detalle: { clave: string; accion: 'nueva' | 'actualizada'; antes: Record<string, unknown> | null; despues: Record<string, unknown> }[];
}
interface Filtros { texto: string; persona: '' | 'fisica' | 'moral'; inactivos: boolean }
const VACIOS: Filtros = { texto: '', persona: '', inactivos: false };

const DEFINICION: Record<CatalogoFiscal, { titulo: string; descripcion: string; hoja: string; busqueda: string }> = {
  regimen_fiscal: { titulo: 'Regímenes fiscales', descripcion: 'Catálogo oficial c_RegimenFiscal del SAT (CFDI 4.0).', hoja: 'c_RegimenFiscal', busqueda: 'Clave o descripción…' },
  uso_cfdi: { titulo: 'Usos de CFDI', descripcion: 'Catálogo oficial c_UsoCFDI del SAT (CFDI 4.0), con los regímenes del receptor que acepta cada uso.', hoja: 'c_UsoCFDI', busqueda: 'Clave o descripción…' },
};

const ERRORES: Record<string, string> = {
  SIN_PERMISO: 'Solo el administrador de Saurix puede modificar los catálogos fiscales.',
  CAMPO_OBLIGATORIO: 'Escribe el motivo del cambio.',
  VIGENCIA_TERMINADA: 'El SAT ya no considera vigente esta clave; no se puede reactivar.',
  REGIMEN_DESCONOCIDO: 'El archivo menciona un régimen que no está en el catálogo. Carga primero los regímenes fiscales.',
  ARCHIVO_INVALIDO: 'El archivo no parece el catálogo completo del SAT.',
  CLAVES_DUPLICADAS: 'El archivo repite claves. Descárgalo de nuevo del SAT.',
  FILA_INCOMPLETA: 'El archivo tiene renglones incompletos. Descárgalo de nuevo del SAT.',
  REGISTRO_NO_ENCONTRADO: 'El registro ya no existe.',
  PGRST202: 'El servidor todavía no tiene los catálogos fiscales (scripts 182 y 184 pendientes).',
};
export function mensajeFiscal(e: unknown): string {
  const x = e as { message?: string; code?: string };
  const m = x?.message ?? '';
  return ERRORES[x?.code ?? ''] ?? ERRORES[Object.keys(ERRORES).find((k) => m.startsWith(k)) ?? ''] ?? (m || 'No se pudo completar la operación. Intenta de nuevo.');
}

/**
 * Estabilización 004 — Regímenes fiscales y usos de CFDI en Catálogos generales (una ventana configurable por ruta). SAURIX-CAT-001:
 * no consulta al abrir, filtros en edición vs. aplicados, página y orden en servidor. Las claves solo entran desde el archivo oficial
 * del SAT (con vista previa); no se capturan a mano. Permisos validados en el servidor (solo superadministrador).
 */
@Component({
  selector: 'app-catalogo-fiscal',
  standalone: true,
  imports: [FormsModule, DatePipe, DataTableComponent, PreferenciasColumnasComponent, ProgresoExportacionComponent],
  templateUrl: './catalogo-fiscal.component.html',
  styleUrl: '../geografia/geografia-admin.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogoFiscalComponent implements OnInit, OnDestroy {
  private readonly sb = inject(SupabaseService).cliente;
  private readonly toast = inject(ToastService);
  protected readonly preferenciasGrid = inject(PreferenciasGridService);
  protected readonly catalogo = inject(ActivatedRoute).snapshot.data['catalogo'] as CatalogoFiscal;
  protected readonly def = DEFINICION[this.catalogo];

  protected readonly enEdicion = signal<Filtros>({ ...VACIOS });
  private aplicado: Filtros = { ...VACIOS };
  protected readonly filas = signal<FilaFiscal[]>([]);
  protected readonly total = signal(0);
  protected readonly pagina = signal(1);
  protected readonly cargando = signal(false);
  protected readonly haBuscado = signal(false);
  protected readonly vacio = signal(false);
  protected readonly orden = signal('clave');
  protected readonly direccion = signal<'asc' | 'desc'>('asc');
  protected readonly ocupado = signal(false);
  protected readonly exportacion = new ExportacionLotes();
  private secuencia = 0;

  private readonly todas: (ColumnaTabla<FilaFiscal> & { orden?: string })[] = [
    { campo: 'clave', etiqueta: 'Clave', orden: 'clave' },
    { campo: 'nombre', etiqueta: 'Descripción', orden: 'nombre', anchoColumna: 280 },
    { campo: 'aplica_fisica', etiqueta: 'Persona física', ordenable: false, formatear: (f) => (f.aplica_fisica ? 'Sí' : 'No') },
    { campo: 'aplica_moral', etiqueta: 'Persona moral', ordenable: false, formatear: (f) => (f.aplica_moral ? 'Sí' : 'No') },
    ...(this.catalogo === 'uso_cfdi' ? [{ campo: 'regimenes' as const, etiqueta: 'Regímenes del receptor', ordenable: false, formatear: (f: FilaFiscal) => (f.regimenes ?? []).join(', ') }] : []),
    { campo: 'vigencia_inicio', etiqueta: 'Inicio de vigencia', orden: 'inicio', formatear: (f) => this.fecha(f.vigencia_inicio) },
    { campo: 'vigencia_fin', etiqueta: 'Fin de vigencia', orden: 'fin', formatear: (f) => this.fecha(f.vigencia_fin) },
    { campo: 'activo', etiqueta: 'Situación', orden: 'situacion', formatear: (f) => (f.activo ? 'Vigente' : 'Inactivo'), claseValor: (f) => (f.activo ? 'grid-badge-success' : 'grid-badge-muted') },
    { campo: 'fuente', etiqueta: 'Procedencia', ordenable: false, formatear: (f) => (f.fuente ?? '—').replace(/ · sha256.*$/, '') },
  ];
  protected readonly columnasElegibles: ColumnaElegible[] = this.todas.map((c, i) => ({ clave: c.campo, etiqueta: c.etiqueta, fija: i < 2 }));
  private readonly porDefecto = this.columnasElegibles.map((c) => c.clave);
  private readonly idGrid = `catalogos-generales.fiscal.${this.catalogo}`;
  protected readonly visibles = signal<string[]>(this.preferenciasGrid.leerColumnasVisibles(this.idGrid, this.porDefecto, this.porDefecto));
  protected readonly columnas = computed(() => this.todas.filter((c, i) => i < 2 || this.visibles().includes(c.campo)));
  protected readonly campoOrden = computed(() => this.todas.find((c) => c.orden === this.orden())?.campo ?? null);
  protected readonly filtrosPendientes = computed(() => this.haBuscado() && JSON.stringify(this.enEdicion()) !== this.huellaAplicada());
  private readonly huellaAplicada = signal('');

  protected readonly detalle = signal<{ fila: FilaFiscal; clientes: number | null } | null>(null);
  protected readonly situacion = signal<{ fila: FilaFiscal; motivo: string; clientes: number | null } | null>(null);
  protected readonly historial = signal<{ fila: FilaFiscal; pagina: number; total: number; filas: CambioAdminGeo[] } | null>(null);
  protected readonly carga = signal<{ archivo: string; sha256: string; filas: FilaFiscalOficial[]; previa: ResultadoCarga | null; error: string | null } | null>(null);
  protected readonly etiquetaOperacion: Record<string, string> = { carga_oficial: 'Carga oficial del SAT', inactivar: 'Inactivación', reactivar: 'Reactivación' };

  ngOnInit(): void { document.documentElement.setAttribute('data-wide', 'grid'); }
  ngOnDestroy(): void { document.documentElement.removeAttribute('data-wide'); }

  private async rpc<T>(fn: string, args: Record<string, unknown>, esquema = 'clientes'): Promise<T> {
    const { data, error } = await this.sb.schema(esquema).rpc(fn, args);
    if (error) throw error;
    return data as T;
  }

  protected fecha(v: string | null): string { return v ? v.split('-').reverse().join('/') : '—'; }
  protected editarFiltro<K extends keyof Filtros>(k: K, v: Filtros[K]): void { this.enEdicion.update((f) => ({ ...f, [k]: v })); }

  private consultar(f: Filtros, desde: number, cantidad: number): Promise<{ total_filas: number; filas: FilaFiscal[]; catalogo_vacio: boolean }> {
    const filtros: Record<string, unknown> = {};
    if (f.texto.trim()) filtros['texto'] = f.texto.trim();
    if (f.persona) filtros['persona'] = f.persona;
    if (f.inactivos) filtros['inactivos'] = true;
    return this.rpc('fn_fiscal_admin_buscar', { p_catalogo: this.catalogo, p_filtros: filtros, p_orden: this.orden(), p_desc: this.direccion() === 'desc', p_desde: desde, p_cantidad: cantidad });
  }

  protected buscar(): void {
    this.aplicado = { ...this.enEdicion() };
    this.huellaAplicada.set(JSON.stringify(this.aplicado));
    this.haBuscado.set(true);
    this.pagina.set(1);
    void this.cargarPagina();
  }
  protected limpiar(): void { this.enEdicion.set({ ...VACIOS }); }
  protected cambiarPagina(p: number): void { this.pagina.set(p); void this.cargarPagina(); }
  protected cambiarOrden(e: { campo: string; direccion: 'asc' | 'desc' }): void {
    const o = this.todas.find((c) => c.campo === e.campo)?.orden;
    if (!o) return;
    this.orden.set(o); this.direccion.set(e.direccion); this.pagina.set(1);
    void this.cargarPagina();
  }

  private async cargarPagina(): Promise<void> {
    const s = ++this.secuencia;
    const n = Math.max(1, this.preferenciasGrid.tamanoPagina());
    this.cargando.set(true);
    try {
      const r = await this.consultar(this.aplicado, (this.pagina() - 1) * n, n);
      if (s !== this.secuencia) return;
      this.filas.set(r.filas); this.total.set(r.total_filas); this.vacio.set(r.catalogo_vacio);
    } catch (e) {
      if (s === this.secuencia) { this.filas.set([]); this.total.set(0); this.toast.error(mensajeFiscal(e)); }
    } finally {
      if (s === this.secuencia) this.cargando.set(false);
    }
  }

  protected cambiarColumnas(c: string[]): void { this.visibles.set(c); this.preferenciasGrid.guardarColumnasVisibles(this.idGrid, c); }
  protected restablecerColumnas(): void { this.cambiarColumnas(this.porDefecto); }

  protected async exportar(): Promise<void> {
    if (!this.haBuscado() || this.exportacion.activa()) return;
    const f = { ...this.aplicado };
    const archivo = `${this.def.hoja}.csv`;
    const n = await this.exportacion.ejecutar({
      nombreArchivo: archivo, tamanoLote: 200, columnas: this.todas.map((c) => ({ clave: c.campo, etiqueta: c.etiqueta })),
      obtenerLote: async (desde, cantidad) => { const r = await this.consultar(f, desde, cantidad); return { filas: r.filas, total: r.total_filas }; },
      transformar: (x: FilaFiscal) => Object.fromEntries(this.todas.map((c) => [c.campo, c.formatear ? c.formatear(x) : x[c.campo]])),
    });
    if (n !== null) this.toast.exito(`Se descargó ${archivo} (${n} registros).`);
  }

  protected readonly accionesFila = (f: FilaFiscal): AccionFila[] => [
    { clave: 'ver', icono: '🔍', titulo: 'Consultar' },
    f.activo ? { clave: 'situacion', icono: '🚫', titulo: 'Inactivar (no se ofrece en nuevas capturas)', peligro: true } : { clave: 'situacion', icono: '♻️', titulo: 'Reactivar' },
    { clave: 'historial', icono: '🕘', titulo: 'Historial de modificaciones' },
  ];

  protected async accion(e: { clave: string; fila: FilaFiscal }): Promise<void> {
    if (e.clave === 'historial') return this.abrirHistorial(e.fila, 1);
    if (e.clave === 'ver') this.detalle.set({ fila: e.fila, clientes: null });
    else this.situacion.set({ fila: e.fila, motivo: '', clientes: null });
    const r = await this.rpc<{ clientes: number }>('fn_fiscal_admin_dependencias', { p_catalogo: this.catalogo, p_clave: e.fila.clave }).catch(() => null);
    if (!r) return;
    this.detalle.update((d) => (d?.fila.id === e.fila.id ? { ...d, clientes: r.clientes } : d));
    this.situacion.update((d) => (d?.fila.id === e.fila.id ? { ...d, clientes: r.clientes } : d));
  }

  protected escribirMotivo(v: string): void { this.situacion.update((s) => (s ? { ...s, motivo: v } : s)); }

  protected async confirmarSituacion(): Promise<void> {
    const s = this.situacion();
    if (!s || s.motivo.trim().length < 3 || this.ocupado()) return;
    this.ocupado.set(true);
    try {
      const r = await this.rpc<{ ok: boolean }>('fn_fiscal_admin_situacion', { p_catalogo: this.catalogo, p_id: s.fila.id, p_activo: !s.fila.activo, p_motivo: s.motivo.trim(), p_version: s.fila.version });
      if (r.ok) this.toast.exito(s.fila.activo ? 'Registro inactivado.' : 'Registro reactivado.');
      else this.toast.advertencia('Otra persona modificó este registro. Se actualizó la lista; revisa y vuelve a intentar.');
      this.situacion.set(null);
      void this.cargarPagina();
    } catch (e) { this.toast.error(mensajeFiscal(e)); } finally { this.ocupado.set(false); }
  }

  protected async abrirHistorial(fila: FilaFiscal, pagina: number): Promise<void> {
    try {
      const r = await this.rpc<{ total_filas: number; filas: CambioAdminGeo[] }>('fn_admin_historial', { p_catalogo: this.catalogo, p_id: fila.id, p_desde: (pagina - 1) * 20, p_cantidad: 20 }, 'geografia');
      this.historial.set({ fila, pagina, total: r.total_filas, filas: r.filas });
    } catch (e) { this.toast.error(mensajeFiscal(e)); }
  }
  protected paginasHistorial(t: number): number { return Math.max(1, Math.ceil(t / 20)); }

  /** Diferencias legibles entre dos versiones de un registro (historial y vista previa de la carga). */
  protected cambios(antes: unknown, despues: unknown): string {
    if (typeof despues !== 'object' || despues === null) return despues === true ? 'Vigente' : 'Inactivo';
    if (!antes) return 'Registro nuevo';
    const nombres: Record<string, string> = { nombre: 'Descripción', descripcion: 'Descripción', aplica_fisica: 'Persona física', aplica_moral: 'Persona moral', vigencia_inicio: 'Inicio de vigencia', vigencia_fin: 'Fin de vigencia', regimenes_receptor: 'Regímenes del receptor' };
    const t = (v: unknown) => (v === true ? 'Sí' : v === false ? 'No' : v === null || v === undefined ? '—' : Array.isArray(v) ? v.join(', ') : String(v));
    const a = antes as Record<string, unknown>;
    return Object.entries(despues as Record<string, unknown>).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(a[k] ?? null)).map(([k, v]) => `${nombres[k] ?? k}: ${t(a[k])} → ${t(v)}`).join(' · ');
  }

  protected async elegirArchivo(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const archivo = input.files?.[0];
    input.value = '';
    if (!archivo || this.ocupado()) return;
    this.ocupado.set(true);
    try {
      const { filas, sha256 } = await leerArchivoFiscal(archivo, this.catalogo);
      this.carga.set({ archivo: archivo.name, sha256, filas, previa: null, error: null });
      this.carga.set({ archivo: archivo.name, sha256, filas, previa: await this.enviarCarga(true), error: null });
    } catch (e) {
      this.carga.set({ archivo: archivo.name, sha256: '', filas: [], previa: null, error: mensajeFiscal(e) });
    } finally { this.ocupado.set(false); }
  }

  private enviarCarga(simular: boolean): Promise<ResultadoCarga> {
    const c = this.carga()!;
    return this.rpc('fn_fiscal_admin_cargar', { p_catalogo: this.catalogo, p_filas: c.filas, p_archivo: { nombre: c.archivo, sha256: c.sha256 }, p_simular: simular });
  }

  protected async aplicarCarga(): Promise<void> {
    if (!this.carga()?.previa || this.ocupado()) return;
    this.ocupado.set(true);
    try {
      const r = await this.enviarCarga(false);
      this.toast.exito(`Catálogo actualizado: ${r.nuevas} nuevas, ${r.actualizadas} actualizadas, ${r.sin_cambios} sin cambios.`);
      this.carga.set(null);
      this.buscar();
    } catch (e) { this.toast.error(mensajeFiscal(e)); } finally { this.ocupado.set(false); }
  }

  @HostListener('document:keydown', ['$event'])
  protected atajos(e: KeyboardEvent): void {
    if (e.key === 'Escape' && !this.ocupado()) { this.detalle.set(null); this.situacion.set(null); this.historial.set(null); this.carga.set(null); return; }
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key.toLowerCase() === 'b') { e.preventDefault(); this.buscar(); }
    if (e.key.toLowerCase() === 'l') { e.preventDefault(); this.limpiar(); }
  }
}
