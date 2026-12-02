import { forkJoin } from 'rxjs';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { DataClientService } from '../../../core/services/data-client.service';
import { colorAvatar } from '../kanban/avatar.util';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ToastService } from '../../../shared/services/toast.service';
import {
  CampoTicketConfigurable,
  ConfiguracionCamposTicket,
  PosicionDiagrama,
  ProyectoOpcion,
  ReglaCampoTicket,
  TICKET_CAMPOS_CONFIGURABLES,
  TableroColumna,
  parsearConfiguracionCampos,
  parsearPosicionDiagrama,
  parsearTransicionesPermitidas,
  reglaCampo,
} from '../tableros/tablero-columna.model';

interface TicketOpcion {
  id: number;
  tableroColumnaId: number;
}

/**
 * Administra las columnas del tablero Kanban de un proyecto ("Gestor de
 * Estados"). TableroColumna exige el Id del proyecto padre para listar (FK
 * padre obligatorio) — por eso primero se elige el proyecto y solo entonces
 * se cargan/crean sus columnas. El orden de la lista es el orden en que
 * aparecen las columnas en el tablero, de izquierda a derecha — se
 * reordena con los botones ▲▼, que intercambian el campo `orden` entre dos
 * columnas contiguas.
 */
@Component({
  selector: 'app-tableros',
  standalone: true,
  imports: [ReactiveFormsModule, ConfirmDialogComponent],
  templateUrl: './tableros.component.html',
  styleUrl: './tableros.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TablerosComponent implements OnInit {
  // Pantalla a ancho completo (html[data-wide='grid'] en styles.scss).
  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
  }

  private readonly data = inject(DataClientService);
  protected readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);

  protected readonly proyectos = signal<ProyectoOpcion[]>([]);
  protected readonly proyectoSeleccionadoId = signal<number>(0);
  protected readonly columnasTablero = signal<TableroColumna[]>([]);
  protected readonly tickets = signal<TicketOpcion[]>([]);
  protected readonly cargando = signal(false);

  /** Mandato 90.5 (Bloque H): tickets por columna = un conteo exacto en el
   *  servidor por cada columna del tablero (pocas, en paralelo), en vez de
   *  descargar todos los tickets del proyecto para contarlos aquí. */
  private readonly conteos = signal<Map<number, number>>(new Map());
  protected readonly conteoPorColumna = computed(() => this.conteos());

  protected readonly modalAbierto = signal(false);
  protected readonly columnaEnEdicion = signal<TableroColumna | null>(null);
  protected readonly columnaAEliminar = signal<TableroColumna | null>(null);

  /** "☰ Lista" (la tabla de siempre) vs "🔀 Diagrama de flujo" (cajas + flechas, estilo Jira). */
  protected readonly vistaGestor = signal<'lista' | 'diagrama'>('lista');

  /** "⚙ Campos" — configura, por columna, qué campos del ticket son editables/obligatorios en esa etapa. */
  protected readonly camposConfigurables = TICKET_CAMPOS_CONFIGURABLES;
  protected readonly columnaCamposEnEdicion = signal<TableroColumna | null>(null);
  protected readonly configuracionCamposEdit = signal<ConfiguracionCamposTicket>({});

  /** "🔀 Flujo" — restringe, por columna, a qué otras columnas se puede mover un ticket
   *  (arrastrándolo en el Tablero). `null` = sin restricción (se puede mover a cualquiera). */
  protected readonly columnaFlujoEnEdicion = signal<TableroColumna | null>(null);
  protected readonly transicionesEdit = signal<Set<number> | null>(null);

  protected readonly form = this.fb.nonNullable.group({
    id: [0],
    clave: ['', Validators.required],
    nombre: ['', Validators.required],
    orden: [1, Validators.required],
    permiteActividades: [true],
    permiteAnexos: [true],
    permiteAsociados: [true],
  });

  ngOnInit(): void {
    document.documentElement.setAttribute('data-wide', 'grid'); // ancho completo
    // Deep link desde "Ticket" (aviso de "este proyecto no tiene columnas"):
    // ?proyecto=123 selecciona directo ese proyecto en vez del primero de la lista.
    const proyectoIdParam = Number(this.route.snapshot.queryParamMap.get('proyecto')) || 0;

    this.data.list<ProyectoOpcion>('Proyecto').subscribe({
      next: (proyectos) => {
        this.proyectos.set(proyectos);
        if (proyectos.length) {
          const existe = proyectoIdParam && proyectos.some((p) => Number(p.id) === proyectoIdParam);
          this.proyectoSeleccionadoId.set(existe ? proyectoIdParam : proyectos[0].id);
          this.cargar();
        }
      },
    });
  }

  cambiarProyecto(id: number): void {
    this.proyectoSeleccionadoId.set(Number(id));
    this.cargar();
  }

  cambiarVistaGestor(vista: 'lista' | 'diagrama'): void {
    this.vistaGestor.set(vista);
  }

  cargar(): void {
    const proyectoId = this.proyectoSeleccionadoId();
    if (!proyectoId) return;

    this.cargando.set(true);
    this.data.list<TableroColumna>('TableroColumna', { proyectoId }).subscribe({
      next: (columnas) => {
        this.columnasTablero.set(columnas.sort((a, b) => a.orden - b.orden));
        this.sincronizarPosiciones();
        this.cargando.set(false);
        this.conteos.set(new Map());
        if (columnas.length) {
          forkJoin(columnas.map((c) => this.data.contar('Ticket', { proyectoId, tableroColumnaId: c.id }))).subscribe({
            next: (totales) => {
              if (this.proyectoSeleccionadoId() !== proyectoId) return; // cambió de proyecto mientras tanto
              this.conteos.set(new Map(columnas.map((c, i) => [c.id, totales[i]])));
            },
            error: () => undefined,
          });
        }
      },
      error: () => this.cargando.set(false),
    });
  }

  nueva(): void {
    this.columnaEnEdicion.set(null);
    const siguienteOrden = this.columnasTablero().length + 1;
    this.form.reset({
      id: 0,
      clave: '',
      nombre: '',
      orden: siguienteOrden,
      permiteActividades: true,
      permiteAnexos: true,
      permiteAsociados: true,
    });
    this.modalAbierto.set(true);
  }

  editar(columna: TableroColumna): void {
    this.columnaEnEdicion.set(columna);
    this.form.reset({
      id: columna.id,
      clave: columna.clave,
      nombre: columna.nombre,
      orden: columna.orden,
      permiteActividades: columna.permiteActividades,
      permiteAnexos: columna.permiteAnexos,
      permiteAsociados: columna.permiteAsociados,
    });
    this.modalAbierto.set(true);
  }

  guardar(): void {
    if (this.form.invalid || !this.proyectoSeleccionadoId()) {
      this.form.markAllAsTouched();
      return;
    }

    const valor = this.form.getRawValue();
    const existente = this.columnaEnEdicion();
    const payload = {
      ...valor,
      proyectoId: this.proyectoSeleccionadoId(),
      configuracionCamposJson: existente?.configuracionCamposJson ?? null,
      transicionesPermitidasJson: existente?.transicionesPermitidasJson ?? null,
      posicionDiagramaJson: existente?.posicionDiagramaJson ?? null,
    };

    const esEdicion = existente !== null;
    const peticion = esEdicion
      ? this.data.modificacion<TableroColumna>('TableroColumna', payload)
      : this.data.alta<TableroColumna>('TableroColumna', payload);

    peticion.subscribe({
      next: () => {
        this.toast.exito(esEdicion ? 'Columna actualizada.' : 'Columna creada.');
        this.modalAbierto.set(false);
        this.cargar();
      },
    });
  }

  /** Intercambia el `orden` de una columna con el de su vecina (▲ -1 / ▼ +1) y recarga.
   *  Son dos escrituras independientes (el motor de datos no tiene transacciones) — si la
   *  segunda falla después de que la primera ya se aplicó, las dos columnas quedarían con
   *  el mismo `orden`; por eso ambas tienen manejo de error, que avisa y recarga para que la
   *  lista siempre refleje el estado real de la base en vez de quedarse con datos viejos. */
  moverOrden(columna: TableroColumna, direccion: -1 | 1): void {
    const columnas = this.columnasTablero();
    const indiceActual = columnas.findIndex((c) => c.id === columna.id);
    const indiceDestino = indiceActual + direccion;
    if (indiceActual === -1 || indiceDestino < 0 || indiceDestino >= columnas.length) return;

    const vecina = columnas[indiceDestino];
    const avisarErrorYRecargar = () => {
      this.toast.error('No se pudo reordenar la columna. Intenta de nuevo.');
      this.cargar();
    };
    this.data.modificacion<TableroColumna>('TableroColumna', { ...columna, orden: vecina.orden }).subscribe({
      next: () => {
        this.data.modificacion<TableroColumna>('TableroColumna', { ...vecina, orden: columna.orden }).subscribe({
          next: () => this.cargar(),
          error: avisarErrorYRecargar,
        });
      },
      error: avisarErrorYRecargar,
    });
  }

  pedirEliminar(columna: TableroColumna): void {
    // IndexedDB no valida integridad referencial: si se borra una columna con
    // tickets adentro, esos tickets quedan con un tableroColumnaId que ya no
    // existe y desaparecen del tablero (y de cualquier otra vista) sin aviso.
    const enUso = this.conteoPorColumna().get(columna.id) ?? 0;
    if (enUso > 0) {
      this.toast.advertencia(
        `No se puede eliminar: hay ${enUso} ticket${enUso === 1 ? '' : 's'} en esta columna. Muévelos primero a otro estado.`,
      );
      return;
    }
    this.columnaAEliminar.set(columna);
  }

  confirmarEliminar(): void {
    const columna = this.columnaAEliminar();
    if (!columna) return;

    this.data.baja('TableroColumna', columna.id).subscribe({
      next: () => {
        this.toast.exito('Columna eliminada.');
        this.columnaAEliminar.set(null);
        this.cargar();
      },
    });
  }

  // ---------------- "⚙ Campos" (ConfiguracionCamposJson por columna) ----------------

  abrirCampos(columna: TableroColumna): void {
    this.columnaCamposEnEdicion.set(columna);
    this.configuracionCamposEdit.set(parsearConfiguracionCampos(columna.configuracionCamposJson));
  }

  cerrarCampos(): void {
    this.columnaCamposEnEdicion.set(null);
  }

  cancelarCampos(): void {
    this.toast.info('Cambios descartados.');
    this.cerrarCampos();
  }

  reglaDe(campo: CampoTicketConfigurable): ReglaCampoTicket {
    return reglaCampo(this.configuracionCamposEdit(), campo);
  }

  toggleEditable(campo: CampoTicketConfigurable, marcado: boolean): void {
    this.configuracionCamposEdit.update((cfg) => {
      const actual = reglaCampo(cfg, campo);
      // Si se desmarca "editable", no tiene sentido dejarlo "obligatorio" a la vez.
      return { ...cfg, [campo]: { editable: marcado, obligatorio: marcado ? actual.obligatorio : false } };
    });
  }

  toggleObligatorio(campo: CampoTicketConfigurable, marcado: boolean): void {
    this.configuracionCamposEdit.update((cfg) => ({ ...cfg, [campo]: { editable: true, obligatorio: marcado } }));
  }

  guardarCampos(): void {
    const columna = this.columnaCamposEnEdicion();
    if (!columna) return;

    const configuracionCamposJson = JSON.stringify(this.configuracionCamposEdit());
    this.data.modificacion<TableroColumna>('TableroColumna', { ...columna, configuracionCamposJson }).subscribe({
      next: () => {
        this.toast.exito('Configuración de campos guardada.');
        this.cerrarCampos();
        this.cargar();
      },
    });
  }

  // ---------------- "🔀 Flujo" (TransicionesPermitidasJson por columna) ----------------

  /** Las demás columnas del mismo proyecto — candidatas a ser destino permitido desde `columna`. */
  otrasColumnas(columna: TableroColumna): TableroColumna[] {
    return this.columnasTablero().filter((c) => c.id !== columna.id);
  }

  abrirFlujo(columna: TableroColumna): void {
    this.columnaFlujoEnEdicion.set(columna);
    const permitidas = parsearTransicionesPermitidas(columna.transicionesPermitidasJson);
    this.transicionesEdit.set(permitidas === null ? null : new Set(permitidas));
  }

  cerrarFlujo(): void {
    this.columnaFlujoEnEdicion.set(null);
  }

  cancelarFlujo(): void {
    this.toast.info('Cambios descartados.');
    this.cerrarFlujo();
  }

  /** Activa/desactiva la restricción: sin restricción (null) ↔ un set (vacío al activarla). */
  activarRestriccion(activar: boolean): void {
    this.transicionesEdit.set(activar ? new Set<number>() : null);
  }

  toggleTransicion(columnaId: number, marcado: boolean): void {
    this.transicionesEdit.update((set) => {
      const nuevo = new Set(set ?? []);
      if (marcado) {
        nuevo.add(columnaId);
      } else {
        nuevo.delete(columnaId);
      }
      return nuevo;
    });
  }

  guardarFlujo(): void {
    const columna = this.columnaFlujoEnEdicion();
    if (!columna) return;

    const set = this.transicionesEdit();
    const transicionesPermitidasJson = set === null ? null : JSON.stringify(Array.from(set));
    this.data.modificacion<TableroColumna>('TableroColumna', { ...columna, transicionesPermitidasJson }).subscribe({
      next: () => {
        this.toast.exito('Flujo de columna guardado.');
        this.cerrarFlujo();
        this.cargar();
      },
    });
  }

  // ---------------- "🔀 Diagrama de flujo" (cajas arrastrables + flechas, estilo Jira) ----------------

  /** Tamaño fijo de cada caja del diagrama, usado tanto para dibujarlas como para calcular
   *  dónde una flecha debe "salir"/"entrar" en el borde del rectángulo (ver puntoEnBorde). */
  protected readonly ANCHO_CAJA = 168;
  protected readonly ALTO_CAJA = 56;

  protected readonly posiciones = signal<Map<number, PosicionDiagrama>>(new Map());
  protected readonly modoAgregarTransicion = signal(false);
  protected readonly origenTransicion = signal<TableroColumna | null>(null);
  private arrastre: { columnaId: number; offsetX: number; offsetY: number } | null = null;

  /** Tamaño mínimo del lienzo — generoso a propósito (la página ahora usa ancho completo,
   *  ver RUTAS_ANCHO_COMPLETO en shell.component.ts) para que el área de trabajo se sienta
   *  amplia desde el principio y no solo del tamaño justo de las cajas actuales. */
  protected readonly anchoLienzo = computed(() => {
    let max = 1400;
    for (const pos of this.posiciones().values()) max = Math.max(max, pos.x + this.ANCHO_CAJA + 80);
    return max;
  });

  protected readonly altoLienzo = computed(() => {
    let max = 640;
    for (const pos of this.posiciones().values()) max = Math.max(max, pos.y + this.ALTO_CAJA + 80);
    return max;
  });

  /** Una línea con flecha por cada transición permitida (columnas SIN restricción configurada
   *  no dibujan flechas — mostrarlas todas contra todas ensuciaría el diagrama; se marcan con
   *  el candado 🔓 en su caja en su lugar). */
  protected readonly lineasTransicion = computed(() => {
    const columnas = this.columnasTablero();
    const posiciones = this.posiciones();
    const lineas: { origenId: number; destinoId: number; path: string }[] = [];
    for (const columna of columnas) {
      const permitidas = parsearTransicionesPermitidas(columna.transicionesPermitidasJson);
      if (permitidas === null) continue;
      const origenPos = posiciones.get(columna.id);
      if (!origenPos) continue;
      for (const destinoId of permitidas) {
        const destino = columnas.find((c) => Number(c.id) === Number(destinoId));
        const destinoPos = destino ? posiciones.get(destino.id) : undefined;
        if (!destino || !destinoPos) continue;
        lineas.push({ origenId: columna.id, destinoId: destino.id, path: this.calcularPath(origenPos, destinoPos) });
      }
    }
    return lineas;
  });

  /** Recalcula el mapa de posiciones: usa la guardada (posicionDiagramaJson) cuando existe, o
   *  si no, una cuadrícula automática de 4 columnas — se llama cada vez que cargar() trae
   *  columnas nuevas, para que una columna recién creada aparezca en un lugar razonable. */
  private sincronizarPosiciones(): void {
    const mapa = new Map<number, PosicionDiagrama>();
    this.columnasTablero().forEach((columna, indice) => {
      const guardada = parsearPosicionDiagrama(columna.posicionDiagramaJson);
      const fila = Math.floor(indice / 5);
      const col = indice % 5;
      mapa.set(columna.id, guardada ?? { x: 50 + col * (this.ANCHO_CAJA + 90), y: 50 + fila * (this.ALTO_CAJA + 110) });
    });
    this.posiciones.set(mapa);
  }

  posicionDe(columnaId: number): PosicionDiagrama {
    return this.posiciones().get(columnaId) ?? { x: 0, y: 0 };
  }

  esRestringida(columna: TableroColumna): boolean {
    return parsearTransicionesPermitidas(columna.transicionesPermitidasJson) !== null;
  }

  /** Color de fondo de la caja en el diagrama de flujo — antes todas usaban
   *  el mismo var(--accent) y no se distinguía una de otra; ahora cada
   *  estado tiene un color determinístico por su nombre (hash simple, mismo
   *  criterio ya usado para los avatares del Kanban — ver colorAvatar() en
   *  avatar.util.ts), así que "Desarrollo" siempre se ve del mismo color,
   *  distinto al de "Pruebas", sin guardar nada nuevo en la base. */
  colorCaja(columna: TableroColumna): string {
    return colorAvatar(columna.nombre);
  }

  toggleModoTransicion(): void {
    this.modoAgregarTransicion.update((v) => !v);
    this.origenTransicion.set(null);
  }

  /** Clic en una caja: fuera del modo "+ Agregar transición" no hace nada (arrastrar ya se
   *  maneja en onCajaMouseDown/onDiagramaMouseMove). Dentro del modo, el primer clic marca el
   *  origen y el segundo (en otra caja) crea la transición; clic de nuevo en la misma cancela. */
  onCajaClick(columna: TableroColumna): void {
    if (!this.modoAgregarTransicion()) return;
    const origen = this.origenTransicion();
    if (!origen) {
      this.origenTransicion.set(columna);
      return;
    }
    if (Number(origen.id) === Number(columna.id)) {
      this.origenTransicion.set(null);
      return;
    }
    this.agregarTransicion(origen, columna);
    this.origenTransicion.set(null);
  }

  onCajaMouseDown(evento: MouseEvent, columna: TableroColumna): void {
    if (this.modoAgregarTransicion()) return;
    evento.preventDefault();
    const pos = this.posicionDe(columna.id);
    this.arrastre = { columnaId: columna.id, offsetX: evento.clientX - pos.x, offsetY: evento.clientY - pos.y };
  }

  onDiagramaMouseMove(evento: MouseEvent): void {
    if (!this.arrastre) return;
    const { columnaId, offsetX, offsetY } = this.arrastre;
    const x = Math.max(0, evento.clientX - offsetX);
    const y = Math.max(0, evento.clientY - offsetY);
    this.posiciones.update((mapa) => {
      const nuevo = new Map(mapa);
      nuevo.set(columnaId, { x, y });
      return nuevo;
    });
  }

  /** Al soltar, persiste la posición final — mientras se arrastra solo se actualiza el signal
   *  en memoria (onDiagramaMouseMove) para que se sienta fluido sin pegarle a la BD en cada pixel. */
  onDiagramaMouseUp(): void {
    if (!this.arrastre) return;
    const columnaId = this.arrastre.columnaId;
    this.arrastre = null;
    const columna = this.columnasTablero().find((c) => c.id === columnaId);
    const posicion = this.posiciones().get(columnaId);
    if (!columna || !posicion) return;
    const posicionDiagramaJson = JSON.stringify(posicion);
    this.data.modificacion<TableroColumna>('TableroColumna', { ...columna, posicionDiagramaJson }).subscribe({
      error: () => this.toast.error('No se pudo guardar la posición de la columna.'),
    });
  }

  /** El candado 🔓/🔒 de la caja: activa/desactiva la restricción de flujo directo desde el
   *  diagrama (mismo dato que el checklist "🔀 Flujo" — al activarla empieza sin transiciones
   *  permitidas, igual que activarRestriccion() en ese modal). */
  toggleRestriccionDiagrama(columna: TableroColumna): void {
    const restringidaActual = this.esRestringida(columna);
    const transicionesPermitidasJson = restringidaActual ? null : JSON.stringify([]);
    this.data.modificacion<TableroColumna>('TableroColumna', { ...columna, transicionesPermitidasJson }).subscribe({
      next: () => {
        this.toast.exito(
          restringidaActual
            ? `"${columna.nombre}" ya se puede mover a cualquier columna.`
            : `"${columna.nombre}" restringida — dibuja flechas para permitir transiciones.`,
        );
        this.cargar();
      },
      error: () => this.toast.error('No se pudo actualizar la restricción.'),
    });
  }

  private agregarTransicion(origen: TableroColumna, destino: TableroColumna): void {
    const actuales = parsearTransicionesPermitidas(origen.transicionesPermitidasJson);
    if (actuales === null) {
      this.toast.advertencia(
        `"${origen.nombre}" no tiene restricciones — ya se puede mover a "${destino.nombre}". Actívale el candado 🔒 primero si quieres limitarla.`,
      );
      return;
    }
    if (actuales.includes(Number(destino.id))) return;
    const transicionesPermitidasJson = JSON.stringify([...actuales, Number(destino.id)]);
    this.data.modificacion<TableroColumna>('TableroColumna', { ...origen, transicionesPermitidasJson }).subscribe({
      next: () => {
        this.toast.exito(`Transición agregada: ${origen.nombre} → ${destino.nombre}.`);
        this.cargar();
      },
      error: () => this.toast.error('No se pudo agregar la transición.'),
    });
  }

  /** Clic en una flecha del diagrama para eliminarla. */
  quitarTransicion(origenId: number, destinoId: number): void {
    const origen = this.columnasTablero().find((c) => Number(c.id) === Number(origenId));
    if (!origen) return;
    const actuales = parsearTransicionesPermitidas(origen.transicionesPermitidasJson) ?? [];
    const transicionesPermitidasJson = JSON.stringify(actuales.filter((id) => Number(id) !== Number(destinoId)));
    this.data.modificacion<TableroColumna>('TableroColumna', { ...origen, transicionesPermitidasJson }).subscribe({
      next: () => {
        this.toast.info('Transición eliminada.');
        this.cargar();
      },
      error: () => this.toast.error('No se pudo eliminar la transición.'),
    });
  }

  private calcularPath(origen: PosicionDiagrama, destino: PosicionDiagrama): string {
    const cx1 = origen.x + this.ANCHO_CAJA / 2;
    const cy1 = origen.y + this.ALTO_CAJA / 2;
    const cx2 = destino.x + this.ANCHO_CAJA / 2;
    const cy2 = destino.y + this.ALTO_CAJA / 2;
    const p1 = this.puntoEnBorde(cx1, cy1, cx2, cy2);
    const p2 = this.puntoEnBorde(cx2, cy2, cx1, cy1);
    return `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;
  }

  /** Punto donde la línea entre (cx,cy) y (haciaX,haciaY) sale del rectángulo de la caja
   *  centrado en (cx,cy) — así la flecha nace y termina en el borde de la caja, no en su centro. */
  private puntoEnBorde(cx: number, cy: number, haciaX: number, haciaY: number): PosicionDiagrama {
    const dx = haciaX - cx;
    const dy = haciaY - cy;
    if (dx === 0 && dy === 0) return { x: cx, y: cy };
    const hw = this.ANCHO_CAJA / 2;
    const hh = this.ALTO_CAJA / 2;
    const escalaX = dx !== 0 ? hw / Math.abs(dx) : Infinity;
    const escalaY = dy !== 0 ? hh / Math.abs(dy) : Infinity;
    const escala = Math.min(escalaX, escalaY);
    return { x: cx + dx * escala, y: cy + dy * escala };
  }
}
