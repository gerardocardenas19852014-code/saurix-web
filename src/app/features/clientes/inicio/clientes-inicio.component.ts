import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

interface Mosaico {
  ruta: string;
  /** D-50: solo se muestran los mosaicos de funcionalidades implementadas. Los futuros
   *  (Prospectos 91.5; Dashboard, Historial y Análisis 91.6) se agregan aquí con su ruta
   *  cuando existan; no se muestran mosaicos «Próximamente». */
  disponible: boolean;
  icono: string;
  color: 'accent' | 'slate';
  titulo: string;
  descripcion: string;
}

interface Grupo {
  titulo: string;
  mosaicos: Mosaico[];
}

/**
 * Mandato 91.4 (Bloque D) — Inicio del módulo Clientes: SOLO mosaicos de
 * navegación (estándar de Inventario/Ventas). No ejecuta consultas de
 * clientes, estadísticas ni reportes al entrar.
 * Mandato 91.4.1 (D-50): muestra exclusivamente funcionalidades disponibles;
 * un grupo sin mosaicos disponibles no se muestra.
 */
const TODOS: Grupo[] = [
  {
    titulo: 'Proceso',
    mosaicos: [
      { ruta: 'clientes', disponible: true, icono: '👥', color: 'accent', titulo: 'Clientes', descripcion: 'Catálogo central: búsqueda, alta, edición y ficha integral.' },
    ],
  },
  {
    titulo: 'Catálogos',
    mosaicos: [
      { ruta: 'tipos-clientes', disponible: true, icono: '🏷️', color: 'slate', titulo: 'Tipos de clientes', descripcion: 'Particular, Comercial, Empresarial…' },
      { ruta: 'clasificaciones', disponible: true, icono: '⭐', color: 'slate', titulo: 'Clasificaciones', descripcion: 'Minorista, Mayorista, VIP… (sin descuentos automáticos).' },
      { ruta: 'origenes', disponible: true, icono: '📣', color: 'slate', titulo: 'Origen del cliente', descripcion: 'Recomendación, redes sociales, visita…' },
      { ruta: 'tipos-domicilios', disponible: true, icono: '🏠', color: 'slate', titulo: 'Tipos de domicilios', descripcion: 'Entrega, comercial, cobranza…' },
      { ruta: 'tipos-contactos', disponible: true, icono: '📇', color: 'slate', titulo: 'Tipos de contactos', descripcion: 'Compras, pagos, facturación…' },
    ],
  },
  {
    titulo: 'Configuración',
    mosaicos: [
      { ruta: 'parametros', disponible: true, icono: '⚙️', color: 'slate', titulo: 'Parámetros generales', descripcion: 'Numeración, duplicados, captura y perfiles.' },
      { ruta: 'campos-personalizados', disponible: true, icono: '🧩', color: 'slate', titulo: 'Campos personalizados', descripcion: 'Datos adicionales propios de tu negocio.' },
    ],
  },
];

const GRUPOS: Grupo[] = TODOS.map((g) => ({ ...g, mosaicos: g.mosaicos.filter((m) => m.disponible) })).filter(
  (g) => g.mosaicos.length > 0,
);

@Component({
  selector: 'app-clientes-inicio',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page-header"><h1>Clientes</h1></div>
    @for (grupo of grupos; track grupo.titulo) {
      <div class="catalog-group">
        <h2 class="catalog-group-title">
          {{ grupo.titulo }}
          <span class="catalog-group-count">{{ grupo.mosaicos.length }}</span>
        </h2>
        <div class="tiles-grid tiles-grid-landing">
          @for (m of grupo.mosaicos; track m.titulo) {
            <a class="module-tile module-tile-{{ m.color }}" [routerLink]="m.ruta" [title]="m.descripcion">
              <div class="module-tile-icon">{{ m.icono }}</div>
              <div class="module-tile-label">{{ m.titulo }}</div>
            </a>
          }
        </div>
      </div>
    }
  `,
  styles: `
    .tiles-grid-landing { justify-content: flex-start; max-width: none; margin: 4px 0 28px; }
  `,
})
export class ClientesInicioComponent {
  protected readonly grupos = GRUPOS;
}
