import { ChangeDetectionStrategy, Component, ElementRef, HostListener, Injector, OnDestroy, OnInit, afterNextRender, computed, effect, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { Meta, Title } from '@angular/platform-browser';
import QRCode from 'qrcode';
import { TiendaPublicaService } from '../tienda-publica.service';
import {
  CategoriaTienda,
  ConfiguracionTienda,
  CursorCatalogoTienda,
  EmpresaTienda,
  LineaCarritoTienda,
  ModalidadEntregaTienda,
  ModoTienda,
  ProductoTienda,
  VariantePlataformaTienda,
} from '../tienda.model';
import { OrdenCatalogoTienda } from '../tienda-publica.service';

/** Selección en curso dentro del modal de un producto: por cada grupo de
 *  opciones, los id de valor marcados (radio = 1 elemento, checkbox =
 *  varios). Vive solo mientras el modal está abierto. */
type SeleccionOpciones = Record<number, number[]>;

/** Nombres largos de los 7 días, en el mismo orden que Date.getDay() (0 =
 *  domingo) — para armar el texto "Cerrado · abre el martes a las…". */
const NOMBRES_DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** Distancia en línea recta entre 2 puntos (fórmula de Haversine, km) — NO
 *  es distancia real por calles (eso necesitaría contratar un servicio
 *  externo tipo Google Maps), pero alcanza para estimar un envío sin
 *  depender de ninguna cuenta/llave de API. */
function distanciaKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const radianes = Math.PI / 180;
  const dLat = (lat2 - lat1) * radianes;
  const dLng = (lng2 - lng1) * radianes;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * radianes) * Math.cos(lat2 * radianes) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** metodosPago es texto libre (lo captura la empresa en Seguridad →
 *  Empresas, sin catálogo cerrado — ver 32_tienda_horario_pago_minimo.sql),
 *  así que el icono se adivina por palabras clave en vez de un catálogo
 *  fijo de opciones. Si no coincide con ninguna, se muestra sin icono (solo
 *  el texto tal cual lo escribió la empresa). */
function calcularIconoMetodoPago(metodo: string): string {
  const texto = metodo
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (texto.includes('efectivo')) return '💵';
  if (texto.includes('tarjeta') || texto.includes('credito') || texto.includes('debito')) return '💳';
  if (texto.includes('transfer') || texto.includes('deposito') || texto.includes('spei')) return '🏦';
  if (texto.includes('paypal')) return '🅿️';
  if (texto.includes('mercado pago') || texto.includes('mercadopago')) return '🅼';
  return '🏷️';
}

