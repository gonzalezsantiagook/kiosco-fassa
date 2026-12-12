import { all, store, byId, insert, update, remove, moverStock, catNombre } from '../store.js';
import { esc, num, money, hoy, addDays, daysBetween, toNum, toast, busy, confirmar, modal, fmtDate } from '../ui.js';
import { productPicker } from '../components.js';

const st = { ventana: 30 };

export function render(el, ctx) {
  const h = hoy();
  let lotes = all('lotes').filter((l) => l.estado === 'activo').sort((a, b) => a.vencimiento.localeCompare(b.vencimiento));
  if (st.ventana) lotes = lotes.filter((l) => l.vencimiento <= addDays(h, st.ventana));
  const vencidos = lotes.filter((l) => l.vencimiento < h);
  const valorRiesgo = lotes.reduce((a, l) => a + l.cantidad * (+byId('productos', l.producto_id)?.costo || 0), 0);

  el.innerHTML = `
  <div class="kpis">
    <div class="kpi"><span>Vencidos</span><b class="${vencidos.length ? 'neg' : ''}">${vencidos.length}</b><small>retiralos del estante</small></div>
    <div class="kpi"><span>Lotes en la lista</span><b>${lotes.length}</b><small>${st.ventana ? `próximos ${st.ventana} días` : 'todos'}</small></div>
    <div class="kpi"><span>Mercadería en riesgo</span><b>${money(valorRiesgo)}</b><small>a precio de costo</small></div>
  </div>
  <section class="card">
    <div class="card-head">
      <div class="seg">${[[7, '7 días'], [15, '15 días'], [30, '30 días'], [0, 'Todos']].map(([k, t]) => `<button data-v="${k}" class="${st.ventana === k ? 'on' : ''}">${t}</button>`).join('')}</div>
      <button class="btn primary" id="nuevo"><i data-ic="plus"></i>Registrar vencimiento</button></div>
    <p class="muted small-text">Los vencimientos se cargan al hacer un ingreso de mercadería (columna "Vencimiento") o desde acá. Tip: lo que vence en menos de una semana conviene ponerlo adelante o en promo.</p>
    ${lotes.length ? `<div class="table-wrap"><table class="table">
      <thead><tr><th>Producto</th><th class="r">Cantidad</th><th>Vence</th><th></th><th></th></tr></thead><tbody>
      ${lotes.map((l) => {
        const p = byId('productos', l.producto_id); const d = daysBetween(h, l.vencimiento);
        return `<tr><td><b>${esc(p?.nombre || '—')}</b><br><small class="muted">${esc(catNombre(p?.categoria_id))} · stock total ${num(p?.stock)}</small></td>
        <td class="r">${num(l.cantidad)}</td><td>${fmtDate(l.vencimiento)}</td>
        <td><span class="badge ${d < 0 ? 'danger' : d <= 7 ? 'warn' : ''}">${d < 0 ? `Vencido hace ${-d} d` : d === 0 ? 'Vence hoy' : `${d} días`}</span></td>
        <td class="r nowrap"><button class="btn small" data-ok="${l.id}" title="Ya se vendió todo"><i data-ic="check"></i>Vendido</button>
          <button class="btn small danger" data-ret="${l.id}" title="Sacar del stock como merma"><i data-ic="trash"></i>Retirar</button></td></tr>`;
      }).join('')}</tbody></table></div>` : '<p class="muted">No hay vencimientos en este período </p>'}
  </section>`;

  el.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => { st.ventana = +b.dataset.v; ctx.refresh(); }));
  el.querySelector('#nuevo').onclick = () => nuevoLote(ctx);
  el.querySelectorAll('[data-ok]').forEach((b) => (b.onclick = () => busy(b, async () => {
    await update('lotes', b.dataset.ok, { estado: 'agotado' }); toast('Listo'); ctx.refresh();
  })));
  el.querySelectorAll('[data-ret]').forEach((b) => (b.onclick = () => {
    const l = byId('lotes', b.dataset.ret); const p = byId('productos', l.producto_id);
    modal({
      title: `Retirar · ${p?.nombre}`,
      body: `<label>¿Cuántas unidades retirás? (se descuentan del stock como merma)<input id="c" type="number" step="any" min="0" value="${l.cantidad}" autofocus></label>`,
      footer: '<button class="btn ghost" data-close>Cancelar</button><button class="btn danger" data-save>Retirar</button>',
      onMount(m, close) {
        m.querySelector('[data-save]').onclick = (e) => busy(e.currentTarget, async () => {
          const c = toNum(m.querySelector('#c').value);
          if (c > 0 && p) await moverStock([{ producto_id: p.id, cantidad: -c }], { tipo: 'merma', nota: `Vencido ${fmtDate(l.vencimiento)}` });
          await update('lotes', l.id, { estado: 'retirado' });
          toast('Retirado del stock'); close(); ctx.refresh();
        });
      },
    });
  }));
}

function nuevoLote(ctx) {
  let prod = null;
  modal({
    title: 'Registrar vencimiento',
    body: `<div class="stack"><label>Producto<div><input id="buscar" placeholder="Buscar producto…" autofocus></div></label>
      <p id="sel" class="info" hidden></p>
      <label>Cantidad<input id="cant" type="number" step="any" min="0" value="1"></label>
      <label>Fecha de vencimiento<input id="venc" type="date" value="${addDays(hoy(), 30)}"></label></div>`,
    footer: '<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>Guardar</button>',
    onMount(el, close) {
      productPicker(el.querySelector('#buscar'), (p) => { prod = p; const s = el.querySelector('#sel'); s.hidden = false; s.textContent = `${p.nombre} (stock ${num(p.stock)})`; });
      el.querySelector('[data-save]').onclick = (e) => busy(e.currentTarget, async () => {
        if (!prod) return toast('Elegí un producto', 'err');
        const venc = el.querySelector('#venc').value;
        if (!venc) return toast('Poné la fecha', 'err');
        await insert('lotes', { producto_id: prod.id, cantidad: toNum(el.querySelector('#cant').value), vencimiento: venc, estado: 'activo', nota: '' });
        toast('Vencimiento registrado ✓'); close(); ctx.refresh();
      });
    },
  });
}

export { remove, confirmar, store };
