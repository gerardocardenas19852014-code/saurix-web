import { Observable, map } from 'rxjs';

/**
 * Contrato único para acceder a los datos de cualquier entidad del sistema,
 * usando siempre la misma convención lógica que los servicios REST de
 * PlataformaSaurix: una "entidad" (coincide con el nombre del Controller
 * en el backend, p.ej. 'Usuario', 'Proyecto', 'MovimientoPresupuesto') y
 * una acción {GetList, GetById, Alta, Modificacion, Baja}.
 *
 * HOY la implementación activa (ver app.config.ts) es `SupabaseDataClientService`.
 *
 * CUANDO se conecte PlataformaSaurix (.NET) de verdad, existe ya
 * `HttpDataClientService`, que llama a los mismos endpoints
 * /api/{Entidad}/{Accion} que consume hoy el backend real. El cambio para
 * activarla es UNA sola línea en `app.config.ts` (el `provide` de esta
 * clase) — ningún componente ni pantalla necesita tocarse, porque todos
 * dependen únicamente de este contrato, nunca de la implementación.
 */
/**
 * Valor de filtro para un rango (columnas de fecha/número): "columna >= gte"
 * y/o "columna <= lte". Pensado para acotar tablas que crecen sin límite
 * (bitácora, movimientos, historiales) a una ventana de tiempo en vez de
 * traer la tabla completa — ver SupabaseDataClientService.listar().
 */
export interface FiltroRango {
  gte?: string | number;
  lte?: string | number;
}

/** Valor de filtro para "esta columna está vacía" (NULL) — un valor simple
 *  de `null` en el filtro se interpreta como "sin filtro" (ver list()), así
 *  que para de verdad pedir "columna IS NULL" (p.ej. Ticket.sprintId vacío =
 *  el backlog sin asignar a ningún sprint) hace falta este marcador. */
export interface FiltroNulo {
  esNulo: true;
}

/** Valor especial de filtro para "busca este texto en cualquiera de estas
 *  columnas de texto" (OR) — pensado para una sola caja de búsqueda que
 *  cubre varios campos a la vez (p.ej. Usuario: usuario/nombre/apellidos/
 *  correo), sin tener que traer la tabla completa para filtrarla en
 *  Angular. `columnas` son claves reales de la entidad (se valida igual
 *  que cualquier otro filtro: una clave que no exista se ignora). Se pasa
 *  bajo la clave reservada FILTRO_BUSQUEDA (ver abajo), nunca como el
 *  valor de una columna normal. */
export interface FiltroBusqueda {
  columnas: string[];
  texto: string;
}

/** Clave reservada para un FiltroBusqueda dentro del objeto de filtro de
 *  list()/listarPagina() — empieza con '_' para no poder coincidir nunca
 *  con el nombre camelCase de una columna real. */
export const FILTRO_BUSQUEDA = '_busqueda';

/** Clave reservada (Mandato 90.5) para "cumple CUALQUIERA de estas listas"
 *  — un OR entre condiciones IN de varias columnas numéricas, p.ej.
 *  `{ [FILTRO_O_EN]: { clienteId: [1,2], ventaId: [7] } }` =
 *  `cliente_id IN (1,2) OR venta_id IN (7)`. Pensado para resolver en el
 *  servidor una búsqueda que primero encontró ids candidatos en otras
 *  tablas (p.ej. Cuentas por cobrar: por nombre de cliente o por folio de
 *  venta) sin traer la tabla principal completa. Solo acepta números; las
 *  columnas que la entidad no tiene se descartan; si TODAS las listas
 *  quedan vacías el filtro no puede coincidir con nada. */
export const FILTRO_O_EN = '_oEn';

/** Resultado de listarPagina(): la página pedida + el total real que hay
 *  (filtrado, antes de recortar a la página) — para poder mostrar "mostrando
 *  X de Y" y decidir si todavía hay más por cargar. */
export interface ResultadoPagina<T> {
  filas: T[];
  total: number;
}

/** Orden opcional para listarPagina() — `columna` debe ser un campo real de
 *  la entidad (en IndexedDB/Http, la clave camelCase del objeto; en
 *  Supabase, cualquier clave conocida del esquema de esa entidad: ver
 *  definicionTabla().columnas en supabase-esquema.ts, que ya funciona como
 *  whitelist — una columna que la entidad no tiene simplemente se ignora,
 *  nunca se manda tal cual a SQL). Sin `orden`, se mantiene el
 *  comportamiento de siempre (orden por `id`). */
