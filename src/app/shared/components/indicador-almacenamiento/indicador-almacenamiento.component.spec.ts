import { TestBed } from '@angular/core/testing';
import { IndicadorAlmacenamientoComponent, ResumenAlmacenamiento, bytesLegibles, sinEspacio } from './indicador-almacenamiento.component';

/** Mandato 91.4.3.5 — correcciones 146–148 (indicador, advertencia al 80 %, capacidad alcanzada). */
describe('91.4.3.5 · indicador de almacenamiento', () => {
  const base: ResumenAlmacenamiento = {
    cuota_bytes: 500 * 1048576, cuota_origen: 'empresa', ocupado_bytes: 125 * 1048576, reservado_bytes: 0, confirmado_bytes: 125 * 1048576,
    disponible_bytes: 375 * 1048576, porcentaje: 25, documentos: 40, pendientes: 0, estado: 'normal', fecha_cuota: null,
  };
  async function pintar(r: Partial<ResumenAlmacenamiento>, detalle = false) {
    await TestBed.configureTestingModule({ imports: [IndicadorAlmacenamientoComponent] }).compileComponents();
    const f = TestBed.createComponent(IndicadorAlmacenamientoComponent);
    f.componentRef.setInput('resumen', { ...base, ...r });
    f.componentRef.setInput('detalle', detalle);
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  }
  it('normal: usado de capacidad, barra y detalle; sin avisos', async () => {
    const el = await pintar({}, true);
    expect(el.textContent).toContain('125 MiB de 500 MiB (25%)');
    expect(el.textContent).toContain('Disponible375 MiB');
    expect(el.querySelector('.ia-barra span')!.getAttribute('style')).toContain('25%');
    expect(el.querySelector('.ia-aviso')).toBeNull();
  });
  it('sin capacidad: «Capacidad no configurada», nunca «ilimitado»', async () => {
    const el = await pintar({ cuota_bytes: null, cuota_origen: null, disponible_bytes: null, porcentaje: null, estado: 'sin_configurar' });
    expect(el.textContent).toContain('Capacidad no configurada');
    expect(el.textContent?.toLowerCase()).not.toContain('ilimitad');
  });
  it('80 % advierte sin bloquear; lleno/excedida bloquean nuevas cargas', async () => {
    const el = await pintar({ porcentaje: 82.5, estado: 'advertencia' });
    expect(el.textContent).toContain('Estás utilizando el 82.5% de tu espacio de almacenamiento.');
    expect(sinEspacio({ ...base, estado: 'advertencia' })).toBe(false);
    expect(sinEspacio({ ...base, estado: 'lleno' })).toBe(true);
    expect(sinEspacio({ ...base, estado: 'excedida' })).toBe(true);
    expect(bytesLegibles(1536)).toBe('2 KiB');
    expect(bytesLegibles(2 * 1024 ** 3)).toBe('2 GiB');
  });
});
