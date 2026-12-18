import { db, isDemo, estadoRed, subirPendientes } from './db.js';
import { loadAll, seedIfEmpty, store, vendedorActual, setVendedor, refrescarCatalogo, segDesdeRefresco, datosDe } from './store.js';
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
import * as fiado from './views/fiado.js';
import * as ranking from './views/ranking.js';
import { pareceCodigo } from './components.js';
import { productoPorCodigo, productoPorCodigoFresco, limpiarCodigo } from './codigos.js';
import { escanear, camaraDisponible } from './scanner.js';

const ROUTES = {
  inicio: { title: 'Inicio', short: 'Inicio', icon: 'home', view: inicio },
  ventas: { title: 'Ventas del día', short: 'Vender', icon: 'ventas', view: ventas },
  cierre: { title: 'Cierre y fondos', short: 'Cierre', icon: 'cierre', view: cierre },
  stock: { title: 'Stock y productos', short: 'Stock', icon: 'stock', view: stock },
  carga: { title: 'Carga rápida de productos', short: 'Carga rápida', icon: 'carga', view: carga },
  pedidos: { title: 'Pedidos a proveedores', short: 'Pedidos', icon: 'pedidos', view: pedidos },
  vencimientos: { title: 'Vencimientos', short: 'Vencimientos', icon: 'venc', view: vencimientos },
  fiado: { title: 'Fiado · cuentas de clientes', short: 'Fiado', icon: 'fiado', view: fiado },
  ranking: { title: 'Ranking semanal', short: 'Ranking', icon: 'ranking', view: ranking },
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
    <label>Usuario<input name="u" autocomplete="username" autocapitalize="none" required></label>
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

// El primero que abre el sistema en el día elige quién atiende; queda como predeterminado.
function preguntarQuienAtiende() {
  const vs = store.ajustes.vendedores || [];
  if (!vs.length || vendedorActual()) return;
  modal({
    title: '¿Quién está atendiendo?',
    body: `<p class="muted">Queda marcado en cada venta. Cuando cambie el turno, se cambia desde la misma venta.</p>
      <div class="vend-grid">${vs.map((v) => `<button class="vend-btn" data-v="${esc(v)}">${icon('user')}<span>${esc(v)}</span></button>`).join('')}</div>`,
    onMount(el, close) {
      el.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => {
        setVendedor(b.dataset.v); close(); toast(`Atiende: ${b.dataset.v}`); renderRoute();
      }));
    },
  });
}

// La rueda del mouse no cambia un campo numérico (si el cursor está adentro, el navegador sube/baja el número sin avisar).
document.addEventListener('wheel', (e) => { const a = document.activeElement; if (a?.type === 'number' && e.target === a) a.blur(); }, { passive: true });

