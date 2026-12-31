// Genera el sitio en publico/ a partir de Notion.
// Solo salen los adoptables con Estado = Disponible y Difusión activada,
// y solo los campos de la función publico(). Los registros de este proceso
// son visibles para cualquiera: nunca escribas aquí datos de personas.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

const API = process.env.NOTION_API || 'https://api.notion.com/v1';
const TOKEN = process.env.NOTION_TOKEN;
const ADOPTABLES = '447505d4-c18f-81e2-9105-000ba341aeb5';
const SALIDA = 'publico';
const MAX_FOTOS = 8;

if (!TOKEN) throw new Error('Falta el secreto NOTION_TOKEN en Settings > Secrets and variables > Actions.');
const config = JSON.parse(await readFile('config.json', 'utf8'));
const SITIO = config.sitio.replace(/\/*$/, '/');

const esperar = ms => new Promise(r => setTimeout(r, ms));
async function pedir(url, opciones) {
  for (let intento = 1; ; intento++) {
    let res;
    try { res = await fetch(url, { ...opciones, signal: AbortSignal.timeout(60000) }); } catch { res = null; }
    if (res?.ok) return res;
    if (intento === 4 || (res && res.status !== 429 && res.status < 500)) {
      throw new Error('respuesta ' + (res ? res.status : 'sin conexión'));
    }
    await esperar((Number(res?.headers.get('retry-after')) || 2 ** intento) * 1000);
  }
}

async function consultar() {
  const filas = [];
  let cursor;
  do {
    const res = await pedir(`${API}/data_sources/${ADOPTABLES}/query`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + TOKEN, 'Notion-Version': '2025-09-03', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        page_size: 100,
        start_cursor: cursor,
        filter: { and: [
          { property: 'Estado', select: { equals: 'Disponible' } },
          { property: 'Difusión', checkbox: { equals: true } }
        ] },
        sorts: [{ timestamp: 'created_time', direction: 'descending' }]
      })
    }).catch(e => {
      throw new Error(`No se pudo leer Notion (${e.message}). Revisa el token y que la integración tenga acceso a Adoptables.`);
    });
    const datos = await res.json();
    filas.push(...datos.results);
    cursor = datos.has_more ? datos.next_cursor : undefined;
  } while (cursor);
  return filas;
}

const texto = p => (p?.title || p?.rich_text || []).map(t => t.plain_text).join('').trim();
const opcion = p => p?.select?.name || '';
const varias = p => (p?.multi_select || []).map(o => o.name);

function publico(props) {
  return {
    id: `${props.ID.unique_id.prefix || 'PAAE'}-${props.ID.unique_id.number}`,
    nombre: texto(props['Nombre']),
    especie: opcion(props['Especie']),
    sexo: opcion(props['Sexo']),
    etapa: opcion(props['Etapa']),
    edad: texto(props['Edad aproximada']),
    talla: opcion(props['Talla']),
    energia: opcion(props['Energía']),
    convive: varias(props['Convivencia']),
    vacunas: varias(props['Vacunas aplicadas']).filter(v => v !== 'Por confirmar'),
    esterilizado: opcion(props['Esterilización']),
    desparasitado: opcion(props['Desparasitación']),
    descripcion: texto(props['Descripción corta']),
    fotos: []
  };
}

async function guardarFotos(archivos, clave) {
  const rutas = [];
  for (const [i, f] of archivos.slice(0, MAX_FOTOS).entries()) {
    try {
      const res = await pedir(f.file?.url || f.external?.url);
      // sharp endereza la foto y descarta sus metadatos, incluida la ubicación GPS
      const jpg = await sharp(Buffer.from(await res.arrayBuffer())).rotate()
        .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#fff' }).jpeg({ quality: 80, mozjpeg: true }).toBuffer();
      const huella = createHash('sha256').update(jpg).digest('hex').slice(0, 8);
      const ruta = `fotos/${clave}-${i + 1}-${huella}.jpg`;
      await writeFile(`${SALIDA}/${ruta}`, jpg);
      rutas.push(ruta);
    } catch {
      console.log(`::warning::${clave}: la foto ${i + 1} no se pudo usar.`);
    }
  }
  return rutas;
}

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const metas = (titulo, descripcion, imagen, url) => [
  config.enPruebas ? '<meta name="robots" content="noindex">' : '',
  '<meta property="og:type" content="website"><meta property="og:locale" content="es_MX">',
  `<meta property="og:title" content="${esc(titulo)}">`,
  `<meta property="og:description" content="${esc(descripcion)}">`,
  `<meta property="og:image" content="${esc(SITIO + imagen)}">`,
  `<meta property="og:url" content="${esc(url)}">`,
  '<meta name="twitter:card" content="summary_large_image">'
].filter(Boolean).join('\n');

function cambiar(html, marca, valor) {
  if (html.split(marca).length !== 2) throw new Error(`index.html debe tener una sola vez: ${marca}`);
  return html.replace(marca, () => valor);
}

await rm(SALIDA, { recursive: true, force: true });
await cp('sitio', SALIDA, { recursive: true });
await mkdir(`${SALIDA}/fotos`, { recursive: true });

const lista = [];
for (const fila of await consultar()) {
  const a = publico(fila.properties);
  const clave = a.id.toLowerCase();
  if (!a.nombre) { console.log(`::warning::${a.id} no se muestra: le falta el nombre.`); continue; }
  a.fotos = await guardarFotos(fila.properties['Fotos']?.files || [], clave);
  if (!a.fotos.length) { console.log(`::warning::${a.id} no se muestra: no tiene fotos que se puedan usar.`); continue; }
  lista.push(a);

  // Página para compartir: WhatsApp y Facebook toman de aquí la foto y el nombre
  const titulo = `${a.nombre} busca familia`;
  await mkdir(`${SALIDA}/${clave}`);
  await writeFile(`${SALIDA}/${clave}/index.html`, `<!DOCTYPE html>
<html lang="es-MX"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titulo)}</title>
${metas(titulo, a.descripcion || 'Conócelo en el catálogo de Por Amor a Ellos Ags.', a.fotos[0], `${SITIO}${clave}/`)}
<script>location.replace('../#${clave}')</script></head>
<body><p><a href="../#${clave}">Conoce a ${esc(a.nombre)}</a></p></body></html>
`);
}

await writeFile(`${SALIDA}/adoptables.json`, JSON.stringify(lista));
let html = await readFile('sitio/index.html', 'utf8');
html = cambiar(html, '<!--META-->', metas('Adopta en Aguascalientes', 'Conoce a los perritos y gatitos que buscan familia con Por Amor a Ellos Ags.', 'portada-ancha.jpg', SITIO));
html = cambiar(html, '<!--NOTA-->', config.enPruebas ? '  <p class="cuenta" style="margin:26px 0 0">Sitio en pruebas: todavía no recibimos solicitudes.</p>' : '');
html = cambiar(html, "SITIO=''", `SITIO=${JSON.stringify(SITIO)}`);
await writeFile(`${SALIDA}/index.html`, html);
console.log(`Listo: ${lista.length} en el catálogo.`);
