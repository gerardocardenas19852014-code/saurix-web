import { ChangeDetectionStrategy, Component, OnDestroy, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ToastService } from '../../../shared/services/toast.service';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ColumnaTabla, DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { ClientesApiService } from '../servicios/clientes-api.service';
import { esResultadoIncierto, mensajeErrorClientes } from '../servicios/clientes-errores';
import { nuevaClaveOperacion } from '../servicios/clientes-sesion';
import { DocumentoFila, OrdenDocumentos, TAMANO_MAXIMO_DOCUMENTO, TipoDocumento } from '../modelos/clientes.models';
import {
  IndicadorAlmacenamientoComponent,
  ResumenAlmacenamiento,
  sinEspacio,
} from '../../../shared/components/indicador-almacenamiento/indicador-almacenamiento.component';

/** Filas por página (SAURIX-CAT-001). */
export const DOCUMENTOS_POR_PAGINA = 20;

export const ETIQUETA_TIPO_DOCUMENTO: Record<string, string> = {
  'application/pdf': 'PDF',
  'image/jpeg': 'JPG',
  'image/png': 'PNG',
};

const ETIQUETA_ESTADO: Record<string, string> = {
  disponible: 'Disponible',
  pendiente: 'Validando',
  incompleto: 'Rechazado',
  eliminacion_pendiente: 'Eliminación pendiente',
};

/** Tipo permitido según el CONTENIDO declarado y la extensión (el servidor vuelve a validar el contenido real). */
export function tipoDeArchivo(nombre: string, mime: string): TipoDocumento | null {
  const ext = (/\.([a-z0-9]+)$/i.exec(nombre)?.[1] ?? '').toLowerCase();
  if (ext === 'pdf' && mime === 'application/pdf') return 'application/pdf';
  if ((ext === 'jpg' || ext === 'jpeg') && mime === 'image/jpeg') return 'image/jpeg';
  if (ext === 'png' && mime === 'image/png') return 'image/png';
  return null;
}

