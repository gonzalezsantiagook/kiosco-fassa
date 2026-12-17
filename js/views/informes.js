import { all, store, byId, catDeVenta, categoriasOrden, productosActivos, catNombre, catColor, esEfectivo } from '../store.js';
import { mediosVenta, totalAdeudado, deudores, fiadoDisponible } from '../fiado.js';
import { esc, money, num, pct, hoy, addDays, startOfWeek, startOfMonth, endOfMonth, daysBetween, fmtDate, fmtShort, parseISO,
  DIAS, MESES, barChart, hBars, downloadCSV, round2 } from '../ui.js';

const st = { periodo: 'mes', desde: null, hasta: null, orden: 'importe' };
const sum = (arr, k = 'monto') => arr.reduce((a, r) => a + (+r[k] || 0), 0);

function rango() {
  const h = hoy();
  switch (st.periodo) {
    case 'hoy': return [h, h];
    case 'ayer': return [addDays(h, -1), addDays(h, -1)];
    case 'semana': return [startOfWeek(h), h];
    case 'semana_ant': return [addDays(startOfWeek(h), -7), addDays(startOfWeek(h), -1)];
    case 'mes': return [startOfMonth(h), h];
    case 'mes_ant': { const f = addDays(startOfMonth(h), -1); return [startOfMonth(f), endOfMonth(f)]; }
    case '30': return [addDays(h, -29), h];
    default: return [st.desde || startOfMonth(h), st.hasta || h];
  }
}

const delta = (a, b) => {
  if (!b) return '';
  const d = ((a - b) / b) * 100;
  return `<small class="${d >= 0 ? 'pos' : 'neg'}">${d >= 0 ? '▲' : '▼'} ${pct(Math.abs(d))} vs. período anterior</small>`;
};

