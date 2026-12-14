// Carga rápida de productos: dictado por voz, texto libre o pegado desde Excel.
import { all, store, byId, insert, upsert, actualizar, refrescarCatalogo, moverStock, categoriasOrden, productosActivos, precioDesde, margenDesde } from '../store.js';
import { esc, money, num, toNum, toast, busy, confirmar, icon } from '../ui.js';
import { productoPorCodigo, duenoDelCodigo, codigosDe, unirCodigos, limpiarCodigo } from '../codigos.js';

const st = { texto: '', filas: [], cat: null, prov: '', margen: null, grabando: false };

// Palabras que ayudan a adivinar la categoría.
const PISTAS = [
  [/cigarr|marlboro|philip|chesterfield|lucky|camel|parliament|jockey|red point|melbourne|pucho|tabaco|virginia|43\/70|kent/i, /cigarr/i],
  [/coca|pepsi|sprite|fanta|seven|7up|agua|soda|cerveza|quilmes|brahma|stella|corona|heineken|gatorade|powerade|speed|monster|red bull|jugo|cepita|baggio|levite|aquarius|vino|fernet|gaseosa|paso de los toros|schweppes|energ/i, /bebida/i],
  [/alfajor|chicle|beldent|caramelo|sugus|chocolate|milka|cofler|turr[oó]n|misky|gomita|mogul|chupet|pastilla|halls|tic ?tac|bon ?o ?bon|kinder|rocklets|mantecol|oblea|bananita|block|shot/i, /golosina/i],
  [/galletit|oreo|papas|lays|chizito|palitos|man[ií]|pan |pan$|leche|yerba|az[uú]car|fideo|arroz|aceite|harina|mate cocido|t[eé] |caf[eé]|queso|jam[oó]n|manteca|dulce de leche|snack|doritos|pringles|criollita|tostada/i, /almac|snack/i],
  [/encendedor|pila|cuaderno|birome|l[aá]piz|carga sube|sube|recarga|preservativo|protector|forro|regalo|juguete|carbon|hielo/i, /vari/i],
];

export function catPorPistas(texto) {
  const cats = categoriasOrden();
  for (const [re, catRe] of PISTAS) {
    if (re.test(texto)) { const c = cats.find((x) => catRe.test(x.nombre)); if (c) return c.id; }
  }
  return null;
}
function catPorNombre(t) {
  const n = String(t || '').trim().toLowerCase();
  if (!n) return null;
  return categoriasOrden().find((c) => c.nombre.toLowerCase().startsWith(n.slice(0, 5)) || n.includes(c.nombre.toLowerCase().slice(0, 5)))?.id || null;
}

