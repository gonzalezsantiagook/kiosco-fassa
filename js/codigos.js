// Códigos de barras: una sola regla para guardar, comparar y validar.
// · Se ignoran espacios, puntos y guiones ("779 0895-000997" = "7790895000997").
// · Los ceros de adelante no cuentan (UPC-A de 12 dígitos = EAN-13 con 0 adelante).
// · Un producto puede tener más de un código (separados por coma), por ejemplo
//   cuando el fabricante cambia el envase o el pack trae otro código.
// · Un código no puede estar en dos productos.
import { all, productosActivos, refrescarCatalogo, store, saveAjustes, update } from './store.js';

export const limpiarCodigo = (c) => String(c ?? '').trim().replace(/[\s.\-_]/g, '').toUpperCase();
export const claveCodigo = (c) => { const l = limpiarCodigo(c); return /^\d+$/.test(l) ? l.replace(/^0+/, '') : l; };
export const codigosDe = (p) => String(p?.codigo || '').split(/[,;/|]+/).map(limpiarCodigo).filter(Boolean);
// Productos que no llevan código a propósito (hielo, sueltos, cargas): se venden a mano
// y no aparecen en el aviso "sin código".
export const noLlevaCodigo = (p) => (store.ajustes.sin_codigo || []).includes(p?.id);
export const faltaCodigo = (p) => !codigosDe(p).length && !noLlevaCodigo(p);
export async function marcarSinCodigo(id, si = true) {
  const set = new Set(store.ajustes.sin_codigo || []);
  if (si === set.has(id)) return;
  si ? set.add(id) : set.delete(id);
  await saveAjustes({ sin_codigo: [...set] });
}
export const unirCodigos = (lista) => [...new Set(lista.map(limpiarCodigo).filter(Boolean))].join(', ');

/** Producto activo que tiene ese código (o null). */
export function productoPorCodigo(c) {
  const k = claveCodigo(c); if (!k) return null;
  return productosActivos().find((p) => codigosDe(p).some((x) => claveCodigo(x) === k)) || null;
}
/** Cualquier producto (también archivado) que ya use ese código, salvo exceptId. */
export function duenoDelCodigo(c, exceptId) {
  const k = claveCodigo(c); if (!k) return null;
  return all('productos').find((p) => p.id !== exceptId && codigosDe(p).some((x) => claveCodigo(x) === k)) || null;
}
/** Valida el texto del campo código. Devuelve { codigo, error }. */
export function validarCodigos(texto, exceptId) {
  const lista = String(texto || '').split(/[,;/|]+/).map(limpiarCodigo).filter(Boolean);
  const vistos = new Set();
  for (const c of lista) {
    const k = claveCodigo(c);
    if (vistos.has(k)) return { error: `El código ${c} está repetido` };
    vistos.add(k);
    const d = duenoDelCodigo(c, exceptId);
    if (d) return { error: `El código ${c} ya es de "${d.nombre}"${d.activo === false ? ' (archivado)' : ''}` };
  }
  return { codigo: unirCodigos(lista) };
}
/** Productos que comparten un código (para avisar de errores viejos). */
export function codigosRepetidos() {
  const m = new Map();
  for (const p of all('productos')) for (const c of codigosDe(p)) { const k = claveCodigo(c); m.set(k, [...(m.get(k) || []), p]); }
  return [...m.entries()].filter(([, ps]) => new Set(ps.map((p) => p.id)).size > 1).map(([k, ps]) => ({ codigo: k, productos: ps }));
}

/** Busca el código; si no está en este dispositivo, trae el catálogo actualizado del
 *  servidor y vuelve a buscar (por si lo cargaron desde otro celu o compu). */
// Se usa con códigos ESCANEADOS: lo leído manda. Si el producto tenía guardado además un
// número dudoso (mala lectura vieja de la cámara), se limpia y el código queda confirmado.
export async function productoPorCodigoFresco(c) {
  let p = productoPorCodigo(c);
  if (!p) { try { await refrescarCatalogo(); } catch { return null; } p = productoPorCodigo(c); }
  if (p) confirmarLectura(p, c).catch(() => {});
  return p;
}

// ---------- Códigos dudosos (posible mala lectura de la cámara) ----------
// Dígito verificador de EAN-8 / UPC-A / EAN-13 / GTIN-14.
export function digitoOk(c) {
  c = limpiarCodigo(c);
  if (!/^\d+$/.test(c) || ![8, 12, 13, 14].includes(c.length)) return null; // otro tipo de código: no se puede verificar
  const d = [...c].map(Number); const chk = d.pop();
  const s = d.reverse().reduce((a, x, i) => a + x * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (s % 10)) % 10 === chk;
}
// En un kiosco argentino casi todo empieza con 779 (o 77 en los cortos). Los códigos de otros
// países existen (Nivea, Bic, Gizeh…), pero muchas malas lecturas de cámara caen ahí:
// se marcan para revisarlos una vez escaneando el producto.
const PREFIJOS_COMUNES = /^(779|762|773|750|789|790|780|770)/;
export function codigoDudoso(c) {
  c = limpiarCodigo(c);
  if (!/^\d+$/.test(c)) return false;
  if (digitoOk(c) === false) return true;
  if (c.length === 8) return !/^77/.test(c);
  if (c.length === 13) return !PREFIJOS_COMUNES.test(c);
  return c.length === 12; // UPC-A sin el 0 adelante: raro acá, suele ser mala lectura
}
export const codigoVerificado = (p) => (store.ajustes.cod_ok || []).includes(p?.id);
export const productoDudoso = (p) => !codigoVerificado(p) && codigosDe(p).some(codigoDudoso);
export async function marcarVerificado(id) {
  const set = new Set(store.ajustes.cod_ok || []);
  if (set.has(id)) return;
  set.add(id); await saveAjustes({ cod_ok: [...set] });
}

export async function confirmarLectura(p, code) {
  if (!productoDudoso(p)) return;
  const k = claveCodigo(code);
  const actuales = codigosDe(p);
  const quedan = actuales.filter((c) => claveCodigo(c) === k || !codigoDudoso(c));
  if (quedan.length && quedan.length !== actuales.length) await update('productos', p.id, { codigo: unirCodigos(quedan) });
  await marcarVerificado(p.id);
}

export async function desverificar(id) {
  const set = new Set(store.ajustes.cod_ok || []);
  if (!set.delete(id)) return;
  await saveAjustes({ cod_ok: [...set] });
}
