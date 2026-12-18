import { all, store, byId, insert, update, upsert, remove, saveAjustes, categoriasOrden, cargarDatosEjemplo, isDemo } from '../store.js';
import { db, TABLES } from '../db.js';
import { esc, toNum, toast, busy, confirmar, modal, hoy, downloadFile } from '../ui.js';

export function render(el, ctx) {
  const a = store.ajustes;
  const cats = categoriasOrden();
  const provs = [...all('proveedores')].sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));

  el.innerHTML = `
  <div class="grid-2">
    <section class="card">
      <h3>General</h3>
      <form id="fg" class="stack">
        <label>Nombre del negocio<input name="negocio" value="${esc(a.negocio)}"></label>
        <label>Redondear precios de venta a múltiplos de
          <select name="redondeo">${[1, 5, 10, 50, 100].map((r) => `<option value="${r}" ${+a.redondeo === r ? 'selected' : ''}>$${r}</option>`).join('')}</select></label>
        <label>% de ganancia sugerido para productos nuevos<input name="margen_defecto" type="number" step="any" value="${a.margen_defecto}"></label>
        <label>Avisar vencimientos con (días de anticipación)<input name="dias_alerta_venc" type="number" min="1" value="${a.dias_alerta_venc}"></label>
        <label>Formas de pago <small class="muted">(una por línea; la que diga "Efectivo" va por defecto a un fondo de efectivo)</small>
          <textarea name="medios" rows="4">${esc(a.medios.join('\n'))}</textarea></label>
        <label>Vendedores <small class="muted">(uno por línea)</small>
          <textarea name="vendedores" rows="3">${esc((a.vendedores || []).join('\n'))}</textarea></label>
        <button class="btn primary">Guardar</button>
      </form>
    </section>

    <section class="card">
      <div class="card-head"><h3>Categorías</h3><button class="btn small" id="add-cat"><i data-ic="plus"></i>Agregar</button></div>
      <p class="muted small-text">Pocas y claras (4 a 6). Se usan para la venta rápida y los informes.</p>
      <table class="table compact"><tbody>${cats.map((c, i) => `<tr>
        <td><input type="color" value="${esc(c.color || '#94a3b8')}" data-color="${c.id}"></td>
        <td><input value="${esc(c.nombre)}" data-nombre="${c.id}"></td>
        <td class="nowrap"><button class="icon-btn" data-up="${i}" ${i ? '' : 'disabled'}>↑</button>
        <button class="icon-btn" data-del-cat="${c.id}"><i data-ic="trash"></i></button></td></tr>`).join('')}</tbody></table>
    </section>
  </div>

  <section class="card">
    <div class="card-head"><h3>Proveedores</h3><button class="btn small" id="add-prov"><i data-ic="plus"></i>Agregar proveedor</button></div>
    ${provs.length ? `<div class="table-wrap"><table class="table compact"><thead><tr><th>Nombre</th><th>WhatsApp</th><th>Días de visita</th><th>Notas</th><th></th></tr></thead><tbody>
      ${provs.map((p) => `<tr><td><b>${esc(p.nombre)}</b></td><td>${esc(p.telefono || '')}</td><td>${esc(p.dias_visita || '')}</td><td class="muted">${esc(p.notas || '')}</td>
      <td class="nowrap"><button class="btn small" data-ed-prov="${p.id}"><i data-ic="edit"></i></button><button class="icon-btn" data-del-prov="${p.id}"><i data-ic="trash"></i></button></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">Sin proveedores. Agregalos para armar pedidos y mandarlos por WhatsApp.</p>'}
  </section>

  <section class="card">
    <h3>Copia de seguridad</h3>
    <p class="muted small-text">Descargá un archivo con todos los datos. Recomendado: una vez por semana, guardarlo en el mail o Google Drive.</p>
    <div class="actions-row">
      <button class="btn" id="backup"><i data-ic="download"></i>Descargar copia</button>
      <label class="btn ghost"><i data-ic="carga"></i>Restaurar copia<input type="file" id="restore" accept=".json" hidden></label>
      ${isDemo ? '<button class="btn" id="demo">Cargar datos de ejemplo</button><button class="btn danger" id="wipe">Borrar todo (demo)</button>' : ''}
    </div>
  </section>`;

  el.querySelector('#fg').onsubmit = (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    const medios = d.medios.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!medios.length) return toast('Tiene que haber al menos una forma de pago', 'err');
    busy(e.target.querySelector('button'), async () => {
      await saveAjustes({ negocio: d.negocio.trim() || 'Kiosco Fassa', redondeo: +d.redondeo, margen_defecto: toNum(d.margen_defecto), dias_alerta_venc: toNum(d.dias_alerta_venc) || 15, medios, vendedores: d.vendedores.split('\n').map((x) => x.trim()).filter(Boolean) });
      toast('Ajustes guardados ✓'); ctx.refresh();
    });
  };

  // Categorías
  el.querySelector('#add-cat').onclick = () => busy(null, async () => {
    await insert('categorias', { nombre: 'Nueva categoría', color: '#0d9488', orden: cats.length }); ctx.refresh();
  });
  el.querySelectorAll('[data-nombre]').forEach((i) => (i.onchange = () => busy(null, async () => {
    if (!i.value.trim()) return;
    await update('categorias', i.dataset.nombre, { nombre: i.value.trim() }); toast('Categoría guardada');
  })));
  el.querySelectorAll('[data-color]').forEach((i) => (i.onchange = () => busy(null, async () => {
    await update('categorias', i.dataset.color, { color: i.value }); toast('Color guardado');
  })));
  el.querySelectorAll('[data-up]').forEach((b) => (b.onclick = () => busy(null, async () => {
    const i = +b.dataset.up; const arr = [...cats];
    [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
    await upsert('categorias', arr.map((c, n) => ({ ...c, orden: n }))); ctx.refresh();
  })));
  el.querySelectorAll('[data-del-cat]').forEach((b) => (b.onclick = async () => {
    const n = all('productos').filter((p) => p.categoria_id === b.dataset.delCat).length;
    if (!await confirmar(`¿Borrar la categoría?${n ? ` ${n} productos quedan "sin categoría".` : ''} Las ventas ya cargadas en ella también quedan sin categoría.`, { danger: true, ok: 'Borrar' })) return;
    await busy(null, async () => {
      const id = b.dataset.delCat;
      const prods = all('productos').filter((p) => p.categoria_id === id).map((p) => ({ ...p, categoria_id: null }));
      if (prods.length) await upsert('productos', prods);
      all('ventas').filter((v) => v.categoria_id === id).forEach((v) => { v.categoria_id = null; });
      await remove('categorias', id);
    });
    ctx.refresh();
  }));

  // Proveedores
  el.querySelector('#add-prov').onclick = () => provForm(null, ctx);
  el.querySelectorAll('[data-ed-prov]').forEach((b) => (b.onclick = () => provForm(byId('proveedores', b.dataset.edProv), ctx)));
  el.querySelectorAll('[data-del-prov]').forEach((b) => (b.onclick = async () => {
    if (!await confirmar('¿Borrar este proveedor? Sus productos quedan "sin proveedor".', { danger: true, ok: 'Borrar' })) return;
    await busy(null, async () => {
      const id = b.dataset.delProv;
      const prods = all('productos').filter((p) => p.proveedor_id === id).map((p) => ({ ...p, proveedor_id: null }));
      if (prods.length) await upsert('productos', prods);
      await remove('proveedores', id);
    });
    ctx.refresh();
  }));

  // Backup
  el.querySelector('#backup').onclick = () => {
    const data = { version: 1, fecha: new Date().toISOString(), tablas: Object.fromEntries(TABLES.map((t) => [t, all(t)])) };
    downloadFile(`copia-kiosco-${hoy()}.json`, JSON.stringify(data));
  };
  el.querySelector('#restore').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); if (!data.tablas) throw new Error(); } catch { return toast('El archivo no es una copia válida', 'err'); }
    if (!await confirmar('Se van a cargar los datos de la copia (los registros existentes con el mismo id se sobrescriben). ¿Continuar?')) return;
    await busy(null, async () => {
      for (const t of TABLES) {
        const rows = data.tablas[t] || [];
        for (let i = 0; i < rows.length; i += 500) await db.upsert(t, rows.slice(i, i + 500));
      }
      toast('Copia restaurada ✓'); setTimeout(() => location.reload(), 800);
    });
  };
  el.querySelector('#demo')?.addEventListener('click', (e) => busy(e.currentTarget, async () => {
    if (all('productos').length && !await confirmar('Ya hay productos cargados. ¿Agregar los de ejemplo igual?')) return;
    await cargarDatosEjemplo(); toast('Datos de ejemplo cargados'); ctx.go('inicio');
  }));
  el.querySelector('#wipe')?.addEventListener('click', async () => {
    if (!await confirmar('Se borra todo lo cargado en este navegador. ¿Seguro?', { danger: true, ok: 'Borrar todo' })) return;
    db.wipeDemo(); location.reload();
  });
}

