// run-encargos-orden-demo.js -- prueba MANUAL (no entra en npm test) del orden a mano de Encargos contra el servidor REAL de la demo:
// el servidor devuelve sortPos, move-customer-order coloca un encargo antes de otro del mismo dia sin tocar su numero del dia, y
// se deja todo como estaba. Mueve solo encargos de la demo (cambia su posicion, no sus datos). Perfil persistente con sesion ya iniciada.
// Uso: node tools/tests/run-encargos-orden-demo.js
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = 0, bad = 0, kill = () => {};
const check = (n, c, x) => { if (c) { ok++; console.log("[OK]  ", n); } else { bad++; console.log("[FAIL]", n, x === undefined ? "" : "-> " + JSON.stringify(x)); } };

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kill(); process.exit(1); }, 180000);
  try {
    const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), require("./test-store").P1), TPV_TEST_LABEL: "A" };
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
    await win.waitForFunction(() => typeof currentTerminal !== "undefined" && !!currentTerminal && !!window.TPV_ENCARGOS, null, { timeout: 60000 });
    await sleep(2500);
    const r = await win.evaluate(async () => {
      const E = window.TPV_ENCARGOS;
      const list = async () => (await E.call("list-customer-orders", { query: { status: "pendiente,recogido,cancelado,cerrado_sin_recoger", withLines: "1", limit: "500" } })).json?.data || [];
      const pos = (rows, day) => rows.filter((x) => x.dayKey === day).sort((a, b) => a.sortPos - b.sortPos || a.id - b.id).map((x) => x.id);
      const rows = await list();
      const byDay = {};
      rows.forEach((x) => (byDay[x.dayKey] ||= []).push(x));
      const day = Object.keys(byDay).find((k) => byDay[k].length >= 3);
      if (!day) return { skip: "la demo no tiene un dia con 3 encargos" };
      const before = pos(rows, day);
      const nosBefore = Object.fromEntries(rows.map((x) => [x.id, x.dayNo]));
      const last = before[before.length - 1], first = before[0];
      const m1 = await E.call("move-customer-order", { method: "POST", body: { orderId: last, beforeId: String(first), userName: "TEST orden", terminalId: String(currentTerminal.id) } });
      const rows2 = await list();
      const after = pos(rows2, day);
      // dejarlo como estaba: el que era primero va antes del que ahora es segundo... (se restaura recolocando cada uno en su sitio)
      for (let i = 0; i < before.length; i++) {
        await E.call("move-customer-order", { method: "POST", body: { orderId: before[i], beforeId: "", userName: "TEST orden", terminalId: String(currentTerminal.id) } });
      }
      const rows3 = await list();
      const restored = pos(rows3, day);
      return { day, n: before.length, hasSort: rows.every((x) => Number(x.sortPos) > 0), before, after, restored, m1: { ok: m1.ok, status: m1.status }, nosSame: rows2.every((x) => x.dayNo === nosBefore[x.id])};
    });
    console.log(JSON.stringify(r));
    if (r.skip) { console.log("OMITIDA:", r.skip); }
    else {
      check("el servidor real devuelve sortPos en todos los encargos", r.hasSort);
      check("mover el ultimo antes del primero: la peticion va bien", r.m1.ok, r.m1);
      check("...y queda el primero (los demas conservan el orden)", r.after[0] === r.before[r.before.length - 1] && r.after.slice(1).join() === r.before.slice(0, -1).join(), r);
      check("el numero del dia de ningun encargo cambia", r.nosSame);
      check("se restaura el orden original", r.restored.join() === r.before.join(), r);
    }
  } catch (e) { bad++; console.log("[FAIL] excepcion:", e && e.message); }
  finally { clearTimeout(hard); kill(); console.log(`\nRESULTADO: ${ok} OK, ${bad} FAIL`); process.exit(bad ? 1 : 0); }
})();
