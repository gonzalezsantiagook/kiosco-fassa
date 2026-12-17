import { all, store, byId, insert, update, remove, productosActivos, stockBajo, cantidadSugerida, provNombre, catNombre, catColor, categoriasOrden } from '../store.js';
import { esc, money, num, hoy, toNum, toast, busy, confirmar, modal, fmtDate, DIAS, round2 } from '../ui.js';
import { abrirIngreso } from './stock.js';

const ESTADOS = { borrador: 'Armado', enviado: 'Enviado', recibido: 'Recibido' };
const BORRADOR_KEY = 'kiosco_pedido_armando';
// cat: 'bajo' (stock bajo) | 'todas' | id de categoría
const st = { cat: 'bajo', q: '', ver: 'pendientes' };

// Pedido que se está armando (queda guardado en este dispositivo hasta que se guarde o se vacíe).
let arm = cargarBorrador();
function nuevoBorrador() { return { id: null, proveedor_id: null, llega: '', costo_total: '', notas: '', items: [] }; }
function cargarBorrador() { try { return { ...nuevoBorrador(), ...JSON.parse(localStorage.getItem(BORRADOR_KEY) || 'null') }; } catch { return nuevoBorrador(); } }
function guardarBorrador() { try { localStorage.setItem(BORRADOR_KEY, JSON.stringify(arm)); } catch { /* */ } }

const cantDe = (id) => arm.items.find((i) => i.producto_id === id)?.cantidad || 0;
function setCant(p, cant) {
  cant = Math.max(round2(cant) || 0, 0);
  const i = arm.items.findIndex((x) => x.producto_id === p.id);
  if (!cant) { if (i >= 0) arm.items.splice(i, 1); }
  else if (i >= 0) arm.items[i].cantidad = cant;
  else arm.items.push({ producto_id: p.id, nombre: p.nombre, cantidad: cant, costo: +p.costo || 0 });
  guardarBorrador();
}
const costoAprox = (items) => items.reduce((a, i) => a + (+i.cantidad || 0) * (+i.costo || 0), 0);

// "Llega hoy", "llega mañana", "llega el jueves 19/12", "atrasado 2 días"
function llegada(p) {
  if (p.estado === 'recibido') return { txt: p.recibido_fecha ? `Recibido ${fmtDate(p.recibido_fecha)}` : 'Recibido', cls: 'ok' };
  if (!p.llega) return { txt: 'Sin fecha de llegada', cls: '' };
  const dias = Math.round((new Date(p.llega + 'T12:00') - new Date(hoy() + 'T12:00')) / 864e5);
  const dia = `${DIAS[new Date(p.llega + 'T12:00').getDay()].toLowerCase()} ${p.llega.slice(8, 10)}/${p.llega.slice(5, 7)}`;
  if (dias < 0) return { txt: `Atrasado ${-dias} día${dias === -1 ? '' : 's'} (era el ${dia})`, cls: 'danger' };
  if (dias === 0) return { txt: 'Llega hoy', cls: 'warn' };
  if (dias === 1) return { txt: `Llega mañana (${dia})`, cls: 'info-b' };
  return { txt: `Llega el ${dia}`, cls: '' };
}

