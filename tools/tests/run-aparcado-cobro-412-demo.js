// run-aparcado-cobro-412-demo.js -- prueba contra la DEMO (cobra de verdad: factura «[PRUEBA 412]»; restaura el stock): el guardado que marca un aparcado como COBRADO
// es rechazado por el servidor con 412 (version obsoleta) justo despues de crear la factura -- el caso del Asador el Gallo del 11-dic-2026 (factura creada, aparcado
// que sigue pendiente en los dos TPV, sin rastro en el servidor).
//   SIN el arreglo (retryParkedPaidMarkAfterStale anulada): el aparcado queda pendiente en el servidor con la factura ya creada (reproduce el sintoma).
//   CON el arreglo: se reintenta una vez con la version del servidor, el aparcado queda cobrado en el servidor y en el TPV, y se avisa (cobro:aparcado-cobro-rechazado).
// Perfil persistente de run-two-tpv.js (sesion iniciada, caja abierta; nunca PIN). Uso: node tools/tests/run-aparcado-cobro-412-demo.js
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os");
const { execSync } = require("child_process");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let okN = 0, failN = 0;
const check = (name, cond, extra) => { if (cond) okN++; else failN++; console.log(`${cond ? "[OK]  " : "[FAIL]"} ${name}${cond ? "" : "  -> " + (typeof extra === "string" ? extra : JSON.stringify(extra))}`); };
const kills = [];

