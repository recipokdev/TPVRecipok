// run-encargos-grupos.js -- la lista de Encargos agrupa por dia como menus desplegables: abiertos por defecto hoy y los vencidos, plegados los demas,
// con contador; se pliegan/despliegan al pulsar su cabecera y buscando se despliega todo. Servidor FALSO en la pagina. Uso: node tools/tests/run-encargos-grupos.js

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
      TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-encgrupos-${Date.now()}`),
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
    win.on("console", (m) => { if (/ENCARGOS/.test(m.text())) console.log("CONSOLE:", m.text()); });
    await win.waitForFunction(() => !!window.TPV_ENCARGOS && !!window.TPV_CFG, null, { timeout: 30000 });

    await win.evaluate(async () => {
      const dk = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
      const mk = (id, created, pick, dayNo) => ({ id, orderCode: "ENC-" + id, orderLabel: "", dayKey: dk(created), dayNo, sortPos: dayNo, status: "pendiente", customerName: "Cliente " + id, customerPhone: "", notes: "",
        pickupAt: dk(pick) + " 10:00", total: 10, collected: 0, pending: 10, lines: [{ name: "Tarta", qty: 1, total: 10 }], version: 1, codcliente: "1" });
      // 1,2 recogen hoy; 3,4 mañana; 5 dentro de 3 dias; 6 venció ayer. Creados: 1-4 hoy, 5 y 6 ayer.
      window.__fake = { rows: [mk(1, 0, 0, 1), mk(2, 0, 0, 2), mk(3, 0, 1, 3), mk(4, 0, 1, 4), mk(5, -1, 3, 1), mk(6, -1, -1, 2)] };
      const realFetch = window.fetch.bind(window);
      window.fetch = async (url, init) => {
        const u = String(url);
        const m = u.match(/[?&]action=([a-z-]+)/);
        if (!m || !/customer-order/.test(m[1])) return realFetch(url, init);
        const qm = u.match(/[?&]q=([^&]*)/); const q = qm ? decodeURIComponent(qm[1]) : "";
        const rows = window.__fake.rows.filter((r) => !q || r.customerName.includes(q));
        return new Response(JSON.stringify({ ok: true, byTerminal: false, data: rows }), { status: 200, headers: { "Content-Type": "application/json" } });
      };
      await window.TPV_CFG.set("ui.encargosEnabled", true);
      await window.TPV_ENCARGOS.loadEnabled();
      window.TPV_ENCARGOS.init();
    });
    const groups = () => win.evaluate(() => [...document.querySelectorAll("#encListBody .enc-group")].map((g) => ({ t: g.textContent.replace(/\s+/g, " ").trim(), open: g.dataset.open })));
    const ids = () => win.evaluate(() => [...document.querySelectorAll("#encListBody .enc-item")].map((e) => e.dataset.id).join(","));
    await win.evaluate(() => window.TPV_ENCARGOS.openList());
    for (let i = 0; i < 60 && !(await ids()); i++) { await win.waitForTimeout(300); if (i % 12 === 11) await win.evaluate(async () => { await window.TPV_CFG.set("ui.encargosEnabled", true); await window.TPV_ENCARGOS.loadEnabled(); window.TPV_ENCARGOS.openList(); }); } // reintenta si la lista no llego a abrirse (arranque lento)

    let g = await groups();
    check("por recogida: hay 4 dias (vencido, hoy, mañana, dentro de 3 dias)", g.length === 4, g);
    check("vencido y hoy salen abiertos; mañana y el otro, plegados", g.map((x) => x.open).join("") === "1100", g);
    check("solo se ven los encargos de los dias abiertos (6 vencido, 1 y 2 hoy)", (await ids()) === "6,1,2", await ids());
    check("cada dia lleva su contador de encargos", g[2].t.includes("2 encargos") && g[0].t.includes("1 encargo") && !g[0].t.includes("1 encargos"), g);

    await win.evaluate(() => document.querySelector('#encListBody .enc-group[data-open="0"]').click());
    await win.waitForTimeout(300);
    check("pulsar la cabecera de «mañana» la despliega (3 y 4)", (await ids()) === "6,1,2,3,4", await ids());
    await win.evaluate(() => { const hs = [...document.querySelectorAll("#encListBody .enc-group")]; hs[1].click(); });
    await win.waitForTimeout(300);
    check("pulsar la cabecera de «hoy» la pliega", (await ids()) === "6,3,4", await ids());
    await win.evaluate(() => { const hs = [...document.querySelectorAll("#encListBody .enc-group")]; hs[1].click(); });
    await win.waitForTimeout(300);

    await win.evaluate(() => { document.getElementById("encListSearch").value = "Cliente"; document.getElementById("encListSearch").dispatchEvent(new Event("input")); });
    await win.waitForTimeout(1000);
    check("buscando se despliegan todos los dias", (await ids()) === "6,1,2,3,4,5", await ids());
    await win.evaluate(() => { document.getElementById("encListSearch").value = ""; document.getElementById("encListSearch").dispatchEvent(new Event("input")); });
    await win.waitForTimeout(1000);

    await win.evaluate(() => document.querySelector('#encListGroups button[data-group="creacion"]')?.click());
    await win.waitForTimeout(500);
    g = await groups();
    check("por creacion: solo se ve abierto el dia de hoy (1,2,3,4); ayer plegado", g.map((x) => x.open).join("") === "10" && (await ids()) === "1,2,3,4", [g, await ids()]);

    // cerrar y volver a abrir la lista: lo abierto/plegado a mano se reinicia a lo de por defecto
    await win.evaluate(() => { document.querySelector('#encListGroups button[data-group="recogida"]')?.click(); });
    await win.waitForTimeout(300);
    await win.evaluate(() => { const hs = [...document.querySelectorAll("#encListBody .enc-group")]; if (hs[2].dataset.open !== "1") hs[2].click(); }); // deja abierto «mañana» a mano
    await win.waitForTimeout(300);
    const abierto = await ids();
    await win.evaluate(() => { document.getElementById("encListCloseBtn").click(); });
    await win.waitForTimeout(300);
    await win.evaluate(() => window.TPV_ENCARGOS.openList());
    await win.waitForTimeout(900);
    check("al reabrir la lista, lo abierto a mano vuelve a lo de por defecto (6,1,2)", abierto === "6,1,2,3,4" && (await ids()) === "6,1,2", [abierto, await ids()]);
  } catch (e) {
    bad++;
    console.log("[FAIL] excepcion:", e && e.message);
  } finally {
    clearTimeout(hard);
    try { await Promise.race([app.close(), new Promise((r) => setTimeout(r, 4000))]); } catch {}
    console.log(`\nRESULTADO: ${ok} OK, ${bad} FAIL`);
    process.exit(bad ? 1 : 0);
  }
})();
