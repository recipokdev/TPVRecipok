// run-cobro-contador-demo.js -- PRUEBA MANUAL (demo): sondea el aviso «cierre-formas-distintas» (contador local por forma de pago frente al servidor)
// vendiendo en efectivo mientras el calculo del resumen de caja corre en bucle, para ver si una venta que cae durante el calculo se pierde del contador.
// (cabecera heredada de run-cobro-mixto-demo.js)
// 
// ticket de 20,85 €, el cliente paga 10 € por transferencia y da 11 € en efectivo. El TPV guardaba la transferencia como 9,85 € (la recortaba
// por su cuenta) y el cambio salia 0. Lo correcto: transferencia 10 + efectivo 10,85 (entregado 11) y cambio 0,15.
//
// UN TPV real con el perfil persistente de run-two-tpv.js (sesion iniciada, caja de la demo abierta; nunca se escribe PIN). COBRA DE VERDAD
// en la demo (lineas marcadas "[PRUEBA MIXTO]"; FacturaScripts no deja borrar facturas): 5 ventas de 1 unidad de un producto con el precio
// puesto a mano a 20,85 €, tecleando por el modal de cobro como un cajero. Despues se lee de FacturaScripts: factura (tpv_efectivo,
// tpv_cambio, total) y recibos por forma de pago; y se compara el contador en vivo del TPV por forma de pago con el del servidor (el
// «58 frente a 59 cobros con tarjeta» que vieron en la tienda) y con el resumen del cierre de caja.
// Uso: node tools/tests/run-cobro-mixto-demo.js
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os");
const { _electron: electron } = require("playwright");
const ROOT = process.env.TPV_ROOT ? path.resolve(process.env.TPV_ROOT) : path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kills = [];
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.006;
let okN = 0, failN = 0;
function check(name, cond, extra) {
  if (cond) { okN++; console.log(`[OK]   ${name}`); }
  else { failN++; console.log(`[FAIL] ${name}${extra !== undefined ? " -> " + extra : ""}`); }
}

