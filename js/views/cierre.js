import { all, store, byId, catDeVenta, insert, update, upsert, remove, moverStock, stockActual, anularMovimientos, categoriasOrden, productosActivos,
  catNombre, provNombre, esEfectivo, TIPOS_EGRESO, vendedorActual, saveAjustes, gananciaBruta } from '../store.js';
import { esc, money, num, hoy, toNum, toast, busy, confirmar, modal, fmtLargo, fmtDate, round2, uid, startOfMonth, endOfMonth, MESES } from '../ui.js';
import { esFiado, FIADO } from '../fiado.js';
import { faltaTablasFondos } from '../db.js';

const st = { tab: 'dia', fecha: hoy(), mes: hoy().slice(0, 7), modo: 'vendidos', cat: 'todas', q: '', pend: {}, verFondo: 'todos' };
const sum = (arr, k = 'monto') => arr.reduce((a, r) => a + (+r[k] || 0), 0);

// ---------------- Fondos (pozos de plata) ----------------
export const MOTIVOS_SALIDA = ['Pago a proveedor', 'Gasto fijo', 'Gasto del local', 'Sueldos / ayudante', 'Retiro del dueño', 'Otro gasto'];
const MOTIVOS_RESTAN = ['Gasto del local', 'Sueldos / ayudante', 'Otro gasto']; // gastos que bajan la ganancia del mes (además de los fijos)
const fondosActivos = () => all('fondos').filter((f) => f.activo !== false).sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0) || a.nombre.localeCompare(b.nombre));
const saldo = (id) => round2(sum(all('fondo_movs').filter((m) => m.fondo_id === id)));
const fondoNombre = (id) => byId('fondos', id)?.nombre || 'Fondo borrado';
const tipoTxt = (t) => (t === 'digital' ? 'Banco / digital' : 'Efectivo');
const sinFondos = () => faltaTablasFondos;
const DE_ANTES = 'Saldo inicial'; // plata que ya estaba guardada antes de usar el sistema
const motivoTxt = (m) => (m === DE_ANTES ? 'Plata de antes del sistema' : m === 'Ingreso' ? 'Plata nueva' : m || '');
const deAntes = (id) => round2(sum(all('fondo_movs').filter((m) => m.fondo_id === id && m.motivo === DE_ANTES)));

const avisoMigracion = () => `<div class="notice danger"><i data-ic="alert"></i><span><b>Falta un paso para usar los fondos:</b> correr la migración 6 en Supabase
  (SQL Editor → New query → pegar el contenido de <code>supabase/migracion-6-fondos.sql</code> → Run). Mientras tanto el cierre del día se guarda igual, pero sin pasar la plata a los fondos.</span></div>`;

export function render(el, ctx) {
  el.innerHTML = `
  <div class="toolbar">
    <div class="seg">${[['dia', 'Cierre del día'], ['fondos', 'Fondos'], ['mes', 'Cierre de mes']].map(([k, t]) => `<button data-tab="${k}" class="${st.tab === k ? 'on' : ''}">${t}</button>`).join('')}</div>
  </div>
  <div id="tab"></div>`;
  el.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { st.tab = b.dataset.tab; ctx.refresh(); }));
  const tab = el.querySelector('#tab');
  if (st.tab === 'fondos') return renderFondos(tab, ctx);
  if (st.tab === 'mes') return renderMes(tab, ctx);
  return renderDia(tab, ctx);
}

