import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { AuthService } from '../../../core/services/auth.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { IconoComponent } from '../../../shared/components/icono/icono.component';
import { bytesLegibles } from '../../../shared/components/indicador-almacenamiento/indicador-almacenamiento.component';
import { AyudaComponent } from '../../../shared/components/ayuda/ayuda.component';
import { ToastService } from '../../../shared/services/toast.service';
import { formatearFechaHoraComercial, funcionNoDisponible } from '../../../shared/utils/dia-comercial.util';
import { bytesDecimales } from '../empresas/capacidad-servicio.component';
import { nombreCompletoUsuario } from '../usuarios/usuario.model';
import { AlmacenamientoUsoComponent } from './almacenamiento-uso.component';
import { CapacidadLimitesComponent } from './capacidad-limites.component';
import { EmpresasEliminadasComponent } from './empresas-eliminadas.component';
import { RevisionesComponent } from './revisiones.component';
import { mensajeUso } from './mensaje-uso';
import { Capacidad, FilaEmpresa, SITUACIONES, Situacion, UsoGlobal, barras, limiteProveedor } from './panel.util';
import { exportarUso } from './salidas-uso';
import { NIVELES, Nivel, Rebanada, colorModulo, megas, rebanadas } from './uso.util';

type Pestana = 'resumen' | 'limites' | 'eliminadas' | 'revisiones';
const PAGINA = 25;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** 015-B — «Almacenamiento y uso» de todas las empresas, solo para el administrador global (el servidor lo vuelve a exigir).
 *  Al abrir lee lo ya medido: tres consultas en total, ninguna por empresa. Medir se pide empresa por empresa desde su detalle. */
