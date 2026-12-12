// Componentes reutilizables.
import { esc, money, num } from './ui.js';
import { productosActivos, catNombre } from './store.js';

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function buscarProductos(q, limit = 8) {
  q = norm(q).trim();
  if (!q) return [];
  const words = q.split(/\s+/);
  return productosActivos()
    .filter((p) => (p.codigo && norm(p.codigo) === q) || words.every((w) => norm(p.nombre).includes(w) || norm(p.codigo).includes(w)))
    .slice(0, limit);
}

// Buscador de productos con lista desplegable. Soporta lector de código de barras
// (el lector "escribe" el código y presiona Enter).
export function productPicker(input, onPick) {
  const wrap = document.createElement('div');
  wrap.className = 'picker-list';
  input.parentNode.style.position = 'relative';
  input.after(wrap);
  input.setAttribute('autocomplete', 'off');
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
    if (e.key === 'Enter') { e.preventDefault(); pick(results[sel]); }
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