// "1.300" → 1300 · "1,5" → 1.5 · "$ 2.500,50" → 2500.5
export function numAR(s) {
  s = String(s || '').replace(/[$\s]/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(',', '.');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

const UNIDADES = '(?:ml|cc|cm3|g|gr|grs|gramos?|kg|kilos?|l|lt|lts|litros?|mg|oz)';
const NUM = '(\\d+(?:[.,]\\d+)*)(?![.,]?\\d)';

// Interpreta una frase libre: "24 coca cola 500 ml a 1300", "alfajor jorgito, hay 40, costo 600, precio 1000"
export function parseFrase(frase) {
  let t = ' ' + frase.replace(/\s+/g, ' ').trim() + ' ';
  let cantidad = null; let costo = null; let precio = null; let cat = null; let codigo = '';

  const quitar = (re, fn) => { t = t.replace(re, (...m) => { fn(m); return ' '; }); };
  // código de barras: 8 a 14 dígitos seguidos (con o sin la palabra "código")
  quitar(/(?:c[oó]digo(?:\s+de\s+barras)?\s*:?\s*)?(?<![\d.,])(\d{8,14})(?![\d.,])/i, (m) => { codigo = m[1]; });
  quitar(new RegExp(`categor[ií]a\\s+([a-záéíóúñ]+)`, 'i'), (m) => { cat = catPorNombre(m[1]); });
  quitar(new RegExp(`(?<=\\s)(?:precio(?:\\s+de\\s+venta)?|se\\s+vende(?:n)?(?:\\s+a)?|lo\\s+vendo\\s+a|venta)\\s*(?:a|en|de)?\\s*\\$?\\s*${NUM}(?:\\s*pesos)?`, 'i'), (m) => { precio = numAR(m[1]); });
  quitar(new RegExp(`(?<=\\s)(?:costo|cuesta|cuestan|pagu[eé]|lo\\s+compr[eé]\\s+a|compr[eé]\\s+a|sale|salen|a|\\$)\\s*\\$?\\s*${NUM}(?!\\s*${UNIDADES}\\b)(?:\\s*pesos)?(?:\\s+(?:cada\\s+uno|c\\/u|la\\s+unidad|por\\s+unidad))?`, 'i'), (m) => { costo = numAR(m[1]); });
  quitar(new RegExp(`(?<=\\s)(?:hay|tengo|tenemos|stock(?:\\s+de)?|cantidad(?:\\s+de)?|quedan)\\s*${NUM}(?:\\s*(?:unidades|u|paquetes|cajas))?`, 'i'), (m) => { cantidad = numAR(m[1]); });
  if (cantidad == null) quitar(new RegExp(`\\s${NUM}\\s*(?:unidades|u\\b|unid)`, 'i'), (m) => { cantidad = numAR(m[1]); });
  if (cantidad == null) quitar(new RegExp(`^\\s*(?:x\\s*)?${NUM}(?!\\s*${UNIDADES}\\b)\\s+(?:de\\s+)?`, 'i'), (m) => { cantidad = numAR(m[1]); });

  let nombre = t.replace(/(^|\s)(pesos|de stock|unidades|que|cada uno)(?=\s|$)/gi, ' ').replace(/(?<!\d)[,;:]+|[,;:]+(?!\d)/g, ' ').replace(/\s+/g, ' ')
    .replace(/^\s*(?:(?:y\s+)?despu[eé]s|luego|y|de|el|la|los|las|un|una|tengo|tenemos|hay)\s+/i, '').replace(/^\s*(?:de|el|la|los|las|un|una)\s+/i, '').replace(/\s+(?:de|a|y|con|en|el|la)\s*$/i, '').trim();
  nombre = nombre.charAt(0).toUpperCase() + nombre.slice(1);
  return { nombre, cantidad, costo, precio, cat, codigo };
}

// Línea con columnas (Excel, CSV, "nombre; cantidad; costo")
function parseColumnas(cols) {
  cols = cols.map((c) => c.trim()).filter((c, i) => c !== '' || i === 0);
  const textos = []; const nums = []; let codigo = '';
  for (const c of cols) {
    if (!codigo && /^\s*\d{8,14}\s*$/.test(c)) { codigo = c.trim(); continue; } // columna de código de barras
    const n = numAR(c); if (n != null && /^[\s$\d.,]+$/.test(c)) nums.push(n); else if (c) textos.push(c);
  }
  const nombre = textos[0] || '';
  const cat = textos[1] ? catPorNombre(textos[1]) : null;
  return { nombre: nombre.charAt(0).toUpperCase() + nombre.slice(1), cantidad: nums[0] ?? null, costo: nums[1] ?? null, precio: nums[2] ?? null, cat, codigo };
}

export function interpretar(texto) {
  const items = [];
  for (const linea of texto.split(/\r?\n/)) {
    if (!linea.trim()) continue;
    if (/\t|\|/.test(linea) || (linea.match(/;/g) || []).length >= 1) {
      const cols = linea.split(/\t|\||;/);
      const r = parseColumnas(cols);
      if (/^(nombre|producto)$/i.test(r.nombre)) continue; // encabezado
      items.push(r);
    } else {
      linea.split(/\.\s+(?=\D)|\s+(?:y\s+despu[eé]s|despu[eé]s|luego|siguiente|pr[oó]ximo|otro\s+producto)\s+/i)
        .map((f) => f.trim()).filter((f) => f.length > 1).forEach((f) => items.push(parseFrase(f)));
    }
  }
  return items.filter((i) => i.nombre);
}

const normal = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');

function armarFilas(items) {
  const margen = st.margen ?? store.ajustes.margen_defecto;
  return items.map((i) => {
    const existe = (i.codigo && productoPorCodigo(i.codigo)) || productosActivos().find((p) => normal(p.nombre) === normal(i.nombre));
    const costo = i.costo ?? (existe ? +existe.costo : 0);
    const precio = i.precio ?? (existe && i.costo == null ? +existe.precio : (costo ? precioDesde(costo, margen) : 0));
    return {
      nombre: i.nombre, cat: i.cat || (existe?.categoria_id) || catPorPistas(i.nombre) || st.cat,
      cantidad: i.cantidad ?? 0, costo, precio, existeId: existe?.id || null, codigo: limpiarCodigo(i.codigo),
    };
  });
}

const PROMPT_IA = `Te paso un audio (o una lista) con los productos de mi kiosco. Devolveme SOLO una lista, un producto por línea, con este formato exacto, sin títulos ni explicaciones:
Nombre del producto; Categoría; Cantidad; Costo unitario; Precio de venta; Código de barras
Categorías posibles: ${'{CATS}'}.
Si no se dice el precio de venta o el código de barras, dejalo vacío. Los números sin símbolos ni puntos de miles (ej: 1300).`;

export function render(el, ctx) {
  const cats = categoriasOrden();
  if (!cats.find((c) => c.id === st.cat)) st.cat = cats[0]?.id;
  const margen = st.margen ?? store.ajustes.margen_defecto;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const nuevos = st.filas.filter((f) => !f.existeId).length;
  const total = st.filas.reduce((a, f) => a + f.cantidad * f.costo, 0);

  el.innerHTML = `
  <section class="card hero-card">
    <h2>Cargá muchos productos de una vez</h2>
    <p class="muted">Dictalos con la voz, escribilos como te salga o pegá una lista de Excel. El sistema los ordena; vos revisás y confirmás.</p>
    <div class="ways">
      <div>${icon('mic')}<b>Dictado</b><span>"24 Coca Cola 500 a 1300. Después alfajor Jorgito, hay 40, costo 600"</span></div>
      <div>${icon('edit')}<b>Texto libre</b><span>Un producto por línea, en el orden que quieras.</span></div>
      <div>${icon('copy')}<b>Desde Excel</b><span>Copiá las columnas: nombre · categoría · cantidad · costo · precio.</span></div>
    </div>
  </section>

  <section class="card">
    <div class="form-grid three">
      <label>Categoría si no se reconoce<select id="cat">${cats.map((c) => `<option value="${c.id}" ${c.id === st.cat ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></label>
      <label>Proveedor (opcional)<select id="prov"><option value="">Sin proveedor</option>${all('proveedores').map((p) => `<option value="${p.id}" ${p.id === st.prov ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('')}</select></label>
      <label>% de ganancia<input id="margen" type="number" step="any" value="${margen}"></label>
    </div>
    <div class="dictado">
      <textarea id="texto" rows="7" placeholder="Ej:&#10;24 Coca Cola 500 ml a 1300&#10;Alfajor Jorgito hay 40 costo 600 precio 1000&#10;Marlboro box 20; Cigarrillos; 30; 3800">${esc(st.texto)}</textarea>
      <div class="dictado-bar">
        ${SR ? `<button class="btn ${st.grabando ? 'rec' : ''}" id="mic">${icon('mic')}<span>${st.grabando ? 'Escuchando… tocá para parar' : 'Dictar'}</span></button>`
          : `<span class="muted small-text">${icon('mic')} Usá el micrófono del teclado del celular para dictar.</span>`}
        <button class="btn ghost" id="limpiar">Borrar texto</button>
        <button class="btn primary" id="interpretar">${icon('wand')}<span>Ordenar lista</span></button>
      </div>
    </div>
    <details class="tip"><summary>¿Tenés un audio largo o una foto de la lista? Usá ChatGPT o Claude</summary>
      <p class="muted small-text">Mandale el audio o la foto junto con este texto, copiá lo que te devuelva y pegalo arriba.</p>
      <pre id="prompt">${esc(PROMPT_IA.replace('{CATS}', cats.map((c) => c.nombre).join(', ')))}</pre>
      <button class="btn small" id="copiar">${icon('copy')}<span>Copiar texto</span></button>
    </details>
  </section>

  ${st.filas.length ? `<section class="card">
    <div class="card-head"><h3>Revisá antes de cargar <span class="badge">${st.filas.length}</span></h3>
      <span class="muted small-text">${nuevos} nuevos · ${st.filas.length - nuevos} ya existen (se suma el stock) · inversión ${money(total)}</span></div>
    <div class="preview-list">${st.filas.map((f, i) => `
      <div class="prev-row ${f.existeId ? 'existe' : ''}">
        <div class="prev-name"><input data-i="${i}" data-k="nombre" value="${esc(f.nombre)}">
          ${f.existeId ? '<small class="badge info-b">ya existe · suma stock</small>' : ''}${f.codigo ? `<small class="muted">código ${esc(f.codigo)}</small>` : ''}</div>
        <select data-i="${i}" data-k="cat">${cats.map((c) => `<option value="${c.id}" ${c.id === f.cat ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select>
        <label>Cant.<input type="number" step="any" data-i="${i}" data-k="cantidad" value="${f.cantidad}"></label>
        <label>Costo<input type="number" step="any" data-i="${i}" data-k="costo" value="${f.costo || ''}"></label>
        <label>Precio<input type="number" step="any" data-i="${i}" data-k="precio" value="${f.precio || ''}"></label>
        <button class="icon-btn" data-rm="${i}" aria-label="Quitar">${icon('close')}</button>
      </div>`).join('')}</div>
    <div class="row-end">
      <button class="btn ghost" id="descartar">Descartar</button>
      <button class="btn primary big" id="cargar">${icon('check')}<span>Cargar ${st.filas.length} productos</span></button>
    </div>
  </section>` : ''}`;

  const ta = el.querySelector('#texto');
  ta.oninput = () => { st.texto = ta.value; };
  el.querySelector('#cat').onchange = (e) => { st.cat = e.target.value; };
  el.querySelector('#prov').onchange = (e) => { st.prov = e.target.value; };
  el.querySelector('#margen').onchange = (e) => { st.margen = toNum(e.target.value); };
  el.querySelector('#limpiar').onclick = () => { st.texto = ''; ta.value = ''; ta.focus(); };
  el.querySelector('#interpretar').onclick = () => {
    st.texto = ta.value;
    const items = interpretar(st.texto);
    if (!items.length) return toast('No encontré productos en el texto', 'err');
    st.filas = [...st.filas, ...armarFilas(items)];
    st.texto = '';
    toast(`${items.length} productos listos para revisar`);
    ctx.refresh();
    setTimeout(() => document.querySelector('.preview-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  el.querySelector('#copiar').onclick = async () => {
    try { await navigator.clipboard.writeText(el.querySelector('#prompt').textContent); toast('Texto copiado'); }
    catch { toast('No se pudo copiar: seleccionalo a mano', 'err'); }
  };
  const mic = el.querySelector('#mic');
  if (mic) mic.onclick = () => toggleDictado(ta, ctx);

  el.querySelectorAll('[data-k]').forEach((inp) => (inp.onchange = () => {
    const f = st.filas[+inp.dataset.i]; const k = inp.dataset.k;
    if (k === 'nombre' || k === 'cat') f[k] = inp.value; else f[k] = toNum(inp.value);
    if (k === 'costo') { f.precio = precioDesde(f.costo, st.margen ?? store.ajustes.margen_defecto); ctx.refresh(); }
  }));
  el.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { st.filas.splice(+b.dataset.rm, 1); ctx.refresh(); }));
  el.querySelector('#descartar')?.addEventListener('click', async () => {
    if (await confirmar('¿Descartar la lista sin cargar?')) { st.filas = []; ctx.refresh(); }
  });
  el.querySelector('#cargar')?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
    const filas = st.filas.filter((f) => f.nombre.trim());
    const margenDef = st.margen ?? store.ajustes.margen_defecto;
    const nuevas = filas.filter((f) => !f.existeId);
    // un código no puede quedar en dos productos (se valida contra lo último del servidor)
    if (nuevas.some((f) => f.codigo)) await refrescarCatalogo().catch(() => {});
    const vistos = new Map();
    for (const f of nuevas) {
      if (!f.codigo) continue;
      const d = duenoDelCodigo(f.codigo);
      if (d) return toast(`El código ${f.codigo} ya es de "${d.nombre}". Corregilo en "${f.nombre}".`, 'err');
      if (vistos.has(f.codigo)) return toast(`El código ${f.codigo} está en "${vistos.get(f.codigo)}" y en "${f.nombre}".`, 'err');
      vistos.set(f.codigo, f.nombre);
    }
    const creados = await insert('productos', nuevas.map((f) => ({
      nombre: f.nombre.trim(), categoria_id: f.cat || null, proveedor_id: st.prov || null, codigo: f.codigo || '', unidad: 'u',
      costo: f.costo, margen: f.costo && f.precio ? margenDesde(f.costo, f.precio) : margenDef,
      precio: f.precio || precioDesde(f.costo, margenDef), stock: 0, stock_minimo: 0, stock_ideal: null,
      controla_vencimiento: false, activo: true, notas: '',
    })));
    const existentes = filas.filter((f) => f.existeId);
    const cambios = existentes.filter((f) => f.costo && f.costo !== +byId('productos', f.existeId).costo)
      .map((f) => ({ id: f.existeId, costo: f.costo, precio: f.precio || precioDesde(f.costo, byId('productos', f.existeId).margen) }));
    // existentes sin código: se les guarda el código de la lista
    for (const f of existentes) {
      const p = byId('productos', f.existeId);
      if (f.codigo && !codigosDe(p).length && !duenoDelCodigo(f.codigo, p.id)) {
        const c = cambios.find((x) => x.id === p.id);
        if (c) c.codigo = unirCodigos([f.codigo]); else cambios.push({ id: p.id, codigo: unirCodigos([f.codigo]) });
      }
    }
    if (cambios.length) await actualizar('productos', cambios);
    const movs = [
      ...creados.map((p, i) => ({ producto_id: p.id, cantidad: nuevas[i].cantidad, tipo: 'inicial', nota: 'Carga rápida' })),
      ...existentes.map((f) => ({ producto_id: f.existeId, cantidad: f.cantidad, tipo: 'ingreso', nota: 'Carga rápida' })),
    ].filter((m) => m.cantidad);
    await moverStock(movs, { tipo: 'inicial' });
    st.filas = [];
    toast(`${creados.length} productos nuevos y ${existentes.length} actualizados ✓`);
    ctx.go('stock');
  }));
}

let rec = null;
function toggleDictado(ta, ctx) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (st.grabando) { st.grabando = false; rec?.stop(); ctx.refresh(); return; }
  rec = new SR();
  rec.lang = 'es-AR'; rec.continuous = true; rec.interimResults = false;
  rec.onresult = (e) => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (!e.results[i].isFinal) continue;
      const frase = e.results[i][0].transcript.trim();
      st.texto = (st.texto ? st.texto.replace(/\s*$/, '') + '\n' : '') + frase;
      const t = document.getElementById('texto'); if (t) t.value = st.texto;
    }
  };
  rec.onerror = (e) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { toast('Permití el micrófono para dictar', 'err'); st.grabando = false; ctx.refresh(); }
  };
  rec.onend = () => { if (st.grabando) { try { rec.start(); } catch { /* ya iniciado */ } } };
  st.texto = ta.value;
  st.grabando = true;
  try { rec.start(); } catch { /* ya iniciado */ }
  toast('Dictá un producto por frase. Decí "después" para pasar al siguiente.');
  ctx.refresh();
}

export { num };
