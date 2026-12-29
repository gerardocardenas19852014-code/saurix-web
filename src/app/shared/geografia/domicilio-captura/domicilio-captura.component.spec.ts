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

  const espera = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };
  const GUARDADO: DomicilioGeo = { ...DOMICILIO_GEO_VACIO, pais_id: 1, codigo_postal: '25060', asentamiento_id: 9, colonia: 'La Central', municipio_id: 30, municipio: 'Saltillo', estado_id: 5, estado: 'Coahuila de Zaragoza', calle: 'Hidalgo', numero_exterior: '10', numero_interior: 'B', tipo_vialidad_id: 3, referencias: 'Portón' };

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
    const { f, c, ultimo } = await crear();
    c['cambiarModo']('municipio');
    c['filtrarEstado'](5); await espera(); c['filtrarMunicipio'](30);
    c['textoColonia'].set('Cen');
    f.detectChanges();
    expect(llamadas).toEqual([]);
    expect(ultimo().estado_id ?? null).toBeNull(); // el filtro no es el domicilio
    await c['buscarColonia']();
    expect(llamadas).toEqual(['asen:Cen']);
    await c['elegirSugerencia'](c['sugerencias']()[0]);
    expect(ultimo()).toMatchObject({ codigo_postal: '25060', asentamiento_id: 9, colonia: 'La Central', municipio_id: 30, estado_id: 5 });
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

  it('aviso de consistencia solo para el domicilio ya guardado, nunca por lo que se está buscando (16, 036)', async () => {
    const { f, c, el } = await crear({ ...DOMICILIO_GEO_VACIO, pais_id: 1, codigo_postal: '25060', estado_id: 19, estado: 'Nuevo León' });
    f.detectChanges();
    expect(el.textContent).toContain('no corresponde habitualmente a Nuevo León');
    c['editarCp']('66000');
    f.detectChanges();
    expect(c['avisoCpEstado']()).toBeNull();
  });

  it('91.4.3.2: asentamiento oficial SIN código postal: se vincula, no se inventa el CP y el usuario puede capturar uno', async () => {
    const { f, c, ultimo } = await crear({ ...DOMICILIO_GEO_VACIO, pais_id: 1, estado_id: 5, estado: 'Coahuila de Zaragoza', municipio_id: 30, municipio: 'Saltillo' });
    c['cambiarModo']('municipio');
    await espera();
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

  describe('036 · búsqueda separada del domicilio confirmado', () => {
    it('título y dos métodos excluyentes', async () => {
      const { el } = await crear();
      expect(el.textContent).toContain('¿Cómo deseas buscar tu domicilio?');
      expect(el.querySelectorAll('[role=radio][aria-checked=true]').length).toBe(1);
    });

    it('editar un cliente: escribir otro CP, cambiar de método o de estado no modifica ni borra su domicilio', async () => {
      const { f, c, el } = await crear(GUARDADO);
      const emitidos: DomicilioGeo[] = [];
      f.componentInstance.valorCambio.subscribe((v: DomicilioGeo) => emitidos.push(v));
      c['editarCp']('38000'); f.detectChanges();
      expect(f.componentInstance.pendiente()).toBe(true);
      expect(el.textContent).toContain('se conserva hasta que elijas otra ubicación');
      c['cambiarModo']('municipio'); await espera(); c['filtrarEstado'](19); await espera(); f.detectChanges();
      c['cambiarModo']('cp'); f.detectChanges();
      expect(emitidos).toEqual([]);
      expect(c['cpEnEdicion']()).toBe('25060'); // vuelve a lo que tiene el domicilio, no a lo escrito en el otro método
      expect(f.componentInstance.pendiente()).toBe(false);
      expect(llamadas).toEqual([]);
    });

    it('caso reportado: CP 25903 + Guanajuato/Celaya + «Madero» no se mezclan ni avisan', async () => {
      const { f, c, el, ultimo } = await crear();
      c['editarCp']('25903'); f.detectChanges();
      c['cambiarModo']('municipio'); c['filtrarEstado'](19); await espera(); c['filtrarMunicipio'](30); c['textoColonia'].set('Madero'); f.detectChanges();
      expect(ultimo()).toEqual({ ...DOMICILIO_GEO_VACIO, pais_id: 1 });
      expect(el.querySelector('[role=alert]')).toBeNull();
      c['cambiarModo']('cp'); f.detectChanges();
      expect(c['cpEnEdicion']()).toBe('');
      expect(c['textoColonia']()).toBe('');
      expect(c['filtroMunicipio']()).toBeNull();
    });

    it('elegir una ubicación conserva calle, números, vialidad y referencias, y no arrastra ciudad ni localidad de otro municipio', async () => {
      const { c, ultimo } = await crear({ ...GUARDADO, codigo_postal: '64000', municipio_id: 99, municipio: 'Monterrey', localidad: 'Monterrey', ciudad: 'Monterrey', localidad_id: 7 });
      c['editarCp']('25060'); await c['buscarCp']();
      expect(ultimo()).toMatchObject({ codigo_postal: '25060', municipio_id: 30, localidad: null, localidad_id: null, ciudad: null, calle: 'Hidalgo', numero_exterior: '10', numero_interior: 'B', tipo_vialidad_id: 3, referencias: 'Portón' });
    });

    it('ignora la respuesta que llega después de cambiar de método', async () => {
      const { f, c } = await crear(GUARDADO);
      let responder: (v: unknown) => void = () => undefined;
      const original = api.consultarCp;
      (api as Record<string, unknown>)['consultarCp'] = () => new Promise((r) => (responder = r));
      const emitidos: DomicilioGeo[] = [];
      f.componentInstance.valorCambio.subscribe((v: DomicilioGeo) => emitidos.push(v));
      c['editarCp']('25060'.replace('60', '61'));
      const p = c['buscarCp']();
      c['cambiarModo']('municipio');
      responder({ codigo: '25061', total: 1, combinaciones: [{ asentamiento_id: 5, nombre: 'Tardía', municipio_id: 30, municipio: 'Saltillo', estado_id: 5, estado: 'Coahuila' }] });
      await p;
      (api as Record<string, unknown>)['consultarCp'] = original;
      expect(emitidos).toEqual([]);
      expect(c['consultaCp']()).toBeNull();
    });

    it('CP compartido por varios municipios: ofrece solo los compatibles y no elige por el usuario', async () => {
      const { c, ultimo } = await crear();
      const x = (id: number, m: number, mn: string) => ({ asentamiento_id: id, nombre: 'C' + id, tipo_asentamiento: 'Colonia', municipio_id: m, municipio: mn, estado_id: 5, estado: 'Coahuila', ciudad_id: null, ciudad: null, localidad_id: null, localidad: null, origen: 'oficial' });
      c['consultaCp'].set({ codigo: '25900', total: 3, combinaciones: [x(1, 27, 'Ramos Arizpe'), x(2, 30, 'Saltillo'), x(3, 30, 'Saltillo')] });
      expect(c['municipiosDelCp']().map((m: { nombre: string }) => m.nombre)).toEqual(['Ramos Arizpe', 'Saltillo']);
      expect(c['municipioDelCp']()).toBeNull();
      expect(c['estadoDelCp']()).toBe('Coahuila');
      c['municipioCp'].set(30);
      expect(c['combinacionesVisibles']().length).toBe(2);
      expect(ultimo().codigo_postal ?? null).toBeNull();
    });

    it('solo código postal sin colonia, y quitar la ubicación, son acciones explícitas', async () => {
      const { c, ultimo } = await crear(GUARDADO);
      c['editarCp']('99999'); await c['buscarCp']();
      expect(ultimo().codigo_postal).toBe('25060');
      c['usarSoloCp']();
      expect(ultimo()).toMatchObject({ codigo_postal: '99999', colonia: null, asentamiento_id: null, municipio_id: null, estado_id: null, calle: 'Hidalgo' });
      c['quitarUbicacionPostal']();
      expect(ultimo()).toMatchObject({ codigo_postal: null, estado: null, calle: 'Hidalgo' });
    });

    it('colonia con varios códigos postales: se pide el CP, no se inventa', async () => {
      const { f, c, el, ultimo } = await crear(GUARDADO);
      c['cambiarModo']('municipio'); await espera();
      await c['elegirSugerencia']({ asentamiento_id: 88, nombre: 'Grande', tipo_asentamiento: 'Colonia', codigo_postal: '25010', codigos_postales: 3, ciudad: null });
      f.detectChanges();
      expect(ultimo()).toMatchObject({ asentamiento_id: 88, codigo_postal: null, municipio_id: 30 });
      expect(el.textContent).toContain('varios códigos postales');
    });
  });
});
