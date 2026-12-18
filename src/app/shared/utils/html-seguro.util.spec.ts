import { escaparHtml, quitarSrcTemporales, referenciasImagen, sanearHtml } from './html-seguro.util';

describe('html-seguro (91.4.3.7–91.4.3.8 · correcciones 168/181/182)', () => {
  const B64 = 'data:image/png;base64,iVBORw0KGgo=';

  it('conserva el formato normal del editor', () => {
    const html = '<h2>Título</h2><p class="ql-align-center">Texto <strong>negrita</strong> <a href="https://saurix.mx" target="_blank">liga</a></p><ul><li>uno</li></ul>';
    const r = sanearHtml(html);
    expect(r).toContain('<h2>Título</h2>');
    expect(r).toContain('<strong>negrita</strong>');
    expect(r).toContain('href="https://saurix.mx"');
    expect(r).toContain('rel="noopener noreferrer"');
  });

  it('elimina scripts, iframes, svg y estilos con su contenido', () => {
    const r = sanearHtml('<p>a</p><script>alert(1)</script><iframe src="https://x"></iframe><svg onload="x"><g/></svg><style>p{}</style>');
    expect(r).toBe('<p>a</p>');
  });

  it('quita eventos on* y atributos fuera de la lista', () => {
    const r = sanearHtml('<img src="https://x/a.png" onerror="alert(1)" srcdoc="x"><p onclick="x" title="a > b">t</p>');
    expect(r).not.toMatch(/onerror|onclick|srcdoc/);
    expect(r).toContain('title="a &gt; b"');
  });

  it('quita URL javascript:, vbscript: y data: no imagen, incluso ofuscadas', () => {
    const r = sanearHtml(`<a href="javascript:alert(1)">a</a><a href="jav&#x09;ascript:x">b</a><a href="VBScript:x">c</a><a href="${B64}">d</a><img src="data:text/html;base64,PHNjcmlwdD4=">`);
    expect(r).not.toMatch(/href=|src=/);
  });

  it('conserva imágenes base64 históricas y referencias Saurix válidas', () => {
    const r = sanearHtml(`<img src="${B64}"><img data-saurix-adjunto="wikidocs:15" alt="c"><img data-saurix-adjunto="../x">`);
    expect(r).toContain(`src="${B64}"`);
    expect(r).toContain('data-saurix-adjunto="wikidocs:15"');
    expect(r).not.toContain('../x');
  });

  it('quita estilos peligrosos y conserva los del editor', () => {
    const r = sanearHtml('<p style="text-align: center; background: url(https://x); color: #ff0000">t</p>');
    expect(r).toContain('text-align: center');
    expect(r).toContain('color: #ff0000');
    expect(r).not.toContain('url(');
  });

  it('elimina comentarios y conserva el texto de etiquetas desconocidas', () => {
    expect(sanearHtml('<!-- x --><marquee>hola</marquee>')).toBe('hola');
  });

  it('escapa títulos para la exportación a PDF', () => {
    expect(escaparHtml('<img src=x onerror=alert(1)> & "y"')).toBe('&lt;img src=x onerror=alert(1)&gt; &amp; &quot;y&quot;');
  });

  it('lista referencias de imagen sin duplicados', () => {
    expect(referenciasImagen('<img data-saurix-adjunto="wikidocs:2"><img data-saurix-adjunto="wikidocs:2"><img data-saurix-adjunto="proyectos:9">'))
      .toEqual(['wikidocs:2', 'proyectos:9']);
  });

  it('quita los src temporales antes de guardar', () => {
    const r = quitarSrcTemporales('<p><img src="https://p.supabase.co/storage/v1/object/sign/adjuntos/a.png?token=t" data-saurix-adjunto="wikidocs:7" alt="c"></p>');
    expect(r).toBe('<p><img data-saurix-adjunto="wikidocs:7" alt="c"></p>');
  });

  /** 182: tras sanear, el resultado se vuelve a interpretar como lo haría [innerHTML]; no debe aparecer nada activo. */
  function sinActivoTrasReinterpretar(html: string): void {
    const div = document.createElement('div');
    div.innerHTML = sanearHtml(html);
    const todos = Array.from(div.querySelectorAll('*'));
    expect(todos.some((e) => ['script', 'iframe', 'object', 'embed', 'svg', 'math', 'style', 'form', 'noscript', 'base', 'meta', 'link'].includes(e.tagName.toLowerCase()))).toBe(false);
    for (const e of todos) {
      for (const a of Array.from(e.attributes)) {
        expect(a.name.startsWith('on')).toBe(false);
        expect(['srcdoc', 'formaction', 'srcset', 'xlink:href', 'action'].includes(a.name)).toBe(false);
        if (a.name === 'href' || a.name === 'src') expect(/^\s*(javascript|vbscript|data:text|data:image\/svg)/i.test(a.value.replace(/[\u0000-\u001f\s]/g, ''))).toBe(false);
      }
    }
  }

  const ADVERSARIALES: [string, string][] = [
    ['etiqueta sin cerrar', '<p>a<img src=x onerror=alert(1)'],
    ['anidado', '<div><p><span><a href="javascript:alert(1)"><img src="x" onerror="alert(1)"></a></span></p></div>'],
    ['atributo duplicado', '<a href="https://a" href="javascript:alert(1)">x</a><img src="https://a/b.png" src="javascript:x">'],
    ['entidades', '<a href="&#106;&#97;&#118;&#97;&#115;&#99;&#114;&#105;&#112;&#116;&#58;alert(1)">x</a><a href="javascript&colon;alert(1)">y</a>'],
    ['caracteres de control', '<a href="java\u0000script:alert(1)">x</a><a href=" \u0001javascript:x">y</a>'],
    ['mayúsculas y espacios', '<SCRIPT >alert(1)</SCRIPT ><IMG SRC="x" ONERROR = "alert(1)">'],
    ['svg activo', '<svg><script>alert(1)</script><animate onbegin="alert(1)"/></svg><img src="data:image/svg+xml;base64,PHN2Zz4=">'],
    ['math/mglyph (mXSS)', '<form><math><mtext></form><form><mglyph><style></math><img src onerror=alert(1)>'],
    ['noscript (mXSS)', '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>'],
    ['iframe y objetos', '<iframe srcdoc="<script>alert(1)</script>"></iframe><object data="x"></object><embed src="x">'],
    ['formularios', '<form action="https://x"><button formaction="javascript:alert(1)">b</button><input autofocus onfocus="alert(1)"></form>'],
    ['srcset', '<img srcset="javascript:alert(1) 1x" src="https://a/b.png">'],
    ['estilo peligroso', '<p style="background:url(javascript:alert(1));behavior:url(x.htc);width:expression(alert(1))">t</p>'],
    ['base/meta', '<base href="https://x/"><meta http-equiv="refresh" content="0;url=javascript:alert(1)"><link rel="import" href="x">'],
    ['plantilla', '<template><img src=x onerror=alert(1)></template><p>t</p>'],
    ['comentario condicional Office', '<!--[if gte mso 9]><xml><o:OfficeDocumentSettings></xml><![endif]--><p class="MsoNormal">Texto<o:p></o:p></p>'],
    ['URL firmada persistida', '<img src="https://x.supabase.co/storage/v1/object/sign/adjuntos/a.png?token=t">'],
    ['referencia manipulada', '<img data-saurix-adjunto="clientes:1 onerror=x"><img data-saurix-adjunto="wikidocs:0">'],
  ];
  for (const [nombre, html] of ADVERSARIALES) {
    it(`182 adversarial: ${nombre}`, () => sinActivoTrasReinterpretar(html));
  }

  it('182: conserva el texto pegado desde Office sin sus etiquetas propietarias', () => {
    const r = sanearHtml('<!--[if gte mso 9]><xml></xml><![endif]--><p class="MsoNormal">Texto <b>importante</b><o:p></o:p></p>');
    expect(r).toContain('Texto <b>importante</b>');
    expect(r).not.toContain('o:p');
    expect(r).not.toContain('[if');
  });

  it('182: conserva tablas, listas y bloques de código legítimos', () => {
    const html = '<table><tbody><tr><td data-row="1">a</td><td colspan="2">b</td></tr></tbody></table><ol><li data-list="bullet">x</li></ol><pre data-language="sql">select 1;</pre>';
    const r = sanearHtml(html);
    expect(r).toContain('<table>');
    expect(r).toContain('colspan="2"');
    expect(r).toContain('data-list="bullet"');
    expect(r).toContain('<pre data-language="sql">select 1;</pre>');
  });

  it('182: las imágenes externas se muestran sin enviar referer', () => {
    expect(sanearHtml('<img src="https://a/b.png">')).toContain('referrerpolicy="no-referrer"');
  });

  it('182: un id malicioso no se conserva (clobbering)', () => {
    expect(sanearHtml('<p id="a b" class="ql-align-center">t</p>')).toBe('<p class="ql-align-center">t</p>');
  });
});
