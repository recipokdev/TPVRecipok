// Proceso principal minimo de Electron para probar ticket_raster.js con el HTML REAL del ticket (ticket_print.html).
// Uso (lo lanza run-raster-print.js): electron raster-main.js <salida.json>
const { app, BrowserWindow, nativeImage } = require("electron");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..", "..", "..");
const { renderHtmlToEscPos } = require(path.join(ROOT, "ticket_raster.js"));
const { parseRasterJob } = require(path.join(ROOT, "escpos_raster.js"));
const OUT = process.argv[process.argv.length - 1];

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const res = {};
  try {
    const html = fs.readFileSync(path.join(ROOT, "ticket_print.html"), "utf8");
    const createWindow = async (h) => {
      const win = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, sandbox: false } });
      await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(h));
      return win;
    };
    const t0 = Date.now();
    const r = await renderHtmlToEscPos(html, { createWindow, nativeImage, dots: Number(process.env.RASTER_DOTS || 512), textScale: Number(process.env.RASTER_SCALE || 1) });
    res.ms = Date.now() - t0;
    res.bytes = r.bytes.length;
    res.width = r.width;
    res.height = r.height;
    res.cssWidth = r.cssWidth;
    res.cssHeight = r.cssHeight;
    const p = parseRasterJob(r.bytes);
    res.parsed = { widthBytes: p.widthBytes, rows: p.rows.length, startsWithInit: p.startsWithInit, endsWithCut: p.endsWithCut };
    // tinta: cuantos puntos negros hay (un ticket en blanco daria 0)
    let ink = 0;
    for (const row of p.rows) for (const b of row) { let v = b; while (v) { ink += v & 1; v >>= 1; } }
    res.inkDots = ink;
    // blanco a izquierda y derecha (puntos) y ancho que ocupa la tinta: el ticket debe quedar centrado y aprovechar el ancho (4-dic-2026)
    {
      const ww = p.widthBytes * 8;
      let minX = ww, maxX = -1;
      for (const row of p.rows) for (let x = 0; x < ww; x++) if (row[x >> 3] & (0x80 >> (x & 7))) { if (x < minX) minX = x; if (x > maxX) maxX = x; }
      res.leftDots = minX;
      res.rightDots = ww - 1 - maxX;
      res.inkPct = Math.round((1000 * (maxX - minX + 1)) / ww) / 10;
    }
    fs.writeFileSync(OUT.replace(/\.json$/, ".bin"), r.bytes);
    // PNG de la imagen que recibiria la impresora (para mirarla)
    const w = p.widthBytes * 8, h = p.rows.length;
    const rgba = Buffer.alloc(w * h * 4, 255);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (p.rows[y][x >> 3] & (0x80 >> (x & 7))) { const o = (y * w + x) * 4; rgba[o] = rgba[o + 1] = rgba[o + 2] = 0; } }
    const img = nativeImage.createFromBitmap(Buffer.from(rgba.map((v, i) => v)), { width: w, height: h });
    // createFromBitmap espera BGRA; en gris/negro da igual
    fs.writeFileSync(OUT.replace(/\.json$/, ".png"), img.toPNG());
  } catch (e) {
    res.error = String((e && e.stack) || e);
  }
  fs.writeFileSync(OUT, JSON.stringify(res, null, 2));
  app.quit();
});
