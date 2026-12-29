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
import { CategoriaProducto } from '../categorias-producto/categoria-producto.model';
import { Proveedor } from './proveedor.model';
import { ProductoProveedor } from './producto-proveedor.model';
import { PermisosGerencialesService } from '../../../core/services/permisos-gerenciales.service';

/** Una fila de la tabla: un Producto activo, con el precio de compra y
 *  tiempo de entrega que tiene para ESTE proveedor concreto (editables) —
 *  `productoProveedorId` es null cuando el producto todavía no tiene un
 *  registro de ProductoProveedor para este proveedor. `preferido` es el
 *  estado YA GUARDADO (no pasa por "Guardar cambios": ver marcarPreferido(),
 *  que escribe de inmediato porque además tiene que tocar otras filas).
 *  Mismo patrón exacto que FilaPrecioLista en lista-precio-detalle.component.ts. */
interface FilaProveedorProducto {
  productoId: number;
  codigo: string;
  nombre: string;
  categoriaNombre: string;
  productoProveedorId: number | null;
  precioCompraTexto: string;
  precioCompraOriginalTexto: string;
  tiempoEntregaTexto: string;
  tiempoEntregaOriginalTexto: string;
  preferido: boolean;
}

type ColumnaOrdenProveedorProducto = 'nombre' | 'codigo';

/**
 * Productos de un proveedor (precio de compra, tiempo de entrega,
 * preferido).
 *
 * Mandato 90.5 (Bloque E, prioridad crítica) — mismo patrón que el detalle
 * de lista de precios (Bloque D):
 * - Antes: al entrar se descargaban TODOS los productos, categorías y
 *   relaciones producto-proveedor del proveedor; búsqueda en memoria.
 * - Ahora: grid vacío hasta "Buscar"/Enter; búsqueda por código/nombre y
 *   categoría en el servidor (en edición vs aplicados); página, orden y
 *   conteo reales; ProductoProveedor SOLO de los productos visibles (1
 *   consulta IN por página).
 * - Los cambios sin guardar se conservan entre páginas/búsquedas.
 * - Duplicados: la unicidad (producto, proveedor) y "un solo preferido por
 *   producto" las garantizan los índices únicos de la tabla; marcar
 *   preferido sigue consultando solo las relaciones de ESE producto.
 * - Costos, códigos y relación con Compras: sin cambios.
 */
