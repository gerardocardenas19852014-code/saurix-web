import { ChangeDetectionStrategy, Component, computed, effect, inject, input, untracked, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { DomicilioCapturaComponent } from '../../../shared/geografia/domicilio-captura/domicilio-captura.component';
import { ContextoDomicilio, DomicilioGeo } from '../../../shared/geografia/geografia.models';
import { abrirEnPestana, coordenadasValidas, copiarTexto, direccionEnTexto, textoCoordenadas, urlBusquedaDireccion, urlComoLlegar, urlComoLlegarDireccion, urlUbicacion } from '../../../shared/geografia/mapas.util';
import { ToastService } from '../../../shared/services/toast.service';
import { ClientesApiService } from '../servicios/clientes-api.service';
import { codigoError, mensajeErrorClientes } from '../servicios/clientes-errores';
import { Domicilio, DomicilioCaptura, DomicilioFiscal, OpcionCatalogo } from '../modelos/clientes.models';

type Fila = DomicilioCaptura & { finalidad?: string; tipo_domicilio?: string; activo?: boolean };

const VACIO: DomicilioCaptura = {
  tipo_domicilio_id: 0,
  etiqueta: null,
  calle: null,
  numero_exterior: null,
  numero_interior: null,
  colonia: null,
  codigo_postal: null,
  localidad: null,
  municipio: null,
  estado: null,
  pais: 'México',
  referencias: null,
  latitud: null,
  longitud: null,
  es_principal: false,
  pais_id: null,
  estado_id: null,
  municipio_id: null,
  ciudad: null,
  ciudad_id: null,
  localidad_id: null,
  asentamiento_id: null,
  solicitud_alta_id: null,
  tipo_vialidad_id: null,
  precision_metros: null,
  origen_ubicacion: null,
};

/**
 * Mandato 91.4 (Bloques J y L) — domicilios adicionales del cliente.
 * - modo 'borrador': alta de cliente; la lista viaja en fn_cliente_alta
 *   (transaccional, todo o nada).
 * - modo 'persistente': ficha / edición; cada domicilio se guarda en
 *   clientes.cliente_domicilio (RLS + triggers: finalidad derivada del tipo,
 *   principal único por finalidad, catálogo activo, cliente activo).
 * D-40: el tipo con finalidad «fiscal» no se ofrece; el domicilio fiscal
 * vive en Datos fiscales. Sin borrado físico (inactivar).
 * Mandato 91.4.2: la captura usa el componente UNIVERSAL de domicilios
 * (catálogo geográfico, solicitudes de alta, domicilio provisional y
 * geolocalización opcional); las tarjetas ofrecen Google Maps bajo demanda.
 */
@Component({
  selector: 'app-domicilios-seccion',
  standalone: true,
  imports: [FormsModule, DomicilioCapturaComponent],
  templateUrl: './domicilios-seccion.component.html',
  styleUrl: '../clientes-comun.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DomiciliosSeccionComponent {
  private readonly api = inject(ClientesApiService);
  private readonly toast = inject(ToastService);

  readonly modo = input<'borrador' | 'persistente'>('persistente');
  readonly clienteId = input<number | null>(null);
  readonly soloLectura = input(false);
  readonly borrador = input<DomicilioCaptura[]>([]);
  readonly borradorCambio = output<DomicilioCaptura[]>();
  readonly irAFiscal = output<void>();
  /** 036: si la búsqueda del domicilio quedó a medias, se avisa en vez de guardar sin ella. */
  private readonly domicilio = viewChild(DomicilioCapturaComponent);

  protected readonly tipos = signal<OpcionCatalogo[]>([]);
  protected readonly persistidos = signal<Domicilio[]>([]);
  protected readonly fiscal = signal<DomicilioFiscal | null>(null);
  protected readonly cargando = signal(false);
  protected readonly guardando = signal(false);
  protected readonly mostrarInactivos = signal(false);
  protected readonly enEdicion = signal<{ indice: number | null; datos: DomicilioCaptura } | null>(null);

  protected readonly tiposAsignables = computed(() => this.tipos().filter((t) => t.activo && t.finalidad !== 'fiscal'));
  protected readonly hayTipoFiscal = computed(() => this.tipos().some((t) => t.finalidad === 'fiscal'));

  protected readonly filas = computed<Fila[]>(() => {
    if (this.modo() === 'borrador') {
      return this.borrador().map((d) => {
        const t = this.tipos().find((x) => x.id === d.tipo_domicilio_id);
        return { ...d, finalidad: t?.finalidad, tipo_domicilio: t?.nombre ?? '—', activo: true };
      });
    }
    return this.persistidos().filter((d) => this.mostrarInactivos() || d.activo);
  });

  /** Cambia cuando la ficha invalida su caché (p.ej. tras editar el cliente): recarga la sección. */
  readonly version = input(0);

  constructor() {
    effect(() => {
      this.version();
      untracked(() => void this.iniciar());
    });
  }

  private async iniciar(): Promise<void> {
    this.cargando.set(true);
    try {
      if (this.modo() === 'persistente' && this.clienteId()) {
        const [r, tipos] = await Promise.all([this.api.fichaDomicilios(this.clienteId()!), this.api.opcionesCatalogo('tipo_domicilio')]);
        this.persistidos.set(r.adicionales ?? []);
        this.fiscal.set(r.fiscal ?? null);
        const usados = (r.adicionales ?? []).map((d) => d.tipo_domicilio_id).filter((id) => !tipos.some((t) => t.id === id));
        this.tipos.set(usados.length ? await this.api.opcionesCatalogo('tipo_domicilio', usados) : tipos);
      } else {
        this.tipos.set(await this.api.opcionesCatalogo('tipo_domicilio'));
      }
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.cargando.set(false);
    }
  }

  /** Versión (concurrencia optimista) del registro tal como se leyó del servidor. */
  private versionDe(id: number | undefined): string | null {
    const p = id ? this.persistidos().find((x) => x.id === id) : undefined;
    return p ? (p.fecha_modificacion ?? p.fecha_creacion) : null;
  }

  private async recargar(): Promise<void> {
    const r = await this.api.fichaDomicilios(this.clienteId()!);
    this.persistidos.set(r.adicionales ?? []);
  }

  protected nuevo(): void {
    const primero = this.tiposAsignables()[0];
    if (!primero) {
      this.toast.advertencia('No hay tipos de domicilio activos. Cárgalos en Catálogos → Tipos de domicilios.');
      return;
    }
    this.enEdicion.set({ indice: null, datos: { ...VACIO, tipo_domicilio_id: primero.id } });
  }

  protected editar(f: Fila, indice: number): void {
    const { finalidad, tipo_domicilio, activo, ...datos } = f;
    void finalidad;
    void tipo_domicilio;
    void activo;
    if (f.id) this.soloLecturaGeo.set(f.id, { solicitud_situacion: f.solicitud_situacion ?? null, fecha_geolocalizacion: f.fecha_geolocalizacion ?? null });
    this.enEdicion.set({ indice, datos: { ...VACIO, ...this.limpiar(datos), solicitud_situacion: f.solicitud_situacion ?? null } });
  }

  private limpiar(d: DomicilioCaptura & Partial<Domicilio>): DomicilioCaptura {
    return {
      id: d.id,
      tipo_domicilio_id: d.tipo_domicilio_id,
      etiqueta: d.etiqueta ?? null,
      calle: d.calle ?? null,
      numero_exterior: d.numero_exterior ?? null,
      numero_interior: d.numero_interior ?? null,
      colonia: d.colonia ?? null,
      codigo_postal: d.codigo_postal ?? null,
      localidad: d.localidad ?? null,
      municipio: d.municipio ?? null,
      estado: d.estado ?? null,
      pais: d.pais ?? null,
      referencias: d.referencias ?? null,
      latitud: d.latitud ?? null,
      longitud: d.longitud ?? null,
      es_principal: !!d.es_principal,
      pais_id: d.pais_id ?? null,
      estado_id: d.estado_id ?? null,
      municipio_id: d.municipio_id ?? null,
      ciudad: d.ciudad ?? null,
      ciudad_id: d.ciudad_id ?? null,
      localidad_id: d.localidad_id ?? null,
      asentamiento_id: d.asentamiento_id ?? null,
      solicitud_alta_id: d.solicitud_alta_id ?? null,
      tipo_vialidad_id: d.tipo_vialidad_id ?? null,
      precision_metros: d.precision_metros ?? null,
      origen_ubicacion: d.origen_ubicacion ?? null,
    };
  }

  /** Datos de solo lectura que muestra el componente universal (no viajan al servidor). */
  private soloLecturaGeo = new Map<number, Pick<DomicilioGeo, 'solicitud_situacion' | 'fecha_geolocalizacion'>>();

  protected valorGeo(d: DomicilioCaptura): DomicilioGeo {
    const extra = d.id ? this.soloLecturaGeo.get(d.id) : undefined;
    return { ...(d as unknown as DomicilioGeo), ...extra, solicitud_situacion: d.solicitud_situacion ?? extra?.solicitud_situacion ?? null };
  }

  /** El componente universal emite el domicilio completo; aquí solo se guardan las llaves del contrato. */
  protected cambiarGeo(v: DomicilioGeo): void {
    const e = this.enEdicion();
    if (!e) return;
    const { solicitud_situacion, fecha_geolocalizacion, asentamiento_provisional, tipo_vialidad, ...resto } = v;
    void fecha_geolocalizacion;
    void asentamiento_provisional;
    void tipo_vialidad;
    this.enEdicion.set({ ...e, datos: { ...e.datos, ...this.limpiar({ ...e.datos, ...resto } as DomicilioCaptura), solicitud_situacion } });
  }

  protected cambiar<K extends keyof DomicilioCaptura>(campo: K, valor: DomicilioCaptura[K]): void {
    const e = this.enEdicion();
    if (e) this.enEdicion.set({ ...e, datos: { ...e.datos, [campo]: valor } });
  }

  protected coordenadasValidas(d: DomicilioCaptura): boolean {
    const lat = d.latitud;
    const lng = d.longitud;
    if ((lat === null || lat === undefined) !== (lng === null || lng === undefined)) return false;
    if (lat === null || lat === undefined) return true;
    return lat >= -90 && lat <= 90 && lng! >= -180 && lng! <= 180;
  }

  /** Contexto del componente universal según la finalidad del tipo de domicilio. */
  protected contextoDe(tipoId: number): ContextoDomicilio {
    const f = this.tipos().find((t) => t.id === tipoId)?.finalidad;
    return (f && f !== 'fiscal' ? f : 'otro') as ContextoDomicilio;
  }

  protected numeroONulo(v: string): number | null {
    if (v === '' || v === null) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  protected async aceptar(): Promise<void> {
    const e = this.enEdicion();
    if (!e || this.guardando()) return;
    if (this.domicilio()?.pendiente()) { this.toast.advertencia(this.domicilio()!.avisoPendiente); return; }
    const d = Object.fromEntries(
      Object.entries(e.datos).map(([k, v]) => [k, typeof v === 'string' ? v.trim() || null : v]),
    ) as unknown as DomicilioCaptura;
    const situacion = d.solicitud_situacion;
    delete d.solicitud_situacion; // solo lectura
    if (!FUNCIONES_SERVIDOR.catalogoGeografico) {
      // Servidor sin el script 91: solo las llaves del contrato anterior.
      for (const k of ['pais_id', 'estado_id', 'municipio_id', 'ciudad', 'ciudad_id', 'localidad_id', 'asentamiento_id', 'solicitud_alta_id', 'tipo_vialidad_id', 'precision_metros', 'origen_ubicacion'] as const) {
        delete d[k];
      }
    }
    if (!this.coordenadasValidas(d)) {
      this.toast.advertencia('Las coordenadas son opcionales, pero deben capturarse juntas: latitud −90 a 90 y longitud −180 a 180.');
      return;
    }
    if (this.modo() === 'borrador') {
      const lista = [...this.borrador()];
      // Principal único por finalidad también en el borrador (el servidor lo vuelve a aplicar).
      const fin = this.tipos().find((t) => t.id === d.tipo_domicilio_id)?.finalidad;
      if (d.es_principal) {
        lista.forEach((x, i) => {
          if (i !== e.indice && this.tipos().find((t) => t.id === x.tipo_domicilio_id)?.finalidad === fin) x.es_principal = false;
        });
      }
      const conVista = { ...d, solicitud_situacion: situacion };
      if (e.indice === null) lista.push(conVista);
      else lista[e.indice] = conVista;
      this.borradorCambio.emit(lista.map((x) => ({ ...x })));
      this.enEdicion.set(null);
      return;
    }
    this.guardando.set(true);
    try {
      await this.api.guardarDomicilio(this.clienteId()!, d, this.versionDe(d.id));
      this.toast.exito('Domicilio guardado.');
      this.enEdicion.set(null);
      await this.recargar();
    } catch (err) {
      this.toast.error(mensajeErrorClientes(err));
      if (codigoError(err) === 'CONFLICTO_CONCURRENCIA') await this.recargar();
    } finally {
      this.guardando.set(false);
    }
  }

  protected async alternarActivo(f: Fila, indice: number): Promise<void> {
    if (this.modo() === 'borrador') {
      this.borradorCambio.emit(this.borrador().filter((_, i) => i !== indice));
      return;
    }
    if (!f.id) return;
    try {
      await this.api.cambiarActivoDomicilio(this.clienteId()!, f.id, !f.activo, this.versionDe(f.id) ?? '');
      this.toast.exito(f.activo ? 'Domicilio inactivado (se conserva en el historial).' : 'Domicilio reactivado.');
      await this.recargar();
    } catch (err) {
      this.toast.error(mensajeErrorClientes(err));
      if (codigoError(err) === 'CONFLICTO_CONCURRENCIA') await this.recargar();
    }
  }

  protected resumen(f: Fila | DomicilioFiscal): string {
    return direccionEnTexto(f as Partial<DomicilioGeo>) || 'Sin dirección capturada';
  }

  // ── Google Maps bajo demanda (D-61/D-63): nada se carga hasta que el usuario lo pide ──

  protected tieneUbicacion(f: Fila): boolean {
    return coordenadasValidas(f.latitud, f.longitud);
  }

  protected abrirMapa(f: Fila): void {
    const url = this.tieneUbicacion(f) ? urlUbicacion(f.latitud!, f.longitud!) : urlBusquedaDireccion(f as Partial<DomicilioGeo>);
    if (url) abrirEnPestana(url);
  }

  protected comoLlegar(f: Fila): void {
    const url = this.tieneUbicacion(f) ? urlComoLlegar(f.latitud!, f.longitud!) : urlComoLlegarDireccion(f as Partial<DomicilioGeo>);
    if (url) abrirEnPestana(url);
  }

  protected async copiar(f: Fila, que: 'direccion' | 'ubicacion'): Promise<void> {
    const texto = que === 'ubicacion' && this.tieneUbicacion(f)
      ? `${textoCoordenadas(f.latitud!, f.longitud!)}\n${urlUbicacion(f.latitud!, f.longitud!)}`
      : this.resumen(f);
    if (await copiarTexto(texto)) this.toast.exito(que === 'ubicacion' ? 'Ubicación copiada.' : 'Dirección copiada.');
    else this.toast.advertencia('No se pudo copiar al portapapeles.');
  }

  /** «Establecer principal» directo desde la tarjeta (respeta concurrencia optimista). */
  protected async hacerPrincipal(f: Fila): Promise<void> {
    if (!f.id || f.es_principal || this.guardando()) return;
    this.guardando.set(true);
    try {
      await this.api.guardarDomicilio(this.clienteId()!, { id: f.id, tipo_domicilio_id: f.tipo_domicilio_id, es_principal: true } as DomicilioCaptura, this.versionDe(f.id));
      this.toast.exito('Domicilio principal actualizado.');
      await this.recargar();
    } catch (err) {
      this.toast.error(mensajeErrorClientes(err));
      if (codigoError(err) === 'CONFLICTO_CONCURRENCIA') await this.recargar();
    } finally {
      this.guardando.set(false);
    }
  }

  protected resumenFiscal(d: DomicilioFiscal): string {
    return this.resumen(d);
  }
}
