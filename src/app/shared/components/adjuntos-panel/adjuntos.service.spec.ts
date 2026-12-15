import { TestBed } from '@angular/core/testing';
import { SupabaseService } from '../../../core/services/supabase.service';
import { AdjuntosService, extensionAdjunto, mensajeErrorAdjunto, nombreSeguroAdjunto } from './adjuntos.service';

/** Mandato 91.4.3.6 — correcciones 163–165: adjuntos de WikiDocs y Proyectos sobre la infraestructura compartida. */
describe('91.4.3.6 · servicio de adjuntos homologado', () => {
  let llamadas: string[];
  let fallarRegistro: boolean;
  let rpcArgs: Record<string, unknown>[];

  function cliente() {
    const storage = {
      from: (b: string) => ({
        upload: async (ruta: string) => { llamadas.push(`upload ${b} ${ruta.split('/').slice(0, 3).join('/')}`); return { error: null }; },
        remove: async (rutas: string[]) => { llamadas.push(`remove ${rutas.length}`); return { error: null }; },
        createSignedUrl: async (_r: string, seg: number, op?: { download?: string }) => {
          llamadas.push(`sign ${seg}s ${op?.download ?? ''}`);
          return { data: { signedUrl: 'https://firmado' }, error: null };
        },
      }),
    };
    return {
      storage,
      schema: (esquema: string) => ({
        rpc: async (fn: string, args: Record<string, unknown>, op?: { get?: boolean }) => {
          llamadas.push(`rpc ${esquema}.${fn}${op?.get ? ' GET' : ''}`);
          rpcArgs.push(args);
          if (fn === 'fn_adjunto_registrar' && fallarRegistro) return { data: null, error: { message: 'FORMATO_NO_PERMITIDO' } };
          if (fn === 'fn_adjunto_registrar') return { data: { ok: true, id: 7 }, error: null };
          if (fn === 'fn_adjunto_eliminar') return { data: { ok: true, ruta: 'empresa_1/TicketAdjunto/3/x.png' }, error: null };
          return { data: { total: 0, filas: [], formatos: ['pdf'], tamano_maximo: 4194304 }, error: null };
        },
      }),
    };
  }

  beforeEach(() => {
    llamadas = []; rpcArgs = []; fallarRegistro = false;
    TestBed.configureTestingModule({
      providers: [{ provide: SupabaseService, useValue: { cliente: cliente(), prefijoEmpresa: async () => 'empresa_1' } }],
    });
  });

  it('listar: RPC del módulo por GET, paginada y con el parámetro de padre correcto', async () => {
    const s = TestBed.inject(AdjuntosService);
    await s.listar('TicketAdjunto', 3, 20, 20);
    await s.listar('DocumentoAdjunto', 9, 0, 20);
    expect(llamadas).toEqual(['rpc proyectos.fn_adjuntos_listar GET', 'rpc wikidocs.fn_adjuntos_listar GET']);
    expect(rpcArgs[0]).toEqual({ p_ticket_id: 3, p_desde: 20, p_cantidad: 20 });
    expect(rpcArgs[1]).toEqual({ p_documento_id: 9, p_desde: 0, p_cantidad: 20 });
  });

  it('subir: primero Storage en la carpeta del padre, después el registro en el servidor', async () => {
    const s = TestBed.inject(AdjuntosService);
    const id = await s.subir('TicketAdjunto', 3, new File(['x'], 'Captura de pantalla.png', { type: 'image/png' }), 'nota');
    expect(id).toBe(7);
    expect(llamadas).toEqual(['upload adjuntos empresa_1/TicketAdjunto/3', 'rpc proyectos.fn_adjunto_registrar']);
    expect(rpcArgs[0]['p_ruta']).toMatch(/^empresa_1\/TicketAdjunto\/3\/[0-9a-f-]{36}-Captura_de_pantalla\.png$/);
    expect(rpcArgs[0]['p_nombre']).toBe('Captura de pantalla.png');
    expect(rpcArgs[0]['p_comentario']).toBe('nota');
  });

  it('subir: si el servidor rechaza el registro, borra el objeto subido y propaga el error', async () => {
    fallarRegistro = true;
    const s = TestBed.inject(AdjuntosService);
    await expect(s.subir('DocumentoAdjunto', 9, new File(['x'], 'a.exe.pdf'), null)).rejects.toMatchObject({ message: 'FORMATO_NO_PERMITIDO' });
    expect(llamadas).toEqual(['upload adjuntos empresa_1/DocumentoAdjunto/9', 'rpc wikidocs.fn_adjunto_registrar', 'remove 1']);
  });

  it('eliminar: baja en el servidor y después el objeto', async () => {
    const s = TestBed.inject(AdjuntosService);
    await s.eliminar('TicketAdjunto', 5);
    expect(llamadas).toEqual(['rpc proyectos.fn_adjunto_eliminar', 'remove 1']);
  });

  it('enlace: firmado bajo demanda, corto y con el nombre original', async () => {
    const s = TestBed.inject(AdjuntosService);
    const url = await s.enlace({ id: 1, nombre_archivo: 'Plano.pdf', ruta_storage: 'r', tipo_contenido: null, tamano_bytes: 1, comentario: null, fecha_creacion: '', creado_por: 1, validacion: 'formato_verificado' }, true);
    expect(url).toBe('https://firmado');
    expect(llamadas).toEqual(['sign 120s Plano.pdf']);
  });

  it('nombres seguros conservan la extensión; mensajes sin detalles internos', () => {
    expect(nombreSeguroAdjunto('Informe Año 2026 (final).PDF')).toBe('Informe_Ano_2026_final_.PDF');
    expect(nombreSeguroAdjunto('../../etc/passwd')).toBe('_.._etc_passwd'.replace(/^\.+/, ''));
    expect(extensionAdjunto('foto.JPG')).toBe('jpg');
    expect(extensionAdjunto('sin_extension')).toBe('');
    expect(mensajeErrorAdjunto({ message: 'FORMATO_NO_PERMITIDO' })).toContain('no está permitido');
    expect(mensajeErrorAdjunto({ message: 'new row violates row-level security policy "modulos_adjuntos_subir"' })).not.toContain('modulos_adjuntos');
    expect(mensajeErrorAdjunto(new Error('algo raro'))).toBe('No se pudo completar la operación con el adjunto.');
  });
});
