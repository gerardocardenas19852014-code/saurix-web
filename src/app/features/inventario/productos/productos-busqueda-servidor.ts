import { SupabaseClient } from '@supabase/supabase-js';
import { Producto } from './producto.model';

/**
 * Mandato 90.6 (SQL B5) — productos ACTIVOS por texto (nombre O código) y
 * categoría, paginados y ordenados en el servidor con búsqueda indexada bajo
 * RLS (inventario.fn_productos_buscar_texto). Lo usan Detalle de lista de
 * precio y Productos de proveedor cuando FUNCIONES_SERVIDOR.productosBuscar
 * está activa; con la bandera apagada esas pantallas usan listarPagina.
 */
export async function buscarProductosTextoServidor(
  sb: SupabaseClient,
  p: { texto: string; categoriaId: number | null; orden: string; direccion: 'asc' | 'desc'; desde: number; cantidad: number },
): Promise<{ filas: Producto[]; total: number }> {
  const { data, error } = await sb.schema('inventario').rpc('fn_productos_buscar_texto', {
    p_texto: p.texto || null,
    p_categoria_id: p.categoriaId || null,
    p_orden: p.orden,
    p_direccion: p.direccion,
    p_desde: p.desde,
    p_cantidad: p.cantidad,
  });
  if (error) throw error;
  const filas = (data ?? []) as Array<Record<string, unknown>>;
  return {
    total: filas.length ? Number(filas[0]['total_filas']) : 0,
    filas: filas.map(
      (f) =>
        ({
          id: Number(f['id']),
          codigo: (f['codigo'] as string | null) ?? null,
          nombre: String(f['nombre'] ?? ''),
          categoriaProductoId: Number(f['categoria_producto_id']),
          precioUnitario: Number(f['precio_unitario']),
          proveedorId: f['proveedor_id'] === null ? null : Number(f['proveedor_id']),
        }) as unknown as Producto,
    ),
  };
}
