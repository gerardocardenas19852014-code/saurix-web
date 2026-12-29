import { ApplicationConfig, LOCALE_ID, inject, isDevMode, provideAppInitializer, provideZonelessChangeDetection } from '@angular/core';
import { provideRouter, withNavigationErrorHandler } from '@angular/router';
import { capturaEnCurso, versionDesactualizada } from './core/utils/estado-version.util';
import { entornoNavegador, esErrorDeVersion, recargarSiVersionAnterior } from './core/utils/recarga-version.util';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideServiceWorker } from '@angular/service-worker';
import { errorInterceptor } from './core/interceptors/error.interceptor';
import { DataClientService } from './core/services/data-client.service';
import { SupabaseDataClientService } from './core/services/supabase-data-client.service';
import { SeedService } from './core/services/seed.service';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    // La app y su audiencia son de habla hispana (México) — con esto los pipes
    // `date`/`number`/`currency` usan esa localización por defecto en toda la
    // app (nombres de mes en español, etc.), y coincide con la localización
    // registrada en main.ts para los DatePipe instanciados a mano.
    { provide: LOCALE_ID, useValue: 'es-MX' },
    // N-08 (91.4.3.13): una pestaña con la versión anterior recarga la ruta pedida si su fragmento ya no existe.
    provideRouter(
      routes,
      withNavigationErrorHandler((e) => {
        if (!esErrorDeVersion(e.error)) return;
        // 034: con una captura en curso no se recarga solo; la pantalla sigue ahí y se muestra el aviso.
        if (capturaEnCurso() || !recargarSiVersionAnterior(e.error, e.url, entornoNavegador())) versionDesactualizada.set(true);
      }),
    ),
    provideHttpClient(withFetch(), withInterceptors([errorInterceptor])),

    // ── Fuente de datos activa ──────────────────────────────────────────
    // Base de datos en la nube (Supabase), compartida entre dispositivos,
    // con login de Supabase Auth. Ningún componente cambia: todos dependen
    // solo de DataClientService.
    { provide: DataClientService, useClass: SupabaseDataClientService },

    // Restaura la sesión guardada antes de que arranque la app.
    provideAppInitializer(() => inject(SeedService).ejecutar()),

    // PWA: service worker de solo caché de app shell/estáticos (sin manejo de
    // push todavía — eso queda pendiente, ver claude/esquema-tablas-saurix.md).
    // Deshabilitado en `ng serve` (isDevMode()) porque solo existe en builds de
    // producción (`ng build`); registrarlo también se retrasa 'registerWhenStable:30000'
    // para no competir con la carga inicial de la app.
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
