// run-cashlogy-pay-flow.js -- prueba (bateria, nivel standard, sin demo ni red real) del cobro con el cajon automatico (Cashlogy) en un paso
// (peticion del jefe y de Confiteria Ochoa, 4-dic-2026):
//   * «Confirmar Pago» es el unico boton (ya no hay boton «Cashlogy» en la fila de efectivo) y esta APAGADO hasta que lo puesto entre todas
//     las formas de pago llega al total o lo supera -- esto ultimo para todos los clientes, con o sin cajon.
//   * Con el cajon conectado, al pulsarlo la maquina cobra SOLO la parte de efectivo (en un pago mixto, la tarjeta no pasa por la maquina)
//     y, si la cobra exacta, la venta se completa sola.
//   * En el carrito, «Cobrar» se parte en «Efectivo» (cobro rapido: la maquina cobra el total sin tocar nada mas) y «Tarjeta / otros».
// Incluye el fallo real de Ochoa del mismo dia: las filas de pago se reconstruian a mitad del cobro y el TPV daba la ventana por cerrada.
// La maquina es un doble. Uso: node tools/tests/run-cashlogy-pay-flow.js
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os"), https = require("https"), fs = require("fs");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let kill = () => {};

const DATA = {
  familias: [{ codfamilia: "PAST", descripcion: "Pastelería", tpv_show: true }],
  productos: [{ idproducto: 1, referencia: "R-55", descripcion: "Tarta", codfamilia: "PAST", codimpuesto: "IVA10", sevende: true, bloqueado: false, nostock: true, precio: 21.5, tpv_sort: 1 }],
  variantes: [{ idvariante: 10, idproducto: 1, referencia: "R-55", precio: 21.5 }],
  formapagos: [
    { codpago: "CONT", descripcion: "Efectivo", imprimir: true, activado: true },
    { codpago: "TARJETA", descripcion: "Tarjeta de crédito", imprimir: true, activado: true },
  ],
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
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kill(); try { server.close(); } catch {} process.exit(1); }, 190000);
  const out = {};
  try {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const mockBase = `https://127.0.0.1:${server.address().port}/demo/api/3`;
    const env = {
      ...process.env, TPV_E2E: "1", TPV_MODE: "demo", TPV_E2E_BACKGROUND: "1", TPV_E2E_REQUIRE_ONLINE: "0", TPV_E2E_ALLOW_WRITES: "0",
      TPV_E2E_BASE_URL: "https://127.0.0.1:9/demo/api/3", TPV_E2E_API_KEY: "", TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-cashlogy-flow-${Date.now()}`),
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

    // Preparacion: datos del servidor falso, maquina de mentira y ayudas para abrir la ventana de cobro y leer su estado.
    await win.evaluate(async (mockBase) => {
      window.RECIPOK_API = Object.assign(window.RECIPOK_API || {}, { baseUrl: mockBase, apiKey: "K-PRUEBA" });
      window.__ev = [];
      reportClientEvent = (cat, code) => { window.__ev.push(String(code)); };
      try { localStorage.removeItem(API_MISSING_RESOURCES_CACHE_KEY); } catch {}
      apiMissingResourcesSet = new Set(); apiMissingResourcesBaseUrl = ""; apiResourcesCacheSet = null; apiResourcesCacheBaseUrl = "";
      await loadDataFromApi({ refresh: true });

      const sleepP = (ms) => new Promise((r) => setTimeout(r, ms));
      const M = (window.__machine = { company: true, ready: true, mode: "exact", delay: 900, extra: 0, calls: [], last: null });
      window.TPV_CASHLOGY_PAYMENT = Object.assign({}, window.TPV_CASHLOGY_PAYMENT || {}, {
        isCashlogyAvailableForCompany: () => !!M.company,
        isCashlogyReady: async () => !!M.company && !!M.ready,
        chargeViaCashlogy: async (amount) => {
          M.calls.push(Math.round(amount * 100));
          await sleepP(M.delay);
          if (M.mode === "cancel") return null;
          M.last = { net: amount, given: Math.round((amount + M.extra) * 100) / 100, returned: M.extra, at: Date.now() };
          return amount;
        },
        getLastCharge: () => (M.last ? { ...M.last } : null),
      });

      const T = (window.__t = {});
      T.sleep = sleepP;
      T.reset = (patch) => { Object.assign(M, { company: true, ready: true, mode: "exact", delay: 900, extra: 0, calls: [], last: null }, patch || {}); window.__ev = []; };
      T.open = async (opts) => {
        document.getElementById("postPayOverlay")?.classList.add("hidden");
        payOverlay.classList.add("hidden");
        cart = [buildCartLine(products.find((p) => Number(p.id) === 10) || products[0], 1)];
        renderCart();
        T.total = Math.round(getCartTotal(cart) * 100);
        T.result = undefined;
        // openPayModal no termina hasta que la ventana se cierra: no se espera aqui.
        openPayModal(getCartTotal(cart), opts || {}).then((r) => { T.result = r; }).catch((e) => { T.result = { error: String(e) }; });
        for (let i = 0; i < 100; i++) { if (!payOverlay.classList.contains("hidden") && document.querySelector("#payMethodsList .pay-amount")) break; await sleepP(100); }
        await sleepP(250); // la consulta «¿esta listo el cajon?» al abrir
        return !payOverlay.classList.contains("hidden");
      };
      T.type = (cod, cents) => {
        const inp = document.querySelector(`#payMethodsList .pay-amount[data-codpago="${cod}"]`);
        inp.value = cents ? (cents / 100).toFixed(2) : "";
        inp.dispatchEvent(new Event("input", { bubbles: true }));
      };
      T.snap = () => ({
        open: !payOverlay.classList.contains("hidden"),
        disabled: !!paySaveBtn.disabled,
        label: String(paySaveBtn.textContent || "").replace(/\s+/g, " ").trim(),
        waiting: paySaveBtn.classList.contains("pay-btn-waiting"),
        frozen: payMethodsList.classList.contains("pay-frozen"),
        error: String(document.getElementById("payError")?.textContent || ""),
        manualVisible: !document.getElementById("payCashManualBtn").classList.contains("hidden"),
        cash: document.querySelector('#payMethodsList .pay-amount[data-codpago="CONT"]')?.value || "",
        rowButtons: document.querySelectorAll("#payMethodsList .pay-cashlogy").length,
        resolved: T.result !== undefined,
        result: T.result || null,
        calls: M.calls.slice(),
        events: window.__ev.slice(),
      });
      T.waitResolved = async (ms) => { const t = Date.now(); while (T.result === undefined && Date.now() - t < ms) await sleepP(100); return T.result !== undefined; };
    }, mockBase);

    // S0: cliente SIN cajon automatico. «Confirmar Pago» apagado hasta llegar al total; al confirmar, lo de siempre y la maquina no interviene.
    out.s0 = await win.evaluate(async () => {
      const T = window.__t; T.reset({ company: false });
      await T.open();
      const empty = T.snap();
      T.type("CONT", 1000); const short = T.snap();
      T.type("CONT", T.total); const exact = T.snap();
      T.type("CONT", T.total + 2000); const over = T.snap();
      T.type("CONT", 1000); T.type("TARJETA", T.total - 1000); const mixed = T.snap();
      paySaveBtn.click();
      await T.waitResolved(3000);
      return { total: T.total, empty, short, exact, over, mixed, end: T.snap() };
    });

    // S1: todo en efectivo desde la ventana. Durante el cobro se reconstruyen las filas (fallo real de Ochoa) y se intenta cancelar.
    out.s1 = await win.evaluate(async () => {
      const T = window.__t; T.reset();
      await T.open();
      T.type("CONT", T.total);
      const before = T.snap();
      paySaveBtn.click();
      await T.sleep(350);
      renderPayMethods(); // lo que hacia la comprobacion de conexion cada ~10 s con la ventana abierta
      const during = T.snap();
      payCancelBtn.click(); // no debe cerrar con la maquina cobrando
      await T.sleep(100);
      const afterCancelTry = T.snap();
      await T.waitResolved(4000);
      return { total: T.total, before, during, afterCancelTry, end: T.snap() };
    });

    // S2: pago mixto. 10 € en efectivo y el resto con tarjeta: la maquina cobra SOLO los 10 €.
    out.s2 = await win.evaluate(async () => {
      const T = window.__t; T.reset();
      await T.open();
      T.type("CONT", 1000); T.type("TARJETA", T.total - 1000);
      const before = T.snap();
      paySaveBtn.click();
      await T.waitResolved(4000);
      return { total: T.total, before, end: T.snap() };
    });

    // S3: efectivo tecleado de mas (billete) y el cliente mete 5 € de mas en la maquina: se pide solo el total y el ticket dice entregado/cambio.
    out.s3 = await win.evaluate(async () => {
      const T = window.__t; T.reset({ extra: 5 });
      await T.open();
      T.type("CONT", T.total + 2850);
      const before = T.snap();
      paySaveBtn.click();
      await T.waitResolved(4000);
      return { total: T.total, before, end: T.snap() };
    });

    // S4: cobro cancelado en la maquina. La ventana sigue abierta, sin venta; aparece «Cobrar el efectivo a mano»; reintentar funciona.
    out.s4 = await win.evaluate(async () => {
      const T = window.__t; T.reset({ mode: "cancel" });
      await T.open();
      T.type("CONT", T.total);
      const manualBefore = T.snap().manualVisible;
      paySaveBtn.click();
      await T.sleep(1500);
      const afterCancel = T.snap();
      window.__machine.mode = "exact";
      paySaveBtn.click();
      await T.waitResolved(4000);
      return { total: T.total, manualBefore, afterCancel, end: T.snap() };
    });

    // S5: tras un cobro fallido, «Cobrar el efectivo a mano»: se confirma sin volver a llamar a la maquina.
    out.s5 = await win.evaluate(async () => {
      const T = window.__t; T.reset({ mode: "cancel" });
      await T.open();
      T.type("CONT", T.total);
      paySaveBtn.click();
      await T.sleep(1500);
      window.__machine.mode = "exact";
      document.getElementById("payCashManualBtn").click();
      const manualOn = T.snap();
      paySaveBtn.click();
      await T.waitResolved(3000);
      return { total: T.total, manualOn, end: T.snap() };
    });

    // S6: boton «Efectivo» del carrito (cobro rapido): la maquina cobra el total sin pulsar nada mas.
    out.s6 = await win.evaluate(async () => {
      const T = window.__t; T.reset();
      await T.open({ quickCashlogy: true });
      await T.waitResolved(4000);
      return { total: T.total, end: T.snap() };
    });

    // S7: cobro rapido con el cajon desconectado en ese instante: NO se confirma nada solo.
    out.s7 = await win.evaluate(async () => {
      const T = window.__t; T.reset({ ready: false });
      await T.open({ quickCashlogy: true });
      await T.sleep(1200);
      return { total: T.total, end: T.snap() };
    });

    // S8: la ventana se cierra de verdad (a la fuerza) durante el cobro: se avisa y no se confirma ninguna venta.
    out.s8 = await win.evaluate(async () => {
      const T = window.__t; T.reset();
      await T.open();
      T.type("CONT", T.total);
      paySaveBtn.click();
      await T.sleep(350);
      payOverlay.classList.add("hidden");
      await T.sleep(1500);
      return { total: T.total, end: T.snap() };
    });

    // S9: carrito. Con el cajon listo «Cobrar» se parte en «Efectivo» y «Tarjeta / otros»; «Efectivo» pide el cobro rapido. Sin cajon, como siempre.
    out.s9 = await win.evaluate(async () => {
      const T = window.__t; T.reset();
      payOverlay.classList.add("hidden");
      document.getElementById("postPayOverlay")?.classList.add("hidden");
      payButtonNeedsAgentAssignment = () => false;
      confirmDespiteOtherDeviceDraft = async () => true;
      const seen = [];
      onPayButtonClick = (o) => { seen.push(o || null); };
      const grid = document.getElementById("cartActionGrid"), cashBtn = document.getElementById("payCashBtn"), btn = document.getElementById("payBtn");
      const look = () => ({ split: grid.classList.contains("cashlogy-split"), cashShown: getComputedStyle(cashBtn).display !== "none", payText: btn.textContent.trim(), cashText: cashBtn.textContent.trim() });
      refreshCashlogyReadyFlag(true); await T.sleep(300); updatePayButtonEnabledState();
      const on = look();
      await cashBtn.onclick(); await btn.onclick(); await T.sleep(100);
      window.__machine.ready = false;
      refreshCashlogyReadyFlag(true); await T.sleep(300);
      const offAlone = look(); // sin ningun repintado de por medio: el aviso de desconexion basta
      updatePayButtonEnabledState();
      const off = look();
      return { on, off, offAlone, seen };
    });
  } catch (e) {
    out.ERROR = String((e && e.message) || e).slice(0, 300);
  } finally {
    clearTimeout(hard);
    kill();
    try { server.close(); } catch {}
    console.log(JSON.stringify(out));
    const g = (o, k) => (o && o[k]) || {};
    const s0 = out.s0 || {}, s1 = out.s1 || {}, s2 = out.s2 || {}, s3 = out.s3 || {}, s4 = out.s4 || {}, s5 = out.s5 || {}, s6 = out.s6 || {}, s7 = out.s7 || {}, s8 = out.s8 || {}, s9 = out.s9 || {};
    const pagos = (s) => (g(s, "end").result && g(s, "end").result.pagos) || [];
    const pago = (s, cod) => pagos(s).find((p) => p.codpago === cod) || {};
    const c = (n) => Math.round(Number(n || 0) * 100);
    const eurTxt = (cents) => (cents / 100).toFixed(2).replace(".", ",");
    const renderer = fs.readFileSync(path.join(ROOT, "renderer.js"), "utf8");
    const styles = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
    const verdict = require("./battery/verdict.js").emitVerdict([
      ["La prueba terminó sin errores", !out.ERROR, out.ERROR || ""],
      // --- todos los clientes
      ["A1 «Confirmar Pago» APAGADO sin importes y con menos del total (10 € de un total mayor)", g(s0, "empty").disabled === true && g(s0, "short").disabled === true, JSON.stringify([g(s0, "empty"), g(s0, "short")])],
      ["A2 y ENCENDIDO con el total exacto, con más del total y con un mixto que suma el total", g(s0, "exact").disabled === false && g(s0, "over").disabled === false && g(s0, "mixed").disabled === false, JSON.stringify([g(s0, "exact").disabled, g(s0, "over").disabled, g(s0, "mixed").disabled])],
      ["A3 sin cajón automático el botón dice solo «Confirmar Pago», confirma como siempre (mixto con sus dos pagos) y la máquina no interviene", g(s0, "mixed").label === "Confirmar Pago" && g(s0, "end").resolved && pagos(s0).length === 2 && g(s0, "end").calls.length === 0, JSON.stringify(g(s0, "end"))],
      ["A4 ya no hay botón «Cashlogy» en la fila de efectivo (ni en la pantalla ni en el código ni en los estilos)", g(s1, "before").rowButtons === 0 && !/pay-cashlogy/.test(renderer) && !/\.pay-cashlogy/.test(styles), String(g(s1, "before").rowButtons)],
      // --- todo en efectivo desde la ventana
      ["B1 con el cajón conectado «Confirmar Pago» avisa de lo que cobrará la máquina («Cashlogy cobra <total>»)", g(s1, "before").label === `Confirmar Pago Cashlogy cobra ${eurTxt(s1.total)} €` || g(s1, "before").label.replace(/\s/g, "") === `ConfirmarPagoCashlogycobra${eurTxt(s1.total)}€`, g(s1, "before").label],
      ["B2 mientras la máquina cobra: botón en espera y apagado, importes bloqueados, y «Cancelar» NO cierra la ventana", g(s1, "during").waiting && g(s1, "during").disabled && g(s1, "during").frozen && /Esperando al Cashlogy/.test(g(s1, "during").label) && g(s1, "afterCancelTry").open === true && !g(s1, "afterCancelTry").resolved, JSON.stringify([g(s1, "during"), g(s1, "afterCancelTry").open])],
      ["B3 con las filas de pago reconstruidas a mitad del cobro (fallo real de Ochoa), la venta se completa SOLA: una llamada a la máquina por el total y un pago en efectivo por el total", g(s1, "end").resolved && g(s1, "end").calls.length === 1 && g(s1, "end").calls[0] === s1.total && pagos(s1).length === 1 && c(pago(s1, "CONT").importe) === s1.total, JSON.stringify(g(s1, "end"))],
      ["B4 se anota «cashlogy-confirmacion-automatica» y NO sale el aviso falso de «ventana cerrada»", g(s1, "end").events.includes("cashlogy-confirmacion-automatica") && !g(s1, "end").events.includes("cashlogy-cobro-sin-venta"), JSON.stringify(g(s1, "end").events)],
      // --- mixto
      ["C1 pago mixto (10 € efectivo + resto tarjeta): el botón dice «Cashlogy cobra 10,00 €»", /Cashlogy cobra 10,00/.test(g(s2, "before").label), g(s2, "before").label],
      ["C2 y la máquina cobra SOLO los 10 € (no el total del carrito); la venta se completa sola con los dos pagos: efectivo 10 € y tarjeta el resto", g(s2, "end").resolved && g(s2, "end").calls.length === 1 && g(s2, "end").calls[0] === 1000 && c(pago(s2, "CONT").importe) === 1000 && c(pago(s2, "TARJETA").importe) === s2.total - 1000, JSON.stringify(g(s2, "end"))],
      // --- efectivo de mas
      ["D1 con más efectivo tecleado que el total, a la máquina se le pide SOLO el total", /Cashlogy cobra/.test(g(s3, "before").label) && g(s3, "end").calls.length === 1 && g(s3, "end").calls[0] === s3.total, JSON.stringify([g(s3, "before").label, g(s3, "end").calls])],
      ["D2 y el ticket recoge lo que el cliente metió de verdad en la máquina: entregado total + 5 € y cambio 5 €", g(s3, "end").resolved && c(pago(s3, "CONT").entregado) === s3.total + 500 && c(pago(s3, "CONT").importe) === s3.total && c(g(s3, "end").result && g(s3, "end").result.cambio) === 500, JSON.stringify(g(s3, "end").result)],
      // --- cancelado / a mano
      ["E1 cobro cancelado en la máquina: la ventana sigue abierta, sin venta, con aviso, y aparece «Cobrar el efectivo a mano» (antes no estaba)", s4.manualBefore === false && g(s4, "afterCancel").open && !g(s4, "afterCancel").resolved && /no ha cobrado/.test(g(s4, "afterCancel").error) && g(s4, "afterCancel").manualVisible && g(s4, "afterCancel").disabled === false, JSON.stringify(g(s4, "afterCancel"))],
      ["E2 volver a pulsar «Confirmar Pago» reintenta en la máquina y completa la venta", g(s4, "end").resolved && g(s4, "end").calls.length === 2 && c(pago(s4, "CONT").importe) === s4.total, JSON.stringify(g(s4, "end"))],
      ["E3 «Cobrar el efectivo a mano»: el botón lo indica, se confirma SIN volver a llamar a la máquina y queda anotado (cashlogy-efectivo-a-mano)", /Efectivo a mano/.test(g(s5, "manualOn").label) && g(s5, "end").resolved && g(s5, "end").calls.length === 1 && g(s5, "end").events.includes("cashlogy-efectivo-a-mano") && c(pago(s5, "CONT").importe) === s5.total, JSON.stringify(g(s5, "end"))],
      // --- cobro rapido
      ["F1 cobro rápido (botón «Efectivo» del carrito): sin pulsar nada más la máquina cobra el total y la venta se completa sola", g(s6, "end").resolved && g(s6, "end").calls.length === 1 && g(s6, "end").calls[0] === s6.total && pagos(s6).length === 1 && c(pago(s6, "CONT").importe) === s6.total, JSON.stringify(g(s6, "end"))],
      ["F2 cobro rápido con el cajón desconectado en ese instante: NO se confirma nada solo; queda la ventana abierta con el importe puesto y un aviso", g(s7, "end").open && !g(s7, "end").resolved && g(s7, "end").calls.length === 0 && /no está conectado/.test(g(s7, "end").error) && c(String(g(s7, "end").cash).replace(",", ".")) === s7.total, JSON.stringify(g(s7, "end"))],
      // --- ventana cerrada de verdad
      ["G1 si la ventana de cobro SE CIERRA de verdad durante el cobro, se avisa (cashlogy-cobro-sin-venta) y no se confirma ninguna venta", g(s8, "end").events.includes("cashlogy-cobro-sin-venta") && !g(s8, "end").resolved && !g(s8, "end").events.includes("cashlogy-confirmacion-automatica"), JSON.stringify(g(s8, "end"))],
      // --- carrito
      ["H1 con el cajón listo, «Cobrar» se parte en «Efectivo» y «Tarjeta / otros»", g(s9, "on").split && g(s9, "on").cashShown && g(s9, "on").payText === "Tarjeta / otros" && g(s9, "on").cashText === "Efectivo", JSON.stringify(s9.on)],
      ["H2 «Efectivo» pide el cobro rápido y «Tarjeta / otros» abre el cobro normal", Array.isArray(s9.seen) && s9.seen.length === 2 && s9.seen[0] && s9.seen[0].quickCashlogy === true && !(s9.seen[1] && s9.seen[1].quickCashlogy), JSON.stringify(s9.seen)],
      ["H3 sin cajón (desconectado), vuelve el botón único «Cobrar» y «Efectivo» desaparece, en el mismo momento en que se desconecta", g(s9, "off").split === false && g(s9, "off").cashShown === false && g(s9, "off").payText === "Cobrar" && g(s9, "offAlone").split === false && g(s9, "offAlone").payText === "Cobrar", JSON.stringify([s9.offAlone, s9.off])],
      // --- guardas
      ["I1 la comprobación de conexión solo reconstruye las filas de pago si las formas de pago han CAMBIADO", /const sameFormas =\s*JSON\.stringify\(nextFormas\) === JSON\.stringify\(payModalState\.formas \|\| \[\]\);\s*if \(!sameFormas\) \{\s*payModalState\.formas = nextFormas;\s*renderPayMethods\(\);/.test(renderer.replace(/\r/g, ""))],
      ["I2 las empresas sin cajón automático confirman por el camino de siempre, sin ninguna espera", /if \(!cashlogyCompany\) return finishPay\(\);/.test(renderer)],
    ]);
    process.exit(verdict.fails ? 1 : 0);
  }
})();
