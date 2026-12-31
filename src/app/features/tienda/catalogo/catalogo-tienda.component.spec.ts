import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CatalogoTiendaComponent } from './catalogo-tienda.component';
import { TiendaPublicaService } from '../tienda-publica.service';

/** Estabilización 005 — buscador solo por Buscar/Enter, un solo estado del pedido y pedido aislado por tienda. */
const producto = (id: number, nombre: string, precio: number) => ({
  id, nombre, descripcion: null, precio, fotoThumbUrl: null, fotoDetalleUrl: null, disponible: true, categoriaId: 1, categoriaNombre: 'Bolis',
  opciones: [], destacado: false, fechaCreacion: '2026-01-01', pocasExistencias: false,
});
const empresa = (modo: string) => ({
  clave: 'demo', nombre: 'Demo', descripcion: null, telefono: '8440000000', correo: null, logo: null, imagenPortada: null, horario: [], metodosPago: [],
  pedidoMinimo: null, volverPedirActivo: false, colorAcento: '#e11d48', colorTextoBanner: null, modo,
});

async function crear(modo = 'pedidos_online', clave = 'demo') {
  const servicio = {
    tiendaConfig: vi.fn().mockResolvedValue({ empresa: empresa(modo) }),
    tiendaCategorias: vi.fn().mockResolvedValue([{ id: 1, nombre: 'Bolis' }, { id: 2, nombre: 'Paletas' }]),
    tiendaDestacados: vi.fn().mockResolvedValue([]),
    catalogoPagina: vi.fn().mockImplementation((_c: string, o: { busqueda?: string }) =>
      Promise.resolve({ productos: o.busqueda === 'nada' ? [] : [producto(1, 'Mango Chamoy', 25), producto(2, 'Mazapán', 30)], hayMas: false, cursor: null, ...(o.busqueda ? { total: o.busqueda === 'nada' ? 0 : 2 } : {}) })),
  };
  TestBed.configureTestingModule({
    imports: [CatalogoTiendaComponent],
    providers: [provideRouter([]), { provide: TiendaPublicaService, useValue: servicio }, { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ clave }) } } }],
  });
  const f = TestBed.createComponent(CatalogoTiendaComponent);
  const estable = async () => { await new Promise((r) => setTimeout(r)); await f.whenStable(); f.detectChanges(); };
  f.detectChanges(); await estable(); await estable();
  return { f, el: f.nativeElement as HTMLElement, servicio, estable };
}
const escribir = (el: HTMLElement, v: string) => { const i = el.querySelector<HTMLInputElement>('.tienda-buscador input')!; i.value = v; i.dispatchEvent(new Event('input')); };

