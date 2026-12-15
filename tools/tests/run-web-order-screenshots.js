// run-web-order-screenshots.js -- herramienta MANUAL (no esta en la bateria): genera capturas de la lista de aparcados y del Resumen con pedidos web y el boton
// «Entregado» (15-dic-2026), con datos de ejemplo y un FacturaScripts falso local (nada de clientes reales). Uso: node tools/tests/run-web-order-screenshots.js [carpeta]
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
const FACT = [
  { idfactura: 103, codigo: "FAC103", observaciones: "Pedido web #1043", nombrecliente: "Cliente de ejemplo C", fecha: dmy(TODAY), hora: "13:20:00", total: 28.5 },
  { idfactura: 102, codigo: "FAC102", observaciones: "Pedido web #1042", nombrecliente: "Cliente de ejemplo B", fecha: dmy(TODAY), hora: "13:05:00", total: 19.4 },
  { idfactura: 101, codigo: "FAC101", observaciones: "Pedido web #1041", nombrecliente: "Cliente de ejemplo A", fecha: dmy(TODAY), hora: "12:40:00", total: 27.5 },
];
const FIX = path.join(__dirname, "fixtures");
const server = https.createServer({ key: fs.readFileSync(path.join(FIX, "mock-api-test.key")), cert: fs.readFileSync(path.join(FIX, "mock-api-test.crt")) }, (req, res) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Token, Accept, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  const send = (code, body) => { res.writeHead(code, { ...cors, "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
  const u = new URL(req.url, "https://x");
  const resource = (u.pathname.replace(/^\/demo\/api\/3\/?/, "").split("/")[0]) || "";
  if (req.method !== "GET") return send(405, { status: "error" });
  if (!resource) return send(200, { resources: ["familias", "productos", "variantes", "facturaclientes", "lineafacturaclientes", "tpvterminales", "stocks", "tpvagentes", "impuestos", "empresas"] });
  if (resource === "facturaclientes") { const like = u.searchParams.get("filter[observaciones_like]"); return send(200, FACT.filter((f) => !like || f.observaciones.toLowerCase().includes(like.toLowerCase()))); }
  if (resource === "lineafacturaclientes") { const id = Number(u.searchParams.get("filter[idfactura]") || 0); return send(200, (LINES[id] || []).map((l, i) => ({ idlinea: id * 10 + i, idfactura: id, ...l }))); }
  if (resource === "impuestos") return send(200, [{ codimpuesto: "IVA10", iva: 10 }]);
  if (resource === "empresas") return send(200, [{ idempresa: 1, nombre: "Asador de ejemplo" }]);
  return send(200, []);
});

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kill(); try { server.close(); } catch {} process.exit(1); }, 200000);
  let app = null;
  try {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const mockBase = `https://127.0.0.1:${server.address().port}/demo/api/3`;
    const env = { ...process.env, TPV_E2E: "1", TPV_MODE: "demo", TPV_E2E_BACKGROUND: "1", TPV_E2E_REQUIRE_ONLINE: "0", TPV_E2E_ALLOW_WRITES: "0",
      TPV_E2E_BASE_URL: "https://127.0.0.1:9/demo/api/3", TPV_E2E_API_KEY: "", TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-shots-${Date.now()}`) };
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
    await win.evaluate((mockBase) => {
      window.RECIPOK_API = Object.assign(window.RECIPOK_API || {}, { baseUrl: mockBase, apiKey: "K-PRUEBA" });
      reportClientEvent = () => {};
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
      const now = Date.now();
      const tk = (id, no, name, paid, total, items) => ({ id, ticketId: id, name, displayNo: no, ticketDisplayNo: no, paid, total, clientName: "Cliente", createdAt: now - no * 600000, updatedAt: now, items: items.map(([referencia, n, qty]) => ({ referencia, name: n, qty })) });
      parkedTickets = [
        tk("T1", 1, "Ticket #1", false, 16.5, [["POLLO", "Pollo asado", 1], ["REFR", "Refresco", 2]]),
        tk("T2", 2, "Ticket #2", false, 13, [["POLLO", "Pollo asado", 1], ["PAT", "Patatas fritas", 1]]),
        tk("T3", 3, "Ticket #3", true, 9.5, [["POLLO", "Pollo asado", 1]]),
      ];
    }, mockBase);

    // el cuadro de la lista, recortado (sin el fondo del TPV)
    const shotModal = async (name, sel) => {
      const box = await win.evaluate((s) => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }, sel);
      if (!box) throw new Error("No se encuentra " + sel);
      const pad = 12;
      await win.screenshot({ path: path.join(OUT, name), clip: { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: box.width + pad * 2, height: box.height + pad * 2 } });
      console.log("captura", name);
    };
    const listSel = "#parkedTicketsOverlay .parked-modal, #parkedTicketsOverlay > div";
    await win.evaluate(async () => { TPV_STATE.offline = false; openParkedModal(); parkedViewState.filter = "pending"; await refreshWebOrdersForParkedList({ force: true }); renderParkedTicketsModal(); });
    await win.evaluate(async () => { for (let i = 0; i < 80 && document.querySelectorAll("#parkedTicketsList .parked-web-order").length < 3; i++) await new Promise((r) => setTimeout(r, 100)); });
    await sleep(400);
    await shotModal("1-lista-de-aparcados-con-pedidos-web.png", listSel);

    // marcar uno como entregado desde la lista
    await win.evaluate(() => document.querySelector('#parkedTicketsList [data-web-order="101"] .parked-web-deliver-btn').click());
    await win.evaluate(async () => { for (let i = 0; i < 80 && document.querySelectorAll("#parkedTicketsList .parked-web-order").length !== 2; i++) await new Promise((r) => setTimeout(r, 100)); });
    await sleep(300);
    await win.evaluate(() => document.querySelector("#parkedTicketsList .parked-web-done-toggle")?.click());
    await sleep(500);
    await shotModal("2-pedido-entregado-con-desmarcar.png", listSel);

    // Resumen: Todos (TPV · Web) y Web (con botones)
    await win.evaluate(() => { parkedViewState.filter = "all"; renderParkedTicketsModal(); document.getElementById("parkedSummaryBtn")?.click(); });
    await win.evaluate(async () => { for (let i = 0; i < 80 && !document.querySelector(".parked-summary-dialog [data-summary-tab]"); i++) await new Promise((r) => setTimeout(r, 100)); });
    await sleep(500);
    await shotModal("3-resumen-todos-tpv-y-web.png", ".parked-summary-dialog");
    await win.evaluate(() => document.querySelector('.parked-summary-dialog [data-summary-tab="web"]').click());
    await sleep(500);
    await shotModal("4-resumen-pestana-web-con-entregado.png", ".parked-summary-dialog");
  } catch (e) {
    console.log("ERROR", String(e && e.message || e).slice(0, 300));
  } finally {
    clearTimeout(hard); kill(); try { server.close(); } catch {}
    process.exit(0);
  }
})();
