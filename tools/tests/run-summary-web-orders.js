// run-summary-web-orders.js -- prueba (bateria, nivel standard, sin demo ni red real) del Resumen de aparcados con PEDIDOS WEB (4-dic-2026, encargo del
// jefe para Asador el Gallo). Los pedidos web son facturas con observaciones «Pedido web #NNNN» que crea la web del cliente; cuentan en «Todos»,
// «Cobrados» y la pestaña nueva «Web» (no en «Sin cobrar»), se suman por REFERENCIA y cada producto muestra «TPV x · Web y».
// Parte 1 (solo Node): la logica pura de js/tpv/summary-web-orders.js. Parte 2: el TPV real (perfil aislado, sin escrituras) contra un servidor falso
// local que imita a FacturaScripts (facturaclientes con el filtro _like, lineafacturaclientes por factura); el resumen se abre con el boton de verdad.
// 16-dic-2026 (respuesta del jefe: para preparar cuenta SOLO lo pendiente de entregar): pestaña nueva «Por entregar» (aparcados sin cobrar + pedidos web por
// entregar + encargos de hoy por recoger, con «TPV x · Web y · Encargos z»); es la que se abre por defecto cuando hay pedidos web o encargos.
// Uso: node tools/tests/run-summary-web-orders.js [--shot=ruta.png]
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os"), https = require("https"), fs = require("fs");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOT = (process.argv.find((a) => a.startsWith("--shot=")) || "").slice("--shot=".length);
let kill = () => {};

const W = require(path.join(ROOT, "js", "tpv", "summary-web-orders.js"));
const checks = []; // [nombre, ok, detalle]
const check = (name, ok, detail) => checks.push([name, !!ok, detail === undefined ? "" : typeof detail === "string" ? detail : JSON.stringify(detail)]);

// ---------- Parte 1: logica pura
const TODAY = W.todayIso();
const dmy = (iso) => iso.split("-").reverse().join("-");
const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return W.todayIso(d); };
const YESTERDAY = addDays(TODAY, -1), TOMORROW = addDays(TODAY, 1);

check("P1 el Resumen web solo esta activo en Asador, la demo y la tienda de pruebas", W.isEnabledForSlug("asador_el_gallo") && W.isEnabledForSlug("Demo") && W.isEnabledForSlug("zz_bateria_tpv") && !W.isEnabledForSlug("lumi") && !W.isEnabledForSlug(""));
check("P1 las fechas de FacturaScripts (dd-mm-aaaa y aaaa-mm-dd) se entienden", W.fsDateToIso("04-12-2026") === "2026-12-04" && W.fsDateToIso("2026-12-04") === "2026-12-04" && W.fsDateToIso("basura") === "");
check("P1 un pedido web se reconoce por «Pedido web #NNNN» (con o sin mayusculas) y una venta normal no", W.parseWebOrder({ observaciones: "Pedido web #1662" })?.num === "1662" && W.parseWebOrder({ observaciones: "  PEDIDO WEB # 7 Preparar: 2026-12-04" })?.num === "7" && !W.parseWebOrder({ observaciones: "Mesa 4" }) && !W.parseWebOrder({ observaciones: "Hola Pedido web #5" }) && !W.parseWebOrder({}));
check("P1 el dia de preparacion sale de «Preparar: AAAA-MM-DD» y, si falta, de la fecha de la factura", W.parseWebOrder({ observaciones: "Pedido web #1 Preparar: 2026-12-09", fecha: "01-12-2026" })?.prepIso === "2026-12-09" && W.parseWebOrder({ observaciones: "Pedido web #1", fecha: "01-12-2026" })?.prepIso === "2026-12-01");
const sel = W.selectTodayWebOrders([
  { idfactura: 1, observaciones: `Pedido web #1 Preparar: ${TODAY}`, fecha: dmy(YESTERDAY), total: 10 },
  { idfactura: 2, observaciones: "Pedido web #2", fecha: dmy(TODAY), total: 5 },
  { idfactura: 3, observaciones: `Pedido web #3 Preparar: ${YESTERDAY}`, fecha: dmy(TODAY), total: 7 },
  { idfactura: 4, observaciones: `Pedido web #4 Preparar: ${TOMORROW}`, fecha: dmy(TODAY), total: 7 },
  { idfactura: 5, observaciones: "Venta mostrador", fecha: dmy(TODAY), total: 7 },
  { idfactura: 2, observaciones: "Pedido web #2", fecha: dmy(TODAY), total: 5 },
], TODAY);
check("P1 solo entran los pedidos web que hay que preparar HOY (el «Preparar:» manda sobre la fecha; sin duplicados)", sel.map((o) => o.idfactura).join(",") === "1,2", sel.map((o) => o.idfactura));
const agg = W.aggregateWebLines([
  { referencia: "POLLO", descripcion: "Pollo asado", cantidad: 2 }, { referencia: "pollo", descripcion: "Pollo asado", cantidad: 1.5 },
  { referencia: "PAT", descripcion: "Patatas", cantidad: 1 }, { referencia: "ENV", descripcion: "Gastos de envío", cantidad: 1 },
  { referencia: "", descripcion: "Linea sin referencia", cantidad: 3 }, { referencia: "X", descripcion: "Cero", cantidad: 0 },
]);
check("P1 las lineas se suman por REFERENCIA (sin mirar mayusculas) y se ignoran «Gastos de envío», las sin referencia y las de cantidad 0", agg.length === 2 && agg.find((x) => x.ref === "POLLO")?.qty === 3.5 && agg.find((x) => x.ref === "PAT")?.qty === 1, agg);

