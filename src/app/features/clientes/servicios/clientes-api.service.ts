import { COLUMNAS_REGIMEN, COLUMNAS_USO } from '../../../shared/fiscal/catalogo-fiscal.models';
import { Injectable, inject } from '@angular/core';
import { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseService } from '../../../core/services/supabase.service';
import {
  CampoPersonalizado,
  CatalogoCaptura,
  CatalogoFila,
  ClaveCatalogo,
  ClienteListado,
  ConsultaClientes,
  DatosCliente,
  FichaDocumentos,
  FichaDomicilios,
  FichaFiscal,
  FichaGeneral,
  FichaNotas,
  FichaVentas,
  FiltrosClientes,
  LoteExportacion,
  Nota,
  OpcionCatalogo,
  OrdenExportacion,
  PaginaClientes,
  ParametrosCaptura,
  ParametrosGenerales,
  PerfilEmpresa,
  RegimenFiscalOpcion,
  ResultadoCargaPredeterminados,
  ResultadoDuplicados,
  ResultadoGuardado,
  ResultadoPerfil,
  ResultadoEscrituraSeccion,
  ResultadoSimple,
  UsoCfdiOpcion,
  UsuarioOpcion,
  DomicilioCaptura,
  ContactoCaptura,
  Contacto,
  VistaPreviaPerfil,
  DocumentoPreparado,
  OrdenDocumentos,
  PaginaDocumentos,
  ResultadoValidacionDocumento,
  TipoDocumento,
} from '../modelos/clientes.models';
import { ResumenAlmacenamiento } from '../../../shared/components/indicador-almacenamiento/indicador-almacenamiento.component';
import { fechaLocalISO } from '../../../shared/utils/dia-comercial.util';

/** Vigencia de los enlaces firmados de vista previa/descarga (se crean al hacer clic, nunca se guardan). */
const SEGUNDOS_ENLACE_DOCUMENTO = 60;
/** Función de servidor que valida el contenido real del archivo antes de publicarlo (D-42). */
const FUNCION_VALIDAR_DOCUMENTO = 'clientes-documento-validar';

/** Columnas explícitas (nunca `select('*')`). */
const COLUMNAS_CATALOGO = 'id,clave,nombre,descripcion,orden,activo';
const COLUMNAS_CAMPO =
  'id,clave,nombre,descripcion,ayuda,tipo,alcance,obligatorio,orden,valor_predeterminado,visible_ficha,visible_grid,filtrable,opciones,activo';
const COLUMNAS_PARAMETROS =
  'id,perfil,alta_rapida_habilitada,responsable_predeterminado_usuario_id,notas_habilitadas,clave_prefijo,clave_longitud,' +
  'duplicados_rfc,duplicados_nombre,duplicados_telefono,duplicados_correo,campos_obligatorios,fecha_creacion,fecha_modificacion';

/**
 * Mandato 91.4 — Acceso al esquema `clientes` (D-26: se expone en PostgREST en
 * la Fase 2 de la publicación; en el entorno local aislado ya está expuesto).
 *
 * Reglas:
 * - Toda escritura de clientes pasa por las RPC transaccionales del 91.3; las
 *   tablas hijas (domicilios, contactos, notas) y los catálogos se escriben
 *   directo, protegidos por RLS + triggers + privilegios de columna.
 * - `empresa_id` NUNCA se envía: lo calcula el servidor (valor por defecto y
 *   triggers) a partir de la sesión.
 * - Ninguna consulta descarga el catálogo completo de clientes: todo listado
 *   es paginado (RPC) o acotado por `limit`.
 * - Los errores se propagan tal cual; cada pantalla los traduce con
 *   `mensajeErrorClientes`.
 */
@Injectable({ providedIn: 'root' })
export class ClientesApiService {
  private readonly supabase = inject(SupabaseService);
  private readonly sb: SupabaseClient = this.supabase.cliente;

  private get esquema() {
    return this.sb.schema('clientes');
  }

