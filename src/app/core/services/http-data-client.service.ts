import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { DataClientService, ResultadoPagina, OrdenPagina, OpcionesEscritura, OpcionesListado } from './data-client.service';

/**
 * Implementación FUTURA: llama a los endpoints reales de PlataformaSaurix
 * (.NET), con la convención /api/{Entidad}/{Accion}. Hoy no está activa
 * (ver `app.config.ts`) — cuando el backend esté listo, basta con cambiar
 * el `provide` de `DataClientService` para que apunte a esta clase en vez
 * de `SupabaseDataClientService`. Ningún componente cambia.
 */
@Injectable({ providedIn: 'root' })
export class HttpDataClientService extends DataClientService {
  private readonly http = inject(HttpClient);

  private url(entidad: string): string {
    return `${environment.apiUrl}/api/${entidad}`;
  }

  override list<T>(entidad: string, filtro?: Record<string, unknown>): Observable<T[]> {
    let params = new HttpParams();
    if (filtro) {
      for (const [clave, valor] of Object.entries(filtro)) {
        if (valor !== null && valor !== undefined && valor !== '') {
          params = params.set(clave, String(valor));
        }
      }
    }
    return this.http.get<T[]>(`${this.url(entidad)}/GetList`, { params });
  }

  override getById<T>(entidad: string, id: number): Observable<T> {
    return this.http.get<T>(`${this.url(entidad)}/GetById`, { params: { id } });
  }

  override alta<T>(entidad: string, dto: Partial<T>, _opciones?: OpcionesEscritura): Observable<T> {
    // _opciones (silencioso): sin uso aquí — esta implementación (.NET,
    // todavía no activa, ver app.config.ts) no muestra toasts de error por
    // su cuenta, a diferencia de SupabaseDataClientService.
    return this.http.post<T>(`${this.url(entidad)}/Alta`, dto);
  }

  override modificacion<T>(entidad: string, dto: Partial<T> & { id: number }): Observable<T> {
    return this.http.put<T>(`${this.url(entidad)}/Modificacion`, dto);
  }

  override baja(entidad: string, id: number): Observable<void> {
    return this.http.delete<void>(`${this.url(entidad)}/Baja`, { params: { id } });
  }

  override listarPagina<T>(
    entidad: string,
    filtro: Record<string, unknown> | undefined,
    desde: number,
    cantidad: number,
    orden?: OrdenPagina,
    // OpcionesListado.columnas no aplica a este backend: se ignora y se
    // devuelve el registro completo (superconjunto) — ver data-client.service.ts.
    _opciones?: OpcionesListado,
  ): Observable<ResultadoPagina<T>> {
    let params = new HttpParams().set('desde', desde).set('cantidad', cantidad);
    if (filtro) {
      for (const [clave, valor] of Object.entries(filtro)) {
        if (valor !== null && valor !== undefined && valor !== '') {
          params = params.set(clave, String(valor));
        }
      }
    }
    if (orden) {
      params = params.set('orden', orden.columna).set('direccion', orden.direccion ?? 'asc');
    }
    return this.http.get<ResultadoPagina<T>>(`${this.url(entidad)}/GetListPagina`, { params });
  }
}
