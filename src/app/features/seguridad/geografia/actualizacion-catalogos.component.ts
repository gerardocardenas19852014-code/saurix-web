import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ToastService } from '../../../shared/services/toast.service';
import { GeografiaApiService } from '../../../shared/geografia/geografia-api.service';
import { mensajeErrorGeo } from '../../../shared/geografia/geografia-errores';
import { FilaAdminGeo, ResultadoCargaIniciar, ResumenValidacion } from '../../../shared/geografia/geografia.models';
import { AnalisisArchivo, DefinicionFuente, FUENTES, analizarArchivo, enviarPorLotes } from './lector-catalogo';

type Paso = 'archivo' | 'analizado' | 'cargando' | 'validada' | 'aplicando' | 'terminado';
const TAMANO_LOTE = 2000;

/**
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
  protected readonly fuentes = FUENTES;

  protected readonly fuente = signal<DefinicionFuente>(FUENTES[0]);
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

  protected async aplicar(): Promise<void> {
    this.confirmarAplicar.set(false);
    const v = this.version();
    if (!v || this.ocupado()) return;
    this.cancelado = false;
    this.ocupado.set(true);
    this.paso.set('aplicando');
    try {
      let r = await this.api.cargaAplicar(v.id, null);
      if (r.estado !== 'aplicada' && r.pendientes) {
        // SEPOMEX: un estado por llamada (cada uno atómico y dentro del tiempo límite de la API).
        const total = r.pendientes.length;
        let hechos = 0;
        for (const e of r.pendientes) {
          if (this.cancelado) throw new Error('CANCELADO');
          await this.api.cargaAplicar(v.id, e);
          hechos++;
          this.progreso.set(Math.round((hechos / total) * 100));
          this.progresoTexto.set(`Estados aplicados: ${hechos} de ${total}`);
        }
        r = await this.api.cargaAplicar(v.id, null);
      }
      this.api.invalidarCache();
      this.toast.exito(`Versión aplicada${r.retirados ? ` (${r.retirados} registros retirados lógicamente)` : ''}.`);
      this.paso.set('terminado');
    } catch (e) {
      if ((e as Error).message === 'CANCELADO') {
        this.toast.advertencia('Aplicación pausada. Los estados ya aplicados quedan completos; pulsa Aplicar para continuar con los pendientes.');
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
