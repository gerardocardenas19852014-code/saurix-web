import { ChangeDetectionStrategy, Component, computed, effect, inject, input, untracked, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ToastService } from '../../../shared/services/toast.service';
import { ClientesApiService } from '../servicios/clientes-api.service';
import { codigoError, mensajeErrorClientes } from '../servicios/clientes-errores';
import { Contacto, ContactoCaptura, OpcionCatalogo } from '../modelos/clientes.models';

type Fila = ContactoCaptura & { tipo_contacto?: string; activo?: boolean };

const PAISES = ['México', 'Estados Unidos', 'Canadá', 'España'];

/**
 * Mandato 91.4 (Bloques J y L) — contactos del cliente. Mismo esquema de dos
 * modos que DomiciliosSeccionComponent. Un principal por tipo (D-23: el
 * servidor desmarca el anterior en la misma transacción). El tipo
 * «Autorizado» NO concede permisos: la autorización de entrega es la casilla
 * explícita `autorizado_entrega`. País del teléfono (D-43): se guarda el número
 * tal como se capturó; el servidor normaliza para búsqueda sin inventar códigos
 * de país cuando no hay información suficiente.
 */
@Component({
  selector: 'app-contactos-seccion',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './contactos-seccion.component.html',
  styleUrl: '../clientes-comun.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ContactosSeccionComponent {
  private readonly api = inject(ClientesApiService);
  private readonly toast = inject(ToastService);

  readonly modo = input<'borrador' | 'persistente'>('persistente');
  readonly clienteId = input<number | null>(null);
  readonly soloLectura = input(false);
  readonly borrador = input<ContactoCaptura[]>([]);
  readonly borradorCambio = output<ContactoCaptura[]>();

  protected readonly paises = PAISES;
  protected readonly tipos = signal<OpcionCatalogo[]>([]);
  protected readonly persistidos = signal<Contacto[]>([]);
  protected readonly cargando = signal(false);
  protected readonly guardando = signal(false);
  protected readonly mostrarInactivos = signal(false);
  protected readonly enEdicion = signal<{ indice: number | null; datos: ContactoCaptura } | null>(null);

  protected readonly tiposAsignables = computed(() => this.tipos().filter((t) => t.activo));
  protected readonly filas = computed<Fila[]>(() => {
    if (this.modo() === 'borrador') {
      return this.borrador().map((c) => ({ ...c, tipo_contacto: this.tipos().find((t) => t.id === c.tipo_contacto_id)?.nombre ?? '—', activo: true }));
    }
    return this.persistidos().filter((c) => this.mostrarInactivos() || c.activo);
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
        const [r, tipos] = await Promise.all([this.api.fichaContactos(this.clienteId()!), this.api.opcionesCatalogo('tipo_contacto')]);
        this.persistidos.set(r.contactos ?? []);
        const usados = (r.contactos ?? []).map((c) => c.tipo_contacto_id).filter((id) => !tipos.some((t) => t.id === id));
        this.tipos.set(usados.length ? await this.api.opcionesCatalogo('tipo_contacto', usados) : tipos);
      } else {
        this.tipos.set(await this.api.opcionesCatalogo('tipo_contacto'));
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
    const r = await this.api.fichaContactos(this.clienteId()!);
    this.persistidos.set(r.contactos ?? []);
  }

  protected nuevo(): void {
    const primero = this.tiposAsignables()[0];
    if (!primero) {
      this.toast.advertencia('No hay tipos de contacto activos. Cárgalos en Catálogos → Tipos de contactos.');
      return;
    }
    this.enEdicion.set({
      indice: null,
      datos: { tipo_contacto_id: primero.id, nombre: '', puesto: null, telefono: null, pais: null, correo: null, es_principal: false, recibe_facturas: false, autorizado_entrega: false, notas: null },
    });
  }

  protected editar(f: Fila, indice: number): void {
    this.enEdicion.set({
      indice,
      datos: {
        id: f.id,
        tipo_contacto_id: f.tipo_contacto_id,
        nombre: f.nombre,
        puesto: f.puesto ?? null,
        telefono: f.telefono ?? null,
        pais: f.pais ?? null,
        correo: f.correo ?? null,
        es_principal: !!f.es_principal,
        recibe_facturas: !!f.recibe_facturas,
        autorizado_entrega: !!f.autorizado_entrega,
        notas: f.notas ?? null,
      },
    });
  }

  protected cambiar<K extends keyof ContactoCaptura>(campo: K, valor: ContactoCaptura[K]): void {
    const e = this.enEdicion();
    if (e) this.enEdicion.set({ ...e, datos: { ...e.datos, [campo]: valor } });
  }

  protected async aceptar(): Promise<void> {
    const e = this.enEdicion();
    if (!e || this.guardando()) return;
    const d = Object.fromEntries(
      Object.entries(e.datos).map(([k, v]) => [k, typeof v === 'string' ? v.trim() || null : v]),
    ) as unknown as ContactoCaptura;
    if (!d.nombre) {
      this.toast.advertencia('El nombre del contacto es obligatorio.');
      return;
    }
    if (d.correo && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.correo)) {
      this.toast.advertencia('El correo del contacto no es válido.');
      return;
    }
    if (this.modo() === 'borrador') {
      const lista = [...this.borrador()];
      if (d.es_principal) lista.forEach((x, i) => i !== e.indice && x.tipo_contacto_id === d.tipo_contacto_id && (x.es_principal = false));
      if (e.indice === null) lista.push(d);
      else lista[e.indice] = d;
      this.borradorCambio.emit(lista.map((x) => ({ ...x })));
      this.enEdicion.set(null);
      return;
    }
    this.guardando.set(true);
    try {
      await this.api.guardarContacto(this.clienteId()!, d, this.versionDe(d.id));
      this.toast.exito('Contacto guardado.');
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
      await this.api.cambiarActivoContacto(this.clienteId()!, f.id, !f.activo, this.versionDe(f.id) ?? '');
      this.toast.exito(f.activo ? 'Contacto inactivado (se conserva en el historial).' : 'Contacto reactivado.');
      await this.recargar();
    } catch (err) {
      this.toast.error(mensajeErrorClientes(err));
      if (codigoError(err) === 'CONFLICTO_CONCURRENCIA') await this.recargar();
    }
  }
}
