// Impresion directa por imagen (ESC/POS): conversion de pixeles a bytes de impresora, ticket REAL dibujado con Electron y programa auxiliar raw-print.exe.
// Caso real: Bixolon SRP-350III de confiteriaochoa (2026-12-01): el driver grafico sacaba los tickets del TPV en blanco. Windows.
// No imprime nada de verdad (no necesita impresora). Uso: node tools/tests/run-raster-print.js
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..", "..");
const { pixelsToMono, trimBlankRows, buildRasterJob, parseRasterJob, dotsFromPrinterWidth } = require(path.join(ROOT, "escpos_raster.js"));

let okN = 0;
let failN = 0;
function check(name, cond, extra) {
  if (cond) {
    okN++;
    console.log("[OK]   " + name);
  } else {
    failN++;
    console.log("[FAIL] " + name + (extra !== undefined ? " -> " + (typeof extra === "string" ? extra : JSON.stringify(extra)) : ""));
  }
}

// ---------- 1) pixeles -> 1 bit
{
  // imagen 10x2: fila 0 = negro el primer y el ultimo pixel; fila 1 = todo blanco; el pixel 3 de la fila 0 es gris claro (NO tinta) y el 4 gris oscuro (tinta)
  const w = 10, h = 2;
  const buf = Buffer.alloc(w * h * 4, 255);
  const put = (x, y, r, g, b, a = 255) => { const o = (y * w + x) * 4; buf[o] = r; buf[o + 1] = g; buf[o + 2] = b; buf[o + 3] = a; };
  put(0, 0, 0, 0, 0); put(9, 0, 0, 0, 0); put(3, 0, 200, 200, 200); put(4, 0, 90, 90, 90);
  const m = pixelsToMono(buf, w, h, { order: "rgba" });
  check("Pixeles a 1 bit: 10 pixeles de ancho ocupan 2 bytes por fila y el primero es el bit mas alto", m.widthBytes === 2 && m.data.length === 4 && (m.data[0] & 0x80) === 0x80, Array.from(m.data));
  check("... el negro y el gris oscuro llevan tinta, el gris claro no, y la fila blanca queda a cero", (m.data[0] & 0x08) === 0x08 && (m.data[0] & 0x10) === 0 && m.data[1] === 0x40 && m.data[2] === 0 && m.data[3] === 0, Array.from(m.data));
  // BGRA: el mismo negro y un rojo puro (luminancia 76 -> tinta) se tratan igual con el orden de canales correcto
  const bgra = Buffer.alloc(4 * 4, 255);
  bgra[0] = 0; bgra[1] = 0; bgra[2] = 255; bgra[3] = 255; // pixel 0 = rojo puro en BGRA
  const mb = pixelsToMono(bgra, 4, 1, { order: "bgra" });
  check("BGRA (el orden de Electron en Windows): un rojo puro se lee como oscuro (tinta) y el blanco no", (mb.data[0] & 0x80) === 0x80 && (mb.data[0] & 0x40) === 0, Array.from(mb.data));
  // transparente = blanco
  const tr = Buffer.alloc(4, 0); // negro con alfa 0
  check("Un pixel transparente cuenta como blanco (no sale una mancha negra)", pixelsToMono(tr, 1, 1).data[0] === 0);
  let threw = false;
  try { pixelsToMono(Buffer.alloc(3), 2, 2); } catch (e) { threw = true; }
  check("Una imagen incompleta da error (no un ticket a medias)", threw);
}