// Lector de código de barras USB: "escribe" muy rápido y termina con Enter.
// Si se escanea fuera del buscador de productos (inicio, venta rápida, etc.),
// el producto va directo al carrito de Vender.
let scanBuf = '', scanLast = 0;
document.addEventListener('keydown', (e) => {
  const now = performance.now();
  if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
    // hasta 70 ms entre teclas: algunos lectores (y los Bluetooth) son más lentos
    scanBuf = (now - scanLast < 70 ? scanBuf : '') + e.key; scanLast = now; return;
  }
  if (e.key !== 'Enter' && e.key !== 'Tab') return; // hay lectores que terminan con Tab
  const code = limpiarCodigo(scanBuf); const largo = scanBuf.length; scanBuf = '';
  if (now - scanLast > 150 || largo < 6 || !pareceCodigo(code) || !document.querySelector('.tabbar')) return;
  const a = document.activeElement;
  if (a?.dataset?.scan === 'picker' || a?.name === 'codigo') return; // ya lo maneja ese campo
  if (document.querySelector('.scan-bg')) return;
  const modales = document.querySelectorAll('.modal-bg');
  const vr = ventas.ventaRapidaAbierta();
  if (modales.length) {
    // con la venta rápida abierta, cada escaneo suma ese producto
    if (vr && modales.length === 1) {
      e.preventDefault(); e.stopPropagation();
      if (a?.tagName === 'INPUT' && a.value.endsWith(code)) a.value = a.value.slice(0, -code.length);
      productoPorCodigoFresco(code).then((p) => (p ? vr(p) : toast(`El código ${code} no está cargado`, 'err')));
      return;
    }
    // ventanas para escanear códigos (revisar / asignar / producto nuevo): la pistola funciona sin hacer clic en el campo
    const dest = [...modales].pop().querySelector('[data-scan-dest]');
    if (dest && !dest.closest('[hidden]')) {
      e.preventDefault(); e.stopPropagation();
      if (a?.tagName === 'INPUT' && a.value.endsWith(code)) a.value = a.value.slice(0, -code.length);
      dest.value = code;
      dest.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      return;
    }
    // Cualquier otra ventana (ficha de producto, ingreso, etc.): el código NO se queda escrito en el
    // campo donde estaba el cursor (así se metió un código en el precio de un producto).
    if (a?.tagName === 'INPUT' && a.type !== 'search' && a.value.endsWith(code)) {
      e.preventDefault(); e.stopPropagation();
      a.value = a.value.slice(0, -code.length);
      a.dispatchEvent(new Event('input', { bubbles: true }));
      toast(`Se leyó el código ${code} con el cursor en un campo: no se escribió ahí. Para el código usá su campo.`, 'err');
    }
    return;
  }
  // Los buscadores (Stock, Cierre, Fiado) y la carga rápida reciben el código escrito a propósito.
  // En cualquier otro campo (nota, importe, etc.) la pistola manda: se borra lo que tipeó y se procesa el código.
  if (a?.id === 'q' || a?.type === 'search' || a?.tagName === 'TEXTAREA' || a?.isContentEditable) return;
  e.preventDefault(); e.stopPropagation();
  if (a?.tagName === 'INPUT' && a.value.endsWith(code)) a.value = a.value.slice(0, -code.length);
  manejarCodigo(code);
}, true);

