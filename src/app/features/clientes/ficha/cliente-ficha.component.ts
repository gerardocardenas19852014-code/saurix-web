import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { DatePipe } from '@angular/common';
import { Subscription } from 'rxjs';
import { ToastService } from '../../../shared/services/toast.service';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ClientesApiService } from '../servicios/clientes-api.service';
import { mensajeErrorClientes } from '../servicios/clientes-errores';
import { contextoClientes } from '../servicios/clientes-sesion';
import { ClienteFormularioComponent } from '../formulario/cliente-formulario.component';
import { DomiciliosSeccionComponent } from './domicilios-seccion.component';
import { ContactosSeccionComponent } from './contactos-seccion.component';
import { NotasSeccionComponent } from './notas-seccion.component';
import { DocumentosSeccionComponent } from './documentos-seccion.component';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { FichaDocumentos, FichaFiscal, FichaGeneral, FichaVentas, OpcionCampo, ValorCampo } from '../modelos/clientes.models';
import { etiquetaEstadoVenta } from '../../ventas/ventas.util';
import { formatearFechaDia } from '../../../shared/utils/dia-comercial.util';

type Seccion = 'general' | 'fiscal' | 'domicilios' | 'contactos' | 'ventas' | 'documentos' | 'notas';

/**
 * Mandato 91.4 (Bloque L) — ficha integral del cliente.
 *
 * Carga diferida: al abrir solo se pide la sección General (que también
 * alimenta el encabezado). Cada pestaña se consulta la primera vez que se
 * abre y se guarda en memoria; cualquier modificación invalida la caché.
 * Al cambiar de cliente (misma ruta, otro :id) se descartan las respuestas
 * del cliente anterior. Secciones sin licencia ni se muestran ni se piden
 * (el servidor también las rechaza: SIN_LICENCIA_*). Servicios e Historial
 * integral quedan reservados (Mandatos 92 y 91.6).
 *
 * Mandato 91.4.3.4 (119–129): la pestaña Ventas es un RESUMEN comercial: el servidor entrega como máximo 5 ventas y
 * 5 cotizaciones (fecha desc, id desc) y los indicadores de lista de precios, puntos (libro de movimientos) y saldo
 * (cuentas por cobrar). Se consulta al abrir la pestaña, se guarda por cliente y solo se vuelve a pedir tras una
 * edición o con «Actualizar». Sin botón de historial mientras no exista una ventana que acepte el filtro por cliente.
 * Documentos (130–144) vive en su propio componente (grid del servidor) cuando el script 142 está aplicado.
 */
