// run-encargos-resumen-dia.js -- «Resumen por día» dentro de Encargos (16-dic-2026, respuesta del jefe: «sí, también»): cuánto hay que preparar cada día
// con los encargos PENDIENTES (vencidos, hoy y próximos días), sumado por referencia, para planificar («¿cuántos pollos hago para el 24?»).
// Servidor FALSO en la página (lines con referencia). Uso: node tools/tests/run-encargos-resumen-dia.js [--shot=ruta.png]

const path = require("path");
const os = require("os");
const { _electron: electron } = require("playwright");

const root = path.join(__dirname, "..", "..");
const SHOT = (process.argv.find((a) => a.startsWith("--shot=")) || "").slice("--shot=".length);
let ok = 0, bad = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log(`[OK]   ${name}`); }
  else { bad++; console.log(`[FAIL] ${name}${extra !== undefined ? " -> " + JSON.stringify(extra) : ""}`); }
}

(async () => {
  const hard = setTimeout(() => { console.log("[FAIL] la prueba no termino a tiempo"); process.exit(1); }, 170000);
  const app = await electron.launch({
    args: [root],
    cwd: root,
    env: {
      ...process.env, TPV_E2E: "1", TPV_MODE: "demo", TPV_E2E_BACKGROUND: SHOT ? "0" : "1", TPV_E2E_REQUIRE_ONLINE: "0", TPV_E2E_ALLOW_WRITES: "0",
      TPV_E2E_BASE_URL: "https://plus.recipok.com/demo/api/3", TPV_E2E_API_KEY: "",
      TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-encdia-${Date.now()}`),
    },
  });
  try {
    let win = null;
    for (let i = 0; i < 60 && !win; i++) {
      for (const w of app.windows()) {
        if (await w.evaluate(() => !!document.getElementById("cashHeaderBtn")).catch(() => false)) { win = w; break; }
      }
      if (!win) await new Promise((r) => setTimeout(r, 1000));
    }
    check("la app carga", !!win);
    if (!win) throw new Error("sin ventana");
    await win.waitForFunction(() => !!window.TPV_ENCARGOS && !!window.TPV_CFG, null, { timeout: 30000 });

    await win.evaluate(async () => {
      const dk = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
      const L = (name, referencia, qty) => ({ name, referencia, qty, total: qty * 10 });
      const mk = (id, pick, hhmm, lines, st = "pendiente") => ({ id, orderCode: "ENC-" + id, orderLabel: "", dayKey: dk(0), dayNo: id, sortPos: id, pickPos: 0, status: st, customerName: "Cliente " + id, customerPhone: "", notes: "",
        pickupAt: dk(pick) + " " + hhmm, total: 10, collected: 0, pending: 10, lines, version: 1, codcliente: "1" });
      window.__fake = {
        calls: 0,
        rows: [
          mk(1, -1, "10:00", [L("Pollo asado", "POLLO", 1)]), // vencido
          mk(2, 0, "13:00", [L("Pollo asado", "POLLO", 2), L("Tarta", "", 1)]),
          mk(3, 0, "14:00", [L("Pollo asado", "pollo", 1.5), L("Patatas", "PAT", 2)]),
          mk(4, 1, "12:00", [L("Pollo asado", "POLLO", 4)]),
          mk(5, 3, "11:00", [L("Pollo asado", "POLLO", 10)]),
          mk(6, 3, "12:00", [L("Pollo asado", "POLLO", 5)]),
          mk(7, 0, "09:00", [L("Pollo asado", "POLLO", 99)], "recogido"), // no cuenta: ya recogido
        ],
      };
      window.__dk = dk;
      const realFetch = window.fetch.bind(window);
      window.fetch = async (url, init) => {
        const u = String(url);
        const m = u.match(/[?&]action=([a-z-]+)/);
        if (!m || !/customer-order/.test(m[1])) return realFetch(url, init);
        window.__fake.calls++;
        const get = (k) => { const x = u.match(new RegExp("[?&]" + k + "=([^&]*)")); return x ? decodeURIComponent(x[1]) : ""; };
        const st = get("status").split(",").filter(Boolean), from = get("from"), to = get("to");
        const rows = window.__fake.rows.filter((r) => (!st.length || st.includes(r.status)) && (!from || r.pickupAt.slice(0, 10) >= from) && (!to || r.pickupAt.slice(0, 10) <= to));
        return new Response(JSON.stringify({ ok: true, byTerminal: false, data: rows }), { status: 200, headers: { "Content-Type": "application/json" } });
      };
      window.ensurePrinterSelectedForPrint = async () => ""; // sin impresora: el html se queda en lastPrintHtml
      await window.TPV_CFG.set("ui.encargosEnabled", true);
      await window.TPV_ENCARGOS.loadEnabled();
      window.TPV_ENCARGOS.init();
    });
    const vis = (id) => win.evaluate((i) => { const e = document.getElementById(i); return !!e && !e.classList.contains("hidden") && e.getBoundingClientRect().width > 0; }, id);
    const strip = (h) => String(h || "").replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

    await win.evaluate(() => window.TPV_ENCARGOS.openList());
    for (let i = 0; i < 40 && !(await vis("encListDaySummaryBtn")); i++) await win.waitForTimeout(300);
    check("la lista de Encargos tiene el boton «Resumen por día»", await vis("encListDaySummaryBtn"));

    await win.waitForFunction(() => typeof getCurrentSlugForReservations === "function" && !!getCurrentSlugForReservations(), null, { timeout: 30000 });
    // Datos (sin abrir cuadro)
    const data = await win.evaluate(() => window.TPV_ENCARGOS.loadDaySummary().then((d) => ({ today: d.today, days: d.days.map((x) => ({ day: x.day, late: x.late, n: x.orders.length, products: x.products.map((p) => `${p.name}:${p.qty}`) })) })));
    const dk = (n) => win.evaluate((x) => window.__dk(x), n);
    check("cuatro dias con pendientes (vencido, hoy, mañana y dentro de 3 dias); el recogido no cuenta", data.days.length === 4 && data.days.map((d) => d.day).join(",") === [await dk(-1), await dk(0), await dk(1), await dk(3)].join(","), data.days.map((d) => d.day));
    check("el dia vencido va marcado como tal y los demas no", data.days[0].late === true && data.days.slice(1).every((d) => !d.late));
    check("hoy: pollo 3,5 (2 + 1,5 aunque la referencia venga en minusculas), patatas 2 y tarta sin referencia 1; 2 encargos", data.days[1].n === 2 && data.days[1].products.includes("Pollo asado:3.5") && data.days[1].products.includes("Patatas:2") && data.days[1].products.includes("Tarta:1"), data.days[1]);
    check("dentro de 3 dias: 2 encargos suman 15 pollos", data.days[3].n === 2 && data.days[3].products.join() === "Pollo asado:15", data.days[3]);
    check("los productos salen ordenados de mas a menos cantidad", data.days[1].products[0] === "Pollo asado:3.5", data.days[1].products);

    // El cuadro
    await win.evaluate(() => { document.getElementById("encListDaySummaryBtn").click(); });
    for (let i = 0; i < 40; i++) { if (await win.evaluate(() => !!document.querySelector(".parked-summary-dialog .parked-summary-products"))) break; await win.waitForTimeout(250); }
    const txt = await win.evaluate(() => document.getElementById("msgText")?.textContent.replace(/\s+/g, " ").trim() || "");
    check("el cuadro lleva «Vencido», «Hoy» y «Mañana» y el numero de encargos de cada dia", /Vencido · .* · 1 encargo\b/.test(txt) && /Hoy · .* · 2 encargos/.test(txt) && /Mañana · .* · 1 encargo\b/.test(txt), txt.slice(0, 400));
    check("y los productos de hoy: pollo x 3,5 · patatas x 2 · tarta x 1", /Pollo asado\s*x 3,5/.test(txt) && /Patatas\s*x 2/.test(txt) && /Tarta\s*x 1/.test(txt), txt.slice(0, 400));
    check("el que ya se recogio (99 pollos) no aparece", !/99/.test(txt));
    if (SHOT) { await win.waitForTimeout(400); await win.screenshot({ path: SHOT }); }

    // Imprimir (Aceptar = «🖨 Imprimir») y Cancelar no imprime
    const btnTxt = await win.evaluate(() => document.getElementById("msgOkBtn")?.textContent.trim());
    check("el boton de aceptar dice «Imprimir»", /Imprimir/.test(btnTxt), btnTxt);
    await win.evaluate(() => document.getElementById("msgOkBtn").click());
    let html = "";
    for (let i = 0; i < 25 && !html; i++) { html = await win.evaluate(() => window.TPV_ENCARGOS.getLastPrintHtml()); if (!html) await win.waitForTimeout(300); }
    const t = strip(html);
    check("el ticket impreso lleva el titulo, cada dia y «3,5 x Pollo asado» sin precios", /ENCARGOS POR DÍA/.test(t) && /HOY/.test(t) && /3,5 x Pollo asado/.test(t) && /15 x Pollo asado/.test(t) && !/€/.test(t), t.slice(0, 300));
    await win.evaluate(() => { window.TPV_ENCARGOS.state.lastPrintHtml = ""; document.getElementById("encListDaySummaryBtn").click(); });
    for (let i = 0; i < 40; i++) { if (await win.evaluate(() => !!document.querySelector(".parked-summary-dialog .parked-summary-products"))) break; await win.waitForTimeout(250); }
    await win.evaluate(() => document.getElementById("msgCancelBtn").click());
    await win.waitForTimeout(600);
    check("Cancelar cierra sin imprimir", (await win.evaluate(() => window.TPV_ENCARGOS.getLastPrintHtml())) === "");

    // Sin pendientes: aviso, sin cuadro
    await win.evaluate(() => { window.__fake.rows = []; });
    await win.evaluate(() => { document.getElementById("encListDaySummaryBtn").click(); });
    await win.waitForTimeout(1200);
    const toast = await win.evaluate(() => Array.from(document.querySelectorAll("#toastContainer .toast")).map((x) => x.textContent.replace(/\s+/g, " ").trim()).join(" | "));
    check("sin encargos pendientes avisa y no abre el cuadro", /No hay encargos pendientes/.test(toast) && !(await win.evaluate(() => !!document.querySelector(".parked-summary-dialog .parked-summary-products"))), toast);
  } catch (e) {
    bad++;
    console.log("[FAIL] error en la prueba:", String(e && e.message || e).slice(0, 300));
  } finally {
    clearTimeout(hard);
    try { const pid = app.process().pid; require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {}
    console.log(`RESULTADO: ${ok} OK, ${bad} FAIL`);
    process.exit(bad ? 1 : 0);
  }
})();
