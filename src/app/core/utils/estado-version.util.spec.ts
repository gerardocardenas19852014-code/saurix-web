import { beforeEach, describe, expect, it } from 'vitest';
import { AlmacenSesion, crearFetchVigilado, leerPendientes, operacionDe, versionDesactualizada } from './estado-version.util';

const URL_VENTA = 'https://x.supabase.co/rest/v1/rpc/fn_venta_registrar';
const cuerpo = (extra = {}) => JSON.stringify({ p_clave_operacion: 'k1', ...extra });
let mem: Record<string, string>; let a: AlmacenSesion;
beforeEach(() => { mem = {}; a = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; }, removeItem: (k) => { delete mem[k]; } }; versionDesactualizada.set(false); });
const respuesta = (status: number, texto = '') => (async () => new Response(texto, { status })) as unknown as typeof fetch;

describe('034 · operaciones con respuesta perdida y versión anterior', () => {
  it('solo anota operaciones con clave; nunca consultas ni vistas previas', () => {
    expect(operacionDe(URL_VENTA, cuerpo())).toEqual({ funcion: 'fn_venta_registrar', clave: 'k1' });
    expect(operacionDe(URL_VENTA.replace('venta_registrar', 'devolucion_registrar'), cuerpo({ p_solo_calcular: true }))).toBeNull();
    expect(operacionDe('https://x/rest/v1/rpc/fn_rep_caja', cuerpo())).toBeNull();
    expect(operacionDe(URL_VENTA, '{"p_clave_operacion":null}')).toBeNull();
  });
  it('si el servidor contestó (éxito o rechazo) no queda pendiente', async () => {
    for (const s of [200, 400, 409]) { await crearFetchVigilado(respuesta(s), () => 'u', a)(URL_VENTA, { body: cuerpo() }); expect(leerPendientes(a)).toEqual([]); }
  });
  it('sin respuesta, o con error del servidor intermedio, queda con su clave original', async () => {
    await expect(crearFetchVigilado((async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch, () => 'u', a)(URL_VENTA, { body: cuerpo() })).rejects.toThrow();
    expect(leerPendientes(a).map((o) => o.clave)).toEqual(['k1']);
    await crearFetchVigilado(respuesta(504), () => 'u', a)(URL_VENTA, { body: cuerpo() });
    expect(leerPendientes(a).length).toBe(1);
    await crearFetchVigilado(respuesta(200), () => 'u', a)(URL_VENTA, { body: cuerpo() }); // reintento con la misma clave
    expect(leerPendientes(a)).toEqual([]);
  });
  it('VERSION_DESACTUALIZADA enciende el aviso; otros errores no', async () => {
    await crearFetchVigilado(respuesta(400, '{"message":"PAGO_INSUFICIENTE"}'), () => 'u', a)(URL_VENTA, { body: cuerpo() }); await new Promise((r) => setTimeout(r));
    expect(versionDesactualizada()).toBe(false);
    await crearFetchVigilado(respuesta(403, '{"message":"VERSION_DESACTUALIZADA: recarga"}'), () => 'u', a)(URL_VENTA, { body: cuerpo() }); await new Promise((r) => setTimeout(r));
    expect(versionDesactualizada()).toBe(true);
  });
  it('sin almacenamiento no falla la operación', async () => {
    const roto: AlmacenSesion = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => { throw new Error('x'); } };
    expect((await crearFetchVigilado(respuesta(200), () => 'u', roto)(URL_VENTA, { body: cuerpo() })).status).toBe(200);
  });
});
