import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ToastService } from '../../../shared/services/toast.service';
import { ClientesApiService } from '../servicios/clientes-api.service';
import { mensajeErrorClientes } from '../servicios/clientes-errores';
import { contextoClientes } from '../servicios/clientes-sesion';
import {
  CAMPOS_OBLIGATORIOS_PERMITIDOS,
  CampoObligatorio,
  ETIQUETAS_CAMPO_OBLIGATORIO,
  PERFILES,
  ParametrosCaptura,
  ParametrosGenerales,
  PerfilEmpresa,
  UsuarioOpcion,
  VistaPreviaPerfil,
} from '../modelos/clientes.models';

type Pestana = 'general' | 'numeracion' | 'duplicados' | 'captura' | 'perfiles';

/** Campos de captura que dependen del módulo Clientes (no aplican al alta rápida). */
const AVANZADOS: CampoObligatorio[] = ['tipo_cliente_id', 'clasificacion_id', 'origen_id', 'responsable_usuario_id'];

/**
 * Mandato 91.4 (Bloque G) — Parámetros generales del módulo Clientes.
 * Lee `clientes.parametro_general` (una fila por empresa) y guarda con
 * `fn_parametros_guardar` (parcial + concurrencia optimista). Los perfiles
 * se previsualizan con `fn_perfil_vista_previa` (script 71) y se aplican con
 * `fn_perfil_aplicar` pidiendo confirmación para sobrescribir. Los parámetros
 * de Prospectos, Seguimientos y Segmentación permanecen en la base pero NO se
 * presentan (91.5 / 91.6).
 */
