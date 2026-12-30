import { Injectable, inject } from '@angular/core';
import { funcionNoDisponible } from '../../shared/utils/dia-comercial.util';
import { SupabaseService } from './supabase.service';

/** Lo mínimo de una persona para asignarla o mostrar su nombre. */
export interface PersonaDirectorio { id: number; nombre: string; activo: boolean }

/**
 * 005 — nombres de las personas de la empresa para responsables, vendedores, autores y filtros. Es lo único que recibe quien no
 * tiene permiso de consultar usuarios: sin correo, cuenta, rol, vigencia ni último acceso (`seguridad.fn_usuarios_directorio`).
 */
@Injectable({ providedIn: 'root' })
export class DirectorioUsuariosService {
  private readonly sb = inject(SupabaseService).cliente;

  /** Sin `ids`, toda la empresa. Con `soloVigentes`, los vigentes más los `ids` pedidos (por ejemplo, el responsable actual). */
  async listar({ ids = null, soloVigentes = false }: { ids?: number[] | null; soloVigentes?: boolean } = {}): Promise<PersonaDirectorio[]> {
    const { data, error } = await this.sb.schema('seguridad').rpc('fn_usuarios_directorio', { p_ids: ids, p_solo_vigentes: soloVigentes });
    if (error && funcionNoDisponible(error)) return this.anterior(ids, soloVigentes);
    if (error) throw error;
    return (data ?? []) as PersonaDirectorio[];
  }

  /** El servidor todavía no tiene el script 230: se lee la tabla, como hasta la versión 1.0.0. */
  private async anterior(ids: number[] | null, soloVigentes: boolean): Promise<PersonaDirectorio[]> {
    const hoy = new Date().toLocaleDateString('en-CA');
    let q = this.sb.schema('seguridad').from('usuario').select('id,nombre,apellido_paterno,apellido_materno,activo');
    if (soloVigentes) q = ids?.length ? q.or(`and(activo.eq.true,fecha_fin_vigencia.gte.${hoy}),id.in.(${ids.join(',')})`) : q.eq('activo', true).gte('fecha_fin_vigencia', hoy);
    else if (ids) q = q.in('id', ids);
    const { data, error } = await q.order('nombre').limit(1000);
    if (error) throw error;
    return ((data ?? []) as Record<string, string | number | boolean | null>[]).map((u) => ({
      id: Number(u['id']), nombre: [u['nombre'], u['apellido_paterno'], u['apellido_materno']].filter(Boolean).join(' ') || `Usuario ${u['id']}`, activo: u['activo'] === true,
    }));
  }
}
