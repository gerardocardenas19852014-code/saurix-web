import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, HostListener, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { SupabaseService } from '../../../core/services/supabase.service';
import { buscarProductosTextoServidor } from '../productos/productos-busqueda-servidor';
import { DataClientService, FILTRO_BUSQUEDA } from '../../../core/services/data-client.service';
import { PreferenciasGridService } from '../../../shared/services/preferencias-grid.service';
import { ToastService } from '../../../shared/services/toast.service';
import { ControlConsulta, huellaConsulta } from '../../../shared/utils/control-consulta';
import { Producto } from '../productos/producto.model';
import { formatMoneda } from '../productos/producto.util';
import { CategoriaProducto } from '../categorias-producto/categoria-producto.model';
import { TipoListaPrecio } from '../tipos-lista-precio/tipo-lista-precio.model';
import { PrecioLista } from './precio-lista.model';

/** Una fila de la tabla: un Producto activo, con su precio base (de
 *  referencia, no editable aquí) y el precio que tiene en ESTA lista
 *  concreta (editable) — `precioListaId` es null cuando el producto
 *  todavía no tiene un registro de PrecioLista para esta lista (usa el
 *  precio base tal cual). `precioOriginalTexto` guarda el valor con el
 *  que se cargó la fila, para poder detectar cambios sin guardar. */
interface FilaPrecioLista {
  productoId: number;
  codigo: string;
  nombre: string;
  categoriaNombre: string;
  precioBase: number;
  precioListaId: number | null;
  precioTexto: string;
  precioOriginalTexto: string;
}

type ColumnaOrdenPrecio = 'nombre' | 'codigo' | 'precioUnitario';

/**
 * Detalle de una lista de precios (precio especial por producto).
 *
 * Mandato 90.5 (Bloque D, prioridad crítica) — SAURIX-CAT-001 v1.1:
 * - Antes: al entrar se descargaban TODOS los productos, TODAS las
 *   categorías y TODOS los precios de la lista, y se filtraba en memoria
 *   en cada tecla.
 * - Ahora: grid vacío hasta "Buscar"/Enter; búsqueda por código y nombre
 *   + categoría en el servidor (filtros en edición vs aplicados); página,
 *   orden (nombre/código/precio base) y conteo reales en el servidor; los
 *   precios de la lista se piden SOLO para los productos de la página
 *   visible (1 consulta IN por página, nunca una por producto).
 * - Los cambios sin guardar se conservan al cambiar de página o de
 *   búsqueda (borrador por producto) y "Guardar cambios" guarda todos.
 * - Reglas intactas: vacío = vuelve al precio base (se elimina el
 *   PrecioLista); un número válido crea/actualiza el PrecioLista; la
 *   unicidad (lista, producto) la garantiza el índice único de la tabla.
 *   (El modelo no tiene vigencias, prioridades ni descuentos por lista:
 *   no hay nada de eso que conservar o cambiar.)
 */
