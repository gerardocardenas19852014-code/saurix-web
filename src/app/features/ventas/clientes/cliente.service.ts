import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { DataClientService } from '../../../core/services/data-client.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { ToastService } from '../../../shared/services/toast.service';
import { Cliente, NOMBRE_CLIENTE_GENERICO, RFC_GENERICO } from './cliente.model';

/**
 * Siembra/obtiene el contacto fijo "Público en General" (RFC genérico) que
 * usan las ventas simples/sin cliente real. Se identifica SIEMPRE por el
 * indicador real `esGenerico: true` (nunca por nombre ni por RFC: el RFC
 * genérico XAXX010101000 lo pueden compartir otros clientes legítimamente).
 *
 * Mandato 90.5 (Bloque A.2) — operación segura ante concurrencia:
 * - Dentro de la misma pestaña, llamadas simultáneas (Cobro + Cotizaciones,
 *   doble apertura) comparten la MISMA promesa en vuelo: una sola lectura
 *   y, si hace falta, un solo alta.
 * - Entre pestañas/usuarios distintos, la garantía de "uno solo por
 *   empresa" la da el índice único parcial propuesto
 *   `cliente_generico_por_empresa_uk (empresa_id) WHERE es_generico`
 *   (SQL del Mandato 90.5, pendiente de autorización). Si al dar de alta
 *   otro usuario ya lo creó, el alta falla por ese índice y aquí se vuelve
 *   a leer el genérico existente: ambos obtienen el mismo id y ninguno ve
 *   un error. Sin el índice todavía aplicado, el comportamiento es el de
 *   siempre (compatible con la versión publicada).
 * - Aislamiento: la lectura y el alta pasan por RLS (`solo_mi_empresa`, y
 *   `empresa_id` toma su valor por defecto `privado.empresa_actual_id()`),
 *   así que nunca se lee ni se crea el genérico de otra empresa.
 * - Si existe pero está inactivo se devuelve igual (preferencia: activo),
 *   para no intentar crear un segundo que el índice rechazaría.
 */
@Injectable({ providedIn: 'root' })
export class ClienteService {
  private readonly data = inject(DataClientService);
  private readonly toast = inject(ToastService);
  private readonly sb = inject(SupabaseService).cliente;

  private enCurso: Promise<Cliente> | null = null;

  obtenerOCrearGenerico(): Promise<Cliente> {
    if (!this.enCurso) {
      this.enCurso = this.resolverGenerico().finally(() => {
        this.enCurso = null;
      });
    }
    return this.enCurso;
  }

  /** Lectura acotada (máx. 5 filas, filtrada en servidor por esGenerico):
   *  nunca descarga el catálogo de clientes. */
  private async buscarGenerico(): Promise<Cliente | null> {
    const { filas } = await firstValueFrom(
      this.data.listarPagina<Cliente>('Cliente', { esGenerico: true }, 0, 5, { columna: 'id' }, { conteo: 'ninguno' }),
    );
    const genericos = filas.filter((c) => c.esGenerico);
    return genericos.find((c) => c.activo !== false) ?? genericos[0] ?? null;
  }

  private async resolverGenerico(): Promise<Cliente> {
    // Mandato 90.6 (B2): con la RPC, obtener-o-crear ocurre en el servidor
    // con ON CONFLICT DO NOTHING sobre el índice único: dos usuarios que abren
    // Cobro a la vez reciben el mismo id y nunca hay error de unicidad.
    if (FUNCIONES_SERVIDOR.clienteGenericoRpc) {
      const { data, error } = await this.sb.schema('ventas').rpc('fn_cliente_generico_obtener');
      if (error) {
        this.toast.error('No se pudo preparar el cliente "Público en General". Intenta de nuevo.');
        throw error;
      }
      return firstValueFrom(this.data.getById<Cliente>('Cliente', Number(data)));
    }
    const existente = await this.buscarGenerico();
    if (existente) return existente;

    try {
      return await firstValueFrom(
        this.data.alta<Cliente>(
          'Cliente',
          {
            nombre: NOMBRE_CLIENTE_GENERICO,
            rfc: RFC_GENERICO,
            esExtranjero: false,
            regimenFiscalClave: '616',
            pais: 'México',
            codigoPostal: null,
            colonia: null,
            calle: null,
            numeroExterior: null,
            numeroInterior: null,
            estado: null,
            municipio: null,
            localidad: null,
            correo: null,
            telefono: null,
            listaPrecioPredeterminadaId: null,
            esGenerico: true,
            activo: true,
          },
          // Silencioso: si otro usuario lo creó en el mismo instante, el
          // índice único rechaza este alta y NO debe verse un error.
          { silencioso: true },
        ),
      );
    } catch (error) {
      const ganador = await this.buscarGenerico();
      if (ganador) return ganador;
      this.toast.error('No se pudo preparar el cliente "Público en General". Intenta de nuevo.');
      throw error;
    }
  }
}
