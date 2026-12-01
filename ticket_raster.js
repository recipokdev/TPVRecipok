// ticket_raster.js -- dibuja un HTML de ticket (ticket, cierre de caja, comanda...) como imagen de 1 bit y lo convierte en bytes ESC/POS.
// Depende de Electron (ventana oculta + capturePage); la parte pura esta en escpos_raster.js. Se usa en main.js (impresion directa) y en las pruebas.
"use strict";

const { pixelsToMono, trimBlankRows, buildRasterJob, dotsFromPrinterWidth } = require("./escpos_raster");

const DEFAULT_DOTS = 512; // 80 mm a 180 ppp (Bixolon SRP-350III). Las de 203 ppp imprimen hasta 576: 512 les cabe y queda centrado.

// Tope de tiempo para cada paso que depende de la ventana oculta: si se cuelga (un renderer que no responde, una captura que no vuelve), el trabajo FALLA con un
// mensaje en vez de quedarse esperando para siempre y bloquear los siguientes de esa impresora (la cola de impresion es secuencial).
function withTimeout(promise, ms, label) {
  let t;
  const limite = new Promise((_, reject) => {
    t = setTimeout(() => reject(new Error(`${label} tardo demasiado (mas de ${Math.round(ms / 1000)} s)`)), ms);
  });
  return Promise.race([promise, limite]).finally(() => clearTimeout(t));
}

// createWindow(html) -> BrowserWindow ya cargada (la misma ventana oculta que usa la impresion normal; carga el HTML y espera a los logos).
async function renderHtmlToEscPos(html, { createWindow, nativeImage, dots = DEFAULT_DOTS, feedLines = 1, cut = true, openDrawer = false, threshold = 165, textScale = 1, stepTimeoutMs = 10000 } = {}) {
  if (typeof createWindow !== "function") throw new Error("Falta createWindow");
  const win = await withTimeout(Promise.resolve(createWindow(html)), Math.max(stepTimeoutMs, 15000), "Preparar el ticket");
  try {
    const wc = win.webContents;
    // Letra mas grande (peticion de Sergi/su jefe, 2026-12-01): el recuadro del ticket (#ticket 70 mm, #comanda 72 mm) mantiene su ANCHO fisico pero el
    // contenido se amplia con `zoom`, asi que la letra y los numeros crecen y las lineas largas pasan a la siguiente linea en vez de salirse.
    const ts = Number(textScale);
    if (isFinite(ts) && ts > 1.001 && ts <= 2) {
      await withTimeout(wc.insertCSS(
        `#ticket{zoom:${ts};width:calc(70mm / ${ts}) !important;padding-left:calc(2mm / ${ts}) !important;padding-right:calc(2mm / ${ts}) !important}` +
          `#comanda{zoom:${ts};width:calc(72mm / ${ts}) !important}` +
          `#ticket{--qty-col:9mm}` +
          `#ticket .thead,#ticket .item:not(.pack-child) .item-top{grid-template-columns:var(--qty-col) 1fr 16mm !important;column-gap:2px !important}` +
          `#ticket .col-right{width:16mm !important}` +
          // las sublineas (añadidos, precio de lista de un descuento) se quedan en la columna del nombre, sin invadir la de «Total», y si no caben bajan de linea en vez de cortarse con «...»
          `#ticket .item-sub{max-width:calc(100% - var(--qty-col) - 2px - 16mm) !important;white-space:normal !important;overflow:visible !important;text-overflow:clip !important}` +
          `#ticket img{zoom:${(1 / ts).toFixed(4)}}`, // el logo conserva su tamano real (no se amplia con el texto)
      ), stepTimeoutMs, "Ajustar el ticket");
      await new Promise((r) => setTimeout(r, 60));
    }
    // El ticket mide 74 mm (280 px CSS). Se prueba con ese ancho y, si el contenido se sale, se ensancha la ventana hasta que quepa.
    let width = 280;
    win.setContentSize(width, 400);
    await new Promise((r) => setTimeout(r, 80));
    for (let i = 0; i < 3; i++) {
      const sw = await withTimeout(wc.executeJavaScript("Math.ceil(Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0))"), stepTimeoutMs, "Medir el ticket");
      if (sw > width && sw <= 1200) {
        width = sw;
        win.setContentSize(width, 400);
        await new Promise((r) => setTimeout(r, 80));
      } else break;
    }
    const height = await withTimeout(wc.executeJavaScript("Math.ceil(Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0))"), stepTimeoutMs, "Medir el ticket");
    const h = Math.max(1, Math.min(height, 12000));
    win.setContentSize(width, h);
    await new Promise((r) => setTimeout(r, 150));

    const img = await withTimeout(wc.capturePage({ x: 0, y: 0, width, height: h }), stepTimeoutMs, "Dibujar el ticket");
    if (!img || img.isEmpty()) throw new Error("No se pudo dibujar el ticket (imagen vacia)");
    const sz = img.getSize();
    const targetW = Math.max(8, Math.floor(dots / 8) * 8);
    const targetH = Math.max(1, Math.round((sz.height * targetW) / sz.width));
    const scaled = img.resize({ width: targetW, height: targetH, quality: "best" });
    const bmp = scaled.toBitmap(); // BGRA en Windows/Linux
    const sc = scaled.getSize();
    let mono = pixelsToMono(bmp, sc.width, sc.height, { threshold, order: "bgra" });
    mono = trimBlankRows(mono, { top: true, bottom: true });
    if (!mono.height) throw new Error("El ticket salio en blanco al dibujarlo");
    const bytes = buildRasterJob(mono, { feedLines, cut, center: true, openDrawer });
    return { bytes, width: mono.width, height: mono.height, cssWidth: width, cssHeight: h };
  } finally {
    try {
      win.close();
    } catch (_) {}
  }
}

module.exports = { renderHtmlToEscPos, DEFAULT_DOTS, dotsFromPrinterWidth };
