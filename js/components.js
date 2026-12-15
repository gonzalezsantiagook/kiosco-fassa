// Componentes reutilizables.
import { esc, money, num } from './ui.js';
import { productosActivos, catNombre } from './store.js';
import { escanear, camaraDisponible } from './scanner.js';
import { productoPorCodigo, productoPorCodigoFresco, claveCodigo, codigosDe } from './codigos.js';
import { toast } from './ui.js';
export { productoPorCodigo };

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function buscarProductos(q, limit = 8) {
  q = norm(q).trim();
  if (!q) return [];
  const words = q.split(/\s+/);
  const k = claveCodigo(q);
  const exacto = k ? productosActivos().filter((p) => codigosDe(p).some((c) => claveCodigo(c) === k)) : [];
  if (exacto.length) return exacto.slice(0, limit); // lector de código: coincidencia exacta primero
  return productosActivos()
    .filter((p) => words.every((w) => norm(p.nombre).includes(w) || norm(p.codigo).includes(w)))
    .slice(0, limit);
}

export const pareceCodigo = (s) => /^[0-9A-Za-z-]{6,}$/.test(String(s).trim()) && /\d{5,}/.test(s);

// Buscador de productos con lista desplegable. Soporta lector de código de barras
// (el lector "escribe" el código y presiona Enter).
export function productPicker(input, onPick, onUnknown) {
  const wrap = document.createElement('div');
  wrap.className = 'picker-list';
  const field = document.createElement('div');
  field.className = 'picker-field';
  input.replaceWith(field); field.append(input);
  if (camaraDisponible()) {
    const cam = document.createElement('button');
    cam.type = 'button'; cam.className = 'btn ghost cam-btn'; cam.title = 'Escanear con la cámara';
    cam.innerHTML = '<i data-ic="scan"></i>';
    cam.onclick = () => {
      const cerrar = escanear({ titulo: 'Escanear productos', continuo: true, onCode: async (code) => {
        const p = await productoPorCodigoFresco(code);
        if (p) { onPick(p); return `✓ ${p.nombre}`; }
        if (onUnknown) { cerrar(); onUnknown(code); return; }
        return `El código ${code} no está cargado`;
      } });
    };
    field.append(cam);
  }
  field.append(wrap);
  input.setAttribute('autocomplete', 'off');
  input.dataset.scan = 'picker'; // el lector global no intercepta este campo
  let results = []; let sel = 0;

  const draw = () => {
    if (!results.length) { wrap.innerHTML = input.value.trim() ? '<div class="picker-empty">Sin resultados</div>' : ''; return; }
    wrap.innerHTML = results.map((p, i) => `<div class="picker-item ${i === sel ? 'sel' : ''}" data-i="${i}">
      <span>${esc(p.nombre)} <small class="muted">${esc(catNombre(p.categoria_id))}</small></span>
      <span class="muted">${money(p.precio)} · stock ${num(p.stock)}</span></div>`).join('');
  };
  const pick = (p) => { if (!p) return; input.value = ''; results = []; draw(); onPick(p); input.focus(); };

  input.addEventListener('input', () => { results = buscarProductos(input.value); sel = 0; draw(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, results.length - 1); draw(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); draw(); e.preventDefault(); }
    if (e.key === 'Tab' && pareceCodigo(input.value.trim())) e = { key: 'Enter', preventDefault: () => e.preventDefault() }; // lectores que terminan con Tab
    if (e.key === 'Enter') {
      e.preventDefault();
      const v = input.value.trim();
      // Un código de barras (pistolita): solo vale la coincidencia exacta del código leído,
      // nunca un producto "parecido" de la lista.
      if (pareceCodigo(v)) {
        input.value = ''; results = []; draw();
        productoPorCodigoFresco(v).then((p) => {
          if (p) { onPick(p); input.focus(); } else if (onUnknown) onUnknown(v); else toast(`El código ${v} no está cargado`, 'err');
        });
        return;
      }
      pick(results[sel]);
    }
    if (e.key === 'Escape') { input.value = ''; results = []; draw(); }
  });
  wrap.addEventListener('mousedown', (e) => {
    const it = e.target.closest('.picker-item');
    if (it) { e.preventDefault(); pick(results[+it.dataset.i]); }
  });
  input.addEventListener('blur', () => setTimeout(() => { wrap.innerHTML = ''; }, 150));
}

export const medioChips = (medios, actual, name = 'medio') => `<div class="chips">${medios.map((m) =>
  `<label class="chip"><input type="radio" name="${name}" value="${esc(m)}" ${m === actual ? 'checked' : ''}><span>${esc(m)}</span></label>`).join('')}</div>`;
