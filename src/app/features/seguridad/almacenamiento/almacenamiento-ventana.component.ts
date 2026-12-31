import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { EmpresaSesionService } from '../../../core/services/empresa-sesion.service';
import { AlmacenamientoUsoComponent } from './almacenamiento-uso.component';
import { PanelGlobalComponent } from './panel-global.component';

/** 015 — Seguridad › Almacenamiento y uso: el administrador global ve todas las empresas; cualquier otra persona, y él mismo mientras
 *  atiende a una empresa en modo soporte, solo la empresa en la que trabaja. El servidor vuelve a validar cada consulta. */
@Component({
  selector: 'app-almacenamiento-ventana',
  standalone: true,
  imports: [AlmacenamientoUsoComponent, PanelGlobalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (vista() === 'global') {<app-panel-global />} @else if (vista() === 'empresa') {<app-almacenamiento-uso />}`,
})
export class AlmacenamientoVentanaComponent implements OnInit {
  private readonly sesion = inject(EmpresaSesionService);
  protected readonly vista = signal<'global' | 'empresa' | ''>('');
  async ngOnInit(): Promise<void> {
    const e = await this.sesion.obtener();
    this.vista.set(e?.es_superadmin && !e.es_soporte ? 'global' : 'empresa');
  }
}
