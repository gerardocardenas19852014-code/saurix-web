import { ChangeDetectionStrategy, Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild, computed, inject, signal, effect } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { capturaEnCurso } from '../../../core/utils/estado-version.util';
import { DataClientService, FILTRO_BUSQUEDA } from '../../../core/services/data-client.service';
import { AuthService } from '../../../core/services/auth.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { ToastService } from '../../../shared/services/toast.service';
import { ProgramaLealtadService } from '../lealtad/lealtad.service';
import { SelectBuscableComponent, OpcionBuscable } from '../../../shared/components/select-buscable/select-buscable.component';
import { EscaneoCodigoComponent } from '../../../shared/components/escaneo-codigo/escaneo-codigo.component';
import { EscaneoGlobalService } from '../../../shared/services/escaneo-global.service';
import { Producto } from '../../inventario/productos/producto.model';
import { existenciaTotal, tieneBodegaAsignada } from '../../inventario/productos/producto.util';
import { CategoriaProducto } from '../../inventario/categorias-producto/categoria-producto.model';
import { Bodega } from '../../inventario/bodegas/bodega.model';
import { ExistenciaBodega } from '../../inventario/movimientos-bodega/existencia-bodega.model';
import { TipoListaPrecio } from '../../inventario/tipos-lista-precio/tipo-lista-precio.model';
import { PrecioLista } from '../../inventario/listas-precio/precio-lista.model';
import {
  construirTicketHtml,
  estiloTicket,
  anchoPxTicket,
  mensajeTicketTexto,
  mensajeWhatsappBreve,
  correoEsValido,
  telefonoEsValido,
  generarTicketPdfBlob,
  DatosTicket,
  FormatoTicket,
  formatMoneda,
  redondear,
  aCentavos,
  subtotalLineasCentavos,
  totalLineasCentavos,
} from '../ventas.util';
import { imprimirHtml } from '../../../shared/utils/imprimir.util';
import { nombreCompletoUsuario } from '../../seguridad/usuarios/usuario.model';
import { Cliente } from '../clientes/cliente.model';
import { ClienteService } from '../clientes/cliente.service';
import { ClienteFormModalComponent } from '../clientes/cliente-form-modal.component';
import { ClienteAltaRapidaComponent, ClienteSeleccionado } from '../../clientes/alta-rapida/cliente-alta-rapida.component';
import { TurnoCaja } from '../turno/turno-caja.model';
import { TurnoCajaService } from '../turno/turno-caja.service';
import { CANALES_SUGERIDOS, folioSugeridoDespuesDe, folioSugeridoVenta, nuevaClaveOperacion, RechazoVentaError, ResultadoInciertoError, VentaService } from '../venta/venta.service';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { MetodoPago, METODOS_PAGO, Venta } from '../venta/venta.model';
import { CargaVenta, CargaVentaCotizacion, CargaVentaPedidoTienda, CargaVentaPedidoTiendaService } from '../carga-venta-pedido-tienda.service';
import { BorradorCobro, BorradorCobroService, ItemCarrito, OrigenCotizacion, PagoUI } from '../borrador-cobro.service';
import { Cotizacion } from '../cotizacion/cotizacion.model';
import { VentaConsultaComponent } from '../venta/venta-consulta.component';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { DirectorioUsuariosService } from '../../../core/services/directorio-usuarios.service';
import { fechaLocalISO, formatearFechaDia } from '../../../shared/utils/dia-comercial.util';
import { PedidoTiendaService } from '../pedidos-tienda/pedido-tienda.service';
import { AyudaComponent } from '../../../shared/components/ayuda/ayuda.component';

/** Copia "congelada" de un renglón/pago ya cobrado, para poder imprimir el
 *  ticket en el panel de "Venta registrada" sin depender de que el
 *  carrito/pagos sigan intactos (se limpian justo después de cobrar). */
interface ItemTicket {
  cantidad: number;
  descripcion: string;
  precioUnitario: number;
  subtotal: number;
}
interface PagoTicket {
  metodoPago: MetodoPago;
  monto: number;
  cambio: number | null;
}

/** Cuántos productos trae cada página de la cuadrícula de búsqueda — 20,
 *  tal como pide el prompt maestro Ventas→Cobro (2026-11, Cambio 1),
 *  reemplazando los 30 del informe "eliminar 8 cargas" anterior. */
const TAMANO_PAGINA_PRODUCTOS = 20;
/** Tope de ExistenciaBodega/PrecioLista por producto nuevo que se pide de
 *  golpe (ver cargarExistenciaYPrecioPara()) — generoso a propósito (nunca
 *  se ha visto un producto con más de un puñado de bodegas o listas) para
 *  no tener que leer bodegas()/listasPrecio() antes de poder pedir esto. */
const TOPE_FILAS_POR_PRODUCTO = 20;

/** 018: lo que Cobro usa de un producto que llega en un pedido o una cotización. Sin la foto (puede pesar cientos de KB) ni el costo. */
const COLUMNAS_PRODUCTO_CARGA = ['id', 'nombre', 'codigo', 'categoriaProductoId', 'unidadMedidaId', 'precioUnitario', 'existencia', 'manejaLotes', 'activo'];

/**
 * Pantalla principal de Ventas — "Cobro": pensada para móvil/touch, con
 * cuadrícula de productos + búsqueda/categoría a la izquierda y el ticket
 * (carrito, cliente, totales, cobrar) a la derecha. Replica el flujo de la
 * imagen de referencia que mandó el usuario: Venta simple para vender sin
 * capturar producto, selector de cliente con acceso directo a capturar uno
 * nuevo con datos fiscales, y un cobro que soporta Efectivo (con cambio),
 * Tarjeta, Transferencia y pago mixto (varios métodos en la misma venta).
 *
 * Sin un turno de caja Abierto no se puede cobrar — ver ngOnInit(), que
 * manda a Apertura de turno si turnoAbierto() da null.
 *
 * BÚSQUEDA Y PAGINACIÓN SERVER-SIDE (2026-11, ver claude/
 * ventas-cobro-homologacion-integral-2026-11.md — bloque "eliminar las 8
 * cargas completas"): esta pantalla dejó de descargar el catálogo de
 * Producto/Cliente/ExistenciaBodega/PrecioLista/Venta completos al abrir.
 * Reutiliza DataClientService.listarPagina()/FILTRO_BUSQUEDA (ya existente,
 * pensado para catálogos grandes — ver su comentario de clase), NO una RPC
 * nueva. `productos()` ahora es solo la PÁGINA visible de la búsqueda
 * actual, nunca el catálogo entero — por eso cualquier código que necesite
 * resolver un producto que pudo haber salido de la página visible
 * (incrementar() de una línea del carrito, "Cargar a venta" desde Pedidos
 * web) usa `productosConocidos` (caché por id, nunca se vacía durante la
 * sesión de Cobro) en vez de buscar dentro de `productos()`.
 * `existenciasBodega()`/`preciosLista()` siguen siendo los mismos arreglos
 * de siempre (producto.util.ts no se tocó) pero ahora solo contienen filas
 * de los productos ya conocidos (página visible + carrito), nunca de todo
 * el catálogo — ver cargarExistenciaYPrecioPara().
 */