@Component({
  selector: 'app-catalogo-tienda',
  standalone: true,
  imports: [RouterLink, ReactiveFormsModule, DecimalPipe, NgTemplateOutlet],
  templateUrl: './catalogo-tienda.component.html',
  styleUrls: ['./catalogo-tienda.component.scss', './ventanas-tienda.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Estabilización 005: el color de marca se define en la raíz para que lo hereden también el encabezado, el panel del
  // pedido, la barra inferior y los modales (antes solo lo recibía el catálogo y el resto quedaba en el azul por omisión).
  host: {
    class: 'tienda-raiz',
    '[style.--color-primario]': 'config()?.empresa?.colorAcento || null',
    '[style.--color-texto-banner]': 'config()?.empresa?.colorTextoBanner || null',
  },
})
export class CatalogoTiendaComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly tiendaService = inject(TiendaPublicaService);
  private readonly fb = inject(FormBuilder);
  private readonly titleService = inject(Title);
  private readonly metaService = inject(Meta);
  private readonly injector = inject(Injector);

  // Elementos de <head> que esta pantalla agrega para "Agregar a pantalla de
  // inicio" (ver actualizarAccesoDirecto()) — se quitan en ngOnDestroy() para
  // no dejarle su manifest/ícono a otra pantalla de la app.
  private linkManifest: HTMLLinkElement | null = null;
  private linkIcono: HTMLLinkElement | null = null;
  private urlManifestAnterior: string | null = null;

  protected readonly cargando = signal(true);
  protected readonly error = signal<string | null>(null);
  /** Config de la tienda (ver fn_tienda_detalle/tienda_detalle) — NO trae
   *  el catálogo, que se carga aparte y paginado (ver productos() abajo),
   *  desde la homologación de rendimiento de 2026-10. */
  protected readonly config = signal<ConfiguracionTienda | null>(null);
  /** Búsqueda APLICADA (la que se mandó al servidor). El texto que se está escribiendo vive en textoBusqueda():
   *  teclear nunca consulta; solo «Buscar» o Enter (estabilización 005). */
  protected readonly busqueda = signal('');
  protected readonly textoBusqueda = signal('');
  /** Total de coincidencias que informa el servidor en la primera página (null = no lo informa). */
  protected readonly totalResultados = signal<{ total: number; tope: boolean } | null>(null);
  protected readonly textoResultados = computed(() => {
    const n = this.productos().length;
    const t = this.totalResultados();
    const cantidad = t ? (t.tope ? `Más de ${t.total.toLocaleString('es-MX')}` : t.total.toLocaleString('es-MX')) : this.hayMasProductos() ? `Más de ${n}` : String(n);
    return `${cantidad} ${cantidad === '1' ? 'resultado' : 'resultados'} para «${this.busqueda()}»`;
  });
  /** El buscador tiene el foco: en celular se oculta la barra inferior para no quedar encima del teclado. */
  protected readonly buscadorEnfocado = signal(false);

  // ── Encabezado fijo (estabilización 005): su alto real se mide (ResizeObserver) y se publica como variables CSS para
  //    colocar el panel del pedido y el inicio de los resultados sin encimarse. ──
  private readonly raiz = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly encabezado = viewChild<ElementRef<HTMLElement>>('encabezado');
  private readonly filaMarca = viewChild<ElementRef<HTMLElement>>('filaMarca');
  private readonly filaCategorias = viewChild<ElementRef<HTMLElement>>('filaCategorias');
  protected readonly categoriasDesbordan = signal(false);
  private observadorEncabezado: ResizeObserver | null = null;
  private readonly medirEncabezado = effect(() => {
    const el = this.encabezado()?.nativeElement;
    const marca = this.filaMarca()?.nativeElement;
    const chips = this.filaCategorias()?.nativeElement;
    this.observadorEncabezado?.disconnect();
    if (!el || typeof ResizeObserver === 'undefined') return;
    const medir = () => {
      this.raiz.style.setProperty('--alto-encabezado', `${el.offsetHeight}px`);
      this.raiz.style.setProperty('--alto-marca', `${marca?.offsetHeight ?? 0}px`);
      this.categoriasDesbordan.set(!!chips && chips.scrollWidth > chips.clientWidth + 2);
    };
    this.observadorEncabezado = new ResizeObserver(medir);
    this.observadorEncabezado.observe(el);
    if (chips) this.observadorEncabezado.observe(chips);
    medir();
  });

  /** Con el pedido abierto a pantalla completa, el catálogo de atrás conserva su posición y no se desplaza. */
  private readonly bloquearFondo = effect(() => {
    document.documentElement.style.overflowY = this.carritoAbierto() ? 'hidden' : '';
  });

  // ── Catálogo paginado (fn_catalogo_tienda_pagina) — ver cargarPrimeraPagina()/
  //    cargarMas() más abajo. productos() acumula TODAS las páginas ya
  //    pedidas en esta sesión de navegación (24 → "Cargar más" → 48 → …);
  //    PostgreSQL nunca repite una página ya traída, solo entrega la
  //    siguiente según el cursor. ──────────────────────────────────────
  protected readonly productos = signal<ProductoTienda[]>([]);
  /** true SOLO mientras se pide una página nueva por búsqueda/categoría/
   *  orden (no la inicial, que ya cubre cargando() de arriba, ni "cargar
   *  más", que tiene su propio cargandoMas()) — para no tapar la
   *  cuadrícula ya cargada con el aviso de "sin resultados" mientras la
   *  respuesta todavía viene en camino. */
  protected readonly cargandoCatalogo = signal(false);
  protected readonly cargandoMas = signal(false);
  protected readonly hayMasProductos = signal(true);
  protected readonly errorCatalogo = signal<string | null>(null);
  private cursorCatalogo: CursorCatalogoTienda | null = null;
  /** Igual patrón que secuenciaListado en Kardex/Lotes/Órdenes de compra:
   *  una respuesta vieja (de una búsqueda/categoría/orden ya abandonados)
   *  nunca sobrescribe el resultado de la más reciente. */
  private secuenciaCatalogo = 0;

  /** Categorías (chips) — consulta chica aparte (fn_tienda_categorias), NO
   *  derivada del catálogo cargado (ver sección K de la homologación). */
  protected readonly categoriasDisponibles = signal<CategoriaTienda[]>([]);
  /** Carrusel "⭐ Destacados" — consulta chica aparte (fn_tienda_destacados),
   *  acotada del lado del servidor, independiente de qué páginas del
   *  catálogo normal se hayan cargado. */
  protected readonly productosDestacados = signal<ProductoTienda[]>([]);

  /** Foto de fondo del HERO (rediseño visual) — se reutiliza la PRIMERA
   *  foto que ya haya llegado al navegador entre los destacados o el
   *  catálogo normal (cero peticiones nuevas de DATOS; el navegador sí
   *  descarga esa imagen una vez, como recurso visual legítimo del hero —
   *  ver mandato de rediseño visual, sección 6/37, y addendum "imagen de
   *  portada"). Solo depende de lo que la empresa configuró en Empresas
   *  (campo imagenPortada): si no configuró ninguna, YA NO se deriva de la
   *  foto de un producto cualquiera (podía salir recortada/con zoom raro
   *  si la foto no era panorámica) — en su lugar el .scss cae directo al
   *  degradado liso con el color de marca (.tienda-hero-sin-foto, usa
   *  --store-primary/--store-primary-dark, derivados de colorAcento). */
  protected readonly heroImagenUrl = computed(() => this.config()?.empresa.imagenPortada ?? null);
  /** Mandato 90.3 (corrección de portada): guarda la URL que falló al
   *  cargar (nunca un booleano simple) para que, si imagenPortada cambia a
   *  otra URL distinta más adelante, no quede arrastrado un "fallo"
   *  viejo que ya no aplica. Sin ningún reintento: el navegador dispara
   *  (error) una sola vez por intento de carga y aquí solo se registra,
   *  nunca se vuelve a asignar el [src] para forzar una nueva descarga. */
  protected readonly heroImagenFallo = signal<string | null>(null);
  /** Estabilización 001: portada a mostrar (null si no hay o si falló su carga → degradado de marca). */
  protected readonly heroFotoVisible = computed(() => {
    const foto = this.heroImagenUrl();
    return foto && this.heroImagenFallo() !== foto ? foto : null;
  });
  /** Estabilización 001: la empresa decide si el nombre y la descripción se muestran en la portada.
   *  Sin configurar (o servidor sin el script 180) se muestran, como hasta ahora. */
  protected readonly mostrarNombrePortada = computed(() => this.config()?.empresa.portadaMostrarNombre !== false);
  protected readonly mostrarDescripcionPortada = computed(() => this.config()?.empresa.portadaMostrarDescripcion !== false);
  /** Cuadrícula (tarjetas) o lista (renglones compactos) — se recuerda por
   *  navegador (localStorage) para que no se tenga que elegir cada visita;
   *  si no está disponible (modo privado, etc.) simplemente no se recuerda. */
  protected readonly vistaLista = signal(this.leerVistaGuardada());
  /** Agrupar las secciones del catálogo por categoría (como siempre) o por
   *  precio — igual que vistaLista(), es un interruptor tipo lista/cuadrícula
   *  y también se recuerda por navegador. */
  protected readonly agruparPorPrecio = signal(this.leerAgrupacionGuardada());

  protected readonly carrito = signal<LineaCarritoTienda[]>([]);
  protected readonly carritoAbierto = signal(false);

  /** true = pantalla de escritorio (≥1024px): el panel de Mi Orden se
   *  queda SIEMPRE visible como columna lateral en vez de ser un overlay
   *  que hay que abrir con un botón (ver mandato de rediseño visual,
   *  sección 13). Es el ÚNICO cambio de TypeScript que necesita el
   *  rediseño visual para este panel — el resto es puro CSS Grid (ver
   *  .tienda-catalogo-con-panel-fijo en el .scss) — justificado porque
   *  @if es una directiva estructural (quita el elemento del DOM) y
   *  ninguna media query de CSS puede, por sí sola, hacer que vuelva a
   *  aparecer. Se actualiza con un listener de matchMedia (ver ngOnInit/
   *  ngOnDestroy), no se vuelve a calcular en cada resize a mano. */
  protected readonly panelFijo = signal(false);
  private mediaQueryPanelFijo: MediaQueryList | null = null;
  private readonly onCambioPanelFijo = (e: MediaQueryListEvent) => this.panelFijo.set(e.matches);

  // ── Modal de "elige tus opciones" (al estilo combo de cine) ──────────
  protected readonly productoEnModal = signal<ProductoTienda | null>(null);
  protected readonly seleccionModal = signal<SeleccionOpciones>({});
  protected readonly cantidadModal = signal(1);

  // ── Modal de "enviar pedido" (datos del cliente antes del WhatsApp/correo) ──
  //    Internamente son 3 PASOS visuales (datos → entrega → revisar) sobre
  //    el MISMO modal/form de siempre — no cambia nada de la lógica de
  //    envío, solo el orden en que se muestran los campos (ver
  //    siguientePaso()/pasoAnterior() más abajo). El panel del carrito
  //    (más arriba en el HTML) funciona como el paso implícito "Tu pedido".
  protected readonly modalEnviarAbierto = signal(false);
  protected readonly pasoModal = signal<'datos' | 'entrega' | 'revisar'>('datos');
  protected readonly formCliente = this.fb.nonNullable.group({
    nombre: ['', [Validators.required, Validators.maxLength(80)]],
    telefono: ['', [Validators.required, Validators.maxLength(30), validarTelefonoMexico]],
    notas: ['', [Validators.maxLength(300)]],
    /** 91.4.3.12 (H-11): dirección o referencias escritas, para entregar aunque no se comparta el GPS. Opcional. */
    direccion: ['', [Validators.maxLength(200)]],
  });

  /** D-H11 (91.4.3.13): señal del texto de dirección (para que las validaciones reaccionen al escribir). */
  protected readonly textoDireccion = signal('');
  /** D-H11: entrega a domicilio, sin ubicación GPS válida y sin dirección escrita → no se puede avanzar.
   *  En recolección nunca se exige dirección ni GPS. */
  protected readonly faltaDireccionEntrega = computed(() => {
    if (!this.entregaADomicilio()) return false;
    return !this.ubicacion() && this.textoDireccion().trim().length === 0;
  });

  /** 91.4.3.12 (H-11): el negocio entrega a domicilio. 016: cuando el cliente manda a su propio repartidor, el pedido se
   *  recoge en la sucursal, así que tampoco se pide dirección ni ubicación. */
  protected readonly entregaADomicilio = computed(() => {
    const m = this.modalidadEntrega();
    return m === 'envio_propio' || (m === 'plataforma' && this.variantePlataforma() !== 'cliente') || (m === null && this.modalidadesDisponibles().length === 0);
  });

  // ── Ubicación por GPS (reemplaza un campo de dirección escrita a mano:
  //    el cliente comparte su posición real y se manda como link de Maps
  //    en el mensaje) — opcional, no bloquea el envío si la niega o falla. ──
  protected readonly ubicacion = signal<{ lat: number; lng: number } | null>(null);
  protected readonly obteniendoUbicacion = signal(false);
  protected readonly ubicacionError = signal<string | null>(null);
  /** 016: cada solicitud lleva su número; al avanzar, cerrar, quitar o cambiar de modalidad deja de valer, para que una
   *  respuesta tardía del GPS no cambie lo que el cliente ya decidió. */
  private secuenciaUbicacion = 0;

  // ── Compartir (copiar link / código QR) ──────────────────────────────
  protected readonly modalCompartirAbierto = signal(false);
  protected readonly linkCopiado = signal(false);

  // ── "Volver a pedir lo mismo" — el último pedido enviado desde este
  //    navegador en ESTA tienda, guardado en localStorage (sin cuenta, ver
  //    guardarUltimoPedido()/volverAPedir()). ──────────────────────────
  protected readonly ultimoPedidoDisponible = signal(false);

  // ── Ver imagen grande (botón "+" sobre la foto del producto). ────────
  protected readonly imagenAmpliada = signal<string | null>(null);
  private respaldoAmpliada: string | null = null;

  // ── 057: una foto que no carga (dañada o reemplazada mientras la tienda estaba abierta) deja el icono 📦 en todos los
  //    lugares donde se usa y no se vuelve a pedir, para no llenar la consola de errores. ──
  private readonly fotosFallidas = signal<ReadonlySet<string>>(new Set());
  protected fotoVisible(url: string | null | undefined): string | null { return url && !this.fotosFallidas().has(url) ? url : null; }
  protected fotoFallida(url: string): void { if (!this.fotosFallidas().has(url)) this.fotosFallidas.update((s) => new Set(s).add(url)); }
  protected fotoAmpliadaFallida(url: string): void {
    this.fotoFallida(url);
    this.imagenAmpliada.set(this.fotoVisible(this.respaldoAmpliada)); // la miniatura, si esa sí carga
  }

  // ── Pulso del botón del carrito al agregar algo (micro-interacción) —
  //    se enciende en dispararPulsoCarrito() y se apaga solo medio segundo
  //    después; ver agregarLineaAlCarrito() y cambiarCantidadProducto(). ──
  protected readonly pulsoCarrito = signal(false);

  private dispararPulsoCarrito(): void {
    this.pulsoCarrito.set(false);
    setTimeout(() => this.pulsoCarrito.set(true));
    setTimeout(() => this.pulsoCarrito.set(false), 500);
  }

  // ── Confeti al mandar el pedido por WhatsApp (ver enviarPorWhatsapp()) ──
  //    Fijo (no aleatorio) para que sea el mismo array de siempre — nomás
  //    la posición/retraso de cada pieza varía por CSS (nth-child). ──────
  protected readonly confetiPiezas = ['🎉', '🎊', '✨', '🎉', '🎊', '✨', '🎉', '🎊'];
  protected readonly confetiVisible = signal(false);

  private mostrarConfeti(): void {
    this.confetiVisible.set(true);
    setTimeout(() => this.confetiVisible.set(false), 1800);
  }

  // ── Mensaje de "pedido listo" justo al abrir WhatsApp — deja clarísimo
  //    que mandar el mensaje NO equivale a que el negocio ya lo aceptó
  //    (ver el texto exacto en enviarPorWhatsapp()). Se apaga solo. ──────
  protected readonly mensajeExitoEnvio = signal<string | null>(null);

  private mostrarExitoEnvio(texto: string): void {
    this.mensajeExitoEnvio.set(texto);
    setTimeout(() => this.mensajeExitoEnvio.set(null), 4500);
  }

  // ── "Mostrar en caja" (modo 'menu_orden' — Bloque C) ──────────────────
  //    Modal independiente del de 'pedidos_online' (modalEnviarAbierto/
  //    pasoModal): aquí NO hay datos de entrega/GPS/WhatsApp, solo un
  //    nombre opcional y, al confirmar, la creación de la orden en el
  //    servidor (seguridad.crear_orden_menu_qr) — el servidor reconstruye
  //    el precio/total de forma autoritativa, nunca se manda el total ya
  //    calculado en el navegador (sección 30 del plan). No es una venta:
  //    no descuenta inventario ni genera un pedido en línea. ─────────────
  protected readonly modalMenuQrAbierto = signal(false);
  protected readonly pasoMenuQr = signal<'nombre' | 'creando' | 'resultado' | 'error'>('nombre');
  protected readonly nombreMenuQr = signal('');
  protected readonly errorMenuQr = signal<string | null>(null);
  protected readonly resultadoMenuQr = signal<{
    folio: string;
    articulos: number;
    total: number;
    qrDataUrl: string;
  } | null>(null);

  /** Mensajes amigables por código de error del RPC — el código tal cual
   *  lo manda el servidor nunca se muestra directo al cliente. */
  private static readonly MENSAJES_ERROR_MENU_QR: Record<string, string> = {
    tienda_no_encontrada: 'No pudimos encontrar esta tienda. Actualiza la página e intenta de nuevo.',
    modo_no_disponible: 'Esta tienda no tiene disponible "Mostrar en caja" en este momento.',
    orden_vacia: 'Tu orden está vacía.',
    item_invalido: 'Hay un problema con tu orden. Actualiza la página e intenta de nuevo.',
    producto_no_disponible: 'Uno de los productos de tu orden ya no está disponible. Revísala e intenta de nuevo.',
    opcion_invalida: 'Una de las opciones elegidas ya no es válida. Revisa tu orden e intenta de nuevo.',
  };

  /** Botón "Mostrar en caja" del panel de Mi orden — abre el paso del
   *  nombre opcional ENCIMA del panel (que se queda abierto detrás, igual
   *  que modalEnviarAbierto encima del carrito en 'pedidos_online'). */
  protected abrirMostrarEnCaja(): void {
    if (this.modoTienda() !== 'menu_orden' || this.carrito().length === 0) return;
    this.nombreMenuQr.set('');
    this.errorMenuQr.set(null);
    this.resultadoMenuQr.set(null);
    this.pasoMenuQr.set('nombre');
    this.modalMenuQrAbierto.set(true);
  }

  /** Crea la orden en el servidor — ver crearOrdenMenuQr() en
   *  tienda-publica.service.ts y seguridad.crear_orden_menu_qr(). */
  protected async confirmarMostrarEnCaja(): Promise<void> {
    if (this.carrito().length === 0) return;
    this.pasoMenuQr.set('creando');
    try {
      const resultado = await this.tiendaService.crearOrdenMenuQr(
        this.clave,
        this.nombreMenuQr().trim() || null,
        this.carrito(),
      );
      if (!resultado.ok) {
        this.errorMenuQr.set(
          CatalogoTiendaComponent.MENSAJES_ERROR_MENU_QR[resultado.error] ??
            'No se pudo mostrar tu orden en caja. Intenta de nuevo.',
        );
        this.pasoMenuQr.set('error');
        return;
      }
      const qrDataUrl = await QRCode.toDataURL(`SAURIX:ORDER:${resultado.token}`, { width: 260, margin: 1 }).catch(
        () => '',
      );
      this.resultadoMenuQr.set({
        folio: resultado.folio,
        articulos: resultado.articulos,
        total: resultado.total,
        qrDataUrl,
      });
      this.pasoMenuQr.set('resultado');
      // La orden ya quedó creada en el servidor — se vacía la selección
      // local, igual que enviarPorWhatsapp() vacía el carrito al confirmar
      // el envío en 'pedidos_online'.
      this.carrito.set([]);
    } catch {
      this.errorMenuQr.set('No se pudo mostrar tu orden en caja. Revisa tu conexión e intenta de nuevo.');
      this.pasoMenuQr.set('error');
    }
  }

  /** Cierra el modal — si la orden ya se creó (pasoMenuQr === 'resultado'),
   *  también cierra el panel de Mi orden detrás (ya quedó vacío, igual que
   *  pedidos_online cierra el carrito tras enviarPorWhatsapp()). */
  protected cerrarModalMenuQr(): void {
    if (this.pasoMenuQr() === 'resultado') {
      this.carritoAbierto.set(false);
    }
    this.modalMenuQrAbierto.set(false);
  }

  // ── Chips de categoría (arriba del catálogo) — null = "Todas". Desde la
  // homologación de 2026-10 es un filtro SERVER-SIDE (igual que la
  // búsqueda): cambiarlo reinicia el cursor y vuelve a pedir la primera
  // página ya filtrada por PostgreSQL, sobre TODO el catálogo de la
  // tienda, no solo sobre lo ya cargado (ver elegirCategoria()). ──────
  protected readonly categoriaActiva = signal<number | null>(null);

  /** Cambiar de categoría filtra sobre TODO el catálogo de la tienda (ya
   *  no solo sobre lo ya cargado) — reinicia cursor y vuelve a pedir la
   *  primera página server-side (ver sección I de la homologación). */
  protected elegirCategoria(id: number | null): void {
    if (this.categoriaActiva() === id) return;
    this.categoriaActiva.set(id);
    this.irAResultados();
    void this.cargarPrimeraPagina();
    // La categoría elegida queda a la vista dentro de la fila horizontal.
    setTimeout(() => this.filaCategorias()?.nativeElement.querySelector('.activo')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }));
  }

  protected desplazarCategorias(sentido: 1 | -1): void {
    const el = this.filaCategorias()?.nativeElement;
    el?.scrollBy({ left: sentido * el.clientWidth * 0.8, behavior: 'smooth' });
  }

  /** true = "menú visual" (ver 42_tienda_catalogo_visual.sql): la empresa
   *  apagó los pedidos en línea — el catálogo se muestra igual (mismo QR),
   *  pero sin carrito, sin "Agregar"/"Elegir" y sin botón de enviar pedido.
   *  Se deriva del detalle cargado, no es un signal propio: no hay forma de
   *  cambiarlo desde el navegador del cliente. */
  /** Modo de funcionamiento real de esta tienda ('pedidos_online' hasta que
   *  llegue la config, para no mostrar carrito antes de tiempo). */
  protected readonly modoTienda = computed<ModoTienda>(() => this.config()?.empresa.modo ?? 'pedidos_online');
  /** SOLO 'menu_visual' es modo visual puro (sin selección de productos).
   *  'menu_orden' SÍ permite seleccionar productos y abrir "Mi orden" (ver
   *  el panel de carrito más abajo) — simplemente no entra al flujo de
   *  datos/entrega/GPS/WhatsApp, que sigue exclusivo de 'pedidos_online'
   *  (ver abrirEnvio()). */
  protected readonly modoVisual = computed(() => this.modoTienda() === 'menu_visual');

  /** "🆕 Nuevo" en la tarjeta si se dio de alta hace 14 días o menos (no hay
   *  "más vendido": el RPC público no tiene acceso a datos de ventas). */
  protected esNuevo(fechaCreacion: string): boolean {
    const dias = (Date.now() - new Date(fechaCreacion).getTime()) / 86_400_000;
    return dias >= 0 && dias <= 14;
  }

  /** Catálogo agrupado por categoría o por precio (en vez de una sola rejilla
   *  plana) según agruparPorPrecio() — ver cambiarAgrupacion(). Por categoría,
   *  el RPC ya devuelve los productos ordenados por categoriaNombre y luego
   *  por nombre (ver migración 29), así que basta con juntar consecutivos en
   *  el mismo grupo; por precio se ordenan aquí mismo de menor a mayor. */
  protected readonly gruposProductos = computed<{ clave: string; titulo: string; productos: ProductoTienda[] }[]>(() => {
    const productos = this.productos();
    const porPrecio = this.agruparPorPrecio();
    const ordenados = porPrecio
      ? [...productos].sort((a, b) => a.precio - b.precio || a.nombre.localeCompare(b.nombre))
      : productos;

    const grupos: { clave: string; titulo: string; productos: ProductoTienda[] }[] = [];
    for (const producto of ordenados) {
      const clave = porPrecio ? producto.precio.toFixed(2) : String(producto.categoriaId);
      const titulo = porPrecio ? `$${producto.precio.toFixed(2)}` : producto.categoriaNombre;
      const grupoActual = grupos[grupos.length - 1];
      if (grupoActual && grupoActual.clave === clave) {
        grupoActual.productos.push(producto);
      } else {
        grupos.push({ clave, titulo, productos: [producto] });
      }
    }
    return grupos;
  });

  /** Cuántas unidades de cada producto (sumando todas sus variantes/opciones)
   *  ya están en el carrito — para mostrar el botón 🗑 junto a "Agregar" en el
   *  catálogo solo cuando aplica (ver quitarProductoDelCarrito()). */
  protected readonly cantidadesEnCarrito = computed<Record<number, number>>(() => {
    const totales: Record<number, number> = {};
    for (const linea of this.carrito()) {
      totales[linea.productoId] = (totales[linea.productoId] ?? 0) + linea.cantidad;
    }
    return totales;
  });

  protected readonly totalCarrito = computed(() =>
    this.carrito().reduce((acc, l) => acc + this.subtotalLinea(l), 0),
  );
  protected readonly cantidadArticulos = computed(() => this.carrito().reduce((acc, l) => acc + l.cantidad, 0));

  /** Total adicional de las opciones marcadas AHORA en el modal (antes de confirmar). */
  protected readonly precioExtraModal = computed(() => {
    const producto = this.productoEnModal();
    if (!producto) return 0;
    const seleccion = this.seleccionModal();
    let extra = 0;
    for (const grupo of producto.opciones) {
      for (const valorId of seleccion[grupo.id] ?? []) {
        const valor = grupo.valores.find((v) => v.id === valorId);
        if (valor) extra += valor.precioAdicional;
      }
    }
    return extra;
  });

  protected readonly precioUnitarioModal = computed(() => (this.productoEnModal()?.precio ?? 0) + this.precioExtraModal());

  /** "Abierto ahora"/"Cerrado · abre…" calculado con la hora LOCAL del
   *  navegador contra detalle().empresa.horario — null si la empresa no
   *  configuró horario (no se muestra ningún badge en ese caso). */
  protected readonly estadoHorario = computed<{ abierto: boolean; texto: string } | null>(() => {
    const horario = this.config()?.empresa.horario ?? [];
    if (horario.length === 0) return null;
    const ahora = new Date();
    const diaHoy = ahora.getDay();
    const horaActual = `${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}`;
    const porDia = new Map(horario.map((h) => [h.dia, h]));

    const hoy = porDia.get(diaHoy);
    if (hoy && !hoy.cerrado && horaActual >= hoy.abre && horaActual < hoy.cierra) {
      return { abierto: true, texto: `Abierto ahora · cierra a las ${hoy.cierra}` };
    }

    // Busca el próximo día con horario (empezando hoy, si es que todavía no abre hoy).
    for (let i = 0; i < 7; i++) {
      const dia = (diaHoy + i) % 7;
      const fila = porDia.get(dia);
      if (!fila || fila.cerrado) continue;
      if (i === 0 && horaActual >= fila.abre) continue; // hoy ya cerró
      const cuando = i === 0 ? `hoy a las ${fila.abre}` : i === 1 ? `mañana a las ${fila.abre}` : `el ${NOMBRES_DIAS[dia]} a las ${fila.abre}`;
      return { abierto: false, texto: `Cerrado · abre ${cuando}` };
    }
    return { abierto: false, texto: 'Cerrado' };
  });

  /** null = sin pedido mínimo configurado. */
  protected readonly pedidoMinimo = computed(() => this.config()?.empresa.pedidoMinimo ?? null);
  /** Cuánto falta para llegar al mínimo — 0 si ya se alcanzó o no hay mínimo. */
  protected readonly faltaParaMinimo = computed(() => {
    const minimo = this.pedidoMinimo();
    if (!minimo) return 0;
    const falta = minimo - this.totalCarrito();
    return falta > 0 ? falta : 0;
  });
  protected readonly cumpleMinimo = computed(() => this.faltaParaMinimo() === 0);

  /** Envío estimado según la distancia en línea recta entre el negocio y la
   *  ubicación que el cliente comparte (ver ubicacion()/compartirUbicacion())
   *  — null si la empresa no configuró envío por distancia o el cliente
   *  todavía no comparte su ubicación. fueraDeZona es solo informativo, NO
   *  bloquea el envío (la empresa de todas formas valida el pedido a mano). */
  protected readonly envioInfo = computed<{ km: number; costo: number; fueraDeZona: boolean } | null>(() => {
    const empresa = this.config()?.empresa;
    const miUbicacion = this.ubicacion();
    if (!empresa || !miUbicacion || empresa.envioOrigenLat == null || empresa.envioOrigenLng == null || !empresa.envioPrecioKm) {
      return null;
    }
    const km = distanciaKm(empresa.envioOrigenLat, empresa.envioOrigenLng, miUbicacion.lat, miUbicacion.lng);
    const costo = Math.max(km * empresa.envioPrecioKm, empresa.envioMinimo ?? 0);
    const fueraDeZona = empresa.envioDistanciaMaximaKm != null && km > empresa.envioDistanciaMaximaKm;
    return { km, costo, fueraDeZona };
  });

  /** Total del carrito + envío estimado (si aplica) — lo que de verdad se
   *  manda como "Total" en el mensaje de WhatsApp cuando hay envío. */
  protected readonly totalConEnvio = computed(() => this.totalCarrito() + (this.envioInfo()?.costo ?? 0));

  // ── Modalidades de entrega (ver 43_tienda_modalidades_entrega.sql) ──────
  //    Diseño a propósito "aditivo": si una tienda nunca configuró ninguna
  //    de las 3 (modalidadesDisponibles() queda vacío — el caso de CASI
  //    toda tienda existente hoy), el paso "Entrega" se ve y se comporta
  //    EXACTO que antes de esta migración (ubicación opcional + notas, sin
  //    tarjetas de elegir, sin bloqueos nuevos). Si configuró solo una
  //    (p.ej. La Reyna de los Bolis, que ya traía envío por distancia), esa
  //    única modalidad se autoselecciona en abrirEnvio() y tampoco ve
  //    tarjetas — sigue siendo, en los hechos, el mismo flujo de un único
  //    envío de siempre. Las tarjetas de elegir SOLO aparecen cuando de
  //    verdad hay 2 o más modalidades entre las que escoger. ─────────────
  protected readonly modalidadEntrega = signal<ModalidadEntregaTienda | null>(null);
  protected readonly variantePlataforma = signal<VariantePlataformaTienda | null>(null);

  protected readonly envioPropioDisponible = computed(() => {
    const e = this.config()?.empresa;
    return !!e && e.envioPropioActivo && e.envioOrigenLat != null && e.envioOrigenLng != null && !!e.envioPrecioKm;
  });
  protected readonly recoleccionDisponible = computed(() => !!this.config()?.empresa.recoleccionActiva);
  protected readonly plataformaDisponible = computed(() => {
    const e = this.config()?.empresa;
    return !!e && e.envioPlataformaActivo && (e.envioPlataformaNegocioSolicita || e.envioPlataformaClienteSolicita);
  });

  protected readonly modalidadesDisponibles = computed<ModalidadEntregaTienda[]>(() => {
    const lista: ModalidadEntregaTienda[] = [];
    if (this.envioPropioDisponible()) lista.push('envio_propio');
    if (this.recoleccionDisponible()) lista.push('recoleccion');
    if (this.plataformaDisponible()) lista.push('plataforma');
    return lista;
  });

  /** Aviso corto ANTES del checkout de qué modalidades hay (el cliente no
   *  debe descubrirlo hasta el final) — null = tienda en modo visual o sin
   *  ninguna modalidad nueva configurada (nada que avisar aparte). */
  protected readonly resumenModalidades = computed(() => {
    if (this.modoVisual()) return null;
    const disponibles = this.modalidadesDisponibles();
    if (disponibles.length === 0) return null;
    const etiquetas: Record<ModalidadEntregaTienda, string> = {
      envio_propio: '🛵 Envíos disponibles',
      recoleccion: '🏪 Recolección disponible',
      plataforma: '🚗 Envío por plataforma',
    };
    return disponibles.map((m) => etiquetas[m]).join(' · ');
  });

  /** Cantidad mínima de PIEZAS en el carrito (suma de cantidades, ver
   *  cantidadArticulos() arriba — NO es un monto en dinero) para poder
   *  elegir cualquier modalidad que entrega a domicilio: "Envío del
   *  negocio" O "Envío por plataforma" (cualquiera de sus 2 variantes) —
   *  "Pasar a recoger" nunca lo exige. Distinto del pedidoMinimo general
   *  (ese sí es dinero y aplica siempre, sin importar la modalidad). */
  protected readonly envioPropioPedidoMinimo = computed(() => this.config()?.empresa.envioPropioPedidoMinimo ?? null);
  protected readonly envioPropioFaltaMinimo = computed(() => {
    const minimo = this.envioPropioPedidoMinimo();
    if (!minimo) return 0;
    const falta = minimo - this.cantidadArticulos();
    return falta > 0 ? falta : 0;
  });

  /** Reutiliza envioInfo().fueraDeZona (migración 33) tal cual — solo
   *  cambia CÓMO se interpreta: ver puedeAvanzarEntrega() abajo. */
  protected readonly envioPropioFueraDeZona = computed(() => this.envioInfo()?.fueraDeZona ?? false);

  /** Costo que de verdad se suma al total — SOLO con "Envío del negocio"
   *  elegido; recolección y plataforma nunca cobran envío aquí (el costo
   *  del repartidor de plataforma se cotiza aparte, fuera del sistema). */
  protected readonly costoEntrega = computed(() =>
    this.modalidadEntrega() === 'envio_propio' ? (this.envioInfo()?.costo ?? 0) : 0,
  );
  protected readonly totalConEntrega = computed(() => this.totalCarrito() + this.costoEntrega());

  protected elegirModalidadEntrega(modalidad: ModalidadEntregaTienda): void {
    if (modalidad === this.modalidadEntrega()) return; // ya elegida: conserva la variante y lo capturado
    this.cancelarUbicacion();
    this.intentoEntrega.set(false);
    this.modalidadEntrega.set(modalidad);
    if (modalidad !== 'plataforma') {
      this.variantePlataforma.set(null);
      return;
    }
    // Si la empresa solo activó una de las 2 variantes, se autoselecciona
    // — el cliente no ve una elección de un solo botón.
    const e = this.config()?.empresa;
    if (e?.envioPlataformaNegocioSolicita && !e.envioPlataformaClienteSolicita) {
      this.variantePlataforma.set('negocio');
    } else if (!e?.envioPlataformaNegocioSolicita && e?.envioPlataformaClienteSolicita) {
      this.variantePlataforma.set('cliente');
    } else {
      this.variantePlataforma.set(null);
    }
  }

  protected elegirVariantePlataforma(variante: VariantePlataformaTienda): void {
    if (variante === this.variantePlataforma()) return;
    this.cancelarUbicacion();
    this.intentoEntrega.set(false);
    this.variantePlataforma.set(variante);
  }

  /** 016: los avisos del paso Entrega aparecen al pulsar «Siguiente» y se quitan solos al resolverse. */
  private readonly intentoEntrega = signal(false);
  protected readonly avisoEntrega = computed<'modalidad' | 'variante' | 'direccion' | null>(() => {
    if (!this.intentoEntrega()) return null;
    const e = this.config()?.empresa;
    if (!this.modalidadEntrega() && this.modalidadesDisponibles().length > 0) return 'modalidad';
    if (this.modalidadEntrega() === 'plataforma' && !this.variantePlataforma() && e?.envioPlataformaNegocioSolicita && e.envioPlataformaClienteSolicita) return 'variante';
    return this.faltaDireccionEntrega() ? 'direccion' : null;
  });

  /** Compuerta del botón "Siguiente" del paso Entrega. */
  protected readonly puedeAvanzarEntrega = computed(() => {
    const modalidad = this.modalidadEntrega();
    // D-H11 (91.4.3.13): entrega a domicilio sin ubicación válida exige dirección escrita (no vacía ni solo espacios).
    if (this.faltaDireccionEntrega()) return false;
    if (this.modalidadesDisponibles().length === 0) return true; // flujo de siempre, nunca bloquea
    if (!modalidad) return false; // debe elegir una tarjeta

    if (modalidad === 'plataforma') {
      const e = this.config()?.empresa;
      const dosVariantes = !!e?.envioPlataformaNegocioSolicita && !!e?.envioPlataformaClienteSolicita;
      if (dosVariantes && !this.variantePlataforma()) return false; // debe elegir variante primero
    }

    // El mínimo de piezas aplica a cualquier modalidad que SÍ entrega a
    // domicilio (envío propio o plataforma, cualquiera de sus 2 variantes)
    // — "Pasar a recoger" nunca lo exige, ahí el cliente hace el trabajo.
    if ((modalidad === 'envio_propio' || modalidad === 'plataforma') && this.envioPropioFaltaMinimo() > 0) {
      return false;
    }

    if (modalidad === 'envio_propio') {
      // "Fuera de zona" solo bloquea si hay a dónde cambiarse — si esta es
      // la ÚNICA modalidad, se mantiene el aviso de siempre (no bloquea).
      if (this.envioPropioFueraDeZona() && this.modalidadesDisponibles().length > 1) return false;
    }
    return true;
  });

  /** Clave de la tienda actual (ver ngOnInit) — se reutiliza al mandar el
   *  pedido, para crearPedidoPendiente() (ver enviarPorWhatsapp()). */
  private clave = '';

  // ── D-H16 (91.4.3.13): carrito conservado durante la sesión del navegador (sessionStorage) SOLO en tiendas
  //    con pedidos en línea. Clave por tienda (empresa); se guardan los datos mínimos del producto (id, nombre para
  //    revalidar, precios vistos, opciones y cantidad): sin datos personales, ubicación ni credenciales. Al
  //    restaurar y antes de confirmar se revalida contra el catálogo vigente; si algo cambió se avisa y se pide
  //    revisar. Se limpia al completar el pedido o vaciarlo. Nunca en menú visual. ──
  protected readonly avisoCarrito = signal<string | null>(null);
  private carritoRestaurado = false;
  private readonly guardarCarritoSesion = effect(() => {
    const lineas = this.carrito();
    const modo = this.config()?.empresa.modo;
    if (!this.clave || modo !== 'pedidos_online' || !this.carritoRestaurado) return;
    try {
      if (lineas.length === 0) sessionStorage.removeItem(this.claveCarritoSesion());
      else
        sessionStorage.setItem(
          this.claveCarritoSesion(),
          JSON.stringify({
            v: 1,
            lineas: lineas.map((l) => ({
              productoId: l.productoId,
              nombreProducto: l.nombreProducto,
              precioBase: l.precioBase,
              cantidad: l.cantidad,
              opciones: l.opcionesElegidas.map((o) => ({ valorId: o.valorId, precioAdicional: o.precioAdicional })),
            })),
          }),
        );
    } catch {
      // sin sessionStorage (modo privado estricto): el carrito simplemente no se conserva al recargar.
    }
  });

  private claveCarritoSesion(): string {
    return `saurix.tienda.carrito.v1.${this.clave.toLowerCase()}`;
  }

  /** Revalida líneas contra el catálogo vigente (búsqueda en servidor por nombre, sin descargar el catálogo).
   *  Devuelve las líneas actualizadas y los cambios detectados para avisar al cliente. */
  private async revalidarLineas(
    guardadas: { productoId: number; nombreProducto: string; precioBase: number; cantidad: number; opciones: { valorId: number; precioAdicional: number }[] }[],
  ): Promise<{ lineas: LineaCarritoTienda[]; cambios: string[] }> {
    const lineas: LineaCarritoTienda[] = [];
    const cambios: string[] = [];
    const cache = new Map<number, ProductoTienda | null>();
    for (const g of guardadas) {
      if (!Number.isInteger(g.productoId) || !(g.cantidad > 0)) continue;
      if (!cache.has(g.productoId)) {
        try {
          const pagina = await this.tiendaService.catalogoPagina(this.clave, { busqueda: g.nombreProducto, cantidad: 50 });
          cache.set(g.productoId, pagina.productos.find((p) => p.id === g.productoId) ?? null);
        } catch {
          cache.set(g.productoId, null);
        }
      }
      const actual = cache.get(g.productoId);
      if (!actual || !actual.disponible) {
        cambios.push(`«${g.nombreProducto}» ya no está disponible y se quitó.`);
        continue;
      }
      const valores = new Map(actual.opciones.flatMap((grupo) => grupo.valores.map((v) => [v.id, { grupo, v }] as const)));
      const elegidas: LineaCarritoTienda['opcionesElegidas'] = [];
      let opcionFaltante = false;
      for (const o of g.opciones ?? []) {
        const encontrado = valores.get(o.valorId);
        if (!encontrado) {
          opcionFaltante = true;
          continue;
        }
        if (Number(encontrado.v.precioAdicional) !== Number(o.precioAdicional)) cambios.push(`Cambió el precio de una opción de «${actual.nombre}».`);
        elegidas.push({ grupoNombre: encontrado.grupo.nombre, valorNombre: encontrado.v.nombre, precioAdicional: Number(encontrado.v.precioAdicional), valorId: encontrado.v.id });
      }
      if (opcionFaltante) cambios.push(`Una opción de «${actual.nombre}» ya no existe; revisa ese producto.`);
      if (Number(actual.precio) !== Number(g.precioBase)) cambios.push(`«${actual.nombre}» cambió de precio: ahora $${Number(actual.precio).toFixed(2)}.`);
      lineas.push({
        claveLinea: this.claveLineaDe(actual.id, elegidas),
        productoId: actual.id,
        nombreProducto: actual.nombre,
        precioBase: Number(actual.precio),
        fotoProducto: actual.fotoThumbUrl,
        opcionesElegidas: elegidas,
        cantidad: g.cantidad,
      });
    }
    return { lineas, cambios };
  }

  /** Restaura el carrito guardado en esta sesión (una sola vez, al cargar la configuración de la tienda). */
  private async restaurarCarritoSesion(): Promise<void> {
    if (this.carritoRestaurado) return;
    if (this.config()?.empresa.modo !== 'pedidos_online') {
      this.carritoRestaurado = true;
      return;
    }
    try {
      const crudo = sessionStorage.getItem(this.claveCarritoSesion());
      const guardado = crudo ? (JSON.parse(crudo) as { v: number; lineas: Parameters<CatalogoTiendaComponent['revalidarLineas']>[0] }) : null;
      if (guardado?.v === 1 && Array.isArray(guardado.lineas) && guardado.lineas.length && this.carrito().length === 0) {
        const { lineas, cambios } = await this.revalidarLineas(guardado.lineas);
        this.carrito.set(lineas);
        this.avisoCarrito.set(
          cambios.length
            ? `Recuperamos tu carrito, pero hubo cambios: ${cambios.join(' ')} Revísalo antes de enviar.`
            : lineas.length
              ? 'Recuperamos el carrito de esta visita.'
              : null,
        );
      }
    } catch {
      // dato corrupto o de otra versión: se ignora.
    }
    this.carritoRestaurado = true;
  }

  /** Revalidación previa a confirmar (D-H16): si cambió algo, actualiza el carrito, avisa y NO continúa. */
  private async carritoSigueVigente(): Promise<boolean> {
    const actuales = this.carrito().map((l) => ({
      productoId: l.productoId,
      nombreProducto: l.nombreProducto,
      precioBase: l.precioBase,
      cantidad: l.cantidad,
      opciones: l.opcionesElegidas.map((o) => ({ valorId: o.valorId, precioAdicional: o.precioAdicional })),
    }));
    const { lineas, cambios } = await this.revalidarLineas(actuales);
    if (cambios.length === 0) return true;
    this.carrito.set(lineas);
    this.avisoCarrito.set(`Tu carrito cambió: ${cambios.join(' ')} Revísalo antes de enviar.`);
    return false;
  }

  private subDireccion?: { unsubscribe(): void };

  ngOnInit(): void {
    this.clave = this.route.snapshot.paramMap.get('clave') ?? '';
    this.subDireccion = this.formCliente.controls.direccion.valueChanges.subscribe((v) => this.textoDireccion.set(v ?? ''));
    try {
      this.ultimoPedidoDisponible.set(!!localStorage.getItem(this.claveUltimoPedido()));
    } catch {
      this.ultimoPedidoDisponible.set(false);
    }

    // panelFijo: Mi Orden como columna lateral fija en escritorio (ver el
    // comentario grande junto a la señal). try/catch por las dudas en un
    // entorno sin matchMedia (SSR/pruebas) — sin eso, sencillamente nunca
    // se activa el panel fijo, el comportamiento sigue siendo el de
    // siempre (overlay con botón).
    try {
      this.mediaQueryPanelFijo = window.matchMedia('(min-width: 1024px)');
      this.panelFijo.set(this.mediaQueryPanelFijo.matches);
      this.mediaQueryPanelFijo.addEventListener('change', this.onCambioPanelFijo);
    } catch {
      // Sin matchMedia disponible: se queda en false, comportamiento normal.
    }

    // 4 llamadas chicas en paralelo (config + categorías + destacados +
    // primera página) en vez de 1 sola llamada gigante con el catálogo
    // completo — mismo criterio ya usado en el Dashboard de Inventario.
    // Cada una aísla su propio error: si "destacados" falla, por ejemplo,
    // no tira abajo el catálogo ni la config.
    this.tiendaService
      .tiendaConfig(this.clave)
      .then((config) => {
        if (!config) {
          this.error.set('Esta tienda no existe o todavía no está disponible.');
          return;
        }
        this.config.set(config);
        this.actualizarMetadatos(config.empresa);
        void this.restaurarCarritoSesion();
      })
      .catch(() => this.error.set('No se pudo cargar la tienda. Intenta de nuevo en un momento.'));

    this.tiendaService
      .tiendaCategorias(this.clave)
      .then((categorias) => this.categoriasDisponibles.set(categorias))
      .catch(() => {
        // No crítico: sin categorías solo no se muestran los chips.
      });

    this.tiendaService
      .tiendaDestacados(this.clave)
      .then((destacados) => this.productosDestacados.set(destacados))
      .catch(() => {
        // No crítico: sin destacados solo no se muestra el carrusel.
      });

    this.cargarPrimeraPagina().finally(() => this.cargando.set(false));
  }

  /** Reinicia cursor/acumulado y pide la primera página con los filtros
   *  (búsqueda/categoría/orden) actuales — se usa al entrar, al cambiar de
   *  categoría/orden y al presionar «Buscar» o Enter (ver buscar()). */
  private async cargarPrimeraPagina(): Promise<void> {
    const miSecuencia = ++this.secuenciaCatalogo;
    this.cursorCatalogo = null;
    this.hayMasProductos.set(true);
    this.errorCatalogo.set(null);
    this.cargandoCatalogo.set(true);
    try {
      const pagina = await this.tiendaService.catalogoPagina(this.clave, {
        busqueda: this.busqueda(),
        categoriaId: this.categoriaActiva(),
        orden: this.ordenCatalogoActual(),
      });
      if (miSecuencia !== this.secuenciaCatalogo) return; // respuesta vieja — descartar
      if (pagina.error) {
        this.productos.set([]);
        this.hayMasProductos.set(false);
        this.errorCatalogo.set('No se pudo cargar el catálogo.');
        return;
      }
      this.productos.set(pagina.productos);
      this.totalResultados.set(typeof pagina.total === 'number' ? { total: pagina.total, tope: pagina.totalTope === true } : null);
      this.cursorCatalogo = pagina.cursor;
      this.hayMasProductos.set(pagina.hayMas);
    } catch {
      if (miSecuencia !== this.secuenciaCatalogo) return;
      this.productos.set([]);
      this.hayMasProductos.set(false);
      this.errorCatalogo.set('No se pudo cargar el catálogo. Intenta de nuevo en un momento.');
    } finally {
      if (miSecuencia === this.secuenciaCatalogo) this.cargandoCatalogo.set(false);
    }
  }

  /** "Cargar más" — pide SOLO la siguiente página (nunca vuelve a traer las
   *  ya cargadas) y la agrega al final de productos(). Con guard de
   *  cargandoMas()/hayMasProductos() para no disparar 2 veces ni seguir
   *  pidiendo cuando ya no hay más. */
  protected cargarMas(): void {
    if (this.cargandoMas() || !this.hayMasProductos() || !this.cursorCatalogo) return;
    const miSecuencia = this.secuenciaCatalogo;
    this.cargandoMas.set(true);
    this.tiendaService
      .catalogoPagina(this.clave, {
        busqueda: this.busqueda(),
        categoriaId: this.categoriaActiva(),
        orden: this.ordenCatalogoActual(),
        cursor: this.cursorCatalogo,
      })
      .then((pagina) => {
        if (miSecuencia !== this.secuenciaCatalogo) return; // la búsqueda/categoría/orden ya cambiaron
        if (pagina.error) {
          this.hayMasProductos.set(false);
          return;
        }
        this.productos.update((actuales) => [...actuales, ...pagina.productos]);
        this.cursorCatalogo = pagina.cursor;
        this.hayMasProductos.set(pagina.hayMas);
      })
      .catch(() => {
        if (miSecuencia !== this.secuenciaCatalogo) return;
        this.errorCatalogo.set('No se pudieron cargar más productos. Intenta de nuevo.');
      })
      .finally(() => {
        if (miSecuencia === this.secuenciaCatalogo) this.cargandoMas.set(false);
      });
  }

  private ordenCatalogoActual(): OrdenCatalogoTienda {
    return this.agruparPorPrecio() ? 'precio' : 'categoria';
  }

  /** «Buscar» o Enter: única vía que consulta (nunca por tecla). Repetir la misma búsqueda no vuelve a consultar. */
  protected buscar(evento?: Event): void {
    evento?.preventDefault();
    const texto = this.textoBusqueda().trim();
    if (texto !== this.busqueda() || this.errorCatalogo()) {
      this.busqueda.set(texto);
      void this.cargarPrimeraPagina();
    }
    (document.activeElement as HTMLElement | null)?.blur?.(); // cierra el teclado del celular
    this.irAResultados(true);
  }

  /** ✕ del buscador: borra el texto y, si había una búsqueda aplicada, regresa al catálogo. No toca el pedido. */
  protected limpiarBusqueda(): void {
    this.textoBusqueda.set('');
    if (!this.busqueda()) return;
    this.busqueda.set('');
    void this.cargarPrimeraPagina();
  }

  /** Regresa al catálogo completo (sin búsqueda ni categoría). */
  protected verTodo(): void {
    this.textoBusqueda.set('');
    if (!this.busqueda() && this.categoriaActiva() === null) return;
    this.busqueda.set('');
    this.categoriaActiva.set(null);
    void this.cargarPrimeraPagina();
  }

  protected buscarEnTodas(): void {
    if (this.categoriaActiva() === null) return;
    this.categoriaActiva.set(null);
    void this.cargarPrimeraPagina();
  }

  protected reintentar(): void {
    if (this.productos().length === 0) void this.cargarPrimeraPagina();
    else {
      this.errorCatalogo.set(null);
      this.cargarMas();
    }
  }

  ngOnDestroy(): void {
    this.subDireccion?.unsubscribe();
    this.observadorEncabezado?.disconnect();
    document.documentElement.style.overflowY = '';
    this.mediaQueryPanelFijo?.removeEventListener('change', this.onCambioPanelFijo);
    // No deja el título/metadatos de ESTA tienda puestos si el navegador
    // sigue vivo (SPA) y el cliente navega a otra pantalla.
    this.titleService.setTitle('Saurix');
    for (const propiedad of ['og:title', 'og:description', 'og:type', 'og:url', 'og:image']) {
      this.metaService.removeTag(`property="${propiedad}"`);
    }
    for (const nombre of ['description', 'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image']) {
      this.metaService.removeTag(`name="${nombre}"`);
    }
    this.linkManifest?.remove();
    this.linkIcono?.remove();
    if (this.urlManifestAnterior) URL.revokeObjectURL(this.urlManifestAnterior);
  }

  subtotalLinea(linea: LineaCarritoTienda): number {
    const extra = linea.opcionesElegidas.reduce((acc, o) => acc + o.precioAdicional, 0);
    return (linea.precioBase + extra) * linea.cantidad;
  }

  private leerVistaGuardada(): boolean {
    try {
      return localStorage.getItem('tienda-vista') === 'lista';
    } catch {
      return false;
    }
  }

  cambiarVista(lista: boolean): void {
    this.vistaLista.set(lista);
    try {
      localStorage.setItem('tienda-vista', lista ? 'lista' : 'grid');
    } catch {
      // localStorage puede no estar disponible (modo privado, etc.) — no es crítico.
    }
  }

  private leerAgrupacionGuardada(): boolean {
    try {
      return localStorage.getItem('tienda-agrupacion') === 'precio';
    } catch {
      return false;
    }
  }

  cambiarAgrupacion(porPrecio: boolean): void {
    if (this.agruparPorPrecio() === porPrecio) return;
    this.agruparPorPrecio.set(porPrecio);
    try {
      localStorage.setItem('tienda-agrupacion', porPrecio ? 'precio' : 'categoria');
    } catch {
      // localStorage puede no estar disponible (modo privado, etc.) — no es crítico.
    }
    // El orden server-side cambia (precio vs. categoría+nombre) — hay que
    // volver a pedir desde la primera página con el cursor correspondiente.
    this.cargarPrimeraPagina();
  }

  // ── Agregar al carrito ────────────────────────────────────────────
  /** Productos sin ningún grupo de opciones se agregan directo, sin abrir modal. */
  agregar(producto: ProductoTienda): void {
    if (this.modoVisual() || !producto.disponible) return;
    if (producto.opciones.length > 0) {
      this.abrirModal(producto);
      return;
    }
    this.agregarLineaAlCarrito(producto, [], 1);
  }

  abrirModal(producto: ProductoTienda): void {
    // Defensa extra (modoVisual no agrega/abre modal) — llamada siempre
    // desde agregar() cuando el producto tiene variantes (ver arriba),
    // tanto desde el catálogo general como desde "Los favoritos" (misma
    // tarjeta compartida, ver <ng-template #tarjetaProducto> en el .html).
    if (this.modoVisual()) return;
    this.productoEnModal.set(producto);
    this.cantidadModal.set(1);
    // Grupos de selección única con exactamente 1 valor: se pre-marca el
    // primero, para no obligar un clic extra cuando de todas formas hay
    // que elegir algo — el cliente puede cambiarlo.
    const inicial: SeleccionOpciones = {};
    for (const grupo of producto.opciones) {
      if (grupo.tipoSeleccion === 'unica' && grupo.valores.length > 0) {
        inicial[grupo.id] = [grupo.valores[0].id];
      } else {
        inicial[grupo.id] = [];
      }
    }
    this.seleccionModal.set(inicial);
  }

  cerrarModal(): void {
    this.productoEnModal.set(null);
  }

  disminuirCantidadModal(): void {
    this.cantidadModal.update((n) => Math.max(1, n - 1));
  }

  aumentarCantidadModal(): void {
    this.cantidadModal.update((n) => n + 1);
  }

  elegirUnica(grupoId: number, valorId: number): void {
    this.seleccionModal.update((sel) => ({ ...sel, [grupoId]: [valorId] }));
  }

  toggleMultiple(grupoId: number, valorId: number, grupo: ProductoTienda['opciones'][number]): void {
    this.seleccionModal.update((sel) => {
      const actual = sel[grupoId] ?? [];
      if (actual.includes(valorId)) {
        return { ...sel, [grupoId]: actual.filter((id) => id !== valorId) };
      }
      if (actual.length >= grupo.maximo) return sel; // ya está en el tope, ignora el clic
      return { ...sel, [grupoId]: [...actual, valorId] };
    });
  }

  /** false si falta elegir algo obligatorio o no se cumple el mínimo de un grupo múltiple. */
  protected readonly modalValido = computed(() => {
    const producto = this.productoEnModal();
    if (!producto) return false;
    const seleccion = this.seleccionModal();
    return producto.opciones.every((grupo) => {
      const elegidos = seleccion[grupo.id] ?? [];
      if (grupo.tipoSeleccion === 'unica') return !grupo.requerido || elegidos.length === 1;
      if (!grupo.requerido && elegidos.length === 0) return true;
      return elegidos.length >= grupo.minimo && elegidos.length <= grupo.maximo;
    });
  });

  confirmarModal(): void {
    const producto = this.productoEnModal();
    if (!producto || !this.modalValido()) return;
    const seleccion = this.seleccionModal();
    const opcionesElegidas = producto.opciones.flatMap((grupo) =>
      (seleccion[grupo.id] ?? [])
        .map((valorId) => grupo.valores.find((v) => v.id === valorId))
        .filter((v): v is NonNullable<typeof v> => !!v)
        .map((v) => ({ grupoNombre: grupo.nombre, valorNombre: v.nombre, precioAdicional: v.precioAdicional, valorId: v.id })),
    );
    this.agregarLineaAlCarrito(producto, opcionesElegidas, this.cantidadModal());
    this.cerrarModal();
  }

  /** Determinista a partir de producto+opciones (en vez de timestamp/random):
   *  así dos "Agregar" del mismo producto con las MISMAS opciones elegidas
   *  caen en la misma línea del carrito — ver agregarLineaAlCarrito(). Las
   *  opciones se ordenan antes de armar la clave para que el orden en que
   *  se eligieron no importe (fresa+chocolate === chocolate+fresa). */
  private claveLineaDe(productoId: number, opcionesElegidas: LineaCarritoTienda['opcionesElegidas']): string {
    const opciones = opcionesElegidas
      .map((o) => `${o.grupoNombre}:${o.valorNombre}`)
      .sort()
      .join('|');
    return `${productoId}::${opciones}`;
  }

  private agregarLineaAlCarrito(
    producto: ProductoTienda,
    opcionesElegidas: LineaCarritoTienda['opcionesElegidas'],
    cantidad: number,
  ): void {
    const claveLinea = this.claveLineaDe(producto.id, opcionesElegidas);
    this.carrito.update((lineas) => {
      // Mismo producto + mismas opciones ya en el carrito → se acumula la
      // cantidad en esa línea en vez de crear una línea nueva idéntica.
      const yaExiste = lineas.some((l) => l.claveLinea === claveLinea);
      if (yaExiste) {
        return lineas.map((l) => (l.claveLinea === claveLinea ? { ...l, cantidad: l.cantidad + cantidad } : l));
      }
      return [
        ...lineas,
        {
          claveLinea,
          productoId: producto.id,
          nombreProducto: producto.nombre,
          precioBase: producto.precio,
          fotoProducto: producto.fotoThumbUrl,
          opcionesElegidas,
          cantidad,
        },
      ];
    });
    // A propósito NO se abre el panel aquí (antes sí, y tapaba el catálogo
    // en celular en cada "Agregar") — el cliente sigue viendo la cuadrícula
    // y usa la barra inferior fija (.tienda-barra-inferior, siempre visible
    // mientras haya algo en el carrito) para abrir el pedido cuando quiera.
    // En vez de eso, el botón del carrito del banner "pulsa" un instante
    // para confirmar que sí se agregó — ver dispararPulsoCarrito().
    this.dispararPulsoCarrito();
  }

  cambiarCantidadLinea(claveLinea: string, delta: number): void {
    this.carrito.update((lineas) =>
      lineas
        .map((l) => (l.claveLinea === claveLinea ? { ...l, cantidad: l.cantidad + delta } : l))
        .filter((l) => l.cantidad > 0),
    );
  }

  quitarLinea(claveLinea: string): void {
    this.carrito.update((lineas) => lineas.filter((l) => l.claveLinea !== claveLinea));
  }

  /** Botón 🗑 junto a "Agregar" en el catálogo (no en el carrito): quita de
   *  un jalón TODAS las líneas de este producto, sin importar sus variantes
   *  elegidas — para corregir rápido sin tener que abrir el carrito. */
  quitarProductoDelCarrito(productoId: number): void {
    this.carrito.update((lineas) => lineas.filter((l) => l.productoId !== productoId));
  }

  /** +/- del catálogo (stepper): solo aplica a productos SIN variantes
   *  (opciones.length === 0), donde hay como máximo una línea de carrito
   *  por producto y su clave es siempre la misma (sin opciones elegidas).
   *  Para productos CON variantes no hay un +/- simple porque un mismo
   *  producto puede tener varias líneas (una por combinación de opciones
   *  elegida) y no hay forma de saber cuál debe bajar — esos productos
   *  siguen usando "Elegir" (abre el modal) + el botón 🗑 Quitar. */
  cambiarCantidadProducto(producto: ProductoTienda, delta: number): void {
    if (delta > 0) {
      this.agregarLineaAlCarrito(producto, [], 1);
      return;
    }
    const claveLinea = this.claveLineaDe(producto.id, []);
    this.cambiarCantidadLinea(claveLinea, delta);
  }

  /** Centavos de un monto, como texto de 2 dígitos (p.ej. 11459.4 → "40")
   *  — para el precio del stepper del catálogo, que muestra los centavos
   *  chicos en superíndice (mismo estilo que un precio de tienda en
   *  línea). Con Math.round() para no arrastrar errores de punto flotante
   *  (11459.4 * 100 puede dar 1145939.9999...). */
  protected centavos(monto: number): string {
    return (Math.round(monto * 100) % 100).toString().padStart(2, '0');
  }

  /** Botón "+" sobre la foto del producto (catálogo) — abre la imagen en
   *  grande encima de todo (ver imagenAmpliada()/.tienda-imagen-ampliada en
   *  el HTML/SCSS). Solo la vista, no cambia nada del carrito. */
  ampliarImagen(url: string, respaldo: string | null = null): void {
    this.respaldoAmpliada = respaldo;
    this.imagenAmpliada.set(url);
  }

  cerrarImagenAmpliada(): void {
    this.imagenAmpliada.set(null);
  }

  /** Wrapper del template: ver calcularIconoMetodoPago() arriba del archivo. */
  protected iconoMetodoPago(metodo: string): string {
    return calcularIconoMetodoPago(metodo);
  }

  // ── Enviar pedido (WhatsApp/correo) — NO se guarda nada en la base, ver
  //    el comentario grande en 27_tienda_publica.sql. La empresa recibe el
  //    mensaje, valida con el cliente y ella captura la venta a mano en
  //    Ventas → Cobro (usando el campo "Canal" para marcarla). ────────────
  protected readonly revisandoPedido = signal(false);
  async abrirEnvio(): Promise<void> {
    // Exclusivo de 'pedidos_online' — en 'menu_orden' el cierre es "Mostrar en
    // caja", no este flujo de datos/entrega/GPS/WhatsApp.
    if (this.modoTienda() !== 'pedidos_online' || this.carrito().length === 0) return;
    // D-H16: antes de confirmar se revalidan productos, precios, opciones y disponibilidad.
    if (this.revisandoPedido()) return;
    this.revisandoPedido.set(true);
    const vigente = await this.carritoSigueVigente().finally(() => this.revisandoPedido.set(false));
    if (!vigente) return;
    this.avisoCarrito.set(null);
    // 016: lo capturado se conserva si el cliente regresa al carrito y vuelve; se limpia al enviar (ver enviarPorWhatsapp()).
    this.ubicacionError.set(null);
    this.intentoEntrega.set(false);
    this.pasoModal.set('datos');
    // Si solo hay UNA modalidad configurada (o ninguna), se autoselecciona
    // — el cliente nunca ve una pantalla de "elegir" con un solo botón (o
    // ninguno). Con 2+ disponibles, arranca sin elegir y ve las tarjetas.
    const disponibles = this.modalidadesDisponibles();
    if (disponibles.length === 1) {
      this.elegirModalidadEntrega(disponibles[0]);
    } else if (!disponibles.includes(this.modalidadEntrega()!)) {
      this.modalidadEntrega.set(null);
      this.variantePlataforma.set(null);
    }
    this.modalEnviarAbierto.set(true);
  }

  // ── Navegación entre los 3 pasos visuales del modal de enviar ────────
  /** 91.4.3.12 (H-15): primer dato faltante o inválido del paso «Tus datos», para decirlo con claridad. */
  protected readonly errorDatos = signal<string | null>(null);

  /** 91.4.3.12 (H-15): salida visible (y con Escape): cierra el formulario y regresa al carrito sin borrar lo capturado. */
  protected volverAlCarrito(): void {
    this.errorDatos.set(null);
    this.cancelarUbicacion();
    this.modalEnviarAbierto.set(false);
  }

  @HostListener('document:keydown.escape')
  protected alPresionarEscape(): void {
    if (this.modalEnviarAbierto()) this.volverAlCarrito();
    else if (this.imagenAmpliada()) this.cerrarImagenAmpliada();
    else if (this.productoEnModal()) this.cerrarModal();
    else if (!this.modalMenuQrAbierto()) this.seguirComprando();
  }

  protected siguientePasoDatos(): void {
    // Solo nombre/teléfono son obligatorios en este paso — si faltan, se
    // marcan como tocados para que se vea el error en rojo, igual que al
    // intentar enviar directo (ver enviarPorWhatsapp()).
    const nombre = this.formCliente.controls.nombre;
    const telefono = this.formCliente.controls.telefono;
    if (nombre.invalid || telefono.invalid) {
      nombre.markAsTouched();
      telefono.markAsTouched();
      this.errorDatos.set(
        nombre.invalid
          ? 'Escribe tu nombre.'
          : telefono.hasError('required')
            ? 'Escribe tu teléfono.'
            : 'Revisa tu teléfono: debe tener 10 dígitos (por ejemplo 844 123 4567). Puedes escribirlo con espacios o guiones.',
      );
      return;
    }
    this.errorDatos.set(null);
    this.pasoModal.set('entrega');
  }

  protected siguientePasoEntrega(): void {
    if (!this.puedeAvanzarEntrega()) {
      this.intentoEntrega.set(true);
      afterNextRender(() => this.irAPendienteEntrega(), { injector: this.injector });
      return;
    }
    this.cancelarUbicacion();
    this.intentoEntrega.set(false);
    this.pasoModal.set('revisar');
  }

  /** 016: lleva la vista y el foco a lo que falta. El foco va a la sección y no al campo, para no abrir el teclado del
   *  celular encima del botón de ubicación. */
  private irAPendienteEntrega(): void {
    const aviso = this.avisoEntrega();
    const el = this.raiz.querySelector<HTMLElement>(
      aviso === 'direccion' ? '.tienda-donde' : aviso === 'modalidad' ? '.tienda-modalidad-tarjeta' : aviso === 'variante' ? '.tienda-modalidades-tarjetas-variante button' : '.tienda-envio-aviso-bloqueo',
    );
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: aviso === 'direccion' ? 'start' : 'center' });
  }

  protected pasoAnterior(): void {
    this.cancelarUbicacion();
    this.pasoModal.set(this.pasoModal() === 'revisar' ? 'entrega' : 'datos');
  }

  // ── Navegación de la barra inferior (Inicio | Productos | Carrito) —
  //    scroll normal del navegador, no cambia de ruta ni de estado. ─────
  protected irAInicio(): void {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  protected irAProductos(): void {
    this.irAResultados(true);
  }

  /** Lleva al inicio de los resultados. Sin `siempre`, solo si ese inicio ya quedó arriba de la pantalla (así no se
   *  mueve la vista cuando el cliente todavía está en la portada). */
  private irAResultados(siempre = false): void {
    const el = this.raiz.querySelector('.tienda-resultados');
    if (!el || (!siempre && el.getBoundingClientRect().top >= 0)) return;
    el.scrollIntoView({ behavior: siempre ? 'smooth' : 'auto', block: 'start' });
  }

  /** Cierra el pedido y deja al cliente donde estaba: misma búsqueda, categoría y posición. */
  protected seguirComprando(): void {
    this.carritoAbierto.set(false);
  }

  protected abrirPedido(): void {
    if (this.modoVisual()) return;
    this.carritoAbierto.set(true);
  }

  /** La barra inferior fija (Inicio | Productos | Carrito) se esconde
   *  mientras cualquier panel/modal ya ocupa la pantalla — para no
   *  "tapar contenido" (ni duplicar el botón de carrito) encima de otro
   *  overlay, tal como pidió el cliente para la barra anterior. */
  protected readonly ocultarNavInferior = computed(
    () =>
      this.carritoAbierto() ||
      this.buscadorEnfocado() ||
      this.modalEnviarAbierto() ||
      this.productoEnModal() !== null ||
      this.modalCompartirAbierto() ||
      this.imagenAmpliada() !== null,
  );

  // ── Ubicación por GPS ──────────────────────────────────────────────
  /** Solo se llama al pulsar el botón: nunca se pide el permiso por adelantado. */
  compartirUbicacion(): void {
    if (this.obteniendoUbicacion()) return; // una solicitud a la vez
    const turno = ++this.secuenciaUbicacion;
    this.ubicacionError.set(null);
    const fallo = (): void => {
      if (turno !== this.secuenciaUbicacion) return;
      this.obteniendoUbicacion.set(false);
      this.ubicacionError.set(
        this.ubicacion()
          ? 'No pudimos actualizar tu ubicación. Conservamos la que ya tenías.'
          : 'No pudimos obtener tu ubicación. Puedes escribir tu dirección para continuar.',
      );
    };
    if (!navigator.geolocation) return fallo();
    this.obteniendoUbicacion.set(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (turno !== this.secuenciaUbicacion) return;
        const { latitude: lat, longitude: lng } = coords;
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return fallo();
        this.ubicacion.set({ lat, lng });
        this.obteniendoUbicacion.set(false);
      },
      fallo,
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  /** Lo que responda el GPS después de esto se ignora. */
  private cancelarUbicacion(): void {
    this.secuenciaUbicacion++;
    this.obteniendoUbicacion.set(false);
    this.ubicacionError.set(null);
  }

  quitarUbicacion(): void {
    this.cancelarUbicacion();
    this.ubicacion.set(null);
  }

  // ── Formato del mensaje de WhatsApp — mismo contenido de siempre
  //    (productos, cantidades, opciones, subtotales, envío, ubicación,
  //    notas), nomás reacomodado en bloques con mayúsculas/títulos para que
  //    se lea más como un pedido formal y menos como una lista suelta. ───
  /** Arma el mensaje de WhatsApp — el FORMATO cambia segun la modalidad de
   *  entrega elegida (ver 43_tienda_modalidades_entrega.sql), pero toda la
   *  informacion que ya se mandaba (productos/opciones/subtotales/total/
   *  ubicacion/notas) se conserva en los 4 formatos. Si la tienda no tiene
   *  ninguna modalidad nueva configurada (modalidadEntrega() queda null -
   *  la inmensa mayoria de las tiendas hoy), se manda EXACTO el mismo
   *  mensaje de siempre, sin ningun cambio. */
  private construirMensaje(nombreCliente: string, telefonoCliente: string, notas: string): string {
    const empresa = this.config()?.empresa;
    const nombreEmpresa = (empresa?.nombre ?? '').toUpperCase();
    const ubicacion = this.ubicacion();
    const modalidad = this.modalidadEntrega();
    const variante = this.variantePlataforma();

    const lineas = this.carrito()
      .map((linea) => {
        const partes = [`${linea.cantidad} \u00d7 ${linea.nombreProducto} \u2014 $${this.subtotalLinea(linea).toFixed(2)}`];
        for (const o of linea.opcionesElegidas) {
          const extra = o.precioAdicional > 0 ? ` (+$${o.precioAdicional.toFixed(2)})` : '';
          partes.push(`   \u2022 ${o.grupoNombre}: ${o.valorNombre}${extra}`);
        }
        return partes.join('\n');
      })
      .join('\n');
    // 91.4.3.12 (H-11): con o sin GPS, la dirección escrita viaja en el mensaje para que la tienda sepa a dónde entregar.
    const direccion = this.formCliente.controls.direccion.value.trim();
    const ubicacionTexto = ubicacion
      ? `https://www.google.com/maps?q=${ubicacion.lat},${ubicacion.lng}` + (direccion ? `\nDirecci\u00f3n: ${direccion}` : '')
      : direccion
        ? `Direcci\u00f3n: ${direccion} (sin ubicaci\u00f3n GPS)`
        : 'No se comparti\u00f3 ubicaci\u00f3n ni direcci\u00f3n.';

    // 016: la nota que se captura al recoger también viaja en el mensaje (antes solo quedaba en Pedidos web).
    const nota = notas.trim() ? ['Nota:', notas.trim(), ''] : [];

    if (modalidad === 'recoleccion') {
      return [
        `PASAR\u00c1 A RECOGER \u2014 ${nombreEmpresa}`,
        '',
        `Cliente: ${nombreCliente}`,
        `Tel\u00e9fono: ${telefonoCliente}`,
        '',
        'PEDIDO',
        lineas,
        '',
        `TOTAL: $${this.totalCarrito().toFixed(2)}`,
        '',
        'Sucursal:',
        empresa?.nombre ?? '',
        'Direcci\u00f3n:',
        empresa?.direccionPublica?.trim() || 'No especificada',
        '',
        ...nota,
        'Pedido generado desde la tienda online \u2014 sujeto a confirmaci\u00f3n de disponibilidad por parte del negocio.',
      ].join('\n');
    }

    if (modalidad === 'plataforma' && variante === 'cliente') {
      return [
        `RECOGE REPARTIDOR DEL CLIENTE \u2014 ${nombreEmpresa}`,
        '',
        `Cliente: ${nombreCliente}`,
        `Tel\u00e9fono: ${telefonoCliente}`,
        '',
        'PEDIDO',
        lineas,
        '',
        `TOTAL PRODUCTOS: $${this.totalCarrito().toFixed(2)}`,
        '',
        'Recoger en:',
        empresa?.nombre ?? '',
        empresa?.direccionPublica?.trim() || 'No especificada',
        '',
        ...nota,
        'El cliente solicitar\u00e1 y pagar\u00e1 su propio servicio de transporte.',
      ].join('\n');
    }

    if (modalidad === 'plataforma' && variante === 'negocio') {
      return [
        'ENV\u00cdO POR PLATAFORMA \u2014 COTIZAR',
        '',
        `Cliente: ${nombreCliente}`,
        `Tel\u00e9fono: ${telefonoCliente}`,
        '',
        'PEDIDO',
        lineas,
        '',
        `TOTAL PRODUCTOS: $${this.totalCarrito().toFixed(2)}`,
        '',
        'Ubicaci\u00f3n del cliente:',
        ubicacionTexto,
        '',
        'Referencias:',
        notas.trim() || 'Sin referencias.',
        '',
        'IMPORTANTE: costo del repartidor pendiente de cotizar y confirmar con el cliente.',
      ].join('\n');
    }

    if (modalidad === 'envio_propio') {
      const envio = this.envioInfo();
      return [
        `ENV\u00cdO DEL NEGOCIO \u2014 ${nombreEmpresa}`,
        '',
        `Cliente: ${nombreCliente}`,
        `Tel\u00e9fono: ${telefonoCliente}`,
        '',
        'PEDIDO',
        lineas,
        '',
        `Subtotal: $${this.totalCarrito().toFixed(2)}`,
        `Env\u00edo: $${(envio?.costo ?? 0).toFixed(2)}${envio?.fueraDeZona ? ' (fuera del radio de entrega habitual)' : ''}`,
        `TOTAL: $${this.totalConEntrega().toFixed(2)}`,
        '',
        'Ubicaci\u00f3n:',
        ubicacionTexto,
        '',
        'Referencias:',
        notas.trim() || 'Sin referencias.',
        '',
        'Pedido generado desde la tienda online \u2014 sujeto a confirmaci\u00f3n de disponibilidad por parte del negocio.',
      ].join('\n');
    }

    const envio = this.envioInfo();
    const totalesPartes = [
      envio
        ? `Env\u00edo estimado (${envio.km.toFixed(1)} km): $${envio.costo.toFixed(2)}${envio.fueraDeZona ? ' (fuera del radio de entrega habitual)' : ''}`
        : '',
      `TOTAL: $${(envio ? this.totalConEnvio() : this.totalCarrito()).toFixed(2)}`,
    ].filter(Boolean);

    return [
      `NUEVO PEDIDO \u2014 ${nombreEmpresa}`,
      '',
      `Cliente: ${nombreCliente}`,
      `Tel\u00e9fono: ${telefonoCliente}`,
      '',
      'PEDIDO',
      lineas,
      '',
      ...totalesPartes,
      '',
      'Ubicaci\u00f3n:',
      ubicacionTexto,
      '',
      'Notas:',
      notas.trim() || 'Sin notas.',
      '',
      'Pedido generado desde la tienda online \u2014 sujeto a confirmaci\u00f3n de disponibilidad por parte del negocio.',
    ].join('\n');
  }

  enviarPorWhatsapp(): void {
    // D-H11: sin ubicación válida, la entrega a domicilio necesita dirección escrita (defensa además del paso Entrega).
    if (this.faltaDireccionEntrega()) {
      this.pasoModal.set('entrega');
      this.intentoEntrega.set(true);
      return;
    }
    if (this.formCliente.invalid) {
      this.formCliente.markAllAsTouched();
      return;
    }
    // Defensa extra — el botón ya viene deshabilitado en el template si no
    // se alcanza el mínimo (ver cumpleMinimo()).
    if (!this.cumpleMinimo()) return;
    const empresa = this.config()?.empresa;
    const telefono = telefonoWhatsapp(empresa?.telefono);
    if (!telefono) return;
    const v = this.formCliente.getRawValue();
    const mensaje = this.construirMensaje(v.nombre.trim(), v.telefono.trim(), v.notas);
    // window.open() va PRIMERO y sin await — tiene que quedar dentro del
    // mismo gesto de clic del usuario o el navegador bloquea el popup.
    window.open(`https://wa.me/${telefono}?text=${encodeURIComponent(mensaje)}`, '_blank');

    // Registro ligero "en segundo plano" para que el pedido también
    // aparezca en Ventas → Pedidos web (ver tienda-publica.service.ts) —
    // nunca bloquea ni retrasa el WhatsApp de arriba, que es el canal real:
    // si esto falla, el cliente ya recibió igual su WhatsApp.
    // 016: en recolección no viajan la ubicación ni la dirección de una modalidad elegida antes.
    const entrega = this.entregaADomicilio();
    const ubicacion = entrega ? this.ubicacion() : null;
    const direccion = entrega ? v.direccion.trim() : '';
    this.tiendaService
      .crearPedidoPendiente(this.clave, {
        nombre: v.nombre.trim(),
        telefono: v.telefono.trim(),
        // 91.4.3.12 (H-11): la dirección escrita queda en las notas del pedido (sin cambiar el contrato del servidor).
        notas: [direccion ? `Dirección: ${direccion}` : '', v.notas.trim()].filter(Boolean).join(' · '),
        lat: ubicacion?.lat ?? null,
        lng: ubicacion?.lng ?? null,
        items: this.carrito(),
        total: this.totalCarrito(),
      })
      .catch(() => {
        /* silencioso a propósito — ver comentario arriba */
      });

    // guardarUltimoPedido() primero (guarda ESTE carrito para "volver a
    // pedir lo mismo") y RECIÉN DESPUÉS se vacía — si no, el cliente se
    // queda con el pedido que ya mandó todavía puesto en el carrito y no
    // puede arrancar uno nuevo sin quitar manualmente cada línea. Las
    // notas son del pedido que se fue, así que también se limpian; nombre
    // y teléfono NO, para no pedírselos de nuevo si hace otro pedido
    // seguido en la misma tienda.
    this.guardarUltimoPedido();
    this.carrito.set([]);
    this.formCliente.patchValue({ notas: '' });
    this.quitarUbicacion();
    this.modalidadEntrega.set(null);
    this.variantePlataforma.set(null);
    this.modalEnviarAbierto.set(false);
    // También se cierra el carrito (no solo el modal de enviar) — así el
    // cliente regresa derecho al catálogo de la tienda para agregar otro
    // producto, en vez de quedarse viendo el panel del carrito ya vacío.
    this.carritoAbierto.set(false);
    this.mostrarConfeti();
    this.mostrarExitoEnvio(
      `¡Tu pedido está listo! Te enviamos a WhatsApp para confirmar disponibilidad con ${empresa?.nombre ?? 'el negocio'}.`,
    );
  }

  // ── "Volver a pedir lo mismo" ─────────────────────────────────────
  private claveUltimoPedido(): string {
    return `tienda-ultimo-pedido-${this.clave}`;
  }

  private guardarUltimoPedido(): void {
    try {
      localStorage.setItem(this.claveUltimoPedido(), JSON.stringify(this.carrito()));
      this.ultimoPedidoDisponible.set(true);
    } catch {
      // localStorage puede no estar disponible (modo privado, etc.) — no es crítico.
    }
  }

  /** Carga el último pedido guardado DE VUELTA al carrito actual (lo
   *  reemplaza, no lo suma) — el cliente lo puede seguir editando antes de
   *  mandarlo de nuevo, igual que cualquier otro carrito armado a mano. */
  volverAPedir(): void {
    try {
      const guardado = localStorage.getItem(this.claveUltimoPedido());
      if (!guardado) return;
      // La foto pudo cambiar desde entonces: se usa la del catálogo ya cargado, sin consultar de nuevo (057).
      const vigentes = new Map([...this.productosDestacados(), ...this.productos()].map((p) => [p.id, p.fotoThumbUrl]));
      this.carrito.set((JSON.parse(guardado) as LineaCarritoTienda[]).map((l) => (vigentes.has(l.productoId) ? { ...l, fotoProducto: vigentes.get(l.productoId)! } : l)));
    } catch {
      // dato corrupto o de una versión vieja del carrito — se ignora.
    }
  }

  // ── Compartir (copiar link / código QR) ───────────────────────────
  protected linkTienda(): string {
    return window.location.href;
  }

  protected qrTienda(): string {
    return `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(this.linkTienda())}`;
  }

  abrirCompartir(): void {
    this.linkCopiado.set(false);
    this.modalCompartirAbierto.set(true);
  }

  async copiarLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.linkTienda());
      this.linkCopiado.set(true);
      setTimeout(() => this.linkCopiado.set(false), 2000);
    } catch {
      // Sin permiso/soporte de portapapeles — el link ya está visible en el
      // modal para copiarlo a mano.
    }
  }

  /** Descarga el PNG del QR como archivo en vez de solo abrirlo — si el
   *  navegador bloquea el fetch (CORS raro, sin red, etc.) cae a abrirlo en
   *  una pestaña nueva, donde igual se puede guardar con clic derecho. */
  async descargarQr(): Promise<void> {
    try {
      const respuesta = await fetch(this.qrTienda());
      const blob = await respuesta.blob();
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = `qr-tienda-${this.clave}.png`;
      enlace.click();
      URL.revokeObjectURL(url);
    } catch {
      window.open(this.qrTienda(), '_blank');
    }
  }

  // ── Metadatos (título/Open Graph) y "Agregar a pantalla de inicio" ──
  /** Pone el título de la pestaña y las etiquetas Open Graph/Twitter con
   *  los datos de ESTA empresa — ayuda cuando el link se abre directo o en
   *  apps que sí renderizan la página antes de armar la vista previa.
   *  OJO: WhatsApp/Facebook arman su tarjeta leyendo el HTML tal cual lo
   *  sirve el hosting, SIN ejecutar JavaScript — como este sitio es una SPA
   *  de Angular en GitHub Pages (sin server-side rendering), esas apps en
   *  particular van a seguir mostrando el título/ícono genérico de Saurix
   *  en la vista previa del link, aunque esto sí corrija el título de la
   *  pestaña y sirva si algún día se agrega prerenderizado por ruta. */
  private actualizarMetadatos(empresa: EmpresaTienda): void {
    const titulo = `${empresa.nombre} · Tienda en línea`;
    const descripcion = empresa.descripcion || `Arma tu pedido en ${empresa.nombre} y mándalo por WhatsApp.`;
    this.titleService.setTitle(titulo);
    this.metaService.updateTag({ name: 'description', content: descripcion });
    this.metaService.updateTag({ property: 'og:title', content: titulo });
    this.metaService.updateTag({ property: 'og:description', content: descripcion });
    this.metaService.updateTag({ property: 'og:type', content: 'website' });
    this.metaService.updateTag({ property: 'og:url', content: window.location.href });
    this.metaService.updateTag({ name: 'twitter:title', content: titulo });
    this.metaService.updateTag({ name: 'twitter:description', content: descripcion });
    if (empresa.logo) {
      this.metaService.updateTag({ property: 'og:image', content: empresa.logo });
      this.metaService.updateTag({ name: 'twitter:card', content: 'summary_large_image' });
      this.metaService.updateTag({ name: 'twitter:image', content: empresa.logo });
    }
    this.actualizarAccesoDirecto(empresa);
  }

  /** Manifest + ícono dinámicos (por tienda) para que "Agregar a pantalla
   *  de inicio" use el nombre/logo del negocio en vez del genérico de
   *  Saurix — sin service worker (eso es harina de otro costal, afecta a
   *  toda la app): nomás el ícono/nombre al agregarlo a mano desde el menú
   *  del navegador, no el banner automático de "Instalar" de Android. */
  private actualizarAccesoDirecto(empresa: EmpresaTienda): void {
    try {
      const manifest = {
        name: empresa.nombre,
        short_name: empresa.nombre.slice(0, 30),
        start_url: window.location.pathname,
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#2563eb',
        icons: empresa.logo
          ? [
              { src: empresa.logo, sizes: '192x192', type: 'image/jpeg' },
              { src: empresa.logo, sizes: '512x512', type: 'image/jpeg' },
            ]
          : [],
      };
      if (this.urlManifestAnterior) URL.revokeObjectURL(this.urlManifestAnterior);
      const url = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: 'application/json' }));
      this.urlManifestAnterior = url;

      if (!this.linkManifest) {
        this.linkManifest = document.createElement('link');
        this.linkManifest.rel = 'manifest';
        document.head.appendChild(this.linkManifest);
      }
      this.linkManifest.href = url;

      if (empresa.logo) {
        if (!this.linkIcono) {
          this.linkIcono = document.createElement('link');
          this.linkIcono.rel = 'apple-touch-icon';
          document.head.appendChild(this.linkIcono);
        }
        this.linkIcono.href = empresa.logo;
      }
    } catch {
      // Navegador sin soporte de Blob/manifest dinámico — el catálogo sigue
      // funcionando igual, nomás sin el ícono personalizado al agregarlo.
    }
  }
}

/** 91.4.3.12 (H-10): teléfono de México — 10 dígitos nacionales; se aceptan espacios, guiones, paréntesis y el
 *  prefijo de país +52 (o 52 / 521) si el cliente lo escribe. No se agrega ni se inventa ningún prefijo. */
export function validarTelefonoMexico(control: AbstractControl): ValidationErrors | null {
  const valor = String(control.value ?? '').trim();
  if (!valor) return null; // «required» se valida aparte
  if (!/^[+\d\s().-]+$/.test(valor)) return { telefono: true };
  const digitos = valor.replace(/\D/g, '');
  const valido = digitos.length === 10 || (digitos.length === 12 && digitos.startsWith('52')) || (digitos.length === 13 && digitos.startsWith('521'));
  return valido ? null : { telefono: true };
}

/** 051: enlace de WhatsApp del negocio. wa.me exige el país; si el negocio capturó solo sus 10 dígitos de México, se antepone 52. */
export function telefonoWhatsapp(telefono: string | null | undefined): string {
  const digitos = (telefono ?? '').replace(/\D/g, '');
  return digitos.length === 10 ? '52' + digitos : digitos;
}
