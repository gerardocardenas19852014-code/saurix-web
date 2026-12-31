import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * 008 — elimina los archivos públicos de una empresa inexistente o dada de baja. El servidor entrega la lista exacta (sin los que usa
 * otra empresa), lo anota en la bitácora y abre 15 minutos para borrar SOLO esos; el almacén vuelve a validar cada archivo.
 */
export async function retirarArchivos(sb: Pick<SupabaseClient, 'storage'> & { schema: SupabaseClient['schema'] }, empresa: number): Promise<number> {
  const { data, error } = await sb.schema('seguridad').rpc('fn_empresa_archivos_autorizar', { p_empresa: empresa });
  if (error) throw error;
  const rutas = (data as { archivos: string[] }).archivos; let n = 0;
  for (let i = 0; i < rutas.length; i += 100) {
    const r = await sb.storage.from('catalogo-publico').remove(rutas.slice(i, i + 100));
    if (r.error) throw new Error(`Se eliminaron ${n} de ${rutas.length} archivos. ${r.error.message}`);
    n += r.data.length;
  }
  if (n < rutas.length) throw new Error(`El almacén solo eliminó ${n} de ${rutas.length} archivos. Vuelve a intentarlo o avisa a soporte.`);
  return n;
}
