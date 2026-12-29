import { ChangeDetectionStrategy, Component, ElementRef, HostListener, OnInit, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { ADVERTENCIAS_FISCALES, RUTA_REGIMENES, regimenesAplicables, usoIncompatible, usosCompatibles } from '../../../shared/fiscal/catalogo-fiscal.models';
import { fechaLocalISO } from '../../../shared/utils/dia-comercial.util';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ToastService } from '../../../shared/services/toast.service';
import { ClientesApiService } from '../servicios/clientes-api.service';
import { esResultadoIncierto, mensajeErrorClientes } from '../servicios/clientes-errores';
import { contextoClientes, nuevaClaveOperacion } from '../servicios/clientes-sesion';
import { CampoValorComponent } from '../campos/campo-valor.component';
import { DuplicadosDialogoComponent, ModoDuplicados } from '../duplicados/duplicados-dialogo.component';
import { DomiciliosSeccionComponent } from '../ficha/domicilios-seccion.component';
import { ContactosSeccionComponent } from '../ficha/contactos-seccion.component';
import { DomicilioCapturaComponent } from '../../../shared/geografia/domicilio-captura/domicilio-captura.component';
import { DomicilioGeo, SituacionSolicitud } from '../../../shared/geografia/geografia.models';
import {
  CampoInformacionAdicional,
  CampoObligatorio,
  CampoPersonalizado,
  ContactoCaptura,
  DatosCliente,
  DomicilioCaptura,
  OpcionCatalogo,
  RegimenFiscalOpcion,
  ResultadoDuplicados,
  ResultadoGuardado,
  UsoCfdiOpcion,
  UsuarioOpcion,
  ValorCampo,
} from '../modelos/clientes.models';
import { ErrorCampo, ORDEN_PESTANAS, PestanaCliente, pestanasConError, primerError, validarCliente } from './validacion-cliente';

type Pestana = PestanaCliente;

const TITULOS_PESTANA: Record<Pestana, string> = {
  general: 'General',
  fiscal: 'Datos fiscales',
  domfiscal: 'Domicilio fiscal',
  domicilios: 'Domicilios adicionales',
  contactos: 'Contactos',
  adicionales: 'Adicionales',
};

/** Modelo plano del formulario (claves = contrato de p_datos). */
interface Modelo {
  nombre: string;
  telefono: string;
  correo: string;
  tipo_cliente_id: number | null;
  clasificacion_id: number | null;
  origen_id: number | null;
  responsable_usuario_id: number | null;
  tipo_persona: 'fisica' | 'moral' | null;
  rfc: string;
  razon_social: string;
  regimen_fiscal_clave: string | null;
  uso_cfdi_clave: string;
  correo_facturacion: string;
  es_extranjero: boolean;
  id_fiscal_extranjero: string;
  pais: string;
  codigo_postal: string;
  calle: string;
  numero_exterior: string;
  numero_interior: string;
  colonia: string;
  localidad: string;
  municipio: string;
  estado: string;
  lista_precio_predeterminada_id: number | null;
  /** 023: plazo en días naturales. null = sin definir (no es lo mismo que 0). */
  dias_credito: number | null;
  // Mandato 91.4.2 — vínculo del domicilio fiscal con el catálogo geográfico central.
  ciudad: string;
  pais_id: number | null;
  estado_id: number | null;
  municipio_id: number | null;
  ciudad_id: number | null;
  localidad_id: number | null;
  asentamiento_id: number | null;
  solicitud_alta_id: number | null;
  tipo_vialidad_id: number | null;
  // Mandato 91.4.3.3 (D-85) — ubicación del domicilio fiscal (solo con FUNCIONES_SERVIDOR.gpsDomicilioFiscal).
  latitud: number | null;
  longitud: number | null;
  precision_metros: number | null;
  origen_ubicacion: 'gps' | 'manual' | null;
}

