// Estado en memoria + operaciones de negocio (stock, precios, etc.)
import { db, TABLES, isDemo, faltaFuncionStock, pendientes, subirPendientes, esErrorDeRed } from './db.js';
import { guardarCopia, leerCopia } from './copia-local.js';
import { uid, round2, hoy, addDays, toast } from './ui.js';

export const DEFAULT_AJUSTES = {
  negocio: 'Kiosco Fassa',
  medios: ['Efectivo', 'Transferencia / QR', 'Débito', 'Crédito'],
  redondeo: 10,          // los precios de venta se redondean hacia arriba a este múltiplo
  margen_defecto: 40,    // % de ganancia sugerido para productos nuevos
  dias_alerta_venc: 15,  // avisar vencimientos con esta anticipación
  vendedores: ['Fabri', 'Eze'],
};

// Vendedor activo: se recuerda en cada dispositivo.
const VKEY = 'kiosco_vendedor';
export function getVendedor() {
  // Solo vale si se eligió hoy: cada día arranca preguntando quién atiende.
  let v = '';
  try {
    if (localStorage.getItem(VKEY + '_fecha') === new Date().toLocaleDateString('sv-SE')) v = localStorage.getItem(VKEY) || '';
  } catch { /* sin storage */ }
  return store.ajustes.vendedores?.includes(v) ? v : '';
}
export function setVendedor(v) {
  try { localStorage.setItem(VKEY, v); localStorage.setItem(VKEY + '_fecha', new Date().toLocaleDateString('sv-SE')); } catch { /* sin storage */ }
}

// Vendedor predeterminado: el de la última venta cargada hoy (en cualquier dispositivo).
// Si todavía no hay ventas hoy, el último usado en este dispositivo.
export function vendedorActual(fecha) {
  const vs = store.ajustes.vendedores || [];
  const hoyStr = fecha || new Date().toLocaleDateString('sv-SE');
  const ult = (store.data.ventas || []).filter((v) => v.fecha === hoyStr && v.vendedor && vs.includes(v.vendedor))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  return ult?.vendedor || getVendedor() || '';
}

export const TIPOS_EGRESO = ['Pago a proveedor', 'Gastos del local (luz, alquiler, etc.)', 'Sueldos / ayudante', 'Retiro del dueño', 'Otros'];

export const TIPOS_MOV = {
  venta: 'Venta', ingreso: 'Ingreso de mercadería', ajuste: 'Ajuste / conteo',
  merma: 'Merma / rotura / vencido', consumo: 'Consumo propio', inicial: 'Stock inicial',
};

const DEFAULT_CATEGORIAS = [
  { nombre: 'Cigarrillos', color: '#64748b' },
  { nombre: 'Golosinas', color: '#db2777' },
  { nombre: 'Bebidas', color: '#0284c7' },
  { nombre: 'Almacén y snacks', color: '#d97706' },
  { nombre: 'Varios (cargas, librería, regalería)', color: '#7c3aed' },
];

export const store = { data: {}, ajustes: { ...DEFAULT_AJUSTES } };

export const all = (t) => store.data[t] || (store.data[t] = []);
export const byId = (t, id) => all(t).find((r) => r.id === id);
export const productosActivos = () => all('productos').filter((p) => p.activo !== false)
  .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
export const categoriasOrden = () => [...all('categorias')].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
// Categoría con la que se cuenta una venta: si es de un producto, la que el producto tiene AHORA
// (si se le cambia la categoría en Stock, sus ventas pasan a la nueva); si no, la elegida al vender.
export const catDeVenta = (v) => (v.producto_id && byId('productos', v.producto_id)?.categoria_id) || v.categoria_id || null;
export const catNombre = (id) => byId('categorias', id)?.nombre || 'Sin categoría';
export const catColor = (id) => byId('categorias', id)?.color || '#94a3b8';
export const provNombre = (id) => byId('proveedores', id)?.nombre || 'Sin proveedor';
export const esEfectivo = (medio) => /efectivo/i.test(medio || '');

