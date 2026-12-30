import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { DataClientService, FILTRO_BUSQUEDA } from '../../../core/services/data-client.service';
import { MODULOS_VENDIBLES } from '../../../core/services/licencia-modulos.service';
import { AuthService } from '../../../core/services/auth.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { ToastService } from '../../../shared/services/toast.service';
import { PreferenciasGridService } from '../../../shared/services/preferencias-grid.service';
import { ColumnaTabla, DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { hashPassword } from '../../../shared/utils/password.util';
import type { ModoTienda } from '../../tienda/tienda.model';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { AlmacenamientoUsoComponent } from '../almacenamiento/almacenamiento-uso.component';
import { funcionNoDisponible, ZONAS_HORARIAS_MEXICO } from '../../../shared/utils/dia-comercial.util';
import { AyudaComponent } from '../../../shared/components/ayuda/ayuda.component';

/** Nombre de cada día, en el mismo orden/índice que Date.getDay() en JS
 *  (0 = domingo) — así horarioAtencion[].dia se puede usar directo para
 *  comparar contra "hoy" en el navegador (ver catalogo-tienda.component.ts). */
const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

export interface HorarioDiaEmpresa {
  dia: number;
  abre: string;
  cierra: string;
  cerrado: boolean;
}

/** Fila por defecto para los 7 días al abrir "Nueva empresa" o si una
 *  empresa existente no tiene horario guardado todavía — cerrado domingo,
 *  9 a 6 el resto, nomás como punto de partida razonable para editar. */
function horarioPorDefecto(): HorarioDiaEmpresa[] {
  return DIAS_SEMANA.map((_, dia) => ({ dia, abre: '09:00', cierra: '18:00', cerrado: dia === 0 }));
}

/** Corrección 01 (SAURIX-MOD-001): los módulos contratables ya no se listan a mano aquí.
 *  Se leen del catálogo central `seguridad.modulo_catalogo` (nombre, clave, orden,
 *  `vendible` y `activo`) y se cruzan con `MODULOS_VENDIBLES` de licencia-modulos.service.ts,
 *  la única lista en código: los módulos que ESTA versión de Angular implementa. Así un
 *  módulo del catálogo aún no implementado (p. ej. Servicios) no se ofrece, y uno nuevo
 *  aparece en cuanto existe en el catálogo y en la aplicación.
 *  Seguridad y Panel de control no están en el catálogo: son base del sistema. */
interface ModuloCatalogo {
  clave: string;
  nombre: string;
  orden: number;
}

interface ModuloEmpresaFila {
  clave: string;
  nombre: string;
  activo: boolean;
}

/** Pestañas del modal "Editar/Nueva empresa" (ver empresas.component.html) —
 *  solo reorganiza visualmente el mismo formGroup de siempre, ningun campo
 *  cambia de control ni de nombre. */
type TabEmpresa = 'general' | 'tienda' | 'entrega' | 'apariencia' | 'almacenamiento';

/** A que pestaña pertenece cada control — se usa solo para saltar a la
 *  pestaña correcta si "Guardar" falla por un campo invalido que quedo en
 *  una pestaña no visible en ese momento (ver guardarEmpresa()). */
const TAB_POR_CONTROL: Record<string, TabEmpresa> = {
  clave: 'general',
  nombre: 'general',
  activo: 'general',
  maxUsuarios: 'general',
  catalogoPublicoActivo: 'tienda',
  modoTienda: 'tienda',
  descripcionPublica: 'tienda',
  telefonoPedidos: 'tienda',
  correoPedidos: 'tienda',
  pedidoMinimo: 'tienda',
  metodosPagoTexto: 'tienda',
  horarioActivo: 'tienda',
  volverPedirActivo: 'tienda',
  envioOrigenLat: 'entrega',
  envioOrigenLng: 'entrega',
  envioPrecioKm: 'entrega',
  envioMinimo: 'entrega',
  envioDistanciaMaximaKm: 'entrega',
  envioPropioActivo: 'entrega',
  envioPropioPedidoMinimo: 'entrega',
  recoleccionActiva: 'entrega',
  direccionPublica: 'entrega',
  envioPlataformaActivo: 'entrega',
  envioPlataformaNegocioSolicita: 'entrega',
  envioPlataformaClienteSolicita: 'entrega',
  colorAcentoActivo: 'apariencia',
  colorAcento: 'apariencia',
  colorTextoBannerActivo: 'apariencia',
  colorTextoBanner: 'apariencia',
  portadaMostrarNombre: 'apariencia',
  portadaMostrarDescripcion: 'apariencia',
};

export interface Empresa {
  /** 91.4.3.13 (D-ZONA): zona horaria IANA del día comercial; null = hereda la predeterminada del sistema. */
  zonaHoraria?: string | null;
  id: number;
  clave: string;
  nombre: string;
  activo: boolean;
  /** Tope de usuarios activos para esta empresa; null/undefined = sin límite. */
  maxUsuarios?: number | null;
  fechaCreacion?: string;
  // ── Tienda pública (ver /tienda y /tienda/:clave) ──────────────────
  /** Texto corto para el portal/catálogo público; null = sin descripción. */
  descripcionPublica?: string | null;
  /** Teléfono (WhatsApp) al que llega el pedido armado por el cliente. */
  telefonoPedidos?: string | null;
  /** Correo alterno/adicional al que también puede llegar el pedido. */
  correoPedidos?: string | null;
  /** Logo en base64 (data URL) para el portal — mismo criterio que Producto.foto. */
  logoPublico?: string | null;
  /** Imagen de portada (hero de la tienda) en base64 (data URL) — mismo
   *  mecanismo que logoPublico (trigger -> edge function tienda-imagenes ->
   *  Storage -> imagen_portada_url). Opcional: si la empresa no la
   *  configura, el hero sigue usando automáticamente la foto de un
   *  producto destacado (ver heroImagenUrl() en catalogo-tienda.component.ts). */
  imagenPortadaPublica?: string | null;
  /** Si está en false, /tienda/:clave de esta empresa no muestra nada (y no
   *  aparece en el portal /tienda), aunque la empresa esté activa. */
  catalogoPublicoActivo?: boolean;
  /** Modo de funcionamiento de la tienda pública (sustituye al antiguo
   *  catalogoPublicoAceptaPedidos): 'menu_visual' (solo consulta, sin
   *  carrito), 'menu_orden' (Menú + Mi orden: el cliente arma una orden y
   *  la muestra en caja con folio/QR, NO es un pedido en línea ni una
   *  venta), 'pedidos_online' (flujo completo actual de carrito/entrega).
   *  Default 'pedidos_online' (no cambia tiendas ya configuradas). */
  modoTienda?: ModoTienda;
  /** null/vacío = sin horario configurado (la tienda no muestra el badge de
   *  abierto/cerrado). Un arreglo con los 7 días = horario completo. */
  horarioAtencion?: HorarioDiaEmpresa[] | null;
  /** Texto libre (p.ej. "Efectivo", "Transferencia") — sin catálogo cerrado. */
  metodosPago?: string[] | null;
  /** null/0 = sin pedido mínimo. */
  pedidoMinimo?: number | null;
  /** Si está en false, la tienda no ofrece "volver a pedir lo mismo" aunque
   *  el cliente tenga un pedido anterior guardado en su navegador. Default
   *  true (no cambia el comportamiento de tiendas ya configuradas). */
  volverPedirActivo?: boolean;
  /** Hex (p.ej. "#e11d48") para los botones/insignias de SU tienda pública
   *  — null/vacío = usa el azul por defecto del frontend. */
  colorAcento?: string | null;
  /** Hex para el TEXTO del banner (independiente de colorAcento, que es el
   *  fondo) — null/vacío = usa el blanco por defecto del frontend. */
  colorTextoBanner?: string | null;
  /** Estabilización 001 (script 180): mostrar el nombre / la descripción en la portada de la tienda (por omisión sí). */
  portadaMostrarNombre?: boolean;
  portadaMostrarDescripcion?: boolean;
  // ── Envío por distancia (línea recta) — ver catalogo-tienda.component.ts ──
  /** Ubicación del negocio; null = envío por distancia desactivado. */
  envioOrigenLat?: number | null;
  envioOrigenLng?: number | null;
  /** null/0 junto con lo anterior = desactivado. */
  envioPrecioKm?: number | null;
  /** Cargo mínimo de envío; null = sin mínimo. */
  envioMinimo?: number | null;
  /** Radio de entrega; null = sin límite (no bloquea, solo advierte). */
  envioDistanciaMaximaKm?: number | null;
  // ── Modalidades de entrega (ver 43_tienda_modalidades_entrega.sql) ──
  /** Apaga/prende TEMPORALMENTE el envío de arriba (no borra su config). */
  envioPropioActivo?: boolean;
  /** Mínimo de subtotal para poder elegir "Envío del negocio"; null = sin mínimo. */
  envioPropioPedidoMinimo?: number | null;
  /** "Pasar a recoger en sucursal" — sin GPS, sin costo. */
  recoleccionActiva?: boolean;
  /** Dirección en texto para mostrar en "Pasar a recoger"; null = no se muestra. */
  direccionPublica?: string | null;
  /** "Envío por plataforma" (Uber/inDrive/etc.) — Saurix no integra ninguna
   *  API ni calcula tarifas, solo prepara la información para que el
   *  negocio cotice el repartidor aparte. */
  envioPlataformaActivo?: boolean;
  /** Variante A: el negocio cotiza y solicita el repartidor. */
  envioPlataformaNegocioSolicita?: boolean;
  /** Variante B: el cliente solicita y paga su propio repartidor. */
  envioPlataformaClienteSolicita?: boolean;
}

/**
 * Seguridad → Empresas (solo superadministrador, solo en la Nube).
 * Cada empresa es un cliente: sus datos están separados de los demás por
 * empresa_id + RLS (ver supabase/migrations/09 y 11).
 *  - Alta / edición / activar-desactivar empresas. Al crear una, la base le
 *    siembra sus Listas de valores iniciales.
 *  - "Primer admin": crea el usuario administrador de esa empresa (Edge
 *    Function admin-usuarios).
 *  - "Entrar": el superadmin pasa a trabajar DENTRO de esa empresa (modo
 *    soporte) hasta que regrese a la suya desde la etiqueta de arriba.
 */
@Component({
  selector: 'app-empresas',
  standalone: true,
  imports: [AyudaComponent, ReactiveFormsModule, DataTableComponent, ConfirmDialogComponent, AlmacenamientoUsoComponent],
  templateUrl: './empresas.component.html',
  styleUrl: './empresas.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EmpresasComponent implements OnInit, OnDestroy {
  private readonly data = inject(DataClientService);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder);
  protected readonly toast = inject(ToastService);
  protected readonly preferenciasGrid = inject(PreferenciasGridService);
  private readonly sb = inject(SupabaseService).cliente;

  protected readonly permitido = this.auth.usuarioActual()?.esSuperadmin === true;
  /** Mandato 91.4.3.5 (145): pestaña «Almacenamiento» (capacidad de documentos) — solo con el script 145 aplicado. */
  protected readonly cuotasAlmacenamiento = FUNCIONES_SERVIDOR.cuotasAlmacenamiento;
  /** Estabilización 001: opciones de texto sobre la portada (script 180). */
  protected readonly portadaOpciones = FUNCIONES_SERVIDOR.portadaOpciones;

  protected readonly empresas = signal<Empresa[]>([]);
  protected readonly cargando = signal(false);
  protected readonly empresaEnEdicion = signal<Empresa | null>(null);
  protected readonly modalEmpresa = signal(false);
  /** Pestaña visible del modal de Editar/Nueva empresa — ver TabEmpresa. */
  protected readonly tabActivaEmpresa = signal<TabEmpresa>('general');
  protected readonly aEliminar = signal<Empresa | null>(null);
  /** Eliminar una empresa ahora SÍ borra todo lo suyo (ver eliminar_empresa()
   *  en la migración 31) — por lo irreversible/destructivo que es, se pide
   *  teclear la CLAVE de la empresa para habilitar el botón, en vez de un
   *  simple sí/no (mismo criterio que confirmaciones de borrado masivo en
   *  otras plataformas: GitHub, etc.). */
  protected readonly textoConfirmacionEliminar = signal('');
  protected readonly eliminando = signal(false);
  protected readonly eliminarHabilitado = computed(
    () => this.textoConfirmacionEliminar().trim().toLowerCase() === (this.aEliminar()?.clave ?? '').toLowerCase(),
  );
  protected readonly empresaParaAdmin = signal<Empresa | null>(null);
  protected readonly empresaParaEntrar = signal<Empresa | null>(null);
  protected readonly guardando = signal(false);

  // ── Módulos contratados ──────────────────────────────────────────
  protected readonly empresaParaModulos = signal<Empresa | null>(null);
  protected readonly modulosDeEmpresa = signal<ModuloEmpresaFila[]>([]);
  protected readonly cargandoModulos = signal(false);

  protected readonly columnas: ColumnaTabla<Empresa>[] = [
    { campo: 'clave', etiqueta: 'Clave' },
    { campo: 'nombre', etiqueta: 'Nombre' },
    {
      campo: 'activo',
      etiqueta: 'Activa',
      formatear: (f) => (f.activo ? 'Sí' : 'No'),
      claseValor: (f) => (f.activo ? 'grid-badge-success' : 'grid-badge-muted'),
    },
    {
      campo: 'maxUsuarios',
      etiqueta: 'Máx. usuarios',
      formatear: (f) => (f.maxUsuarios ? String(f.maxUsuarios) : 'Sin límite'),
    },
    {
      campo: 'fechaCreacion',
      etiqueta: 'Alta',
      formatear: (f) => (f.fechaCreacion ? f.fechaCreacion.slice(0, 10) : ''),
    },
    {
      campo: 'catalogoPublicoActivo',
      etiqueta: 'Tienda pública',
      formatear: (f) => {
        if (!f.catalogoPublicoActivo) return 'Apagada';
        const sufijo =
          f.modoTienda === 'menu_visual' ? ' (menú visual)' : f.modoTienda === 'menu_orden' ? ' (menú + mi orden)' : '';
        return `/tienda/${f.clave}${sufijo}`;
      },
      claseValor: (f) => (f.catalogoPublicoActivo ? 'grid-badge-success' : 'grid-badge-muted'),
    },
  ];

  protected readonly formEmpresa = this.fb.nonNullable.group({
    clave: ['', [Validators.required, Validators.pattern(/^[a-z0-9-]{2,30}$/)]],
    nombre: ['', [Validators.required, Validators.maxLength(80)]],
    activo: [true],
    // Vacío = sin límite de usuarios.
    maxUsuarios: this.fb.control<number | null>(null, [Validators.min(1)]),
    // 91.4.3.13 (D-ZONA): '' = hereda la zona predeterminada (Ciudad de México).
    zonaHoraria: [''],
    // ── Tienda pública ────────────────────────────────────────────────
    catalogoPublicoActivo: [false],
    modoTienda: this.fb.nonNullable.control<ModoTienda>('pedidos_online'),
    descripcionPublica: ['', [Validators.maxLength(200)]],
    telefonoPedidos: ['', [Validators.maxLength(30)]],
    correoPedidos: ['', [Validators.maxLength(120)]],
    // Vacío = sin pedido mínimo.
    pedidoMinimo: this.fb.control<number | null>(null, [Validators.min(0)]),
    // Texto libre separado por comas (p.ej. "Efectivo, Transferencia") — se
    // parte a un arreglo al guardar, ver guardarEmpresa().
    metodosPagoTexto: ['', [Validators.maxLength(200)]],
    // Interruptor del horario — si está apagado, horarioFilas() NO se manda
    // (la tienda no muestra el badge de abierto/cerrado), aunque las filas
    // ya tengan valores de antes de apagarlo.
    horarioActivo: [false],
    // Apagarlo no borra el pedido guardado en el navegador del cliente,
    // solo deja de ofrecer el banner — ver guardarEmpresa().
    volverPedirActivo: [true],
    // Vacío = sin color propio (usa el azul por defecto) — <input type=color>
    // siempre manda un hex, así que el campo vacío se controla con un
    // checkbox aparte (colorAcentoActivo) en vez de un valor especial.
    colorAcentoActivo: [false],
    colorAcento: ['#2563eb'],
    // Mismo patrón que colorAcento, pero para el texto del banner (su
    // fondo) — por defecto blanco, que es lo que ya se veía antes de que
    // existiera esta opción.
    colorTextoBannerActivo: [false],
    colorTextoBanner: ['#ffffff'],
    // Estabilización 001: por omisión la portada muestra nombre y descripción (comportamiento anterior).
    portadaMostrarNombre: [true],
    portadaMostrarDescripcion: [true],
    // ── Envío por distancia (línea recta) — null/vacío en origen o precio
    // por km = desactivado, ver catalogo-tienda.component.ts. ──────────
    envioOrigenLat: this.fb.control<number | null>(null),
    envioOrigenLng: this.fb.control<number | null>(null),
    envioPrecioKm: this.fb.control<number | null>(null, [Validators.min(0)]),
    envioMinimo: this.fb.control<number | null>(null, [Validators.min(0)]),
    envioDistanciaMaximaKm: this.fb.control<number | null>(null, [Validators.min(0)]),
    // ── Modalidades de entrega ──────────────────────────────────────
    envioPropioActivo: [true],
    envioPropioPedidoMinimo: this.fb.control<number | null>(null, [Validators.min(0), Validators.pattern(/^\d*$/)]),
    recoleccionActiva: [false],
    direccionPublica: ['', [Validators.maxLength(200)]],
    envioPlataformaActivo: [false],
    envioPlataformaNegocioSolicita: [true],
    envioPlataformaClienteSolicita: [false],
  });

  // ── Logo de la tienda pública (mismo patrón que fotoActual en productos.component.ts) ──
  protected readonly logoActual = signal<string>('');
  protected readonly logoAmpliado = signal(false);
  protected readonly portadaActual = signal<string>('');
  protected readonly portadaAmpliada = signal(false);

  // ── Horario de atención (ver HorarioDiaEmpresa arriba) — vive en un
  // signal aparte (no en el FormGroup) porque son 7 filas editables, mismo
  // criterio que logoActual: se arma al abrir el modal y se lee al guardar. ──
  protected readonly nombresDias = DIAS_SEMANA;
  protected readonly horarioFilas = signal<HorarioDiaEmpresa[]>(horarioPorDefecto());

  // ── "Usar mi ubicación actual" para el origen del envío ─────────────
  protected readonly obteniendoUbicacionEnvio = signal(false);
  protected readonly errorUbicacionEnvio = signal<string | null>(null);

  protected readonly formAdmin = this.fb.nonNullable.group({
    nombreUsuario: ['', [Validators.required, Validators.minLength(4)]],
    nombre: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(30)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8)]],
  });

  ngOnInit(): void {
    void this.sb.schema('seguridad').rpc('fn_dia_comercial', {}).then(({ error }) => this.zonaDisponible.set(!funcionNoDisponible(error)));
    // Usa todo el ancho disponible (ver html[data-wide='grid'] en styles.scss),
    // igual que Usuarios, en vez del ancho angosto por defecto.
    document.documentElement.setAttribute('data-wide', 'grid');
    // Mandato 90.5: sin consulta al entrar (grid vacío hasta "Buscar").
    // Si el modo deja de ser "pedidos_online" la pestaña "Entrega" se oculta
    // (ver .html) — si el usuario estaba parado ahi, lo manda a "Tienda
    // pública" para que no se quede en una pestaña que ya no existe. Esto
    // NUNCA borra valores de envío/entrega, solo cambia qué pestaña se ve.
    this.formEmpresa.controls.modoTienda.valueChanges.subscribe((modo) => {
      if (modo !== 'pedidos_online' && this.tabActivaEmpresa() === 'entrega') {
        this.tabActivaEmpresa.set('tienda');
      }
    });
  }

  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
  }

  // ── Mandato 90.5 (Bloque L) — SAURIX-CAT-001 v1.1 ─────────────────────
  // Antes: list('Empresa') COMPLETO al entrar (incluyendo logo, portada,
  // horarios, métodos de pago y configuración de tienda de cada empresa).
  // Ahora: grid vacío hasta "Buscar"; búsqueda por clave/nombre en el
  // servidor (en edición vs aplicada); página/orden/conteo reales; solo
  // las columnas del grid. Editar pide la empresa completa por id.
  protected readonly haBuscado = signal(false);
  protected readonly busquedaEnEdicion = signal('');
  private busquedaAplicada = '';
  protected readonly paginaActual = signal(1);
  protected readonly totalFiltrado = signal(0);
  protected readonly columnaOrden = signal<keyof Empresa & string>('nombre');
  protected readonly direccionOrden = signal<'asc' | 'desc'>('asc');
  private secuenciaEmpresas = 0;
  private abriendoEdicion = false;

  protected buscar(): void {
    this.haBuscado.set(true);
    this.busquedaAplicada = this.busquedaEnEdicion().trim();
    this.paginaActual.set(1);
    this.cargar();
  }

  protected limpiarFiltros(): void {
    this.busquedaEnEdicion.set('');
  }

  protected onPaginaCambio(pagina: number): void {
    this.paginaActual.set(pagina);
    this.cargar();
  }

  protected onOrdenCambio(evento: { campo: keyof Empresa & string; direccion: 'asc' | 'desc' }): void {
    this.columnaOrden.set(evento.campo);
    this.direccionOrden.set(evento.direccion);
    this.paginaActual.set(1);
    this.cargar();
  }

  cargar(): void {
    if (!this.haBuscado()) return;
    const tamanio = Math.max(1, this.preferenciasGrid.tamanoPagina());
    const desde = (this.paginaActual() - 1) * tamanio;
    const filtro: Record<string, unknown> = {};
    if (this.busquedaAplicada) filtro[FILTRO_BUSQUEDA] = { columnas: ['clave', 'nombre'], texto: this.busquedaAplicada };
    const miSecuencia = ++this.secuenciaEmpresas;
    this.cargando.set(true);
    this.data
      .listarPagina<Empresa>('Empresa', filtro, desde, tamanio, { columna: this.columnaOrden(), direccion: this.direccionOrden() }, {
        columnas: ['id', 'clave', 'nombre', 'activo', 'maxUsuarios', 'fechaCreacion', 'catalogoPublicoActivo', 'modoTienda'],
      })
      .subscribe({
        next: ({ filas, total }) => {
          if (miSecuencia !== this.secuenciaEmpresas) return;
          this.empresas.set(filas);
          this.totalFiltrado.set(total);
          this.cargando.set(false);
        },
        error: () => {
          if (miSecuencia !== this.secuenciaEmpresas) return;
          this.cargando.set(false);
        },
      });
  }

  // ── Alta / edición ────────────────────────────────────────────────
  nueva(): void {
    this.empresaEnEdicion.set(null);
    this.formEmpresa.reset({
      clave: '',
      nombre: '',
      activo: true,
      maxUsuarios: null,
      zonaHoraria: '',
      catalogoPublicoActivo: false,
      modoTienda: 'pedidos_online' as ModoTienda,
      descripcionPublica: '',
      telefonoPedidos: '',
      correoPedidos: '',
      pedidoMinimo: null,
      metodosPagoTexto: '',
      horarioActivo: false,
      volverPedirActivo: true,
      colorAcentoActivo: false,
      colorAcento: '#2563eb',
      colorTextoBannerActivo: false,
      colorTextoBanner: '#ffffff',
      portadaMostrarNombre: true,
      portadaMostrarDescripcion: true,
      envioOrigenLat: null,
      envioOrigenLng: null,
      envioPrecioKm: null,
      envioMinimo: null,
      envioDistanciaMaximaKm: null,
      envioPropioActivo: true,
      envioPropioPedidoMinimo: null,
      recoleccionActiva: false,
      direccionPublica: '',
      envioPlataformaActivo: false,
      envioPlataformaNegocioSolicita: true,
      envioPlataformaClienteSolicita: false,
    });
    this.logoActual.set('');
    this.logoAmpliado.set(false);
    this.portadaActual.set('');
    this.portadaAmpliada.set(false);
    this.horarioFilas.set(horarioPorDefecto());
    this.errorUbicacionEnvio.set(null);
    this.formEmpresa.controls.clave.enable();
    this.tabActivaEmpresa.set('general');
    this.modalEmpresa.set(true);
  }

  /** La fila del grid solo trae 8 columnas: se pide la empresa completa
   *  por id antes de abrir el formulario (una vez aunque haya doble clic). */
  editar(fila: Empresa): void {
    if (this.abriendoEdicion) return;
    this.abriendoEdicion = true;
    this.data.getById<Empresa>('Empresa', fila.id).subscribe({
      next: (empresa) => {
        this.abriendoEdicion = false;
        this.abrirEdicion(empresa);
      },
      error: () => (this.abriendoEdicion = false),
    });
  }

  private abrirEdicion(empresa: Empresa): void {
    this.empresaEnEdicion.set(empresa);
    const horarioGuardado = empresa.horarioAtencion ?? [];
    this.formEmpresa.reset({
      clave: empresa.clave,
      nombre: empresa.nombre,
      activo: empresa.activo,
      maxUsuarios: empresa.maxUsuarios ?? null,
      zonaHoraria: empresa.zonaHoraria ?? '',
      catalogoPublicoActivo: empresa.catalogoPublicoActivo ?? false,
      modoTienda: empresa.modoTienda ?? ('pedidos_online' as ModoTienda),
      descripcionPublica: empresa.descripcionPublica ?? '',
      telefonoPedidos: empresa.telefonoPedidos ?? '',
      correoPedidos: empresa.correoPedidos ?? '',
      pedidoMinimo: empresa.pedidoMinimo ?? null,
      metodosPagoTexto: (empresa.metodosPago ?? []).join(', '),
      horarioActivo: horarioGuardado.length > 0,
      volverPedirActivo: empresa.volverPedirActivo ?? true,
      colorAcentoActivo: !!empresa.colorAcento,
      colorAcento: empresa.colorAcento ?? '#2563eb',
      colorTextoBannerActivo: !!empresa.colorTextoBanner,
      colorTextoBanner: empresa.colorTextoBanner ?? '#ffffff',
      portadaMostrarNombre: empresa.portadaMostrarNombre !== false,
      portadaMostrarDescripcion: empresa.portadaMostrarDescripcion !== false,
      envioOrigenLat: empresa.envioOrigenLat ?? null,
      envioOrigenLng: empresa.envioOrigenLng ?? null,
      envioPrecioKm: empresa.envioPrecioKm ?? null,
      envioMinimo: empresa.envioMinimo ?? null,
      envioDistanciaMaximaKm: empresa.envioDistanciaMaximaKm ?? null,
      envioPropioActivo: empresa.envioPropioActivo ?? true,
      envioPropioPedidoMinimo: empresa.envioPropioPedidoMinimo ?? null,
      recoleccionActiva: empresa.recoleccionActiva ?? false,
      direccionPublica: empresa.direccionPublica ?? '',
      envioPlataformaActivo: empresa.envioPlataformaActivo ?? false,
      envioPlataformaNegocioSolicita: empresa.envioPlataformaNegocioSolicita ?? true,
      envioPlataformaClienteSolicita: empresa.envioPlataformaClienteSolicita ?? false,
    });
    this.errorUbicacionEnvio.set(null);
    this.logoActual.set(empresa.logoPublico ?? '');
    this.logoAmpliado.set(false);
    this.portadaActual.set(empresa.imagenPortadaPublica ?? '');
    this.portadaAmpliada.set(false);
    // Rellena los 7 días — si falta alguno en lo guardado (dato viejo/
    // incompleto), se completa con el valor por defecto de ese día.
    const porDia = new Map(horarioGuardado.map((f) => [f.dia, f]));
    this.horarioFilas.set(horarioPorDefecto().map((d) => porDia.get(d.dia) ?? d));
    // La clave identifica a la empresa (p.ej. en ?conexion= o subdominios): no se cambia.
    this.formEmpresa.controls.clave.disable();
    this.tabActivaEmpresa.set('general');
    this.modalEmpresa.set(true);
  }

  /** Actualiza una fila del horario (ver horarioFilas arriba) — no usa un
   *  FormArray porque son siempre exactamente 7 filas fijas, más simple así. */
  actualizarHorarioFila(dia: number, cambios: Partial<HorarioDiaEmpresa>): void {
    this.horarioFilas.update((filas) => filas.map((f) => (f.dia === dia ? { ...f, ...cambios } : f)));
  }

  /** Llena envioOrigenLat/Lng con la ubicación del dispositivo DESDE EL QUE
   *  SE CONFIGURA (pensado para usarse estando físicamente en el negocio) —
   *  mismo patrón que compartirUbicacion() en catalogo-tienda.component.ts.
   *  Los campos se pueden seguir editando a mano después, por si el GPS no
   *  cae exacto o se configura desde otro lugar. */
  usarUbicacionActualEnvio(): void {
    if (!('geolocation' in navigator)) {
      this.errorUbicacionEnvio.set('Tu navegador no permite compartir ubicación.');
      return;
    }
    this.obteniendoUbicacionEnvio.set(true);
    this.errorUbicacionEnvio.set(null);
    navigator.geolocation.getCurrentPosition(
      (posicion) => {
        this.formEmpresa.patchValue({
          envioOrigenLat: Number(posicion.coords.latitude.toFixed(6)),
          envioOrigenLng: Number(posicion.coords.longitude.toFixed(6)),
        });
        this.obteniendoUbicacionEnvio.set(false);
      },
      (error) => {
        this.obteniendoUbicacionEnvio.set(false);
        this.errorUbicacionEnvio.set(
          error.code === error.PERMISSION_DENIED
            ? 'No autorizaste compartir tu ubicación — puedes escribir las coordenadas a mano.'
            : 'No se pudo obtener tu ubicación. Intenta de nuevo o escríbela a mano.',
        );
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  /** 91.4.3.13 (D-ZONA): zonas disponibles y si el servidor ya tiene la columna (171 v2); sin ella no se envía el campo. */
  protected readonly zonasHorarias = ZONAS_HORARIAS_MEXICO;
  protected readonly zonaDisponible = signal(false);
  private zonaParaGuardar(zona: string): { zonaHoraria?: string | null } {
    return this.zonaDisponible() ? { zonaHoraria: zona.trim() || null } : {};
  }

  guardarEmpresa(): void {
    if (this.formEmpresa.invalid) {
      this.formEmpresa.markAllAsTouched();
      const controles = this.formEmpresa.controls as Record<string, { invalid: boolean }>;
      const primerInvalido = Object.keys(controles).find((nombre) => controles[nombre].invalid);
      const tabDestino = primerInvalido ? TAB_POR_CONTROL[primerInvalido] : undefined;
      if (tabDestino) this.tabActivaEmpresa.set(tabDestino);
      this.toast.error('Clave: 2 a 30 letras minúsculas, números o guiones. Nombre: obligatorio.');
      return;
    }
    const valor = this.formEmpresa.getRawValue();
    const edicion = this.empresaEnEdicion();
    const metodosPago = valor.metodosPagoTexto
      .split(',')
      .map((m) => m.trim())
      .filter((m) => m.length > 0);
    const tiendaPublica = {
      catalogoPublicoActivo: valor.catalogoPublicoActivo,
      modoTienda: valor.modoTienda,
      descripcionPublica: valor.descripcionPublica.trim() || null,
      telefonoPedidos: valor.telefonoPedidos.trim() || null,
      correoPedidos: valor.correoPedidos.trim() || null,
      logoPublico: this.logoActual() || null,
      imagenPortadaPublica: this.portadaActual() || null,
      pedidoMinimo: valor.pedidoMinimo,
      metodosPago: metodosPago.length > 0 ? metodosPago : null,
      horarioAtencion: valor.horarioActivo ? this.horarioFilas() : null,
      volverPedirActivo: valor.volverPedirActivo,
      colorAcento: valor.colorAcentoActivo ? valor.colorAcento : null,
      colorTextoBanner: valor.colorTextoBannerActivo ? valor.colorTextoBanner : null,
      ...(this.portadaOpciones
        ? { portadaMostrarNombre: valor.portadaMostrarNombre, portadaMostrarDescripcion: valor.portadaMostrarDescripcion }
        : {}),
      envioOrigenLat: valor.envioOrigenLat,
      envioOrigenLng: valor.envioOrigenLng,
      envioPrecioKm: valor.envioPrecioKm,
      envioMinimo: valor.envioMinimo,
      envioDistanciaMaximaKm: valor.envioDistanciaMaximaKm,
      envioPropioActivo: valor.envioPropioActivo,
      envioPropioPedidoMinimo:
        valor.envioPropioPedidoMinimo != null ? Math.round(valor.envioPropioPedidoMinimo) : null,
      recoleccionActiva: valor.recoleccionActiva,
      direccionPublica: valor.direccionPublica.trim() || null,
      envioPlataformaActivo: valor.envioPlataformaActivo,
      envioPlataformaNegocioSolicita: valor.envioPlataformaNegocioSolicita,
      envioPlataformaClienteSolicita: valor.envioPlataformaClienteSolicita,
    };
    const peticion = edicion
      ? this.data.modificacion<Empresa>('Empresa', {
          id: edicion.id,
          nombre: valor.nombre.trim(),
          activo: valor.activo,
          maxUsuarios: valor.maxUsuarios,
          ...this.zonaParaGuardar(valor.zonaHoraria),
          ...tiendaPublica,
        })
      : this.data.alta<Empresa>('Empresa', {
          clave: valor.clave.trim(),
          nombre: valor.nombre.trim(),
          activo: valor.activo,
          maxUsuarios: valor.maxUsuarios,
          ...this.zonaParaGuardar(valor.zonaHoraria),
          ...tiendaPublica,
        });
    peticion.subscribe({
      next: (empresa) => {
        this.modalEmpresa.set(false);
        this.toast.exito(edicion ? 'Empresa actualizada.' : `Empresa "${empresa.nombre}" creada. Ahora crea su primer admin.`);
        this.cargar();
      },
    });
  }

  pedirEliminar(empresa: Empresa): void {
    this.textoConfirmacionEliminar.set('');
    this.aEliminar.set(empresa);
  }

  cancelarEliminar(): void {
    this.aEliminar.set(null);
    this.textoConfirmacionEliminar.set('');
  }

  /** Borra la empresa Y TODO LO SUYO (inventario, ventas, proyectos,
   *  wikidocs, usuarios — cualquier tabla con
   *  empresa_id) — ver seguridad.eliminar_empresa(), migración 31.
   *  Irreversible; por eso eliminarHabilitado() exige teclear la clave
   *  exacta antes de poder llamar esto (el botón ya viene deshabilitado
   *  en el template, esta comprobación es solo por si acaso). */
  async confirmarEliminar(): Promise<void> {
    const empresa = this.aEliminar();
    if (!empresa || !this.sb || !this.eliminarHabilitado()) return;
    this.eliminando.set(true);
    try {
      const { error } = await this.sb.schema('seguridad').rpc('eliminar_empresa', { p_empresa: empresa.id });
      if (error) {
        this.toast.error(error.message);
        return;
      }
      this.toast.exito(`Empresa "${empresa.nombre}" y todos sus datos fueron eliminados.`);
      this.cancelarEliminar();
      this.cargar();
    } finally {
      this.eliminando.set(false);
    }
  }

  // ── Primer admin ──────────────────────────────────────────────────
  pedirAdmin(empresa: Empresa): void {
    this.formAdmin.reset({ nombreUsuario: '', nombre: '', email: '', password: '' });
    this.empresaParaAdmin.set(empresa);
  }

  async crearAdmin(): Promise<void> {
    const empresa = this.empresaParaAdmin();
    if (!empresa || !this.sb) return;
    if (this.formAdmin.invalid) {
      this.formAdmin.markAllAsTouched();
      this.toast.error('Usuario (mín. 4), nombre (3 a 30), correo válido y contraseña de al menos 8 caracteres.');
      return;
    }
    const v = this.formAdmin.getRawValue();
    this.guardando.set(true);
    try {
      // Misma regla que Usuarios y el login: en Auth se guarda el hash SHA-256.
      const password = await hashPassword(v.password);
      const hoy = new Date().toISOString().slice(0, 10);
      const { data, error } = await this.sb.functions.invoke('admin-usuarios', {
        body: {
          accion: 'crear',
          empresaId: empresa.id,
          password,
          perfil: {
            nombre_usuario: v.nombreUsuario.trim(),
            nombre: v.nombre.trim(),
            email: v.email.trim(),
            role: 'admin',
            activo: true,
            fecha_inicio_vigencia: hoy,
            fecha_fin_vigencia: '2100-12-31',
          },
        },
      });
      if (error) {
        const detalle = await (error as { context?: Response }).context?.json?.().catch(() => null);
        throw new Error(detalle?.error ?? error.message);
      }
      this.toast.exito(`Admin "${data?.usuario?.nombre_usuario ?? v.nombreUsuario}" creado para ${empresa.nombre}.`);
      this.empresaParaAdmin.set(null);
    } catch (e) {
      this.toast.error((e as Error).message || 'No se pudo crear el usuario.');
    } finally {
      this.guardando.set(false);
    }
  }

  // ── Módulos contratados ──────────────────────────────────────────
  async pedirModulos(empresa: Empresa): Promise<void> {
    if (!this.sb) return;
    this.empresaParaModulos.set(empresa);
    this.modulosDeEmpresa.set([]);
    this.cargandoModulos.set(true);
    // Catálogo central + estado real de la licencia de ESTA empresa (dos lecturas acotadas, en paralelo).
    const [catalogo, licencias] = await Promise.all([
      this.sb
        .schema('seguridad')
        .from('modulo_catalogo')
        .select('clave, nombre, orden')
        .eq('vendible', true)
        .eq('activo', true)
        .order('orden'),
      this.sb.schema('seguridad').from('empresa_modulo').select('modulo_clave, activo').eq('empresa_id', empresa.id),
    ]);
    // Si mientras tanto se abrió otra empresa, esta respuesta ya no aplica.
    if (this.empresaParaModulos()?.id !== empresa.id) return;
    const error = catalogo.error ?? licencias.error;
    if (error) {
      // Sin catálogo no se adivina la lista: se informa y no se ofrece ningún cambio.
      this.cargandoModulos.set(false);
      this.toast.error(`No se pudieron cargar los módulos: ${error.message}`);
      return;
    }
    const implementados = new Set<string>(MODULOS_VENDIBLES);
    const porClave = new Map(
      ((licencias.data ?? []) as { modulo_clave: string; activo: boolean }[]).map((f) => [f.modulo_clave, f.activo]),
    );
    this.modulosDeEmpresa.set(
      ((catalogo.data ?? []) as ModuloCatalogo[])
        .filter((m) => implementados.has(m.clave))
        .map((m) => ({ clave: m.clave, nombre: m.nombre, activo: porClave.get(m.clave) === true })),
    );
    this.cargandoModulos.set(false);
  }

  async toggleModulo(fila: ModuloEmpresaFila): Promise<void> {
    const empresa = this.empresaParaModulos();
    if (!empresa || !this.sb) return;
    const nuevoValor = !fila.activo;
    // Optimista: refleja el cambio de inmediato, se revierte si falla.
    this.modulosDeEmpresa.update((filas) =>
      filas.map((f) => (f.clave === fila.clave ? { ...f, activo: nuevoValor } : f)),
    );
    const { error } = await this.sb
      .schema('seguridad')
      .from('empresa_modulo')
      .upsert({ empresa_id: empresa.id, modulo_clave: fila.clave, activo: nuevoValor }, { onConflict: 'empresa_id,modulo_clave' });
    if (error) {
      this.modulosDeEmpresa.update((filas) =>
        filas.map((f) => (f.clave === fila.clave ? { ...f, activo: !nuevoValor } : f)),
      );
      this.toast.error(error.message);
    }
  }

  // ── Entrar como (modo soporte) ────────────────────────────────────
  pedirEntrar(empresa: Empresa): void {
    if (!empresa.activo) {
      this.toast.advertencia('Activa la empresa antes de entrar a ella.');
      return;
    }
    this.empresaParaEntrar.set(empresa);
  }

  async confirmarEntrar(): Promise<void> {
    const empresa = this.empresaParaEntrar();
    if (!empresa || !this.sb) return;
    const { error } = await this.sb.schema('seguridad').rpc('cambiar_empresa_activa', { p_empresa: empresa.id });
    if (error) {
      this.toast.error(error.message);
      return;
    }
    // Recarga completa: todas las pantallas vuelven a leer ya dentro de esa empresa.
    // '/modulos' a secas se resuelve contra la RAÍZ DEL DOMINIO, no contra
    // el base href de este despliegue (en GitHub Pages la app vive bajo
    // /saurix-web/, no en la raíz) — con eso daba 404. document.baseURI ya
    // trae ese prefijo (Angular lo toma de <base href> en index.html,
    // sobreescrito en build con --base-href), así que se resuelve ahí.
    window.location.assign(new URL('modulos', document.baseURI).toString());
  }

  /** Para el botón de la tabla: "Entrar" a la empresa — icono en vez de
   *  texto (ver accionExtra2Titulo en el .html para el tooltip). */
  etiquetaEntrar = (): string => '🔑';

  // ── Logo de la tienda pública ───────────────────────────────────────
  /** Igual que redimensionarFoto() en productos.component.ts (FileReader →
   *  <canvas> → JPEG comprimido). */
  private redimensionarLogo(archivo: File): Promise<string> {
    const MAX_LADO = 480;
    return new Promise((resolve, reject) => {
      const lector = new FileReader();
      lector.onload = () => {
        const imagen = new Image();
        imagen.onload = () => {
          let { width, height } = imagen;
          if (width > height && width > MAX_LADO) {
            height = Math.round((height * MAX_LADO) / width);
            width = MAX_LADO;
          } else if (height >= width && height > MAX_LADO) {
            width = Math.round((width * MAX_LADO) / height);
            height = MAX_LADO;
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const contexto = canvas.getContext('2d');
          if (!contexto) {
            reject(new Error('Sin contexto de canvas.'));
            return;
          }
          contexto.drawImage(imagen, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        };
        imagen.onerror = () => reject(new Error('No se pudo leer la imagen.'));
        imagen.src = lector.result as string;
      };
      lector.onerror = () => reject(new Error('No se pudo leer el archivo.'));
      lector.readAsDataURL(archivo);
    });
  }

  onLogoSeleccionado(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    const archivo = input.files?.[0];
    if (!archivo) return;
    if (!archivo.type.startsWith('image/')) {
      this.toast.advertencia('Elige un archivo de imagen (JPG, PNG, etc.).');
      input.value = '';
      return;
    }
    if (archivo.size > 8 * 1024 * 1024) {
      this.toast.advertencia('La imagen no puede pesar más de 8 MB.');
      input.value = '';
      return;
    }
    this.redimensionarLogo(archivo)
      .then((dataUrl) => this.logoActual.set(dataUrl))
      .catch(() => this.toast.error('No se pudo procesar la imagen. Intenta con otra.'))
      .finally(() => {
        input.value = '';
      });
  }

  quitarLogo(input: HTMLInputElement): void {
    this.logoActual.set('');
    this.logoAmpliado.set(false);
    input.value = '';
  }

  // ── Imagen de portada del hero de la tienda pública ─────────────────
  /** Igual que redimensionarLogo(), pero con más resolución: la portada se
   *  usa como foto de fondo panorámica de ancho completo (ver hero en
   *  catalogo-tienda.component), no como miniatura, así que necesita más
   *  pixeles para no verse borrosa en desktop grande. El edge function
   *  tienda-imagenes vuelve a comprimir del lado del servidor (1600px,
   *  calidad 82) para la versión pública — este resize del navegador solo
   *  evita mandar a la base de datos la foto completa de una cámara/celular
   *  (varios MB) sin necesidad. */
  private redimensionarPortada(archivo: File): Promise<string> {
    const MAX_LADO = 1600;
    return new Promise((resolve, reject) => {
      const lector = new FileReader();
      lector.onload = () => {
        const imagen = new Image();
        imagen.onload = () => {
          let { width, height } = imagen;
          if (width > height && width > MAX_LADO) {
            height = Math.round((height * MAX_LADO) / width);
            width = MAX_LADO;
          } else if (height >= width && height > MAX_LADO) {
            width = Math.round((width * MAX_LADO) / height);
            height = MAX_LADO;
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const contexto = canvas.getContext('2d');
          if (!contexto) {
            reject(new Error('Sin contexto de canvas.'));
            return;
          }
          contexto.drawImage(imagen, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.85));
        };
        imagen.onerror = () => reject(new Error('No se pudo leer la imagen.'));
        imagen.src = lector.result as string;
      };
      lector.onerror = () => reject(new Error('No se pudo leer el archivo.'));
      lector.readAsDataURL(archivo);
    });
  }

  onPortadaSeleccionada(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    const archivo = input.files?.[0];
    if (!archivo) return;
    if (!archivo.type.startsWith('image/')) {
      this.toast.advertencia('Elige un archivo de imagen (JPG, PNG, etc.).');
      input.value = '';
      return;
    }
    if (archivo.size > 8 * 1024 * 1024) {
      this.toast.advertencia('La imagen no puede pesar más de 8 MB.');
      input.value = '';
      return;
    }
    this.redimensionarPortada(archivo)
      .then((dataUrl) => this.portadaActual.set(dataUrl))
      .catch(() => this.toast.error('No se pudo procesar la imagen. Intenta con otra.'))
      .finally(() => {
        input.value = '';
      });
  }

  quitarPortada(input: HTMLInputElement): void {
    this.portadaActual.set('');
    this.portadaAmpliada.set(false);
    input.value = '';
  }
}