@Component({
  selector: 'app-cobro',
  standalone: true,
  imports: [AyudaComponent, NgTemplateOutlet, ReactiveFormsModule, SelectBuscableComponent, ClienteFormModalComponent, ClienteAltaRapidaComponent, EscaneoCodigoComponent, VentaConsultaComponent, ConfirmDialogComponent],
  templateUrl: './cobro.component.html',
  styleUrl: './cobro.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CobroComponent implements OnInit, OnDestroy {
  /** 034: con productos en el ticket no se recarga la página sin avisar. */
  private readonly vigilarCaptura = effect(() => capturaEnCurso.set(this.carrito().length > 0 || this.pagos().length > 0));

  ngOnDestroy(): void {
    capturaEnCurso.set(false);
    // 018: la venta en captura no se pierde al cambiar de ventana. Con un cobro en vuelo no se guarda: su resultado es incierto.
    const dueno = this.duenoBorrador();
    if (dueno && this.carrito().length > 0 && !this.procesandoVenta()) this.borradorCobro.guardar(dueno, this.armarBorrador());
    document.documentElement.removeAttribute('data-wide');
    if (this.debounceBusquedaProductos) clearTimeout(this.debounceBusquedaProductos);
    const pedidoOrigenId = this.pedidoTiendaOrigenId();
    if (pedidoOrigenId !== null) this.pedidoTiendaService.liberar(pedidoOrigenId).catch(() => {});
    this.detenerEscaneoGlobal?.();
  }

  private readonly data = inject(DataClientService);
  private readonly auth = inject(AuthService);
  /** SOLO para fn_cobro_producto_por_codigo (ver seleccionarProductoPorCodigo
   *  más abajo) — el resto de la pantalla sigue usando exclusivamente
   *  DataClientService, que no expone rpc(). Mismo patrón que
   *  VentaService.sb. */
  private readonly sb = inject(SupabaseService).cliente;
  private readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);
  private readonly clienteService = inject(ClienteService);
  private readonly turnoCajaService = inject(TurnoCajaService);
  private readonly ventaService = inject(VentaService);
  private readonly cargaVentaPedidoTienda = inject(CargaVentaPedidoTiendaService);
  private readonly pedidoTiendaService = inject(PedidoTiendaService);
  private readonly borradorCobro = inject(BorradorCobroService);
  private readonly directorio = inject(DirectorioUsuariosService);
  protected readonly lealtadService = inject(ProgramaLealtadService);
  private readonly escaneoGlobal = inject(EscaneoGlobalService);
  /** Función de limpieza que regresa escaneoGlobal.activar() -- ver
   *  ngOnInit()/ngOnDestroy() más abajo (Cambio 3, prompt maestro
   *  Ventas→Cobro 2026-11). */
  private detenerEscaneoGlobal: (() => void) | null = null;

  protected readonly formatMoneda = formatMoneda;
  protected readonly metodosPago = METODOS_PAGO;

  protected readonly cargando = signal(true);
  protected readonly turno = signal<TurnoCaja | null>(null);
  protected readonly proximoFolio = signal('');

  // ── Catálogo de productos: página actual de la búsqueda (NUNCA el
  // catálogo completo) + caché de productos ya resueltos por id ──────────
  protected readonly productos = signal<Producto[]>([]);
  protected readonly totalProductos = signal(0);
  protected readonly cargandoProductos = signal(false);
  protected readonly hayMasProductos = computed(() => this.productos().length < this.totalProductos());
  /** Todo producto que Cobro ya resolvió una vez (página visible, código
   *  escaneado, o línea de un pedido web cargado) — se consulta por id
   *  desde incrementar()/cargarDesdePedidoTienda() en vez de buscar dentro
   *  de productos() (que ya NO contiene el catálogo completo). No es un
   *  signal a propósito: solo se lee desde código TS síncrono, nunca desde
   *  el template. */
  private readonly productosConocidos = new Map<number, Producto>();
  /** codigo normalizado (trim + minúsculas) -> Producto ya resuelto por
   *  fn_cobro_producto_por_codigo en ESTA sesión -- ver
   *  seleccionarProductoPorCodigo(). Limitada a 200 entradas (se vacía
   *  entera si se llega a ese tope -- un turno de caja realista no
   *  escanea 200 códigos DISTINTOS, así que nunca debería notarse). */
  private readonly productoPorCodigoConocido = new Map<string, Producto>();
  private static readonly TOPE_CACHE_CODIGOS = 200;
  /** ids de producto cuya ExistenciaBodega/PrecioLista ya se pidió, para
   *  no volver a pedirla cada vez que el mismo id sigue siendo conocido
   *  (ver cargarExistenciaYPrecioPara()). */
  private readonly idsConExistenciaYPrecioCargados = new Set<number>();

  protected readonly categorias = signal<CategoriaProducto[]>([]);
  protected readonly bodegas = signal<Bodega[]>([]);
  /** Acumulador — solo contiene filas de productos ya conocidos (ver
   *  arriba), nunca de todo ExistenciaBodega. existenciaTotal()/
   *  tieneBodegaAsignada() (producto.util.ts) no cambiaron: siguen
   *  esperando el arreglo completo de ExistenciaBodega "relevante", que
   *  ahora es chico por construcción en vez de ser literalmente toda la
   *  tabla. */
  protected readonly existenciasBodega = signal<ExistenciaBodega[]>([]);
  /** Igual que arriba, pero para PrecioLista. Se pide SIN filtrar por
   *  tipoListaPrecioId (ver informe: el número de listas por empresa está
   *  acotado por el mismo catálogo pequeño TipoListaPrecio, así que traer
   *  todas las listas de un puñado de productos es insignificante) — así
   *  cambiar el combo de "lista de precio" no dispara ninguna petición
   *  nueva. */
  protected readonly preciosLista = signal<PrecioLista[]>([]);
  protected readonly listasPrecio = signal<TipoListaPrecio[]>([]);

  // ── Cliente: autocomplete remoto, nunca el catálogo completo ───────────
  /** Cliente elegido ahora mismo (o el genérico al abrir) — ya NO se deriva
   *  de un arreglo completo de Cliente; se asigna explícitamente en
   *  elegirCliente()/alGuardarCliente()/ngOnInit(). */
  protected readonly clienteSeleccionado = signal<Cliente | null>(null);
  /** Mismo propósito que productosConocidos: cliente ya resuelto por id
   *  (resultado de autocomplete, el genérico, o uno recién creado), para
   *  poder leer su listaPrecioPredeterminadaId al elegirlo. */
  private readonly clientesConocidos = new Map<number, Cliente>();

  protected readonly busquedaProducto = signal('');
  protected readonly categoriaFiltro = signal<number | null>(null);
  protected readonly bodegaVentaId = signal<number | null>(null);
  protected readonly listaPrecioId = signal<number | null>(null);
  protected readonly clienteId = signal<number | null>(null);
  /** Texto libre (ver venta.model.ts) — vacío = mostrador normal. Útil
   *  sobre todo para capturar a mano una venta que llegó por /tienda
   *  (pedido recibido por WhatsApp/correo) una vez que ya se validó. */
  protected readonly canalVenta = signal('');
  protected readonly canalesSugeridos = CANALES_SUGERIDOS;

  protected readonly carrito = signal<ItemCarrito[]>([]);
  /** Distinto de null mientras el carrito actual viene de "Cargar a
   *  venta" (ver Pedidos web) — solo para, AL COBRAR, vincular ese
   *  pedido/orden con la Venta resultante (nunca antes: "cargar a venta"
   *  ≠ "venta cobrada", sección 19 del plan). Se limpia si el carrito se
   *  vacía por completo antes de cobrar, para no vincular por error una
   *  venta que ya no tiene nada que ver con ese pedido. */
  protected readonly pedidoTiendaOrigenId = signal<number | null>(null);
  /** 018: cotización de la que viene el ticket. Al cobrar, el servidor registra la venta y la marca «Convertida» en la misma
   *  transacción; mientras tanto la cotización sigue vigente y no se toca. */
  protected readonly cotizacionOrigen = signal<OrigenCotizacion | null>(null);
  /** 018: carga que espera respuesta porque ya había una venta en captura. */
  protected readonly cargaPorConfirmar = signal<CargaVenta | null>(null);
  protected readonly ventaEnConsulta = signal<number | null>(null);

  /** 018/018-B: productos del ticket que no alcanzan en la bodega elegida, sumando los renglones del mismo producto. Se recalcula
   *  al cambiar la bodega, las cantidades o la existencia. */
  private readonly faltantes = computed(() => {
    const pedidas = new Map<number, number>();
    for (const i of this.carrito()) if (i.productoId !== null && i.bodegaId !== null) pedidas.set(i.productoId, redondear((pedidas.get(i.productoId) ?? 0) + i.cantidad));
    const lista: { id: number; nombre: string; disponible: number; cantidad: number }[] = [];
    for (const [id, cantidad] of pedidas) {
      const producto = this.productosConocidos.get(id);
      const disponible = producto ? this.existenciaDisponible(producto) : null;
      if (producto && disponible !== null && disponible < cantidad) lista.push({ id, nombre: producto.nombre, disponible: Math.max(0, disponible), cantidad });
    }
    return lista;
  });
  protected readonly avisosExistencia = computed(() => {
    const pide = this.cotizacionOrigen() ? 'la cotización solicita' : 'el ticket pide';
    return this.faltantes().map((f) => `El producto ${f.nombre} tiene ${f.disponible} ${f.disponible === 1 ? 'pieza disponible' : 'piezas disponibles'} y ${pide} ${f.cantidad}.`);
  });

  protected readonly modalVentaSimpleAbierto = signal(false);
  protected readonly modalClienteAbierto = signal(false);
  protected readonly modalPagoAbierto = signal(false);
  /** Cajón/modal del ticket en celular (Cambio 2, prompt maestro
   *  Ventas→Cobro 2026-11) — en computadora el ticket sigue siempre
   *  visible en la columna derecha (.pos-ticket, ver scss) y esta señal
   *  no tiene ningún efecto ahí. En celular el ticket arranca oculto;
   *  este botón flotante "Ver ticket" lo abre como modal y cerrarlo
   *  NUNCA toca carrito/pagos/cliente -- solo oculta el panel. */
  protected readonly ticketMovilAbierto = signal(false);

  /** PENDIENTE 1 (teclado Android, prompt "Correcciones y mejoras
   *  pendientes", 2026-11): referencia al buscador de productos -- mismo
   *  patrón que select-buscable.component.ts/comando-paleta.component.ts
   *  (@ViewChild + ElementRef<HTMLInputElement>). Se usa SOLO para
   *  enfocar/desenfocar el campo a propósito desde código (ver
   *  reenfocarBuscadorSiAplica()/cerrarTecladoBuscador() más abajo),
   *  nunca para leer ni escribir su valor (eso sigue siendo
   *  busquedaProducto()/alEscribirBusqueda(), sin cambios). */
  @ViewChild('buscadorInput') private buscadorInputRef?: ElementRef<HTMLInputElement>;
  protected readonly procesandoVenta = signal(false);
  /** Mandato 91.2.3 (D-37): clave de operación del cobro en curso. Se genera ANTES del primer intento y
   *  se conserva mientras el cobro (carrito, pagos, cliente, puntos, pedido) sea el mismo — así un reintento
   *  tras perder la respuesta recupera la MISMA venta. Se descarta al registrar con éxito o si el cobro
   *  cambia. Vive en memoria: tras recargar el navegador el carrito también se pierde (no se persiste),
   *  por lo que no hay reintento posible con otra clave sobre el mismo carrito. */
  private claveOperacionCobro: { clave: string; huella: string } | null = null;
  /** 91.4.3.12 (H-05): id del cliente genérico «Público en General» (valor predeterminado del ticket). */
  private clienteGenericoId: number | null = null;
  /** 91.4.3.12 (H-04): última actualización de existencias al retomar la ventana (evita repetirla en ráfaga). */
  private ultimaActualizacionExistencias = 0;
  /** Doble clic / doble Enter en "Agregar" de Venta simple (ver informe,
   *  sección de validaciones): mismo criterio que procesandoVenta arriba. */
  protected readonly procesandoVentaSimple = signal(false);
  protected readonly pagos = signal<PagoUI[]>([]);

  /** Panel de "Venta registrada" que aparece justo después de cobrar, con
   *  folio + botón de Imprimir ticket — ver confirmarCobro(). */
  protected readonly ventaRecienCobrada = signal<Venta | null>(null);
  protected readonly clienteRecienCobrado = signal('');
  /** Teléfono/correo congelados del cliente de ESA venta -- igual que
   *  clienteRecienCobrado pero con los datos de contacto, para "Enviar
   *  por WhatsApp"/"Enviar por correo" (Cambio 10). Puede venir vacío
   *  (cliente genérico, o uno sin esos datos capturados). */
  protected readonly contactoClienteRecienCobrado = signal<{ telefono: string; correo: string }>({ telefono: '', correo: '' });
  protected readonly itemsTicket = signal<ItemTicket[]>([]);
  protected readonly pagosTicket = signal<PagoTicket[]>([]);
  /** Formato de papel del ticket (Cambio 8) -- se recuerda en localStorage
   *  entre ventas, por navegador/caja, para no tener que volver a
   *  elegirlo en cada venta. Si localStorage no está disponible (modo
   *  privado, etc.) simplemente no persiste -- no es crítico. */
  protected readonly formatoTicket = signal<FormatoTicket>(CobroComponent.leerFormatoTicketGuardado());
  /** Para el @for de las tarjetas de formato en el panel de confirmación. */
  protected readonly formatosTicket: readonly FormatoTicket[] = ['58mm', '80mm', 'carta'];
  private static readonly CLAVE_FORMATO_TICKET = 'saurix-formato-ticket';

  private static leerFormatoTicketGuardado(): FormatoTicket {
    try {
      const guardado = localStorage.getItem(CobroComponent.CLAVE_FORMATO_TICKET);
      if (guardado === '58mm' || guardado === '80mm' || guardado === 'carta') return guardado;
    } catch {
      // sin soporte/permiso de localStorage -- se usa el default de abajo.
    }
    return '80mm';
  }

  protected readonly ventaSimpleForm = this.fb.nonNullable.group({
    descripcion: ['', Validators.required],
    monto: [0, [Validators.required, Validators.min(0.01)]],
  });

  protected readonly pagoForm = this.fb.nonNullable.group({
    metodoPago: ['Efectivo' as MetodoPago, Validators.required],
    monto: [0, [Validators.required, Validators.min(0.01)]],
    montoRecibido: [null as number | null],
  });

  // 91.4.3.12 (H-01/H-02): subtotal y total exactos en centavos, igual que el servidor; el descuento
  // mostrado es la diferencia, de modo que subtotal − descuento = total siempre cuadra en pantalla.
  protected readonly subtotalCarrito = computed(() => subtotalLineasCentavos(this.carrito()) / 100);
  protected readonly totalCarrito = computed(() => totalLineasCentavos(this.carrito()) / 100);
  protected readonly descuentoCarrito = computed(() => (subtotalLineasCentavos(this.carrito()) - totalLineasCentavos(this.carrito())) / 100);

  /** Mandato 90.3 -- barra inferior "Ver ticket" en celular: cuenta
   *  PRODUCTOS DISTINTOS, no líneas del carrito (un mismo producto puede
   *  ocupar varias partidas por precio/descuento diferente -- ver
   *  agregarProducto() -- y ahí solo debe contar una vez). Las líneas de
   *  "Venta simple" (productoId null) sí cuentan cada una por separado,
   *  son conceptos distintos aunque compartan productoId null. */
  protected readonly productosDistintosEnCarrito = computed(() => {
    const claves = this.carrito().map((item, idx) => (item.productoId !== null ? `p${item.productoId}` : `s${idx}`));
    return new Set(claves).size;
  });

  /** Suma de cantidades de TODAS las líneas -- para productos con unidades
   *  fraccionarias (peso/volumen) el total puede no ser entero; se muestra
   *  tal cual, sin desglosar por unidad de medida (mismo criterio que ya
   *  usa el total en dinero del ticket). */
  protected readonly unidadesTotalesEnCarrito = computed(() => this.carrito().reduce((acc, i) => acc + i.cantidad, 0));

  // ── Programa de lealtad (ver lealtad.service.ts) ────────────────────────
  protected readonly puntosACanjear = signal(0);

  /** Puntos disponibles del cliente elegido — 0 si es el genérico "Público
   *  en General" o si el programa está apagado (no tiene sentido ofrecer
   *  canjear algo que no se puede canjear). */
  protected readonly puntosDisponiblesCliente = computed(() => {
    const cliente = this.clienteSeleccionado();
    if (!cliente || cliente.esGenerico || !this.lealtadService.programaActivo()) return 0;
    return this.lealtadService.puntosDeCliente(cliente);
  });

  protected readonly descuentoPuntosSeleccionado = computed(() =>
    Math.min(this.lealtadService.descuentoPorPuntos(this.puntosACanjear()), this.totalCarrito()),
  );

  /** Total real a cobrar, ya con el descuento de puntos aplicado — esto es
   *  lo que de verdad hay que cubrir con los pagos (ver faltantePorPagar). */
  protected readonly totalConPuntos = computed(() =>
    redondear(Math.max(0, this.totalCarrito() - this.descuentoPuntosSeleccionado())),
  );

  protected readonly totalPagado = computed(() => this.pagos().reduce((acc, p) => acc + aCentavos(p.monto), 0) / 100);
  /** Faltante en pesos calculado en centavos enteros: $0.01 pendiente NO es "pagado" (H-01). */
  protected readonly faltantePorPagar = computed(() => (aCentavos(this.totalConPuntos()) - aCentavos(this.totalPagado())) / 100);
  /** El cobro se puede confirmar solo si los pagos cubren el total EXACTO al centavo (H-01/H-02). */
  protected readonly cobroCubierto = computed(() => this.pagos().length > 0 && aCentavos(this.totalConPuntos()) === aCentavos(this.totalPagado()));
  /** Suma del cambio de TODOS los pagos en efectivo ya agregados — para la
   *  jerarquía visual del modal Cobrar (ver informe, sección de UX):
   *  "Falta" si todavía falta cubrir el total; si no, "Cambio: $X.XX" si de
   *  verdad hay algo que entregar, o "Pagado ✓" si quedó exacto. */
  protected readonly cambioTotalPagos = computed(() => redondear(this.pagos().reduce((acc, p) => acc + (p.cambio ?? 0), 0)));
  /** Mismo cálculo que cambioTotalPagos(), pero sobre la copia congelada
   *  pagosTicket() -- para cuando se muestra el panel "Venta registrada"
   *  (Cambio 7, prompt maestro Ventas→Cobro 2026-11) this.pagos() ya está
   *  vacío (se limpia justo después de cobrar, ver confirmarCobro). */
  /** 035: hay cambio que mostrar (aunque sea $0.00) solo si se capturó el efectivo recibido en algún pago. */
  protected readonly hayCambio = computed(() => this.pagos().some((p) => p.cambio !== null));
  protected readonly hayCambioTicket = computed(() => this.pagosTicket().some((p) => p.cambio !== null));
  protected readonly cambioTicket = computed(() => redondear(this.pagosTicket().reduce((acc, p) => acc + (p.cambio ?? 0), 0)));
  /** "Agregar pago" para el primero, "+ Agregar otra forma de pago" a
   *  partir del segundo (Cambio 6) -- misma lógica de siempre, solo
   *  cambia la etiqueta del botón según cuántos pagos ya se agregaron. */
  protected readonly etiquetaBotonAgregarPago = computed(() => (this.pagos().length === 0 ? 'Agregar pago' : '+ Agregar otra forma de pago'));

  async ngOnInit(): Promise<void> {
    document.documentElement.setAttribute('data-wide', 'grid');

    const usuario = this.auth.usuarioActual();
    if (!usuario) return;

    await this.lealtadService.cargar();

    // Mandato 86 (Fase A): ya no hay pantalla de Apertura de caja -- el turno
    // se abre siempre en silencio (ver TurnoCajaService), nunca null.
    const turno = await this.turnoCajaService.turnoAbiertoOCrear(usuario.id);
    this.turno.set(turno);

    // Catálogos chicos (Categoría/Bodega/TipoListaPrecio): se quedan
    // full-load tal cual — decenas de filas cuando mucho, cambian poco, y
    // alimentan selects/chips que necesitan verse completos de entrada
    // (ver informe "eliminar 8 cargas", clasificación de catálogos
    // pequeños). El folio sugerido ya no descarga Venta completa: solo la
    // fila con el id más alto (los folios los asigna fn_venta_registrar()
    // en orden estrictamente creciente, así que el id más alto siempre
    // tiene el folio más alto).
    const [categorias, bodegas, listasPrecio, ultimaVenta] = await Promise.all([
      firstValueFrom(this.data.list<CategoriaProducto>('CategoriaProducto')),
      firstValueFrom(this.data.list<Bodega>('Bodega')),
      firstValueFrom(this.data.list<TipoListaPrecio>('TipoListaPrecio')),
      firstValueFrom(this.data.listarPagina<Venta>('Venta', undefined, 0, 1, { columna: 'id', direccion: 'desc' })),
    ]);

    this.categorias.set(categorias.filter((c) => c.activo !== false));
    this.bodegas.set(bodegas.filter((b) => b.activo !== false));
    this.listasPrecio.set(listasPrecio.filter((l) => l.activo !== false));
    this.proximoFolio.set(
      ultimaVenta.filas[0] ? folioSugeridoDespuesDe(ultimaVenta.filas[0].folio) : folioSugeridoVenta([]),
    );

    this.bodegaVentaId.set(this.bodegas()[0]?.id ?? null);

    const generico = await this.clienteService.obtenerOCrearGenerico();
    this.clienteGenericoId = generico.id;
    this.clientesConocidos.set(generico.id, generico);
    this.clienteId.set(generico.id);
    this.clienteSeleccionado.set(generico);

    // Primera página del catálogo de productos (server-side, ver
    // buscarProductos()) — reemplaza el antiguo `data.list('Producto')`
    // sin filtro.
    await this.buscarProductos(true);

    this.cargando.set(false);

    // "Cargar a venta" desde Pedidos web (ver CargaVentaPedidoTiendaService)
    // — se consume UNA sola vez, después de que ya está todo lo necesario
    // para precargar el carrito (bodegaVentaId). Si no hay nada pendiente,
    // tomar() regresa null y no pasa nada.
    const carga = this.cargaVentaPedidoTienda.tomar();
    const dueno = this.duenoBorrador();
    const borrador = dueno ? this.borradorCobro.tomar(dueno) : null; // 018: venta que quedó en captura al salir
    if (borrador) await this.recuperarBorrador(borrador, !!carga);
    if (carga) await this.recibirCarga(carga);

    // Cambio 3 (prompt maestro Ventas→Cobro 2026-11): escaneo con pistola
    // SIN necesitar seleccionar ningún campo. Se apaga solo (ver
    // "habilitado" en EscaneoGlobalService) mientras cualquiera de estos
    // modales esté abierto -- el propio <input> de app-escaneo-codigo
    // sigue funcionando normal en ese caso, este detector global
    // sencillamente no interfiere.
    this.detenerEscaneoGlobal = this.escaneoGlobal.activar({
      habilitado: () =>
        !this.cargando() &&
        !this.modalVentaSimpleAbierto() &&
        !this.modalClienteAbierto() &&
        !this.modalPagoAbierto() &&
        !this.ventaRecienCobrada(),
      alDetectar: (codigo) => this.seleccionarProductoPorCodigo(codigo),
    });
  }

  // ── Catálogo / búsqueda server-side ─────────────────────────────────────
  /** Caja de búsqueda: debounce manual ~300ms (mismo criterio que
   *  SelectBuscableComponent en modo remoto, sin agregar RxJS a esta
   *  pantalla) + descarte de respuestas obsoletas (secuenciaBusquedaProductos
   *  en buscarProductos()). */
  private debounceBusquedaProductos: ReturnType<typeof setTimeout> | null = null;
  private secuenciaBusquedaProductos = 0;

  protected alEscribirBusqueda(texto: string): void {
    this.busquedaProducto.set(texto);
    if (this.debounceBusquedaProductos) clearTimeout(this.debounceBusquedaProductos);
    this.debounceBusquedaProductos = setTimeout(() => this.buscarProductos(true), texto.trim() ? 300 : 0);
  }

  /** Se quitó el botón "Todas" (Cambio 1, prompt maestro Ventas→Cobro
   *  2026-11): ahora pulsar la categoría YA seleccionada la desmarca y
   *  regresa al catálogo general (categoriaFiltro = null), en vez de no
   *  hacer nada como antes. */
  protected alCambiarCategoria(categoriaId: number): void {
    this.cerrarTecladoBuscador(); // PENDIENTE 1 (teclado Android, 2026-11)
    const nuevoValor = this.categoriaFiltro() === categoriaId ? null : categoriaId;
    this.categoriaFiltro.set(nuevoValor);
    this.buscarProductos(true);
  }

  /** PENDIENTE 1 (teclado Android, "Correcciones y mejoras pendientes"
   *  2026-11): cierra a propósito el teclado virtual cuando el cajero
   *  toca algo que NO es el campo de búsqueda (categoría, "+Venta
   *  simple", "Ver ticket") -- en vez de confiar en que el navegador lo
   *  cierre solo al mover el foco, que en Android no siempre pasa a
   *  tiempo. blur() en un input que ya no tenía el foco no hace nada, así
   *  que es seguro llamarlo siempre, sin preguntar primero si lo tenía. */
  private cerrarTecladoBuscador(): void {
    this.buscadorInputRef?.nativeElement.blur();
  }

  /** PENDIENTE 1: re-enfocar el buscador después de agregar un producto
   *  es una comodidad para teclado físico (el cajero sigue tecleando sin
   *  volver a tocar el campo, ver "Mantener compatibilidad con teclado
   *  físico" del encargo) -- pero en un touchscreen eso es exactamente lo
   *  que hace aparecer el teclado virtual sin que el cajero lo haya
   *  pedido ("al tocar un producto, no abrir el teclado"). matchMedia
   *  '(pointer: coarse)' es la señal estándar de "puntero de toque" (dedo)
   *  vs "puntero fino" (mouse/trackpad) -- no depende de ancho de
   *  pantalla ni de user-agent, así que una tablet con mouse Bluetooth
   *  sigue beneficiándose del re-enfoque. */
  protected reenfocarBuscadorSiAplica(): void {
    if (!window.matchMedia?.('(pointer: coarse)').matches) {
      this.buscadorInputRef?.nativeElement.focus();
    }
  }

  /** PENDIENTE 1: abre el cajón del ticket en celular cerrando antes el
   *  teclado -- mismo criterio que alCambiarCategoria(). */
  protected abrirTicketMovil(): void {
    this.cerrarTecladoBuscador();
    this.ticketMovilAbierto.set(true);
  }

  /** Única función que de verdad consulta Producto — con filtro de texto
   *  (nombre/código, OR), categoría y EXISTENCIA aplicados del lado del
   *  servidor, nunca descargando el catálogo completo para filtrarlo en
   *  Angular. reset=true: nueva búsqueda (reemplaza la página);
   *  reset=false: "cargar más" (desde = lo que ya se tiene).
   *
   *  FASE 3 (2026-11, cierre — "ocultar productos agotados"): antes
   *  consultaba Producto directo (listarPagina + FILTRO_BUSQUEDA) y solo
   *  BLOQUEABA agregar un producto agotado (ver agregarProducto()), pero
   *  igual lo mostraba en la cuadrícula con "0 disp.". Ahora usa
   *  inventario.fn_cobro_productos_listar() -- una función nueva que
   *  cruza Producto con ExistenciaBodega/existencia_producto_resumen y
   *  filtra ANTES de paginar: solo trae servicios (existencia null) y
   *  productos físicos con disponibilidad > 0, respetando la bodega de
   *  venta elegida (bodegaVentaId()) con el mismo criterio que
   *  existenciaDisponible() (producto.util.ts). Si la llamada falla
   *  (red/servidor), se avisa por toast y se conserva la página ya
   *  mostrada -- nunca se vacía el catálogo por un error de red.
   *  cargarExistenciaYPrecioPara() de abajo no cambió: sigue siendo
   *  necesaria para el badge "disp." (por bodega) y el precio por lista,
   *  que son datos por-bodega/por-lista que esta función no resuelve. */
  private async buscarProductos(reset: boolean): Promise<void> {
    const miSecuencia = ++this.secuenciaBusquedaProductos;
    const desde = reset ? 0 : this.productos().length;
    this.cargandoProductos.set(true);
    try {
      const texto = this.busquedaProducto().trim();
      const categoria = this.categoriaFiltro();

      const { data, error } = await this.sb.schema('inventario').rpc('fn_cobro_productos_listar', {
        p_busqueda: texto || null,
        p_categoria_id: categoria,
        p_bodega_id: this.bodegaVentaId(),
        p_desde: desde,
        p_cantidad: TAMANO_PAGINA_PRODUCTOS,
      });
      if (miSecuencia !== this.secuenciaBusquedaProductos) return; // ya hay una búsqueda más nueva en curso
      if (error) {
        this.toast.error('No se pudo cargar el catálogo de productos: ' + error.message);
        return; // el catálogo ya mostrado (si había) se deja tal cual -- nunca se vacía por un error.
      }

      const filasCrudas = (data ?? []) as Record<string, unknown>[];
      const filas = filasCrudas.map((f) => this.filaProductoACamel(f));
      const total = Number(filasCrudas[0]?.['total'] ?? 0);

      this.productos.set(reset ? filas : [...this.productos(), ...filas]);
      this.totalProductos.set(total);
      for (const p of filas) this.productosConocidos.set(p.id, p);
      // 91.4.3.12 (H-04): una búsqueda nueva también actualiza la existencia de los productos ya conocidos
      // de esta página (antes se conservaba la cifra de la primera vez que se vieron).
      const yaConocidos = filas.map((p) => p.id).filter((id) => this.idsConExistenciaYPrecioCargados.has(id));
      await Promise.all([this.cargarExistenciaYPrecioPara(filas.map((p) => p.id)), reset ? this.refrescarExistencias(yaConocidos) : Promise.resolve()]);
    } finally {
      if (miSecuencia === this.secuenciaBusquedaProductos) this.cargandoProductos.set(false);
    }
  }

  protected cargarMasProductos(): void {
    if (this.cargandoProductos() || !this.hayMasProductos()) return;
    this.buscarProductos(false);
  }

  /** Fase 3 (2026-11, cierre): cambiar la bodega de venta ahora vuelve a
   *  consultar el catálogo (reset=true) porque fn_cobro_productos_listar()
   *  filtra por existencia DISPONIBLE EN ESA BODEGA -- un producto que
   *  aparecía con la bodega anterior puede estar agotado en la nueva (o
   *  viceversa). Antes no hacía falta volver a consultar nada porque el
   *  filtro de existencia solo se recalculaba en pantalla (badge "disp."),
   *  nunca cambiaba qué productos estaban en la página ya traída. */
  protected cambiarBodegaVenta(id: number): void {
    this.bodegaVentaId.set(id);
    // 018-B: todo el ticket se surte de la bodega elegida; antes, lo ya agregado se descontaba de la anterior sin decirlo. Los
    // servicios y las ventas simples no llevan bodega.
    this.carrito.update((l) => l.map((i) => (i.bodegaId !== null ? { ...i, bodegaId: id } : i)));
    this.buscarProductos(true);
  }

  /** Pide ExistenciaBodega/PrecioLista SOLO para los ids de producto que
   *  todavía no se conocían (página nueva de búsqueda, código escaneado, o
   *  línea de un pedido web) — nunca el catálogo completo de ninguna de
   *  las dos tablas. Se pide SIN filtrar por bodega: así, al cambiar la
   *  "Bodega de venta" en el selector, ya no hace falta ninguna petición
   *  nueva (ya se tiene la existencia de TODAS las bodegas de estos pocos
   *  productos) — más eficiente que filtrar por la bodega seleccionada y
   *  tener que volver a pedir en cada cambio, y sin esa diferencia
   *  tieneBodegaAsignada() (que necesita saber si el producto tiene ALGÚN
   *  registro, en cualquier bodega) dejaría de funcionar igual que antes.
   *  Ver informe, precisión 1. */
  private async cargarExistenciaYPrecioPara(ids: number[]): Promise<void> {
    const nuevos = [...new Set(ids)].filter((id) => !this.idsConExistenciaYPrecioCargados.has(id));
    if (nuevos.length === 0) return;
    for (const id of nuevos) this.idsConExistenciaYPrecioCargados.add(id);

    const tope = nuevos.length * TOPE_FILAS_POR_PRODUCTO;
    const [existencias, precios] = await Promise.all([
      firstValueFrom(this.data.listarPagina<ExistenciaBodega>('ExistenciaBodega', { productoId: nuevos }, 0, tope)),
      firstValueFrom(this.data.listarPagina<PrecioLista>('PrecioLista', { productoId: nuevos }, 0, tope)),
    ]);
    this.existenciasBodega.update((lista) => [...lista, ...existencias.filas]);
    this.preciosLista.update((lista) => [...lista, ...precios.filas]);
  }

  /** 91.4.3.12 (H-04): vuelve a leer SOLO la existencia de los productos indicados (carrito y página visible)
   *  y la reemplaza en memoria, sin recargar el catálogo ni tocar el carrito. Sin consultas periódicas: se usa
   *  al retomar la ventana, al volver a buscar y cuando el servidor rechaza un cobro por existencia. */
  private async refrescarExistencias(ids: number[]): Promise<void> {
    const unicos = [...new Set(ids)];
    if (unicos.length === 0) return;
    try {
      const existencias = await firstValueFrom(
        this.data.listarPagina<ExistenciaBodega>('ExistenciaBodega', { productoId: unicos }, 0, unicos.length * TOPE_FILAS_POR_PRODUCTO),
      );
      this.existenciasBodega.update((lista) => [...lista.filter((e) => !unicos.includes(e.productoId)), ...existencias.filas]);
    } catch {
      // no crítico: el servidor vuelve a validar la existencia al cobrar (script 170).
    }
  }

  /** 91.4.3.12 (H-04): al regresar a la pestaña/ventana de Cobro se actualiza la existencia del carrito y de la
   *  página visible (otra caja pudo vender, cancelar o devolver). Como mucho una vez cada 10 s; nunca en segundo plano. */
  @HostListener('window:focus')
  @HostListener('document:visibilitychange')
  protected alRetomarCobro(): void {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const ahora = Date.now();
    if (ahora - this.ultimaActualizacionExistencias < 10_000) return;
    this.ultimaActualizacionExistencias = ahora;
    const ids = [
      ...this.carrito().map((i) => i.productoId).filter((id): id is number => id !== null),
      ...this.productos().map((p) => p.id),
    ];
    void this.refrescarExistencias(ids);
  }

  precioProducto(producto: Producto): number {
    const lista = this.listaPrecioId();
    if (lista !== null) {
      const especial = this.preciosLista().find((p) => p.tipoListaPrecioId === lista && p.productoId === producto.id);
      if (especial) return especial.precio;
    }
    return producto.precioUnitario;
  }

  /** null = servicio (sin inventario que controlar, ver producto.model.ts).
   *  Sin cambios de lógica respecto a la versión anterior (producto.util.ts
   *  no se tocó) — solo cambió qué tan grande es existenciasBodega(). */
  existenciaDisponible(producto: Producto): number | null {
    if (producto.existencia === null) return null;
    const bodegaId = this.bodegaVentaId();
    if (bodegaId !== null && tieneBodegaAsignada(producto.id, this.existenciasBodega())) {
      return this.existenciasBodega().find((e) => e.productoId === producto.id && e.bodegaId === bodegaId)?.existencia ?? 0;
    }
    return existenciaTotal(producto, this.existenciasBodega());
  }

  // ── Escáner de código de barras ──────────────────────────────────────
  /** Agrega un producto escaneando su código de barras (app-escaneo-codigo,
   *  mismo componente que ya usan Movimientos entre bodegas e Inventario) —
   *  mismo criterio de búsqueda normalizada (trim + minúsculas) que
   *  MovimientosBodegaComponent.seleccionarPorCodigo(). Bloque F (ver la
   *  sección 8 del plan "Menú + Mi orden"): el MISMO lector, sin agregar
   *  ninguno nuevo, también distingue un código de barras de producto (de
   *  siempre) de un "QR de orden Saurix" (SAURIX:ORDER:<token>, ver
   *  catalogo-tienda.component.ts) y en ese caso carga la orden completa
   *  en vez de buscar un producto — reutiliza exactamente la misma
   *  revalidación/carga de "Cargar a venta" del Bloque E
   *  (cargarDesdePedidoTienda()), nunca una segunda implementación.
   *
   *  BÚSQUEDA SERVER-SIDE (2026-11): independiente de la página visible de
   *  productos() — antes buscaba dentro del catálogo completo ya
   *  descargado; ahora usa inventario.fn_cobro_producto_por_codigo(), una
   *  función puntual de coincidencia EXACTA (mismo patrón ya existente en
   *  Órdenes de compra, fn_ordenes_compra_producto_por_codigo) porque el
   *  filtro genérico de DataClientService solo sabe hacer "contiene"
   *  (ilike %texto%) sobre columnas de texto, nunca una igualdad exacta —
   *  justo lo que un código de barras escaneado necesita. */
  async seleccionarProductoPorCodigo(codigo: string): Promise<void> {
    const token = this.extraerTokenOrdenSaurix(codigo);
    if (token) {
      await this.cargarOrdenPorToken(token);
      return;
    }

    const codigoNormalizado = codigo.trim();
    if (!codigoNormalizado) return;
    const claveCache = codigoNormalizado.toLowerCase();

    let encontrado = this.productoPorCodigoConocido.get(claveCache);
    if (!encontrado) {
      const { data: fila, error } = await this.sb
        .schema('inventario')
        .rpc('fn_cobro_producto_por_codigo', { p_codigo: codigoNormalizado })
        .maybeSingle();
      if (error) {
        this.toast.error('No se pudo buscar el código: ' + error.message);
        return;
      }
      if (!fila) {
        this.toast.advertencia(`No se encontró ningún producto activo con el código "${codigo}".`);
        return;
      }
      encontrado = this.filaProductoACamel(fila as Record<string, unknown>);
      if (this.productoPorCodigoConocido.size >= CobroComponent.TOPE_CACHE_CODIGOS) this.productoPorCodigoConocido.clear();
      this.productoPorCodigoConocido.set(claveCache, encontrado);
    }
    this.productosConocidos.set(encontrado.id, encontrado);
    await this.cargarExistenciaYPrecioPara([encontrado.id]);
    this.agregarProducto(encontrado);
  }

  /** null = no es un QR de orden Saurix (es un código de barras normal,
   *  sigue el camino de siempre). El token son los 32 caracteres hex de
   *  ventas.pedido_tienda.token_publico (ver
   *  ventas.fn_asignar_folio_pedido_tienda()). */
  private extraerTokenOrdenSaurix(codigo: string): string | null {
    const coincidencia = codigo.trim().match(/^SAURIX:ORDER:([0-9a-f]{32})$/i);
    return coincidencia ? coincidencia[1].toLowerCase() : null;
  }

  /** PedidoTiendaService.resolverPorToken() ya viene filtrado por RLS a la
   *  empresa actual (ver su comentario) — un QR de la empresa A escaneado
   *  en la caja de la empresa B simplemente no encuentra nada, nunca
   *  expone ni carga el pedido de otra empresa (sección 23 del plan). */
  private async cargarOrdenPorToken(token: string): Promise<void> {
    const pedido = await this.pedidoTiendaService.resolverPorToken(token);
    if (!pedido) {
      this.toast.advertencia('Ese código QR de orden no corresponde a ningún pedido de esta tienda.');
      return;
    }
    if (pedido.estado !== 'Pendiente') {
      this.toast.advertencia(`La orden ${pedido.folio ?? pedido.id} ya quedó "${pedido.estado}" — ya no se puede cargar.`);
      return;
    }

    // Reclamo atómico (Bloque G, sección 21 del plan): el estado recién
    // leído arriba es solo para un mensaje rápido y amable — quien de
    // verdad decide si esta caja puede tomar la orden es este UPDATE
    // condicionado del lado del servidor (ver
    // PedidoTiendaService.reclamar()), igual que en
    // PedidosTiendaComponent.cargarAVenta()/abrirConfirmar(): nunca se
    // confía solo en lo que ya se tenía cargado en Angular.
    const reclamado = await this.pedidoTiendaService.reclamar(pedido.id);
    if (!reclamado) {
      this.toast.advertencia(`La orden ${pedido.folio ?? pedido.id} ya está siendo atendida en otra caja (o ya cambió de estado).`);
      return;
    }

    try {
      const lineas = await this.pedidoTiendaService.revalidarItems(pedido.id);
      if (lineas.length === 0) {
        this.toast.advertencia('Esa orden no tiene productos que cargar.');
        this.pedidoTiendaService.liberar(pedido.id).catch(() => {});
        return;
      }
      const nombre = pedido.nombreCliente ?? pedido.nombreMostrarEn;
      const etiquetaOrigen = pedido.origen === 'menu_qr' ? 'Menú QR' : 'Tienda en línea';
      const canal = [etiquetaOrigen, pedido.folio, nombre].filter(Boolean).join(' — ');
      await this.recibirCarga({ pedidoId: pedido.id, canal, lineas });
    } catch (e) {
      this.toast.error('No se pudo cargar la orden escaneada: ' + (e instanceof Error ? e.message : 'error desconocido'));
      this.pedidoTiendaService.liberar(pedido.id).catch(() => {});
    }
  }

  // ── 018 · Venta en captura y carga de cotizaciones ─────────────────────
  private duenoBorrador(): string | null {
    const u = this.auth.usuarioActual();
    return u ? `${u.id}:${u.empresaId ?? ''}` : null;
  }

  private armarBorrador(): BorradorCobro {
    return {
      carrito: this.carrito(), pagos: this.pagos(), cliente: this.clienteSeleccionado(), canal: this.canalVenta(), puntos: this.puntosACanjear(),
      listaPrecioId: this.listaPrecioId(), bodegaId: this.bodegaVentaId(), pedidoId: this.pedidoTiendaOrigenId(), cotizacion: this.cotizacionOrigen(),
      clave: this.claveOperacionCobro,
    };
  }

  /** Repone la venta que quedó en captura al salir de Cobro, tal como estaba. */
  private async recuperarBorrador(b: BorradorCobro, enSilencio: boolean): Promise<void> {
    if (b.pedidoId !== null && !(await this.pedidoTiendaService.reclamar(b.pedidoId).catch(() => false))) {
      this.toast.advertencia('El pedido web que tenías en captura ya lo atiende otra caja o cambió de estado.');
      return;
    }
    await this.asegurarProductos(b.carrito.map((i) => i.productoId));
    if (b.cliente) {
      this.clientesConocidos.set(b.cliente.id, b.cliente);
      this.clienteId.set(b.cliente.id);
      this.clienteSeleccionado.set(b.cliente);
    }
    if (b.bodegaId !== null && b.bodegaId !== this.bodegaVentaId() && this.bodegas().some((x) => x.id === b.bodegaId)) {
      this.bodegaVentaId.set(b.bodegaId);
      void this.buscarProductos(true);
    }
    this.listaPrecioId.set(b.listaPrecioId);
    this.canalVenta.set(b.canal);
    this.puntosACanjear.set(b.puntos);
    this.pedidoTiendaOrigenId.set(b.pedidoId);
    this.cotizacionOrigen.set(b.cotizacion);
    // Si la bodega que tenía elegida ya no está activa, el ticket pasa a la que sí se muestra seleccionada.
    this.carrito.set(b.carrito.map((i) => (i.bodegaId !== null ? { ...i, bodegaId: this.bodegaVentaId() } : i)));
    this.pagos.set(b.pagos);
    this.claveOperacionCobro = b.clave;
    if (b.cotizacion) await this.revisarCotizacionOrigen();
    if (!enSilencio) this.toast.info('Recuperamos la venta que tenías en captura.');
  }

  /** Única entrada de «Cargar a venta» y del QR de una orden: nunca borra ni mezcla una venta en captura sin preguntar. */
  private async recibirCarga(carga: CargaVenta): Promise<void> {
    if ('cotizacion' in carga && this.cotizacionOrigen()?.id === carga.cotizacion.id && this.carrito().length > 0) {
      this.toast.info(`La cotización ${carga.cotizacion.folio} ya está cargada en este ticket.`);
      return;
    }
    if (this.carrito().length > 0) {
      this.cargaPorConfirmar.set(carga);
      return;
    }
    await this.cargarOrigen(carga);
  }

  private async cargarOrigen(carga: CargaVenta): Promise<void> {
    try {
      if ('cotizacion' in carga) await this.cargarDesdeCotizacion(carga);
      else await this.cargarDesdePedidoTienda(carga);
    } catch {
      this.restablecerTicket();
      this.toast.error('No se pudo cargar a Cobro. Vuelve a intentarlo; no se registró nada.');
    }
  }

  protected readonly textoCargaPorConfirmar = computed(() => {
    const c = this.cargaPorConfirmar();
    return !c ? '' : 'cotizacion' in c ? `la cotización ${c.cotizacion.folio}` : 'el pedido web';
  });

  protected async reemplazarCaptura(): Promise<void> {
    const carga = this.cargaPorConfirmar();
    this.cargaPorConfirmar.set(null);
    if (!carga) return;
    this.restablecerTicket();
    await this.cargarOrigen(carga);
  }

  protected conservarCaptura(): void {
    const carga = this.cargaPorConfirmar();
    this.cargaPorConfirmar.set(null);
    if (carga && 'pedidoId' in carga) this.pedidoTiendaService.liberar(carga.pedidoId).catch(() => {});
  }

  /** Productos, existencia y precios que falten por conocer, en grupos de 50: una cotización puede traer hasta 500 renglones
   *  y cada respuesta del servidor tiene un tope de 1,000 filas. */
  private async asegurarProductos(ids: (number | null)[]): Promise<void> {
    const faltan = [...new Set(ids.filter((id): id is number => id !== null))].filter((id) => !this.productosConocidos.has(id));
    const grupos: number[][] = [];
    for (let i = 0; i < faltan.length; i += 50) grupos.push(faltan.slice(i, i + 50));
    await Promise.all(
      grupos.map(async (g) => {
        const r = await firstValueFrom(this.data.listarPagina<Producto>('Producto', { id: g }, 0, g.length, undefined, { columnas: COLUMNAS_PRODUCTO_CARGA, conteo: 'ninguno' }));
        for (const p of r.filas) this.productosConocidos.set(p.id, p);
        await this.cargarExistenciaYPrecioPara(r.filas.map((p) => p.id));
      }),
    );
  }

  /** Carga la cotización tal como se guardó: mismos precios, cantidades y descuentos, sin recalcular ni aplicar promociones.
   *  No escribe nada en el servidor. */
  private async cargarDesdeCotizacion({ cotizacion, items }: CargaVentaCotizacion): Promise<void> {
    const [cliente, vendedor] = await Promise.all([
      firstValueFrom(this.data.getById<Cliente>('Cliente', cotizacion.clienteId)),
      this.directorio.listar({ ids: [cotizacion.vendedorUsuarioId] }).then((r) => r[0]?.nombre ?? null).catch(() => null),
      this.asegurarProductos(items.map((i) => i.productoId)),
    ]);
    this.clientesConocidos.set(cliente.id, cliente);
    this.elegirCliente(cliente.id);
    this.canalVenta.set('Cotización');

    const avisos: string[] = [];
    if (cotizacion.fechaVigencia && cotizacion.fechaVigencia < fechaLocalISO()) avisos.push(`La cotización venció el ${formatearFechaDia(cotizacion.fechaVigencia)}.`);
    if (cliente.activo === false) avisos.push(`El cliente ${cliente.nombre} está inactivo.`);
    const lineas: ItemCarrito[] = items.map((i) => {
      const producto = i.productoId !== null ? this.productosConocidos.get(i.productoId) : undefined;
      if (i.productoId !== null && !producto) avisos.push(`${i.descripcion}: ya no se encuentra en Inventario.`);
      else if (producto && producto.activo === false) avisos.push(`${i.descripcion}: el producto está inactivo.`);
      else if (producto && aCentavos(this.precioProducto(producto)) !== aCentavos(i.precioUnitario)) {
        avisos.push(`${i.descripcion}: hoy cuesta ${formatMoneda(this.precioProducto(producto))}; se respeta el precio cotizado de ${formatMoneda(i.precioUnitario)}.`);
      }
      return {
        productoId: i.productoId, descripcion: i.descripcion, cantidad: i.cantidad, precioUnitario: i.precioUnitario, descuentoPct: i.descuentoPct,
        bodegaId: producto && producto.existencia !== null ? this.bodegaVentaId() : null,
      };
    });
    this.cotizacionOrigen.set({
      id: cotizacion.id, folio: cotizacion.folio, cliente: cliente.nombre, total: cotizacion.total, notas: cotizacion.notas,
      vendedorId: cotizacion.vendedorUsuarioId, vendedor, avisos: [...new Set(avisos)], convertidaEn: null,
    });
    this.carrito.set(lineas);
    if (this.faltantes().length > 0 || avisos.length > 0) this.toast.advertencia(`Cotización ${cotizacion.folio} cargada. Revisa los avisos del ticket antes de cobrar.`);
    else this.toast.exito(`Cotización ${cotizacion.folio} cargada. Revisa y cobra normalmente.`);
  }

  /** ¿La cotización del ticket sigue disponible? Se consulta al recuperar una captura y cuando el servidor rechaza el cobro. */
  private async revisarCotizacionOrigen(): Promise<boolean> {
    const origen = this.cotizacionOrigen();
    if (!origen) return true;
    const actual = await firstValueFrom(this.data.getById<Cotizacion>('Cotizacion', origen.id)).catch(() => null);
    if (!actual || actual.estado === 'Vigente') return true;
    if (actual.ventaConvertidaId !== null) {
      const venta = await firstValueFrom(this.data.getById<Venta>('Venta', actual.ventaConvertidaId)).catch(() => null);
      this.cotizacionOrigen.set({ ...origen, convertidaEn: { id: actual.ventaConvertidaId, folio: venta?.folio ?? '' } });
      this.modalPagoAbierto.set(false);
    }
    return false;
  }

  /** Ver el comentario grande de pedidoTiendaOrigenId arriba. Nunca
   *  bloquea nada: cada renglón se agrega tal cual, con el precio YA
   *  revalidado por el servidor (ver PedidoTiendaService.revalidarItems())
   *  — aquí solo se revisa EXISTENCIA (ver existenciaDisponible(), que
   *  depende de bodegaVentaId() y por eso se checa aquí, no en el
   *  servidor) y se avisa, sin impedir cobrar igual.
   *
   *  2026-11: ahora resuelve cualquier productoId que todavía no esté en
   *  productosConocidos (un pedido web puede traer productos que esta
   *  caja nunca buscó/agregó antes) con UNA consulta acotada a esos pocos
   *  ids — nunca con el catálogo completo, que es justo lo que garantizaba
   *  (por descarga total) que `.find()` siempre encontrara el producto en
   *  la versión anterior. */
  private async cargarDesdePedidoTienda(carga: CargaVentaPedidoTienda): Promise<void> {
    this.pedidoTiendaOrigenId.set(carga.pedidoId);
    this.canalVenta.set(carga.canal);

    await this.asegurarProductos(carga.lineas.map((l) => l.productoId));

    const advertencias: string[] = [];
    const nuevasLineas: ItemCarrito[] = carga.lineas.map((linea) => {
      const producto = linea.productoId !== null ? this.productosConocidos.get(linea.productoId) : undefined;
      if (!linea.disponible) {
        advertencias.push(`${linea.descripcion}: ${linea.motivo ?? 'revisar'}`);
      } else if (producto) {
        const disponible = this.existenciaDisponible(producto);
        if (disponible !== null && linea.cantidad > disponible) {
          advertencias.push(`${linea.descripcion}: solo hay ${disponible} disponible(s)`);
        }
      }
      return {
        productoId: linea.productoId,
        descripcion: linea.descripcion,
        cantidad: linea.cantidad,
        precioUnitario: linea.precioUnitario,
        descuentoPct: 0,
        bodegaId: producto && producto.existencia !== null ? this.bodegaVentaId() : null,
      };
    });

    this.carrito.set(nuevasLineas);
    if (advertencias.length > 0) {
      this.toast.advertencia('Pedido cargado — revisa antes de cobrar: ' + advertencias.join(' · '));
    } else {
      this.toast.exito('Pedido cargado al carrito. Revisa y cobra normalmente.');
    }
  }

  // ── Carrito ───────────────────────────────────────────────────────────
  agregarProducto(producto: Producto): void {
    this.productosConocidos.set(producto.id, producto);
    const existente = this.carrito().find((i) => i.productoId === producto.id);
    const cantidadNueva = (existente?.cantidad ?? 0) + 1;

    const disponible = this.existenciaDisponible(producto);
    if (disponible !== null && cantidadNueva > disponible) {
      this.toast.advertencia(`Solo hay ${disponible} disponibles de "${producto.nombre}".`);
      return;
    }

    if (existente) {
      this.carrito.update((lista) => lista.map((i) => (i.productoId === producto.id ? { ...i, cantidad: cantidadNueva } : i)));
      return;
    }

    this.carrito.update((lista) => [
      ...lista,
      {
        productoId: producto.id,
        descripcion: producto.nombre,
        cantidad: 1,
        precioUnitario: this.precioProducto(producto),
        descuentoPct: 0,
        bodegaId: producto.existencia === null ? null : this.bodegaVentaId(),
      },
    ]);
  }

  incrementar(index: number): void {
    const item = this.carrito()[index];
    if (!item) return;
    if (item.productoId !== null) {
      const producto = this.productosConocidos.get(item.productoId) ?? null;
      const disponible = producto ? this.existenciaDisponible(producto) : null;
      if (disponible !== null && item.cantidad + 1 > disponible) {
        this.toast.advertencia('No hay más existencia disponible.');
        return;
      }
    }
    this.carrito.update((lista) => lista.map((i, idx) => (idx === index ? { ...i, cantidad: i.cantidad + 1 } : i)));
  }

  decrementar(index: number): void {
    this.carrito.update((lista) => {
      const item = lista[index];
      if (!item) return lista;
      if (item.cantidad <= 1) return lista.filter((_, idx) => idx !== index);
      return lista.map((i, idx) => (idx === index ? { ...i, cantidad: i.cantidad - 1 } : i));
    });
    this.limpiarOrigenSiCarritoVacio();
  }

  quitarLinea(index: number): void {
    this.carrito.update((lista) => lista.filter((_, idx) => idx !== index));
    this.limpiarOrigenSiCarritoVacio();
  }

  // ── Tarjetas de producto (indicador de cantidad + stepper -/+, Mandato
  // 90.3) -- solo visibles en celular/tablet (ver @media en el .scss); en
  // escritorio la tarjeta sigue siendo la misma de siempre. Todo esto es
  // una capa de LECTURA sobre el carrito -- nunca un segundo estado: si un
  // producto aparece en varias partidas (precio/descuento distinto, ver
  // agregarProducto()), la tarjeta se refiere SIEMPRE a la primera
  // coincidencia por productoId -- la misma que agregarProducto() ya
  // encuentra y modifica -- para no combinar ni mostrar una cantidad que
  // los botones +/- no estarían realmente moviendo. ─────────────────────

  /** Cantidad ya agregada de este producto -- 0 si no está en el carrito. */
  protected cantidadEnTicket(productoId: number): number {
    return this.carrito().find((i) => i.productoId === productoId)?.cantidad ?? 0;
  }

  /** Subtotal de ESA partida (cantidad × precio × (1 - descuento%)) -- misma
   *  fórmula que subtotalCarrito()/descuentoCarrito() de arriba, aplicada a
   *  una sola línea en vez de a todo el carrito. */
  protected subtotalEnTicket(producto: Producto): number {
    const item = this.carrito().find((i) => i.productoId === producto.id);
    if (!item) return 0;
    return redondear(item.cantidad * item.precioUnitario * (1 - item.descuentoPct / 100));
  }

  /** Mismo límite que ya aplica agregarProducto()/incrementar() (nunca se
   *  duplica la regla de negocio, solo se refleja en el botón "+" para que
   *  no quede habilitado a simple vista cuando la siguiente unidad de
   *  todos modos sería rechazada con un toast). */
  protected noHayMasDisponible(producto: Producto): boolean {
    const disponible = this.existenciaDisponible(producto);
    if (disponible === null) return false;
    return this.cantidadEnTicket(producto.id) >= disponible;
  }

  /** Botón "-" de la tarjeta: resuelve el índice de esa misma partida (la
   *  primera con este productoId) y reutiliza decrementar() tal cual --
   *  incluye retirar la partida al llegar a cero, igual que desde el
   *  ticket. */
  protected quitarUnidadDesdeTarjeta(producto: Producto): void {
    const index = this.carrito().findIndex((i) => i.productoId === producto.id);
    if (index === -1) return;
    this.decrementar(index);
  }

  /** Ver el comentario grande de pedidoTiendaOrigenId arriba: si el
   *  cajero vació el carrito que venía de "Cargar a venta" antes de
   *  cobrar, esa vinculación ya no aplica (lo que se cobre después, si
   *  algo, ya no tiene que ver con ese pedido/orden). También suelta el
   *  reclamo (Bloque G, sección 21 del plan) para que OTRA caja pueda
   *  tomar esa orden de inmediato, en vez de esperar los 5 minutos de
   *  caducidad automática del reclamo — best-effort, no bloquea. */
  private limpiarOrigenSiCarritoVacio(): void {
    if (this.carrito().length === 0) {
      this.cotizacionOrigen.set(null);
      const pedidoOrigenId = this.pedidoTiendaOrigenId();
      this.pedidoTiendaOrigenId.set(null);
      if (pedidoOrigenId !== null) this.pedidoTiendaService.liberar(pedidoOrigenId).catch(() => {});
    }
  }

  /** Descuento por renglón (VentaItem.descuentoPct, ver venta.model.ts) —
   *  0-100, se aplica sobre cantidad × precioUnitario de ESE renglón. */
  actualizarDescuento(index: number, valor: string): void {
    const pct = Math.min(100, Math.max(0, Number(valor) || 0));
    this.carrito.update((lista) => lista.map((i, idx) => (idx === index ? { ...i, descuentoPct: pct } : i)));
  }

  /** 91.4.3.12 (H-05): «Cancelar venta» pide confirmar; «Volver» conserva el borrador tal cual. */
  protected readonly confirmandoDescarte = signal(false);

  cancelarVentaActual(): void {
    if (this.carrito().length === 0 && this.pagos().length === 0) return;
    this.confirmandoDescarte.set(true);
  }

  volverAlTicket(): void {
    this.confirmandoDescarte.set(false);
  }

  confirmarDescarteTicket(): void {
    this.confirmandoDescarte.set(false);
    this.restablecerTicket();
    this.ticketMovilAbierto.set(false); // regresa al catálogo en celular, ver Cambio 2
    this.toast.info('Ticket descartado. El siguiente ticket inicia con Público en General.');
  }

  /** 91.4.3.12 (H-05): deja el ticket en sus valores predeterminados — sin productos ni pagos, cliente
   *  genérico (y su lista de precio), sin canal, sin puntos, sin pedido de origen y sin clave de operación
   *  (la siguiente venta usa una clave nueva). Se usa al descartar y después de cada cobro exitoso, para que
   *  el cliente, el canal o el crédito del ticket anterior nunca pasen a la siguiente operación. */
  private restablecerTicket(): void {
    this.carrito.set([]);
    this.pagos.set([]);
    this.puntosACanjear.set(0);
    this.canalVenta.set('');
    this.claveOperacionCobro = null;
    this.modalPagoAbierto.set(false);
    this.limpiarOrigenSiCarritoVacio();
    const generico = this.clienteGenericoId !== null ? this.clientesConocidos.get(this.clienteGenericoId) ?? null : null;
    if (generico) {
      this.clienteId.set(generico.id);
      this.clienteSeleccionado.set(generico);
      this.listaPrecioId.set(generico.listaPrecioPredeterminadaId ?? null);
    }
  }

  // ── Venta simple ───────────────────────────────────────────────────────
  abrirVentaSimple(): void {
    this.cerrarTecladoBuscador(); // PENDIENTE 1 (teclado Android, 2026-11)
    this.ventaSimpleForm.reset({ descripcion: '', monto: 0 });
    this.modalVentaSimpleAbierto.set(true);
  }

  /** Protegida contra doble clic / doble Enter (ver informe, validaciones
   *  de Venta simple): procesandoVentaSimple() deshabilita el botón de
   *  "Agregar" en el template mientras esta función corre. */
  agregarVentaSimple(): void {
    if (this.procesandoVentaSimple()) return;
    if (this.ventaSimpleForm.invalid) {
      this.ventaSimpleForm.markAllAsTouched();
      return;
    }
    this.procesandoVentaSimple.set(true);
    try {
      const valor = this.ventaSimpleForm.getRawValue();
      this.carrito.update((lista) => [
        ...lista,
        { productoId: null, descripcion: valor.descripcion, cantidad: 1, precioUnitario: redondear(valor.monto), descuentoPct: 0, bodegaId: null },
      ]);
      this.modalVentaSimpleAbierto.set(false);
    } finally {
      this.procesandoVentaSimple.set(false);
    }
  }

  // ── Cliente ───────────────────────────────────────────────────────────
  /** Autocomplete remoto para app-select-buscable (ver su comentario de
   *  clase, "MODO REMOTO" — ya usado en Movimientos entre bodegas →
   *  Historial → Producto, no es infraestructura nueva). Busca por
   *  nombre/RFC/teléfono (FILTRO_BUSQUEDA, OR) entre clientes activos,
   *  máximo 10 a la vez (Fase 3, prompt maestro Cobro 2026-11 — antes 20)
   *  — reemplaza la descarga completa de Cliente. "Razón social" no es un
   *  campo separado en Cliente (ver cliente.model.ts: una sola `nombre`
   *  sirve para persona física o moral), así que buscar por `nombre` ya
   *  cubre ese caso. Arrow function (no método normal) porque el
   *  componente hijo invoca esta referencia directamente, sin "this":
   *  debe venir ya enlazada. */
  protected readonly buscarClientesRemoto = async (texto: string): Promise<OpcionBuscable[]> => {
    const filtro: Record<string, unknown> = { activo: true };
    const limpio = texto.trim();
    if (limpio) filtro[FILTRO_BUSQUEDA] = { columnas: ['nombre', 'rfc', 'telefono'], texto: limpio };
    const resultado = await firstValueFrom(this.data.listarPagina<Cliente>('Cliente', filtro, 0, 10, { columna: 'nombre' }));
    for (const c of resultado.filas) this.clientesConocidos.set(c.id, c);
    return resultado.filas.map((c) => ({ valor: c.id, etiqueta: this.etiquetaCliente(c) }));
  };

  private etiquetaCliente(c: Cliente): string {
    // Mandato 91.4: el alta rápida crea clientes sin RFC (opcional en el núcleo) — no mostrar "null".
    return c.esGenerico || !c.rfc ? c.nombre : `${c.nombre} — ${c.rfc}`;
  }

  /** Etiqueta del cliente ya elegido, para que app-select-buscable (en
   *  modo remoto no tiene el catálogo completo para resolverla sola) la
   *  muestre sin tener que volver a buscar. */
  protected readonly etiquetaClienteSeleccionado = computed(() => {
    const c = this.clienteSeleccionado();
    return c ? this.etiquetaCliente(c) : '';
  });

  elegirCliente(id: number | string | null): void {
    const nuevoId = id === null ? null : Number(id);
    this.clienteId.set(nuevoId);
    this.puntosACanjear.set(0); // cambiar de cliente invalida cualquier canje que se tuviera capturado

    const cliente = nuevoId === null ? null : this.clientesConocidos.get(nuevoId) ?? null;
    this.clienteSeleccionado.set(cliente);

    // "Información de venta" del cliente (ver cliente-form-modal.component.ts):
    // su lista de precio predeterminada se preselecciona aquí — sigue siendo
    // un valor por default, el cajero puede cambiarla luego con el selector.
    this.listaPrecioId.set(cliente?.listaPrecioPredeterminadaId ?? null);
  }

  abrirNuevoCliente(): void {
    this.modalClienteAbierto.set(true);
  }

  /** Mandato 91.4: alta rápida común (núcleo central) activa con la bandera moduloClientes. */
  protected readonly moduloClientes = FUNCIONES_SERVIDOR.moduloClientes;

  /** El alta rápida devuelve id/clave/nombre; Cobro trabaja con el modelo de
   *  Ventas (precio, puntos), así que se relee ESE cliente por id (una fila,
   *  vista de compatibilidad ventas.cliente bajo RLS). */
  protected async alSeleccionarAltaRapida(s: ClienteSeleccionado): Promise<void> {
    try {
      const cliente = await firstValueFrom(this.data.getById<Cliente>('Cliente', s.id));
      this.alGuardarCliente(cliente);
      if (s.existente) this.toast.info(`Se seleccionó el cliente existente ${s.clave}.`);
    } catch {
      this.toast.error('El cliente se guardó, pero no se pudo seleccionar. Búscalo por su nombre.');
      this.modalClienteAbierto.set(false);
    }
  }

  alGuardarCliente(cliente: Cliente): void {
    this.clientesConocidos.set(cliente.id, cliente);
    this.clienteId.set(cliente.id);
    this.clienteSeleccionado.set(cliente);
    this.puntosACanjear.set(0);
    this.modalClienteAbierto.set(false);
  }

  /** Clamba la cantidad de puntos a canjear entre 0 y los puntos disponibles del cliente. */
  actualizarPuntosACanjear(valorTexto: string): void {
    const valor = Number(valorTexto);
    const disponibles = this.puntosDisponiblesCliente();
    if (!Number.isFinite(valor) || valor <= 0) {
      this.puntosACanjear.set(0);
      return;
    }
    this.puntosACanjear.set(Math.min(Math.floor(valor), disponibles));
  }

  // ── Cobro ───────────────────────────────────────────────────────────
  async abrirPago(): Promise<void> {
    if (this.carrito().length === 0) {
      this.toast.advertencia('Agrega al menos un producto o una venta simple.');
      return;
    }
    if (this.cotizacionOrigen()?.convertidaEn) return; // 018: ya se vendió; el ticket muestra la venta
    // 018-B: no se cobra lo que no hay en la bodega elegida. El servidor lo valida cuando el producto está dado de alta en esa
    // bodega; si nunca ha estado ahí no tiene contra qué comparar, por eso se detiene aquí, con la existencia recién leída.
    if (this.faltantes().length > 0) {
      await this.refrescarExistencias(this.faltantes().map((f) => f.id));
      const sinExistencia = this.faltantes().findIndex((f) => tieneBodegaAsignada(f.id, this.existenciasBodega()));
      if (sinExistencia >= 0) {
        this.toast.advertencia(`${this.avisosExistencia()[sinExistencia]} Cambia la bodega o ajusta la cantidad.`);
        return;
      }
    }
    this.pagos.set([]);
    this.pagoForm.reset({ metodoPago: 'Efectivo', monto: this.totalConPuntos(), montoRecibido: null });
    this.modalPagoAbierto.set(true);
  }

  agregarPago(): void {
    if (this.pagoForm.invalid) {
      this.pagoForm.markAllAsTouched();
      return;
    }
    const valor = this.pagoForm.getRawValue();
    // 91.4.3.12 (H-01/H-02): todo en centavos enteros, sin tolerancia de $0.01.
    const faltanteC = aCentavos(this.faltantePorPagar());
    const montoC = aCentavos(valor.monto);
    if (montoC <= 0) {
      this.toast.advertencia('Captura un importe mayor a cero.');
      return;
    }
    if (montoC > faltanteC) {
      const excedente = this.formatMoneda((montoC - faltanteC) / 100);
      this.toast.advertencia(
        valor.metodoPago === 'Crédito'
          ? `El crédito no puede rebasar el saldo pendiente (${this.formatMoneda(faltanteC / 100)}). Sobran ${excedente}; un excedente no se convierte en cambio.`
          : `El importe aplicado no puede ser mayor al saldo pendiente (${this.formatMoneda(faltanteC / 100)}). Sobran ${excedente}. Para dar cambio captura el efectivo recibido.`,
      );
      return;
    }
    if (valor.metodoPago === 'Crédito' && this.clienteSeleccionado()?.esGenerico) {
      this.toast.advertencia('Elige un cliente real para vender a crédito — "Público en General" no puede fiar.');
      return;
    }

    const esEfectivo = valor.metodoPago === 'Efectivo';
    // Vacío (null/'') = no se capturó lo recibido (opcional, regla vigente); 0 capturado SÍ cuenta (y es insuficiente).
    const recibidoCapturado = esEfectivo && valor.montoRecibido !== null && (valor.montoRecibido as unknown) !== '';
    const recibidoC = recibidoCapturado ? aCentavos(valor.montoRecibido) : null;
    if (recibidoC !== null && recibidoC < montoC) {
      this.toast.advertencia(
        `El efectivo recibido (${this.formatMoneda(recibidoC / 100)}) no cubre el importe aplicado (${this.formatMoneda(montoC / 100)}): faltan ${this.formatMoneda((montoC - recibidoC) / 100)}. Corrige lo recibido o aplica un importe menor.`,
      );
      return;
    }
    const montoRecibido = recibidoC !== null ? recibidoC / 100 : null;
    const cambio = recibidoC !== null ? (recibidoC - montoC) / 100 : null; // 035: con efectivo capturado, el pago exacto es cambio $0.00; sin capturarlo no hay cambio que mostrar

    this.pagos.update((lista) => [
      ...lista,
      { metodoPago: valor.metodoPago, monto: montoC / 100, montoRecibido, cambio },
    ]);

    const nuevoFaltante = Math.max(0, this.faltantePorPagar());
    this.pagoForm.reset({ metodoPago: 'Efectivo', monto: nuevoFaltante, montoRecibido: null });
  }

  quitarPago(index: number): void {
    this.pagos.update((lista) => lista.filter((_, idx) => idx !== index));
    this.pagoForm.patchValue({ monto: Math.max(0, this.faltantePorPagar()) });
  }

  /** Tarjeta de método de pago (Cambio 6, prompt maestro Ventas→Cobro
   *  2026-11) -- reemplaza el <select> de antes, mismo FormControl. */
  elegirMetodoPago(metodo: MetodoPago): void {
    this.pagoForm.controls.metodoPago.setValue(metodo);
  }

  get montoRecibidoVisible(): boolean {
    return this.pagoForm.controls.metodoPago.value === 'Efectivo';
  }

  cambioEstimado(): number | null {
    const valor = this.pagoForm.getRawValue();
    if (valor.metodoPago !== 'Efectivo' || valor.montoRecibido === null || (valor.montoRecibido as unknown) === '') return null;
    const cambioC = aCentavos(valor.montoRecibido) - aCentavos(valor.monto);
    return cambioC >= 0 ? cambioC / 100 : null; // N-09: el pago exacto muestra «Cambio a entregar: $0.00»
  }

  /** 91.4.3.12 (H-01): cuánto falta por recibir cuando lo capturado en «Efectivo recibido» es menor
   *  que el importe a aplicar (incluye un 0 capturado). null si no aplica. */
  faltanteRecibido(): number | null {
    const valor = this.pagoForm.getRawValue();
    if (valor.metodoPago !== 'Efectivo' || valor.montoRecibido === null || (valor.montoRecibido as unknown) === '') return null;
    const faltaC = aCentavos(valor.monto) - aCentavos(valor.montoRecibido);
    return faltaC > 0 ? faltaC / 100 : null;
  }

  async confirmarCobro(): Promise<void> {
    const turno = this.turno();
    const usuario = this.auth.usuarioActual();
    const clienteId = this.clienteId();
    if (!turno || !usuario || clienteId === null) return;
    if (this.procesandoVenta()) return; // doble clic / Enter repetido: una sola solicitud en curso

    if (!this.cobroCubierto()) {
      const faltante = this.faltantePorPagar();
      this.toast.advertencia(
        faltante > 0
          ? `Falta cubrir ${this.formatMoneda(faltante)} del total de la venta.`
          : `Los pagos rebasan el total por ${this.formatMoneda(-faltante)}. Quita o corrige un pago.`,
      );
      return;
    }

    // Copia "congelada" para el ticket — carrito/pagos se limpian abajo en
    // cuanto la venta queda registrada. idsVendidos se captura AQUÍ (antes
    // de vaciar el carrito) para poder refrescar solo esa existencia
    // después de cobrar (ver abajo).
    const itemsParaTicket: ItemTicket[] = this.carrito().map((i) => ({
      cantidad: i.cantidad,
      descripcion: i.descripcion,
      precioUnitario: i.precioUnitario,
      subtotal: redondear(i.cantidad * i.precioUnitario * (1 - i.descuentoPct / 100)),
    }));
    const pagosParaTicket: PagoTicket[] = this.pagos().map((p) => ({ metodoPago: p.metodoPago, monto: p.monto, cambio: p.cambio }));
    const nombreCliente = this.clienteSeleccionado()?.nombre ?? '';
    // Cambio 10: teléfono/correo congelados para "Enviar por WhatsApp"/
    // "Enviar por correo" del ticket -- mismo criterio que nombreCliente.
    const contactoCliente = { telefono: this.clienteSeleccionado()?.telefono ?? '', correo: this.clienteSeleccionado()?.correo ?? '' };
    const idsVendidos = [...new Set(this.carrito().map((i) => i.productoId).filter((id): id is number => id !== null))];

    // D-37: misma clave mientras el cobro sea idéntico (huella local SOLO para decidir si es el mismo
    // intento; la equivalencia real la valida el servidor y rechaza CLAVE_REUTILIZADA si difiere).
    let claveOperacion: string | null = null;
    if (FUNCIONES_SERVIDOR.ventaIdempotente) {
      const huella = JSON.stringify([turno.id, clienteId, this.pedidoTiendaOrigenId(), this.cotizacionOrigen()?.id ?? null, this.canalVenta(), this.puntosACanjear(), this.carrito(), this.pagos()]);
      if (this.claveOperacionCobro?.huella !== huella) this.claveOperacionCobro = { clave: nuevaClaveOperacion(), huella };
      claveOperacion = this.claveOperacionCobro.clave;
    }

    this.procesandoVenta.set(true);
    try {
      // Cargar a venta desde Pedidos web/Menú QR (ver pedidoTiendaOrigenId
      // arriba) usa ahora ventas.fn_pedido_tienda_cargar_a_venta (Fase 5,
      // 2026-11) en vez del patrón anterior de 2 pasos sueltos
      // (registrar() + PedidoTiendaService.marcarConfirmadoDesdeVenta()):
      // candado + registro de la venta + actualización del pedido quedan
      // TODO en una sola transacción atómica del lado del servidor -- ver
      // VentaService.registrarDesdePedidoTienda(). Una venta SIN pedido de
      // origen (Cobro normal de mostrador) sigue exactamente igual que
      // antes, con registrar().
      const pedidoOrigenId = this.pedidoTiendaOrigenId();
      const lineasVenta = this.carrito().map((i) => ({
        productoId: i.productoId,
        descripcion: i.descripcion,
        cantidad: i.cantidad,
        precioUnitario: i.precioUnitario,
        descuentoPct: i.descuentoPct,
        bodegaId: i.bodegaId,
      }));
      const pagosVenta = this.pagos().map((p) => ({ metodoPago: p.metodoPago, monto: p.monto, montoRecibido: p.montoRecibido, cambio: p.cambio || null })); // al servidor viaja igual que siempre: sin cambio = nulo

      let venta: Venta;
      let creadaEnEstaSolicitud = true;

      if (pedidoOrigenId !== null) {
        const resultado = await this.ventaService.registrarDesdePedidoTienda(pedidoOrigenId, {
          turnoCajaId: turno.id,
          clienteId,
          vendedorUsuarioId: usuario.id,
          notas: null,
          canal: this.canalVenta(),
          lineas: lineasVenta,
          pagos: pagosVenta,
          puntosACanjear: this.puntosACanjear(),
          claveOperacion,
        });
        venta = resultado.venta;
        creadaEnEstaSolicitud = resultado.creadaEnEstaSolicitud;
        // Solo se limpia tras una respuesta exitosa del servidor (igual
        // que antes) -- si la llamada lanza (pedido ya Descartado/
        // Expirado, turno inválido, etc.), el carrito/pedido de origen se
        // quedan intactos para que el cajero pueda ver el error y decidir.
        this.pedidoTiendaOrigenId.set(null);
      } else {
        // 018: con cotización de origen, la venta y la marca «Convertida» van en la MISMA transacción del servidor, que rechaza
        // una segunda conversión. La venta conserva al vendedor que cotizó (comisiones), igual que la conversión anterior.
        const cotizacion = this.cotizacionOrigen();
        venta = await this.ventaService.registrar({
          turnoCajaId: turno.id,
          clienteId,
          vendedorUsuarioId: cotizacion?.vendedorId ?? usuario.id,
          notas: cotizacion ? [`Convertida de cotización ${cotizacion.folio}`, cotizacion.notas?.trim()].filter(Boolean).join(' · ') : null,
          cotizacionId: cotizacion?.id ?? null,
          canal: this.canalVenta(),
          lineas: lineasVenta,
          pagos: pagosVenta,
          puntosACanjear: this.puntosACanjear(),
          claveOperacion,
        });
      }
      this.claveOperacionCobro = null; // éxito: el siguiente cobro usa una clave nueva

      // 91.4.3.12 (H-05): el siguiente ticket arranca con los valores predeterminados (cliente genérico,
      // sin canal, sin puntos ni pagos, clave nueva); el panel de la venta usa los datos ya congelados.
      this.restablecerTicket();
      this.ticketMovilAbierto.set(false); // regresa al catálogo en celular, ver Cambio 2

      if (!creadaEnEstaSolicitud) {
        // Idempotencia (ver registrarDesdePedidoTienda()): este pedido ya
        // había quedado Confirmado ANTES de que esta solicitud llegara al
        // servidor -- otro cajero ya lo cobró primero, o esta misma
        // solicitud se reintentó por un timeout de red. NO es una venta
        // nueva de este cobro -- nunca mostrar el panel "Venta
        // registrada"/ticket como si este cajero la hubiera hecho (sería
        // un falso éxito propio, ver mandato Fase 5 "Identificación de
        // reintentos"). Solo se avisa con el folio real, para
        // trazabilidad, y se corta aquí.
        this.toast.advertencia(
          `Este pedido ya había sido confirmado antes de esta solicitud (folio ${venta.folio}) — probablemente por otro cajero. No se registró una venta nueva.`,
        );
        return;
      }

      // Confirmación única (Cambio 7, prompt maestro Ventas→Cobro 2026-11):
      // antes aquí se mostraba un toast Y el panel ventaRecienCobrada de
      // abajo, los dos a la vez. El panel por sí solo ya cubre folio,
      // total, cambio y estado -- el toast quedó eliminado.

      this.ventaRecienCobrada.set(venta);
      this.clienteRecienCobrado.set(nombreCliente);
      this.contactoClienteRecienCobrado.set(contactoCliente);
      this.itemsTicket.set(itemsParaTicket);
      this.pagosTicket.set(pagosParaTicket);

      // Refresca SOLO la existencia de los productos que acaban de
      // venderse (para que el grid refleje lo recién vendido) — nunca
      // ExistenciaBodega completa. El folio del siguiente ticket ya no
      // necesita ninguna petición: viene directo de venta.folio, que ya
      // regresó fn_venta_registrar() del lado del servidor.
      if (idsVendidos.length > 0) {
        const existencias = await firstValueFrom(
          this.data.listarPagina<ExistenciaBodega>('ExistenciaBodega', { productoId: idsVendidos }, 0, idsVendidos.length * TOPE_FILAS_POR_PRODUCTO),
        );
        this.existenciasBodega.update((lista) => [
          ...lista.filter((e) => !idsVendidos.includes(e.productoId)),
          ...existencias.filas,
        ]);
      }
      this.proximoFolio.set(folioSugeridoDespuesDe(venta.folio));
    } catch (error) {
      // D-37: resultado incierto → mensaje claro; el carrito y la clave se conservan para reintentar.
      if (error instanceof ResultadoInciertoError) {
        this.toast.advertencia(error.message);
        return;
      }
      // 91.4.3.12: un rechazo del servidor (o cualquier otro error) se muestra al cajero; antes solo
      // quedaba en la consola. El carrito, los pagos y la clave de operación se conservan para corregir.
      // 018: otra caja (o un intento anterior cuya respuesta se perdió) ya convirtió esta cotización: se muestra esa venta.
      if (this.cotizacionOrigen() && !(await this.revisarCotizacionOrigen())) {
        const folio = this.cotizacionOrigen()?.convertidaEn?.folio;
        this.toast.advertencia(folio ? `Esta cotización ya fue convertida en la venta ${folio}. No se registró otra venta.` : 'Esta cotización ya no está vigente. No se registró la venta.');
        return;
      }
      this.toast.error(error instanceof Error ? error.message : 'No se pudo registrar la venta.');
      if (error instanceof RechazoVentaError && error.codigo === 'EXISTENCIA_INSUFICIENTE') {
        await this.refrescarExistencias(idsVendidos);
      }
    } finally {
      this.procesandoVenta.set(false);
    }
  }

  /** Nombre del cajero actual — ver ventaRecienCobrada(), usado en el
   *  ticket impreso justo después de cobrar. */
  private nombreCajeroActual(): string {
    const usuario = this.auth.usuarioActual();
    return usuario ? nombreCompletoUsuario(usuario) : '';
  }

  /** Datos congelados del ticket de ESTA venta, en el formato que comparten
   *  construirTicketHtml()/mensajeTicketTexto()/generarTicketPdfBlob() --
   *  un solo lugar donde se arma, lo usan imprimirTicketRecien(),
   *  compartirTicketWhatsapp(), accionPdfTicket() y enviarTicketCorreo()
   *  (Cambios 8 y 10) para no repetir este objeto 4 veces. */
  private datosTicket(): DatosTicket | null {
    const venta = this.ventaRecienCobrada();
    if (!venta) return null;
    return {
      venta,
      items: this.itemsTicket(),
      pagos: this.pagosTicket(),
      clienteNombre: this.clienteRecienCobrado(),
      cajeroNombre: this.nombreCajeroActual(),
    };
  }

  /** Cambio 8: elegir 58mm/80mm/carta -- se recuerda en localStorage para
   *  la próxima venta (ver CobroComponent.leerFormatoTicketGuardado()). */
  elegirFormatoTicket(formato: FormatoTicket): void {
    this.formatoTicket.set(formato);
    try {
      localStorage.setItem(CobroComponent.CLAVE_FORMATO_TICKET, formato);
    } catch {
      // no crítico -- ver comentario del signal formatoTicket.
    }
  }

  imprimirTicketRecien(): void {
    const datos = this.datosTicket();
    if (!datos) return;

    const formato = this.formatoTicket();
    const cuerpo = construirTicketHtml(datos);
    try {
      imprimirHtml(`Ticket ${datos.venta.folio}`, cuerpo, estiloTicket(formato), anchoPxTicket(formato));
    } catch {
      this.toast.error('No se pudo preparar la impresión del ticket.');
    }
  }

  /** Fase 6 (2026-11, "optimización de Tickets: WhatsApp, correo e
   *  impresión"): este botón ahora SIEMPRE usa el enlace oficial
   *  wa.me/api.whatsapp.com -- nunca la Web Share API nativa. Antes se
   *  intentaba primero navigator.share(), que en escritorio (Windows en
   *  particular, confirmado en la auditoría de esta fase) abre el
   *  selector de aplicaciones del sistema en vez de WhatsApp directo --
   *  justo el problema que se pidió corregir. Compartir el PDF como
   *  archivo es ahora una acción SEPARADA e independiente (ver
   *  accionPdfTicket() más abajo) -- este botón nunca intenta adjuntar
   *  nada, para no prometer un adjunto que WhatsApp no garantiza recibir
   *  por este medio. Mensaje breve (no el ticket completo línea por
   *  línea -- eso sigue siendo el cuerpo del correo, ver
   *  enviarTicketCorreo()). Si el cliente de esta venta tiene un
   *  teléfono capturado con pinta de válido (10-15 dígitos, sin el signo
   *  '+' que wa.me no acepta) se usa directo; si no, se abre wa.me sin
   *  número para que el cajero elija el contacto a mano. */
  compartirTicketWhatsapp(): void {
    const datos = this.datosTicket();
    if (!datos) return;

    const mensaje = mensajeWhatsappBreve(datos);
    const soloDigitos = this.contactoClienteRecienCobrado().telefono.replace(/\D/g, '');
    const telefono = telefonoEsValido(soloDigitos) ? soloDigitos : '';

    const destino = telefono ? `https://wa.me/${telefono}` : 'https://wa.me/';
    const ventana = window.open(`${destino}?text=${encodeURIComponent(mensaje)}`, '_blank');
    if (!ventana) {
      this.toast.advertencia('El navegador bloqueó la ventana de WhatsApp. Permite ventanas emergentes para este sitio e intenta de nuevo.');
      return;
    }
    this.toast.info('Se abrió WhatsApp con el ticket listo para enviar.');
  }

  /** Fase 6 (2026-11): "📄 PDF" -- acción INDEPENDIENTE del botón de
   *  WhatsApp de arriba (que ya nunca depende de esto para funcionar).
   *  Intenta primero compartir el ARCHIVO con las capacidades nativas
   *  del dispositivo (Web Share API con archivos -- normalmente solo
   *  celular/Android, "conservar esa capacidad como opción
   *  independiente" según el mandato de esta fase); si el navegador no
   *  lo soporta (la mayoría de escritorio) o el cajero cancela el panel
   *  del sistema, cae a la descarga directa de siempre. Si SÍ se
   *  comparte, puede terminar en WhatsApp, Drive, Bluetooth, lo que el
   *  cajero elija -- nunca se afirma automáticamente que "se envió",
   *  solo que se compartió/descargó. */
  async accionPdfTicket(): Promise<void> {
    const datos = this.datosTicket();
    if (!datos) return;

    let blob: Blob;
    try {
      blob = generarTicketPdfBlob(datos, this.formatoTicket());
    } catch {
      this.toast.error('No se pudo generar el PDF del ticket.');
      return;
    }

    const archivo = new File([blob], `ticket-${datos.venta.folio}.pdf`, { type: 'application/pdf' });
    if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [archivo] })) {
      try {
        await navigator.share({ files: [archivo], title: `Ticket ${datos.venta.folio}` });
        this.toast.exito('PDF compartido.');
        return;
      } catch (error) {
        // AbortError = el cajero cerró el panel de compartir -- avisar y
        // NO caer a la descarga (decidió no compartir, no "descargar en
        // su lugar" sin que lo pidiera).
        if (error instanceof Error && error.name === 'AbortError') {
          this.toast.info('Se canceló compartir el PDF.');
          return;
        }
        // Cualquier otro error (poco común) sí cae a la descarga de abajo.
      }
    }

    this.descargarBlobTicketPdf(blob, datos.venta.folio);
  }

  /** Descarga directa del blob ya generado -- usado como único camino en
   *  escritorio (sin Web Share de archivos) y como respaldo si
   *  accionPdfTicket() no pudo compartir por un error distinto de que el
   *  cajero cancelara. */
  private descargarBlobTicketPdf(blob: Blob, folio: string): void {
    try {
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = `ticket-${folio}.pdf`;
      enlace.click();
      URL.revokeObjectURL(url);
      this.toast.exito('PDF descargado.');
    } catch {
      this.toast.error('No se pudo descargar el PDF del ticket.');
    }
  }

  /** Cambio 10 -- "enviar por correo": Saurix NO tiene (todavía) ningún
   *  servicio de correo transaccional configurado (se auditó el proyecto
   *  completo: sin Resend/SendGrid/SMTP ni función de servidor para esto
   *  -- ver el reporte de esta fase). Mandar un correo de verdad, ya
   *  entregado, requeriría dar de alta ese servicio -- no es algo que se
   *  pueda simular aquí sin que parezca que "ya se envió" cuando no es
   *  cierto. Lo que SÍ se puede hacer honestamente con solo el navegador
   *  es abrir el cliente de correo del propio cajero (mailto:) con el
   *  asunto/cuerpo ya listos -- igual de "manual" que el enlace wa.me de
   *  arriba, el cajero sigue siendo quien aprieta Enviar. mailto: no puede
   *  adjuntar archivos por código: si se quiere mandar el PDF, hay que
   *  adjuntarlo a mano (ver accionPdfTicket()) -- el toast de abajo lo
   *  deja claro, nunca se afirma que el correo ya salió.
   *
   *  Fase 6 (2026-11): el correo del cliente se revalida aquí
   *  (correoEsValido()) antes de precompletarlo como destinatario -- un
   *  valor claramente inválido (dato viejo, importado) se trata igual
   *  que "sin correo": se abre el cliente de correo sin destinatario. */
  enviarTicketCorreo(): void {
    const datos = this.datosTicket();
    if (!datos) return;

    const correoCliente = this.contactoClienteRecienCobrado().correo.trim();
    const destinatario = correoEsValido(correoCliente) ? encodeURIComponent(correoCliente) : '';
    const asunto = encodeURIComponent(`Ticket ${datos.venta.folio} — Saurix`);
    const cuerpo = encodeURIComponent(mensajeTicketTexto(datos));

    window.open(`mailto:${destinatario}?subject=${asunto}&body=${cuerpo}`, '_blank');
    this.toast.info('Se abrió tu programa de correo con el ticket listo para enviar. Si quieres adjuntar el PDF, descárgalo primero y agrégalo a mano.');
  }

  cerrarPanelVentaRegistrada(): void {
    this.ventaRecienCobrada.set(null);
  }

  // ── Helper interno para fn_cobro_producto_por_codigo (ver arriba) ──────
  private filaProductoACamel(fila: Record<string, unknown>): Producto {
    return {
      id: fila['id'] as number,
      nombre: fila['nombre'] as string,
      codigo: (fila['codigo'] as string | null) ?? null,
      categoriaProductoId: fila['categoria_producto_id'] as number,
      unidadMedidaId: fila['unidad_medida_id'] as number,
      descripcion: (fila['descripcion'] as string | null) ?? null,
      costo: fila['costo'] as number,
      precioUnitario: fila['precio_unitario'] as number,
      existencia: (fila['existencia'] as number | null) ?? null,
      nivelMinimo: (fila['nivel_minimo'] as number | null) ?? null,
      nivelMaximo: (fila['nivel_maximo'] as number | null) ?? null,
      proveedorId: (fila['proveedor_id'] as number | null) ?? null,
      unidadCompraId: (fila['unidad_compra_id'] as number | null) ?? null,
      manejaLotes: fila['maneja_lotes'] as boolean,
      factorConversionCompra: (fila['factor_conversion_compra'] as number | null) ?? null,
      foto: (fila['foto'] as string | undefined) ?? undefined,
      destacado: fila['destacado'] as boolean,
      activo: fila['activo'] as boolean,
    };
  }
}
