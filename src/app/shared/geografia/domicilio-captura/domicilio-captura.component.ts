import { ChangeDetectionStrategy, Component, OnDestroy, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ToastService } from '../../services/toast.service';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { GeografiaApiService } from '../geografia-api.service';
import { mensajeErrorGeo } from '../geografia-errores';
import {
  CombinacionCp,
  ConsultaCp,
  ContextoDomicilio,
  DOMICILIO_GEO_VACIO,
  AsentamientoSugerido,
  DomicilioGeo,
  LocalidadSugerida,
  OpcionGeo,
  PaisGeo,
  TipoGeo,
} from '../geografia.models';
import {
  abrirEnPestana,
  coordenadasValidas,
  copiarTexto,
  direccionEnTexto,
  textoCoordenadas,
  urlBusquedaDireccion,
  urlComoLlegar,
  urlComoLlegarDireccion,
  urlUbicacion,
} from '../mapas.util';

/** Ubicación obtenida del navegador, pendiente de que el usuario confirme que es la del domicilio. */
interface UbicacionPendiente {
  latitud: number;
  longitud: number;
  precision: number;
}

/** Datos del formulario «Mi colonia o asentamiento no aparece». */
interface SolicitudEnCaptura {
  nombre: string;
  tipo_asentamiento_id: number | null;
  ciudad_localidad: string;
  justificacion: string;
}

const LLAVES_POSTALES: (keyof DomicilioGeo)[] = ['pais_id', 'codigo_postal', 'asentamiento_id', 'colonia', 'municipio_id', 'municipio', 'estado_id', 'estado', 'calle', 'numero_exterior'];

let secuencia = 0;

/**
 * Mandato 91.4.2 — Componente UNIVERSAL de captura de domicilios (D-57, SAURIX-DOM-001).
 * Mismo componente para cualquier módulo y contexto (fiscal, entrega, sucursal, proveedor…).
 *
 * Secciones: 1) Identificación (país; tipo/etiqueta los proyecta el módulo con
 * `<ng-content select="[identificacion]">`), 2) Ubicación postal, 3) Dirección, 4) Geolocalización.
 *
 * Reglas:
 * - México (país con catálogo postal): el CP se consulta SOLO con «Buscar» o Enter; si hay varias
 *   combinaciones el usuario elige explícitamente (nunca se toma la primera).
 * - Búsqueda alternativa: estado → municipio → colonia (autocompletado acotado en servidor).
 * - «Mi colonia o asentamiento no aparece»: solicitud global sin datos personales + domicilio
 *   provisional para no bloquear la operación (D-54/D-55).
 * - Otros países: captura estructurada en texto, con el formato de CP del país (sin reglas mexicanas).
 * - Cambiar país/CP invalida las selecciones dependientes; calle y números se conservan.
 * - Geolocalización (si el módulo la habilita): solo bajo petición, con permiso del navegador y
 *   confirmación explícita; sin seguimiento continuo; mapas solo al pulsar (D-59 a D-63).
 * - El servidor revalida todo (trigger central); este componente solo guía la captura.
 */