  private async rpc<T>(funcion: string, args: Record<string, unknown>, opciones?: { get?: boolean; signal?: AbortSignal }): Promise<T> {
    let consulta = this.esquema.rpc(funcion, args, opciones?.get ? { get: true } : undefined);
    if (opciones?.signal) consulta = consulta.abortSignal(opciones.signal);
    const { data, error } = await consulta;
    if (error) throw error;
    return data as T;
  }

  // ── Búsqueda y exportación ──────────────────────────────────────────────

  /** `fn_clientes_buscar` — solo la página pedida y el conteo real (total_filas). */
  async buscar(consulta: ConsultaClientes, desde: number, cantidad: number, signal?: AbortSignal): Promise<PaginaClientes> {
    const filas = await this.rpc<ClienteListado[]>(
      'fn_clientes_buscar',
      {
        p_texto: consulta.texto,
        p_filtros: consulta.filtros,
        p_orden: consulta.orden,
        p_desc: consulta.desc,
        p_desde: desde,
        p_cantidad: Math.min(100, Math.max(1, cantidad)),
      },
      { signal },
    );
    return { filas: filas ?? [], total: filas?.[0]?.total_filas ?? 0 };
  }

  /** `fn_clientes_buscar` acotado para selectores (autocompletado). */
  async buscarParaSelector(texto: string, cantidad = 10, signal?: AbortSignal): Promise<ClienteListado[]> {
    const { filas } = await this.buscar({ texto, filtros: { estado: 'activos' }, orden: 'nombre', desc: false }, 0, cantidad, signal);
    return filas;
  }

  /** `fn_clientes_exportar_lote` — keyset por (valor, id). Solo administrador (D-05). */
  exportarLote(
    texto: string | null,
    filtros: FiltrosClientes,
    orden: OrdenExportacion,
    desc: boolean,
    cursor: LoteExportacion['cursor'],
    cantidad: number,
  ): Promise<LoteExportacion> {
    return this.rpc<LoteExportacion>('fn_clientes_exportar_lote', {
      p_texto: texto,
      p_filtros: filtros,
      p_orden: orden,
      p_desc: desc,
      p_cursor: cursor,
      p_cantidad: cantidad,
    });
  }

  // ── Cliente ─────────────────────────────────────────────────────────────

  alta(datos: DatosCliente, claveOperacion: string, confirmarPosibleDuplicado: boolean): Promise<ResultadoGuardado> {
    return this.rpc<ResultadoGuardado>('fn_cliente_alta', {
      p_datos: datos,
      p_confirmar_posible_duplicado: confirmarPosibleDuplicado,
      p_clave_operacion: claveOperacion,
    });
  }

  altaRapida(
    nombre: string,
    telefono: string | null,
    correo: string | null,
    claveOperacion: string,
    confirmarPosibleDuplicado: boolean,
  ): Promise<ResultadoGuardado> {
    return this.rpc<ResultadoGuardado>('fn_cliente_alta_rapida', {
      p_nombre: nombre,
      p_telefono: telefono,
      p_correo: correo,
      p_confirmar_posible_duplicado: confirmarPosibleDuplicado,
      p_clave_operacion: claveOperacion,
    });
  }

  actualizar(id: number, datos: DatosCliente, version: string, confirmarPosibleDuplicado: boolean): Promise<ResultadoGuardado> {
    return this.rpc<ResultadoGuardado>('fn_cliente_actualizar', {
      p_id: id,
      p_datos: datos,
      p_version: version,
      p_confirmar_posible_duplicado: confirmarPosibleDuplicado,
    });
  }

  inactivar(id: number, motivo: string): Promise<ResultadoSimple> {
    return this.rpc<ResultadoSimple>('fn_cliente_inactivar', { p_id: id, p_motivo: motivo });
  }

  reactivar(id: number): Promise<ResultadoSimple> {
    return this.rpc<ResultadoSimple>('fn_cliente_reactivar', { p_id: id });
  }