// ---------- 2) recorte y trabajo ESC/POS
{
  const w = 16, h = 6;
  const data = new Uint8Array(2 * h);
  data[2 * 2] = 0xff; // solo la fila 2 tiene tinta
  const mono = { widthBytes: 2, width: w, height: h, data };
  const t = trimBlankRows(mono);
  check("Se quitan las filas en blanco de arriba y de abajo (queda 1 fila con tinta)", t.height === 1 && t.data[0] === 0xff, { h: t.height });
  const blank = trimBlankRows({ widthBytes: 2, width: 16, height: 4, data: new Uint8Array(8) });
  check("Una imagen toda en blanco se queda sin filas (el TPV avisa en vez de gastar papel)", blank.height === 0);

  // 400 filas de 64 bytes (512 puntos): se manda en franjas
  const wb = 64, hh = 400;
  const big = new Uint8Array(wb * hh);
  for (let i = 0; i < big.length; i++) big[i] = (i * 7) & 0xff;
  const job = buildRasterJob({ widthBytes: wb, width: 512, height: hh, data: big }, { chunkRows: 192 });
  const p = parseRasterJob(job);
  check("El trabajo empieza con ESC @ (inicializar) y acaba con GS V (corte)", p.startsWithInit && p.endsWithCut, { init: p.startsWithInit, cut: p.endsWithCut });
  check("Se manda en franjas y la imagen se recompone idéntica: 64 bytes por fila, 400 filas", p.widthBytes === 64 && p.rows.length === 400 && Buffer.concat(p.rows).equals(Buffer.from(big)), { wb: p.widthBytes, rows: p.rows.length });
  const franjas = [];
  for (let i = 0; i < job.length - 8; i++) if (job[i] === 0x1d && job[i + 1] === 0x76 && job[i + 2] === 0x30) { franjas.push(job[i + 6] | (job[i + 7] << 8)); }
  check("Son 3 franjas (192 + 192 + 16 filas) con el comando GS v 0 de imagen", JSON.stringify(franjas) === JSON.stringify([192, 192, 16]), franjas);
  const sinCorte = buildRasterJob({ widthBytes: wb, width: 512, height: 2, data: new Uint8Array(wb * 2) }, { cut: false, feedLines: 0, center: false });
  check("Sin corte, sin avance y sin centrado el trabajo es solo ESC @ + la imagen", sinCorte.length === 2 + 8 + wb * 2, sinCorte.length);
  const conCajon = buildRasterJob({ widthBytes: wb, width: 512, height: 2, data: new Uint8Array(wb * 2) }, { openDrawer: true });
  check("Con cajon se añade la orden ESC p de apertura", conCajon.includes(Buffer.from([0x1b, 0x70, 0x00])));
}

// ---------- 2b) ancho de la impresora segun su driver
{
  check("Bixolon SRP-350III (72,248 mm a 180 ppp) -> 512 puntos", dotsFromPrinterWidth(72248, 180) === 512, dotsFromPrinterWidth(72248, 180));
  check("POS-80C (72,07 mm a 203 ppp) -> 576 puntos", dotsFromPrinterWidth(72070, 203) === 576, dotsFromPrinterWidth(72070, 203));
  check("Una de 80 mm que dice 80 mm imprimibles (80 mm a 203 ppp, p. ej. Epson TM-T20III) -> 576, no 640 (no pasa del cabezal)", dotsFromPrinterWidth(80000, 203) === 576 && dotsFromPrinterWidth(79500, 203) === 576, [dotsFromPrinterWidth(80000, 203), dotsFromPrinterWidth(79500, 203)]);
  check("Una de 58 mm (48 mm a 203 ppp) -> 384 puntos", dotsFromPrinterWidth(48000, 203) === 384, dotsFromPrinterWidth(48000, 203));
  check("Un driver que dice A4 (210 mm) o datos vacios NO se toma por un rollo de tickets (null: se usa el valor de reserva)", dotsFromPrinterWidth(210000, 600) === null && dotsFromPrinterWidth(0, 180) === null && dotsFromPrinterWidth(72248, 0) === null && dotsFromPrinterWidth("x", 180) === null);
}

