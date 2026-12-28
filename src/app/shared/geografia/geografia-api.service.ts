import { Injectable, inject } from '@angular/core';
import { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseService } from '../../core/services/supabase.service';
import {
  AccionSolicitud,
  CatalogoGeo,
  DetalleAdminGeo,
  ConsultaCp,
  AsentamientoSugerido,
  FiltrosAdminGeo,
  LocalidadSugerida,
  MetaCarga,
  OpcionGeo,
  PaginaAdminGeo,
  PaisGeo,
  ResultadoAplicar,
  ResultadoPredeterminados,
  ResultadoVinculacion,
  ResultadoCargaIniciar,
  ResultadoSolicitud,
  ResumenValidacion,
  SolicitudAltaCaptura,
  TipoGeo,
  CambioAdminGeo,
  CorreccionesRegistroGeo,
  CpsDeAsentamientoGeo,
  DependenciasGeo,
  ResultadoEdicionGeo,
} from './geografia.models';

/**
 * Mandato 91.4.2 — acceso al esquema central `geografia` (D-51). Solo RPC:
 * - Lectura (INVOKER + RLS): cualquier usuario con sesión; nunca descarga catálogos nacionales
 *   (CP exacto, municipios por estado, autocompletado limitado).
 * - Escritura: solicitudes de alta (cualquier usuario, aisladas por empresa) y administración /
 *   importación (DEFINER, solo administradores de Saurix; el servidor lo valida).
 * Catálogos pequeños y estables (países, estados, tipos) se guardan en memoria durante la sesión.
 */
@Injectable({ providedIn: 'root' })
export class GeografiaApiService {
  private readonly sb: SupabaseClient = inject(SupabaseService).cliente;
  private readonly cache = new Map<string, Promise<unknown>>();

  private async rpc<T>(funcion: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    let consulta = this.sb.schema('geografia').rpc(funcion, args);
    if (signal) consulta = consulta.abortSignal(signal);
    const { data, error } = await consulta;
    if (error) throw error;
    return data as T;
  }

  private enCache<T>(llave: string, f: () => Promise<T>): Promise<T> {
    let p = this.cache.get(llave) as Promise<T> | undefined;
    if (!p) {
      p = f().catch((e) => {
        this.cache.delete(llave);
        throw e;
      });
      this.cache.set(llave, p);
    }
    return p;
  }

  /** Estado de autorización por fuente según el SERVIDOR (91.4.3.11 · 235). Sin la función (servidor anterior) → {}. */
  async fuentesAutorizacion(): Promise<Record<string, string>> {
    try {
      return (await this.rpc<Record<string, string>>('fn_fuentes_autorizacion', {})) ?? {};
    } catch {
      return {};
    }
  }

  /** Limpia la memoria de catálogos (p.ej. después de aplicar una versión o cambiar de empresa). */
  invalidarCache(): void {
    this.cache.clear();
  }

  // ── Lectura ──────────────────────────────────────────────────────────────────────

  paises(): Promise<PaisGeo[]> {
    return this.enCache('paises', () => this.rpc<PaisGeo[]>('fn_paises', {}));
  }

  estados(paisId: number): Promise<OpcionGeo[]> {
    return this.enCache(`estados:${paisId}`, () => this.rpc<OpcionGeo[]>('fn_estados', { p_pais_id: paisId }));
  }

  /** Todos los municipios de UN estado (≤ 600; México tiene 2 478 en total). */
  municipios(estadoId: number): Promise<OpcionGeo[]> {
    return this.enCache(`municipios:${estadoId}`, () =>
      this.rpc<OpcionGeo[]>('fn_municipios', { p_estado_id: estadoId, p_texto: null, p_limite: 600 }),
    );
  }

  /** Consulta exacta de un código postal: todas sus combinaciones válidas (oficiales y complementarias). */
  consultarCp(paisId: number, codigo: string, signal?: AbortSignal): Promise<ConsultaCp> {
    return this.rpc<ConsultaCp>('fn_cp_consultar', { p_pais_id: paisId, p_codigo: codigo }, signal);
  }

