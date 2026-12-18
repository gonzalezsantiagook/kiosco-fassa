// Capa de datos: Supabase (producción) o localStorage (modo demo).
// La interfaz es la misma en los dos casos.
import { CONFIG } from './config.js';

export const TABLES = ['ajustes', 'categorias', 'proveedores', 'productos', 'movimientos',
  'ventas', 'egresos', 'cierres', 'pedidos', 'lotes', 'clientes', 'cuenta_movs', 'fondos', 'fondo_movs', 'gastos_fijos'];

export const isDemo = !CONFIG.SUPABASE_URL || !CONFIG.SUPABASE_ANON_KEY;

let client = null;
// Si la conexión está colgada, no esperar para siempre: a los 15 s se toma como "sin internet".
function fetchConTiempo(url, opts = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  opts.signal?.addEventListener('abort', () => ctrl.abort());
  return fetch(url, { ...opts, signal: ctrl.signal }).finally(() => clearTimeout(t));
}
async function sb() {
  if (!client) {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    client = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true },
      global: { fetch: fetchConTiempo },
    });
  }
  return client;
}

const LS_KEY = 'kiosco_demo_v1';
const lsLoad = () => { try { return JSON.parse(localStorage.getItem(LS_KEY)) || {}; } catch { return {}; } };
const lsSave = (d) => localStorage.setItem(LS_KEY, JSON.stringify(d));

function check({ error }) {
  if (error) throw new Error(error.message || String(error));
}

// Si la base todavía no tiene la columna "vendedor" (falta correr la migración),
// guarda igual sin ese dato en vez de fallar.
export let faltaMigracion = false;
export let faltaFuncionStock = false;
// Tablas que llegaron con la migración 4 (fiado). Si la base todavía no las tiene,
// la app funciona igual y la sección Fiado explica qué correr.
const OPCIONALES = ['clientes', 'cuenta_movs'];
export let faltaTablasFiado = false;
// Migración 6 (fondos y gastos fijos): lo mismo, la sección Cierre explica qué correr.
const OPCIONALES_FONDOS = ['fondos', 'fondo_movs', 'gastos_fijos'];
export let faltaTablasFondos = false;
async function conReintento(rows, fn) {
  const res = await fn(rows);
  if (res.error && /vendedor/.test(res.error.message || '')) {
    faltaMigracion = true;
    return fn(rows.map(({ vendedor, ...r }) => r));
  }
  return res;
}