@Component({
  selector: 'app-domicilio-captura',
  standalone: true,
  imports: [FormsModule, DatePipe, DecimalPipe],
  templateUrl: './domicilio-captura.component.html',
  styleUrl: './domicilio-captura.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DomicilioCapturaComponent implements OnDestroy {
  private readonly api = inject(GeografiaApiService);
  private readonly toast = inject(ToastService);

  readonly valor = input<DomicilioGeo>(DOMICILIO_GEO_VACIO);
  readonly contexto = input<ContextoDomicilio>('particular');
  readonly geolocalizacion = input(false);
  readonly conReferencias = input(true);
  readonly soloLectura = input(false);
  /** Campos marcados con * (los obligatorios los decide el módulo/servidor). */
  readonly requeridos = input<string[]>([]);
  readonly valorCambio = output<DomicilioGeo>();

  protected readonly id = `dom-${++secuencia}`;

  protected readonly paises = signal<PaisGeo[]>([]);
  protected readonly estados = signal<OpcionGeo[]>([]);
  protected readonly municipios = signal<OpcionGeo[]>([]);
  protected readonly tiposVialidad = signal<TipoGeo[]>([]);
  protected readonly tiposAsentamiento = signal<TipoGeo[]>([]);
  protected readonly catalogoNoDisponible = signal(false);

  protected readonly cpEnEdicion = signal('');
  protected readonly consultaCp = signal<ConsultaCp | null>(null);
  protected readonly buscandoCp = signal(false);
  protected readonly filtroCombinaciones = signal('');
  protected readonly busquedaAlterna = signal(false);
  protected readonly textoColonia = signal('');
  protected readonly sugerencias = signal<AsentamientoSugerido[]>([]);
  protected readonly localidadesSug = signal<LocalidadSugerida[]>([]);
  private abortLocalidad: AbortController | null = null;
  private temporizadorLocalidad: ReturnType<typeof setTimeout> | null = null;
  protected readonly buscandoColonia = signal(false);
  protected readonly solicitud = signal<SolicitudEnCaptura | null>(null);
  protected readonly enviandoSolicitud = signal(false);
  protected readonly confirmarPais = signal<PaisGeo | null>(null);

  protected readonly geoAbierta = signal(false);
  protected readonly obteniendoUbicacion = signal(false);
  protected readonly ubicacionPendiente = signal<UbicacionPendiente | null>(null);
  protected readonly latManual = signal<string>('');
  protected readonly lngManual = signal<string>('');
  protected readonly avisoUbicacion = signal(false);
  private huellaUbicacion: string | null = null;

  private abortCp: AbortController | null = null;
  private abortColonia: AbortController | null = null;
  private temporizadorColonia: ReturnType<typeof setTimeout> | null = null;

  protected readonly pais = computed<PaisGeo | null>(() => {
    const v = this.valor();
    const lista = this.paises();
    if (v.pais_id) return lista.find((p) => p.id === v.pais_id) ?? null;
    const n = (v.pais ?? '').trim().toLowerCase();
    return lista.find((p) => p.nombre.toLowerCase() === n || p.iso2.toLowerCase() === n) ?? null;
  });
  /** País con catálogo postal estructurado (hoy: México). */
  protected readonly conCatalogo = computed(() => !!this.pais()?.catalogo_postal);
  protected readonly vinculado = computed(() => !!this.valor().asentamiento_id);
  protected readonly provisional = computed(() => !!this.valor().solicitud_alta_id);
  protected readonly combinacionesVisibles = computed<CombinacionCp[]>(() => {
    const c = this.consultaCp()?.combinaciones ?? [];
    const t = this.filtroCombinaciones().trim().toLowerCase();
    return t ? c.filter((x) => `${x.nombre} ${x.tipo_asentamiento ?? ''}`.toLowerCase().includes(t)) : c;
  });
  protected readonly hayUbicacion = computed(() => coordenadasValidas(this.valor().latitud, this.valor().longitud));
  protected readonly direccion = computed(() => direccionEnTexto({ ...this.valor(), tipo_vialidad: this.nombreVialidad() }));
  protected readonly nombreVialidad = computed(() => this.tiposVialidad().find((t) => t.id === this.valor().tipo_vialidad_id)?.nombre ?? null);
  protected readonly etiquetaColonia = computed(() => (this.conCatalogo() ? 'Colonia o asentamiento' : 'Colonia / barrio / distrito'));

  constructor() {
    void this.iniciar();
    // Sincroniza el CP en edición cuando el módulo carga otro domicilio.
    effect(() => {
      const v = this.valor();
      untracked(() => {
        if ((v.codigo_postal ?? '') !== this.cpEnEdicion() && !this.buscandoCp()) this.cpEnEdicion.set(v.codigo_postal ?? '');
        if (this.huellaUbicacion === null && coordenadasValidas(v.latitud, v.longitud)) this.huellaUbicacion = this.huellaPostal(v);
      });
    });
  }

  ngOnDestroy(): void {
    this.abortCp?.abort();
    this.abortColonia?.abort();
    if (this.temporizadorColonia) clearTimeout(this.temporizadorColonia);
    this.abortLocalidad?.abort();
    if (this.temporizadorLocalidad) clearTimeout(this.temporizadorLocalidad);
  }

  private async iniciar(): Promise<void> {
    if (!FUNCIONES_SERVIDOR.catalogoGeografico) {
      this.catalogoNoDisponible.set(true); // servidor sin el esquema `geografia`: captura en texto libre
      return;
    }
    try {
      const [paises, vialidades] = await Promise.all([this.api.paises(), this.api.tiposVialidad()]);
      this.paises.set(paises);
      this.tiposVialidad.set(vialidades);
      // El país se deduce del texto histórico sin emitir cambios (abrir un registro no lo «modifica»);
      // el servidor completa pais_id al guardar.
      // Estados/municipios del catálogo también sin catálogo postal (p.ej. México con INEGI y SEPOMEX pendiente).
      const v = this.valor();
      if (this.pais()) {
        await this.cargarEstados(this.pais()!.id);
        if (v.estado_id) await this.cargarMunicipios(v.estado_id);
      }
    } catch (e) {
      // Sin catálogo (p.ej. esquema aún no expuesto): la captura sigue en texto libre.
      this.catalogoNoDisponible.set(true);
      console.warn('[domicilio] catálogo geográfico no disponible:', mensajeErrorGeo(e));
    }
  }

  private async cargarEstados(paisId: number): Promise<void> {
    this.estados.set(await this.api.estados(paisId));
  }

  private async cargarMunicipios(estadoId: number): Promise<void> {
    this.municipios.set(await this.api.municipios(estadoId));
  }

  // ── Emisión ──────────────────────────────────────────────────────────────────────

  private emitir(cambios: Partial<DomicilioGeo>, revisarUbicacion = true): void {
    const nuevo = { ...this.valor(), ...cambios };
    this.valorCambio.emit(nuevo);
    if (revisarUbicacion && coordenadasValidas(nuevo.latitud, nuevo.longitud) && this.huellaUbicacion !== null
        && this.huellaPostal(nuevo) !== this.huellaUbicacion) {
      this.avisoUbicacion.set(true); // I.5: la ubicación GPS podría ya no corresponder
    }
  }

  private huellaPostal(v: DomicilioGeo): string {
    return JSON.stringify(LLAVES_POSTALES.map((k) => v[k] ?? null));
  }

  protected cambiar<K extends keyof DomicilioGeo>(campo: K, valor: DomicilioGeo[K]): void {
    this.emitir({ [campo]: typeof valor === 'string' && valor === '' ? null : valor } as Partial<DomicilioGeo>);
  }

  /** Texto libre en un campo que normalmente controla el catálogo: se desvincula (sin perder lo escrito). */
  protected cambiarTextoLibre(campo: 'estado' | 'municipio' | 'ciudad' | 'localidad' | 'colonia', valor: string): void {
    const idCampo = { estado: 'estado_id', municipio: 'municipio_id', ciudad: 'ciudad_id', localidad: 'localidad_id', colonia: 'asentamiento_id' }[campo] as keyof DomicilioGeo;
    this.emitir({ [campo]: valor || null, [idCampo]: null } as Partial<DomicilioGeo>);
  }

  // ── País ─────────────────────────────────────────────────────────────────────────

  protected elegirPais(id: number): void {
    const p = this.paises().find((x) => x.id === +id);
    if (!p) return;
    const v = this.valor();
    const hayDatos = !!(v.codigo_postal || v.colonia || v.estado || v.municipio || v.asentamiento_id || v.solicitud_alta_id);
    if (hayDatos && p.id !== this.pais()?.id) {
      this.confirmarPais.set(p);
      return;
    }
    void this.aplicarPais(p);
  }

  protected async aplicarPais(p: PaisGeo): Promise<void> {
    this.confirmarPais.set(null);
    this.consultaCp.set(null);
    this.solicitud.set(null);
    this.busquedaAlterna.set(false);
    this.cpEnEdicion.set('');
    this.emitir({
      pais_id: p.id, pais: p.nombre, codigo_postal: null, estado: null, estado_id: null, municipio: null, municipio_id: null,
      ciudad: null, ciudad_id: null, localidad: null, localidad_id: null, colonia: null, asentamiento_id: null, solicitud_alta_id: null,
    });
    this.estados.set([]);
    this.municipios.set([]);
    {
      try {
        await this.cargarEstados(p.id);
      } catch (e) {
        this.toast.error(mensajeErrorGeo(e));
      }
    }
  }

  // ── Código postal (solo con Buscar / Enter) ──────────────────────────────────────

  protected editarCp(texto: string): void {
    const cp = texto.toUpperCase();
    this.cpEnEdicion.set(cp);
    const v = this.valor();
    if ((v.codigo_postal ?? '') === cp) return;
    // Un CP distinto invalida la colonia elegida (y la solicitud provisional); calle y números se conservan.
    this.consultaCp.set(null);
    this.emitir({
      codigo_postal: cp || null,
      ...(v.asentamiento_id || v.solicitud_alta_id
        ? { asentamiento_id: null, solicitud_alta_id: null, colonia: null, ciudad_id: null, localidad_id: null }
        : {}),
    });
  }

  protected cpValido(cp: string): boolean {
    const p = this.pais();
    if (!cp) return false;
    if (p?.catalogo_postal) return /^[0-9]{5}$/.test(cp);
    if (p?.cp_regex) {
      try {
        return new RegExp(p.cp_regex).test(cp);
      } catch {
        return true;
      }
    }
    return /^[A-Z0-9][A-Z0-9 -]{1,10}[A-Z0-9]$/.test(cp);
  }

  protected async buscarCp(): Promise<void> {
    const p = this.pais();
    const cp = this.cpEnEdicion().trim();
    if (!p || !this.conCatalogo()) return;
    if (!/^[0-9]{5}$/.test(cp)) {
      this.toast.advertencia('El código postal de México tiene 5 dígitos.');
      return;
    }
    this.abortCp?.abort();
    this.abortCp = new AbortController();
    const signal = this.abortCp.signal;
    this.buscandoCp.set(true);
    this.filtroCombinaciones.set('');
    try {
      const r = await this.api.consultarCp(p.id, cp, signal);
      if (signal.aborted) return;
      this.consultaCp.set(r);
      if (r.total === 1) this.elegirCombinacion(r.combinaciones[0]);
      else if (r.total === 0) {
        this.emitir({ codigo_postal: cp, asentamiento_id: null });
        this.busquedaAlterna.set(true);
      }
    } catch (e) {
      if (!signal.aborted) this.toast.error(mensajeErrorGeo(e));
    } finally {
      if (!signal.aborted) this.buscandoCp.set(false);
    }
  }

  protected elegirCombinacion(c: CombinacionCp): void {
    const cp = this.consultaCp()?.codigo ?? this.cpEnEdicion();
    this.cpEnEdicion.set(cp);
    this.emitir({
      codigo_postal: cp, asentamiento_id: c.asentamiento_id, colonia: c.nombre, municipio_id: c.municipio_id, municipio: c.municipio,
      estado_id: c.estado_id, estado: c.estado, ciudad_id: c.ciudad_id, ciudad: c.ciudad, localidad_id: c.localidad_id,
      localidad: c.localidad ?? this.valor().localidad, solicitud_alta_id: null,
    });
    this.consultaCp.set(null);
    this.solicitud.set(null);
    if (this.estados().length === 0 && this.pais()) void this.cargarEstados(this.pais()!.id).catch(() => undefined);
    void this.cargarMunicipios(c.estado_id).catch(() => undefined);
  }

  protected cambiarSeleccion(): void {
    // Volver a mostrar las combinaciones del CP actual (p.ej. eligió la colonia equivocada).
    void this.buscarCp();
  }

  // ── Búsqueda alternativa: estado → municipio → colonia ──────────────────────────

  protected async elegirEstado(id: number | null): Promise<void> {
    const e = this.estados().find((x) => x.id === Number(id)) ?? null;
    this.municipios.set([]);
    this.sugerencias.set([]);
    this.emitir({
      estado_id: e?.id ?? null, estado: e?.nombre ?? null, municipio_id: null, municipio: null,
      asentamiento_id: null, solicitud_alta_id: null, ciudad_id: null, ciudad: null, localidad_id: null, localidad: null,
      ...(this.vinculado() ? { colonia: null } : {}),
    });
    this.localidadesSug.set([]);
    if (e) {
      try {
        await this.cargarMunicipios(e.id);
      } catch (err) {
        this.toast.error(mensajeErrorGeo(err));
      }
    }
  }

  protected elegirMunicipio(id: number | null): void {
    const m = this.municipios().find((x) => x.id === Number(id)) ?? null;
    this.sugerencias.set([]);
    this.emitir({
      municipio_id: m?.id ?? null, municipio: m?.nombre ?? null, asentamiento_id: null, solicitud_alta_id: null, localidad_id: null, localidad: null,
      ...(this.vinculado() ? { colonia: null } : {}),
    });
  }

  /** Autocompletado controlado: mínimo 3 caracteres, debounce, límite server-side y respuestas viejas descartadas. */
  protected escribirColonia(texto: string): void {
    this.textoColonia.set(texto);
    if (this.temporizadorColonia) clearTimeout(this.temporizadorColonia);
    this.abortColonia?.abort();
    const municipio = this.valor().municipio_id;
    if (!municipio || texto.trim().length < 3) {
      this.sugerencias.set([]);
      this.buscandoColonia.set(false);
      return;
    }
    this.temporizadorColonia = setTimeout(async () => {
      this.abortColonia = new AbortController();
      const signal = this.abortColonia.signal;
      this.buscandoColonia.set(true);
      try {
        const r = await this.api.buscarAsentamientos(municipio, texto.trim(), signal);
        if (!signal.aborted) this.sugerencias.set(r);
      } catch (e) {
        if (!signal.aborted) this.toast.error(mensajeErrorGeo(e));
      } finally {
        if (!signal.aborted) this.buscandoColonia.set(false);
      }
    }, 350);
  }

  /** Localidad INEGI (opcional): autocompletado acotado por municipio; escribir sin elegir no vincula. */
  protected escribirLocalidad(texto: string): void {
    this.emitir({ localidad: texto || null, localidad_id: null });
    if (this.temporizadorLocalidad) clearTimeout(this.temporizadorLocalidad);
    this.abortLocalidad?.abort();
    const municipio = this.valor().municipio_id;
    if (!municipio || (texto ?? '').trim().length < 3) {
      this.localidadesSug.set([]);
      return;
    }
    this.temporizadorLocalidad = setTimeout(async () => {
      this.abortLocalidad = new AbortController();
      const signal = this.abortLocalidad.signal;
      try {
        const r = await this.api.buscarLocalidades(municipio, texto.trim(), signal);
        if (!signal.aborted) this.localidadesSug.set(r);
      } catch (e) {
        if (!signal.aborted) this.toast.error(mensajeErrorGeo(e));
      }
    }, 350);
  }

  protected elegirLocalidad(l: LocalidadSugerida): void {
    this.localidadesSug.set([]);
    this.emitir({ localidad: l.nombre, localidad_id: l.id });
  }

  protected async elegirSugerencia(s: AsentamientoSugerido): Promise<void> {
    const p = this.pais();
    if (!p) return;
    try {
      const r = await this.api.consultarCp(p.id, s.codigo_postal);
      const c = r.combinaciones.find((x) => x.asentamiento_id === s.asentamiento_id);
      if (c) {
        this.consultaCp.set(r);
        this.elegirCombinacion(c);
        this.busquedaAlterna.set(false);
        this.textoColonia.set('');
        this.sugerencias.set([]);
      }
    } catch (e) {
      this.toast.error(mensajeErrorGeo(e));
    }
  }

  // ── «Mi colonia o asentamiento no aparece» (D-54 / D-55) ────────────────────────

  protected async abrirSolicitud(): Promise<void> {
    const v = this.valor();
    if (!v.estado_id || !v.municipio_id) {
      this.busquedaAlterna.set(true);
      this.toast.advertencia('Selecciona primero el estado y el municipio.');
      return;
    }
    if (!this.cpValido(this.cpEnEdicion().trim())) {
      this.toast.advertencia('Captura el código postal (5 dígitos).');
      return;
    }
    if (!this.tiposAsentamiento().length) {
      try {
        this.tiposAsentamiento.set(await this.api.tiposAsentamiento());
      } catch (e) {
        this.toast.error(mensajeErrorGeo(e));
      }
    }
    this.solicitud.set({ nombre: this.textoColonia() || (this.vinculado() ? '' : v.colonia ?? ''), tipo_asentamiento_id: null, ciudad_localidad: '', justificacion: '' });
  }

  protected cambiarSolicitud<K extends keyof SolicitudEnCaptura>(campo: K, valor: SolicitudEnCaptura[K]): void {
    const s = this.solicitud();
    if (s) this.solicitud.set({ ...s, [campo]: valor });
  }

  protected async enviarSolicitud(): Promise<void> {
    const s = this.solicitud();
    const v = this.valor();
    const p = this.pais();
    if (!s || !p || this.enviandoSolicitud()) return;
    if (s.nombre.trim().length < 2) {
      this.toast.advertencia('Escribe el nombre de la colonia o asentamiento.');
      return;
    }
    this.enviandoSolicitud.set(true);
    try {
      const cp = this.cpEnEdicion().trim();
      const r = await this.api.crearSolicitud({
        pais_id: p.id, estado_id: v.estado_id!, municipio_id: v.municipio_id!, localidad_id: v.localidad_id ?? null, codigo_postal: cp, nombre: s.nombre.trim(),
        tipo_asentamiento_id: s.tipo_asentamiento_id, ciudad_localidad: s.ciudad_localidad.trim() || null, justificacion: s.justificacion.trim() || null,
      });
      if (r.motivo === 'YA_EXISTE') {
        this.toast.info('Ese asentamiento ya existe en el catálogo: se seleccionó.');
        const c = await this.api.consultarCp(p.id, cp);
        const x = c.combinaciones.find((y) => y.asentamiento_id === r.asentamiento_id);
        if (x) {
          this.consultaCp.set(c);
          this.elegirCombinacion(x);
        }
        return;
      }
      this.emitir({
        codigo_postal: cp, colonia: s.nombre.trim(), asentamiento_id: null, solicitud_alta_id: r.id ?? null, ciudad_id: null, localidad_id: null,
        solicitud_situacion: r.situacion ?? 'pendiente',
      });
      this.solicitud.set(null);
      this.busquedaAlterna.set(false);
      this.toast.exito(r.repetida ? 'Ya habías solicitado ese asentamiento: se usará provisionalmente.' : 'Solicitud enviada. El domicilio queda como provisional.');
    } catch (e) {
      this.toast.error(mensajeErrorGeo(e));
    } finally {
      this.enviandoSolicitud.set(false);
    }
  }

  // ── Geolocalización (SAURIX-GEO-001) ────────────────────────────────────────────

  protected obtenerUbicacion(): void {
    if (this.obteniendoUbicacion()) return;
    if (!window.isSecureContext || !('geolocation' in navigator)) {
      this.toast.advertencia('Este navegador no permite obtener la ubicación (se requiere HTTPS y un navegador compatible). Captura las coordenadas manualmente.');
      return;
    }
    this.obteniendoUbicacion.set(true);
    // Una sola lectura, a petición del usuario (sin watchPosition ni seguimiento).
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.obteniendoUbicacion.set(false);
        this.ubicacionPendiente.set({ latitud: pos.coords.latitude, longitud: pos.coords.longitude, precision: Math.max(0.1, Math.round(pos.coords.accuracy * 10) / 10) });
      },
      (err) => {
        this.obteniendoUbicacion.set(false);
        const msg =
          err.code === err.PERMISSION_DENIED
            ? 'No se concedió el permiso de ubicación. Puedes permitirlo en la configuración del navegador o capturar las coordenadas manualmente.'
            : err.code === err.TIMEOUT
              ? 'Se agotó el tiempo para obtener la ubicación. Inténtalo de nuevo en un lugar con mejor señal.'
              : 'La ubicación no está disponible en este dispositivo.';
        this.toast.advertencia(msg);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }

  protected asociarUbicacion(): void {
    const u = this.ubicacionPendiente();
    if (!u) return;
    this.ubicacionPendiente.set(null);
    this.huellaUbicacion = this.huellaPostal(this.valor());
    this.avisoUbicacion.set(false);
    this.emitir({ latitud: +u.latitud.toFixed(7), longitud: +u.longitud.toFixed(7), precision_metros: Math.min(100000, u.precision), origen_ubicacion: 'gps' }, false);
  }

  protected aplicarManual(): void {
    const lat = Number(this.latManual().replace(',', '.'));
    const lng = Number(this.lngManual().replace(',', '.'));
    if (this.latManual().trim() === '' || this.lngManual().trim() === '' || !coordenadasValidas(lat, lng)) {
      this.toast.advertencia('Captura latitud (−90 a 90) y longitud (−180 a 180), ambas numéricas.');
      return;
    }
    this.huellaUbicacion = this.huellaPostal(this.valor());
    this.avisoUbicacion.set(false);
    this.emitir({ latitud: +lat.toFixed(7), longitud: +lng.toFixed(7), precision_metros: null, origen_ubicacion: 'manual' }, false);
    this.latManual.set('');
    this.lngManual.set('');
  }

  /** Pega «lat, lng» (p.ej. copiado de Google Maps) en un solo campo. */
  protected pegarCoordenadas(texto: string): void {
    const m = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(texto);
    if (m) {
      this.latManual.set(m[1]);
      this.lngManual.set(m[2]);
    } else {
      this.latManual.set(texto);
    }
  }

  protected quitarUbicacion(): void {
    this.huellaUbicacion = null;
    this.avisoUbicacion.set(false);
    this.emitir({ latitud: null, longitud: null, precision_metros: null, origen_ubicacion: null }, false);
  }

  protected conservarUbicacion(): void {
    this.huellaUbicacion = this.huellaPostal(this.valor());
    this.avisoUbicacion.set(false);
  }

  protected abrirMapa(): void {
    const v = this.valor();
    const url = this.hayUbicacion() ? urlUbicacion(v.latitud!, v.longitud!) : urlBusquedaDireccion({ ...v, tipo_vialidad: this.nombreVialidad() });
    if (url) abrirEnPestana(url);
  }

  protected comoLlegar(): void {
    const v = this.valor();
    const url = this.hayUbicacion() ? urlComoLlegar(v.latitud!, v.longitud!) : urlComoLlegarDireccion({ ...v, tipo_vialidad: this.nombreVialidad() });
    if (url) abrirEnPestana(url);
  }

  protected async copiarUbicacion(): Promise<void> {
    const v = this.valor();
    if (!this.hayUbicacion()) return;
    const ok = await copiarTexto(`${textoCoordenadas(v.latitud!, v.longitud!)}\n${urlUbicacion(v.latitud!, v.longitud!)}`);
    if (ok) this.toast.exito('Ubicación copiada.');
    else this.toast.advertencia('No se pudo copiar al portapapeles.');
  }

  protected async copiarDireccion(): Promise<void> {
    const ok = await copiarTexto(this.direccion());
    if (ok) this.toast.exito('Dirección copiada.');
    else this.toast.advertencia('No se pudo copiar al portapapeles.');
  }

  protected requerido(campo: string): boolean {
    return this.requeridos().includes(campo);
  }
}
