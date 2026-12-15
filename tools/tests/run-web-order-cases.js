// run-web-order-cases.js -- herramienta MANUAL (no esta en la bateria): monta distintos CASOS de pedidos web + aparcados (con/sin pedidos web, entregados o no,
// aparcados cobrados o no, otra tienda...) en el TPV real, saca una captura de cada uno y apunta lo que se ve (botones, contadores, filas, insignias, Resumen).
// Datos de ejemplo y FacturaScripts falso local. Uso: node tools/tests/run-web-order-cases.js [carpeta]
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os"), https = require("https"), fs = require("fs");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = path.resolve(process.argv[2] || path.join(os.tmpdir(), "capturas-entregado"));
fs.mkdirSync(OUT, { recursive: true });
let kill = () => {};
const W = require(path.join(ROOT, "js", "tpv", "summary-web-orders.js"));
const TODAY = W.todayIso();
const dmy = (iso) => iso.split("-").reverse().join("-");
const LINES = {
  101: [{ referencia: "POLLO", descripcion: "Pollo asado", cantidad: 2 }, { referencia: "PAT", descripcion: "Patatas fritas", cantidad: 1 }, { referencia: "ENV", descripcion: "Gastos de envío", cantidad: 1 }],
  102: [{ referencia: "POLLO", descripcion: "Pollo asado", cantidad: 1 }, { referencia: "CROQ", descripcion: "Croquetas (ración)", cantidad: 2 }],
  103: [{ referencia: "POLLO", descripcion: "Pollo asado", cantidad: 3 }],
};
const ALL_FACT = [
  { idfactura: 103, codigo: "FAC103", observaciones: "Pedido web #1043", nombrecliente: "Maria del Carmen Rodriguez de la Fuente y Hermanos Sociedad Limitada", fecha: dmy(TODAY), hora: "13:20:00", total: 28.5 },
  { idfactura: 102, codigo: "FAC102", observaciones: "Pedido web #1042", nombrecliente: "Cliente de ejemplo B", fecha: dmy(TODAY), hora: "13:05:00", total: 19.4 },
  { idfactura: 101, codigo: "FAC101", observaciones: "Pedido web #1041", nombrecliente: "Cliente de ejemplo A", fecha: dmy(TODAY), hora: "12:40:00", total: 27.5 },
];
const ACTIVE = new Set();
const FIX = path.join(__dirname, "fixtures");
const server = https.createServer({ key: fs.readFileSync(path.join(FIX, "mock-api-test.key")), cert: fs.readFileSync(path.join(FIX, "mock-api-test.crt")) }, (req, res) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Token, Accept, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  const send = (code, body) => { res.writeHead(code, { ...cors, "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
  const u = new URL(req.url, "https://x");
  const resource = (u.pathname.replace(/^\/demo\/api\/3\/?/, "").split("/")[0]) || "";
  if (req.method !== "GET") return send(405, { status: "error" });
  if (!resource) return send(200, { resources: ["familias", "productos", "variantes", "facturaclientes", "lineafacturaclientes", "tpvterminales", "stocks", "tpvagentes", "impuestos", "empresas"] });
  if (resource === "facturaclientes") { const like = u.searchParams.get("filter[observaciones_like]"); return send(200, ALL_FACT.filter((f) => ACTIVE.has(f.idfactura)).filter((f) => !like || f.observaciones.toLowerCase().includes(like.toLowerCase()))); }
  if (resource === "lineafacturaclientes") { const id = Number(u.searchParams.get("filter[idfactura]") || 0); return send(200, (LINES[id] || []).map((l, i) => ({ idlinea: id * 10 + i, idfactura: id, ...l }))); }
  if (resource === "impuestos") return send(200, [{ codimpuesto: "IVA10", iva: 10 }]);
  if (resource === "empresas") return send(200, [{ idempresa: 1, nombre: "Asador de ejemplo" }]);
  return send(200, []);
});

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kill(); try { server.close(); } catch {} process.exit(1); }, 280000);
  let app = null;
  const report = [];
  try {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const mockBase = `https://127.0.0.1:${server.address().port}/demo/api/3`;
    const env = { ...process.env, TPV_E2E: "1", TPV_MODE: "demo", TPV_E2E_BACKGROUND: "1", TPV_E2E_REQUIRE_ONLINE: "0", TPV_E2E_ALLOW_WRITES: "0",
      TPV_E2E_BASE_URL: "https://127.0.0.1:9/demo/api/3", TPV_E2E_API_KEY: "", TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-cases-${Date.now()}`) };
    app = await electron.launch({ args: [ROOT, "--ignore-certificate-errors"], cwd: ROOT, env });
    const pid = app.process().pid;
    kill = () => { try { require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {} };
    let win = null; const t0 = Date.now();
    while (!win && Date.now() - t0 < 45000) {
      for (const w of app.windows()) { try { if (await w.evaluate(() => !!document.getElementById("cashHeaderBtn"))) { win = w; break; } } catch {} }
      if (!win) await sleep(300);
    }
    if (!win) throw new Error("No se encontro la ventana principal");
    await sleep(2000);
    await win.setViewportSize({ width: 1280, height: 860 }).catch(() => {});
    await win.evaluate(([mockBase, dark]) => {
      window.__DARK = dark;
      window.RECIPOK_API = Object.assign(window.RECIPOK_API || {}, { baseUrl: mockBase, apiKey: "K-PRUEBA" });
      reportClientEvent = () => {};
      if (window.__DARK) applyThemeMode("dark", { persist: false });
      getCurrentSlugForReservations = () => "demo";
      try { localStorage.removeItem(API_MISSING_RESOURCES_CACHE_KEY); } catch {}
      apiMissingResourcesSet = new Set(); apiMissingResourcesBaseUrl = ""; apiResourcesCacheSet = null; apiResourcesCacheBaseUrl = "";
      window.__srv = { items: [] };
      const orig = fetchWithTimeout;
      fetchWithTimeout = async (url, opts, t) => {
        const u = String(url);
        const json = (code, body) => new Response(JSON.stringify(body), { status: code, headers: { "Content-Type": "application/json" } });
        if (u.includes("action=list-web-orders-delivered")) return json(200, { ok: true, data: window.__srv.items.slice() });
        if (u.includes("action=set-web-order-delivered")) {
          const b = JSON.parse(opts.body);
          const i = window.__srv.items.findIndex((x) => x.idfactura === b.idfactura);
          if (b.delivered && i < 0) window.__srv.items.push({ idfactura: b.idfactura, orderNum: b.orderNum, deliveredAt: new Date().toISOString(), terminalName: "Mostrador", user: "Ana" });
          if (!b.delivered && i >= 0) window.__srv.items.splice(i, 1);
          return json(200, { ok: true, data: { items: window.__srv.items.slice() } });
        }
        return orig(url, opts, t);
      };
      setInterval(() => { try { TPV_STATE.offline = false; } catch {} }, 100);
      try { startParkedModalAutoSync = () => {}; } catch {}
    }, [mockBase, process.env.DARK === "1"]);

    const shotModal = async (name, sel) => {
      const box = await win.evaluate((s) => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }, sel);
      if (!box) return;
      const pad = 12;
      await win.screenshot({ path: path.join(OUT, name), clip: { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: box.width + pad * 2, height: box.height + pad * 2 } });
    };
    const LIST = "#parkedTicketsOverlay .parked-modal, #parkedTicketsOverlay > div";
    const observe = () => win.evaluate(() => ({
      botones: Array.from(document.querySelectorAll("#parkedFilterTabs button")).filter((b) => !b.classList.contains("hidden")).map((b) => b.textContent.trim().replace(/\s+/g, " ") + (b.classList.contains("is-active") ? " *" : "")),
      subvistas: Array.from(document.querySelectorAll("#parkedWebSubWrap [data-web-sub]")).map((b) => b.textContent.trim() + (b.classList.contains("is-active") ? " *" : "")),
      webDestacado: document.getElementById("parkedFilterWeb")?.classList.contains("has-pending") || false,
      filasWeb: Array.from(document.querySelectorAll("#parkedTicketsList .parked-web-order")).map((d) => ({
        pedido: (d.querySelector(".pt-title")?.textContent || "").replace(/\s+/g, " ").trim(),
        boton: d.querySelector(".parked-web-deliver-btn")?.textContent.trim(),
      })),
      aparcados: Array.from(document.querySelectorAll("#parkedTicketsList .parked-ticket-item:not(.parked-web-order)")).map((d) => (d.querySelector(".pt-title")?.textContent || "").replace(/\s+/g, " ").trim()),
      vacio: document.querySelector("#parkedTicketsList .parked-ticket-empty")?.textContent.trim() || "",
    }));
    const observeSummary = () => win.evaluate(async () => {
      document.querySelectorAll(".parked-summary-dialog").forEach((d) => d.remove());
      document.getElementById("parkedSummaryBtn")?.click();
      for (let i = 0; i < 80 && !document.querySelector(".parked-summary-dialog"); i++) await new Promise((r) => setTimeout(r, 100));
      await new Promise((r) => setTimeout(r, 300));
      const tabs = Array.from(document.querySelectorAll(".parked-summary-dialog [data-summary-tab]")).map((b) => b.textContent.trim() + (b.classList.contains("is-active") ? " *" : ""));
      const sec = {};
      document.querySelectorAll(".parked-summary-dialog [data-summary-section]").forEach((s) => { sec[s.getAttribute("data-summary-section")] = s.textContent.replace(/\s+/g, " ").trim().slice(0, 260); });
      return { tabs, secciones: sec };
    });
    const closeSummary = () => win.evaluate(() => { try { document.getElementById("msgCancelBtn")?.click(); document.getElementById("msgOkBtn")?.click(); } catch {} document.querySelectorAll(".parked-summary-dialog").forEach((d) => d.remove()); });

    const now = Date.now();
    const tk = (id, no, paid, total, items) => ({ id, ticketId: id, name: `Ticket #${no}`, displayNo: no, ticketDisplayNo: no, paid, total, clientName: "Cliente", createdAt: now - no * 600000, updatedAt: now, items: items.map(([referencia, n, qty]) => ({ referencia, name: n, qty })) });
    const PARKED_MIX = [
      tk("T1", 1, false, 16.5, [["POLLO", "Pollo asado", 1], ["REFR", "Refresco", 2]]),
      tk("T2", 2, false, 13, [["POLLO", "Pollo asado", 1], ["PAT", "Patatas fritas", 1]]),
      tk("T3", 3, true, 9.5, [["POLLO", "Pollo asado", 1]]),
    ];

    // Cada caso: pedidos web que sirve FacturaScripts (ids), cuales estan ya entregados, aparcados, vista, tienda y si se mira el Resumen.
    const CASES = [
      { n: 1, nombre: "Sin pedidos web hoy (Asador, dia tranquilo): la lista queda como la de siempre, sin boton Web ni pestaña Web en el Resumen", web: [], done: [], parked: PARKED_MIX, view: "all", resumen: true },
      { n: 2, nombre: "Hay pedidos web pero ningun aparcado: «Todos» vacio, el boton Web (3) destacado avisa", web: [101, 102, 103], done: [], parked: [], view: "all" },
      { n: 3, nombre: "Mezcla en «Todos»: solo aparcados (3); el boton Web (2) destacado avisa de los pedidos por entregar", web: [101, 102, 103], done: [101], parked: PARKED_MIX, view: "all", resumen: true },
      { n: 4, nombre: "«Sin cobrar» con pedidos web hoy: igual que siempre", web: [101, 102, 103], done: [101], parked: PARKED_MIX, view: "pending" },
      { n: 5, nombre: "«Cobrados» con pedidos web hoy: igual que siempre", web: [101, 102, 103], done: [101], parked: PARKED_MIX, view: "paid" },
      { n: 6, nombre: "Vista «Web» · subvista «Por entregar» (la que se abre por defecto)", web: [101, 102, 103], done: [101], parked: PARKED_MIX, view: "web", sub: "pending", resumen: true },
      { n: 7, nombre: "Vista «Web» · subvista «Entregados» (con «Desmarcar»)", web: [101, 102, 103], done: [101], parked: PARKED_MIX, view: "web", sub: "done" },
      { n: 8, nombre: "Vista «Web» · subvista «Todos» (por entregar y entregados juntos)", web: [101, 102, 103], done: [101], parked: PARKED_MIX, view: "web", sub: "all" },
      { n: 9, nombre: "Todos los pedidos web ya entregados: el boton queda «Web (0)» sin destacar y «Por entregar» avisa de que no queda ninguno", web: [101, 102], done: [101, 102], parked: PARKED_MIX, view: "web", sub: "pending" },
      { n: 10, nombre: "Otra tienda (sin la funcion de pedidos web): ni boton ni filas ni cambios en los contadores", web: [101, 102, 103], done: [], parked: PARKED_MIX, view: "all", slug: "otra_tienda", resumen: true },
    ];
    for (const c of CASES) {
      ACTIVE.clear(); c.web.forEach((id) => ACTIVE.add(id));
      await win.evaluate(({ slug, parked, done }) => {
        getCurrentSlugForReservations = () => slug;
        TPV_STATE.offline = false;
        parkedTickets = parked;
        window.__srv.items = done.map((id) => ({ idfactura: id, orderNum: String(1040 + (id - 100)), deliveredAt: new Date().toISOString(), terminalName: "Mostrador", user: "Ana" }));
        __webOrdersState = null; __webOrdersFsCache = { at: 0, orders: null };
        try { document.querySelectorAll(".parked-summary-dialog").forEach((d) => d.remove()); closeParkedModal(); } catch {}
      }, { slug: c.slug || "demo", parked: c.parked, done: c.done });
      await sleep(300);
      await win.evaluate(async ({ view, sub }) => {
        TPV_STATE.offline = false;
        __webOrdersSubView = sub || "pending";
        parkedViewState.filter = view === "web" ? "all" : view;
        openParkedModal();
        await refreshWebOrdersForParkedList({ force: true });
        parkedViewState.filter = view;
        syncParkedToolbarUI();
        renderParkedTicketsModal();
      }, { view: c.view, sub: c.sub });
      await sleep(900);
      const obs = await observe();
      await shotModal(`caso-${c.n}-lista.png`, LIST);
      const entry = { caso: c.n, nombre: c.nombre, lista: obs };
      if (c.resumen) {
        entry.resumen = await observeSummary();
        await sleep(300);
        await shotModal(`caso-${c.n}-resumen.png`, ".parked-summary-dialog");
        if (c.n === 6) {
          await win.evaluate(() => document.querySelector('.parked-summary-dialog [data-summary-tab="web"]')?.click());
          await sleep(300);
          await shotModal(`caso-${c.n}-resumen-web.png`, ".parked-summary-dialog");
        }
        await closeSummary();
      }
      report.push(entry);
      console.log(`caso ${c.n} hecho`);
    }
    fs.writeFileSync(path.join(OUT, "informe-casos.json"), JSON.stringify(report, null, 2));
  } catch (e) {
    console.log("ERROR", String(e && e.message || e).slice(0, 400));
  } finally {
    clearTimeout(hard); kill(); try { server.close(); } catch {}
    process.exit(0);
  }
})();
