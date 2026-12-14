// Códigos de barras: una sola regla para guardar, comparar y validar.
// · Se ignoran espacios, puntos y guiones ("779 0895-000997" = "7790895000997").
// · Los ceros de adelante no cuentan (UPC-A de 12 dígitos = EAN-13 con 0 adelante).
// · Un producto puede tener más de un código (separados por coma), por ejemplo
//   cuando el fabricante cambia el envase o el pack trae otro código.
// · Un código no puede estar en dos productos.
import { all, productosActivos, refrescarCatalogo, store, saveAjustes } from './store.js';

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
export async function productoPorCodigoFresco(c) {
  const p = productoPorCodigo(c);
  if (p) return p;
  try { await refrescarCatalogo(); } catch { return null; }
  return productoPorCodigo(c);
}