export interface OrdenPagina {
  columna: string;
  direccion?: 'asc' | 'desc';
}

/** Opciones adicionales (opcionales) para listarPagina().
 *  `columnas`: claves camelCase que la pantalla realmente necesita — en
 *  Supabase se traduce a un SELECT explícito (whitelist contra el esquema
 *  conocido de la entidad, igual que filtros y orden; `id` se agrega
 *  siempre). Sin este campo, o si ninguna clave es válida, se mantiene
 *  `select('*')` de siempre. Implementaciones que no lo soporten (Http)
 *  simplemente lo ignoran y devuelven el registro completo — un superconjunto,
 *  nunca menos datos de los pedidos. Mandato 90.4. */
export interface OpcionesListado {
  columnas?: string[];
  /** Mandato 90.5: 'ninguno' omite el `count` exacto (más barato cuando
   *  solo importa si hay filas, ver existe()); en ese caso `total` NO es el
   *  total real — es solo la cantidad de filas devueltas. Por defecto
   *  'exacto' (comportamiento de siempre). */
  conteo?: 'exacto' | 'ninguno';
}

/** Opciones para alta() — ver el comentario de ese método. */
export interface OpcionesEscritura {
  silencioso?: boolean;
}

export abstract class DataClientService {
  /**
   * Lista de registros de una entidad, con filtro opcional.
   * Cada clave del filtro admite: un valor simple (coincidencia parcial en
   * campos de texto, exacta en el resto), un arreglo ("está en esta
   * lista" / IN), o un `FiltroRango` ({gte, lte} — útil para acotar una
   * tabla grande a un rango de fechas en vez de traerla completa).
   */
  abstract list<T>(entidad: string, filtro?: Record<string, unknown>): Observable<T[]>;

  /** Un registro por id. */
  abstract getById<T>(entidad: string, id: number): Observable<T>;

  /** Alta de un registro nuevo. Devuelve el registro creado (con su id asignado).
   *  `opciones.silencioso`: SOLO para escrituras secundarias que la app dispara
   *  por su cuenta, nunca iniciadas directamente por el usuario (hoy, el
   *  registro de auditoría en Bitácora — ver BitacoraService.registrar()). Si
   *  falla, el error se sigue propagando igual (la pantalla puede reaccionar,
   *  queda en consola) — lo único que cambia es que NO se muestra el toast
   *  rojo de error, para no interrumpir al usuario por algo que él no pidió.
   *  Ninguna escritura real del usuario (Guardar producto, etc.) debe pasar
   *  esto: para esas, un fallo SIEMPRE debe avisarse. */
  abstract alta<T>(entidad: string, dto: Partial<T>, opciones?: OpcionesEscritura): Observable<T>;

  /** Modificación de un registro existente (debe incluir `id`). Devuelve el registro actualizado. */
  abstract modificacion<T>(entidad: string, dto: Partial<T> & { id: number }): Observable<T>;

  /** Baja (eliminación) de un registro por id. */
  abstract baja(entidad: string, id: number): Observable<void>;

  /**
   * Como `list()`, pero trayendo solo una página (orden por `id`) en vez de
   * la tabla filtrada completa — pensado para catálogos que pueden crecer
   * mucho dentro de un mismo alcance (p.ej. Ticket de un solo proyecto con
   * decenas de miles de filas: ahí ni acotar por fecha ni por "activo"
   * alcanza para evitar traer todo de un jalón). `total` es la cantidad real
   * de filas que cumplen el filtro (sin recortar), para poder mostrar
   * "mostrando X de Y" y un "cargar más" que sepa cuándo ya no hay más.
   */
  abstract listarPagina<T>(
    entidad: string,
    filtro: Record<string, unknown> | undefined,
    desde: number,
    cantidad: number,
    orden?: OrdenPagina,
    opciones?: OpcionesListado,
  ): Observable<ResultadoPagina<T>>;

  /** Mandato 90.5 — "¿existe al menos un registro que cumpla el filtro?"
   *  sin descargar registros: pide 1 sola fila, solo su `id`, sin conteo.
   *  Pensado para validar dependencias antes de eliminar (antes se hacía
   *  con list(), que descargaba TODAS las filas dependientes completas). */
  existe(entidad: string, filtro: Record<string, unknown>): Observable<boolean> {
    return this.listarPagina<{ id: number }>(entidad, filtro, 0, 1, undefined, { columnas: ['id'], conteo: 'ninguno' }).pipe(
      map(({ filas }) => filas.length > 0),
    );
  }

