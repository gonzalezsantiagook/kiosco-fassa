// Copia de los datos en este dispositivo (IndexedDB), para poder abrir la app sin internet.
const DB = 'kiosco-fassa'; const ST = 'datos';
function abrir() {
  return new Promise((ok, mal) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST);
    r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
  });
}
export async function guardarCopia(data) {
  try {
    const db = await abrir();
    await new Promise((ok, mal) => { const tx = db.transaction(ST, 'readwrite'); tx.objectStore(ST).put({ data, cuando: Date.now() }, 'ultima'); tx.oncomplete = ok; tx.onerror = () => mal(tx.error); });
    db.close();
  } catch { /* sin espacio o modo privado: no es grave */ }
}
export async function leerCopia() {
  try {
    const db = await abrir();
    const v = await new Promise((ok, mal) => { const r = db.transaction(ST).objectStore(ST).get('ultima'); r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
    db.close(); return v || null;
  } catch { return null; }
}
