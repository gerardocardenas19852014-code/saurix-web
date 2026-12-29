import { beforeEach, describe, expect, it } from 'vitest';
import { AlmacenSesion, comprobarVersionPublicada, crearFetchVigilado, leerPendientes, operacionDe, versionDesactualizada } from './estado-version.util';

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
  it('054: sin respuesta se explica en español y nunca se afirma que no se registró', async () => {
    const caido = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch; const v = crearFetchVigilado(caido, () => 'u', a);
    await expect(v(URL_VENTA, { method: 'POST', body: cuerpo() })).rejects.toMatchObject({ name: 'Sin conexión', message: expect.stringContaining('no se duplica') });
    await expect(v('https://x.supabase.co/rest/v1/venta', { method: 'PATCH' })).rejects.toThrow(/antes de repetirlo/);
    await expect(v('https://x.supabase.co/rest/v1/venta', { method: 'GET' })).rejects.toThrow(/Revisa tu internet/);
    await expect(v('https://x.supabase.co/auth/v1/token', { method: 'POST' })).rejects.toThrow('Failed to fetch'); // el inicio de sesión conserva su manejo
    const abortado = (async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }); }) as unknown as typeof fetch;
    await expect(crearFetchVigilado(abortado, () => 'u', a)('https://x/rest/v1/venta', {})).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('054: una función o permiso que ya no existe hace comprobar la versión publicada; un rechazo normal no', async () => {
    let n = 0; const llamar = async (t: string) => { await crearFetchVigilado(respuesta(403, t), () => 'u', a, () => { n++; })('https://x/rest/v1/venta', { method: 'PATCH' }); await new Promise((r) => setTimeout(r)); };
    await llamar('{"code":"42501","message":"SIN_PERMISO: x"}'); expect(n).toBe(0);
    await llamar('{"code":"42501","message":"permission denied for table existencia_bodega"}'); expect(n).toBe(1);
    await llamar('{"code":"PGRST202","message":"Could not find the function"}'); expect(n).toBe(2);
  });
  it('054: solo avisa si la compilación publicada es distinta, y como máximo una consulta por minuto', async () => {
    let n = 0; const pub = (m: string) => (async () => { n++; return new Response(`<script src="${m}"></script>`); }) as unknown as typeof fetch;
    expect(await comprobarVersionPublicada(pub('main-AAA.js'), 'main-AAA.js', 1e13)).toBe(false);
    expect(await comprobarVersionPublicada(pub('main-BBB.js'), 'main-AAA.js', 1e13 + 30_000)).toBe(false); expect(n).toBe(1);
    expect(await comprobarVersionPublicada(pub('main-BBB.js'), 'main-AAA.js', 1e13 + 61_000)).toBe(true);
  });
  it('045: órdenes de compra y cotizaciones nuevas quedan vigiladas; editar una orden no', () => {
    expect(operacionDe('https://x/rest/v1/rpc/fn_cotizacion_generar', cuerpo())?.clave).toBe('k1');
    expect(operacionDe('https://x/rest/v1/rpc/fn_orden_compra_guardar', cuerpo())?.clave).toBe('k1');
    expect(operacionDe('https://x/rest/v1/rpc/fn_orden_compra_guardar', '{"p_orden_id":4}')).toBeNull();
  });
});