let ultimoRefresco = Date.now();
export let datosDe = null; // null = del servidor; si no, fecha de la copia local que se está usando
export async function loadAll() {
  if (!isDemo) await subirPendientes().catch(() => {}); // primero subir lo que quedó pendiente
  try {
    const res = await Promise.all(TABLES.map((t) => db.list(t)));
    TABLES.forEach((t, i) => { store.data[t] = res[i]; });
    datosDe = null;
  } catch (e) {
    // sin internet: se abre con la última copia guardada en este dispositivo
    const copia = !isDemo && esErrorDeRed(e) ? await leerCopia() : null;
    if (!copia) throw e;
    TABLES.forEach((t) => { store.data[t] = copia.data[t] || []; });
    datosDe = copia.cuando;
  }
  aplicarPendientes();
  ultimoRefresco = Date.now();
  store.ajustes = { ...DEFAULT_AJUSTES, ...(byId('ajustes', 'general')?.data || {}) };
  if (!isDemo && datosDe === null) guardarCopia(store.data);
}

// Lo que todavía no se subió (cola sin internet) se vuelve a aplicar sobre lo que vino del servidor.
function aplicarPendientes(tablas) {
  for (const op of pendientes()) {
    if (op.k === 'stock') { if (!tablas || tablas.includes('productos')) { const p = byId('productos', op.id); if (p) p.stock = round2((+p.stock || 0) + op.delta); } continue; }
    if (tablas && !tablas.includes(op.t)) continue;
    if (op.k === 'insert' || op.k === 'upsert') for (const r of op.rows) { const cur = byId(op.t, r.id); if (cur) Object.assign(cur, r); else all(op.t).push({ ...r }); }
    else if (op.k === 'update') { const r = byId(op.t, op.id); if (r) Object.assign(r, op.patch); }
    else if (op.k === 'remove') store.data[op.t] = all(op.t).filter((r) => !op.ids.includes(r.id));
  }
}

// Guarda la copia local un ratito después de cada cambio (para abrir sin internet).
let tCopia = null;
function copiaPronto() { if (isDemo) return; clearTimeout(tCopia); tCopia = setTimeout(() => guardarCopia(store.data), 2000); }

export async function insert(t, rows) {
  rows = [].concat(rows).map((r) => ({ id: uid(), created_at: new Date().toISOString(), ...r }));
  await db.insert(t, rows);
  all(t).push(...rows);
  copiaPronto();
  return rows;
}

export async function upsert(t, rows) {
  rows = [].concat(rows);
  await db.upsert(t, rows);
  for (const r of rows) {
    const cur = byId(t, r.id);
    if (cur) Object.assign(cur, r); else all(t).push(r);
  }
  copiaPronto();
}

// Cambia solo los campos indicados de varios registros (nunca reescribe la fila entera,
// así no se pisan cambios hechos desde otro dispositivo). cambios = [{ id, ...campos }]
export async function actualizar(t, cambios) {
  for (let i = 0; i < cambios.length; i += 10) {
    await Promise.all(cambios.slice(i, i + 10).map(({ id, ...patch }) => update(t, id, patch)));
  }
}

// Stock actual en el servidor (Map id -> stock). Si no hay conexión usa la copia local.
export async function stockActual(ids) {
  let frescos = [];
  // con cambios sin subir, el número bueno es el de este dispositivo
  if (!pendientes().length) try { frescos = await db.getMany('productos', ids, 'id,stock'); } catch {}
  const m = new Map(ids.map((id) => [id, +byId('productos', id)?.stock || 0]));
  for (const r of frescos) { m.set(r.id, +r.stock || 0); const p = byId('productos', r.id); if (p) p.stock = r.stock; }
  return m;
}