  detectarDuplicados(datos: {
    nombre?: string | null;
    rfc?: string | null;
    telefono?: string | null;
    correo?: string | null;
    excluirId?: number | null;
    pais?: string | null;
  }): Promise<ResultadoDuplicados> {
    return this.rpc<ResultadoDuplicados>('fn_duplicados_detectar', {
      p_nombre: datos.nombre || null,
      p_rfc: datos.rfc || null,
      p_telefono: datos.telefono || null,
      p_correo: datos.correo || null,
      p_clave: null,
      p_excluir_id: datos.excluirId ?? null,
      p_pais: datos.pais || 'MX',
    });
  }

  registrarExcepcionRfc(rfc: string, motivo: string): Promise<ResultadoSimple> {
    return this.rpc<ResultadoSimple>('fn_rfc_excepcion_registrar', { p_rfc: rfc, p_motivo: motivo });
  }

  // ── Ficha (una sección por petición; nunca todo el historial) ──────────

  fichaGeneral(id: number, signal?: AbortSignal): Promise<FichaGeneral> {
    return this.rpc<FichaGeneral>('fn_cliente_ficha', { p_id: id, p_seccion: 'general' }, { get: true, signal });
  }
  fichaFiscal(id: number, signal?: AbortSignal): Promise<FichaFiscal> {
    return this.rpc<FichaFiscal>('fn_cliente_ficha', { p_id: id, p_seccion: 'fiscal' }, { get: true, signal });
  }
  fichaDomicilios(id: number, signal?: AbortSignal): Promise<FichaDomicilios> {
    return this.rpc<FichaDomicilios>('fn_cliente_ficha', { p_id: id, p_seccion: 'domicilios' }, { get: true, signal });
  }
  fichaContactos(id: number, signal?: AbortSignal): Promise<{ contactos: Contacto[] }> {
    return this.rpc('fn_cliente_ficha', { p_id: id, p_seccion: 'contactos' }, { get: true, signal });
  }
  fichaNotas(id: number, signal?: AbortSignal): Promise<FichaNotas> {
    return this.rpc<FichaNotas>('fn_cliente_ficha', { p_id: id, p_seccion: 'notas' }, { get: true, signal });
  }
  fichaDocumentos(id: number, signal?: AbortSignal): Promise<FichaDocumentos> {
    return this.rpc<FichaDocumentos>('fn_cliente_ficha', { p_id: id, p_seccion: 'documentos' }, { get: true, signal });
  }
  /** 91.4.3.12 (H-06): lo devuelto por venta, SOLO para las ventas indicadas (las ≤ 5 de la ficha). Bajo RLS. */
  async devueltoPorVenta(ventaIds: number[]): Promise<Map<number, number>> {
    const mapa = new Map<number, number>();
    if (ventaIds.length === 0) return mapa;
    const { data, error } = await this.sb.schema('ventas').from('devolucion').select('venta_id,total_reembolsado').in('venta_id', ventaIds);
    if (error) return mapa; // no crítico: la ficha sigue mostrando el importe original
    for (const d of (data ?? []) as { venta_id: number; total_reembolsado: number }[]) {
      mapa.set(d.venta_id, Math.round(((mapa.get(d.venta_id) ?? 0) + Number(d.total_reembolsado ?? 0)) * 100) / 100);
    }
    return mapa;
  }

  fichaVentas(id: number, signal?: AbortSignal): Promise<FichaVentas> {
    return this.rpc<FichaVentas>('fn_cliente_ficha', { p_id: id, p_seccion: 'ventas' }, { get: true, signal });
  }

  // ── Domicilios y contactos (RPC con versión) · notas (tabla con RLS y triggers) ──

  /** Domicilios y contactos: solo por RPC (Mandato 91.4.1, R-1). El servidor valida licencia,
   *  permisos, cliente activo, principal único y concurrencia optimista (`p_version`). */
  async guardarDomicilio(clienteId: number, d: DomicilioCaptura, version: string | null): Promise<void> {
    const { id, ...datos } = d;
    this.exigirOk(await this.rpc<ResultadoEscrituraSeccion>('fn_domicilio_guardar', {
      p_cliente_id: clienteId, p_id: id ?? null, p_datos: datos, p_version: id ? version : null,
    }));
  }