@Component({
  selector: 'app-lista-precio-detalle',
  standalone: true,
  imports: [],
  templateUrl: './lista-precio-detalle.component.html',
  styleUrl: './lista-precio-detalle.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ListaPrecioDetalleComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly data = inject(DataClientService);
  private readonly sb = inject(SupabaseService).cliente;
  private readonly location = inject(Location);
  protected readonly toast = inject(ToastService);
  protected readonly preferenciasGrid = inject(PreferenciasGridService);
  protected readonly formatMoneda = formatMoneda;

  private tipoListaPrecioId!: number;
  protected readonly tipoListaPrecio = signal<TipoListaPrecio | null>(null);
  protected readonly categorias = signal<CategoriaProducto[]>([]);

  protected readonly filas = signal<FilaPrecioLista[]>([]);
  protected readonly totalFiltrado = signal(0);
  protected readonly paginaActual = signal(1);
  protected readonly cargando = signal(false);
  protected readonly haBuscado = signal(false);
  protected readonly guardando = signal(false);
  protected readonly progresoGuardado = signal('');
  protected readonly columnaOrden = signal<ColumnaOrdenPrecio>('nombre');
  protected readonly direccionOrden = signal<'asc' | 'desc'>('asc');

  /** Filtros EN EDICIÓN. */
  protected readonly busquedaEnEdicion = signal('');
  protected readonly categoriaEnEdicion = signal(0);
  /** Filtros APLICADOS. */
  private aplicados = { texto: '', categoriaId: 0 };

  /** Borradores por producto (sobreviven a cambios de página/búsqueda). */
  private readonly borradores = signal<Map<number, FilaPrecioLista>>(new Map());
  protected readonly filasModificadas = computed(() => [...this.borradores().values()].filter((f) => this.estaModificada(f)));

  private readonly control = new ControlConsulta();

  protected readonly totalPaginas = computed(() =>
    Math.max(1, Math.ceil(this.totalFiltrado() / Math.max(1, this.preferenciasGrid.tamanoPagina()))),
  );

  protected estaModificada(fila: FilaPrecioLista): boolean {
    return fila.precioTexto.trim() !== fila.precioOriginalTexto;
  }

  ngOnDestroy(): void {
    this.control.invalidar();
    document.documentElement.removeAttribute('data-wide');
  }

  ngOnInit(): void {
    document.documentElement.setAttribute('data-wide', 'grid');
    this.tipoListaPrecioId = Number(this.route.snapshot.paramMap.get('id'));
    this.data.getById<TipoListaPrecio>('TipoListaPrecio', this.tipoListaPrecioId).subscribe((t) => this.tipoListaPrecio.set(t));
    // Catálogo chico y acotado (alimenta el filtro y el nombre de categoría).
    this.data.list<CategoriaProducto>('CategoriaProducto').subscribe({
      next: (c) => this.categorias.set(c.filter((x) => x.activo !== false).sort((a, b) => a.nombre.localeCompare(b.nombre))),
      error: () => undefined,
    });
    // Sin consulta de productos ni precios al entrar.
  }

  volver(): void {
    this.location.back();
  }

  protected buscar(): void {
    this.haBuscado.set(true);
    this.aplicados = { texto: this.busquedaEnEdicion().trim(), categoriaId: this.categoriaEnEdicion() };
    this.paginaActual.set(1);
    this.cargar();
  }

  protected limpiarFiltros(): void {
    this.busquedaEnEdicion.set('');
    this.categoriaEnEdicion.set(0);
  }

  protected irAPagina(pagina: number): void {
    if (pagina < 1 || pagina > this.totalPaginas() || this.cargando()) return;
    this.paginaActual.set(pagina);
    this.cargar();
  }

  protected ordenarPor(columna: ColumnaOrdenPrecio): void {
    if (this.columnaOrden() === columna) {
      this.direccionOrden.update((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      this.columnaOrden.set(columna);
      this.direccionOrden.set('asc');
    }
    this.paginaActual.set(1);
    this.cargar();
  }

  protected indicadorOrden(columna: ColumnaOrdenPrecio): string {
    if (this.columnaOrden() !== columna) return '↕';
    return this.direccionOrden() === 'asc' ? '↑' : '↓';
  }

  private nombreCategoria(id: number): string {
    return this.categorias().find((c) => c.id === id)?.nombre ?? '—';
  }

  cargar(forzar = false): void {
    const tamanio = Math.max(1, this.preferenciasGrid.tamanoPagina());
    const desde = (this.paginaActual() - 1) * tamanio;
    const filtro: Record<string, unknown> = { activo: true };
    if (this.aplicados.texto) {
      filtro[FILTRO_BUSQUEDA] = { columnas: ['nombre', 'codigo'], texto: this.aplicados.texto };
    }
    if (this.aplicados.categoriaId) filtro['categoriaProductoId'] = this.aplicados.categoriaId;
    const orden = { columna: this.columnaOrden(), direccion: this.direccionOrden() };
    const n = this.control.iniciar(huellaConsulta(filtro, desde, tamanio, orden), forzar);
    if (n === null) return;
    this.cargando.set(true);

    (async () => {
      // Mandato 90.6: con FUNCIONES_SERVIDOR.productosBuscar la búsqueda usa
      // índices bajo RLS (fn_productos_buscar_texto); mismos filtros y orden.
      const { filas: productos, total } = FUNCIONES_SERVIDOR.productosBuscar
        ? await buscarProductosTextoServidor(this.sb, {
            texto: this.aplicados.texto,
            categoriaId: this.aplicados.categoriaId ? Number(this.aplicados.categoriaId) : null,
            orden: orden.columna,
            direccion: orden.direccion,
            desde,
            cantidad: tamanio,
          })
        : await firstValueFrom(
            this.data.listarPagina<Producto>('Producto', filtro, desde, tamanio, orden, {
              columnas: ['id', 'codigo', 'nombre', 'categoriaProductoId', 'precioUnitario'],
            }),
          );
      const ids = productos.map((p) => p.id);
      const precios = ids.length
        ? (
            await firstValueFrom(
              this.data.listarPagina<PrecioLista>('PrecioLista', { tipoListaPrecioId: this.tipoListaPrecioId, productoId: ids }, 0, ids.length, undefined, {
                columnas: ['id', 'productoId', 'precio'],
                conteo: 'ninguno',
              }),
            )
          ).filas
        : [];
      return { productos, total, precios };
    })()
      .then(({ productos, total, precios }) => {
        if (!this.control.vigente(n)) return;
        const porProducto = new Map(precios.map((p) => [p.productoId, p]));
        const borradores = this.borradores();
        this.filas.set(
          productos.map((p) => {
            const borrador = borradores.get(p.id);
            if (borrador) return borrador;
            const existente = porProducto.get(p.id) ?? null;
            const texto = existente ? String(existente.precio) : '';
            return {
              productoId: p.id,
              codigo: p.codigo ?? '',
              nombre: p.nombre,
              categoriaNombre: this.nombreCategoria(p.categoriaProductoId),
              precioBase: p.precioUnitario,
              precioListaId: existente?.id ?? null,
              precioTexto: texto,
              precioOriginalTexto: texto,
            };
          }),
        );
        this.totalFiltrado.set(total);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!this.control.vigente(n)) return;
        this.control.terminar(n);
        this.cargando.set(false);
      });
  }

  cambiarPrecio(productoId: number, texto: string): void {
    const fila = this.filas().find((f) => f.productoId === productoId);
    if (!fila) return;
    const nueva = { ...fila, precioTexto: texto };
    this.filas.update((filas) => filas.map((f) => (f.productoId === productoId ? nueva : f)));
    this.borradores.update((m) => {
      const copia = new Map(m);
      if (this.estaModificada(nueva)) copia.set(productoId, nueva);
      else copia.delete(productoId);
      return copia;
    });
  }

  descartarCambios(): void {
    this.borradores.set(new Map());
    this.filas.update((filas) => filas.map((f) => ({ ...f, precioTexto: f.precioOriginalTexto })));
  }

  /** Guarda en bloque solo los productos con cambios (de cualquier página):
   *  vacío borra el precio especial (vuelve al precio base); un número
   *  válido crea o actualiza su PrecioLista. Una petición por producto
   *  MODIFICADO (no por producto del catálogo), en serie para mostrar
   *  progreso. */
  async guardarCambios(): Promise<void> {
    if (this.guardando()) return;
    const modificadas = this.filasModificadas();
    if (modificadas.length === 0) return;

    this.guardando.set(true);
    let guardadas = 0;
    try {
      for (let i = 0; i < modificadas.length; i++) {
        const fila = modificadas[i];
        this.progresoGuardado.set(`Guardando ${i + 1}/${modificadas.length}: ${fila.nombre}…`);
        const texto = fila.precioTexto.trim();
        if (texto === '') {
          if (fila.precioListaId !== null) {
            await firstValueFrom(this.data.baja('PrecioLista', fila.precioListaId));
          }
        } else {
          const precio = Number(texto);
          if (Number.isNaN(precio) || precio < 0) continue; // el input ya valida
          if (fila.precioListaId !== null) {
            await firstValueFrom(
              this.data.modificacion<PrecioLista>('PrecioLista', {
                id: fila.precioListaId,
                tipoListaPrecioId: this.tipoListaPrecioId,
                productoId: fila.productoId,
                precio,
              }),
            );
          } else {
            await firstValueFrom(
              this.data.alta<PrecioLista>('PrecioLista', { tipoListaPrecioId: this.tipoListaPrecioId, productoId: fila.productoId, precio }),
            );
          }
        }
        guardadas++;
        this.borradores.update((m) => {
          const copia = new Map(m);
          copia.delete(fila.productoId);
          return copia;
        });
      }
      this.toast.exito(`${guardadas} precio${guardadas === 1 ? '' : 's'} guardado${guardadas === 1 ? '' : 's'}.`);
    } catch {
      // DataClientService ya mostró el error; los no guardados siguen como borrador.
    } finally {
      this.guardando.set(false);
      this.progresoGuardado.set('');
      if (this.haBuscado()) this.cargar(true);
    }
  }

  /** Alt+B = Buscar, Alt+L = Limpiar filtros. */
  @HostListener('keydown', ['$event'])
  protected onAtajoTeclado(evento: KeyboardEvent): void {
    if (!evento.altKey || evento.ctrlKey || evento.metaKey) return;
    const tecla = evento.key.toLowerCase();
    if (tecla === 'b') {
      evento.preventDefault();
      this.buscar();
    } else if (tecla === 'l') {
      evento.preventDefault();
      this.limpiarFiltros();
    }
  }
}
