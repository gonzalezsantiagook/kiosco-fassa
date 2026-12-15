import { all, store, byId, insert, remove, moverStock, anularMovimientos, categoriasOrden, catNombre, catColor, vendedorActual, setVendedor } from '../store.js';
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
  if (!cats.find((c) => c.id === st.cat)) st.cat = cats[0]?.id;

  const ventas = all('ventas').filter((v) => v.fecha === st.fecha).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const total = ventas.reduce((a, v) => a + +v.monto, 0);
  const grupos = agruparCarritos(ventas);
  const porCat = cats.map((c) => ({ c, v: ventas.filter((v) => v.categoria_id === c.id).reduce((a, v) => a + +v.monto, 0) }));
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
      <div class="card-head"><h3>Total del día</h3><b class="big-num">${money(total)}</b></div>
      <div class="mini-grid">
        ${porCat.map(({ c, v }) => `<div><i class="dot" style="background:${esc(c.color)}"></i>${esc(c.nombre)}<b>${money(v)}</b></div>`).join('')}
      </div>
      <hr>
      <div class="mini-grid">${porMedio.map(({ m, v }) => `<div>${esc(m)}<b>${money(v)}</b></div>`).join('')}</div>
      ${porVend.length > 1 || (porVend[0] && porVend[0].n) ? `<hr><div class="mini-grid">${porVend.map(({ n, v }) => `<div><i data-ic="user"></i>${esc(n || 'Sin asignar')}<b>${money(v)}</b></div>`).join('')}</div>` : ''}
      <h4>Registros (${grupos.length} venta${grupos.length === 1 ? '' : 's'})</h4>
      <div class="list-scroll">${grupos.length ? `<table class="table compact"><tbody>${grupos.map((g) => { const v = g[0]; const tot = g.reduce((a, x) => a + +x.monto, 0); const cli = esFiado(v.medio_pago) && clienteDeVenta(v.id); return `
        <tr><td class="muted">${hora(v.created_at)}</td>
          <td>${v.producto_id ? `<div class="ticket">${g.map((x) => `<span><i class="dot" style="background:${esc(catColor(x.categoria_id))}"></i>${num(x.cantidad)} × ${esc(byId('productos', x.producto_id)?.nombre || x.nota)}</span>`).join('')}</div>`
            : `<i class="dot" style="background:${esc(catColor(v.categoria_id))}"></i>${esc(catNombre(v.categoria_id))}${v.nota ? `<br><small class="muted">${esc(v.nota)}</small>` : ''}`}</td>
          <td><small>${esc(v.medio_pago)}${cli ? `: <b>${esc(cli.nombre)}</b>` : ''}${v.vendedor ? `<br><span class="muted">${esc(v.vendedor)}</span>` : ''}</small></td><td class="r"><b>${money(tot)}</b></td>
          <td><button class="icon-btn" data-del="${g.map((x) => x.id).join(',')}" title="Borrar"><i data-ic="trash"></i></button></td></tr>`; }).join('')}</tbody></table>`
        : '<p class="muted">Todavía no hay ventas registradas este día.</p>'}</div>
    </section>
  </div>`;

  el.querySelectorAll('input[name=vend]').forEach((r) => (r.onchange = () => { st.vend = r.value; }));
  el.querySelector('#fecha').onchange = (e) => { st.fecha = e.target.value || hoy(); st.vend = null; ctx.refresh(); };
  el.querySelectorAll('[data-modo]').forEach((b) => (b.onclick = () => { st.modo = b.dataset.modo; ctx.refresh(); }));
  el.querySelectorAll('input[name=medio]').forEach((r) => (r.onchange = () => { st.medio = r.value; }));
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

// Junta las líneas de un mismo carrito (se guardan juntas: misma hora, forma de pago y vendedor).
// Las ventas por categoría (sin producto) van cada una sola. ventas viene ordenado de más nuevo a más viejo.
function agruparCarritos(ventas) {
  const grupos = []; const idx = new Map();
  for (const v of ventas) {
    if (!v.producto_id) { grupos.push([v]); continue; }
    const k = `${String(v.created_at).slice(0, 19)}|${v.medio_pago}|${v.vendedor || ''}`;
    if (idx.has(k)) idx.get(k).push(v); else { const g = [v]; idx.set(k, g); grupos.push(g); }
  }
  for (const g of grupos) g.sort((a, b) => String(a.nota || '').localeCompare(String(b.nota || '')));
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
    return `<span class="small-text"><i class="dot" style="background:${esc(catColor(x.categoria_id))}"></i>${num(x.cantidad)} × <b>${esc(p?.nombre || x.nota)}</b> <span class="${bajo ? 'error' : 'muted'}">· quedan ${num(p?.stock)}</span></span>`; };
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
    <label>Importe<input id="monto" type="number" inputmode="decimal" step="any" min="0" class="input-big" placeholder="$ 0" required autofocus></label>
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
    el.querySelector('#monto').focus();
  }));
  const monto = el.querySelector('#monto');
  el.querySelector('#deshacer-ult')?.addEventListener('click', async () => {
    const vs = [].concat(st.ultimo || []).map((id) => byId('ventas', id)).filter(Boolean); if (!vs.length) return;
    if (vs.length > 1 && !await confirmar(`¿Deshacer la venta de ${money(vs.reduce((a, x) => a + +x.monto, 0))} (${vs.length} productos)?`, { ok: 'Deshacer', danger: true })) return;
    await busy(null, async () => { const f = vs.filter((x) => esFiado(x.medio_pago)); if (f.length) await quitarVentasDeFiado(f); for (const x of vs) await anularMovimientos(x.id); await remove('ventas', vs.map((x) => x.id)); });
    st.ultimo = null; toast('Venta deshecha, el stock volvió'); ctx.refresh();
  });
  productPicker(el.querySelector('#scanq'), (p) => { el.querySelector('#scanq').value = ''; abrirVentaRapida(p, ctx); }, (codigo) => codigoDesconocido(codigo, ctx));
  setTimeout(() => { if (!document.querySelector('.scan-bg')) monto.focus(); }, 0);
  el.querySelector('#f-cat').onsubmit = async (e) => {
    e.preventDefault();
    const m = toNum(monto.value);
    if (m <= 0) return toast('Ingresá un importe', 'err');
    if (!vendOk() || !await fiadoOk(m)) return;
    await busy(e.target.querySelector('button[type=submit]'), async () => {
      const rows = await insert('ventas', { fecha: st.fecha, categoria_id: st.cat, medio_pago: st.medio, monto: m, nota: el.querySelector('#nota').value.trim(), vendedor: st.vend || null });
      const fq = await anotarSiFiado(rows, st.vend);
      toast(`${money(m)} en ${catNombre(st.cat)}${fq} ✓`);
      ctx.refresh();
    });
  };
}

function formProducto(medios) {
  const total = st.cart.reduce((a, l) => a + l.cant * l.precio, 0);
  return `<h3>Venta por producto</h3>
  <p class="muted small-text">Buscá por nombre o escaneá el código de barras. Se descuenta del stock automáticamente.</p>
  <div><input id="buscar" placeholder="Buscar o escanear…" class="input-big" autofocus></div>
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
  setTimeout(() => { if (!document.querySelector('.scan-bg')) input.focus(); }, 0);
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