  /**
   * Mandato 90.5 — como list(), pero pidiendo SOLO las columnas indicadas
   * (SELECT explícito) y en páginas de 1000 vía listarPagina(): la primera
   * trae el `count` exacto y las siguientes se piden en paralelo con un tope
   * de 6 a la vez (mismo criterio que SupabaseDataClientService.listar()).
   * Pensado para vistas que todavía necesitan todas las filas de un
   * alcance (p.ej. el Gantt de un proyecto) pero no sus columnas pesadas
   * (descripción, solución, foto…). No sustituye a la paginación: para
   * listados de catálogo se usa listarPagina() directamente.
   */
  listarColumnas<T>(entidad: string, filtro: Record<string, unknown> | undefined, columnas: string[]): Observable<T[]> {
    const LOTE = 1000;
    const CONCURRENCIA = 6;
    const orden: OrdenPagina = { columna: 'id' };
    const pagina = (desde: number) =>
      new Promise<ResultadoPagina<T>>((resolve, reject) =>
        this.listarPagina<T>(entidad, filtro, desde, LOTE, orden, { columnas }).subscribe({ next: resolve, error: reject }),
      );
    return new Observable<T[]>((suscriptor) => {
      let cancelado = false;
      (async () => {
        const primera = await pagina(0);
        const filas: T[] = [...primera.filas];
        const desdes: number[] = [];
        for (let d = primera.filas.length; d < primera.total; d += LOTE) desdes.push(d);
        let siguiente = 0;
        const resultados: T[][] = new Array(desdes.length);
        const trabajador = async () => {
          while (!cancelado && siguiente < desdes.length) {
            const i = siguiente++;
            resultados[i] = (await pagina(desdes[i])).filas;
          }
        };
        await Promise.all(Array.from({ length: Math.min(CONCURRENCIA, desdes.length) }, trabajador));
        for (const r of resultados) if (r) filas.push(...r);
        return filas;
      })().then(
        (filas) => {
          if (cancelado) return;
          suscriptor.next(filas);
          suscriptor.complete();
        },
        (e) => !cancelado && suscriptor.error(e),
      );
      return () => {
        cancelado = true;
      };
    });
  }

  /**
   * Mandato 90.5 — registros cuyo `campo` está en `ids`, partiendo la lista
   * de ids en grupos de 300 (una condición IN con miles de ids rompe el
   * límite de longitud de URL de PostgREST) y pidiendo solo `columnas`
   * (vacío = todas). Grupos en paralelo con tope de 3.
   */
  listarPorIds<T>(entidad: string, campo: string, ids: number[], columnas: string[] = [], filtroExtra: Record<string, unknown> = {}): Observable<T[]> {
    const GRUPO = 300;
    const unicos = [...new Set(ids)];
    const grupos: number[][] = [];
    for (let i = 0; i < unicos.length; i += GRUPO) grupos.push(unicos.slice(i, i + GRUPO));
    return new Observable<T[]>((suscriptor) => {
      let cancelado = false;
      (async () => {
        const resultados: T[][] = new Array(grupos.length);
        let siguiente = 0;
        const trabajador = async () => {
          while (!cancelado && siguiente < grupos.length) {
            const i = siguiente++;
            resultados[i] = await new Promise<T[]>((resolve, reject) =>
              this.listarColumnas<T>(entidad, { ...filtroExtra, [campo]: grupos[i] }, columnas).subscribe({ next: resolve, error: reject }),
            );
          }
        };
        await Promise.all(Array.from({ length: Math.min(3, grupos.length) }, trabajador));
        return resultados.flat();
      })().then(
        (filas) => {
          if (cancelado) return;
          suscriptor.next(filas);
          suscriptor.complete();
        },
        (e) => !cancelado && suscriptor.error(e),
      );
      return () => {
        cancelado = true;
      };
    });
  }

  /** Mandato 90.5 — conteo exacto en el servidor sin descargar registros
   *  (1 fila de `id` + `count` exacto). Para cuando sí hay que mostrar la
   *  cantidad (p.ej. "3 productos usan esta categoría"). */
  contar(entidad: string, filtro: Record<string, unknown>): Observable<number> {
    return this.listarPagina<{ id: number }>(entidad, filtro, 0, 1, undefined, { columnas: ['id'] }).pipe(
      map(({ total }) => total),
    );
  }
}
