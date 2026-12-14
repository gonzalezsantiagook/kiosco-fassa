// Capa de datos: Supabase (producción) o localStorage (modo demo).
// La interfaz es la misma en los dos casos.
import { CONFIG } from './config.js';

export const TABLES = ['ajustes', 'categorias', 'proveedores', 'productos', 'movimientos',
  'ventas', 'egresos', 'cierres', 'pedidos', 'lotes'];

export const isDemo = !CONFIG.SUPABASE_URL || !CONFIG.SUPABASE_ANON_KEY;

let client = null;
async function sb() {
  if (!client) {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    client = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true },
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
    const c = await sb();
    const { data } = await c.auth.getSession();
    return data.session?.user || null;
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
    const c = await sb();
    const out = [];
    for (let from = 0; ; from += 1000) {
      const res = await c.from(table).select('*').order('created_at').range(from, from + 999);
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
  // Si la base todavía no tiene la función (falta la migración 3), lee y escribe.
  async sumarStock(id, delta) {
    if (isDemo) { // operación sincrónica: atómica entre pestañas
      const d = lsLoad(); const r = (d.productos || []).find((x) => x.id === id);
      if (!r) return null;
      r.stock = Math.round(((+r.stock || 0) + delta) * 100) / 100; lsSave(d); return r.stock;
    }
    const c = await sb();
    const res = await c.rpc('ajustar_stock', { p_id: id, p_delta: delta });
    if (!res.error) { faltaFuncionStock = false; return res.data == null ? null : +res.data; }
    if (!/ajustar_stock|function|PGRST202|42883/i.test(`${res.error.code} ${res.error.message}`)) check(res);
    faltaFuncionStock = true;
    const cur = await c.from('productos').select('stock').eq('id', id).single(); check(cur);
    const nuevo = Math.round(((+cur.data.stock || 0) + delta) * 100) / 100;
    check(await c.from('productos').update({ stock: nuevo }).eq('id', id));
    return nuevo;
  },

  async insert(table, rows) {
    if (!rows.length) return;
    if (isDemo) {
      const d = lsLoad();
      (d[table] ||= []).push(...rows);
      return lsSave(d);
    }
    const c = await sb();
    check(await conReintento(rows, (r) => c.from(table).insert(r)));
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
    const c = await sb();
    check(await conReintento(rows, (r) => c.from(table).upsert(r)));
  },

  async update(table, id, patch) {
    if (isDemo) {
      const d = lsLoad();
      const r = (d[table] || []).find((x) => x.id === id);
      if (r) Object.assign(r, patch);
      return lsSave(d);
    }
    const c = await sb();
    check(await c.from(table).update(patch).eq('id', id));
  },

  async remove(table, ids) {
    ids = [].concat(ids);
    if (!ids.length) return;
    if (isDemo) {
      const d = lsLoad();
      d[table] = (d[table] || []).filter((x) => !ids.includes(x.id));
      return lsSave(d);
    }
    const c = await sb();
    for (let i = 0; i < ids.length; i += 200) {
      check(await c.from(table).delete().in('id', ids.slice(i, i + 200)));
    }
  },

  // Solo modo demo: borra todo.
  wipeDemo() { localStorage.removeItem(LS_KEY); },
};
