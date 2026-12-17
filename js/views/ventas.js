import { all, store, byId, insert, remove, moverStock, anularMovimientos, categoriasOrden, catNombre, catDeVenta, catColor, vendedorActual, setVendedor } from '../store.js';
import { esc, money, num, hoy, toNum, toast, busy, confirmar, hora, round2, modal } from '../ui.js';
import { productPicker, medioChips } from '../components.js';
import { productoPorCodigo, productoPorCodigoFresco } from '../codigos.js';
import { escanear } from '../scanner.js';
import { nuevoDesdeCodigo } from './stock.js';
import { mediosVenta, esFiado, campoCliente, bindCampoCliente, puedeFiar, anotarFiado, quitarVentasDeFiado, clienteDeVenta } from '../fiado.js';

const st = { fecha: hoy(), modo: 'categoria', cat: null, medio: null, cart: [], vend: null, ultimo: null, cliente: null };

export function render(el, ctx) {
  const medios = mediosVenta();
  if (!medios.includes(st.medio)) st.medio = medios[0];
  const cats = categoriasOrden();
  if (!cats.find((c) => c.id === st.cat)) st.cat = null; // nunca una por defecto: se elige

  const ventas = all('ventas').filter((v) => v.fecha === st.fecha).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const total = ventas.reduce((a, v) => a + +v.monto, 0);
  const grupos = agruparCarritos(ventas);
  const gan = gananciaBruta(ventas);
  const porCat = cats.map((c) => ({ c, v: ventas.filter((v) => catDeVenta(v) === c.id).reduce((a, v) => a + +v.monto, 0) }));
  const porMedio = medios.map((m) => ({ m, v: ventas.filter((v) => v.medio_pago === m).reduce((a, v) => a + +v.monto, 0) }));

  const vendedores = store.ajustes.vendedores || [];
  if (!vendedores.includes(st.vend)) st.vend = vendedorActual(st.fecha) || null;
  st.vend = st.vend || vendedorActual(st.fecha) || null;
  const porVend = [...new Set(ventas.map((v) => v.vendedor || ''))].map((n) => ({ n, v: ventas.filter((x) => (x.vendedor || '') === n).reduce((a, x) => a + +x.monto, 0) }));
  el.innerHTML = `
  <div class="toolbar">
    <label class="inline">Fecha <input type="date" id="fecha" value="${st.fecha}" max="${hoy()}"></label>
    <div class="seg">
      <button data-modo="categoria" class="${st.modo === 'categoria' ? 'on' : ''}">Rápida por categoría</button>
      <button data-modo="producto" class="${st.modo === 'producto' ? 'on' : ''}">Por producto</button>
    </div>
  </div>
  <div class="grid-2 wide-left">
    <section class="card">${st.modo === 'categoria' ? formCategoria(cats, medios) : formProducto(medios)}</section>
    <section class="card">
      <div class="card-head"><h3>Total del día</h3><div class="tot-dia"><b class="big-num">${money(total)}</b>
        <small class="muted">Ganancia bruta <b class="ok-txt">${money(gan.ganancia)}</b>${gan.sinCosto > 0 ? ` · sin contar ${money(gan.sinCosto)} por categoría` : ''}</small></div></div>
      <div class="mini-grid">
        ${porCat.map(({ c, v }) => `<div><i class="dot" style="background:${esc(c.color)}"></i>${esc(c.nombre)}<b>${money(v)}</b></div>`).join('')}
      </div>
      <hr>
      <div class="mini-grid">${porMedio.map(({ m, v }) => `<div>${esc(m)}<b>${money(v)}</b></div>`).join('')}</div>
      ${porVend.length > 1 || (porVend[0] && porVend[0].n) ? `<hr><div class="mini-grid">${porVend.map(({ n, v }) => `<div><i data-ic="user"></i>${esc(n || 'Sin asignar')}<b>${money(v)}</b></div>`).join('')}</div>` : ''}
      <h4>Registros (${grupos.length} venta${grupos.length === 1 ? '' : 's'})</h4>
      <div class="list-scroll">${grupos.length ? `<table class="table compact"><tbody>${grupos.map((g) => { const v = g[0]; const tot = g.reduce((a, x) => a + +x.monto, 0); const cli = esFiado(v.medio_pago) && clienteDeVenta(v.id); return `
        <tr><td class="muted">${hora(v.created_at)}</td>
          <td><div class="ticket">${g.map((x) => x.producto_id
            ? `<span><i class="dot" style="background:${esc(catColor(catDeVenta(x)))}"></i>${num(x.cantidad)} × ${esc(byId('productos', x.producto_id)?.nombre || x.nota)}</span>`
            : `<span><i class="dot" style="background:${esc(catColor(x.categoria_id))}"></i>${esc(catNombre(x.categoria_id))}${g.length > 1 ? ` · ${money(x.monto)}` : ''}${x.nota ? ` <small class="muted">${esc(x.nota)}</small>` : ''}</span>`).join('')}</div></td>
          <td><small>${esc(v.medio_pago)}${cli ? `: <b>${esc(cli.nombre)}</b>` : ''}${v.vendedor ? `<br><span class="muted">${esc(v.vendedor)}</span>` : ''}</small></td><td class="r"><b>${money(tot)}</b></td>
          <td class="acc"><button class="icon-btn" data-edit="${g.map((x) => x.id).join(',')}" title="Editar"><i data-ic="edit"></i></button><button class="icon-btn" data-del="${g.map((x) => x.id).join(',')}" title="Borrar"><i data-ic="trash"></i></button></td></tr>`; }).join('')}</tbody></table>`
        : '<p class="muted">Todavía no hay ventas registradas este día.</p>'}</div>
    </section>
  </div>`;

  el.querySelectorAll('input[name=vend]').forEach((r) => (r.onchange = () => { st.vend = r.value; }));
  el.querySelector('#fecha').onchange = (e) => { st.fecha = e.target.value || hoy(); st.vend = null; ctx.refresh(); };
  el.querySelectorAll('[data-modo]').forEach((b) => (b.onclick = () => { st.modo = b.dataset.modo; ctx.refresh(); }));
  el.querySelectorAll('input[name=medio]').forEach((r) => (r.onchange = () => { st.medio = r.value; }));
  el.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => {
    const vs = b.dataset.edit.split(',').map((id) => byId('ventas', id)).filter(Boolean);
    if (vs.length) abrirCarrito({ ctx, editar: vs });
  }));
  el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    const vs = b.dataset.del.split(',').map((id) => byId('ventas', id)).filter(Boolean);
    if (!vs.length) return;
    const tot = vs.reduce((a, v) => a + +v.monto, 0);
    const conStock = vs.some((v) => v.producto_id); const fiada = vs.some((v) => esFiado(v.medio_pago));
    if (!await confirmar(`¿Borrar esta venta de ${money(tot)}${vs.length > 1 ? ` (${vs.length} productos)` : ''}?${conStock ? ' El stock se va a devolver.' : ''}${fiada ? ' También se descuenta de la cuenta del cliente.' : ''}`, { danger: true, ok: 'Borrar' })) return;
    await busy(null, async () => {
      if (fiada) await quitarVentasDeFiado(vs.filter((v) => esFiado(v.medio_pago)));
      for (const v of vs) if (v.producto_id) await anularMovimientos(v.id);
      await remove('ventas', vs.map((v) => v.id));
      toast('Venta borrada');
    });
    ctx.refresh();
  }));

  bindCampoCliente(el, { get: () => st.cliente, set: (c) => { st.cliente = c; }, medioName: 'medio' });
  if (st.modo === 'categoria') bindCategoria(el, ctx); else bindProducto(el, ctx);
}

