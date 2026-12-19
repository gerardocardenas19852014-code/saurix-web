import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../../../core/services/supabase.service';
import { ToastService } from '../../../shared/services/toast.service';
import { CapacidadServicioComponent, bytesDecimales } from './capacidad-servicio.component';
import { mensajeErrorClientes } from '../../clientes/servicios/clientes-errores';

/** Mandato 91.4.3.9 — correcciones 196/200: capacidad física del servicio (solo administrador global). */
describe('91.4.3.9 · capacidad física del servicio', () => {
  let llamadas: { fn: string; args: Record<string, unknown> }[];
  let sinPermiso: boolean;
  const resumen = {
    capacidad_bytes: 1000000000, margen_bytes: 100000000, operativa_bytes: 900000000, otros_buckets_bytes: 1005906,
    ocupado_bytes: 1005906, disponible_operativo_bytes: 898994094, asignado_logico_bytes: 1048576000, empresas_con_cuota: 2,
    diferencia_asignado_operativo_bytes: 148576000, sobreasignacion: true, porcentaje: 0.1, fecha_conciliacion: null,
    fecha_modificacion: '2026-12-19T03:07:16Z',
  };
  beforeEach(() => {
    llamadas = []; sinPermiso = false;
    const cliente = {
      schema: () => ({
        rpc: async (fn: string, args: Record<string, unknown>) => {
          llamadas.push({ fn, args });
          if (sinPermiso) return { data: null, error: { code: '42501', message: 'SIN_PERMISO: solo administradores globales de Saurix.' } };
          return { data: resumen, error: null };
        },
      }),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: { cliente } },
        { provide: ToastService, useValue: { error: () => undefined, exito: () => undefined } },
      ],
    });
  });

  it('unidades decimales del proveedor (no MiB)', () => {
    expect(bytesDecimales(1000000000)).toContain('1');
    expect(bytesDecimales(1000000000)).toContain('GB');
    expect(bytesDecimales(148576000)).toContain('148.6');
    expect(bytesDecimales(-5000000)).toContain('−');
  });

  it('administrador global: muestra capacidad, margen, sobreasignación y la nota explicativa', async () => {
    const f = TestBed.createComponent(CapacidadServicioComponent);
    f.detectChanges(); await f.whenStable(); f.detectChanges();
    const t = (f.nativeElement as HTMLElement).textContent ?? '';
    expect(t).toContain('Capacidad física del servicio');
    expect(t).toContain('Margen de seguridad');
    expect(t).toContain('superan la capacidad operativa');
    expect(llamadas.map((x) => x.fn)).toEqual(['fn_almacenamiento_proyecto']);
  });

  it('sin permiso: el bloque no se muestra y no se reintenta', async () => {
    sinPermiso = true;
    const f = TestBed.createComponent(CapacidadServicioComponent);
    f.detectChanges(); await f.whenStable(); f.detectChanges();
    expect((f.nativeElement as HTMLElement).textContent?.trim()).toBe('');
    expect(llamadas.length).toBe(1);
  });

  it('guardar envía bytes decimales y la fecha para la concurrencia optimista', async () => {
    const f = TestBed.createComponent(CapacidadServicioComponent);
    f.detectChanges(); await f.whenStable();
    const c = f.componentInstance as unknown as { capGb: { set(v: number): void }; margenMb: { set(v: number): void }; guardar(): Promise<void> };
    c.capGb.set(1.5); c.margenMb.set(150);
    await c.guardar();
    const g = llamadas.find((x) => x.fn === 'fn_almacenamiento_proyecto_configurar');
    expect(g?.args).toEqual({ p_capacidad_bytes: 1500000000, p_margen_bytes: 150000000, p_fecha_modificacion: '2026-12-19T03:07:16Z' });
  });

  it('mensajes comerciales distinguen empresa llena y servicio insuficiente, sin textos internos', () => {
    const emp = mensajeErrorClientes({ message: 'CUOTA_EXCEDIDA: la empresa alcanzó su límite' });
    const srv = mensajeErrorClientes({ message: 'CAPACIDAD_PROYECTO_INSUFICIENTE: la capacidad general del servicio es temporalmente insuficiente.' });
    expect(emp).not.toBe(srv);
    expect(srv).toContain('capacidad general del servicio');
    expect(srv).not.toMatch(/CAPACIDAD_|script|tabla|privado/);
  });
});
