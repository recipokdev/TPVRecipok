// run-cobro-mixto-demo.js -- cobros MIXTOS reales contra la demo, imitando el fallo de Los Argentinos (9-dic-2026):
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

    const formas = await A.win.evaluate(async () => (await fetchFormasPagoActivas()).map((f) => ({ cod: f.codpago, desc: f.descripcion, cash: isCashCodpago(f.codpago) })));
    const cashCod = (formas.find((f) => f.cash) || {}).cod;
    const nonCash = formas.filter((f) => !f.cash);
    const transFp = nonCash.find((f) => /transf/i.test(f.desc + f.cod)) || nonCash[0];
    const cardFp = nonCash.find((f) => f.cod !== (transFp || {}).cod && /tarj/i.test(f.desc + f.cod)) || nonCash.find((f) => f.cod !== (transFp || {}).cod) || transFp;
    console.log("Formas de pago de la demo:", JSON.stringify(formas));
    if (!cashCod || !transFp) throw new Error("La demo necesita una forma de efectivo y otra que no lo sea");
    console.log(`Se usan: efectivo=${cashCod}, «transferencia»=${transFp.cod}, «tarjeta»=${cardFp.cod}`);

    const idsCaja = () => A.win.evaluate(async () => {
      const f = await fetchApiResourceWithParams("facturaclientes", { "filter[idcaja]": getCajaIdSafe(), limit: 0 });
      return (Array.isArray(f) ? f : []).map((x) => Number(x.idfactura));
    });
    const findNewInvoice = async (before) => {
      const t0 = Date.now();
      while (Date.now() - t0 < 60000) {
        const nuevos = (await idsCaja()).filter((i) => !before.includes(i));
        if (nuevos.length) return nuevos.sort((x, y) => y - x)[0];
        await sleep(1500);
      }
      return null;
    };
    // lo que dice FS de una venta: factura + recibos (se espera a que los recibos sumen el total: se crean en segundo plano)
    const leerVenta = async (idf) => {
      let last = null;
      const t0 = Date.now();
      while (Date.now() - t0 < 45000) {
        last = await A.win.evaluate(async (idf) => {
          const f = await fetchApiResourceWithParams("facturaclientes", { "filter[idfactura]": idf, limit: 1 });
          const r = Array.isArray(f) ? f[0] : null;
          const rec = await fetchRecibosByFactura(idf);
          return { total: Number(r?.total), efectivo: Number(r?.tpv_efectivo || 0), cambio: Number(r?.tpv_cambio || 0), codigo: r?.codigo, recibos: (rec || []).map((x) => ({ cod: String(x.codpago).toUpperCase(), imp: Math.round(Number(x.importe) * 100) / 100 })) };
        }, idf);
        const suma = last.recibos.reduce((s, x) => s + x.imp, 0);
        if (last.recibos.length && near(suma, last.total)) break;
        await sleep(1500);
      }
      return last;
    };
    const imp = (v, cod) => (v.recibos.filter((x) => x.cod === String(cod).toUpperCase()).reduce((s, x) => s + x.imp, 0));
    const cuentas = (v) => v.recibos.reduce((m, x) => { m[x.cod] = (m[x.cod] || 0) + 1; return m; }, {});

    const val = (c) => A.win.evaluate((x) => document.querySelector(`.pay-amount[data-codpago="${x}"]`)?.value ?? null, c);
    const cambioTxt = () => A.win.evaluate(() => document.getElementById("payChangeBig")?.textContent || "");
    const typeInto = async (cod, text) => {
      await A.win.evaluate((x) => document.querySelector(`.pay-amount[data-codpago="${x}"]`).click(), cod);
      await sleep(150);
      for (const ch of text) { await A.win.click(`.pay-keypad [data-k="${ch === "," ? "." : ch}"]`); await sleep(140); }
    };
    const maxOn = (cod) => A.win.evaluate((x) => document.querySelector(`.pay-amount[data-codpago="${x}"]`).closest(".pay-method-row").querySelector(".pay-max").click(), cod);
    const bill = async (n) => { await A.win.click(`#payBills [data-k="bill:${n}"]`); await sleep(160); };

    // Venta de 20,85 € y modal de cobro abierto
    const abrirCobro = async (lineas = [{ unitGross: 20.85, qty: 1 }]) => {
      await A.win.evaluate(([pid, lineas]) => {
        cart = lineas.map((l) => {
          const line = buildCartLine(findProductByBaseId(pid), l.qty);
          setUnitGrossOverrideSmart(line, l.unitGross);
          return line;
        });
        renderCart();
      }, [pid, lineas]);
      await sleep(400);
      const total = await A.win.evaluate(() => getCartTotal(cart));
      await A.win.evaluate(() => document.querySelector("#payBtn")?.click());
      await A.win.waitForSelector("#payModal:not(.hidden), .pay-modal:not(.hidden)", { timeout: 8000 }).catch(() => {});
      await sleep(500);
      return total;
    };
    const confirmar = async () => {
      await A.win.evaluate(() => document.getElementById("paySaveBtn")?.click());
      const t0 = Date.now();
      while (Date.now() - t0 < 40000) {
        const st = await A.win.evaluate(() => {
          const ov = document.getElementById("msgOverlay");
          const msg = ov && !ov.classList.contains("hidden") ? (document.getElementById("msgText")?.textContent || "").slice(0, 160) : "";
          return { vacio: Array.isArray(cart) && cart.length === 0, msg };
        });
        if (st.vacio || st.msg) return st;
        await sleep(400);
      }
      return { timeout: true };
    };
    const vivo = () => A.win.evaluate(() => Object.fromEntries(Object.entries(cashSession.paymentsByMethod || {}).map(([k, v]) => [k, Number(v.count || 0)])));

    const base = await vivo();
    const ventas = [];
    // Cada caso: pasos sobre el modal, y lo que debe quedar guardado
    const casos = [
      { n: "A", titulo: "transferencia 10 y luego efectivo 11", pasos: async () => { await typeInto(transFp.cod, "10"); await typeInto(cashCod, "11"); },
        modal: { [transFp.cod]: "10" }, cambio: /0,15/, esp: { trans: 10, cash: 10.85, entregado: 11, cambio: 0.15 } },
      { n: "B", titulo: "efectivo 11 y luego transferencia 10", pasos: async () => { await typeInto(cashCod, "11"); await typeInto(transFp.cod, "10"); },
        modal: { [transFp.cod]: "10" }, cambio: /0,15/, esp: { trans: 10, cash: 10.85, entregado: 11, cambio: 0.15 } },
      { n: "C", titulo: "Máx en tarjeta y luego 5 de efectivo (la tarjeta puesta por el TPV baja sola)", pasos: async () => { await maxOn(cardFp.cod); await typeInto(cashCod, "5"); },
        modalRe: { [cardFp.cod]: /^15[.,]85$/ }, cambio: /0,00/, esp: { card: 15.85, cash: 5, entregado: 5, cambio: 0 } },
      { n: "D", titulo: "tarjeta 10,85 tecleada y billete rápido de 10", pasos: async () => { await typeInto(cardFp.cod, "10.85"); await bill(10); },
        modal: { [cardFp.cod]: "10.85" }, cambio: /0,00/, esp: { card: 10.85, cash: 10, entregado: 10, cambio: 0 } },
      { n: "E", titulo: "solo efectivo 50", pasos: async () => { await typeInto(cashCod, "50"); },
        cambio: /29,15/, esp: { cash: 20.85, entregado: 50, cambio: 29.15 } },
      // Total «como FacturaScripts»: 3 lineas al 10 % (2,50 + 1,85 + 0,112 kg a 12 €/kg). Sumando totales de linea redondeados daba 5,69; FS factura 5,70.
      { n: "F", titulo: "3 lineas al 10 % con producto al peso (el TPV antes daba 5,69 y FacturaScripts 5,70)", totalEsp: 5.7,
        lineas: [{ unitGross: 2.5, qty: 1 }, { unitGross: 1.85, qty: 1 }, { unitGross: 12, qty: 0.112 }],
        pasos: async () => { await typeInto(cashCod, "10"); },
        cambio: /4,30/, esp: { cash: 5.7, entregado: 10, cambio: 4.3 } },
    ];

    for (const c of casos) {
      console.log(`\n--- Caso ${c.n}: ${c.titulo} (ticket de ${c.totalEsp || 20.85} €)`);
      const before = await idsCaja();
      const totalEsp = c.totalEsp || 20.85;
      const total = await abrirCobro(c.lineas);
      check(`[${c.n}] El ticket vale ${totalEsp} €`, near(total, totalEsp), total);
      await c.pasos();
      await sleep(300);
      for (const [cod, v] of Object.entries(c.modal || {})) check(`[${c.n}] En el modal, ${cod} se queda en ${v} (no se recorta)`, (await val(cod)) === v, await val(cod));
      for (const [cod, re] of Object.entries(c.modalRe || {})) check(`[${c.n}] En el modal, ${cod} queda como esperado`, re.test(String(await val(cod))), await val(cod));
      check(`[${c.n}] El cambio que enseña el modal es el correcto`, c.cambio.test(await cambioTxt()), await cambioTxt());
      const r = await confirmar();
      check(`[${c.n}] El cobro termina sin aviso de error`, !r.timeout && !r.msg, JSON.stringify(r));
      await A.win.evaluate(() => window.__dismiss());
      const idf = await findNewInvoice(before);
      check(`[${c.n}] Se crea la factura`, !!idf);
      if (!idf) continue;
      const v = await leerVenta(idf);
      ventas.push({ c, idf, v });
      console.log(`    ${v.codigo}: total ${v.total}, tpv_efectivo ${v.efectivo}, tpv_cambio ${v.cambio}, recibos ${JSON.stringify(v.recibos)}`);
      check(`[${c.n}] La factura es de ${totalEsp} € (el total del TPV coincide con el de FacturaScripts)`, near(v.total, totalEsp), v.total);
      check(`[${c.n}] Los recibos suman el total de la factura`, near(v.recibos.reduce((s, x) => s + x.imp, 0), v.total), JSON.stringify(v.recibos));
      if (c.esp.trans != null) check(`[${c.n}] Recibo de ${transFp.cod} = ${c.esp.trans}`, near(imp(v, transFp.cod), c.esp.trans), imp(v, transFp.cod));
      if (c.esp.card != null) check(`[${c.n}] Recibo de ${cardFp.cod} = ${c.esp.card}`, near(imp(v, cardFp.cod), c.esp.card), imp(v, cardFp.cod));
      check(`[${c.n}] Recibo de efectivo = ${c.esp.cash}`, near(imp(v, cashCod), c.esp.cash), imp(v, cashCod));
      check(`[${c.n}] tpv_efectivo (lo entregado) = ${c.esp.entregado}`, near(v.efectivo, c.esp.entregado), v.efectivo);
      check(`[${c.n}] tpv_cambio = ${c.esp.cambio}`, near(v.cambio, c.esp.cambio), v.cambio);
    }

    // ---- contadores: el de este TPV en vivo, el del servidor y el del cierre
    await sleep(2500);
    const finalVivo = await vivo();
    const delta = {};
    for (const k of new Set([...Object.keys(base), ...Object.keys(finalVivo)])) delta[k.toUpperCase()] = (finalVivo[k] || 0) - (base[k] || 0);
    const esperadoCuentas = {};
    for (const x of ventas) for (const [k, n] of Object.entries(cuentas(x.v))) esperadoCuentas[k] = (esperadoCuentas[k] || 0) + n;
    console.log("\nCobros por forma de pago: contador en vivo del TPV (esta prueba) =", JSON.stringify(delta), "; recibos reales en FS =", JSON.stringify(esperadoCuentas));
    check("El contador en vivo del TPV cuenta los mismos cobros por forma de pago que los recibos reales de FacturaScripts", Object.keys(esperadoCuentas).every((k) => (delta[k] || 0) === esperadoCuentas[k]), `vivo ${JSON.stringify(delta)} / FS ${JSON.stringify(esperadoCuentas)}`);
    const cierre = await A.win.evaluate(async () => {
      const e = await runCashCloseSummaryComputation({ applyToUI: false });
      const m = {};
      for (const [k, v] of Object.entries((e?.session || cashSession).paymentsByMethod || {})) m[k.toUpperCase()] = { count: Number(v.count || 0), total: Number(v.total || 0) };
      return m;
    });
    const cierreSuma = Object.values(cierre).reduce((s, x) => s + x.count, 0);
    console.log("Resumen del cierre (toda la caja) =", JSON.stringify(cierre));
    check("El resumen del cierre de caja trae las formas de pago de las ventas de la prueba", Object.keys(esperadoCuentas).every((k) => cierre[k] && cierre[k].count >= esperadoCuentas[k]), JSON.stringify(cierre));
    const ev = await A.win.evaluate(() => window.__cobroEvents || []);
    console.log("Avisos «cobro» que el TPV mandó al servidor durante la prueba:", JSON.stringify(ev));
    check("Ninguna venta disparó los avisos de total/cambio/pagos que no cuadran", !ev.some((e) => /total-fs-distinto|cambio-incoherente|pagos-no-suman-total/.test(e.code)), JSON.stringify(ev));
    console.log(`(cobros contados en el resumen: ${cierreSuma})`);
  } catch (e) {
    failN++; console.log("[FAIL] error: " + (e && e.stack || e));
  } finally {
    clearTimeout(hard);
    kills.forEach((f) => f());
  }
  console.log(`\nRESULTADO: ${okN} OK, ${failN} FAIL`);
  process.exit(failN ? 1 : 0);
})();
