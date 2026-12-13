// run-cobro-contador-otro-equipo-demo.js -- prueba contra la DEMO (solo LEE facturas; no vende nada): el aviso «cierre-formas-distintas» (contador local de cobros por forma
// de pago frente al servidor) no debe salir cuando OTRO equipo esta vendiendo en la misma caja y el servidor lleva mas cobros que el local (dos TPV fisicos sobre el mismo
// terminal: Asador el Gallo, 74 avisos en un domingo), pero SI debe seguir saliendo si no hay otros equipos o si el local lleva MAS que el servidor.
// Se simula el desfase tocando el contador local tras un calculo (como si el otro equipo hubiera vendido) y recalculando el resumen de caja.
// Perfil persistente de run-two-tpv.js (sesion iniciada, caja abierta; nunca PIN). Uso: node tools/tests/run-cobro-contador-otro-equipo-demo.js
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
  const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), dirName), TPV_TEST_LABEL: "CONT2" };
  delete env.TPV_E2E; delete env.TPV_E2E_USER_DATA; delete env.TPV_MODE;
  const app = await electron.launch({ args: [ROOT], cwd: ROOT, env });
  const pid = app.process().pid;
  kills.push(() => { try { execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {} });
  let win = null; const t0 = Date.now();
  while (!win && Date.now() - t0 < 60000) {
    for (const w of app.windows()) { try { if (!w.url().includes("index.html")) continue; if (await w.evaluate(() => !!document.getElementById("cashHeaderBtn"))) { win = w; break; } } catch {} }
    if (!win) await sleep(500);
  }
  return win;
}

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kills.forEach((f) => f()); process.exit(1); }, 240000);
  try {
    const w = await launch(require("./test-store").P1);
    await sleep(8000);
    const est = await w.evaluate(async () => {
      window.__ev = [];
      window.reportClientEvent = function (cat, code, msg) { try { window.__ev.push(cat + ":" + code + ":" + String(msg || "").slice(0, 100)); } catch {} };
      await runCashCloseSummaryComputation({ applyToUI: false }); // deja el contador local al dia con el servidor y lo marca como sincronizado
      const codes = Object.values(cashSession.paymentsByMethod || {}).filter((m) => Number(m.count) >= 2).map((m) => m.code);
      return { login: hasActiveLoginSession(), caja: !!cashSession?.open, code: codes[0] || null, count: codes[0] ? cashSession.paymentsByMethod[codes[0]].count : 0 };
    });
    if (!est.login || !est.caja || !est.code) throw new Error("Falta sesion/caja o cobros en la caja de la demo: " + JSON.stringify(est));

    // helper: pone el contador local de la forma de pago a (servidor + delta), fija si hay otros equipos y recalcula; devuelve los avisos emitidos
    const caso = (otros, delta) => w.evaluate(async ({ code, otros, delta }) => {
      const realHas = hasOtherLiveMachinesRecently, realMulti = isMultiTerminalCompany;
      try {
        hasOtherLiveMachinesRecently = () => otros; isMultiTerminalCompany = () => false;
        await runCashCloseSummaryComputation({ applyToUI: false }); // alinea con el servidor
        const server = cashSession.paymentsByMethod[code].count;
        cashSession.paymentsByMethod[code].count = server + delta; // local desfasado
        window.__ev = [];
        await runCashCloseSummaryComputation({ applyToUI: false });
        return { server, local: server + delta, eventos: window.__ev.filter((e) => /cierre-formas-distintas/.test(e)), despues: cashSession.paymentsByMethod[code].count };
      } finally { hasOtherLiveMachinesRecently = realHas; isMultiTerminalCompany = realMulti; }
    }, { code: est.code, otros, delta });

    const a = await caso(true, -1);
    check("Otro equipo vivo y el servidor lleva 1 cobro mas que el local: NO se avisa", a.eventos.length === 0, a);
    check("... y el contador local se alinea con el servidor igualmente", a.despues === a.server, a);
    const a2 = await caso(true, -2);
    check("Otro equipo vivo y el servidor lleva 2 cobros mas: NO se avisa", a2.eventos.length === 0, a2);
    const b = await caso(false, -1);
    check("Sin otros equipos y el servidor lleva 1 cobro mas: SI se avisa (anomalia real)", b.eventos.length === 1, b);
    const c = await caso(true, +1);
    check("Con otro equipo vivo pero el local lleva 1 cobro MAS que el servidor: SI se avisa", c.eventos.length === 1, c);
    const d = await caso(false, 0);
    check("Sin desfase no se avisa nunca", d.eventos.length === 0, d);
  } catch (e) {
    check("La prueba termina sin errores", false, String((e && e.message) || e).slice(0, 300));
  } finally {
    console.log(`\nRESULTADO: ${okN} OK, ${failN} FAIL`);
    clearTimeout(hard);
    kills.forEach((f) => f());
    process.exit(failN ? 1 : 0);
  }
})();
