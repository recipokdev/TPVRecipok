// ticket_raster.js -- dibuja un HTML de ticket (ticket, cierre de caja, comanda...) como imagen de 1 bit y lo convierte en bytes ESC/POS.
// Depende de Electron (ventana oculta + capturePage); la parte pura esta en escpos_raster.js. Se usa en main.js (impresion directa) y en las pruebas.
"use strict";

const { pixelsToMono, trimBlankRows, buildRasterJob } = require("./escpos_raster");

const DEFAULT_DOTS = 512; // 80 mm a 180 ppp (Bixolon SRP-350III). Las de 203 ppp imprimen hasta 576: 512 les cabe y queda centrado.

// createWindow(html) -> BrowserWindow ya cargada (la misma ventana oculta que usa la impresion normal; carga el HTML y espera a los logos).
async function renderHtmlToEscPos(html, { createWindow, nativeImage, dots = DEFAULT_DOTS, feedLines = 3, cut = true, openDrawer = false, threshold = 165 } = {}) {
  if (typeof createWindow !== "function") throw new Error("Falta createWindow");
  const win = await createWindow(html);
  try {
    const wc = win.webContents;
    // El ticket mide 74 mm (280 px CSS). Se prueba con ese ancho y, si el contenido se sale, se ensancha la ventana hasta que quepa.
    let width = 280;
    win.setContentSize(width, 400);
    await new Promise((r) => setTimeout(r, 80));
    for (let i = 0; i < 3; i++) {
      const sw = await wc.executeJavaScript("Math.ceil(Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0))");
      if (sw > width && sw <= 1200) {
        width = sw;
        win.setContentSize(width, 400);
        await new Promise((r) => setTimeout(r, 80));
      } else break;
    }
    const height = await wc.executeJavaScript("Math.ceil(Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0))");
    const h = Math.max(1, Math.min(height, 12000));
    win.setContentSize(width, h);
    await new Promise((r) => setTimeout(r, 150));

    const img = await wc.capturePage({ x: 0, y: 0, width, height: h });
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

module.exports = { renderHtmlToEscPos, DEFAULT_DOTS };
