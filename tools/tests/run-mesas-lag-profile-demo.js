// run-mesas-lag-profile-demo.js -- como run-mesas-lag-demo.js pero con la CPU frenada (simula un PC lento) y un perfil de CPU: muestra QUE funciones gastan
// tiempo en Modo Mesas (mapa) en reposo y al cambiar de vista. Contra la demo, SIN vender ni escribir. Uso: node tools/tests/run-mesas-lag-profile-demo.js [--rate=6]
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os");
const { execSync } = require("child_process");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RATE = Number((process.argv.find((x) => x.startsWith("--rate=")) || "--rate=6").slice(7)) || 6;
const kills = [];
async function launch(dirName) {
  const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), dirName), TPV_TEST_LABEL: "LAGP" };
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
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kills.forEach((f) => f()); process.exit(1); }, 300000);
  try {
    const w = await launch(require("./test-store").P1);
    await sleep(10000);
    const cdp = await w.context().newCDPSession(w);
    await cdp.send("Profiler.enable");
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: RATE });
    await w.evaluate(async () => { await setMesasInlineModeEnabled(true, { persist: false }); setMesasInlineView("mapa", { persist: false }); });
    await sleep(4000);
    await w.evaluate(() => { window.__lags = []; let last = performance.now(); window.__hb = setInterval(() => { const n = performance.now(); window.__lags.push(Math.max(0, n - last - 100)); last = n; }, 100); });
    await cdp.send("Profiler.setSamplingInterval", { interval: 500 });
    await cdp.send("Profiler.start");
    const views = ["mapa", "transacciones", "mapa", "diseno", "mapa", "transacciones"];
    const t0 = Date.now();
    let i = 0;
    while (Date.now() - t0 < 60000) { await w.evaluate((v) => setMesasInlineView(v, { persist: false }), views[i++ % views.length]); await sleep(2500); }
    const { profile } = await cdp.send("Profiler.stop");
    const lag = await w.evaluate(() => { clearInterval(window.__hb); const l = window.__lags; const o = (t) => l.filter((x) => x >= t).length; return { n: l.length, l200: o(200), l500: o(500), l1000: o(1000), max: Math.round(Math.max(0, ...l)) }; });
    console.log("CPU x" + RATE + " 60 s cambiando de vista (mapa/transacciones/diseno):", JSON.stringify(lag));
    const self = new Map(); const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    const dt = profile.timeDeltas; for (let k = 0; k < profile.samples.length; k++) { const n = byId.get(profile.samples[k]); const key = `${n.callFrame.functionName || "(anon)"} ${String(n.callFrame.url).split("/").slice(-2).join("/")}:${n.callFrame.lineNumber + 1}`; self.set(key, (self.get(key) || 0) + (dt[k] || 0)); }
    const tot = [...self.values()].reduce((a, b) => a + b, 0);
    console.log("Top por tiempo propio (ms de CPU frenada):");
    [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).forEach(([k, v]) => console.log(String(Math.round(v / 1000)).padStart(7), k.slice(0, 110)));
    console.log("total muestreado ms:", Math.round(tot / 1000));
  } catch (e) { console.log("ERROR", String((e && e.message) || e).slice(0, 300)); }
  finally { clearTimeout(hard); kills.forEach((f) => f()); process.exit(0); }
})();
