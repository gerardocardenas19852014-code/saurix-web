import { Routes } from '@angular/router';
import { ClaveCatalogo } from './modelos/clientes.models';

export interface DatosRutaCatalogo {
  catalogo: ClaveCatalogo;
  titulo: string;
  singular: string;
  descripcion: string;
}

const catalogo = (path: string, datos: DatosRutaCatalogo) => ({
  path,
  data: datos,
  loadComponent: () => import('./catalogos/catalogo-clientes.component').then((m) => m.CatalogoClientesComponent),
});

/** Mandato 91.4 — rutas del módulo Clientes. Prospectos (91.5) y los
 *  reportes (91.6) NO tienen ruta: no se crean pantallas vacías. */
export const CLIENTES_ROUTES: Routes = [
  { path: '', loadComponent: () => import('./inicio/clientes-inicio.component').then((m) => m.ClientesInicioComponent) },
  { path: 'clientes', loadComponent: () => import('./lista/clientes-lista.component').then((m) => m.ClientesListaComponent) },
  { path: 'clientes/:id', loadComponent: () => import('./ficha/cliente-ficha.component').then((m) => m.ClienteFichaComponent) },
  catalogo('tipos-clientes', {
    catalogo: 'tipo_cliente',
    titulo: 'Tipos de clientes',
    singular: 'tipo de cliente',
    descripcion: 'Clasificación comercial del cliente (no es el tipo fiscal de persona).',
  }),
  catalogo('clasificaciones', {
    catalogo: 'clasificacion',
    titulo: 'Clasificaciones',
    singular: 'clasificación',
    descripcion: 'Clasificación administrativa. No aplica descuentos automáticos.',
  }),
  catalogo('origenes', {
    catalogo: 'origen',
    titulo: 'Origen del cliente',
    singular: 'origen',
    descripcion: 'Cómo llegó el cliente a tu negocio.',
  }),
  catalogo('tipos-domicilios', {
    catalogo: 'tipo_domicilio',
    titulo: 'Tipos de domicilios',
    singular: 'tipo de domicilio',
    descripcion: 'Finalidad de cada domicilio. El domicilio fiscal se captura en la pestaña Domicilio fiscal.',
  }),
  catalogo('tipos-contactos', {
    catalogo: 'tipo_contacto',
    titulo: 'Tipos de contactos',
    singular: 'tipo de contacto',
    descripcion: 'El tipo "Autorizado" no concede permisos: la autorización de entrega se marca en cada contacto.',
  }),
  { path: 'parametros', loadComponent: () => import('./parametros/parametros-clientes.component').then((m) => m.ParametrosClientesComponent) },
  { path: 'campos-personalizados', loadComponent: () => import('./campos/campos-personalizados.component').then((m) => m.CamposPersonalizadosComponent) },
];