async function launch(dirName) {
  const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), dirName), TPV_TEST_LABEL: "412" };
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
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kills.forEach((f) => f()); process.exit(1); }, 300000);
  let X = null, stock0 = null; const names = [];
  try {
    X = await launch(require("./test-store").P1);
    const w = X.win;
    await sleep(8000);
    const est = await w.evaluate(async () => {
      await setMesasInlineModeEnabled(false, { persist: false });
      window.ensurePrinterSelectedForPrint = async () => ""; window.openDrawerNow = async () => true;
      const simple = (x) => { const id = getProductBaseId(x); return id && Number(x.price) > 0 && !x.variants && !isOfferPackProductById(id) && !productHasDerivedStockMarker(x) && !(getProductAddonsForProduct(x) || []).length; };
      window.__p = products.find((p) => simple(p) && (parseManagedStockValue(p.stockfis) ?? -1) >= 4);
      window.__events = [];
      const rr = window.reportClientEvent;
      window.reportClientEvent = function (cat, code, msg, det) { try { window.__events.push(cat + ":" + code + ":" + String(msg || "").slice(0, 120) + ":" + String(det || "").slice(0, 300)); } catch {} return rr.apply(this, arguments); };
      const rb = window.buildFsLinesFromCart; window.buildFsLinesFromCart = (c) => rb(c).map((l) => ({ ...l, descripcion: String(l.descripcion || "") + " [PRUEBA 412]" }));
      window.__dismiss = () => { const ov = document.getElementById("msgOverlay"); if (ov && !ov.classList.contains("hidden")) Array.from(ov.querySelectorAll("button")).pop()?.click(); };
      window.__realRetry = retryParkedPaidMarkAfterStale;
      const id = getProductBaseId(window.__p);
      const r = await fetchStockRowsByProductReference(findProductByBaseId(id)); const row = pickStockRowByWarehouse(r, getCurrentWarehouseCode(), { strict: false });
      return { login: hasActiveLoginSession(), caja: !!cashSession?.open, ops: parkedOpsIsEnabled(getCurrentSlugForReservations(), "tpv"), id, stock: Number(row?.cantidad) };
    });
    if (!est.login || !est.caja || !Number.isFinite(est.stock)) throw new Error("Falta sesion/caja/producto: " + JSON.stringify(est));
    stock0 = est;

    const run = async (label, conArreglo) => {
      const NAME = `ZZ 412 ${label} ${Date.now()}`; names.push(NAME);
      await w.evaluate(async ({ NAME, conArreglo }) => {
        window.__events = [];
        retryParkedPaidMarkAfterStale = conArreglo ? window.__realRetry : async () => false;
        // el guardado de «cobrado» (paid=true) lleva una version esperada caducada -> el servidor contesta 412
        if (!window.__realSave) window.__realSave = apiSaveParkedReservation;
        window.__forced = 0;
        apiSaveParkedReservation = async function (t, ...a) {
          if (t && t.paid && !window.__forcedOnce?.[t.id]) { window.__forcedOnce = { ...(window.__forcedOnce || {}), [t.id]: 1 }; t._serverUpdatedAtIso = "2020-01-01T00:00:00+00:00"; window.__forced++; }
          return window.__realSave.call(this, t, ...a);
        };
        cart = [buildCartLine(window.__p, 1)]; renderCart();
        await parkCurrentCart(NAME, "", { openListAfterSave: false, skipAutoPrint: true, skipStockConfirm: true, parkingMode: PARKED_MODE_TPV });
      }, { NAME, conArreglo });
      await sleep(2500);
      await w.evaluate(async (NAME) => { await refreshRemoteParkedReservationsOnly(); const i = parkedTickets.findIndex((t) => String(t.name || "") === NAME && !t.paid); if (i >= 0) restoreParkedCartByIndex(i); }, NAME);
      await sleep(800);
      await w.evaluate(() => document.querySelector("#payBtn")?.click());
      await w.waitForSelector("#payModal:not(.hidden), .pay-modal:not(.hidden)", { timeout: 8000 }).catch(() => {});
      await sleep(400);
      const cod = await w.evaluate(() => document.querySelector("input.pay-amount")?.getAttribute("data-codpago") || null);
      await w.evaluate((c) => { document.querySelector(`input.pay-amount[data-codpago="${c}"]`)?.parentElement?.querySelector("button.pay-max")?.click(); }, cod);
      await sleep(250);
      await w.evaluate(() => document.getElementById("paySaveBtn")?.click());
      await sleep(14000);
      await w.evaluate(async () => { __dismiss(); await refreshRemoteParkedReservationsOnly(); });
      await sleep(2500);
      const r = await w.evaluate((NAME) => { const t = parkedTickets.find((x) => String(x.name || "") === NAME); return { forzado: window.__forced, tpv: t ? { paid: !!t.paid, code: t.paidTicketCode || null } : "(no esta)", eventos: window.__events.filter((e) => /^cobro:/.test(e)) }; }, NAME);
      r.servidor = await w.evaluate(async (NAME) => {
        const rows = await apiListParkedReservations();
        return rows.filter((x) => String(x.name || x.ticketName || "") === NAME).map((x) => ({ paid: !!x.paid, code: x.paidTicketCode || null }));
      }, NAME).catch((e) => "ERR " + e.message);
      return r;
    };

    const sin = await run("sin", false);
    console.log("SIN arreglo:", JSON.stringify(sin));
    check("SIN el arreglo se reproduce el sintoma: el guardado de «cobrado» se rechazo (412 forzado) y el aparcado sigue PENDIENTE en el SERVIDOR con la factura ya creada", sin.forzado === 1 && Array.isArray(sin.servidor) && sin.servidor.length === 1 && sin.servidor[0].paid === false, sin);
    const con = await run("con", true);
    console.log("CON arreglo:", JSON.stringify(con));
    check("CON el arreglo el aparcado queda COBRADO (se reintento con la version del servidor)", con.forzado === 1 && Array.isArray(con.servidor) && (con.servidor.length === 0 || (con.servidor[0].paid === true && !!con.servidor[0].code)) && (con.tpv === "(no esta)" || con.tpv.paid === true), con);
    check("CON el arreglo se avisa al servidor (cobro:aparcado-cobro-rechazado, resultado reintento-ok)", con.eventos.some((e) => /aparcado-cobro-rechazado/.test(e) && /reintento-ok/.test(e)), con.eventos);
  } catch (e) {
    check("La prueba termina sin errores", false, String((e && e.message) || e).slice(0, 300));
  } finally {
    try {
      if (X) {
        await X.win.evaluate(async (names) => {
          if (window.__realSave) apiSaveParkedReservation = window.__realSave;
          if (window.__realRetry) retryParkedPaidMarkAfterStale = window.__realRetry;
          cart = []; setCurrentParkedTicketIndex(null); renderCart();
          for (const n of names) { for (const t of parkedTickets.filter((x) => String(x.name || "") === n)) { try { await apiDeleteParkedReservation(t); } catch (e) {} } }
        }, names);
        await sleep(1500);
        if (stock0) await X.win.evaluate(async (s) => { const rows = await fetchStockRowsByProductReference(findProductByBaseId(s.id)); const row = pickStockRowByWarehouse(rows, getCurrentWarehouseCode(), { strict: false }); if (row) await updateStockRowCantidad(row, s.stock); }, stock0);
      }
    } catch (e) { console.log("limpieza:", String(e.message).slice(0, 100)); }
    console.log(`\nRESULTADO: ${okN} OK, ${failN} FAIL`);
    clearTimeout(hard);
    kills.forEach((f) => f());
    process.exit(failN ? 1 : 0);
  }
})();
