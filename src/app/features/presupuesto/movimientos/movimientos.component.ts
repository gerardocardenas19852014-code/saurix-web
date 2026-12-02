import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ActivatedRoute } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService } from '../../../core/services/auth.service';
import { DataClientService, FILTRO_BUSQUEDA } from '../../../core/services/data-client.service';
import { ControlConsulta, huellaConsulta } from '../../../shared/utils/control-consulta';
import { ExportacionLotes } from '../../../shared/utils/exportacion-lotes';
import { ProgresoExportacionComponent } from '../../../shared/components/progreso-exportacion/progreso-exportacion.component';
import { PreferenciasGridService } from '../../../shared/services/preferencias-grid.service';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { SupabaseService } from '../../../core/services/supabase.service';
import { PresupuestoAgregadosService, TotalMensual } from '../shared/presupuesto-agregados.service';
import { AdjuntosPanelComponent } from '../../../shared/components/adjuntos-panel/adjuntos-panel.component';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ToastService } from '../../../shared/services/toast.service';
import { PagoTarjetaService } from '../shared/pago-tarjeta.service';
import { AnioTrabajoService } from '../shared/anio-trabajo.service';
import { CategoriaPresupuesto } from '../categoria-presupuesto/categoria-presupuesto.model';
import { CuentaPresupuesto } from '../cuenta-presupuesto/cuenta-presupuesto.model';
import { InfoTarjeta, colorCategoria, etiquetaMes, formatMoneda, formatMonedaCompacta, iconoTipoCuenta, infoTarjeta, nivelUso, nombreMes, opcionesCategoriasBuscable, opcionesCuentasBuscable } from '../shared/wallet.util';
import { ValorLista } from '../../../shared/valor-lista/valor-lista.model';
import { MovimientoPresupuesto } from './movimiento.model';
import { PresupuestoAnual } from '../presupuesto-anual/presupuesto-anual.model';
import { SelectBuscableComponent } from '../../../shared/components/select-buscable/select-buscable.component';

interface ColumnaMensual {
  etiqueta: string;
  ingreso: number;
  gasto: number;
}

interface OpcionMes {
  valor: string;
  etiqueta: string;
}

interface GrupoMovimientos {
  clave: string;
  etiqueta: string;
  movimientos: MovimientoPresupuesto[];
}

/** Parsea "YYYY-MM-DD" directamente como texto (sin pasar por `new Date`):
 *  los <input type="date"> siempre guardan fecha en ese formato sin hora, y
 *  `new Date("YYYY-MM-DD")` la interpreta como UTC — en una zona horaria
 *  detrás de UTC (México) eso la recorre un día para atrás y cae en el mes
 *  incorrecto. Comparar el texto evita ese corrimiento. */
function claveMes(fecha: string): string {
  const [anioTexto, mesTexto] = fecha.split('-');
  return `${Number(anioTexto)}-${Number(mesTexto) - 1}`;
}

interface CuentaConInfo {
  cuenta: CuentaPresupuesto;
  saldo: number;
  esTarjeta: boolean;
  info: InfoTarjeta | null;
}

type TabMovimientos = 'movimientos' | 'cuentas' | 'grafica';

/**
 * Movimientos (ingresos/gastos). Una transferencia entre cuentas propias
 * se modela como el prototipo indica: un par de movimientos (gasto en la
 * cuenta origen + ingreso en la cuenta destino) ligados por el mismo
 * TransferenciaId (GUID) — aquí se resuelve como "tipo Transferencia" en
 * el formulario, que dispara las dos peticiones Alta.
 *
 * Presupuesto Personal es COMPARTIDO entre todos los usuarios (como
 * Proyectos/Comercio, no personal por usuario): cuentas y categorías ya eran
 * catálogos compartidos (módulo Catálogos), y ahora movimientos/deudas/
 * metas/límites/recurrentes también se ven y se administran entre todos —
 * creadoPorUsuarioId se sigue guardando (quién lo capturó), pero ya NO se
 * usa para filtrar qué se ve, solo como dato de auditoría, igual que
 * VendedorUsuarioId en Comercio. Como CuentaPresupuesto no tiene
 * "saldoInicial", el saldo de cada cuenta se calcula 100% a partir de TODOS
 * los movimientos de todos los usuarios (ingresos suman, gastos restan).
 */