// Ganancia bruta = lo vendido menos lo que costó la mercadería. El costo es el del momento de la venta
// (guardado en el movimiento de stock); si falta, el costo actual del producto. Las ventas por categoría
// (sin producto) no tienen costo: se informan aparte.
function gananciaBruta(ventas) {
  const movs = new Map(); for (const m of all('movimientos')) if (m.tipo === 'venta' && m.ref) movs.set(m.ref, m);
  let ganancia = 0; let sinCosto = 0;
  for (const v of ventas) {
    if (!v.producto_id) { sinCosto += +v.monto; continue; }
    const m = movs.get(v.id); const cu = m?.costo_unit ?? byId('productos', v.producto_id)?.costo ?? 0;
    ganancia += +v.monto - (+cu || 0) * (+v.cantidad || 0);
  }
  return { ganancia: round2(ganancia), sinCosto: round2(sinCosto) };
}

// Junta las líneas de un mismo carrito (se guardan juntas: misma hora, forma de pago y vendedor).
// Las ventas por categoría (sin producto) van cada una sola. ventas viene ordenado de más nuevo a más viejo.
function agruparCarritos(ventas) {
  const grupos = []; const idx = new Map();
  for (const v of ventas) {
    const k = `${String(v.created_at).slice(0, 19)}|${v.medio_pago}|${v.vendedor || ''}`;
    if (idx.has(k)) idx.get(k).push(v); else { const g = [v]; idx.set(k, g); grupos.push(g); }
  }
  for (const g of grupos) g.sort((a, b) => (a.producto_id ? 0 : 1) - (b.producto_id ? 0 : 1) || String(a.nota || '').localeCompare(String(b.nota || '')));
  return grupos;
}

