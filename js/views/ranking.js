// Ranking semanal: qué productos dejan más ganancia, cuáles se venden más,
// cuáles se están por acabar y cuáles están parados.
import { all, byId, productosActivos, catNombre, catColor, categoriasOrden } from '../store.js';
import { esc, money, num, pct, hoy, addDays, startOfWeek, fmtShort, daysBetween, hBars, DIAS, parseISO } from '../ui.js';

const st = { semana: null };
const DIAS_PARADO = 14;

// Totales por producto entre dos fechas (con lo descontado del stock como venta).
export function porProducto(desde, hasta) {
  const m = new Map();
  for (const x of all('movimientos')) {
    if (x.tipo !== 'venta' || x.fecha < desde || x.fecha > hasta || !byId('productos', x.producto_id)) continue;
    const r = m.get(x.producto_id) || { id: x.producto_id, u: 0, imp: 0, gan: 0 };
    const u = -x.cantidad; r.u += u; r.imp += u * (+x.precio_unit || 0); r.gan += u * ((+x.precio_unit || 0) - (+x.costo_unit || 0));
    m.set(x.producto_id, r);
  }
  return [...m.values()];
}
export const topGanancia = (desde, hasta, n = 3) => porProducto(desde, hasta).sort((a, b) => b.gan - a.gan).slice(0, n);

const delta = (a, b) => {
  if (!b) return '<small class="muted">sin datos de la semana anterior</small>';
  const d = ((a - b) / Math.abs(b)) * 100;
  return `<small class="${d >= 0 ? 'pos' : 'neg'}">${d >= 0 ? '▲' : '▼'} ${pct(Math.abs(d))} vs. semana anterior</small>`;
};

