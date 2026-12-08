import { firstValueFrom as firstValueFromM905 } from 'rxjs';
import { huellaConsulta } from '../../../shared/utils/control-consulta';
import { ExportacionLotes } from '../../../shared/utils/exportacion-lotes';
import { ProgresoExportacionComponent } from '../../../shared/components/progreso-exportacion/progreso-exportacion.component';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { map } from 'rxjs';
import { DataClientService, FiltroBusqueda, FILTRO_BUSQUEDA } from '../../../core/services/data-client.service';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { AuthService } from '../../../core/services/auth.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { ColumnaTabla, DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ToastService } from '../../../shared/services/toast.service';
import { PreferenciasGridService } from '../../../shared/services/preferencias-grid.service';
import { Cliente } from '../clientes/cliente.model';
import { RegimenFiscal } from './regimen-fiscal.model';

const COLUMNAS_BUSQUEDA: (keyof RegimenFiscal & string)[] = ['clave', 'nombre'];

/**
 * Mandato 85 (homologación SAURIX-CAT-001 v1.1): catálogo "Régimen fiscal"
 * llevado al mismo estándar que Categorías de producto / Bodegas / etc.
 *
 * Particularidad frente a esos catálogos: Cliente NO referencia este
 * catálogo por id, sino por `regimenFiscalClave` (texto) -- confirmado en
 * cliente.model.ts / cliente-form-modal.component.ts. Verificado contra
 * producción: no existe ninguna restricción FOREIGN KEY entre
 * cliente.regimen_fiscal_clave y regimen_fiscal.clave (information_schema,
 * cero resultados) -- a diferencia de Bodegas/Proveedores/Unidades de
 * medida/Tipos de lista de precio, aquí NINGÚN respaldo de la base de
 * datos protege esta relación. El chequeo de dependencias de este
 * componente (antes de eliminar, y antes de permitir cambiar la clave de
 * un régimen ya en uso) es la ÚNICA protección existente -- queda una
 * condición de carrera teórica sin cerrar (una fila de Cliente insertada
 * justo después del chequeo), más seria aquí que en los otros catálogos
 * porque no hay ningún backstop de Postgres detrás. Cerrarla del todo
 * requeriría una restricción real de integridad referencial (FK por
 * clave) -- se presenta aparte, bajo autorización explícita (Mandato 85),
 * no se ejecuta aquí.
 *
 * La siembra automática de los 12 regímenes del SAT (antes disparada como
 * efecto colateral de la carga automática al abrir -- ver
 * REGIMENES_FISCALES_SEMILLA en regimen-fiscal.model.ts) se retiró de este
 * componente por instrucción explícita del Mandato 85 ("no ejecutar
 * siembras automáticas al abrir ni escrituras inesperadas al buscar"). La
 * capacidad de inicializar el catálogo se conserva como dato (la
 * constante sigue existiendo en el modelo), pero el mecanismo explícito
 * para dispararla se propone por separado -- no se implementa en este
 * cambio.
 */