// Si la forma de pago es Fiado: controla el cliente y, ya guardadas las ventas, las anota en su cuenta.
async function fiadoOk(monto) { return !esFiado(st.medio) || puedeFiar(st.cliente, monto); }
// Después de fiar vuelve a la primera forma de pago (así la venta siguiente no queda fiada sin querer).
// Devuelve el texto " · fiado a X" para el aviso.
async function anotarSiFiado(rows, vend) {
  if (!esFiado(st.medio) || !rows.length) return '';
  await anotarFiado(st.cliente, rows, vend);
  const txt = ` · fiado a ${byId('clientes', st.cliente)?.nombre || ''}`;
  st.medio = store.ajustes.medios[0]; st.cliente = null;
  return txt;
}

function vendChips() {
  const vs = store.ajustes.vendedores || [];
  if (!vs.length) return '';
  return `<div class="vend-field"><label>Vendió</label>
    <div class="chips">${vs.map((v) => `<label class="chip vend"><input type="radio" name="vend" value="${esc(v)}" ${v === st.vend ? 'checked' : ''}><span><i data-ic="user"></i>${esc(v)}</span></label>`).join('')}</div>
    ${st.vend ? '' : '<small class="muted">Tocá quién está vendiendo. Queda marcado para las próximas ventas.</small>'}</div>`;
}

function vendOk() {
  if ((store.ajustes.vendedores || []).length && !st.vend) { toast('Elegí quién vendió', 'err'); return false; }
  if (st.vend) setVendedor(st.vend);
  return true;
}

function ultimoEscaneado() {
  const vs = [].concat(st.ultimo || []).map((id) => byId('ventas', id)).filter(Boolean);
  const v = vs[0];
  if (!v || v.fecha !== st.fecha) return '';
  const tot = vs.reduce((a, x) => a + +x.monto, 0);
  const item = (x) => { const p = byId('productos', x.producto_id); const bajo = p && +p.stock <= +(p.stock_minimo || 0);
    return `<span class="small-text"><i class="dot" style="background:${esc(catColor(catDeVenta(x)))}"></i>${num(x.cantidad)} × <b>${esc(p?.nombre || x.nota)}</b> <span class="${bajo ? 'error' : 'muted'}">· quedan ${num(p?.stock)}</span></span>`; };
  return `<div class="ult-scan">
    <div class="ult-main"><small class="muted">Última venta · ${hora(v.created_at)}</small>
      <div class="ticket">${vs.map(item).join('')}</div>
      <span class="small-text">${esc(v.medio_pago)}${v.vendedor ? ` · ${esc(v.vendedor)}` : ''}</span></div>
    <div class="ult-side"><b class="ult-precio">${money(tot)}</b><button type="button" class="link small-text" id="deshacer-ult">Deshacer</button></div>
  </div>`;
}

function formCategoria(cats, medios) {
  return `<h3>Venta rápida</h3>
  <p class="muted small-text">Escaneá el producto, o elegí la categoría y escribí el importe.</p>
  <div class="scan-quick"><label for="scanq"><i data-ic="scan"></i>Escanear producto <small class="muted">cada escaneo se suma al carrito; la venta se registra cuando tocás "Registrar venta"</small></label>
    <div><input id="scanq" placeholder="Escaneá o buscá un producto…" autocomplete="off"></div></div>
  ${ultimoEscaneado()}
  <div class="or-sep"><span>o por categoría</span></div>
  <div class="cat-grid">${cats.map((c) => `<button type="button" class="cat-btn ${c.id === st.cat ? 'on' : ''}" data-cat="${c.id}" style="--c:${esc(c.color)}">${esc(c.nombre)}</button>`).join('')}</div>
  <form id="f-cat" class="stack">
    <label>Importe<input id="monto" type="number" inputmode="decimal" step="any" min="0" class="input-big" placeholder="$ 0" required></label>
    ${vendChips()}
    <label>Forma de pago</label>${medioChips(medios, st.medio)}
    ${campoCliente(st.cliente, esFiado(st.medio))}
    <label>Nota (opcional)<input id="nota" placeholder="Ej: 2 cajas de alfajores"></label>
    <button class="btn primary big" type="submit">Guardar venta</button>
  </form>`;
}