describe('Tienda pública (005)', () => {
  beforeEach(() => { sessionStorage.clear(); Element.prototype.scrollIntoView = () => undefined; });

  it('teclear no consulta; Buscar/Enter consulta una sola vez y repetir la misma búsqueda no vuelve a consultar', async () => {
    const { el, servicio, estable } = await crear();
    const antes = servicio.catalogoPagina.mock.calls.length;
    escribir(el, 'm'); escribir(el, 'mango'); await estable();
    expect(servicio.catalogoPagina.mock.calls.length).toBe(antes);
    const forma = el.querySelector('form.tienda-buscador')!;
    forma.dispatchEvent(new Event('submit')); await estable();
    forma.dispatchEvent(new Event('submit')); await estable();
    expect(servicio.catalogoPagina.mock.calls.length).toBe(antes + 1);
    expect(servicio.catalogoPagina.mock.calls.at(-1)![1].busqueda).toBe('mango');
    expect(el.querySelector('.tienda-resultados')!.textContent).toContain('2 resultados para «mango»');
  });

  it('agregar desde la búsqueda actualiza el encabezado sin consultar y borrar la búsqueda conserva el pedido', async () => {
    const { el, servicio, estable } = await crear();
    escribir(el, 'mango'); el.querySelector('form.tienda-buscador')!.dispatchEvent(new Event('submit')); await estable();
    const n = servicio.catalogoPagina.mock.calls.length;
    el.querySelector<HTMLButtonElement>('.tienda-tarjeta-agregar')!.click(); await estable();
    el.querySelectorAll<HTMLButtonElement>('.tienda-tarjeta-stepper-boton')[1].click(); await estable();
    expect(servicio.catalogoPagina.mock.calls.length).toBe(n);
    expect(el.querySelector('.tienda-carrito-boton')!.textContent!.replace(/\s+/g, ' ')).toMatch(/\(2\)\s*· \$50\.00/);
    el.querySelector<HTMLButtonElement>('.tienda-buscador-borrar')!.click(); await estable();
    expect(el.querySelector('.tienda-carrito-boton')!.textContent).toContain('(2)');
  });

  it('el pedido completo comparte el estado y «Seguir comprando» lo cierra', async () => {
    const { el, estable } = await crear();
    el.querySelector<HTMLButtonElement>('.tienda-tarjeta-agregar')!.click(); await estable();
    el.querySelector<HTMLButtonElement>('.tienda-carrito-boton')!.click(); await estable();
    const pedido = el.querySelector('.tienda-pedido-completo')!;
    pedido.querySelectorAll<HTMLButtonElement>('.tienda-carrito-linea-acciones button')[1].click(); await estable();
    expect(el.querySelector('.tienda-tarjeta-stepper-cantidad')!.textContent).toBe('2');
    pedido.querySelector<HTMLButtonElement>('.tienda-paso-volver')!.click(); await estable();
    expect(el.querySelector('.tienda-pedido-completo')).toBeNull();
  });

  it('sin coincidencias lo dice y ofrece volver al catálogo', async () => {
    const { el, estable } = await crear();
    escribir(el, 'nada'); el.querySelector('form.tienda-buscador')!.dispatchEvent(new Event('submit')); await estable();
    expect(el.textContent).toContain('No encontramos productos que coincidan con «nada»');
    expect(el.textContent).toContain('Ver todo el catálogo');
  });

  it('el pedido se guarda por tienda y no se mezcla con otra', async () => {
    const a = await crear('pedidos_online', 'reyna');
    a.el.querySelector<HTMLButtonElement>('.tienda-tarjeta-agregar')!.click(); await a.estable();
    expect(Object.keys(sessionStorage)).toEqual(['saurix.tienda.carrito.v1.reyna']);
    a.f.destroy(); TestBed.resetTestingModule();
    const b = await crear('pedidos_online', 'surtika');
    expect(b.el.querySelector('.tienda-carrito-boton')!.textContent).toContain('(0)');
  });

  it('en menú visual no hay pedido, pero sí buscador', async () => {
    const { el } = await crear('menu_visual');
    expect(el.querySelector('.tienda-buscador')).not.toBeNull();
    expect(el.querySelector('.tienda-carrito-boton, .tienda-tarjeta-agregar, .tienda-nav-carrito-bar, .tienda-carrito-panel')).toBeNull();
  });
});

