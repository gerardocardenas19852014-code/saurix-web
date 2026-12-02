import { Directive, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { FormBuilder, Validators } from '@angular/forms';
import { AuthService } from '../../core/services/auth.service';
import { DataClientService } from '../../core/services/data-client.service';
import { ColumnaTabla } from '../components/data-table/data-table.component';
import { BitacoraService } from '../services/bitacora.service';
import { PreferenciasGridService } from '../services/preferencias-grid.service';
import { ToastService } from '../services/toast.service';
import { ValorLista } from './valor-lista.model';

const ENTIDAD = 'ValorLista';

/**
 * Logica compartida por las pantallas dedicadas de cada grupo de "Listas de
 * valores" (Tipo de cuenta, Tipo de movimiento, Frecuencia de fijos,
 * Proveedor de conexion): misma entidad ValorLista de siempre (sin cambios
 * de datos), pero cada grupo es su propio componente/ruta/menu — sin combo
 * para elegir el grupo ni pantalla generica compartida (esa pantalla,
 * ValorListaListComponent, se elimino del todo a pedido explicito).
 *
 * Si algun dia se necesita un grupo nuevo, se crea otro componente igual
 * de chico que estos (grupo/titulo/clavesProtegidas/moduloBitacora + su
 * ruta), no hace falta revivir el combo generico.
 *
 * Cada subclase concreta solo declara `grupo`/`tituloGrupo`/`clavesProtegidas`/
 * `moduloBitacora` y comparte esta logica + la misma plantilla
 * (valor-lista-grupo.component.html) via su propio @Component({templateUrl}).
 *
 * Mandato 90.5 (Bloques K y L) — SAURIX-CAT-001 v1.1 para los 11 catálogos
 * de Lista de valores (7 de Familia + 4 de Presupuesto):
 * - Ya NO se consulta al entrar: grid vacío hasta "Buscar"/Enter.
 * - Filtros en edición (texto, mostrar inactivos) vs aplicados.
 * - Se carga el GRUPO completo (catálogo chico y acotado, filtrado en el
 *   servidor por grupo) para que la validación de clave duplicada y el
 *   "siguiente orden" vean todos los valores; el texto aplicado solo filtra
 *   lo que se muestra.
 * - Ya NO se escriben valores predeterminados al abrir la pantalla (antes
 *   los grupos de Familia se "sembraban" solos al entrar). Si el grupo está
 *   vacío y existe una `semilla`, se ofrece el botón explícito "Cargar
 *   valores predeterminados". La siembra definitiva corresponde a la
 *   inicialización de la empresa (SQL del Mandato 90.5, pendiente de
 *   autorización).
 * - Refresco tras alta/edición/baja solo si ya hubo una búsqueda.
 */
@Directive()
export abstract class ValorListaGrupoBase implements OnInit {
  protected readonly data = inject(DataClientService);
  protected readonly toast = inject(ToastService);
  protected readonly fb = inject(FormBuilder);
  protected readonly bitacora = inject(BitacoraService);
  protected readonly auth = inject(AuthService);
  protected readonly preferenciasGrid = inject(PreferenciasGridService);

  /** Clave de grupo tal como se guarda en ValorLista.grupo — NO cambiar sin migrar los datos existentes. */
  protected abstract readonly grupo: string;
  /** Etiqueta amigable para el encabezado de la pantalla y los mensajes. */
  protected abstract readonly tituloGrupo: string;
  /** Claves que otras pantallas del sistema comparan tal cual en su lógica — no se pueden borrar ni renombrar, solo cambiar su Etiqueta. */
  protected abstract readonly clavesProtegidas: string[];
  /** Nombre de módulo para <app-bitacora>. */
  protected abstract readonly moduloBitacora: string;

  protected readonly registros = signal<ValorLista[]>([]);
  protected readonly cargando = signal(false);

  /** false por defecto (p.ej. Proveedor de conexión, en Catálogos): un grupo
   *  solo gana la columna/filtro/casilla de "Activo" cuando su pantalla
   *  concreta declara `protected readonly soportaInactivos = true;` — así
   *  se puede prender por grupo sin afectar a los demás consumidores de
   *  esta misma base compartida. IMPORTANTE: la base NUNCA debe leer
   *  `this.soportaInactivos` desde el inicializador de OTRO campo (el
   *  orden de inicialización de clases en JS/TS corre los campos de la
   *  base ANTES que los de la subclase, así que en ese momento todavía
   *  valdría el default `false` aunque la subclase lo redefina a `true`)
   *  — por eso `columnas` es un getter (se evalúa en cada acceso, ya con
   *  la subclase totalmente construida) y no un campo plano. */
  protected readonly soportaInactivos: boolean = false;

  /** Filtro EN EDICIÓN de "Mostrar inactivos" (no consulta por sí solo). */
  protected readonly mostrarInactivos = signal(false);
  /** Texto EN EDICIÓN (etiqueta o clave). */
  protected readonly busquedaEnEdicion = signal('');
  protected readonly haBuscado = signal(false);
  private readonly aplicados = signal({ texto: '', mostrarInactivos: false });
  /** Valores de fábrica que se ofrecen cargar si el grupo está vacío
   *  (vacío = el grupo no tiene predeterminados). */
  protected readonly semilla: { clave: string; etiqueta: string }[] = [];
  protected readonly sembrando = signal(false);
  private cargandoGrupo = false;

  protected readonly registrosFiltrados = computed(() => {
    const { texto, mostrarInactivos } = this.aplicados();
    const t = texto.toLowerCase();
    return this.registros()
      .filter((r) => !this.soportaInactivos || mostrarInactivos || r.activo !== false)
      .filter((r) => !t || r.etiqueta.toLowerCase().includes(t) || r.clave.toLowerCase().includes(t));
  });

  /** true si tras buscar el grupo resultó vacío y hay predeterminados. */
  protected readonly ofrecerPredeterminados = computed(
    () => this.haBuscado() && !this.cargando() && this.registros().length === 0 && this.semilla.length > 0,
  );

  protected get columnas(): ColumnaTabla<ValorLista>[] {
    const base: ColumnaTabla<ValorLista>[] = [
      { campo: 'etiqueta', etiqueta: 'Etiqueta' },
      {
        campo: 'clave',
        etiqueta: 'Clave (valor guardado)',
        formatear: (r) => (this.esClaveProtegida(r) ? `🔒 ${r.clave}` : r.clave),
      },
      { campo: 'orden', etiqueta: 'Orden' },
    ];
    if (!this.soportaInactivos) return base;
    return [
      ...base,
      {
        campo: 'activo',
        etiqueta: 'Activo',
        formatear: (r) => (r.activo !== false ? 'Sí' : 'No'),
        claseValor: (r) => (r.activo !== false ? 'grid-badge-success' : 'grid-badge-muted'),
      },
    ];
  }

  protected readonly modalAbierto = signal(false);
  protected readonly registroEnEdicion = signal<ValorLista | null>(null);
  protected readonly registroAEliminar = signal<ValorLista | null>(null);

  protected readonly form = this.fb.nonNullable.group({
    id: [0],
    clave: ['', [Validators.required, Validators.minLength(1), Validators.maxLength(60)]],
    etiqueta: ['', [Validators.required, Validators.minLength(1), Validators.maxLength(80)]],
    orden: [1, [Validators.required, Validators.min(1)]],
    activo: [true],
  });

  protected readonly claveBloqueada = computed(() => {
    const registro = this.registroEnEdicion();
    return !!registro && this.esClaveProtegida(registro);
  });

  protected esClaveProtegida(registro: ValorLista): boolean {
    return this.clavesProtegidas.includes(registro.clave);
  }

  ngOnInit(): void {
    // Mandato 90.5: sin consulta ni escritura al entrar.
  }

  /** "🔍 Buscar"/Enter: congela los filtros y (re)carga el grupo. */
  buscar(): void {
    this.haBuscado.set(true);
    this.aplicados.set({ texto: this.busquedaEnEdicion().trim(), mostrarInactivos: this.mostrarInactivos() });
    this.cargar();
  }

  /** Solo restablece los filtros EN EDICIÓN — no consulta. */
  limpiarFiltros(): void {
    this.busquedaEnEdicion.set('');
    this.mostrarInactivos.set(false);
  }

  /** Lee el grupo completo (acotado, filtrado en el servidor por grupo).
   *  Solo lectura: nunca siembra. */
  cargar(): void {
    if (this.cargandoGrupo) return; // evita solicitudes idénticas simultáneas
    this.cargandoGrupo = true;
    this.cargando.set(true);
    this.data.list<ValorLista>(ENTIDAD, { grupo: this.grupo }).subscribe({
      next: (registros) => {
        this.cargandoGrupo = false;
        this.registros.set([...registros].filter((r) => r.grupo === this.grupo).sort((a, b) => a.orden - b.orden));
        this.cargando.set(false);
      },
      error: () => {
        this.cargandoGrupo = false;
        this.cargando.set(false);
      },
    });
  }

  /** Acción EXPLÍCITA del usuario: da de alta los valores de fábrica solo si
   *  el grupo sigue vacío (se vuelve a leer justo antes). El índice único
   *  (empresa, grupo, clave) impide duplicados si dos usuarios lo hacen a
   *  la vez: un alta rechazada por ese índice se ignora. */
  async sembrarPredeterminados(): Promise<void> {
    if (this.sembrando() || this.semilla.length === 0) return;
    this.sembrando.set(true);
    try {
      const actuales = (await firstValueFrom(this.data.list<ValorLista>(ENTIDAD, { grupo: this.grupo }))).filter(
        (r) => r.grupo === this.grupo,
      );
      if (actuales.length === 0) {
        for (let i = 0; i < this.semilla.length; i++) {
          const fila = this.semilla[i];
          await firstValueFrom(
            this.data.alta<ValorLista>(ENTIDAD, { ...fila, grupo: this.grupo, orden: i + 1, activo: true }, { silencioso: true }),
          ).catch(() => undefined);
        }
        // Mandato 90.6: un alta rechazada por el índice único (otra pestaña
        // sembró al mismo tiempo) se ignora; cualquier otro error se detecta
        // releyendo el grupo: solo se informa éxito si quedaron todas las
        // claves de fábrica.
        const despues = (await firstValueFrom(this.data.list<ValorLista>(ENTIDAD, { grupo: this.grupo }))).filter(
          (r) => r.grupo === this.grupo,
        );
        const claves = new Set(despues.map((r) => r.clave));
        if (this.semilla.every((f) => claves.has(f.clave))) {
          this.toast.exito('Se cargaron los valores predeterminados.');
        } else {
          this.toast.error('No se pudieron cargar todos los valores predeterminados. Intenta de nuevo.');
        }
      }
    } finally {
      this.sembrando.set(false);
      this.haBuscado.set(true);
      this.cargar();
    }
  }

  /** Alt+N = Nuevo, Alt+B = Buscar, Alt+L = Limpiar filtros. */
  @HostListener('keydown', ['$event'])
  protected onAtajoTeclado(evento: KeyboardEvent): void {
    if (!evento.altKey || evento.ctrlKey || evento.metaKey || this.modalAbierto()) return;
    const tecla = evento.key.toLowerCase();
    if (tecla === 'n') {
      evento.preventDefault();
      void this.nuevo();
    } else if (tecla === 'b') {
      evento.preventDefault();
      this.buscar();
    } else if (tecla === 'l') {
      evento.preventDefault();
      this.limpiarFiltros();
    }
  }

  private siguienteOrden(): number {
    const ordenes = this.registros().map((r) => r.orden);
    return ordenes.length ? Math.max(...ordenes) + 1 : 1;
  }

  async nuevo(): Promise<void> {
    // La validación de clave duplicada y el "siguiente orden" necesitan el
    // grupo: si todavía no se ha buscado, se lee una vez (acción explícita).
    if (!this.haBuscado()) {
      const registros = await firstValueFrom(this.data.list<ValorLista>(ENTIDAD, { grupo: this.grupo })).catch(() => []);
      this.registros.set(registros.filter((r) => r.grupo === this.grupo).sort((a, b) => a.orden - b.orden));
    }
    this.registroEnEdicion.set(null);
    this.form.reset({ id: 0, clave: '', etiqueta: '', orden: this.siguienteOrden(), activo: true });
    this.form.controls.clave.enable();
    this.modalAbierto.set(true);
  }

  editar(registro: ValorLista): void {
    this.registroEnEdicion.set(registro);
    this.form.reset({
      id: registro.id,
      clave: registro.clave,
      etiqueta: registro.etiqueta,
      orden: registro.orden,
      activo: registro.activo !== false,
    });
    if (this.esClaveProtegida(registro)) {
      this.form.controls.clave.disable();
    } else {
      this.form.controls.clave.enable();
    }
    this.modalAbierto.set(true);
  }

  cerrarModal(): void {
    this.toast.info('Cambios descartados.');
    this.modalAbierto.set(false);
  }

  private guardando = false;

  guardar(): void {
    if (this.guardando) return; // doble clic / Enter repetido
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.toast.error('Captura clave, etiqueta y orden.');
      return;
    }

    const bruto = this.form.getRawValue();
    const valor = { ...bruto, grupo: this.grupo };
    const registroPrevio = this.registroEnEdicion();
    const esEdicion = registroPrevio !== null;
    const usuarioActual = this.auth.usuarioActual()?.nombreUsuario ?? 'Sistema';

    const claveNueva = valor.clave.trim().toLowerCase();
    const yaExiste = this.registros().some((r) => r.clave.trim().toLowerCase() === claveNueva && r.id !== valor.id);
    if (yaExiste) {
      this.toast.error('Ya existe un valor con esa clave en este grupo.');
      return;
    }

    const peticion = esEdicion
      ? this.data.modificacion<ValorLista>(ENTIDAD, valor)
      : this.data.alta<ValorLista>(ENTIDAD, valor);

    this.guardando = true;
    peticion.subscribe({
      next: (resultado) => {
        this.guardando = false;
        this.bitacora
          .registrar({
            modulo: this.moduloBitacora,
            entidad: ENTIDAD,
            accion: esEdicion ? 'Modificación' : 'Alta',
            usuario: usuarioActual,
            registroId: resultado.id,
            anterior: registroPrevio as unknown as Record<string, unknown> | null,
            actual: resultado as unknown as Record<string, unknown>,
          })
          .subscribe();
        this.toast.exito(esEdicion ? 'Valor actualizado.' : 'Valor creado.');
        this.modalAbierto.set(false);
        if (this.haBuscado()) this.cargar();
      },
      error: () => {
        this.guardando = false;
        this.toast.error('No se pudo guardar el valor. Intenta de nuevo.');
      },
    });
  }

  pedirEliminar(registro: ValorLista): void {
    if (this.esClaveProtegida(registro)) {
      this.toast.advertencia(
        `"${registro.etiqueta}" lo usan otras pantallas del sistema y no se puede eliminar. Puedes cambiar su Etiqueta si quieres.`,
      );
      return;
    }
    this.registroAEliminar.set(registro);
  }

  confirmarEliminar(): void {
    const registro = this.registroAEliminar();
    if (!registro) return;

    this.data.baja(ENTIDAD, registro.id).subscribe({
      next: () => {
        this.bitacora
          .registrar({
            modulo: this.moduloBitacora,
            entidad: ENTIDAD,
            accion: 'Baja',
            usuario: this.auth.usuarioActual()?.nombreUsuario ?? 'Sistema',
            registroId: registro.id,
            anterior: registro as unknown as Record<string, unknown>,
            actual: null,
          })
          .subscribe();
        this.toast.exito('Valor eliminado.');
        this.registroAEliminar.set(null);
        if (this.haBuscado()) this.cargar();
      },
      error: () => this.toast.error('No se pudo eliminar el valor. Intenta de nuevo.'),
    });
  }
}