export function render(el, ctx) {
  const prods = productosActivos();
  const cats = categoriasOrden();
  const bajos = prods.filter(stockBajo);
  if (st.cat !== 'bajo' && st.cat !== 'todas' && !byId('categorias', st.cat)) st.cat = 'bajo';
  const enOtro = new Map();
  all('pedidos').filter((p) => p.estado !== 'recibido' && p.id !== arm.id).forEach((p) => (p.items || []).forEach((i) => enOtro.set(i.producto_id, p)));

  let pedidos = [...all('pedidos')].sort((a, b) => (a.estado === 'recibido') - (b.estado === 'recibido')
    || (a.llega || '9999').localeCompare(b.llega || '9999') || (b.fecha + b.created_at).localeCompare(a.fecha + a.created_at));
  pedidos = st.ver === 'pendientes' ? pedidos.filter((p) => p.estado !== 'recibido') : pedidos.filter((p) => p.estado === 'recibido').reverse().slice(0, 40);

  el.innerHTML = `
  <div class="ped-layout">
    <section class="card ped-armar">
      <div class="card-head"><h3>${arm.id ? 'Editando pedido' : 'Armar pedido'}</h3></div>
      <div class="ped-provs"><span class="muted">Proveedor:</span>
        ${[...all('proveedores')].sort((a, b) => a.nombre.localeCompare(b.nombre)).map((p) => `<button type="button" class="chip-btn ${p.id === arm.proveedor_id ? 'on' : ''}" data-prov="${p.id}">${esc(p.nombre)}</button>`).join('')}
        <button type="button" class="chip-btn" id="prov-mas">+ Nuevo proveedor</button>
        <span class="ped-prov-nuevo" hidden><input id="prov-nombre" placeholder="Ej: Cecilia cigarrillos" maxlength="60"><button type="button" class="btn small primary" id="prov-ok">Agregar</button></span>
      </div>
      <p class="muted small-text">1) Elegí una categoría · 2) Poné cuánto pedir de cada producto · 3) Abajo, guardalo con el día en que llega.</p>
      <div class="ped-cats">
        <button type="button" class="cat-btn ${st.cat === 'bajo' ? 'on' : ''}" data-pc="bajo" style="--c:var(--bad)">Stock bajo <small>(${bajos.length})</small></button>
        ${cats.map((c) => { const n = arm.items.filter((i) => byId('productos', i.producto_id)?.categoria_id === c.id).length;
          return `<button type="button" class="cat-btn ${st.cat === c.id ? 'on' : ''}" data-pc="${c.id}" style="--c:${esc(c.color)}">${esc(c.nombre)}${n ? ` <span class="badge info-b">${n}</span>` : ''}</button>`; }).join('')}
        <button type="button" class="cat-btn ${st.cat === 'todas' ? 'on' : ''}" data-pc="todas" style="--c:var(--ink2)">Todos</button>
      </div>
      <div class="ped-tools">
        <input type="search" id="pq" placeholder="Buscar en esta lista… (o escaneá el producto)" value="${esc(st.q)}">
        ${st.cat === 'bajo' ? '<button class="btn small" id="sugeridos">Sumar lo sugerido</button>' : ''}
      </div>
      <div class="ped-lista" id="lista"></div>
      <div class="ped-resumen" id="resumen"></div>
    </section>

    <section class="card ped-armados">
      <div class="card-head"><h3>Pedidos armados</h3>
        <div class="seg">${[['pendientes', 'Por llegar'], ['recibidos', 'Recibidos']].map(([k, t]) => `<button data-ver="${k}" class="${st.ver === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>
      ${pedidos.length ? pedidos.map((p) => {
        const ll = llegada(p); const aprox = costoAprox(p.items || []);
        return `<div class="ped-card ${ll.cls === 'danger' ? 'atrasado' : ''} ${p.id === arm.id ? 'editando' : ''}">
          <div class="ped-card-top"><b>${esc(p.proveedor_id ? provNombre(p.proveedor_id) : 'Sin proveedor')}</b><span class="badge ${p.estado === 'enviado' ? 'info-b' : p.estado === 'recibido' ? 'ok' : ''}">${ESTADOS[p.estado] || esc(p.estado)}</span></div>
          <div><span class="badge ${ll.cls}">${ll.txt}</span></div>
          <small class="muted">${(p.items || []).length} producto${(p.items || []).length === 1 ? '' : 's'} · ${+p.costo_total > 0 ? `costo ${money(p.costo_total)}` : `aprox. ${money(aprox)}`} · armado ${fmtDate(p.fecha)}</small>
          <div class="ped-card-acc">
            ${p.estado !== 'recibido' ? `<button class="btn small" data-ed="${p.id}"><i data-ic="edit"></i>Editar</button>
            <button class="btn small" data-wa="${p.id}"><i data-ic="send"></i>WhatsApp</button>
            <button class="btn small primary" data-rec="${p.id}"><i data-ic="inbox"></i>Llegó</button>` : `<button class="btn small" data-verp="${p.id}">Ver</button>`}
            <button class="icon-btn" data-del="${p.id}" title="Borrar"><i data-ic="trash"></i></button>
          </div></div>`;
      }).join('') : `<p class="muted">${st.ver === 'pendientes' ? 'No hay pedidos por llegar. Armá uno a la izquierda.' : 'Todavía no se recibió ningún pedido.'}</p>`}
    </section>
  </div>`;

  // ---- lista de productos de la categoría elegida ----
  const lista = el.querySelector('#lista');
  const dibujarLista = () => {
    const q = st.q.trim().toLowerCase();
    let ps = st.cat === 'bajo' ? bajos : st.cat === 'todas' ? prods : prods.filter((p) => p.categoria_id === st.cat);
    if (q) ps = ps.filter((p) => p.nombre.toLowerCase().includes(q) || String(p.codigo || '').includes(q));
    // primero lo que falta, después por nombre
    ps = [...ps].sort((a, b) => stockBajo(b) - stockBajo(a) || a.nombre.localeCompare(b.nombre));
    lista.innerHTML = ps.length ? ps.slice(0, 300).map((p) => {
      const c = cantDe(p.id); const bajo = stockBajo(p); const otro = enOtro.get(p.id);
      return `<div class="ped-row ${c ? 'on' : ''}" data-row="${p.id}">
        <div class="ped-nom"><b>${esc(p.nombre)}</b>
          <small class="muted">${st.cat === 'bajo' || st.cat === 'todas' ? `<i class="dot" style="background:${esc(catColor(p.categoria_id))}"></i>${esc(catNombre(p.categoria_id))} · ` : ''}stock <span class="badge ${+p.stock <= 0 ? 'danger' : bajo ? 'warn' : ''}">${num(p.stock)}</span> mín. ${num(p.stock_minimo)}${bajo ? ` · sugerido ${num(cantidadSugerida(p))}` : ''}${+p.costo ? ` · ${money(p.costo)} c/u` : ''}${otro ? ` · <span class="badge">ya en otro pedido</span>` : ''}</small></div>
        <div class="ped-qty"><button type="button" class="icon-btn" data-menos="${p.id}" aria-label="Menos">−</button>
          <input type="number" min="0" step="any" inputmode="decimal" data-q="${p.id}" value="${c || ''}" placeholder="0">
          <button type="button" class="icon-btn" data-mas="${p.id}" aria-label="Más">+</button></div>
      </div>`;
    }).join('') : `<p class="muted">${st.cat === 'bajo' ? 'No hay productos con stock bajo.' : 'No hay productos en esta lista.'}</p>`;
    lista.querySelectorAll('[data-q]').forEach((i) => (i.onchange = () => { setCant(byId('productos', i.dataset.q), toNum(i.value)); fila(i.dataset.q); dibujarResumen(); }));
    lista.querySelectorAll('[data-mas]').forEach((b) => (b.onclick = () => {
      const p = byId('productos', b.dataset.mas); const c = cantDe(p.id);
      setCant(p, c ? c + 1 : (stockBajo(p) ? cantidadSugerida(p) : 1)); fila(p.id); dibujarResumen();
    }));
    lista.querySelectorAll('[data-menos]').forEach((b) => (b.onclick = () => { const p = byId('productos', b.dataset.menos); setCant(p, cantDe(p.id) - 1); fila(p.id); dibujarResumen(); }));
  };
  const fila = (id) => { const r = lista.querySelector(`[data-row="${id}"]`); if (!r) return; const c = cantDe(id); r.classList.toggle('on', !!c); r.querySelector('[data-q]').value = c || ''; };

  // ---- resumen del pedido + guardar ----
  const resumen = el.querySelector('#resumen');
  const dibujarResumen = () => {
    const aprox = costoAprox(arm.items);
    resumen.innerHTML = `
      <div class="ped-res-head"><b>${arm.items.length ? `${arm.items.length} producto${arm.items.length === 1 ? '' : 's'} en el pedido` : 'El pedido está vacío'}</b>
        ${arm.items.length ? `<span class="muted">costo aprox. <b>${money(aprox)}</b></span>` : ''}</div>
      ${arm.items.length ? `<details class="ped-items"><summary class="muted">Ver lo que va en el pedido</summary>
        <ul>${arm.items.map((i) => `<li>${num(i.cantidad)} × ${esc(byId('productos', i.producto_id)?.nombre || i.nombre)} <button type="button" class="icon-btn" data-quitar="${i.producto_id}" title="Quitar"><i data-ic="close"></i></button></li>`).join('')}</ul></details>` : ''}
      <div class="ped-res-campos">
        <label>¿Qué día llega?<input type="date" id="llega" value="${esc(arm.llega || '')}" min="${hoy()}"></label>
        <label>Costo total del pedido <small class="muted">(opcional)</small><input type="number" id="costo-total" min="0" step="any" inputmode="decimal" value="${esc(arm.costo_total ?? '')}" placeholder="${aprox ? Math.round(aprox) : ''}"></label>
        <label class="span2">Notas para el proveedor <small class="muted">(opcional)</small><input id="notas" value="${esc(arm.notas || '')}"></label>
      </div>
      <div class="ped-res-acc">
        <button class="btn ghost" id="vaciar" ${arm.items.length || arm.id ? '' : 'disabled'}>${arm.id ? 'Cancelar edición' : 'Vaciar'}</button>
        <button class="btn primary" id="guardar" ${arm.items.length ? '' : 'disabled'}><i data-ic="check"></i>${arm.id ? 'Guardar cambios' : 'Guardar pedido'}</button>
      </div>`;
    resumen.querySelector('#llega').onchange = (e) => { arm.llega = e.target.value; guardarBorrador(); };
    resumen.querySelector('#costo-total').onchange = (e) => { arm.costo_total = e.target.value === '' ? '' : toNum(e.target.value); guardarBorrador(); };
    resumen.querySelector('#notas').onchange = (e) => { arm.notas = e.target.value; guardarBorrador(); };
    resumen.querySelectorAll('[data-quitar]').forEach((b) => (b.onclick = () => { setCant(byId('productos', b.dataset.quitar) || { id: b.dataset.quitar }, 0); fila(b.dataset.quitar); dibujarResumen(); }));
    resumen.querySelector('#vaciar').onclick = async () => {
      if (arm.items.length && !await confirmar(arm.id ? '¿Salir sin guardar los cambios del pedido?' : '¿Vaciar el pedido que estás armando?', { ok: arm.id ? 'Salir' : 'Vaciar', danger: !arm.id })) return;
      arm = nuevoBorrador(); guardarBorrador(); ctx.refresh();
    };
    resumen.querySelector('#guardar').onclick = (e) => busy(e.currentTarget, () => guardarPedido(ctx));
  };

  dibujarLista(); dibujarResumen();

  // proveedor: un toque lo elige, otro toque lo saca
  el.querySelectorAll('[data-prov]').forEach((b) => (b.onclick = () => {
    arm.proveedor_id = arm.proveedor_id === b.dataset.prov ? null : b.dataset.prov; guardarBorrador();
    el.querySelectorAll('[data-prov]').forEach((x) => x.classList.toggle('on', x.dataset.prov === arm.proveedor_id));
  }));
  const caja = el.querySelector('.ped-prov-nuevo');
  el.querySelector('#prov-mas').onclick = () => { caja.hidden = !caja.hidden; };
  const crearProv = (b) => busy(b, async () => {
    const nombre = el.querySelector('#prov-nombre').value.trim().replace(/\s+/g, ' ');
    if (!nombre) return toast('Escribí el nombre del proveedor', 'err');
    const existe = all('proveedores').find((p) => p.nombre.trim().toLowerCase() === nombre.toLowerCase());
    const prov = existe || (await insert('proveedores', { nombre }))[0];
    arm.proveedor_id = prov.id; guardarBorrador();
    toast(existe ? `${prov.nombre} ya estaba: quedó elegido` : `Proveedor ${prov.nombre} agregado ✓`); ctx.refresh();
  });
  el.querySelector('#prov-ok').onclick = (e) => crearProv(e.currentTarget);
  el.querySelector('#prov-nombre').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); crearProv(el.querySelector('#prov-ok')); } };
  el.querySelectorAll('[data-pc]').forEach((b) => (b.onclick = () => { st.cat = b.dataset.pc; st.q = ''; ctx.refresh(); }));
  el.querySelector('#pq').oninput = (e) => { st.q = e.target.value; dibujarLista(); };
  el.querySelector('#sugeridos')?.addEventListener('click', () => {
    let n = 0;
    bajos.forEach((p) => { if (!cantDe(p.id) && !enOtro.has(p.id)) { setCant(p, cantidadSugerida(p)); n++; } });
    toast(n ? `${n} productos sumados con la cantidad sugerida` : 'Ya estaban todos (o están en otro pedido)'); dibujarLista(); dibujarResumen();
  });
  el.querySelectorAll('[data-ver]').forEach((b) => (b.onclick = () => { st.ver = b.dataset.ver; ctx.refresh(); }));
  el.querySelectorAll('[data-ed]').forEach((b) => (b.onclick = async () => {
    const p = byId('pedidos', b.dataset.ed);
    if (arm.items.length && arm.id !== p.id && !await confirmar('Tenés otro pedido a medio armar. ¿Dejarlo de lado y editar este?', { ok: 'Editar este' })) return;
    arm = { id: p.id, proveedor_id: p.proveedor_id, llega: p.llega || '', costo_total: p.costo_total ?? '', notas: p.notas || '', items: (p.items || []).map((i) => ({ ...i })) };
    guardarBorrador(); st.cat = 'todas'; st.q = ''; ctx.refresh();
    el.querySelector('.ped-armar')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast('Pedido cargado a la izquierda para editarlo');
  }));
  el.querySelectorAll('[data-wa]').forEach((b) => (b.onclick = () => enviarWhatsApp(byId('pedidos', b.dataset.wa), ctx)));
  el.querySelectorAll('[data-rec]').forEach((b) => (b.onclick = () => {
    const p = byId('pedidos', b.dataset.rec);
    abrirIngreso({ proveedor_id: p.proveedor_id, items: p.items, pedido_id: p.id }, ctx);
  }));
  el.querySelectorAll('[data-verp]').forEach((b) => (b.onclick = () => verPedido(byId('pedidos', b.dataset.verp))));
  el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    if (!await confirmar('¿Borrar este pedido?', { danger: true, ok: 'Borrar' })) return;
    await busy(null, () => remove('pedidos', b.dataset.del));
    if (arm.id === b.dataset.del) { arm = nuevoBorrador(); guardarBorrador(); }
    ctx.refresh();
  }));
}

async function guardarPedido(ctx) {
  const items = arm.items.filter((i) => i.cantidad > 0).map((i) => ({ ...i, costo: +byId('productos', i.producto_id)?.costo || +i.costo || 0 }));
  if (!items.length) return toast('El pedido está vacío', 'err');
  if (!arm.llega && !await confirmar('No pusiste qué día llega. ¿Guardarlo igual?', { ok: 'Guardar sin fecha' })) return;
  const row = { proveedor_id: arm.proveedor_id || null, items, notas: arm.notas || '', llega: arm.llega || null, costo_total: arm.costo_total === '' || arm.costo_total == null ? null : +arm.costo_total };
  try {
    if (arm.id) await update('pedidos', arm.id, row);
    else await insert('pedidos', { ...row, fecha: hoy(), estado: 'borrador' });
  } catch (e) {
    // la base todavía no tiene las columnas nuevas: se guarda igual, sin fecha ni costo
    if (!/llega|costo_total|column|schema cache/i.test(e.message || '')) throw e;
    const { llega, costo_total, ...sin } = row;
    if (arm.id) await update('pedidos', arm.id, sin); else await insert('pedidos', { ...sin, fecha: hoy(), estado: 'borrador' });
    toast('Pedido guardado, pero sin fecha ni costo: falta correr la migración 5 en Supabase', 'err');
    arm = nuevoBorrador(); guardarBorrador(); ctx.refresh(); return;
  }
  toast(arm.id ? 'Pedido actualizado ✓' : 'Pedido guardado ✓');
  arm = nuevoBorrador(); guardarBorrador(); st.ver = 'pendientes'; ctx.refresh();
}

// Escaneo con la pistola o la cámara estando en Pedidos: suma ese producto al pedido que se arma.
export function escaneado(p, ctx) {
  setCant(p, cantDe(p.id) ? cantDe(p.id) + 1 : (stockBajo(p) ? cantidadSugerida(p) : 1));
  if (p.categoria_id && st.cat !== 'bajo' && st.cat !== 'todas') st.cat = p.categoria_id;
  toast(`${p.nombre}: ${num(cantDe(p.id))} en el pedido`);
  ctx.refresh();
}

function textoPedido(p) {
  const lineas = (p.items || []).map((i) => `• ${num(i.cantidad)} × ${byId('productos', i.producto_id)?.nombre || i.nombre}`).join('\n');
  const prov = byId('proveedores', p.proveedor_id);
  return `Hola${prov ? ' ' + prov.nombre : ''}! Te paso el pedido de ${store.ajustes.negocio}:\n\n${lineas}${p.notas ? `\n\n${p.notas}` : ''}\n\n¡Gracias!`;
}

function telefonoWA(tel) {
  let d = String(tel || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = '549' + d;          // código de área + número (ej: 2291 400000)
  else if (d.startsWith('54') && d[2] !== '9') d = '549' + d.slice(2);
  return d;
}

async function enviarWhatsApp(p, ctx) {
  const tel = telefonoWA(byId('proveedores', p.proveedor_id)?.telefono);
  window.open(`https://wa.me/${tel}?text=${encodeURIComponent(textoPedido(p))}`, '_blank');
  if (p.estado === 'borrador' && await confirmar('¿Marcar el pedido como enviado?', { ok: 'Sí, enviado' })) {
    await busy(null, () => update('pedidos', p.id, { estado: 'enviado' })); ctx.refresh();
  }
}