@Component({
  selector: 'app-proveedor-productos',
  standalone: true,
  imports: [],
  templateUrl: './proveedor-productos.component.html',
  styleUrl: './proveedor-productos.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProveedorProductosComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly permisos = inject(PermisosGerencialesService);
  /** 015 — sin permiso, los costos y lo que se calcula con ellos no se muestran (el servidor tampoco los entrega). */
  protected readonly veCostos = this.permisos.veCostos;
  private readonly data = inject(DataClientService);
  private readonly sb = inject(SupabaseService).cliente;
  private readonly location = inject(Location);
  protected readonly toast = inject(ToastService);
  protected readonly preferenciasGrid = inject(PreferenciasGridService);

  private proveedorId!: number;
  protected readonly proveedor = signal<Proveedor | null>(null);
  protected readonly categorias = signal<CategoriaProducto[]>([]);

  protected readonly filas = signal<FilaProveedorProducto[]>([]);
  protected readonly totalFiltrado = signal(0);
  protected readonly paginaActual = signal(1);
  protected readonly cargando = signal(false);
  protected readonly haBuscado = signal(false);
  protected readonly guardando = signal(false);
  protected readonly progresoGuardado = signal('');
  protected readonly columnaOrden = signal<ColumnaOrdenProveedorProducto>('nombre');
  protected readonly direccionOrden = signal<'asc' | 'desc'>('asc');

  /** Filtros EN EDICIÓN. */
  protected readonly busquedaEnEdicion = signal('');
  protected readonly categoriaEnEdicion = signal(0);
  /** Filtros APLICADOS. */
  private aplicados = { texto: '', categoriaId: 0 };

  /** Borradores por producto (sobreviven a cambios de página/búsqueda). */
  private readonly borradores = signal<Map<number, FilaProveedorProducto>>(new Map());
  protected readonly filasModificadas = computed(() => [...this.borradores().values()].filter((f) => this.estaModificada(f)));
  private readonly control = new ControlConsulta();

  protected readonly totalPaginas = computed(() =>
    Math.max(1, Math.ceil(this.totalFiltrado() / Math.max(1, this.preferenciasGrid.tamanoPagina()))),
  );

  protected estaModificada(fila: FilaProveedorProducto): boolean {
    return (
      fila.precioCompraTexto.trim() !== fila.precioCompraOriginalTexto ||
      fila.tiempoEntregaTexto.trim() !== fila.tiempoEntregaOriginalTexto
    );
  }

  // Pantalla a ancho completo (html[data-wide='grid'] en styles.scss) — mismo
  // criterio que Listas de precio: puede haber muchas filas, una por producto activo.
  ngOnDestroy(): void {
    this.control.invalidar();
    document.documentElement.removeAttribute('data-wide');
  }

  ngOnInit(): void {
    document.documentElement.setAttribute('data-wide', 'grid');
    this.proveedorId = Number(this.route.snapshot.paramMap.get('id'));
    this.data.getById<Proveedor>('Proveedor', this.proveedorId).subscribe((p) => this.proveedor.set(p));
    this.data.list<CategoriaProducto>('CategoriaProducto').subscribe({
      next: (c) => this.categorias.set(c.filter((x) => x.activo !== false).sort((a, b) => a.nombre.localeCompare(b.nombre))),
      error: () => undefined,
    });
    // Sin consulta de productos ni relaciones al entrar.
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

  protected ordenarPor(columna: ColumnaOrdenProveedorProducto): void {
    if (this.columnaOrden() === columna) this.direccionOrden.update((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      this.columnaOrden.set(columna);
      this.direccionOrden.set('asc');
    }
    this.paginaActual.set(1);
    this.cargar();
  }

  protected indicadorOrden(columna: ColumnaOrdenProveedorProducto): string {
    if (this.columnaOrden() !== columna) return '↕';
    return this.direccionOrden() === 'asc' ? '↑' : '↓';
  }

  private actualizarBorrador(fila: FilaProveedorProducto): void {
    this.borradores.update((m) => {
      const copia = new Map(m);
      if (this.estaModificada(fila)) copia.set(fila.productoId, fila);
      else copia.delete(fila.productoId);
      return copia;
    });
  }

  volver(): void {
    this.location.back();
  }

  cargar(forzar = false): void {
    const tamanio = Math.max(1, this.preferenciasGrid.tamanoPagina());
    const desde = (this.paginaActual() - 1) * tamanio;
    const filtro: Record<string, unknown> = { activo: true };
    if (this.aplicados.texto) filtro[FILTRO_BUSQUEDA] = { columnas: ['nombre', 'codigo'], texto: this.aplicados.texto };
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
              columnas: ['id', 'codigo', 'nombre', 'categoriaProductoId', 'proveedorId'],
            }),
          );
      const ids = productos.map((p) => p.id);
      const asignaciones = ids.length
        ? (
            await firstValueFrom(
              this.data.listarPagina<ProductoProveedor>('ProductoProveedor', { proveedorId: this.proveedorId, productoId: ids }, 0, ids.length, undefined, {
                columnas: ['id', 'productoId', 'proveedorId', 'precioCompra', 'tiempoEntregaDias', 'preferido'],
                conteo: 'ninguno',
              }),
            )
          ).filas
        : [];
      return { productos, total, asignaciones };
    })()
      .then(({ productos, total, asignaciones }) => {
        if (!this.control.vigente(n)) return;
        const nombreCategoria = (id: number) => this.categorias().find((c) => c.id === id)?.nombre ?? '—';
        const porProducto = new Map(asignaciones.map((a) => [a.productoId, a]));
        const borradores = this.borradores();
        this.filas.set(
          productos.map((p) => {
            const borrador = borradores.get(p.id);
            if (borrador) return borrador;
            const existente = porProducto.get(p.id) ?? null;
            // Si el producto todavía no tiene NINGÚN ProductoProveedor y este
            // es su proveedor "heredado" (Producto.proveedorId), se precarga
            // esa fila como preferida — mismo criterio de siempre.
            const esHeredado = !existente && p.proveedorId === this.proveedorId;
            const precioTexto = existente ? String(existente.precioCompra) : '';
            const tiempoTexto = existente?.tiempoEntregaDias != null ? String(existente.tiempoEntregaDias) : '';
            return {
              productoId: p.id,
              codigo: p.codigo ?? '',
              nombre: p.nombre,
              categoriaNombre: nombreCategoria(p.categoriaProductoId),
              productoProveedorId: existente?.id ?? null,
              precioCompraTexto: precioTexto,
              precioCompraOriginalTexto: precioTexto,
              tiempoEntregaTexto: tiempoTexto,
              tiempoEntregaOriginalTexto: tiempoTexto,
              preferido: existente?.preferido ?? esHeredado,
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
    const nueva = { ...fila, precioCompraTexto: texto };
    this.filas.update((filas) => filas.map((f) => (f.productoId === productoId ? nueva : f)));
    this.actualizarBorrador(nueva);
  }

  cambiarTiempoEntrega(productoId: number, texto: string): void {
    const fila = this.filas().find((f) => f.productoId === productoId);
    if (!fila) return;
    const nueva = { ...fila, tiempoEntregaTexto: texto };
    this.filas.update((filas) => filas.map((f) => (f.productoId === productoId ? nueva : f)));
    this.actualizarBorrador(nueva);
  }

  descartarCambios(): void {
    this.borradores.set(new Map());
    this.filas.update((filas) =>
      filas.map((f) => ({ ...f, precioCompraTexto: f.precioCompraOriginalTexto, tiempoEntregaTexto: f.tiempoEntregaOriginalTexto })),
    );
  }

  /** Guarda en bloque solo las filas con cambios de precio/tiempo — mismo
   *  patrón exacto que guardarCambios() en lista-precio-detalle.component.ts. */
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
      const precio = Number(fila.precioCompraTexto.trim() || 0);
      const tiempoTexto = fila.tiempoEntregaTexto.trim();
      const tiempoEntregaDias = tiempoTexto === '' ? null : Number(tiempoTexto);
      if (Number.isNaN(precio) || precio < 0 || (tiempoEntregaDias !== null && Number.isNaN(tiempoEntregaDias))) continue;

      if (fila.productoProveedorId !== null) {
        await firstValueFrom(
          this.data.modificacion<ProductoProveedor>('ProductoProveedor', {
            id: fila.productoProveedorId,
            productoId: fila.productoId,
            proveedorId: this.proveedorId,
            precioCompra: precio,
            tiempoEntregaDias,
            preferido: fila.preferido,
          }),
        );
      } else {
        await firstValueFrom(
          this.data.alta<ProductoProveedor>('ProductoProveedor', {
            productoId: fila.productoId,
            proveedorId: this.proveedorId,
            precioCompra: precio,
            tiempoEntregaDias,
            preferido: fila.preferido,
          }),
        );
      }
      guardadas++;
      this.borradores.update((m) => {
        const copia = new Map(m);
        copia.delete(fila.productoId);
        return copia;
      });
    }
    this.toast.exito(`${guardadas} producto${guardadas === 1 ? '' : 's'} guardado${guardadas === 1 ? '' : 's'}.`);
    } catch {
      // DataClientService ya mostró el error; lo no guardado sigue como borrador.
    } finally {
      this.guardando.set(false);
      this.progresoGuardado.set('');
      if (this.haBuscado()) this.cargar(true);
    }
  }

  /** Marca este proveedor como el preferido de un producto, de inmediato
   *  (no espera a "Guardar cambios"): crea/actualiza su ProductoProveedor
   *  aquí con preferido=true, y le quita la bandera a cualquier OTRO
   *  proveedor que el producto ya tuviera marcado como preferido — por eso
   *  no puede ser parte del guardado en bloque, que solo toca filas de ESTE
   *  proveedor. */
  async marcarPreferido(fila: FilaProveedorProducto): Promise<void> {
    if (fila.preferido || this.guardando()) return;
    this.guardando.set(true);
    this.progresoGuardado.set(`Marcando ${fila.nombre} como preferido…`);
    try {
      const precio = Number(fila.precioCompraTexto.trim() || 0);
      const tiempoTexto = fila.tiempoEntregaTexto.trim();
      const tiempoEntregaDias = tiempoTexto === '' ? null : Number(tiempoTexto);

      const todas = await firstValueFrom(this.data.list<ProductoProveedor>('ProductoProveedor', { productoId: fila.productoId }));
      const otraPreferida = todas.find((a) => a.preferido && a.proveedorId !== this.proveedorId);
      if (otraPreferida) {
        await firstValueFrom(this.data.modificacion<ProductoProveedor>('ProductoProveedor', { ...otraPreferida, preferido: false }));
      }

      if (fila.productoProveedorId !== null) {
        await firstValueFrom(
          this.data.modificacion<ProductoProveedor>('ProductoProveedor', {
            id: fila.productoProveedorId,
            productoId: fila.productoId,
            proveedorId: this.proveedorId,
            precioCompra: precio,
            tiempoEntregaDias,
            preferido: true,
          }),
        );
      } else {
        await firstValueFrom(
          this.data.alta<ProductoProveedor>('ProductoProveedor', {
            productoId: fila.productoId,
            proveedorId: this.proveedorId,
            precioCompra: precio,
            tiempoEntregaDias,
            preferido: true,
          }),
        );
      }
      this.toast.exito(`${fila.nombre}: proveedor preferido actualizado.`);
    } catch {
      // DataClientService ya mostró el error.
    } finally {
      this.guardando.set(false);
      this.progresoGuardado.set('');
      this.borradores.update((m) => {
        const copia = new Map(m);
        copia.delete(fila.productoId);
        return copia;
      });
      this.cargar(true);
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
