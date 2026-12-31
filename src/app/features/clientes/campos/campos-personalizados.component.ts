import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ToastService } from '../../../shared/services/toast.service';
import { ClientesApiService } from '../servicios/clientes-api.service';
import { mensajeErrorClientes } from '../servicios/clientes-errores';
import { contextoClientes } from '../servicios/clientes-sesion';
import { CampoValorComponent } from './campo-valor.component';
import {
  AlcanceCampo,
  CAMBIOS_TIPO_SEGUROS,
  CampoPersonalizado,
  ETIQUETAS_TIPO_CAMPO,
  LIMITES_CAMPOS,
  OpcionCampo,
  TIPOS_CAMPO,
  TipoCampo,
  ValorCampo,
} from '../modelos/clientes.models';

type Borrador = Omit<CampoPersonalizado, 'id'> & { id: number | null };

const VACIO: Borrador = {
  id: null,
  clave: '',
  nombre: '',
  descripcion: null,
  ayuda: null,
  tipo: 'texto',
  alcance: 'cliente',
  obligatorio: false,
  orden: 0,
  valor_predeterminado: null,
  visible_ficha: true,
  visible_grid: false,
  filtrable: false,
  opciones: [],
  activo: true,
};

/**
 * Mandato 91.4 (Bloque H) — Administrador de campos personalizados (D-08,
 * D-09, D-10, D-22). Lista acotada (≤ 50 activos por empresa, la consulta
 * es directa, sin búsqueda manual porque el catálogo es pequeño y de
 * configuración). Reglas que el SERVIDOR hace cumplir y aquí solo se
 * anticipan: clave inmutable, sin cambios destructivos de tipo, opciones
 * usadas no se eliminan (solo se desactivan), límites 50/5/5/100,
 * obligatoriedad no retroactiva. Los campos inactivos conservan sus valores.
 */
