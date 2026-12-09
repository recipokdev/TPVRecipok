// run-print-repair-ui.js -- el aviso «La impresión de Windows está parada» y el boton «Reparar» de Opciones, con la app real (modo E2E:
// la reparacion esta simulada en preload, no toca el servicio de Windows ni pide permisos). Sin red de por medio: solo carga la app.
// Uso: node tools/tests/run-print-repair-ui.js
const path = require("path");
const os = require("os");
const { _electron: electron } = require("playwright");

const root = path.join(__dirname, "..", "..");
let ok = 0, bad = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log(`[OK]   ${name}`); }
  else { bad++; console.log(`[FAIL] ${name}${extra !== undefined ? " -> " + JSON.stringify(extra) : ""}`); }
}

(async () => {
  const hard = setTimeout(() => { console.log("[FAIL] la prueba no termino a tiempo"); process.exit(1); }, 150000);
  const app = await electron.launch({
    args: [root],
    cwd: root,
    env: {
      ...process.env, TPV_E2E: "1", TPV_MODE: "demo", TPV_E2E_BACKGROUND: "1", TPV_E2E_REQUIRE_ONLINE: "0", TPV_E2E_ALLOW_WRITES: "0",
      TPV_E2E_BASE_URL: "https://plus.recipok.com/demo/api/3", TPV_E2E_API_KEY: "",
      TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-printrepair-${Date.now()}`),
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
    await win.waitForFunction(() => typeof window.__tpvPrintLog === "function" && typeof window.repairPrintService === "function", null, { timeout: 30000 });

    // 1) servicio parado -> pregunta
    await win.evaluate(() => window.__tpvPrintLog({ code: "print-queue-stuck", kind: "ticket", printer: "TEST", reasons: "servicio-de-impresion-stopped", jobs: 0 }));
    await win.waitForTimeout(400);
    const ask = await win.evaluate(() => ({
      visible: !document.getElementById("msgOverlay").classList.contains("hidden"),
      title: document.getElementById("msgTitle").textContent,
      ok: document.getElementById("msgOkBtn").textContent,
      cancel: !document.getElementById("msgCancelBtn").classList.contains("hidden"),
    }));
    check("servicio parado: sale la pregunta con «Reparar ahora» y «Cancelar»", ask.visible && /parada/i.test(ask.title) && ask.ok === "Reparar ahora" && ask.cancel, ask);

    // 2) «Reparar ahora» -> repara y avisa
    await win.evaluate(() => document.getElementById("msgOkBtn").click());
    await win.waitForTimeout(900);
    const after = await win.evaluate(() => ({
      closed: document.getElementById("msgOverlay").classList.contains("hidden"),
      toasts: [...document.querySelectorAll("#toastContainer .toast")].map((t) => t.textContent.replace(/\s+/g, " ").trim()),
    }));
    check("tras «Reparar ahora» se cierra la pregunta y avisa «Impresión reparada»", after.closed && after.toasts.some((t) => /Impresión reparada/.test(t)), after);

    // 3) no insiste: segundo aviso a los pocos segundos no vuelve a preguntar
    await win.evaluate(() => window.__tpvPrintLog({ code: "print-queue-stuck", kind: "ticket", printer: "TEST", reasons: "servicio-de-impresion-stopped", jobs: 0 }));
    await win.waitForTimeout(300);
    const again = await win.evaluate(() => !document.getElementById("msgOverlay").classList.contains("hidden"));
    check("no vuelve a preguntar hasta pasados 10 minutos", again === false);

    // 4) otro motivo (trabajos atascados) -> solo el aviso de siempre, sin pregunta
    await win.evaluate(() => { window.__printQueueToastAt = 0; });
    await win.evaluate(() => window.__tpvPrintLog({ code: "print-queue-stuck", kind: "ticket", printer: "TEST", reasons: "trabajos-parados-2", jobs: 2 }));
    await win.waitForTimeout(300);
    const other = await win.evaluate(() => !document.getElementById("msgOverlay").classList.contains("hidden"));
    check("trabajos atascados (servicio en marcha): no se abre la pregunta de reparar", other === false);

    // 5) boton de Opciones
    const btn = await win.evaluate(() => { const b = document.getElementById("optionsRepairPrintBtn"); return !!b && /Reparar/.test(b.textContent); });
    check("Opciones tiene el boton «Reparar»", btn);
    await win.evaluate(() => { window.__repairCalls = 0; const f = window.TPV_PRINT.repairPrintService; });
    await win.evaluate(() => document.getElementById("optionsRepairPrintBtn").click());
    await win.waitForTimeout(700);
    const t2 = await win.evaluate(() => [...document.querySelectorAll("#toastContainer .toast")].map((t) => t.textContent.replace(/\s+/g, " ").trim()));
    check("el boton de Opciones repara y avisa", t2.some((t) => /Impresión reparada/.test(t)), t2);
  } catch (e) {
    check("la prueba se ejecuta entera", false, String(e && e.message || e));
  } finally {
    clearTimeout(hard);
    try { await Promise.race([app.close(), new Promise((r) => setTimeout(r, 8000))]); } catch {}
  }
  console.log(`\nRESULTADO: ${ok} OK, ${bad} FAIL`);
  process.exit(bad ? 1 : 0);
})();
