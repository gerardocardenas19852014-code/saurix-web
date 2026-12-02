import { ChangeDetectionStrategy, Component, OnDestroy, OnInit } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { BitacoraComponent } from '../../../shared/components/bitacora/bitacora.component';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { ValorListaGrupoBase } from '../../../shared/valor-lista/valor-lista-grupo-base';
import { GRUPO_TIPO_SANGRE, SEMILLA_TIPO_SANGRE } from '../miembro-familia.model';

/** Pantalla propia (sin combo) para el grupo ValorLista "FamiliaTipoSangre" — ver ValorListaGrupoBase.
 *  Sin claves protegidas: a diferencia de Sexo/Entidad de nacimiento, el tipo de sangre no lo usa
 *  ningún cálculo, así que el usuario puede agregar/quitar/renombrar libremente. Solo se siembra
 *  con los 8 tipos de fábrica la primera vez que el catálogo está vacío. */
@Component({
  selector: 'app-tipo-sangre',
  standalone: true,
  imports: [ReactiveFormsModule, DataTableComponent, ConfirmDialogComponent, BitacoraComponent],
  templateUrl: '../../../shared/valor-lista/valor-lista-grupo.component.html',
  styleUrl: '../../../shared/valor-lista/valor-lista-grupo.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TipoSangreComponent extends ValorListaGrupoBase implements OnInit, OnDestroy {
  protected readonly grupo = GRUPO_TIPO_SANGRE;
  protected readonly tituloGrupo = 'Tipo de sangre · Familia';
  protected readonly moduloBitacora = 'Catálogos / Tipo de sangre (Familia)';
  protected readonly clavesProtegidas: string[] = [];
  protected override readonly soportaInactivos = true;

  override ngOnInit(): void {
    document.documentElement.setAttribute('data-wide', 'grid');
    super.ngOnInit();
  }

  /** Mandato 90.5: valores de fábrica que se OFRECEN cargar (botón
   *  explícito) si el grupo está vacío — ya no se escriben al abrir. */
  protected override readonly semilla = SEMILLA_TIPO_SANGRE;

  ngOnDestroy(): void {
    document.documentElement.removeAttribute('data-wide');
  }
}