/** Llaves del núcleo que se envían (las geográficas y de ubicación dependen de las banderas de servidor). */
const nucleo = (): (keyof Modelo)[] => [
  'nombre', 'telefono', 'correo', 'tipo_persona', 'rfc', 'razon_social', 'regimen_fiscal_clave', 'uso_cfdi_clave',
  'correo_facturacion', 'es_extranjero', 'id_fiscal_extranjero', 'pais', 'codigo_postal', 'calle', 'numero_exterior',
  'numero_interior', 'colonia', 'localidad', 'municipio', 'estado', 'lista_precio_predeterminada_id',
  // Mandato 91.4.2: llaves geográficas solo cuando el servidor tiene el catálogo (scripts 90/91).
  ...(FUNCIONES_SERVIDOR.catalogoGeografico
    ? (['ciudad', 'pais_id', 'estado_id', 'municipio_id', 'ciudad_id', 'localidad_id', 'asentamiento_id', 'solicitud_alta_id', 'tipo_vialidad_id'] as const)
    : []),
  // Mandato 91.4.3.3 (D-85): ubicación del domicilio fiscal, solo cuando el servidor tiene el script 130.
  ...(FUNCIONES_SERVIDOR.gpsDomicilioFiscal ? (['latitud', 'longitud', 'precision_metros', 'origen_ubicacion'] as const) : []),
  ...(FUNCIONES_SERVIDOR.diasCredito ? (['dias_credito'] as const) : []),
];
/** Llaves del domicilio fiscal que administra el componente universal. */
const LLAVES_FISCAL_TEXTO = ['pais', 'codigo_postal', 'calle', 'numero_exterior', 'numero_interior', 'colonia', 'localidad', 'municipio', 'estado', 'ciudad'] as const;
const LLAVES_FISCAL_ID = ['pais_id', 'estado_id', 'municipio_id', 'ciudad_id', 'localidad_id', 'asentamiento_id', 'solicitud_alta_id', 'tipo_vialidad_id'] as const;
const AVANZADO: (keyof Modelo)[] = ['tipo_cliente_id', 'clasificacion_id', 'origen_id', 'responsable_usuario_id'];

const VACIO: Modelo = {
  nombre: '', telefono: '', correo: '', tipo_cliente_id: null, clasificacion_id: null, origen_id: null, responsable_usuario_id: null,
  tipo_persona: null, rfc: '', razon_social: '', regimen_fiscal_clave: null, uso_cfdi_clave: '', correo_facturacion: '',
  es_extranjero: false, id_fiscal_extranjero: '', pais: 'México', codigo_postal: '', calle: '', numero_exterior: '',
  numero_interior: '', colonia: '', localidad: '', municipio: '', estado: '', lista_precio_predeterminada_id: null, dias_credito: null,
  ciudad: '', pais_id: null, estado_id: null, municipio_id: null, ciudad_id: null, localidad_id: null, asentamiento_id: null,
  solicitud_alta_id: null, tipo_vialidad_id: null, latitud: null, longitud: null, precision_metros: null, origen_ubicacion: null,
};

/**
 * Mandato 91.4 (Bloques J y K) — alta y edición de un cliente.
 *
 * Alta: UNA llamada transaccional `fn_cliente_alta` con datos generales,
 * fiscales, domicilios, contactos, campos y nota (todo o nada). La clave de
 * operación (UUID) se genera al abrir, ANTES del primer intento, y se
 * conserva en todos los reintentos: si la respuesta se pierde, reintentar
 * devuelve el mismo cliente (`repetida`) y nunca crea otro. Si después de un
 * resultado incierto el usuario cambió los datos, el reintento NO aplica esos
 * cambios en silencio: se avisa y se ofrece abrir el cliente registrado.
 *
 * Edición: `fn_cliente_actualizar` con SOLO las claves que cambiaron y la
 * versión leída (concurrencia optimista). Si otro usuario modificó el
 * cliente, nada se sobrescribe: se avisa y se permite recargar. Domicilios y
 * contactos se editan por renglón (secciones persistentes).
 *
 * La clave del cliente la genera el servidor; Angular nunca la calcula.
 */