  async cambiarActivoDomicilio(clienteId: number, id: number, activo: boolean, version: string): Promise<void> {
    this.exigirOk(await this.rpc<ResultadoEscrituraSeccion>('fn_domicilio_estado', {
      p_cliente_id: clienteId, p_id: id, p_activo: activo, p_version: version,
    }));
  }

  async guardarContacto(clienteId: number, c: ContactoCaptura, version: string | null): Promise<void> {
    const { id, ...datos } = c;
    this.exigirOk(await this.rpc<ResultadoEscrituraSeccion>('fn_contacto_guardar', {
      p_cliente_id: clienteId, p_id: id ?? null, p_datos: datos, p_version: id ? version : null,
    }));
  }

  async cambiarActivoContacto(clienteId: number, id: number, activo: boolean, version: string): Promise<void> {
    this.exigirOk(await this.rpc<ResultadoEscrituraSeccion>('fn_contacto_estado', {
      p_cliente_id: clienteId, p_id: id, p_activo: activo, p_version: version,
    }));
  }

  /** Un resultado `ok: false` (p.ej. CONFLICTO_CONCURRENCIA) se convierte en error con su código. */
  private exigirOk(r: ResultadoEscrituraSeccion): void {
    if (!r?.ok) throw { message: r?.motivo ?? 'ERROR_DESCONOCIDO' };
  }

  async crearNota(clienteId: number, texto: string): Promise<void> {
    const { error } = await this.esquema.from('cliente_nota').insert({ cliente_id: clienteId, texto });
    if (error) throw error;
  }

  async actualizarNota(nota: Pick<Nota, 'id' | 'cliente_id'> & Partial<Pick<Nota, 'texto' | 'fijada' | 'activo'>>): Promise<void> {
    const { id, cliente_id, ...cambios } = nota;
    const { error } = await this.esquema.from('cliente_nota').update(cambios).eq('id', id).eq('cliente_id', cliente_id);
    if (error) throw error;
  }

  // ── Catálogos ─────────────────────────────────────────────────────────

  async listarCatalogo(
    catalogo: ClaveCatalogo,
    texto: string,
    incluirInactivos: boolean,
    orden: { columna: 'clave' | 'nombre' | 'orden' | 'activo'; desc: boolean },
    desde: number,
    cantidad: number,
  ): Promise<{ filas: CatalogoFila[]; total: number }> {
    const columnas = catalogo === 'tipo_domicilio' ? `${COLUMNAS_CATALOGO},finalidad` : COLUMNAS_CATALOGO;
    let q = this.esquema.from(catalogo).select(columnas, { count: 'exact' });
    if (!incluirInactivos) q = q.eq('activo', true);
    const t = texto.trim().replace(/[%,()*]/g, ' ').trim();
    if (t) q = q.or(`clave.ilike.%${t}%,nombre.ilike.%${t}%`);
    const { data, error, count } = await q
      .order(orden.columna, { ascending: !orden.desc })
      .order('id', { ascending: true })
      .range(desde, desde + cantidad - 1);
    if (error) throw error;
    return { filas: (data ?? []) as unknown as CatalogoFila[], total: count ?? 0 };
  }

  /** Opciones para selects de captura: activos + (opcional) el valor actual
   *  aunque esté inactivo, para mostrar históricos. Catálogo acotado (≤ 500). */
  async opcionesCatalogo(catalogo: ClaveCatalogo, incluirIds: number[] = []): Promise<OpcionCatalogo[]> {
    const columnas = catalogo === 'tipo_domicilio' ? 'id,nombre,activo,finalidad' : 'id,nombre,activo';
    let q = this.esquema.from(catalogo).select(columnas);
    const ids = incluirIds.filter((i) => Number.isFinite(i));
    q = ids.length ? q.or(`activo.eq.true,id.in.(${ids.join(',')})`) : q.eq('activo', true);
    const { data, error } = await q.order('orden').order('nombre').limit(500);
    if (error) throw error;
    return (data ?? []) as unknown as OpcionCatalogo[];
  }