// ---------------- Venta rápida desde el escáner ----------------
// Se abre al escanear (pistolita o botón Escanear) un producto cargado, desde cualquier pantalla.
let vrAgregar = null;
export const ventaRapidaAbierta = () => vrAgregar;

export function abrirVentaRapida(prod, ctx) {
  if (vrAgregar) return vrAgregar(prod);
  const medios = mediosVenta();
  if (!medios.includes(st.medio)) st.medio = medios[0];
  const hoyStr = hoy();
  let vend = (st.fecha === hoyStr && st.vend) || vendedorActual(hoyStr) || null;
  const lines = [];
  const vs = store.ajustes.vendedores || [];
  const add = (p) => {
    const l = lines.find((x) => x.id === p.id);
    if (l) l.cant++; else lines.push({ id: p.id, cant: 1, precio: +p.precio || 0 });
    draw?.();
    const n = lines.reduce((a, x) => a + x.cant, 0);
    if (draw) toast(`+1 ${p.nombre} · ${n} en el carrito`);
    return `✓ ${p.nombre}`;
  };
  let draw = null;
  const { el, close } = modal({
    title: 'Venta rápida',
    body: `<div class="vr"><div class="vr-lines"></div><div class="vr-total"></div>
      <button type="button" class="btn ghost vr-mas"><i data-ic="scan"></i>Escanear otro producto</button>
      ${vs.length ? `<div class="vend-field"><label>Vendió</label><div class="chips">${vs.map((v) => `<label class="chip vend"><input type="radio" name="vr-vend" value="${esc(v)}" ${v === vend ? 'checked' : ''}><span><i data-ic="user"></i>${esc(v)}</span></label>`).join('')}</div></div>` : ''}
      <label>Forma de pago</label>${medioChips(medios, st.medio, 'vr-medio')}
      ${campoCliente(st.cliente, esFiado(st.medio))}</div>`,
    footer: '<button class="btn ghost" id="vr-cancelar">Cancelar</button><button class="btn primary big" id="vr-cobrar">Registrar venta</button>',
    onMount(m, cerrar) {
      draw = () => {
        const tot = lines.reduce((a, l) => a + l.cant * l.precio, 0);
        m.querySelector('.vr-lines').innerHTML = lines.map((l, i) => {
          const p = byId('productos', l.id);
          const queda = +p.stock - l.cant;
          return `<div class="vr-line">
            <div class="vr-info"><b>${esc(p.nombre)}</b>
              <small class="muted"><i class="dot" style="background:${esc(catColor(p.categoria_id))}"></i>${esc(catNombre(p.categoria_id))} · <span class="${queda < 0 ? 'error' : ''}">stock ${num(p.stock)}</span></small></div>
            <div class="vr-qty"><button type="button" class="icon-btn" data-menos="${i}">${'−'}</button><b>${num(l.cant)}</b><button type="button" class="icon-btn" data-mas="${i}">+</button></div>
            <div class="vr-precio"><label>$ c/u<input type="number" inputmode="decimal" step="any" min="0" data-precio="${i}" value="${l.precio}" aria-label="Precio unitario"></label><b>${money(l.cant * l.precio)}</b></div>
          </div>`;
        }).join('');
        const nu = lines.reduce((a, l) => a + l.cant, 0);
        m.querySelector('#vr-cobrar').textContent = `Registrar venta · ${money(tot)}`;
        m.querySelector('.vr-total').innerHTML = `<span>${num(nu)} producto${nu === 1 ? '' : 's'} · seguí escaneando para sumar más${matchMedia('(pointer: fine)').matches ? ' · <b>Enter</b> registra la venta' : ''}</span><b>${money(tot)}</b>`;
        m.querySelectorAll('[data-mas]').forEach((b) => (b.onclick = () => { lines[+b.dataset.mas].cant++; draw(); }));
        m.querySelectorAll('[data-menos]').forEach((b) => (b.onclick = () => { const i = +b.dataset.menos; if (--lines[i].cant <= 0) lines.splice(i, 1); if (!lines.length) cerrar(); else draw(); }));
        m.querySelectorAll('[data-precio]').forEach((inp) => (inp.onchange = () => { lines[+inp.dataset.precio].precio = toNum(inp.value); draw(); }));
      };
      m.querySelectorAll('input[name=vr-vend]').forEach((r) => (r.onchange = () => { vend = r.value; }));
      m.querySelectorAll('input[name=vr-medio]').forEach((r) => (r.onchange = () => { st.medio = r.value; }));
      bindCampoCliente(m, { get: () => st.cliente, set: (c) => { st.cliente = c; }, medioName: 'vr-medio' });
      // cancelar con productos en el carrito pide confirmación (no se pierde la venta por un toque)
      const cancelar = async () => {
        if (lines.length > 1 || lines[0]?.cant > 1) { if (!await confirmar('¿Descartar el carrito? No se registra la venta.', { ok: 'Descartar', danger: true })) return; }
        cerrar();
      };
      m.querySelector('#vr-cancelar').onclick = cancelar;
      const x = m.querySelector('header [data-close]'); x.removeAttribute('data-close'); x.id = 'vr-x'; x.onclick = cancelar;
      m.querySelector('.vr-mas').onclick = () => escanear({ titulo: 'Escanear productos', continuo: true, onCode: (code) => {
        return productoPorCodigoFresco(code).then((p) => (p ? add(p) : `El código ${code} no está cargado`));
      } });
      m.querySelector('#vr-cobrar').onclick = (e) => busy(e.currentTarget, async () => {
        const ok = lines.filter((l) => l.cant > 0 && byId('productos', l.id));
        if (!ok.length) return;
        if (vs.length && !vend) return toast('Elegí quién vendió', 'err');
        if (!await fiadoOk(ok.reduce((a, l) => a + l.cant * l.precio, 0))) return;
        if (vend) { setVendedor(vend); st.vend = vend; }
        const cuando = new Date().toISOString(); // todo el carrito con la misma hora: así se ve como una sola venta
        const rows = await insert('ventas', ok.map((l) => {
          const p = byId('productos', l.id);
          return { created_at: cuando, fecha: hoyStr, categoria_id: p.categoria_id, medio_pago: st.medio, monto: round2(l.cant * l.precio), producto_id: p.id, cantidad: l.cant, nota: p.nombre, vendedor: vend || null };
        }));
        await moverStock(ok.map((l, i) => ({ producto_id: l.id, cantidad: -l.cant, precio_unit: l.precio, ref: rows[i].id })),
          { tipo: 'venta', fecha: hoyStr, nota: 'Venta rápida (escáner)' });
        const fq = await anotarSiFiado(rows, vend);
        st.ultimo = rows.map((r) => r.id);
        toast(`Venta de ${money(rows.reduce((a, r) => a + r.monto, 0))} registrada${fq} ✓`);
        cerrar(); ctx.refresh();
      });
    },
  });
  vrAgregar = add;
  // Enter en la compu = Registrar venta. El Enter de la pistola no cuenta: llega pegado a los números del código
  // (y además app.js lo frena antes). Tampoco si hay otra ventana encima (ej. confirmar fiado).
  let ultTecla = 0;
  const onKey = (e) => {
    if (e.key.length === 1) { ultTecla = performance.now(); return; }
    if (e.key !== 'Enter' || e.repeat || e.defaultPrevented) return;
    if ([...document.querySelectorAll('.modal-bg')].pop() !== el.closest('.modal-bg') || document.querySelector('.scan-bg')) return;
    if (performance.now() - ultTecla < 250) return; // venía escribiendo/escaneando: no cerrar la venta
    const t = e.target;
    if (t?.tagName === 'BUTTON' || t?.tagName === 'SELECT' || t?.tagName === 'TEXTAREA') return; // Enter sobre un botón hace lo suyo
    e.preventDefault();
    if (t?.tagName === 'INPUT') t.blur(); // al salir del campo se toma el precio recién escrito (evento change)
    el.querySelector('#vr-cobrar')?.click();
  };
  document.addEventListener('keydown', onKey);
  // al cerrarse el modal (cobrar, cancelar o Escape) se libera
  new MutationObserver((_, obs) => { if (!el.isConnected) { vrAgregar = null; document.removeEventListener('keydown', onKey); obs.disconnect(); } }).observe(document.body, { childList: true });
  add(prod);
  // el foco NO va al botón: así el Enter que manda la pistolita nunca registra la venta sin querer
  document.activeElement?.blur?.(); el.tabIndex = -1; setTimeout(() => el.focus(), 30);
  return `✓ ${prod.nombre}`;
}

// Escaneo universal: producto cargado → venta rápida; no cargado → ofrecer alta en stock.
export async function escaneoUniversal(code, ctx) {
  const p = await productoPorCodigoFresco(code);
  if (p) return abrirVentaRapida(p, ctx);
  // no está: elegir un producto cargado sin código (y vender) o cargarlo nuevo al stock
  nuevoDesdeCodigo(code, ctx, (prod, modo) => { if (prod && modo === 'asignado') abrirVentaRapida(prod, ctx); });
}