describe('Fotos de Inventarios en la tienda (057)', () => {
  beforeEach(() => { sessionStorage.clear(); localStorage.clear(); Element.prototype.scrollIntoView = () => undefined; });
  const T = 'https://x/1_v1_thumb.jpg', D = 'https://x/1_v1_detalle.jpg';
  const conFoto = async (extra: object = {}) => {
    const c = await crear();
    c.servicio.catalogoPagina.mockResolvedValue({ productos: [{ ...producto(1, 'Mango Chamoy', 25), fotoThumbUrl: T, fotoDetalleUrl: D, ...extra }, producto(2, 'Mazapán', 30)], hayMas: false, cursor: null, total: 2 });
    escribir(c.el, 'm'); c.el.querySelector('form.tienda-buscador')!.dispatchEvent(new Event('submit')); await c.estable();
    return c;
  };

  it('la tarjeta, la ampliada y el pedido usan la foto del producto; sin foto queda el icono', async () => {
    const { el, estable } = await conFoto();
    const tarjetas = el.querySelectorAll('.tienda-categoria .tienda-tarjeta');
    const img = tarjetas[0].querySelector<HTMLImageElement>('img.tienda-tarjeta-foto')!;
    expect(img.src).toBe(T); expect(img.getAttribute('loading')).toBe('lazy');
    expect(tarjetas[1].querySelector('img')).toBeNull();
    tarjetas[0].querySelector<HTMLButtonElement>('.tienda-tarjeta-foto-boton')!.click(); await estable();
    expect(el.querySelector<HTMLImageElement>('img[alt="Imagen ampliada del producto"]')!.src).toBe(D);
    tarjetas[0].querySelector<HTMLButtonElement>('.tienda-tarjeta-agregar')!.click(); await estable();
    el.querySelector<HTMLButtonElement>('.tienda-carrito-boton')!.click(); await estable();
    expect(el.querySelector<HTMLImageElement>('img.tienda-carrito-linea-foto')!.src).toBe(T);
  });

  it('una foto que no carga deja el icono en la tarjeta y en el pedido, sin volver a pedirla', async () => {
    const { el, estable } = await conFoto();
    el.querySelector<HTMLButtonElement>('.tienda-categoria .tienda-tarjeta-agregar')!.click(); await estable();
    el.querySelector<HTMLButtonElement>('.tienda-carrito-boton')!.click(); await estable();
    expect(el.querySelector('img.tienda-carrito-linea-foto')).not.toBeNull();
    el.querySelector('img.tienda-tarjeta-foto')!.dispatchEvent(new Event('error')); await estable();
    expect(el.querySelector('img.tienda-tarjeta-foto')).toBeNull(); expect(el.querySelector('img.tienda-carrito-linea-foto')).toBeNull();
    expect(el.querySelector('.tienda-categoria .tienda-tarjeta')!.textContent).toContain('📦');
  });

  it('si falla la foto grande se muestra la miniatura', async () => {
    const { el, estable } = await conFoto();
    el.querySelector<HTMLButtonElement>('.tienda-tarjeta-foto-boton')!.click(); await estable();
    el.querySelector('img[alt="Imagen ampliada del producto"]')!.dispatchEvent(new Event('error')); await estable();
    expect(el.querySelector<HTMLImageElement>('img[alt="Imagen ampliada del producto"]')!.src).toBe(T);
  });
});

