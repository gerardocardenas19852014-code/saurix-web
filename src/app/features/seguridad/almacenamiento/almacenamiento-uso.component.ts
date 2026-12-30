import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { AuthService } from '../../../core/services/auth.service';
import { EmpresaSesionService } from '../../../core/services/empresa-sesion.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { IconoComponent } from '../../../shared/components/icono/icono.component';
import { bytesLegibles } from '../../../shared/components/indicador-almacenamiento/indicador-almacenamiento.component';
import type { ColumnaReporte } from '../../../shared/reportes/reporte.models';
import { ToastService } from '../../../shared/services/toast.service';
import { formatearFechaHoraComercial, funcionNoDisponible } from '../../../shared/utils/dia-comercial.util';
import { AlmacenamientoEmpresaComponent } from '../empresas/almacenamiento-empresa.component';
import { nombreCompletoUsuario } from '../usuarios/usuario.model';
import { ArchivosMayoresComponent } from './archivos-mayores.component';
import { CapacidadGlobalComponent } from './capacidad-global.component';
import { mensajeUso } from './mensaje-uso';
import { DatosExportar, exportarUso } from './salidas-uso';
import { Medida, NIVELES, Rebanada, UsoEmpresa, colorModulo, megas, mesesParaLlenar, nivelDe, porPeriodo, rebanadas, tendencia } from './uso.util';

type Pestana = 'resumen' | 'archivos' | 'base' | 'usuarios' | 'historial' | 'global';
const PESTANAS: { id: Pestana; titulo: string }[] = [
  { id: 'resumen', titulo: 'Resumen' }, { id: 'archivos', titulo: 'Archivos por módulo' }, { id: 'base', titulo: 'Base de datos' },
  { id: 'usuarios', titulo: 'Usuarios y actividad' }, { id: 'historial', titulo: 'Historial' },
];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/**
 * 004 — «Almacenamiento y uso»: pestaña de Seguridad › Empresas (administrador global) y ventana propia (administrador de la empresa o
 * quien tenga el permiso, solo su empresa). Una consulta al abrir; medir es siempre una acción manual. El servidor valida cada llamada.
 */
