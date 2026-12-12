import { db, isDemo } from './db.js';
import { loadAll, seedIfEmpty, store } from './store.js';
import { esc, toast, hoy, fmtLargo, logoHTML } from './ui.js';
import * as inicio from './views/inicio.js';
import * as ventas from './views/ventas.js';
import * as cierre from './views/cierre.js';
import * as stock from './views/stock.js';
import * as pedidos from './views/pedidos.js';
import * as vencimientos from './views/vencimientos.js';
import * as informes from './views/informes.js';
import * as ajustes from './views/ajustes.js';

const ROUTES = {
  inicio: { title: 'Inicio', icon: '🏠', view: inicio },
  ventas: { title: 'Ventas del día', icon: '💵', view: ventas },
  cierre: { title: 'Cierre de caja', icon: '🔒', view: cierre },
  stock: { title: 'Stock y productos', icon: '📦', view: stock },
  pedidos: { title: 'Pedidos a proveedores', icon: '🛒', view: pedidos },
  vencimientos: { title: 'Vencimientos', icon: '⏰', view: vencimientos },
  informes: { title: 'Informes', icon: '📊', view: informes },
  ajustes: { title: 'Ajustes', icon: '⚙️', view: ajustes },
};

const app = document.getElementById('app');
const routeName = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || 'inicio');
const ctx = { refresh: () => renderRoute(), go: (r) => { location.hash = '#/' + r; } };

function renderLogin(error = '') {
  app.innerHTML = `<div class="login-wrap"><form class="login card" id="login">
    ${logoHTML({ size: 'lg' })}
    <p class="muted login-sub">Stock y caja · Ingresá con tu usuario</p>
    <label>Usuario<input name="u" autocomplete="username" required autofocus></label>
    <label>Contraseña<input name="p" type="password" autocomplete="current-password" required></label>
    ${error ? `<p class="error">${esc(error)}</p>` : ''}
    <button class="btn primary big" type="submit">Entrar</button></form></div>`;
  app.querySelector('#login').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const btn = e.target.querySelector('button');
    btn.disabled = true; btn.textContent = 'Entrando…';
    try { await db.login(f.get('u'), f.get('p')); await start(); }
    catch (err) { renderLogin(err.message); }
  };
}

function renderShell() {
  app.innerHTML = `
  ${isDemo ? '<div class="demo-banner">MODO DEMO · los datos se guardan solo en este navegador. Configurá Supabase para usarlo de verdad (ver README).</div>' : ''}
  <div class="shell">
    <aside class="sidebar" id="sidebar">
      <div class="brand">${logoHTML({ size: 'sm' })}<small id="brand-name">Stock y caja</small></div>
      <nav>${Object.entries(ROUTES).map(([k, r]) => `<a href="#/${k}" data-r="${k}"><span>${r.icon}</span>${r.title}</a>`).join('')}</nav>
      <div class="sidebar-foot">
        <button class="btn ghost small" id="btn-reload" title="Traer los últimos datos">↻ Actualizar datos</button>
        ${isDemo ? '' : '<button class="btn ghost small" id="btn-logout">Salir</button>'}
      </div>
    </aside>
    <div class="backdrop" id="backdrop"></div>
    <main>
      <header class="topbar">
        <button class="icon-btn menu-btn" id="menu-btn" aria-label="Menú">☰</button>
        <h2 id="page-title"></h2>
        <span class="muted today">${fmtLargo(hoy())}</span>
      </header>
      <div id="view" class="view"></div>
    </main>
  </div>`;
  const sb = app.querySelector('#sidebar');
  const toggle = (open) => { sb.classList.toggle('open', open); app.querySelector('#backdrop').classList.toggle('show', open); };
  app.querySelector('#menu-btn').onclick = () => toggle(true);
  app.querySelector('#backdrop').onclick = () => toggle(false);
  sb.querySelectorAll('nav a').forEach((a) => a.addEventListener('click', () => toggle(false)));
  app.querySelector('#btn-reload').onclick = async () => { await reload(); toast('Datos actualizados'); };
  const lo = app.querySelector('#btn-logout');
  if (lo) lo.onclick = async () => { await db.logout(); renderLogin(); };
}

function renderRoute() {
  const view = document.getElementById('view');
  if (!view) return;
  const name = ROUTES[routeName()] ? routeName() : 'inicio';
  const r = ROUTES[name];
  document.getElementById('page-title').textContent = r.title;
  document.querySelectorAll('.sidebar nav a').forEach((a) => a.classList.toggle('active', a.dataset.r === name));
  document.title = `${r.title} · ${store.ajustes.negocio}`;
  try { r.view.render(view, ctx); }
  catch (e) { console.error(e); view.innerHTML = `<div class="card error">Error al mostrar la pantalla: ${esc(e.message)}</div>`; }
}

async function reload() {
  await loadAll();
  renderRoute();
}

async function start() {
  app.innerHTML = '<div class="loading">Cargando…</div>';
  try {
    await loadAll();
    await seedIfEmpty();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<div class="login-wrap"><div class="card login"><h2>No se pudieron cargar los datos</h2>
      <p class="error">${esc(e.message)}</p><p class="muted">Revisá la conexión a internet y la configuración de Supabase.</p>
      <button class="btn primary" onclick="location.reload()">Reintentar</button></div></div>`;
    return;
  }
  renderShell();
  renderRoute();
}

window.addEventListener('hashchange', renderRoute);

// Si la app quedó abierta en otro dispositivo, refresca al volver a la pestaña.
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (!isDemo && hiddenAt && Date.now() - hiddenAt > 60000 && !document.querySelector('.modal-bg')) {
    reload().catch(() => {});
  }
});

(async () => {
  const user = await db.getUser().catch(() => null);
  if (user) start(); else renderLogin();
})();