@Component({
  selector: 'app-parametros-clientes',
  standalone: true,
  imports: [FormsModule, ConfirmDialogComponent],
  templateUrl: './parametros-clientes.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ParametrosClientesComponent implements OnInit {
  private readonly api = inject(ClientesApiService);
  private readonly toast = inject(ToastService);
  protected readonly ctx = contextoClientes();

  protected readonly pestana = signal<Pestana>('general');
  protected readonly cargando = signal(true);
  protected readonly guardando = signal(false);
  protected readonly original = signal<ParametrosGenerales | null>(null);
  protected readonly borrador = signal<ParametrosGenerales | null>(null);
  protected readonly usuarios = signal<UsuarioOpcion[]>([]);
  protected readonly conflicto = signal(false);

  protected readonly perfiles = PERFILES;
  protected readonly camposPermitidos = CAMPOS_OBLIGATORIOS_PERMITIDOS.filter((c) => c !== 'nombre');
  protected readonly etiquetasCampo = ETIQUETAS_CAMPO_OBLIGATORIO;
  protected readonly avanzados = AVANZADOS;

  protected readonly perfilElegido = signal<PerfilEmpresa>('Personalizado');
  protected readonly vistaPrevia = signal<VistaPreviaPerfil | null>(null);
  protected readonly calculandoVista = signal(false);
  protected readonly confirmarSobrescribir = signal(false);
  protected readonly aplicandoPerfil = signal(false);

  protected readonly hayCambios = computed(() => JSON.stringify(this.borrador()) !== JSON.stringify(this.original()));
  protected readonly vistaClave = computed(() => {
    const b = this.borrador();
    if (!b) return '';
    return `${b.clave_prefijo}-${'1'.padStart(Math.min(10, Math.max(4, Number(b.clave_longitud) || 6)), '0')}`;
  });
  protected readonly prefijoValido = computed(() => /^[A-Z0-9]{1,6}$/.test(this.borrador()?.clave_prefijo ?? ''));
  protected readonly longitudValida = computed(() => {
    const l = Number(this.borrador()?.clave_longitud);
    return Number.isInteger(l) && l >= 4 && l <= 10;
  });

  async ngOnInit(): Promise<void> {
    document.documentElement.setAttribute('data-wide', 'grid');
    await this.recargar();
  }

  protected async recargar(): Promise<void> {
    this.cargando.set(true);
    this.conflicto.set(false);
    try {
      const p = await this.api.parametros();
      this.original.set(p ? structuredClone(p) : null);
      this.borrador.set(p ? structuredClone(p) : null);
      if (p) this.perfilElegido.set(p.perfil);
      const ids = p?.responsable_predeterminado_usuario_id ? [p.responsable_predeterminado_usuario_id] : [];
      this.usuarios.set(await this.api.usuariosVigentes(ids));
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.cargando.set(false);
    }
  }

  protected cambiar<K extends keyof ParametrosGenerales>(campo: K, valor: ParametrosGenerales[K]): void {
    const b = this.borrador();
    if (b) this.borrador.set({ ...b, [campo]: valor });
  }

  protected alternarObligatorio(campo: CampoObligatorio, marcado: boolean): void {
    const b = this.borrador();
    if (!b) return;
    const set = new Set(b.campos_obligatorios);
    if (marcado) set.add(campo);
    else set.delete(campo);
    set.add('nombre');
    this.cambiar('campos_obligatorios', CAMPOS_OBLIGATORIOS_PERMITIDOS.filter((c) => set.has(c)));
  }

  /** Solo se envían las claves que cambiaron (guardado parcial). */
  protected async guardar(): Promise<void> {
    const o = this.original();
    const b = this.borrador();
    if (!o || !b || this.guardando() || !this.ctx.esAdmin) return;
    if (!this.prefijoValido() || !this.longitudValida()) {
      this.toast.advertencia('Revisa la numeración: prefijo de 1 a 6 letras/números y longitud de 4 a 10.');
      return;
    }
    const claves: (keyof ParametrosCaptura)[] = [
      'alta_rapida_habilitada',
      'responsable_predeterminado_usuario_id',
      'notas_habilitadas',
      'clave_prefijo',
      'clave_longitud',
      'duplicados_rfc',
      'duplicados_nombre',
      'duplicados_telefono',
      'duplicados_correo',
      'campos_obligatorios',
    ];
    const datos: Record<string, unknown> = {};
    for (const k of claves) {
      if (JSON.stringify(o[k]) !== JSON.stringify(b[k])) datos[k] = k === 'clave_longitud' ? Number(b[k]) : b[k];
    }
    if (!Object.keys(datos).length) return;
    this.guardando.set(true);
    try {
      const r = await this.api.guardarParametros(datos as ParametrosCaptura, o.fecha_modificacion ?? o.fecha_creacion);
      if (!r.ok && r.motivo === 'CONFLICTO_CONCURRENCIA') {
        this.conflicto.set(true);
        return;
      }
      this.toast.exito('Parámetros guardados. Las claves ya asignadas no cambian.');
      await this.recargar();
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected descartar(): void {
    const o = this.original();
    this.borrador.set(o ? structuredClone(o) : null);
  }

  // ── Perfiles ────────────────────────────────────────────────────────────

  protected async previsualizar(): Promise<void> {
    this.calculandoVista.set(true);
    this.vistaPrevia.set(null);
    try {
      this.vistaPrevia.set(await this.api.vistaPreviaPerfil(this.perfilElegido()));
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.calculandoVista.set(false);
    }
  }

  protected solicitarAplicar(): void {
    const v = this.vistaPrevia();
    if (!v) return;
    if (v.requiere_confirmacion) this.confirmarSobrescribir.set(true);
    else void this.aplicarPerfil(false);
  }

  protected async aplicarPerfil(sobrescribir: boolean): Promise<void> {
    this.confirmarSobrescribir.set(false);
    if (this.aplicandoPerfil()) return;
    this.aplicandoPerfil.set(true);
    try {
      const r = await this.api.aplicarPerfil(this.perfilElegido(), sobrescribir);
      this.toast.exito(
        r.aplicado.length
          ? `Perfil ${r.perfil} aplicado (campos obligatorios actualizados).`
          : `Perfil ${r.perfil} registrado; tu configuración actual no se modificó.`,
      );
      this.vistaPrevia.set(null);
      await this.recargar();
    } catch (e) {
      this.toast.error(mensajeErrorClientes(e));
    } finally {
      this.aplicandoPerfil.set(false);
    }
  }

  protected etiquetasObligatorios(lista: string[]): string {
    return lista.map((c) => ETIQUETAS_CAMPO_OBLIGATORIO[c as CampoObligatorio] ?? c).join(', ');
  }

  protected nombreCatalogo(c: string): string {
    return (
      { tipo_cliente: 'Tipos de clientes', clasificacion: 'Clasificaciones', origen: 'Origen', tipo_domicilio: 'Tipos de domicilios', tipo_contacto: 'Tipos de contactos' }[
        c
      ] ?? c
    );
  }
}