function bindCategoria(el, ctx) {
  el.querySelectorAll('[data-cat]').forEach((b) => (b.onclick = () => {
    st.cat = b.dataset.cat;
    el.querySelectorAll('[data-cat]').forEach((x) => x.classList.toggle('on', x === b));
  }));
  const monto = el.querySelector('#monto');
  el.querySelector('#deshacer-ult')?.addEventListener('click', async () => {
    const vs = [].concat(st.ultimo || []).map((id) => byId('ventas', id)).filter(Boolean); if (!vs.length) return;
    if (vs.length > 1 && !await confirmar(`¿Deshacer la venta de ${money(vs.reduce((a, x) => a + +x.monto, 0))} (${vs.length} productos)?`, { ok: 'Deshacer', danger: true })) return;
    await busy(null, async () => { const f = vs.filter((x) => esFiado(x.medio_pago)); if (f.length) await quitarVentasDeFiado(f); for (const x of vs) await anularMovimientos(x.id); await remove('ventas', vs.map((x) => x.id)); });
    st.ultimo = null; toast('Venta deshecha, el stock volvió'); ctx.refresh();
  });
  productPicker(el.querySelector('#scanq'), (p) => { el.querySelector('#scanq').value = ''; abrirVentaRapida(p, ctx); }, (codigo) => codigoDesconocido(codigo, ctx));
  el.querySelector('#f-cat').onsubmit = async (e) => {
    e.preventDefault();
    const m = toNum(monto.value);
    if (!st.cat) return toast('Tocá la categoría de la venta', 'err');
    if (m <= 0) return toast('Ingresá un importe', 'err');
    if (!vendOk() || !await fiadoOk(m)) return;
    await busy(e.target.querySelector('button[type=submit]'), async () => {
      const rows = await insert('ventas', { fecha: st.fecha, categoria_id: st.cat, medio_pago: st.medio, monto: m, nota: el.querySelector('#nota').value.trim(), vendedor: st.vend || null });
      const fq = await anotarSiFiado(rows, st.vend);
      toast(`${money(m)} en ${catNombre(st.cat)}${fq} ✓`); st.cat = null;
      ctx.refresh();
    });
  };
}

function formProducto(medios) {
  const total = st.cart.reduce((a, l) => a + l.cant * l.precio, 0);
  return `<h3>Venta por producto</h3>
  <p class="muted small-text">Buscá por nombre o escaneá el código de barras. Se descuenta del stock automáticamente.</p>
  <div><input id="buscar" placeholder="Buscar o escanear…" class="input-big"></div>
  ${st.cart.length ? `<table class="table compact cart"><thead><tr><th>Producto</th><th>Cant.</th><th class="r">Precio</th><th class="r">Subtotal</th><th></th></tr></thead><tbody>
    ${st.cart.map((l, i) => {
      const p = byId('productos', l.id);
      return `<tr><td>${esc(p?.nombre)}${p && +p.stock < l.cant ? '<br><small class="error">stock insuficiente</small>' : ''}</td>
      <td><input type="number" step="any" min="0" class="qty" data-qty="${i}" value="${l.cant}"></td>
      <td class="r"><input type="number" step="any" min="0" class="qty wide" data-precio="${i}" value="${l.precio}"></td>
      <td class="r">${money(l.cant * l.precio)}</td><td><button class="icon-btn" data-rm="${i}"><i data-ic="close"></i></button></td></tr>`;
    }).join('')}</tbody></table>` : '<p class="muted empty-cart">El carrito está vacío.</p>'}
  <div class="total-row"><span>Total</span><b>${money(total)}</b></div>
  ${vendChips()}
  <label>Forma de pago</label>${medioChips(medios, st.medio)}
  ${campoCliente(st.cliente, esFiado(st.medio))}
  <div class="row-end"><button class="btn ghost" id="vaciar" ${st.cart.length ? '' : 'disabled'}>Vaciar</button>
  <button class="btn primary big" id="confirmar" ${st.cart.length ? '' : 'disabled'}>Confirmar venta</button></div>`;
}

function sumarAlCarrito(p) {
  const l = st.cart.find((x) => x.id === p.id);
  if (l) l.cant++; else st.cart.push({ id: p.id, cant: 1, precio: +p.precio });
}

// Lo usa el lector de código de barras desde cualquier pantalla.
// Cada escaneo SUMA al carrito (nunca registra ni reemplaza): la venta se registra recién al tocar "Registrar venta".
// En Ventas › Por producto va al carrito de la página; en el resto, al carrito de la venta rápida.
export function escaneado(p, ctx) {
  if (st.modo === 'producto' && location.hash.startsWith('#/ventas')) {
    sumarAlCarrito(p);
    toast(`+1 ${p.nombre} · ${money(p.precio)}`);
    return ctx.refresh();
  }
  return abrirVentaRapida(p, ctx);
}

export async function codigoDesconocido(codigo, ctx) {
  const ya = await productoPorCodigoFresco(codigo); // quizás lo cargaron desde otro dispositivo
  if (ya) return escaneado(ya, ctx);
  nuevoDesdeCodigo(codigo, ctx, (p) => { if (p) escaneado(p, ctx); });
}

