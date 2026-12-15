// Lector de códigos de barras con la cámara del celular.
// Usa el detector nativo del navegador si existe (Android/Chrome) y si no,
// uno incluido en la app (ZXing en WebAssembly, en js/vendor) para iPhone.
import { esc, toast, icon } from './ui.js';
import { digitoOk } from './codigos.js';

// Solo los formatos de productos. ITF y Code 39 se sacaron: no tienen buen control de errores
// y la cámara los "veía" en códigos EAN mal enfocados, dando números equivocados.
const FORMATOS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'];
// Para aceptar un código la cámara tiene que leer el MISMO número varias veces seguidas:
// una lectura suelta puede ser un error (reflejo, envase curvo, desenfoque).
const LECTURAS = 3;
const VENTANA = 1500; // ms para juntar las lecturas iguales
let detectorP = null;

export const camaraDisponible = () => !!navigator.mediaDevices?.getUserMedia;

async function crearDetector() {
  if ('BarcodeDetector' in window) {
    try {
      const sop = await window.BarcodeDetector.getSupportedFormats();
      if (sop.includes('ean_13')) return new window.BarcodeDetector({ formats: FORMATOS.filter((f) => sop.includes(f)) });
    } catch {}
  }
  const m = await import('./vendor/barcode-detector.js');
  m.n({ locateFile: (path) => new URL('./vendor/' + path, import.meta.url).href }); // setZXingModuleOverrides
  return new m.t({ formats: FORMATOS });
}
const detector = () => (detectorP ||= crearDetector().catch((e) => { detectorP = null; throw e; }));

let audio;
function beep() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(); const g = audio.createGain();
    o.frequency.value = 1350; g.gain.value = 0.08; o.connect(g); g.connect(audio.destination);
    o.start(); o.stop(audio.currentTime + 0.09);
  } catch {}
  navigator.vibrate?.(60);
}

/**
 * Abre la cámara y llama a onCode(codigo) por cada código leído.
 * continuo=true: sigue escaneando (ej. varios productos al carrito) hasta tocar "Listo".
 * onCode puede devolver un texto para mostrar abajo (ej. "Coca 500 · $1.200").
 * Devuelve una función para cerrar.
 */
export function escanear({ titulo = 'Escanear código', continuo = false, onCode }) {
  const bg = document.createElement('div');
  bg.className = 'scan-bg';
  bg.innerHTML = `<div class="scan-top"><b>${esc(titulo)}</b><button class="scan-x" aria-label="Cerrar">${icon('close')}</button></div>
    <div class="scan-view"><video playsinline muted autoplay></video><div class="scan-frame"><i></i></div></div>
    <div class="scan-bottom"><p class="scan-msg">Apuntá al código de barras</p>
      <form class="scan-manual" hidden><input inputmode="numeric" autocomplete="off" placeholder="Número del código" aria-label="Código de barras">
        <button class="btn primary" type="submit">Usar</button></form>
      <button type="button" class="btn scan-tecla"><i data-ic="edit"></i>Escribir el código a mano</button>
      ${continuo ? '<button class="btn primary big scan-ok">Listo</button>' : ''}</div>`;
  document.body.append(bg);
  const video = bg.querySelector('video'); const msg = bg.querySelector('.scan-msg');
  let stream = null; let vivo = true; let ultimo = ''; let ultimoT = 0; let timer = null;
  let cand = ''; let candN = 0; let candT = 0;

  const cerrar = () => {
    vivo = false; clearTimeout(timer);
    stream?.getTracks().forEach((t) => t.stop());
    bg.remove(); document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); cerrar(); } };
  document.addEventListener('keydown', onKey, true);
  bg.querySelector('.scan-x').onclick = cerrar;
  bg.querySelector('.scan-ok')?.addEventListener('click', cerrar);
  // Carga manual del número (código gastado, borroso o que la cámara no lee)
  const form = bg.querySelector('.scan-manual'); const inpMan = form.querySelector('input');
  bg.querySelector('.scan-tecla').onclick = (e) => { form.hidden = false; e.currentTarget.hidden = true; inpMan.focus(); };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const code = inpMan.value.replace(/\s+/g, '').trim();
    if (!code) return inpMan.focus();
    if (digitoOk(code) === false) { msg.textContent = 'Ese número no es válido: revisá que esté bien copiado (el último dígito no coincide).'; msg.classList.add('err'); inpMan.select(); return; }
    msg.classList.remove('err');
    if (!continuo) { cerrar(); onCode(code); return; }
    const r = await onCode(code);
    msg.textContent = r || code; inpMan.value = ''; inpMan.focus();
  };

  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (!vivo) return stream.getTracks().forEach((t) => t.stop());
      video.srcObject = stream; await video.play().catch(() => {});
      const track = stream.getVideoTracks()[0];
      try { await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch {}
    } catch (e) {
      msg.innerHTML = e?.name === 'NotAllowedError'
        ? 'No hay permiso para usar la cámara. Habilitalo en la configuración del navegador para este sitio.'
        : 'No se pudo abrir la cámara.';
      msg.classList.add('err'); return;
    }
    let det;
    try { det = await detector(); } catch { msg.textContent = 'No se pudo cargar el lector. Revisá la conexión.'; msg.classList.add('err'); return; }
    const loop = async () => {
      if (!vivo) return;
      try {
        if (video.readyState >= 2) {
          const res = await det.detect(video);
          const now = Date.now();
          // de lo que ve, solo códigos con dígito verificador correcto
          const leido = (res || []).map((r) => String(r.rawValue || '').trim()).find((c) => c && digitoOk(c) !== false) || '';
          if (leido) {
            if (leido === cand && now - candT < VENTANA) candN++; else { cand = leido; candN = 1; }
            candT = now;
          }
          // confirmado: el mismo número leído varias veces seguidas
          const code = leido && candN >= LECTURAS ? leido : '';
          // El mismo código vuelve a contar solo si salió de cámara un momento (evita sumar de más).
          const repetido = code === ultimo && now - ultimoT < 900;
          if (code === ultimo) ultimoT = now;
          if (code && vivo && !repetido) {
            ultimo = code; ultimoT = now; beep();
            bg.classList.add('hit'); setTimeout(() => bg.classList.remove('hit'), 250);
            if (!continuo) { cerrar(); onCode(code); return; }
            const r = await onCode(code);
            msg.textContent = r || code;
          }
        }
      } catch {}
      timer = setTimeout(loop, 120);
    };
    loop();
  })().catch(() => toast('Error con la cámara', 'err'));
  return cerrar;
}

// Botón de cámara para poner al lado de un campo.
export function botonCamara(extraClass = '') {
  return camaraDisponible() ? `<button type="button" class="btn ghost cam-btn ${extraClass}" title="Escanear con la cámara" aria-label="Escanear con la cámara">${icon('scan')}</button>` : '';
}