@Component({
  selector: 'app-campos-personalizados',
  standalone: true,
  imports: [FormsModule, ConfirmDialogComponent, CampoValorComponent],
  templateUrl: './campos-personalizados.component.html',
  styleUrl: '../clientes-comun.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CamposPersonalizadosComponent implements OnInit, OnDestroy {
  private readonly api = inject(ClientesApiService);
  private readonly toast = inject(ToastService);
  protected readonly ctx = contextoClientes();
  protected readonly tipos = TIPOS_CAMPO;
  protected readonly etiquetasTipo = ETIQUETAS_TIPO_CAMPO;
  protected readonly limites = LIMITES_CAMPOS;

  protected readonly campos = signal<CampoPersonalizado[]>([]);
  protected readonly cargando = signal(false);
  protected readonly mostrarInactivos = signal(false);
  protected readonly borrador = signal<Borrador | null>(null);
  private original: CampoPersonalizado | null = null;
  protected readonly guardando = signal(false);
  protected readonly porCambiarEstado = signal<CampoPersonalizado | null>(null);
  protected readonly avisoCierre = signal(false);
  private copiaInicial = '';

  protected readonly activos = computed(() => this.campos().filter((c) => c.activo));
  protected readonly enGrid = computed(() => this.activos().filter((c) => c.visible_grid).length);
  protected readonly filtrables = computed(() => this.activos().filter((c) => c.filtrable).length);
  protected readonly visibles = computed(() => (this.mostrarInactivos() ? this.campos() : this.activos()));

  /** Tipos a los que se puede cambiar: todos si es nuevo; si ya existe, el
   *  mismo o un cambio seguro (el servidor rechaza el resto si hay valores). */
  protected readonly tiposPermitidos = computed<TipoCampo[]>(() => {
    if (!this.original) return [...TIPOS_CAMPO];
    const actual = this.original.tipo;
    return [actual, ...CAMBIOS_TIPO_SEGUROS.filter(([de]) => de === actual).map(([, a]) => a)];
  });

  async ngOnInit(): Promise<void> {
    document.documentElement.setAttribute('data-wide', 'grid');
    await this.cargar();
  }

  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
  }

  /** Siempre trae activos e inactivos (≤ 250): "Mostrar inactivos" solo filtra en pantalla. */
  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      this.campos.set(await this.api.listarCampos(true));
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.cargando.set(false);
    }
  }

  protected nuevo(): void {
    if (this.activos().length >= LIMITES_CAMPOS.activos) {
      this.toast.advertencia(`Ya tienes ${LIMITES_CAMPOS.activos} campos activos: desactiva uno para crear otro.`);
      return;
    }
    this.original = null;
    this.abrir({ ...structuredClone(VACIO), orden: (this.campos().at(-1)?.orden ?? 0) + 1 });
  }

  protected editar(c: CampoPersonalizado): void {
    this.original = c;
    this.abrir(structuredClone(c));
  }

  private abrir(b: Borrador): void {
    this.borrador.set(b);
    this.copiaInicial = JSON.stringify(b);
  }

  protected cancelar(): void {
    if (JSON.stringify(this.borrador()) === this.copiaInicial) this.borrador.set(null);
    else this.avisoCierre.set(true);
  }

  protected cambiar<K extends keyof Borrador>(campo: K, valor: Borrador[K]): void {
    const b = this.borrador();
    if (!b) return;
    const n = { ...b, [campo]: valor };
    if (campo === 'tipo') {
      if (!['lista', 'lista_multiple'].includes(valor as string)) n.opciones = [];
      n.valor_predeterminado = null;
    }
    this.borrador.set(n);
  }

  /** Clave sugerida a partir del nombre (solo en altas). */
  protected sugerirClave(nombre: string): void {
    const b = this.borrador();
    if (!b || b.id || b.clave) return;
    const clave = nombre
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .replace(/^[^a-z]+/, '')
      .slice(0, 40);
    this.cambiar('clave', clave);
  }

  protected claveValida(clave: string): boolean {
    return /^[a-z][a-z0-9_]{1,39}$/.test(clave);
  }

  // ── Opciones (selección única / múltiple) ─────────────────────────────

  protected agregarOpcion(): void {
    const b = this.borrador();
    if (!b || b.opciones.length >= LIMITES_CAMPOS.opciones) return;
    this.cambiar('opciones', [...b.opciones, { valor: '', etiqueta: '', activo: true }]);
  }

  protected opcionExistente(o: OpcionCampo): boolean {
    return !!this.original?.opciones.some((x) => x.valor === o.valor);
  }

  protected cambiarOpcion(i: number, campo: keyof OpcionCampo, valor: string | boolean): void {
    const b = this.borrador();
    if (!b) return;
    const ops = b.opciones.map((o, j) => (j === i ? { ...o, [campo]: valor } : o));
    this.cambiar('opciones', ops);
  }

  /** Solo se pueden quitar opciones NUEVAS (no guardadas); las existentes se desactivan. */
  protected quitarOpcion(i: number): void {
    const b = this.borrador();
    if (!b) return;
    this.cambiar('opciones', b.opciones.filter((_, j) => j !== i));
  }

  protected cambiarPredeterminado(valor: ValorCampo): void {
    this.cambiar('valor_predeterminado', valor);
  }

  protected async guardar(): Promise<void> {
    const b = this.borrador();
    if (!b || this.guardando()) return;
    if (!b.nombre.trim() || !this.claveValida(b.clave)) {
      this.toast.advertencia('Revisa el nombre y la clave (minúsculas, números y guion bajo; inicia con letra).');
      return;
    }
    const otrosGrid = this.activos().filter((c) => c.visible_grid && c.id !== b.id).length;
    const otrosFiltro = this.activos().filter((c) => c.filtrable && c.id !== b.id).length;
    if (b.activo && b.visible_grid && otrosGrid >= LIMITES_CAMPOS.grid) {
      this.toast.advertencia(`Máximo ${LIMITES_CAMPOS.grid} campos visibles en el grid.`);
      return;
    }
    if (b.activo && b.filtrable && otrosFiltro >= LIMITES_CAMPOS.filtros) {
      this.toast.advertencia(`Máximo ${LIMITES_CAMPOS.filtros} campos filtrables.`);
      return;
    }
    this.guardando.set(true);
    try {
      await this.api.guardarCampo({
        ...(b.id ? { id: b.id } : { clave: b.clave }),
        nombre: b.nombre.trim(),
        descripcion: b.descripcion?.trim() || null,
        ayuda: b.ayuda?.trim() || null,
        tipo: b.tipo,
        alcance: b.alcance as AlcanceCampo,
        obligatorio: b.obligatorio,
        orden: Number(b.orden) || 0,
        valor_predeterminado: b.valor_predeterminado === '' ? null : b.valor_predeterminado,
        visible_ficha: b.visible_ficha,
        visible_grid: b.visible_grid,
        filtrable: b.filtrable,
        opciones: b.opciones.map((o) => ({ valor: o.valor.trim(), etiqueta: o.etiqueta.trim(), activo: o.activo !== false })),
        activo: b.activo,
      });
      this.toast.exito(b.id ? 'Campo actualizado.' : 'Campo creado.');
      this.borrador.set(null);
      await this.cargar();
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected async cambiarEstado(): Promise<void> {
    const c = this.porCambiarEstado();
    this.porCambiarEstado.set(null);
    if (!c) return;
    try {
      await this.api.guardarCampo({ id: c.id, activo: !c.activo });
      this.toast.exito(c.activo ? 'Campo desactivado: sus valores se conservan.' : 'Campo reactivado.');
      await this.cargar();
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    }
  }

  protected resumenOpciones(c: CampoPersonalizado): string {
    if (!c.opciones.length) return '—';
    const activas = c.opciones.filter((o) => o.activo !== false).length;
    return `${activas} activa(s) de ${c.opciones.length}`;
  }
}