export function render(el, ctx) {
  const [desde, hasta] = rango();
  const nDias = daysBetween(desde, hasta) + 1;
  const pDesde = addDays(desde, -nDias); const pHasta = addDays(desde, -1);
  const inR = (r) => r.fecha >= desde && r.fecha <= hasta;
  const inP = (r) => r.fecha >= pDesde && r.fecha <= pHasta;

  const ventas = all('ventas').filter(inR);
  const ventasP = all('ventas').filter(inP);
  const egresos = all('egresos').filter(inR);
  const movs = all('movimientos').filter((m) => m.tipo === 'venta' && inR(m));
  const mermas = all('movimientos').filter((m) => m.tipo === 'merma' && inR(m));
  const total = sum(ventas); const totalP = sum(ventasP);
  const diasConVenta = new Set(ventas.map((v) => v.fecha)).size || 1;

  // Productos
  const porProd = new Map();
  for (const m of movs) {
    const r = porProd.get(m.producto_id) || { id: m.producto_id, u: 0, imp: 0, cost: 0 };
    r.u += -m.cantidad; r.imp += -m.cantidad * (+m.precio_unit || 0); r.cost += -m.cantidad * (+m.costo_unit || 0);
    porProd.set(m.producto_id, r);
  }
  const prodRows = [...porProd.values()].filter((r) => byId('productos', r.id));
  const impProd = prodRows.reduce((a, r) => a + r.imp, 0);
  const costProd = prodRows.reduce((a, r) => a + r.cost, 0);
  const ganProd = impProd - costProd;
  prodRows.sort((a, b) => (st.orden === 'unidades' ? b.u - a.u : st.orden === 'ganancia' ? (b.imp - b.cost) - (a.imp - a.cost) : b.imp - a.imp));
  const vendidos = new Set(prodRows.map((r) => r.id));
  const sinVenta = productosActivos().filter((p) => !vendidos.has(p.id) && +p.stock > 0);

  // Ventas por día / mes
  let serie = [];
  if (nDias <= 62) {
    for (let i = 0; i < nDias; i++) {
      const f = addDays(desde, i);
      serie.push({ label: fmtShort(f), tip: `${DIAS[parseISO(f).getDay()]} ${fmtShort(f)}`, value: sum(ventas.filter((v) => v.fecha === f)) });
    }
  } else {
    const meses = new Map();
    ventas.forEach((v) => meses.set(v.fecha.slice(0, 7), (meses.get(v.fecha.slice(0, 7)) || 0) + +v.monto));
    serie = [...meses.entries()].sort().map(([k, v]) => ({ label: `${MESES[+k.slice(5) - 1].slice(0, 3)} ${k.slice(2, 4)}`, value: v }));
  }

  // Por semana (si el rango tiene más de 7 días)
  const semanas = new Map();
  ventas.forEach((v) => { const w = startOfWeek(v.fecha); semanas.set(w, (semanas.get(w) || 0) + +v.monto); });

  // Promedio por día de la semana
  const dows = [1, 2, 3, 4, 5, 6, 0].map((d) => {
    const fechas = new Set(ventas.filter((v) => parseISO(v.fecha).getDay() === d).map((v) => v.fecha));
    const t = sum(ventas.filter((v) => parseISO(v.fecha).getDay() === d));
    return { label: DIAS[d], value: fechas.size ? t / fechas.size : 0 };
  });

  const cats = categoriasOrden().map((c) => ({ label: c.nombre, color: c.color, value: sum(ventas.filter((v) => catDeVenta(v) === c.id)) }));
  const sinCat = sum(ventas.filter((v) => !byId('categorias', catDeVenta(v))));
  if (sinCat) cats.push({ label: 'Sin categoría', value: sinCat });
  const vendMap = new Map(); ventas.forEach((v) => { const k = v.vendedor || 'Sin asignar'; vendMap.set(k, (vendMap.get(k) || 0) + +v.monto); });
  const vendRows = [...vendMap.entries()].sort((x, y) => y[1] - x[1]).map(([k, v]) => ({ label: k, value: v }));
  const diasVend = new Map(); ventas.forEach((v) => { const k = v.vendedor || 'Sin asignar'; if (!diasVend.has(k)) diasVend.set(k, new Set()); diasVend.get(k).add(v.fecha); });
  const medios = mediosVenta().map((m) => ({ label: m, value: sum(ventas.filter((v) => v.medio_pago === m)) }));
  const egTipos = new Map(); egresos.forEach((e) => egTipos.set(e.tipo, (egTipos.get(e.tipo) || 0) + +e.monto));
  const cierres = all('cierres').filter(inR);
  const difCaja = sum(cierres, 'diferencia');

  el.innerHTML = `
  <div class="toolbar">
    <div class="seg wrap">${[['hoy', 'Hoy'], ['ayer', 'Ayer'], ['semana', 'Esta semana'], ['semana_ant', 'Semana pasada'], ['mes', 'Este mes'], ['mes_ant', 'Mes pasado'], ['30', 'Últimos 30 días'], ['custom', 'Elegir fechas']]
      .map(([k, t]) => `<button data-p="${k}" class="${st.periodo === k ? 'on' : ''}">${t}</button>`).join('')}</div>
    ${st.periodo === 'custom' ? `<label class="inline">Desde <input type="date" id="desde" value="${desde}"></label><label class="inline">Hasta <input type="date" id="hasta" value="${hasta}"></label>` : ''}
  </div>
  <p class="muted">Período: <b>${fmtDate(desde)}</b> al <b>${fmtDate(hasta)}</b> (${nDias} días) · <a href="#/ranking">Ver el ranking semanal de productos →</a></p>

  <div class="kpis">
    <div class="kpi"><span>Ventas totales</span><b>${money(total)}</b>${delta(total, totalP)}</div>
    <div class="kpi"><span>Promedio por día</span><b>${money(total / diasConVenta)}</b><small>${diasConVenta} días con ventas</small></div>
    <div class="kpi"><span>Gastos y retiros</span><b>${money(sum(egresos))}</b><small>${egresos.length} movimientos</small></div>
    <div class="kpi"><span>Ventas − gastos</span><b class="${total - sum(egresos) < 0 ? 'neg' : ''}">${money(total - sum(egresos))}</b><small>flujo de caja del período</small></div>
    <div class="kpi"><span>Ganancia bruta estimada</span><b>${money(ganProd)}</b><small>margen ${pct(impProd ? (ganProd / impProd) * 100 : 0)} sobre lo descontado del stock</small></div>
    ${fiadoDisponible() ? `<div class="kpi"><span>Fiado a cobrar (hoy)</span><b class="${totalAdeudado() ? 'neg' : ''}">${money(totalAdeudado())}</b><small><a href="#/fiado">${deudores().length} clientes con deuda</a></small></div>` : ''}
    <div class="kpi"><span>Diferencias de caja</span><b class="${difCaja < 0 ? 'neg' : ''}">${money(difCaja)}</b><small>${cierres.length} cierres · mermas ${money(mermas.reduce((a, m) => a - m.cantidad * m.costo_unit, 0))}</small></div>
  </div>

  <section class="card">
    <div class="card-head"><h3>Ventas ${nDias <= 62 ? 'por día' : 'por mes'}</h3><button class="btn small ghost" id="csv-ventas"><i data-ic="download"></i>CSV</button></div>
    ${barChart(serie)}
  </section>

  <div class="grid-2">
    <section class="card"><h3>Por categoría</h3>${hBars(cats.filter((c) => c.value))}</section>
    <section class="card"><h3>Por forma de pago</h3>${hBars(medios.filter((m) => m.value))}</section>
  </div>
  <section class="card"><h3>Por vendedor</h3>
    <p class="muted small-text">Ventas registradas por cada persona que atendió en el período.</p>
    ${hBars(vendRows)}
    ${vendRows.length ? `<div class="vend-stats">${vendRows.map((r) => `<div><b>${esc(r.label)}</b><span>${diasVend.get(r.label)?.size || 0} días · promedio ${money(r.value / (diasVend.get(r.label)?.size || 1))} por día</span></div>`).join('')}</div>` : ''}
  </section>
  <div class="grid-2">
    <section class="card"><h3>Promedio por día de la semana</h3><p class="muted small-text">Sirve para saber qué días reforzar stock o personal.</p>${hBars(dows)}</section>
    <section class="card"><h3>${semanas.size > 1 ? 'Por semana' : 'Gastos por tipo'}</h3>
      ${semanas.size > 1 ? hBars([...semanas.entries()].sort().map(([w, v]) => ({ label: `Semana del ${fmtShort(w)}`, value: v })))
        : hBars([...egTipos.entries()].map(([k, v]) => ({ label: k, value: v })))}
      ${semanas.size > 1 && egTipos.size ? `<h4>Gastos por tipo</h4>${hBars([...egTipos.entries()].map(([k, v]) => ({ label: k, value: v })))}` : ''}
    </section>
  </div>

  <section class="card">
    <div class="card-head"><h3>Productos más vendidos</h3>
      <div class="row-end"><div class="seg">${[['importe', 'Por $'], ['unidades', 'Por unidades'], ['ganancia', 'Por ganancia']].map(([k, t]) => `<button data-o="${k}" class="${st.orden === k ? 'on' : ''}">${t}</button>`).join('')}</div>
      <button class="btn small ghost" id="csv-prod"><i data-ic="download"></i>CSV</button></div></div>
    <p class="muted small-text">Calculado con lo descontado del stock (cierres y ventas por producto). Total ${money(impProd)} · ${num(prodRows.reduce((a, r) => a + r.u, 0))} unidades.</p>
    ${prodRows.length ? `<div class="table-wrap"><table class="table compact">
      <thead><tr><th>#</th><th>Producto</th><th>Categoría</th><th class="r">Unidades</th><th class="r">Vendido</th><th class="r">% de ventas</th><th class="r">Ganancia</th><th class="r">Margen</th></tr></thead><tbody>
      ${prodRows.slice(0, 30).map((r, i) => { const p = byId('productos', r.id); return `<tr><td class="muted">${i + 1}</td><td>${esc(p.nombre)}</td>
        <td><i class="dot" style="background:${esc(catColor(p.categoria_id))}"></i>${esc(catNombre(p.categoria_id))}</td>
        <td class="r">${num(r.u)}</td><td class="r">${money(r.imp)}</td><td class="r">${pct(impProd ? (r.imp / impProd) * 100 : 0)}</td>
        <td class="r">${money(r.imp - r.cost)}</td><td class="r">${pct(r.imp ? ((r.imp - r.cost) / r.imp) * 100 : 0)}</td></tr>`; }).join('')}
      </tbody></table></div>` : '<p class="muted">No hay productos descontados en este período. Usá el paso 2 del cierre de caja o la venta por producto.</p>'}
  </section>

  <section class="card">
    <h3>Productos sin ventas en el período <span class="badge">${sinVenta.length}</span></h3>
    <p class="muted small-text">Tienen stock pero no se descontó ninguna unidad. Plata parada: evaluá promo o no reponer.</p>
    ${sinVenta.length ? `<div class="tags">${sinVenta.slice(0, 60).map((p) => `<span class="tag">${esc(p.nombre)} <small>(${num(p.stock)} · ${money(p.stock * p.costo)})</small></span>`).join('')}</div>` : '<p class="muted">Todos los productos con stock tuvieron movimiento.</p>'}
  </section>`;

  el.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => { st.periodo = b.dataset.p; if (b.dataset.p === 'custom') { st.desde = desde; st.hasta = hasta; } ctx.refresh(); }));
  el.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => { st.orden = b.dataset.o; ctx.refresh(); }));
  el.querySelector('#desde')?.addEventListener('change', (e) => { st.desde = e.target.value; ctx.refresh(); });
  el.querySelector('#hasta')?.addEventListener('change', (e) => { st.hasta = e.target.value; ctx.refresh(); });
  el.querySelector('#csv-ventas').onclick = () => downloadCSV(`ventas-${desde}-a-${hasta}.csv`, [
    ['Fecha', 'Categoría', 'Forma de pago', 'Importe', 'Producto', 'Cantidad', 'Vendedor', 'Nota'],
    ...ventas.sort((a, b) => a.fecha.localeCompare(b.fecha)).map((v) => [fmtDate(v.fecha), catNombre(catDeVenta(v)), v.medio_pago, v.monto,
      byId('productos', v.producto_id)?.nombre || '', v.cantidad || '', v.vendedor || '', v.nota || '']),
  ]);
  el.querySelector('#csv-prod').onclick = () => downloadCSV(`productos-${desde}-a-${hasta}.csv`, [
    ['Producto', 'Categoría', 'Unidades', 'Vendido', '% de ventas', 'Costo', 'Ganancia'],
    ...prodRows.map((r) => { const p = byId('productos', r.id); return [p.nombre, catNombre(p.categoria_id), r.u, round2(r.imp), round2(impProd ? (r.imp / impProd) * 100 : 0), round2(r.cost), round2(r.imp - r.cost)]; }),
  ]);
}

export { esEfectivo };
