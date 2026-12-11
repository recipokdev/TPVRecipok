// run-asador-cobro-aparcado-woo.js -- prueba MANUAL (no entra en npm test): reproduce en la DEMO lo que hizo el Asador el Gallo el 11-dic-2026:
// DOS TPV reales (mismo terminal y misma caja, como los 2 equipos del Asador) con el guardado por partes activo, y el plugin WooStockWebhook
// PARCHEADO de FacturaScripts avisando a una web lenta (0,8 s, como la del Asador) imitada por el receptor falso de tools/woo-receiver
// (se sube a /tmp/wooperf2 del servidor y se arranca `PHP_CLI_SERVER_WORKERS=6 php -S 127.0.0.1:18457 router.php`; `woo_set.php slow` lo deja en modo lento).
// Escenarios (todos COBRAN DE VERDAD en la demo, lineas marcadas «[PRUEBA ASADOR]»):
//   R1  A monta un pedido de 5 lineas (una cada ~1,3 s) y B, que ya lo tiene en su lista, lo cobra en efectivo ~5 s despues de la ultima linea.
//   R2  A monta el pedido y lo cobra el mismo A a los ~5 s; B lo tiene abierto en pantalla mirando.
//   R3  igual que R1 pero A sigue tocando (otra linea) justo cuando B pulsa Cobrar.
// Se mira: facturas creadas (debe ser UNA), si el pedido queda marcado cobrado/retirado en los dos TPV y en el servidor (el fallo del Asador lo dejaba
// pendiente), incidencias de sincronizacion de cada TPV y eventos de aviso del TPV.
// Uso: node tools/tests/run-asador-cobro-aparcado-woo.js   (necesita sesion iniciada y caja abierta en los perfiles de run-two-tpv.js; nunca PIN)
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os");
const { execSync } = require("child_process");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kills = [];
const PHP = "/opt/plesk/php/8.3/bin/php";
const ssh = (cmd, t = 60000) => execSync(`ssh recipok-plesk ${JSON.stringify(cmd)}`, { encoding: "utf8", timeout: t }).trim();
const ONLY = (process.env.ONLY || "R1,R2,R3").split(",");

async function launch(dirName, label) {
  const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), dirName), TPV_TEST_LABEL: label };
  delete env.TPV_E2E; delete env.TPV_E2E_USER_DATA; delete env.TPV_MODE;
  const app = await electron.launch({ args: [ROOT], cwd: ROOT, env });
  const pid = app.process().pid;
  kills.push(() => { try { execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {} });
  let win = null; const t0 = Date.now();
  while (!win && Date.now() - t0 < 60000) {
    for (const w of app.windows()) { try { if (!w.url().includes("index.html")) continue; if (await w.evaluate(() => !!document.getElementById("cashHeaderBtn"))) { win = w; break; } } catch {} }
    if (!win) await sleep(500);
  }
  return { app, pid, win, label };
}