export const db = {
  async getUser() {
    if (isDemo) return { email: 'modo demo' };
    let c = null;
    try { c = await sb(); } catch { /* sin internet y sin la librería guardada */ }
    if (c) {
      const { data, error } = await c.auth.getSession();
      if (data.session?.user) return data.session.user;
      if (navigator.onLine && !/fetch|network|load failed|abort/i.test(error?.message || '')) return null;
    }
    // Sin internet la sesión no se puede renovar: si ya había entrado en este dispositivo, sigue adentro
    // (al volver la conexión se renueva sola).
    try {
      const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x));
      return (k && JSON.parse(localStorage.getItem(k))?.user) || null;
    } catch { return null; }
  },

  async login(usuario, password) {
    if (isDemo) return { email: 'modo demo' };
    const email = usuario.includes('@') ? usuario.trim() : `${usuario.trim()}@${CONFIG.USER_DOMAIN}`;
    const c = await sb();
    const { data, error } = await c.auth.signInWithPassword({ email, password });
    if (error) throw new Error('Usuario o contraseña incorrectos');
    return data.user;
  },

  async logout() {
    if (isDemo) return;
    const c = await sb();
    await c.auth.signOut();
  },

  async list(table) {
    if (isDemo) return lsLoad()[table] || [];
    if (!navigator.onLine) { const e = new Error('Sin conexión'); e.reintentar = true; throw e; }
    const c = await sb();
    const out = [];
    for (let from = 0; ; from += 1000) {
      const res = await c.from(table).select('*').order('created_at').range(from, from + 999);
      if (res.error && OPCIONALES_FONDOS.includes(table) && /PGRST205|42P01|does not exist|Could not find the table/i.test(`${res.error.code} ${res.error.message}`)) {
        faltaTablasFondos = true; return [];
      }
      if (OPCIONALES_FONDOS.includes(table) && !res.error) faltaTablasFondos = false;
      if (res.error && OPCIONALES.includes(table) && /PGRST205|42P01|does not exist|Could not find the table/i.test(`${res.error.code} ${res.error.message}`)) {
        faltaTablasFiado = true; return [];
      }
      if (OPCIONALES.includes(table) && !res.error) faltaTablasFiado = false;
      if (res.error && errorDeRed(res)) { const e = new Error(res.error.message); e.reintentar = true; marcarConexion(false); throw e; }
      check(res);
      out.push(...res.data);
      if (res.data.length < 1000) break;
    }
    return out;
  },

  // Filas frescas del servidor por id (para no trabajar con datos viejos de este dispositivo).
  async getMany(table, ids, cols = '*') {
    ids = [...new Set(ids)];
    if (!ids.length) return [];
    if (isDemo) return (lsLoad()[table] || []).filter((r) => ids.includes(r.id));
    const c = await sb(); const out = [];
    for (let i = 0; i < ids.length; i += 200) {
      const res = await c.from(table).select(cols).in('id', ids.slice(i, i + 200));
      check(res); out.push(...res.data);
    }
    return out;
  },

  // Suma delta al stock en el servidor en un solo paso (función ajustar_stock).
  // Devuelve el stock nuevo, o null si quedó en la cola para subir después.
  async sumarStock(id, delta) {
    if (isDemo) { // operación sincrónica: atómica entre pestañas
      const d = lsLoad(); const r = (d.productos || []).find((x) => x.id === id);
      if (!r) return null;
      r.stock = Math.round(((+r.stock || 0) + delta) * 100) / 100; lsSave(d); return r.stock;
    }
    return escribir({ k: 'stock', id, delta });
  },

  async insert(table, rows) {
    if (!rows.length) return;
    if (isDemo) {
      const d = lsLoad();
      (d[table] ||= []).push(...rows);
      return lsSave(d);
    }
    return escribir({ k: 'insert', t: table, rows });
  },

  async upsert(table, rows) {
    if (!rows.length) return;
    if (isDemo) {
      const d = lsLoad();
      const arr = (d[table] ||= []);
      for (const r of rows) {
        const i = arr.findIndex((x) => x.id === r.id);
        if (i >= 0) arr[i] = { ...arr[i], ...r }; else arr.push(r);
      }
      return lsSave(d);
    }
    return escribir({ k: 'upsert', t: table, rows });
  },

  async update(table, id, patch) {
    if (isDemo) {
      const d = lsLoad();
      const r = (d[table] || []).find((x) => x.id === id);
      if (r) Object.assign(r, patch);
      return lsSave(d);
    }
    return escribir({ k: 'update', t: table, id, patch });
  },

  async remove(table, ids) {
    ids = [].concat(ids);
    if (!ids.length) return;
    if (isDemo) {
      const d = lsLoad();
      d[table] = (d[table] || []).filter((x) => !ids.includes(x.id));
      return lsSave(d);
    }
    return escribir({ k: 'remove', t: table, ids });
  },

  // Solo modo demo: borra todo.
  wipeDemo() { localStorage.removeItem(LS_KEY); },
};

// =====================================================================
//  SIN INTERNET
//  Cada cambio se intenta guardar en el servidor. Si no hay conexión (o el
//  servidor no responde) queda en una cola en este dispositivo y se sube solo,
//  en el mismo orden, apenas vuelve internet. Mientras tanto la app sigue
//  funcionando con los datos de este dispositivo.
// =====================================================================
const COLA_KEY = 'kiosco_pendientes';
const FALLIDAS_KEY = 'kiosco_no_subidas';
let cola = (() => { try { return JSON.parse(localStorage.getItem(COLA_KEY)) || []; } catch { return []; } })();
const guardarCola = () => { try { localStorage.setItem(COLA_KEY, JSON.stringify(cola)); } catch { /* lleno */ } };
export let sinConexion = false;
let subiendo = false;

export const pendientes = () => cola.slice();
export const estadoRed = () => ({ sinConexion, pendientes: cola.length, subiendo,
  ventas: cola.reduce((a, op) => a + (op.k === 'insert' && op.t === 'ventas' ? op.rows.length : 0), 0) });
const avisar = () => window.dispatchEvent(new CustomEvent('kiosco:red', { detail: estadoRed() }));
function marcarConexion(ok) { if (sinConexion === !ok) return; sinConexion = !ok; avisar(); }

