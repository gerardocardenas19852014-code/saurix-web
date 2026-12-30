import { firstValueFrom } from 'rxjs';
import { ExportacionLotes } from '../../../shared/utils/exportacion-lotes';
import { ProgresoExportacionComponent } from '../../../shared/components/progreso-exportacion/progreso-exportacion.component';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { DataClientService, FiltroBusqueda, FILTRO_BUSQUEDA } from '../../../core/services/data-client.service';
import { ColumnaTabla, DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { PreferenciasGridService } from '../../../shared/services/preferencias-grid.service';
import { DirectorioUsuariosService } from '../../../core/services/directorio-usuarios.service';
import { PermisosGerencialesService } from '../../../core/services/permisos-gerenciales.service';
import { ToastService } from '../../../shared/services/toast.service';
import { Usuario, nombreCompletoUsuario } from '../../seguridad/usuarios/usuario.model';
import { ComisionVendedor, TipoComisionVendedor } from './comision-vendedor.model';
import { ComisionVendedorService } from './comision-vendedor.service';

const COLUMNAS_BUSQUEDA: (keyof Usuario & string)[] = [
  'nombreUsuario',
  'nombre',
  'apellidoPaterno',
  'apellidoMaterno',
  'email',
];

interface FilaVendedor {
  /** Mismo id del Usuario — DataTableComponent exige id:number por fila. */
  id: number;
  usuario: Pick<Usuario, 'id' | 'nombre' | 'apellidoPaterno' | 'apellidoMaterno'>;
  comision: ComisionVendedor | null;
}

/**
 * Mandato 85 (homologación SAURIX-CAT-001 v1.1, adaptada): a diferencia de
 * los catálogos de entidades propias (Bodegas, Regímenes fiscales, etc.),
 * cada fila aquí es un Usuario (vendedor) ya existente — no hay nada que
 * "crear" desde esta pantalla (los vendedores se dan de alta en Usuarios/
 * Seguridad) ni nada que "eliminar" (quitar una comisión no es una función
 * expuesta hoy). Por eso el estándar se aplica sin botón "+ Nueva" y sin
 * acción "Eliminar" en la cuadrícula — se conserva el único flujo
 * existente, "Editar" (accionExtra), para fijar tipo/valor de comisión.
 *
 * Config de comisión por vendedor (% o monto fijo por venta) — ver
 * ComisionVendedor.model.ts. Solo configura el porcentaje/monto; el
 * cálculo real por periodo está en ReporteComisionesComponent (fuera de
 * este mandato, sin cambios).
 */
@Component({
  selector: 'app-comisiones-vendedores',
  standalone: true,
  imports: [ReactiveFormsModule, DataTableComponent, ConfirmDialogComponent, ProgresoExportacionComponent],
  templateUrl: './comisiones-vendedores.component.html',
  styleUrl: './comisiones-vendedores.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ComisionesVendedoresComponent implements OnInit, OnDestroy {
  private readonly data = inject(DataClientService);
  private readonly directorio = inject(DirectorioUsuariosService);
  private readonly comisionService = inject(ComisionVendedorService);
  protected readonly esAdmin = inject(PermisosGerencialesService).esAdmin; // 043
  protected readonly toast = inject(ToastService);
  protected readonly preferenciasGrid = inject(PreferenciasGridService);
  private readonly fb = inject(FormBuilder);

  protected readonly comisiones = signal<ComisionVendedor[]>([]);
  protected readonly totalFiltrado = signal(0);
  protected readonly paginaActual = signal(1);
  protected readonly cargando = signal(false);
  /** false hasta que el usuario presione "Buscar" por primera vez -- igual
   *  criterio que el resto de catálogos homologados (Mandato 85): no se
   *  consulta nada al abrir la pantalla. */
  protected readonly haBuscado = signal(false);

  protected readonly busquedaEnEdicion = signal('');
  protected readonly mostrarInactivosEnEdicion = signal(false);
  private busquedaAplicada = '';
  private mostrarInactivosAplicado = false;

  private secuencia = 0;

  protected readonly filas = signal<FilaVendedor[]>([]);

  protected readonly columnas: ColumnaTabla<FilaVendedor>[] = [
    { campo: 'usuario', etiqueta: 'Vendedor', formatear: (f) => nombreCompletoUsuario(f.usuario) },
    {
      campo: 'comision',
      etiqueta: 'Comisión configurada',
      ordenable: false,
      formatear: (f) =>
        f.comision
          ? f.comision.tipo === 'Porcentaje'
            ? `${f.comision.valor}%`
            : `$${f.comision.valor.toFixed(2)} por venta`
          : 'Sin comisión',
    },
  ];

  protected readonly filaEditando = signal<FilaVendedor | null>(null);
  protected readonly guardando = signal(false);
  protected readonly avisoCierreVisible = signal(false);

  private valoresOriginales = '';
  private elementoDisparador: HTMLElement | null = null;

  private readonly primerCampo = viewChild<ElementRef<HTMLInputElement>>('primerCampo');

  protected readonly form = this.fb.nonNullable.group({
    tipo: ['Porcentaje' as TipoComisionVendedor, Validators.required],
    valor: [0, [Validators.required, Validators.min(0)]],
  });

  constructor() {
    effect(() => {
      if (!this.filaEditando()) return;
      queueMicrotask(() => this.primerCampo()?.nativeElement.focus());
    });
  }

  ngOnInit(): void {
    document.documentElement.setAttribute('data-wide', 'grid');
    // Mandato 85: no se consulta nada al abrir la pantalla. La cuadrícula
    // arranca vacía con la invitación a buscar (ver plantilla) hasta que el
    // usuario presione "Buscar" o Enter -- ver buscar() más abajo.
  }

  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
  }

  // ── Búsqueda y paginación ───────────────────────────────────────────────

  private filtroActual(): Record<string, unknown> {
    const filtro: Record<string, unknown> = {};
    const texto = this.busquedaAplicada.trim();
    if (texto) {
      filtro[FILTRO_BUSQUEDA] = { columnas: COLUMNAS_BUSQUEDA, texto } satisfies FiltroBusqueda;
    }
    if (!this.mostrarInactivosAplicado) filtro['activo'] = true;
    return filtro;
  }

  /** Usuario (paginado/filtrado en servidor) + ComisionVendedor (catálogo
   *  acotado al número de vendedores -- se trae completo en paralelo, igual
   *  que antes de esta homologación, no uno por fila). */
  // ── Mandato 90.5 (Bloque L) ─────────────────────────────────────────────
  // Orden real en el servidor (Vendedor = nombre del usuario), comisiones
  // SOLO de los vendedores de la página (antes: catálogo de comisiones
  // completo en cada carga), exportación por lotes y sin solicitudes
  // idénticas simultáneas.
  protected readonly columnaOrden = signal<'usuario' | null>(null);
  protected readonly direccionOrden = signal<'asc' | 'desc'>('asc');
  protected readonly exportacion = new ExportacionLotes();
  private huellaEnCurso: string | null = null;

  private ordenActual(): { columna: string; direccion: 'asc' | 'desc' } | undefined {
    return this.columnaOrden() ? { columna: 'nombre', direccion: this.direccionOrden() } : undefined;
  }

  protected onOrdenCambio(evento: { campo: string; direccion: 'asc' | 'desc' }): void {
    if (evento.campo !== 'usuario') return;
    this.columnaOrden.set('usuario');
    this.direccionOrden.set(evento.direccion);
    this.reiniciarYCargar();
  }

  /** 005: quien no administra usuarios trabaja con el directorio (solo nombres; decenas de personas por empresa). */
  private async paginaDirectorio(filtro: Record<string, unknown>, desde: number, cantidad: number, direccion?: 'asc' | 'desc'): Promise<{ filas: FilaVendedor['usuario'][]; total: number }> {
    const plano = (t: string): string => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const texto = plano((filtro[FILTRO_BUSQUEDA] as FiltroBusqueda | undefined)?.texto ?? '');
    const personas = (await this.directorio.listar()).filter((p) => (p.activo || filtro['activo'] !== true) && plano(p.nombre).includes(texto));
    if (direccion === 'desc') personas.reverse(); // el servidor las entrega por nombre
    return { total: personas.length, filas: personas.slice(desde, desde + cantidad) };
  }

  /** Página de vendedores + sus comisiones (1 consulta IN). */
  private async paginaConComisiones(
    filtro: Record<string, unknown>,
    desde: number,
    cantidad: number,
    orden: { columna: string; direccion: 'asc' | 'desc' } | undefined,
  ): Promise<{ filas: FilaVendedor[]; total: number; comisiones: ComisionVendedor[] }> {
    const pagina = this.esAdmin() ? await firstValueFrom(this.data.listarPagina<Usuario>('Usuario', filtro, desde, cantidad, orden)) : await this.paginaDirectorio(filtro, desde, cantidad, orden?.direccion);
    const ids = pagina.filas.map((u) => u.id);
    const comisiones = ids.length
      ? (
          await firstValueFrom(
            this.data.listarPagina<ComisionVendedor>('ComisionVendedor', { usuarioId: ids }, 0, ids.length * 2, undefined, { conteo: 'ninguno' }),
          )
        ).filas
      : [];
    return {
      total: pagina.total,
      comisiones,
      filas: pagina.filas.map((usuario) => ({
        id: usuario.id,
        usuario,
        comision: comisiones.find((c) => c.usuarioId === usuario.id) ?? null,
      })),
    };
  }

  private cargar(): void {
    const tamanio = Math.max(1, this.preferenciasGrid.tamanoPagina());
    const desde = (this.paginaActual() - 1) * tamanio;
    const filtro = this.filtroActual();
    const orden = this.ordenActual();
    const huella = JSON.stringify([filtro, desde, tamanio, orden]);
    if (this.cargando() && huella === this.huellaEnCurso) return;
    this.huellaEnCurso = huella;
    this.cargando.set(true);
    const miSecuencia = ++this.secuencia;

    this.paginaConComisiones(filtro, desde, tamanio, orden)
      .then(({ filas, total, comisiones }) => {
        if (miSecuencia !== this.secuencia) return;
        this.comisiones.set(comisiones);
        this.filas.set(filas);
        this.totalFiltrado.set(total);
      })
      .catch(() => undefined)
      .finally(() => {
        if (miSecuencia !== this.secuencia) return;
        this.huellaEnCurso = null;
        this.cargando.set(false);
      });
  }

  protected async exportarCsvArchivo(): Promise<void> {
    if (!this.haBuscado()) return;
    const filtro = this.filtroActual();
    const orden = this.ordenActual();
    const exportadas = await this.exportacion.ejecutar({
      nombreArchivo: 'comisiones-vendedores.csv',
      columnas: [
        { clave: 'vendedor', etiqueta: 'Vendedor' },
        { clave: 'comision', etiqueta: 'Comisión configurada' },
      ],
      obtenerLote: (desde, cantidad) => this.paginaConComisiones(filtro, desde, cantidad, orden),
      transformar: (f: FilaVendedor) => ({
        vendedor: nombreCompletoUsuario(f.usuario),
        comision: this.columnas[1].formatear ? this.columnas[1].formatear(f) : '',
      }),
    });
    if (exportadas !== null) this.toast.exito(`Se descargó comisiones-vendedores.csv (${exportadas} registros).`);
  }

  private reiniciarYCargar(): void {
    this.paginaActual.set(1);
    this.cargar();
  }

  protected buscar(): void {
    this.haBuscado.set(true);
    this.busquedaAplicada = this.busquedaEnEdicion();
    this.mostrarInactivosAplicado = this.mostrarInactivosEnEdicion();
    this.reiniciarYCargar();
  }

  protected limpiarFiltros(): void {
    this.busquedaEnEdicion.set('');
    this.mostrarInactivosEnEdicion.set(false);
  }

  protected onPaginaCambio(pagina: number): void {
    this.paginaActual.set(pagina);
    this.cargar();
  }

  // ── Edición (única acción -- no hay alta ni eliminación en esta pantalla) ──

  abrirEditar(fila: FilaVendedor): void {
    if (!this.esAdmin()) return;
    this.elementoDisparador = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.filaEditando.set(fila);
    this.form.reset({ tipo: fila.comision?.tipo ?? 'Porcentaje', valor: fila.comision?.valor ?? 0 });
    this.valoresOriginales = JSON.stringify(this.form.getRawValue());
  }

  private hayCambiosSinGuardar(): boolean {
    return JSON.stringify(this.form.getRawValue()) !== this.valoresOriginales;
  }

  private cerrarEditar(): void {
    this.filaEditando.set(null);
    const elemento = this.elementoDisparador;
    this.elementoDisparador = null;
    if (elemento) queueMicrotask(() => elemento.focus());
  }

  protected onClicFondoModal(evento: MouseEvent): void {
    if (evento.isTrusted) return;
    this.cerrarEditar();
  }

  protected cancelar(): void {
    if (!this.hayCambiosSinGuardar()) {
      this.cerrarEditar();
      return;
    }
    this.avisoCierreVisible.set(true);
  }

  protected confirmarCierreSinGuardar(): void {
    this.avisoCierreVisible.set(false);
    this.cerrarEditar();
  }

  protected cancelarCierreSinGuardar(): void {
    this.avisoCierreVisible.set(false);
  }

  protected onTabDentroDelModal(evento: Event): void {
    if (!(evento instanceof KeyboardEvent) || evento.key !== 'Tab') return;
    const contenedor = evento.currentTarget as HTMLElement | null;
    if (!contenedor) return;
    const enfocables = Array.from(
      contenedor.querySelectorAll<HTMLElement>(
        'input, textarea, select, button, [href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => !el.hasAttribute('disabled'));
    if (enfocables.length === 0) return;

    const primero = enfocables[0];
    const ultimo = enfocables[enfocables.length - 1];
    const activo = document.activeElement;

    if (evento.shiftKey && activo === primero) {
      evento.preventDefault();
      ultimo.focus();
    } else if (!evento.shiftKey && activo === ultimo) {
      evento.preventDefault();
      primero.focus();
    }
  }

  @HostListener('keydown', ['$event'])
  protected onAtajoTeclado(evento: KeyboardEvent): void {
    // Sin Alt+N: no existe un "nuevo" en esta pantalla (ver comentario de clase).
    if (evento.altKey && !evento.ctrlKey && !evento.metaKey && !this.filaEditando()) {
      const tecla = evento.key.toLowerCase();
      if (tecla === 'b') {
        evento.preventDefault();
        this.buscar();
        return;
      }
      if (tecla === 'l') {
        evento.preventDefault();
        this.limpiarFiltros();
        return;
      }
    }

    if (evento.ctrlKey && evento.key === 'Enter' && this.filaEditando()) {
      if (this.form.invalid || this.guardando()) return;
      evento.preventDefault();
      this.guardar();
    }
  }

  async guardar(): Promise<void> {
    const fila = this.filaEditando();
    if (!fila || this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const valor = this.form.getRawValue();
    this.guardando.set(true);
    try {
      await this.comisionService.guardar(fila.usuario.id, valor.tipo, valor.valor);
      this.toast.exito('Comisión guardada.');
      this.cerrarEditar();
      if (this.haBuscado()) this.cargar();
    } finally {
      this.guardando.set(false);
    }
  }
}