// ---------- 3) el ticket REAL dibujado con Electron
{
  const electron = path.join(ROOT, "node_modules", "electron", "dist", "electron.exe");
  const out = path.join(os.tmpdir(), "tpv-raster-test-" + process.pid + ".json");
  if (!fs.existsSync(electron)) {
    check("Electron disponible para dibujar el ticket real", false, "no existe " + electron);
  } else {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const r = spawnSync(electron, [path.join(__dirname, "fixtures", "raster-main.js"), out], { env, timeout: 90000, encoding: "utf8" });
    let res = {};
    try { res = JSON.parse(fs.readFileSync(out, "utf8")); } catch (e) { res = { error: "sin resultado: " + String(r.stderr || e).slice(0, 200) }; }
    check("El ticket real (ticket_print.html) se dibuja y se convierte sin errores", !res.error && res.bytes > 1000, res.error || { bytes: res.bytes });
    check("La imagen sale de 512 puntos de ancho (80 mm a 180 ppp), con ancho de linea de 64 bytes", res.width === 512 && res.parsed && res.parsed.widthBytes === 64, res.parsed);
    check("No sale en blanco: tiene tinta (el fallo real era justo ese)", res.inkDots > 500, { inkDots: res.inkDots });
    check("Lleva inicializacion y corte, y tarda menos de 5 s en dibujarse", res.parsed && res.parsed.startsWithInit && res.parsed.endsWithCut && res.ms < 5000, { ms: res.ms });
    // Centrado y aprovechado (peticion del jefe, 4-dic-2026): antes se capturaba la ventana (74 mm) y no el recuadro del ticket (70 mm), que queda pegado
    // a la izquierda: 14 puntos de blanco a la izquierda y 42 a la derecha, y el texto ocupaba el 89 % del ancho.
    check("El ticket sale CENTRADO: el blanco de la izquierda y el de la derecha difieren como mucho en 2 puntos", !res.error && Math.abs(res.leftDots - res.rightDots) <= 2, { izquierda: res.leftDots, derecha: res.rightDots });
    check("El texto aprovecha el ancho del papel (al menos el 94 %) y el blanco de cada lado es pequeno (menos de 14 puntos)", !res.error && res.inkPct >= 94 && res.leftDots < 14 && res.rightDots < 14, { tinta: res.inkPct, izquierda: res.leftDots, derecha: res.rightDots });
    for (const f of [out, out.replace(/\.json$/, ".bin"), out.replace(/\.json$/, ".png")]) { try { fs.unlinkSync(f); } catch (e) {} }

    // el mismo ticket a 576 puntos y con letra «Muy grande» (1,2): mas ancho, mas alto (la letra crece y las lineas largas pasan a la siguiente) y con tinta
    const out2 = path.join(os.tmpdir(), "tpv-raster-test2-" + process.pid + ".json");
    const r2 = spawnSync(electron, [path.join(__dirname, "fixtures", "raster-main.js"), out2], { env: { ...env, RASTER_DOTS: "576", RASTER_SCALE: "1.2" }, timeout: 90000, encoding: "utf8" });
    let res2 = {};
    try { res2 = JSON.parse(fs.readFileSync(out2, "utf8")); } catch (e) { res2 = { error: "sin resultado: " + String(r2.stderr || e).slice(0, 200) }; }
    check("Con 576 puntos el ticket sale de 72 bytes de ancho de linea (la impresora de 203 ppp usa todo el papel)", !res2.error && res2.width === 576 && res2.parsed && res2.parsed.widthBytes === 72, res2.error || res2.parsed);
    check("Con letra «Muy grande» el ticket sale mas alto que con letra normal (la letra crece) y sigue teniendo contenido", !res2.error && res2.height > res.height * 1.05 && res2.inkDots > res.inkDots, { normal: res.height, grande: res2.height, tinta: [res.inkDots, res2.inkDots] });
    check("Con 576 puntos y letra grande tambien sale centrado y aprovechando el ancho", !res2.error && Math.abs(res2.leftDots - res2.rightDots) <= 2 && res2.inkPct >= 94, { izquierda: res2.leftDots, derecha: res2.rightDots, tinta: res2.inkPct });
    for (const f of [out2, out2.replace(/\.json$/, ".bin"), out2.replace(/\.json$/, ".png")]) { try { fs.unlinkSync(f); } catch (e) {} }
  }
}

// ---------- 4) programa auxiliar raw-print.exe (solo Windows)
if (process.platform === "win32") {
  const exe = path.join(ROOT, "assets", "raw-print.exe");
  check("raw-print.exe existe y es diminuto (menos de 100 KB)", fs.existsSync(exe) && fs.statSync(exe).size < 100 * 1024, fs.existsSync(exe) ? fs.statSync(exe).size : "no existe");
  if (fs.existsSync(exe)) {
    const tmp = path.join(os.tmpdir(), "tpv-raw-test-" + process.pid + ".bin");
    fs.writeFileSync(tmp, Buffer.from([0x1b, 0x40]));
    const a = spawnSync(exe, [], { encoding: "utf8", timeout: 15000 });
    check("Sin argumentos avisa del uso y sale con codigo 2", a.status === 2 && /Usage/.test(a.stderr || ""), { status: a.status });
    const b = spawnSync(exe, ["IMPRESORA-QUE-NO-EXISTE-XYZ", tmp], { encoding: "utf8", timeout: 15000 });
    check("Con una impresora que no existe sale con codigo 3 y lo dice (no se queda colgado ni da por bueno el trabajo)", b.status === 3 && /OpenPrinter failed/.test(b.stderr || ""), { status: b.status, err: b.stderr });
    const c = spawnSync(exe, ["IMPRESORA-QUE-NO-EXISTE-XYZ", tmp + ".no"], { encoding: "utf8", timeout: 15000 });
    check("Con un fichero que no existe sale con codigo 7", c.status === 7, { status: c.status });
    fs.writeFileSync(tmp, Buffer.alloc(0));
    const d = spawnSync(exe, ["IMPRESORA-QUE-NO-EXISTE-XYZ", tmp], { encoding: "utf8", timeout: 15000 });
    check("Con un fichero vacio sale con codigo 7 (no manda nada)", d.status === 7, { status: d.status });
    try { fs.unlinkSync(tmp); } catch (e) {}
  }
}