  async guardarCatalogo(catalogo: ClaveCatalogo, fila: CatalogoCaptura): Promise<void> {
    const { id, ...datos } = fila;
    if (catalogo !== 'tipo_domicilio') delete (datos as { finalidad?: string }).finalidad;
    const { error } = id
      ? await this.esquema.from(catalogo).update(datos).eq('id', id)
      : await this.esquema.from(catalogo).insert(datos);
    if (error) throw error;
  }

  cargarPredeterminados(catalogos: ClaveCatalogo[]): Promise<ResultadoCargaPredeterminados> {
    return this.rpc<ResultadoCargaPredeterminados>('fn_catalogos_cargar_predeterminados', { p_catalogos: catalogos });
  }

  // ── Campos personalizados ─────────────────────────────────────────────

  async listarCampos(incluirInactivos: boolean): Promise<CampoPersonalizado[]> {
    let q = this.esquema.from('campo_personalizado').select(COLUMNAS_CAMPO);
    if (!incluirInactivos) q = q.eq('activo', true);
    // Máximo 50 activos por empresa (D-08/D-22); los inactivos se acotan a 200.
    const { data, error } = await q.order('orden').order('id').limit(250);
    if (error) throw error;
    return (data ?? []) as unknown as CampoPersonalizado[];
  }

  async guardarCampo(campo: Partial<CampoPersonalizado>): Promise<void> {
    const { id, ...datos } = campo;
    if (id) delete (datos as { clave?: string }).clave; // la clave es inmutable
    const { error } = id
      ? await this.esquema.from('campo_personalizado').update(datos).eq('id', id)
      : await this.esquema.from('campo_personalizado').insert(datos);
    if (error) throw error;
  }

  // ── Parámetros generales ──────────────────────────────────────────────

  async parametros(): Promise<ParametrosGenerales | null> {
    const { data, error } = await this.esquema.from('parametro_general').select(COLUMNAS_PARAMETROS).maybeSingle();
    if (error) throw error;
    return data as unknown as ParametrosGenerales | null;
  }

  guardarParametros(datos: ParametrosCaptura, version: string): Promise<{ ok: boolean; version?: string; motivo?: string }> {
    return this.rpc('fn_parametros_guardar', { p_datos: datos, p_version: version });
  }

  vistaPreviaPerfil(perfil: PerfilEmpresa): Promise<VistaPreviaPerfil> {
    return this.rpc<VistaPreviaPerfil>('fn_perfil_vista_previa', { p_perfil: perfil }, { get: true });
  }

  aplicarPerfil(perfil: PerfilEmpresa, confirmarSobrescribir: boolean): Promise<ResultadoPerfil> {
    return this.rpc<ResultadoPerfil>('fn_perfil_aplicar', { p_perfil: perfil, p_confirmar_sobrescribir: confirmarSobrescribir });
  }

  // ── Catálogos de apoyo (acotados) ─────────────────────────────────────

  async regimenesFiscales(): Promise<RegimenFiscalOpcion[]> {
    const { data, error } = await this.esquema.from('regimen_fiscal').select(COLUMNAS_REGIMEN).eq('activo', true).order('clave').limit(200);
    if (error) throw error;
    return (data ?? []) as RegimenFiscalOpcion[];
  }

  async usosCfdi(): Promise<UsoCfdiOpcion[]> {
    const { data, error } = await this.esquema.from('uso_cfdi').select(COLUMNAS_USO).eq('activo', true).order('clave').limit(100);
    if (error) throw error;
    return (data ?? []) as UsoCfdiOpcion[];
  }

