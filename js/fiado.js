// Fiado / cuenta corriente: lógica compartida por Ventas, Cierre, Informes y la pantalla Fiado.
// · Una venta fiada es una venta normal (cuenta para el día, descuenta stock, entra en el ranking)
//   con forma de pago "Fiado", y además suma a la deuda del cliente.
// · Cuando el cliente paga se registra un pago: es plata que entra a la caja ese día.
import { all, byId, insert, update, remove, store, anularMovimientos, refrescarTablas } from './store.js';
import { faltaTablasFiado } from './db.js';
import { esc, money, toast, modal, busy, confirmar, toNum, round2, hoy, daysBetween } from './ui.js';

export const FIADO = 'Fiado';
export const esFiado = (m) => m === FIADO;
export const fiadoDisponible = () => !faltaTablasFiado;
export const mediosVenta = () => (fiadoDisponible() ? [...store.ajustes.medios, FIADO] : store.ajustes.medios);

export const clientesActivos = () => all('clientes').filter((c) => c.activo !== false).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
export const movsDe = (id) => all('cuenta_movs').filter((m) => m.cliente_id === id).sort((a, b) => (a.fecha + a.created_at).localeCompare(b.fecha + b.created_at));
export const saldo = (id) => round2(movsDe(id).reduce((a, m) => a + (m.tipo === 'pago' ? -m.monto : +m.monto), 0));
export const totalAdeudado = () => round2(all('clientes').reduce((a, c) => a + Math.max(saldo(c.id), 0), 0));
export const deudores = () => all('clientes').map((c) => ({ c, s: saldo(c.id) })).filter((x) => x.s > 0.5);
export const clienteDeVenta = (ventaId) => {
  const m = all('cuenta_movs').find((x) => x.tipo === 'fiado' && (x.ventas || []).includes(ventaId));
  return m ? byId('clientes', m.cliente_id) : null;
};
// Días desde la compra fiada más vieja que todavía no se terminó de pagar.
export function diasDeuda(id) {
  const movs = movsDe(id); let pagado = movs.filter((m) => m.tipo === 'pago').reduce((a, m) => a + +m.monto, 0);
  for (const m of movs.filter((x) => x.tipo === 'fiado')) {
    if (pagado >= +m.monto - 0.5) { pagado -= +m.monto; continue; }
    return daysBetween(m.fecha, hoy());
  }
  return 0;
}
export const refrescarFiado = () => refrescarTablas(['clientes', 'cuenta_movs']).catch(() => {});

// Antes de fiar: que haya cliente y avisar si se pasa del límite.
export async function puedeFiar(clienteId, monto) {
  const c = byId('clientes', clienteId);
  if (!c) { toast('Elegí a quién se le fía', 'err'); return false; }
  const s = saldo(c.id);
  if (+c.limite > 0 && s + monto > +c.limite) {
    return confirmar(`${c.nombre} ya debe ${money(s)}. Con esta compra quedaría en ${money(s + monto)} y su límite es ${money(c.limite)}. ¿Fiar igual?`, { ok: 'Fiar igual' });
  }
  return true;
}

// ventasRows: las ventas recién guardadas con forma de pago Fiado.
export async function anotarFiado(clienteId, ventasRows, vendedor) {
  const monto = round2(ventasRows.reduce((a, v) => a + +v.monto, 0));
  const detalle = ventasRows.map((v) => (v.producto_id ? `${+v.cantidad === 1 ? '' : `${v.cantidad} × `}${v.nota || byId('productos', v.producto_id)?.nombre || 'Producto'}` : (v.nota || 'Venta'))).join(', ');
  const [m] = await insert('cuenta_movs', { fecha: ventasRows[0].fecha, cliente_id: clienteId, tipo: 'fiado', monto, detalle, ventas: ventasRows.map((v) => v.id), vendedor: vendedor || null });
  return m;
}

// Al borrar ventas fiadas desde Ventas, se descuentan de la cuenta del cliente.
export async function quitarVentasDeFiado(ventas) {
  const ids = new Set(ventas.map((v) => v.id));
  for (const m of all('cuenta_movs').filter((x) => x.tipo === 'fiado' && (x.ventas || []).some((id) => ids.has(id)))) {
    const quedan = m.ventas.filter((id) => !ids.has(id));
    const menos = ventas.filter((v) => m.ventas.includes(v.id)).reduce((a, v) => a + +v.monto, 0);
    if (!quedan.length || +m.monto - menos <= 0.5) await remove('cuenta_movs', m.id);
    else await update('cuenta_movs', m.id, { ventas: quedan, monto: round2(+m.monto - menos) });
  }
}

// Borra un movimiento de la cuenta. Si era un fiado, se borran sus ventas y vuelve el stock.
export async function borrarMovimiento(m) {
  if (m.tipo === 'fiado') {
    for (const id of m.ventas || []) {
      const v = byId('ventas', id); if (!v) continue;
      if (v.producto_id) await anularMovimientos(v.id);
      await remove('ventas', v.id);
    }
  }
  await remove('cuenta_movs', m.id);
}

