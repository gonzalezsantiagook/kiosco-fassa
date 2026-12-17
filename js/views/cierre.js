import { all, store, byId, catDeVenta, insert, upsert, remove, moverStock, stockActual, anularMovimientos, categoriasOrden, productosActivos,
  catNombre, provNombre, esEfectivo, TIPOS_EGRESO, vendedorActual } from '../store.js';
import { esc, money, num, hoy, toNum, toast, busy, confirmar, modal, fmtLargo, round2, uid } from '../ui.js';
import { esFiado, FIADO } from '../fiado.js';

const st = { fecha: hoy(), modo: 'vendidos', cat: 'todas', q: '', pend: {}, billetes: {} };
const BILLETES = [20000, 10000, 2000, 1000, 500, 200, 100, 50, 20, 10];
const sum = (arr, k = 'monto') => arr.reduce((a, r) => a + (+r[k] || 0), 0);

export function render(el, ctx) {
  const f = st.fecha;
  const ventasDia = all('ventas').filter((v) => v.fecha === f);
  // la columna Fiado aparece solo si ese día se fió algo
  const medios = ventasDia.some((v) => esFiado(v.medio_pago)) ? [...store.ajustes.medios, FIADO] : store.ajustes.medios;
  const cobros = all('cuenta_movs').filter((m) => m.tipo === 'pago' && m.fecha === f);
  const cobrosEf = sum(cobros.filter((m) => esEfectivo(m.medio_pago)));
  const cats = categoriasOrden();
  const ventas = all('ventas').filter((v) => v.fecha === f);
  const egresos = all('egresos').filter((e) => e.fecha === f).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const cierre = all('cierres').find((c) => c.fecha === f);
  const anterior = all('cierres').filter((c) => c.fecha < f).sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
  const movsVenta = all('movimientos').filter((m) => m.fecha === f && m.tipo === 'venta');

  const ventasEf = sum(ventas.filter((v) => esEfectivo(v.medio_pago)));
  const egresosEf = sum(egresos.filter((e) => esEfectivo(e.medio_pago)));
  const inicial = cierre ? +cierre.efectivo_inicial : (anterior ? +anterior.efectivo_contado : 0);

  // ----- lista de productos para descontar -----
  let prods = productosActivos();
  if (st.cat !== 'todas') prods = prods.filter((p) => p.categoria_id === st.cat);
  if (st.q) { const q = st.q.toLowerCase(); prods = prods.filter((p) => p.nombre.toLowerCase().includes(q) || (p.codigo || '').includes(q)); }
  const yaDesc = new Map();
  movsVenta.forEach((m) => yaDesc.set(m.producto_id, (yaDesc.get(m.producto_id) || 0) - m.cantidad));
  const resumenDesc = calcPendientes();

  el.innerHTML = `
  <div class="toolbar">
    <label class="inline">Fecha del cierre <input type="date" id="fecha" value="${f}" max="${hoy()}"></label>
    <span class="muted">${fmtLargo(f)}</span>
    ${cierre ? `<span class="badge ok">✓ Caja cerrada${cierre.vendedor ? ' por ' + esc(cierre.vendedor) : ''}</span>` : '<span class="badge warn">Caja abierta</span>'}
  </div>

  <section class="card step">
    <div class="card-head"><h3><span class="step-n">1</span> Ventas del día</h3>
      <button class="btn" id="cargar-totales"><i data-ic="plus"></i>Cargar totales por categoría</button></div>
    <p class="muted small-text">Si no fuiste cargando las ventas durante el día, cargá acá el total de cada rubro (lo que marca la caja, el posnet, Mercado Pago, etc.).</p>
    <div class="table-wrap"><table class="table compact">
      <thead><tr><th>Categoría</th>${medios.map((m) => `<th class="r">${esc(m)}</th>`).join('')}<th class="r">Total</th></tr></thead>
      <tbody>${cats.map((c) => `<tr><td><i class="dot" style="background:${esc(c.color)}"></i>${esc(c.nombre)}</td>
        ${medios.map((m) => `<td class="r">${money(sum(ventas.filter((v) => catDeVenta(v) === c.id && v.medio_pago === m)))}</td>`).join('')}
        <td class="r"><b>${money(sum(ventas.filter((v) => catDeVenta(v) === c.id)))}</b></td></tr>`).join('')}</tbody>
      <tfoot><tr><th>Total</th>${medios.map((m) => `<th class="r">${money(sum(ventas.filter((v) => v.medio_pago === m)))}</th>`).join('')}
        <th class="r">${money(sum(ventas))}</th></tr></tfoot>
    </table></div>
  </section>

  <section class="card step">
    <div class="card-head"><h3><span class="step-n">2</span> Descontar del stock lo vendido</h3>
      <div class="seg">
        <button data-modo="vendidos" class="${st.modo === 'vendidos' ? 'on' : ''}">Cargo lo que vendí</button>
        <button data-modo="conteo" class="${st.modo === 'conteo' ? 'on' : ''}">Cuento lo que queda</button>
      </div></div>
    <p class="muted small-text">${st.modo === 'vendidos'
      ? 'Escribí cuántas unidades vendiste de cada producto. Dejá vacío lo que no se vendió.'
      : 'Contá lo que queda en el estante/heladera y escribilo: el sistema calcula lo vendido (stock anterior − contado). Ideal para cigarrillos y bebidas.'}</p>
    ${movsVenta.length ? `<p class="info">Ya se descontaron ${movsVenta.length} producto(s) para este día (${money(movsVenta.reduce((a, m) => a - m.cantidad * m.precio_unit, 0))} a precio de venta). <button class="link" id="ver-desc">Ver / deshacer</button></p>` : ''}
    <div class="toolbar tight">
      <input id="q" placeholder="Filtrar productos" value="${esc(st.q)}">
      <div class="chips scroll">
        <button class="chip-btn ${st.cat === 'todas' ? 'on' : ''}" data-cat="todas">Todas</button>
        ${cats.map((c) => `<button class="chip-btn ${st.cat === c.id ? 'on' : ''}" data-cat="${c.id}">${esc(c.nombre)}</button>`).join('')}
      </div>
    </div>
    <div class="table-wrap list-scroll tall"><table class="table compact">
      <thead><tr><th>Producto</th><th class="r">Stock</th><th class="r">${st.modo === 'vendidos' ? 'Vendidos' : 'Contado'}</th><th class="r">${st.modo === 'vendidos' ? 'Queda' : 'Vendidos'}</th></tr></thead>
      <tbody>${prods.map((p) => {
        const v = st.pend[p.id] ?? '';
        let res = '';
        if (v !== '') {
          const n = toNum(v);
          res = st.modo === 'vendidos' ? num(+p.stock - n) : (n <= +p.stock ? num(+p.stock - n) : `+${num(n - +p.stock)} (sobra)`);
        }
        return `<tr><td>${esc(p.nombre)}${yaDesc.get(p.id) ? ` <small class="badge">ya: ${num(yaDesc.get(p.id))}</small>` : ''}<br><small class="muted">${esc(catNombre(p.categoria_id))}</small></td>
          <td class="r">${num(p.stock)}</td>
          <td class="r"><input type="number" step="any" min="0" inputmode="decimal" class="qty" data-p="${p.id}" value="${esc(v)}"></td>
          <td class="r" data-res="${p.id}">${res}</td></tr>`;
      }).join('') || '<tr><td colspan="4" class="muted">No hay productos.</td></tr>'}</tbody>
    </table></div>
    <div class="row-end">
      <span class="muted" id="resumen-desc">${resumenDesc.txt}</span>
      <button class="btn ghost" id="limpiar">Limpiar</button>
      <button class="btn primary" id="descontar">Descontar del stock</button>
    </div>
  </section>

  <section class="card step">
    <div class="card-head"><h3><span class="step-n">3</span> Gastos, pagos y retiros del día</h3></div>
    <form id="f-egreso" class="form-inline">
      <select name="tipo">${TIPOS_EGRESO.map((t) => `<option>${esc(t)}</option>`).join('')}</select>
      <select name="proveedor_id"><option value="">— Proveedor —</option>${all('proveedores').map((p) => `<option value="${p.id}">${esc(p.nombre)}</option>`).join('')}</select>
      <input name="descripcion" placeholder="Detalle">
      <select name="medio_pago">${store.ajustes.medios.map((m) => `<option>${esc(m)}</option>`).join('')}</select>
      ${(store.ajustes.vendedores || []).length ? `<select name="vendedor" aria-label="Quién">${(store.ajustes.vendedores || []).map((v) => `<option ${v === vendedorActual(f) ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>` : ''}
      <input name="monto" type="number" step="any" min="0" placeholder="$ Monto" required>
      <button class="btn">Agregar</button>
    </form>
    ${egresos.length ? `<table class="table compact"><tbody>${egresos.map((e) => `<tr>
      <td>${esc(e.tipo)}${e.proveedor_id ? ` · ${esc(provNombre(e.proveedor_id))}` : ''}${e.descripcion ? `<br><small class="muted">${esc(e.descripcion)}</small>` : ''}</td>
      <td><small>${esc(e.medio_pago)}${e.vendedor ? `<br><span class="muted">${esc(e.vendedor)}</span>` : ''}</small></td><td class="r"><b>${money(e.monto)}</b></td>
      <td><button class="icon-btn" data-del-eg="${e.id}"><i data-ic="trash"></i></button></td></tr>`).join('')}</tbody>
      <tfoot><tr><th>Total</th><th></th><th class="r">${money(sum(egresos))}</th><th></th></tr></tfoot></table>`
      : '<p class="muted">Sin gastos registrados.</p>'}
  </section>

  <section class="card step">
    <div class="card-head"><h3><span class="step-n">4</span> Arqueo de caja (efectivo)</h3></div>
    <form id="f-cierre" class="arqueo">
      <label>Efectivo al abrir (cambio)<input name="inicial" type="number" step="any" value="${inicial}"></label>
      <div class="calc">
        <div><span>+ Ventas en efectivo</span><b>${money(ventasEf)}</b></div>
        ${cobros.length ? `<div><span>+ Cobros de fiado en efectivo <small class="muted">(${cobros.length} pago${cobros.length === 1 ? '' : 's'}${cobros.length > cobros.filter((m) => esEfectivo(m.medio_pago)).length ? `; ${money(sum(cobros) - cobrosEf)} por otros medios` : ''})</small></span><b>${money(cobrosEf)}</b></div>` : ''}
        <div><span>− Gastos/retiros en efectivo</span><b>${money(egresosEf)}</b></div>
        <div class="tot"><span>= Debería haber</span><b id="esperado"></b></div>
      </div>
      <label>Efectivo contado <small class="muted">(lo que queda en la caja, después de retiros)</small>
        <div class="input-btn"><input name="contado" type="number" step="any" class="input-big" value="${cierre?.efectivo_contado ?? ''}" required>
        <button type="button" class="btn" id="contar"><i data-ic="ventas"></i>Contar billetes</button></div></label>
      <div class="diff" id="diff"></div>
      <label>Notas del día<textarea name="notas" rows="2" placeholder="Ej: faltó cambio, vino el proveedor de bebidas…">${esc(cierre?.notas || '')}</textarea></label>
      <button class="btn primary big">${cierre ? 'Actualizar cierre' : 'Cerrar la caja'}</button>
    </form>
  </section>`;

  // ---- eventos ----
  el.querySelector('#fecha').onchange = (e) => { st.fecha = e.target.value || hoy(); st.pend = {}; ctx.refresh(); };
  el.querySelector('#cargar-totales').onclick = () => modalTotales(ctx);
  el.querySelectorAll('[data-modo]').forEach((b) => (b.onclick = () => { st.modo = b.dataset.modo; st.pend = {}; ctx.refresh(); }));
  el.querySelectorAll('[data-cat]').forEach((b) => (b.onclick = () => { st.cat = b.dataset.cat; ctx.refresh(); }));
  const q = el.querySelector('#q');
  q.oninput = () => { st.q = q.value; clearTimeout(q._t); q._t = setTimeout(() => { ctx.refresh(); const n = document.getElementById('q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
  el.querySelectorAll('[data-p]').forEach((i) => (i.oninput = () => {
    if (i.value === '') delete st.pend[i.dataset.p]; else st.pend[i.dataset.p] = i.value;
    const p = byId('productos', i.dataset.p); const n = toNum(i.value);
    el.querySelector(`[data-res="${p.id}"]`).textContent = i.value === '' ? '' : st.modo === 'vendidos' ? num(+p.stock - n)
      : (n <= +p.stock ? num(+p.stock - n) : `+${num(n - +p.stock)} (sobra)`);
    el.querySelector('#resumen-desc').textContent = calcPendientes().txt;
  }));
  el.querySelector('#limpiar').onclick = () => { st.pend = {}; ctx.refresh(); };
  el.querySelector('#descontar').onclick = (e) => descontar(e.currentTarget, ctx);
  el.querySelector('#ver-desc')?.addEventListener('click', () => modalDescontados(movsVenta, ctx));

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
  const recalc = () => {
    const esp = toNum(fc.inicial.value) + ventasEf + cobrosEf - egresosEf;
    el.querySelector('#esperado').textContent = money(esp);
    const d = el.querySelector('#diff');
    if (fc.contado.value === '') { d.innerHTML = ''; return esp; }
    const diff = round2(toNum(fc.contado.value) - esp);
    d.className = 'diff ' + (Math.abs(diff) < 1 ? 'ok' : diff < 0 ? 'bad' : 'warn');
    d.innerHTML = Math.abs(diff) < 1 ? 'La caja cierra perfecto' : diff < 0 ? `Faltan ${money(-diff)}` : `Sobran ${money(diff)}`;
    return esp;
  };
  fc.inicial.oninput = recalc; fc.contado.oninput = recalc; recalc();
  el.querySelector('#contar').onclick = () => modalBilletes((total) => { fc.contado.value = total; recalc(); });
  fc.onsubmit = (e) => {
    e.preventDefault();
    const esp = recalc();
    busy(fc.querySelector('button.primary'), async () => {
      const row = {
        id: cierre?.id || uid(), created_at: cierre?.created_at || new Date().toISOString(), fecha: f,
        efectivo_inicial: toNum(fc.inicial.value), efectivo_esperado: round2(esp), efectivo_contado: toNum(fc.contado.value),
        diferencia: round2(toNum(fc.contado.value) - esp), total_ventas: round2(sum(ventas)), notas: fc.notas.value.trim(), vendedor: vendedorActual(f) || cierre?.vendedor || null,
      };
      await upsert('cierres', [row]);
      toast(cierre ? 'Cierre actualizado' : 'Caja cerrada ✓'); ctx.refresh();
    });
  };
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

function modalBilletes(onOk) {
  modal({
    title: 'Contar billetes',
    body: `<table class="table compact grid-input"><tbody>${BILLETES.map((b) => `<tr><td>${money(b)}</td><td>×</td>
      <td><input type="number" min="0" step="1" data-b="${b}" value="${st.billetes[b] || ''}" placeholder="0"></td><td class="r" data-sub="${b}"></td></tr>`).join('')}
      <tr><td>Monedas / otros</td><td></td><td><input type="number" min="0" step="any" data-b="1" value="${st.billetes[1] || ''}" placeholder="$"></td><td class="r" data-sub="1"></td></tr>
    </tbody></table><div class="total-row"><span>Total</span><b id="bt"></b></div>`,
    footer: '<button class="btn ghost" data-reset>Borrar</button><button class="btn primary" data-ok>Usar este total</button>',
    onMount(el, close) {
      const calc = () => {
        let t = 0;
        el.querySelectorAll('[data-b]').forEach((i) => {
          const s = toNum(i.value) * +i.dataset.b; t += s; st.billetes[i.dataset.b] = i.value;
          el.querySelector(`[data-sub="${i.dataset.b}"]`).textContent = s ? money(s) : '';
        });
        el.querySelector('#bt').textContent = money(t); return t;
      };
      el.oninput = calc; calc();
      el.querySelector('[data-reset]').onclick = () => { el.querySelectorAll('[data-b]').forEach((i) => { i.value = ''; }); calc(); };
      el.querySelector('[data-ok]').onclick = () => { onOk(calc()); close(); };
    },
  });
}
