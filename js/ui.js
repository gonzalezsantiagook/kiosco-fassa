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

// ---------- Marca: logo de Kiosco Fassa (toldo + FASSA + — KIOSCO —) ----------
// Logo final: toldo de 5 paños (rojo/blanco) con la "A" en el último,
// "FASSA" y "KIOSCO" entre dos líneas rojas. Medidas tomadas del logo original.
function toldoPaths() {
  const w = 126; let out = '';
  for (let i = 0; i < 5; i++) {
    const x = i * w;
    out += i % 2 === 0
      ? `<path d="M${x} 0V97a63 63 0 0 0 ${w} 0V0Z" fill="var(--brand)"/>`
      : `<path d="M${x + 2} 8V97a61 61 0 0 0 ${w - 4} 0V8Z" fill="var(--paper)" stroke="var(--brand)" stroke-width="4"/>`;
  }
  return out + `<rect width="630" height="8" rx="3" fill="var(--brand)"/>
    <text x="567" y="118" text-anchor="middle" font-size="52" font-weight="600" fill="#fff" font-family="Jost, sans-serif">A</text>`;
}
export function toldoSVG(cls = '') {
  return `<svg class="toldo ${cls}" viewBox="0 0 630 162" aria-hidden="true">${toldoPaths()}</svg>`;
}
export function logoHTML({ size = 'md' } = {}) {
  if (size === 'xs') return `<div class="logo logo-xs" aria-label="Fassa Kiosco">${toldoSVG()}<span class="logo-word">FASSA</span></div>`;
  return `<div class="logo logo-${size}" role="img" aria-label="Fassa Kiosco"><svg class="logo-svg" viewBox="-6 -6 642 470">${toldoPaths()}
    <text x="15" y="367" textLength="605" lengthAdjust="spacing" font-size="152" font-weight="500" fill="var(--ink)" font-family="Jost, sans-serif">FASSA</text>
    <rect x="81" y="433.5" width="72" height="3" fill="var(--brand)"/><rect x="477" y="433.5" width="72" height="3" fill="var(--brand)"/>
    <text x="202" y="451" textLength="226" lengthAdjust="spacing" font-size="37" font-weight="400" fill="var(--ink)" font-family="Jost, sans-serif">KIOSCO</text>
  </svg></div>`;
}

// ---------- Íconos de línea ----------
const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  ventas: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 10v4M18 10v4"/>',
  cierre: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  stock: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  pedidos: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.6 12.2h11.6L22 7H6"/>',
  venc: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  informes: '<path d="M3 3v18h18"/><path d="M7.5 14v3M11.5 9v8M15.5 5v12M19.5 11v6"/>',
  ajustes: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  carga: '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  fiado: '<path d="M4 4h12a2 2 0 0 1 2 2v14l-3-2-3 2-3-2-3 2V6"/><path d="M8 9h6M8 13h4"/>',
  ranking: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  whatsapp: '<path d="M4 20l1.3-3.9A8 8 0 1 1 8 19z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-1.8-1.8l.8-1-1-2z"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  logout: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8M21 3v5h-5"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M5 7l1 13a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-13M9 7V4h6v3"/>',
  edit: '<path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z"/><path d="m14 7 3 3"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  scan: '<path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><path d="M7 8v8M10 8v8M13 8v8M17 8v8"/>',
  minus: '<path d="M5 12h14"/>',
  send: '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z"/>',
  tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  wand: '<path d="m15 4 5 5L9 20H4v-5z"/><path d="M19 2v3M17.5 3.5h3"/>',
};
export const icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;

// Convierte las marcas <i data-ic="nombre"></i> en íconos SVG, en cualquier parte de la página.
function hidratarIconos(root = document) {
  root.querySelectorAll?.('i[data-ic]').forEach((i) => { i.outerHTML = icon(i.dataset.ic); });
}
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  new MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) {
      if (n.matches?.('i[data-ic]')) n.outerHTML = icon(n.dataset.ic); else hidratarIconos(n);
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
}