export function render(el, ctx) {
  const h = hoy();
  const actual = startOfWeek(h);
  if (!st.semana || st.semana > actual) st.semana = actual;
  const desde = st.semana; const hasta = addDays(desde, 6);
  const esActual = desde === actual;
  const dias = esActual ? daysBetween(desde, h) + 1 : 7;
  const pDesde = addDays(desde, -7); const pHasta = addDays(desde, -1);

  const rows = porProducto(desde, hasta);
  const prev = porProducto(pDesde, pHasta);
  const tot = (arr, k) => arr.reduce((a, r) => a + r[k], 0);
  const gan = tot(rows, 'gan'); const imp = tot(rows, 'imp'); const u = tot(rows, 'u');
  const ventasSem = all('ventas').filter((v) => v.fecha >= desde && v.fecha <= hasta).reduce((a, v) => a + +v.monto, 0);
  const sinDetalle = Math.max(ventasSem - imp, 0);

  const rankPrev = new Map([...prev].sort((a, b) => b.gan - a.gan).map((r, i) => [r.id, i + 1]));
  const porGan = [...rows].sort((a, b) => b.gan - a.gan).slice(0, 10);
  const porU = [...rows].sort((a, b) => b.u - a.u).slice(0, 10);
  const maxGan = Math.max(...porGan.map((r) => r.gan), 1);
  const maxU = Math.max(...porU.map((r) => r.u), 1);

  // por categoría (ganancia)
  const cats = categoriasOrden().map((c) => ({ label: c.nombre, color: c.color, value: rows.filter((r) => byId('productos', r.id).categoria_id === c.id).reduce((a, r) => a + r.gan, 0) })).filter((c) => c.value > 0)
    .sort((a, b) => b.value - a.value);

  // mejor día
  const porDia = []; for (let i = 0; i < dias; i++) { const f = addDays(desde, i); porDia.push({ f, v: all('ventas').filter((v) => v.fecha === f).reduce((a, v) => a + +v.monto, 0) }); }
  const mejor = porDia.reduce((a, b) => (b.v > a.v ? b : a), { v: 0 });

  // se están por acabar: al ritmo de esta semana no llegan a 7 días
  const porAcabar = rows.map((r) => { const p = byId('productos', r.id); const ritmo = r.u / dias; return { p, ritmo, dur: ritmo > 0 ? +p.stock / ritmo : Infinity }; })
    .filter((x) => x.p.activo !== false && x.dur < 7).sort((a, b) => a.dur - b.dur).slice(0, 12);

  // parados: con stock y sin ventas en los últimos 14 días
  const ultVenta = new Map();
  for (const x of all('movimientos')) if (x.tipo === 'venta' && (!ultVenta.has(x.producto_id) || x.fecha > ultVenta.get(x.producto_id))) ultVenta.set(x.producto_id, x.fecha);
  const corte = addDays(h, -DIAS_PARADO);
  const parados = productosActivos().filter((p) => +p.stock > 0 && (ultVenta.get(p.id) || '') < corte && (p.created_at || '').slice(0, 10) < corte)
    .map((p) => ({ p, plata: +p.stock * (+p.costo || 0), ult: ultVenta.get(p.id) })).sort((a, b) => b.plata - a.plata);
  const plataParada = parados.reduce((a, x) => a + x.plata, 0);

  const flecha = (r, i) => {
    const ant = rankPrev.get(r.id);
    if (!ant) return '<span class="rk-mov nuevo" title="No estaba la semana anterior">nuevo</span>';
    if (ant === i + 1) return '<span class="rk-mov igual" title="Mismo puesto">=</span>';
    return ant > i + 1 ? `<span class="rk-mov sube" title="Estaba ${ant}°">▲${ant - i - 1}</span>` : `<span class="rk-mov baja" title="Estaba ${ant}°">▼${i + 1 - ant}</span>`;
  };
  const fila = (r, i, val, max, txt) => { const p = byId('productos', r.id); return `<li class="rk-item">
    <span class="rk-pos">${i + 1}</span>
    <div class="rk-main"><div class="rk-top"><b>${esc(p.nombre)}</b>${txt}</div>
      <div class="rk-bar"><i style="width:${Math.max(4, (val / max) * 100)}%;background:${esc(catColor(p.categoria_id))}"></i></div>
      <small class="muted">${esc(catNombre(p.categoria_id))} · ${num(r.u)} u · vendido ${money(r.imp)}</small></div></li>`; };

  el.innerHTML = `
  <div class="toolbar">
    <div class="week-nav">
      <button class="btn small ghost" id="ant" aria-label="Semana anterior">◀</button>
      <b>Semana del ${fmtShort(desde)} al ${fmtShort(hasta)}</b>
      <button class="btn small ghost" id="sig" ${esActual ? 'disabled' : ''} aria-label="Semana siguiente">▶</button>
      ${esActual ? '<span class="badge">en curso</span>' : '<button class="btn small" id="hoy">Esta semana</button>'}
    </div>
  </div>
  <div class="kpis">
    <div class="kpi"><span>Ganancia de la semana</span><b>${money(gan)}</b>${delta(gan, tot(prev, 'gan'))}</div>
    <div class="kpi"><span>Vendido (con detalle de producto)</span><b>${money(imp)}</b><small>${num(u)} unidad${u === 1 ? "" : "es"} · margen ${pct(imp ? (gan / imp) * 100 : 0)}</small></div>
    <div class="kpi"><span>Mejor día</span><b>${mejor.f ? DIAS[parseISO(mejor.f).getDay()] : '—'}</b><small>${mejor.f ? money(mejor.v) : 'sin ventas'}</small></div>
    <div class="kpi"><span>Plata parada</span><b class="${plataParada ? 'neg' : ''}">${money(plataParada)}</b><small>${parados.length} productos sin ventas en ${DIAS_PARADO} días</small></div>
  </div>
  ${sinDetalle > 1 ? `<p class="info small-text">${money(sinDetalle)} de ventas de esta semana se cargaron solo por categoría (sin producto) y no entran en el ranking. Escaneando o descontando en el cierre, el ranking es más preciso.</p>` : ''}

  <div class="grid-2">
    <section class="card"><h3><i data-ic="ranking"></i>Los que más ganancia dejan</h3>
      <p class="muted small-text">Ganancia = (precio de venta − costo) × unidades. La flecha compara con el puesto de la semana anterior.</p>
      ${porGan.length ? `<ol class="rk-list">${porGan.map((r, i) => fila(r, i, r.gan, maxGan, `<span class="rk-val">${money(r.gan)} ${flecha(r, i)}</span>`)).join('')}</ol>` : '<p class="muted">Sin ventas por producto esta semana.</p>'}
    </section>
    <section class="card"><h3>Los más vendidos</h3>
      <p class="muted small-text">Por unidades. Son los que nunca pueden faltar.</p>
      ${porU.length ? `<ol class="rk-list">${porU.map((r, i) => fila(r, i, r.u, maxU, `<span class="rk-val">${num(r.u)} u</span>`)).join('')}</ol>` : '<p class="muted">Sin ventas por producto esta semana.</p>'}
    </section>
  </div>

  <div class="grid-2">
    <section class="card"><div class="card-head"><h3><i data-ic="alert"></i>Se están por acabar <span class="badge warn">${porAcabar.length}</span></h3><a class="btn small" href="#/pedidos">Armar pedido</a></div>
      <p class="muted small-text">Al ritmo de venta de esta semana, el stock no llega a 7 días.</p>
      ${porAcabar.length ? `<table class="table compact"><thead><tr><th>Producto</th><th class="r">Stock</th><th class="r">Vende por día</th><th class="r">Alcanza</th></tr></thead><tbody>
        ${porAcabar.map(({ p, ritmo, dur }) => `<tr><td>${esc(p.nombre)}</td><td class="r">${num(p.stock)}</td><td class="r">${num(ritmo, 1)}</td>
          <td class="r"><span class="badge ${dur < 2 ? 'danger' : 'warn'}">${+p.stock <= 0 ? 'agotado' : dur < 1 ? 'hoy' : `~${Math.floor(dur)} día${Math.floor(dur) === 1 ? '' : 's'}`}</span></td></tr>`).join('')}</tbody></table>`
        : '<p class="muted">Nada en riesgo con el ritmo actual.</p>'}
    </section>
    <section class="card"><h3>Ganancia por categoría</h3>${cats.length ? hBars(cats) : '<p class="muted">Sin datos.</p>'}</section>
  </div>

  <section class="card"><h3>Productos parados <span class="badge">${parados.length}</span></h3>
    <p class="muted small-text">Tienen stock pero no se vendieron en los últimos ${DIAS_PARADO} días. Ordenados por la plata que tenés invertida: evaluá promo, ponerlos más a la vista o no reponer.</p>
    ${parados.length ? `<div class="table-wrap"><table class="table compact"><thead><tr><th>Producto</th><th class="r">Stock</th><th class="r">Plata parada</th><th class="r">Última venta</th></tr></thead><tbody>
      ${parados.slice(0, 40).map(({ p, plata, ult }) => `<tr><td>${esc(p.nombre)}<br><small class="muted">${esc(catNombre(p.categoria_id))}</small></td><td class="r">${num(p.stock)}</td>
        <td class="r">${money(plata)}</td><td class="r muted">${ult ? `hace ${daysBetween(ult, h)} días` : 'nunca registrada'}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="muted">Todo lo que tiene stock se vendió en las últimas dos semanas.</p>'}
  </section>`;

  el.querySelector('#ant').onclick = () => { st.semana = addDays(desde, -7); ctx.refresh(); };
  el.querySelector('#sig').onclick = () => { st.semana = addDays(desde, 7); ctx.refresh(); };
  el.querySelector('#hoy')?.addEventListener('click', () => { st.semana = actual; ctx.refresh(); });
}
