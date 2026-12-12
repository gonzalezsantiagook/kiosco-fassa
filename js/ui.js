// Utilidades de formato, fechas y componentes de interfaz.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const fMoney = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const money = (n) => fMoney.format(+n || 0);
export const num = (n, d = 2) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: d }).format(+n || 0);
export const pct = (n) => (isFinite(n) ? num(n, 1) : '0') + '%';
export const toNum = (v) => parseFloat(String(v ?? '').replace(',', '.')) || 0;
export const round2 = (n) => Math.round((+n || 0) * 100) / 100;
export const uid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16);
  }));

// ---------- Fechas (siempre 'YYYY-MM-DD' en hora local) ----------
export const iso = (d) => {
  const z = new Date(d);
  return `${z.getFullYear()}-${String(z.getMonth() + 1).padStart(2, '0')}-${String(z.getDate()).padStart(2, '0')}`;
};
export const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const hoy = () => iso(new Date());
export const addDays = (s, n) => { const d = parseISO(s); d.setDate(d.getDate() + n); return iso(d); };
export const startOfWeek = (s) => { const d = parseISO(s); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return iso(d); };
export const startOfMonth = (s) => s.slice(0, 8) + '01';
export const endOfMonth = (s) => { const d = parseISO(startOfMonth(s)); d.setMonth(d.getMonth() + 1); d.setDate(0); return iso(d); };
export const daysBetween = (a, b) => Math.round((parseISO(b) - parseISO(a)) / 86400000);
export const fmtDate = (s) => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '');
export const fmtShort = (s) => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) : '');
export const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const fmtLargo = (s) => { const d = parseISO(s); return `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`; };
export const hora = (ts) => (ts ? new Date(ts).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '');

// ---------- Toast ----------
export function toast(msg, type = 'ok') {
  let box = document.getElementById('toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => t.classList.add('out'), 2600);
  setTimeout(() => t.remove(), 3000);
}

// ---------- Modal ----------
export function modal({ title, body, footer = '', wide = false, onMount }) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
    <header><h3>${esc(title)}</h3><button class="icon-btn" data-close aria-label="Cerrar">✕</button></header>
    <div class="modal-body">${body}</div>
    ${footer ? `<footer>${footer}</footer>` : ''}</div>`;
  document.body.appendChild(bg);
  document.body.classList.add('no-scroll');
  const el = bg.querySelector('.modal');
  const onKey = (e) => {
    const top = [...document.querySelectorAll('.modal-bg')].pop();
    if (e.key === 'Escape' && top === bg) { e.stopImmediatePropagation(); close(); }
  };
  const close = () => {
    bg.remove();
    document.removeEventListener('keydown', onKey);
    if (!document.querySelector('.modal-bg')) document.body.classList.remove('no-scroll');
  };
  document.addEventListener('keydown', onKey);
  bg.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  onMount?.(el, close);
  setTimeout(() => el.querySelector('[autofocus]')?.focus(), 30);
  return { el, close };
}

export function confirmar(msg, { ok = 'Confirmar', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    modal({
      title: 'Confirmar',
      body: `<p>${esc(msg)}</p>`,
      footer: `<button class="btn ghost" data-close>Cancelar</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(ok)}</button>`,
      onMount(el, close) {
        el.querySelector('[data-ok]').onclick = () => { done = true; close(); resolve(true); };
        el.closest('.modal-bg').addEventListener('click', (e) => {
          if (e.target.closest('[data-close]') && !done) resolve(false);
        });
      },
    });
  });
}

// Ejecuta una acción async mostrando estado en el botón y errores en un toast.
export async function busy(btn, fn) {
  if (btn?.disabled) return;
  const txt = btn?.innerHTML;
  if (btn) { btn.disabled = true; btn.innerHTML = 'Guardando…'; }
  try { return await fn(); }
  catch (e) { console.error(e); toast('Error: ' + e.message, 'err'); }
  finally { if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = txt; } }
}

// ---------- Gráficos simples (SVG/HTML, sin librerías) ----------
// Barras verticales de una sola serie. data: [{label, value, tip}]
export function barChart(data, { height = 180, fmt = money } = {}) {
  if (!data.length) return '<p class="muted">Sin datos.</p>';
  const max = Math.max(...data.map((d) => d.value), 1);
  const every = Math.ceil(data.length / 12);
  return `<div class="bars" style="--h:${height}px">${data.map((d, i) => `
    <div class="bar-col" tabindex="0">
      <div class="bar-tip">${esc(d.tip || d.label)}<b>${fmt(d.value)}</b></div>
      <div class="bar" style="height:${Math.max((d.value / max) * 100, d.value > 0 ? 1.5 : 0)}%"></div>
      <span class="bar-label">${i % every === 0 ? esc(d.label) : ''}</span>
    </div>`).join('')}</div>`;
}

// Barras horizontales con porcentaje. data: [{label, value, color?}]
export function hBars(data, { fmt = money } = {}) {
  const total = data.reduce((a, d) => a + d.value, 0);
  if (!total) return '<p class="muted">Sin datos en el período.</p>';
  const max = Math.max(...data.map((d) => d.value));
  return `<div class="hbars">${data.map((d) => `
    <div class="hbar-row">
      <span class="hbar-label">${d.color ? `<i class="dot" style="background:${esc(d.color)}"></i>` : ''}${esc(d.label)}</span>
      <div class="hbar-track"><div class="hbar" style="width:${(d.value / max) * 100}%"></div></div>
      <span class="hbar-val">${fmt(d.value)} <small>${pct((d.value / total) * 100)}</small></span>
    </div>`).join('')}</div>`;
}

// Descarga un CSV (separado por ; para que Excel en español lo abra bien).
export function downloadCSV(filename, rows) {
  const csv = rows.map((r) => r.map((c) => {
    const s = String(c ?? '');
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(';')).join('\n');
  downloadFile(filename, '﻿' + csv, 'text/csv;charset=utf-8');
}
export function downloadFile(filename, content, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- Marca: logo de Kiosco Fassa (toldo + "fassa.") ----------
export function toldoSVG(cls = '') {
  const w = 40.8; let panels = '';
  for (let i = 0; i < 5; i++) {
    const x = i * w; const red = i % 2 === 0;
    panels += `<path d="M${x + 1} 8 V34 a${w / 2 - 1} ${w / 2 - 1} 0 0 0 ${w - 2} 0 V8 Z" fill="${red ? 'var(--brand)' : 'var(--cream)'}" stroke="var(--brand)" stroke-width="2.4"/>`;
  }
  return `<svg class="toldo ${cls}" viewBox="0 0 204 56" aria-hidden="true">${panels}
    <rect x="0" y="0" width="204" height="12" rx="2" fill="var(--brand)"/>
    <text x="183.6" y="40" text-anchor="middle" font-size="13" font-weight="800" fill="#fff" font-family="Outfit, sans-serif">A</text></svg>`;
}
export function logoHTML({ size = 'md', sub = 'KIOSCO' } = {}) {
  return `<div class="logo logo-${size}">${toldoSVG()}<span class="logo-sub">${esc(sub)}</span><span class="logo-word">fassa<i>.</i></span></div>`;
}