  /** Autocompletado acotado: asentamientos de un municipio (mín. 3 caracteres, máx. 20). */
  buscarAsentamientos(municipioId: number, texto: string, signal?: AbortSignal): Promise<AsentamientoSugerido[]> {
    return this.rpc<AsentamientoSugerido[]>('fn_asentamientos_buscar', { p_municipio_id: municipioId, p_texto: texto, p_limite: 20 }, signal);
  }

  /** Localidades INEGI de un municipio (mín. 3 caracteres, máx. 20). */
  buscarLocalidades(municipioId: number, texto: string, signal?: AbortSignal): Promise<LocalidadSugerida[]> {
    return this.rpc<LocalidadSugerida[]>('fn_localidades_buscar', { p_municipio_id: municipioId, p_texto: texto, p_limite: 20 }, signal);
  }

  /** Ciudades (postales o complementarias) de un estado: lista corta. */
  ciudades(estadoId: number): Promise<OpcionGeo[]> {
    return this.enCache(`ciudades:${estadoId}`, () => this.rpc<OpcionGeo[]>('fn_ciudades', { p_estado_id: estadoId }));
  }

  tiposVialidad(): Promise<TipoGeo[]> {
    return this.enCache('vialidad', () => this.rpc<TipoGeo[]>('fn_tipos', { p_catalogo: 'vialidad' }));
  }

  tiposAsentamiento(): Promise<TipoGeo[]> {
    return this.enCache('asentamiento', () => this.rpc<TipoGeo[]>('fn_tipos', { p_catalogo: 'asentamiento' }));
  }

  // ── Solicitudes de alta (D-54) ────────────────────────────────────────────────────

  crearSolicitud(datos: SolicitudAltaCaptura): Promise<ResultadoSolicitud> {
    return this.rpc<ResultadoSolicitud>('fn_solicitud_crear', { p_datos: datos });
  }

  resolverSolicitud(
    id: number,
    accion: AccionSolicitud,
    datos: Record<string, unknown>,
    version: string | null,
  ): Promise<ResultadoSolicitud & { version?: string; vinculacion?: ResultadoVinculacion | null }> {
    return this.rpc('fn_solicitud_resolver', { p_id: id, p_accion: accion, p_datos: datos, p_version: version });
  }

  // ── Administración (solo administradores de Saurix) ──────────────────────────────

  adminBuscar(
    catalogo: CatalogoGeo,
    filtros: FiltrosAdminGeo,
    orden: 'nombre' | 'clave' | 'fecha' | 'situacion',
    desc: boolean,
    desde: number,
    cantidad: number,
    signal?: AbortSignal,
  ): Promise<PaginaAdminGeo> {
    const f = Object.fromEntries(Object.entries(filtros).filter(([, v]) => v !== null && v !== undefined && v !== ''));
    return this.rpc<PaginaAdminGeo>(
      'fn_admin_buscar',
      { p_catalogo: catalogo, p_filtros: f, p_orden: orden, p_desc: desc, p_desde: desde, p_cantidad: Math.min(200, Math.max(1, cantidad)) },
      signal,
    );
  }

  adminGuardar(catalogo: CatalogoGeo, id: number | null, datos: Record<string, unknown>, version: string | null): Promise<{ ok: boolean; id?: number; motivo?: string }> {
    return this.rpc('fn_admin_guardar', { p_catalogo: catalogo, p_id: id, p_datos: datos, p_version: version });
  }

  /** 91.4.3 (C.4): detalle de solo lectura con fuente, clave oficial, vigencia y versión de procedencia. */
  adminDetalle(catalogo: CatalogoGeo, id: number): Promise<DetalleAdminGeo> {
    return this.rpc('fn_admin_detalle', { p_catalogo: catalogo, p_id: id });
  }

  // ── Estabilización 002 · edición administrativa (script 181; solo el superadministrador, validado en servidor) ──

