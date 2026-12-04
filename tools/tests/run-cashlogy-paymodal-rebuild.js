// run-cashlogy-paymodal-rebuild.js -- prueba (bateria, nivel standard, sin demo ni red real) de un fallo real de Confiteria Ochoa (4-dic-2026):
// el cajero pulsaba «Cashlogy» en la ventana de cobro, el cliente metia el dinero y, si tardaba mas de unos segundos, el TPV avisaba
// «se cobraron X € pero la ventana de cobro ya estaba cerrada y la venta no se ha completado» con la ventana ABIERTA, sin poner el importe
// ni confirmar la venta. Causa: la comprobacion de conexion (cada ~10 s) reconstruia las filas de pago de la ventana abierta y la fila que
// habia pulsado el cajero dejaba de estar en pantalla; el codigo lo tomaba por «ventana cerrada».
// Aqui la maquina es un doble (el cobro tarda 1,5 s y durante ese tiempo se reconstruyen las filas, como hace la comprobacion de conexion)
// y se comprueba que la venta se completa sola; y que SI se cierra la ventana de verdad, se avisa y no se confirma nada.
// Uso: node tools/tests/run-cashlogy-paymodal-rebuild.js
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os"), https = require("https"), fs = require("fs");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let kill = () => {};

const DATA = {
  familias: [{ codfamilia: "PAST", descripcion: "Pastelería", tpv_show: true }],
  productos: [{ idproducto: 1, referencia: "R-55", descripcion: "Croissant", codfamilia: "PAST", codimpuesto: "IVA10", sevende: true, bloqueado: false, nostock: true, precio: 1.5, tpv_sort: 1 }],
  variantes: [{ idvariante: 10, idproducto: 1, referencia: "R-55", precio: 1.5 }],
  formapagos: [{ codpago: "CONT", descripcion: "Efectivo", imprimir: true, activado: true }],
  impuestos: [{ codimpuesto: "IVA10", iva: 10 }],
  empresas: [{ idempresa: 1, nombre: "Pastelería de prueba" }],
};
const FIX = path.join(__dirname, "fixtures");
const server = https.createServer({ key: fs.readFileSync(path.join(FIX, "mock-api-test.key")), cert: fs.readFileSync(path.join(FIX, "mock-api-test.crt")) }, (req, res) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Token, Accept, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  const send = (code, body) => { res.writeHead(code, { ...cors, "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
  const resource = (req.url.split("?")[0].replace(/^\/demo\/api\/3\/?/, "").split("/")[0]) || "";
  if (req.method !== "GET") return send(405, { status: "error", message: "solo lectura" });
  if (!resource) return send(200, { resources: [...Object.keys(DATA), "tpvterminales", "stocks", "tpvagentes", "agentes", "productoimagenes", "series"] });
  return send(200, DATA[resource] || []);
});

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kill(); try { server.close(); } catch {} process.exit(1); }, 180000);
  const out = {};
  try {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const mockBase = `https://127.0.0.1:${server.address().port}/demo/api/3`;
    const env = {
      ...process.env, TPV_E2E: "1", TPV_MODE: "demo", TPV_E2E_BACKGROUND: "1", TPV_E2E_REQUIRE_ONLINE: "0", TPV_E2E_ALLOW_WRITES: "0",
      TPV_E2E_BASE_URL: "https://127.0.0.1:9/demo/api/3", TPV_E2E_API_KEY: "", TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-cashlogy-rebuild-${Date.now()}`),
    };
    const app = await electron.launch({ args: [ROOT, "--ignore-certificate-errors"], cwd: ROOT, env });
    const pid = app.process().pid;
    kill = () => { try { require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {} };
    let win = null; const t0 = Date.now();
    while (!win && Date.now() - t0 < 45000) {
      for (const w of app.windows()) { try { if (await w.evaluate(() => !!document.getElementById("cashHeaderBtn"))) { win = w; break; } } catch {} }
      if (!win) await sleep(300);
    }
    if (!win) throw new Error("No se encontro la ventana principal");
    await sleep(2000);

    await win.evaluate(async (mockBase) => {
      window.RECIPOK_API = Object.assign(window.RECIPOK_API || {}, { baseUrl: mockBase, apiKey: "K-PRUEBA" });
      window.__ev = [];
      reportClientEvent = (cat, code) => { window.__ev.push(String(code)); };
      try { localStorage.removeItem(API_MISSING_RESOURCES_CACHE_KEY); } catch {}
      apiMissingResourcesSet = new Set(); apiMissingResourcesBaseUrl = ""; apiResourcesCacheSet = null; apiResourcesCacheBaseUrl = "";
      await loadDataFromApi({ refresh: true });
    }, mockBase);

    // Una pasada completa: abre la ventana de cobro, pulsa «Cashlogy», reconstruye las filas a mitad de cobro y (opcional) cierra la ventana.
    const runCharge = (closeWindow) => win.evaluate(async (closeWindow) => {
      window.__ev = [];
      window.__saveClicks = 0;
      const sleepP = (ms) => new Promise((r) => setTimeout(r, ms));
      let needed = 0;
      window.TPV_CASHLOGY_PAYMENT = Object.assign({}, window.TPV_CASHLOGY_PAYMENT || {}, {
        isCashlogyReady: async () => true,
        chargeViaCashlogy: async (amount) => { needed = amount; window.__chargeAt = Date.now(); await sleepP(1500); return amount; },
        getLastCharge: () => ({ net: needed, given: needed, returned: 0 }),
      });
      cart = [buildCartLine(products.find((p) => Number(p.id) === 10) || products[0], 1)];
      renderCart();
      const total = getCartTotal(cart);
      // openPayModal no termina hasta que la ventana se cierra: no se espera, solo se comprueba que queda abierta.
      payOverlay.classList.add("hidden");
      openPayModal(total).catch(() => {});
      for (let i = 0; i < 100; i++) { if (!payOverlay.classList.contains("hidden") && document.querySelector("#payMethodsList .pay-amount")) break; await sleepP(100); }
      if (payOverlay.classList.contains("hidden")) return { error: "la ventana de cobro no se abrio" };
      paySaveBtn.onclick = () => { window.__saveClicks += 1; };
      let btn = null;
      for (let i = 0; i < 40; i++) { btn = document.querySelector("#payMethodsList .pay-cashlogy"); if (btn && btn.style.display !== "none") break; await sleepP(100); }
      if (!btn || btn.style.display === "none") return { error: "no aparece el boton Cashlogy" };
      btn.click();
      await sleepP(400);
      renderPayMethods(); // lo que hacia la comprobacion de conexion cada ~10 s con la ventana abierta
      const rebuiltButtons = document.querySelectorAll("#payMethodsList .pay-cashlogy").length;
      if (closeWindow) payOverlay.classList.add("hidden");
      await sleepP(1500 + 1500);
      const inp = document.querySelector('#payMethodsList .pay-amount[data-codpago="CONT"]');
      return { total, events: window.__ev.slice(), saves: window.__saveClicks, input: inp ? inp.value : null, state: payModalState.values?.CONT || "", cents: payModalState.cashlogyCents || 0, rebuiltButtons };
    }, closeWindow);

    out.keepOpen = await runCharge(false);
    out.closed = await runCharge(true);
  } catch (e) {
    out.ERROR = String((e && e.message) || e).slice(0, 300);
  } finally {
    clearTimeout(hard);
    kill();
    try { server.close(); } catch {}
    console.log(JSON.stringify(out));
    const k = out.keepOpen || {}, c = out.closed || {};
    const guard = fs.readFileSync(path.join(ROOT, "renderer.js"), "utf8");
    const verdict = require("./battery/verdict.js").emitVerdict([
      ["La prueba terminó sin errores", !out.ERROR && !k.error && !c.error, out.ERROR || k.error || c.error || ""],
      ["R1 con las filas de pago reconstruidas a mitad del cobro, el importe queda puesto en la caja de importe VIVA", k.input && Number(String(k.input).replace(",", ".")) === Number(k.total) && Number(k.state) === Number(k.total), JSON.stringify(k)],
      ["R1 y la venta se confirma sola (una vez) y se anota «cashlogy-confirmacion-automatica»", k.saves === 1 && (k.events || []).includes("cashlogy-confirmacion-automatica"), JSON.stringify(k)],
      ["R1 y NO sale el aviso falso de «ventana cerrada» (cashlogy-cobro-sin-venta)", !(k.events || []).includes("cashlogy-cobro-sin-venta"), JSON.stringify(k)],
      ["R2 si la ventana de cobro SE CIERRA de verdad durante el cobro, se avisa (cashlogy-cobro-sin-venta) y no se confirma ninguna venta", (c.events || []).includes("cashlogy-cobro-sin-venta") && c.saves === 0 && !(c.events || []).includes("cashlogy-confirmacion-automatica"), JSON.stringify(c)],
      ["R3 la comprobacion de conexion solo reconstruye las filas de pago si las formas de pago han CAMBIADO", /const sameFormas =\s*JSON\.stringify\(nextFormas\) === JSON\.stringify\(payModalState\.formas \|\| \[\]\);\s*if \(!sameFormas\) \{\s*payModalState\.formas = nextFormas;\s*renderPayMethods\(\);/.test(guard.replace(/\r/g, ""))],
      ["R3 el cobro con el cajon ya no mira si la fila vieja sigue en pantalla (solo si la ventana esta cerrada)", !/!payMethodsList\.contains\(row\) \|\| payOverlay\.classList\.contains\("hidden"\)/.test(guard)],
    ]);
    process.exit(verdict.fails ? 1 : 0);
  }
})();