// Suma/resta stock en el servidor (en un solo paso): nunca parte de la copia local,
// así las ventas de distintos dispositivos no se pisan.
let avisoStock = false;
async function sumarStock(deltas) {
  const ids = [...deltas.keys()].filter((id) => byId('productos', id) && deltas.get(id));
  for (let i = 0; i < ids.length; i += 10) {
    await Promise.all(ids.slice(i, i + 10).map(async (id) => {
      const nuevo = await db.sumarStock(id, deltas.get(id));
      const p = byId('productos', id);
      if (p) p.stock = nuevo ?? round2((+p.stock || 0) + deltas.get(id));
    }));
  }
  copiaPronto();
  if (faltaFuncionStock && !avisoStock) {
    avisoStock = true;
    toast('Falta correr la migración 3 en Supabase (stock seguro con varios dispositivos)', 'err');
  }
}

// Vuelve a traer del servidor algunas tablas (sin perder lo que está por subir).
export async function refrescarTablas(tablas) {
  const res = await Promise.all(tablas.map((t) => db.list(t)));
  tablas.forEach((t, i) => { store.data[t] = res[i]; });
  aplicarPendientes(tablas);
}

// Vuelve a traer los productos (y categorías) del servidor: lo que cargaron
// desde otro celu o compu aparece sin tener que recargar la app.
export async function refrescarCatalogo() {
  const [prods, cats] = await Promise.all([db.list('productos'), db.list('categorias')]);
  store.data.productos = prods; store.data.categorias = cats; ultimoRefresco = Date.now();
  aplicarPendientes(['productos', 'categorias']);
}
export const segDesdeRefresco = () => (Date.now() - ultimoRefresco) / 1000;

export async function update(t, id, patch) {
  await db.update(t, id, patch);
  const r = byId(t, id);
  if (r) Object.assign(r, patch);
  copiaPronto();
  return r;
}

export async function remove(t, ids) {
  ids = [].concat(ids);
  await db.remove(t, ids);
  store.data[t] = all(t).filter((r) => !ids.includes(r.id));
  copiaPronto();
}

export async function saveAjustes(patch) {
  // parte de lo último del servidor, así no pisa ajustes cambiados en otro dispositivo
  if (!pendientes().length) try { const [r] = await db.getMany('ajustes', ['general']); if (r?.data) store.ajustes = { ...DEFAULT_AJUSTES, ...r.data }; } catch {}
  store.ajustes = { ...store.ajustes, ...patch };
  await upsert('ajustes', [{ id: 'general', data: store.ajustes, created_at: new Date().toISOString() }]);
}

// ---------- Precios ----------
export function redondear(v) {
  const r = +store.ajustes.redondeo || 1;
  return Math.ceil(v / r - 1e-9) * r;
}
export const precioDesde = (costo, margen) => redondear((+costo || 0) * (1 + (+margen || 0) / 100));
export const margenDesde = (costo, precio) => (+costo > 0 ? round2(((+precio / +costo) - 1) * 100) : 0);

// ---------- Stock ----------
// items: [{producto_id, cantidad (+ suma / - resta), costo_unit?, precio_unit?, tipo?, nota?, ref?}]
export async function moverStock(items, { tipo, fecha = hoy(), nota = '', ref = null } = {}) {
  items = items.filter((i) => i.cantidad && byId('productos', i.producto_id));
  if (!items.length) return [];
  const movs = items.map((i) => {
    const p = byId('productos', i.producto_id);
    return {
      fecha, producto_id: p.id, tipo: i.tipo || tipo, cantidad: round2(i.cantidad),
      costo_unit: i.costo_unit ?? p.costo, precio_unit: i.precio_unit ?? p.precio,
      nota: i.nota ?? nota, ref: i.ref ?? ref,
    };
  });
  const saved = await insert('movimientos', movs);
  const deltas = new Map();
  for (const m of movs) deltas.set(m.producto_id, round2((deltas.get(m.producto_id) || 0) + m.cantidad));
  await sumarStock(deltas);
  return saved;
}

// Revierte (borra) los movimientos asociados a una referencia y devuelve el stock.
export async function anularMovimientos(ref) {
  const movs = all('movimientos').filter((m) => m.ref === ref);
  if (!movs.length) return;
  const deltas = new Map();
  for (const m of movs) if (byId('productos', m.producto_id)) deltas.set(m.producto_id, round2((deltas.get(m.producto_id) || 0) - m.cantidad));
  await sumarStock(deltas);
  await remove('movimientos', movs.map((m) => m.id));
}

