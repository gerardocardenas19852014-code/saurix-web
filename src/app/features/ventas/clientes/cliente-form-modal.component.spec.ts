import { provideRouter } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { FUNCIONES_SERVIDOR } from '../../../core/config/funciones-servidor';
import { DataClientService } from '../../../core/services/data-client.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { ToastService } from '../../../shared/services/toast.service';
import { GeografiaApiService } from '../../../shared/geografia/geografia-api.service';
import { ClienteFormModalComponent } from './cliente-form-modal.component';
import { Cliente } from './cliente.model';

/** Mandato 91.4.3.2 — corrección 106 (Ventas › Clientes con pestañas) y 81 (Cobro sigue simple). */
describe('91.4.3.2 · Ventas › Clientes', () => {
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const lecturas: string[] = [];
  let filaNucleo: Record<string, unknown> = {};

  /** Cadena mínima de supabase-js: schema().from().select().eq().maybeSingle() / .order().limit() / rpc(). */
  const consulta = (tabla: string) => {
    const q: Record<string, unknown> = {};
    const yo = () => q;
    Object.assign(q, {
      select: (cols: string) => (lecturas.push(`${tabla}:${cols.split(',')[0]}`), q),
      eq: yo, order: yo,
      limit: () => Promise.resolve({ data: tabla === 'uso_cfdi' ? [{ clave: 'G03', descripcion: 'Gastos en general', aplica_fisica: true, aplica_moral: true }] : [], error: null }),
      maybeSingle: () => Promise.resolve({ data: filaNucleo, error: null }),
    });
    return q;
  };
  const sb = {
    cliente: {
      schema: () => ({
        from: consulta,
        rpc: (fn: string, args: Record<string, unknown>) => {
          rpcs.push({ fn, args });
          return Promise.resolve({ data: { ok: true, id: 3 }, error: null });
        },
      }),
    },
  };
  const data = { list: () => of([]), getById: () => of({ id: 3, nombre: 'X' }) };
  const geo = new Proxy({} as Record<string, unknown>, { get: () => async () => [] });
  const toast = { error: () => undefined, advertencia: () => undefined, info: () => undefined, exito: () => undefined };

  async function crear(modo: 'completo' | 'rapido', cliente: Cliente | null = null) {
    (FUNCIONES_SERVIDOR as { catalogoGeografico: boolean }).catalogoGeografico = true;
    rpcs.length = 0;
    lecturas.length = 0;
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [ClienteFormModalComponent],
      providers: [
        { provide: SupabaseService, useValue: sb },
        { provide: AuthService, useValue: { usuarioActual: () => ({ esSuperadmin: false }) } },
        provideRouter([]),
        { provide: DataClientService, useValue: data },
        { provide: GeografiaApiService, useValue: geo },
        { provide: ToastService, useValue: toast },
      ],
    }).compileComponents();
    const f = TestBed.createComponent(ClienteFormModalComponent);
    f.componentRef.setInput('modo', modo);
    f.componentRef.setInput('clienteEnEdicion', cliente);
    f.componentRef.setInput('visible', true);
    await asentar(f);
    return { f, c: f.componentInstance as unknown as Record<string, any>, el: f.nativeElement as HTMLElement };
  }
  async function asentar(f: { detectChanges(): void }) {
    for (let i = 0; i < 6; i++) {
      f.detectChanges();
      await new Promise((r) => setTimeout(r, 0));
    }
    f.detectChanges();
  }
  const tabs = (el: HTMLElement) => [...el.querySelectorAll('.tab-btn')].map((b) => b.textContent!.replace('!', '').trim());

  it('004: sin catálogo del SAT avisa dónde se administra, sin enlace para quien no lo administra', async () => {
    const { f, c, el } = await crear('completo');
    c['ir']('fiscal');
    await asentar(f);
    expect(el.textContent).toContain('El administrador de Saurix lo carga en Catálogos generales › Fiscales');
    expect(el.querySelector('a[href*="regimenes-fiscales"]')).toBeNull();
  });

  it('modo completo: General · Datos fiscales · Domicilio fiscal; el RFC está en Datos fiscales', async () => {
    const { f, c, el } = await crear('completo');
    expect(tabs(el)).toEqual(['General', 'Datos fiscales', 'Domicilio fiscal']);
    expect(el.querySelector('[formcontrolname="rfc"]')).toBeNull(); // pestaña aún no abierta
    c['ir']('fiscal');
    await asentar(f);
    expect(el.querySelector('[formcontrolname="rfc"]')).not.toBeNull();
    expect(el.querySelector('[formcontrolname="razonSocial"]')).not.toBeNull();
    expect(el.querySelectorAll('app-domicilio-captura').length).toBe(0);
    c['ir']('domfiscal');
    await asentar(f);
    expect(el.querySelectorAll('app-domicilio-captura').length).toBe(1);
  });

  it('guardar sin RFC: no llama al servidor, marca Datos fiscales y abre esa pestaña', async () => {
    const { f, c, el } = await crear('completo');
    c['form'].controls.nombre.setValue('Paletería');
    await c['guardar']();
    await asentar(f);
    expect(rpcs.length).toBe(0);
    expect(c['pestana']()).toBe('fiscal');
    expect([...el.querySelectorAll('.cfm-tab-error')].map((b) => b.textContent!.replace('!', '').trim())).toEqual(['Datos fiscales']);
    expect((document.activeElement as HTMLElement | null)?.getAttribute('formcontrolname')).toBe('rfc');
  });

  it('alta completa por ventas.fn_cliente_guardar con los datos fiscales del núcleo (licencia de solo Ventas)', async () => {
    const { c } = await crear('completo');
    const fc = c['form'].controls;
    fc.nombre.setValue('Paletería');
    fc.rfc.setValue('pal010101ab1');
    fc.tipoPersona.setValue('moral');
    fc.razonSocial.setValue('Paletería SA de CV');
    fc.usoCfdiClave.setValue('g03');
    fc.correoFacturacion.setValue('facturas@paleteria.mx');
    await c['guardar']();
    expect(rpcs.length).toBe(1);
    expect(rpcs[0].fn).toBe('fn_cliente_guardar');
    const d = rpcs[0].args['p_datos'] as Record<string, unknown>;
    expect(d).toMatchObject({ rfc: 'PAL010101AB1', tipo_persona: 'moral', razon_social: 'Paletería SA de CV', uso_cfdi_clave: 'G03', correo_facturacion: 'facturas@paleteria.mx' });
    expect(rpcs[0].args['p_clave_operacion']).toBeTruthy(); // idempotencia del alta
  });

  it('edición: lee los datos fiscales extendidos del núcleo y no los borra', async () => {
    filaNucleo = { tipo_persona: 'fisica', razon_social: 'Ana López', uso_cfdi_clave: 'G03', correo_facturacion: null, id_fiscal_extranjero: null };
    const cliente = { id: 3, nombre: 'Ana', rfc: 'LOAA800101AB1', esExtranjero: false, activo: true, fechaModificacion: '2026-12-01T00:00:00Z' } as unknown as Cliente;
    const { c } = await crear('completo', cliente);
    expect(lecturas.some((l) => l.startsWith('cliente:tipo_persona'))).toBe(true);
    expect(c['form'].controls.razonSocial.value).toBe('Ana López');
    await c['guardar']();
    const d = rpcs[0].args['p_datos'] as Record<string, unknown>;
    expect(d['razon_social']).toBe('Ana López');
    expect(rpcs[0].args['p_version']).toBe('2026-12-01T00:00:00Z');
    filaNucleo = {};
  });

  it('81: el modo rápido (Cobro) no muestra pestañas y conserva el RFC a la vista', async () => {
    const { el } = await crear('rapido');
    expect(tabs(el)).toEqual([]);
    expect(el.querySelector('[formcontrolname="rfc"]')).not.toBeNull();
    expect(el.textContent).toContain('Datos fiscales y domicilio (opcional para venta rápida)');
    expect(el.querySelectorAll('app-domicilio-captura').length).toBe(0);
  });
});