const encAgg = W.productsOfEncargos([
  { lines: [{ name: "Pollo asado", referencia: "POLLO", qty: 2 }, { name: "Tarta", referencia: "", qty: 1 }, { name: "Vacio", referencia: "", qty: 0 }] },
  { lines: [{ name: "Pollo asado", referencia: "pollo", qty: 1.5 }, { name: "tarta", referencia: "", qty: 2 }] }, null,
]);
check("P2 los encargos se suman por REFERENCIA y, sin referencia, por nombre (sin mirar mayusculas); las lineas a 0 no cuentan", encAgg.length === 2 && encAgg.find((x) => x.ref === "POLLO")?.qty === 3.5 && encAgg.find((x) => x.name.toLowerCase() === "tarta")?.qty === 3, encAgg);
check("P2 el texto corto de un encargo dice «2 x Pollo asado, 1 x Tarta» y recorta con «y N mas»", W.describeEncargoLines([{ name: "Pollo asado", referencia: "P", qty: 2 }, { name: "Tarta", referencia: "", qty: 1 }]) === "2 x Pollo asado, 1 x Tarta" && /y 1 mas$/.test(W.describeEncargoLines([{ name: "A", qty: 1 }, { name: "B", qty: 1 }], 1)), W.describeEncargoLines([{ name: "A", qty: 1 }, { name: "B", qty: 1 }], 1));

