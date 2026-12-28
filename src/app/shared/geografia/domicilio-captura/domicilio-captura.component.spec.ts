import { TestBed } from '@angular/core/testing';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { ToastService } from '../../services/toast.service';
import { GeografiaApiService } from '../geografia-api.service';
import { DOMICILIO_GEO_VACIO, DomicilioGeo } from '../geografia.models';
import { DomicilioCapturaComponent, cpCorrespondeAEntidad } from './domicilio-captura.component';

/** Mandato 91.4.3.1 — rediseño del componente universal de domicilios (puntos 13 a 25 y 7.8). */
describe('91.4.3.1 · componente universal de domicilios', () => {
  const llamadas: string[] = [];
  const api = {
    paises: async () => [{ id: 1, iso2: 'MX', nombre: 'México', catalogo_postal: true, cp_regex: '^[0-9]{5}$', cp_ejemplo: '25060' }],
    tiposVialidad: async () => [],
    tiposAsentamiento: async () => [],
    estados: async () => [{ id: 5, clave: '05', nombre: 'Coahuila de Zaragoza', origen: 'oficial' }, { id: 19, clave: '19', nombre: 'Nuevo León', origen: 'oficial' }],
    municipios: async () => [{ id: 30, clave: '030', nombre: 'Saltillo', origen: 'oficial' }],
    consultarCp: async (_p: number, cp: string) => {
      llamadas.push('cp:' + cp);
      return cp === '25060'
        ? { codigo: cp, total: 1, combinaciones: [{ asentamiento_id: 9, nombre: 'La Central', tipo_asentamiento: 'Colonia', municipio_id: 30, municipio: 'Saltillo', estado_id: 5, estado: 'Coahuila de Zaragoza', ciudad_id: null, ciudad: null, localidad_id: null, localidad: null, origen: 'complementario' }] }
        : { codigo: cp, total: 0, combinaciones: [] };
    },
    buscarAsentamientos: async (_m: number, t: string) => {
      llamadas.push('asen:' + t);
      return [{ asentamiento_id: 9, nombre: 'La Central', tipo_asentamiento: 'Colonia', codigo_postal: '25060', ciudad: null }];
    },
    buscarLocalidades: async () => [],
  };
  const toast = { error: () => undefined, advertencia: () => undefined, info: () => undefined, exito: () => undefined };

  async function crear(valor: DomicilioGeo = { ...DOMICILIO_GEO_VACIO, pais_id: 1 }) {
    (FUNCIONES_SERVIDOR as { catalogoGeografico: boolean }).catalogoGeografico = true;
    llamadas.length = 0;
    await TestBed.configureTestingModule({
      imports: [DomicilioCapturaComponent],
      providers: [{ provide: GeografiaApiService, useValue: api }, { provide: ToastService, useValue: toast }],
    }).compileComponents();
    const f = TestBed.createComponent(DomicilioCapturaComponent);
    let ultimo: DomicilioGeo = valor;
    f.componentRef.setInput('valor', valor);
    f.componentInstance.valorCambio.subscribe((v: DomicilioGeo) => {
      ultimo = v;
      f.componentRef.setInput('valor', v);
    });
    f.detectChanges();
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); // carga inicial (países, estados)
    f.detectChanges();
    llamadas.length = 0;
    return { f, c: f.componentInstance as unknown as Record<string, any>, el: f.nativeElement as HTMLElement, ultimo: () => ultimo };
  }

  it('aviso CP ↔ estado: rangos postales por entidad (no bloqueante, no inventa datos)', () => {
    expect(cpCorrespondeAEntidad('25060', '05')).toBe(true);
    expect(cpCorrespondeAEntidad('25060', '19')).toBe(false);
    expect(cpCorrespondeAEntidad('01000', '09')).toBe(true);
    expect(cpCorrespondeAEntidad('2506', '05')).toBeNull();
    expect(cpCorrespondeAEntidad('25060', null)).toBeNull();
  });

  it('muestra el selector «Por código postal | Por municipio» y solo los campos del método elegido', async () => {
    const { f, c, el } = await crear();
    expect(el.textContent).toContain('Por código postal');
    expect(el.textContent).toContain('Por municipio');
    expect(el.querySelector('input[inputmode=numeric]')).not.toBeNull();
    expect(el.querySelector('input[type=search][placeholder*="3 letras"]')).toBeNull();
    c['cambiarModo']('municipio');
    f.detectChanges();
    expect(el.querySelector('input[inputmode=numeric]')).toBeNull();
    expect(el.textContent).toContain('Nombre de la colonia o asentamiento');
    expect(llamadas).toEqual([]); // cambiar de método no consulta
  });

  it('el CP se consulta solo con Buscar/Enter y nunca se copia al campo de nombre de colonia (7.8)', async () => {
    const { f, c, el } = await crear();
    c['editarCp']('99999');
    f.detectChanges();
    expect(llamadas).toEqual([]); // escribir no consulta
    await c['buscarCp']();
    f.detectChanges();
    expect(llamadas).toEqual(['cp:99999']);
    expect(c['textoColonia']()).toBe('');
    c['cambiarModo']('municipio');
    f.detectChanges();
    const nombre = el.querySelector('input[type=search]') as HTMLInputElement;
    expect(nombre.value).toBe('');
    expect(nombre.getAttribute('autocomplete')).not.toBe('postal-code');
  });

  it('por municipio: escribir no consulta; Buscar consulta y elegir completa el CP desde el catálogo (24, 25)', async () => {
    const { f, c, ultimo } = await crear({ ...DOMICILIO_GEO_VACIO, pais_id: 1, estado_id: 5, estado: 'Coahuila de Zaragoza', municipio_id: 30, municipio: 'Saltillo' });
    c['cambiarModo']('municipio');
    c['textoColonia'].set('Cen');
    f.detectChanges();
    expect(llamadas).toEqual([]);
    await c['buscarColonia']();
    expect(llamadas).toEqual(['asen:Cen']);
    await c['elegirSugerencia'](c['sugerencias']()[0]);
    expect(ultimo().codigo_postal).toBe('25060');
    expect(ultimo().asentamiento_id).toBe(9);
    expect(ultimo().colonia).toBe('La Central');
  });

  it('texto «Solicitar alta de colonia o asentamiento» y ciudad/localidad en sección desplegable (20, 23)', async () => {
    const { f, c, el } = await crear();
    expect(el.textContent).toContain('Solicitar alta de colonia o asentamiento');
    expect(el.textContent).not.toContain('Mi colonia o asentamiento no aparece');
    expect(el.textContent).toContain('Información geográfica adicional');
    expect(el.textContent).not.toContain('Localidad INEGI (opcional)');
    c['adicionalAbierta'].set(true);
    f.detectChanges();
    expect(el.textContent).toContain('Localidad INEGI (opcional)');
  });

  it('aviso de consistencia cuando el estado elegido no corresponde al CP (16)', async () => {
    const { f, c, el } = await crear({ ...DOMICILIO_GEO_VACIO, pais_id: 1, codigo_postal: '25060', estado_id: 19, estado: 'Nuevo León' });
    f.detectChanges();
    expect(c['avisoCpEstado']()).toContain('no corresponde');
    expect(el.textContent).toContain('no corresponde habitualmente a Nuevo León');
  });

  it('91.4.3.2: asentamiento oficial SIN código postal: se vincula, no se inventa el CP y el usuario puede capturar uno', async () => {
    const { f, c, ultimo } = await crear({ ...DOMICILIO_GEO_VACIO, pais_id: 1, estado_id: 5, estado: 'Coahuila de Zaragoza', municipio_id: 30, municipio: 'Saltillo' });
    c['cambiarModo']('municipio');
    await c['elegirSugerencia']({ asentamiento_id: 77, nombre: 'Instituto', tipo_asentamiento: null, codigo_postal: null, sin_codigo_postal: true, ciudad: null, localidad: 'Saltillo', clave: '0503000010065', origen: 'oficial' });
    f.detectChanges();
    expect(llamadas).toEqual([]); // no consulta un CP inexistente
    expect(ultimo().asentamiento_id).toBe(77);
    expect(ultimo().codigo_postal).toBeNull();
    expect(c['cpSinAsociar']()).toBe(true);
    c['capturarCpSinAsociar']('25a06-0');
    expect(ultimo().codigo_postal).toBe('25060');
    expect(ultimo().asentamiento_id).toBe(77); // capturar el CP no desvincula la colonia
  });

  it('Estabilización 003: infoAdicional=false y geolocalizacion=false ocultan ambas secciones y conservan sus valores', async () => {
    const inicial: DomicilioGeo = { ...DOMICILIO_GEO_VACIO, pais_id: 1, ciudad: 'Saltillo', localidad: 'Saltillo', localidad_id: 4, latitud: 25.42, longitud: -101, precision_metros: 30, origen_ubicacion: 'gps' };
    TestBed.resetTestingModule();
    const { f, el, c, ultimo } = await (async () => {
      const r = await crear(inicial);
      r.f.componentRef.setInput('infoAdicional', false);
      r.f.componentRef.setInput('geolocalizacion', false);
      r.f.detectChanges();
      return r;
    })();
    expect(el.querySelector('.dc-plegable')).toBeNull();
    expect(el.querySelector('.dc-geo')).toBeNull();
    expect(el.textContent).not.toContain('Información geográfica adicional');
    c['cambiar']('calle', 'Hidalgo');
    f.detectChanges();
    expect(ultimo()).toMatchObject({ calle: 'Hidalgo', ciudad: 'Saltillo', localidad_id: 4, latitud: 25.42, longitud: -101, origen_ubicacion: 'gps' });
    expect(llamadas).toEqual([]);
  });
});