export async function registrarPago(clienteId, monto, medio, vendedor, detalle = '') {
  const [m] = await insert('cuenta_movs', { fecha: hoy(), cliente_id: clienteId, tipo: 'pago', monto: round2(monto), medio_pago: medio, detalle: detalle || 'Pago', ventas: [], vendedor: vendedor || null });
  return m;
}

// ---------- Formulario de cliente ----------
export function modalCliente(c, onSaved) {
  const nuevo = !c;
  c = c || { nombre: '', telefono: '', limite: '', notas: '' };
  modal({
    title: nuevo ? 'Nuevo cliente' : 'Editar cliente',
    body: `<form id="fcli" class="stack">
      <label>Nombre<input name="nombre" value="${esc(c.nombre)}" required autofocus placeholder="Ej: Marta (la del 3°B)"></label>
      <label>Teléfono <small class="muted">(para mandarle el resumen por WhatsApp)</small><input name="telefono" type="tel" inputmode="tel" value="${esc(c.telefono || '')}" placeholder="Ej: 223 5123456"></label>
      <label>Límite de fiado <small class="muted">(opcional: avisa si se pasa)</small><input name="limite" type="number" inputmode="decimal" step="any" min="0" value="${c.limite ?? ''}" placeholder="$ sin límite"></label>
      <label>Notas<input name="notas" value="${esc(c.notas || '')}" placeholder="Ej: paga los viernes"></label>
    </form>`,
    footer: '<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>Guardar</button>',
    onMount(el, close) {
      const f = el.querySelector('#fcli');
      const save = (e) => busy(el.querySelector('[data-save]'), async () => {
        e?.preventDefault(); if (!f.reportValidity()) return;
        const d = Object.fromEntries(new FormData(f));
        const row = { nombre: d.nombre.trim(), telefono: d.telefono.trim(), limite: d.limite === '' ? null : toNum(d.limite), notas: d.notas.trim() };
        const repetido = clientesActivos().find((x) => x.id !== c.id && x.nombre.trim().toLowerCase() === row.nombre.toLowerCase());
        if (repetido) return toast(`Ya hay un cliente llamado "${repetido.nombre}"`, 'err');
        let saved;
        if (nuevo) [saved] = await insert('clientes', { ...row, activo: true });
        else saved = await update('clientes', c.id, row);
        toast('Cliente guardado ✓'); close(); onSaved?.(byId('clientes', saved.id));
      });
      f.onsubmit = save; el.querySelector('[data-save]').onclick = save;
    },
  });
}

// ---------- Selector "¿A quién se le fía?" (en las ventas) ----------
export function campoCliente(sel, visible) {
  return `<div class="cli-field" ${visible ? '' : 'hidden'}><label>¿A quién se le fía?</label>
    <div class="cli-row"><select class="cli-sel"><option value="">— Elegí el cliente —</option>${clientesActivos().map((c) => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select>
    <button type="button" class="btn cli-nuevo"><i data-ic="plus"></i>Nuevo</button></div>
    <small class="cli-info muted"></small></div>`;
}
export function bindCampoCliente(root, { get, set, medioName }) {
  const box = root.querySelector('.cli-field'); if (!box) return;
  const selEl = box.querySelector('.cli-sel');
  const info = () => {
    const c = byId('clientes', selEl.value);
    if (!c) { box.querySelector('.cli-info').textContent = ''; return; }
    const s = saldo(c.id);
    box.querySelector('.cli-info').innerHTML = s > 0.5 ? `Ya debe <b>${money(s)}</b>${+c.limite > 0 ? ` · límite ${money(c.limite)}` : ''}` : 'No debe nada';
  };
  selEl.onchange = () => { set(selEl.value || null); info(); };
  box.querySelector('.cli-nuevo').onclick = () => modalCliente(null, (c) => {
    selEl.insertAdjacentHTML('beforeend', `<option value="${c.id}">${esc(c.nombre)}</option>`);
    selEl.value = c.id; set(c.id); info();
  });
  root.querySelectorAll(`input[name="${medioName}"]`).forEach((r) => r.addEventListener('change', () => {
    box.hidden = !esFiado(r.value);
    if (!box.hidden && !selEl.value) selEl.focus();
  }));
  if (get()) selEl.value = get();
  info();
}

// Link de WhatsApp con el resumen de la cuenta.
export function linkWhatsApp(c) {
  let tel = String(c.telefono || '').replace(/\D/g, '').replace(/^0+/, '');
  if (!tel) return '';
  if (!tel.startsWith('54')) tel = '549' + tel;
  const s = saldo(c.id);
  const ult = movsDe(c.id).slice(-6).map((m) => `${m.fecha.slice(8, 10)}/${m.fecha.slice(5, 7)} ${m.tipo === 'pago' ? 'Pago' : m.detalle} ${m.tipo === 'pago' ? '−' : '+'}${money(m.monto)}`).join('\n');
  const txt = `Hola ${c.nombre.split(' ')[0]}! Te paso el resumen de tu cuenta en ${store.ajustes.negocio}:\n\n${ult}\n\nSaldo: ${money(s)}\n¡Gracias!`;
  return `https://wa.me/${tel}?text=${encodeURIComponent(txt)}`;
}