  /** Oficial: corrección con valor original conservado. Complementario: edición directa. Concurrencia por versión. */
  adminEditar(catalogo: CatalogoGeo, id: number, datos: Record<string, unknown>, motivo: string, version: string | null): Promise<ResultadoEdicionGeo> {
    return this.rpc('fn_admin_editar', { p_catalogo: catalogo, p_id: id, p_datos: datos, p_motivo: motivo, p_version: version });
  }

  adminSituacion(catalogo: CatalogoGeo, id: number, situacion: 'vigente' | 'retirado', motivo: string, version: string | null): Promise<ResultadoEdicionGeo> {
    return this.rpc('fn_admin_situacion', { p_catalogo: catalogo, p_id: id, p_situacion: situacion, p_motivo: motivo, p_version: version });
  }

  adminDependencias(catalogo: CatalogoGeo, id: number): Promise<DependenciasGeo> {
    return this.rpc('fn_admin_dependencias', { p_catalogo: catalogo, p_id: id });
  }

  adminCorrecciones(catalogo: CatalogoGeo, id: number): Promise<CorreccionesRegistroGeo> {
    return this.rpc('fn_admin_correcciones', { p_catalogo: catalogo, p_id: id });
  }

  adminRestaurar(catalogo: CatalogoGeo, id: number, campo: string, motivo: string, version: string | null): Promise<ResultadoEdicionGeo> {
    return this.rpc('fn_admin_restaurar', { p_catalogo: catalogo, p_id: id, p_campo: campo, p_motivo: motivo, p_version: version });
  }

  adminResolverConflicto(correccionId: number, accion: 'mantener' | 'aceptar_oficial', motivo: string): Promise<ResultadoEdicionGeo> {
    return this.rpc('fn_admin_resolver_conflicto', { p_correccion_id: correccionId, p_accion: accion, p_motivo: motivo });
  }

  adminHistorial(catalogo: CatalogoGeo, id: number, desde: number, cantidad: number): Promise<{ total_filas: number; filas: CambioAdminGeo[] }> {
    return this.rpc('fn_admin_historial', { p_catalogo: catalogo, p_id: id, p_desde: desde, p_cantidad: cantidad });
  }

  adminCpAsentamiento(asentamientoId: number): Promise<CpsDeAsentamientoGeo> {
    return this.rpc('fn_admin_cp_asentamiento', { p_asentamiento_id: asentamientoId });
  }

  adminAsignarCp(asentamientoId: number, codigo: string, como: 'principal' | 'adicional' | 'quitar', motivo: string, version: string | null): Promise<ResultadoEdicionGeo> {
    return this.rpc('fn_admin_asignar_cp', { p_asentamiento_id: asentamientoId, p_codigo: codigo, p_como: como, p_motivo: motivo, p_version: version });
  }

  /** 91.4.3 (D-73): carga explícita e idempotente de tipos de asentamiento predeterminados. */
  async tiposAsentamientoPredeterminados(): Promise<ResultadoPredeterminados> {
    const r = await this.rpc<ResultadoPredeterminados>('fn_tipos_asentamiento_predeterminados', {});
    this.cache.delete('asentamiento');
    return r;
  }

  cargaIniciar(meta: MetaCarga): Promise<ResultadoCargaIniciar> {
    return this.rpc('fn_carga_iniciar', { p_meta: meta });
  }

  cargaLote(versionId: number, desde: number, filas: Record<string, string>[]): Promise<{ ok: boolean; registros_cargados: number }> {
    return this.rpc('fn_carga_lote', { p_version_id: versionId, p_desde: desde, p_filas: filas });
  }

  cargaValidar(versionId: number): Promise<{ ok: boolean; id: number; resumen: ResumenValidacion }> {
    return this.rpc('fn_carga_validar', { p_version_id: versionId });
  }

  cargaAplicar(versionId: number, estado: string | null): Promise<ResultadoAplicar> {
    return this.rpc('fn_carga_aplicar', { p_version_id: versionId, p_estado: estado });
  }

  cargaCancelar(versionId: number): Promise<{ ok: boolean }> {
    return this.rpc('fn_carga_cancelar', { p_version_id: versionId });
  }
}
