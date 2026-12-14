import { all, store, productosActivos, stockBajo, byId, catNombre, esEfectivo } from '../store.js';
import { modalNuevoCodigo } from './stock.js';
import { totalAdeudado, deudores, fiadoDisponible } from '../fiado.js';
import { topGanancia } from './ranking.js';
import { esc, money, num, hoy, addDays, startOfWeek, startOfMonth, fmtShort, fmtDate, barChart, daysBetween, DIAS, parseISO } from '../ui.js';

const sum = (arr, k = 'monto') => arr.reduce((a, r) => a + (+r[k] || 0), 0);

export function render(el, ctx) {
  const h = hoy();
  const ventas = all('ventas');
  const vHoy = ventas.filter((v) => v.fecha === h);
  const vSem = ventas.filter((v) => v.fecha >= startOfWeek(h) && v.fecha <= h);
  const vMes = ventas.filter((v) => v.fecha >= startOfMonth(h) && v.fecha <= h);
  const egHoy = all('egresos').filter((e) => e.fecha === h);
  const cierreHoy = all('cierres').find((c) => c.fecha === h);
  const descontadoHoy = all('movimientos').some((m) => m.fecha === h && m.tipo === 'venta');

  const prods = productosActivos();
  const bajos = prods.filter(stockBajo).sort((a, b) => (a.stock - a.stock_minimo) - (b.stock - b.stock_minimo));
  const sinStock = bajos.filter((p) => +p.stock <= 0);
  const limite = addDays(h, +store.ajustes.dias_alerta_venc || 15);
  const lotes = all('lotes').filter((l) => l.estado === 'activo' && l.vencimiento <= limite)
    .sort((a, b) => a.vencimiento.localeCompare(b.vencimiento));

  // Mismo día de la semana pasada, para comparar
  const vSemPasada = sum(ventas.filter((v) => v.fecha === addDays(h, -7)));

  const dias = [];
  for (let i = 13; i >= 0; i--) {
    const f = addDays(h, -i);
    dias.push({ label: fmtShort(f), tip: `${DIAS[parseISO(f).getDay()]} ${fmtShort(f)}`, value: sum(ventas.filter((v) => v.fecha === f)) });
  }

  const top = topGanancia(startOfWeek(h), h, 3);
  const tareas = [
    { ok: vHoy.length > 0, txt: 'Registrar las ventas del día', r: 'ventas' },
    { ok: descontadoHoy, txt: 'Descontar del stock lo vendido', r: 'cierre' },
    { ok: !!cierreHoy, txt: 'Hacer el arqueo y cerrar la caja', r: 'cierre' },
  ];

  el.innerHTML = `
  <div class="kpis">
    <div class="kpi"><span>Ventas de hoy</span><b>${money(sum(vHoy))}</b>
      <small>${vSemPasada ? `El ${DIAS[parseISO(h).getDay()].toLowerCase()} pasado: ${money(vSemPasada)}` : `${vHoy.length} registros`}</small></div>
    <div class="kpi"><span>Esta semana</span><b>${money(sum(vSem))}</b><small>desde el lunes</small></div>
    <div class="kpi"><span>Este mes</span><b>${money(sum(vMes))}</b><small>promedio ${money(sum(vMes) / (daysBetween(startOfMonth(h), h) + 1))} por día</small></div>
    <div class="kpi"><span>Gastos / retiros hoy</span><b>${money(sum(egHoy))}</b><small>${egHoy.length} movimientos</small></div>
    ${fiadoDisponible() && totalAdeudado() ? `<a class="kpi kpi-link" href="#/fiado"><span>Fiado a cobrar</span><b class="neg">${money(totalAdeudado())}</b><small>${deudores().length} cliente${deudores().length === 1 ? '' : 's'} · ver cuentas</small></a>` : ''}
  </div>

  ${prods.length ? '' : `<div class="notice"><i data-ic="carga"></i><span><b>Empezá cargando los productos.</b> Con la carga rápida podés dictarlos o pegar una lista de Excel.</span><a class="btn small primary" href="#/carga">Carga rápida</a></div>`}
  <div class="actions-row">
    <a class="btn primary big" href="#/ventas"><i data-ic="plus"></i>Registrar venta</a>
    <a class="btn big" href="#/cierre"><i data-ic="cierre"></i>Cierre de caja</a>
    <a class="btn big" href="#/pedidos"><i data-ic="pedidos"></i>Armar pedido</a>
    <button class="btn big" id="nuevo-escaneando"><i data-ic="scan"></i>Nuevo producto</button>
  </div>

  <div class="grid-2">
    <section class="card">
      <h3>Pendientes de hoy</h3>
      <ul class="checklist">${tareas.map((t) => `<li class="${t.ok ? 'done' : ''}"><a href="#/${t.r}"><span class="chk">${t.ok ? '<i data-ic="check"></i>' : ''}</span>${t.txt}</a></li>`).join('')}</ul>
      ${cierreHoy ? `<p class="muted">Caja cerrada · diferencia ${money(cierreHoy.diferencia)}</p>` : ''}
    </section>
    <section class="card">
      <h3>Ventas de los últimos 14 días</h3>
      ${barChart(dias, { height: 150 })}
    </section>
  </div>

  ${top.length ? `<section class="card">
    <div class="card-head"><h3><i data-ic="ranking"></i>Lo que más ganancia dejó esta semana</h3><a href="#/ranking" class="btn small">Ver ranking</a></div>
    <ol class="rk-mini">${top.map((r, i) => `<li><span class="rk-pos">${i + 1}</span><b>${esc(byId('productos', r.id).nombre)}</b><span class="muted">${num(r.u)} u</span><b class="pos">${money(r.gan)}</b></li>`).join('')}</ol>
  </section>` : ''}

  <div class="grid-2">
    <section class="card">
      <div class="card-head"><h3><i data-ic="alert"></i>Stock bajo <span class="badge warn">${bajos.length}</span></h3><a href="#/pedidos" class="btn small">Armar pedido</a></div>
      ${sinStock.length ? `<p class="error small-text">${sinStock.length} producto(s) sin stock</p>` : ''}
      ${bajos.length ? `<table class="table compact"><thead><tr><th>Producto</th><th class="r">Stock</th><th class="r">Mínimo</th></tr></thead><tbody>
        ${bajos.slice(0, 10).map((p) => `<tr><td>${esc(p.nombre)}<br><small class="muted">${esc(catNombre(p.categoria_id))}</small></td>
          <td class="r"><span class="badge ${+p.stock <= 0 ? 'danger' : 'warn'}">${num(p.stock)}</span></td><td class="r">${num(p.stock_minimo)}</td></tr>`).join('')}
        </tbody></table>${bajos.length > 10 ? `<a href="#/stock?f=bajo" class="muted">Ver los ${bajos.length}…</a>` : ''}`
        : '<p class="muted">Todo en orden </p>'}
    </section>
    <section class="card">
      <div class="card-head"><h3><i data-ic="venc"></i>Próximos vencimientos <span class="badge warn">${lotes.length}</span></h3><a href="#/vencimientos" class="btn small">Ver todos</a></div>
      ${lotes.length ? `<table class="table compact"><tbody>${lotes.slice(0, 8).map((l) => {
        const d = daysBetween(h, l.vencimiento);
        return `<tr><td>${esc(byId('productos', l.producto_id)?.nombre || '—')}<br><small class="muted">${num(l.cantidad)} u · vence ${fmtDate(l.vencimiento)}</small></td>
        <td class="r"><span class="badge ${d < 0 ? 'danger' : d <= 7 ? 'warn' : ''}">${d < 0 ? 'Vencido' : d === 0 ? 'Hoy' : `${d} días`}</span></td></tr>`;
      }).join('')}</tbody></table>` : `<p class="muted">Nada vence en los próximos ${store.ajustes.dias_alerta_venc} días.</p>`}
    </section>
  </div>`;
  el.querySelector('#nuevo-escaneando').onclick = () => modalNuevoCodigo(ctx);
}

export { esEfectivo };
