import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ClientesInicioComponent } from './clientes-inicio.component';

describe('Mandato 91.4.1 · D-50 · Inicio de Clientes', () => {
  it('muestra solo funcionalidades disponibles: sin mosaicos «Próximamente» ni grupos vacíos', async () => {
    await TestBed.configureTestingModule({ imports: [ClientesInicioComponent], providers: [provideRouter([])] }).compileComponents();
    const f = TestBed.createComponent(ClientesInicioComponent);
    f.detectChanges();
    const el: HTMLElement = f.nativeElement;
    const grupos = Array.from(el.querySelectorAll('.catalog-group-title')).map((h) => h.childNodes[0].textContent?.trim());
    const mosaicos = Array.from(el.querySelectorAll('a.module-tile .module-tile-label')).map((m) => m.textContent?.trim());
    expect(grupos).toEqual(['Proceso', 'Catálogos', 'Configuración']);
    expect(mosaicos).toEqual([
      'Clientes', 'Tipos de clientes', 'Clasificaciones', 'Origen del cliente', 'Tipos de domicilios', 'Tipos de contactos',
      'Parámetros generales', 'Campos personalizados',
    ]);
    expect(el.textContent).not.toContain('Próximamente');
    for (const t of ['Prospectos', 'Dashboard', 'Historial de clientes', 'Análisis de clientes']) expect(el.textContent).not.toContain(t);
    expect(el.querySelectorAll('[aria-disabled="true"]').length).toBe(0);
  });
});
