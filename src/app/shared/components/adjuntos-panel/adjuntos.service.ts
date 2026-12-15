import { Injectable, inject } from '@angular/core';
import { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseService } from '../../../core/services/supabase.service';

/**
 * Mandato 91.4.3.6 (correcciones 163–165, SAURIX-DOC-001) — adjuntos de WikiDocs y Proyectos sobre la infraestructura
 * documental compartida (script 147). Una sola implementación; los permisos son los del registro padre de cada módulo
 * y los decide el servidor:
 *  - Alta: el archivo se sube a `empresa_N/<Carpeta>/<padre>/<uuid>-<nombre>` y se REGISTRA con la RPC del módulo, que
 *    toma tamaño y tipo del objeto real y aplica la matriz de formatos. Si el registro falla, se borra el objeto subido.
 *  - Baja: la RPC da de baja el registro (lógica, con auditoría) y después se borra el objeto.
 *  - Listado: paginado en el servidor y SIN enlaces; el enlace firmado se pide solo al abrir/descargar un adjunto.
 */
export type EntidadAdjunto = 'DocumentoAdjunto' | 'TicketAdjunto';

interface ConfiguracionModulo { esquema: 'wikidocs' | 'proyectos'; parametroPadre: string; }
const MODULOS: Record<EntidadAdjunto, ConfiguracionModulo> = {
  DocumentoAdjunto: { esquema: 'wikidocs', parametroPadre: 'p_documento_id' },
  TicketAdjunto: { esquema: 'proyectos', parametroPadre: 'p_ticket_id' },
};
const BUCKET = 'adjuntos';
/** Vigencia del enlace de descarga: corto, se pide al momento de abrir. */
export const SEGUNDOS_ENLACE_ADJUNTO = 120;

export interface AdjuntoServidor {
  id: number;
  nombre_archivo: string;
  tipo_contenido: string | null;
  tamano_bytes: number | null;
  comentario: string | null;
  fecha_creacion: string;
  creado_por: number | null;
  validacion: 'sin_validar' | 'formato_verificado' | 'contenido_validado';
  ruta_storage: string;
}
export interface PaginaAdjuntos {
  total: number;
  filas: AdjuntoServidor[];
  formatos: string[];
  tamano_maximo: number;
}

/** Nombre seguro para la ruta (la extensión se conserva: el servidor la exige igual a la del nombre). */
export function nombreSeguroAdjunto(nombre: string): string {
  const limpio = nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').replace(/^\.+/, '');
  return (limpio || 'archivo').slice(-200);
}

export function extensionAdjunto(nombre: string): string {
  return /\.([A-Za-z0-9]{1,8})$/.exec(nombre)?.[1]?.toLowerCase() ?? '';
}

@Injectable({ providedIn: 'root' })
export class AdjuntosService {
  private readonly supabase = inject(SupabaseService);
  private readonly sb: SupabaseClient = this.supabase.cliente;

  private async rpc<T>(entidad: EntidadAdjunto, funcion: string, args: Record<string, unknown>, get = false): Promise<T> {
    const { data, error } = await this.sb.schema(MODULOS[entidad].esquema).rpc(funcion, args, get ? { get: true } : undefined);
    if (error) throw error;
    return data as T;
  }

  listar(entidad: EntidadAdjunto, padreId: number, desde: number, cantidad: number): Promise<PaginaAdjuntos> {
    return this.rpc<PaginaAdjuntos>(entidad, 'fn_adjuntos_listar', { [MODULOS[entidad].parametroPadre]: padreId, p_desde: desde, p_cantidad: cantidad }, true);
  }

  async subir(entidad: EntidadAdjunto, padreId: number, archivo: File, comentario: string | null): Promise<number> {
    const prefijo = await this.supabase.prefijoEmpresa();
    const ruta = `${prefijo}/${entidad}/${padreId}/${crypto.randomUUID()}-${nombreSeguroAdjunto(archivo.name)}`;
    const almacen = this.sb.storage.from(BUCKET);
    const { error: errSubida } = await almacen.upload(ruta, archivo, { contentType: archivo.type || 'application/octet-stream', upsert: false });
    if (errSubida) throw errSubida;
    try {
      const r = await this.rpc<{ id: number }>(entidad, 'fn_adjunto_registrar', {
        [MODULOS[entidad].parametroPadre]: padreId, p_ruta: ruta, p_nombre: archivo.name, p_comentario: comentario,
      });
      return r.id;
    } catch (e) {
      await almacen.remove([ruta]).catch(() => undefined);   // huérfano propio: solo su autor puede borrarlo
      throw e;
    }
  }

  async eliminar(entidad: EntidadAdjunto, id: number): Promise<void> {
    const r = await this.rpc<{ ruta: string }>(entidad, 'fn_adjunto_eliminar', { p_id: id });
    // El registro ya quedó dado de baja; si el borrado del objeto falla, la conciliación lo reporta (no se pierde nada).
    await this.sb.storage.from(BUCKET).remove([r.ruta]).catch(() => undefined);
  }

  /** Enlace firmado bajo demanda (lectura permitida solo si el registro está vigente y el padre es visible). */
  async enlace(adjunto: AdjuntoServidor, descargar: boolean): Promise<string> {
    const { data, error } = await this.sb.storage
      .from(BUCKET)
      .createSignedUrl(adjunto.ruta_storage, SEGUNDOS_ENLACE_ADJUNTO, descargar ? { download: adjunto.nombre_archivo } : undefined);
    if (error || !data?.signedUrl) throw error ?? new Error('ADJUNTO_NO_DISPONIBLE');
    return data.signedUrl;
  }
}

/** Mensajes para el usuario (sin detalles internos). */
export function mensajeErrorAdjunto(e: unknown): string {
  const texto = String((e as { message?: string })?.message ?? e ?? '');
  const codigos: [RegExp, string][] = [
    [/FORMATO_NO_PERMITIDO/, 'Este tipo de archivo no está permitido aquí.'],
    [/TAMANO_EXCEDIDO/, 'El archivo supera el tamaño máximo permitido.'],
    [/PADRE_NO_ENCONTRADO|ADJUNTO_NO_ENCONTRADO/, 'El registro ya no está disponible o no tienes acceso.'],
    [/SIN_LICENCIA/, 'Tu empresa no tiene este módulo habilitado.'],
    [/NO_AUTENTICADO|JWT/, 'Tu sesión terminó. Vuelve a iniciar sesión.'],
    [/NOMBRE_INVALIDO|RUTA_INVALIDA/, 'El nombre del archivo no es válido.'],
    [/COMENTARIO_INVALIDO/, 'El comentario es demasiado largo (máximo 500 caracteres).'],
    [/row-level security|violates|Unauthorized|403/, 'No tienes permiso para esta operación o el archivo no está permitido.'],
  ];
  return codigos.find(([r]) => r.test(texto))?.[1] ?? 'No se pudo completar la operación con el adjunto.';
}