function bindProducto(el, ctx) {
  const input = el.querySelector('#buscar');
  productPicker(input, (p) => { sumarAlCarrito(p); ctx.refresh(); }, (codigo) => codigoDesconocido(codigo, ctx));
  el.querySelectorAll('[data-qty]').forEach((i) => (i.onchange = () => { st.cart[+i.dataset.qty].cant = toNum(i.value); ctx.refresh(); }));
  el.querySelectorAll('[data-precio]').forEach((i) => (i.onchange = () => { st.cart[+i.dataset.precio].precio = toNum(i.value); ctx.refresh(); }));
  el.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { st.cart.splice(+b.dataset.rm, 1); ctx.refresh(); }));
  el.querySelector('#vaciar').onclick = () => { st.cart = []; ctx.refresh(); };
  el.querySelector('#confirmar').onclick = (e) => busy(e.currentTarget, async () => {
    const lines = st.cart.filter((l) => l.cant > 0 && byId('productos', l.id));
    if (!lines.length || !vendOk() || !await fiadoOk(lines.reduce((a, l) => a + l.cant * l.precio, 0))) return;
    const cuando = new Date().toISOString(); // todo el carrito con la misma hora: así se ve como una sola venta
    const rows = await insert('ventas', lines.map((l) => {
      const p = byId('productos', l.id);
      return { created_at: cuando, fecha: st.fecha, categoria_id: p.categoria_id, medio_pago: st.medio, monto: round2(l.cant * l.precio), producto_id: p.id, cantidad: l.cant, nota: p.nombre, vendedor: st.vend || null };
    }));
    await moverStock(lines.map((l, i) => ({ producto_id: l.id, cantidad: -l.cant, precio_unit: l.precio, ref: rows[i].id })),
      { tipo: 'venta', fecha: st.fecha, nota: 'Venta por producto' });
    const fq = await anotarSiFiado(rows, st.vend);
    const tot = rows.reduce((a, r) => a + r.monto, 0);
    st.cart = [];
    toast(`Venta de ${money(tot)} registrada${fq} ✓`);
    ctx.refresh();
  });
}

// ---------------- Carrito (venta rápida desde el escáner y edición de una venta) ----------------
// Se abre al escanear (pistolita o botón Escanear) un producto cargado, desde cualquier pantalla.
// También sirve para EDITAR una venta ya registrada (abrirCarrito con editar = filas de esa venta).
let vrAgregar = null;
export const ventaRapidaAbierta = () => vrAgregar;

export function abrirVentaRapida(prod, ctx) {
  if (vrAgregar) return vrAgregar(prod);
  return abrirCarrito({ prod, ctx });
}