// ================= CIERRE DEL DÍA =================
function renderDia(el, ctx) {
  const f = st.fecha;
  const ventas = all('ventas').filter((v) => v.fecha === f);
  const medios = store.ajustes.medios;
  const fiadoHoy = sum(ventas.filter((v) => esFiado(v.medio_pago)));
  const cobros = all('cuenta_movs').filter((m) => m.tipo === 'pago' && m.fecha === f);
  const egresos = all('egresos').filter((e) => e.fecha === f).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const cierre = all('cierres').find((c) => c.fecha === f);
  const cats = categoriasOrden();
  const fondos = fondosActivos();
  const ref = 'cierre:' + f;
  const movsCierre = all('fondo_movs').filter((m) => m.ref === ref);
  const movsVenta = all('movimientos').filter((m) => m.fecha === f && m.tipo === 'venta');

  // lo que quedó de cada forma de pago: ventas + cobros de fiado − gastos pagados con eso
  const filas = medios.map((m) => {
    const vend = sum(ventas.filter((v) => v.medio_pago === m));
    const cob = sum(cobros.filter((c) => c.medio_pago === m));
    const gas = sum(egresos.filter((e) => e.medio_pago === m));
    const neto = round2(vend + cob - gas);
    const ya = movsCierre.find((x) => x.detalle === m);
    const guardado = store.ajustes.fondo_medio?.[m];
    const sug = ya?.fondo_id || (fondos.find((x) => x.id === guardado) ? guardado : null)
      || (fondos.find((x) => (x.tipo === 'digital') !== esEfectivo(m)) || fondos[0])?.id || '';
    return { m, vend, cob, gas, neto, monto: ya ? +ya.monto : Math.max(neto, 0), fondo: sug };
  });
  const totalNeto = round2(sum(filas, 'neto'));
  const hayCob = filas.some((r) => r.cob); const hayGas = filas.some((r) => r.gas);

  // productos para descontar a mano (opcional)
  let prods = productosActivos();
  if (st.cat !== 'todas') prods = prods.filter((p) => p.categoria_id === st.cat);
  if (st.q) { const q = st.q.toLowerCase(); prods = prods.filter((p) => p.nombre.toLowerCase().includes(q) || (p.codigo || '').includes(q)); }
  const yaDesc = new Map();
  movsVenta.forEach((m) => yaDesc.set(m.producto_id, (yaDesc.get(m.producto_id) || 0) - m.cantidad));

  el.innerHTML = `
  <div class="toolbar">
    <label class="inline">Día <input type="date" id="fecha" value="${f}" max="${hoy()}"></label>
    <span class="muted">${fmtLargo(f)}</span>
    ${cierre ? `<span class="badge ok">✓ Día cerrado${cierre.vendedor ? ' por ' + esc(cierre.vendedor) : ''}</span>
      <button class="btn small ghost" id="anular-cierre">Anular cierre</button>` : '<span class="badge warn">Día sin cerrar</span>'}
  </div>
  ${sinFondos() ? avisoMigracion() : ''}

  <section class="card step">
    <div class="card-head"><h3><span class="step-n">1</span> Lo que entró hoy</h3>
      <button class="btn" id="cargar-totales"><i data-ic="plus"></i>Cargar totales por categoría</button></div>
    <div class="table-wrap"><table class="table compact">
      <thead><tr><th>Forma de pago</th><th class="r">Ventas</th>${hayCob ? '<th class="r">Cobros de fiado</th>' : ''}${hayGas ? '<th class="r">Gastos pagados</th>' : ''}<th class="r">Queda</th></tr></thead>
      <tbody>${filas.map((r) => `<tr><td>${esc(r.m)}</td><td class="r">${money(r.vend)}</td>${hayCob ? `<td class="r">${r.cob ? money(r.cob) : '—'}</td>` : ''}
        ${hayGas ? `<td class="r">${r.gas ? '− ' + money(r.gas) : '—'}</td>` : ''}<td class="r"><b>${money(r.neto)}</b></td></tr>`).join('')}</tbody>
      <tfoot><tr><th>Total</th><th class="r">${money(sum(filas, 'vend'))}</th>${hayCob ? `<th class="r">${money(sum(filas, 'cob'))}</th>` : ''}${hayGas ? `<th class="r">− ${money(sum(filas, 'gas'))}</th>` : ''}<th class="r">${money(totalNeto)}</th></tr></tfoot>
    </table></div>
    ${fiadoHoy ? `<p class="muted small-text">Además se fiaron ${money(fiadoHoy)}: no es plata que entró, queda anotado en Fiado hasta que lo paguen.</p>` : ''}
    <details class="mt"><summary class="muted">Ver las ventas por categoría</summary>
      <div class="table-wrap"><table class="table compact">
        <thead><tr><th>Categoría</th>${medios.map((m) => `<th class="r">${esc(m)}</th>`).join('')}${fiadoHoy ? `<th class="r">${FIADO}</th>` : ''}<th class="r">Total</th></tr></thead>
        <tbody>${cats.map((c) => `<tr><td><i class="dot" style="background:${esc(c.color)}"></i>${esc(c.nombre)}</td>
          ${[...medios, ...(fiadoHoy ? [FIADO] : [])].map((m) => `<td class="r">${money(sum(ventas.filter((v) => catDeVenta(v) === c.id && v.medio_pago === m)))}</td>`).join('')}
          <td class="r"><b>${money(sum(ventas.filter((v) => catDeVenta(v) === c.id)))}</b></td></tr>`).join('')}</tbody>
      </table></div>
    </details>
  </section>

  <section class="card step">
    <div class="card-head"><h3><span class="step-n">2</span> Gastos pagados con la plata del día</h3></div>
    <p class="muted small-text">Lo que se pagó directo de la caja del día (proveedor que vino, un flete, etc.). Se descuenta de lo que queda arriba. Si lo pagás de una reserva, hacelo desde <b>Fondos → Sacar</b>.</p>
    <form id="f-egreso" class="form-inline">
      <select name="tipo">${TIPOS_EGRESO.map((t) => `<option>${esc(t)}</option>`).join('')}</select>
      <select name="proveedor_id"><option value="">— Proveedor —</option>${all('proveedores').map((p) => `<option value="${p.id}">${esc(p.nombre)}</option>`).join('')}</select>
      <input name="descripcion" placeholder="Detalle">
      <select name="medio_pago">${medios.map((m) => `<option>${esc(m)}</option>`).join('')}</select>
      ${(store.ajustes.vendedores || []).length ? `<select name="vendedor" aria-label="Quién">${(store.ajustes.vendedores || []).map((v) => `<option ${v === vendedorActual(f) ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>` : ''}
      <input name="monto" type="number" step="any" min="0" placeholder="$ Monto" required>
      <button class="btn">Agregar</button>
    </form>
    ${egresos.length ? `<table class="table compact"><tbody>${egresos.map((e) => `<tr>
      <td>${esc(e.tipo)}${e.proveedor_id ? ` · ${esc(provNombre(e.proveedor_id))}` : ''}${e.descripcion ? `<br><small class="muted">${esc(e.descripcion)}</small>` : ''}</td>
      <td><small>${esc(e.medio_pago)}${e.vendedor ? `<br><span class="muted">${esc(e.vendedor)}</span>` : ''}</small></td><td class="r"><b>${money(e.monto)}</b></td>
      <td><button class="icon-btn" data-del-eg="${e.id}"><i data-ic="trash"></i></button></td></tr>`).join('')}</tbody>
      <tfoot><tr><th>Total</th><th></th><th class="r">${money(sum(egresos))}</th><th></th></tr></tfoot></table>`
      : '<p class="muted">Sin gastos pagados con la plata del día.</p>'}
  </section>

  <section class="card step">
    <div class="card-head"><h3><span class="step-n">3</span> ¿A qué fondo va la plata?</h3>${sinFondos() ? '' : '<button class="btn small" data-ir-fondos>Ver fondos</button>'}</div>
    ${!sinFondos() && !fondos.length ? `<div class="notice"><i data-ic="alert"></i><span><b>Todavía no tenés fondos.</b> Son los "pozos" donde se guarda la plata: por ejemplo la caja del local, una reserva en efectivo y la cuenta de Mercado Pago o el banco.</span>
      <button class="btn small primary" id="fondos-basicos">Crear fondos básicos</button></div>` : ''}
    <form id="f-cierre">
      ${sinFondos() || !fondos.length ? '' : `<div class="fd-dest">${filas.map((r, i) => `<div class="fd-dest-row">
        <span class="fd-dest-medio"><b>${esc(r.m)}</b><small class="muted">queda ${money(r.neto)}</small></span>
        <input type="number" step="any" min="0" inputmode="decimal" data-monto="${i}" value="${r.monto || ''}" placeholder="0" aria-label="Monto ${esc(r.m)}">
        <span class="muted">→</span>
        <select data-fondo="${i}" aria-label="Fondo para ${esc(r.m)}">${fondos.map((x) => `<option value="${x.id}" ${x.id === r.fondo ? 'selected' : ''}>${esc(x.nombre)}</option>`).join('')}</select>
      </div>`).join('')}</div>
      <p class="muted small-text">Ya viene puesto lo que quedó de cada forma de pago; cambialo si guardás otro importe. Para repartir el efectivo entre la caja y una reserva, después usá <b>Fondos → Pasar</b>.</p>`}
      <label>Notas del día<textarea name="notas" rows="2" placeholder="Ej: vino el proveedor de bebidas, faltó cambio…">${esc(cierre?.notas || '')}</textarea></label>
      <div class="row-end"><span class="muted" id="tot-dest"></span><button class="btn primary big">${cierre ? 'Actualizar cierre del día' : 'Cerrar el día'}</button></div>
    </form>
  </section>

  <details class="card step">
    <summary><b>Descontar stock a mano</b> <span class="muted small-text">(opcional · solo si vendiste productos sin escanearlos)</span></summary>
    <div class="seg mt">
      <button data-modo="vendidos" class="${st.modo === 'vendidos' ? 'on' : ''}">Cargo lo que vendí</button>
      <button data-modo="conteo" class="${st.modo === 'conteo' ? 'on' : ''}">Cuento lo que queda</button>
    </div>
    ${movsVenta.length ? `<p class="info">Ya se descontaron ${movsVenta.length} producto(s) este día. <button class="link" id="ver-desc">Ver / deshacer</button></p>` : ''}
    <div class="toolbar tight">
      <input id="q" placeholder="Filtrar productos" value="${esc(st.q)}">
      <div class="chips scroll">
        <button class="chip-btn ${st.cat === 'todas' ? 'on' : ''}" data-cat="todas">Todas</button>
        ${cats.map((c) => `<button class="chip-btn ${st.cat === c.id ? 'on' : ''}" data-cat="${c.id}">${esc(c.nombre)}</button>`).join('')}
      </div>
    </div>
    <div class="table-wrap list-scroll tall"><table class="table compact">
      <thead><tr><th>Producto</th><th class="r">Stock</th><th class="r">${st.modo === 'vendidos' ? 'Vendidos' : 'Contado'}</th><th class="r">${st.modo === 'vendidos' ? 'Queda' : 'Vendidos'}</th></tr></thead>
      <tbody>${prods.map((p) => `<tr><td>${esc(p.nombre)}${yaDesc.get(p.id) ? ` <small class="badge">ya: ${num(yaDesc.get(p.id))}</small>` : ''}<br><small class="muted">${esc(catNombre(p.categoria_id))}</small></td>
          <td class="r">${num(p.stock)}</td>
          <td class="r"><input type="number" step="any" min="0" inputmode="decimal" class="qty" data-p="${p.id}" value="${esc(st.pend[p.id] ?? '')}"></td>
          <td class="r" data-res="${p.id}"></td></tr>`).join('') || '<tr><td colspan="4" class="muted">No hay productos.</td></tr>'}</tbody>
    </table></div>
    <div class="row-end">
      <span class="muted" id="resumen-desc">${calcPendientes().txt}</span>
      <button class="btn ghost" id="limpiar">Limpiar</button>
      <button class="btn primary" id="descontar">Descontar del stock</button>
    </div>
  </details>`;

  // ---- eventos ----
  el.querySelector('#fecha').onchange = (e) => { st.fecha = e.target.value || hoy(); st.pend = {}; ctx.refresh(); };
  el.querySelector('#cargar-totales').onclick = () => modalTotales(ctx);
  // Anular un cierre (por ejemplo uno de prueba): se borra el cierre y lo que pasó a los fondos; las ventas y gastos quedan.
  el.querySelector('#anular-cierre')?.addEventListener('click', async () => {
    const enF = round2(sum(movsCierre));
    if (!await confirmar(`Se anula el cierre del ${fmtLargo(f).toLowerCase()}${enF ? ` y se saca de los fondos lo que había pasado (${money(enF)})` : ''}. Las ventas y los gastos del día no se tocan: el día queda abierto para cerrarlo de nuevo. ¿Anular?`, { danger: true, ok: 'Anular cierre' })) return;
    await busy(null, async () => {
      if (movsCierre.length) await remove('fondo_movs', movsCierre.map((m) => m.id));
      await remove('cierres', cierre.id);
    });
    toast('Cierre anulado: el día quedó abierto'); ctx.refresh();
  });
  el.querySelector('[data-ir-fondos]')?.addEventListener('click', () => { st.tab = 'fondos'; ctx.refresh(); });
  el.querySelector('#fondos-basicos')?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
    await insert('fondos', [
      { nombre: 'Caja del local', tipo: 'efectivo', orden: 1 },
      { nombre: 'Reserva en efectivo', tipo: 'efectivo', orden: 2 },
      { nombre: 'Mercado Pago / Banco', tipo: 'digital', orden: 3 },
    ]);
    toast('Fondos creados ✓ Podés renombrarlos en la pestaña Fondos'); ctx.refresh();
  }));

  el.querySelector('#f-egreso').onsubmit = (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    if (toNum(d.monto) <= 0) return toast('Ingresá un monto', 'err');
    busy(e.target.querySelector('button'), async () => {
      await insert('egresos', { fecha: f, tipo: d.tipo, proveedor_id: d.proveedor_id || null, descripcion: d.descripcion, medio_pago: d.medio_pago, monto: toNum(d.monto), vendedor: d.vendedor || null });
      toast('Gasto registrado'); ctx.refresh();
    });
  };
  el.querySelectorAll('[data-del-eg]').forEach((b) => (b.onclick = async () => {
    if (!await confirmar('¿Borrar este gasto?', { danger: true, ok: 'Borrar' })) return;
    await busy(null, () => remove('egresos', b.dataset.delEg)); ctx.refresh();
  }));

  const fc = el.querySelector('#f-cierre');
  const totDest = () => { const t = [...fc.querySelectorAll('[data-monto]')].reduce((a, i) => a + toNum(i.value), 0); const s = el.querySelector('#tot-dest'); if (s) s.textContent = fc.querySelector('[data-monto]') ? `A los fondos: ${money(t)}` : ''; return t; };
  fc.oninput = totDest; totDest();
  fc.onsubmit = (e) => {
    e.preventDefault();
    busy(fc.querySelector('button.primary'), async () => {
      const dest = [...fc.querySelectorAll('[data-monto]')].map((i) => ({ medio: filas[+i.dataset.monto].m, monto: round2(toNum(i.value)), fondo: fc.querySelector(`[data-fondo="${i.dataset.monto}"]`).value }))
        .filter((d) => d.monto > 0);
      if (dest.some((d) => !d.fondo)) return toast('Elegí a qué fondo va cada importe', 'err');
      const vend = vendedorActual(f) || cierre?.vendedor || null;
      if (!sinFondos()) {
        // se rehace: lo que este cierre había puesto en los fondos se reemplaza
        if (movsCierre.length) await remove('fondo_movs', movsCierre.map((m) => m.id));
        if (dest.length) await insert('fondo_movs', dest.map((d) => ({ fecha: f, fondo_id: d.fondo, monto: d.monto, motivo: 'Cierre del día', detalle: d.medio, ref, vendedor: vend })));
        const mapa = { ...(store.ajustes.fondo_medio || {}) }; let cambio = false;
        dest.forEach((d) => { if (mapa[d.medio] !== d.fondo) { mapa[d.medio] = d.fondo; cambio = true; } });
        if (cambio) await saveAjustes({ fondo_medio: mapa }).catch(() => {});
      }
      const enFondos = round2(sum(dest));
      await upsert('cierres', [{
        id: cierre?.id || uid(), created_at: cierre?.created_at || new Date().toISOString(), fecha: f,
        efectivo_inicial: 0, efectivo_esperado: totalNeto, efectivo_contado: enFondos, diferencia: 0,
        total_ventas: round2(sum(ventas)), notas: fc.notas.value.trim(), vendedor: vend,
      }]);
      toast(cierre ? 'Cierre del día actualizado ✓' : `Día cerrado ✓${enFondos ? ` · ${money(enFondos)} a los fondos` : ''}`); ctx.refresh();
    });
  };

  // descontar stock a mano
  el.querySelectorAll('[data-modo]').forEach((b) => (b.onclick = () => { st.modo = b.dataset.modo; st.pend = {}; ctx.refresh(); }));
  el.querySelectorAll('[data-cat]').forEach((b) => (b.onclick = () => { st.cat = b.dataset.cat; ctx.refresh(); }));
  const det = el.querySelector('details.card'); if (st.q || Object.keys(st.pend).length || st.cat !== 'todas') det.open = true;
  const q = el.querySelector('#q');
  q.oninput = () => { st.q = q.value; clearTimeout(q._t); q._t = setTimeout(() => { ctx.refresh(); const n = document.getElementById('q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
  const res = (p, v) => { if (v === '') return ''; const n = toNum(v); return st.modo === 'vendidos' ? num(+p.stock - n) : (n <= +p.stock ? num(+p.stock - n) : `+${num(n - +p.stock)} (sobra)`); };
  el.querySelectorAll('[data-p]').forEach((i) => {
    const p = byId('productos', i.dataset.p); el.querySelector(`[data-res="${p.id}"]`).textContent = res(p, i.value);
    i.oninput = () => {
      if (i.value === '') delete st.pend[p.id]; else st.pend[p.id] = i.value;
      el.querySelector(`[data-res="${p.id}"]`).textContent = res(p, i.value);
      el.querySelector('#resumen-desc').textContent = calcPendientes().txt;
    };
  });
  el.querySelector('#limpiar').onclick = () => { st.pend = {}; ctx.refresh(); };
  el.querySelector('#descontar').onclick = (e) => descontar(e.currentTarget, ctx);
  el.querySelector('#ver-desc')?.addEventListener('click', () => modalDescontados(movsVenta, ctx));
}

// ================= FONDOS =================
function renderFondos(el, ctx) {
  if (sinFondos()) { el.innerHTML = avisoMigracion(); return; }
  const fondos = fondosActivos();
  const saldos = new Map(fondos.map((f) => [f.id, saldo(f.id)]));
  const tot = (t) => fondos.filter((f) => !t || (f.tipo === 'digital') === (t === 'digital')).reduce((a, f) => a + saldos.get(f.id), 0);
  let movs = [...all('fondo_movs')].sort((a, b) => (b.fecha + b.created_at).localeCompare(a.fecha + a.created_at));
  if (st.verFondo !== 'todos') movs = movs.filter((m) => m.fondo_id === st.verFondo);

  el.innerHTML = `
  <div class="kpis">
    <div class="kpi"><span>Total en los fondos</span><b>${money(tot())}</b><small>efectivo ${money(tot('efectivo'))} · banco/digital ${money(tot('digital'))}</small></div>
    ${fondos.some((f) => deAntes(f.id)) ? `<div class="kpi"><span>De antes del sistema</span><b>${money(fondos.reduce((a, f) => a + deAntes(f.id), 0))}</b><small>lo que ya tenías guardado</small></div>
    <div class="kpi"><span>Sumado desde que se usa</span><b>${money(tot() - fondos.reduce((a, f) => a + deAntes(f.id), 0))}</b><small>cierres y plata nueva, menos lo que se sacó</small></div>` : ''}
  </div>
  <section class="card">
    <div class="card-head"><h3>Fondos</h3><button class="btn" id="nuevo-fondo"><i data-ic="plus"></i>Nuevo fondo</button></div>
    ${fondos.length ? `<div class="fd-grid">${fondos.map((f) => `<div class="fd-card ${f.tipo === 'digital' ? 'dig' : ''}">
      <div class="fd-top"><b>${esc(f.nombre)}</b><span class="badge">${tipoTxt(f.tipo)}</span></div>
      <div class="fd-saldo ${saldos.get(f.id) < 0 ? 'neg' : ''}">${money(saldos.get(f.id))}</div>
      ${deAntes(f.id) ? `<small class="muted">${money(deAntes(f.id))} de antes del sistema · ${money(saldos.get(f.id) - deAntes(f.id))} desde que se usa</small>` : ''}
      <div class="fd-acc">
        <button class="btn small" data-sacar="${f.id}">− Sacar</button>
        <button class="btn small" data-poner="${f.id}">+ Poner</button>
        <button class="btn small" data-pasar="${f.id}">⇄ Pasar</button>
        <button class="icon-btn" data-edf="${f.id}" title="Editar"><i data-ic="edit"></i></button>
      </div></div>`).join('')}</div>`
      : `<p class="muted">Todavía no hay fondos. Creá uno por cada lugar donde guardás plata: la caja del local, una reserva, Mercado Pago, el banco…</p>
         <button class="btn primary" id="fondos-basicos">Crear fondos básicos</button>`}
  </section>
  <section class="card">
    <div class="card-head"><h3>Movimientos</h3>
      <div class="chips scroll"><button class="chip-btn ${st.verFondo === 'todos' ? 'on' : ''}" data-vf="todos">Todos</button>
      ${fondos.map((f) => `<button class="chip-btn ${st.verFondo === f.id ? 'on' : ''}" data-vf="${f.id}">${esc(f.nombre)}</button>`).join('')}</div></div>
    ${movs.length ? `<div class="table-wrap"><table class="table compact"><thead><tr><th>Fecha</th><th>Fondo</th><th>Motivo</th><th class="r">Monto</th><th></th></tr></thead><tbody>
      ${movs.slice(0, 150).map((m) => `<tr><td class="nowrap">${fmtDate(m.fecha)}</td><td>${esc(fondoNombre(m.fondo_id))}</td>
        <td>${m.motivo === DE_ANTES ? '<span class="badge">Plata de antes del sistema</span>' : esc(motivoTxt(m.motivo))}${['Ingreso', DE_ANTES].includes(m.motivo) ? ` <button class="link small-text" data-orig="${m.id}">${m.motivo === DE_ANTES ? 'cambiar a plata nueva' : 'marcar como de antes'}</button>` : ''}${m.proveedor_id ? ` · ${esc(provNombre(m.proveedor_id))}` : ''}${m.detalle ? `<br><small class="muted">${esc(m.detalle)}</small>` : ''}${m.vendedor ? ` <small class="muted">· ${esc(m.vendedor)}</small>` : ''}</td>
        <td class="r"><b class="${+m.monto < 0 ? 'neg' : 'ok-txt'}">${+m.monto < 0 ? '− ' : '+ '}${money(Math.abs(m.monto))}</b></td>
        <td><button class="icon-btn" data-delm="${m.id}" title="Borrar"><i data-ic="trash"></i></button></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">Sin movimientos todavía. Se cargan solos al cerrar el día, y con Sacar / Poner / Pasar.</p>'}
  </section>`;

  el.querySelector('#nuevo-fondo').onclick = () => editarFondo(null, ctx);
  el.querySelector('#fondos-basicos')?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
    await insert('fondos', [{ nombre: 'Caja del local', tipo: 'efectivo', orden: 1 }, { nombre: 'Reserva en efectivo', tipo: 'efectivo', orden: 2 }, { nombre: 'Mercado Pago / Banco', tipo: 'digital', orden: 3 }]);
    toast('Fondos creados ✓'); ctx.refresh();
  }));
  el.querySelectorAll('[data-sacar]').forEach((b) => (b.onclick = () => modalMovimiento('sacar', { fondo: b.dataset.sacar }, ctx)));
  el.querySelectorAll('[data-poner]').forEach((b) => (b.onclick = () => modalMovimiento('poner', { fondo: b.dataset.poner, origen: all('fondo_movs').some((m) => m.fondo_id === b.dataset.poner) ? 'nuevo' : 'antes' }, ctx)));
  el.querySelectorAll('[data-orig]').forEach((b) => (b.onclick = () => busy(b, async () => {
    const m = byId('fondo_movs', b.dataset.orig);
    await update('fondo_movs', m.id, { motivo: m.motivo === DE_ANTES ? 'Ingreso' : DE_ANTES });
    toast(m.motivo === DE_ANTES ? 'Marcado como plata de antes del sistema' : 'Marcado como plata nueva'); ctx.refresh();
  })));
  el.querySelectorAll('[data-pasar]').forEach((b) => (b.onclick = () => modalMovimiento('pasar', { fondo: b.dataset.pasar }, ctx)));
  el.querySelectorAll('[data-edf]').forEach((b) => (b.onclick = () => editarFondo(byId('fondos', b.dataset.edf), ctx)));
  el.querySelectorAll('[data-vf]').forEach((b) => (b.onclick = () => { st.verFondo = b.dataset.vf; ctx.refresh(); }));
  el.querySelectorAll('[data-delm]').forEach((b) => (b.onclick = async () => {
    const m = byId('fondo_movs', b.dataset.delm);
    const juntos = m.ref?.startsWith('pase:') ? all('fondo_movs').filter((x) => x.ref === m.ref) : [m];
    const txt = m.ref?.startsWith('cierre:') ? 'Este movimiento lo hizo el cierre del día. ¿Borrarlo igual? (si volvés a guardar ese cierre se vuelve a cargar)'
      : juntos.length > 1 ? '¿Borrar este pase? Se borran las dos partes (sale de un fondo y entra en el otro).' : '¿Borrar este movimiento?';
    if (!await confirmar(txt, { danger: true, ok: 'Borrar' })) return;
    await busy(null, () => remove('fondo_movs', juntos.map((x) => x.id))); ctx.refresh();
  }));
}

function editarFondo(f, ctx) {
  modal({
    title: f ? 'Editar fondo' : 'Nuevo fondo',
    body: `<form id="ff" class="form-grid">
      <label class="span2">Nombre<input name="nombre" required maxlength="60" value="${esc(f?.nombre || '')}" placeholder="Ej: Reserva para proveedores"></label>
      <label>Tipo<select name="tipo"><option value="efectivo" ${f?.tipo !== 'digital' ? 'selected' : ''}>Efectivo</option><option value="digital" ${f?.tipo === 'digital' ? 'selected' : ''}>Banco / digital</option></select></label>
      ${f ? '' : '<label>Plata que ya tiene hoy <small class="muted">(opcional · cuenta como plata de antes del sistema)</small><input name="inicial" type="number" step="any" min="0" placeholder="0"></label>'}
    </form>`,
    footer: `${f ? '<button class="btn ghost danger-txt" data-arch>Quitar fondo</button>' : ''}<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>Guardar</button>`,
    onMount(el, close) {
      const form = el.querySelector('#ff');
      el.querySelector('[data-save]').onclick = (e) => busy(e.currentTarget, async () => {
        if (!form.reportValidity()) return;
        const d = Object.fromEntries(new FormData(form));
        const row = { nombre: d.nombre.trim(), tipo: d.tipo };
        if (f) await update('fondos', f.id, row);
        else {
          const [nuevo] = await insert('fondos', { ...row, orden: all('fondos').length + 1 });
          if (toNum(d.inicial) > 0) await insert('fondo_movs', { fecha: hoy(), fondo_id: nuevo.id, monto: round2(toNum(d.inicial)), motivo: 'Saldo inicial', vendedor: vendedorActual() || null });
        }
        toast('Fondo guardado ✓'); close(); ctx.refresh();
      });
      el.querySelector('[data-arch]')?.addEventListener('click', async () => {
        const s = saldo(f.id);
        if (!await confirmar(s ? `El fondo todavía tiene ${money(s)}. Si lo quitás deja de aparecer (sus movimientos se conservan). ¿Quitarlo?` : '¿Quitar este fondo? Sus movimientos se conservan.', { danger: true, ok: 'Quitar' })) return;
        await busy(null, () => update('fondos', f.id, { activo: false })); close(); ctx.refresh();
      });
    },
  });
}

// Sacar (pagar algo), poner o pasar plata entre fondos.
function modalMovimiento(tipo, pre, ctx) {
  const fondos = fondosActivos();
  const opts = (sel) => fondos.map((f) => `<option value="${f.id}" ${f.id === sel ? 'selected' : ''}>${esc(f.nombre)} · ${money(saldo(f.id))}</option>`).join('');
  const fijos = all('gastos_fijos').filter((g) => g.activo !== false);
  const titulo = { sacar: 'Sacar plata de un fondo', poner: 'Poner plata en un fondo', pasar: 'Pasar plata entre fondos' }[tipo];
  modal({
    title: titulo,
    body: `<form id="fm" class="form-grid">
      ${tipo === 'pasar' ? `<label>Desde<select name="fondo">${opts(pre.fondo)}</select></label>
        <label>Hacia<select name="hacia">${opts(fondos.find((f) => f.id !== pre.fondo)?.id)}</select></label>`
      : `<label class="span2">Fondo<select name="fondo">${opts(pre.fondo || fondos[0]?.id)}</select></label>`}
      ${tipo === 'poner' ? `<label class="span2">¿De dónde es esta plata?<select name="origen">
        <option value="antes" ${pre.origen !== 'nuevo' ? 'selected' : ''}>Plata de antes del sistema (lo que ya tenía guardado)</option>
        <option value="nuevo" ${pre.origen === 'nuevo' ? 'selected' : ''}>Plata nueva de este mes</option></select>
        <small class="muted">La plata de antes suma al saldo del fondo, pero no cuenta como ahorro del mes.</small></label>` : ''}
      ${tipo === 'sacar' ? `<label>Motivo<select name="motivo">${MOTIVOS_SALIDA.map((m) => `<option ${m === (pre.motivo || 'Pago a proveedor') ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
        <label data-si="Gasto fijo">¿Cuál?<select name="gasto_fijo_id"><option value="">—</option>${fijos.map((g) => `<option value="${g.id}" ${g.id === pre.gasto ? 'selected' : ''}>${esc(g.nombre)}</option>`).join('')}</select></label>
        <label data-si="Pago a proveedor">Proveedor<select name="proveedor_id"><option value="">—</option>${all('proveedores').map((p) => `<option value="${p.id}">${esc(p.nombre)}</option>`).join('')}</select></label>` : ''}
      <label>Monto<input name="monto" type="number" step="any" min="0" inputmode="decimal" required value="${pre.monto || ''}" class="input-big"></label>
      <label>Fecha<input name="fecha" type="date" value="${pre.fecha || hoy()}" max="${hoy()}"></label>
      <label class="span2">Detalle <small class="muted">(opcional)</small><input name="detalle" maxlength="120" value="${esc(pre.detalle || '')}" placeholder="${tipo === 'sacar' ? 'Ej: luz de noviembre' : ''}"></label>
    </form>`,
    footer: '<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>Guardar</button>',
    onMount(el, close) {
      const form = el.querySelector('#fm');
      const ver = () => form.querySelectorAll('[data-si]').forEach((l) => { l.hidden = form.motivo?.value !== l.dataset.si; });
      if (form.motivo) { form.motivo.onchange = ver; ver(); }
      if (form.gasto_fijo_id) form.gasto_fijo_id.onchange = () => {
        const g = byId('gastos_fijos', form.gasto_fijo_id.value); if (!g) return;
        if (!form.monto.value) form.monto.value = g.monto; if (!form.detalle.value) form.detalle.value = g.nombre;
      };
      el.querySelector('[data-save]').onclick = (e) => busy(e.currentTarget, async () => {
        if (!form.reportValidity()) return;
        const d = Object.fromEntries(new FormData(form));
        const monto = round2(toNum(d.monto)); if (monto <= 0) return toast('Ingresá un monto', 'err');
        const base = { fecha: d.fecha || hoy(), detalle: d.detalle.trim(), vendedor: vendedorActual() || null };
        if (tipo === 'pasar') {
          if (d.fondo === d.hacia) return toast('Elegí dos fondos distintos', 'err');
          const ref = 'pase:' + uid();
          await insert('fondo_movs', [
            { ...base, fondo_id: d.fondo, monto: -monto, motivo: `Pase a ${fondoNombre(d.hacia)}`, ref },
            { ...base, fondo_id: d.hacia, monto, motivo: `Pase desde ${fondoNombre(d.fondo)}`, ref },
          ]);
          toast(`Pasaste ${money(monto)} a ${fondoNombre(d.hacia)} ✓`);
        } else if (tipo === 'poner') {
          await insert('fondo_movs', { ...base, fondo_id: d.fondo, monto, motivo: d.origen === 'antes' ? DE_ANTES : 'Ingreso' });
          toast(`${money(monto)} puestos en ${fondoNombre(d.fondo)} ✓`);
        } else {
          const s = saldo(d.fondo);
          if (monto > s && !await confirmar(`${fondoNombre(d.fondo)} tiene ${money(s)} y vas a sacar ${money(monto)}: queda en negativo. ¿Seguir igual?`, { ok: 'Sí, sacar' })) return;
          await insert('fondo_movs', { ...base, fondo_id: d.fondo, monto: -monto, motivo: d.motivo,
            gasto_fijo_id: d.motivo === 'Gasto fijo' ? (d.gasto_fijo_id || null) : null, proveedor_id: d.motivo === 'Pago a proveedor' ? (d.proveedor_id || null) : null });
          toast(`Sacaste ${money(monto)} de ${fondoNombre(d.fondo)} ✓`);
        }
        close(); ctx.refresh();
      });
    },
  });
}

// ================= CIERRE DE MES =================
function renderMes(el, ctx) {
  if (sinFondos()) { el.innerHTML = avisoMigracion(); return; }
  const desde = st.mes + '-01'; const hasta = endOfMonth(desde);
  const enMes = (r) => r.fecha >= desde && r.fecha <= hasta;
  const ventas = all('ventas').filter(enMes);
  const gan = gananciaBruta(ventas);
  const fijos = all('gastos_fijos').filter((g) => g.activo !== false).sort((a, b) => (a.dia || 99) - (b.dia || 99) || a.nombre.localeCompare(b.nombre));
  const salidas = all('fondo_movs').filter((m) => enMes(m) && +m.monto < 0 && !m.ref?.startsWith('pase:'));
  const egresos = all('egresos').filter(enMes);
  const pagadoDe = (g) => -sum(salidas.filter((m) => m.gasto_fijo_id === g.id));
  // cada gasto fijo cuenta lo que se pagó; si todavía no se pagó, lo previsto
  const filasFijos = fijos.map((g) => { const pag = round2(pagadoDe(g)); return { g, pag, cuenta: pag > 0 ? pag : +g.monto, falta: round2(Math.max(+g.monto - pag, 0)) }; });
  const totFijos = round2(sum(filasFijos, 'cuenta'));

  // otros gastos que bajan la ganancia
  const otros = new Map();
  const sumar = (k, v) => otros.set(k, round2((otros.get(k) || 0) + v));
  salidas.forEach((m) => { if (MOTIVOS_RESTAN.includes(m.motivo) || (m.motivo === 'Gasto fijo' && !m.gasto_fijo_id)) sumar(m.motivo === 'Gasto fijo' ? 'Otro gasto' : m.motivo, -m.monto); });
  egresos.forEach((e) => { if (!/proveedor|retiro/i.test(e.tipo || '')) sumar(e.tipo || 'Otros', +e.monto); });
  const totOtros = round2([...otros.values()].reduce((a, v) => a + v, 0));
  // informativo (no resta: la mercadería ya está en el costo y el retiro es del dueño)
  const pagosProv = round2(-sum(salidas.filter((m) => m.motivo === 'Pago a proveedor')) + sum(egresos.filter((e) => /proveedor/i.test(e.tipo || ''))));
  const retiros = round2(-sum(salidas.filter((m) => m.motivo === 'Retiro del dueño')) + sum(egresos.filter((e) => /retiro/i.test(e.tipo || ''))));
  const resultado = round2(gan.ganancia - totFijos - totOtros);
  const movsMes = all('fondo_movs').filter((m) => enMes(m) && !m.ref?.startsWith('pase:'));
  const entroF = round2(sum(movsMes.filter((m) => +m.monto > 0 && m.motivo !== DE_ANTES)));
  const salioF = round2(-sum(movsMes.filter((m) => +m.monto < 0)));
  const antesMes = round2(sum(movsMes.filter((m) => m.motivo === DE_ANTES)));
  const [y, mm] = st.mes.split('-');
  const hoyDia = +hoy().slice(8, 10); const esEsteMes = st.mes === hoy().slice(0, 7);

  el.innerHTML = `
  <div class="toolbar"><label class="inline">Mes <input type="month" id="mes" value="${st.mes}" max="${hoy().slice(0, 7)}"></label>
    <span class="muted">${MESES[+mm - 1]} de ${y}</span></div>
  <div class="kpis">
    <div class="kpi"><span>Ventas del mes</span><b>${money(sum(ventas))}</b><small>${new Set(ventas.map((v) => v.fecha)).size} días con ventas</small></div>
    <div class="kpi"><span>Ganancia bruta</span><b class="ok-txt">${money(gan.ganancia)}</b><small>${gan.sinCosto > 0 ? `sin contar ${money(gan.sinCosto)} vendidos por categoría` : 'precio − costo de lo vendido'}</small></div>
    <div class="kpi"><span>Gastos fijos + otros gastos</span><b class="neg">− ${money(totFijos + totOtros)}</b><small>fijos ${money(totFijos)} · otros ${money(totOtros)}</small></div>
    <div class="kpi"><span>Movimiento de los fondos</span><b class="${entroF - salioF < 0 ? 'neg' : ''}">${money(entroF - salioF)}</b><small>entró ${money(entroF)} · salió ${money(salioF)} · sin contar plata de antes${antesMes ? ` (${money(antesMes)})` : ''}</small></div>
    <div class="kpi ${resultado < 0 ? 'kpi-bad' : 'kpi-ok'}"><span>Resultado del mes</span><b class="${resultado < 0 ? 'neg' : 'ok-txt'}">${money(resultado)}</b><small>ganancia bruta − gastos</small></div>
  </div>

  <div class="grid-2">
  <section class="card">
    <div class="card-head"><h3>Gastos fijos del mes</h3><button class="btn small" id="nuevo-fijo"><i data-ic="plus"></i>Agregar</button></div>
    <p class="muted small-text">Alquiler, luz, internet, sueldos, monotributo… Se descuentan en el resultado del mes. Con <b>Pagar</b> se saca la plata del fondo que elijas.</p>
    ${filasFijos.length ? `<div class="table-wrap"><table class="table compact"><thead><tr><th>Gasto</th><th class="r">Previsto</th><th class="r">Pagado</th><th></th></tr></thead><tbody>
      ${filasFijos.map(({ g, pag, falta }) => {
        const vencido = esEsteMes && g.dia && g.dia < hoyDia && falta > 0;
        return `<tr><td><b>${esc(g.nombre)}</b>${g.dia ? `<br><small class="${vencido ? 'error' : 'muted'}">vence el día ${g.dia}${vencido ? ' · vencido' : ''}</small>` : ''}</td>
        <td class="r">${money(g.monto)}</td>
        <td class="r">${pag > 0 ? `<span class="badge ${falta > 0 ? 'warn' : 'ok'}">${money(pag)}</span>` : '<span class="badge">sin pagar</span>'}</td>
        <td class="nowrap r">${falta > 0 ? `<button class="btn small primary" data-pagar="${g.id}">Pagar</button>` : ''}<button class="icon-btn" data-edfijo="${g.id}" title="Editar"><i data-ic="edit"></i></button></td></tr>`;
      }).join('')}</tbody>
      <tfoot><tr><th>Total</th><th class="r">${money(sum(fijos))}</th><th class="r">${money(sum(filasFijos, 'pag'))}</th><th></th></tr></tfoot></table></div>`
      : '<p class="muted">Todavía no cargaste gastos fijos.</p>'}
  </section>

  <section class="card">
    <div class="card-head"><h3>Otros gastos del mes</h3></div>
    ${otros.size ? `<table class="table compact"><tbody>${[...otros.entries()].map(([k, v]) => `<tr><td>${esc(k)}</td><td class="r">${money(v)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><th>Total</th><th class="r">${money(totOtros)}</th></tr></tfoot></table>` : '<p class="muted">Sin otros gastos este mes.</p>'}
    <h4 class="mt">No se restan del resultado</h4>
    <table class="table compact"><tbody>
      <tr><td>Pagos a proveedores <small class="muted">(la mercadería ya está en el costo)</small></td><td class="r">${money(pagosProv)}</td></tr>
      <tr><td>Retiros del dueño</td><td class="r">${money(retiros)}</td></tr>
    </tbody></table>
  </section>
  </div>`;

  el.querySelector('#mes').onchange = (e) => { st.mes = e.target.value || hoy().slice(0, 7); ctx.refresh(); };
  el.querySelector('#nuevo-fijo').onclick = () => editarFijo(null, ctx);
  el.querySelectorAll('[data-edfijo]').forEach((b) => (b.onclick = () => editarFijo(byId('gastos_fijos', b.dataset.edfijo), ctx)));
  el.querySelectorAll('[data-pagar]').forEach((b) => (b.onclick = () => {
    const fila = filasFijos.find((x) => x.g.id === b.dataset.pagar);
    if (!fondosActivos().length) { toast('Primero creá un fondo en la pestaña Fondos', 'err'); return; }
    modalMovimiento('sacar', { motivo: 'Gasto fijo', gasto: fila.g.id, monto: fila.falta, detalle: fila.g.nombre, fecha: esEsteMes ? hoy() : hasta }, ctx);
  }));
}

function editarFijo(g, ctx) {
  modal({
    title: g ? 'Editar gasto fijo' : 'Nuevo gasto fijo',
    body: `<form id="fg" class="form-grid">
      <label class="span2">Nombre<input name="nombre" required maxlength="60" value="${esc(g?.nombre || '')}" placeholder="Ej: Alquiler, Luz, Internet"></label>
      <label>Monto por mes<input name="monto" type="number" step="any" min="0" required value="${g?.monto ?? ''}"></label>
      <label>Día que vence <small class="muted">(opcional)</small><input name="dia" type="number" min="1" max="31" step="1" value="${g?.dia ?? ''}"></label>
    </form>`,
    footer: `${g ? '<button class="btn ghost danger-txt" data-del>Quitar</button>' : ''}<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>Guardar</button>`,
    onMount(el, close) {
      const form = el.querySelector('#fg');
      el.querySelector('[data-save]').onclick = (e) => busy(e.currentTarget, async () => {
        if (!form.reportValidity()) return;
        const d = Object.fromEntries(new FormData(form));
        const row = { nombre: d.nombre.trim(), monto: round2(toNum(d.monto)), dia: d.dia ? Math.min(Math.max(parseInt(d.dia, 10), 1), 31) : null };
        if (g) await update('gastos_fijos', g.id, row); else await insert('gastos_fijos', row);
        toast('Gasto fijo guardado ✓'); close(); ctx.refresh();
      });
      el.querySelector('[data-del]')?.addEventListener('click', async () => {
        if (!await confirmar('¿Quitar este gasto fijo? Deja de contarse desde ahora (los pagos hechos se conservan).', { danger: true, ok: 'Quitar' })) return;
        await busy(null, () => update('gastos_fijos', g.id, { activo: false })); close(); ctx.refresh();
      });
    },
  });
}

function calcPendientes() {
  let n = 0; let valor = 0;
  for (const [id, v] of Object.entries(st.pend)) {
    const p = byId('productos', id); if (!p || v === '') continue;
    const vendidos = st.modo === 'vendidos' ? toNum(v) : Math.max(+p.stock - toNum(v), 0);
    if (vendidos > 0) { n++; valor += vendidos * +p.precio; }
  }
  return { n, valor, txt: n ? `${n} producto(s) · ${money(valor)} a precio de venta` : '' };
}

async function descontar(btn, ctx) {
  const items = [];
  // en modo conteo se compara contra el stock real del servidor (otro dispositivo pudo vender)
  const reales = st.modo === 'vendidos' ? null : await stockActual(Object.keys(st.pend).filter((id) => st.pend[id] !== ''));
  for (const [id, v] of Object.entries(st.pend)) {
    const p = byId('productos', id); if (!p || v === '') continue;
    const n = toNum(v);
    if (st.modo === 'vendidos') { if (n > 0) items.push({ producto_id: id, cantidad: -n, tipo: 'venta' }); }
    else {
      const diff = round2(n - (reales.get(id) ?? +p.stock));
      if (diff < 0) items.push({ producto_id: id, cantidad: diff, tipo: 'venta', nota: 'Conteo de cierre' });
      if (diff > 0) items.push({ producto_id: id, cantidad: diff, tipo: 'ajuste', nota: 'Conteo de cierre (sobrante)' });
    }
  }
  if (!items.length) return toast('No cargaste ninguna cantidad', 'err');
  await busy(btn, async () => {
    await moverStock(items, { fecha: st.fecha, nota: 'Cierre del día', ref: 'cierre-' + st.fecha });
    st.pend = {};
    toast(`Stock actualizado (${items.length} productos) ✓`);
    ctx.refresh();
  });
}

function modalDescontados(movs, ctx) {
  modal({
    title: 'Productos descontados este día', wide: true,
    body: `<table class="table compact"><thead><tr><th>Producto</th><th class="r">Unidades</th><th class="r">Importe</th></tr></thead><tbody>
      ${movs.map((m) => `<tr><td>${esc(byId('productos', m.producto_id)?.nombre || '—')}<br><small class="muted">${esc(m.nota || '')}</small></td>
      <td class="r">${num(-m.cantidad)}</td><td class="r">${money(-m.cantidad * m.precio_unit)}</td></tr>`).join('')}</tbody></table>`,
    footer: `<button class="btn danger" data-undo>Deshacer descuento del cierre</button><button class="btn" data-close>Cerrar</button>`,
    onMount(el, close) {
      el.querySelector('[data-undo]').onclick = async () => {
        if (!await confirmar('Se devuelve al stock todo lo descontado en el cierre de este día (no afecta ventas por producto). ¿Continuar?', { danger: true })) return;
        await busy(null, () => anularMovimientos('cierre-' + st.fecha));
        toast('Descuento deshecho'); close(); ctx.refresh();
      };
    },
  });
}

function modalTotales(ctx) {
  const medios = store.ajustes.medios;
  const cats = categoriasOrden();
  modal({
    title: 'Cargar totales del día por categoría', wide: true,
    body: `<p class="muted small-text">Escribí cuánto se vendió de cada categoría en cada forma de pago. Se suma a lo que ya esté cargado.</p>
    <div class="table-wrap"><table class="table compact grid-input"><thead><tr><th></th>${medios.map((m) => `<th>${esc(m)}</th>`).join('')}</tr></thead>
    <tbody>${cats.map((c) => `<tr><td><i class="dot" style="background:${esc(c.color)}"></i>${esc(c.nombre)}</td>
      ${medios.map((m, mi) => `<td><input type="number" step="any" min="0" data-c="${c.id}" data-m="${mi}" placeholder="0"></td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <div class="total-row"><span>Total a cargar</span><b id="tt">$ 0</b></div>`,
    footer: '<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>Guardar</button>',
    onMount(el, close) {
      const inputs = [...el.querySelectorAll('input[data-c]')];
      el.oninput = () => { el.querySelector('#tt').textContent = money(inputs.reduce((a, i) => a + toNum(i.value), 0)); };
      el.querySelector('[data-save]').onclick = (e) => busy(e.currentTarget, async () => {
        const rows = inputs.filter((i) => toNum(i.value) > 0).map((i) => ({
          fecha: st.fecha, categoria_id: i.dataset.c, medio_pago: medios[+i.dataset.m], monto: toNum(i.value), nota: 'Carga de cierre', vendedor: vendedorActual(st.fecha) || null,
        }));
        if (!rows.length) return toast('No cargaste ningún importe', 'err');
        await insert('ventas', rows);
        toast('Totales cargados ✓'); close(); ctx.refresh();
      });
    },
  });
}

