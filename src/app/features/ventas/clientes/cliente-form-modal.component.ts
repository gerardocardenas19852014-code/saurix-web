import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { DataClientService } from '../../../core/services/data-client.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { esResultadoIncierto, mensajeErrorClientes } from '../../clientes/servicios/clientes-errores';
import { ToastService } from '../../../shared/services/toast.service';
import { SelectBuscableComponent, OpcionBuscable } from '../../../shared/components/select-buscable/select-buscable.component';
import { TipoListaPrecio } from '../../inventario/tipos-lista-precio/tipo-lista-precio.model';
import { Cliente } from './cliente.model';
import { RegimenFiscal } from '../regimenes-fiscales/regimen-fiscal.model';

interface CoincidenciaVentas {
  nombre: string;
  clave: string;
}

/** Respuesta de `ventas.fn_cliente_guardar` (Mandato 91.4.1). */
interface ResultadoGuardarVentas {
  ok: boolean;
  id?: number;
  repetida?: boolean;
  motivo?: 'CONFLICTO_CONCURRENCIA' | 'DUPLICADO_CONFIRMADO' | 'REQUIERE_CONFIRMACION';
  coincidencias?: { confirmados?: CoincidenciaVentas[]; posibles?: CoincidenciaVentas[] };
}

/**
 * Formulario de alta/edición de Cliente con datos fiscales — se usa tanto
 * desde el catálogo (ClientesComponent) como desde el propio Cobro (POS),
 * para poder capturar un contacto nuevo sin salir de la pantalla de venta.
 * Mismo estilo que cualquier otro modal de "ventana administradora" del
 * proyecto (ver movimientos-bodega.component.html/productos.component.html):
 * un solo `.edit-form.form-grid-3col` con el domicilio distribuido en
 * renglones de 3 columnas (en vez de un campo por renglón) — nada de esto
 * se reinventa, es la misma plantilla que ya usa el resto del sistema.
 *
 * Cambio 9 (prompt maestro Ventas→Cobro, 2026-11): captura progresiva --
 * para dar de alta un cliente rápido desde Cobro sin obligar al cajero a
 * llenar domicilio/régimen fiscal, el formulario se divide en "general"
 * (siempre visible: nombre, RFC -- sigue siendo obligatorio, no se tocó
 * ese validador -- correo, teléfono y lista de precio) y "Datos fiscales
 * y domicilio" (colapsable vía `mostrarFiscal`, ver más abajo). Al editar
 * un cliente que YA tiene algún dato fiscal/domicilio capturado, la
 * sección se abre sola (ver el `effect()` del constructor) para que nadie
 * pierda de vista información que ya existía.
 *
 * El contacto genérico "Público en General" (Cliente.esGenerico, ver
 * cliente.service.ts) se puede editar aquí mismo (domicilio, correo,
 * teléfono…) pero su nombre y RFC se bloquean, para que nadie lo
 * convierta por accidente en un cliente real.
 */
