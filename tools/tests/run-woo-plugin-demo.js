// run-woo-plugin-demo.js -- prueba MANUAL (no entra en npm test): cuanto tarda el COBRO del TPV real en la DEMO con el plugin WooStockWebhook de
// FacturaScripts avisando a una web (Woo) imitada por un receptor falso del servidor (/tmp/wooperf2: router.php + woo_set.php, solo demo).
// Compara el plugin ORIGINAL con el PARCHEADO (envio diferido): el que este puesto en la demo; se indica con WOO_LABEL=orig|patched.
// Escenarios (modo del receptor x lineas de la venta): off (plugin apagado, referencia), slow (la web tarda 0,8 s como la del Asador), refused (web caida:
// conexion rechazada), err500 (la web contesta error) y hang (la web no contesta: el plugin espera sus 5 s por aviso). COBRA DE VERDAD en la demo
// (lineas marcadas "[PRUEBA WOO]"; FS no deja borrar facturas) con 1 unidad de cada producto y mira: tiempo hasta que el TPV termina el cobro, avisos
// recibidos por el receptor, que lo ultimo recibido por producto coincida con el stock de FS y los registros del canal WooStockWebhook.
// Uso: WOO_LABEL=patched node tools/tests/run-woo-plugin-demo.js   (necesita sesion iniciada y caja abierta en el perfil de run-two-tpv.js; nunca PIN)
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os");
const { execSync } = require("child_process");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LABEL = process.env.WOO_LABEL || "?";
const kills = [];
const PHP = "/opt/plesk/php/8.3/bin/php";
const ssh = (cmd, t = 60000) => execSync(`ssh recipok-plesk ${JSON.stringify(cmd)}`, { encoding: "utf8", timeout: t }).trim();
const setMode = (m) => ssh(`cd /tmp/wooperf2 && ${PHP} woo_set.php ${m}`);
const hits = () => ssh("cat /tmp/wooperf2/hits.log 2>/dev/null; true").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);

