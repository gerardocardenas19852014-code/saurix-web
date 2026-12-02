import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService } from '../../../core/services/auth.service';
import { DataClientService, FiltroRango } from '../../../core/services/data-client.service';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ToastService } from '../../../shared/services/toast.service';
import { CategoriaPresupuesto } from '../categoria-presupuesto/categoria-presupuesto.model';
import { MovimientoPresupuesto } from '../movimientos/movimiento.model';
import { fechaLocalDeTexto, formatMoneda, nivelUso, opcionesCategoriasBuscable, textoFechaDeLocal } from '../shared/wallet.util';
import { LimitePresupuesto } from './limite.model';
import { SelectBuscableComponent } from '../../../shared/components/select-buscable/select-buscable.component';

/** Límites de gasto mensual: por categoría, o general (todas) si categoriaPresupuestoId es NULL. */
@Component({
  selector: 'app-limites',
  standalone: true,
  imports: [ReactiveFormsModule, ConfirmDialogComponent, DecimalPipe, SelectBuscableComponent],
  templateUrl: './limites.component.html',
  styleUrl: './limites.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LimitesComponent implements OnInit, OnDestroy {
  private readonly data = inject(DataClientService);
  protected readonly toast = inject(ToastService);
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);

  protected readonly formatMoneda = formatMoneda;

  protected readonly limites = signal<LimitePresupuesto[]>([]);
  protected readonly categorias = signal<CategoriaPresupuesto[]>([]);
  protected readonly movimientos = signal<MovimientoPresupuesto[]>([]);

  /** Un límite de gasto solo tiene sentido contra categorías de Gasto (o sin Tipo definido — catálogo previo a este campo). */
  protected readonly categoriasGasto = computed(() => this.categorias().filter((c) => !c.tipo || c.tipo === 'Gasto'));

  /** categoriasGasto agrupada en raíz + hijas para el combo buscable del
   *  formulario (mismo agrupado ya usado en Movimientos/Fijos, para no
   *  listar padres e hijas todas iguales una tras otra ni repetir el padre
   *  como opción dentro de su propio grupo). */
  protected readonly opcionesCategoriaFormulario = computed(() => [
    { valor: 0, etiqueta: 'General (todas)' },
    ...opcionesCategoriasBuscable(this.categoriasGasto()),
  ]);
  protected readonly cargando = signal(false);
  protected readonly modalAbierto = signal(false);
  protected readonly enEdicion = signal<LimitePresupuesto | null>(null);
  protected readonly aEliminar = signal<LimitePresupuesto | null>(null);

  protected readonly form = this.fb.nonNullable.group({
    id: [0],
    categoriaPresupuestoId: [0],
    montoLimite: [0, [Validators.required, Validators.min(0.01)]],
  });

  private get usuarioActualId(): number {
    return this.auth.usuarioActual()?.id ?? 0;
  }

  ngOnInit(): void {
    // Tarjetas con barra de progreso apiladas — usa el ancho "wide" del
    // layout para aprovechar mejor el espacio (ver html[data-wide='grid']
    // en styles.scss, mismo patrón que Movimientos).
    document.documentElement.setAttribute('data-wide', 'grid');
    this.data.list<CategoriaPresupuesto>('CategoriaPresupuesto').subscribe((c) => this.categorias.set(c));
    // gastoDelMes() solo mira el MES EN CURSO (nunca un histórico ni un saldo
    // acumulado) — a diferencia de Dashboard/Reportes/Calendario (que sí
    // necesitan el saldo de cuenta desde su origen, por eso esos NO se
    // acotan aquí), MovimientoPresupuesto sí se puede pedir ya acotado a ese
    // rango en vez de traer el histórico completo de la empresa — mismo
    // riesgo de 504 Gateway Timeout que ya se corrigió en el dashboard de
    // ventas.
    const hoy = new Date();
    const ultimoDiaMes = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0).getDate();
    const rangoMesActual: FiltroRango = {
      gte: textoFechaDeLocal(hoy.getFullYear(), hoy.getMonth(), 1),
      lte: textoFechaDeLocal(hoy.getFullYear(), hoy.getMonth(), ultimoDiaMes),
    };
    this.data
      .listarColumnas<MovimientoPresupuesto>('MovimientoPresupuesto', { fecha: rangoMesActual }, ['id', 'fecha', 'tipo', 'cuentaPresupuestoId', 'categoriaPresupuestoId', 'monto', 'transferenciaId', 'origenRecurrenteId', 'proyectado', 'fechaCreacion'])
      .subscribe((m) => this.movimientos.set(m));
    this.cargar();
  }

  nombreCategoria(id: number | null): string {
    if (!id) return 'General (todas)';
    return this.categorias().find((c) => Number(c.id) === Number(id))?.nombre ?? '—';
  }

  /** categoriaId + los ids de sus subcategorías directas (2 niveles nada más,
   *  como en el resto de la app) — para que un límite puesto en la categoría
   *  padre también sume lo gastado en sus hijas, en vez de solo lo que se
   *  haya registrado directamente en la categoría padre misma. */
  private idsConSubcategorias(categoriaId: number): Set<number> {
    const ids = new Set<number>([Number(categoriaId)]);
    for (const c of this.categorias()) {
      if (Number(c.categoriaPresupuestoPadreId) === Number(categoriaId)) ids.add(Number(c.id));
    }
    return ids;
  }

  /** true si la categoría tiene subcategorías directas — para mostrar un
   *  indicador de que el gasto acumulado ya las incluye. */
  tieneSubcategorias(categoriaId: number | null): boolean {
    if (!categoriaId) return false;
    return this.categorias().some((c) => Number(c.categoriaPresupuestoPadreId) === Number(categoriaId));
  }

  /** Gasto acumulado en el mes en curso para una categoría (o el total, si id es null = límite general).
   *  Si la categoría tiene subcategorías, también suma lo gastado en ellas.
   *  Excluye movimientos proyectados a futuro (aún sin confirmar): no cuentan como gasto real todavía. */
  gastoDelMes(categoriaId: number | null): number {
    const hoy = new Date();
    const idsCategoria = categoriaId ? this.idsConSubcategorias(categoriaId) : null;
    return this.movimientos()
      .filter((m) => !m.proyectado)
      .filter((m) => m.tipo === 'Gasto' && !m.transferenciaId)
      .filter((m) => {
        const f = fechaLocalDeTexto(m.fecha);
        return f.getFullYear() === hoy.getFullYear() && f.getMonth() === hoy.getMonth();
      })
      .filter((m) => (idsCategoria ? idsCategoria.has(Number(m.categoriaPresupuestoId)) : true))
      .reduce((s, m) => s + m.monto, 0);
  }

  pctUsado(limite: LimitePresupuesto): number {
    if (limite.montoLimite <= 0) return 0;
    return Math.min((this.gastoDelMes(limite.categoriaPresupuestoId) / limite.montoLimite) * 100, 100);
  }

  pctUsadoReal(limite: LimitePresupuesto): number {
    if (limite.montoLimite <= 0) return 0;
    return (this.gastoDelMes(limite.categoriaPresupuestoId) / limite.montoLimite) * 100;
  }

  nivel(limite: LimitePresupuesto): 'ok' | 'warn' | 'over' {
    return nivelUso(this.pctUsadoReal(limite));
  }

  cargar(): void {
    this.cargando.set(true);
    this.data.list<LimitePresupuesto>('LimitePresupuesto').subscribe({
      next: (l) => {
        this.limites.set(l);
        this.cargando.set(false);
      },
      error: () => this.cargando.set(false),
    });
  }

  nuevo(): void {
    this.enEdicion.set(null);
    this.form.reset({ id: 0, categoriaPresupuestoId: 0, montoLimite: 0 });
    this.modalAbierto.set(true);
  }

  editar(item: LimitePresupuesto): void {
    this.enEdicion.set(item);
    this.form.reset({ id: item.id, categoriaPresupuestoId: item.categoriaPresupuestoId ? Number(item.categoriaPresupuestoId) : 0, montoLimite: item.montoLimite });
    this.modalAbierto.set(true);
  }

  guardar(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const valor = this.form.getRawValue();
    const categoriaId = valor.categoriaPresupuestoId ? Number(valor.categoriaPresupuestoId) : null;

    // Evita dos límites para la misma categoría (o dos límites "General") —
    // antes no había ninguna validación y se podían crear duplicados que
    // solo confundirían cuál es el que realmente aplica.
    const norm = (v: number | null | undefined) => (v ? Number(v) : null);
    const duplicado = this.limites().some(
      (l) => norm(l.categoriaPresupuestoId) === categoriaId && l.id !== this.enEdicion()?.id,
    );
    if (duplicado) {
      this.toast.advertencia(
        categoriaId
          ? `Ya existe un límite para "${this.nombreCategoria(categoriaId)}" — edítalo en vez de crear otro.`
          : 'Ya existe un límite general — edítalo en vez de crear otro.',
      );
      return;
    }

    const payload = {
      ...valor,
      categoriaPresupuestoId: categoriaId,
      creadoPorUsuarioId: this.usuarioActualId,
    };
    const esEdicion = this.enEdicion() !== null;
    const peticion = esEdicion
      ? this.data.modificacion<LimitePresupuesto>('LimitePresupuesto', payload)
      : this.data.alta<LimitePresupuesto>('LimitePresupuesto', payload);
    peticion.subscribe({
      next: () => {
        this.toast.exito(esEdicion ? 'Actualizado.' : 'Creado.');
        this.modalAbierto.set(false);
        this.cargar();
      },
    });
  }

  pedirEliminar(item: LimitePresupuesto): void {
    this.aEliminar.set(item);
  }

  confirmarEliminar(): void {
    const item = this.aEliminar();
    if (!item) return;
    this.data.baja('LimitePresupuesto', item.id).subscribe({
      next: () => {
        this.toast.exito('Eliminado.');
        this.aEliminar.set(null);
        this.cargar();
      },
    });
  }


  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
  }
}
