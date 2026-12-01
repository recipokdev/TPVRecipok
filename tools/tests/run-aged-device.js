// Equipo ENVEJECIDO: el TPV no se vuelve lento con las semanas de uso.
// Caso real (Lumi, 1-dic-2026): el TPV guardaba cada 10 s, en cada accion y en cada aviso de otro terminal, un registro interno que nunca se limpiaba y que nadie leia, y lo reescribia
// entero por cada aparcado: con semanas de uso (~16.000 claves, 600 KB) cada refresco dejaba el TPV bloqueado ~1,8 s en un PC rapido (~7 s en uno 4 veces mas lento).
// Esta prueba simula un equipo con meses de uso (registro viejo enorme, 5.000 pedidos borrados, historial de cobrados, 62 pedidos en la lista) y comprueba:
//   - que un ciclo de refresco (sincronizar la lista + guardar la copia local) tarda poco, tambien con la CPU 4 veces mas lenta;
//   - que lo guardado en el equipo NO crece sin limite al pasar miles de pedidos por el TPV.
// Abre el TPV en un perfil nuevo y aislado (no toca la demo ni ninguna tienda). Uso: node tools/tests/run-aged-device.js
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = process.env.TPV_ROOT ? path.resolve(process.env.TPV_ROOT) : path.join(__dirname, "..", "..");
const { _electron: electron } = require("playwright");