async function launch(dirName) {
  const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), dirName), TPV_TEST_LABEL: "WOO" };
  delete env.TPV_E2E; delete env.TPV_E2E_USER_DATA; delete env.TPV_MODE;
  const app = await electron.launch({ args: [ROOT], cwd: ROOT, env });
  const pid = app.process().pid;
  kills.push(() => { try { execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {} });
  let win = null; const t0 = Date.now();
  while (!win && Date.now() - t0 < 60000) {
    for (const w of app.windows()) { try { if (!w.url().includes("index.html")) continue; if (await w.evaluate(() => !!document.getElementById("cashHeaderBtn"))) { win = w; break; } } catch {} }
    if (!win) await sleep(500);
  }
  return { app, win };
}

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kills.forEach((f) => f()); try { setMode("off"); } catch {} process.exit(1); }, 1500000);
  const rows = [];
  try {
    const md5 = ssh("md5sum /var/www/vhosts/plus.recipok.com/httpdocs/demo/Plugins/WooStockWebhook/Lib/WebhookSender.php").split(" ")[0];
    console.log(`Plugin en la demo: ${LABEL} (md5 ${md5})`);
    const A = await launch(require("./test-store").P1);
    const w = A.win;
    await sleep(8000);
    const est = await w.evaluate(async () => {
      await setMesasInlineModeEnabled(false, { persist: false });
      window.ensurePrinterSelectedForPrint = async () => ""; window.openDrawerNow = async () => true;
      const real = window.buildFsLinesFromCart;
      window.buildFsLinesFromCart = (c) => real(c).map((l) => ({ ...l, descripcion: String(l.descripcion || "") + " [PRUEBA WOO]" }));
      window.__dismiss = () => { const ov = document.getElementById("msgOverlay"); if (ov && !ov.classList.contains("hidden")) Array.from(ov.querySelectorAll("button")).pop()?.click(); };
      window.__events = [];
      const rr = window.reportClientEvent;
      window.reportClientEvent = function (cat, code, msg) { try { window.__events.push(cat + ":" + code); } catch {} return rr.apply(this, arguments); };
      cart = []; setCurrentParkedTicketIndex(null); renderCart();
      document.querySelectorAll(".simple-overlay:not(.hidden)").forEach((o) => o.classList.add("hidden")); document.body.classList.remove("modal-locked");
      return { login: hasActiveLoginSession(), caja: !!cashSession?.open };
    });
    if (!est.login || !est.caja) throw new Error("Falta sesion iniciada o caja abierta: " + JSON.stringify(est));
    // 9 productos con stock gestionado; la prueba gasta 1 unidad de cada uno en cada venta, asi que se les sube el stock a 60 (se guarda lo que habia y se restaura al acabar)
    const picks = await w.evaluate(() => products.filter((p) => { const id = getProductBaseId(p); const st = parseManagedStockValue(p.stockfis); return id && st !== null && st >= 1 && Number(p.price) > 0 && !p.variants && !isOfferPackProductById(id) && !productHasDerivedStockMarker(p); }).slice(-9).map((p) => ({ id: getProductBaseId(p), ref: String(p.referencia), st: parseManagedStockValue(p.stockfis) })));
    console.log("Productos de prueba:", JSON.stringify(picks));
    if (picks.length < 3) throw new Error("La demo necesita al menos 3 productos con stock gestionado");
    setMode("off");
    console.log(ssh(`cd /tmp/wooperf2 && ${PHP} woo_stock.php set '${picks.map((p) => p.ref.replace(/[^A-Za-z0-9_\-. ]/g, "")).join(",")}'`).split("\n").length + " filas de stock puestas a 60");
    await w.evaluate(async () => { await refreshProductsStockOnly(); });
    await sleep(1500);
    const cashCod = await w.evaluate(async () => (await fetchFormasPagoActivas()).find((f) => isCashCodpago(f.codpago))?.codpago);

    const sale = async (mode, nLines) => {
      const use = picks.slice(0, nLines);
      setMode(mode);
      const logMark = Number(ssh(`cd /tmp/wooperf2 && ${PHP} woo_set.php logmark`));
      const h0 = hits().length;
      const idsCaja = () => w.evaluate(async () => { const f = await fetchApiResourceWithParams("facturaclientes", { "filter[idcaja]": getCajaIdSafe(), limit: 0 }); return (Array.isArray(f) ? f : []).map((x) => Number(x.idfactura)); });
      const antes = await idsCaja();
      await w.evaluate((ids) => { cart = ids.map((id) => buildCartLine(findProductByBaseId(id), 1)); renderCart(); }, use.map((p) => p.id));
      await sleep(500);
      await w.evaluate(() => document.querySelector("#payBtn")?.click());
      await w.waitForSelector("#payModal:not(.hidden), .pay-modal:not(.hidden)", { timeout: 8000 }).catch(() => {});
      await sleep(600);
      await w.evaluate((c) => document.querySelector(`.pay-amount[data-codpago="${c}"]`).closest(".pay-method-row").querySelector(".pay-max").click(), cashCod);
      await sleep(300);
      const t0 = Date.now();
      await w.evaluate(() => document.getElementById("paySaveBtn")?.click());
      let msg = "", done = false;
      while (Date.now() - t0 < 120000) {
        const st = await w.evaluate(() => { const ov = document.getElementById("msgOverlay"); return { vacio: Array.isArray(cart) && cart.length === 0, msg: ov && !ov.classList.contains("hidden") ? (document.getElementById("msgText")?.textContent || "").slice(0, 140) : "" }; });
        if (st.vacio || st.msg) { done = st.vacio; msg = st.msg; break; }
        await sleep(150);
      }
      const ms = Date.now() - t0;
      await w.evaluate(() => window.__dismiss());
      // El TPV vacia el carrito al momento y crea la factura en segundo plano: lo que importa es cuanto tarda en EXISTIR la factura en FacturaScripts
      let facturaMs = null;
      while (Date.now() - t0 < 150000) { const nuevos = (await idsCaja()).filter((i) => !antes.includes(i)); if (nuevos.length) { facturaMs = Date.now() - t0; break; } await sleep(250); }
      // esperar a que los avisos acaben (con el plugin parcheado salen DESPUES de contestar): estable 3 s o hasta 70 s
      let last = h0, stable = 0;
      const wait0 = Date.now();
      while (Date.now() - wait0 < 70000 && stable < 3) { await sleep(1000); const n = hits().length; if (n === last) stable++; else { stable = 0; last = n; } if (mode === "off" || mode === "refused") { if (Date.now() - wait0 > 4000) break; } if (mode === "hang" && Date.now() - wait0 < 11000) stable = 0; }
      const mine = hits().slice(h0);
      const lastBy = {};
      mine.forEach((x) => { if (x.body?.referencia) lastBy[x.body.referencia + "|" + x.body.codalmacen] = x.body.stock; });
      await sleep(1500);
      const fsStock = await w.evaluate(async (refs) => {
        const out = {};
        for (const r of refs) { const rows = await fetchApiResourceWithParams("stocks", { "filter[referencia]": r, limit: 0 }); (Array.isArray(rows) ? rows : []).forEach((s) => (out[r + "|" + s.codalmacen] = Number(s.cantidad))); }
        return out;
      }, use.map((p) => p.ref));
      const compared = Object.keys(lastBy);
      const mism = compared.filter((k) => Math.abs((fsStock[k] ?? NaN) - Number(lastBy[k])) > 0.0001);
      const logs = JSON.parse(ssh(`cd /tmp/wooperf2 && ${PHP} woo_set.php logs ${logMark}`));
      const ev = await w.evaluate(() => { const e = window.__events.filter((x) => /lento|slow/i.test(x)); window.__events = []; return e; });
      const r = { plugin: LABEL, modo: mode, lineas: nLines, cobroMs: ms, facturaMs, ok: done && !msg, aviso: msg || undefined, avisosRecibidos: mine.length, productosAvisados: compared.length, stockDistinto: mism.length, logs, eventosLentos: ev.length };
      rows.push(r);
      console.log(JSON.stringify(r));
    };
    await w.evaluate(() => window.__dismiss());
    const plan = [["off", 1], ["off", 5], ["slow", 1], ["slow", 5], ["refused", 5], ["err500", 5], ["hang", 3]];
    for (const [m, n] of plan) { if (n > picks.length) continue; await sale(m, n); }
    console.log("\nRESUMEN (" + LABEL + ")");
    for (const r of rows) console.log(`${r.modo.padEnd(8)} ${String(r.lineas).padStart(2)} lin  carrito vacio ${(r.cobroMs / 1000).toFixed(2).padStart(5)} s  factura creada ${r.facturaMs == null ? "  nunca" : (r.facturaMs / 1000).toFixed(2).padStart(6) + " s"}  ${r.ok ? "OK " : "ERR"}  avisos web ${String(r.avisosRecibidos).padStart(2)}  stock distinto ${r.stockDistinto}  registros ${JSON.stringify(r.logs)}${r.aviso ? "  AVISO: " + r.aviso : ""}`);
  } catch (e) { console.log("[FAIL] excepcion:", e && e.message); }
  finally {
    clearTimeout(hard);
    try { setMode("off"); console.log("Restaurando stock de la demo:", ssh(`cd /tmp/wooperf2 && ${PHP} woo_stock.php restore`, 120000).split("\n").length + " filas"); } catch (e) { console.log("NO se pudo restaurar el stock: " + e.message); }
    try { console.log("Restaurando ajustes de la demo:", setMode("restore")); } catch (e) { console.log("NO se pudieron restaurar los ajustes: " + e.message); }
    kills.forEach((f) => f());
    process.exit(0);
  }
})();
