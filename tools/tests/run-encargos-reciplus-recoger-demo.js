// run-encargos-reciplus-recoger-demo.js -- prueba MANUAL (no entra en npm test): un pedido creado DIRECTAMENTE en FacturaScripts (como haria
// Reciplus), absorbido por el servidor real de la demo, se COBRA y se ENTREGA desde el TPV real igual que un encargo nacido en el TPV:
// el encargo pasa a RECOGIDO, el pedido de FS genera una factura y el total cuadra. Crea UNA factura real en la demo (linea marcada
// "[PRUEBA ENCARGOS]") y deja el encargo recogido. Perfil persistente con sesion ya iniciada y caja abierta, nunca PIN.
// Uso: node tools/tests/run-encargos-reciplus-recoger-demo.js
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = 0, bad = 0, kill = () => {};
const check = (n, c, x) => { if (c) { ok++; console.log("[OK]  ", n); } else { bad++; console.log("[FAIL]", n, x === undefined ? "" : "-> " + JSON.stringify(x)); } };

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kill(); process.exit(1); }, 300000);
  try {
    const store = require("./test-store");
    if (!store.IS_DEMO) throw new Error("Esta prueba solo corre sobre la demo.");
    const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), store.P1), TPV_TEST_LABEL: "A" };
    delete env.TPV_E2E; delete env.TPV_E2E_USER_DATA; delete env.TPV_MODE;
    const app = await electron.launch({ args: [ROOT], cwd: ROOT, env });
    const pid = app.process().pid;
    kill = () => { try { require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {} };
    let win = null; const t0 = Date.now();
    while (!win && Date.now() - t0 < 60000) {
      for (const w of app.windows()) { try { if (!w.url().includes("index.html")) continue; if (await w.evaluate(() => !!document.getElementById("cashHeaderBtn"))) { win = w; break; } } catch {} }
      if (!win) await sleep(500);
    }
    if (!win) throw new Error("sin ventana");
    await win.waitForFunction(() => typeof currentTerminal !== "undefined" && !!currentTerminal && !!window.TPV_ENCARGOS && typeof products !== "undefined" && products.length > 0, null, { timeout: 90000 });
    const info = await win.evaluate(async () => {
      window.ensurePrinterSelectedForPrint = async () => ""; window.openDrawerNow = async () => true;
      const real = window.buildFsLinesFromCart;
      window.buildFsLinesFromCart = (c) => real(c).map((l) => ({ ...l, descripcion: String(l.descripcion || "") + " [PRUEBA ENCARGOS]" }));
      if (typeof MESAS_INLINE_ACTIVE !== "undefined" && MESAS_INLINE_ACTIVE) { await setMesasInlineModeEnabled(false); await new Promise((r) => setTimeout(r, 1500)); }
      await window.TPV_CFG.set("ui.encargosEnabled", true); await window.TPV_CFG.set("ui.encargosNoveltySeen", true);
      await window.TPV_ENCARGOS.loadEnabled();
      cart = []; setCurrentParkedTicketIndex(null); renderCart();
      document.querySelectorAll(".simple-overlay:not(.hidden)").forEach((o) => o.classList.add("hidden")); document.body.classList.remove("modal-locked");
      return { caja: getCajaIdSafe(), admin: !!window.TPV_STATE.isAdmin, open: !!cashSession?.open };
    });
    console.log("estado:", JSON.stringify(info));
    check("la caja de este perfil esta abierta", info.open, info);
    await sleep(2000);

    // 1) el pedido nace en FS (no en el TPV) y el servidor lo absorbe
    const made = await win.evaluate(async () => {
      const E = window.TPV_ENCARGOS;
      await E.call("import-customer-orders", { method: "POST", body: {} }); // linea base si hace falta
      const cartA = [];
      for (const ref of ["Varios 4", "226"]) cartA.push(buildCartLine(products.find((x) => String(x.referencia) === ref), 2));
      const dd = (n) => String(n).padStart(2, "0"); const d = new Date();
      const c = await apiWrite("crearPedidoCliente", "POST", {
        codcliente: String(currentTerminal.codcliente || "1"), codserie: "S", numero2: `RKTEST-P-${Date.now().toString(36).toUpperCase()}`,
        observaciones: "TEST2TPV reciplus recoger: sin gluten", fecha: `${dd(d.getDate())}-${dd(d.getMonth() + 1)}-${d.getFullYear()}`,
        codalmacen: String(currentTerminal.codalmacen || ""), lineas: JSON.stringify(buildFsLinesFromCart(cartA)),
      }, { timeoutMs: 60000 });
      const doc = c?.doc || c?.data;
      const imp = await E.call("import-customer-orders", { method: "POST", body: {}, timeoutMs: 90000 });
      const list = (await E.call("list-customer-orders", { query: { status: "pendiente", withLines: "1", limit: "500" } })).json?.data || [];
      const o = list.find((x) => x.fsIdpedido === String(doc.idpedido));
      return { fs: { idpedido: String(doc.idpedido), codigo: doc.codigo, total: Number(doc.total) }, imported: imp.json?.data?.imported || [], orderId: o?.id, code: o?.orderCode, total: o?.total };
    });
    console.log("creado:", JSON.stringify(made));
    check("el servidor absorbe el pedido y lo deja como encargo RK-", made.orderId && /^RK-/.test(made.code), made);

    // 2) se abre en el TPV y se recoge y cobra con la ventana de cobro de siempre
    await win.evaluate(() => document.getElementById("encargosListBtn").click());
    await sleep(2000);
    await win.evaluate(() => document.querySelectorAll('#encListBody .enc-group.is-toggle[data-open="0"]').forEach((g) => g.click()));
    await sleep(500);
    const opened = await win.evaluate(() => { const r = [...document.querySelectorAll("#encListBody .enc-item")].find((x) => x.textContent.includes("TEST2TPV reciplus recoger")); if (r) r.click(); return !!r; });
    check("el encargo importado sale en la lista del TPV (con su nota)", opened);
    await sleep(1500);
    const chipBefore = await win.evaluate(() => document.getElementById("encDetChip")?.textContent || "");
    check("el detalle abre y esta pendiente de recoger", /falta|pendiente/i.test(chipBefore) || chipBefore !== "RECOGIDO", chipBefore);
    await win.evaluate(() => { window.__pick = window.TPV_ENCARGOS.pickupFlow(); });
    await win.waitForFunction(() => !document.getElementById("payOverlay").classList.contains("hidden"), null, { timeout: 40000 });
    check("se abre la ventana de cobro del resto", true);
    const totalTxt = String(made.total.toFixed(2)).replace(".", ",");
    await win.evaluate((t) => { const inp = document.querySelector('#payOverlay .pay-amount[data-codpago="CONT"]'); inp.value = t; inp.dispatchEvent(new Event("input", { bubbles: true })); }, totalTxt);
    await win.evaluate(() => document.getElementById("paySaveBtn").click());
    for (let i = 0; i < 80; i++) {
      const chip = await win.evaluate(() => document.getElementById("encDetChip")?.textContent || "");
      if (chip === "RECOGIDO") break;
      const q = await win.evaluate(() => (document.querySelector("#msgOverlay:not(.hidden)") ? document.getElementById("msgText").innerText.replace(/\s+/g, " ") : ""));
      if (/Entregar el encargo igualmente/i.test(q)) { console.log("   acepta entregar sin stock"); await win.evaluate(() => document.getElementById("msgOkBtn").click()); }
      await sleep(1000);
    }
    const chip = await win.evaluate(() => document.getElementById("encDetChip")?.textContent || "");
    check("el encargo importado queda RECOGIDO tras cobrarlo en el TPV", chip === "RECOGIDO", chip);

    // 3) servidor y FacturaScripts
    const after = await win.evaluate(async (m) => {
      const E = window.TPV_ENCARGOS;
      const o = (await E.call("get-customer-order", { query: { orderId: String(m.orderId) } })).json?.data || {};
      let fact = null;
      if (o.fsFacturaCodigo) { const r = await apiRead(`facturaclientes?filter[codigo]=${encodeURIComponent(o.fsFacturaCodigo)}`); fact = (Array.isArray(r) ? r : r?.data || [])[0] || null; }
      return { status: o.status, factura: o.fsFacturaCodigo || "", factTotal: fact ? Number(fact.total) : null, collected: o.collected };
    }, made);
    console.log("despues:", JSON.stringify(after));
    check("el servidor lo marca recogido y anota la factura", after.status === "recogido" && !!after.factura, after);
    check("la factura de FacturaScripts tiene el mismo total que el pedido de Reciplus", after.factTotal !== null && Math.abs(after.factTotal - made.fs.total) < 0.011, { f: after.factTotal, p: made.fs.total });
  } catch (e) { bad++; console.log("[FAIL] excepcion:", e && e.message); }
  finally { clearTimeout(hard); kill(); console.log(`\nRESULTADO: ${ok} OK, ${bad} FAIL`); process.exit(bad ? 1 : 0); }
})();
