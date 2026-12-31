import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { IconoComponent } from '../../../shared/components/icono/icono.component';
import { fechaLocalISO } from '../../../shared/utils/dia-comercial.util';
import { CapacidadServicioComponent, bytesDecimales } from '../empresas/capacidad-servicio.component';
import { Capacidad, conEquivalente, limiteProveedor, verificacion } from './panel.util';
import { NIVELES, nivelDe } from './uso.util';

const GRUPOS: Record<string, string> = { geografia: 'Catálogos nacionales compartidos (INEGI y códigos postales)', empresas: 'Tablas de las empresas', sistema: 'Estructura del sistema y del proveedor' };

/** 012 — límites del plan, capacidad configurada y diferencia entre ambos. Base de datos y archivos son límites distintos: nunca se suman. */
@Component({
  selector: 'app-capacidad-limites',
  standalone: true,
  imports: [IconoComponent, CapacidadServicioComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './uso.scss',
  template: `
    @let x = capacidad();
    <section class="bloque">
      <h3>Límites del plan{{ x.proveedor?.['proveedor_plan'] ? ' ' + x.proveedor!['proveedor_plan'] : '' }}</h3>
      <div class="tabla"><table>
        <thead><tr><th>Recurso</th><th class="n">Usado</th><th class="n">Límite verificado</th><th class="n">%</th><th>Estado</th></tr></thead>
        <tbody>
          @for (l of limites(); track l.nombre) {
            <tr><td>{{ l.nombre }}</td><td class="n">{{ l.usado }}</td><td class="n">{{ l.limite }}</td><td class="n">{{ l.porcentaje === null ? '—' : l.porcentaje.toFixed(1) + '%' }}</td>
              <td>@if (l.porcentaje !== null) {<span class="nivel {{ nivel(l.porcentaje) }}"><app-icono [nombre]="niveles[nivel(l.porcentaje)].icono" />{{ niveles[nivel(l.porcentaje)].texto }}</span>} @else {Se consulta en el panel del proveedor}</td></tr>
          }
        </tbody>
      </table></div>
      @if (fecha(); as v) {
        <p class="nota" [class.mal]="!v.vigente">Última verificación de los límites en la documentación oficial del proveedor: {{ v.fecha }}.{{ v.vigente ? '' : ' Pasaron más de 90 días: están pendientes de verificación.' }}</p>
      } @else {<p class="nota mal">Límites pendientes de verificación.</p>}
      <p class="nota">Los archivos, la transferencia y el tamaño promedio de la base se cuentan sumando todos los proyectos de la organización; aquí solo se ve lo usado por Saurix en producción. Unidades: el proveedor usa 1 MB = 1,000,000 bytes; las capacidades de las empresas usan 1 MiB = 1,048,576 bytes.</p>
    </section>

    <section class="bloque">
      <h3>Capacidad configurada para archivos</h3>
      <dl class="datos">
        <div><dt>Capacidad configurada</dt><dd>{{ x.configurada.capacidad_bytes === null ? 'Sin capacidad configurada' : d(x.configurada.capacidad_bytes) }}<small>valor capturado a mano</small></dd></div>
        <div><dt>Límite verificado</dt><dd>{{ limiteArchivos() === null ? 'Pendiente de verificación' : d(limiteArchivos()) }}<small>archivos, por organización</small></dd></div>
        <div><dt>Diferencia</dt><dd>{{ diferencia() === null ? 'No disponible' : d(diferencia()) }}<small>{{ textoDiferencia() }}</small></dd></div>
        <div><dt>Margen de seguridad</dt><dd>{{ d(x.configurada.margen_bytes) }}</dd></div>
        <div><dt>Capacidad operativa</dt><dd>{{ x.configurada.operativa_bytes === null ? 'No disponible' : d(x.configurada.operativa_bytes) }}<small>configurada menos margen</small></dd></div>
        <div><dt>Archivos confirmados</dt><dd>{{ d(x.archivos.usado) }}<small>{{ x.archivos.cantidad.toLocaleString('es-MX') }} archivos</small></dd></div>
        <div><dt>Reservado</dt><dd>{{ d(x.archivos.reservado) }}<small>cargas en curso</small></dd></div>
        <div><dt>Disponible</dt><dd>{{ disponible() === null ? 'No disponible' : d(disponible()) }}</dd></div>
      </dl>
      @if ((diferencia() ?? 0) < 0) {<p class="nota mal">La capacidad configurada es mayor que el límite del plan: el proveedor podría rechazar archivos antes de llegar a ella.</p>}
      @if (x.configurada.cuotas_sin_empresa) {<p class="nota">No se suman {{ d(x.configurada.cuotas_sin_empresa_bytes) }} de cuotas que conservan empresas ya inexistentes ({{ x.configurada.cuotas_sin_empresa }}).</p>}
      <app-capacidad-servicio [compacto]="true" (cambio)="cambio.emit()" />
    </section>

    <section class="bloque">
      <h3>En qué se usa la base de datos</h3>
      <div class="tabla"><table>
        <thead><tr><th>Grupo</th><th class="n">Datos</th><th class="n">Índices</th><th class="n">Textos e imágenes</th><th class="n">Total</th></tr></thead>
        <tbody>
          @for (g of x.base.grupos; track g.grupo) {<tr><td>{{ grupos[g.grupo] }}</td><td class="n">{{ d(g.datos) }}</td><td class="n">{{ d(g.indices) }}</td><td class="n">{{ d(g.contenido) }}</td><td class="n">{{ d(g.bytes) }}</td></tr>}
          <tr><td>Otros archivos internos de la base</td><td class="n">—</td><td class="n">—</td><td class="n">—</td><td class="n">{{ d(x.base.sin_clasificar) }}</td></tr>
        </tbody>
        <tfoot><tr><td colspan="4">Tamaño físico real</td><td class="n">{{ d(x.base.usado) }}</td></tr></tfoot>
      </table></div>
      <p class="nota">Atribuido a empresas en su última medición (estimado): {{ x.base.atribuido_empresas === null ? 'sin medición' : d(x.base.atribuido_empresas) }}.</p>
    </section>
  `,
})
export class CapacidadLimitesComponent {
  readonly capacidad = input.required<Capacidad>();
  readonly cambio = output<void>();
  protected readonly d = bytesDecimales; protected readonly niveles = NIVELES; protected readonly nivel = nivelDe; protected readonly grupos = GRUPOS;
  protected readonly fecha = computed(() => verificacion(this.capacidad().proveedor?.['proveedor_fecha_consulta'], fechaLocalISO()));
  protected readonly limiteArchivos = computed(() => limiteProveedor(this.capacidad(), 'proveedor_archivos_bytes'));
  protected readonly diferencia = computed(() => { const l = this.limiteArchivos(); const c = this.capacidad().configurada.capacidad_bytes; return l === null || c === null ? null : l - c; });
  protected readonly textoDiferencia = computed(() => { const n = this.diferencia(); return n === null ? '' : n > 0 ? 'del plan sin usar en la configuración' : n < 0 ? 'configurados de más' : 'coinciden'; });
  protected readonly disponible = computed(() => { const c = this.capacidad(); return c.configurada.operativa_bytes === null ? null : Math.max(0, c.configurada.operativa_bytes - c.archivos.usado - c.archivos.reservado); });
  protected readonly limites = computed(() => {
    const c = this.capacidad();
    const fila = (nombre: string, usado: number | null, clave: string, entero = false) => { const l = limiteProveedor(c, clave); const t = (n: number) => (entero ? n.toLocaleString('es-MX') : bytesDecimales(n));
      return { nombre, usado: usado === null ? 'No disponible' : t(usado), limite: entero && l !== null ? t(l) : conEquivalente(l), porcentaje: usado === null || l === null ? null : (100 * usado) / l }; };
    return [fila('Base de datos', c.base.usado, 'proveedor_bd_bytes'), fila('Archivos', c.archivos.usado, 'proveedor_archivos_bytes'), fila('Usuarios que entraron este mes', c.usuarios_mes, 'proveedor_usuarios_mes', true),
      fila('Transferencia mensual', null, 'proveedor_transferencia_bytes'), fila('Transferencia mensual en caché', null, 'proveedor_transferencia_cache_bytes')];
  });
}
