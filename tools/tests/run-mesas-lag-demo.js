// run-mesas-lag-demo.js -- MIDE (no prueba pass/fail estricto) si el Modo Mesas bloquea el TPV: bloqueos de pantalla (latido de 100 ms y tareas largas del
// navegador) en 3 situaciones de 75 s: TPV normal, Mesas «transacciones» y Mesas «mapa». Contra la demo, SIN vender ni escribir. Uso: node tools/tests/run-mesas-lag-demo.js
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os");
const { execSync } = require("child_process");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kills = [];
async function launch(dirName) {
  const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), dirName), TPV_TEST_LABEL: "LAG" };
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
const MEASURE = `(ms) => new Promise((resolve) => {
  const lags = []; const longs = []; let last = performance.now();
  const hb = setInterval(() => { const n = performance.now(); lags.push(Math.max(0, n - last - 100)); last = n; }, 100);
  let po = null; try { po = new PerformanceObserver((l) => { for (const e of l.getEntries()) longs.push(Math.round(e.duration)); }); po.observe({ entryTypes: ["longtask"] }); } catch {}
  const f0 = window.__fetchN || 0;
  setTimeout(() => { clearInterval(hb); try { po && po.disconnect(); } catch {} 
    const over = (t) => lags.filter((x) => x >= t).length;
    resolve({ samples: lags.length, lag200: over(200), lag500: over(500), lag1000: over(1000), maxLag: Math.round(Math.max(0, ...lags)), longtasks: longs.length, maxLong: Math.max(0, ...longs), sumLong: longs.reduce((a, b) => a + b, 0), fetches: (window.__fetchN || 0) - f0 });
  }, ms);
})`;
(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kills.forEach((f) => f()); process.exit(1); }, 420000);
  try {
    const w = await launch(require("./test-store").P1);
    await sleep(10000);
    await w.evaluate(() => { window.__fetchN = 0; const f = window.fetch; window.fetch = function (...a) { window.__fetchN++; return f.apply(this, a); }; });
    const run = async (name) => { const r = await w.evaluate(`(${MEASURE})(75000)`); console.log(name.padEnd(22), JSON.stringify(r)); };
    await run("TPV normal");
    await w.evaluate(async () => { await setMesasInlineModeEnabled(true, { persist: false }); setMesasInlineView("transacciones", { persist: false }); });
    await sleep(3000);
    await run("Mesas transacciones");
    await w.evaluate(() => { setMesasInlineView("mapa", { persist: false }); });
    await sleep(3000);
    await run("Mesas mapa");
    await w.evaluate(async () => { setMesasInlineView("diseno", { persist: false }); });
    await sleep(3000);
    await run("Mesas diseno");
    await w.evaluate(async () => { await setMesasInlineModeEnabled(false, { persist: false }); });
  } catch (e) { console.log("ERROR", String((e && e.message) || e).slice(0, 300)); }
  finally { clearTimeout(hard); kills.forEach((f) => f()); process.exit(0); }
})();
