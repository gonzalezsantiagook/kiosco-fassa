// Busca los datos de un producto por su código de barras en bases públicas y gratuitas
// (Open Food Facts y sus hermanas). Muchos productos argentinos (779…) están cargados.
import { categoriasOrden } from './store.js';
import { catPorPistas } from './views/carga.js';

const BASES = [
  'https://world.openfoodfacts.org',
  'https://world.openproductsfacts.org',
  'https://world.openbeautyfacts.org',
];
const CAMPOS = 'product_name,product_name_es,generic_name_es,brands,quantity,categories_tags,image_front_small_url,image_small_url';
const CACHE = 'kiosco_cod_info';

const PISTAS_CAT = [
  [/cigar|tobacco|tabac/, /cigarr/i],
  [/beverage|drink|water|soda|juice|beer|wine|bebida|agua|gaseosa|cerveza|vino/, /bebida/i],
  [/confection|candie|candy|chocolate|sweet|chewing|gum|alfajor|caramel|golosina|bonbon|wafer/, /golosina/i],
  [/snack|crisp|chip|biscuit|cookie|cracker|cereal|pasta|rice|oil|flour|sugar|coffee|tea|yerba|mate|dairy|milk|cheese|bread|spread|condiment|sauce|canned|groceries|almac/, /almac|snack/i],
];

function catDesdeTags(tags = []) {
  const t = tags.join(' ').toLowerCase();
  const cats = categoriasOrden();
  for (const [re, catRe] of PISTAS_CAT) if (re.test(t)) { const c = cats.find((x) => catRe.test(x.nombre)); if (c) return c.id; }
  return null;
}

function armarNombre(p) {
  let nombre = (p.product_name_es || p.product_name || p.generic_name_es || '').trim();
  const marca = (p.brands || '').split(',')[0].trim();
  if (marca && !nombre.toLowerCase().includes(marca.toLowerCase())) nombre = `${marca} ${nombre}`.trim();
  const cant = (p.quantity || '').trim();
  if (cant && !nombre.toLowerCase().replace(/\s/g, '').includes(cant.toLowerCase().replace(/\s/g, ''))) nombre = `${nombre} ${cant}`.trim();
  return nombre.replace(/\s+/g, ' ');
}

async function consultar(base, code) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    const r = await fetch(`${base}/api/v2/product/${encodeURIComponent(code)}.json?fields=${CAMPOS}`, { signal: ctrl.signal });
    if (!r.ok) return null;
    const j = await r.json();
    if (j.status !== 1 || !j.product) return null;
    const nombre = armarNombre(j.product);
    if (!nombre) return null;
    return { nombre, categorias: j.product.categories_tags || [], imagen: j.product.image_front_small_url || j.product.image_small_url || '', fuente: new URL(base).hostname.replace('world.', '') };
  } catch { return null; } finally { clearTimeout(t); }
}

/** Devuelve { nombre, categoria_id, imagen, fuente } o null si no se encontró / no hay conexión. */
export async function infoPorCodigo(code) {
  code = String(code || '').trim();
  if (!/^\d{8,14}$/.test(code)) return null;
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(CACHE) || '{}'); } catch {}
  let info = cache[code];
  if (!info) {
    for (const b of BASES) { info = await consultar(b, code); if (info) break; }
    if (!info) return null;
    cache[code] = info;
    try { localStorage.setItem(CACHE, JSON.stringify(cache)); } catch {}
  }
  return { ...info, categoria_id: catDesdeTags(info.categorias) || catPorPistas(info.nombre) };
}