  /** Usuarios vigentes de la empresa (responsable / vendedor). RLS de
   *  seguridad.usuario ya limita a la empresa en sesión. Acotado a 500. */
  async usuariosVigentes(incluirIds: number[] = []): Promise<UsuarioOpcion[]> {
    const hoy = fechaLocalISO(); // 91.4.3.12 (H-03)
    const ids = incluirIds.filter((i) => Number.isFinite(i));
    let q = this.sb.schema('seguridad').from('usuario').select('id,nombre_usuario,nombre,apellido_paterno');
    q = ids.length
      ? q.or(`and(activo.eq.true,fecha_fin_vigencia.gte.${hoy}),id.in.(${ids.join(',')})`)
      : q.eq('activo', true).gte('fecha_fin_vigencia', hoy);
    const { data, error } = await q.order('nombre').limit(500);
    if (error) throw error;
    return ((data ?? []) as { id: number; nombre_usuario: string; nombre: string | null; apellido_paterno: string | null }[]).map((u) => ({
      id: u.id,
      nombre: [u.nombre, u.apellido_paterno].filter(Boolean).join(' ') || u.nombre_usuario,
    }));
  }

  /** Nombres de usuarios por id (autores de notas). Acotado a los ids pedidos. */
  async nombresUsuarios(ids: number[]): Promise<Map<number, string>> {
    const unicos = [...new Set(ids.filter((i) => Number.isFinite(i)))].slice(0, 200);
    const mapa = new Map<number, string>();
    if (!unicos.length) return mapa;
    const { data, error } = await this.sb
      .schema('seguridad')
      .from('usuario')
      .select('id,nombre_usuario,nombre,apellido_paterno')
      .in('id', unicos);
    if (error) throw error;
    for (const u of (data ?? []) as { id: number; nombre_usuario: string; nombre: string | null; apellido_paterno: string | null }[]) {
      mapa.set(u.id, [u.nombre, u.apellido_paterno].filter(Boolean).join(' ') || u.nombre_usuario);
    }
    return mapa;
  }

  /** Listas de precio (solo con licencia de Ventas/Inventario: D-41). */
  async listasPrecio(): Promise<{ id: number; nombre: string }[]> {
    const { data, error } = await this.sb.schema('inventario').from('tipo_lista_precio').select('id,nombre').eq('activo', true).order('nombre').limit(200);
    if (error) throw error;
    return (data ?? []) as { id: number; nombre: string }[];
  }

  // ── Documentos (Mandato 91.4.3.4 · script 142) ─────────────────────────────

  /** `fn_documentos_buscar` — solo metadatos de la página pedida + conteo real. Nunca descarga archivos. */
  documentosBuscar(
    clienteId: number,
    filtros: { texto: string; tipo: TipoDocumento | null },
    orden: OrdenDocumentos,
    descendente: boolean,
    desde: number,
    cantidad: number,
    signal?: AbortSignal,
  ): Promise<PaginaDocumentos> {
    return this.rpc<PaginaDocumentos>(
      'fn_documentos_buscar',
      {
        p_cliente_id: clienteId,
        // GET: supabase-js convierte null en el texto «null»; los filtros vacíos se OMITEN (el servidor usa su valor por omisión).
        p_texto: filtros.texto.trim() || undefined,
        p_tipo: filtros.tipo ?? undefined,
        p_orden: orden,
        p_descendente: descendente,
        p_desde: Math.max(0, desde),
        p_cantidad: Math.min(100, Math.max(1, cantidad)),
      },
      { get: true, signal },
    );
  }

  /** Enlace firmado de corta duración, creado bajo demanda (solo documentos disponibles de la empresa). */
  async documentoEnlace(id: number, descargar: boolean): Promise<{ url: string; nombre: string; tipo: string }> {
    const acceso = await this.rpc<{ bucket: string; ruta: string; nombre_archivo: string; tipo_mime: string }>('fn_documento_acceso', { p_id: id });
    const { data, error } = await this.sb.storage
      .from(acceso.bucket)
      .createSignedUrl(acceso.ruta, SEGUNDOS_ENLACE_DOCUMENTO, descargar ? { download: acceso.nombre_archivo } : undefined);
    if (error || !data?.signedUrl) throw error ?? new Error('DOCUMENTO_NO_DISPONIBLE');
    return { url: data.signedUrl, nombre: acceso.nombre_archivo, tipo: acceso.tipo_mime };
  }