// Qué hacer con un código leído (pistolita o botón Escanear):
// · en Stock: abrir la ficha o el alta del producto
// · en Ventas: lo que indique el modo (venta rápida al instante o carrito)
// · en el resto: si está cargado abre la venta rápida; si no, ofrece cargarlo al stock
async function manejarCodigo(code) {
  const r = routeName();
  const p = await productoPorCodigoFresco(code); // si no está acá, se consulta al servidor antes de decir que no existe
  if (r === 'stock') return stock.nuevoDesdeCodigo(code, ctx);
  if (r === 'ventas') return p ? ventas.escaneado(p, ctx) : ventas.codigoDesconocido(code, ctx);
  if (r === 'pedidos' && p) return pedidos.escaneado(p, ctx);
  return ventas.escaneoUniversal(code, ctx);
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
        <button type="button" id="red" class="red-chip" hidden></button>
      </header>
      <div id="view" class="view"></div>
      <button class="scan-fab" data-scan-btn aria-label="Escanear código">${icon('scan')}<span>Escanear</span></button>
    </main>
    <nav class="tabbar">
      ${TABS.slice(0, 2).map((k) => `<a href="#/${k}" data-r="${k}">${icon(ROUTES[k].icon)}<span>${ROUTES[k].short}</span></a>`).join('')}
      <button class="tab-scan" data-scan-btn aria-label="Escanear código"><b>${icon('scan')}</b><span>Escanear</span></button>
      ${TABS.slice(2).map((k) => `<a href="#/${k}" data-r="${k}">${icon(ROUTES[k].icon)}<span>${ROUTES[k].short}</span></a>`).join('')}
      <button data-more>${icon('more')}<span>Más</span></button>
    </nav>
  </div>`;
  app.querySelectorAll('[data-reload]').forEach((b) => (b.onclick = async () => { await reload(); toast('Datos actualizados'); }));
  app.querySelectorAll('[data-scan-btn]').forEach((b) => (b.onclick = () => {
    if (!camaraDisponible()) return toast('Este navegador no permite usar la cámara. Abrí el sistema en Chrome (Android) o Safari (iPhone).', 'err');
    escanear({ titulo: 'Escanear producto', onCode: manejarCodigo });
  }));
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

// ---------- Sin internet: aviso arriba ----------
let habiaPendientes = false; let ventasPendientes = 0;
function pintarRed() {
  const b = document.getElementById('red'); if (!b) return;
  const { sinConexion, pendientes, subiendo, ventas } = estadoRed();
  const queda = ventas ? `${ventas} venta${ventas === 1 ? '' : 's'} para subir` : `${pendientes} cambio${pendientes === 1 ? '' : 's'} para subir`;
  const off = sinConexion || !navigator.onLine;
  const desde = datosDe ? ` · datos del ${new Date(datosDe).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : '';
  let txt = '';
  if (subiendo && pendientes) txt = `Subiendo… (${queda})`;
  else if (off) txt = `Sin internet${pendientes ? ` · ${queda}` : ''}${desde}`;
  else if (pendientes) txt = queda;
  b.hidden = !txt; b.textContent = txt; b.className = 'red-chip' + (off ? ' off' : '');
  b.title = 'Las ventas y cambios se guardan en este dispositivo y se suben solos cuando vuelve internet. Tocá para reintentar.';
  b.onclick = () => subirPendientes();
}
window.addEventListener('kiosco:red', (e) => {
  pintarRed();
  if (e.detail.pendientes) { habiaPendientes = true; ventasPendientes = Math.max(ventasPendientes, e.detail.ventas); }
});
window.addEventListener('online', pintarRed);
window.addEventListener('offline', () => { pintarRed(); toast('Sin internet: podés seguir vendiendo, se guarda en este dispositivo', 'err'); });
window.addEventListener('kiosco:subido', () => {
  if (ventasPendientes) toast(`Volvió internet: se subieron ${ventasPendientes === 1 ? 'la venta hecha' : `las ${ventasPendientes} ventas hechas`} sin conexión ✓`);
  else if (habiaPendientes) toast('Volvió internet: se subió todo lo pendiente ✓');
  habiaPendientes = false; ventasPendientes = 0;
  sincronizar(true);
});
window.addEventListener('kiosco:no-subido', (e) => toast('Un cambio hecho sin internet no se pudo guardar: ' + e.detail.error, 'err'));

if ('serviceWorker' in navigator && !navigator.webdriver) { // (en pruebas automáticas no)
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

async function logout() {
  const { pendientes } = estadoRed();
  if (pendientes && !confirm(`Hay ${pendientes} cambio(s) sin subir porque no hay internet. Si salís ahora se suben cuando vuelvas a entrar en este dispositivo. ¿Salir igual?`)) return;
  await db.logout(); renderLogin();
}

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

// ---------- Varios dispositivos ----------
// Cada dispositivo trae del servidor lo que cargaron los otros: cada 45 s mientras la app
// está a la vista, al volver a la app y al cambiar de pantalla. Solo redibuja si no hay
// nada a medio cargar (ventanas abiertas, cámara o un campo en uso).
let sincronizando = false;
async function sincronizar(completo = false) {
  if (sincronizando || !document.querySelector('.tabbar')) return;
  sincronizando = true;
  try {
    await subirPendientes();
    if (completo) await loadAll(); else await refrescarCatalogo();
    pintarRed();
    const a = document.activeElement;
    const ocupado = document.querySelector('.modal-bg, .scan-bg') || (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName));
    if (!ocupado) renderRoute();
  } catch { /* sin conexión: se reintenta en la próxima vuelta */ } finally { sincronizando = false; }
}
let vueltas = 0;
setInterval(() => { if (document.visibilityState === 'visible') sincronizar(++vueltas % 4 === 0); }, 45000); // cada 3 min trae todo
let ocultoDesde = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { ocultoDesde = Date.now(); return; }
  sincronizar(Date.now() - ocultoDesde > 120000); // si estuvo un rato en otra app, trae todo (ventas, caja, etc.)
});
// Al entrar a pantallas con totales (caja, ventas, informes) se traen también las ventas de los otros dispositivos.
window.addEventListener('hashchange', () => {
  if (segDesdeRefresco() < 20) return;
  setTimeout(() => sincronizar(['cierre', 'ventas', 'inicio', 'informes', 'ranking', 'fiado'].includes(routeName())), 50);
});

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
  pintarRed();
  if (datosDe) toast('Sin internet: se abrió con los datos guardados en este dispositivo', 'err');
  preguntarQuienAtiende();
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
