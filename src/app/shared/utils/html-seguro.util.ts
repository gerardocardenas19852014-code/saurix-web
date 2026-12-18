/**
 * Mandatos 91.4.3.7–91.4.3.8 (correcciones 168/181/182, SAURIX-DOC-001 §37/§41) — saneamiento del HTML de los editores por LISTA BLANCA.
 * Se aplica al MOSTRAR (vista de WikiDocs y exportación a PDF), aunque el servidor (script 151) ya rechaza el contenido
 * activo al GUARDAR: el HTML histórico guardado antes del 151 no pasó por esa revisión.
 *
 * Conserva solo etiquetas de formato, tablas, listas, enlaces seguros e imágenes (base64 histórica o referencia
 * `data-saurix-adjunto`). Quita scripts, iframes, SVG, estilos externos, eventos on*, URLs javascript:/vbscript:/data:
 * no imagen y cualquier atributo fuera de la lista. No ejecuta el contenido: usa un documento inerte (DOMParser).
 */
const ETIQUETAS = new Set([
  'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'span', 'div',
  'blockquote', 'pre', 'code', 'ul', 'ol', 'li', 'a', 'img', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'col',
  'colgroup', 'caption', 'temporary',
]);
/** Etiquetas que se eliminan CON su contenido (el resto de etiquetas desconocidas conserva su texto). */
const ELIMINAR_CON_CONTENIDO = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'svg', 'math', 'template', 'noscript',
  'link', 'meta', 'base', 'form', 'input', 'button', 'textarea', 'select', 'portal', 'title', 'head',
]);
const ATRIBUTOS = new Set([
  'href', 'src', 'alt', 'title', 'class', 'id', 'colspan', 'rowspan', 'width', 'height', 'data-saurix-adjunto',
  'data-language', 'data-list', 'data-row', 'data-cell', 'data-rowspan', 'data-colspan', 'data-class', 'spellcheck',
  'target', 'rel', 'style', 'align', 'referrerpolicy', 'loading',
]);
const URL_SEGURA = /^(https?:|mailto:|tel:|#|\/)/i;
const IMAGEN_BASE64 = /^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=\s]+$/i;
const REFERENCIA = /^(wikidocs|proyectos):[1-9][0-9]{0,17}$/;
/** Estilos en línea que produce el editor (alineación, tamaño, color); cualquier otra cosa se quita. */
const ESTILO_PERMITIDO = /^(text-align|font-size|color|background-color|width|height|padding-left)\s*:\s*[#a-z0-9.%()\s,-]+$/i;

function urlNormalizada(valor: string): string {
  return valor.replace(/[\s\u0000-\u001f]/g, '').toLowerCase();
}

function sanearElemento(el: Element): void {
  for (const hijo of Array.from(el.children)) {
    const nombre = hijo.tagName.toLowerCase();
    if (ELIMINAR_CON_CONTENIDO.has(nombre)) {
      hijo.remove();
      continue;
    }
    if (!ETIQUETAS.has(nombre)) {
      sanearElemento(hijo);
      hijo.replaceWith(...Array.from(hijo.childNodes));   // se conserva el texto, no la etiqueta
      continue;
    }
    for (const atributo of Array.from(hijo.attributes)) {
      const n = atributo.name.toLowerCase();
      const v = atributo.value;
      if (!ATRIBUTOS.has(n)) { hijo.removeAttribute(atributo.name); continue; }
      if (n === 'href') {
        const u = urlNormalizada(v);
        if (u !== '' && !URL_SEGURA.test(u)) hijo.removeAttribute(atributo.name);
      } else if (n === 'src') {
        const u = urlNormalizada(v);
        if (nombre !== 'img' || !(IMAGEN_BASE64.test(v.trim()) || /^https:/.test(u))) hijo.removeAttribute(atributo.name);
      } else if (n === 'style') {
        const limpio = v.split(';').map((x) => x.trim()).filter((x) => x && ESTILO_PERMITIDO.test(x) && !/url\s*\(|expression/i.test(x));
        if (limpio.length) hijo.setAttribute('style', limpio.join('; ')); else hijo.removeAttribute('style');
      } else if (n === 'data-saurix-adjunto' && !REFERENCIA.test(v)) {
        hijo.removeAttribute(atributo.name);
      } else if (n === 'target') {
        hijo.setAttribute('target', '_blank');
        hijo.setAttribute('rel', 'noopener noreferrer');
      } else if ((n === 'id' && !/^[A-Za-z][\w-]{0,80}$/.test(v)) || (n === 'class' && !/^[\w -]{0,200}$/.test(v))
                 || ((n === 'width' || n === 'height' || n === 'colspan' || n === 'rowspan') && !/^\d{1,5}(%|px)?$/.test(v.trim()))) {
        hijo.removeAttribute(atributo.name);   // evita «clobbering» del DOM y valores con código
      }
    }
    if (nombre === 'img') { hijo.setAttribute('referrerpolicy', 'no-referrer'); hijo.setAttribute('loading', 'lazy'); }
    if (nombre === 'a' && hijo.getAttribute('target') === '_blank') hijo.setAttribute('rel', 'noopener noreferrer');
    sanearElemento(hijo);
  }
  // Comentarios y nodos de proceso fuera.
  for (const nodo of Array.from(el.childNodes)) {
    if (nodo.nodeType === Node.COMMENT_NODE || nodo.nodeType === Node.PROCESSING_INSTRUCTION_NODE) nodo.remove();
  }
}

/** HTML saneado por lista blanca. Nunca lanza: ante cualquier fallo devuelve el texto plano escapado. */
export function sanearHtml(html: string | null | undefined): string {
  const fuente = html ?? '';
  if (!fuente) return '';
  try {
    const doc = new DOMParser().parseFromString(`<body>${fuente}</body>`, 'text/html');
    sanearElemento(doc.body);
    return doc.body.innerHTML;
  } catch {
    return escaparHtml(fuente);
  }
}

/** Texto plano seguro para insertarlo en HTML (títulos, nombres). */
export function escaparHtml(texto: string | null | undefined): string {
  return (texto ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Referencias a imágenes del editor presentes en un HTML (deduplicadas, en orden). */
export function referenciasImagen(html: string): string[] {
  const vistos = new Set<string>();
  for (const m of html.matchAll(/data-saurix-adjunto="((?:wikidocs|proyectos):[1-9][0-9]{0,17})"/g)) vistos.add(m[1]);
  return [...vistos];
}

/** Quita los `src` temporales (URL firmadas) de las imágenes referenciadas antes de guardar: el servidor rechaza
 *  cualquier URL firmada persistida (HTML_ENLACE_TEMPORAL) y el enlace caduca en 120 s. */
export function quitarSrcTemporales(html: string): string {
  return html.replace(/<img\b([^>]*?)\sdata-saurix-adjunto="([^"]+)"([^>]*)>/g, (_t, a: string, ref: string, b: string) => {
    const resto = `${a} ${b}`.replace(/\s(src)="[^"]*"/gi, '').replace(/\s+/g, ' ').trim();
    return `<img data-saurix-adjunto="${ref}"${resto ? ' ' + resto : ''}>`;
  });
}
