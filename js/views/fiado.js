// Fiado / cuenta corriente de clientes.
import { all, store, byId, insert, categoriasOrden, catNombre, vendedorActual, getVendedor } from '../store.js';
import { esc, money, num, hoy, toNum, toast, busy, confirmar, modal, fmtDate, startOfWeek, round2 } from '../ui.js';
import { medioChips } from '../components.js';
import { FIADO, fiadoDisponible, clientesActivos, movsDe, saldo, totalAdeudado, diasDeuda, refrescarFiado, modalCliente,
  registrarPago, anotarFiado, borrarMovimiento, linkWhatsApp, puedeFiar } from '../fiado.js';
import { update } from '../store.js';

const st = { q: '', filtro: 'deben' };
const sum = (arr) => arr.reduce((a, r) => a + (+r.monto || 0), 0);
let refrescado = 0;

export function render(el, ctx) {
  // al entrar se trae lo último (otro dispositivo pudo cobrar o fiar)
  if (Date.now() - refrescado > 15000) { refrescado = Date.now(); refrescarFiado().then(() => { if (location.hash.startsWith('#/fiado') && !document.querySelector('.modal-bg')) ctx.refresh(); }); }

  if (!fiadoDisponible()) {
    el.innerHTML = `<section class="card"><h3>Falta un paso para usar Fiado</h3>
      <p>Hay que crear las tablas de clientes en Supabase (una sola vez): <b>SQL Editor → New query</b>, pegar el contenido de
      <code>supabase/migracion-4-fiado.sql</code> y apretar <b>Run</b>. Después recargá la app.</p></section>`;
    return;
  }
  const h = hoy(); const lunes = startOfWeek(h);
  const movs = all('cuenta_movs');
  const filas = clientesActivos().map((c) => ({ c, s: saldo(c.id), dias: diasDeuda(c.id), ult: movsDe(c.id).slice(-1)[0] }));
  let lista = filas;
  if (st.filtro === 'deben') lista = lista.filter((x) => x.s > 0.5);
  if (st.q) { const q = st.q.toLowerCase(); lista = lista.filter((x) => x.c.nombre.toLowerCase().includes(q) || (x.c.telefono || '').includes(q)); }
  lista.sort((a, b) => b.s - a.s || a.c.nombre.localeCompare(b.c.nombre, 'es'));
  const deben = filas.filter((x) => x.s > 0.5);
  const atrasados = deben.filter((x) => x.dias >= 30);

  el.innerHTML = `
  <div class="kpis">
    <div class="kpi"><span>Total a cobrar</span><b class="${totalAdeudado() ? 'neg' : ''}">${money(totalAdeudado())}</b><small>${deben.length} cliente${deben.length === 1 ? '' : 's'} con deuda</small></div>
    <div class="kpi"><span>Fiado esta semana</span><b>${money(sum(movs.filter((m) => m.tipo === 'fiado' && m.fecha >= lunes)))}</b><small>desde el lunes</small></div>
    <div class="kpi"><span>Cobrado esta semana</span><b>${money(sum(movs.filter((m) => m.tipo === 'pago' && m.fecha >= lunes)))}</b><small>pagos de cuentas</small></div>
    <div class="kpi"><span>Deudas de más de 30 días</span><b class="${atrasados.length ? 'neg' : ''}">${atrasados.length}</b><small>${money(atrasados.reduce((a, x) => a + x.s, 0))}</small></div>
  </div>
  <section class="card">
    <div class="card-head"><h3>Clientes</h3><button class="btn primary" id="nuevo-cli"><i data-ic="plus"></i>Nuevo cliente</button></div>
    <p class="muted small-text">Para fiar: en <b>Vender</b> elegí la forma de pago <b>${FIADO}</b> y el cliente. Cuando paga, tocá <b>Cobrar</b>.</p>
    <div class="toolbar tight">
      <input id="q" type="search" placeholder="Buscar cliente" value="${esc(st.q)}">
      <div class="seg">${[['deben', `Deben (${deben.length})`], ['todos', `Todos (${filas.length})`]].map(([k, t]) => `<button data-f="${k}" class="${st.filtro === k ? 'on' : ''}">${t}</button>`).join('')}</div>
    </div>
    ${lista.length ? `<div class="cli-list">${lista.map(({ c, s, dias, ult }) => `
      <div class="cli-item" data-ver="${c.id}">
        <div class="cli-main"><b>${esc(c.nombre)}</b>
          <small class="muted">${ult ? `Último: ${ult.tipo === 'pago' ? 'pagó' : 'fió'} el ${fmtDate(ult.fecha)}` : 'Sin movimientos'}${s > 0.5 && dias ? ` · <span class="${dias >= 30 ? 'error' : ''}">debe hace ${dias} día${dias === 1 ? '' : 's'}</span>` : ''}</small></div>
        <div class="cli-saldo"><b class="${s > 0.5 ? (+c.limite > 0 && s > +c.limite ? 'neg' : '') : 'pos'}">${s > 0.5 ? money(s) : s < -0.5 ? `a favor ${money(-s)}` : 'Al día'}</b>
          ${s > 0.5 ? `<button class="btn small" data-cobrar="${c.id}">Cobrar</button>` : ''}</div>
      </div>`).join('')}</div>`
      : `<p class="muted">${st.filtro === 'deben' && filas.length ? 'Nadie debe nada 🎉' : 'Todavía no hay clientes. Se crean desde acá o al fiar en Vender.'}</p>`}
  </section>`;

  el.querySelector('#nuevo-cli').onclick = () => modalCliente(null, (c) => { ctx.refresh(); fichaCliente(c.id, ctx); });
  const q = el.querySelector('#q');
  q.oninput = () => { st.q = q.value; clearTimeout(q._t); q._t = setTimeout(() => { ctx.refresh(); const n = document.getElementById('q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
  el.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { st.filtro = b.dataset.f; ctx.refresh(); }));
  el.querySelectorAll('[data-cobrar]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); modalCobrar(b.dataset.cobrar, ctx); }));
  el.querySelectorAll('[data-ver]').forEach((d) => (d.onclick = () => fichaCliente(d.dataset.ver, ctx)));
}

// ---------- Ficha del cliente ----------
export async function fichaCliente(id, ctx) {
  const c = byId('clientes', id); if (!c) return;
  const { el, close } = modal({ title: c.nombre, wide: true, body: '<div id="ficha"></div>',
    footer: '<button class="btn ghost" data-close>Cerrar</button>' });
  const draw = () => {
    const cli = byId('clientes', id); if (!cli) return close();
    const s = saldo(id); const movs = movsDe(id);
    let corr = 0;
    const filas = movs.map((m) => { corr += m.tipo === 'pago' ? -m.monto : +m.monto; return { m, corr: round2(corr) }; }).reverse();
    const wa = linkWhatsApp(cli);
    el.querySelector('#ficha').innerHTML = `
      <div class="ficha-top">
        <div><small class="muted">Saldo</small><b class="ficha-saldo ${s > 0.5 ? 'neg' : 'pos'}">${s > 0.5 ? money(s) : s < -0.5 ? `A favor ${money(-s)}` : 'Al día'}</b>
          <small class="muted">${[cli.telefono, +cli.limite > 0 ? `límite ${money(cli.limite)}` : '', cli.notas].filter(Boolean).map(esc).join(' · ')}</small></div>
        <div class="ficha-acc">
          <button class="btn primary" id="f-cobrar" ${s > 0.5 ? '' : 'disabled'}><i data-ic="ventas"></i>Cobrar</button>
          <button class="btn" id="f-fiar"><i data-ic="plus"></i>Anotar fiado</button>
          ${wa ? `<a class="btn" href="${esc(wa)}" target="_blank" rel="noopener"><i data-ic="whatsapp"></i>Mandar resumen</a>` : ''}
          <button class="btn ghost" id="f-editar"><i data-ic="edit"></i>Editar</button>
          ${Math.abs(s) <= 0.5 ? '<button class="btn ghost danger-text" id="f-archivar">Archivar</button>' : ''}
        </div>
      </div>
      <h4>Movimientos</h4>
      ${filas.length ? `<div class="table-wrap"><table class="table compact"><thead><tr><th>Fecha</th><th>Detalle</th><th class="r">Fió</th><th class="r">Pagó</th><th class="r">Saldo</th><th></th></tr></thead><tbody>
        ${filas.map(({ m, corr: sc }) => `<tr><td class="nowrap">${fmtDate(m.fecha)}</td>
          <td>${esc(m.tipo === 'pago' ? `Pago${m.medio_pago ? ` (${m.medio_pago})` : ''}${m.detalle && m.detalle !== 'Pago' ? ` · ${m.detalle}` : ''}` : m.detalle || 'Fiado')}${m.vendedor ? `<br><small class="muted">${esc(m.vendedor)}</small>` : ''}</td>
          <td class="r">${m.tipo === 'pago' ? '' : money(m.monto)}</td><td class="r pos">${m.tipo === 'pago' ? money(m.monto) : ''}</td>
          <td class="r"><b>${money(sc)}</b></td>
          <td><button class="icon-btn" data-borrar="${m.id}" title="Borrar"><i data-ic="trash"></i></button></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">Sin movimientos todavía.</p>'}`;
    const after = () => { draw(); ctx.refresh(); };
    el.querySelector('#f-cobrar').onclick = () => modalCobrar(id, ctx, after);
    el.querySelector('#f-fiar').onclick = () => modalAnotarFiado(id, after);
    el.querySelector('#f-editar').onclick = () => modalCliente(cli, () => { el.querySelector('header h3').textContent = byId('clientes', id).nombre; after(); });
    el.querySelector('#f-archivar')?.addEventListener('click', async () => {
      if (!await confirmar(`¿Archivar a ${cli.nombre}? Deja de aparecer en la lista y al fiar. Se conserva su historial.`)) return;
      await busy(null, () => update('clientes', id, { activo: false })); toast('Cliente archivado'); close(); ctx.refresh();
    });
    el.querySelectorAll('[data-borrar]').forEach((b) => (b.onclick = async () => {
      const m = byId('cuenta_movs', b.dataset.borrar);
      const msg = m.tipo === 'pago' ? `¿Borrar este pago de ${money(m.monto)}? La deuda vuelve a subir.`
        : `¿Borrar este fiado de ${money(m.monto)}? Se borra también la venta${(m.ventas || []).length > 1 ? 's' : ''} y vuelve el stock.`;
      if (!await confirmar(msg, { danger: true, ok: 'Borrar' })) return;
      await busy(null, () => borrarMovimiento(m)); toast('Movimiento borrado'); after();
    }));
  };
  draw();
  await refrescarFiado(); if (el.isConnected) draw();
}

// ---------- Cobrar ----------
function modalCobrar(id, ctx, after) {
  const c = byId('clientes', id); const s = saldo(id);
  const medios = store.ajustes.medios;
  let medio = medios[0];
  modal({
    title: `Cobrar a ${c.nombre}`,
    body: `<form id="fpago" class="stack">
      <p>Debe <b>${money(s)}</b></p>
      <label>¿Cuánto paga?<div class="input-btn"><input name="monto" type="number" inputmode="decimal" step="any" min="0" class="input-big" value="${s > 0 ? s : ''}" required autofocus>
        <button type="button" class="btn" id="todo">Todo</button></div></label>
      <label>Forma de pago</label>${medioChips(medios, medio, 'p-medio')}
      <label>Nota (opcional)<input name="nota" placeholder="Ej: pagó la mitad, el resto el viernes"></label>
      <p class="small-text muted" id="queda"></p>
    </form>`,
    footer: '<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>Registrar pago</button>',
    onMount(el, close) {
      const f = el.querySelector('#fpago');
      const queda = () => { const r = round2(s - toNum(f.monto.value)); el.querySelector('#queda').textContent = r > 0.5 ? `Le queda debiendo ${money(r)}` : r < -0.5 ? `Le queda ${money(-r)} a favor` : 'Queda al día ✓'; };
      f.monto.oninput = queda; queda();
      el.querySelector('#todo').onclick = () => { f.monto.value = s; queda(); };
      el.querySelectorAll('input[name=p-medio]').forEach((r) => (r.onchange = () => { medio = r.value; }));
      const save = (e) => busy(el.querySelector('[data-save]'), async () => {
        e?.preventDefault();
        const m = toNum(f.monto.value); if (m <= 0) return toast('Ingresá cuánto paga', 'err');
        await registrarPago(id, m, medio, vendedorActual() || getVendedor(), f.nota.value.trim());
        toast(`Pago de ${money(m)} registrado ✓`); close(); after ? after() : ctx.refresh();
      });
      f.onsubmit = save; el.querySelector('[data-save]').onclick = save;
    },
  });
}

// ---------- Fiado anotado a mano (sin productos) ----------
function modalAnotarFiado(id, after) {
  const c = byId('clientes', id); const cats = categoriasOrden();
  modal({
    title: `Anotar fiado a ${c.nombre}`,
    body: `<form id="ffiar" class="stack">
      <p class="muted small-text">Para fiar productos con código, usá Vender con forma de pago Fiado (descuenta el stock). Acá se anota un importe.</p>
      <label>Importe<input name="monto" type="number" inputmode="decimal" step="any" min="0" class="input-big" required autofocus placeholder="$ 0"></label>
      <label>Categoría<select name="cat">${cats.map((x) => `<option value="${x.id}">${esc(x.nombre)}</option>`).join('')}</select></label>
      <label>Detalle<input name="detalle" placeholder="Ej: pan y leche"></label>
    </form>`,
    footer: '<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>Anotar</button>',
    onMount(el, close) {
      const f = el.querySelector('#ffiar');
      const save = (e) => busy(el.querySelector('[data-save]'), async () => {
        e?.preventDefault();
        const m = toNum(f.monto.value); if (m <= 0) return toast('Ingresá el importe', 'err');
        if (!await puedeFiar(id, m)) return;
        const vend = vendedorActual() || getVendedor() || null;
        // es una venta más del día (cuenta en caja como Fiado), y suma a la cuenta
        const rows = await insert('ventas', { fecha: hoy(), categoria_id: f.cat.value || null, medio_pago: FIADO, monto: round2(m), nota: f.detalle.value.trim() || `Fiado a ${c.nombre}`, vendedor: vend });
        await anotarFiado(id, rows, vend);
        toast(`Fiado de ${money(m)} anotado ✓`); close(); after();
      });
      f.onsubmit = save; el.querySelector('[data-save]').onclick = save;
    },
  });
}