async function launch(dirName, label) {
  const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), dirName), TPV_TEST_LABEL: label };
  delete env.TPV_E2E; delete env.TPV_E2E_USER_DATA; delete env.TPV_MODE;
  const app = process.env.TPV_EXE
    ? await electron.launch({ executablePath: process.env.TPV_EXE, args: [], env })
    : await electron.launch({ args: [ROOT], cwd: ROOT, env });
  const pid = app.process().pid;
  kills.push(() => { try { require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {} });
  let win = null; const t0 = Date.now();
  while (!win && Date.now() - t0 < 60000) {
    for (const w of app.windows()) { try { if (!w.url().includes("index.html")) continue; if (await w.evaluate(() => !!document.getElementById("cashHeaderBtn"))) { win = w; break; } } catch {} }
    if (!win) await sleep(500);
  }
  return { app, pid, win, label };
}

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kills.forEach((f) => f()); process.exit(1); }, 540000);
  let A;
  try {
    A = await launch(require("./test-store").P1, "A");
    await sleep(8000);
    const estado = await A.win.evaluate(async () => {
      await setMesasInlineModeEnabled(false, { persist: false });
      window.ensurePrinterSelectedForPrint = async () => ""; window.openDrawerNow = async () => true;
      const real = window.buildFsLinesFromCart;
      window.buildFsLinesFromCart = (c) => real(c).map((l) => ({ ...l, descripcion: String(l.descripcion || "") + " [PRUEBA MIXTO]" }));
      window.__dismiss = () => { const ov = document.getElementById("msgOverlay"); if (ov && !ov.classList.contains("hidden")) { Array.from(ov.querySelectorAll("button")).pop()?.click(); } };
      // avisos del cobro (total de FS distinto, cambio incoherente...) que el TPV manda al servidor
      window.__cobroEvents = [];
      const realReport = window.reportClientEvent;
      window.reportClientEvent = function (cat, code, msg, detail, sev, opts) {
        try { if (cat === "cobro") window.__cobroEvents.push({ code, msg: String(msg || "").slice(0, 160) }); } catch {}
        return realReport.apply(this, arguments);
      };
      cart = []; setCurrentParkedTicketIndex(null); renderCart();
      document.querySelectorAll(".simple-overlay:not(.hidden)").forEach((o) => o.classList.add("hidden")); document.body.classList.remove("modal-locked");
      return { login: hasActiveLoginSession(), cajaAbierta: !!cashSession?.open, caja: getCajaIdSafe() };
    });
    if (!estado.login || !estado.cajaAbierta) throw new Error("Falta sesion iniciada o caja abierta (no se escribe PIN): " + JSON.stringify(estado));

    const pid = await A.win.evaluate(async () => {
      const cand = products.filter((p) => {
        const id = getProductBaseId(p);
        const st = parseManagedStockValue(p.stockfis);
        return id && st !== null && st >= 8 && Number(p.price) > 0 && !p.variants && !isOfferPackProductById(id) && !productHasDerivedStockMarker(p);
      });
      return cand.length ? getProductBaseId(cand[cand.length - 1]) : null;
    });
    if (!pid) throw new Error("No hay un producto con stock gestionado >= 8 en el demo");

    const cashCod = await A.win.evaluate(async () => (await fetchFormasPagoActivas()).find((f) => isCashCodpago(f.codpago))?.codpago);
    const idsCaja = () => A.win.evaluate(async () => (await fetchApiResourceWithParams("facturaclientes", { "filter[idcaja]": getCajaIdSafe(), limit: 0 }) || []).map((x) => Number(x.idfactura)));
    // contador sincronizado con el servidor antes de empezar
    const d0 = await A.win.evaluate(async () => { const t = Date.now(); await runCashCloseSummaryComputation({ applyToUI: false }); return Date.now() - t; });
    console.log("Duracion de un calculo del resumen de caja en la demo (ms):", d0);
    await A.win.evaluate(() => {
      window.__ev = [];
      const real = window.reportClientEvent;
      window.reportClientEvent = function (cat, code, msg, detail) { try { if (code === "cierre-formas-distintas") window.__ev.push(String(detail?.diffs || "")); } catch {} return real.apply(this, arguments); };
      window.__durs = []; window.__stop = false;
      (async () => { while (!window.__stop) { const t = Date.now(); try { await runCashCloseSummaryComputation({ applyToUI: false }); } catch {} window.__durs.push(Date.now() - t); await new Promise((r) => setTimeout(r, 300)); } })();
    });
    const N = 6;
    for (let i = 0; i < N; i++) {
      await A.win.evaluate(([pid]) => { cart = [(() => { const l = buildCartLine(findProductByBaseId(pid), 1); setUnitGrossOverrideSmart(l, 5); return l; })()]; renderCart(); }, [pid]);
      await sleep(300);
      await A.win.evaluate(() => document.querySelector("#payBtn")?.click());
      await A.win.waitForSelector("#payModal:not(.hidden), .pay-modal:not(.hidden)", { timeout: 8000 }).catch(() => {});
      await sleep(400);
      await A.win.evaluate((x) => document.querySelector(`.pay-amount[data-codpago="${x}"]`).click(), cashCod); await sleep(150);
      for (const ch of "5") { await A.win.click(`.pay-keypad [data-k="${ch}"]`); await sleep(120); }
      await A.win.evaluate(() => document.getElementById("paySaveBtn")?.click());
      const t0 = Date.now();
      while (Date.now() - t0 < 40000) { const st = await A.win.evaluate(() => Array.isArray(cart) && cart.length === 0); if (st) break; await sleep(300); }
      await A.win.evaluate(() => window.__dismiss());
      console.log(`venta ${i + 1} cobrada`);
      await sleep(1200);
    }
    await sleep(8000);
    const res = await A.win.evaluate(() => { window.__stop = true; return { ev: window.__ev, durs: window.__durs }; });
    console.log("Eventos cierre-formas-distintas durante la prueba:", JSON.stringify(res.ev));
    console.log("Duraciones de los calculos (ms):", JSON.stringify(res.durs));
    // ya sin ventas: un calculo mas debe dejar el contador en vivo igual al del servidor (sin avisos)
    const fin = await A.win.evaluate(async () => {
      const before = window.__ev.length;
      const live = Number(cashSession.paymentsByMethod?.CONT?.count || 0);
      await runCashCloseSummaryComputation({ applyToUI: false });
      return { nuevos: window.__ev.length - before, live, despues: Number(cashSession.paymentsByMethod?.CONT?.count || 0) };
    });
    console.log("Tras un calculo sin ventas:", JSON.stringify(fin));
    check("Sin ventas por medio, el contador en vivo ya coincidia con el servidor y sigue igual", fin.nuevos === 0 && fin.live === fin.despues, JSON.stringify(fin));
    check("Con ventas cayendo durante el calculo no aparece ninguna diferencia local/servidor", res.ev.length === 0, JSON.stringify(res.ev));
  } catch (e) {
    failN++; console.log("[FAIL] error: " + (e && e.stack || e));
  } finally {
    clearTimeout(hard);
    kills.forEach((f) => f());
  }
  console.log(`\nRESULTADO: ${okN} OK, ${failN} FAIL`);
  process.exit(failN ? 1 : 0);
})();