let okN = 0;
let failN = 0;
function check(name, cond, extra) {
  if (cond) { okN++; console.log("[OK]   " + name); }
  else { failN++; console.log("[FAIL] " + name + (extra !== undefined ? " -> " + (typeof extra === "string" ? extra : JSON.stringify(extra)) : "")); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Presupuestos (ms): amplios a proposito (hoy ~40 ms), para cazar un coste que CRECE y no el ruido de la maquina.
const BUDGET_CYCLE_MS = 150;
const BUDGET_CYCLE_SLOW_MS = 600; // con la CPU 4 veces mas lenta
const BUDGET_STORAGE_KB = 3000;   // todo lo guardado de aparcados en el equipo
const BUDGET_GROWTH_KB = 400;     // crecimiento tras pasar 3.000 pedidos mas

(async () => {
  const userData = path.join(os.tmpdir(), `tpvrecipok-aged-${Date.now()}`);
  fs.mkdirSync(userData, { recursive: true });
  const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: userData, TPV_RUN_BACKGROUND: "1" };
  for (const k of ["TPV_E2E", "TPV_E2E_USER_DATA", "TPV_MODE", "ELECTRON_RUN_AS_NODE"]) delete env[k];
  let app = null;
  let pid = 0;
  try {
    app = await electron.launch({ args: [ROOT], cwd: ROOT, env });
    pid = app.process().pid;
    let win = null;
    const t0 = Date.now();
    while (!win && Date.now() - t0 < 60000) {
      for (const w of app.windows()) {
        try { if (w.url().includes("index.html") && (await w.evaluate(() => typeof saveParkedTicketsCache === "function"))) { win = w; break; } } catch (e) {}
      }
      if (!win) await sleep(400);
    }
    check("El TPV arranca y expone el guardado de aparcados", !!win);
    if (!win) throw new Error("sin ventana");
    await sleep(3000);

    // ---- 1) un equipo con meses de uso
    const prep = await win.evaluate(async () => {
      const r = {};
      try { await setMesasInlineModeEnabled(true, { persist: false }); } catch (e) { r.sinMesas = String(e && e.message || e).slice(0, 80); }
      const slug = String(getCurrentSlugForReservations() || "default");
      // registro de modos de una version anterior (lo que se acumulaba): 16.000 claves
      const reg = {}; for (let i = 0; i < 16000; i++) reg[`mesas|${slug}|80|${1790000000000 + i}`] = "mesas";
      localStorage.setItem(`${PARKED_MODE_REGISTRY_KEY}::${slug}`, JSON.stringify(reg));
      // 5.000 pedidos borrados (el tope de la lista) y el historial de cobrados
      saveParkedPaidTombstones(Array.from({ length: 5000 }, (_, i) => `mesas|${slug}|80|${1780000000000 + i}`));
      r.tombstones = loadParkedPaidTombstones().length;
      r.mesasActivo = !!MESAS_INLINE_ACTIVE;
      r.slug = slug;
      return r;
    });
    check("Se prepara un equipo envejecido (registro viejo de 16.000 claves y 5.000 pedidos borrados)", prep.tombstones === 5000, prep);

    // ---- 2) un ciclo de refresco con la lista de una tienda con muchas cuentas (62: 6 abiertas y 56 cobradas), a velocidad normal y con la CPU 4 veces mas lenta
    const cycle = () => win.evaluate(() => {
      const slug = String(getCurrentSlugForReservations() || "default");
      const mesas = !!MESAS_INLINE_ACTIVE;
      const mk = (i, paid) => ({
        slug, codalmacen: "ALG", cajaId: "80", ticketId: String(1800000000000 + i), ticketName: `Ticket #${5900 + i}`, ticketDisplayNo: 5900 + i, obs: "", clientName: "Cliente", codcliente: "1", total: 6,
        items: Array.from({ length: 4 + (i % 6) }, (_, k) => ({ _lineId: `L${i}-${k}`, id: 100 + k, baseProductId: 100 + k, name: `Producto ${k}`, descripcion: `Producto ${k}`, qty: 1, price: 1.5, taxRate: 10, imageUrl: "https://plus.recipok.com/x/MyFiles/2026/11/191.png?myft=0123456789abcdef0123456789abcdef01234567" })),
        terminalId: "1", terminalName: "Terminal 1", userName: "x", closingInProgress: false, paid: !!paid, paidAt: paid ? new Date().toISOString() : null, fs: null,
        createdAt: new Date(Date.now() - i * 60000).toISOString(), updatedAt: new Date(Date.now() - i * 30000).toISOString(),
        parkingMode: mesas ? "mesas" : "tpv", modoMesas: mesas ? 1 : 0, modeMesas: mesas ? 1 : 0,
        mesaUid: mesas ? `s1::m${(i % 12) + 1}` : null, mesaRoomId: mesas ? "s1" : null, mesaTableId: mesas ? `m${(i % 12) + 1}` : null, mesaTableName: mesas ? `M${(i % 12) + 1}` : null, mesaAlerts: [],
      });
      const list = Array.from({ length: 62 }, (_, i) => mk(i, i >= 6));
      const ms = [];
      for (let n = 0; n < 6; n++) {
        const a = performance.now();
        syncParkedTicketsFromRemote(list);
        saveParkedTicketsCache();
        ms.push(performance.now() - a);
      }
      ms.sort((x, y) => x - y);
      return { mediana: Math.round(ms[3] * 10) / 10, max: Math.round(ms[5] * 10) / 10, pedidos: parkedTickets.length };
    });
    const normal = await cycle();
    check(`Un refresco de la lista (62 cuentas) en un equipo envejecido tarda menos de ${BUDGET_CYCLE_MS} ms`, normal.mediana < BUDGET_CYCLE_MS, normal);
    const cdp = await win.context().newCDPSession(win);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const slow = await cycle();
    check(`... y menos de ${BUDGET_CYCLE_SLOW_MS} ms con la CPU 4 veces mas lenta (un PC modesto)`, slow.mediana < BUDGET_CYCLE_SLOW_MS, slow);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });

    // ---- 3) lo guardado no crece sin limite: pasan 3.000 pedidos mas por el TPV (se guardan, se cobran, se borran)
    const growth = await win.evaluate(() => {
      const sizeKB = () => { let n = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && /parked/i.test(k)) n += (k.length + String(localStorage.getItem(k) || "").length); } return Math.round(n / 1024); };
      const slug = String(getCurrentSlugForReservations() || "default");
      const mesas = !!MESAS_INLINE_ACTIVE;
      saveParkedTicketsCache(); // fuerza la limpieza de arranque del registro viejo
      const antes = sizeKB();
      for (let i = 0; i < 3000; i++) {
        const t = { id: 1810000000000 + i, slug, cajaId: "80", createdAt: new Date(), updatedAt: new Date(), items: [{ _lineId: `G${i}`, id: 1, name: "x", qty: 1, price: 1 }], total: 1, name: `G${i}`, paid: false, parkingMode: mesas ? "mesas" : "tpv", modoMesas: mesas ? 1 : 0, mesaUid: mesas ? "s1::m1" : null };
        parkedTickets = [t];
        saveParkedTicketsCache();
      }
      const despues = sizeKB();
      return { antesKB: antes, despuesKB: despues, crecimientoKB: despues - antes };
    });
    check(`Todo lo guardado de aparcados en el equipo se queda por debajo de ${BUDGET_STORAGE_KB} KB (el registro viejo de 600 KB se borra)`, growth.antesKB < BUDGET_STORAGE_KB, growth);
    check(`Tras pasar 3.000 pedidos mas por el TPV lo guardado crece menos de ${BUDGET_GROWTH_KB} KB (no hay nada que crezca sin limite)`, growth.crecimientoKB < BUDGET_GROWTH_KB, growth);
  } catch (e) {
    check("La prueba termina sin errores", false, String((e && e.message) || e).slice(0, 300));
  } finally {
    try { if (pid) require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch (e) {}
    try { fs.rmSync(userData, { recursive: true, force: true }); } catch (e) {}
  }
  console.log(`\nRESULTADO: ${okN} OK, ${failN} FAIL`);
  process.exit(failN ? 1 : 0);
})();