@Component({
  selector: 'app-cliente-form-modal',
  standalone: true,
  imports: [ReactiveFormsModule, SelectBuscableComponent],
  templateUrl: './cliente-form-modal.component.html',
  styleUrl: './cliente-form-modal.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClienteFormModalComponent {
  readonly visible = input<boolean>(false);
  readonly clienteEnEdicion = input<Cliente | null>(null);

  readonly guardado = output<Cliente>();
  readonly cancelado = output<void>();

  protected readonly listasPrecio = signal<TipoListaPrecio[]>([]);

  /** Incluye "Precio general" (valor 0) porque, igual que Producto.proveedorId,
   *  asignarle una lista predeterminada al cliente es opcional. */
  protected readonly opcionesListaPrecio = signal<OpcionBuscable[]>([{ valor: 0, etiqueta: 'Precio general' }]);

  /** Incluye "Sin régimen capturado" (valor '') porque regimenFiscalClave es
   *  opcional — ver catálogo editable en Ventas / Administración / Regímenes
   *  fiscales (RegimenesFiscalesComponent), ya no es un arreglo fijo en código. */
  protected readonly opcionesRegimenFiscal = signal<OpcionBuscable[]>([{ valor: '', etiqueta: 'Sin régimen capturado' }]);

  /** Cambio 9: la sección "Datos fiscales y domicilio" arranca colapsada
   *  para un cliente nuevo (captura rápida desde Cobro) y se abre sola al
   *  editar un cliente que ya tenía algo capturado ahí -- ver el effect()
   *  del constructor. Es solo UI: no afecta qué campos son obligatorios
   *  ni cómo se guarda el formulario. */
  protected readonly mostrarFiscal = signal(false);

  /** Mandato 90.4: true mientras el alta/modificación está en vuelo —
   *  bloquea un segundo envío (doble clic en Guardar o Enter repetido),
   *  que antes podía crear el mismo cliente dos veces. Aplica igual en
   *  Clientes y en Cobro (mismo componente); no cambia ninguna validación. */
  protected readonly guardando = signal(false);

  /** Mandato 91.4.1 (R-1): coincidencias que el servidor pide confirmar antes de guardar. */
  protected readonly confirmacionDuplicado = signal<string | null>(null);

  /** Clave de operación del alta en curso: se genera antes del primer intento y se conserva en
   *  los reintentos de la MISMA captura (si la respuesta se perdió, el servidor devuelve el
   *  cliente ya creado en lugar de crear otro). Se descarta al abrir el modal de nuevo. */
  private claveOperacion: string | null = null;

  private readonly data = inject(DataClientService);
  private readonly sb = inject(SupabaseService).cliente;
  private readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);

  protected readonly form = this.fb.nonNullable.group({
    id: [0],
    nombre: ['', Validators.required],
    rfc: ['', [Validators.required, Validators.minLength(12), Validators.maxLength(13)]],
    esExtranjero: [false],
    regimenFiscalClave: [''],
    pais: ['México'],
    codigoPostal: [''],
    colonia: [''],
    calle: [''],
    numeroExterior: [''],
    numeroInterior: [''],
    estado: [''],
    municipio: [''],
    localidad: [''],
    correo: ['', Validators.email],
    telefono: [''],
    listaPrecioPredeterminadaId: [0],
    activo: [true],
  });

  protected get esGenerico(): boolean {
    return this.clienteEnEdicion()?.esGenerico === true;
  }

  constructor() {
    // Mandato 90.5 (Bloque L): los catálogos del formulario (listas de
    // precio y regímenes fiscales) se piden la PRIMERA vez que el modal se
    // abre, ya no al crear el componente — Cobro lo tiene siempre montado y
    // antes los pedía al entrar a Cobro aunque nunca se diera de alta un
    // cliente (además Cobro ya pide TipoListaPrecio por su cuenta).
    effect(() => {
      if (this.visible() && !this.catalogosCargados) {
        this.catalogosCargados = true;
        this.cargarCatalogos();
      }
    });

    // País solo es editable para un contacto extranjero — para uno nacional
    // se deja fijo en "México" (combo deshabilitado).
    this.form.controls.esExtranjero.valueChanges.subscribe((esExtranjero) => {
      if (esExtranjero) {
        this.form.controls.pais.enable();
        if (this.form.controls.pais.value === 'México') this.form.controls.pais.setValue('');
      } else {
        this.form.controls.pais.setValue('México');
        this.form.controls.pais.disable();
      }
    });

    // Reinicia el formulario cada vez que se abre el modal (visible pasa a
    // true) o cambia a quién se está editando — mismo criterio que un
    // ngOnChanges, pero con inputs basados en signal (input()).
    effect(() => {
      const cliente = this.clienteEnEdicion();
      if (!this.visible()) return;
      this.claveOperacion = null;
      this.confirmacionDuplicado.set(null);

      if (cliente) {
        this.form.reset({
          id: cliente.id,
          nombre: cliente.nombre,
          rfc: cliente.rfc,
          esExtranjero: cliente.esExtranjero,
          regimenFiscalClave: cliente.regimenFiscalClave ?? '',
          pais: cliente.pais || 'México',
          codigoPostal: cliente.codigoPostal ?? '',
          colonia: cliente.colonia ?? '',
          calle: cliente.calle ?? '',
          numeroExterior: cliente.numeroExterior ?? '',
          numeroInterior: cliente.numeroInterior ?? '',
          estado: cliente.estado ?? '',
          municipio: cliente.municipio ?? '',
          localidad: cliente.localidad ?? '',
          correo: cliente.correo ?? '',
          telefono: cliente.telefono ?? '',
          listaPrecioPredeterminadaId: cliente.listaPrecioPredeterminadaId ?? 0,
          activo: cliente.activo !== false,
        });
      } else {
        this.form.reset({
          id: 0,
          nombre: '',
          rfc: '',
          esExtranjero: false,
          regimenFiscalClave: '',
          pais: 'México',
          codigoPostal: '',
          colonia: '',
          calle: '',
          numeroExterior: '',
          numeroInterior: '',
          estado: '',
          municipio: '',
          localidad: '',
          correo: '',
          telefono: '',
          listaPrecioPredeterminadaId: 0,
          activo: true,
        });
      }

      if (!this.form.controls.esExtranjero.value) this.form.controls.pais.disable();

      // Cambio 9: si el cliente que se está editando ya tiene algún dato
      // fiscal/domicilio capturado, se abre la sección sola -- nunca se
      // esconde información que ya existía. Para un cliente nuevo arranca
      // cerrada (captura rápida).
      this.mostrarFiscal.set(
        !!cliente &&
          (cliente.esExtranjero ||
            !!cliente.regimenFiscalClave ||
            !!cliente.codigoPostal ||
            !!cliente.colonia ||
            !!cliente.calle ||
            !!cliente.numeroExterior ||
            !!cliente.numeroInterior ||
            !!cliente.estado ||
            !!cliente.municipio ||
            !!cliente.localidad),
      );

      if (cliente?.esGenerico) {
        this.form.controls.rfc.disable();
        this.form.controls.nombre.disable();
      } else {
        this.form.controls.rfc.enable();
        this.form.controls.nombre.enable();
      }
    });
  }

  private catalogosCargados = false;

  private cargarCatalogos(): void {
    // Carga única (por instancia) de los catálogos del formulario.
    // error: no-op a propósito — el DataClientService ya muestra su propio
    // toast ante una falla (ver SupabaseDataClientService.conToast) y este
    // catálogo es solo "nice to have" (el combo queda con su única opción
    // por defecto); sin este callback, un error aquí quedaba como excepción
    // no manejada (ver conToast: além del toast, siempre re-lanza).
    this.data.list<TipoListaPrecio>('TipoListaPrecio').subscribe({
      next: (listas) => {
        this.opcionesListaPrecio.set([
          { valor: 0, etiqueta: 'Precio general' },
          ...listas.filter((l) => l.activo !== false).map((l) => ({ valor: l.id, etiqueta: l.nombre })),
        ]);
      },
      error: () => {},
    });

    this.data.list<RegimenFiscal>('RegimenFiscal').subscribe({
      next: (regimenes) => {
        this.opcionesRegimenFiscal.set([
          { valor: '', etiqueta: 'Sin régimen capturado' },
          ...regimenes
            .filter((r) => r.activo !== false)
            .map((r) => ({ valor: r.clave, etiqueta: r.clave + ' — ' + r.nombre })),
        ]);
      },
      error: () => {},
    });

  }

  /** Mandato 91.4.1 (R-1): alta y edición por `ventas.fn_cliente_guardar` (nunca escritura
   *  directa a la vista). El servidor aplica obligatorios, duplicados, permisos (inactivar /
   *  reactivar solo administradores) y concurrencia optimista con la versión leída. */
  async guardar(confirmarDuplicado = false): Promise<void> {
    if (this.guardando()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const valor = this.form.getRawValue();
    const texto = (v: string): string | null => v.trim() || null;
    const datos = {
      nombre: valor.nombre.trim(),
      rfc: texto(valor.rfc.toUpperCase()),
      es_extranjero: valor.esExtranjero,
      regimen_fiscal_clave: valor.regimenFiscalClave || null,
      pais: valor.pais || 'México',
      codigo_postal: texto(valor.codigoPostal),
      colonia: texto(valor.colonia),
      calle: texto(valor.calle),
      numero_exterior: texto(valor.numeroExterior),
      numero_interior: texto(valor.numeroInterior),
      estado: texto(valor.estado),
      municipio: texto(valor.municipio),
      localidad: texto(valor.localidad),
      correo: texto(valor.correo),
      telefono: texto(valor.telefono),
      lista_precio_predeterminada_id: valor.listaPrecioPredeterminadaId ? Number(valor.listaPrecioPredeterminadaId) : null,
      activo: valor.activo,
    };
    const edicion = this.clienteEnEdicion();
    if (!edicion && !this.claveOperacion) this.claveOperacion = crypto.randomUUID();

    this.guardando.set(true);
    this.confirmacionDuplicado.set(null);
    try {
      const { data, error } = await this.sb.schema('ventas').rpc('fn_cliente_guardar', {
        p_id: edicion?.id ?? null,
        p_datos: datos,
        p_version: edicion ? (edicion.fechaModificacion ?? edicion.fechaCreacion ?? null) : null,
        p_confirmar_posible_duplicado: confirmarDuplicado,
        p_clave_operacion: edicion ? null : this.claveOperacion,
      });
      if (error) throw error;
      const r = data as ResultadoGuardarVentas;
      if (!r.ok) {
        this.atenderRechazo(r);
        return;
      }
      const cliente = await firstValueFrom(this.data.getById<Cliente>('Cliente', Number(r.id)));
      this.claveOperacion = null;
      this.toast.exito(edicion ? 'Cliente actualizado.' : r.repetida ? 'El cliente ya se había registrado.' : 'Cliente creado.');
      this.guardado.emit(cliente);
    } catch (error) {
      // Resultado incierto (red): se conserva la clave para que el reintento no duplique.
      this.toast.error(
        esResultadoIncierto(error)
          ? 'No se confirmó el guardado por un problema de conexión. Pulsa Guardar de nuevo: no se duplicará el cliente.'
          : mensajeErrorClientes(error),
      );
    } finally {
      this.guardando.set(false);
    }
  }

  private atenderRechazo(r: ResultadoGuardarVentas): void {
    const lista = [...(r.coincidencias?.confirmados ?? []), ...(r.coincidencias?.posibles ?? [])]
      .slice(0, 3)
      .map((c) => `${c.nombre} (${c.clave})`)
      .join(', ');
    if (r.motivo === 'CONFLICTO_CONCURRENCIA') {
      this.toast.error('Otro usuario modificó este cliente mientras lo editabas. Cierra y vuelve a abrirlo para ver la versión actual.');
    } else if (r.motivo === 'DUPLICADO_CONFIRMADO') {
      this.toast.error(`Ya existe un cliente con ese RFC: ${lista}.`);
    } else if (r.motivo === 'REQUIERE_CONFIRMACION') {
      this.confirmacionDuplicado.set(`Posibles clientes repetidos: ${lista}. ¿Guardar de todos modos?`);
    } else {
      this.toast.error('No se pudo guardar el cliente.');
    }
  }

  protected confirmarDuplicado(): void {
    void this.guardar(true);
  }

  cancelar(): void {
    this.cancelado.emit();
  }
}