@Component({
  selector: 'app-cliente-formulario',
  standalone: true,
  imports: [FormsModule, RouterLink, ConfirmDialogComponent, CampoValorComponent, DuplicadosDialogoComponent, DomiciliosSeccionComponent, ContactosSeccionComponent, DomicilioCapturaComponent],
  templateUrl: './cliente-formulario.component.html',
  styleUrl: '../clientes-comun.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClienteFormularioComponent implements OnInit {
  private readonly api = inject(ClientesApiService);
  private readonly toast = inject(ToastService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly ctx = contextoClientes();

  readonly clienteId = input<number | null>(null);
  readonly guardado = output<{ id: number; clave: string; nombre: string; nuevo: boolean }>();
  readonly cerrado = output<void>();
  readonly abrirCliente = output<number>();

  protected readonly pestana = signal<Pestana>('general');
  /** 036: si la búsqueda del domicilio quedó a medias, se avisa en vez de guardar sin ella. */
  private readonly domicilio = viewChild(DomicilioCapturaComponent);
  /** Pestañas ya abiertas: se crean una vez y después solo se ocultan (sin perder captura ni repetir consultas). */
  private readonly visitadas = signal<ReadonlySet<Pestana>>(new Set<Pestana>(['general']));
  /** Se encienden las marcas de error después del primer intento de guardar. */
  protected readonly intentoGuardar = signal(false);
  protected readonly cargando = signal(true);
  protected readonly guardando = signal(false);
  protected readonly m = signal<Modelo>({ ...VACIO });
  private original: Modelo = { ...VACIO };
  protected readonly campos = signal<Record<string, ValorCampo>>({});
  private camposOriginales: Record<string, ValorCampo> = {};
  protected readonly definicionCampos = signal<(CampoInformacionAdicional | CampoPersonalizado)[]>([]);
  protected readonly domicilios = signal<DomicilioCaptura[]>([]);
  /** Situación de la solicitud de alta del domicilio fiscal provisional (solo lectura). */
  protected readonly fiscalSituacion = signal<SituacionSolicitud | null>(null);
  /** Fecha en que el servidor registró la ubicación fiscal (solo lectura). */
  protected readonly fiscalFechaUbicacion = signal<string | null>(null);
  /** D-85: GPS del domicilio fiscal disponible (script 130 aplicado). */
  protected readonly gpsFiscal = FUNCIONES_SERVIDOR.gpsDomicilioFiscal;
  /** Domicilio fiscal para el componente universal (D-40: una sola fuente, en el núcleo). */
  protected readonly valorFiscal = computed<DomicilioGeo>(() => {
    const x = this.m();
    const t = (v: string) => (v === '' ? null : v);
    return {
      pais: t(x.pais), pais_id: x.pais_id, codigo_postal: t(x.codigo_postal), estado: t(x.estado), estado_id: x.estado_id,
      municipio: t(x.municipio), municipio_id: x.municipio_id, ciudad: t(x.ciudad), ciudad_id: x.ciudad_id, localidad: t(x.localidad),
      localidad_id: x.localidad_id, colonia: t(x.colonia), asentamiento_id: x.asentamiento_id, solicitud_alta_id: x.solicitud_alta_id,
      tipo_vialidad_id: x.tipo_vialidad_id, calle: t(x.calle), numero_exterior: t(x.numero_exterior), numero_interior: t(x.numero_interior),
      solicitud_situacion: this.fiscalSituacion(),
      latitud: x.latitud, longitud: x.longitud, precision_metros: x.precision_metros, origen_ubicacion: x.origen_ubicacion,
      fecha_geolocalizacion: this.fiscalFechaUbicacion(),
    };
  });
  protected readonly requeridosFiscal = computed(() => (this.requerido('codigo_postal') ? ['codigo_postal'] : []));
  protected readonly contactos = signal<ContactoCaptura[]>([]);
  protected readonly nota = signal('');

  protected readonly clave = signal<string | null>(null);
  protected readonly esGenerico = signal(false);
  protected readonly inactivo = signal(false);
  private version: string | null = null;

  protected readonly tiposCliente = signal<OpcionCatalogo[]>([]);
  protected readonly clasificaciones = signal<OpcionCatalogo[]>([]);
  protected readonly origenes = signal<OpcionCatalogo[]>([]);
  protected readonly usuarios = signal<UsuarioOpcion[]>([]);
  protected readonly regimenes = signal<RegimenFiscalOpcion[]>([]);
  protected readonly usosCfdi = signal<UsoCfdiOpcion[]>([]);
  protected readonly listasPrecio = signal<{ id: number; nombre: string }[]>([]);
  protected readonly obligatorios = signal<CampoObligatorio[]>(['nombre']);
  protected readonly notasHabilitadas = signal(true);

  // Idempotencia
  private claveOperacion = nuevaClaveOperacion();
  private huellaPrimerIntento: string | null = null;
  protected readonly resultadoIncierto = signal(false);

  // Duplicados / concurrencia / cierre
  protected readonly duplicados = signal<{ resultado: ResultadoDuplicados; modo: ModoDuplicados } | null>(null);
  protected readonly verificando = signal(false);
  protected readonly conflicto = signal(false);
  protected readonly avisoCierre = signal(false);
  protected readonly avisoRepetida = signal<{ id: number; clave: string } | null>(null);

  protected readonly esNuevo = computed(() => this.clienteId() === null);
  protected readonly licClientes = this.ctx.licenciaClientes();
  protected readonly licVentas = this.ctx.licenciaVentas();
  protected readonly rfcRequerido = computed(() => this.obligatorios().includes('rfc'));

  /** Pestañas disponibles según licencia y modo (alta/edición). */
  protected readonly pestanasVisibles = computed(() => {
    const ids: Pestana[] = ['general', 'fiscal', 'domfiscal'];
    if (this.licClientes) ids.push('domicilios', 'contactos');
    // 6. Adicionales: campos personalizados configurados, lista de precios (Ventas) o nota inicial del alta.
    if (this.licVentas || (this.licClientes && (this.esNuevo() || this.definicionCampos().length > 0))) ids.push('adicionales');
    const conteo = (p: Pestana) =>
      !this.esNuevo() ? 0 : p === 'domicilios' ? this.domicilios().length : p === 'contactos' ? this.contactos().length : 0;
    return ids.map((id) => ({ id, titulo: TITULOS_PESTANA[id], conteo: conteo(id) }));
  });

  /** Validación integral de todas las pestañas (corrección 105). */
  protected readonly errores = computed<ErrorCampo[]>(() => {
    const todos = validarCliente(this.m(), {
      obligatorios: this.obligatorios(),
      licClientes: this.licClientes,
      camposDefinidos: this.definicionCampos(),
      valoresCampos: this.campos(),
      esGenerico: this.esGenerico(),
    });
    if (this.esNuevo()) return todos;
    // Edición: solo se señalan los campos que el usuario modificó; los datos históricos que no se tocan los
    // evalúa el servidor (no se bloquea, p. ej., cambiar un teléfono por un dato antiguo de otra pestaña).
    const m = this.m() as unknown as Record<string, unknown>;
    const o = this.original as unknown as Record<string, unknown>;
    return todos.filter((e) =>
      e.campo.startsWith('campo:')
        ? JSON.stringify(this.campos()[e.campo.slice(6)] ?? null) !== JSON.stringify(this.camposOriginales[e.campo.slice(6)] ?? null)
        : JSON.stringify(m[e.campo]) !== JSON.stringify(o[e.campo]),
    );
  });
  protected readonly erroresVisibles = computed(() => (this.intentoGuardar() ? this.errores() : []));
  private readonly pestanasError = computed(() => pestanasConError(this.erroresVisibles()));
  protected readonly pestanasErrorTexto = computed(() =>
    ORDEN_PESTANAS.filter((p) => this.pestanasError().has(p)).map((p) => TITULOS_PESTANA[p]).join(', '),
  );
  protected readonly resumenDomicilioFiscal = computed(() => {
    const x = this.m();
    return [x.colonia, x.municipio, x.estado].map((v) => v?.trim()).filter(Boolean).join(', ');
  });

  protected ir(p: Pestana): void {
    this.pestana.set(p);
    if (!this.visitadas().has(p)) this.visitadas.update((s) => new Set([...s, p]));
  }

  protected visitada(p: Pestana): boolean {
    return this.visitadas().has(p);
  }

  protected tabConError(p: Pestana): boolean {
    return this.pestanasError().has(p);
  }

  protected err(campo: string): string | null {
    return this.erroresVisibles().find((e) => e.campo === campo)?.mensaje ?? null;
  }

  /** Lleva al primer campo inválido: abre su pestaña y le da el foco. */
  private enfocarError(e: ErrorCampo): void {
    this.ir(e.pestana);
    setTimeout(() => {
      const raiz = this.host.nativeElement;
      const sel = `[data-campo="${e.campo}"], [data-campo-grupo="${e.campo}"]`;
      const el = raiz.querySelector<HTMLElement>(sel);
      const destino = el?.matches('input, select, textarea') ? el : el?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea');
      destino?.focus();
      el?.scrollIntoView?.({ block: 'center' });
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      await this.cargarOpciones();
      if (!this.esNuevo()) await this.cargarCliente();
      else {
        const p = await this.api.parametros().catch(() => null);
        if (p?.responsable_predeterminado_usuario_id && this.licClientes) {
          this.m.update((x) => ({ ...x, responsable_usuario_id: p.responsable_predeterminado_usuario_id }));
        }
        this.original = { ...this.m() };
        this.aplicarPredeterminados();
      }
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.cargando.set(false);
    }
  }

  private async cargarOpciones(): Promise<void> {
    const p = await this.api.parametros().catch(() => null);
    if (p) {
      this.obligatorios.set(p.campos_obligatorios);
      this.notasHabilitadas.set(p.notas_habilitadas);
    }
    const tareas: Promise<unknown>[] = [
      this.api.regimenesFiscales().then((r) => this.regimenes.set(r)).catch(() => this.regimenes.set([])),
      this.api.usosCfdi().then((r) => this.usosCfdi.set(r)).catch(() => this.usosCfdi.set([])),
    ];
    if (this.licClientes) {
      tareas.push(
        this.api.opcionesCatalogo('tipo_cliente').then((r) => this.tiposCliente.set(r)),
        this.api.opcionesCatalogo('clasificacion').then((r) => this.clasificaciones.set(r)),
        this.api.opcionesCatalogo('origen').then((r) => this.origenes.set(r)),
        this.api.usuariosVigentes().then((r) => this.usuarios.set(r)),
      );
      if (this.esNuevo()) {
        tareas.push(this.api.listarCampos(false).then((r) => this.definicionCampos.set(r.filter((c) => c.alcance !== 'prospecto' && c.visible_ficha))));
      }
    }
    if (this.licVentas) tareas.push(this.api.listasPrecio().then((r) => this.listasPrecio.set(r)).catch(() => this.listasPrecio.set([])));
    await Promise.all(tareas);
  }

  private aplicarPredeterminados(): void {
    const valores: Record<string, ValorCampo> = {};
    for (const c of this.definicionCampos()) {
      const def = (c as CampoPersonalizado).valor_predeterminado;
      if (def !== null && def !== undefined) valores[c.clave] = def;
    }
    this.campos.set(valores);
    this.camposOriginales = {};
  }

  private async cargarCliente(): Promise<void> {
    const id = this.clienteId()!;
    const [g, f] = await Promise.all([this.api.fichaGeneral(id), this.api.fichaFiscal(id)]);
    this.clave.set(g.clave);
    this.esGenerico.set(g.es_generico);
    this.inactivo.set(!g.activo);
    this.version = g.version;
    const df = f.domicilio_fiscal ?? ({} as Record<string, null>);
    const modelo: Modelo = {
      nombre: g.nombre ?? '',
      telefono: g.telefono ?? '',
      correo: g.correo ?? '',
      tipo_cliente_id: g.tipo_cliente_id ?? null,
      clasificacion_id: g.clasificacion_id ?? null,
      origen_id: g.origen_id ?? null,
      responsable_usuario_id: g.responsable_usuario_id ?? null,
      tipo_persona: f.tipo_persona,
      rfc: f.rfc ?? '',
      razon_social: f.razon_social ?? '',
      regimen_fiscal_clave: f.regimen_fiscal_clave,
      uso_cfdi_clave: f.uso_cfdi_clave ?? '',
      correo_facturacion: f.correo_facturacion ?? '',
      es_extranjero: f.es_extranjero,
      id_fiscal_extranjero: f.id_fiscal_extranjero ?? '',
      pais: df.pais ?? '',
      codigo_postal: df.codigo_postal ?? '',
      calle: df.calle ?? '',
      numero_exterior: df.numero_exterior ?? '',
      numero_interior: df.numero_interior ?? '',
      colonia: df.colonia ?? '',
      localidad: df.localidad ?? '',
      municipio: df.municipio ?? '',
      estado: df.estado ?? '',
      lista_precio_predeterminada_id: null,
      dias_credito: g.dias_credito ?? null,
      ciudad: df.ciudad ?? '',
      pais_id: df.pais_id ?? null,
      estado_id: df.estado_id ?? null,
      municipio_id: df.municipio_id ?? null,
      ciudad_id: df.ciudad_id ?? null,
      localidad_id: df.localidad_id ?? null,
      asentamiento_id: df.asentamiento_id ?? null,
      solicitud_alta_id: df.solicitud_alta_id ?? null,
      tipo_vialidad_id: df.tipo_vialidad_id ?? null,
      latitud: df.latitud ?? null,
      longitud: df.longitud ?? null,
      precision_metros: df.precision_metros ?? null,
      origen_ubicacion: df.origen_ubicacion === 'gps' || df.origen_ubicacion === 'manual' ? df.origen_ubicacion : null,
    };
    this.fiscalSituacion.set(df.solicitud_situacion ?? null);
    this.fiscalFechaUbicacion.set(df.fecha_geolocalizacion ?? null);
    if (this.licVentas) {
      const v = await this.api.fichaVentas(id).catch(() => null);
      modelo.lista_precio_predeterminada_id = v?.lista_precio_predeterminada_id ?? null;
    }
    // Catálogos inactivos ya asignados se muestran (históricos) pero no se ofrecen a otros.
    if (this.licClientes) {
      const asegurar = async (cat: 'tipo_cliente' | 'clasificacion' | 'origen', id: number | null, destino: typeof this.tiposCliente) => {
        if (id && !destino().some((o) => o.id === id)) destino.set(await this.api.opcionesCatalogo(cat, [id]));
      };
      await Promise.all([
        asegurar('tipo_cliente', modelo.tipo_cliente_id, this.tiposCliente),
        asegurar('clasificacion', modelo.clasificacion_id, this.clasificaciones),
        asegurar('origen', modelo.origen_id, this.origenes),
      ]);
      if (modelo.responsable_usuario_id && !this.usuarios().some((u) => u.id === modelo.responsable_usuario_id)) {
        this.usuarios.set(await this.api.usuariosVigentes([modelo.responsable_usuario_id]));
      }
      this.definicionCampos.set(g.informacion_adicional ?? []);
      const valores: Record<string, ValorCampo> = {};
      for (const c of g.informacion_adicional ?? []) valores[c.clave] = c.valor ?? null;
      this.campos.set(valores);
      this.camposOriginales = { ...valores };
    }
    this.m.set(modelo);
    this.original = { ...modelo };
  }

  // ── Edición del modelo ─────────────────────────────────────────────────

  protected cambiar<K extends keyof Modelo>(campo: K, valor: Modelo[K]): void {
    this.m.update((x) => ({ ...x, [campo]: valor }));
  }

  /** El componente universal emite el domicilio completo: se copian solo las llaves del contrato fiscal. */
  protected cambiarFiscal(v: DomicilioGeo): void {
    this.m.update((x) => {
      const n = { ...x };
      for (const k of LLAVES_FISCAL_TEXTO) n[k] = (v[k] ?? '') as string;
      for (const k of LLAVES_FISCAL_ID) n[k] = v[k] ?? null;
      if (this.gpsFiscal) {
        // D-85: la ubicación solo llega aquí después de que el usuario la CONFIRMA en el componente universal.
        n.latitud = v.latitud ?? null;
        n.longitud = v.longitud ?? null;
        n.precision_metros = v.precision_metros ?? null;
        n.origen_ubicacion = v.origen_ubicacion === 'gps' || v.origen_ubicacion === 'manual' ? v.origen_ubicacion : null;
      }
      return n;
    });
    if (v.solicitud_situacion !== undefined) this.fiscalSituacion.set(v.solicitud_situacion ?? null);
  }

  protected readonly conCredito = FUNCIONES_SERVIDOR.diasCredito;
  protected cambiarCredito(v: number | string | null): void {
    this.cambiar('dias_credito', v === null || v === '' ? null : Number(v));
  }

  protected cambiarCampo(clave: string, valor: ValorCampo): void {
    this.campos.update((c) => ({ ...c, [clave]: valor }));
  }

  protected requerido(campo: CampoObligatorio): boolean {
    return this.obligatorios().includes(campo);
  }

  protected opcionesCampo(c: CampoInformacionAdicional | CampoPersonalizado) {
    return c.opciones ?? [];
  }

  // Estabilización 004: solo claves vigentes del SAT, aplicables a la persona; el uso además debe aceptar el régimen elegido.
  private readonly hoy = fechaLocalISO();
  protected readonly regimenesOfrecidos = computed(() => regimenesAplicables(this.regimenes(), this.m().tipo_persona, this.m().regimen_fiscal_clave, this.hoy));
  protected readonly usosAplicables = computed(() => usosCompatibles(this.usosCfdi(), this.m().tipo_persona, this.m().regimen_fiscal_clave, this.m().uso_cfdi_clave, this.hoy));
  protected readonly usoNoCompatible = computed(() => usoIncompatible(this.usosCfdi(), this.m().tipo_persona, this.m().regimen_fiscal_clave, this.m().uso_cfdi_clave, this.hoy));
  protected readonly rutaRegimenes = RUTA_REGIMENES;
  protected readonly administraCatalogos = inject(AuthService).usuarioActual()?.esSuperadmin === true;

  private huella(): string {
    return JSON.stringify([this.m(), this.campos(), this.domicilios(), this.contactos(), this.nota()]);
  }

  protected hayCambios(): boolean {
    return (
      JSON.stringify(this.m()) !== JSON.stringify(this.original) ||
      JSON.stringify(this.campos()) !== JSON.stringify(this.esNuevo() ? this.campos() : this.camposOriginales) ||
      this.domicilios().length > 0 ||
      this.contactos().length > 0 ||
      !!this.nota().trim()
    );
  }

  // ── Datos a enviar ─────────────────────────────────────────────────────

  private valor(k: keyof Modelo): unknown {
    const v = this.m()[k];
    if (typeof v === 'string') {
      const t = v.trim();
      if (k === 'rfc' || k === 'uso_cfdi_clave') return t ? t.toUpperCase() : null;
      return t || null;
    }
    return v;
  }

  private datosAlta(): DatosCliente {
    const d: Record<string, unknown> = {};
    for (const k of nucleo()) {
      if ((k === 'lista_precio_predeterminada_id' || k === 'dias_credito') && !this.licVentas) continue;
      const v = this.valor(k);
      if (v !== null && v !== '' && !(k === 'es_extranjero' && v === false)) d[k] = v;
    }
    d['nombre'] = this.m().nombre.trim();
    if (this.licClientes) {
      for (const k of AVANZADO) {
        const v = this.valor(k);
        if (v !== null) d[k] = v;
      }
      const campos = Object.fromEntries(Object.entries(this.campos()).filter(([, v]) => v !== null && v !== ''));
      if (Object.keys(campos).length) d['campos'] = campos;
      if (this.domicilios().length) d['domicilios'] = this.domicilios();
      if (this.contactos().length) d['contactos'] = this.contactos();
      if (this.nota().trim() && this.notasHabilitadas()) d['nota'] = this.nota().trim();
    }
    return d as DatosCliente;
  }

  /** Solo las claves que cambiaron (actualización parcial). */
  private datosCambio(): DatosCliente {
    const d: Record<string, unknown> = {};
    const claves = [...nucleo(), ...(this.licClientes ? AVANZADO : [])];
    for (const k of claves) {
      if ((k === 'lista_precio_predeterminada_id' || k === 'dias_credito') && !this.licVentas) continue;
      if (JSON.stringify(this.m()[k]) !== JSON.stringify(this.original[k])) d[k] = this.valor(k);
    }
    if (this.licClientes) {
      const cambios: Record<string, ValorCampo> = {};
      for (const [k, v] of Object.entries(this.campos())) {
        if (JSON.stringify(v ?? null) !== JSON.stringify(this.camposOriginales[k] ?? null)) cambios[k] = v === '' ? null : v;
      }
      if (Object.keys(cambios).length) d['campos'] = cambios;
    }
    return d as DatosCliente;
  }

  // ── Guardar ────────────────────────────────────────────────────────────

  protected async guardar(confirmarPosible = false): Promise<void> {
    if (this.guardando()) return; // doble clic / doble Enter
    // 105: se validan TODAS las pestañas antes de llamar al servidor (sin guardados parciales).
    this.intentoGuardar.set(true);
    const primero = primerError(this.errores());
    if (primero) {
      const n = this.errores().length;
      this.toast.advertencia(n === 1 ? primero.mensaje : `Hay ${n} campos por corregir (${this.pestanasErrorTexto()}). ${primero.mensaje}`);
      this.enfocarError(primero);
      return;
    }
    if (this.domicilio()?.pendiente()) {
      this.ir('domfiscal');
      this.toast.advertencia(this.domicilio()!.avisoPendiente);
      return;
    }
    this.guardando.set(true);
    try {
      const r = this.esNuevo() ? await this.guardarAlta(confirmarPosible) : await this.guardarEdicion(confirmarPosible);
      if (r) this.procesar(r);
    } catch (e) {
      if (this.esNuevo() && esResultadoIncierto(e)) {
        // No se sabe si el servidor registró el alta: el reintento usa la MISMA clave.
        this.resultadoIncierto.set(true);
        this.toast.advertencia('No se pudo confirmar si el cliente se guardó. Presiona «Reintentar»: no se duplicará.');
      } else {
        this.toast.error(mensajeErrorClientes(e));
        this.irAPestanaDelError(e);
      }
    } finally {
      this.guardando.set(false);
    }
  }

  private async guardarAlta(confirmar: boolean): Promise<ResultadoGuardado> {
    if (this.huellaPrimerIntento === null) this.huellaPrimerIntento = this.huella();
    return this.api.alta(this.datosAlta(), this.claveOperacion, confirmar);
  }

  private async guardarEdicion(confirmar: boolean): Promise<ResultadoGuardado | null> {
    const datos = this.datosCambio();
    if (!Object.keys(datos).length) {
      this.toast.info('No hay cambios que guardar.');
      return null;
    }
    return this.api.actualizar(this.clienteId()!, datos, this.version!, confirmar);
  }

  private procesar(r: ResultadoGuardado): void {
    this.resultadoIncierto.set(false);
    if (!r.ok) {
      if (r.motivo === 'CONFLICTO_CONCURRENCIA') {
        this.conflicto.set(true);
        return;
      }
      if (r.coincidencias && (r.motivo === 'REQUIERE_CONFIRMACION' || r.motivo === 'DUPLICADO_CONFIRMADO')) {
        this.duplicados.set({ resultado: r.coincidencias, modo: r.motivo });
      }
      return;
    }
    if (r.repetida && this.huellaPrimerIntento !== null && this.huella() !== this.huellaPrimerIntento) {
      // La operación ya existía: los cambios hechos después del primer intento NO se aplicaron.
      this.avisoRepetida.set({ id: r.id!, clave: r.clave! });
      return;
    }
    const fiscales = (r.advertencias_fiscales ?? []).map((a) => (typeof a === 'string' ? (ADVERTENCIAS_FISCALES[a] ?? a) : a.mensaje)).filter(Boolean);
    if (fiscales.length) this.toast.advertencia(`Advertencia fiscal: ${fiscales.join(' ')}`);
    this.toast.exito(this.esNuevo() ? `Cliente ${r.clave} registrado.` : 'Cliente actualizado.');
    this.claveOperacion = nuevaClaveOperacion();
    this.huellaPrimerIntento = null;
    this.guardado.emit({ id: r.id!, clave: r.clave ?? this.clave() ?? '', nombre: r.nombre ?? this.m().nombre, nuevo: this.esNuevo() });
  }

  private irAPestanaDelError(e: unknown): void {
    const msg = (e as { message?: string })?.message ?? '';
    // Errores del servidor: se abre la pestaña donde se corrigen (el domicilio fiscal tiene la suya).
    if (/CODIGO_POSTAL|DOMICILIO_FISCAL/i.test(msg)) this.ir('domfiscal');
    else if (/^(CP_|ASENTAMIENTO_|MUNICIPIO_|ESTADO_NO|CIUDAD_NO|LOCALIDAD_NO|PAIS_|SOLICITUD_|TIPO_VIALIDAD)/.test(msg)) this.ir('domfiscal');
    else if (/RFC|USO_CFDI|FISCAL|FACTURACION|razon_social|regimen/i.test(msg)) this.ir('fiscal');
    else if (/DOMICILIO/i.test(msg)) this.ir(this.esNuevo() && this.licClientes ? 'domicilios' : 'domfiscal');
    else if (/CONTACTO/i.test(msg)) this.ir('contactos');
    else if (/CAMPO_|NOMBRE|TELEFONO|CORREO|CATALOGO|RESPONSABLE|TIPO_PERSONA/i.test(msg)) this.ir('general');
  }

  // ── Duplicados ─────────────────────────────────────────────────────────

  protected async verificarDuplicados(): Promise<void> {
    if (this.verificando()) return;
    this.verificando.set(true);
    try {
      const m = this.m();
      const r = await this.api.detectarDuplicados({
        nombre: m.nombre.trim(),
        rfc: m.rfc.trim(),
        telefono: m.telefono.trim(),
        correo: m.correo.trim(),
        excluirId: this.clienteId(),
        pais: m.es_extranjero ? m.pais : 'MX',
      });
      this.duplicados.set({ resultado: r, modo: 'VERIFICACION' });
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.verificando.set(false);
    }
  }

  protected continuarConDuplicado(): void {
    this.duplicados.set(null);
    void this.guardar(true);
  }

  protected async registrarExcepcion(motivo: string): Promise<void> {
    try {
      await this.api.registrarExcepcionRfc(this.m().rfc.trim().toUpperCase(), motivo);
      this.duplicados.set(null);
      this.toast.exito('Excepción de RFC registrada y auditada.');
      await this.guardar(true);
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    }
  }

  // ── Cierre ─────────────────────────────────────────────────────────────

  protected cerrar(): void {
    if (this.guardando()) return;
    if (this.hayCambios() && !this.inactivo()) this.avisoCierre.set(true);
    else this.cerrado.emit();
  }

  protected async recargarTrasConflicto(): Promise<void> {
    this.conflicto.set(false);
    this.cargando.set(true);
    try {
      await this.cargarCliente();
      this.toast.info('Se cargaron los datos actuales. Vuelve a aplicar tus cambios si aún son necesarios.');
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.cargando.set(false);
    }
  }

  @HostListener('keydown', ['$event'])
  protected atajos(e: KeyboardEvent): void {
    if (e.ctrlKey && e.key === 'Enter') {
      e.preventDefault();
      void this.guardar();
    }
    if (e.key === 'Escape' && !this.duplicados() && !this.avisoCierre() && !this.conflicto()) {
      e.preventDefault();
      this.cerrar();
    }
  }
}