export const stockBajo = (p) => +p.stock <= +(p.stock_minimo || 0);
export function cantidadSugerida(p) {
  const ideal = +p.stock_ideal || (+p.stock_minimo || 0) * 2 || 1;
  return Math.max(Math.ceil(ideal - (+p.stock || 0)), 1);
}

// ---------- Primer uso ----------
export async function seedIfEmpty() {
  if (!all('categorias').length) {
    await insert('categorias', DEFAULT_CATEGORIAS.map((c, i) => ({ ...c, orden: i })));
  }
  if (!byId('ajustes', 'general')) await saveAjustes({});
}

// ---------- Datos de ejemplo (para probar en modo demo) ----------
export async function cargarDatosEjemplo() {
  const cats = categoriasOrden();
  const C = (i) => cats[i]?.id || null;
  const provs = await insert('proveedores', [
    { nombre: 'Distribuidora Costa', telefono: '2291 400000', dias_visita: 'Lunes y jueves', notas: 'Golosinas y snacks' },
    { nombre: 'Tabacalera Sur', telefono: '2291 411111', dias_visita: 'Martes', notas: '' },
    { nombre: 'Bebidas del Atlántico', telefono: '2291 422222', dias_visita: 'Miércoles y sábado', notas: '' },
  ]);
  const P = (i) => provs[i].id;
  const base = [
    ['Marlboro Box 20', 0, 1, 3800, 18, 24, 20], ['Philip Morris Box 20', 0, 1, 3500, 18, 20, 15],
    ['Chesterfield 20', 0, 1, 3000, 18, 14, 10], ['Lucky Strike 20', 0, 1, 3300, 18, 5, 10],
    ['Alfajor Jorgito', 1, 0, 600, 60, 40, 24], ['Alfajor Guaymallén', 1, 0, 300, 70, 8, 30],
    ['Chicle Beldent', 1, 0, 450, 70, 30, 20], ['Turrón Misky', 1, 0, 250, 80, 3, 20],
    ['Chocolate Milka 55g', 1, 0, 1600, 50, 12, 10], ['Caramelos Sugus (u)', 1, 0, 40, 100, 150, 100],
    ['Coca-Cola 500ml', 2, 2, 1300, 45, 22, 24], ['Coca-Cola 1,5L', 2, 2, 2300, 40, 9, 12],
    ['Agua mineral 500ml', 2, 2, 650, 60, 30, 24], ['Speed 250ml', 2, 2, 1200, 50, 4, 12],
    ['Cerveza lata 473ml', 2, 2, 1500, 45, 36, 24], ['Gatorade 500ml', 2, 2, 1400, 45, 6, 12],
    ['Papas fritas 80g', 3, 0, 1300, 45, 10, 12], ['Galletitas Oreo', 3, 0, 1100, 45, 7, 10],
    ['Pan lactal', 3, 0, 2200, 35, 2, 5], ['Leche 1L', 3, 0, 1300, 30, 8, 12],
    ['Encendedor', 4, 0, 500, 100, 25, 10], ['Pilas AA (par)', 4, 0, 1500, 60, 6, 6],
    ['Cuaderno', 4, 0, 1800, 60, 5, 4], ['Protector solar sachet', 4, 0, 900, 70, 2, 10],
  ];
  const prods = await insert('productos', base.map(([nombre, ci, pi, costo, margen, stock, min]) => ({
    nombre, categoria_id: C(ci), proveedor_id: P(pi), codigo: '', unidad: 'u', costo, margen,
    precio: precioDesde(costo, margen), stock, stock_minimo: min, stock_ideal: min * 2,
    controla_vencimiento: [1, 2, 3].includes(ci), activo: true, notas: '',
  })));

  // 45 días de historia
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const medios = store.ajustes.medios;
  const ventas = []; const movs = []; const egresos = []; const cierres = [];
  const h = hoy();
  let caja = 20000;
  for (let d = 45; d >= 1; d--) {
    const f = addDays(h, -d);
    const finde = [0, 6].includes(new Date(f + 'T12:00').getDay());
    let efectivo = 0;
    cats.forEach((c, ci) => {
      const baseCat = [60000, 35000, 45000, 25000, 12000][ci] || 10000;
      medios.forEach((m, mi) => {
        const share = [0.55, 0.3, 0.1, 0.05][mi] || 0.05;
        const monto = Math.round(baseCat * share * (finde ? 1.4 : 1) * (0.6 + rnd() * 0.8) / 10) * 10;
        if (monto > 0) ventas.push({ fecha: f, categoria_id: c.id, medio_pago: m, monto, nota: 'Carga de cierre' });
        if (mi === 0) efectivo += monto;
      });
    });
    for (const p of prods) {
      const q = Math.floor(rnd() * (p.precio < 500 ? 12 : 5) * (finde ? 1.4 : 1));
      if (q > 0) movs.push({ fecha: f, producto_id: p.id, tipo: 'venta', cantidad: -q, costo_unit: p.costo, precio_unit: p.precio, nota: 'Cierre del día', ref: null });
    }
    let egEf = 0;
    if (d % 7 === 0) { egresos.push({ fecha: f, tipo: 'Pago a proveedor', medio_pago: 'Efectivo', monto: 85000, proveedor_id: P(0), descripcion: 'Pedido semanal' }); egEf += 85000; }
    // al cerrar, el dueño retira todo menos $20.000 de cambio
    const retiro = Math.max(caja + efectivo - egEf - 20000, 0);
    if (retiro) { egresos.push({ fecha: f, tipo: 'Retiro del dueño', medio_pago: 'Efectivo', monto: retiro, descripcion: 'Retiro al cierre' }); egEf += retiro; }
    const esperado = caja + efectivo - egEf;
    const contado = esperado + (rnd() < 0.2 ? -Math.round(rnd() * 3) * 500 : 0);
    cierres.push({ fecha: f, efectivo_inicial: caja, efectivo_esperado: esperado, efectivo_contado: contado, diferencia: contado - esperado, total_ventas: 0, notas: '' });
    caja = contado;
  }
  await insert('ventas', ventas);
  await insert('movimientos', movs);
  await insert('egresos', egresos);
  await insert('cierres', cierres);
  await insert('lotes', [
    { producto_id: prods[8].id, cantidad: 6, vencimiento: addDays(h, 5), estado: 'activo', nota: '' },
    { producto_id: prods[18].id, cantidad: 2, vencimiento: addDays(h, 2), estado: 'activo', nota: '' },
    { producto_id: prods[19].id, cantidad: 8, vencimiento: addDays(h, 12), estado: 'activo', nota: '' },
    { producto_id: prods[17].id, cantidad: 7, vencimiento: addDays(h, -1), estado: 'activo', nota: '' },
    { producto_id: prods[4].id, cantidad: 24, vencimiento: addDays(h, 60), estado: 'activo', nota: '' },
  ]);
}

export { isDemo };

// Ganancia bruta de unas ventas: precio cobrado − costo, solo las ventas con producto.
// Las cargadas por categoría (sin producto) no tienen costo: se suman aparte en sinCosto.
export function gananciaBruta(ventas) {
  const movs = new Map(); for (const m of all('movimientos')) if (m.tipo === 'venta' && m.ref) movs.set(m.ref, m);
  let ganancia = 0; let sinCosto = 0;
  for (const v of ventas) {
    if (!v.producto_id) { sinCosto += +v.monto; continue; }
    const m = movs.get(v.id); const cu = m?.costo_unit ?? byId('productos', v.producto_id)?.costo ?? 0;
    ganancia += +v.monto - (+cu || 0) * (+v.cantidad || 0);
  }
  return { ganancia: round2(ganancia), sinCosto: round2(sinCosto) };
}

