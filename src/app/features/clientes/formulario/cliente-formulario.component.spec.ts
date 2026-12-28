import { TestBed } from '@angular/core/testing';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { AuthService } from '../../../core/services/auth.service';
import { LicenciaModulosService } from '../../../core/services/licencia-modulos.service';
import { ToastService } from '../../../shared/services/toast.service';
import { GeografiaApiService } from '../../../shared/geografia/geografia-api.service';
import { ClientesApiService } from '../servicios/clientes-api.service';
import { ClienteFormularioComponent } from './cliente-formulario.component';
import { primerError, validarCliente } from './validacion-cliente';

/** Mandato 91.4.3.2 — correcciones 101 a 105, 107 y 108 (formulario de Clientes por pestañas). */
describe('91.4.3.2 · validación integral del cliente', () => {
  const base = {
    nombre: 'Ana', telefono: '', correo: '', tipo_persona: null, tipo_cliente_id: null, clasificacion_id: null, origen_id: null,
    responsable_usuario_id: null, es_extranjero: false, rfc: '', razon_social: '', regimen_fiscal_clave: null, uso_cfdi_clave: '',
    correo_facturacion: '', pais: 'México', codigo_postal: '',
  };
  const ctx = { obligatorios: ['nombre'], licClientes: true, camposDefinidos: [], valoresCampos: {}, esGenerico: false };

  it('un cliente básico válido no tiene errores', () => {
    expect(validarCliente(base, ctx)).toEqual([]);
  });

  it('ubica cada error en su pestaña y el primero sigue el orden visual', () => {
    const e = validarCliente({ ...base, nombre: '', rfc: 'MAL', codigo_postal: '123' }, { ...ctx, obligatorios: ['nombre', 'rfc'] });
    expect(e.map((x) => `${x.pestana}:${x.campo}`)).toEqual(['general:nombre', 'fiscal:rfc', 'domfiscal:codigo_postal']);
    expect(primerError([...e].reverse())?.campo).toBe('nombre');
  });

  it('mismas reglas que el servidor: RFC/tipo de persona, uso CFDI, correos y CP de 5 dígitos', () => {
    const e = validarCliente(
      { ...base, tipo_persona: 'moral', rfc: 'GODE561231GR8', uso_cfdi_clave: 'G3', correo_facturacion: 'x@', correo: 'a@b', codigo_postal: '2506' },
      ctx,
    );
    expect(e.map((x) => x.campo).sort()).toEqual(['codigo_postal', 'correo', 'correo_facturacion', 'rfc', 'uso_cfdi_clave']);
    expect(validarCliente({ ...base, rfc: 'XAXX010101000', tipo_persona: 'moral' }, ctx)).toEqual([]); // genérico
    expect(validarCliente({ ...base, pais: 'Estados Unidos', codigo_postal: '90210-1234' }, ctx)).toEqual([]); // extranjero
  });

  it('obligatorios configurables y campos personalizados (solo con licencia Clientes)', () => {
    const c = { ...ctx, obligatorios: ['nombre', 'codigo_postal', 'origen_id'], camposDefinidos: [{ clave: 'giro', nombre: 'Giro', obligatorio: true }] };
    expect(validarCliente(base, c).map((x) => `${x.pestana}:${x.campo}`)).toEqual(['general:origen_id', 'domfiscal:codigo_postal', 'adicionales:campo:giro']);
    expect(validarCliente(base, { ...c, licClientes: false }).map((x) => x.campo)).toEqual(['codigo_postal']);
  });
});

