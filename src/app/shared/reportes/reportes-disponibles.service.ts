import { Injectable, computed, inject } from '@angular/core';
import { FUNCIONES_SERVIDOR } from '../../core/config/funciones-servidor';
import { PermisosGerencialesService } from '../../core/services/permisos-gerenciales.service';

export interface EnlaceReporte { modulo: 'ventas' | 'inventario'; ruta: string; icono: string; titulo: string; descripcion: string; activo: boolean; costos?: boolean }

/** Única lista de los reportes 006–013: menú lateral, Inicio del módulo, paleta de comandos y rutas salen de aquí. */
export const REPORTES: readonly EnlaceReporte[] = [
  { modulo: 'ventas', ruta: 'reporte-ventas-producto', icono: '🏷️', titulo: 'Ventas por producto', descripcion: 'Qué productos y categorías vendes más, con descuentos y devoluciones.', activo: FUNCIONES_SERVIDOR.reporteVentasProducto },
  { modulo: 'ventas', ruta: 'reporte-utilidad', icono: '💹', titulo: 'Utilidad y margen de ganancia', descripcion: 'Cuánto ganas por producto, categoría, día o vendedor.', activo: FUNCIONES_SERVIDOR.reporteUtilidad, costos: true },
  { modulo: 'ventas', ruta: 'reporte-caja', icono: '💵', titulo: 'Cortes de caja y formas de pago', descripcion: 'Cómo recibiste el dinero y cuánto efectivo debería haber.', activo: FUNCIONES_SERVIDOR.reporteCortesCaja },
  { modulo: 'ventas', ruta: 'reporte-cancelaciones', icono: '↩️', titulo: 'Cancelaciones y devoluciones', descripcion: 'Qué se canceló o devolvió, quién lo hizo y por cuánto.', activo: FUNCIONES_SERVIDOR.reporteCancelacionesDevoluciones },
  { modulo: 'ventas', ruta: 'reporte-antiguedad-saldos', icono: '⏳', titulo: 'Antigüedad de saldos', descripcion: 'Quién te debe, cuánto y desde cuándo.', activo: FUNCIONES_SERVIDOR.reporteAntiguedadSaldos },
  { modulo: 'inventario', ruta: 'reporte-existencias-bodega', icono: '🏬', titulo: 'Existencias por bodega', descripcion: 'Qué mercancía hay en cada bodega y cuánto vale.', activo: FUNCIONES_SERVIDOR.reporteExistenciasBodega },
  { modulo: 'inventario', ruta: 'reporte-rotacion', icono: '🔄', titulo: 'Productos sin movimiento y rotación', descripcion: 'Mercancía detenida y velocidad de venta.', activo: FUNCIONES_SERVIDOR.reporteRotacionInventario },
  { modulo: 'inventario', ruta: 'reporte-mermas-ajustes', icono: '🧯', titulo: 'Mermas, ajustes y diferencias', descripcion: 'Salidas manuales, ajustes y diferencias de conteo.', activo: FUNCIONES_SERVIDOR.reporteMermasAjustes },
];

/** Qué reportes mostrar. Es presentación: el servidor vuelve a validar licencia y permiso en cada consulta. */
@Injectable({ providedIn: 'root' })
export class ReportesDisponiblesService {
  private readonly permisos = inject(PermisosGerencialesService);

  readonly ventas = computed(() => this.de('ventas'));
  readonly inventario = computed(() => this.de('inventario'));
  private de(m: EnlaceReporte['modulo']): EnlaceReporte[] { return REPORTES.filter((r) => r.modulo === m && r.activo && (!r.costos || this.permisos.costos())); }

  visible(ruta: string): boolean {
    const r = REPORTES.find((x) => ruta === `/${x.modulo}/${x.ruta}`);
    return !r || this.de(r.modulo).includes(r);
  }

  /** La llama el shell al entrar a Ventas. No hace nada si no hay un reporte con costos activo. */
  async confirmarPermisos(): Promise<void> { if (REPORTES.some((r) => r.costos && r.activo)) await this.permisos.cargar(); }
}
