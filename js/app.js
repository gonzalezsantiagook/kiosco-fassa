import { db, isDemo } from './db.js';
import { loadAll, seedIfEmpty, store, getVendedor, setVendedor } from './store.js';
import { esc, toast, hoy, fmtLargo, logoHTML, icon, modal } from './ui.js';
import * as inicio from './views/inicio.js';
import * as ventas from './views/ventas.js';
import * as cierre from './views/cierre.js';
import * as stock from './views/stock.js';
import * as carga from './views/carga.js';
import * as pedidos from './views/pedidos.js';
import * as vencimientos from './views/vencimientos.js';
import * as informes from './views/informes.js';
import * as ajustes from './views/ajustes.js';

const ROUTES = {
  inicio: { title: 'Inicio', short: 'Inicio', icon: 'home', view: inicio },
  ventas: { title: 'Ventas del día', short: 'Vender', icon: 'ventas', view: ventas },
  cierre: { title: 'Cierre de caja', short: 'Cierre', icon: 'cierre', view: cierre },
  stock: { title: 'Stock y productos', short: 'Stock', icon: 'stock', view: stock },
  carga: { title: 'Carga rápida de productos', short: 'Carga rápida', icon: 'carga', view: carga },
  pedidos: { title: 'Pedidos a proveedores', short: 'Pedidos', icon: 'pedidos', view: pedidos },
  vencimientos: { title: 'Vencimientos', short: 'Vencimientos', icon: 'venc', view: vencimientos },
  informes: { title: 'Informes', short: 'Informes', icon: 'informes', view: informes },
  ajustes: { title: 'Ajustes', short: 'Ajustes', icon: 'ajustes', view: ajustes },
};
const TABS = ['inicio', 'ventas', 'cierre', 'stock'];

const app = document.getElementById('app');
const routeName = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || 'inicio');
const ctx = { refresh: () => renderRoute(), go: (r) => { location.hash = '#/' + r; } };

function renderLogin(error = '') {
  app.innerHTML = `<div class="login-wrap"><form class="login" id="login">
    ${logoHTML({ size: 'lg' })}
    <p class="login-sub">Stock y caja</p>
    <label>Usuario<input name="u" autocomplete="username" autocapitalize="none" required autofocus></label>
    <label>Contraseña<input name="p" type="password" autocomplete="current-password" required></label>
    ${error ? `<p class="error">${esc(error)}</p>` : ''}
    <button class="btn primary big block" type="submit">Entrar</button></form></div>`;
  app.querySelector('#login').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const btn = e.target.querySelector('button');
    btn.disabled = true; btn.textContent = 'Entrando…';
    try { await db.login(f.get('u'), f.get('p')); await start(); }
    catch (err) { renderLogin(err.message); }
  };
}

const vendedorLabel = () => getVendedor() || 'Elegir vendedor';

export function elegirVendedor(onDone) {
  const vs = store.ajustes.vendedores || [];
  modal({
    title: '¿Quién está atendiendo?',
    body: `<p class="muted">Las ventas, gastos y cierres se registran a nombre de esta persona en este dispositivo.</p>
      <div class="vend-grid">${vs.map((v) => `<button class="vend-btn ${v === getVendedor() ? 'on' : ''}" data-v="${esc(v)}">${icon('user')}<span>${esc(v)}</span></button>`).join('')}</div>
      ${vs.length ? '' : '<p class="muted">No hay vendedores cargados. Agregalos en Ajustes.</p>'}`,
    onMount(el, close) {
      el.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => {
        setVendedor(b.dataset.v); close(); updateVendedorChip(); toast(`Atendiendo: ${b.dataset.v}`); onDone?.();
      }));
    },
  });
}
function updateVendedorChip() {
  document.querySelectorAll('.vend-chip span').forEach((s) => { s.textContent = vendedorLabel(); });
  document.querySelectorAll('.vend-chip').forEach((c) => c.classList.toggle('empty', !getVendedor()));
}

