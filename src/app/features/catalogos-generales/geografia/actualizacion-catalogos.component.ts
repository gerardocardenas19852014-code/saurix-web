import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ToastService } from '../../../shared/services/toast.service';
import { AuthService } from '../../../core/services/auth.service';
import { GeografiaApiService } from '../../../shared/geografia/geografia-api.service';
import { mensajeErrorGeo } from '../../../shared/geografia/geografia-errores';
import { FilaAdminGeo, ResultadoCargaIniciar, ResumenValidacion } from '../../../shared/geografia/geografia.models';
import { AnalisisArchivo, DefinicionFuente, FUENTES, analizarArchivo, descargarAsentamientosInegi, enviarPorLotes } from './lector-catalogo';

type Paso = 'archivo' | 'analizado' | 'cargando' | 'validada' | 'aplicando' | 'terminado';
const TAMANO_LOTE = 2000;

/** Resultado final mostrado en el paso 5 (91.4.3 F). */
interface ResultadoImportacion {
  version: number;
  fuente: string;
  procesados: number;
  afectados: number;
  retirados: number;
  errores: number;
  fecha: Date;
  usuario: string;
}

/**
 * Mandato 91.4.3 (Bloque F, D-77) — asistente de 5 pasos: 1 Fuente · 2 Archivo · 3 Validar · 4 Confirmar · 5 Resultado.
 * Mandato 91.4.2 (Bloque M, D-56) — actualización MANUAL y versionada de catálogos oficiales.
 * Flujo: elegir fuente y archivo → análisis local por trozos (SHA-256, formato, vista previa; no se envía
 * nada) → carga por lotes reanudable e idempotente → comparación con la versión vigente → aplicación
 * confirmada (SEPOMEX por estado, cada estado en una transacción) → historial.
 * Sin cron ni descargas automáticas. Solo administradores de Saurix (el servidor lo exige).
 * La fuente SEPOMEX permanece bloqueada en servidor hasta autorizar sus condiciones de uso.
 */
