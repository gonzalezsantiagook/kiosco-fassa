import { all, store, byId, insert, upsert, update, actualizar, stockActual, refrescarCatalogo, moverStock, categoriasOrden, productosActivos, catNombre, catColor, provNombre,
  precioDesde, margenDesde, stockBajo, TIPOS_MOV } from '../store.js';
import { esc, money, num, pct, hoy, toNum, toast, busy, confirmar, modal, fmtDate, downloadCSV, uid, round2 } from '../ui.js';
import { productPicker } from '../components.js';
import { productoPorCodigo, productoPorCodigoFresco, validarCodigos, codigosDe, unirCodigos, duenoDelCodigo, codigosRepetidos, limpiarCodigo, faltaCodigo, noLlevaCodigo, marcarSinCodigo, codigoDudoso, productoDudoso, marcarVerificado, digitoOk, claveCodigo, desverificar } from '../codigos.js';
import { escanear, botonCamara, camaraDisponible } from '../scanner.js';
import { infoPorCodigo } from '../barcode-info.js';
import { catPorPistas } from './carga.js';

const st = { q: '', cat: 'todas', filtro: 'todos', archivados: false };

export function render(el, ctx) {
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  if (qs.get('f')) { st.filtro = qs.get('f'); history.replaceState(null, '', '#/stock'); }
  const cats = categoriasOrden();
  let prods = st.archivados ? all('productos').filter((p) => p.activo === false) : productosActivos();
  const base = prods;
  if (st.cat !== 'todas') prods = prods.filter((p) => p.categoria_id === st.cat);
  if (st.q) { const q = st.q.toLowerCase(); prods = prods.filter((p) => p.nombre.toLowerCase().includes(q) || (p.codigo || '').toLowerCase().includes(q)); }
  if (st.filtro === 'bajo') prods = prods.filter(stockBajo);
  if (st.filtro === 'sin') prods = prods.filter((p) => +p.stock <= 0);
  if (st.filtro === 'sincod') prods = prods.filter(faltaCodigo);
  if (st.filtro === 'dudoso') prods = prods.filter(productoDudoso);
  if (st.filtro === 'raro') prods = prods.filter(precioRaro);
  const sinCodigo = base.filter(faltaCodigo).length;
  const dudosos = st.archivados ? 0 : base.filter(productoDudoso).length;
  const repetidos = codigosRepetidos();
  const raros = st.archivados ? [] : base.filter(precioRaro);
  // un precio imposible (ej. un código de barras metido en el precio) no infla los totales
  const sano = base.filter((p) => !precioImposible(p));
  const valCosto = sano.reduce((a, p) => a + Math.max(+p.stock, 0) * +p.costo, 0);
  const valVenta = sano.reduce((a, p) => a + Math.max(+p.stock, 0) * +p.precio, 0);

  el.innerHTML = `
  <div class="kpis">
    <div class="kpi"><span>Productos</span><b>${base.length}</b><small>${base.filter(stockBajo).length} con stock bajo</small></div>
    <div class="kpi"><span>Mercadería a costo</span><b>${money(valCosto)}</b><small>lo que tenés invertido</small></div>
    <div class="kpi"><span>Mercadería a precio de venta</span><b>${money(valVenta)}</b><small>ganancia potencial ${money(valVenta - valCosto)}</small></div>
  </div>
  <div class="actions-row">
    <button class="btn primary big span-all" id="nuevo-cod"><i data-ic="scan"></i>Nuevo producto escaneando</button>
    <button class="btn" id="nuevo"><i data-ic="plus"></i>Nuevo sin código</button>
    <a class="btn" href="#/carga"><i data-ic="mic"></i>Carga rápida</a>
    <button class="btn" id="ingreso"><i data-ic="inbox"></i>Ingreso de mercadería</button>
    <button class="btn" id="precios"><i data-ic="tag"></i>Actualizar precios</button>
    <button class="btn ghost" id="csv"><i data-ic="download"></i>Exportar</button>
  </div>
  ${repetidos.length ? `<div class="notice danger"><i data-ic="alert"></i><span><b>Hay códigos repetidos.</b> ${repetidos.map((r) => `${esc(r.codigo)}: ${r.productos.map((p) => esc(p.nombre)).join(' y ')}`).join(' · ')}. Abrí uno de los productos y corregí el código.</span></div>` : ''}
  ${sinCodigo && !st.archivados ? `<div class="notice"><i data-ic="scan"></i><span><b>${sinCodigo} producto${sinCodigo === 1 ? '' : 's'} sin código de barras.</b> Sin el código el escáner no los reconoce. Asignalos de corrido: aparece cada producto y lo escaneás. Si alguno no tiene código (hielo, sueltos), marcalo como <b>No lleva código</b> y deja de avisar.</span><button class="btn small primary" id="asignar-cod">Asignar códigos</button></div>` : ''}
  ${raros.length ? `<div class="notice danger"><i data-ic="alert"></i><span><b>${raros.length === 1 ? 'Hay 1 producto con un precio o costo que no parece real' : `Hay ${raros.length} productos con precio o costo que no parecen reales`}:</b> ${raros.slice(0, 4).map((p) => `${esc(p.nombre)} (${money(p.precio)})`).join(', ')}${raros.length > 4 ? '…' : ''}. Puede ser un código de barras que se metió en el precio. Revisalos y corregilos.${raros.some(precioImposible) ? ' Mientras tanto no se suman a los totales de arriba.' : ''}</span><button class="btn small primary" data-f="raro">Ver</button></div>` : ''}
  ${dudosos ? `<div class="notice danger"><i data-ic="alert"></i><span><b>${dudosos} producto${dudosos === 1 ? '' : 's'} con un código que parece mal leído por la cámara.</b> Por eso al escanearlos puede decir que no existen. Revisalos una vez: aparece cada producto, lo escaneás y si el código no coincide se corrige solo.</span><button class="btn small primary" id="revisar-cod">Revisar códigos</button></div>` : ''}
  <section class="card">
    <div class="toolbar tight">
      <div class="picker-field"><input id="q" placeholder="Buscar por nombre o código" value="${esc(st.q)}">${botonCamara()}</div>
      <select id="cat"><option value="todas">Todas las categorías</option>${cats.map((c) => `<option value="${c.id}" ${st.cat === c.id ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select>
      <div class="seg">
        ${[['todos', 'Todos'], ['bajo', 'Stock bajo'], ['sin', 'Sin stock'], ['sincod', `Sin código (${sinCodigo})`], ...(dudosos ? [['dudoso', `Código dudoso (${dudosos})`]] : []), ...(raros.length ? [['raro', `Precio raro (${raros.length})`]] : [])].map(([k, t]) => `<button data-f="${k}" class="${st.filtro === k ? 'on' : ''}">${t}</button>`).join('')}
      </div>
      <label class="inline small-text"><input type="checkbox" id="arch" ${st.archivados ? 'checked' : ''}> Ver archivados</label>
    </div>
    <div class="table-wrap"><table class="table products">
      <thead><tr><th>Producto</th><th>Categoría</th><th class="r">Stock</th><th class="r">Mín.</th><th class="r">Costo</th><th class="r">Ganancia</th><th class="r">Precio</th><th></th></tr></thead>
      <tbody>${prods.map((p) => `<tr>
        <td data-l="Producto"><b>${esc(p.nombre)}</b>${p.codigo ? `<br><small class="muted">${esc(p.codigo)}</small>` : ''}</td>
        <td data-l="Categoría"><i class="dot" style="background:${esc(catColor(p.categoria_id))}"></i>${esc(catNombre(p.categoria_id))}</td>
        <td data-l="Stock" class="r"><span class="badge ${+p.stock <= 0 ? 'danger' : stockBajo(p) ? 'warn' : 'ok'}">${num(p.stock)} ${esc(p.unidad || '')}</span></td>
        <td data-l="Mínimo" class="r">${num(p.stock_minimo)}</td>
        <td data-l="Costo" class="r">${money(p.costo)}</td>
        <td data-l="Ganancia" class="r">${pct(p.margen)}<br><small class="muted">${money(p.precio - p.costo)}</small></td>
        <td data-l="Precio" class="r"><b>${money(p.precio)}</b></td>
        <td class="r nowrap"><button class="btn small" data-aj="${p.id}" title="Ajustar stock">±</button>
          <button class="btn small" data-hist="${p.id}" title="Historial"><i data-ic="history"></i></button>
          <button class="btn small" data-ed="${p.id}" title="Editar"><i data-ic="edit"></i></button></td></tr>`).join('')
        || `<tr><td colspan="8" class="muted">${all('productos').length ? 'No hay productos con ese filtro.' : 'Todavía no cargaste productos. Usá la <a href="#/carga">carga rápida</a> para cargar muchos de una vez (dictando o pegando una lista).'}</td></tr>`}
      </tbody></table></div>
  </section>`;

  el.querySelector('.toolbar .cam-btn')?.addEventListener('click', () => escanear({ titulo: 'Buscar producto', onCode: async (code) => {
    const p = await productoPorCodigoFresco(code);
    if (p) return productoForm(p, ctx);
    nuevoDesdeCodigo(code, ctx);
  } }));
  const q = el.querySelector('#q');
  q.oninput = () => { st.q = q.value; clearTimeout(q._t); q._t = setTimeout(() => { ctx.refresh(); const n = document.getElementById('q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
  el.querySelector('#cat').onchange = (e) => { st.cat = e.target.value; ctx.refresh(); };
  el.querySelector('#arch').onchange = (e) => { st.archivados = e.target.checked; ctx.refresh(); };
  el.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { st.filtro = b.dataset.f; ctx.refresh(); }));
  el.querySelector('#nuevo').onclick = () => productoForm(null, ctx);
  el.querySelector('#nuevo-cod').onclick = () => modalNuevoCodigo(ctx);
  el.querySelector('#asignar-cod')?.addEventListener('click', () => modalAsignarCodigos(ctx));
  el.querySelector('#revisar-cod')?.addEventListener('click', () => modalRevisarCodigos(ctx));
  el.querySelector('#ingreso').onclick = () => abrirIngreso({}, ctx);
  el.querySelector('#precios').onclick = () => modalPrecios(ctx);
  el.querySelector('#csv').onclick = () => downloadCSV(`stock-${hoy()}.csv`, [
    ['Producto', 'Código', 'Categoría', 'Proveedor', 'Stock', 'Mínimo', 'Costo', 'Ganancia %', 'Precio', 'Valor a costo'],
    ...prods.map((p) => [p.nombre, p.codigo, catNombre(p.categoria_id), provNombre(p.proveedor_id), p.stock, p.stock_minimo, p.costo, p.margen, p.precio, round2(p.stock * p.costo)]),
  ]);
  el.querySelectorAll('[data-ed]').forEach((b) => (b.onclick = () => productoForm(byId('productos', b.dataset.ed), ctx)));
  el.querySelectorAll('[data-aj]').forEach((b) => (b.onclick = () => modalAjuste(byId('productos', b.dataset.aj), ctx)));
  el.querySelectorAll('[data-hist]').forEach((b) => (b.onclick = () => modalHistorial(byId('productos', b.dataset.hist))));
}

// ---------------- Alta desde código de barras ----------------
// Busca el código: si ya existe abre su ficha; si no, busca nombre y categoría
// en la base pública y abre el alta para completar solo costo y % de ganancia.
// onSaved(producto, 'nuevo' | 'asignado')
export async function nuevoDesdeCodigo(code, ctx, onSaved) {
  code = limpiarCodigo(code); if (!code) return;
  const existe = await productoPorCodigoFresco(code);
  if (existe) { toast(`Ya está cargado: ${existe.nombre}`); return productoForm(existe, ctx, onSaved); }
  const arch = duenoDelCodigo(code);
  if (arch) {
    if (await confirmar(`El código ${code} es de "${arch.nombre}", que está archivado. ¿Reactivarlo?`, { ok: 'Reactivar' })) {
      await busy(null, () => update('productos', arch.id, { activo: true }));
      toast('Producto reactivado ✓'); ctx.refresh(); onSaved?.(byId('productos', arch.id), 'asignado');
    }
    return;
  }
  const infoP = infoPorCodigo(code); // en paralelo, mientras se elige
  const nuevo = async () => {
    toast('Buscando el producto…');
    const info = await infoP;
    const pre = { codigo: code, _conCodigo: true };
    if (info) { pre.nombre = info.nombre; pre._info = info; if (info.categoria_id) pre.categoria_id = info.categoria_id; }
    productoForm(null, ctx, (p) => onSaved?.(p, 'nuevo'), pre);
  };
  // Siempre se pregunta primero: evita cargar dos veces el mismo producto.
  elegirProductoParaCodigo(code, infoP, ctx, onSaved, nuevo);
}

const normTxt = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const VACIAS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'con', 'sin', 'en', 'x', 'y', 'sabor', 'original']);
const palabras = (s) => normTxt(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !VACIAS.has(w));

// "Este código no está asignado: ¿es uno de los productos ya cargados?"
function elegirProductoParaCodigo(code, infoP, ctx, onSaved, nuevo) {
  let sugeridos = [];
  modal({
    title: 'Código sin asignar',
    body: `<div class="stack">
      <p class="cod-big"><i data-ic="scan"></i>${esc(code)}</p>
      <p class="small-text">Este código no está en ningún producto. <b>Si el producto ya está cargado</b> (sin código, o con un código mal leído), elegilo y le asignamos este código para siempre. Si no, cargalo como nuevo.</p>
      <p class="muted small-text" id="cod-pub">Buscando qué producto es…</p>
      <input id="bq" placeholder="Buscar el producto por nombre…" autocomplete="off" data-scan="picker">
      <div class="asig-list" id="cands"></div>
    </div>`,
    footer: '<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" id="es-nuevo"><i data-ic="plus"></i>Es un producto nuevo</button>',
    onMount(el, close) {
      const cand = el.querySelector('#cands'); const bq = el.querySelector('#bq');
      const draw = () => {
        const q = palabras(bq.value);
        let lista;
        if (q.length) lista = productosActivos().filter((p) => q.every((w) => normTxt(p.nombre).includes(w))).slice(0, 8);
        else lista = sugeridos;
        cand.innerHTML = lista.length ? lista.map((p) => `<button type="button" class="asig-item" data-id="${p.id}">
            <span><b>${esc(p.nombre)}</b><small class="muted">${esc(catNombre(p.categoria_id))} · ${money(p.precio)}${codigosDe(p).length ? ` · ya tiene ${esc(codigosDe(p).join(', '))}` : ' · sin código'}</small></span>
            <span class="asig-go">Asignar</span></button>`).join('')
          : `<p class="muted small-text">${q.length ? 'No hay productos con ese nombre.' : 'Escribí el nombre para buscarlo.'}</p>`;
        cand.querySelectorAll('[data-id]').forEach((b) => (b.onclick = async () => {
          await refrescarCatalogo().catch(() => {});
          const p = byId('productos', b.dataset.id);
          // si ya tiene código: ¿estaba mal (reemplazar) o es otro código del mismo producto (agregar)?
          // si todo lo que tenía guardado era dudoso, lo leído manda: se reemplaza sin preguntar
          const modo = !codigosDe(p).length ? 'agregar' : productoDudoso(p) && codigosDe(p).every(codigoDudoso) ? 'reemplazar' : await reemplazarOAgregar(p, code);
          if (!modo) return;
          const lista = modo === 'reemplazar' ? [code] : [...codigosDe(p), code];
          const vc = await validarOMover(unirCodigos(lista), p);
          if (!vc) return;
          await busy(b, () => update('productos', p.id, { codigo: vc.codigo }));
          await marcarVerificado(p.id).catch(() => {});
          toast(modo === 'reemplazar' ? `Código de ${p.nombre} corregido ✓` : `Código agregado a ${p.nombre} ✓`); close(); ctx.refresh();
          onSaved?.(byId('productos', p.id), 'asignado');
        }));
      };
      bq.oninput = draw; draw();
      el.querySelector('#es-nuevo').onclick = () => { close(); nuevo(); };
      infoP.then((info) => {
        const pub = el.querySelector('#cod-pub'); if (!pub) return;
        const sinCod = productosActivos().filter((p) => !codigosDe(p).length || productoDudoso(p));
        const ws = info ? palabras(info.nombre) : [];
        if (info) pub.innerHTML = `Según la base pública es: <b>${esc(info.nombre)}</b>`;
        else pub.textContent = 'No figura en la base pública. Buscalo por nombre si ya lo cargaste.';
        sugeridos = ws.length ? sinCod.map((p) => ({ p, n: palabras(p.nombre).filter((w) => ws.some((x) => x.startsWith(w) || w.startsWith(x))).length }))
          .filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 6).map((x) => x.p) : [];
        if (!bq.value) draw();
      });
    },
  });
}

// Valida los códigos de un producto. Si uno ya está en OTRO producto, lo leído manda:
// ofrece pasárselo al producto que se está cargando (el otro queda sin ese código, para
// escanearlo de nuevo). Devuelve { codigo } o null si no se pudo.
async function validarOMover(texto, destino, nombreDestino = destino?.nombre) {
  for (let vuelta = 0; vuelta < 5; vuelta++) {
    const vc = validarCodigos(texto, destino?.id);
    if (!vc.error) return vc;
    const code = String(texto).split(/[,;/|]+/).map(limpiarCodigo).find((c) => duenoDelCodigo(c, destino?.id));
    const dueno = code && duenoDelCodigo(code, destino?.id);
    if (!dueno) { toast(vc.error, 'err'); return null; }
    const r = await elegirConflicto(code, dueno, destino, nombreDestino);
    if (!r) return null;
    const k = claveCodigo(code);
    const restoDueno = codigosDe(dueno).filter((c) => claveCodigo(c) !== k);
    if (r.accion === 'unir') {
      // el repetido se archiva; sus otros códigos buenos pasan al que queda
      const extra = restoDueno.filter((c) => !codigoDudoso(c));
      if (extra.length) texto = unirCodigos([...String(texto).split(/[,;/|]+/), ...extra]);
      const ok = await busy(null, async () => { await unirProductos(destino, dueno, r.stock); return true; });
      if (!ok) return null;
      toast(`Listo: "${dueno.nombre}" se unió con "${destino.nombre}" ✓`);
    } else {
      await update('productos', dueno.id, { codigo: unirCodigos(restoDueno) });
      await desverificar(dueno.id).catch(() => {});
      toast(`El código se sacó de ${dueno.nombre}`);
    }
  }
  return null;
}

// Categoría probable para un producto nuevo: por palabras clave, o la de los productos cargados con nombre parecido.
function catSugerida(nombre) {
  const ws = palabras(nombre); if (!ws.length) return null;
  const porPista = catPorPistas(nombre); if (porPista) return porPista;
  const votos = new Map();
  for (const p of productosActivos()) {
    const pw = new Set(palabras(p.nombre));
    let pts = 0; for (const [i, w] of ws.entries()) if (pw.has(w)) pts += i === 0 ? 2 : 1; // la primera palabra (marca) pesa más
    if (pts && p.categoria_id) votos.set(p.categoria_id, (votos.get(p.categoria_id) || 0) + pts);
  }
  const [mejor] = [...votos].sort((a, b) => b[1] - a[1]);
  return mejor && mejor[1] >= 2 ? mejor[0] : null;
}

// ¿Dos nombres dicen lo mismo? (mismas palabras, sin importar orden ni terminación: "Elvive acondicionador" = "Acondicionar elvive")
function mismoNombre(a, b) {
  const t = (s) => new Set(normTxt(s).replace(/(\d)\s*(g|gr|grs|ml|cc|l|lt|lts|kg|u)\b/g, '$1$2').split(/[^a-z0-9.]+/)
    .filter((w) => w && !VACIAS.has(w)).map((w) => (/^\d/.test(w) ? w : w.slice(0, 5))));
  const x = t(a); const y = t(b);
  return x.size > 0 && x.size === y.size && [...x].every((w) => y.has(w));
}

// El código escaneado ya está en otro producto: ¿es el mismo producto cargado dos veces o son distintos?
function elegirConflicto(code, dueno, destino, nombreDestino) {
  const nd = nombreDestino || 'este producto';
  const archivado = dueno.activo === false;
  const puedeUnir = !!destino && !archivado;
  const sugiereUnir = puedeUnir && mismoNombre(dueno.nombre, nd);
  const ficha = (p, nom) => `<div class="asig-actual"><small class="muted">${esc(catNombre(p.categoria_id))}</small><b>${esc(nom)}</b><small class="muted">${money(p.precio)} · stock ${num(p.stock)} · código ${esc(codigosDe(p).join(', ') || '—')}</small></div>`;
  const stockSug = puedeUnir ? (+dueno.stock === +destino.stock ? +destino.stock : Math.max(+dueno.stock || 0, +destino.stock || 0)) : 0;
  return new Promise((resolve) => {
    let r = null;
    const { el } = modal({
      title: 'Ese código ya está en otro producto',
      body: `<div class="stack">
        <p>Escaneaste <b>${esc(code)}</b>, que está guardado en:</p>
        ${ficha(dueno, dueno.nombre + (archivado ? ' (archivado)' : ''))}
        ${destino ? `<p>y lo querés poner en:</p>${ficha(destino, nd)}` : ''}
        ${sugiereUnir ? '<p class="small-text"><b>Parece el mismo producto cargado dos veces.</b> Unilos: queda uno solo con este código y todo su historial de ventas.</p>' : ''}
        ${puedeUnir ? `<div id="unir-box" class="stack" ${sugiereUnir ? '' : 'hidden'}>
          <label>¿Cuántas unidades hay de verdad en total?<input id="st-real" type="number" inputmode="decimal" min="0" step="any" value="${stockSug}" class="input-big"></label>
          <p class="small-text muted">"${esc(dueno.nombre)}" tenía ${num(dueno.stock)} y "${esc(nd)}" ${num(destino.stock)}. Si eran el mismo producto contado dos veces, dejá un solo número.</p></div>` : ''}
        <p class="small-text muted">${puedeUnir ? `Si son <b>productos distintos</b>, el código pasa a "${esc(nd)}" y "${esc(dueno.nombre)}" queda sin código para escanearlo de nuevo.` : `Si "${esc(nd)}" es el producto que tenés en la mano, el código pasa a él y "${esc(dueno.nombre)}" queda sin código.${destino ? '' : ` Si es el mismo producto, no lo cargues de nuevo: cancelá y editá "${esc(dueno.nombre)}".`}`}</p>
      </div>`,
      footer: `<button class="btn ghost" data-close>Cancelar</button>
        <button class="btn ${sugiereUnir ? '' : 'primary'}" data-a="pasar">${puedeUnir ? 'Son distintos: pasar código' : 'Pasar el código'}</button>
        ${puedeUnir ? `<button class="btn ${sugiereUnir ? 'primary' : ''}" data-a="unir">Es el mismo: unir</button>` : ''}`,
      onMount(m, close) {
        const box = m.querySelector('#unir-box');
        m.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => {
          if (b.dataset.a === 'unir') {
            if (box.hidden) { box.hidden = false; return; }
            const v = m.querySelector('#st-real').value;
            if (v === '' || toNum(v) < 0) { return toast('Poné cuántas unidades hay', 'err'); }
            r = { accion: 'unir', stock: toNum(v) };
          } else r = { accion: 'pasar' };
          close();
        }));
      },
    });
    new MutationObserver((_, o) => { if (!el.isConnected) { o.disconnect(); resolve(r); } }).observe(document.body, { childList: true });
  });
}

// Une un producto repetido dentro de otro: el historial pasa al que queda y el repetido se archiva.
async function unirProductos(queda, sale, stockReal) {
  for (const t of ['movimientos', 'ventas', 'lotes']) {
    const cambios = all(t).filter((x) => x.producto_id === sale.id).map((x) => ({ id: x.id, producto_id: queda.id }));
    if (cambios.length) await actualizar(t, cambios);
  }
  for (const ped of all('pedidos')) {
    if ((ped.items || []).some((i) => i.producto_id === sale.id)) {
      await update('pedidos', ped.id, { items: ped.items.map((i) => (i.producto_id === sale.id ? { ...i, producto_id: queda.id } : i)) });
    }
  }
  await update('productos', sale.id, { activo: false, codigo: '', notas: `${sale.notas || ''} Repetido: se unió con "${queda.nombre}" el ${fmtDate(hoy())}.`.trim() });
  await desverificar(sale.id).catch(() => {});
  const diff = round2(stockReal - (await stockActual([queda.id])).get(queda.id));
  if (diff) await moverStock([{ producto_id: queda.id, cantidad: diff }], { tipo: 'ajuste', nota: `Unido con ${sale.nombre}` });
}

// El producto elegido ya tiene código: preguntar si el viejo estaba mal o si es un segundo código.
function reemplazarOAgregar(p, code) {
  const viejos = codigosDe(p); const dudoso = viejos.every(codigoDudoso);
  return new Promise((resolve) => {
    let r = null;
    const { el } = modal({
      title: 'Este producto ya tiene código',
      body: `<div class="stack"><p><b>${esc(p.nombre)}</b> tiene guardado <b>${esc(viejos.join(', '))}</b> y escaneaste <b>${esc(code)}</b>.</p>
        ${dudoso ? '<p class="small-text error">El código guardado parece una mala lectura de la cámara: lo más probable es que haya que reemplazarlo.</p>' : ''}
        <p class="small-text muted">Reemplazar: el código viejo estaba mal. Agregar: el producto tiene los dos códigos (por ejemplo, envase nuevo o pack).</p></div>`,
      footer: `<button class="btn ${dudoso ? 'ghost' : 'primary'}" data-a="agregar">Agregar como otro código</button><button class="btn ${dudoso ? 'primary' : ''}" data-a="reemplazar">Reemplazar</button>`,
      onMount(m, close) { m.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => { r = b.dataset.a; close(); })); },
    });
    new MutationObserver((_, o) => { if (!el.isConnected) { o.disconnect(); resolve(r); } }).observe(document.body, { childList: true });
  });
}

// Recorre los productos con código dudoso: se escanea cada uno y si no coincide se corrige.
function modalRevisarCodigos(ctx) {
  const cola = productosActivos().filter(productoDudoso)
    .sort((a, b) => catNombre(a.categoria_id).localeCompare(catNombre(b.categoria_id)) || a.nombre.localeCompare(b.nombre));
  let i = 0; let ok = 0; let corregidos = 0;
  modal({
    title: 'Revisar códigos dudosos',
    body: '<div id="rev"></div>',
    footer: '<button class="btn ghost" data-close>Terminar</button>',
    onMount(el) {
      const box = el.querySelector('#rev');
      const draw = () => {
        if (i >= cola.length) { box.innerHTML = `<p class="cod-big"><i data-ic="check"></i>Listo</p><p class="small-text">${corregidos} código${corregidos === 1 ? '' : 's'} corregido${corregidos === 1 ? '' : 's'} y ${ok} que estaban bien. Los que saltaste siguen en el filtro "Código dudoso".</p>`; return; }
        const p = cola[i];
        box.innerHTML = `<div class="stack">
          <p class="muted small-text">${i + 1} de ${cola.length} · ${corregidos} corregidos · ${ok} estaban bien</p>
          <div class="asig-actual"><small class="muted">${esc(catNombre(p.categoria_id))}</small><b>${esc(p.nombre)}</b>
            <small class="muted">Código guardado: ${codigosDe(p).map((c) => `<span class="${codigoDudoso(c) ? 'error' : ''}">${esc(c)}</span>`).join(', ')}</small></div>
          <p class="small-text">Agarrá este producto y escaneá su código con la pistolita o la cámara (o escribilo mirando el envase).</p>
          <div class="picker-field"><input id="rc" class="input-big" inputmode="numeric" placeholder="Código de barras" autocomplete="off" data-scan="picker" data-scan-dest>${botonCamara()}</div>
          <div class="row-end"><button type="button" class="btn ghost" id="ant" ${i ? '' : 'disabled'}>Anterior</button><button type="button" class="btn" id="saltar">Saltar</button></div>
        </div>`;
        const rc = box.querySelector('#rc');
        const usar = async (code) => {
          code = limpiarCodigo(code || rc.value); if (!code) return;
          if (digitoOk(code) === false) { toast('Ese número no es válido: revisalo', 'err'); rc.select(); return; }
          await refrescarCatalogo().catch(() => {});
          const prod = byId('productos', p.id);
          const actuales = codigosDe(prod);
          const igual = actuales.find((c) => claveCodigo(c) === claveCodigo(code));
          // estaba bien: se sacan los otros códigos dudosos que tuviera. Si no: se reemplaza.
          const nuevos = igual ? actuales.filter((c) => c === igual || !codigoDudoso(c)) : [code, ...actuales.filter((c) => !codigoDudoso(c))];
          const vc = await validarOMover(unirCodigos(nuevos), prod);
          if (!vc) { rc.select(); return; }
          const hecho = await busy(null, async () => {
            if (vc.codigo !== unirCodigos(actuales)) await update('productos', p.id, { codigo: vc.codigo });
            await marcarVerificado(p.id);
            return true;
          });
          if (!hecho) return;
          if (igual) { ok++; toast(`✓ ${p.nombre}: el código estaba bien`); } else { corregidos++; toast(`✓ ${p.nombre}: código corregido`); }
          i++; draw();
        };
        rc.onkeydown = (e) => { if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); usar(); } };
        box.querySelector('.cam-btn')?.addEventListener('click', () => escanear({ titulo: p.nombre, onCode: usar }));
        box.querySelector('#saltar').onclick = () => { i++; draw(); };
        box.querySelector('#ant').onclick = () => { i = Math.max(0, i - 1); draw(); };
      };
      draw();
      const obs = new MutationObserver(() => { if (!el.isConnected) { obs.disconnect(); ctx.refresh(); } });
      obs.observe(document.body, { childList: true });
    },
  });
}

// Recorre los productos sin código para escanearlos uno por uno.
function modalAsignarCodigos(ctx) {
  const cola = productosActivos().filter(faltaCodigo)
    .sort((a, b) => catNombre(a.categoria_id).localeCompare(catNombre(b.categoria_id)) || a.nombre.localeCompare(b.nombre));
  let i = 0; let hechos = 0;
  modal({
    title: 'Asignar códigos de barras',
    body: '<div id="asig"></div>',
    footer: '<button class="btn ghost" data-close>Terminar</button>',
    onMount(el, close) {
      const box = el.querySelector('#asig');
      const draw = () => {
        if (i >= cola.length) { box.innerHTML = `<p class="cod-big"><i data-ic="check"></i>Listo</p><p class="small-text">Asignaste ${hechos} código${hechos === 1 ? '' : 's'}. Los productos que saltaste siguen en el filtro "Sin código".</p>`; return; }
        const p = cola[i];
        box.innerHTML = `<div class="stack">
          <p class="muted small-text">${i + 1} de ${cola.length} · ${hechos} asignados</p>
          <div class="asig-actual"><small class="muted">${esc(catNombre(p.categoria_id))}</small><b>${esc(p.nombre)}</b><small class="muted">${money(p.precio)} · stock ${num(p.stock)}</small></div>
          <p class="small-text">Agarrá este producto y escaneá su código (o escribilo).</p>
          <div class="picker-field"><input id="ac" class="input-big" placeholder="Código de barras" autocomplete="off" data-scan="picker" data-scan-dest>${botonCamara()}</div>
          <div class="row-end"><button type="button" class="btn ghost" id="ant" ${i ? '' : 'disabled'}>Anterior</button><button type="button" class="btn ghost" id="nolleva" title="Por ejemplo hielo o productos sueltos: se venden a mano y deja de avisar">No lleva código</button><button type="button" class="btn" id="saltar">Saltar</button></div>
        </div>`;
        const ac = box.querySelector('#ac');
        const guardar = async (code) => {
          code = limpiarCodigo(code || ac.value); if (!code) return;
          await refrescarCatalogo().catch(() => {});
          const vc = await validarOMover(code, p);
          if (!vc) { ac.select(); return; }
          await busy(null, () => update('productos', p.id, { codigo: vc.codigo }));
          hechos++; toast(`✓ ${p.nombre}`); i++; draw();
        };
        ac.onkeydown = (e) => { if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); guardar(); } };
        box.querySelector('.cam-btn')?.addEventListener('click', () => escanear({ titulo: p.nombre, onCode: guardar }));
        box.querySelector('#saltar').onclick = () => { i++; draw(); };
        box.querySelector('#nolleva').onclick = () => busy(null, async () => { await marcarSinCodigo(p.id); toast(`${p.nombre}: se vende a mano, ya no avisa`); i++; draw(); });
        box.querySelector('#ant').onclick = () => { i = Math.max(0, i - 1); draw(); };
      };
      draw();
      const obs = new MutationObserver(() => { if (!el.isConnected) { obs.disconnect(); ctx.refresh(); } });
      obs.observe(document.body, { childList: true });
    },
  });
}

export function modalNuevoCodigo(ctx) {
  modal({
    title: 'Nuevo producto escaneando',
    body: `<div class="stack">
      <p class="muted small-text">Paso 1: escaneá el código del producto. Buscamos el nombre y la categoría; después solo completás el costo y el % de ganancia.</p>
      ${camaraDisponible() ? '<button type="button" class="btn primary big" id="abrir-cam"><i data-ic="scan"></i>Escanear con la cámara</button><div class="or-sep"><span>o con la pistolita</span></div>' : ''}
      <input id="cod" class="input-big" inputmode="numeric" placeholder="Escaneá o escribí el código" autocomplete="off" data-scan-dest>
    </div>`,
    footer: '<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>Continuar</button>',
    onMount(el, close) {
      const inp = el.querySelector('#cod');
      inp.dataset.scan = 'picker';
      const seguir = (code) => { code = String(code || inp.value).trim(); if (!code) return toast('Escaneá o escribí el código', 'err'); close(); nuevoDesdeCodigo(code, ctx); };
      inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); seguir(); } };
      el.querySelector('[data-save]').onclick = () => seguir();
      const cam = () => escanear({ titulo: 'Escaneá el producto nuevo', onCode: seguir });
      el.querySelector('#abrir-cam')?.addEventListener('click', cam);
      if (camaraDisponible() && matchMedia('(pointer: coarse)').matches) cam(); // en el celu abre la cámara directo
    },
  });
}

// ---------------- Alta / edición de producto ----------------
export function productoForm(p, ctx, onSaved, prefill = {}) {
  const nuevo = !p;
  p = p || { nombre: '', categoria_id: '', proveedor_id: '', codigo: '', unidad: 'u', costo: '', margen: store.ajustes.margen_defecto,
    precio: '', stock: 0, stock_minimo: 5, stock_ideal: '', controla_vencimiento: false, activo: true, notas: '', ...prefill };
  const opt = (arr, sel, empty) => (empty ? `<option value="">${empty}</option>` : '') + arr.map((x) => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${esc(x.nombre)}</option>`).join('');
  modal({
    title: nuevo ? 'Nuevo producto' : 'Editar producto', wide: true,
    body: `<form id="fp" class="form-grid">
      ${p._info ? `<div class="span2 cod-info">${p._info.imagen ? `<img src="${esc(p._info.imagen)}" alt="" loading="lazy">` : ''}<div><b>Producto encontrado por el código</b><small class="muted">Revisá el nombre y la categoría, y completá costo y % de ganancia.</small></div></div>` : ''}
      ${nuevo && p.codigo && !p._info ? `<p class="span2 info small-text">No encontramos este código en la base pública. Escribí el nombre una sola vez y queda guardado.</p>` : ''}
      <label class="span2">Nombre<input name="nombre" value="${esc(p.nombre)}" required  placeholder="Ej: Coca-Cola 500ml"></label>
      <label>Categoría<select name="categoria_id" required>${opt(categoriasOrden(), p.categoria_id, '— Elegí la categoría —')}</select><small class="muted" id="cat-sug"></small></label>
      <label>Proveedor<select name="proveedor_id">${opt(all('proveedores'), p.proveedor_id, '— Sin proveedor —')}</select></label>
      <label>Código de barras ${p._conCodigo ? '' : '<small class="muted">(opcional)</small>'}<span class="picker-field"><input name="codigo" value="${esc(p.codigo)}" ${p._conCodigo ? 'required' : ''} placeholder="Si tiene más de uno, separalos con coma">${botonCamara('cod-cam')}</span></label>
      ${p._conCodigo ? '' : `<label class="check span2"><input type="checkbox" name="sin_codigo" ${!nuevo && noLlevaCodigo(p) ? 'checked' : ''}> Este producto no lleva código de barras <small class="muted">(hielo, sueltos… se vende a mano y no aparece en el aviso)</small></label>`}
      <label>Unidad<select name="unidad">${['u', 'pack', 'caja', 'kg', 'g', 'L'].map((u) => `<option ${u === p.unidad ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
      <fieldset class="span2 price-box">
        <label>Costo (lo que pagás)<input name="costo" type="number" inputmode="decimal" step="any" min="0" value="${p.costo}" required ></label>
        <label>% de ganancia<input name="margen" type="number" step="any" value="${p.margen}"></label>
        <label>Precio de venta<input name="precio" type="number" step="any" min="0" value="${p.precio}"></label>
        <p class="muted small-text span3" id="gan"></p>
      </fieldset>
      <label>Stock actual<input name="stock" type="number" step="any" value="${p.stock}"></label>
      <label>Stock mínimo <small class="muted">(avisa debajo de esto)</small><input name="stock_minimo" type="number" step="any" min="0" value="${p.stock_minimo}"></label>
      <label>Stock ideal <small class="muted">(para sugerir pedidos)</small><input name="stock_ideal" type="number" step="any" min="0" value="${p.stock_ideal ?? ''}" placeholder="2 × mínimo"></label>
      <label class="check"><input type="checkbox" name="controla_vencimiento" ${p.controla_vencimiento ? 'checked' : ''}> Controlar vencimiento</label>
      <label class="span2">Notas<input name="notas" value="${esc(p.notas || '')}"></label>
    </form>`,
    footer: `${nuevo ? '' : `<button class="btn ghost danger-text" data-arch>${p.activo === false ? 'Reactivar' : 'Archivar'}</button>`}
      <button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>Guardar</button>`,
    onMount(el, close) {
      const completarDesdeCodigo = async (code) => {
        el.querySelector('[name=codigo]').value = code;
        const nom = el.querySelector('[name=nombre]');
        if (!nuevo || nom.value.trim()) return;
        nom.placeholder = 'Buscando el producto…';
        const info = await infoPorCodigo(code);
        nom.placeholder = 'Ej: Coca-Cola 500ml';
        if (!info) return toast('No encontramos ese código: escribí el nombre');
        nom.value = info.nombre;
        sugerirCat(info.categoria_id);
        toast('Producto encontrado ✓');
      };
      el.querySelector('.cod-cam')?.addEventListener('click', () => escanear({ titulo: 'Código del producto', onCode: completarDesdeCodigo }));
      el.querySelector('[name=codigo]').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.value.trim()) { e.preventDefault(); completarDesdeCodigo(e.target.value.trim()); } });
      const f = el.querySelector('#fp');
      const gan = () => {
        const c = toNum(f.costo.value); const pr = toNum(f.precio.value);
        el.querySelector('#gan').textContent = c ? `Ganás ${money(pr - c)} por unidad (redondeo a múltiplos de $${store.ajustes.redondeo}).` : '';
      };
      const fromMargen = () => { if (f.costo.value !== '') f.precio.value = precioDesde(f.costo.value, f.margen.value); gan(); };
      f.costo.oninput = fromMargen; f.margen.oninput = fromMargen;
      // Categoría: nunca viene una por defecto. Se sugiere por el nombre (o la base pública) y se marca para revisarla.
      const sug = el.querySelector('#cat-sug');
      let catAuto = nuevo && !p.categoria_id;
      if (nuevo && p.categoria_id) sug.textContent = 'Sugerida por el código: revisala';
      function sugerirCat(id) {
        if (!catAuto && f.categoria_id.value) return;
        id = id || catSugerida(f.nombre.value);
        if (!id) { if (catAuto) { f.categoria_id.value = ''; sug.textContent = ''; } return; }
        f.categoria_id.value = id; catAuto = true; sug.textContent = 'Sugerida por el nombre: revisala';
      }
      f.categoria_id.addEventListener('change', () => { catAuto = false; sug.textContent = ''; });
      if (nuevo) { f.nombre.addEventListener('input', () => { clearTimeout(f._cs); f._cs = setTimeout(() => sugerirCat(), 350); }); if (!p.categoria_id && p.nombre) sugerirCat(); }
      f.precio.oninput = () => { f.margen.value = margenDesde(f.costo.value, f.precio.value); gan(); };
      if (nuevo) fromMargen(); else gan();
      el.querySelector('[data-arch]')?.addEventListener('click', async () => {
        const act = p.activo === false;
        if (!act && !await confirmar('El producto se oculta de las listas pero se conserva su historial. ¿Archivar?')) return;
        await busy(null, () => update('productos', p.id, { activo: act }));
        toast(act ? 'Producto reactivado' : 'Producto archivado'); close(); ctx.refresh();
      });
      const stock0 = +p.stock || 0;
      const save = (e) => busy(el.querySelector('[data-save]'), async () => {
        e?.preventDefault();
        if (!f.reportValidity()) return;
        const d = Object.fromEntries(new FormData(f));
        const row = {
          nombre: d.nombre.trim(), categoria_id: d.categoria_id || null, proveedor_id: d.proveedor_id || null, codigo: d.codigo.trim(), unidad: d.unidad,
          costo: toNum(d.costo), margen: toNum(d.margen), precio: toNum(d.precio) || precioDesde(d.costo, d.margen),
          stock_minimo: toNum(d.stock_minimo), stock_ideal: d.stock_ideal === '' ? null : toNum(d.stock_ideal),
          controla_vencimiento: !!d.controla_vencimiento, notas: d.notas, activo: p.activo !== false,
        };
        if (p._conCodigo && !row.codigo) return toast('Falta el código de barras', 'err');
        if (precioImposible(row)) return toast('El precio o el costo es demasiado grande: ¿se metió un código de barras? Corregilo', 'err');
        if (precioRaro(row) && !(await confirmar(`El precio (${money(row.precio)}) es más de 15 veces el costo (${money(row.costo)}). ¿Está bien así?`, { ok: 'Sí, está bien' }))) return;
        if (row.codigo) await refrescarCatalogo().catch(() => {}); // validar contra lo último del servidor
        const vc = await validarOMover(row.codigo, nuevo ? null : p, row.nombre);
        if (!vc) return;
        row.codigo = vc.codigo;
        const stockNuevo = toNum(d.stock);
        let saved;
        if (nuevo) {
          [saved] = await insert('productos', { ...row, stock: 0 });
          if (stockNuevo) await moverStock([{ producto_id: saved.id, cantidad: stockNuevo }], { tipo: 'inicial', nota: 'Stock inicial' });
        } else {
          saved = await update('productos', p.id, row);
          // solo si el usuario cambió el número; la diferencia se calcula contra el stock real del servidor
          let diff = 0;
          if (stockNuevo !== stock0) diff = round2(stockNuevo - (await stockActual([p.id])).get(p.id));
          if (diff) await moverStock([{ producto_id: p.id, cantidad: diff }], { tipo: 'ajuste', nota: 'Corrección desde ficha' });
        }
        if (!p._conCodigo) await marcarSinCodigo(saved.id, !!d.sin_codigo && !row.codigo).catch(() => {});
        toast('Producto guardado ✓'); close();
        onSaved?.(byId('productos', saved.id));
        ctx.refresh();
      });
      f.onsubmit = save;
      el.querySelector('[data-save]').onclick = save;
    },
  });
}

// ---------------- Ajuste manual de stock ----------------
function modalAjuste(p, ctx) {
  modal({
    title: `Ajustar stock · ${p.nombre}`,
    body: `<form id="fa" class="stack">
      <p>Stock actual: <b>${num(p.stock)} ${esc(p.unidad || '')}</b></p>
      <label>Motivo<select name="tipo">
        <option value="ingreso"><i data-ic="inbox"></i>Entró mercadería (+)</option>
        <option value="merma"><i data-ic="trash"></i>Merma / rotura / vencido (−)</option>
        <option value="consumo">Consumo propio (−)</option>
        <option value="venta">Venta no registrada (−)</option>
        <option value="conteo">Conté y hay exactamente…</option></select></label>
      <label id="lbl-cant">Cantidad<input name="cant" type="number" step="any" min="0" required></label>
      <label>Nota<input name="nota" placeholder="Opcional"></label>
    </form>`,
    footer: '<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>Guardar</button>',
    onMount(el, close) {
      const f = el.querySelector('#fa');
      f.tipo.onchange = () => { el.querySelector('#lbl-cant').firstChild.textContent = f.tipo.value === 'conteo' ? 'Cantidad contada' : 'Cantidad'; };
      const save = (e) => { e?.preventDefault(); if (!f.reportValidity()) return; busy(el.querySelector('[data-save]'), async () => {
        const n = toNum(f.cant.value); let cant; let tipo = f.tipo.value;
        if (tipo === 'conteo') { cant = round2(n - +p.stock); tipo = 'ajuste'; } else cant = tipo === 'ingreso' ? n : -n;
        if (!cant) { close(); return; }
        await moverStock([{ producto_id: p.id, cantidad: cant }], { tipo, nota: f.nota.value });
        toast('Stock actualizado ✓'); close(); ctx.refresh();
      }); };
      f.onsubmit = save; el.querySelector('[data-save]').onclick = save;
    },
  });
}

function modalHistorial(p) {
  const movs = all('movimientos').filter((m) => m.producto_id === p.id).sort((a, b) => (b.fecha + b.created_at).localeCompare(a.fecha + a.created_at)).slice(0, 100);
  const lotes = all('lotes').filter((l) => l.producto_id === p.id && l.estado === 'activo');
  modal({
    title: `Historial · ${p.nombre}`, wide: true,
    body: `${lotes.length ? `<p>Lotes activos: ${lotes.map((l) => `<span class="badge">${num(l.cantidad)} u vence ${fmtDate(l.vencimiento)}</span>`).join(' ')}</p>` : ''}
    ${movs.length ? `<table class="table compact"><thead><tr><th>Fecha</th><th>Movimiento</th><th class="r">Cantidad</th><th>Nota</th></tr></thead><tbody>
      ${movs.map((m) => `<tr><td>${fmtDate(m.fecha)}</td><td>${esc(TIPOS_MOV[m.tipo] || m.tipo)}</td>
      <td class="r ${m.cantidad < 0 ? 'neg' : 'pos'}">${m.cantidad > 0 ? '+' : ''}${num(m.cantidad)}</td><td class="muted">${esc(m.nota || '')}</td></tr>`).join('')}
    </tbody></table>` : '<p class="muted">Sin movimientos.</p>'}`,
    footer: '<button class="btn" data-close>Cerrar</button>',
  });
}

// ---------------- Actualización masiva de precios ----------------
function modalPrecios(ctx) {
  modal({
    title: 'Actualizar precios en bloque',
    body: `<form id="fpr" class="stack">
      <p class="muted small-text">Útil cuando un proveedor aumenta la lista: subís el costo un X% y el precio de venta se recalcula manteniendo tu % de ganancia.</p>
      <label>Categoría<select name="cat"><option value="">Todas</option>${categoriasOrden().map((c) => `<option value="${c.id}">${esc(c.nombre)}</option>`).join('')}</select></label>
      <label>Proveedor<select name="prov"><option value="">Todos</option>${all('proveedores').map((c) => `<option value="${c.id}">${esc(c.nombre)}</option>`).join('')}</select></label>
      <label>Qué cambiar<select name="modo"><option value="costo">Aumentar el costo un %</option><option value="margen">Fijar el % de ganancia en…</option></select></label>
      <label>Porcentaje<input name="valor" type="number" step="any" required placeholder="Ej: 8"></label>
      <p id="prev" class="info"></p>
    </form>`,
    footer: '<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>Aplicar</button>',
    onMount(el, close) {
      const f = el.querySelector('#fpr');
      const sel = () => productosActivos().filter((p) => (!f.cat.value || p.categoria_id === f.cat.value) && (!f.prov.value || p.proveedor_id === f.prov.value));
      const prev = () => {
        const ps = sel(); const v = toNum(f.valor.value); const ej = ps[0];
        let txt = `Se actualizan ${ps.length} productos.`;
        if (ej && v) {
          const costo = f.modo.value === 'costo' ? ej.costo * (1 + v / 100) : ej.costo;
          const margen = f.modo.value === 'margen' ? v : ej.margen;
          txt += ` Ejemplo: ${ej.nombre} pasa de ${money(ej.precio)} a ${money(precioDesde(costo, margen))}.`;
        }
        el.querySelector('#prev').textContent = txt;
      };
      f.oninput = prev; f.onchange = prev; prev();
      el.querySelector('[data-save]').onclick = (e) => { if (!f.reportValidity()) return; busy(e.currentTarget, async () => {
        const v = toNum(f.valor.value);
        const rows = sel().map((p) => {
          const costo = f.modo.value === 'costo' ? round2(p.costo * (1 + v / 100)) : +p.costo;
          const margen = f.modo.value === 'margen' ? v : +p.margen;
          return { id: p.id, costo, margen, precio: precioDesde(costo, margen) };
        });
        await actualizar('productos', rows);
        toast(`${rows.length} precios actualizados ✓`); close(); ctx.refresh();
      }); };
    },
  });
}

// ---------------- Ingreso de mercadería (también usado al recibir un pedido) ----------------
// prefill: { proveedor_id, items: [{producto_id, cantidad, costo}], pedido_id }
export function abrirIngreso(prefill = {}, ctx) {
  const lines = (prefill.items || []).filter((i) => byId('productos', i.producto_id))
    .map((i) => ({ id: i.producto_id, cant: +i.cantidad || 1, costo: +(i.costo ?? byId('productos', i.producto_id).costo), venc: '' }));
  modal({
    title: prefill.pedido_id ? 'Recibir pedido' : 'Ingreso de mercadería', wide: true,
    body: `<div class="form-grid">
      <label>Proveedor<select id="prov"><option value="">— Sin proveedor —</option>${all('proveedores').map((p) => `<option value="${p.id}" ${p.id === prefill.proveedor_id ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('')}</select></label>
      <label>Fecha<input type="date" id="fecha" value="${hoy()}" max="${hoy()}"></label>
      <div class="span2"><input id="buscar" placeholder="Agregar producto (nombre o código)…">
        <button class="link small-text" id="crear"><i data-ic="plus"></i>El producto no existe, crearlo</button></div>
    </div>
    <div id="lines"></div>
    <div class="form-grid">
      <label class="check"><input type="checkbox" id="upd" checked> Actualizar costo y precio de venta si cambió el costo</label>
      <label class="check"><input type="checkbox" id="pago"> Registrar el pago como gasto del día</label>
      <label id="medio-wrap" hidden>Pagado con<select id="medio">${store.ajustes.medios.map((m) => `<option>${esc(m)}</option>`).join('')}</select></label>
    </div>`,
    footer: '<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>Confirmar ingreso</button>',
    onMount(el, close) {
      const drawLines = () => {
        const total = lines.reduce((a, l) => a + l.cant * l.costo, 0);
        el.querySelector('#lines').innerHTML = lines.length ? `<div class="table-wrap"><table class="table compact">
          <thead><tr><th>Producto</th><th>Cantidad</th><th>Costo unit.</th><th>Vencimiento</th><th class="r">Subtotal</th><th></th></tr></thead><tbody>
          ${lines.map((l, i) => { const p = byId('productos', l.id); return `<tr><td>${esc(p.nombre)}<br><small class="muted">stock ${num(p.stock)} · costo ant. ${money(p.costo)}</small></td>
            <td><input type="number" step="any" min="0" class="qty" data-k="cant" data-i="${i}" value="${l.cant}"></td>
            <td><input type="number" step="any" min="0" class="qty wide" data-k="costo" data-i="${i}" value="${l.costo}"></td>
            <td><input type="date" data-k="venc" data-i="${i}" value="${l.venc}" ${p.controla_vencimiento ? '' : 'class="dim"'}></td>
            <td class="r">${money(l.cant * l.costo)}</td><td><button class="icon-btn" data-rm="${i}"><i data-ic="close"></i></button></td></tr>`; }).join('')}
          </tbody><tfoot><tr><th colspan="4">Total</th><th class="r">${money(total)}</th><th></th></tr></tfoot></table></div>`
          : '<p class="muted">Agregá los productos que llegaron.</p>';
        el.querySelectorAll('#lines [data-k]').forEach((i) => (i.onchange = () => {
          const l = lines[+i.dataset.i]; l[i.dataset.k] = i.dataset.k === 'venc' ? i.value : toNum(i.value); drawLines();
        }));
        el.querySelectorAll('#lines [data-rm]').forEach((b) => (b.onclick = () => { lines.splice(+b.dataset.rm, 1); drawLines(); }));
      };
      const add = (p) => { const l = lines.find((x) => x.id === p.id); if (l) l.cant++; else lines.push({ id: p.id, cant: 1, costo: +p.costo, venc: '' }); drawLines(); };
      productPicker(el.querySelector('#buscar'), add, (codigo) => nuevoDesdeCodigo(codigo, { refresh: () => {} }, add));
      el.querySelector('#crear').onclick = () => productoForm(null, { refresh: () => {} }, add);
      el.querySelector('#pago').onchange = (e) => { el.querySelector('#medio-wrap').hidden = !e.target.checked; };
      drawLines();
      el.querySelector('[data-save]').onclick = (e) => busy(e.currentTarget, async () => {
        const ls = lines.filter((l) => l.cant > 0);
        if (!ls.length) return toast('Agregá al menos un producto', 'err');
        const fecha = el.querySelector('#fecha').value || hoy();
        const prov = el.querySelector('#prov').value || null;
        const ref = prefill.pedido_id || 'ingreso-' + uid();
        if (el.querySelector('#upd').checked) {
          const cambios = ls.filter((l) => l.costo && l.costo !== +byId('productos', l.id).costo)
            .map((l) => { const p = byId('productos', l.id); return { id: p.id, costo: l.costo, precio: precioDesde(l.costo, p.margen) }; });
          if (cambios.length) await actualizar('productos', cambios);
        }
        await moverStock(ls.map((l) => ({ producto_id: l.id, cantidad: l.cant, costo_unit: l.costo })), { tipo: 'ingreso', fecha, nota: prov ? `Proveedor: ${provNombre(prov)}` : '', ref });
        const lotes = ls.filter((l) => l.venc).map((l) => ({ producto_id: l.id, cantidad: l.cant, vencimiento: l.venc, estado: 'activo', nota: '' }));
        if (lotes.length) await insert('lotes', lotes);
        const total = round2(ls.reduce((a, l) => a + l.cant * l.costo, 0));
        if (el.querySelector('#pago').checked) {
          await insert('egresos', { fecha, tipo: 'Pago a proveedor', proveedor_id: prov, medio_pago: el.querySelector('#medio').value, monto: total, descripcion: 'Ingreso de mercadería' });
        }
        if (prefill.pedido_id) await update('pedidos', prefill.pedido_id, { estado: 'recibido', recibido_fecha: fecha });
        toast(`Ingreso registrado: ${ls.length} productos, ${money(total)} ✓`); close(); ctx.refresh();
      });
    },
  });
}

// Precio o costo imposibles para un kiosco (típico: el código de barras quedó escrito en el campo).
function precioImposible(p) { return +p.precio >= 1e7 || +p.costo >= 1e7; }
// Además de imposibles: precio muchísimo mayor que el costo, que suele ser un error de tipeo.
function precioRaro(p) { return precioImposible(p) || (+p.costo > 0 && +p.precio > 15 * +p.costo); }