function verPedido(ped) {
  const items = ped.items || [];
  modal({
    title: `Pedido ${ped.proveedor_id ? 'de ' + provNombre(ped.proveedor_id) : 'recibido'}`, wide: true,
    body: `<p class="muted">Armado ${fmtDate(ped.fecha)}${ped.llega ? ` · tenía que llegar ${fmtDate(ped.llega)}` : ''}${ped.recibido_fecha ? ` · recibido ${fmtDate(ped.recibido_fecha)}` : ''}${+ped.costo_total > 0 ? ` · costo ${money(ped.costo_total)}` : ''}</p>
      <table class="table compact"><thead><tr><th>Producto</th><th class="r">Cantidad</th><th class="r">Costo aprox.</th></tr></thead><tbody>
      ${items.map((i) => `<tr><td>${esc(byId('productos', i.producto_id)?.nombre || i.nombre)}</td><td class="r">${num(i.cantidad)}</td><td class="r">${money(i.cantidad * (i.costo || 0))}</td></tr>`).join('')}
      </tbody><tfoot><tr><th colspan="2">Total aproximado</th><th class="r">${money(costoAprox(items))}</th></tr></tfoot></table>
      ${ped.notas ? `<p class="small-text">Notas: ${esc(ped.notas)}</p>` : ''}`,
    footer: '<button class="btn" data-close>Cerrar</button>',
  });
}