@Component({
  selector: 'app-cliente-ficha',
  standalone: true,
  imports: [DatePipe, ConfirmDialogComponent, ClienteFormularioComponent, DomiciliosSeccionComponent, ContactosSeccionComponent, NotasSeccionComponent, DocumentosSeccionComponent],
  templateUrl: './cliente-ficha.component.html',
  styleUrls: ['../clientes-comun.scss', './cliente-ficha.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClienteFichaComponent implements OnInit, OnDestroy {
  private readonly api = inject(ClientesApiService);
  private readonly toast = inject(ToastService);
  private readonly ruta = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly ctx = contextoClientes();
  protected readonly licClientes = this.ctx.licenciaClientes();
  protected readonly licVentas = this.ctx.licenciaVentas();
  protected readonly documentosServidor = FUNCIONES_SERVIDOR.documentosServidor;

  protected readonly id = signal<number | null>(null);
  protected readonly seccion = signal<Seccion>('general');
  protected readonly general = signal<FichaGeneral | null>(null);
  protected readonly fiscal = signal<FichaFiscal | null>(null);
  protected readonly ventas = signal<FichaVentas | null>(null);
  protected readonly documentos = signal<FichaDocumentos | null>(null);
  protected readonly cargando = signal<Seccion | null>(null);
  protected readonly error = signal<string | null>(null);
  /** Incrementa con cada cambio de cliente o invalidación: las respuestas
   *  con una generación anterior se ignoran. */
  private generacion = 0;
  private abortador: AbortController | null = null;
  private sub?: Subscription;
  /** Fuerza a re-crear las secciones persistentes tras una edición. */
  protected readonly versionSecciones = signal(0);

  protected readonly editando = signal(false);
  protected readonly porInactivar = signal(false);
  protected readonly motivo = signal('');
  protected readonly porReactivar = signal(false);
  protected readonly procesando = signal(false);

  protected readonly secciones = computed(() => {
    const s: { clave: Seccion; titulo: string }[] = [
      { clave: 'general', titulo: 'General' },
      { clave: 'fiscal', titulo: 'Fiscal' },
    ];
    if (this.licClientes) s.push({ clave: 'domicilios', titulo: 'Domicilios' }, { clave: 'contactos', titulo: 'Contactos' });
    if (this.licVentas) s.push({ clave: 'ventas', titulo: 'Ventas' });
    if (this.licClientes) s.push({ clave: 'documentos', titulo: 'Documentos' }, { clave: 'notas', titulo: 'Notas' });
    return s;
  });

  ngOnInit(): void {
    document.documentElement.setAttribute('data-wide', 'grid');
    this.sub = this.ruta.paramMap.subscribe((p) => {
      const id = Number(p.get('id'));
      if (!Number.isInteger(id) || id <= 0) {
        this.error.set('Cliente no válido.');
        return;
      }
      this.cambiarCliente(id);
    });
  }

  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
    this.sub?.unsubscribe();
    this.abortador?.abort();
  }

  private cambiarCliente(id: number): void {
    this.generacion++;
    this.abortador?.abort();
    this.id.set(id);
    this.general.set(null);
    this.fiscal.set(null);
    this.ventas.set(null);
    this.documentos.set(null);
    this.error.set(null);
    this.seccion.set('general');
    void this.cargarSeccion('general');
  }

  protected abrirSeccion(s: Seccion): void {
    this.seccion.set(s);
    void this.cargarSeccion(s);
  }

  /** Domicilios, contactos y notas se cargan dentro de su propio componente
   *  (se crea al abrir la pestaña). Aquí solo las secciones de lectura. */
  private async cargarSeccion(s: Seccion): Promise<void> {
    const id = this.id();
    if (!id) return;
    const ya =
      (s === 'general' && this.general()) || (s === 'fiscal' && this.fiscal()) || (s === 'ventas' && this.ventas()) || (s === 'documentos' && this.documentos());
    if (ya || !['general', 'fiscal', 'ventas', 'documentos'].includes(s)) return;
    if (s === 'documentos' && this.documentosServidor) return; // el grid consulta con «Buscar»
    const gen = this.generacion;
    this.abortador?.abort();
    const ab = new AbortController();
    this.abortador = ab;
    this.cargando.set(s);
    try {
      if (s === 'general') {
        const g = await this.api.fichaGeneral(id, ab.signal);
        if (gen === this.generacion) this.general.set(g);
      } else if (s === 'fiscal') {
        const f = await this.api.fichaFiscal(id, ab.signal);
        if (gen === this.generacion) this.fiscal.set(f);
      } else if (s === 'ventas') {
        const v = await this.api.fichaVentas(id, ab.signal);
        // 91.4.3.12 (H-06): devuelto por venta (≤ 5 ventas) para no mostrar «Completada» por el importe original
        // cuando hubo reembolso.
        const devuelto = (await this.api.devueltoPorVenta((v.ultimas_ventas ?? []).map((x) => x.id)).catch(() => null)) ?? new Map<number, number>();
        if (gen === this.generacion) this.ventas.set({ ...v, ultimas_ventas: (v.ultimas_ventas ?? []).map((x) => ({ ...x, devuelto: devuelto.get(x.id) ?? 0 })) });
      } else if (s === 'documentos') {
        const d = await this.api.fichaDocumentos(id, ab.signal);
        if (gen === this.generacion) this.documentos.set(d);
      }
    } catch (e) {
      if (gen === this.generacion && !ab.signal.aborted) {
        const msg = mensajeErrorClientes(e);
        if (s === 'general') this.error.set(msg);
        else this.toast.error(msg);
      }
    } finally {
      if (gen === this.generacion) this.cargando.set(null);
    }
  }

  /** Tras cualquier modificación: se descarta lo guardado en memoria. */
  protected invalidar(): void {
    this.generacion++;
    this.general.set(null);
    this.fiscal.set(null);
    this.ventas.set(null);
    this.documentos.set(null);
    this.versionSecciones.update((v) => v + 1);
    // 91.4.3.12 (H-07): antes se pedían General y la pestaña activa a la vez y la segunda petición abortaba la
    // primera (un solo AbortController): el encabezado se quedaba en «Cargando…» tras inactivar desde otra pestaña.
    // Ahora se recarga primero General (encabezado, estado y acción Reactivar) y después la pestaña activa.
    void this.cargarSeccion('general').then(() => {
      if (this.seccion() !== 'general') void this.cargarSeccion(this.seccion());
    });
  }

  /** «Actualizar» del resumen comercial: invalida SOLO esa sección (no recarga General ni el resto). */
  protected actualizarVentas(): void {
    if (this.cargando() === 'ventas') return;
    this.ventas.set(null);
    void this.cargarSeccion('ventas');
  }

  /** Separador de miles; «—» cuando el servidor no entrega el dato. */
  protected numero(v: number | null | undefined): string {
    return v === null || v === undefined || Number.isNaN(Number(v)) ? '—' : Number(v).toLocaleString('es-MX', { maximumFractionDigits: 0 });
  }

  /** Mismo formato monetario que Ventas (es-MX, moneda única de la empresa). */
  /** 91.4.3.13 (D-ZONA): día comercial de una marca de tiempo en la zona de la empresa (igual en cualquier dispositivo). */
  protected diaComercial(valor: string | null | undefined): string {
    return formatearFechaDia(valor);
  }

  /** 91.4.3.12 (H-06): «Completada · devuelta» / «· dev. parcial» sin perder el estado contable. */
  protected estadoVenta(estado: string, total: number, devuelto: number): string {
    return etiquetaEstadoVenta(estado, total, devuelto);
  }

  protected moneda(v: number | null | undefined): string {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
    const n = Number(v);
    return (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  protected leyenda(n: number, singular: string, plural: string): string {
    return n === 1 ? `Mostrando la última ${singular}` : `Mostrando las últimas ${n} ${plural}`;
  }

  /** Ruta del listado (funciona igual bajo /clientes/clientes y /ventas/clientes). */
  private base(): string {
    return this.router.url.split('?')[0].replace(/\/\d+$/, '');
  }

  protected volver(): void {
    void this.router.navigateByUrl(this.base());
  }

  protected alGuardar(): void {
    this.editando.set(false);
    this.invalidar();
  }

  protected abrirOtro(id: number): void {
    this.editando.set(false);
    void this.router.navigateByUrl(`${this.base()}/${id}`);
  }

  protected async inactivar(): Promise<void> {
    const id = this.id();
    if (!id || this.procesando() || this.motivo().trim().length < 5) return;
    this.procesando.set(true);
    try {
      await this.api.inactivar(id, this.motivo().trim());
      this.toast.exito('Cliente inactivado. Su historial se conserva.');
      this.porInactivar.set(false);
      this.invalidar();
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.procesando.set(false);
    }
  }

  protected async reactivar(): Promise<void> {
    const id = this.id();
    this.porReactivar.set(false);
    if (!id) return;
    try {
      await this.api.reactivar(id);
      this.toast.exito('Cliente reactivado.');
      this.invalidar();
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    }
  }

  protected textoValor(tipo: string, opciones: OpcionCampo[], v: ValorCampo): string {
    if (v === null || v === undefined || v === '') return '—';
    if (tipo === 'booleano') return v ? 'Sí' : 'No';
    const et = (x: string) => opciones.find((o) => o.valor === x)?.etiqueta ?? x;
    if (Array.isArray(v)) return v.map(et).join(', ');
    return tipo === 'lista' ? et(String(v)) : String(v);
  }

  protected direccion(d: Record<string, string | null> | null | undefined): string {
    if (!d) return '—';
    const partes = [
      [d['calle'], d['numero_exterior'], d['numero_interior'] ? `int. ${d['numero_interior']}` : null].filter(Boolean).join(' '),
      d['colonia'],
      d['codigo_postal'] ? `C.P. ${d['codigo_postal']}` : null,
      d['localidad'],
      d['municipio'],
      d['estado'],
      d['pais'],
    ].filter(Boolean);
    return partes.join(', ') || '—';
  }

  protected tamano(bytes: number): string {
    return bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }
}