@Component({
  selector: 'app-actualizacion-catalogos',
  standalone: true,
  imports: [FormsModule, DatePipe, DecimalPipe, ConfirmDialogComponent],
  templateUrl: './actualizacion-catalogos.component.html',
  styleUrl: './geografia-admin.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ActualizacionCatalogosComponent implements OnInit, OnDestroy {
  private readonly api = inject(GeografiaApiService);
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);
  protected readonly fuentes = FUENTES;
  /** Versiones registradas (todas las fuentes), para mostrar la versión vigente de la fuente elegida. */
  private readonly versiones = signal<FilaAdminGeo[]>([]);
  protected readonly versionVigente = computed(
    () => this.versiones().find((v) => v['fuente'] === this.fuente().fuente && v.situacion === 'aplicada') ?? null,
  );
  protected readonly resultado = signal<ResultadoImportacion | null>(null);
  protected readonly entendido = signal(false);
  /** Paso visible del asistente (1 a 5). */
  protected readonly pasoActual = computed<number>(() => {
    const p = this.paso();
    if (p === 'terminado') return 5;
    if (p === 'validada' || p === 'aplicando') return 4;
    if (p === 'analizado' || p === 'cargando') return 3;
    return this.archivo() ? 2 : 1;
  });
  protected readonly pasos = ['Fuente', 'Archivo', 'Validar', 'Confirmar', 'Resultado'];

  protected readonly fuente = signal<DefinicionFuente>(FUENTES[0]);
  /** Autorización real de cada fuente según el servidor (no se muestra una fuente como autorizada antes de que lo esté). */
  private readonly autorizacionServidor = signal<Record<string, string>>({});
  protected readonly definicion = computed<DefinicionFuente>(() => this.efectiva(this.fuente()));
  protected efectiva(f: DefinicionFuente): DefinicionFuente {
    if (f.autorizacion !== 'bloqueada' || this.autorizacionServidor()[f.fuente] !== 'autorizada') return f;
    return {
      ...f,
      autorizacion: 'libre',
      licencia:
        'Uso interno autorizado por el propietario (C-08, 19/12/2026). Correos de México proporciona el catálogo en forma gratuita; ' +
        'no se permite su comercialización total o parcial ni su distribución a terceros. Saurix no lo vende ni lo exporta como producto.',
      instrucciones: [
        'Descarga el TXT nacional («T o d o s» · TXT) del portal oficial y selecciónalo aquí.',
        'La validación concilia cada asentamiento postal con INEGI (mismo estado, municipio, nombre y tipo); los ambiguos quedan pendientes de revisión.',
        'Se aplica por estado; puedes pausar y continuar. Repetir el mismo archivo no duplica información.',
      ],
    };
  }
  protected readonly alcance = signal<'nacional' | 'parcial'>('nacional');
  protected readonly fechaOficial = signal('');
  protected readonly archivo = signal<File | null>(null);
  protected readonly paso = signal<Paso>('archivo');
  protected readonly analisis = signal<AnalisisArchivo | null>(null);
  protected readonly progreso = signal(0);
  protected readonly progresoTexto = signal('');
  protected readonly ocupado = signal(false);
  protected readonly version = signal<ResultadoCargaIniciar | null>(null);
  protected readonly resumen = signal<ResumenValidacion | null>(null);
  protected readonly confirmarAplicar = signal(false);
  protected readonly confirmarCancelar = signal(false);
  protected readonly historial = signal<FilaAdminGeo[] | null>(null);
  private cancelado = false;

  ngOnInit(): void {
    document.documentElement.setAttribute('data-wide', 'grid');
    void this.cargarVersiones();
    void this.api.fuentesAutorizacion().then((a) => this.autorizacionServidor.set(a));
  }

  /** Una consulta pequeña (≤ 50 versiones), no un catálogo: solo metadatos de importaciones. */
  private async cargarVersiones(): Promise<void> {
    try {
      const r = await this.api.adminBuscar('version', {}, 'fecha', true, 0, 50);
      this.versiones.set(r.filas);
    } catch {
      this.versiones.set([]);
    }
  }

  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
    this.cancelado = true;
  }

  protected elegirFuente(clave: string): void {
    this.fuente.set(FUENTES.find((f) => f.fuente === clave) ?? FUENTES[0]);
    this.reiniciar();
  }

  protected reiniciar(): void {
    this.resultado.set(null);
    this.entendido.set(false);
    this.archivo.set(null);
    this.analisis.set(null);
    this.version.set(null);
    this.resumen.set(null);
    this.paso.set('archivo');
    this.progreso.set(0);
    this.progresoTexto.set('');
  }

  protected elegirArchivo(ev: Event): void {
    const f = (ev.target as HTMLInputElement).files?.[0] ?? null;
    this.reiniciar();
    this.archivo.set(f);
    // No se importa nada al seleccionar: solo se analiza localmente cuando el usuario lo pide.
  }

  /** 91.4.3.2 (D-83): arma el archivo de asentamientos desde el servicio oficial del INEGI (claves de municipio del
   *  propio catálogo; 32 consultas acotadas) y lo entrega al mismo flujo de análisis → carga → comparación → aplicación. */
  protected async descargarInegiAsen(): Promise<void> {
    if (this.ocupado()) return;
    this.reiniciar();
    this.cancelado = false;
    this.ocupado.set(true);
    try {
      const mx = (await this.api.paises()).find((p) => p.iso2 === 'MX');
      if (!mx) throw new Error('Falta el país México en el catálogo.');
      const municipios: { ent: string; mun: string }[] = [];
      for (const e of await this.api.estados(mx.id)) {
        for (const m of await this.api.municipios(e.id)) if (e.clave && m.clave) municipios.push({ ent: e.clave, mun: m.clave });
      }
      const r = await descargarAsentamientosInegi(
        municipios,
        (h, t) => {
          this.progreso.set(Math.round((h / t) * 100));
          this.progresoTexto.set(`Municipios consultados en INEGI: ${h} de ${t}`);
        },
        () => this.cancelado,
      );
      if (r.fallidos.length) {
        this.toast.error(`No se pudieron consultar ${r.fallidos.length} municipios (p. ej. ${r.fallidos.slice(0, 3).join(', ')}). Reintenta: no se generó el archivo.`);
        return;
      }
      this.archivo.set(r.archivo);
      this.toast.exito(`Archivo generado: ${r.filas.toLocaleString('es-MX')} asentamientos de ${r.municipiosConDatos} municipios. Pulsa «Analizar archivo».`);
    } catch (e) {
      if ((e as Error).message === 'CANCELADO') this.toast.advertencia('Descarga cancelada.');
      else this.toast.error(mensajeErrorGeo(e));
    } finally {
      this.ocupado.set(false);
      this.progresoTexto.set('');
    }
  }

  protected cancelarProceso(): void {
    this.cancelado = true;
  }

  // ── 1. Análisis local (no envía nada) ────────────────────────────────────────────

  protected async analizar(): Promise<void> {
    const f = this.archivo();
    if (!f || this.ocupado()) return;
    this.cancelado = false;
    this.ocupado.set(true);
    this.progreso.set(0);
    this.progresoTexto.set('Calculando SHA-256 y validando formato…');
    try {
      const a = await analizarArchivo(f, this.fuente(), () => this.cancelado, (b) => this.progreso.set(Math.round((b / f.size) * 100)));
      this.analisis.set(a);
      this.paso.set('analizado');
      if (this.porEstado() && a.estados.length && a.estados.length < 32) this.alcance.set('parcial');
    } catch (e) {
      this.toast.error((e as Error).message === 'CANCELADO' ? 'Análisis cancelado.' : 'No se pudo leer el archivo: ' + (e as Error).message);
    } finally {
      this.ocupado.set(false);
    }
  }

  protected analisisValido(): boolean {
    const a = this.analisis();
    return !!a && a.filas > 0 && a.totalErrores === 0 && a.columnasFaltantes.length === 0;
  }

  // ── 2. Carga por lotes (reanudable) y comparación ────────────────────────────────

  protected async cargar(): Promise<void> {
    const f = this.archivo();
    const a = this.analisis();
    const def = this.fuente();
    if (!f || !a || !this.analisisValido() || this.ocupado()) return;
    this.cancelado = false;
    this.ocupado.set(true);
    try {
      const v = await this.api.cargaIniciar({
        fuente: def.fuente,
        descripcion: `${def.organismo} · ${f.name}`,
        url_fuente: def.url,
        fecha_oficial: this.fechaOficial() || null,
        archivo_nombre: f.name,
        sha256: a.sha256,
        codificacion: def.codificacion,
        alcance: this.alcance(),
        registros_archivo: a.filas,
      });
      this.version.set(v);
      if (v.estado === 'aplicada') {
        this.toast.info('Este mismo archivo (SHA-256) ya fue aplicado: no hay nada que importar.');
        this.paso.set('terminado');
        return;
      }
      if (v.estado === 'cargando') {
        this.paso.set('cargando');
        let enviados = v.registros_cargados;
        this.progreso.set(Math.round((enviados / a.filas) * 100));
        this.progresoTexto.set(v.repetida && enviados ? `Reanudando: ${enviados} filas ya estaban en el servidor.` : 'Enviando lotes…');
        await enviarPorLotes(
          f, def, TAMANO_LOTE,
          async (desde, filas) => {
            const r = await this.api.cargaLote(v.id, desde, filas);
            enviados = r.registros_cargados;
            this.progreso.set(Math.round((enviados / a.filas) * 100));
            this.progresoTexto.set(`${enviados.toLocaleString('es-MX')} de ${a.filas.toLocaleString('es-MX')} filas en el servidor`);
          },
          v.registros_cargados,
          () => this.cancelado,
        );
      }
      this.progresoTexto.set('Comparando con el catálogo vigente…');
      const val = await this.api.cargaValidar(v.id);
      this.resumen.set(val.resumen);
      this.paso.set('validada');
    } catch (e) {
      if ((e as Error).message === 'CANCELADO') this.toast.advertencia('Carga pausada. Vuelve a seleccionar el mismo archivo para reanudar (no se duplican filas).');
      else this.toast.error(mensajeErrorGeo(e));
    } finally {
      this.ocupado.set(false);
    }
  }

  // ── 3. Aplicación confirmada ─────────────────────────────────────────────────────

  /** 91.4.3.1 (H): cada unidad es atómica e idempotente; ante un fallo transitorio (p. ej. tiempo límite)
   *  se reintenta hasta 2 veces antes de pausar. Los errores de permisos o de datos no se reintentan. */
  private async aplicarUnidadConReintento(versionId: number, unidad: string) {
    for (let intento = 0; ; intento++) {
      try {
        return await this.api.cargaAplicar(versionId, unidad);
      } catch (e) {
        const msg = `${(e as { code?: string }).code ?? ''} ${(e as Error).message ?? ''}`;
        const transitorio = /57014|timeout|fetch|network|503|502|504|PGRST00/i.test(msg) && !/42501|SIN_PERMISO/.test(msg);
        if (!transitorio || intento >= 2 || this.cancelado) throw e;
        this.progresoTexto.set(`Reintentando el bloque ${unidad} (${intento + 1}/2)…`);
        await new Promise((r) => setTimeout(r, 1500 * (intento + 1)));
      }
    }
  }

  protected async aplicar(): Promise<void> {
    this.confirmarAplicar.set(false);
    const v = this.version();
    if (!v || this.ocupado()) return;
    this.cancelado = false;
    this.ocupado.set(true);
    this.paso.set('aplicando');
    try {
      let r = await this.api.cargaAplicar(v.id, null);
      let afectados = r.afectados ?? 0;
      if (r.estado !== 'aplicada' && r.pendientes) {
        // SEPOMEX: un estado por llamada; INEGI_LOC: bloques de ≤ 2 000 filas (91.4.3). Cada unidad es atómica,
        // cabe en el tiempo límite de la API y no se repite si se reanuda.
        const total = r.pendientes.length;
        let hechos = 0;
        for (const e of r.pendientes) {
          if (this.cancelado) throw new Error('CANCELADO');
          const u = await this.aplicarUnidadConReintento(v.id, e);
          afectados += u.afectados ?? 0;
          hechos++;
          this.progreso.set(Math.round((hechos / total) * 100));
          this.progresoTexto.set(`Bloques aplicados: ${hechos} de ${total}`);
        }
        r = await this.api.cargaAplicar(v.id, null);
      }
      this.api.invalidarCache();
      // 91.4.3.1: totales de la VERSIÓN completa (incluye lo aplicado antes de una pausa o interrupción),
      // no solo lo de esta sesión.
      const res = this.resumen();
      const afectadosVersion = res ? (res.nuevos ?? 0) + (res.cambios_nombre ?? 0) + (res.reactivados ?? 0) : afectados;
      this.resultado.set({
        version: v.id,
        fuente: this.fuente().nombre,
        procesados: res?.filas ?? this.analisis()?.filas ?? 0,
        afectados: r.estado === 'aplicada' ? Math.max(afectadosVersion, afectados) : afectados,
        retirados: r.retirados ?? 0,
        errores: this.resumen()?.errores ?? 0,
        fecha: new Date(),
        usuario: this.auth.usuarioActual()?.nombreUsuario ?? '',
      });
      void this.cargarVersiones();
    void this.api.fuentesAutorizacion().then((a) => this.autorizacionServidor.set(a));
      this.toast.exito(`Versión #${v.id} aplicada.`);
      this.paso.set('terminado');
    } catch (e) {
      if ((e as Error).message === 'CANCELADO') {
        this.toast.advertencia('Aplicación pausada. Los bloques ya aplicados quedan completos; pulsa Aplicar para continuar con los pendientes.');
        this.paso.set('validada');
      } else {
        this.toast.error(mensajeErrorGeo(e));
        this.paso.set('validada');
      }
    } finally {
      this.ocupado.set(false);
    }
  }

  protected async cancelarVersion(): Promise<void> {
    this.confirmarCancelar.set(false);
    const v = this.version();
    if (!v) return;
    try {
      await this.api.cargaCancelar(v.id);
      this.toast.exito('Versión cancelada; no se modificó el catálogo.');
      this.reiniciar();
    } catch (e) {
      this.toast.error(mensajeErrorGeo(e));
    }
  }

  // ── Historial ────────────────────────────────────────────────────────────────────

  protected async verHistorial(): Promise<void> {
    try {
      const r = await this.api.adminBuscar('version', {}, 'fecha', true, 0, 50);
      this.historial.set(r.filas);
    } catch (e) {
      this.toast.error(mensajeErrorGeo(e));
    }
  }

  /** Fuentes que se aplican por estado y admiten alcance parcial. */
  protected porEstado(): boolean {
    return this.fuente().fuente === 'SEPOMEX_CP' || this.fuente().fuente === 'INEGI_LOC';
  }

  protected columnasVista(): string[] {
    return this.fuente().columnasEnvio;
  }
}
