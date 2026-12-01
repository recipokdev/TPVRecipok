// Servidor LENTO: lo que hace el TPV cuando las respuestas tardan segundos (Lumi, 28-nov y 1-dic-2026).
// Las pruebas normales usan un servidor rapido y por eso no ven fallos que solo salen cuando algo tarda:
//   a) «Generar division» pulsado dos veces mientras guarda: no crea partes de mas y las partes suman el total (antes 24,40 EUR pasaban a 3 partes de 12,20 = 36,60);
//      ademas, con el servidor lento un autoguardado no puede devolver el carrito entero a la parte 1.
//   b) «Cobrar» pulsado dos veces mientras la factura tarda en crearse: se crea UNA sola factura.
// Se retrasan los guardados de forma simulada (las peticiones siguen siendo reales, solo llegan mas tarde). Corre contra la tienda de pruebas de la bateria.
// Uso: node tools/tests/run-slow-server.js [--store=zz_bateria_tpv]
"use strict";
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path");
const os = require("os");
const ROOT = process.env.TPV_ROOT ? path.resolve(process.env.TPV_ROOT) : path.join(__dirname, "..", "..");
const { _electron: electron } = require("playwright");
const TS = require("./test-store");

let okN = 0;
let failN = 0;
function check(name, cond, extra) {
  if (cond) { okN++; console.log("[OK]   " + name); }
  else { failN++; console.log("[FAIL] " + name + (extra !== undefined ? " -> " + (typeof extra === "string" ? extra : JSON.stringify(extra)) : "")); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), TS.P1), TPV_TEST_LABEL: "A" };
  for (const k of ["TPV_E2E", "TPV_E2E_USER_DATA", "TPV_MODE", "ELECTRON_RUN_AS_NODE"]) delete env[k];
  let pid = 0;
  try {
    const app = await electron.launch({ args: [ROOT], cwd: ROOT, env });
    pid = app.process().pid;
    let win = null;
    const t0 = Date.now();
    while (!win && Date.now() - t0 < 60000) {
      for (const w of app.windows()) {
        try { if (w.url().includes("index.html") && (await w.evaluate(() => !!document.getElementById("cashHeaderBtn")))) { win = w; break; } } catch (e) {}
      }
      if (!win) await sleep(400);
    }
    check("El TPV arranca con el perfil de pruebas", !!win);
    if (!win) throw new Error("sin ventana");
    for (let i = 0; i < 150; i++) {
      if (await win.evaluate(() => typeof TPV_LOADING !== "undefined" && TPV_LOADING === false && !!window.RECIPOK_API?.apiKey).catch(() => false)) break;
      await sleep(200);
    }
    await sleep(2500);

    // ---------- a) dividir con el servidor lento y pulsaciones de mas
    const split = await win.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const r = {};
      const origSave = apiSaveParkedReservation;
      const prevSplit = splitTpvEnabled;
      try {
        await setMesasInlineModeEnabled(false, { persist: false });
        await sleep(700);
        splitTpvEnabled = true; refreshSplitFromCartButtonUI();
        setCurrentParkedTicketIndex(null);
        const base = products.filter((x) => Number(x.price) > 0 && !x.variants && !isOfferPackProductById(getProductBaseId(x)) && !productHasDerivedStockMarker(x));
        cart = base.slice(0, 4).map((p) => buildCartLine(p, 1));
        renderCart();
        r.total = Math.round(getCartTotal(cart) * 100) / 100;
        document.getElementById("splitFromCartBtn").click();
        for (let i = 0; i < 50 && document.getElementById("splitTicketOverlay").classList.contains("hidden"); i++) await sleep(100);
        const sel = document.getElementById("splitTicketModeSelect"); sel.value = "equal"; sel.dispatchEvent(new Event("change"));
        await sleep(300);
        apiSaveParkedReservation = async function () { await sleep(1500); return await origSave.apply(this, arguments); }; // cada guardado tarda 1,5 s
        const btn = document.getElementById("splitTicketConfirmBtn");
        btn.click();
        await sleep(500); btn.click(); await sleep(900); btn.click(); await sleep(900); btn.click(); // el cajero insiste mientras no ve cambios
        for (let i = 0; i < 200 && !document.getElementById("splitTicketOverlay").classList.contains("hidden"); i++) await sleep(200);
        await sleep(2500);
        apiSaveParkedReservation = origSave;
        const parts = parkedTickets.filter((t) => !t.paid && getTicketSplitMeta(t));
        r.partes = parts.length;
        r.suma = Math.round(parts.reduce((a, t) => a + getCartTotal(t.items || []), 0) * 100) / 100;
        r.nombres = parts.map((t) => t.name);
        for (const t of parts) { try { await apiDeleteParkedReservation(t); } catch (e) {} }
        for (let i = parkedTickets.length - 1; i >= 0; i--) if (getTicketSplitMeta(parkedTickets[i]) && !parkedTickets[i].paid) parkedTickets.splice(i, 1);
        saveParkedTicketsCache();
      } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
      finally {
        apiSaveParkedReservation = origSave; splitTpvEnabled = prevSplit;
        try { document.getElementById("splitTicketOverlay").classList.add("hidden"); } catch (e) {}
        try { cart = []; setCurrentParkedTicketIndex(null); renderCart(); } catch (e) {}
      }
      return r;
    });
    check("Dividir con el servidor lento y el cajero insistiendo (4 pulsaciones): quedan exactamente 2 partes", !split.error && split.partes === 2, split);
    check("... y las partes suman el total del ticket (ni de mas ni de menos)", !split.error && Math.abs((split.suma || 0) - (split.total || -1)) <= 0.03, split);

    // ---------- b) cobrar con la factura tardando: una sola factura aunque se pulse dos veces
    const pay = await win.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const r = { creaciones: 0 };
      const origCreate = createTicketInFacturaScripts;
      try {
        await setMesasInlineModeEnabled(false, { persist: false });
        await sleep(600);
        cart = []; renderCart(); closePostPayModal();
        const p = products.filter((x) => Number(x.price) >= 1 && Number(x.price) <= 15 && !x.variants && !isOfferPackProductById(getProductBaseId(x)) && !(getProductAddonsForProduct(x) || []).length && !productHasDerivedStockMarker(x))[4];
        const tile = Array.from(document.querySelectorAll(".product-tile")).find((t) => (t.textContent || "").includes(String(p.name || p.nombre || "").slice(0, 10)));
        tile.click(); await sleep(400);
        document.querySelector("#payBtn").click();
        for (let i = 0; i < 80 && document.getElementById("payOverlay").classList.contains("hidden"); i++) await sleep(100);
        const mo = document.getElementById("msgOverlay");
        if (mo && !mo.classList.contains("hidden") && /Sin stock suficiente/.test(mo.innerText)) { Array.from(mo.querySelectorAll("button")).find((x) => /Cobrar sin stock/i.test(x.textContent))?.click(); await sleep(1500); }
        { const ag = document.getElementById("agentButtonsOverlay"); if (ag && !ag.classList.contains("hidden")) { const b = ag.querySelector("button"); if (b) { b.click(); await sleep(600); } } }
        const cash = (payModalState.formas || []).find((f) => isCashPago({ codpago: f.codpago, descripcion: f.descripcion }));
        const inp = document.querySelector(`.pay-amount[data-codpago="${cash.codpago}"]`); inp.click();
        inp.value = String(Math.ceil(payModalState.totalCents / 100 / 5) * 5).replace(".", ","); inp.dispatchEvent(new Event("input", { bubbles: true })); await sleep(300);
        createTicketInFacturaScripts = async function () { r.creaciones++; await sleep(2500); return await origCreate.apply(this, arguments); }; // la factura tarda 2,5 s
        const save = document.getElementById("paySaveBtn");
        save.click(); save.click(); await sleep(250); save.click();
        let doc = "";
        for (let i = 0; i < 300; i++) { doc = String(document.getElementById("postPayDoc")?.textContent || ""); if (doc && doc !== "Procesando…" && doc !== "—") break; await sleep(100); }
        await sleep(2000);
        r.doc = doc;
      } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
      finally { createTicketInFacturaScripts = origCreate; try { closePostPayModal(); } catch (e) {} try { cart = []; renderCart(); } catch (e) {} }
      return r;
    });
    check("Cobrar con la factura tardando y pulsando Cobrar varias veces: se crea UNA sola factura", !pay.error && pay.creaciones === 1, pay);
    check("... y al terminar llega el numero real del ticket", !pay.error && !!pay.doc && pay.doc !== "Procesando…" && pay.doc !== "—", pay);
  } catch (e) {
    check("La prueba termina sin errores", false, String((e && e.message) || e).slice(0, 300));
  } finally {
    try { if (pid) require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch (e) {}
  }
  console.log(`\nRESULTADO: ${okN} OK, ${failN} FAIL`);
  process.exit(failN ? 1 : 0);
})();
