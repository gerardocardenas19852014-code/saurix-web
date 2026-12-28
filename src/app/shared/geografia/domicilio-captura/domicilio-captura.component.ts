import { ChangeDetectionStrategy, Component, OnDestroy, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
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

/** Datos del formulario «Solicitar alta de colonia o asentamiento». */
interface SolicitudEnCaptura {
  nombre: string;
  tipo_asentamiento_id: number | null;
  ciudad_localidad: string;
  justificacion: string;
}

/**
 * Prefijos de 2 dígitos del código postal por entidad (clave INEGI). Solo para un AVISO no bloqueante de
 * consistencia CP ↔ estado cuando el CP aún no está en el catálogo (91.4.3.1 · punto 16). El servidor
 * valida las relaciones del catálogo; esto no inventa datos ni completa campos.
 */
export const PREFIJOS_CP_ENTIDAD: Record<string, [number, number][]> = {
  '01': [[20, 20]], '02': [[21, 22]], '03': [[23, 23]], '04': [[24, 24]], '05': [[25, 27]], '06': [[28, 28]], '07': [[29, 30]],
  '08': [[31, 33]], '09': [[1, 16]], '10': [[34, 35]], '11': [[36, 38]], '12': [[39, 41]], '13': [[42, 43]], '14': [[44, 49]],
  '15': [[50, 57]], '16': [[58, 61]], '17': [[62, 62]], '18': [[63, 63]], '19': [[64, 67]], '20': [[68, 71]], '21': [[72, 75]],
  '22': [[76, 76]], '23': [[77, 77]], '24': [[78, 79]], '25': [[80, 82]], '26': [[83, 85]], '27': [[86, 86]], '28': [[87, 89]],
  '29': [[90, 90]], '30': [[91, 96]], '31': [[97, 97]], '32': [[98, 99]],
};

/** true si el CP (5 dígitos) cae en el rango postal habitual de la entidad; null si no se puede evaluar. */
export function cpCorrespondeAEntidad(cp: string | null | undefined, claveEntidad: string | null | undefined): boolean | null {
  if (!cp || !/^[0-9]{5}$/.test(cp) || !claveEntidad) return null;
  const rangos = PREFIJOS_CP_ENTIDAD[claveEntidad.padStart(2, '0')];
  if (!rangos) return null;
  const prefijo = Number(cp.slice(0, 2));
  return rangos.some(([a, b]) => prefijo >= a && prefijo <= b);
}

export type ModoUbicacion = 'cp' | 'municipio';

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
 * - Por municipio: estado → municipio → nombre + Buscar/Enter (límite server-side); el CP se completa al elegir.
 * - «Solicitar alta de colonia o asentamiento»: solicitud global sin datos personales + domicilio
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
  imports: [FormsModule, DatePipe, DecimalPipe, NgTemplateOutlet],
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
  /** Estabilización 003: muestra la sección «Información geográfica adicional» (ciudad derivada y localidad INEGI).
   *  Oculta, sus valores se conservan tal como llegan en `valor` (no se borran ni se consultan). */
  readonly infoAdicional = input(true);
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
  /** 91.4.3.1: método visible «Por código postal | Por municipio» (solo uno a la vez). */
  protected readonly modo = signal<ModoUbicacion>('cp');
  protected readonly adicionalAbierta = signal(false);
  protected readonly limiteSugerencias = 20;
  /** Texto buscado sin resultados (para el aviso); null si no aplica. */
  protected readonly sinResultadosColonia = signal<string | null>(null);
  protected readonly textoColonia = signal('');
  /** 91.4.3.2: el asentamiento elegido no tiene CP en el catálogo; el usuario puede capturar uno (dato del domicilio, no relación oficial). */
  protected readonly cpSinAsociar = signal(false);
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
  /** Aviso (no bloqueante) si el CP no corresponde al estado elegido. */
  protected readonly avisoCpEstado = computed<string | null>(() => {
    const v = this.valor();
    if (!this.conCatalogo() || !v.estado_id) return null;
    const cp = (v.codigo_postal ?? this.cpEnEdicion()).trim();
    const estado = this.estados().find((e) => e.id === v.estado_id);
    const ok = cpCorrespondeAEntidad(cp, estado?.clave);
    return ok === false
      ? `El código postal ${cp} no corresponde habitualmente a ${estado!.nombre}. Verifica el código postal o el estado antes de guardar.`
      : null;
  });
  protected readonly resumenAdicional = computed(() => {
    const v = this.valor();
    const partes = [v.ciudad ? `Ciudad: ${v.ciudad}` : null, v.localidad ? `Localidad: ${v.localidad}` : null].filter(Boolean);
    return partes.length ? partes.join(' · ') : 'Ciudad y localidad (opcional)';
  });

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
  /** 91.4.3.12 (H-14): ¿localidad/ciudad y municipio se llaman igual (p. ej. Saltillo)? Solo afecta la presentación:
   *  los dos valores e identificadores se conservan. */
  protected mismoNombre(a: string | null | undefined, b: string | null | undefined): boolean {
    const n = (x: string | null | undefined) => (x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    return !!a && !!b && n(a) === n(b);
  }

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
    this.sugerencias.set([]);
    this.sinResultadosColonia.set(null);
    this.textoColonia.set('');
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
        // Sin colonias registradas para el CP: se conserva el CP y el usuario elige estado/municipio o solicita el alta.
        this.emitir({ codigo_postal: cp, asentamiento_id: null });
      }
    } catch (e) {
      if (!signal.aborted) this.toast.error(mensajeErrorGeo(e));
    } finally {
      if (!signal.aborted) this.buscandoCp.set(false);
    }
  }

  /** CP capturado por el usuario para un asentamiento sin CP en el catálogo (dato provisional del domicilio). */
  protected capturarCpSinAsociar(texto: string): void {
    const cp = texto.replace(/\D/g, '').slice(0, 5);
    this.cpEnEdicion.set(cp);
    this.emitir({ codigo_postal: cp || null });
  }

  protected elegirCombinacion(c: CombinacionCp): void {
    this.cpSinAsociar.set(false);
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

  /** 91.4.3.1: cambia el método de búsqueda sin consultar nada y sin perder lo ya vinculado. */
  protected cambiarModo(m: ModoUbicacion): void {
    if (this.modo() === m) return;
    this.modo.set(m);
    this.consultaCp.set(null);
    this.sugerencias.set([]);
    this.sinResultadosColonia.set(null);
    this.abortCp?.abort();
    this.abortColonia?.abort();
    this.buscandoCp.set(false);
    this.buscandoColonia.set(false);
  }

  /** Búsqueda principal por municipio: SOLO con «Buscar» o Enter (mín. 3 letras, límite server-side). */
  protected async buscarColonia(): Promise<void> {
    const municipio = this.valor().municipio_id;
    const texto = this.textoColonia().trim();
    if (!municipio) {
      this.toast.advertencia('Elige primero el estado y el municipio.');
      return;
    }
    if (texto.length < 3) {
      this.toast.advertencia('Escribe al menos 3 letras del nombre de la colonia.');
      return;
    }
    this.abortColonia?.abort();
    this.abortColonia = new AbortController();
    const signal = this.abortColonia.signal;
    this.buscandoColonia.set(true);
    this.sinResultadosColonia.set(null);
    try {
      const r = await this.api.buscarAsentamientos(municipio, texto, signal);
      if (signal.aborted) return;
      this.sugerencias.set(r);
      if (!r.length) this.sinResultadosColonia.set(texto);
    } catch (e) {
      if (!signal.aborted) this.toast.error(mensajeErrorGeo(e));
    } finally {
      if (!signal.aborted) this.buscandoColonia.set(false);
    }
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
    if (!s.codigo_postal || (s.codigos_postales ?? 1) > 1) {
      // Sin CP (o con varios): se vincula el asentamiento; el servidor completa municipio/estado/localidad y valida el CP
      // que el usuario capture (si el asentamiento tiene CP relacionados, debe ser uno de ellos). No se inventa el CP.
      const v = this.valor();
      this.emitir({
        asentamiento_id: s.asentamiento_id, colonia: s.nombre, solicitud_alta_id: null,
        codigo_postal: s.codigo_postal && (s.codigos_postales ?? 1) === 1 ? s.codigo_postal : (v.asentamiento_id === s.asentamiento_id ? v.codigo_postal : null),
        ciudad: s.ciudad ?? v.ciudad, localidad: s.localidad ?? v.localidad,
      });
      this.cpEnEdicion.set(this.valor().codigo_postal ?? '');
      this.cpSinAsociar.set(!s.codigo_postal);
      this.textoColonia.set('');
      this.sugerencias.set([]);
      this.sinResultadosColonia.set(null);
      return;
    }
    this.cpSinAsociar.set(false);
    try {
      const r = await this.api.consultarCp(p.id, s.codigo_postal);
      const c = r.combinaciones.find((x) => x.asentamiento_id === s.asentamiento_id);
      if (c) {
        // El CP se completa desde el catálogo (relación inequívoca asentamiento → CP).
        this.consultaCp.set(r);
        this.elegirCombinacion(c);
        this.textoColonia.set('');
        this.sugerencias.set([]);
        this.sinResultadosColonia.set(null);
      } else {
        this.toast.advertencia('La colonia ya no está vigente en el catálogo; vuelve a buscar.');
      }
    } catch (e) {
      this.toast.error(mensajeErrorGeo(e));
    }
  }

  // ── «Solicitar alta de colonia o asentamiento» (D-54 / D-55) ────────────────────────

  protected async abrirSolicitud(): Promise<void> {
    const v = this.valor();
    if (!v.estado_id || !v.municipio_id) {
      this.toast.advertencia('Selecciona primero el estado y el municipio (en cualquiera de los dos métodos).');
      return;
    }
    if (!this.tiposAsentamiento().length) {
      try {
        this.tiposAsentamiento.set(await this.api.tiposAsentamiento());
      } catch (e) {
        this.toast.error(mensajeErrorGeo(e));
      }
    }
    this.solicitud.set({ nombre: this.textoColonia().trim() || (this.vinculado() ? '' : v.colonia ?? ''), tipo_asentamiento_id: null, ciudad_localidad: '', justificacion: '' });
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
    if (!/^[0-9]{5}$/.test(this.cpEnEdicion().trim())) {
      this.toast.advertencia('Captura el código postal de la colonia (5 dígitos).');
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
