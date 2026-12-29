import { ChangeDetectionStrategy, Component, HostListener, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { DataClientService } from '../../core/services/data-client.service';
import { PermisosGerencialesService } from '../../core/services/permisos-gerenciales.service';
import { ColumnaTabla, DataTableComponent } from '../components/data-table/data-table.component';
import { PreferenciasGridService } from '../services/preferencias-grid.service';
import { ToastService } from '../services/toast.service';
import { CLASIFICACIONES_SALIDA, EntidadMotivo, Motivo, MotivosService } from './motivos.service';

/** 020/021 — Ventas › Catálogos › Motivos de cancelación e Inventarios › Catálogos › Motivos de salida (SAURIX-CAT-001). */
@Component({
  selector: 'app-motivos',
  standalone: true,
  imports: [FormsModule, DataTableComponent],
  templateUrl: './motivos.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MotivosComponent {
  private readonly data = inject(DataClientService);
  private readonly servicio = inject(MotivosService);
  private readonly toast = inject(ToastService);
  protected readonly preferencias = inject(PreferenciasGridService);
  protected readonly esAdmin = inject(PermisosGerencialesService).esAdmin;
  private readonly entidad = inject(ActivatedRoute).snapshot.data['entidad'] as EntidadMotivo;
  protected readonly deSalida = this.entidad === 'MotivoSalida';
  protected readonly titulo = this.deSalida ? 'Motivos de salida' : 'Motivos de cancelación';
  protected readonly descripcion = this.deSalida ? 'Por qué sale mercancía sin venderse. La clasificación separa las mermas de otros usos en los reportes.' : 'Por qué se cancela una venta. Se elige al cancelar y aparece en el reporte de cancelaciones.';
  protected readonly clasificaciones = CLASIFICACIONES_SALIDA;

  protected readonly texto = signal('');
  protected readonly inactivos = signal(false);
  private aplicados = { texto: '', inactivos: false };
  protected readonly buscado = signal(false);
  protected readonly cargando = signal(false);
  protected readonly filas = signal<Motivo[]>([]);
  protected readonly total = signal(0);
  protected readonly pagina = signal(1);
  protected readonly edicion = signal<Motivo | null>(null);
  protected readonly guardando = signal(false);

  protected readonly columnas: ColumnaTabla<Motivo>[] = [
    { campo: 'nombre', etiqueta: 'Motivo', ordenable: false },
    ...(this.deSalida ? [{ campo: 'clasificacion' as const, etiqueta: 'Clasificación', ordenable: false, formatear: (f: Motivo) => CLASIFICACIONES_SALIDA.find((c) => c.valor === f.clasificacion)?.etiqueta ?? '—' }] : []),
    { campo: 'requiereObservacion', etiqueta: 'Pide observación', ordenable: false, formatear: (f) => (f.requiereObservacion ? 'Sí' : 'No') },
    { campo: 'activo', etiqueta: 'Activo', ordenable: false, formatear: (f) => (f.activo ? 'Sí' : 'No') },
  ];

  protected buscar(): void { this.aplicados = { texto: this.texto().trim(), inactivos: this.inactivos() }; this.pagina.set(1); this.buscado.set(true); void this.cargar(); }
  protected limpiar(): void { this.texto.set(''); this.inactivos.set(false); }
  protected irA(p: number): void { this.pagina.set(p); void this.cargar(); }
  private async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const n = this.preferencias.tamanoPagina(); const a = this.aplicados;
      const r = await firstValueFrom(this.data.listarPagina<Motivo>(this.entidad, { nombre: a.texto, ...(a.inactivos ? {} : { activo: true }) }, (this.pagina() - 1) * n, n, { columna: 'nombre' }));
      this.filas.set(r.filas); this.total.set(r.total);
    } catch { /* el servicio ya avisó */ } finally { this.cargando.set(false); }
  }

  protected nuevo(): void { this.edicion.set({ id: 0, nombre: '', ...(this.deSalida ? { clasificacion: 'merma' } : {}), requiereObservacion: false, activo: true }); }
  protected editar(m: Motivo): void { if (this.esAdmin()) this.edicion.set({ ...m }); }
  protected cambiar(c: Partial<Motivo>): void { this.edicion.update((e) => e && { ...e, ...c }); }
  protected async guardar(): Promise<void> {
    const e = this.edicion(); if (!e || this.guardando()) return;
    const nombre = e.nombre.trim();
    if (nombre.length < 3) { this.toast.advertencia('Escribe un nombre de al menos 3 letras.'); return; }
    const dto = { nombre, ...(this.deSalida ? { clasificacion: e.clasificacion } : {}), requiereObservacion: e.requiereObservacion, activo: e.activo };
    this.guardando.set(true);
    try {
      await firstValueFrom(e.id ? this.data.modificacion<Motivo>(this.entidad, { ...dto, id: e.id }) : this.data.alta<Motivo>(this.entidad, dto));
      this.servicio.olvidar(); this.edicion.set(null); this.toast.exito('Motivo guardado.');
      if (this.buscado()) await this.cargar();
    } catch { /* el servicio ya avisó */ } finally { this.guardando.set(false); }
  }
  @HostListener('document:keydown', ['$event'])
  protected atajos(e: KeyboardEvent): void { if (e.altKey && e.key.toLowerCase() === 'b') { e.preventDefault(); this.buscar(); } }
}