@Component({
  selector: 'app-movimientos',
  standalone: true,
  imports: [ReactiveFormsModule, ConfirmDialogComponent, AdjuntosPanelComponent, DatePipe, DecimalPipe, SelectBuscableComponent, ProgresoExportacionComponent],
  templateUrl: './movimientos.component.html',
  styleUrl: './movimientos.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MovimientosComponent implements OnInit, OnDestroy {
  private readonly data = inject(DataClientService);
  protected readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly pagoTarjeta = inject(PagoTarjetaService);
  private readonly agregados = inject(PresupuestoAgregadosService);
  private readonly sb = inject(SupabaseService).cliente;
  protected readonly preferenciasGrid = inject(PreferenciasGridService);

  // ── Mandato 90.5 (Bloque F, prioridad crítica) ───────────────────────────
  // Antes: list('MovimientoPresupuesto') COMPLETO al entrar y filtros,
  // orden, gráfica y saldos calculados en memoria sobre todo el historial.
  // Ahora (SAURIX-CAT-001 v1.1):
  // - Pestaña Movimientos: no consulta al entrar; filtros en edición vs
  //   aplicados; "Buscar"/Enter; página + orden por fecha + conteo en el
  //   servidor (filtros de cuenta/categoría/tipo/año/mes/rango/texto
  //   traducidos a condiciones de servidor); exportación por lotes.
  // - Pestañas Cuentas y Gráfica: sus agregados se piden solo al abrirlas
  //   (PresupuestoAgregadosService: RPC cuando se autorice; mientras tanto
  //   columnas mínimas en lotes y la gráfica acotada al año elegido).
  // - La pierna contraria de una transferencia se busca en el servidor por
  //   transferenciaId (antes: en la lista completa en memoria).
  protected readonly haBuscado = signal(false);
  protected readonly totalFiltrado = signal(0);
  protected readonly paginaActual = signal(1);
  private aplicados: Record<string, unknown> = {};
  private ordenAplicado: 'asc' | 'desc' = 'desc';
  private readonly control = new ControlConsulta();
  protected readonly exportacion = new ExportacionLotes();
  protected readonly totalPaginas = computed(() =>
    Math.max(1, Math.ceil(this.totalFiltrado() / Math.max(1, this.preferenciasGrid.tamanoPagina()))),
  );
  /** Saldos por cuenta (pestaña Cuentas) — null = aún no cargados. */
  protected readonly saldos = signal<Map<number, number> | null>(null);
  protected readonly cargandoSaldos = signal(false);
  /** Totales mensuales del año (pestaña Gráfica) — null = aún no cargados. */
  private readonly totalesMensuales = signal<{ anio: number; meses: TotalMensual[] } | null>(null);
  protected readonly cargandoGrafica = signal(false);

  /** Carga perezosa: saldos al abrir Cuentas; gráfica al abrir Gráfica o
   *  cambiar el año de trabajo con esa pestaña visible. */
  private readonly _cargaPorPestana = effect(() => {
    const tab = this.tabActiva();
    const anio = this.filtroAnio() ? Number(this.filtroAnio()) : new Date().getFullYear();
    untracked(() => {
      if (tab === 'cuentas' && this.saldos() === null) this.cargarSaldos();
      if (tab === 'grafica' && this.totalesMensuales()?.anio !== anio) this.cargarGrafica(anio);
    });
  });

  protected readonly presupuestosAnuales = signal<PresupuestoAnual[]>([]);

  protected readonly formatMoneda = formatMoneda;
  protected readonly formatMonedaCompacta = formatMonedaCompacta;
  protected readonly colorCategoria = colorCategoria;
  protected readonly iconoTipoCuenta = iconoTipoCuenta;
  protected readonly nivelUso = nivelUso;

  /** Pestaña activa de la página — Movimientos (filtros + lista) es la
   *  principal y por eso va primero/por defecto; Cuentas y la gráfica de
   *  Ingresos vs. gastos quedan cada una en su propia pestaña en vez de
   *  apiladas una tras otra. */
  protected readonly tabActiva = signal<TabMovimientos>('movimientos');

  seleccionarTab(tab: TabMovimientos): void {
    this.tabActiva.set(tab);
  }

  protected readonly movimientos = signal<MovimientoPresupuesto[]>([]);
  protected readonly cuentas = signal<CuentaPresupuesto[]>([]);
  protected readonly categorias = signal<CategoriaPresupuesto[]>([]);

  /** Opciones del combo buscable "Cuenta" (filtro) — "Todas" primero. */
  protected readonly opcionesCuentaFiltro = computed(() => [
    { valor: 0, etiqueta: 'Todas' },
    ...opcionesCuentasBuscable(this.cuentas()),
  ]);

  /** Categorías organizadas en raíz + hijas directas (máx. 2 niveles, ver
   *  CategoriaPresupuesto), para el combo buscable "Categoría": antes se
   *  listaban todas iguales, una tras otra, y no se distinguía cuál era una
   *  categoría padre (p. ej. HOGAR) y cuáles sus subcategorías (Hipoteca,
   *  Gas, Luz...). Agrupadas, <app-select-buscable> las agrupa visualmente
   *  (título en negritas, hijas con sangría) igual que hacía el <optgroup>
   *  anterior, pero ahora también se pueden filtrar escribiendo. */
  /** Solo categorías del Tipo elegido en el filtro de arriba (o sin Tipo
   *  definido — catálogo previo a ese campo). Antes el combo de "Categoría"
   *  del filtro mostraba TODAS las categorías sin importar el Tipo elegido,
   *  aunque Categoría depende de Tipo (mismo patrón ya usado en el
   *  formulario Nuevo/Editar movimiento, ver categoriasFiltradas). */
  protected readonly categoriasFiltroPorTipo = computed(() => {
    const tipo = this.filtroTipo();
    return tipo === '' ? this.categorias() : this.categorias().filter((c) => !c.tipo || c.tipo === tipo);
  });

  protected readonly opcionesCategoriaFiltro = computed(() => [
    { valor: 0, etiqueta: 'Todas' },
    ...opcionesCategoriasBuscable(this.categoriasFiltroPorTipo()),
  ]);
  protected readonly tiposMovimiento = signal<ValorLista[]>([]);
  protected readonly cargando = signal(false);

  protected readonly modalAbierto = signal(false);
  protected readonly movimientoEnEdicion = signal<MovimientoPresupuesto | null>(null);
  protected readonly movimientoAEliminar = signal<MovimientoPresupuesto | null>(null);

  /** true cuando el movimiento en edición es una de las dos piernas de una
   *  transferencia entre cuentas (tiene transferenciaId). En ese caso el
   *  formulario bloquea Tipo/Cuenta/Categoría (cambiarlos rompería el par) y
   *  guardar()/confirmarEliminar() también actualizan/eliminan la pierna
   *  contraria para que ambas no se desincronicen. */
  protected readonly esTransferenciaEdicion = computed(() => !!this.movimientoEnEdicion()?.transferenciaId);

  protected readonly filtroTexto = signal('');
  protected readonly filtroCuentaId = signal(0);
  protected readonly filtroCategoriaId = signal(0);
  protected readonly filtroTipo = signal<string>('');

  /** Al cambiar el Tipo del filtro, si la Categoría ya elegida deja de
   *  aplicar a ese Tipo, se limpia a "Todas" — evita dejar un filtro
   *  imposible de cumplir (p.ej. Tipo=Ingreso + Categoría de gasto), igual
   *  que onTipoChange() ya hace en el formulario Nuevo/Editar movimiento. */
  protected establecerFiltroTipo(valor: string): void {
    this.filtroTipo.set(valor);
    const categoria = this.categorias().find((c) => Number(c.id) === Number(this.filtroCategoriaId()));
    if (valor !== '' && categoria?.tipo && categoria.tipo !== valor) {
      this.filtroCategoriaId.set(0);
    }
  }
  /** "" = todos los meses; si no, "año-mes" (mes 0-indexado, ver claveMes()). */
  protected readonly filtroMes = signal<string>('');
  protected readonly anioTrabajo = inject(AnioTrabajoService);

  /** "" = todos los años; si no, año como texto (p.ej. "2026"). Alias de
   *  SOLO LECTURA sobre el año de trabajo COMPARTIDO con Proyección y con
   *  Fijos y Proyección (ver AnioTrabajoService) — para cambiarlo usa
   *  establecerFiltroAnio(), no filtroAnio.set() (ya no existe: es un
   *  computed). */
  protected readonly filtroAnio = computed(() =>
    this.anioTrabajo.seleccionado() === 'todos' ? '' : String(this.anioTrabajo.seleccionado()),
  );

  protected establecerFiltroAnio(valor: string): void {
    this.anioTrabajo.seleccionado.set(valor === '' ? 'todos' : Number(valor));
  }
  /** "" = sin límite; si no, fecha ISO "YYYY-MM-DD" (compara bien como texto). */
  protected readonly filtroFechaDesde = signal<string>('');
  protected readonly filtroFechaHasta = signal<string>('');
  /** 'desc' = más reciente primero (por defecto), 'asc' = más antiguo primero. */
  protected readonly ordenFecha = signal<'desc' | 'asc'>('desc');

  /** El Año ya no cuenta como "filtro activo": ahora es el año de trabajo
   *  compartido (siempre hay uno elegido, no una opción para quitar), así
   *  que "Limpiar filtros" y el aviso de filtros activos solo consideran
   *  los demás campos. */
  protected readonly hayFiltros = computed(
    () =>
      !!this.filtroTexto() ||
      this.filtroCuentaId() !== 0 ||
      this.filtroCategoriaId() !== 0 ||
      this.filtroTipo() !== '' ||
      this.filtroMes() !== '' ||
      !!this.filtroFechaDesde() ||
      !!this.filtroFechaHasta(),
  );

  /** Movimientos "reales" — excluye los proyectados (generados por
   *  adelantado con "Generar futuros" en Fijos y Proyección, aún sin
   *  confirmar): saldo, gráfica y demás cálculos de dinero solo deben
   *  contar lo que ya ocurrió, no una proyección a futuro. */
  protected readonly movimientosReales = computed(() => this.movimientos().filter((m) => !m.proyectado));

  /** Los 12 meses del año de trabajo (de más reciente a más antiguo) para el
   *  combo "Mes" — antes salían de los movimientos descargados completos. */
  protected readonly mesesDisponibles = computed<OpcionMes[]>(() => {
    const anio = this.filtroAnio() ? Number(this.filtroAnio()) : new Date().getFullYear();
    return Array.from({ length: 12 }, (_, i) => 11 - i).map((mes) => ({
      valor: `${anio}-${mes}`,
      etiqueta: etiquetaMes(anio, mes),
    }));
  });

  /** Años dados de alta en Catálogos → "Presupuesto por año" (de más
   *  reciente a más antiguo), para el combo "Año" — antes salían de qué
   *  años ya tenían movimientos; ahora, para que el filtro respete el año
   *  de presupuesto igual que Proyección, sale de ese catálogo. Si un año
   *  con movimientos todavía no está registrado ahí, no aparece como
   *  opción individual (sigue viéndose con "Todos"): regístralo en
   *  Catálogos → Presupuesto por año para poder filtrar solo por ese año. */
  protected readonly aniosDisponibles = computed<string[]>(() => {
    const anios = new Set(this.presupuestosAnuales().map((p) => String(p.anio)));
    return [...anios].sort((a, b) => Number(b) - Number(a));
  });

  /** Ya no hay opción "Todos" en el selector de Año — apenas se conocen
   *  los años registrados, se propone uno real si aún no hay ninguno
   *  elegido (compartido con Proyección y Fijos; ver
   *  AnioTrabajoService.asegurarSeleccion). */
  private readonly _asegurarAnioTrabajo = effect(() =>
    this.anioTrabajo.asegurarSeleccion(this.aniosDisponibles().map(Number)),
  );

  /** La página actual ya viene filtrada y ordenada por el servidor (ver
   *  cargar()); se conserva el nombre para la plantilla. */
  protected readonly movimientosFiltrados = computed(() => this.movimientos());

  /** La misma lista de movimientosFiltrados, pero agrupada por mes — para que
   *  la lista se pueda escanear fácilmente aunque crezca mucho. Como
   *  movimientosFiltrados ya viene ordenado de más reciente a más antiguo, los
   *  grupos salen en ese mismo orden sin necesidad de reordenarlos aparte. */
  protected readonly movimientosAgrupados = computed<GrupoMovimientos[]>(() => {
    const grupos = new Map<string, MovimientoPresupuesto[]>();
    for (const m of this.movimientosFiltrados()) {
      const clave = claveMes(m.fecha);
      const lista = grupos.get(clave);
      if (lista) lista.push(m);
      else grupos.set(clave, [m]);
    }
    return [...grupos.entries()].map(([clave, movimientos]) => {
      const [anio, mes] = clave.split('-').map(Number);
      return { clave, etiqueta: etiquetaMes(anio, mes), movimientos };
    });
  });

  // Cada grupo (mes) se puede expandir/contraer haciendo clic en su título,
  // igual que los renglones de grupo en Proyección — y arrancan contraídos
  // por default (el set solo guarda las claves que el usuario SÍ expandió)
  // para que la lista no abrume al entrar con muchos meses ya cargados.
  private readonly gruposExpandidos = signal<Set<string>>(new Set());

  protected estaExpandido(clave: string): boolean {
    return this.gruposExpandidos().has(clave);
  }

  protected toggleGrupo(clave: string): void {
    const actualizado = new Set(this.gruposExpandidos());
    if (actualizado.has(clave)) actualizado.delete(clave);
    else actualizado.add(clave);
    this.gruposExpandidos.set(actualizado);
  }

  /** Mes "desde"/"hasta" (1-12) del rango que se grafica — independientes
   *  del filtro de Mes de la lista (ese es un solo mes; aquí es un rango).
   *  El Año en cambio SÍ es el mismo "año de trabajo" compartido (filtroAnio
   *  / AnioTrabajoService) que ya usan Movimientos, Fijos y Proyección y
   *  Proyección, para no tener un cuarto selector de Año desincronizado. */
  /** Como valor de <option> (string "1".."12"), no número — así el
   *  [selected] por opción (ver template) hace la comparación directa,
   *  igual que ya hace el selector de Año (evita el problema conocido de
   *  Angular donde un [value] en el <select> no "encuentra" la opción si
   *  las opciones se generan con @for). */
  protected readonly graficaMesDesde = signal<string>('1');
  protected readonly graficaMesHasta = signal<string>('12');

  /** Opciones fijas (Enero..Diciembre) para los selectores "Desde"/"Hasta" de la gráfica. */
  protected readonly mesesGrafica: OpcionMes[] = Array.from({ length: 12 }, (_, i) => ({
    valor: String(i + 1),
    etiqueta: nombreMes(i),
  }));

  /** Texto del encabezado de la gráfica: el año solo si es Ene-Dic completo,
   *  o "Mes – Mes Año" cuando el usuario acotó el rango. */
  protected readonly etiquetaRangoGrafica = computed(() => {
    const anio = this.filtroAnio() || String(new Date().getFullYear());
    const desde = Math.min(Number(this.graficaMesDesde()), Number(this.graficaMesHasta()));
    const hasta = Math.max(Number(this.graficaMesDesde()), Number(this.graficaMesHasta()));
    if (desde === 1 && hasta === 12) return anio;
    if (desde === hasta) return `${nombreMes(desde - 1)} ${anio}`;
    return `${nombreMes(desde - 1)} – ${nombreMes(hasta - 1)} ${anio}`;
  });

  /** Ingresos vs. gastos del año y rango de meses elegidos (ver
   *  graficaMesDesde/graficaMesHasta y filtroAnio) para la gráfica de barras. */
  protected readonly resumenMensual = computed<ColumnaMensual[]>(() => {
    const anio = this.filtroAnio() ? Number(this.filtroAnio()) : new Date().getFullYear();
    const desde = Math.min(Number(this.graficaMesDesde()), Number(this.graficaMesHasta()));
    const hasta = Math.max(Number(this.graficaMesDesde()), Number(this.graficaMesHasta()));
    const columnas: ColumnaMensual[] = [];
    for (let mes1 = desde; mes1 <= hasta; mes1++) {
      const mes = mes1 - 1; // 0-indexado, igual que claveMes()
      const etiqueta = new Date(anio, mes, 1).toLocaleDateString('es-MX', { month: 'short' });
      const datos = this.totalesMensuales();
      const delMes = datos && datos.anio === anio ? datos.meses[mes] : null;
      columnas.push({ etiqueta, ingreso: delMes?.ingreso ?? 0, gasto: delMes?.gasto ?? 0 });
    }
    return columnas;
  });

  protected readonly maxMensual = computed(() =>
    Math.max(1, ...this.resumenMensual().flatMap((c) => [c.ingreso, c.gasto])),
  );

  /** Mismo criterio que el Dashboard (presupuesto-landing): tarjetas con su
   *  info de deuda/límite/atajo de pago, el resto solo con su saldo. */
  protected readonly cuentasConInfo = computed<CuentaConInfo[]>(() =>
    this.cuentas().map((cuenta) => {
      const saldo = this.saldoCuenta(Number(cuenta.id));
      const esTarjeta = cuenta.tipo === 'Tarjeta';
      return { cuenta, saldo, esTarjeta, info: esTarjeta ? infoTarjeta(cuenta, saldo) : null };
    }),
  );

  protected readonly form = this.fb.nonNullable.group({
    id: [0],
    fecha: [new Date().toISOString().slice(0, 10), Validators.required],
    tipo: ['Gasto' as string, Validators.required],
    cuentaPresupuestoId: [0, Validators.required],
    cuentaDestinoId: [0],
    categoriaPresupuestoId: [0],
    monto: [0, [Validators.required, Validators.min(0.01)]],
    descripcion: ['', Validators.required],
    /** Editable a mano (además del atajo "✅ Confirmar" y de "Generar
     *  futuros"/"↻ Registrar ciclo" en Fijos y Proyección): permite marcar o
     *  desmarcar cualquier movimiento como proyección a futuro. */
    proyectado: [false],
  });

  get esTransferencia(): boolean {
    return this.form.controls.tipo.value === 'Transferencia';
  }

  /** Tipo actual del formulario como signal (para filtrar Categoría reactivamente sin duplicar estado). */
  private readonly tipoFormulario = toSignal(this.form.controls.tipo.valueChanges, {
    initialValue: this.form.controls.tipo.value,
  });

  /** Solo categorías del mismo Tipo (o sin Tipo definido — catálogo previo a este campo). */
  protected readonly categoriasFiltradas = computed(() => {
    const tipo = this.tipoFormulario();
    return this.categorias().filter((c) => !c.tipo || c.tipo === tipo);
  });

  /** Igual que opcionesCategoriaFiltro pero ya filtrado por Tipo, para el
   *  combo del formulario Nuevo/Editar movimiento — antes ese combo listaba
   *  todas las categorías del Tipo actual en fila, una tras otra, sin
   *  distinguir padres de subcategorías (mismo problema que ya se había
   *  arreglado en el filtro de arriba). */
  protected readonly opcionesCategoriaFormulario = computed(() => [
    { valor: 0, etiqueta: 'Sin categoría' },
    ...opcionesCategoriasBuscable(this.categoriasFiltradas()),
  ]);

  /** Opciones del combo buscable "Cuenta"/"Cuenta origen"/"Cuenta destino"
   *  del formulario Nuevo/Editar movimiento (sin "Todas": aquí siempre hay
   *  que elegir una cuenta real). */
  protected readonly opcionesCuentaFormulario = computed(() => [
    { valor: 0, etiqueta: 'Selecciona...' },
    ...opcionesCuentasBuscable(this.cuentas()),
  ]);

  /** Si al cambiar Tipo la categoría ya elegida deja de aplicar, se limpia (evita guardar una combinación inconsistente). */
  onTipoChange(): void {
    const tipo = this.form.controls.tipo.value;
    const categoriaId = this.form.controls.categoriaPresupuestoId.value;
    const categoria = this.categorias().find((c) => Number(c.id) === Number(categoriaId));
    if (categoria?.tipo && categoria.tipo !== tipo) {
      this.form.controls.categoriaPresupuestoId.setValue(0);
    }
  }

  private get usuarioActualId(): number {
    return this.auth.usuarioActual()?.id ?? 0;
  }

  ngOnInit(): void {
    // Lista con varios filtros a la vez — usa el ancho "wide" del layout
    // para no apretarlos (ver html[data-wide='grid'] en styles.scss, mismo
    // patrón que Proyección).
    document.documentElement.setAttribute('data-wide', 'grid');
    this.data.list<CuentaPresupuesto>('CuentaPresupuesto').subscribe((cuentas) => this.cuentas.set(cuentas));
    this.data.list<CategoriaPresupuesto>('CategoriaPresupuesto').subscribe((categorias) => this.categorias.set(categorias));
    this.data.list<ValorLista>('ValorLista', { grupo: 'MovimientoPresupuestoTipo' }).subscribe((valores) =>
      this.tiposMovimiento.set(
        valores.filter((v) => v.grupo === 'MovimientoPresupuestoTipo').sort((a, b) => a.orden - b.orden),
      ),
    );
    this.data.list<PresupuestoAnual>('PresupuestoAnual').subscribe((p) => this.presupuestosAnuales.set(p));
    // Mandato 90.5: ya no se descargan los movimientos al entrar.
    this.abrirSolicitudPagoTarjetaSiExiste();

    // Deep link (p.ej. desde el Asistente Saurix): ?movimiento=123 abre
    // directo ese movimiento en edición, mismo patrón que ?ticket= en el
    // tablero de Proyectos.
    this.route.queryParamMap.subscribe((params) => {
      const movimientoIdParam = Number(params.get('movimiento')) || 0;
      if (!movimientoIdParam) return;
      this.data.getById<MovimientoPresupuesto>('MovimientoPresupuesto', movimientoIdParam).subscribe({
        next: (movimiento) => this.editar(movimiento),
        error: () => {},
      });
    });
  }

  ngOnDestroy(): void {
    this.control.invalidar();
    this.exportacion.cancelar();
    document.documentElement.removeAttribute('data-wide');
  }

  /** Atajo "Pagar tarjeta" desde la propia pestaña Cuentas de esta página
   *  (mismo atajo que ya existe en el Dashboard): dejamos la solicitud y la
   *  consumimos en el acto, sin necesidad de navegar a ningún lado. */
  pagarTarjeta(cuentaInfo: CuentaConInfo): void {
    if (!cuentaInfo.info || cuentaInfo.info.deuda <= 0) return;
    this.pagoTarjeta.solicitar(cuentaInfo.cuenta, cuentaInfo.info.deuda);
    this.abrirSolicitudPagoTarjetaSiExiste();
  }

  /** Si venimos del botón "Pagar tarjeta" del Dashboard, abre ya el modal de
   *  transferencia con la tarjeta destino y el monto de la deuda prellenados
   *  (el usuario solo elige de qué cuenta sale el pago). */
  private abrirSolicitudPagoTarjetaSiExiste(): void {
    const solicitud = this.pagoTarjeta.consumir();
    if (!solicitud) return;
    this.movimientoEnEdicion.set(null);
    this.form.reset({
      id: 0,
      fecha: new Date().toISOString().slice(0, 10),
      tipo: 'Transferencia',
      cuentaPresupuestoId: 0,
      cuentaDestinoId: solicitud.cuentaId,
      categoriaPresupuestoId: 0,
      monto: solicitud.monto,
      descripcion: solicitud.descripcion,
    });
    this.modalAbierto.set(true);
  }

  /** Filtros EN EDICIÓN → condiciones de servidor. El año de trabajo
   *  (compartido con Proyección) se toma en el momento de buscar. */
  private construirFiltro(): Record<string, unknown> {
    const filtro: Record<string, unknown> = {};
    if (this.filtroCuentaId()) filtro['cuentaPresupuestoId'] = this.filtroCuentaId();
    if (this.filtroCategoriaId()) filtro['categoriaPresupuestoId'] = this.filtroCategoriaId();
    if (this.filtroTipo()) filtro['tipo'] = this.filtroTipo();
    // Rango de fechas = intersección de año, mes y "desde/hasta".
    let gte = '';
    let lte = '';
    const anio = this.filtroAnio();
    if (anio) {
      gte = `${anio}-01-01`;
      lte = `${anio}-12-31`;
    }
    const mes = this.filtroMes();
    if (mes) {
      const [a, m0] = mes.split('-').map(Number);
      const mm = String(m0 + 1).padStart(2, '0');
      const ultimo = new Date(a, m0 + 1, 0).getDate();
      gte = gte > `${a}-${mm}-01` ? gte : `${a}-${mm}-01`;
      const finMes = `${a}-${mm}-${String(ultimo).padStart(2, '0')}`;
      lte = lte && lte < finMes ? lte : finMes;
    }
    if (this.filtroFechaDesde() && this.filtroFechaDesde() > gte) gte = this.filtroFechaDesde();
    if (this.filtroFechaHasta() && (!lte || this.filtroFechaHasta() < lte)) lte = this.filtroFechaHasta();
    if (gte || lte) filtro['fecha'] = { ...(gte ? { gte } : {}), ...(lte ? { lte } : {}) };
    // Texto: descripción (ilike en servidor); si es un número, monto exacto.
    const texto = this.filtroTexto().trim();
    if (texto) {
      const numero = Number(texto.replace(',', '.'));
      if (texto !== '' && Number.isFinite(numero)) filtro['monto'] = numero;
      else filtro[FILTRO_BUSQUEDA] = { columnas: ['descripcion'], texto };
    }
    return filtro;
  }

  /** Único disparador de una consulta nueva ("🔍 Buscar"/Enter). */
  protected buscar(): void {
    this.haBuscado.set(true);
    this.aplicados = this.construirFiltro();
    this.ordenAplicado = this.ordenFecha();
    this.paginaActual.set(1);
    this.cargar();
  }

  protected irAPagina(pagina: number): void {
    if (pagina < 1 || pagina > this.totalPaginas() || this.cargando()) return;
    this.paginaActual.set(pagina);
    this.cargar();
  }

  /** Página actual del filtro APLICADO (orden por fecha + id). */
  cargar(forzar = false): void {
    if (!this.haBuscado()) return;
    const tamanio = Math.max(1, this.preferenciasGrid.tamanoPagina());
    const desde = (this.paginaActual() - 1) * tamanio;
    const orden = { columna: 'fecha', direccion: this.ordenAplicado };
    const n = this.control.iniciar(huellaConsulta(this.aplicados, desde, tamanio, orden), forzar);
    if (n === null) return;
    this.cargando.set(true);
    this.data.listarPagina<MovimientoPresupuesto>('MovimientoPresupuesto', this.aplicados, desde, tamanio, orden).subscribe({
      next: ({ filas, total }) => {
        if (!this.control.vigente(n)) return;
        this.control.terminar(n);
        if (filas.length === 0 && this.paginaActual() > 1 && total > 0) {
          this.paginaActual.set(Math.max(1, Math.ceil(total / tamanio)));
          this.cargar(true);
          return;
        }
        this.movimientos.set(filas);
        this.totalFiltrado.set(total);
        this.cargando.set(false);
      },
      error: () => {
        if (!this.control.vigente(n)) return;
        this.control.terminar(n);
        this.cargando.set(false);
      },
    });
  }

  /** Después de un alta/edición/baja: refresca la página aplicada (si hay
   *  búsqueda) e invalida los agregados para que se recalculen al verlos. */
  private refrescar(): void {
    if (this.haBuscado()) this.cargar(true);
    this.saldos.set(null);
    this.totalesMensuales.set(null);
    const tab = this.tabActiva();
    if (tab === 'cuentas') this.cargarSaldos();
    if (tab === 'grafica') this.cargarGrafica(this.filtroAnio() ? Number(this.filtroAnio()) : new Date().getFullYear());
  }

  private cargarSaldos(): void {
    if (this.cargandoSaldos()) return;
    this.cargandoSaldos.set(true);
    this.agregados
      .saldosPorCuenta()
      .then((saldos) => this.saldos.set(saldos))
      .catch(() => undefined)
      .finally(() => this.cargandoSaldos.set(false));
  }

  private cargarGrafica(anio: number): void {
    if (this.cargandoGrafica()) return;
    this.cargandoGrafica.set(true);
    this.agregados
      .resumenMensual(anio)
      .then((meses) => this.totalesMensuales.set({ anio, meses }))
      .catch(() => undefined)
      .finally(() => this.cargandoGrafica.set(false));
  }

  /** Solo restablece los filtros EN EDICIÓN (el año de trabajo compartido
   *  no se toca) — no consulta. */
  limpiarFiltros(): void {
    this.filtroTexto.set('');
    this.filtroCuentaId.set(0);
    this.filtroCategoriaId.set(0);
    this.filtroTipo.set('');
    this.filtroMes.set('');
    this.filtroFechaDesde.set('');
    this.filtroFechaHasta.set('');
    this.ordenFecha.set('desc');
  }

  nombreCuenta(id: number): string {
    return this.cuentas().find((c) => Number(c.id) === Number(id))?.nombre ?? '—';
  }

  nombreCategoria(id: number | null): string {
    if (!id) return 'Sin categoría';
    return this.categorias().find((c) => Number(c.id) === Number(id))?.nombre ?? '—';
  }

  /** Exporta TODO lo que cumple el filtro APLICADO (no solo la página), en
   *  lotes, con el mismo orden por fecha. */
  async exportarCsvArchivo(): Promise<void> {
    if (!this.haBuscado()) return;
    const filtro = this.aplicados;
    const orden = { columna: 'fecha', direccion: this.ordenAplicado };
    const exportadas = await this.exportacion.ejecutar({
      nombreArchivo: 'movimientos.csv',
      columnas: [
        { clave: 'fecha', etiqueta: 'Fecha' },
        { clave: 'tipo', etiqueta: 'Tipo' },
        { clave: 'cuenta', etiqueta: 'Cuenta' },
        { clave: 'categoria', etiqueta: 'Categoría' },
        { clave: 'monto', etiqueta: 'Monto' },
        { clave: 'descripcion', etiqueta: 'Descripción' },
      ],
      obtenerLote: (desde, cantidad) =>
        firstValueFrom(
          this.data.listarPagina<MovimientoPresupuesto>('MovimientoPresupuesto', filtro, desde, cantidad, orden, {
            columnas: ['id', 'fecha', 'tipo', 'cuentaPresupuestoId', 'categoriaPresupuestoId', 'monto', 'descripcion', 'transferenciaId'],
          }),
        ),
      transformar: (m: MovimientoPresupuesto) => ({
        fecha: m.fecha,
        tipo: m.transferenciaId ? 'Transferencia' : m.tipo,
        cuenta: this.nombreCuenta(m.cuentaPresupuestoId),
        categoria: m.transferenciaId ? '—' : this.nombreCategoria(m.categoriaPresupuestoId),
        monto: m.monto,
        descripcion: m.descripcion,
      }),
    });
    if (exportadas !== null) this.toast.exito(`Se descargó movimientos.csv (${exportadas} registros).`);
  }

  /** Saldo actual de una cuenta = suma de sus ingresos menos sus gastos (no hay saldo inicial en el catálogo).
   *  Solo cuenta movimientos reales — uno proyectado a futuro aún no pasó. */
  saldoCuenta(cuentaId: number): number {
    return this.saldos()?.get(Number(cuentaId)) ?? 0;
  }

  /** Fecha inicial de "Nuevo movimiento": hoy, salvo que haya un año de
   *  trabajo elegido (compartido con Proyección y Fijos y Proyección) —
   *  entonces arranca en ese año, mismo mes/día de hoy, para que la
   *  captura quede alineada al año en el que se está trabajando. */
  private fechaPorDefecto(): string {
    const hoy = new Date();
    const anio = this.anioTrabajo.seleccionado();
    if (anio === 'todos') return hoy.toISOString().slice(0, 10);
    return new Date(anio, hoy.getMonth(), hoy.getDate()).toISOString().slice(0, 10);
  }

  /** Busca la otra pierna de una transferencia (mismo transferenciaId,
   *  distinto id) en la lista ya cargada en memoria — evita otra llamada al
   *  backend solo para encontrarla. */
  private async piernaContraria(movimiento: MovimientoPresupuesto): Promise<MovimientoPresupuesto | undefined> {
    if (!movimiento.transferenciaId) return undefined;
    const { filas } = await firstValueFrom(
      this.data.listarPagina<MovimientoPresupuesto>('MovimientoPresupuesto', { transferenciaId: movimiento.transferenciaId }, 0, 2, undefined, {
        conteo: 'ninguno',
      }),
    );
    return filas.find((m) => m.transferenciaId === movimiento.transferenciaId && m.id !== movimiento.id);
  }

  nuevo(): void {
    this.movimientoEnEdicion.set(null);
    // Por si el modal anterior fue la edición de una pierna de transferencia
    // y quedaron deshabilitados (ver editar()).
    this.form.controls.tipo.enable();
    this.form.controls.cuentaPresupuestoId.enable();
    this.form.controls.categoriaPresupuestoId.enable();
    this.form.reset({
      id: 0,
      fecha: this.fechaPorDefecto(),
      tipo: 'Gasto',
      cuentaPresupuestoId: 0,
      cuentaDestinoId: 0,
      categoriaPresupuestoId: 0,
      monto: 0,
      descripcion: '',
      proyectado: false,
    });
    this.modalAbierto.set(true);
  }

  editar(movimiento: MovimientoPresupuesto): void {
    this.movimientoEnEdicion.set(movimiento);
    this.form.reset({
      id: movimiento.id,
      fecha: movimiento.fecha?.slice(0, 10),
      tipo: movimiento.tipo,
      cuentaPresupuestoId: Number(movimiento.cuentaPresupuestoId),
      cuentaDestinoId: 0,
      categoriaPresupuestoId: movimiento.categoriaPresupuestoId ? Number(movimiento.categoriaPresupuestoId) : 0,
      monto: movimiento.monto,
      descripcion: movimiento.descripcion,
      proyectado: movimiento.proyectado ?? false,
    });
    // Una pierna de transferencia no puede cambiar de Tipo/Cuenta/Categoría
    // sin romper el par (la otra pierna quedaría apuntando a información
    // inconsistente) — se bloquean esos campos; fecha/monto/descripción sí
    // se pueden editar y guardar() los replica en la pierna contraria.
    const esTransferencia = !!movimiento.transferenciaId;
    this.form.controls.tipo[esTransferencia ? 'disable' : 'enable']();
    this.form.controls.cuentaPresupuestoId[esTransferencia ? 'disable' : 'enable']();
    this.form.controls.categoriaPresupuestoId[esTransferencia ? 'disable' : 'enable']();
    this.modalAbierto.set(true);
  }

  /** Mandato 90.5: evita un segundo envío (doble clic/Enter) mientras el
   *  primero sigue en vuelo — antes podía duplicar el movimiento. */
  private guardandoMovimiento = false;

  guardar(): void {
    if (this.guardandoMovimiento) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const valor = this.form.getRawValue();
    const esEdicion = this.movimientoEnEdicion() !== null;
    const creadoPorUsuarioId = this.usuarioActualId;

    if (!esEdicion && valor.tipo === 'Transferencia') {
      if (!valor.cuentaDestinoId) {
        this.toast.advertencia('Selecciona la cuenta destino.');
        return;
      }
      const transferenciaId = crypto.randomUUID();
      const base = {
        fecha: valor.fecha,
        monto: valor.monto,
        descripcion: valor.descripcion,
        categoriaPresupuestoId: null,
        transferenciaId,
        origenRecurrenteId: null,
        creadoPorUsuarioId,
      };
      const salida = { ...base, tipo: 'Gasto' as const, cuentaPresupuestoId: Number(valor.cuentaPresupuestoId) };
      this.guardandoMovimiento = true;
      // Mandato 90.6 (SQL B6): ambas piernas en UNA transacción del servidor
      // (mismos datos que el alta de dos pasos de abajo; proyectado = false).
      if (FUNCIONES_SERVIDOR.presupuestoTransferencias) {
        void this.guardarTransferenciaServidor(null, {
          fecha: valor.fecha,
          origen: Number(valor.cuentaPresupuestoId),
          destino: Number(valor.cuentaDestinoId),
          monto: valor.monto,
          descripcion: valor.descripcion,
          proyectado: false,
        }).then((ok) => {
          this.guardandoMovimiento = false;
          if (ok) {
            this.toast.exito('Transferencia registrada.');
            this.modalAbierto.set(false);
            this.refrescar();
          }
        });
        return;
      }
      const entrada = { ...base, tipo: 'Ingreso' as const, cuentaPresupuestoId: Number(valor.cuentaDestinoId) };

      this.data.alta<MovimientoPresupuesto>('MovimientoPresupuesto', salida).subscribe({
        next: (movimientoSalida) => {
          this.data.alta<MovimientoPresupuesto>('MovimientoPresupuesto', entrada).subscribe({
            next: () => {
              this.guardandoMovimiento = false;
              this.toast.exito('Transferencia registrada.');
              this.modalAbierto.set(false);
              this.refrescar();
            },
            // La salida ya se guardó pero la entrada falló: se revierte la
            // salida para no dejar una transferencia con una sola pierna
            // huérfana (que aparecería como un gasto suelto sin su ingreso par).
            error: () => {
              this.guardandoMovimiento = false;
              this.data.baja('MovimientoPresupuesto', movimientoSalida.id).subscribe();
              this.toast.error('No se pudo completar la transferencia; se revirtió el movimiento parcial. Intenta de nuevo.');
            },
          });
        },
        error: () => {
          this.guardandoMovimiento = false;
          this.toast.error('No se pudo registrar la transferencia. Intenta de nuevo.');
        },
      });
      return;
    }

    const { cuentaDestinoId: _cuentaDestinoId, tipo, ...resto } = valor;
    const payload = {
      ...resto,
      tipo: tipo as 'Ingreso' | 'Gasto',
      cuentaPresupuestoId: Number(resto.cuentaPresupuestoId),
      categoriaPresupuestoId: resto.categoriaPresupuestoId ? Number(resto.categoriaPresupuestoId) : null,
      creadoPorUsuarioId,
      origenRecurrenteId: this.movimientoEnEdicion()?.origenRecurrenteId ?? null,
      // put() reemplaza el registro completo: transferenciaId no lo controla
      // el formulario, así que hay que conservarlo explícitamente al editar
      // para no perderlo (nunca se crea uno aquí; solo el flujo de
      // transferencia de arriba genera un transferenciaId). "proyectado" sí
      // viene de resto — el checkbox del formulario decide su valor.
      transferenciaId: this.movimientoEnEdicion()?.transferenciaId ?? null,
    };
    if (esEdicion && payload.transferenciaId && FUNCIONES_SERVIDOR.presupuestoTransferencias) {
      this.guardandoMovimiento = true;
      void this.guardarTransferenciaServidor(payload.transferenciaId, {
        fecha: payload.fecha,
        origen: null,
        destino: null,
        monto: payload.monto,
        descripcion: payload.descripcion,
        proyectado: !!payload.proyectado,
      }).then((ok) => {
        this.guardandoMovimiento = false;
        if (ok) {
          this.toast.exito('Transferencia actualizada (ambos movimientos).');
          this.refrescar();
        }
      });
      return;
    }
    const peticion = esEdicion
      ? this.data.modificacion<MovimientoPresupuesto>('MovimientoPresupuesto', payload)
      : this.data.alta<MovimientoPresupuesto>('MovimientoPresupuesto', payload);

    this.guardandoMovimiento = true;
    peticion.subscribe({
      error: () => (this.guardandoMovimiento = false),
      next: async (resultado) => {
        this.guardandoMovimiento = false;
        // Si esta pierna pertenece a una transferencia, la fecha/monto/
        // descripción/proyectado se replican en la pierna contraria para que
        // ambas no queden desincronizadas (Tipo/Cuenta/Categoría están
        // bloqueados en el formulario para esta pierna — ver editar()).
        const pareja = esEdicion ? await this.piernaContraria(resultado).catch(() => undefined) : undefined;
        if (pareja) {
          this.data
            .modificacion<MovimientoPresupuesto>('MovimientoPresupuesto', {
              ...pareja,
              fecha: payload.fecha,
              monto: payload.monto,
              descripcion: payload.descripcion,
              proyectado: payload.proyectado,
            })
            .subscribe({
              error: () =>
                this.toast.advertencia('Se actualizó este movimiento, pero no se pudo sincronizar su transferencia pareja.'),
            });
        }
        this.toast.exito(
          esEdicion ? (pareja ? 'Transferencia actualizada (ambos movimientos).' : 'Movimiento actualizado.') : 'Movimiento creado.',
        );
        this.movimientoEnEdicion.set(resultado);
        this.refrescar();
        if (!esEdicion) this.modalAbierto.set(false);
      },
    });
  }

  /** Mandato 90.6 (SQL B6): alta o edición de una transferencia con sus dos
   *  piernas en una sola transacción (presupuesto.fn_transferencia_guardar). */
  private async guardarTransferenciaServidor(
    transferenciaId: string | null,
    d: { fecha: string; origen: number | null; destino: number | null; monto: number; descripcion: string | null; proyectado: boolean },
  ): Promise<boolean> {
    const { error } = await this.sb.schema('presupuesto').rpc('fn_transferencia_guardar', {
      p_transferencia_id: transferenciaId,
      p_fecha: d.fecha,
      p_cuenta_origen_id: d.origen,
      p_cuenta_destino_id: d.destino,
      p_monto: d.monto,
      p_descripcion: d.descripcion,
      p_proyectado: d.proyectado,
    });
    if (error) {
      this.toast.error(error.message || 'No se pudo guardar la transferencia. Intenta de nuevo.');
      return false;
    }
    return true;
  }

  /** Confirma un movimiento proyectado (generado por adelantado con "Generar
   *  futuros" en Fijos y Proyección) directamente desde su modal de edición,
   *  sin tener que ir a Fijos y Proyección ni esperar al botón "Guardar". */
  confirmarProyectado(): void {
    const movimiento = this.movimientoEnEdicion();
    if (!movimiento) return;
    this.data.modificacion<MovimientoPresupuesto>('MovimientoPresupuesto', { ...movimiento, proyectado: false }).subscribe({
      next: (resultado) => {
        this.toast.exito('Movimiento confirmado.');
        this.movimientoEnEdicion.set(resultado);
        this.refrescar();
      },
    });
  }

  /** Igual que confirmarProyectado(), pero directo desde el renglón de la
   *  lista (botón "✅ Confirmar") — sin tener que abrir el modal de edición
   *  solo para aceptar un movimiento ya generado por adelantado. */
  confirmarProyectadoRapido(movimiento: MovimientoPresupuesto): void {
    this.data.modificacion<MovimientoPresupuesto>('MovimientoPresupuesto', { ...movimiento, proyectado: false }).subscribe({
      next: () => {
        this.toast.exito('Movimiento confirmado.');
        this.refrescar();
      },
    });
  }

  pedirEliminar(movimiento: MovimientoPresupuesto): void {
    this.movimientoAEliminar.set(movimiento);
  }

  /** Texto del diálogo de confirmación de borrado — distinto cuando el
   *  movimiento es una pierna de transferencia, para avisar que se borran
   *  ambos movimientos juntos. */
  protected mensajeEliminar(): string {
    return this.movimientoAEliminar()?.transferenciaId
      ? '¿Eliminar esta transferencia? Se eliminarán los dos movimientos (salida y entrada) juntos.'
      : '¿Eliminar este movimiento?';
  }

  private eliminando = false;

  async confirmarEliminar(): Promise<void> {
    const movimiento = this.movimientoAEliminar();
    if (!movimiento || this.eliminando) return;
    this.eliminando = true;
    // Si es una pierna de transferencia, se borra junto con su pareja para
    // no dejar un movimiento huérfano sin su contraparte.
    if (movimiento.transferenciaId && FUNCIONES_SERVIDOR.presupuestoTransferencias) {
      const { error } = await this.sb.schema('presupuesto').rpc('fn_transferencia_eliminar', { p_transferencia_id: movimiento.transferenciaId });
      this.eliminando = false;
      if (error) {
        this.toast.error('No se pudo eliminar la transferencia. Intenta de nuevo.');
        return;
      }
      this.toast.exito('Transferencia eliminada (ambos movimientos).');
      this.movimientoAEliminar.set(null);
      if (this.movimientoEnEdicion()?.id === movimiento.id) this.modalAbierto.set(false);
      this.refrescar();
      return;
    }
    let pareja: MovimientoPresupuesto | undefined;
    try {
      pareja = await this.piernaContraria(movimiento);
    } catch {
      this.eliminando = false;
      return;
    }

    this.data.baja('MovimientoPresupuesto', movimiento.id).subscribe({
      next: () => {
        const finalizar = (mensaje?: string) => {
          this.eliminando = false;
          if (mensaje) this.toast.exito(mensaje);
          this.movimientoAEliminar.set(null);
          if (this.movimientoEnEdicion()?.id === movimiento.id) this.modalAbierto.set(false);
          this.refrescar();
        };
        if (pareja) {
          this.data.baja('MovimientoPresupuesto', pareja.id).subscribe({
            next: () => finalizar('Transferencia eliminada (ambos movimientos).'),
            error: () => {
              this.toast.advertencia('Se eliminó este movimiento, pero no se pudo eliminar su transferencia pareja; revísala manualmente.');
              finalizar();
            },
          });
        } else {
          finalizar('Movimiento eliminado.');
        }
      },
      error: () => (this.eliminando = false),
    });
  }
}