@Component({
  selector: 'app-almacenamiento-uso',
  standalone: true,
  imports: [IconoComponent, AlmacenamientoEmpresaComponent, ArchivosMayoresComponent, CapacidadGlobalComponent],
  templateUrl: './almacenamiento-uso.component.html',
  styleUrl: './almacenamiento-uso.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AlmacenamientoUsoComponent implements OnInit, OnDestroy {
  private readonly sb = inject(SupabaseService).cliente;
  private readonly auth = inject(AuthService);
  private readonly sesion = inject(EmpresaSesionService);
  private readonly toast = inject(ToastService);

  /** Sin valor (ventana propia): la empresa de la sesión. */
  readonly empresaId = input<number | null>(null);
  /** Muestra los controles de capacidad; solo dentro de Seguridad › Empresas. */
  readonly administrar = input(false);
  protected readonly embebido = computed(() => this.empresaId() !== null);
  private empresa = 0;

  protected readonly pestanas = computed(() => this.administrar() ? [...PESTANAS, { id: 'global' as Pestana, titulo: 'Capacidad global' }] : PESTANAS);
  protected readonly pestana = signal<Pestana>('resumen');
  protected readonly uso = signal<UsoEmpresa | null>(null);
  protected readonly error = signal('');
  protected readonly anterior = signal(false);
  protected readonly midiendo = signal('');
  protected readonly periodo = signal<'semana' | 'mes'>('semana');

  protected readonly niveles = NIVELES;
  protected readonly b = bytesLegibles;
  protected readonly color = colorModulo;
  protected readonly fecha = formatearFechaHoraComercial;
  protected readonly redondo = Math.round;

  protected readonly nivel = computed(() => nivelDe(this.uso()?.documentos.cuota_bytes === null ? null : this.uso()?.documentos.porcentaje));
  protected readonly medido = computed(() => [this.uso()?.archivos?.fecha, this.uso()?.base?.fecha].filter((f): f is string => !!f).sort().at(-1) ?? null);
  protected readonly enArchivos = computed(() => (this.uso()?.archivos?.detalle ?? []).filter((f) => f.lugar === 'archivos'));
  protected readonly enBase = computed(() => (this.uso()?.archivos?.detalle ?? []).filter((f) => f.lugar === 'base'));
  protected readonly porConciliar = computed(() => this.enArchivos().some((f) => f.modulo === 'Por conciliar'));
  protected readonly dona = computed(() => rebanadas(this.enArchivos()));
  protected readonly textoDona = computed(() => `Archivos por módulo: ${this.dona().map((r) => `${r.modulo} ${r.porcentaje.toFixed(1)}%`).join(', ')}`);

  private readonly historial = computed(() => this.uso()?.historial ?? []);
  protected readonly crecimiento = computed(() => tendencia(this.historial(), 'archivos'));
  protected readonly meses = computed(() => mesesParaLlenar(this.uso()?.documentos.disponible_bytes ?? null, tendencia(this.historial(), 'documentos')));
  protected readonly graficas = computed(() => ([['archivos', 'Archivos guardados'], ['base', 'Base de datos (estimado)']] as [Medida, string][]).map(([medida, titulo]) => {
    const puntos = porPeriodo(this.historial(), medida, this.periodo()).slice(-12); const max = Math.max(1, ...puntos.map((p) => p.valor));
    return { medida, titulo, tendencia: tendencia(this.historial(), medida), puntos: puntos.map((p) => ({ ...p, alto: (82 * p.valor) / max })) };
  }));
  protected readonly filasHistorial = computed(() => {
    const filas = new Map<string, { periodo: string; dia: string; archivos: number | null; cambioArchivos: number | null; base: number | null; cambioBase: number | null }>();
    const de = (p: string, dia: string) => { const f = filas.get(p) ?? { periodo: p, dia, archivos: null, cambioArchivos: null, base: null, cambioBase: null }; if (dia > f.dia) f.dia = dia; filas.set(p, f); return f; };
    for (const x of porPeriodo(this.historial(), 'archivos', this.periodo())) Object.assign(de(x.periodo, x.dia), { archivos: x.valor, cambioArchivos: x.cambio });
    for (const x of porPeriodo(this.historial(), 'base', this.periodo())) Object.assign(de(x.periodo, x.dia), { base: x.valor, cambioBase: x.cambio });
    return [...filas.values()].sort((x, y) => y.periodo.localeCompare(x.periodo));
  });

  ngOnInit(): void {
    if (!this.embebido()) document.documentElement.setAttribute('data-wide', 'grid'); // ancho completo
    void this.leer();
  }
  ngOnDestroy(): void { if (!this.embebido()) document.documentElement.removeAttribute('data-wide'); }

  async leer(): Promise<void> {
    this.error.set('');
    this.empresa = this.empresaId() ?? (await this.sesion.obtener())?.id ?? 0;
    const { data, error } = await this.sb.schema('seguridad').rpc('fn_empresa_uso', { p_empresa_id: this.empresa });
    if (error && funcionNoDisponible(error)) return void this.anterior.set(true);
    if (error) return void this.error.set(mensajeUso(error));
    this.uso.set(data as UsoEmpresa);
  }

  /** Dos llamadas cortas, una tras otra. El servidor no repite una medición hecha hace menos de 30 segundos. */
  protected async actualizar(): Promise<void> {
    if (this.midiendo()) return;
    this.error.set('');
    try {
      for (const [parte, texto] of [['archivos', 'Midiendo archivos…'], ['base', 'Midiendo base de datos…']] as const) {
        this.midiendo.set(texto);
        const { error } = await this.sb.schema('seguridad').rpc('fn_empresa_uso_medir', { p_empresa_id: this.empresa, p_parte: parte });
        if (error) throw error;
      }
      await this.leer();
      this.toast.exito('Consumo actualizado.');
    } catch (e) { this.error.set(mensajeUso(e)); } finally { this.midiendo.set(''); }
  }

  // ── Presentación ──
  protected tope(p: number | null): number { return Math.min(100, Math.max(0, p ?? 0)); }
  protected parte(b: number, total: number): string { return total ? `${((100 * b) / total).toFixed(1)}%` : '—'; }
  protected cambio(b: number | null): string { return b === null ? '—' : b === 0 ? 'Sin cambio' : `${b > 0 ? '+' : '−'}${bytesLegibles(Math.abs(b))}`; }
  protected dia(iso: string): string { return iso.split('-').reverse().join('/'); }
  protected corto(iso: string): string { return this.periodo() === 'mes' ? `${MESES[+iso.slice(5, 7) - 1]} ${iso.slice(2, 4)}` : `${+iso.slice(8, 10)} ${MESES[+iso.slice(5, 7) - 1]}`; }
  /** Deja 0.6 de separación entre rebanadas (salvo que haya una sola). */
  protected trazo(r: Rebanada): string { const l = this.dona().length > 1 ? Math.max(0.3, r.largo - 0.6) : r.largo; return `${l} ${100 - l}`; }

  /** Tabla de la pestaña abierta, lista para exportar; null si no hay datos. */
  protected readonly documento = computed((): DatosExportar | null => {
    const u = this.uso(); if (!u) return null;
    const t = (campo: string, etiqueta: string, ancho = false): ColumnaReporte => ({ campo, etiqueta, ...(ancho ? { ancho: 34 } : {}) }); const n = (campo: string, etiqueta: string, formato: 'entero' | 'numero' | 'porcentaje' | 'fecha' | 'dia' = 'numero'): ColumnaReporte => ({ campo, etiqueta, formato });
    const estimado = 'Los registros son exactos; el tamaño de la base de datos es estimado.'; const mb = '1 MB = 1,048,576 bytes.';
    switch (this.pestana()) {
      case 'resumen': {
        const d = u.documentos; const x = (concepto: string, valor: unknown, detalle = '') => ({ concepto, valor: valor === null || valor === undefined ? 'Información no disponible' : String(valor), detalle });
        return { vista: 'Resumen', archivo: 'uso_resumen', columnas: [t('concepto', 'Concepto', true), t('valor', 'Valor'), t('detalle', 'Detalle', true)], totales: {}, notas: [estimado], filas: [
          x('Capacidad asignada para documentos', d.cuota_bytes === null ? 'Sin capacidad configurada.' : bytesLegibles(d.cuota_bytes)), x('Usado', bytesLegibles(d.confirmado_bytes), `${d.documentos} documentos`), x('Reservado', bytesLegibles(d.reservado_bytes)),
          x('Disponible', d.disponible_bytes === null ? '—' : bytesLegibles(d.disponible_bytes)), x('Porcentaje usado', d.cuota_bytes === null ? '—' : `${d.porcentaje}%`, NIVELES[this.nivel()].texto),
          x('Archivos guardados', u.archivos && bytesLegibles(u.archivos.bytes), u.archivos ? `${u.archivos.cantidad} archivos · medido ${this.fecha(u.archivos.fecha)}` : ''), x('Base de datos (estimado)', u.base && bytesLegibles(u.base.bytes), u.base ? `${u.base.registros} registros · medido ${this.fecha(u.base.fecha)}` : ''),
          x('Usuarios activos', u.usuarios.activos, u.usuarios.licencia === null ? 'Sin límite de licencia' : `${u.usuarios.licencia} en la licencia`), x('Último acceso', u.usuarios.ultima_actividad && this.fecha(u.usuarios.ultima_actividad))] };
      }
      case 'archivos': return !u.archivos ? null : { vista: 'Archivos por módulo', archivo: 'uso_archivos', columnas: [t('modulo', 'Módulo'), t('tipo', 'Tipo', true), n('archivos', 'Archivos', 'entero'), n('mb', 'Tamaño (MB)'), n('porcentaje', '%', 'porcentaje'), n('fecha', 'Última actualización', 'fecha')],
        filas: this.enArchivos().map((f) => ({ ...f, mb: megas(f.bytes), porcentaje: (100 * f.bytes) / Math.max(1, u.archivos!.bytes) })), totales: { archivos: u.archivos.cantidad, mb: megas(u.archivos.bytes) },
        notas: [`Medido ${this.fecha(u.archivos.fecha)}. ${mb}`, ...this.enBase().map((f) => `Aparte, en la base de datos: ${f.tipo.toLowerCase()} (${f.archivos}), ${bytesLegibles(f.bytes)}.`)] };
      case 'base': return !u.base ? null : { vista: 'Base de datos', archivo: 'uso_base_datos', columnas: [t('modulo', 'Módulo'), t('concepto', 'Concepto', true), n('registros', 'Registros', 'entero'), n('mb', 'Tamaño estimado (MB)'), n('porcentaje', '%', 'porcentaje')],
        filas: u.base.detalle.map((f) => ({ ...f, mb: megas(f.bytes), porcentaje: (100 * f.bytes) / Math.max(1, u.base!.bytes) })), totales: { registros: u.base.registros, mb: megas(u.base.bytes) }, notas: [`Medido ${this.fecha(u.base.fecha)}. ${estimado} ${mb}`] };
      case 'usuarios': { const s = u.usuarios; return { vista: 'Usuarios y actividad', archivo: 'uso_usuarios', columnas: [t('concepto', 'Concepto', true), t('valor', 'Valor')], totales: {}, notas: ['Usuarios adicionales autorizados: Información no disponible.'], filas: ([['Incluidos en la licencia', s.licencia ?? 'Sin límite'], ['Registrados', s.registrados], ['Activos y vigentes', s.activos], ['Inactivos', s.inactivos], ['Fuera de vigencia', s.vencidos], ['Con actividad en 30 días', s.con_actividad], ['Nunca han entrado', s.nunca], ['Última actividad', s.ultima_actividad ? this.fecha(s.ultima_actividad) : 'Información no disponible.']] as [string, unknown][]).map(([concepto, valor]) => ({ concepto, valor: String(valor) })) }; }
      case 'historial': return !this.filasHistorial().length ? null : { vista: `Historial ${this.periodo() === 'semana' ? 'semanal' : 'mensual'}`, archivo: 'uso_historial', columnas: [n('periodo', this.periodo() === 'semana' ? 'Semana del' : 'Mes del', 'dia'), n('dia', 'Medición', 'dia'), n('archivos', 'Archivos (MB)'), n('cambioArchivos', 'Variación (MB)'), n('base', 'Base de datos estimada (MB)'), n('cambioBase', 'Variación (MB)')], totales: {},
        filas: this.filasHistorial().map((f) => ({ periodo: f.periodo, dia: f.dia, archivos: megas(f.archivos), cambioArchivos: megas(f.cambioArchivos), base: megas(f.base), cambioBase: megas(f.cambioBase) })), notas: [mb, this.crecimiento() ? `Crecimiento de archivos: ${this.cambio(this.crecimiento()!.mensual)} al mes.` : 'Historial insuficiente para calcular la tendencia.'] };
      default: return null;
    }
  });

  protected async exportar(tipo: 'excel' | 'pdf'): Promise<void> {
    const d = this.documento(); const u = this.uso(); const usuario = this.auth.usuarioActual(); if (!d || !u) return;
    try { await exportarUso(tipo, u.empresa.nombre, usuario ? nombreCompletoUsuario(usuario) : '', d); } catch { this.toast.error('No se generó ningún archivo.'); }
  }
}