// ---------- 5) el cableado en main.js / renderer.js
{
  const main = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
  check("main.js: con la opcion activa, el ticket de Windows se manda por la via directa antes de usar el driver grafico", main.includes("if (isDirectRasterPrintEnabled()) return printTicketRasterWin(html, deviceName);"));
  check("main.js: el boton de prueba de impresora tambien usa la via directa", main.includes("if (isDirectRasterPrintEnabled()) return await printTicketRasterWin(html, target);"));
  check("main.js: el ancho se detecta del driver de Windows (una vez por impresora) si no se fija a mano, con 512 de reserva", main.includes("function detectPrinterDots(deviceName) {") && main.includes("(await detectPrinterDots(deviceName)) || ticketRaster.DEFAULT_DOTS"));
  // Todo lo que main.js pide a ticket_raster existe de verdad (un fallo asi tumbo el programa al probar la POS-80C: ticketRaster.dotsFromPrinterWidth is not a function)
  {
    const tr = require(path.join(ROOT, "ticket_raster.js"));
    const usados = Array.from(main.matchAll(/ticketRaster\.(\w+)/g)).map((m) => m[1]);
    const faltan = Array.from(new Set(usados)).filter((n) => typeof tr[n] === "undefined");
    check("main.js solo usa de ticket_raster cosas que existen (renderHtmlToEscPos, DEFAULT_DOTS, dotsFromPrinterWidth...)", usados.length >= 3 && faltan.length === 0, { usados: Array.from(new Set(usados)), faltan });
    check("La detección del ancho no puede lanzar excepciones en el proceso principal (el callback va protegido con try/catch)", /execFile\(\s*"powershell\.exe"[\s\S]{0,600}\(err, stdout\) => \{\s*try \{/.test(main));
  }
  check("main.js: el tamaño de letra de la impresion directa se lee de la configuracion (1,2 / 1,35; normal = 1,1)", main.includes("[1.2, 1.35].includes(scaleCfg)"));
  check("main.js: la opcion viene apagada de fabrica (solo true la activa) y solo existe en Windows", /return readCfg\(\)\[DIRECT_RASTER_CFG_KEY\] === true;/.test(main) && /if \(process\.platform !== "win32"\) return false;/.test(main));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  // El instalador REAL se construye con electron-builder.stable.json / .beta.json (la CI), NO con package.json: en la 0.2.78 raw-print.exe solo estaba en package.json y el
  // instalador publicado salio sin el programa auxiliar («Falta el programa auxiliar de impresion directa»). Todo programa de assets/ debe estar en las tres listas.
  for (const [nombre, lista] of [
    ["package.json", pkg.build.win.extraResources || []],
    ["electron-builder.stable.json", JSON.parse(fs.readFileSync(path.join(ROOT, "electron-builder.stable.json"), "utf8")).extraResources || []],
    ["electron-builder.beta.json", JSON.parse(fs.readFileSync(path.join(ROOT, "electron-builder.beta.json"), "utf8")).extraResources || []],
  ]) {
    for (const exe of ["open-drawer.exe", "open-drawer-lite.exe", "raw-print.exe"]) {
      check(`El instalador (${nombre}) incluye assets/${exe}`, lista.some((x) => x.from === "assets/" + exe && x.to === "assets/" + exe));
    }
  }
}

// ---------- 6) un paso que se cuelga NO bloquea el trabajo: falla con un mensaje y la ventana oculta se cierra
(async () => {
  const { renderHtmlToEscPos } = require(path.join(ROOT, "ticket_raster.js"));
  const falsa = (cuelga) => {
    const w = { cerrada: false, webContents: { insertCSS: async () => {}, executeJavaScript: async () => 300, capturePage: () => (cuelga === "captura" ? new Promise(() => {}) : Promise.resolve({ isEmpty: () => true })) }, setContentSize() {}, close() { w.cerrada = true; } };
    return w;
  };
  let w1 = falsa("captura");
  let t0 = Date.now(), err1 = null;
  try { await renderHtmlToEscPos("<html></html>", { createWindow: async () => w1, stepTimeoutMs: 400 }); } catch (e) { err1 = e; }
  check("Si la captura del ticket se cuelga, el trabajo falla en pocos segundos con un mensaje claro (no se queda esperando para siempre) y cierra la ventana oculta", !!err1 && /Dibujar el ticket tardo demasiado/.test(String(err1.message)) && Date.now() - t0 < 5000 && w1.cerrada === true, { err: err1 && err1.message, ms: Date.now() - t0, cerrada: w1.cerrada });
  let err2 = null; t0 = Date.now();
  try { await renderHtmlToEscPos("<html></html>", { createWindow: () => new Promise(() => {}), stepTimeoutMs: 300 }); } catch (e) { err2 = e; }
  check("Si la ventana oculta ni siquiera llega a crearse, tambien falla con un mensaje (tope de 15 s como minimo) en vez de colgarse", !!err2 && /Preparar el ticket tardo demasiado/.test(String(err2.message)) && Date.now() - t0 < 20000, { err: err2 && err2.message, ms: Date.now() - t0 });
  console.log(`\nRESULTADO: ${okN} OK, ${failN} FAIL`);
  process.exit(failN ? 1 : 0);
})();
