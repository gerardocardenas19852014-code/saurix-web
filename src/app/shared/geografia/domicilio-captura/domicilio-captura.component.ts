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
  codigo_postal: string;
  estado_id: number | null;
  municipio_id: number | null;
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
 * - 036: lo que se escribe para BUSCAR (código postal, estado, municipio, nombre) es un filtro temporal. El domicilio solo cambia
 *   al elegir una ubicación, así que nunca se mezclan los dos métodos ni se guarda una combinación contradictoria. Cambiar de
 *   método limpia la búsqueda, no el domicilio. `pendiente` permite al formulario avisar si se guarda sin haber elegido.
 * - Cambiar país invalida la ubicación; calle, números, vialidad y referencias se conservan siempre.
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
  /** 036 — filtros temporales de búsqueda; no forman parte del domicilio hasta que se elige una ubicación. */
  protected readonly municipioCp = signal<number | null>(null);
  protected readonly filtroEstado = signal<number | null>(null);
  protected readonly filtroMunicipio = signal<number | null>(null);
  protected readonly municipiosFiltro = signal<OpcionGeo[]>([]);
  protected readonly municipiosSolicitud = signal<OpcionGeo[]>([]);
  /** Municipio y estado con los que se hizo la búsqueda por nombre (para mostrarlos en cada resultado). */
  protected readonly lugarBuscado = signal({ municipio: '', estado: '' });
  protected readonly cpPorElegir = signal(false);
  /** Cada búsqueda o cambio de método toma un turno: una respuesta de un turno anterior se ignora. */
  private turno = 0;
  private llavePostal: string | null = null;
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
  /** Municipios (con su estado) que comparten el código postal consultado. */
  protected readonly municipiosDelCp = computed(() => {
    const m = new Map<number, { id: number; nombre: string; estado: string; estado_id: number }>();
    for (const c of this.consultaCp()?.combinaciones ?? []) m.set(c.municipio_id, { id: c.municipio_id, nombre: c.municipio, estado: c.estado, estado_id: c.estado_id });
    return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  });
  protected readonly municipioDelCp = computed(() => { const l = this.municipiosDelCp(); return l.length === 1 ? l[0] : l.find((m) => m.id === this.municipioCp()) ?? null; });
  protected readonly estadoDelCp = computed(() => { const e = [...new Set(this.municipiosDelCp().map((m) => m.estado))]; return e.length === 1 ? e[0] : this.municipioDelCp()?.estado ?? null; });
  /** El domicilio ya tiene una ubicación (del catálogo, provisional o histórica en texto). */
  protected readonly hayUbicacionPostal = computed(() => { const v = this.valor(); return !!(v.codigo_postal || v.colonia || v.municipio || v.estado); });
  /** 036: hay una búsqueda escrita que todavía no se convirtió en ubicación. */
  readonly pendiente = computed(() => {
    if (!this.conCatalogo() || this.catalogoNoDisponible() || this.soloLectura()) return false;
    const v = this.valor();
    if (this.solicitud()) return true;
    if (this.modo() === 'cp') { const cp = this.cpEnEdicion().trim(); return !!cp && cp !== (v.codigo_postal ?? ''); }
    return !!this.textoColonia().trim() || (this.filtroMunicipio() ?? v.municipio_id ?? null) !== (v.municipio_id ?? null) || (this.filtroEstado() ?? v.estado_id ?? null) !== (v.estado_id ?? null);
  });
  readonly avisoPendiente = 'La búsqueda del domicilio quedó sin terminar: elige tu colonia (o «Usar solo…»), o borra lo que escribiste para conservar el domicilio que ya estaba.';
  protected readonly combinacionesVisibles = computed<CombinacionCp[]>(() => {
    const m = this.municipioDelCp()?.id;
    const c = (this.consultaCp()?.combinaciones ?? []).filter((x) => !m || x.municipio_id === m);
    const t = this.filtroCombinaciones().trim().toLowerCase();
    return t ? c.filter((x) => `${x.nombre} ${x.tipo_asentamiento ?? ''}`.toLowerCase().includes(t)) : c;
  });
  protected readonly hayUbicacion = computed(() => coordenadasValidas(this.valor().latitud, this.valor().longitud));
  protected readonly direccion = computed(() => direccionEnTexto({ ...this.valor(), tipo_vialidad: this.nombreVialidad() }));
  protected readonly nombreVialidad = computed(() => this.tiposVialidad().find((t) => t.id === this.valor().tipo_vialidad_id)?.nombre ?? null);
  protected readonly etiquetaColonia = computed(() => (this.conCatalogo() ? 'Colonia o asentamiento' : 'Colonia / barrio / distrito'));
  /** Aviso (no bloqueante) si el CP y el estado YA GUARDADOS no se corresponden (domicilios históricos). Los filtros no opinan. */
  protected readonly avisoCpEstado = computed<string | null>(() => {
    const v = this.valor();
    if (!this.conCatalogo() || !v.estado_id || !v.codigo_postal || this.vinculado() || this.pendiente()) return null;
    const estado = this.estados().find((e) => e.id === v.estado_id);
    return cpCorrespondeAEntidad(v.codigo_postal, estado?.clave) === false
      ? `El código postal ${v.codigo_postal} de este domicilio no corresponde habitualmente a ${estado!.nombre}. Búscalo de nuevo para corregirlo.`
      : null;
  });
  protected readonly avisoCpSolicitud = computed<string | null>(() => {
    const s = this.solicitud(); const e = s && this.estados().find((x) => x.id === s.estado_id);
    return e && cpCorrespondeAEntidad(s.codigo_postal, e.clave) === false ? `El código postal ${s.codigo_postal} no corresponde habitualmente a ${e.nombre}. Revísalo antes de enviar.` : null;
  });
  protected readonly resumenAdicional = computed(() => {
    const v = this.valor();
    const partes = [v.ciudad ? `Ciudad: ${v.ciudad}` : null, v.localidad ? `Localidad: ${v.localidad}` : null].filter(Boolean);
    return partes.length ? partes.join(' · ') : 'Ciudad y localidad (opcional)';
  });

  constructor() {
    void this.iniciar();
    // Los filtros vuelven a coincidir con el domicilio solo cuando la ubicación cambió (otro registro, o una elección). Editar
    // la calle u otro dato no toca una búsqueda en curso.
    effect(() => {
      const v = this.valor();
      untracked(() => {
        const llave = JSON.stringify([v.pais_id, v.codigo_postal, v.estado_id, v.municipio_id, v.asentamiento_id, v.solicitud_alta_id, v.colonia]);
        if (llave !== this.llavePostal) { this.llavePostal = llave; this.sincronizarFiltros(v); }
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

  // ── Filtros de búsqueda (036) ─────────────────────────────────────────────────────

  /** Cancela lo que esté en camino y descarta resultados y avisos. Nunca toca el domicilio. */
  private limpiarBusqueda(): void {
    this.turno++;
    this.abortCp?.abort();
    this.abortColonia?.abort();
    this.buscandoCp.set(false);
    this.buscandoColonia.set(false);
    this.consultaCp.set(null);
    this.municipioCp.set(null);
    this.filtroCombinaciones.set('');
    this.sugerencias.set([]);
    this.sinResultadosColonia.set(null);
    this.textoColonia.set('');
    this.solicitud.set(null);
  }

  private sincronizarFiltros(v: DomicilioGeo): void {
    this.limpiarBusqueda();
    this.cpEnEdicion.set(v.codigo_postal ?? '');
    this.filtroEstado.set(v.estado_id ?? null);
    this.filtroMunicipio.set(v.municipio_id ?? null);
    if (this.modo() === 'municipio') void this.cargarMunicipiosFiltro(v.estado_id ?? null);
  }

  private async cargarMunicipiosFiltro(estadoId: number | null): Promise<void> {
    this.municipiosFiltro.set([]);
    if (!estadoId) return;
    try {
      const lista = await this.api.municipios(estadoId);
      if (this.filtroEstado() === estadoId) this.municipiosFiltro.set(lista); // si ya eligió otro estado, se ignora
    } catch (e) {
      this.toast.error(mensajeErrorGeo(e));
    }
  }

  protected filtrarEstado(id: number | null): void {
    this.limpiarBusqueda();
    this.filtroEstado.set(id ? Number(id) : null);
    this.filtroMunicipio.set(null);
    void this.cargarMunicipiosFiltro(this.filtroEstado());
  }

  protected filtrarMunicipio(id: number | null): void {
    this.limpiarBusqueda();
    this.filtroMunicipio.set(id ? Number(id) : null);
  }

  /** Borra la búsqueda y deja el domicilio como estaba. */
  protected descartarBusqueda(): void { this.sincronizarFiltros(this.valor()); }

  /** Quita la ubicación del domicilio (acción explícita); calle, números, vialidad y referencias se conservan. */
  protected quitarUbicacionPostal(): void {
    this.cpSinAsociar.set(false); this.cpPorElegir.set(false);
    this.confirmar({ codigo_postal: null, estado: null, estado_id: null, municipio: null, municipio_id: null, ciudad: null, ciudad_id: null, localidad: null, localidad_id: null, colonia: null, asentamiento_id: null, solicitud_alta_id: null });
  }

  /** Ubicación sin colonia: solo código postal (y municipio y estado cuando son inequívocos). */
  protected usarSoloCp(): void {
    const r = this.consultaCp(); if (!r) return;
    const m = this.municipioDelCp();
    this.cpSinAsociar.set(false); this.cpPorElegir.set(false);
    this.confirmar({ codigo_postal: r.codigo, colonia: null, asentamiento_id: null, solicitud_alta_id: null, ciudad: null, ciudad_id: null, localidad: null, localidad_id: null,
      municipio_id: m?.id ?? null, municipio: m?.nombre ?? null, estado_id: m?.estado_id ?? null, estado: m?.estado ?? null });
    if (m) void this.cargarMunicipios(m.estado_id).catch(() => undefined);
  }

  protected usarSoloMunicipio(): void {
    const e = this.estados().find((x) => x.id === this.filtroEstado()); const m = this.municipiosFiltro().find((x) => x.id === this.filtroMunicipio());
    if (!e || !m) return;
    this.cpSinAsociar.set(true); this.cpPorElegir.set(false);
    this.confirmar({ codigo_postal: null, colonia: null, asentamiento_id: null, solicitud_alta_id: null, ciudad: null, ciudad_id: null, localidad: null, localidad_id: null,
      municipio_id: m.id, municipio: m.nombre, estado_id: e.id, estado: e.nombre });
  }

  // ── Emisión ──────────────────────────────────────────────────────────────────────

  /** Una ubicación elegida: pasa al domicilio y la búsqueda queda limpia, coincidiendo con él. */
  private confirmar(cambios: Partial<DomicilioGeo>): void { this.sincronizarFiltros(this.emitir(cambios)); }

  private emitir(cambios: Partial<DomicilioGeo>, revisarUbicacion = true): DomicilioGeo {
    const nuevo = { ...this.valor(), ...cambios };
    this.valorCambio.emit(nuevo);
    if (revisarUbicacion && coordenadasValidas(nuevo.latitud, nuevo.longitud) && this.huellaUbicacion !== null
        && this.huellaPostal(nuevo) !== this.huellaUbicacion) {
      this.avisoUbicacion.set(true); // I.5: la ubicación GPS podría ya no corresponder
    }
    return nuevo;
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
    this.limpiarBusqueda();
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
    // Solo es el filtro: el domicilio conserva su código postal y su colonia hasta que se elija otra ubicación.
    const cp = texto.replace(/\D/g, '').slice(0, 5);
    if (cp === this.cpEnEdicion() && cp === texto) return;
    this.limpiarBusqueda();
    this.cpEnEdicion.set(cp);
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
    this.limpiarBusqueda();
    const turno = this.turno;
    this.abortCp = new AbortController();
    const signal = this.abortCp.signal;
    this.buscandoCp.set(true);
    try {
      const r = await this.api.consultarCp(p.id, cp, signal);
      if (signal.aborted || turno !== this.turno) return;
      this.consultaCp.set(r);
      if (r.total === 1) this.elegirCombinacion(r.combinaciones[0]);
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
    this.cpSinAsociar.set(false); this.cpPorElegir.set(false);
    const cp = this.consultaCp()?.codigo ?? this.cpEnEdicion();
    const v = this.valor();
    this.confirmar({
      codigo_postal: cp, asentamiento_id: c.asentamiento_id, colonia: c.nombre, municipio_id: c.municipio_id, municipio: c.municipio,
      estado_id: c.estado_id, estado: c.estado, ciudad_id: c.ciudad_id, ciudad: c.ciudad, localidad_id: c.localidad_id,
      localidad: c.localidad ?? (v.municipio_id === c.municipio_id ? v.localidad : null), solicitud_alta_id: null,
    });
    if (this.estados().length === 0 && this.pais()) void this.cargarEstados(this.pais()!.id).catch(() => undefined);
    void this.cargarMunicipios(c.estado_id).catch(() => undefined);
  }

  protected cambiarSeleccion(): void {
    // Volver a mostrar las combinaciones del CP del domicilio (p.ej. eligió la colonia equivocada).
    this.cpEnEdicion.set(this.valor().codigo_postal ?? '');
    void this.buscarCp();
  }

  // ── Países sin catálogo postal: estado y municipio SÍ son captura directa del domicilio ──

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

  /** 036: cambia el método de búsqueda. No consulta colonias, no modifica el domicilio y descarta lo escrito en el otro método. */
  protected cambiarModo(m: ModoUbicacion): void {
    if (this.modo() === m) return;
    this.modo.set(m);
    this.sincronizarFiltros(this.valor()); // la búsqueda empieza limpia, con lo que ya tiene el domicilio; nada se emite ni se consulta
  }

  /** Búsqueda principal por municipio: SOLO con «Buscar» o Enter (mín. 3 letras, límite server-side). */
  protected async buscarColonia(): Promise<void> {
    const municipio = this.filtroMunicipio();
    const texto = this.textoColonia().trim();
    if (!municipio) {
      this.toast.advertencia('Elige primero el estado y el municipio.');
      return;
    }
    if (texto.length < 3) {
      this.toast.advertencia('Escribe al menos 3 letras del nombre de la colonia.');
      return;
    }
    this.limpiarBusqueda();
    this.textoColonia.set(texto);
    const turno = this.turno;
    this.abortColonia = new AbortController();
    const signal = this.abortColonia.signal;
    this.buscandoColonia.set(true);
    this.lugarBuscado.set({ municipio: this.municipiosFiltro().find((m) => m.id === municipio)?.nombre ?? '', estado: this.estados().find((e) => e.id === this.filtroEstado())?.nombre ?? '' });
    try {
      const r = await this.api.buscarAsentamientos(municipio, texto, signal);
      if (signal.aborted || turno !== this.turno) return;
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
    const e = this.estados().find((x) => x.id === this.filtroEstado()); const m = this.municipiosFiltro().find((x) => x.id === this.filtroMunicipio());
    if (!p || !e || !m) return;
    const varios = (s.codigos_postales ?? 1) > 1;
    if (!s.codigo_postal || varios) {
      // Sin CP (o con varios): se vincula el asentamiento; el servidor valida el CP que el usuario capture (si el asentamiento tiene
      // CP relacionados, debe ser uno de ellos). No se inventa ni se elige uno por el usuario.
      const v = this.valor();
      this.confirmar({
        asentamiento_id: s.asentamiento_id, colonia: s.nombre, solicitud_alta_id: null, estado_id: e.id, estado: e.nombre, municipio_id: m.id, municipio: m.nombre,
        codigo_postal: v.asentamiento_id === s.asentamiento_id ? v.codigo_postal : null, ciudad_id: null, localidad_id: null, ciudad: s.ciudad ?? null, localidad: s.localidad ?? null,
      });
      this.cpSinAsociar.set(!s.codigo_postal);
      this.cpPorElegir.set(varios);
      return;
    }
    const turno = this.turno;
    try {
      const r = await this.api.consultarCp(p.id, s.codigo_postal);
      if (turno !== this.turno) return; // cambió de método o de búsqueda mientras respondía
      const c = r.combinaciones.find((x) => x.asentamiento_id === s.asentamiento_id);
      if (c) {
        // El CP se completa desde el catálogo (relación inequívoca asentamiento → CP).
        this.consultaCp.set(r);
        this.elegirCombinacion(c);
      } else {
        this.toast.advertencia('La colonia ya no está vigente en el catálogo; vuelve a buscar.');
      }
    } catch (err) {
      this.toast.error(mensajeErrorGeo(err));
    }
  }

  // ── «Solicitar alta de colonia o asentamiento» (D-54 / D-55) ────────────────────────

  protected async abrirSolicitud(): Promise<void> {
    const v = this.valor();
    const porCp = this.modo() === 'cp';
    // Se propone lo que se estaba buscando; si no hay búsqueda, lo que ya tiene el domicilio.
    const m = porCp ? this.municipioDelCp() : null;
    const mismoCp = !this.cpEnEdicion().trim() || this.cpEnEdicion().trim() === (v.codigo_postal ?? '');
    const estado_id = porCp ? m?.estado_id ?? (mismoCp ? v.estado_id ?? null : null) : this.filtroEstado();
    const municipio_id = porCp ? m?.id ?? (mismoCp ? v.municipio_id ?? null : null) : this.filtroMunicipio();
    this.solicitud.set({
      nombre: porCp ? (this.vinculado() || !mismoCp ? '' : v.colonia ?? '') : this.textoColonia().trim(), tipo_asentamiento_id: null, ciudad_localidad: '', justificacion: '',
      codigo_postal: porCp ? this.cpEnEdicion().trim() : '', estado_id, municipio_id,
    });
    this.municipiosSolicitud.set([]);
    try {
      if (estado_id) this.municipiosSolicitud.set(await this.api.municipios(estado_id));
      if (!this.tiposAsentamiento().length) this.tiposAsentamiento.set(await this.api.tiposAsentamiento());
    } catch (e) {
      this.toast.error(mensajeErrorGeo(e));
    }
  }

  protected async estadoSolicitud(id: number | null): Promise<void> {
    const s = this.solicitud(); if (!s) return;
    this.solicitud.set({ ...s, estado_id: id ? Number(id) : null, municipio_id: null });
    this.municipiosSolicitud.set([]);
    if (!id) return;
    try {
      const l = await this.api.municipios(Number(id));
      if (this.solicitud()?.estado_id === Number(id)) this.municipiosSolicitud.set(l);
    } catch (e) { this.toast.error(mensajeErrorGeo(e)); }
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
    if (!/^[0-9]{5}$/.test(s.codigo_postal.trim())) {
      this.toast.advertencia('Captura el código postal de la colonia (5 dígitos).');
      return;
    }
    const e = this.estados().find((x) => x.id === s.estado_id); const m = this.municipiosSolicitud().find((x) => x.id === s.municipio_id);
    if (!e || !m) {
      this.toast.advertencia('Elige el estado y el municipio de la colonia.');
      return;
    }
    this.enviandoSolicitud.set(true);
    try {
      const cp = s.codigo_postal.trim();
      const r = await this.api.crearSolicitud({
        pais_id: p.id, estado_id: e.id, municipio_id: m.id, localidad_id: v.municipio_id === m.id ? v.localidad_id ?? null : null, codigo_postal: cp, nombre: s.nombre.trim(),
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
      this.confirmar({
        codigo_postal: cp, colonia: s.nombre.trim(), asentamiento_id: null, solicitud_alta_id: r.id ?? null, estado_id: e.id, estado: e.nombre, municipio_id: m.id, municipio: m.nombre,
        ciudad_id: null, localidad_id: null, ...(v.municipio_id === m.id ? {} : { ciudad: null, localidad: null }),
        solicitud_situacion: r.situacion ?? 'pendiente',
      });
      this.cpSinAsociar.set(false); this.cpPorElegir.set(false);
      this.toast.exito(r.repetida ? 'Ya habías solicitado ese asentamiento: se usará provisionalmente.' : 'Solicitud enviada. El domicilio queda como provisional.');
    } catch (err) {
      this.toast.error(mensajeErrorGeo(err));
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
