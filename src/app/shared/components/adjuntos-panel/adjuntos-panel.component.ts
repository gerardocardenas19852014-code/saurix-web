import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal } from '@angular/core';
import { DataClientService } from '../../../core/services/data-client.service';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { ToastService } from '../../services/toast.service';
import { ConfirmDialogComponent } from '../confirm-dialog/confirm-dialog.component';
import { AdjuntoGenerico } from './adjunto.model';
import { AdjuntoServidor, AdjuntosService, EntidadAdjunto, extensionAdjunto, mensajeErrorAdjunto } from './adjuntos.service';

/** Tamaño de página del listado de adjuntos (el servidor limita a 50). */
export const ADJUNTOS_POR_PAGINA = 20;
/** Límite del panel publicado (solo navegador); con `adjuntosServidor` lo dicta el servidor por módulo. */
const PESO_MAXIMO_ANTERIOR = 4 * 1024 * 1024;

/** Vista común de un adjunto en el panel, venga del modo publicado o del modo servidor. */
interface AdjuntoVista {
  id: number;
  nombreArchivo: string;
  comentario: string | null;
  tamano: number | null;
  /** Modo publicado: enlace ya firmado. Modo servidor: vacío (se firma al abrir). */
  enlace: string;
  validacion: AdjuntoServidor['validacion'] | null;
  original: AdjuntoServidor | null;
}

/**
 * Panel genérico de adjuntos de WikiDocs (DocumentoAdjunto) y Proyectos (TicketAdjunto).
 *
 * Modo publicado (`adjuntosServidor` = false): igual que antes — lista completa con enlaces firmados por fila y alta/baja
 * directas sobre la tabla (Storage `empresa_N/<Entidad>/<padre>/<uuid>-<nombre>`), tope de 4 MB en el navegador.
 *
 * Modo servidor (91.4.3.6, script 147): listado paginado SIN enlaces (el enlace firmado se pide solo al abrir), alta
 * registrada por RPC con formatos y tamaño validados en el servidor sobre el objeto real, baja lógica con auditoría.
 * Los permisos son los del documento o ticket padre y los decide el servidor.
 */
