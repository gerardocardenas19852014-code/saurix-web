import { ChangeDetectionStrategy, Component, HostListener, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ColumnaTabla, DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ProgresoExportacionComponent } from '../../../shared/components/progreso-exportacion/progreso-exportacion.component';
import { PreferenciasColumnasComponent, ColumnaElegible } from '../../../shared/components/preferencias-columnas/preferencias-columnas.component';
import { ToastService } from '../../../shared/services/toast.service';
import { PreferenciasGridService } from '../../../shared/services/preferencias-grid.service';
import { ExportacionLotes } from '../../../shared/utils/exportacion-lotes';
import { ControlConsulta, huellaConsulta } from '../../../shared/utils/control-consulta';
import { ClientesApiService } from '../servicios/clientes-api.service';
import { mensajeErrorClientes } from '../servicios/clientes-errores';
import { contextoClientes } from '../servicios/clientes-sesion';
import { DatosRutaCatalogo } from '../clientes.routes';
import { CatalogoFila, FINALIDADES_DOMICILIO, FinalidadDomicilio } from '../modelos/clientes.models';

type ColumnaOrden = 'clave' | 'nombre' | 'orden' | 'activo';

const ETIQUETA_FINALIDAD: Record<FinalidadDomicilio, string> = {
  particular: 'Particular',
  fiscal: 'Fiscal (se captura en Datos fiscales)',
  entrega: 'Entrega',
  comercial: 'Comercial',
  cobranza: 'Cobranza',
  sucursal: 'Sucursal',
  servicio: 'Servicio',
  otro: 'Otro',
};

/**
 * Mandato 91.4 (Bloque F) — UNA sola ventana para los cinco catálogos del
 * módulo (tipos de clientes, clasificaciones, origen, tipos de domicilios y
 * tipos de contactos), configurada por los `data` de la ruta. Estándar
 * SAURIX-CAT-001: inicia vacía, consulta solo con Buscar/Enter, filtros en
 * edición separados de los aplicados, paginación/orden/conteo en servidor,
 * respuestas obsoletas descartadas.
 *
 * - Sin borrado físico: Inactivar / Reactivar (los inactivos se conservan
 *   para históricos y no se ofrecen en nuevas asignaciones).
 * - "Cargar valores recomendados": explícita, administrativa e idempotente
 *   (fn_catalogos_cargar_predeterminados: no sobrescribe ni reactiva).
 */