@Component({
  selector: 'app-regimenes-fiscales',
  standalone: true,
  imports: [ReactiveFormsModule, DataTableComponent, ConfirmDialogComponent, ProgresoExportacionComponent],
  templateUrl: './regimenes-fiscales.component.html',
  styleUrl: './regimenes-fiscales.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RegimenesFiscalesComponent implements OnInit, OnDestroy {
  private readonly data = inject(DataClientService);
  protected readonly toast = inject(ToastService);
  protected readonly preferenciasGrid = inject(PreferenciasGridService);
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly sb = inject(SupabaseService).cliente;

  protected readonly regimenesPagina = signal<RegimenFiscal[]>([]);
  protected readonly totalFiltrado = signal(0);
  protected readonly paginaActual = signal(1);
  protected readonly cargando = signal(false);
  /** false hasta que el usuario presione "Buscar" por primera vez -- nunca
   *  arranca en true: ya no se consulta nada al abrir la pantalla (ver
   *  ngOnInit() más abajo, Mandato 85). Antes de eso la cuadrícula no debe
   *  mostrar la tabla vacía sino una invitación a buscar. */
  protected readonly haBuscado = signal(false);

  protected readonly busquedaEnEdicion = signal('');
  protected readonly mostrarInactivosEnEdicion = signal(false);
  private busquedaAplicada = '';
  private mostrarInactivosAplicado = false;

  private secuencia = 0;

  protected readonly modalAbierto = signal(false);
  protected readonly regimenEnEdicion = signal<RegimenFiscal | null>(null);
  protected readonly guardando = signal(false);
  protected readonly avisoCierreVisible = signal(false);

  private valoresOriginales = '';
  private elementoDisparador: HTMLElement | null = null;

  protected readonly regimenAEliminar = signal<RegimenFiscal | null>(null);

  private readonly primerCampo = viewChild<ElementRef<HTMLInputElement>>('primerCampo');

  protected readonly columnas: ColumnaTabla<RegimenFiscal>[] = [
    { campo: 'clave', etiqueta: 'Clave' },
    { campo: 'nombre', etiqueta: 'Nombre' },
    {
      campo: 'activo',
      etiqueta: 'Activo',
      formatear: (fila) => (fila.activo !== false ? 'Sí' : 'No'),
      claseValor: (fila) => (fila.activo !== false ? 'grid-badge-success' : 'grid-badge-muted'),
    },
  ];

  protected readonly form = this.fb.nonNullable.group({
    id: [0],
    clave: ['', Validators.required],
    nombre: ['', Validators.required],
    activo: [true],
  });

  constructor() {
    effect(() => {
      if (!this.modalAbierto()) return;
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

  // ── Mandato 90.5 (Bloque L): orden real en el servidor y exportación ────
  protected readonly columnaOrden = signal<(keyof RegimenFiscal & string) | null>(null);
  protected readonly direccionOrden = signal<'asc' | 'desc'>('asc');
  protected readonly exportacion = new ExportacionLotes();
  private huellaEnCurso: string | null = null;

  private ordenActual(): { columna: keyof RegimenFiscal & string; direccion: 'asc' | 'desc' } | undefined {
    const columna = this.columnaOrden();
    return columna ? { columna, direccion: this.direccionOrden() } : undefined;
  }

  protected onOrdenCambio(evento: { campo: keyof RegimenFiscal & string; direccion: 'asc' | 'desc' }): void {
    this.columnaOrden.set(evento.campo);
    this.direccionOrden.set(evento.direccion);
    this.reiniciarYCargar();
  }

  /** Exporta TODO lo que cumple los filtros y el orden APLICADOS (en lotes,
   *  con progreso y cancelación) usando las mismas columnas del grid. */
  protected async exportarCsvArchivo(): Promise<void> {
    if (!this.haBuscado()) return;
    const filtro = this.filtroActual();
    const orden = this.ordenActual();
    const columnas = this.columnas;
    const clave = (c: (typeof columnas)[number]) => c.claveColumna ?? c.campo;
    const exportadas = await this.exportacion.ejecutar({
      nombreArchivo: 'regimenes-fiscales.csv',
      columnas: columnas.map((c) => ({ clave: clave(c), etiqueta: c.etiqueta })),
      obtenerLote: (desde, cantidad) => firstValueFromM905(this.data.listarPagina<RegimenFiscal>('RegimenFiscal', filtro, desde, cantidad, orden)),
      transformar: (fila: RegimenFiscal) =>
        Object.fromEntries(columnas.map((c) => [clave(c), c.formatear ? c.formatear(fila) : (fila[c.campo] ?? '')])) as Record<string, unknown>,
    });
    if (exportadas !== null) this.toast.exito(`Se descargó regimenes-fiscales.csv (${exportadas} registros).`);
  }

  private cargar(): void {
    // Mandato 90.5: una consulta idéntica (filtro + página + tamaño + orden)
    // que ya está en vuelo no se vuelve a enviar (doble clic / Enter repetido).
    const huella = huellaConsulta(this.filtroActual(), this.paginaActual(), this.preferenciasGrid.tamanoPagina(), this.ordenActual());
    if (this.cargando() && huella === this.huellaEnCurso) return;
    this.huellaEnCurso = huella;
    this.cargando.set(true);
    const miSecuencia = ++this.secuencia;
    const tamanio = Math.max(1, this.preferenciasGrid.tamanoPagina());
    const desde = (this.paginaActual() - 1) * tamanio;

    this.data.listarPagina<RegimenFiscal>('RegimenFiscal', this.filtroActual(), desde, tamanio, this.ordenActual()).subscribe({
      next: ({ filas, total }) => {
        if (miSecuencia !== this.secuencia) return;
        this.regimenesPagina.set(filas);
        this.totalFiltrado.set(total);
        this.cargando.set(false);
        this.huellaEnCurso = null;
      },
      error: () => {
        if (miSecuencia !== this.secuencia) return;
        this.cargando.set(false);
        this.huellaEnCurso = null;
      },
    });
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

  // ── Dependencias (Cliente.regimenFiscalClave) ───────────────────────────

  /** Única protección real contra orfandad silenciosa: no hay FK en la base
   *  de datos entre cliente.regimen_fiscal_clave y regimen_fiscal.clave
   *  (confirmado contra producción, ver comentario de clase). Se usa tanto
   *  antes de eliminar como antes de permitir que se cambie la clave de un
   *  régimen ya en uso -- aislamiento multiempresa ya resuelto por
   *  DataClientService/RLS, igual que el resto de las consultas de este
   *  componente. */
  private contarClientesConClave(clave: string) {
    return this.data.listarPagina<Cliente>('Cliente', { regimenFiscalClave: clave }, 0, 1).pipe(map((r) => r.total));
  }

  // ── Alta / edición ──────────────────────────────────────────────────────

  /** Mandato 91.2.2 · BLOQUE I — carga explícita (nunca al abrir) del catálogo recomendado del SAT.
   *  Solo administradores; el servidor vuelve a validar rol, empresa y licencia, y no sobrescribe
   *  ni duplica regímenes existentes. */
  protected readonly puedeCargarRecomendados = computed(
    () => FUNCIONES_SERVIDOR.regimenesRecomendados &&
      (this.auth.usuarioActual()?.role === 'admin' || !!this.auth.usuarioActual()?.esSuperadmin),
  );
  protected readonly cargandoRecomendados = signal(false);

  async cargarRecomendados(): Promise<void> {
    if (this.cargandoRecomendados()) return;
    this.cargandoRecomendados.set(true);
    try {
      const { data, error } = await this.sb.schema('ventas').rpc('fn_regimenes_fiscales_cargar_recomendados');
      if (error) throw new Error(error.message);
      const r = data as { insertados: number; existentes: number };
      this.toast.exito(`Regímenes recomendados: ${r.insertados} agregados, ${r.existentes} ya existían (sin cambios).`);
      if (this.haBuscado()) this.cargar();
    } catch (e) {
      this.toast.error(e instanceof Error ? e.message : 'No se pudieron cargar los regímenes recomendados.');
    } finally {
      this.cargandoRecomendados.set(false);
    }
  }

  nuevo(): void {
    this.elementoDisparador = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.regimenEnEdicion.set(null);
    this.form.reset({ id: 0, clave: '', nombre: '', activo: true });
    this.valoresOriginales = JSON.stringify(this.form.getRawValue());
    this.modalAbierto.set(true);
  }

  editar(regimen: RegimenFiscal): void {
    this.elementoDisparador = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.regimenEnEdicion.set(regimen);
    this.form.reset({
      id: regimen.id,
      clave: regimen.clave,
      nombre: regimen.nombre,
      activo: regimen.activo !== false,
    });
    this.valoresOriginales = JSON.stringify(this.form.getRawValue());
    this.modalAbierto.set(true);
  }

  private hayCambiosSinGuardar(): boolean {
    return JSON.stringify(this.form.getRawValue()) !== this.valoresOriginales;
  }

  private cerrarModal(): void {
    this.modalAbierto.set(false);
    const elemento = this.elementoDisparador;
    this.elementoDisparador = null;
    if (elemento) queueMicrotask(() => elemento.focus());
  }

  protected onClicFondoModal(evento: MouseEvent): void {
    if (evento.isTrusted) return;
    this.cerrarModal();
  }

  protected cancelar(): void {
    if (!this.hayCambiosSinGuardar()) {
      this.cerrarModal();
      return;
    }
    this.avisoCierreVisible.set(true);
  }

  protected confirmarCierreSinGuardar(): void {
    this.avisoCierreVisible.set(false);
    this.cerrarModal();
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
    if (evento.altKey && !evento.ctrlKey && !evento.metaKey && !this.modalAbierto()) {
      const tecla = evento.key.toLowerCase();
      if (tecla === 'n') {
        evento.preventDefault();
        this.nuevo();
        return;
      }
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

    if (evento.ctrlKey && evento.key === 'Enter' && this.modalAbierto()) {
      if (this.form.invalid || this.guardando()) return;
      evento.preventDefault();
      this.guardar();
    }
  }

  guardar(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    if (this.guardando()) return;

    const valor = this.form.getRawValue();
    const payload = {
      ...valor,
      clave: valor.clave.trim(),
      nombre: valor.nombre.trim(),
    };
    const regimenOriginal = this.regimenEnEdicion();
    const esEdicion = regimenOriginal !== null;

    this.guardando.set(true);

    // Mandato 85: no permitir cambiar la clave de un régimen que ya usan
    // clientes -- como Cliente guarda la clave como texto (sin FK real),
    // cambiarla dejaría a esos clientes apuntando a un valor que ya no
    // existe en el catálogo, sin que la base de datos lo impida.
    if (regimenOriginal !== null && regimenOriginal.clave !== payload.clave) {
      const claveAnterior = regimenOriginal.clave;
      this.contarClientesConClave(claveAnterior).subscribe({
        next: (total) => {
          if (total > 0) {
            this.guardando.set(false);
            this.toast.advertencia(`No se puede cambiar la clave: ${total} cliente(s) la están usando actualmente.`);
            return;
          }
          this.ejecutarGuardado(payload, esEdicion);
        },
        error: () => this.guardando.set(false),
      });
      return;
    }

    this.ejecutarGuardado(payload, esEdicion);
  }

  private ejecutarGuardado(
    payload: { id: number; clave: string; nombre: string; activo: boolean },
    esEdicion: boolean,
  ): void {
    const peticion = esEdicion
      ? this.data.modificacion<RegimenFiscal>('RegimenFiscal', payload)
      : this.data.alta<RegimenFiscal>('RegimenFiscal', payload);

    peticion.subscribe({
      next: () => {
        this.guardando.set(false);
        this.toast.exito(esEdicion ? 'Régimen actualizado.' : 'Régimen creado.');
        this.cerrarModal();
        if (this.haBuscado()) this.cargar();
      },
      error: () => this.guardando.set(false),
    });
  }

  // ── Eliminación ───────────────────────────────────────────────────────

  pedirEliminar(regimen: RegimenFiscal): void {
    this.contarClientesConClave(regimen.clave).subscribe((total) => {
      if (total > 0) {
        this.toast.advertencia(`No se puede eliminar: ${total} cliente(s) usan esta clave.`);
        return;
      }
      this.regimenAEliminar.set(regimen);
    });
  }

  confirmarEliminar(): void {
    const regimen = this.regimenAEliminar();
    if (!regimen) return;
    this.data.baja('RegimenFiscal', regimen.id).subscribe({
      next: () => {
        this.toast.exito('Régimen eliminado.');
        this.regimenAEliminar.set(null);
        if (this.regimenesPagina().length === 1 && this.paginaActual() > 1) {
          this.paginaActual.update((p) => p - 1);
        }
        if (this.haBuscado()) this.cargar();
      },
    });
  }
}
