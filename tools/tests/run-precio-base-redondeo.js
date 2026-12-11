// run-precio-base-redondeo.js -- un ticket con un producto cuyo precio con IVA no es exacto (1,075 + 21 % = 1,30075) no debe enseñar un «Descuento -0,01»
// fantasma (aparcados de Asador, 11-dic-2026): el total base salia 22,81 y el final 22,80. Usa el perfil de pruebas del TPV; no cobra ni escribe nada.
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
(async () => {
  const store = require("./test-store");
  const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), store.P1), TPV_TEST_LABEL: "A" };
  delete env.TPV_E2E; delete env.TPV_E2E_USER_DATA; delete env.TPV_MODE;
  const app = await electron.launch({ args: [ROOT], cwd: ROOT, env });
  const pid = app.process().pid;
  let win = null; const t0 = Date.now();
  while (!win && Date.now() - t0 < 60000) { for (const w of app.windows()) { try { if (w.url().includes("index.html") && await w.evaluate(() => !!document.getElementById("cashHeaderBtn"))) { win = w; break; } } catch {} } if (!win) await new Promise((r) => setTimeout(r, 500)); }
  await new Promise((r) => setTimeout(r, 6000));
  const r = await win.evaluate(() => {
    const mk = (net, rate, gross) => ({ qty: 1, price: net, grossPrice: gross, taxRate: rate, codimpuesto: rate === 21 ? "IVA21" : "IVA10", addons: [], name: "x" });
    const items = [mk(10, 10, 11), mk(3.6363636363636, 10, 4), mk(4.5454545454545, 10, 5), mk(1.3636363636364, 10, 1.5), mk(1.075, 21, 1.30075)];
    const sum = (k) => Math.round(items.reduce((s, it) => s + getCartLinePricing(it)[k], 0) * 100) / 100;
    const sm = parkedGetDiscountSummary(items);
    return { base: sum("baseLineTotal"), final: sum("lineTotal"), cartTotal: getCartTotal(items), summary: sm };
  });
  console.log(JSON.stringify(r));
  const ok = r.base === r.final && r.summary.hasDiscount === false && r.cartTotal === 22.8;
  console.log(ok ? "[OK]   sin descuento fantasma: base y final iguales (22,80)" : "[FAIL] base/final distintos");
  console.log(`\nRESULTADO: ${ok ? 1 : 0} OK, ${ok ? 0 : 1} FAIL`);
  try { require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {}
  process.exit(ok ? 0 : 1);
})();
