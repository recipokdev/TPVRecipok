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
      const list = async () => (await E.call("list-customer-orders", { query: { status: "pendiente", withLines: "1", limit: "500" } })).json?.data || [];
      const me = { userName: "TEST orden", terminalId: String(currentTerminal.id) };
      const out = {};
      for (const by of ["creation", "pickup"]) {
        const grp = (x) => (by === "pickup" ? String(x.pickupAt).slice(0, 10) : x.dayKey);
        const col = by === "pickup" ? "pickPos" : "sortPos";
        const rows = await list();
        const byDay = {};
        rows.forEach((x) => (byDay[grp(x)] ||= []).push(x));
        const day = Object.keys(byDay).find((k) => byDay[k].length >= 3);
        if (!day) { out[by] = { skip: "no hay un dia con 3 encargos pendientes" }; continue; }
        const snap = Object.fromEntries(rows.map((x) => [x.id, { pos: x[col], nos: x.dayNo, ver: x.version, pickupAt: x.pickupAt }]));
        const ids = (rs) => rs.filter((x) => grp(x) === day).sort((a, c) => (by === "pickup" ? (a.pickPos > 0 ? 0 : 1) - (c.pickPos > 0 ? 0 : 1) || a.pickPos - c.pickPos || a.pickupAt.localeCompare(c.pickupAt) || a.dayNo - c.dayNo || a.id - c.id : a.sortPos - c.sortPos || a.id - c.id)).map((x) => x.id);
        const before = ids(rows);
        const last = before[before.length - 1], first = before[0];
        const m = await E.call("move-customer-order", { method: "POST", body: { orderId: last, beforeId: String(first), by, ...me } });
        const rows2 = await list();
        const after = ids(rows2);
        // restaurar: los valores de posicion originales (la API solo reordena: se recoloca cada uno al final, en el orden original, y despues se comprueba)
        for (const id of before) await E.call("move-customer-order", { method: "POST", body: { orderId: id, beforeId: "", by, ...me } });
        const rows3 = await list();
        out[by] = { day, n: before.length, before, after, restored: ids(rows3), ok: m.ok, hasCol: rows.every((x) => typeof x[col] === "number"),
          nosSame: rows2.every((x) => x.dayNo === snap[x.id].nos && x.version === snap[x.id].ver), pickupSame: rows3.every((x) => x.pickupAt === snap[x.id].pickupAt) };
      }
      return out;
    });
    console.log(JSON.stringify(r));
    for (const by of ["creation", "pickup"]) {
      const x = r[by];
      if (x.skip) { console.log("OMITIDA " + by + ":", x.skip); continue; }
      check(by + ": el servidor real devuelve la posicion de cada encargo", x.hasCol);
      check(by + ": mover el ultimo antes del primero va bien y lo deja primero", x.ok && x.after[0] === x.before[x.before.length - 1] && x.after.slice(1).join() === x.before.slice(0, -1).join(), x);
      check(by + ": ni el numero del dia ni la version de ningun encargo cambian", x.nosSame);
      check(by + ": se restaura el orden original", x.restored.join() === x.before.join(), x);
    }
  } catch (e) { bad++; console.log("[FAIL] excepcion:", e && e.message); }
  finally { clearTimeout(hard); kill(); console.log(`\nRESULTADO: ${ok} OK, ${bad} FAIL`); process.exit(bad ? 1 : 0); }
})();
