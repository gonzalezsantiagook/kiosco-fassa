import { all, store, byId, insert, update, remove, productosActivos, stockBajo, cantidadSugerida, provNombre, catNombre } from '../store.js';
import { esc, money, num, hoy, toNum, toast, busy, confirmar, modal, fmtDate } from '../ui.js';
import { productPicker } from '../components.js';
import { abrirIngreso } from './stock.js';

const ESTADOS = { borrador: 'Armando', enviado: 'Enviado', recibido: 'Recibido' };
const st = { estado: 'activos' };

export function render(el, ctx) {
  const bajos = productosActivos().filter(stockBajo);
  const grupos = new Map();
  bajos.forEach((p) => { const k = p.proveedor_id || ''; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(p); });
  const enPedido = new Set(all('pedidos').filter((p) => p.estado !== 'recibido').flatMap((p) => (p.items || []).map((i) => i.producto_id)));

  let pedidos = [...all('pedidos')].sort((a, b) => (b.fecha + b.created_at).localeCompare(a.fecha + a.created_at));
  if (st.estado === 'activos') pedidos = pedidos.filter((p) => p.estado !== 'recibido');
  if (st.estado === 'recibido') pedidos = pedidos.filter((p) => p.estado === 'recibido').slice(0, 50);

  el.innerHTML = `
  <section class="card">
    <div class="card-head"><h3>Sugerencia de pedido <span class="badge warn">${bajos.length} productos con stock bajo</span></h3>
      <button class="btn" id="nuevo"><i data-ic="plus"></i>Pedido vacío</button></div>
    <p class="muted small-text">Productos que están en su stock mínimo o por debajo, agrupados por proveedor. La cantidad sugerida completa hasta el "stock ideal" (o el doble del mínimo).</p>
    ${bajos.length ? [...grupos.entries()].map(([prov, ps]) => `
      <div class="sug-group">
        <div class="card-head"><h4>${esc(prov ? provNombre(prov) : 'Sin proveedor asignado')} <small class="muted">${byId('proveedores', prov)?.dias_visita ? '· visita ' + esc(byId('proveedores', prov).dias_visita) : ''}</small></h4>
          <button class="btn small primary" data-crear="${prov}">Crear pedido con estos</button></div>
        <div class="table-wrap"><table class="table compact"><thead><tr><th></th><th>Producto</th><th class="r">Stock</th><th class="r">Mín.</th><th class="r">Pedir</th></tr></thead><tbody>
        ${ps.map((p) => `<tr><td><input type="checkbox" data-sel="${prov}" value="${p.id}" ${enPedido.has(p.id) ? '' : 'checked'}></td>
          <td>${esc(p.nombre)} ${enPedido.has(p.id) ? '<small class="badge">ya en un pedido</small>' : ''}<br><small class="muted">${esc(catNombre(p.categoria_id))}</small></td>
          <td class="r"><span class="badge ${+p.stock <= 0 ? 'danger' : 'warn'}">${num(p.stock)}</span></td><td class="r">${num(p.stock_minimo)}</td>
          <td class="r"><input type="number" class="qty" min="0" step="any" data-q="${p.id}" value="${cantidadSugerida(p)}"></td></tr>`).join('')}
        </tbody></table></div>
      </div>`).join('') : '<p class="muted">No hay productos con stock bajo </p>'}
  </section>

  <section class="card">
    <div class="card-head"><h3>Pedidos</h3>
      <div class="seg">${[['activos', 'Pendientes'], ['recibido', 'Recibidos'], ['todos', 'Todos']].map(([k, t]) => `<button data-est="${k}" class="${st.estado === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>
    ${pedidos.length ? `<div class="pedidos">${pedidos.map((p) => {
      const total = (p.items || []).reduce((a, i) => a + i.cantidad * (i.costo || 0), 0);
      return `<div class="pedido">
        <div><b>${esc(provNombre(p.proveedor_id))}</b> <span class="badge ${p.estado === 'recibido' ? 'ok' : p.estado === 'enviado' ? 'info-b' : ''}">${ESTADOS[p.estado] || p.estado}</span><br>
        <small class="muted">${fmtDate(p.fecha)} · ${(p.items || []).length} productos · aprox. ${money(total)}${p.recibido_fecha ? ' · recibido ' + fmtDate(p.recibido_fecha) : ''}</small></div>
        <div class="nowrap">
          ${p.estado !== 'recibido' ? `<button class="btn small" data-wa="${p.id}"><i data-ic="send"></i>WhatsApp</button>
          <button class="btn small" data-ed="${p.id}"><i data-ic="edit"></i> Editar</button>
          <button class="btn small primary" data-rec="${p.id}"><i data-ic="inbox"></i>Recibir</button>` : `<button class="btn small" data-ed="${p.id}">Ver</button>`}
          <button class="icon-btn" data-del="${p.id}" title="Borrar"><i data-ic="trash"></i></button>
        </div></div>`;
    }).join('')}</div>` : '<p class="muted">No hay pedidos.</p>'}
  </section>`;

  el.querySelector('#nuevo').onclick = () => editarPedido({ fecha: hoy(), proveedor_id: null, estado: 'borrador', items: [], notas: '' }, ctx);
  el.querySelectorAll('[data-est]').forEach((b) => (b.onclick = () => { st.estado = b.dataset.est; ctx.refresh(); }));
  el.querySelectorAll('[data-crear]').forEach((b) => (b.onclick = () => busy(b, async () => {
    const prov = b.dataset.crear;
    const items = [...el.querySelectorAll(`[data-sel="${prov}"]:checked`)].map((c) => {
      const p = byId('productos', c.value);
      return { producto_id: p.id, nombre: p.nombre, cantidad: toNum(el.querySelector(`[data-q="${p.id}"]`).value), costo: +p.costo };
    }).filter((i) => i.cantidad > 0);
    if (!items.length) return toast('Seleccioná al menos un producto', 'err');
    const [ped] = await insert('pedidos', { fecha: hoy(), proveedor_id: prov || null, estado: 'borrador', items, notas: '' });
    toast('Pedido creado ✓'); ctx.refresh(); editarPedido(ped, ctx);
  })));
  el.querySelectorAll('[data-ed]').forEach((b) => (b.onclick = () => editarPedido(byId('pedidos', b.dataset.ed), ctx)));
  el.querySelectorAll('[data-wa]').forEach((b) => (b.onclick = () => enviarWhatsApp(byId('pedidos', b.dataset.wa), ctx)));
  el.querySelectorAll('[data-rec]').forEach((b) => (b.onclick = () => {
    const p = byId('pedidos', b.dataset.rec);
    abrirIngreso({ proveedor_id: p.proveedor_id, items: p.items, pedido_id: p.id }, ctx);
  }));
  el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    if (!await confirmar('¿Borrar este pedido?', { danger: true, ok: 'Borrar' })) return;
    await busy(null, () => remove('pedidos', b.dataset.del)); ctx.refresh();
  }));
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

function editarPedido(ped, ctx) {
  const items = (ped.items || []).map((i) => ({ ...i }));
  const soloVer = ped.estado === 'recibido';
  modal({
    title: soloVer ? 'Pedido recibido' : (ped.id ? 'Editar pedido' : 'Nuevo pedido'), wide: true,
    body: `<div class="form-grid">
      <label>Proveedor<select id="prov" ${soloVer ? 'disabled' : ''}><option value="">— Sin proveedor —</option>${all('proveedores').map((p) => `<option value="${p.id}" ${p.id === ped.proveedor_id ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('')}</select></label>
      <label>Estado<select id="estado" ${soloVer ? 'disabled' : ''}>${Object.entries(ESTADOS).filter(([k]) => soloVer || k !== 'recibido').map(([k, t]) => `<option value="${k}" ${k === ped.estado ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      ${soloVer ? '' : '<div class="span2"><input id="buscar" placeholder="Agregar producto…"></div>'}
    </div>
    <div id="items"></div>
    <label>Notas para el proveedor<textarea id="notas" rows="2" ${soloVer ? 'disabled' : ''}>${esc(ped.notas || '')}</textarea></label>
    <details><summary class="muted">Vista previa del mensaje</summary><pre id="preview" class="preview"></pre></details>`,
    footer: soloVer ? '<button class="btn" data-close>Cerrar</button>'
      : '<button class="btn ghost" id="copiar"><i data-ic="copy"></i>Copiar texto</button><button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>Guardar</button>',
    onMount(el, close) {
      const current = () => ({ ...ped, proveedor_id: el.querySelector('#prov').value || null, estado: el.querySelector('#estado').value, notas: el.querySelector('#notas').value, items });
      const draw = () => {
        const total = items.reduce((a, i) => a + i.cantidad * (i.costo || 0), 0);
        el.querySelector('#items').innerHTML = items.length ? `<table class="table compact"><thead><tr><th>Producto</th><th class="r">Stock</th><th>Cantidad</th><th class="r">Costo aprox.</th><th></th></tr></thead><tbody>
          ${items.map((i, n) => `<tr><td>${esc(byId('productos', i.producto_id)?.nombre || i.nombre)}</td><td class="r">${num(byId('productos', i.producto_id)?.stock)}</td>
          <td><input type="number" class="qty" min="0" step="any" data-n="${n}" value="${i.cantidad}" ${soloVer ? 'disabled' : ''}></td>
          <td class="r">${money(i.cantidad * (i.costo || 0))}</td><td>${soloVer ? '' : `<button class="icon-btn" data-rm="${n}"><i data-ic="close"></i></button>`}</td></tr>`).join('')}
          </tbody><tfoot><tr><th colspan="3">Total aproximado</th><th class="r">${money(total)}</th><th></th></tr></tfoot></table>` : '<p class="muted">Sin productos todavía.</p>';
        el.querySelectorAll('[data-n]').forEach((i) => (i.onchange = () => { items[+i.dataset.n].cantidad = toNum(i.value); draw(); }));
        el.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { items.splice(+b.dataset.rm, 1); draw(); }));
        el.querySelector('#preview').textContent = textoPedido(current());
      };
      draw();
      if (soloVer) return;
      el.querySelector('#notas').oninput = draw;
      productPicker(el.querySelector('#buscar'), (p) => {
        const i = items.find((x) => x.producto_id === p.id);
        if (i) i.cantidad++; else items.push({ producto_id: p.id, nombre: p.nombre, cantidad: cantidadSugerida(p), costo: +p.costo });
        draw();
      });
      el.querySelector('#copiar').onclick = async () => {
        try { await navigator.clipboard.writeText(textoPedido(current())); toast('Texto copiado'); } catch { toast('No se pudo copiar', 'err'); }
      };
      el.querySelector('[data-save]').onclick = (e) => busy(e.currentTarget, async () => {
        const c = current();
        const row = { fecha: c.fecha || hoy(), proveedor_id: c.proveedor_id, estado: c.estado, items: c.items.filter((i) => i.cantidad > 0), notas: c.notas };
        if (ped.id) await update('pedidos', ped.id, row); else await insert('pedidos', row);
        toast('Pedido guardado ✓'); close(); ctx.refresh();
      });
    },
  });
}