describe('91.4.3.2 · formulario de Clientes por pestañas', () => {
  const llamadas: string[] = [];
  let licencias = ['clientes', 'ventas'];
  const fiscal = {
    rfc: 'GODE561231GR8', version: 'v1', razon_social: 'Ana SA', tipo_persona: 'fisica', es_extranjero: false, regimen_fiscal: null,
    regimen_fiscal_clave: null, uso_cfdi_clave: 'G03', correo_facturacion: null, id_fiscal_extranjero: null,
    domicilio_fiscal: { pais: 'México', codigo_postal: '25060', colonia: 'La Central', municipio: 'Saltillo', estado: 'Coahuila de Zaragoza' },
  };
  const respuestas: Record<string, unknown> = {
    parametros: { campos_obligatorios: ['nombre'], notas_habilitadas: true, responsable_predeterminado_usuario_id: null },
    fichaGeneral: { id: 7, clave: '000007', nombre: 'Ana', telefono: null, correo: null, es_generico: false, activo: true, version: 'v1', informacion_adicional: [] },
    fichaFiscal: fiscal,
    fichaDomicilios: { domicilios: [], domicilio_fiscal: null },
    fichaContactos: { contactos: [] },
    fichaVentas: { lista_precio_predeterminada_id: null },
    alta: { ok: true, id: 9, clave: '000009', nombre: 'Ana' },
    actualizar: { ok: true, id: 7, clave: '000007' },
  };
  const argumentos: Record<string, unknown[]> = {};
  const api = new Proxy({} as Record<string, unknown>, {
    get: (_t, k: string) => async (...a: unknown[]) => {
      llamadas.push(k);
      argumentos[k] = a;
      return k in respuestas ? respuestas[k] : [];
    },
  });
  const geo = new Proxy({} as Record<string, unknown>, {
    get: (_t, k: string) => async () => (k === 'paises' ? [{ id: 1, iso2: 'MX', nombre: 'México', catalogo_postal: true, cp_regex: '^[0-9]{5}$', cp_ejemplo: '25060' }] : []),
  });
  const avisos: string[] = [];
  const toast = { error: (m: string) => avisos.push(m), advertencia: (m: string) => avisos.push(m), info: () => undefined, exito: () => undefined };

  async function crear(clienteId: number | null) {
    (FUNCIONES_SERVIDOR as { catalogoGeografico: boolean; moduloClientes: boolean }).catalogoGeografico = true;
    (FUNCIONES_SERVIDOR as { moduloClientes: boolean }).moduloClientes = true;
    llamadas.length = 0;
    avisos.length = 0;
    await TestBed.configureTestingModule({
      imports: [ClienteFormularioComponent],
      providers: [
        { provide: ClientesApiService, useValue: api },
        { provide: GeografiaApiService, useValue: geo },
        { provide: ToastService, useValue: toast },
        { provide: AuthService, useValue: { usuarioActual: () => ({ id: 5, role: 'admin' }) } },
        { provide: LicenciaModulosService, useValue: { habilitado: (m: string) => licencias.includes(m) } },
      ],
    }).compileComponents();
    const f = TestBed.createComponent(ClienteFormularioComponent);
    f.componentRef.setInput('clienteId', clienteId);
    f.detectChanges();
    await asentar(f);
    return { f, c: f.componentInstance as unknown as Record<string, any>, el: f.nativeElement as HTMLElement };
  }
  async function asentar(f: { detectChanges(): void }) {
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 0));
      f.detectChanges();
    }
  }
  const pestanas = (el: HTMLElement) => [...el.querySelectorAll('.cf-tabs .tab-btn')].map((b) => b.textContent!.replace('!', '').trim());
  async function abrir(f: { detectChanges(): void }, el: HTMLElement, id: string) {
    el.querySelector<HTMLButtonElement>(`[data-pestana="${id}"]`)!.click();
    await asentar(f);
  }

  beforeEach(() => {
    licencias = ['clientes', 'ventas'];
    TestBed.resetTestingModule();
  });

  it('101: seis pestañas en el orden aprobado; con solo Ventas, General · Datos fiscales · Domicilio fiscal · Adicionales', async () => {
    let { el } = await crear(null);
    expect(pestanas(el)).toEqual(['General', 'Datos fiscales', 'Domicilio fiscal', 'Domicilios adicionales', 'Contactos', 'Adicionales']);
    TestBed.resetTestingModule();
    licencias = ['ventas'];
    ({ el } = await crear(null));
    expect(pestanas(el)).toEqual(['General', 'Datos fiscales', 'Domicilio fiscal', 'Adicionales']);
  });

  it('102/108: Datos fiscales no contiene la dirección; el domicilio fiscal vive solo en su pestaña', async () => {
    const { f, el } = await crear(null);
    await abrir(f, el, 'fiscal');
    const panelFiscal = el.querySelectorAll('.cf-panel')[1] as HTMLElement;
    expect(panelFiscal.querySelector('app-domicilio-captura')).toBeNull();
    expect(panelFiscal.querySelector('[data-campo="rfc"]')).not.toBeNull();
    expect(panelFiscal.textContent).toContain('Código postal fiscal');
    await abrir(f, el, 'domfiscal');
    expect(el.querySelectorAll('app-domicilio-captura').length).toBe(1);
  });

  it('104: cambiar de pestaña conserva lo capturado y no recrea la pestaña', async () => {
    const { f, c, el } = await crear(null);
    c['cambiar']('nombre', 'Comercial Norte');
    await abrir(f, el, 'fiscal');
    c['cambiar']('rfc', 'CNO010101AB1');
    const panel = el.querySelector('[data-campo="rfc"]');
    await abrir(f, el, 'general');
    await abrir(f, el, 'fiscal');
    expect(el.querySelector('[data-campo="rfc"]')).toBe(panel);
    expect(c['m']().nombre).toBe('Comercial Norte');
    expect(c['m']().rfc).toBe('CNO010101AB1');
  });

  it('107: volver a Domicilios adicionales no repite la consulta', async () => {
    const { f, el } = await crear(7);
    llamadas.length = 0;
    await abrir(f, el, 'domicilios');
    await abrir(f, el, 'general');
    await abrir(f, el, 'domicilios');
    await abrir(f, el, 'contactos');
    await abrir(f, el, 'domicilios');
    expect(llamadas.filter((x) => x === 'fichaDomicilios').length).toBe(1);
  });

  it('105: Guardar desde cualquier pestaña valida todo, marca pestañas y lleva al primer campo inválido sin llamar al servidor', async () => {
    const { f, c, el } = await crear(null);
    c['cambiar']('nombre', '');
    c['cambiar']('codigo_postal', '123');
    await abrir(f, el, 'adicionales');
    llamadas.length = 0;
    await c['guardar']();
    await asentar(f);
    expect(llamadas).not.toContain('alta');
    expect(c['pestana']()).toBe('general');
    const marcadas = [...el.querySelectorAll('.cf-tab-error')].map((b) => b.getAttribute('data-pestana'));
    expect(marcadas).toEqual(['general', 'domfiscal']);
    expect(document.activeElement?.getAttribute('data-campo')).toBe('nombre');
    expect(el.querySelector('.cf-resumen-errores')?.textContent).toContain('General, Domicilio fiscal');
  });

  it('108: el alta envía el domicilio fiscal en el núcleo (una sola llamada, sin duplicarlo en domicilios)', async () => {
    const { c } = await crear(null);
    c['cambiar']('nombre', 'Ana');
    c['cambiarFiscal']({ pais: 'México', pais_id: 1, codigo_postal: '25060', estado: 'Coahuila de Zaragoza', estado_id: 5, municipio: 'Saltillo', municipio_id: 30,
      ciudad: null, ciudad_id: null, localidad: null, localidad_id: null, colonia: 'La Central', asentamiento_id: 9, solicitud_alta_id: null, tipo_vialidad_id: null,
      calle: 'Juárez', numero_exterior: '10', numero_interior: null });
    await c['guardar']();
    expect(llamadas.filter((x) => x === 'alta').length).toBe(1);
    const datos = argumentos['alta'][0] as Record<string, unknown>;
    expect(datos['codigo_postal']).toBe('25060');
    expect(datos['colonia']).toBe('La Central');
    expect(datos['domicilios']).toBeUndefined();
  });

  describe('91.4.3.3 · GPS del domicilio fiscal (D-85, correcciones 109–117)', () => {
    const banderas = FUNCIONES_SERVIDOR as unknown as { gpsDomicilioFiscal: boolean };
    const gps = { latitud: 25.4232, longitud: -101.0053, precision_metros: 12, origen_ubicacion: 'gps' as const };
    let pedidas = 0;
    beforeEach(() => {
      pedidas = 0;
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: () => pedidas++ } });
    });
    afterEach(() => (banderas.gpsDomicilioFiscal = false));

    it('117: sin el script 130 (bandera apagada) no hay GPS fiscal ni se envían coordenadas', async () => {
      banderas.gpsDomicilioFiscal = false;
      const { f, c, el } = await crear(null);
      await abrir(f, el, 'domfiscal');
      expect(el.querySelector('.dc-geo')).toBeNull();
      expect(el.querySelector('.cf-desplegable')).toBeNull();
      c['cambiar']('nombre', 'Ana');
      c['cambiarFiscal']({ ...c['valorFiscal'](), ...gps });
      await c['guardar']();
      expect(Object.keys(argumentos['alta'][0] as object)).not.toContain('latitud');
    });

    it('Estabilización 003: la pestaña Domicilio fiscal no muestra Geolocalización ni Información geográfica adicional, ni pide permiso', async () => {
      banderas.gpsDomicilioFiscal = true;
      const { f, el } = await crear(null);
      await abrir(f, el, 'domfiscal');
      expect(el.querySelector('.dc-geo')).toBeNull();
      expect(el.querySelector('.dc-plegable')).toBeNull();
      expect(el.querySelector('.cf-desplegable')).toBeNull();
      expect(el.textContent).not.toContain('Geolocalización');
      expect(el.textContent).not.toContain('Información geográfica adicional');
      expect(pedidas).toBe(0);
    });

    it('Estabilización 003: cambiar la dirección fiscal conserva coordenadas, ciudad y localidad ocultas (no se envían en nulo)', async () => {
      banderas.gpsDomicilioFiscal = true;
      respuestas['fichaFiscal'] = { ...fiscal, domicilio_fiscal: { ...fiscal.domicilio_fiscal, ...gps, ciudad: 'Saltillo', localidad: 'Saltillo', fecha_geolocalizacion: '2026-12-14T10:00:00Z' } };
      const { c } = await crear(7);
      c['cambiarFiscal']({ ...c['valorFiscal'](), calle: 'Nueva calle', numero_exterior: '99' });
      await c['guardar']();
      const enviado = argumentos['actualizar'][1] as Record<string, unknown>;
      expect(enviado).toMatchObject({ calle: 'Nueva calle', numero_exterior: '99' });
      for (const k of ['latitud', 'longitud', 'precision_metros', 'origen_ubicacion', 'ciudad', 'localidad']) expect(Object.keys(enviado)).not.toContain(k);
      respuestas['fichaFiscal'] = fiscal;
    });

    it('109/111: el alta envía latitud, longitud, precisión y origen confirmados (fecha y usuario los fija el servidor)', async () => {
      banderas.gpsDomicilioFiscal = true;
      const { c } = await crear(null);
      c['cambiar']('nombre', 'Ana');
      c['cambiarFiscal']({ ...c['valorFiscal'](), ...gps });
      await c['guardar']();
      const d = argumentos['alta'][0] as Record<string, unknown>;
      expect(d).toMatchObject(gps);
      expect(d['fecha_geolocalizacion']).toBeUndefined();
      expect(d['usuario_geolocalizacion_id']).toBeUndefined();
    });

    it('112/115: editar otro dato conserva la ubicación (no se envía); eliminarla envía las cuatro llaves en nulo', async () => {
      banderas.gpsDomicilioFiscal = true;
      respuestas['fichaFiscal'] = { ...fiscal, domicilio_fiscal: { ...fiscal.domicilio_fiscal, ...gps, fecha_geolocalizacion: '2026-12-14T10:00:00Z' } };
      const { c } = await crear(7);
      expect(c['valorFiscal']().latitud).toBe(25.4232);
      c['cambiar']('telefono', '8441234567');
      await c['guardar']();
      expect(argumentos['actualizar'][1]).toEqual({ telefono: '8441234567' });
      c['cambiarFiscal']({ ...c['valorFiscal'](), latitud: null, longitud: null, precision_metros: null, origen_ubicacion: null });
      await c['guardar']();
      expect(argumentos['actualizar'][1]).toMatchObject({ latitud: null, longitud: null, precision_metros: null, origen_ubicacion: null });
      respuestas['fichaFiscal'] = fiscal;
    });
  });

  it('edición: un dato histórico sin tocar no bloquea guardar otro cambio (lo decide el servidor)', async () => {
    respuestas['fichaFiscal'] = { ...fiscal, tipo_persona: 'moral' }; // RFC de 13 con persona moral (histórico)
    const { c } = await crear(7);
    c['cambiar']('telefono', '8441234567');
    await c['guardar']();
    expect(llamadas).toContain('actualizar');
    expect(argumentos['actualizar'][1]).toEqual({ telefono: '8441234567' });
    respuestas['fichaFiscal'] = fiscal;
  });
});