async function drivePay(X) {
  await X.win.evaluate(() => { document.querySelector("#payBtn")?.click(); });
  await X.win.waitForSelector("#payModal:not(.hidden), .pay-modal:not(.hidden)", { timeout: 8000 }).catch(() => {});
  await sleep(300);
  const codpago = await X.win.evaluate(() => document.querySelector("input.pay-amount")?.getAttribute("data-codpago") || null);
  if (codpago) {
    await X.win.evaluate((c) => { document.querySelector(`input.pay-amount[data-codpago="${c}"]`)?.parentElement?.querySelector("button.pay-max")?.click(); }, codpago);
    await sleep(200);
    await X.win.evaluate(() => { document.getElementById("paySaveBtn")?.click(); });
  }
  const t0 = Date.now();
  while (Date.now() - t0 < 30000) {
    const st = await X.win.evaluate(() => {
      const ov = document.getElementById("msgOverlay");
      const msg = ov && !ov.classList.contains("hidden") ? (document.getElementById("msgText")?.textContent || "").slice(0, 200) : "";
      const toast = (document.getElementById("toastContainer")?.innerText || "").replace(/\s+/g, " ").slice(0, 200);
      return { vacio: Array.isArray(cart) && cart.length === 0, msg, toast };
    });
    if (st.vacio || st.msg || /cobr/i.test(st.toast || "")) return { ...st, ms: Date.now() - t0 };
    await sleep(300);
  }
  return { timeout: true };
}

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kills.forEach((f) => f()); process.exit(1); }, 900000);
  const out = { plugin: "", escenarios: {} };
  let A, B; const created = []; let stockBefore = null;
  try {
    out.plugin = ssh("md5sum /var/www/vhosts/plus.recipok.com/httpdocs/demo/Plugins/WooStockWebhook/Lib/WebhookSender.php").split(" ")[0] + " modo=" + ssh("cat /tmp/wooperf2/mode");
    A = await launch(require("./test-store").P1, "A");
    B = await launch(require("./test-store").P2, "B");
    await sleep(8000);
    const prep = (X) => X.win.evaluate(async () => {
      await setMesasInlineModeEnabled(false, { persist: false });
      window.ensurePrinterSelectedForPrint = async () => ""; window.openDrawerNow = async () => true;
      const simple = (x) => { const id = getProductBaseId(x); return id && Number(x.price) > 0 && !x.variants && !isOfferPackProductById(id) && !productHasDerivedStockMarker(x) && !(getProductAddonsForProduct(x) || []).length; };
      const seen = new Set(); const picks = [];
      for (const p of products) { if (!simple(p)) continue; const st = parseManagedStockValue(p.stockfis); if (st === null || st < 3) continue; const k = getProductBaseId(p); if (seen.has(k)) continue; seen.add(k); picks.push(p); if (picks.length >= 6) break; }
      window.__prods = picks;
      window.__sent = [];
      window.__events = [];
      const rr = window.reportClientEvent;
      window.reportClientEvent = function (cat, code, msg) { try { window.__events.push(cat + ":" + code + ":" + String(msg || "").slice(0, 90)); } catch {} return rr.apply(this, arguments); };
      if (!window.__realSend) { window.__realSend = sendOrQueueFactura; sendOrQueueFactura = async (...a) => { const r = await window.__realSend(...a); window.__sent.push(!!(r && r.ok)); return r; }; }
      if (!window.__realBuild) { window.__realBuild = window.buildFsLinesFromCart; window.buildFsLinesFromCart = (c) => window.__realBuild(c).map((l) => ({ ...l, descripcion: String(l.descripcion || "") + " [PRUEBA ASADOR]" })); }
      window.__dismiss = () => { const ov = document.getElementById("msgOverlay"); if (ov && !ov.classList.contains("hidden")) { Array.from(ov.querySelectorAll("button")).pop()?.click(); } };
      window.__idx = (n) => parkedTickets.findIndex((t) => String(t.name || "") === n);
      window.__st = (n) => { const t = parkedTickets.find((x) => String(x.name || "") === n); return t ? { paid: !!t.paid, lineas: (t.items || []).length, code: t.paidTicketCode || null, cerrando: !!t.closingInProgress } : "(no esta)"; };
      return { ops: parkedOpsIsEnabled(getCurrentSlugForReservations(), "tpv"), mesas: MESAS_INLINE_ACTIVE, caja: !!cashSession?.open, login: hasActiveLoginSession(), term: currentTerminal && currentTerminal.id, cajaId: getCajaIdSafe(), n: picks.length };
    });
    out.modo = [await prep(A), await prep(B)];
    await sleep(6000);
    if (!out.modo.every((m) => m.login && m.caja && m.n >= 4)) throw new Error("Falta sesion/caja/productos: " + JSON.stringify(out.modo));
    stockBefore = await A.win.evaluate(async () => { const o = []; for (const p of __prods) { const id = getProductBaseId(p); const r = await fetchStockRowsByProductReference(findProductByBaseId(id) || p); const row = pickStockRowByWarehouse(r, getCurrentWarehouseCode(), { strict: false }); o.push({ id, stock: Number(row?.cantidad) }); } return o; });
    const idsCaja = (X) => X.win.evaluate(async () => { const f = await fetchApiResourceWithParams("facturaclientes", { "filter[idcaja]": getCajaIdSafe(), limit: 0 }); return (Array.isArray(f) ? f : []).map((x) => Number(x.idfactura)); });
    const hitsN = () => Number(ssh("wc -l < /tmp/wooperf2/hits.log").trim());
    const sentOf = async () => { const r = await Promise.all([A, B].map((X) => X.win.evaluate(() => { const v = window.__sent.slice(); window.__sent = []; return v; }))); return { A: r[0], B: r[1] }; };
    const eventsOf = async () => { const r = await Promise.all([A, B].map((X) => X.win.evaluate(() => { const v = window.__events.filter((e) => !/stock/i.test(e)).slice(); window.__events = []; return v; }))); return { A: r[0], B: r[1] }; };
    const conflictsOf = () => Promise.all([A, B].map((X) => X.win.evaluate(() => { try { return loadParkedSyncConflicts().map((c) => `${c.reason}:${c.ticketId}`); } catch (e) { return ["?" + e.message]; } })));
    const queueOf = () => Promise.all([A, B].map((X) => X.win.evaluate(() => { try { return loadParkedSyncQueue().length; } catch (e) { return -1; } })));

    const scenario = async (key, NAME, payer, nLines) => {
      if (!ONLY.includes(key)) return;
      const other = payer === "B" ? A : B; const P = payer === "B" ? B : A;
      const r = { nombre: NAME };
      const antes = await idsCaja(A);
      const logMark = Number(ssh(`cd /tmp/wooperf2 && ${PHP} woo_set.php logmark`));
      const h0 = hitsN();
      // A crea el pedido con la 1a linea
      await A.win.evaluate(async (NAME) => { cart = [buildCartLine(__prods[0], 1)]; renderCart(); await parkCurrentCart(NAME, "", { openListAfterSave: false, skipAutoPrint: true, skipStockConfirm: true, parkingMode: PARKED_MODE_TPV }); }, NAME);
      created.push(NAME);
      await sleep(2500);
      // los dos lo abren (A es quien lo monta; el otro TPV lo tiene en su lista y lo abre en pantalla)
      for (const X of [A, B]) { for (let k = 0; k < 6; k++) { const n = await X.win.evaluate(async (NAME) => { await refreshRemoteParkedReservationsOnly(); const i = __idx(NAME); if (i >= 0) restoreParkedCartByIndex(i); return cart.length; }, NAME); if (n > 0) break; await sleep(1500); } }
      await sleep(1000);
      // A va añadiendo lineas, una cada ~1,3 s
      for (let i = 1; i < nLines; i++) { await A.win.evaluate((i) => { cart.push(buildCartLine(__prods[i % __prods.length], 1)); renderCart(); }, i); await sleep(1300); }
      const tUltima = Date.now();
      await sleep(Math.max(0, 5000 - (Date.now() - tUltima)));
      if (payer === "B") await B.win.evaluate(async (NAME) => { await refreshRemoteParkedReservationsOnly(); const i = __idx(NAME); if (i >= 0) restoreParkedCartByIndex(i); }, NAME);
      r.lineasEnPagador = await P.win.evaluate(() => cart.length);
      // R3: A sigue tocando justo al pulsar cobrar B
      let extra = null;
      if (key === "R3") extra = (async () => { await sleep(400); await A.win.evaluate(() => { cart.push(buildCartLine(__prods[5 % __prods.length], 1)); renderCart(); }); })();
      r.cobro = await drivePay(P);
      if (extra) await extra;
      // dejar acabar todo: facturas, avisos de la web, sincronizaciones
      await sleep(12000);
      for (const X of [A, B]) await X.win.evaluate(async () => { await refreshRemoteParkedReservationsOnly(); });
      await sleep(3000);
      const nuevos = (await idsCaja(A)).filter((i) => !antes.includes(i));
      r.facturasCreadas = nuevos.length;
      r.enviadas = await sentOf();
      r.estado = { A: await A.win.evaluate((n) => __st(n), NAME), B: await B.win.evaluate((n) => __st(n), NAME) };
      r.incidencias = await conflictsOf();
      r.colaPendiente = await queueOf();
      r.eventos = await eventsOf();
      r.web = { avisos: hitsN() - h0, logs: JSON.parse(ssh(`cd /tmp/wooperf2 && ${PHP} woo_set.php logs ${logMark}`)) };
      try { r.servidor = ssh(`${PHP} /tmp/q_parked.php ${JSON.stringify(NAME)} 2>/dev/null`); } catch (e) { r.servidor = "?" + String(e.message).slice(0, 80); }
      out.escenarios[key] = r;
      for (const X of [A, B]) await X.win.evaluate(() => { cart = []; setCurrentParkedTicketIndex(null); renderCart(); __dismiss(); });
      console.log(key, JSON.stringify(r));
    };
    const stamp = Date.now();
    await scenario("R1", "ZZ asador R1 " + stamp, "B", 5);
    await scenario("R2", "ZZ asador R2 " + stamp, "A", 5);
    await scenario("R3", "ZZ asador R3 " + stamp, "B", 5);
  } catch (e) {
    out.ERROR = String((e && e.message) || e).slice(0, 400);
    console.log("ERROR", out.ERROR);
  } finally {
    try {
      if (A) {
        out.limpieza = await A.win.evaluate(async (names) => { cart = []; setCurrentParkedTicketIndex(null); renderCart(); for (const n of names) { const t = parkedTickets.find((x) => String(x.name || "") === n); try { if (t) await apiDeleteParkedReservation(t); } catch (e) {} } return "ok"; }, created);
        await sleep(2000);
        if (stockBefore) out.restauraStock = await A.win.evaluate(async (st) => { let n = 0; for (const s of st) { const rows = await fetchStockRowsByProductReference(findProductByBaseId(s.id)); const row = pickStockRowByWarehouse(rows, getCurrentWarehouseCode(), { strict: false }); if (row && Number.isFinite(s.stock)) { await updateStockRowCantidad(row, s.stock); n++; } } return n; }, stockBefore);
      }
    } catch (e) { out.limpiezaERR = String(e.message).slice(0, 150); }
    console.log("\nRESUMEN", JSON.stringify(out, null, 1));
    clearTimeout(hard);
    kills.forEach((f) => f());
    process.exit(0);
  }
})();