@Component({
  selector: 'app-adjuntos-panel',
  standalone: true,
  imports: [ConfirmDialogComponent],
  templateUrl: './adjuntos-panel.component.html',
  styleUrl: './adjuntos-panel.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdjuntosPanelComponent {
  private readonly data = inject(DataClientService);
  private readonly adjuntosApi = inject(AdjuntosService);
  private readonly toast = inject(ToastService);
  protected readonly modoServidor = FUNCIONES_SERVIDOR.adjuntosServidor;

  /** Nombre de la entidad de adjuntos: 'TicketAdjunto' o 'DocumentoAdjunto'. */
  readonly entidad = input.required<string>();
  /** Nombre del campo FK hacia el padre, p.ej. 'ticketId' (modo publicado). */
  readonly campoPadre = input.required<string>();
  /** Id del registro padre al que pertenecen los adjuntos. */
  readonly padreId = input.required<number>();
  /** true = pide/muestra un comentario opcional por adjunto (Proyectos). */
  readonly soportaComentario = input<boolean>(false);
  /** Texto del encabezado del panel. */
  readonly etiqueta = input<string>('Comprobantes');
  /** Emite el total real de adjuntos cada vez que se (re)carga la lista (contador de la pestaña). */
  readonly totalCambio = output<number>();

  protected readonly adjuntos = signal<AdjuntoVista[]>([]);
  protected readonly total = signal(0);
  protected readonly cargando = signal(false);
  protected readonly cargandoMas = signal(false);
  protected readonly subiendo = signal(false);
  protected readonly abriendo = signal<number | null>(null);
  protected readonly aEliminar = signal<AdjuntoVista | null>(null);
  protected readonly comentarioNuevo = signal('');
  /** Formatos aceptados que informa el servidor (modo servidor). */
  protected readonly formatos = signal<string[]>([]);
  private tamanoMaximo = PESO_MAXIMO_ANTERIOR;
  /** Evita aplicar una respuesta vieja si cambió el padre mientras cargaba. */
  private consulta = 0;

  constructor() {
    effect(() => {
      const id = this.padreId();
      if (id) void this.cargar(id);
    });
  }

  protected aceptar(): string {
    return this.formatos().map((f) => '.' + f).join(',');
  }

  private async cargar(padreId: number): Promise<void> {
    const n = ++this.consulta;
    this.cargando.set(true);
    if (!this.modoServidor) {
      this.data.list<AdjuntoGenerico>(this.entidad(), { [this.campoPadre()]: padreId }).subscribe({
        next: (registros) => {
          if (n !== this.consulta) return;
          this.adjuntos.set(registros.map((r) => ({
            id: r.id, nombreArchivo: r.nombreArchivo, comentario: r.comentario ?? null, tamano: null,
            enlace: r.contenido, validacion: null, original: null,
          })));
          this.total.set(registros.length);
          this.cargando.set(false);
          this.totalCambio.emit(registros.length);
        },
        error: () => this.cargando.set(false),
      });
      return;
    }
    try {
      const pagina = await this.adjuntosApi.listar(this.entidad() as EntidadAdjunto, padreId, 0, ADJUNTOS_POR_PAGINA);
      if (n !== this.consulta) return;
      this.formatos.set(pagina.formatos ?? []);
      this.tamanoMaximo = pagina.tamano_maximo || PESO_MAXIMO_ANTERIOR;
      this.adjuntos.set(pagina.filas.map((f) => this.vista(f)));
      this.total.set(pagina.total);
      this.totalCambio.emit(pagina.total);
    } catch (e) {
      if (n === this.consulta) this.toast.error(mensajeErrorAdjunto(e));
    } finally {
      if (n === this.consulta) this.cargando.set(false);
    }
  }

  protected async cargarMas(): Promise<void> {
    if (!this.modoServidor || this.cargandoMas()) return;
    const n = this.consulta;
    this.cargandoMas.set(true);
    try {
      const pagina = await this.adjuntosApi.listar(this.entidad() as EntidadAdjunto, this.padreId(), this.adjuntos().length, ADJUNTOS_POR_PAGINA);
      if (n !== this.consulta) return;
      const vistos = new Set(this.adjuntos().map((a) => a.id));
      this.adjuntos.update((lista) => [...lista, ...pagina.filas.filter((f) => !vistos.has(f.id)).map((f) => this.vista(f))]);
      this.total.set(pagina.total);
    } catch (e) {
      this.toast.error(mensajeErrorAdjunto(e));
    } finally {
      this.cargandoMas.set(false);
    }
  }

  private vista(f: AdjuntoServidor): AdjuntoVista {
    return { id: f.id, nombreArchivo: f.nombre_archivo, comentario: f.comentario, tamano: f.tamano_bytes, enlace: '', validacion: f.validacion, original: f };
  }

  protected tamanoLegible(bytes: number | null): string {
    if (bytes == null) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  onArchivoSeleccionado(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    const archivo = input.files?.[0];
    if (!archivo) return;
    const limite = this.tamanoMaximo;
    if (archivo.size > limite) {
      this.toast.advertencia(`El archivo no puede pesar más de ${Math.round(limite / (1024 * 1024))} MB.`);
      input.value = '';
      return;
    }
    if (this.modoServidor) {
      if (this.formatos().length && !this.formatos().includes(extensionAdjunto(archivo.name))) {
        this.toast.advertencia(`Formatos permitidos: ${this.formatos().join(', ')}.`);
        input.value = '';
        return;
      }
      void this.subirServidor(archivo, input);
      return;
    }
    this.subirAnterior(archivo, input);
  }

  private async subirServidor(archivo: File, input: HTMLInputElement): Promise<void> {
    this.subiendo.set(true);
    try {
      const comentario = this.soportaComentario() ? this.comentarioNuevo().trim() || null : null;
      await this.adjuntosApi.subir(this.entidad() as EntidadAdjunto, this.padreId(), archivo, comentario);
      this.toast.exito('Adjunto agregado.');
      this.comentarioNuevo.set('');
      await this.cargar(this.padreId());
    } catch (e) {
      this.toast.error(mensajeErrorAdjunto(e));
    } finally {
      this.subiendo.set(false);
      input.value = '';
    }
  }

  private subirAnterior(archivo: File, input: HTMLInputElement): void {
    this.subiendo.set(true);
    const lector = new FileReader();
    lector.onload = () => {
      const dto: Partial<AdjuntoGenerico> = {
        nombreArchivo: archivo.name,
        tipoContenido: archivo.type || 'application/octet-stream',
        contenido: lector.result as string,
        [this.campoPadre()]: this.padreId(),
      };
      if (this.soportaComentario()) dto.comentario = this.comentarioNuevo().trim() || null;
      this.data.alta<AdjuntoGenerico>(this.entidad(), dto).subscribe({
        next: () => {
          this.toast.exito('Adjunto agregado.');
          this.subiendo.set(false);
          this.comentarioNuevo.set('');
          input.value = '';
          void this.cargar(this.padreId());
        },
        error: () => this.subiendo.set(false),
      });
    };
    lector.onerror = () => {
      this.toast.error('No se pudo leer el archivo.');
      this.subiendo.set(false);
    };
    lector.readAsDataURL(archivo);
  }

  /** Modo servidor: firma el enlace solo cuando el usuario abre el adjunto. */
  protected async abrir(adjunto: AdjuntoVista, evento: Event): Promise<void> {
    if (!this.modoServidor || !adjunto.original) return;          // modo publicado: el <a> ya trae el enlace
    evento.preventDefault();
    if (this.abriendo() !== null) return;
    this.abriendo.set(adjunto.id);
    // La pestaña se abre en el mismo gesto del usuario (si no, el navegador la bloquea) y se le quita `opener`.
    const ventana = window.open('', '_blank');
    if (ventana) ventana.opener = null;
    try {
      const url = await this.adjuntosApi.enlace(adjunto.original, true);
      if (ventana) ventana.location.href = url;
      else this.toast.advertencia('Permite las ventanas emergentes para descargar el adjunto.');
    } catch (e) {
      ventana?.close();
      this.toast.error(mensajeErrorAdjunto(e));
    } finally {
      this.abriendo.set(null);
    }
  }

  pedirEliminar(adjunto: AdjuntoVista): void {
    this.aEliminar.set(adjunto);
  }

  confirmarEliminar(): void {
    const adjunto = this.aEliminar();
    if (!adjunto) return;
    if (this.modoServidor) {
      this.adjuntosApi.eliminar(this.entidad() as EntidadAdjunto, adjunto.id).then(
        () => { this.toast.exito('Adjunto eliminado.'); this.aEliminar.set(null); void this.cargar(this.padreId()); },
        (e) => { this.toast.error(mensajeErrorAdjunto(e)); this.aEliminar.set(null); },
      );
      return;
    }
    this.data.baja(this.entidad(), adjunto.id).subscribe({
      next: () => {
        this.toast.exito('Adjunto eliminado.');
        this.aEliminar.set(null);
        void this.cargar(this.padreId());
      },
    });
  }
}