  /** Paso 1: reserva el registro en cuarentena (idempotente con la clave de operación). */
  documentoPreparar(
    clienteId: number,
    archivo: { nombre: string; tipo: string; tamano: number },
    datos: { categoria: string | null; descripcion: string | null },
    claveOperacion: string,
  ): Promise<DocumentoPreparado> {
    return this.rpc<DocumentoPreparado>('fn_documento_preparar', {
      p_cliente_id: clienteId,
      p_nombre_archivo: archivo.nombre,
      p_tipo_mime: archivo.tipo,
      p_tamano_bytes: archivo.tamano,
      p_categoria: datos.categoria,
      p_descripcion: datos.descripcion,
      p_clave_operacion: claveOperacion,
    });
  }

  /** Paso 2: sube el archivo a la ruta que asignó el servidor con progreso REAL (bytes enviados del navegador).
   *  Sin sobrescritura: si el archivo ya llegó en un intento anterior, el servidor responde «ya existe» y se continúa. */
  async documentoSubir(bucket: string, ruta: string, archivo: File, progreso: (enviados: number, total: number) => void, signal?: AbortSignal): Promise<void> {
    const { data } = await this.sb.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error('SIN_SESION');
    const url = `${this.supabase.conexion.supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${ruta.split('/').map(encodeURIComponent).join('/')}`;
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.setRequestHeader('apikey', this.supabase.conexion.supabaseKey);
      xhr.setRequestHeader('x-upsert', 'false');
      xhr.setRequestHeader('Content-Type', archivo.type);
      xhr.setRequestHeader('cache-control', 'max-age=3600');
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) progreso(e.loaded, e.total);
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) return resolve();
        // 409 = el objeto ya existe (reintento de una carga que sí llegó): se sigue a la validación.
        if (xhr.status === 409 || /already exists|Duplicate/i.test(xhr.responseText)) return resolve();
        reject(new Error(xhr.status === 413 ? 'TAMANO_INVALIDO' : xhr.status === 403 ? 'SIN_PERMISO' : 'Error al cargar el archivo.'));
      };
      xhr.onerror = () => reject(new Error('Failed to fetch'));
      xhr.onabort = () => reject(new Error('aborted'));
      signal?.addEventListener('abort', () => xhr.abort(), { once: true });
      xhr.send(archivo);
    });
  }

  /** Paso 3: el servidor valida el contenido real; solo si aprueba el documento pasa a «disponible». */
  async documentoValidar(id: number): Promise<ResultadoValidacionDocumento> {
    const { data, error } = await this.sb.functions.invoke(FUNCION_VALIDAR_DOCUMENTO, { body: { documento_id: id } });
    if (error) {
      // FunctionsHttpError: el cuerpo trae { ok:false, motivo: CODIGO } controlado.
      const ctx = (error as { context?: Response }).context;
      let codigo: string | null = null;
      try {
        codigo = ctx ? ((await ctx.json()) as { motivo?: string })?.motivo ?? null : null;
      } catch {
        codigo = null;
      }
      throw new Error(codigo || error.message || 'No se pudo validar el archivo.');
    }
    return data as ResultadoValidacionDocumento;
  }

  /** Mandato 91.4.3.5 (146) — uso y capacidad de la empresa en sesión (contador del servidor; sin recorrer archivos). */
  almacenamientoResumen(signal?: AbortSignal): Promise<ResumenAlmacenamiento> {
    return this.rpc<ResumenAlmacenamiento>('fn_almacenamiento_resumen', {}, { get: true, signal });
  }

  /** Eliminación en dos pasos: marca → retira el archivo → confirma. Si se interrumpe, repetir la acción la completa. */
  async documentoEliminar(id: number): Promise<void> {
    const r = await this.rpc<{ estado: string; bucket?: string; ruta?: string; sin_cambios?: boolean }>('fn_documento_eliminar_iniciar', { p_id: id });
    if (r.estado === 'eliminado') return;
    if (r.bucket && r.ruta) {
      const { error } = await this.sb.storage.from(r.bucket).remove([r.ruta]);
      if (error) throw error;
    }
    await this.rpc('fn_documento_eliminar_confirmar', { p_id: id });
  }
}
