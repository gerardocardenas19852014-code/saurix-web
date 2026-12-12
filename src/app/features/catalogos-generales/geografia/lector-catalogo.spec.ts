import { FUENTES, analizarArchivo, descargarAsentamientosInegi, detectarFormato, extraerFilasHtml, textoCelda } from './lector-catalogo';

/** Mandato 91.4.3.1 (G/H, puntos 48–53): formato real del archivo y tablas HTML con extensión .xls. Datos ficticios. */
describe('91.4.3.1 · lector de catálogos: detección de formato', () => {
  beforeAll(() => {
    // jsdom no implementa Blob.stream(): equivalente mínimo en trozos de 64 bytes para probar el corte de filas.
    if (typeof (Blob.prototype as { stream?: unknown }).stream !== 'function') {
      (Blob.prototype as unknown as { stream: () => ReadableStream<Uint8Array> }).stream = function (this: Blob) {
        const b = this;
        let pos = 0;
        return new ReadableStream<Uint8Array>({
          async pull(c) {
            if (pos >= b.size) return c.close();
            c.enqueue(new Uint8Array(await b.slice(pos, pos + 64).arrayBuffer()));
            pos += 64;
          },
        });
      };
    }
  });
  const blob = (contenido: BlobPart[], nombre: string) => new File(contenido, nombre);
  const latin1 = (t: string) => new Uint8Array([...t].map((c) => c.charCodeAt(0) & 0xff));
  const HTML =
    '<table><tr><td colspan=7><B>Leyenda de la fuente</B></td></tr></table><table id="Datagrid1">\r\n\t<tr class="dgHeader">\r\n' +
    '<td>Código Postal</td><td>Estado</td><td>Municipio</td><td>Ciudad</td><td>Tipo de Asentamiento</td><td>Asentamiento</td><td>Clave de Oficina</td>\r\n\t</tr>' +
    '<tr class="dgNormal"><td>99001</td><td>Estado Ficticio</td><td>Municipio Uno</td><td>Ciudad Uno</td><td>Colonia</td><td>Centro &amp; Norte   </td><td>99001</td></tr>' +
    '<tr class="dgNormal"><td>99002</td><td>Estado Ficticio</td><td>Municipio Uno</td><td>Ciudad Uno</td><td>Fraccionamiento</td><td>Los Pinos</td><td>99001</td></tr></table>';

  it('reconoce la firma real y no la extensión', async () => {
    expect(await detectarFormato(blob([latin1(HTML)], 'CodigosPostales.xls'))).toBe('html-tabla');
    expect(await detectarFormato(blob([new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])], 'a.csv'))).toBe('xlsx');
    expect(await detectarFormato(blob([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])], 'a.txt'))).toBe('xls');
    expect(await detectarFormato(blob(['CVE_ENT,CVE_MUN\n01,001\n'], 'a.xls'))).toBe('texto');
    expect(await detectarFormato(blob([new Uint8Array([1, 0, 2, 0])], 'a.csv'))).toBe('desconocido');
  });

  it('extrae filas HTML completas por trozos, sin ejecutar contenido', () => {
    const corte = HTML.indexOf('Los Pinos');
    const a = extraerFilasHtml(HTML.slice(0, corte));
    expect(a.filas.length).toBe(3); // leyenda + encabezado + 1.ª fila
    const b = extraerFilasHtml(a.resto + HTML.slice(corte));
    expect(b.filas.length).toBe(1);
    expect(b.filas[0][5]).toBe('Los Pinos');
    expect(textoCelda('<b>Centro &amp; Norte</b>&nbsp; <script>x</script>')).toBe('Centro & Norte x');
  });

  it('SEPOMEX: la exportación HTML se mapea por encabezados y se reporta que faltan claves oficiales', async () => {
    const def = FUENTES.find((f) => f.fuente === 'SEPOMEX_CP')!;
    const a = await analizarArchivo(blob([latin1(HTML)], 'CodigosPostales.xls'), def);
    expect(a.formato).toBe('html-tabla');
    expect(a.filas).toBe(2);
    expect(a.vistaPrevia[0]['d_asenta']).toBe('Centro & Norte');
    expect(a.vistaPrevia[0]['d_codigo']).toBe('99001');
    expect(a.totalErrores).toBe(2); // sin c_estado / c_mnpio / id_asenta_cpcons no se relaciona de forma inequívoca
    expect(a.avisos.join(' ')).toContain('no incluye las claves oficiales');
    expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('INEGI: tabla HTML rechazada; XLSX dañado y XLS binario con mensajes claros', async () => {
    const def = FUENTES.find((f) => f.fuente === 'INEGI_LOC')!;
    await expect(analizarArchivo(blob([latin1(HTML)], 'loc.csv'), def)).rejects.toThrow(/tabla HTML/);
    // 91.4.3.2: XLSX ya se lee de verdad; uno dañado se rechaza con un error claro y el XLS binario pide guardarlo como XLSX/CSV.
    await expect(analizarArchivo(blob([new Uint8Array([0x50, 0x4b, 3, 4])], 'loc.xlsx'), def)).rejects.toThrow(/ARCHIVO_DANADO/);
    await expect(analizarArchivo(blob([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])], 'loc.xls'), def)).rejects.toThrow(/97-2003/);
  });

  it('91.4.3.2: descarga INEGI_ASEN — municipios sin datos (404) no son error; CSV ordenado por CVEGEO; reintento ante fallo', async () => {
    let fallas = 0;
    const consultar = async (url: string) => {
      if (url.endsWith('/01/002')) return new Response(JSON.stringify({ result: '404', mensaje: 'no existe información' }));
      if (url.endsWith('/01/003') && fallas++ === 0) throw new Error('red');
      const mun = url.slice(-3);
      return new Response(JSON.stringify({ datos: [
        { cvegeo: `01${mun}00010002`, cve_ent: '01', cve_mun: mun, cve_loc: '0001', cve_asen: '0002', nom_asen: 'B, "dos"', tipo_asen: 'COLONIA', periodo: '11/2020' },
        { cvegeo: `01${mun}00010001`, cve_ent: '01', cve_mun: mun, cve_loc: '0001', cve_asen: '0001', nom_asen: 'A', tipo_asen: 'NINGUNO', periodo: '11/2020' },
      ] }));
    };
    const r = await descargarAsentamientosInegi([{ ent: '01', mun: '001' }, { ent: '01', mun: '002' }, { ent: '01', mun: '003' }], () => undefined, () => false, consultar);
    expect(r.fallidos).toEqual([]);
    expect(r.filas).toBe(4);
    expect(r.municipiosConDatos).toBe(2);
    const a = await analizarArchivo(r.archivo, FUENTES.find((f) => f.fuente === 'INEGI_ASEN')!);
    expect(a.filas).toBe(4);
    expect(a.totalErrores).toBe(0);
    expect(a.vistaPrevia[0]['cvegeo']).toBe('0100100010001');
    expect(a.vistaPrevia[1]['nom_asen']).toBe('B, "dos"');
  });
});