@Component({
  selector: 'app-catalogo-clientes',
  standalone: true,
  imports: [ReactiveFormsModule, DataTableComponent, ConfirmDialogComponent, ProgresoExportacionComponent, PreferenciasColumnasComponent],
  templateUrl: './catalogo-clientes.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogoClientesComponent implements OnInit, OnDestroy {
  private readonly api = inject(ClientesApiService);
  private readonly toast = inject(ToastService);
  protected readonly preferenciasGrid = inject(PreferenciasGridService);
  private readonly fb = inject(FormBuilder);
  protected readonly ruta = inject(ActivatedRoute).snapshot.data as DatosRutaCatalogo;
  protected readonly ctx = contextoClientes();
  protected readonly esDomicilio = this.ruta.catalogo === 'tipo_domicilio';
  protected readonly finalidades = FINALIDADES_DOMICILIO;
  protected readonly etiquetaFinalidad = ETIQUETA_FINALIDAD;

  protected readonly filas = signal<CatalogoFila[]>([]);
  protected readonly total = signal(0);
  protected readonly pagina = signal(1);
  protected readonly cargando = signal(false);
  protected readonly haBuscado = signal(false);
  protected readonly columnaOrden = signal<ColumnaOrden>('orden');
  protected readonly direccion = signal<'asc' | 'desc'>('asc');
  protected readonly exportacion = new ExportacionLotes();
  private readonly control = new ControlConsulta();

  protected readonly textoEnEdicion = signal('');
  protected readonly inactivosEnEdicion = signal(false);
  private aplicado = { texto: '', inactivos: false };

  // Preferencias de columnas
  private readonly idGrid = `clientes.catalogo.${this.ruta.catalogo}`;
  protected readonly columnasElegibles: ColumnaElegible[] = [
    { clave: 'clave', etiqueta: 'Clave', fija: true },
    { clave: 'nombre', etiqueta: 'Nombre', fija: true },
    ...(this.esDomicilio ? [{ clave: 'finalidad', etiqueta: 'Finalidad' }] : []),
    { clave: 'descripcion', etiqueta: 'Descripción' },
    { clave: 'orden', etiqueta: 'Orden' },
    { clave: 'activo', etiqueta: 'Activo', fija: true },
  ];
  private readonly porDefecto = this.columnasElegibles.map((c) => c.clave);
  protected readonly visibles = signal<string[]>(
    this.preferenciasGrid.leerColumnasVisibles(this.idGrid, this.porDefecto, this.porDefecto),
  );

  private readonly todasLasColumnas: ColumnaTabla<CatalogoFila>[] = [
    { campo: 'clave', etiqueta: 'Clave' },
    { campo: 'nombre', etiqueta: 'Nombre' },
    { campo: 'finalidad', etiqueta: 'Finalidad', ordenable: false, formatear: (f) => (f.finalidad ? ETIQUETA_FINALIDAD[f.finalidad] : '—') },
    { campo: 'descripcion', etiqueta: 'Descripción', ordenable: false, formatear: (f) => f.descripcion ?? '—' },
    { campo: 'orden', etiqueta: 'Orden' },
    {
      campo: 'activo',
      etiqueta: 'Activo',
      formatear: (f) => (f.activo ? 'Sí' : 'No'),
      claseValor: (f) => (f.activo ? 'grid-badge-success' : 'grid-badge-muted'),
    },
  ];
  protected readonly columnas = computed(() => {
    const v = new Set(this.visibles());
    return this.todasLasColumnas.filter((c) => v.has(c.campo) || this.columnasElegibles.find((e) => e.clave === c.campo)?.fija);
  });

  // Modal
  protected readonly modalAbierto = signal(false);
  protected readonly enEdicion = signal<CatalogoFila | null>(null);
  protected readonly guardando = signal(false);
  protected readonly avisoCierre = signal(false);
  private valoresOriginales = '';
  protected readonly form = this.fb.nonNullable.group({
    clave: ['', [Validators.required, Validators.pattern(/^[A-Z0-9_]{1,20}$/)]],
    nombre: ['', [Validators.required, Validators.maxLength(100)]],
    descripcion: ['', Validators.maxLength(500)],
    orden: [0, [Validators.min(0), Validators.max(32767)]],
    finalidad: ['particular' as FinalidadDomicilio],
    activo: [true],
  });

  protected readonly porCambiarEstado = signal<CatalogoFila | null>(null);
  protected readonly confirmarCarga = signal(false);
  protected readonly cargandoRecomendados = signal(false);

  protected readonly etiquetaEstado = (f: CatalogoFila) => (f.activo ? '🚫' : '✅');

  ngOnInit(): void {
    document.documentElement.setAttribute('data-wide', 'grid');
  }

  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
    this.control.invalidar();
  }

  // ── Búsqueda ────────────────────────────────────────────────────────────

  protected buscar(): void {
    this.haBuscado.set(true);
    this.aplicado = { texto: this.textoEnEdicion(), inactivos: this.inactivosEnEdicion() };
    this.pagina.set(1);
    void this.cargar();
  }

  protected limpiar(): void {
    this.textoEnEdicion.set('');
    this.inactivosEnEdicion.set(false);
  }

  protected cambiarPagina(p: number): void {
    this.pagina.set(p);
    void this.cargar();
  }

  protected cambiarOrden(e: { campo: keyof CatalogoFila & string; direccion: 'asc' | 'desc' }): void {
    if (!['clave', 'nombre', 'orden', 'activo'].includes(e.campo)) return;
    this.columnaOrden.set(e.campo as ColumnaOrden);
    this.direccion.set(e.direccion);
    this.pagina.set(1);
    void this.cargar();
  }

  private async cargar(forzar = false): Promise<void> {
    const tam = Math.max(1, this.preferenciasGrid.tamanoPagina());
    const desde = (this.pagina() - 1) * tam;
    const orden = { columna: this.columnaOrden(), desc: this.direccion() === 'desc' };
    const n = this.control.iniciar(huellaConsulta(this.aplicado, desde, tam, orden), forzar);
    if (n === null) return;
    this.cargando.set(true);
    try {
      const r = await this.api.listarCatalogo(this.ruta.catalogo, this.aplicado.texto, this.aplicado.inactivos, orden, desde, tam);
      if (!this.control.vigente(n)) return;
      this.filas.set(r.filas);
      this.total.set(r.total);
    } catch (e) {
      if (this.control.vigente(n)) this.toast.error(mensajeErrorClientes(e));
    } finally {
      if (this.control.vigente(n)) this.cargando.set(false);
      this.control.terminar(n);
    }
  }

  protected cambiarColumnas(cols: string[]): void {
    this.visibles.set(cols);
    this.preferenciasGrid.guardarColumnasVisibles(this.idGrid, cols);
  }

  protected restablecerColumnas(): void {
    this.cambiarColumnas(this.porDefecto);
  }

  // ── Exportación (filtros aplicados, lotes, sin descarga masiva) ────────

  protected async exportar(): Promise<void> {
    if (!this.haBuscado() || this.exportacion.activa()) return;
    const aplicado = { ...this.aplicado };
    const orden = { columna: this.columnaOrden(), desc: this.direccion() === 'desc' };
    const archivo = `${this.ruta.catalogo}.csv`;
    const n = await this.exportacion.ejecutar({
      nombreArchivo: archivo,
      tamanoLote: 500,
      columnas: [
        { clave: 'clave', etiqueta: 'Clave' },
        { clave: 'nombre', etiqueta: 'Nombre' },
        ...(this.esDomicilio ? [{ clave: 'finalidad' as const, etiqueta: 'Finalidad' }] : []),
        { clave: 'descripcion', etiqueta: 'Descripción' },
        { clave: 'orden', etiqueta: 'Orden' },
        { clave: 'activo', etiqueta: 'Activo' },
      ],
      obtenerLote: (desde, cantidad) => this.api.listarCatalogo(this.ruta.catalogo, aplicado.texto, aplicado.inactivos, orden, desde, cantidad),
      transformar: (f: CatalogoFila) => ({
        clave: f.clave,
        nombre: f.nombre,
        finalidad: f.finalidad ?? '',
        descripcion: f.descripcion ?? '',
        orden: f.orden,
        activo: f.activo ? 'Sí' : 'No',
      }),
    });
    if (n !== null) this.toast.exito(`Se descargó ${archivo} (${n} registro${n === 1 ? '' : 's'}).`);
  }

  // ── Valores recomendados ──────────────────────────────────────────────

  protected async cargarRecomendados(): Promise<void> {
    this.confirmarCarga.set(false);
    if (this.cargandoRecomendados()) return;
    this.cargandoRecomendados.set(true);
    try {
      const r = await this.api.cargarPredeterminados([this.ruta.catalogo]);
      const d = r[this.ruta.catalogo];
      this.toast.exito(
        d ? `Valores recomendados: ${d.insertados} agregado(s), ${d.existentes} ya existían (no se modificaron).` : 'Valores recomendados revisados.',
      );
      if (this.haBuscado()) void this.cargar(true);
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.cargandoRecomendados.set(false);
    }
  }

  // ── Alta / edición ──────────────────────────────────────────────────────

  protected nuevo(): void {
    if (!this.ctx.esAdmin) return;
    this.enEdicion.set(null);
    this.form.reset({ clave: '', nombre: '', descripcion: '', orden: 0, finalidad: 'particular', activo: true });
    this.form.controls.clave.enable();
    this.abrir();
  }

  protected editar(f: CatalogoFila): void {
    if (!this.ctx.esAdmin) return;
    this.enEdicion.set(f);
    this.form.reset({
      clave: f.clave,
      nombre: f.nombre,
      descripcion: f.descripcion ?? '',
      orden: f.orden,
      finalidad: f.finalidad ?? 'particular',
      activo: f.activo,
    });
    this.abrir();
  }

  private abrir(): void {
    this.valoresOriginales = JSON.stringify(this.form.getRawValue());
    this.modalAbierto.set(true);
  }

  protected cancelar(): void {
    if (JSON.stringify(this.form.getRawValue()) === this.valoresOriginales) this.modalAbierto.set(false);
    else this.avisoCierre.set(true);
  }

  protected async guardar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    if (this.guardando()) return;
    const v = this.form.getRawValue();
    this.guardando.set(true);
    try {
      await this.api.guardarCatalogo(this.ruta.catalogo, {
        id: this.enEdicion()?.id,
        clave: v.clave.trim().toUpperCase(),
        nombre: v.nombre.trim(),
        descripcion: v.descripcion.trim() || null,
        orden: Number(v.orden) || 0,
        activo: v.activo,
        ...(this.esDomicilio ? { finalidad: v.finalidad } : {}),
      });
      this.toast.exito(this.enEdicion() ? 'Registro actualizado.' : 'Registro creado.');
      this.modalAbierto.set(false);
      if (this.haBuscado()) void this.cargar(true);
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.guardando.set(false);
    }
  }

  // ── Inactivar / reactivar (sin borrado físico) ─────────────────────────

  protected async cambiarEstado(): Promise<void> {
    const f = this.porCambiarEstado();
    this.porCambiarEstado.set(null);
    if (!f) return;
    try {
      await this.api.guardarCatalogo(this.ruta.catalogo, { ...f, activo: !f.activo });
      this.toast.exito(f.activo ? 'Registro inactivado (se conserva en los históricos).' : 'Registro reactivado.');
      void this.cargar(true);
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    }
  }

  @HostListener('keydown', ['$event'])
  protected atajos(e: KeyboardEvent): void {
    if (e.altKey && !this.modalAbierto()) {
      const t = e.key.toLowerCase();
      if (t === 'n') { e.preventDefault(); this.nuevo(); }
      if (t === 'b') { e.preventDefault(); this.buscar(); }
      if (t === 'l') { e.preventDefault(); this.limpiar(); }
    }
    if (e.ctrlKey && e.key === 'Enter' && this.modalAbierto()) {
      e.preventDefault();
      void this.guardar();
    }
  }
}