function renderShell() {
  const navLink = (k) => `<a href="#/${k}" data-r="${k}">${icon(ROUTES[k].icon)}<span>${ROUTES[k].title}</span></a>`;
  app.innerHTML = `
  ${isDemo ? '<div class="demo-banner">Modo demo · los datos se guardan solo en este navegador</div>' : ''}
  <div class="shell">
    <aside class="sidebar">
      <div class="brand">${logoHTML({ size: 'sm' })}</div>
      <nav>${Object.keys(ROUTES).map(navLink).join('')}</nav>
      <div class="sidebar-foot">
        <button class="side-btn" data-reload>${icon('refresh')}<span>Actualizar datos</span></button>
        ${isDemo ? '' : `<button class="side-btn" data-logout>${icon('logout')}<span>Salir</span></button>`}
      </div>
    </aside>
    <main>
      <header class="topbar">
        <div class="top-logo">${logoHTML({ size: 'xs' })}</div>
        <div class="top-title"><h1 id="page-title"></h1><span class="today">${fmtLargo(hoy())}</span></div>
        <button class="vend-chip" data-vend>${icon('user')}<span></span></button>
      </header>
      <div id="view" class="view"></div>
    </main>
    <nav class="tabbar">
      ${TABS.map((k) => `<a href="#/${k}" data-r="${k}">${icon(ROUTES[k].icon)}<span>${ROUTES[k].short}</span></a>`).join('')}
      <button data-more>${icon('more')}<span>Más</span></button>
    </nav>
  </div>`;
  updateVendedorChip();
  app.querySelectorAll('[data-vend]').forEach((b) => (b.onclick = () => elegirVendedor(() => renderRoute())));
  app.querySelectorAll('[data-reload]').forEach((b) => (b.onclick = async () => { await reload(); toast('Datos actualizados'); }));
  app.querySelectorAll('[data-logout]').forEach((b) => (b.onclick = logout));
  app.querySelector('[data-more]').onclick = () => {
    const extra = Object.keys(ROUTES).filter((k) => !TABS.includes(k));
    modal({
      title: 'Más opciones',
      body: `<div class="more-grid">${extra.map((k) => `<a href="#/${k}" data-close>${icon(ROUTES[k].icon)}<span>${ROUTES[k].short}</span></a>`).join('')}
        <button data-close data-reload2>${icon('refresh')}<span>Actualizar</span></button>
        ${isDemo ? '' : `<button data-close data-logout2>${icon('logout')}<span>Salir</span></button>`}</div>`,
      onMount(el) {
        el.querySelector('[data-reload2]').onclick = async () => { await reload(); toast('Datos actualizados'); };
        el.querySelector('[data-logout2]')?.addEventListener('click', logout);
      },
    });
  };
}

async function logout() { await db.logout(); renderLogin(); }

function renderRoute() {
  const view = document.getElementById('view');
  if (!view) return;
  const name = ROUTES[routeName()] ? routeName() : 'inicio';
  const r = ROUTES[name];
  document.getElementById('page-title').textContent = r.title;
  document.querySelectorAll('[data-r]').forEach((a) => a.classList.toggle('active', a.dataset.r === name));
  const more = document.querySelector('[data-more]');
  if (more) more.classList.toggle('active', !TABS.includes(name));
  document.title = `${r.title} · ${store.ajustes.negocio}`;
  try { r.view.render(view, ctx); }
  catch (e) { console.error(e); view.innerHTML = `<div class="card error">Error al mostrar la pantalla: ${esc(e.message)}</div>`; }
  window.scrollTo(0, 0);
}

async function reload() {
  await loadAll();
  renderRoute();
}

async function start() {
  app.innerHTML = `<div class="loading">${logoHTML({ size: 'md' })}</div>`;
  try {
    await loadAll();
    await seedIfEmpty();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<div class="login-wrap"><div class="login"><h2>No se pudieron cargar los datos</h2>
      <p class="error">${esc(e.message)}</p><p class="muted">Revisá la conexión a internet y volvé a intentar.</p>
      <button class="btn primary block" onclick="location.reload()">Reintentar</button></div></div>`;
    return;
  }
  renderShell();
  renderRoute();
  if (!getVendedor() && (store.ajustes.vendedores || []).length) elegirVendedor();
}

window.addEventListener('hashchange', () => renderRoute());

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