export function tamanoLegible(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024).toLocaleString('es-MX')} KiB` : `${(bytes / 1024 / 1024).toLocaleString('es-MX', { maximumFractionDigits: 1 })} MiB`;
}

type EtapaCarga = 'preparando' | 'cargando' | 'validando' | 'confirmando' | 'completado' | 'error';

interface Carga {
  nombre: string;
  etapa: EtapaCarga;
  /** Bytes realmente enviados por el navegador (no se simulan porcentajes). */
  enviados: number;
  total: number;
  mensaje: string | null;
}

interface Filtros {
  texto: string;
  tipo: TipoDocumento | null;
}

/**
 * Mandato 91.4.3.4 (130–144) — Documentos del cliente.
 *
 * - Grid de METADATOS con paginación, orden y conteo del servidor (`fn_documentos_buscar`, 20 por página).
 *   Abrir la pestaña no consulta: se busca con «Buscar» o Enter; cambiar filtros no consulta.
 * - Vista previa y descarga bajo demanda con enlaces firmados de 60 s (nunca se guardan ni se descargan
 *   archivos para pintar el grid). Imágenes: vista previa; PDF: solo descarga.
 * - Carga: preparar (cuarentena, clave de operación) → subir con progreso real → validación del contenido en
 *   servidor → disponible. Un reintento conserva la misma clave (no duplica). Visible solo con la bandera
 *   `documentosCarga`; aun así el servidor la rechaza mientras no esté habilitada.
 * - Eliminación en dos pasos, solo con permiso (el servidor lo vuelve a validar).
 */
@Component({
  selector: 'app-documentos-seccion',
  standalone: true,
  imports: [FormsModule, DataTableComponent, ConfirmDialogComponent, IndicadorAlmacenamientoComponent],
  templateUrl: './documentos-seccion.component.html',
  styleUrls: ['../clientes-comun.scss', './documentos-seccion.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DocumentosSeccionComponent implements OnDestroy {
  private readonly api = inject(ClientesApiService);
  private readonly toast = inject(ToastService);

  readonly clienteId = input.required<number>();
  readonly soloLectura = input<boolean>(false);

  protected readonly cargaHabilitada = FUNCIONES_SERVIDOR.documentosCarga;
  /** 145–148: capacidad por empresa. Se consulta junto con la primera búsqueda y tras cargar o eliminar (sin polling). */
  protected readonly cuotas = FUNCIONES_SERVIDOR.cuotasAlmacenamiento;
  protected readonly almacenamiento = signal<ResumenAlmacenamiento | null>(null);
  protected readonly sinEspacio = computed(() => sinEspacio(this.almacenamiento()));
  protected readonly porPagina = DOCUMENTOS_POR_PAGINA;
  protected readonly tamanoMaximoMb = TAMANO_MAXIMO_DOCUMENTO / 1024 / 1024;

  /** Filtros en edición (no consultan) y filtros aplicados en la última búsqueda. */
  protected readonly edicion = signal<Filtros>({ texto: '', tipo: null });
  private aplicados: Filtros = { texto: '', tipo: null };
  /** La última búsqueda aplicada tenía filtros (para distinguir «sin coincidencias» de «sin documentos»). */
  protected readonly conFiltros = signal(false);
  protected readonly haBuscado = signal(false);
  protected readonly cargando = signal(false);
  protected readonly filas = signal<DocumentoFila[]>([]);
  protected readonly total = signal(0);
  protected readonly pagina = signal(1);
  protected readonly orden = signal<OrdenDocumentos>('fecha');
  protected readonly descendente = signal(true);
  private abortador: AbortController | null = null;
  private generacion = 0;

  protected readonly puedeEliminarAlguno = computed(() => this.filas().some((f) => f.puede_eliminar));
  protected readonly porEliminar = signal<DocumentoFila | null>(null);
  protected readonly vistaPrevia = signal<{ url: string; nombre: string } | null>(null);
  protected readonly abriendo = signal<number | null>(null);

  // Carga
  protected readonly dialogoCarga = signal(false);
  protected readonly archivo = signal<File | null>(null);
  protected readonly errorArchivo = signal<string | null>(null);
  protected readonly categoria = signal('');
  protected readonly descripcion = signal('');
  protected readonly carga = signal<Carga | null>(null);
  /** Se conserva entre reintentos del MISMO archivo: el servidor responde con el mismo registro. */
  private claveOperacion: string | null = null;
  private abortadorCarga: AbortController | null = null;

  protected readonly columnas: ColumnaTabla<DocumentoFila>[] = [
    { campo: 'nombre_archivo', etiqueta: 'Archivo', subEtiqueta: (f) => [f.categoria, f.descripcion].filter(Boolean).join(' · ') },
    { campo: 'tipo_mime', etiqueta: 'Tipo', formatear: (f) => ETIQUETA_TIPO_DOCUMENTO[f.tipo_mime] ?? f.tipo_mime },
    { campo: 'tamano_bytes', etiqueta: 'Tamaño', formatear: (f) => tamanoLegible(f.tamano_bytes) },
    {
      campo: 'estado',
      etiqueta: 'Estado',
      ordenable: false,
      formatear: (f) => ETIQUETA_ESTADO[f.estado] ?? f.estado,
      subEtiqueta: (f) => (f.estado === 'incompleto' && f.motivo_validacion ? f.motivo_validacion : ''),
    },
    { campo: 'usuario', etiqueta: 'Cargado por', ordenable: false, formatear: (f) => f.usuario ?? '—' },
    { campo: 'fecha_creacion', etiqueta: 'Fecha', formatear: (f) => new Date(f.fecha_creacion).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }) },
  ];

  ngOnDestroy(): void {
    this.abortador?.abort();
    this.abortadorCarga?.abort();
  }

  protected cambiar<K extends keyof Filtros>(campo: K, valor: Filtros[K]): void {
    this.edicion.update((f) => ({ ...f, [campo]: valor }));
  }

  protected buscar(): void {
    if (!this.haBuscado()) void this.actualizarAlmacenamiento();
    this.aplicados = { ...this.edicion() };
    this.conFiltros.set(!!this.aplicados.texto.trim() || !!this.aplicados.tipo);
    this.pagina.set(1);
    void this.consultar();
  }

  /** Limpia los filtros en edición; no consulta (SAURIX-CAT-001). */
  protected limpiar(): void {
    this.edicion.set({ texto: '', tipo: null });
  }

  protected cambiarPagina(p: number): void {
    this.pagina.set(p);
    void this.consultar();
  }

  protected cambiarOrden(e: { campo: string; direccion: 'asc' | 'desc' }): void {
    const mapa: Record<string, OrdenDocumentos> = { nombre_archivo: 'nombre', tipo_mime: 'tipo', tamano_bytes: 'tamano', fecha_creacion: 'fecha' };
    const o = mapa[e.campo];
    if (!o) return;
    this.orden.set(o);
    this.descendente.set(e.direccion === 'desc');
    this.pagina.set(1);
    void this.consultar();
  }

  protected campoOrden(): keyof DocumentoFila & string {
    return ({ nombre: 'nombre_archivo', tipo: 'tipo_mime', tamano: 'tamano_bytes', fecha: 'fecha_creacion' } as const)[this.orden()];
  }

  private async consultar(): Promise<void> {
    const gen = ++this.generacion;
    this.abortador?.abort();
    const ab = new AbortController();
    this.abortador = ab;
    this.haBuscado.set(true);
    this.cargando.set(true);
    try {
      const r = await this.api.documentosBuscar(
        this.clienteId(),
        this.aplicados,
        this.orden(),
        this.descendente(),
        (this.pagina() - 1) * DOCUMENTOS_POR_PAGINA,
        DOCUMENTOS_POR_PAGINA,
        ab.signal,
      );
      if (gen !== this.generacion) return;
      this.filas.set(r.filas ?? []);
      this.total.set(r.total ?? 0);
    } catch (e) {
      if (gen === this.generacion && !ab.signal.aborted) this.toast.error(mensajeErrorClientes(e));
    } finally {
      if (gen === this.generacion) this.cargando.set(false);
    }
  }

  /** Vuelve a ejecutar la última búsqueda aplicada (tras cargar o eliminar) y el uso de almacenamiento. */
  private refrescar(): void {
    if (this.haBuscado()) void this.consultar();
    void this.actualizarAlmacenamiento();
  }

  /** «Actualizar» explícito del indicador o después de una operación que cambia el uso. Sin consultas periódicas. */
  protected async actualizarAlmacenamiento(): Promise<void> {
    if (!this.cuotas) return;
    try {
      this.almacenamiento.set(await this.api.almacenamientoResumen());
    } catch {
      this.almacenamiento.set(null); // sin permiso para verlo: simplemente no se muestra
    }
  }

  // ── Vista previa / descarga (bajo demanda) ─────────────────────────────

  protected esImagen(f: DocumentoFila): boolean {
    return f.tipo_mime === 'image/jpeg' || f.tipo_mime === 'image/png';
  }

  protected async abrir(f: DocumentoFila): Promise<void> {
    if (f.estado !== 'disponible') {
      this.toast.error('El documento todavía no está disponible.');
      return;
    }
    if (this.abriendo()) return;
    this.abriendo.set(f.id);
    try {
      const imagen = this.esImagen(f);
      const enlace = await this.api.documentoEnlace(f.id, !imagen);
      if (imagen) {
        this.vistaPrevia.set({ url: enlace.url, nombre: enlace.nombre });
      } else {
        // PDF: solo descarga (no se incrusta en la aplicación).
        const a = document.createElement('a');
        a.href = enlace.url;
        a.rel = 'noopener noreferrer';
        a.download = enlace.nombre;
        a.click();
      }
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.abriendo.set(null);
    }
  }

  protected async descargarVista(): Promise<void> {
    const v = this.vistaPrevia();
    const f = this.filas().find((x) => x.nombre_archivo === v?.nombre);
    this.vistaPrevia.set(null);
    if (!f) return;
    try {
      const enlace = await this.api.documentoEnlace(f.id, true);
      const a = document.createElement('a');
      a.href = enlace.url;
      a.rel = 'noopener noreferrer';
      a.download = enlace.nombre;
      a.click();
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    }
  }

  protected etiquetaEliminar = (f: DocumentoFila): string => (f.puede_eliminar || f.estado === 'eliminacion_pendiente' ? '🗑' : '');

  protected pedirEliminar(f: DocumentoFila): void {
    if (!f.puede_eliminar && f.estado !== 'eliminacion_pendiente') return;
    this.porEliminar.set(f);
  }

  protected async eliminar(): Promise<void> {
    const f = this.porEliminar();
    this.porEliminar.set(null);
    if (!f) return;
    try {
      await this.api.documentoEliminar(f.id);
      this.toast.exito('Documento eliminado.');
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    }
    this.refrescar();
  }

  // ── Carga ───────────────────────────────────────────────────────────────

  protected abrirCarga(): void {
    if (!this.cargaHabilitada || this.soloLectura()) return;
    if (this.sinEspacio()) {
      this.toast.error('No hay espacio de almacenamiento suficiente para este documento.');
      return;
    }
    this.archivo.set(null);
    this.errorArchivo.set(null);
    this.categoria.set('');
    this.descripcion.set('');
    this.carga.set(null);
    this.claveOperacion = null;
    this.dialogoCarga.set(true);
  }

  protected elegirArchivo(ev: Event): void {
    const entrada = ev.target as HTMLInputElement;
    const f = entrada.files?.[0] ?? null;
    this.carga.set(null);
    this.claveOperacion = null; // archivo nuevo → operación nueva
    this.errorArchivo.set(null);
    this.archivo.set(null);
    if (!f) return;
    // Revisión previa de cortesía: el servidor vuelve a validar el CONTENIDO real.
    if (f.size === 0) return this.errorArchivo.set('El archivo está vacío.');
    if (f.size > TAMANO_MAXIMO_DOCUMENTO) return this.errorArchivo.set(`El archivo supera el máximo de ${this.tamanoMaximoMb} MiB.`);
    if (!tipoDeArchivo(f.name, f.type)) return this.errorArchivo.set('Formato no permitido. Solo se aceptan PDF, JPG y PNG.');
    const disponible = this.almacenamiento()?.disponible_bytes;
    if (disponible !== null && disponible !== undefined && f.size > disponible) {
      // Aviso anticipado; el servidor decide con el contador bajo bloqueo.
      return this.errorArchivo.set('No hay espacio de almacenamiento suficiente para este documento.');
    }
    this.archivo.set(f);
  }

  protected cargaActiva(): boolean {
    const e = this.carga()?.etapa;
    return !!e && e !== 'completado' && e !== 'error';
  }

  protected porcentaje(): number | null {
    const c = this.carga();
    if (!c || c.etapa !== 'cargando' || !c.total) return null;
    return Math.floor((c.enviados / c.total) * 100);
  }

  protected async subir(): Promise<void> {
    const f = this.archivo();
    const tipo = f ? tipoDeArchivo(f.name, f.type) : null;
    if (!f || !tipo || this.cargaActiva()) return;
    this.claveOperacion ??= nuevaClaveOperacion();
    const ab = new AbortController();
    this.abortadorCarga = ab;
    const paso = (etapa: EtapaCarga, extra: Partial<Carga> = {}) =>
      this.carga.update((c) => ({ ...(c ?? { nombre: f.name, enviados: 0, total: f.size, mensaje: null }), etapa, ...extra }));
    try {
      paso('preparando', { mensaje: null, enviados: 0 });
      const prep = await this.api.documentoPreparar(
        this.clienteId(),
        { nombre: f.name, tipo, tamano: f.size },
        { categoria: this.categoria().trim() || null, descripcion: this.descripcion().trim() || null },
        this.claveOperacion,
      );
      if (prep.estado === 'disponible') {
        paso('completado', { mensaje: 'El documento ya se había cargado.' });
        this.refrescar();
        return;
      }
      if (prep.estado !== 'pendiente') throw new Error('ESTADO_INVALIDO');
      paso('cargando');
      await this.api.documentoSubir(prep.bucket, prep.ruta, f, (enviados, total) => paso('cargando', { enviados, total }), ab.signal);
      paso('validando');
      const v = await this.api.documentoValidar(prep.id);
      paso('confirmando');
      if (v.ok && v.estado === 'disponible') {
        paso('completado', { mensaje: 'Documento cargado y validado.' });
        this.claveOperacion = null;
        this.toast.exito('Documento cargado.');
      } else {
        // Rechazado: el servidor ya retiró el archivo; para reintentar hay que elegir otro archivo.
        this.claveOperacion = null;
        paso('error', { mensaje: `El servidor rechazó el archivo: ${v.motivo ?? 'contenido no válido'}.` });
      }
      this.refrescar();
    } catch (e) {
      if (ab.signal.aborted) {
        paso('error', { mensaje: 'Carga cancelada. Puedes reintentarla sin duplicar el documento.' });
        return;
      }
      if (/CUOTA_EXCEDIDA/.test((e as { message?: string })?.message ?? '')) void this.actualizarAlmacenamiento();
      const incierto = esResultadoIncierto(e);
      paso('error', {
        mensaje: incierto
          ? 'Se perdió la conexión. Presiona «Reintentar»: se continuará la misma carga sin duplicarla.'
          : mensajeErrorClientes(e),
      });
    } finally {
      this.abortadorCarga = null;
    }
  }

  protected cancelarCarga(): void {
    this.abortadorCarga?.abort();
  }

  protected cerrarCarga(): void {
    if (this.cargaActiva()) return;
    this.dialogoCarga.set(false);
  }

  protected tamano = tamanoLegible;
}