function provForm(p, ctx) {
  p = p || { nombre: '', telefono: '', dias_visita: '', notas: '' };
  modal({
    title: p.id ? 'Editar proveedor' : 'Nuevo proveedor',
    body: `<form id="fpv" class="stack">
      <label>Nombre<input name="nombre" value="${esc(p.nombre)}" required></label>
      <label>WhatsApp <small class="muted">(con código de área, ej: 2291 401234)</small><input name="telefono" value="${esc(p.telefono || '')}" inputmode="tel"></label>
      <label>Días de visita / entrega<input name="dias_visita" value="${esc(p.dias_visita || '')}" placeholder="Ej: martes y viernes"></label>
      <label>Notas<input name="notas" value="${esc(p.notas || '')}" placeholder="Ej: pedido mínimo, condiciones de pago"></label></form>`,
    footer: '<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>Guardar</button>',
    onMount(el, close) {
      const f = el.querySelector('#fpv');
      const save = (e) => { e?.preventDefault(); if (!f.reportValidity()) return; busy(el.querySelector('[data-save]'), async () => {
        const d = Object.fromEntries(new FormData(f));
        d.nombre = d.nombre.trim();
        if (p.id) await update('proveedores', p.id, d); else await insert('proveedores', d);
        toast('Proveedor guardado ✓'); close(); ctx.refresh();
      }); };
      f.onsubmit = save; el.querySelector('[data-save]').onclick = save;
    },
  });
}