// ¿El error es por falta de conexión / servidor caído (se reintenta) o es un error de datos?
function errorDeRed(res) {
  const st = res?.status ?? 0; const m = `${res?.error?.message || ''} ${res?.error?.code || ''}`;
  return st === 0 || st >= 500 || st === 401 || st === 408 || st === 429 || /fetch|network|load failed|abort|timeout|JWT/i.test(m);
}
export function esErrorDeRed(e) { return !!e?.reintentar || !navigator.onLine || /fetch|network|load failed|abort|timeout/i.test(e?.message || ''); }

async function ejecutar(op, deCola) {
  const c = await sb();
  const fallo = (res) => { const e = new Error(res.error.message || String(res.error)); e.reintentar = errorDeRed(res); throw e; };
  const ok = (res) => { if (res.error) fallo(res); return res; };
  switch (op.k) {
    case 'insert': // desde la cola: si ya se había subido, no se duplica
      ok(await conReintento(op.rows, (r) => (deCola ? c.from(op.t).upsert(r, { onConflict: 'id', ignoreDuplicates: true }) : c.from(op.t).insert(r))));
      return undefined;
    case 'upsert': ok(await conReintento(op.rows, (r) => c.from(op.t).upsert(r))); return undefined;
    case 'update': ok(await c.from(op.t).update(op.patch).eq('id', op.id)); return undefined;
    case 'remove':
      for (let i = 0; i < op.ids.length; i += 200) ok(await c.from(op.t).delete().in('id', op.ids.slice(i, i + 200)));
      return undefined;
    case 'stock': {
      const res = await c.rpc('ajustar_stock', { p_id: op.id, p_delta: op.delta });
      if (!res.error) { faltaFuncionStock = false; return res.data == null ? null : +res.data; }
      if (errorDeRed(res) && !/PGRST202|42883/.test(res.error.code || '')) fallo(res);
      faltaFuncionStock = true; // falta la migración 3: leer y escribir
      const cur = ok(await c.from('productos').select('stock').eq('id', op.id).maybeSingle());
      if (!cur.data) return null;
      const nuevo = Math.round(((+cur.data.stock || 0) + op.delta) * 100) / 100;
      ok(await c.from('productos').update({ stock: nuevo }).eq('id', op.id));
      return nuevo;
    }
    default: return undefined;
  }
}

async function escribir(op) {
  if (cola.length || !navigator.onLine) { encolar(op); subirPendientes(); return null; }
  try { const r = await ejecutar(op, false); marcarConexion(true); return r; }
  catch (e) {
    if (!e.reintentar) throw e;
    encolar(op); marcarConexion(false); reintentarPronto(); return null;
  }
}

function encolar(op) { cola.push({ ...op, cuando: Date.now() }); guardarCola(); avisar(); }

let timer = null;
function reintentarPronto(ms = 15000) { clearTimeout(timer); timer = setTimeout(() => subirPendientes(), ms); }

// Sube la cola en orden. Devuelve true si quedó vacía.
export async function subirPendientes() {
  if (isDemo) return true;
  if (subiendo) return false;
  if (!cola.length) { if (navigator.onLine) marcarConexion(true); return true; }
  subiendo = true; avisar();
  try {
    while (cola.length) {
      const op = cola[0];
      try { await ejecutar(op, true); marcarConexion(true); }
      catch (e) {
        if (e.reintentar) { marcarConexion(false); reintentarPronto(); return false; }
        // error de datos: no trabar la cola; se guarda aparte para revisar
        try { const f = JSON.parse(localStorage.getItem(FALLIDAS_KEY) || '[]'); f.push({ ...op, error: e.message }); localStorage.setItem(FALLIDAS_KEY, JSON.stringify(f.slice(-200))); } catch { /* */ }
        window.dispatchEvent(new CustomEvent('kiosco:no-subido', { detail: { op, error: e.message } }));
      }
      cola.shift(); guardarCola(); avisar();
    }
    window.dispatchEvent(new CustomEvent('kiosco:subido'));
    return true;
  } finally { subiendo = false; avisar(); }
}

if (!isDemo) {
  window.addEventListener('online', () => subirPendientes());
  window.addEventListener('offline', () => marcarConexion(false));
  if (cola.length) setTimeout(() => subirPendientes(), 2000);
}