// ---------- Parte 2: el TPV real contra un servidor falso
const LINES = {
  101: [{ referencia: "POLLO", descripcion: "Pollo asado", cantidad: 2 }, { referencia: "PAT", descripcion: "Patatas", cantidad: 1 }, { referencia: "ENV", descripcion: "Gastos de envío", cantidad: 1 }, { referencia: "", descripcion: "Linea suelta", cantidad: 5 }],
  102: [{ referencia: "POLLO", descripcion: "Pollo asado", cantidad: 1 }],
  103: [{ referencia: "POLLO", descripcion: "Pollo asado", cantidad: 9 }],
  104: [{ referencia: "POLLO", descripcion: "Pollo asado", cantidad: 9 }],
  105: [{ referencia: "POLLO", descripcion: "Pollo asado", cantidad: 9 }],
};
const FACT = [
  { idfactura: 105, codigo: "FAC105", observaciones: "Venta de mostrador", fecha: dmy(TODAY), total: 99 },
  { idfactura: 104, codigo: "FAC104", observaciones: `Pedido web #1004 Preparar: ${TOMORROW}`, fecha: dmy(TODAY), total: 40 },
  { idfactura: 103, codigo: "FAC103", observaciones: `Pedido web #1003 Preparar: ${YESTERDAY}`, fecha: dmy(YESTERDAY), total: 30 },
  { idfactura: 102, codigo: "FAC102", observaciones: "Pedido web #1002", fecha: dmy(TODAY), total: 12.5 },
  { idfactura: 101, codigo: "FAC101", observaciones: `Pedido web #1001 Preparar: ${TODAY}`, fecha: dmy(TODAY), total: 27.5 },
];
const mock = { hits: {}, mode: "ok", lineIds: [] };
const FIX = path.join(__dirname, "fixtures");
const server = https.createServer({ key: fs.readFileSync(path.join(FIX, "mock-api-test.key")), cert: fs.readFileSync(path.join(FIX, "mock-api-test.crt")) }, (req, res) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Token, Accept, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  const send = (code, body) => { res.writeHead(code, { ...cors, "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
  const u = new URL(req.url, "https://x");
  const resource = (u.pathname.replace(/^\/demo\/api\/3\/?/, "").split("/")[0]) || "";
  mock.hits[resource] = (mock.hits[resource] || 0) + 1;
  if (req.method !== "GET") return send(405, { status: "error", message: "solo lectura" });
  if (!resource) return send(200, { resources: ["familias", "productos", "variantes", "facturaclientes", "lineafacturaclientes", "tpvterminales", "stocks", "tpvagentes", "agentes", "productoimagenes", "impuestos", "empresas", "atributovalores"] });
  if (resource === "facturaclientes") {
    if (mock.mode === "fail") return send(500, { status: "error", message: "caido" });
    const like = u.searchParams.get("filter[observaciones_like]");
    mock.lastLike = like;
    return send(200, FACT.filter((f) => !like || f.observaciones.toLowerCase().includes(like.toLowerCase())));
  }
  if (resource === "lineafacturaclientes") {
    const id = Number(u.searchParams.get("filter[idfactura]") || 0);
    mock.lineIds.push(id);
    return send(200, (LINES[id] || []).map((l, i) => ({ idlinea: id * 10 + i, idfactura: id, ...l })));
  }
  if (resource === "impuestos") return send(200, [{ codimpuesto: "IVA10", iva: 10 }]);
  if (resource === "empresas") return send(200, [{ idempresa: 1, nombre: "Asador de prueba" }]);
  return send(200, []);
});

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kill(); try { server.close(); } catch {} process.exit(1); }, 200000);
  const out = {};
  let app = null;
  try {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const mockBase = `https://127.0.0.1:${server.address().port}/demo/api/3`;
    const env = {
      ...process.env, TPV_E2E: "1", TPV_MODE: "demo", TPV_E2E_BACKGROUND: SHOT ? "0" : "1", TPV_E2E_REQUIRE_ONLINE: "0", TPV_E2E_ALLOW_WRITES: "0",
      TPV_E2E_BASE_URL: "https://127.0.0.1:9/demo/api/3", TPV_E2E_API_KEY: "", TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-summary-web-${Date.now()}`),
    };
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

    await win.evaluate((mockBase) => {
      window.RECIPOK_API = Object.assign(window.RECIPOK_API || {}, { baseUrl: mockBase, apiKey: "K-PRUEBA" });
      reportClientEvent = () => {};
      getCurrentSlugForReservations = () => "demo"; // la direccion del servidor falso no trae el slug; se simula una tienda con la funcion activa
      try { localStorage.removeItem(API_MISSING_RESOURCES_CACHE_KEY); } catch {}
      apiMissingResourcesSet = new Set(); apiMissingResourcesBaseUrl = ""; apiResourcesCacheSet = null; apiResourcesCacheBaseUrl = "";
    }, mockBase);

    const tk = (id, paid, items) => ({ id, paid, total: 10, createdAt: Date.now(), updatedAt: Date.now(), items: items.map(([referencia, name, qty]) => ({ referencia, name, qty })) });
    const TICKETS = [
      tk("T1", true, [["POLLO", "Pollo asado", 2], ["REFR", "Refresco", 1]]),
      tk("T2", false, [["POLLO", "Pollo asado (cocina)", 1], ["REFR", "Refresco", 2]]),
    ];
    out.fetched = await win.evaluate(() => fetchTodayWebOrdersForSummary());
    out.lineIds = mock.lineIds.slice();
    out.like = mock.lastLike;
    out.stats = await win.evaluate((T) => {
      const web = null;
      const mk = (mode, w) => { const s = buildParkedSummaryStats(T, mode, w); return { mode, hasWeb: s.hasWeb, orders: s.webOrdersCount, tickets: s.ticketsTotal, units: s.unitsTotal, amount: s.amountPending, products: s.products.map((p) => ({ name: p.name, qty: p.qty, tpv: p.tpv, web: p.web })) }; };
      return { sinWeb: ["all", "pending", "paid"].map((m) => mk(m, null)) };
    }, TICKETS);
    out.conWeb = await win.evaluate(async (T) => {
      const web = await fetchTodayWebOrdersForSummary();
      const r = {};
      for (const m of ["all", "pending", "paid", "web"]) {
        const s = buildParkedSummaryStats(T, m, web);
        r[m] = { hasWeb: s.hasWeb, orders: s.webOrdersCount, tickets: s.ticketsTotal, units: s.unitsTotal, amount: s.amountPending, products: s.products.map((p) => ({ name: p.name, qty: p.qty, tpv: p.tpv, web: p.web })) };
      }
      const tabs = buildParkedSummaryTabsHtml(T, "all", web);
      const tabsSin = buildParkedSummaryTabsHtml(T, "all", null);
      const strip = (h) => { const d = document.createElement("div"); d.innerHTML = h; return d.textContent.replace(/\s+/g, " ").trim(); };
      r.tabLabels = Array.from(new DOMParser().parseFromString(tabs, "text/html").querySelectorAll("[data-summary-tab]")).map((b) => b.textContent.trim().replace(/\s*\(.*$/, ""));
      r.tabLabelsSin = Array.from(new DOMParser().parseFromString(tabsSin, "text/html").querySelectorAll("[data-summary-tab]")).map((b) => b.textContent.trim().replace(/\s*\(.*$/, ""));
      r.textAll = strip(buildParkedSummaryHtml(buildParkedSummaryStats(T, "all", web), "all"));
      r.textWeb = strip(buildParkedSummaryHtml(buildParkedSummaryStats(T, "web", web), "web"));
      return r;
    }, TICKETS);

    // El boton «Resumen» de verdad: carga los pedidos web y abre el cuadro con la pestaña «Web»
    mock.hits.facturaclientes = 0;
    out.click = await win.evaluate(async (T) => {
      parkedTickets = T;
      try { startParkedModalAutoSync = () => {}; } catch {}
      openParkedModal();
      parkedViewState.filter = "all";
      try { renderParkedTicketsModal(); } catch {}
      document.getElementById("parkedSummaryBtn")?.click();
      for (let i = 0; i < 80; i++) { if (document.querySelector(".parked-summary-dialog [data-summary-tab]")) break; await new Promise((r) => setTimeout(r, 100)); }
      const tabs = Array.from(document.querySelectorAll(".parked-summary-dialog [data-summary-tab]")).map((b) => b.textContent.trim().replace(/\s*\(.*$/, ""));
      const sections = {};
      document.querySelectorAll(".parked-summary-dialog [data-summary-section]").forEach((s) => { sections[s.getAttribute("data-summary-section")] = s.textContent.replace(/\s+/g, " ").trim(); });
      const active = document.querySelector(".parked-summary-dialog [data-summary-tab].is-active")?.getAttribute("data-summary-tab") || "";
      const labels = Array.from(document.querySelectorAll(".parked-summary-dialog [data-summary-tab]")).map((b) => b.textContent.replace(/\s+/g, " ").trim());
      return { tabs, labels, active, sections, btnDisabled: !!document.getElementById("parkedSummaryBtn")?.disabled };
    }, TICKETS);
    out.clickHits = mock.hits.facturaclientes || 0;
    if (SHOT) { await sleep(500); await win.screenshot({ path: SHOT }); }

    // Encargos de hoy en «Por entregar» (se simula Encargos activado con dos encargos pendientes de hoy)
    const ENC = [
      { id: 1, code: "ENC-1", orderLabel: "1", customerName: "Marta", pickupAt: `${TODAY} 18:30`, lines: [{ name: "Pollo asado", referencia: "POLLO", qty: 2 }, { name: "Tarta", referencia: "", qty: 1 }] },
      { id: 2, code: "ENC-2", orderLabel: "2", customerName: "Luis", pickupAt: `${TODAY} 20:00`, lines: [{ name: "Patatas", referencia: "PAT", qty: 2 }] },
    ];
    await win.evaluate(() => { try { document.getElementById("msgCancelBtn")?.click(); document.getElementById("msgOkBtn")?.click(); } catch {} });
    await sleep(400);
    const closeSummary = async () => { await win.evaluate(() => { try { document.getElementById("msgCancelBtn")?.click(); document.getElementById("msgOkBtn")?.click(); } catch {} document.querySelectorAll(".parked-summary-dialog").forEach((d) => d.remove()); }); await sleep(500); };
    const openSummary = async (T, E, failEnc) => { await closeSummary(); return win.evaluate(async ({ T, E, failEnc }) => {
      window.TPV_ENCARGOS.isEnabled = () => true;
      window.TPV_ENCARGOS.fetchPendingForDay = async () => { if (failEnc) throw new Error("caido"); return E; };
      parkedTickets = T;
      parkedViewState.filter = "all";
      document.getElementById("parkedSummaryBtn")?.click();
      for (let i = 0; i < 80; i++) { if (document.querySelector(".parked-summary-dialog [data-summary-tab]")) break; await new Promise((r) => setTimeout(r, 100)); }
      const labels = Array.from(document.querySelectorAll(".parked-summary-dialog [data-summary-tab]")).map((b) => b.textContent.replace(/\s+/g, " ").trim());
      const active = document.querySelector(".parked-summary-dialog [data-summary-tab].is-active")?.getAttribute("data-summary-tab") || "";
      const sections = {};
      document.querySelectorAll(".parked-summary-dialog [data-summary-section]").forEach((s) => { sections[s.getAttribute("data-summary-section")] = s.textContent.replace(/\s+/g, " ").trim(); });
      const toast = Array.from(document.querySelectorAll("#toastContainer .toast")).map((t) => t.textContent.replace(/\s+/g, " ").trim()).join(" | ");
      return { labels, active, sections, toast, encRows: document.querySelectorAll(".parked-summary-dialog [data-summary-section='todeliver'] [data-enc-order-row]").length };
    }, { T, E, failEnc }); };
    out.encOn = await openSummary(TICKETS, ENC, false);
    if (SHOT) { await sleep(400); await win.screenshot({ path: SHOT.replace(/(\.png)?$/, "-encargos.png") }); }
    mock.mode = "fail"; // sin pedidos web (FacturaScripts caido) pero con encargos
    out.encOnly = await openSummary(TICKETS, ENC, false);
    mock.mode = "ok";
    out.encFail = await openSummary(TICKETS, ENC, true);
    await closeSummary();

    // Si FacturaScripts falla, el Resumen sale igual (sin pestaña Web)
    await win.evaluate(() => { try { document.getElementById("msgCancelBtn")?.click(); document.getElementById("msgOkBtn")?.click(); } catch {} });
    await sleep(500);
    await win.evaluate(() => { window.TPV_ENCARGOS.isEnabled = () => false; });
    mock.mode = "fail";
    out.failure = await win.evaluate(async () => {
      try { await fetchTodayWebOrdersForSummary(); return { threw: false }; } catch (e) { return { threw: true, message: String(e.message || e).slice(0, 120) }; }
    });
    out.clickFail = await win.evaluate(async () => {
      document.querySelectorAll(".parked-summary-dialog").forEach((d) => d.remove());
      document.getElementById("parkedSummaryBtn")?.click();
      for (let i = 0; i < 80; i++) { if (document.querySelector(".parked-summary-dialog [data-summary-tab]")) break; await new Promise((r) => setTimeout(r, 100)); }
      const tabs = Array.from(document.querySelectorAll(".parked-summary-dialog [data-summary-tab]")).map((b) => b.textContent.trim().replace(/\s*\(.*$/, ""));
      const toast = Array.from(document.querySelectorAll("#toastContainer .toast")).map((t) => t.textContent.replace(/\s+/g, " ").trim()).join(" | ");
      return { tabs, toast, btnDisabled: !!document.getElementById("parkedSummaryBtn")?.disabled };
    });
  } catch (e) {
    out.ERROR = String(e && e.message || e).slice(0, 300);
  } finally {
    clearTimeout(hard);
    kill();
    try { server.close(); } catch {}
    const f = out.fetched || {}, cw = out.conWeb || {}, sw = (out.stats || {}).sinWeb || [];
    const prod = (st, name) => (st && st.products || []).find((p) => p.name === name || p.name.startsWith(name));
    check("La prueba del TPV terminó sin errores", !out.ERROR, out.ERROR || "");
    check("W1 se piden las facturas con el filtro «Pedido web #» y solo se leen las lineas de los pedidos de HOY (1001 y 1002; no el de ayer, el de mañana ni la venta normal)", out.like === "Pedido web #" && [...(out.lineIds || [])].sort().join(",") === "101,102", { like: out.like, lineIds: out.lineIds });
    check("W1 2 pedidos web con 3 pollos, 1 patatas y 40 € (sin envio ni lineas sin referencia)", f.orders && f.orders.length === 2 && (f.products || []).length === 2 && (f.products.find((p) => p.ref === "POLLO") || {}).qty === 3 && (f.products.find((p) => p.ref === "PAT") || {}).qty === 1 && f.orders.reduce((a, o) => a + o.total, 0) === 40, f);
    const all = cw.all || {}, pend = cw.pending || {}, paid = cw.paid || {}, web = cw.web || {};
    check("W2 «Todos»: el pollo suma TPV 3 + Web 3 = 6 (agrupado por referencia aunque el nombre del TPV sea distinto) y se ve «TPV 3 · Web 3»", prod(all, "Pollo asado") && prod(all, "Pollo asado").qty === 6 && prod(all, "Pollo asado").tpv === 3 && prod(all, "Pollo asado").web === 3 && /TPV 3 · Web 3/.test(cw.textAll || ""), { all: all.products, text: cw.textAll });
    check("W2 «Todos»: las patatas solo de la web y el refresco solo del TPV; 2 pedidos web contados y su importe sumado (20 + 40)", prod(all, "Patatas") && prod(all, "Patatas").web === 1 && prod(all, "Patatas").tpv === 0 && prod(all, "Refresco") && prod(all, "Refresco").qty === 3 && prod(all, "Refresco").web === 0 && all.orders === 2 && Math.abs(all.amount - 60) < 0.001, all);
    check("W3 «Sin cobrar»: NO lleva pedidos web (ya vienen pagados)", pend.hasWeb === false && pend.orders === 0 && !prod(pend, "Patatas") && prod(pend, "Pollo asado") && prod(pend, "Pollo asado").qty === 1, pend);
    check("W3 «Cobrados»: lleva los pedidos web con los cobrados del TPV (pollo 2 + 3 = 5)", paid.hasWeb === true && prod(paid, "Pollo asado") && prod(paid, "Pollo asado").qty === 5 && prod(paid, "Pollo asado").tpv === 2 && prod(paid, "Pollo asado").web === 3, paid);
    check("W4 pestaña «Web»: solo lo de la web (2 pedidos, 3 pollos, 1 patatas, sin refresco ni TPV)", web.orders === 2 && web.tickets === 0 && prod(web, "Pollo asado") && prod(web, "Pollo asado").qty === 3 && prod(web, "Pollo asado").tpv === 0 && prod(web, "Patatas") && !prod(web, "Refresco") && Math.abs(web.amount - 40) < 0.001, web);
    check("W4 el texto de la pestaña «Web» habla de pedidos web de hoy", /Pedidos web de hoy/.test(cw.textWeb || "") && !/TPV \d/.test(cw.textWeb || ""), cw.textWeb);
    check("W5 con la funcion activa hay 5 pestañas (Por entregar, Todos, Sin cobrar, Cobrados, Web); sin pedidos web siguen las 3 de siempre", JSON.stringify(cw.tabLabels) === JSON.stringify(["Por entregar", "Todos", "Sin cobrar", "Cobrados", "Web"]) && JSON.stringify(cw.tabLabelsSin) === JSON.stringify(["Todos", "Sin cobrar", "Cobrados"]), { con: cw.tabLabels, sin: cw.tabLabelsSin });
    check("W6 sin pedidos web (resto de clientes) el Resumen no cambia: agrupa por NOMBRE y no muestra «TPV · Web»", sw.length === 3 && sw.every((s) => !s.hasWeb) && (prod(sw[0], "Pollo asado") || {}).qty === 2 && (prod(sw[0], "Pollo asado (cocina)") || {}).qty === 1, sw[0]);
    const cl = out.click || {};
    check("W7 el boton «Resumen» lee los pedidos web y abre el cuadro con las 5 pestañas, «Por entregar» por defecto y el desglose TPV · Web", JSON.stringify(cl.tabs) === JSON.stringify(["Por entregar", "Todos", "Sin cobrar", "Cobrados", "Web"]) && cl.active === "todeliver" && out.clickHits >= 1 && /TPV 3 · Web 3/.test((cl.sections || {}).all || "") && /Pedidos web de hoy/.test((cl.sections || {}).web || ""), { tabs: cl.tabs, hits: out.clickHits, all: ((cl.sections || {}).all || "").slice(0, 200) });
    check("W7 el boton vuelve a quedar activo tras cargar", cl.btnDisabled === false, cl);
    check("W8 si FacturaScripts falla, leer los pedidos web da error", (out.failure || {}).threw === true, out.failure);
    const cf = out.clickFail || {};
    check("W8 y el boton avisa, abre el Resumen igual con las 3 pestañas de siempre (sin «Web») y queda activo", JSON.stringify(cf.tabs) === JSON.stringify(["Todos", "Sin cobrar", "Cobrados"]) && /pedidos web/i.test(cf.toast || "") && cf.btnDisabled === false, cf);
    const eo = out.encOn || {}, ey = out.encOnly || {}, ef = out.encFail || {};
    const norm1 = (t) => String(t || "").replace(/\s+/g, " ");
    check("E1 con encargos de hoy sale «Por entregar (5)» (1 aparcado sin cobrar + 2 pedidos web + 2 encargos), abierta por defecto", (eo.labels || [])[0] === "Por entregar (5)" && eo.active === "todeliver", { labels: eo.labels, active: eo.active });
    const td = norm1((eo.sections || {}).todeliver);
    check("E1 el pollo suma TPV 1 · Web 3 · Encargos 2 = 6; la tarta (sin referencia) solo encargos; las patatas Web 1 · Encargos 2", /Pollo asado(?: \(cocina\))? x 6 TPV 1 · Web 3 · Encargos 2/.test(td) && /Tarta x 1 TPV 0 · Web 0 · Encargos 1/.test(td) && /Patatas x 3 TPV 0 · Web 1 · Encargos 2/.test(td), td.slice(0, 500));
    check("E1 «Por entregar» cuenta solo lo pendiente: el aparcado cobrado (T1) no suma (refresco solo 2 del T2)", /Refresco x 2 TPV 2 · Web 0 · Encargos 0/.test(td) && /Aparcados sin cobrar1/.test(td) && /Encargos de hoy por recoger2/.test(td), td.slice(0, 300));
    check("E1 lista los encargos de hoy (hora, cliente, lo que llevan) solo para mirar", eo.encRows === 2 && /18:30 · Marta/.test(td) && /2 x Pollo asado, 1 x Tarta/.test(td) && /20:00 · Luis/.test(td), { rows: eo.encRows });
    check("E2 las demas pestañas no cuentan los encargos (siguen con su «TPV x · Web y»)", !/Encargos/.test(norm1((eo.sections || {}).all)) && !/Encargos/.test(norm1((eo.sections || {}).pending)) && !/Encargos/.test(norm1((eo.sections || {}).paid)) && !/Encargos/.test(norm1((eo.sections || {}).web)), Object.keys(eo.sections || {}));
    check("E3 sin pedidos web (FacturaScripts caido) pero con encargos, «Por entregar» sale igual con TPV y Encargos y sin «Web»", (ey.labels || [])[0] === "Por entregar (3)" && !(ey.labels || []).some((l) => /^Web/.test(l)) && /Pollo asado(?: \(cocina\))? x 3 TPV 1 · Encargos 2/.test(norm1((ey.sections || {}).todeliver)), { labels: ey.labels });
    check("E4 si los encargos no se pueden leer, avisa y el Resumen sale igual con los pedidos web (sin «Encargos»)", /encargos de hoy/i.test(ef.toast || "") && (ef.labels || [])[0] === "Por entregar (3)" && !/Encargos/.test(norm1((ef.sections || {}).todeliver)), { toast: ef.toast, labels: ef.labels });
    const guard = fs.readFileSync(path.join(ROOT, "renderer.js"), "utf8");
    check("W9 el modulo esta cargado en index.html antes de renderer.js", (() => { const h = fs.readFileSync(path.join(ROOT, "index.html"), "utf8"); const a = h.indexOf("js/tpv/summary-web-orders.js"), b = h.indexOf('src="renderer.js"'); return a > 0 && b > a; })());
    check("W9 el Resumen no pide pedidos web desde «Sin cobrar»", /summaryMode !== "pending" && window\.TPV_SUMMARY_WEB\?\.isEnabledForSlug\(getCurrentSlugForReservations\(\)\)/.test(guard));

    const bad = checks.filter((c) => !c[1]);
    checks.forEach(([n, ok, d]) => console.log((ok ? "[OK]   " : "[FAIL] ") + n + (!ok && d ? " -> " + d : "")));
    console.log("RESULTADO: " + (checks.length - bad.length) + " OK, " + bad.length + " FAIL");
    process.exit(bad.length ? 1 : 0);
  }
})();
