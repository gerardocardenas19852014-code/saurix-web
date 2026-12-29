import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SupabaseService } from '../../../core/services/supabase.service';
import { PermisosGerencialesService } from '../../../core/services/permisos-gerenciales.service';
import { ToastService } from '../../../shared/services/toast.service';
import { formatearFechaHoraComercial } from '../../../shared/utils/dia-comercial.util';
import { formatMoneda } from '../ventas.util';
import { ComprobanteCaja, EstadoCaja, OTROS_CAJA, RENGLONES_CAJA, centavos, diferenciaCaja, imprimirComprobante, mensajeCaja, textoDiferencia } from './caja.util';

/** 022 — Ventas › Caja: fondo, entradas y salidas de efectivo, conteo, cierre y comprobante del turno del usuario. */
@Component({
  selector: 'app-caja',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './caja.component.html',
  styleUrl: './caja.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CajaComponent implements OnInit {
  private readonly sb = inject(SupabaseService).cliente;
  private readonly toast = inject(ToastService);
  protected readonly permisos = inject(PermisosGerencialesService);
  protected readonly formatMoneda = formatMoneda;
  protected readonly fecha = formatearFechaHoraComercial;
  protected readonly texto = textoDiferencia;
  protected readonly renglones = RENGLONES_CAJA;
  protected readonly otros = OTROS_CAJA;

  protected readonly estado = signal<EstadoCaja | null>(null);
  protected readonly cargando = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly ocupado = signal(false);
  protected readonly d = computed(() => this.estado()?.desglose ?? null);
  /** Cobro abre la caja sola con fondo $0.00: mientras no haya operaciones, aquí se le puede poner el fondo. */
  protected readonly puedePonerFondo = computed(() => { const e = this.estado(); return !!e && (!e.abierta || (e.desglose!.operaciones === 0 && e.desglose!.fondo === 0)); });

  protected readonly fondo = signal('');
  protected readonly mov = signal<{ tipo: 'entrada' | 'salida'; monto: string; concepto: string; clave: string } | null>(null);
  protected readonly cierre = signal<{ contado: string; observacion: string; clave: string } | null>(null);
  protected readonly diferencia = computed(() => { const c = this.cierre(); const x = this.d(); return c && x ? diferenciaCaja(c.contado, x.esperado) : null; });
  protected readonly comprobante = signal<ComprobanteCaja | null>(null);

  protected readonly cierres = signal<ComprobanteCaja[]>([]);
  protected readonly totalCierres = signal(0);
  protected readonly paginaCierres = signal(1);
  protected readonly buscoCierres = signal(false);
  protected readonly paginas = computed(() => Math.max(1, Math.ceil(this.totalCierres() / 25)));

  ngOnInit(): void { void this.permisos.cargar(); void this.consultar(); }

  private async rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.sb.schema('ventas').rpc(fn, args);
    if (error) throw error;
    return data as T;
  }
  private async operar<T>(op: () => Promise<T>): Promise<T | null> {
    if (this.ocupado()) return null;
    this.ocupado.set(true);
    try { return await op(); } catch (e) { this.toast.error(mensajeCaja(e)); return null; } finally { this.ocupado.set(false); }
  }

  protected async consultar(): Promise<void> {
    this.cargando.set(true); this.error.set(null);
    try { this.estado.set(await this.rpc<EstadoCaja>('fn_caja_estado')); } catch (e) { this.error.set(mensajeCaja(e)); } finally { this.cargando.set(false); }
  }

  protected async abrir(): Promise<void> {
    const c = centavos(this.fondo() || '0');
    if (c === null) { this.toast.advertencia('Escribe el fondo con máximo dos decimales. Puede ser 0.'); return; }
    const r = await this.operar(() => this.rpc<EstadoCaja>('fn_caja_abrir', { p_fondo: c / 100 }));
    if (r) { this.estado.set(r); this.fondo.set(''); this.comprobante.set(null); this.toast.exito('Caja lista.'); }
  }

  protected nuevoMovimiento(tipo: 'entrada' | 'salida'): void { this.mov.set({ tipo, monto: '', concepto: '', clave: crypto.randomUUID() }); }
  protected editarMov(c: Partial<{ monto: string; concepto: string }>): void { this.mov.update((m) => m && { ...m, ...c, clave: crypto.randomUUID() }); }
  protected async guardarMovimiento(): Promise<void> {
    const m = this.mov(); if (!m) return;
    const c = centavos(m.monto);
    if (!c) { this.toast.advertencia('Escribe un importe mayor que cero, con máximo dos decimales.'); return; }
    if (m.concepto.trim().length < 3) { this.toast.advertencia('Describe el movimiento (al menos 3 letras).'); return; }
    const r = await this.operar(() => this.rpc<EstadoCaja>('fn_caja_movimiento', { p_tipo: m.tipo, p_monto: c / 100, p_concepto: m.concepto.trim(), p_clave_operacion: m.clave }));
    if (r) { this.estado.set(r); this.mov.set(null); this.toast.exito(m.tipo === 'entrada' ? 'Entrada registrada.' : 'Salida registrada.'); }
  }

  protected async prepararCierre(): Promise<void> { await this.consultar(); if (this.estado()?.abierta) this.cierre.set({ contado: '', observacion: '', clave: crypto.randomUUID() }); }
  protected editarCierre(c: Partial<{ contado: string; observacion: string }>): void { this.cierre.update((x) => x && { ...x, ...c }); }
  protected async cerrar(): Promise<void> {
    const x = this.cierre(); const e = this.estado(); const d = this.diferencia();
    if (!x || !e?.abierta) return;
    if (d === null) { this.toast.advertencia('Escribe el efectivo que contaste, con máximo dos decimales. Si no hay, escribe 0.'); return; }
    if (d !== 0 && x.observacion.trim().length < 3) { this.toast.advertencia('Explica la diferencia en la observación.'); return; }
    const r = await this.operar(() => this.rpc<{ ok: boolean; comprobante?: ComprobanteCaja; desglose?: EstadoCaja['desglose'] }>('fn_caja_cerrar', {
      p_turno_id: e.turno_id, p_contado: centavos(x.contado)! / 100, p_esperado: e.desglose!.esperado, p_observacion: x.observacion.trim() || null, p_clave_operacion: x.clave,
    }));
    if (!r) return;
    if (!r.ok) {
      this.estado.set({ ...e, desglose: r.desglose });
      this.toast.advertencia('La caja tuvo movimientos mientras contabas. Ya se actualizaron las cifras: revisa tu conteo y vuelve a cerrar.');
      return;
    }
    this.cierre.set(null); this.comprobante.set(r.comprobante!); this.estado.set({ abierta: false }); this.toast.exito('Caja cerrada.');
    if (this.buscoCierres()) await this.buscarCierres(1);
  }

  protected async buscarCierres(p: number): Promise<void> {
    const r = await this.operar(() => this.rpc<{ total: number; filas: ComprobanteCaja[] }>('fn_caja_cierres', { p_desde: (p - 1) * 25, p_cantidad: 25 }));
    if (r) { this.cierres.set(r.filas); this.totalCierres.set(r.total); this.paginaCierres.set(p); this.buscoCierres.set(true); }
  }
  protected async imprimir(c: ComprobanteCaja): Promise<void> {
    imprimirComprobante(c, this.empresa());
  }
  private readonly empresa = signal('');
  constructor() { void this.sb.schema('seguridad').rpc('empresa_sesion').then(({ data }) => this.empresa.set((data as { nombre?: string }[] | null)?.[0]?.nombre ?? '')); }
}