describe('Entrega y ubicación (016)', () => {
  let gps: { ok: (p: unknown) => void; no: () => void }[];
  beforeEach(() => {
    sessionStorage.clear(); localStorage.clear(); Element.prototype.scrollIntoView = () => undefined; gps = [];
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: (ok: () => void, no: () => void) => gps.push({ ok, no }) } });
  });
  const enEntrega = async () => {
    const c = await crear();
    const i = c.f.componentInstance as unknown as { config: () => { empresa: object }; formCliente: { patchValue(v: object): void }; modalEnviarAbierto: { set(v: boolean): void }; pasoModal: { set(v: string): void; (): string }; elegirModalidadEntrega(m: string): void };
    Object.assign(i.config().empresa, { recoleccionActiva: true, envioPlataformaActivo: true, envioPlataformaNegocioSolicita: true, envioPlataformaClienteSolicita: false });
    i.elegirModalidadEntrega('plataforma'); i.pasoModal.set('entrega'); i.modalEnviarAbierto.set(true); await c.estable();
    const siguiente = async () => { [...c.el.querySelectorAll<HTMLButtonElement>('.tienda-modal button')].find((b) => b.textContent!.includes('Siguiente'))!.click(); await c.estable(); };
    const ubicar = async () => { c.el.querySelector<HTMLButtonElement>('.tienda-gps')!.click(); await c.estable(); };
    return { ...c, i, siguiente, ubicar };
  };
  const AVISO = 'Comparte tu ubicación o escribe tu dirección para continuar.';

  it('no pide el permiso ni muestra errores al abrir; avisa al pulsar Siguiente y el aviso se quita al resolverse', async () => {
    const { el, i, siguiente, ubicar, estable } = await enEntrega();
    expect(gps.length).toBe(0); expect(el.textContent).not.toContain(AVISO);
    await siguiente(); expect(i.pasoModal()).toBe('entrega'); expect(el.textContent).toContain(AVISO);
    await ubicar(); await ubicar(); expect(gps.length).toBe(1); expect(el.textContent).toContain('Obteniendo ubicación…');
    gps[0].ok({ coords: { latitude: 25.4, longitude: -101 } }); await estable();
    expect(el.textContent).toContain('Ubicación obtenida correctamente'); expect(el.textContent).not.toContain(AVISO);
    await siguiente(); expect(i.pasoModal()).toBe('revisar');
  });

  it('si el GPS falla lo dice y deja reintentar', async () => {
    const { el, ubicar, estable } = await enEntrega();
    await ubicar(); gps[0].no(); await estable();
    expect(el.textContent).toContain('No pudimos obtener tu ubicación. Puedes escribir tu dirección para continuar.');
    await ubicar(); expect(gps.length).toBe(2);
  });

  it('una respuesta tardía no cambia la elección posterior y recoger no pide domicilio', async () => {
    const { el, i, siguiente, ubicar, estable } = await enEntrega();
    await ubicar(); i.elegirModalidadEntrega('recoleccion'); await estable();
    gps[0].ok({ coords: { latitude: 25.4, longitude: -101 } }); await estable();
    expect(el.querySelector('.tienda-gps, .tienda-gps-lista, [formcontrolname=direccion]')).toBeNull();
    i.elegirModalidadEntrega('plataforma'); await estable(); expect(el.querySelector('.tienda-gps')).not.toBeNull();
    i.elegirModalidadEntrega('recoleccion'); await estable(); await siguiente(); expect(i.pasoModal()).toBe('revisar');
  });
});

describe('Tarjetas de producto (017)', () => {
  beforeEach(() => { sessionStorage.clear(); localStorage.clear(); Element.prototype.scrollIntoView = () => undefined; });
  const LARGO = 'Papel higiénico institucional jumbo de doble hoja 250 metros paquete con 12 rollos';
  const con = async (extra: object) => {
    const c = await crear();
    c.servicio.catalogoPagina.mockResolvedValue({ productos: [{ ...producto(1, LARGO, 1250), ...extra }], hayMas: false, cursor: null, total: 1 });
    escribir(c.el, 'p'); c.el.querySelector('form.tienda-buscador')!.dispatchEvent(new Event('submit')); await c.estable();
    return { ...c, tarjeta: () => c.el.querySelector('.tienda-categoria .tienda-tarjeta')! };
  };
  const plano = (e: Element | null) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();

  it('nombre completo, precio con la unidad de Inventario y subtotal al agregar', async () => {
    const { tarjeta, estable } = await con({ unidad: 'Caja', descripcion: ' ' });
    expect(plano(tarjeta().querySelector('h3'))).toBe(LARGO);
    expect(plano(tarjeta().querySelector('.tienda-tarjeta-precio'))).toBe('$1,250.00 por caja');
    expect(tarjeta().querySelector('app-descripcion-producto')).toBeNull();
    tarjeta().querySelector<HTMLButtonElement>('.tienda-tarjeta-agregar')!.click(); await estable();
    tarjeta().querySelectorAll<HTMLButtonElement>('.tienda-tarjeta-stepper-boton')[1].click(); await estable();
    expect(plano(tarjeta().querySelector('.tienda-tarjeta-subtotal'))).toBe('$2,500.00');
  });

  it('las abreviaturas se respetan y sin unidad solo se ve el precio', async () => {
    expect(plano((await con({ unidad: 'KG' })).tarjeta().querySelector('.tienda-tarjeta-precio'))).toBe('$1,250.00 por KG');
    TestBed.resetTestingModule();
    expect(plano((await con({})).tarjeta().querySelector('.tienda-tarjeta-precio'))).toBe('$1,250.00');
  });
});