function abrirCarrito({ prod = null, ctx, editar = null }) {
  const medios = mediosVenta();
  const hoyStr = hoy();
  const base = editar?.[0];
  const fecha = base ? base.fecha : hoyStr;
  let medio = base ? base.medio_pago : (medios.includes(st.medio) ? st.medio : medios[0]);
  let cliente = base ? (esFiado(base.medio_pago) ? clienteDeVenta(base.id)?.id || null : null) : st.cliente;
  let vend = base ? base.vendedor || null : (st.fecha === hoyStr && st.vend) || vendedorActual(hoyStr) || null;
  const mediosOpc = medios.includes(medio) ? medios : [...medios, medio];
  // línea: { id: producto | null, cat, cant, precio, nota }  (id null = venta a mano por categoría: precio = importe)
  const lines = editar ? editar.map((v) => (v.producto_id && byId('productos', v.producto_id)
    ? { id: v.producto_id, cat: v.categoria_id, cant: +v.cantidad || 1, precio: round2(+v.monto / (+v.cantidad || 1)), nota: '' }
    : { id: null, cat: v.categoria_id, cant: 1, precio: +v.monto, nota: v.producto_id ? (v.nota || '') : (v.nota || '') })) : [];
  // al editar, el stock que "devuelve" la venta original cuenta como disponible
  const devuelve = new Map(); for (const v of editar || []) if (v.producto_id) devuelve.set(v.producto_id, (devuelve.get(v.producto_id) || 0) + (+v.cantidad || 0));
  const vs = store.ajustes.vendedores || [];
  const cats = categoriasOrden(); let catSel = null;
  let draw = null;
  const add = (p) => {
    const l = lines.find((x) => x.id === p.id);
    if (l) l.cant++; else lines.push({ id: p.id, cat: p.categoria_id, cant: 1, precio: +p.precio || 0, nota: '' });
    draw?.();
    const n = lines.reduce((a, x) => a + (x.id ? x.cant : 1), 0);
    if (draw) toast(`+1 ${p.nombre} · ${n} en el carrito`);
    return `✓ ${p.nombre}`;
  };
  const { el } = modal({
    title: editar ? `Editar venta · ${hora(base.created_at)}` : 'Venta rápida',
    wide: true,
    body: `<div class="vr"><div class="vr-izq"><div class="vr-lines"></div><div class="vr-total"></div></div>
      <div class="vr-der"><div class="row-wrap"><button type="button" class="btn ghost vr-mas"><i data-ic="scan"></i>Escanear otro producto</button>
        <button type="button" class="btn ghost" id="vr-manual-btn"><i data-ic="plus"></i>Agregar a mano</button></div>
      <div class="vr-manual" hidden>
        <label>Buscar producto por nombre</label><input id="vr-buscar" placeholder="Ej: alfajor, coca…" autocomplete="off">
        <div class="or-sep"><span>o por categoría (sin producto)</span></div>
        <div class="cat-grid">${cats.map((c) => `<button type="button" class="cat-btn ${c.id === catSel ? 'on' : ''}" data-vcat="${c.id}" style="--c:${esc(c.color)}">${esc(c.nombre)}</button>`).join('')}</div>
        <div class="vr-manual-row"><input id="vr-monto" type="number" inputmode="decimal" step="any" min="0" placeholder="Importe $" aria-label="Importe">
          <input id="vr-nota" placeholder="Nota (opcional)" aria-label="Nota"><button type="button" class="btn primary" id="vr-add-cat"><i data-ic="plus"></i>Sumar</button></div>
      </div>
      ${vs.length ? `<div class="vend-field"><label>Vendió</label><div class="chips">${vs.map((v) => `<label class="chip vend"><input type="radio" name="vr-vend" value="${esc(v)}" ${v === vend ? 'checked' : ''}><span><i data-ic="user"></i>${esc(v)}</span></label>`).join('')}</div></div>` : ''}
      <label>Forma de pago</label>${medioChips(mediosOpc, medio, 'vr-medio')}
      ${campoCliente(cliente, esFiado(medio))}</div></div>`,
    footer: `<button class="btn ghost" id="vr-cancelar">Cancelar</button><button class="btn primary big" id="vr-cobrar">${editar ? 'Guardar cambios' : 'Registrar venta'}</button>`,
    onMount(m, cerrar) {
      m.classList.add('vr-modal');
      const total = () => round2(lines.reduce((a, l) => a + l.cant * l.precio, 0));
      draw = () => {
        const tot = total();
        m.querySelector('.vr-lines').innerHTML = lines.length ? lines.map((l, i) => {
          if (!l.id) {
            return `<div class="vr-line"><div class="vr-info"><b>${esc(catNombre(l.cat))} <small class="muted">· a mano</small></b>
                <small class="muted"><i class="dot" style="background:${esc(catColor(l.cat))}"></i>${esc(l.nota || 'Venta por categoría')}</small></div>
              <div class="vr-qty"><button type="button" class="icon-btn" data-quitar="${i}" title="Quitar">✕</button></div>
              <div class="vr-precio"><label>Importe<input type="number" inputmode="decimal" step="any" min="0" data-precio="${i}" value="${l.precio}" aria-label="Importe"></label><b>${money(l.precio)}</b></div></div>`;
          }
          const p = byId('productos', l.id);
          const queda = +p.stock + (devuelve.get(l.id) || 0) - l.cant;
          return `<div class="vr-line">
            <div class="vr-info"><b>${esc(p.nombre)}</b>
              <small class="muted"><i class="dot" style="background:${esc(catColor(p.categoria_id))}"></i>${esc(catNombre(p.categoria_id))} · <span class="${queda < 0 ? 'error' : ''}">stock ${num(+p.stock + (devuelve.get(l.id) || 0))}</span></small></div>
            <div class="vr-qty"><button type="button" class="icon-btn" data-menos="${i}">${'−'}</button><b>${num(l.cant)}</b><button type="button" class="icon-btn" data-mas="${i}">+</button></div>
            <div class="vr-precio"><label>$ c/u<input type="number" inputmode="decimal" step="any" min="0" data-precio="${i}" value="${l.precio}" aria-label="Precio unitario"></label><b>${money(l.cant * l.precio)}</b></div>
          </div>`;
        }).join('') : `<p class="muted empty-cart">${editar ? 'La venta quedó sin productos: si guardás, se borra.' : 'El carrito está vacío: escaneá o agregá a mano.'}</p>`;
        const nu = lines.reduce((a, l) => a + (l.id ? l.cant : 1), 0);
        const btn = m.querySelector('#vr-cobrar');
        btn.textContent = editar ? (lines.length ? `Guardar cambios · ${money(tot)}` : 'Guardar (borra la venta)') : `Registrar venta · ${money(tot)}`;
        btn.disabled = !editar && !lines.length;
        m.querySelector('.vr-total').innerHTML = `<span>${num(nu)} producto${nu === 1 ? '' : 's'} · seguí escaneando para sumar más${matchMedia('(pointer: fine)').matches ? ` · <b>Enter</b> ${editar ? 'guarda' : 'registra la venta'}` : ''}</span><b>${money(tot)}</b>`;
        m.querySelectorAll('[data-mas]').forEach((b) => (b.onclick = () => { lines[+b.dataset.mas].cant++; draw(); }));
        m.querySelectorAll('[data-menos]').forEach((b) => (b.onclick = () => { const i = +b.dataset.menos; if (--lines[i].cant <= 0) lines.splice(i, 1); draw(); }));
        m.querySelectorAll('[data-quitar]').forEach((b) => (b.onclick = () => { lines.splice(+b.dataset.quitar, 1); draw(); }));
        m.querySelectorAll('[data-precio]').forEach((inp) => (inp.onchange = () => { lines[+inp.dataset.precio].precio = toNum(inp.value); draw(); }));
      };
      m.querySelectorAll('input[name=vr-vend]').forEach((r) => (r.onchange = () => { vend = r.value; }));
      m.querySelectorAll('input[name=vr-medio]').forEach((r) => (r.onchange = () => { medio = r.value; if (!editar) st.medio = r.value; }));
      bindCampoCliente(m, { get: () => cliente, set: (c) => { cliente = c; if (!editar) st.cliente = c; }, medioName: 'vr-medio' });
      m.querySelector('.vr-mas').onclick = () => escanear({ titulo: 'Escanear productos', continuo: true, onCode: (code) => {
        return productoPorCodigoFresco(code).then((p) => (p ? add(p) : `El código ${code} no está cargado`));
      } });
      // ----- agregar a mano: producto por nombre o importe por categoría -----
      const manual = m.querySelector('.vr-manual');
      m.querySelector('#vr-manual-btn').onclick = () => { manual.hidden = !manual.hidden;  };
      productPicker(m.querySelector('#vr-buscar'), (p) => add(p), null);
      m.querySelectorAll('[data-vcat]').forEach((b) => (b.onclick = () => {
        catSel = b.dataset.vcat; m.querySelectorAll('[data-vcat]').forEach((x) => x.classList.toggle('on', x === b));
      }));
      const sumarCat = () => {
        const im = toNum(m.querySelector('#vr-monto').value);
        if (!catSel) return toast('Tocá la categoría', 'err');
        if (!(im > 0)) return toast('Escribí el importe', 'err');
        lines.push({ id: null, cat: catSel, cant: 1, precio: im, nota: m.querySelector('#vr-nota').value.trim() });
        m.querySelector('#vr-monto').value = ''; m.querySelector('#vr-nota').value = '';
        toast(`+ ${money(im)} en ${catNombre(catSel)}`); draw();
      };
      m.querySelector('#vr-add-cat').onclick = sumarCat;
      ['#vr-monto', '#vr-nota'].forEach((q) => m.querySelector(q).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sumarCat(); } }));
      const cancelar = async () => {
        const cambio = editar || lines.length > 1 || lines[0]?.cant > 1 || (lines.length && !lines[0].id);
        if (cambio && !await confirmar(editar ? '¿Salir sin guardar los cambios?' : '¿Descartar el carrito? No se registra la venta.', { ok: editar ? 'Salir' : 'Descartar', danger: true })) return;
        cerrar();
      };
      m.querySelector('#vr-cancelar').onclick = cancelar;
      const x = m.querySelector('header [data-close]'); x.removeAttribute('data-close'); x.id = 'vr-x'; x.onclick = cancelar;
      m.querySelector('#vr-cobrar').onclick = (e) => busy(e.currentTarget, async () => {
        const ok = lines.filter((l) => (l.id ? l.cant > 0 && byId('productos', l.id) : l.precio > 0));
        if (!ok.length && !editar) return;
        if (ok.length && vs.length && !vend) return toast('Elegí quién vendió', 'err');
        const tot = round2(ok.reduce((a, l) => a + l.cant * l.precio, 0));
        if (ok.length && esFiado(medio)) {
          const antes = editar ? editar.filter((v) => esFiado(v.medio_pago)).reduce((a, v) => a + +v.monto, 0) : 0;
          if (!await puedeFiarCambio(cliente, tot, antes, editar)) return;
        }
        if (vend && !editar) { setVendedor(vend); st.vend = vend; }
        if (editar) {
          if (!ok.length && !await confirmar('La venta quedó sin productos. ¿Borrarla?', { ok: 'Borrar venta', danger: true })) return;
          // se deshace la venta original (stock y fiado) y se guarda de nuevo con la misma hora
          const f = editar.filter((v) => esFiado(v.medio_pago)); if (f.length) await quitarVentasDeFiado(f);
          for (const v of editar) if (v.producto_id) await anularMovimientos(v.id);
          await remove('ventas', editar.map((v) => v.id));
        }
        let rows = [];
        if (ok.length) {
          const cuando = base ? base.created_at : new Date().toISOString(); // todo el carrito con la misma hora: así se ve como una sola venta
          rows = await insert('ventas', ok.map((l) => {
            const p = l.id && byId('productos', l.id);
            return p ? { created_at: cuando, fecha, categoria_id: p.categoria_id, medio_pago: medio, monto: round2(l.cant * l.precio), producto_id: p.id, cantidad: l.cant, nota: p.nombre, vendedor: vend || null }
              : { created_at: cuando, fecha, categoria_id: l.cat || null, medio_pago: medio, monto: round2(l.precio), nota: l.nota, vendedor: vend || null };
          }));
          const conProd = ok.map((l, i) => [l, rows[i]]).filter(([l]) => l.id);
          if (conProd.length) await moverStock(conProd.map(([l, r]) => ({ producto_id: l.id, cantidad: -l.cant, precio_unit: l.precio, ref: r.id })),
            { tipo: 'venta', fecha, nota: editar ? 'Venta (editada)' : 'Venta rápida (escáner)' });
          if (esFiado(medio)) await anotarFiado(cliente, rows, vend);
        }
        const fq = esFiado(medio) && rows.length ? ` · fiado a ${byId('clientes', cliente)?.nombre || ''}` : '';
        if (!editar && esFiado(medio)) { st.medio = store.ajustes.medios[0]; st.cliente = null; }
        st.ultimo = rows.length ? rows.map((r) => r.id) : null;
        toast(editar ? (rows.length ? `Venta corregida: ${money(tot)}${fq} ✓` : 'Venta borrada') : `Venta de ${money(tot)} registrada${fq} ✓`);
        cerrar(); ctx.refresh();
      });
      draw();
    },
  });
  vrAgregar = add;
  // Enter en la compu = Registrar venta / Guardar. El Enter de la pistola no cuenta: llega pegado a los números del código
  // (y además app.js lo frena antes). Tampoco si hay otra ventana encima (ej. confirmar fiado).
  let ultTecla = 0;
  const onKey = (e) => {
    if (e.key.length === 1) { ultTecla = performance.now(); return; }
    if (e.key !== 'Enter' || e.repeat || e.defaultPrevented) return;
    if ([...document.querySelectorAll('.modal-bg')].pop() !== el.closest('.modal-bg') || document.querySelector('.scan-bg')) return;
    if (performance.now() - ultTecla < 250) return; // venía escribiendo/escaneando: no cerrar la venta
    const t = e.target;
    if (t?.tagName === 'BUTTON' || t?.tagName === 'SELECT' || t?.tagName === 'TEXTAREA' || t?.closest?.('.vr-manual')) return;
    e.preventDefault();
    if (t?.tagName === 'INPUT') t.blur(); // al salir del campo se toma el precio recién escrito (evento change)
    el.querySelector('#vr-cobrar')?.click();
  };
  document.addEventListener('keydown', onKey);
  // al cerrarse el modal (cobrar, cancelar o Escape) se libera
  new MutationObserver((_, obs) => { if (!el.isConnected) { vrAgregar = null; document.removeEventListener('keydown', onKey); obs.disconnect(); } }).observe(document.body, { childList: true });
  if (prod) add(prod);
  // el foco NO va al botón: así el Enter que manda la pistolita nunca registra la venta sin querer
  document.activeElement?.blur?.(); el.tabIndex = -1; setTimeout(() => el.focus(), 30);
  return prod ? `✓ ${prod.nombre}` : '';
}

// Al editar una venta fiada, lo que ya estaba anotado de esa venta no cuenta dos veces para el límite.
function puedeFiarCambio(cliente, tot, antes, editar) {
  const mismo = editar && clienteDeVenta(editar[0].id)?.id === cliente;
  return puedeFiar(cliente, Math.max(0, tot - (mismo ? antes : 0)));
}

// Escaneo universal: producto cargado → venta rápida; no cargado → ofrecer alta en stock.
export async function escaneoUniversal(code, ctx) {
  const p = await productoPorCodigoFresco(code);
  if (p) return abrirVentaRapida(p, ctx);
  // no está: elegir un producto cargado sin código (y vender) o cargarlo nuevo al stock
  nuevoDesdeCodigo(code, ctx, (prod, modo) => { if (prod && modo === 'asignado') abrirVentaRapida(prod, ctx); });
}