@Component({
  selector: 'app-panel-global',
  standalone: true,
  imports: [IconoComponent, AyudaComponent, AlmacenamientoUsoComponent, CapacidadLimitesComponent, EmpresasEliminadasComponent, RevisionesComponent],
  templateUrl: './panel-global.component.html',
  styleUrl: './panel-global.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PanelGlobalComponent implements OnInit, OnDestroy {
  private readonly sb = inject(SupabaseService).cliente;
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  protected readonly pestanas: { id: Pestana; titulo: string }[] = [{ id: 'resumen', titulo: 'Resumen' }, { id: 'limites', titulo: 'Capacidad y límites' }, { id: 'eliminadas', titulo: 'Empresas eliminadas' }, { id: 'revisiones', titulo: 'Revisiones' }];
  protected readonly pestana = signal<Pestana>('resumen');
  protected readonly c = signal<Capacidad | null>(null);
  protected readonly g = signal<UsoGlobal | null>(null);
  protected readonly error = signal('');
  protected readonly anterior = signal(false);
  protected readonly detalle = signal<{ id: number; nombre: string } | null>(null);

  protected readonly b = bytesLegibles; protected readonly d = bytesDecimales; protected readonly fecha = formatearFechaHoraComercial; protected readonly color = colorModulo;
  protected readonly niveles = NIVELES; protected readonly estados = Object.keys(NIVELES) as Nivel[]; protected readonly situaciones = SITUACIONES; protected readonly listaSituaciones = Object.keys(SITUACIONES) as Situacion[];

  // ── Tarjetas ──
  protected readonly alertas = computed(() => { const x = this.g()?.documentos; return x ? x.preventivo + x.advertencia + x.critico : 0; });
  protected readonly limiteBase = computed(() => limiteProveedor(this.c(), 'proveedor_bd_bytes'));
  protected readonly limiteArchivos = computed(() => limiteProveedor(this.c(), 'proveedor_archivos_bytes'));

  // ── Gráficas ──
  protected readonly distribucion = computed(() => barras((this.g()?.por_empresa ?? []).map((e) => ({ id: e.id, nombre: e.nombre, valores: [e.archivos] })), ['s1']));
  protected readonly mayores = computed(() => barras((this.g()?.por_empresa ?? []).map((e) => ({ id: e.id, nombre: e.nombre, valores: [e.archivos, e.base] })), ['s1', 's2']));
  protected readonly dona = computed(() => rebanadas((this.g()?.por_modulo ?? []).map((m) => ({ modulo: m.modulo, bytes: m.archivos }))));
  protected readonly historia = computed(() => {
    const h = this.g()?.historico ?? [];
    return ([['archivos', 'Archivos', 's1'], ['base', 'Base de datos (estimado)', 's2']] as const).map(([medida, titulo, clase]) => {
      const max = Math.max(1, ...h.map((x) => x[medida] ?? 0));
      return { titulo, clase, puntos: h.filter((x) => x[medida] !== null).map((x) => ({ mes: `${MESES[+x.mes.slice(5, 7) - 1]} ${x.mes.slice(2, 4)}`, valor: x[medida]!, empresas: x.empresas, alto: (82 * x[medida]!) / max })) };
    });
  });
  protected readonly baseUso = computed(() => {
    const c = this.c(); const limite = this.limiteBase(); if (!c) return null;
    const de = (g: string) => c.base.grupos.find((x) => x.grupo === g)?.bytes ?? 0; const total = Math.max(limite ?? 0, c.base.usado);
    const partes = [{ nombre: 'Catálogos nacionales compartidos', valor: de('geografia'), clase: 's1' }, { nombre: 'Tablas de las empresas', valor: de('empresas'), clase: 's2' }, { nombre: 'Sistema', valor: de('sistema') + c.base.sin_clasificar, clase: 's3' }];
    return { usado: c.base.usado, limite, libre: limite === null ? null : Math.max(0, limite - c.base.usado), porcentaje: limite ? (100 * c.base.usado) / limite : null, partes: partes.map((p) => ({ ...p, ancho: (100 * p.valor) / total })) };
  });
  protected readonly archivosUso = computed(() => {
    const c = this.c(); const limite = this.limiteArchivos(); if (!c) return null;
    const tope = c.configurada.operativa_bytes; const base = Math.max(limite ?? 0, tope ?? 0, c.archivos.usado, 1);
    return { usado: c.archivos.usado, tope, limite, ancho: Math.max(0.5, (100 * c.archivos.usado) / base), marca: tope === null ? null : (100 * tope) / base, disponible: tope === null ? null : Math.max(0, tope - c.archivos.usado) };
  });

  // ── Tabla ──
  protected readonly columnas = [
    { orden: 'empresa', titulo: 'Empresa', numero: false }, { orden: 'situacion', titulo: 'Estado', numero: false }, { orden: 'usuarios', titulo: 'Usuarios activos', numero: true }, { orden: 'licencia', titulo: 'Autorizados', numero: true },
    { orden: 'capacidad', titulo: 'Capacidad', numero: true }, { orden: 'archivos', titulo: 'Archivos', numero: true }, { orden: 'base', titulo: 'Base de datos (est.)', numero: true }, { orden: 'porcentaje', titulo: '% de la capacidad', numero: true },
    { orden: 'crecimiento', titulo: 'Crecimiento mensual', numero: true }, { orden: 'acceso', titulo: 'Último acceso', numero: false }, { orden: 'medicion', titulo: 'Última medición', numero: false },
  ];
  protected readonly pagina = PAGINA;
  protected readonly texto = signal(''); protected readonly estado = signal(''); protected readonly situacion = signal('');
  protected readonly orden = signal('empresa'); protected readonly desc = signal(false);
  protected readonly filas = signal<FilaEmpresa[]>([]); protected readonly total = signal(0); protected readonly desde = signal(0); protected readonly cargando = signal(false);
  private aplicado = { texto: '', estado: '', situacion: '' };
  private secuencia = 0;
  private posicion = 0;

  ngOnInit(): void { document.documentElement.setAttribute('data-wide', 'grid'); void this.leer(); void this.leerEmpresas(0); }
  ngOnDestroy(): void { document.documentElement.removeAttribute('data-wide'); }

  protected async leer(): Promise<void> {
    this.error.set('');
    const s = this.sb.schema('seguridad'); const [g, c] = await Promise.all([s.rpc('fn_uso_global'), s.rpc('fn_capacidad_servicio')]);
    const falla = g.error ?? c.error;
    if (falla) { if (funcionNoDisponible(falla)) this.anterior.set(true); else this.error.set(mensajeUso(falla)); return; }
    this.g.set(g.data as UsoGlobal); this.c.set(c.data as Capacidad);
  }

  protected buscar(): void { this.aplicado = { texto: this.texto().trim(), estado: this.estado(), situacion: this.situacion() }; void this.leerEmpresas(0); }
  protected limpiar(): void { this.texto.set(''); this.estado.set(''); this.situacion.set(''); }
  protected ordenar(o: string): void { if (this.orden() === o) this.desc.update((x) => !x); else { this.orden.set(o); this.desc.set(o !== 'empresa' && o !== 'situacion'); } void this.leerEmpresas(0); }
  private pedir(desde: number, cantidad: number) {
    return this.sb.schema('seguridad').rpc('fn_empresas_uso', { p_texto: this.aplicado.texto || null, p_estado: this.aplicado.estado || null, p_orden: this.orden(), p_desc: this.desc(), p_desde: desde, p_cantidad: cantidad, p_situacion: this.aplicado.situacion || null });
  }
  protected async leerEmpresas(desde: number): Promise<void> {
    const s = ++this.secuencia; this.cargando.set(true);
    const { data, error } = await this.pedir(Math.max(0, desde), PAGINA);
    if (s !== this.secuencia) return;
    this.cargando.set(false);
    if (error) { if (!funcionNoDisponible(error)) this.error.set(mensajeUso(error)); return; }
    const r = data as { total: number; filas: FilaEmpresa[] }; this.filas.set(r.filas); this.total.set(r.total); this.desde.set(Math.max(0, desde));
  }

  /** El listado queda en pantalla, oculto: al volver conserva búsqueda, página, orden y posición. */
  protected verDetalle(e: { id: number; nombre: string }): void { this.posicion = window.scrollY; this.detalle.set({ id: e.id, nombre: e.nombre }); window.scrollTo(0, 0); }
  protected volver(): void {
    this.detalle.set(null); void this.leer(); void this.leerEmpresas(this.desde());
    setTimeout(() => window.scrollTo(0, this.posicion));
  }

  // ── Presentación ──
  protected cambio(n: number | null): string { return n === null ? 'Historial insuficiente' : n === 0 ? 'Sin cambio' : `${n > 0 ? '+' : '−'}${bytesLegibles(Math.abs(n))}`; }
  protected trazo(r: Rebanada): string { const l = this.dona().length > 1 ? Math.max(0.3, r.largo - 0.6) : r.largo; return `${l} ${100 - l}`; }
  protected readonly textoDona = computed(() => `Archivos por módulo: ${this.dona().map((r) => `${r.modulo} ${r.porcentaje.toFixed(1)}%`).join(', ')}`);

  /** Todas las empresas de la búsqueda aplicada, por lotes. */
  protected async exportar(tipo: 'excel' | 'pdf'): Promise<void> {
    this.cargando.set(true);
    try {
      const filas: FilaEmpresa[] = [];
      for (;;) { const { data, error } = await this.pedir(filas.length, 500); if (error) throw error; const r = data as { total: number; filas: FilaEmpresa[] }; filas.push(...r.filas); if (!r.filas.length || filas.length >= r.total) break; }
      const u = this.auth.usuarioActual(); const a = this.aplicado;
      await exportarUso(tipo, 'Saurix', u ? nombreCompletoUsuario(u) : '', {
        vista: 'Comparativo entre empresas', archivo: 'uso_empresas', totales: {}, notas: ['El tamaño de la base de datos es estimado. Capacidad y % son de documentos. 1 MiB = 1,048,576 bytes. Las celdas vacías no tienen medición.'],
        columnas: [{ campo: 'nombre', etiqueta: 'Empresa', ancho: 30 }, { campo: 'situacionTexto', etiqueta: 'Estado' }, { campo: 'usuarios', etiqueta: 'Usuarios activos', formato: 'entero' }, { campo: 'licencia', etiqueta: 'Autorizados', formato: 'entero' }, { campo: 'cuota', etiqueta: 'Capacidad (MiB)', formato: 'numero' },
          { campo: 'archivos', etiqueta: 'Archivos (MiB)', formato: 'numero' }, { campo: 'base', etiqueta: 'Base de datos est. (MiB)', formato: 'numero' }, { campo: 'porcentaje', etiqueta: '% de la capacidad', formato: 'porcentaje' }, { campo: 'crecimiento', etiqueta: 'Crecimiento mensual (MiB)', formato: 'numero' },
          { campo: 'acceso', etiqueta: 'Último acceso', formato: 'fecha' }, { campo: 'medicion', etiqueta: 'Última medición', formato: 'fecha' }, { campo: 'estadoTexto', etiqueta: 'Capacidad' }],
        filas: filas.map((f) => ({ ...f, situacionTexto: SITUACIONES[f.situacion], cuota: megas(f.cuota), archivos: megas(f.archivos), base: megas(f.base), crecimiento: megas(f.crecimiento), estadoTexto: NIVELES[f.estado].texto })),
      }, [a.texto && `Empresa: ${a.texto}`, a.situacion && `Estado: ${SITUACIONES[a.situacion as Situacion]}`, a.estado && `Capacidad: ${NIVELES[a.estado as Nivel].texto}`].filter(Boolean).join(' · '));
    } catch (e) { this.toast.error(`${mensajeUso(e)} No se generó ningún archivo.`); } finally { this.cargando.set(false); }
  }
}
