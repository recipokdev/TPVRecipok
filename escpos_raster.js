// escpos_raster.js -- de una imagen (pixeles) a los bytes ESC/POS que entiende cualquier termica de tickets (impresion "directa").
// Motivo (2026-12-01, confiteriaochoa/Los_Remedios): una Bixolon SRP-350III con su driver oficial sacaba la pagina de prueba de Windows
// bien y los tickets del TPV EN BLANCO (el driver grafico no digeria lo que manda Chromium). El TPV antiguo del cliente imprime texto
// crudo y por eso funcionaba. Aqui el ticket se dibuja como imagen y se manda tal cual a la impresora, sin pasar por el driver grafico.
// Modulo puro (sin Electron): se prueba en tools/tests/run-raster-print.js.
"use strict";

const GS = 0x1d;
const ESC = 0x1b;

// Pixeles RGBA/BGRA -> bitmap de 1 bit por pixel (1 = negro), 8 pixeles por byte, de izquierda a derecha.
// Los pixeles transparentes cuentan como blanco. `order` es "rgba" o "bgra" (nativeImage.toBitmap() de Electron en Windows es BGRA).
function pixelsToMono(buf, width, height, { threshold = 165, order = "rgba" } = {}) {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(0, Math.floor(height));
  if (!buf || buf.length < w * h * 4) throw new Error("Imagen incompleta");
  const widthBytes = Math.ceil(w / 8);
  const out = new Uint8Array(widthBytes * h);
  const ri = order === "bgra" ? 2 : 0;
  const bi = order === "bgra" ? 0 : 2;
  for (let y = 0; y < h; y++) {
    let o = y * widthBytes;
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const a = buf[p + 3] / 255;
      // se compone sobre blanco: un pixel casi transparente no es tinta
      const r = buf[p + ri] * a + 255 * (1 - a);
      const g = buf[p + 1] * a + 255 * (1 - a);
      const b = buf[p + bi] * a + 255 * (1 - a);
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < threshold) out[o + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return { widthBytes, width: w, height: h, data: out };
}

// Quita las filas en blanco del final (y del principio): la imagen del ticket suele traer margen de sobra.
function trimBlankRows(mono, { top = true, bottom = true } = {}) {
  const { widthBytes, data } = mono;
  let h = mono.height;
  const rowBlank = (y) => {
    const s = y * widthBytes;
    for (let i = 0; i < widthBytes; i++) if (data[s + i]) return false;
    return true;
  };
  let start = 0;
  if (top) while (start < h && rowBlank(start)) start++;
  if (bottom) while (h > start && rowBlank(h - 1)) h--;
  if (start >= h) return { ...mono, height: 0, data: new Uint8Array(0) };
  return { ...mono, height: h - start, data: data.slice(start * widthBytes, h * widthBytes) };
}

// Trabajo completo: inicializa, centra, manda la imagen por franjas (GS v 0), avanza papel y corta.
//  - width de la imagen <= ancho imprimible de la impresora (512 puntos en una de 80 mm a 180 ppp; 576 en una a 203 ppp).
//  - chunkRows: franjas pequenas: algunas impresoras baratas se atragantan con imagenes muy altas de una sola vez.
function buildRasterJob(mono, { feedLines = 3, cut = true, center = true, chunkRows = 192, openDrawer = false } = {}) {
  const parts = [];
  const push = (...b) => parts.push(Buffer.from(b));
  push(ESC, 0x40); // ESC @ : inicializar
  if (center) push(ESC, 0x61, 0x01); // ESC a 1 : centrado
  const { widthBytes, height, data } = mono;
  if (widthBytes > 0xffff) throw new Error("Imagen demasiado ancha");
  for (let y = 0; y < height; y += chunkRows) {
    const rows = Math.min(chunkRows, height - y);
    // GS v 0 m xL xH yL yH d1...dk  (m = 0: densidad normal)
    push(GS, 0x76, 0x30, 0x00, widthBytes & 0xff, (widthBytes >> 8) & 0xff, rows & 0xff, (rows >> 8) & 0xff);
    parts.push(Buffer.from(data.buffer, data.byteOffset + y * widthBytes, rows * widthBytes));
  }
  if (center) push(ESC, 0x61, 0x00);
  if (openDrawer) push(ESC, 0x70, 0x00, 0x19, 0xfa);
  if (feedLines > 0) push(ESC, 0x64, Math.min(255, feedLines)); // ESC d n : avanzar n lineas
  if (cut) push(GS, 0x56, 0x42, 0x00); // GS V 66 0 : avanzar hasta la cuchilla y corte parcial
  return Buffer.concat(parts);
}

// Para las pruebas: devuelve la imagen (bytes 1 bit) que lleva un trabajo hecho con buildRasterJob (la inversa).
function parseRasterJob(buf) {
  const rows = [];
  let widthBytes = 0;
  let i = 0;
  while (i < buf.length) {
    if (buf[i] === GS && buf[i + 1] === 0x76 && buf[i + 2] === 0x30) {
      const wb = buf[i + 4] | (buf[i + 5] << 8);
      const hh = buf[i + 6] | (buf[i + 7] << 8);
      widthBytes = wb;
      const start = i + 8;
      for (let y = 0; y < hh; y++) rows.push(buf.slice(start + y * wb, start + (y + 1) * wb));
      i = start + wb * hh;
    } else i++;
  }
  return { widthBytes, rows, startsWithInit: buf[0] === ESC && buf[1] === 0x40, endsWithCut: buf.length >= 4 && buf[buf.length - 4] === GS && buf[buf.length - 3] === 0x56 };
}

// Puntos por linea de una impresora a partir de lo que dice su driver de Windows: ancho imprimible (micras) y resolucion horizontal (ppp).
// Bixolon SRP-350III: 72248 micras y 180 ppp -> 512 puntos. Una de 203 ppp y 72 mm -> 576. Si el dato no tiene sentido para un rollo de tickets
// (p. ej. un driver generico que dice A4) devuelve null y el TPV usa el valor de reserva.
function dotsFromPrinterWidth(widthMicrons, dpi) {
  const w = Number(widthMicrons);
  const d = Number(dpi);
  if (!isFinite(w) || !isFinite(d) || w <= 0 || d <= 0) return null;
  const mm = w / 1000;
  if (mm < 40 || mm > 100) return null; // no es un rollo de tickets
  if (d < 100 || d > 400) return null;
  const dots = Math.round(((w / 25400) * d) / 8) * 8;
  // Tope 576: es lo que tiene el cabezal de cualquier termica de 80 mm (72 mm a 203 ppp). Un driver de Epson que dice «80 mm imprimibles» daba 640 y
  // el ticket llegaba mas ancho que el cabezal (9-dic-2026, Epson TM-T20III de confiteriaochoa). Quien tenga una de 640 puntos la elige a mano.
  return Math.max(384, Math.min(576, dots));
}

module.exports = { pixelsToMono, trimBlankRows, buildRasterJob, parseRasterJob, dotsFromPrinterWidth };
