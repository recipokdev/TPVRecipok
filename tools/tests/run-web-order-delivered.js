// run-web-order-delivered.js -- prueba (bateria, nivel standard, sin demo ni red real) del boton «Entregado» de los PEDIDOS WEB (15-dic-2026, encargo del jefe
// para Asador el Gallo). Los pedidos web son facturas con observaciones «Pedido web #NNNN»; la marca «Entregado» NO toca la factura: vive en el servidor del
// TPV (acciones list-web-orders-delivered / set-web-order-delivered, tabla web_orders_delivered), asi que la ven todos los TPV.
// Parte 1 (solo Node): logica pura (partitionDelivered, productsOfOrders, describeOrderLines). Parte 2: el TPV real (perfil aislado, sin escrituras reales)
// contra un FacturaScripts falso local; el servidor del TPV se simula DENTRO de la pagina (fetchWithTimeout) con un almacen en memoria.
// Se comprueba: filas en la lista de aparcados («Todos»/«Cobrados», no en «Sin cobrar»), marcar/desmarcar, el Resumen (pestaña «Web»), imprimir, que un
// fallo del servidor no pierda el pedido, que otro TPV que marque se refleje, y que otras tiendas no vean nada de esto.
// Uso: node tools/tests/run-web-order-delivered.js [--shot=ruta.png]
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os"), https = require("https"), fs = require("fs");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOT = (process.argv.find((a) => a.startsWith("--shot=")) || "").slice("--shot=".length);
let kill = () => {};

const W = require(path.join(ROOT, "js", "tpv", "summary-web-orders.js"));
const checks = [];
const check = (name, ok, detail) => checks.push([name, !!ok, detail === undefined ? "" : typeof detail === "string" ? detail : JSON.stringify(detail)]);

// ---------- Parte 1: logica pura
const ords = [
  { idfactura: 1, num: "1", lines: [{ referencia: "POLLO", descripcion: "Pollo asado", cantidad: 2 }, { referencia: "ENV", descripcion: "Gastos de envío", cantidad: 1 }] },
  { idfactura: 2, num: "2", lines: [{ referencia: "POLLO", descripcion: "Pollo asado", cantidad: 1.5 }, { referencia: "PAT", descripcion: "Patatas", cantidad: 1 }] },
  { idfactura: 3, num: "3", lines: [{ referencia: "PAT", descripcion: "Patatas", cantidad: 4 }] },
];
const part = W.partitionDelivered(ords, [{ idfactura: 2, orderNum: "2", terminalName: "Mostrador" }, { idfactura: 99 }]);
check("P1 partitionDelivered separa pendientes y entregados (ignora ids que no estan) y guarda quien/cuando en el entregado", part.pending.map((o) => o.idfactura).join() === "1,3" && part.done.length === 1 && part.done[0].idfactura === 2 && part.done[0].delivered.terminalName === "Mostrador", part);
check("P1 sin lista del servidor, todos pendientes (no se esconde ninguno)", W.partitionDelivered(ords, null).pending.length === 3 && W.partitionDelivered(ords, undefined).done.length === 0);
const prods = W.productsOfOrders(part.pending);
check("P1 los productos se suman solo de los pendientes y por referencia (sin envio)", prods.length === 2 && prods.find((p) => p.ref === "POLLO").qty === 2 && prods.find((p) => p.ref === "PAT").qty === 4, prods);
check("P1 describeOrderLines: «2 x Pollo asado», decimales con coma y «y N mas» al pasar del limite", W.describeOrderLines(ords[0].lines) === "2 x Pollo asado" && W.describeOrderLines(ords[1].lines) === "1,5 x Pollo asado, 1 x Patatas" && /y 1 mas$/.test(W.describeOrderLines(ords[1].lines, 1)), W.describeOrderLines(ords[1].lines, 1));

// ---------- Parte 2: TPV real
const TODAY = W.todayIso();
const dmy = (iso) => iso.split("-").reverse().join("-");
const LINES = {
  101: [{ referencia: "POLLO", descripcion: "Pollo asado", cantidad: 2 }, { referencia: "PAT", descripcion: "Patatas", cantidad: 1 }, { referencia: "ENV", descripcion: "Gastos de envío", cantidad: 1 }],
  102: [{ referencia: "POLLO", descripcion: "Pollo asado", cantidad: 1 }],
};
const FACT = [
  { idfactura: 102, codigo: "FAC102", observaciones: "Pedido web #1002", nombrecliente: "Marta Gil", fecha: dmy(TODAY), hora: "13:05:00", total: 12.5 },
  { idfactura: 101, codigo: "FAC101", observaciones: `Pedido web #1001 Preparar: ${TODAY}`, nombrecliente: "Juan Pérez", fecha: dmy(TODAY), hora: "12:40:00", total: 27.5 },
];
const mock = { hits: {}, mode: "ok" };
const FIX = path.join(__dirname, "fixtures");
const server = https.createServer({ key: fs.readFileSync(path.join(FIX, "mock-api-test.key")), cert: fs.readFileSync(path.join(FIX, "mock-api-test.crt")) }, (req, res) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Token, Accept, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  const send = (code, body) => { res.writeHead(code, { ...cors, "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
  const u = new URL(req.url, "https://x");
  const resource = (u.pathname.replace(/^\/demo\/api\/3\/?/, "").split("/")[0]) || "";
  if (req.method !== "GET") return send(405, { status: "error", message: "solo lectura" });
  if (!resource) return send(200, { resources: ["familias", "productos", "variantes", "facturaclientes", "lineafacturaclientes", "tpvterminales", "stocks", "tpvagentes", "impuestos", "empresas"] });
  if (resource === "facturaclientes") {
    const like = u.searchParams.get("filter[observaciones_like]");
    return send(200, FACT.filter((f) => !like || f.observaciones.toLowerCase().includes(like.toLowerCase())));
  }
  if (resource === "lineafacturaclientes") {
    const id = Number(u.searchParams.get("filter[idfactura]") || 0);
    return send(200, (LINES[id] || []).map((l, i) => ({ idlinea: id * 10 + i, idfactura: id, ...l })));
  }
  if (resource === "impuestos") return send(200, [{ codimpuesto: "IVA10", iva: 10 }]);
  if (resource === "empresas") return send(200, [{ idempresa: 1, nombre: "Asador de prueba" }]);
  return send(200, []);
});

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kill(); try { server.close(); } catch {} process.exit(1); }, 240000);
  const out = {};
  let app = null;
  try {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const mockBase = `https://127.0.0.1:${server.address().port}/demo/api/3`;
    const env = {
      ...process.env, TPV_E2E: "1", TPV_MODE: "demo", TPV_E2E_BACKGROUND: SHOT ? "0" : "1", TPV_E2E_REQUIRE_ONLINE: "0", TPV_E2E_ALLOW_WRITES: "0",
      TPV_E2E_BASE_URL: "https://127.0.0.1:9/demo/api/3", TPV_E2E_API_KEY: "", TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-web-delivered-${Date.now()}`),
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

    // Servidor del TPV falso dentro de la pagina: almacen en memoria + registro de peticiones; el resto de llamadas siguen su camino.
    await win.evaluate((mockBase) => {
      window.RECIPOK_API = Object.assign(window.RECIPOK_API || {}, { baseUrl: mockBase, apiKey: "K-PRUEBA" });
      reportClientEvent = () => {};
      getCurrentSlugForReservations = () => "demo";
      try { localStorage.removeItem(API_MISSING_RESOURCES_CACHE_KEY); } catch {}
      apiMissingResourcesSet = new Set(); apiMissingResourcesBaseUrl = ""; apiResourcesCacheSet = null; apiResourcesCacheBaseUrl = "";
      window.__srv = { items: [], posts: [], gets: 0, failPost: false, failGet: false };
      const orig = fetchWithTimeout;
      fetchWithTimeout = async (url, opts, t) => {
        const u = String(url);
        const json = (code, body) => new Response(JSON.stringify(body), { status: code, headers: { "Content-Type": "application/json" } });
        if (u.includes("action=list-web-orders-delivered")) {
          window.__srv.gets += 1;
          return window.__srv.failGet ? json(500, { ok: false, error: "caido" }) : json(200, { ok: true, data: window.__srv.items.slice() });
        }
        if (u.includes("action=set-web-order-delivered")) {
          const b = JSON.parse(opts.body);
          window.__srv.posts.push(b);
          if (window.__srv.failPost) return json(500, { ok: false, error: "servidor caido" });
          const i = window.__srv.items.findIndex((x) => x.idfactura === b.idfactura);
          if (b.delivered && i < 0) window.__srv.items.push({ idfactura: b.idfactura, orderNum: b.orderNum, deliveredAt: new Date().toISOString(), terminalId: b.terminalId, terminalName: b.terminalName, user: b.user });
          if (!b.delivered && i >= 0) window.__srv.items.splice(i, 1);
          return json(200, { ok: true, data: { idfactura: b.idfactura, delivered: b.delivered, items: window.__srv.items.slice() } });
        }
        return orig(url, opts, t);
      };
      // El perfil de prueba no llega a ningun servidor real y el TPV se marcaria sin conexion: aqui se simula que hay red.
      setInterval(() => { try { TPV_STATE.offline = false; } catch {} }, 100);
      window.__printed = [];
      window.__realImprimir = imprimirFacturaHistorica;
      imprimirFacturaHistorica = async (row) => { window.__printed.push(Number(row?.idfactura || 0)); };
      parkedTickets = [];
      try { startParkedModalAutoSync = () => {}; } catch {}
    }, mockBase);

    const waitFor = (fn, arg) => win.evaluate(async ([src, a]) => {
      const f = eval(src);
      for (let i = 0; i < 80; i++) { if (await f(a)) return true; await new Promise((r) => setTimeout(r, 100)); }
      return false;
    }, [fn.toString(), arg]);
    const cards = () => win.evaluate(() => Array.from(document.querySelectorAll("#parkedTicketsList .parked-web-order")).map((d) => ({
      id: d.dataset.webOrder, done: d.classList.contains("parked-web-order-done"), text: d.textContent.replace(/\s+/g, " ").trim(), btn: d.querySelector(".parked-web-deliver-btn")?.textContent.trim(),
    })));

    // --- Lista: «Sin cobrar» no lleva pedidos web; «Todos» si
    await win.evaluate(() => { TPV_STATE.offline = false; openParkedModal(); parkedViewState.filter = "pending"; renderParkedTicketsModal(); });
    await waitFor(() => /Web \(2\)/.test(document.getElementById("parkedFilterWeb")?.textContent || ""));
    const tabsTxt = () => win.evaluate(() => Array.from(document.querySelectorAll("#parkedFilterTabs button")).filter((b) => !b.classList.contains("hidden")).map((b) => b.textContent.trim().replace(/\s+/g, " ")));
    const subTxt = () => win.evaluate(() => Array.from(document.querySelectorAll("#parkedWebSubWrap [data-web-sub]")).map((b) => b.textContent.trim()));
    out.pendingView = await cards();
    out.tabsPending = await tabsTxt();
    await win.evaluate(() => { parkedViewState.filter = "paid"; renderParkedTicketsModal(); });
    out.paidView = await cards();
    await win.evaluate(() => { parkedViewState.filter = "all"; renderParkedTicketsModal(); });
    out.allView = await cards();
    out.webBtnHighlight = await win.evaluate(() => document.getElementById("parkedFilterWeb").classList.contains("has-pending"));
    await win.evaluate(() => document.getElementById("parkedFilterWeb").click());
    await waitFor(() => document.querySelectorAll("#parkedTicketsList .parked-web-order").length >= 2);
    out.webView = await cards();
    out.tabsWeb = await tabsTxt();
    out.webViewActive = await win.evaluate(() => document.getElementById("parkedFilterWeb").classList.contains("is-active"));
    out.webViewTickets = await win.evaluate(() => document.querySelectorAll("#parkedTicketsList .parked-ticket-item:not(.parked-web-order)").length);
    out.subs0 = await subTxt();
    out.orderPending = await win.evaluate(() => Array.from(document.querySelectorAll("#parkedTicketsList .parked-web-order")).map((d) => d.dataset.webOrder).join(","));
    // Busqueda dentro de la vista «Web»: por producto y por algo que no existe
    await win.evaluate(() => { parkedViewState.search = "patatas"; renderParkedTicketsModal(); });
    out.searchHit = await cards();
    await win.evaluate(() => { parkedViewState.search = "zzzz"; renderParkedTicketsModal(); });
    out.searchMiss = await win.evaluate(() => ({ rows: document.querySelectorAll("#parkedTicketsList .parked-web-order").length, msg: document.querySelector("#parkedTicketsList .parked-ticket-empty")?.textContent || "" }));
    await win.evaluate(() => { parkedViewState.search = ""; renderParkedTicketsModal(); });
    if (SHOT) { await sleep(400); await win.screenshot({ path: SHOT }); }

    // --- Imprimir una fila
    await win.evaluate(() => document.querySelector('#parkedTicketsList [data-web-order="101"] .pt-print').click());
    await sleep(500);
    out.printed = await win.evaluate(() => window.__printed.slice());

    // --- Entregado en la lista
    await win.evaluate(() => document.querySelector('#parkedTicketsList [data-web-order="101"] .parked-web-deliver-btn').click());
    await waitFor(() => document.querySelectorAll("#parkedTicketsList .parked-web-order").length === 1);
    out.afterMark = await cards();
    out.subs1 = await subTxt();
    out.post1 = await win.evaluate(() => window.__srv.posts[0]);

    // --- Resumen: lo entregado no cuenta
    out.summary1 = await win.evaluate(async () => {
      const web = await fetchTodayWebOrdersForSummary();
      const s = buildParkedSummaryStats([], "web", web);
      return { orders: s.webOrdersCount, products: s.products.map((p) => [p.name, p.qty]), done: (web.done || []).map((o) => o.idfactura) };
    });

    // --- Ver entregados y desmarcar
    await win.evaluate(() => document.querySelector('#parkedWebSubWrap [data-web-sub="done"]').click());
    await waitFor(() => document.querySelectorAll("#parkedTicketsList .parked-web-order").length === 1);
    out.onlyDone = await cards();
    await win.evaluate(() => document.querySelector('#parkedWebSubWrap [data-web-sub="all"]').click());
    await waitFor(() => document.querySelectorAll("#parkedTicketsList .parked-web-order").length === 2);
    out.showDone = await cards();
    await win.evaluate(() => document.querySelector('#parkedTicketsList [data-web-order="101"] .parked-web-deliver-btn').click());
    await waitFor(() => /Entregados \(0\)/.test(document.querySelector('#parkedWebSubWrap [data-web-sub="done"]')?.textContent || ""));
    out.afterUnmark = await cards();
    out.post2 = await win.evaluate(() => window.__srv.posts[1]);

    // --- Un fallo del servidor al marcar no pierde el pedido
    await win.evaluate(() => { window.__srv.failPost = true; document.querySelector('#parkedTicketsList [data-web-order="102"] .parked-web-deliver-btn').click(); });
    await sleep(1200);
    out.afterFail = await cards();
    out.failToast = await win.evaluate(() => Array.from(document.querySelectorAll("#toastContainer .toast")).map((t) => t.textContent.replace(/\s+/g, " ").trim()).join(" | "));
    await win.evaluate(() => { window.__srv.failPost = false; });

    // --- Otro TPV marca el 102: al refrescar (sincronizacion automatica) desaparece de esta lista
    await win.evaluate(() => { window.__srv.items.push({ idfactura: 102, orderNum: "1002", deliveredAt: new Date().toISOString(), terminalId: "otro", terminalName: "Cocina", user: "ana" }); });
    await win.evaluate(() => refreshWebOrdersForParkedList());
    await waitFor(() => document.querySelectorAll("#parkedTicketsList .parked-web-order").length === 1);
    out.otherTpv = await cards();
    out.otherToggle = await subTxt();
    await win.evaluate(() => { window.__srv.items = []; });

    // --- Si el servidor no da la lista de entregados, se ven todos (ninguno escondido)
    await win.evaluate(() => { window.__srv.items = [{ idfactura: 101, orderNum: "1001", deliveredAt: new Date().toISOString() }]; window.__srv.failGet = true; });
    await win.evaluate(() => refreshWebOrdersForParkedList({ force: true }));
    await waitFor(() => document.querySelectorAll("#parkedTicketsList .parked-web-order").length === 2);
    out.getFail = await cards();
    await win.evaluate(() => { window.__srv.failGet = false; window.__srv.items = []; });
    await win.evaluate(() => refreshWebOrdersForParkedList({ force: true }));
    await waitFor(() => document.querySelectorAll("#parkedTicketsList .parked-web-order").length === 2);

    // --- Resumen de verdad: pestaña Web con botones, marcar desde ahi
    await win.evaluate(() => { document.querySelectorAll(".parked-summary-dialog").forEach((d) => d.remove()); document.getElementById("parkedSummaryBtn")?.click(); });
    await waitFor(() => document.querySelector(".parked-summary-dialog [data-summary-tab]"));
    await win.evaluate(() => document.querySelector('.parked-summary-dialog [data-summary-tab="web"]').click());
    out.sumWeb1 = await win.evaluate(() => ({
      tabs: Array.from(document.querySelectorAll(".parked-summary-dialog [data-summary-tab]")).map((b) => b.textContent.trim()),
      rows: document.querySelectorAll('.parked-summary-dialog [data-web-order-row]').length,
      text: document.querySelector('.parked-summary-dialog [data-summary-section="web"]').textContent.replace(/\s+/g, " ").trim(),
    }));
    await win.evaluate(() => document.querySelector('.parked-summary-dialog [data-summary-section="web"] [data-web-deliver="102"]').click());
    await waitFor(() => document.querySelectorAll('.parked-summary-dialog [data-web-order-row]').length >= 2 && document.querySelectorAll('.parked-summary-dialog [data-web-delivered="1"]').length === 1);
    out.sumWeb2 = await win.evaluate(() => ({
      activeTab: document.querySelector(".parked-summary-dialog [data-summary-tab].is-active")?.getAttribute("data-summary-tab"),
      tabs: Array.from(document.querySelectorAll(".parked-summary-dialog [data-summary-tab]")).map((b) => b.textContent.trim()),
      text: document.querySelector('.parked-summary-dialog [data-summary-section="web"]').textContent.replace(/\s+/g, " ").trim(),
      post: window.__srv.posts[window.__srv.posts.length - 1],
    }));
    await win.evaluate(() => document.querySelector('.parked-summary-dialog [data-summary-section="web"] [data-web-deliver="102"]').click());
    await waitFor(() => document.querySelectorAll('.parked-summary-dialog [data-web-delivered="1"]').length === 0);
    out.sumWeb3 = await win.evaluate(() => ({ text: document.querySelector('.parked-summary-dialog [data-summary-section="web"]').textContent.replace(/\s+/g, " ").trim() }));
    await win.evaluate(() => { try { document.getElementById("msgCancelBtn")?.click(); document.getElementById("msgOkBtn")?.click(); } catch {} });

    // --- Imprimir de verdad (la funcion real, con la factura tal como llega de FacturaScripts): se captura lo que iria a la impresora
    out.realPrint = await win.evaluate(async () => {
      let captured = null, err = "";
      const origPrint = printTicket;
      printTicket = async (t) => { captured = t; };
      try {
        const order = __webOrdersState.pending.find((o) => o.idfactura === 101) || __webOrdersState.done.find((o) => o.idfactura === 101);
        await window.__realImprimir(order.row);
      } catch (e) { err = String(e && e.message || e).slice(0, 200); }
      printTicket = origPrint;
      return { err, numero: captured && captured.numero, total: captured && captured.total, lineas: captured && (captured.lineas || []).map((l) => [l.referencia || l.ref || "", l.cantidad ?? l.qty]) };
    });

    // --- Otra tienda: ni filas ni llamadas al servidor
    await win.evaluate(() => { getCurrentSlugForReservations = () => "otra_tienda"; window.__srv.gets = 0; });
    await win.evaluate(() => { renderParkedTicketsModal(); });
    await sleep(600);
    out.otherStore = { cards: (await cards()).length, gets: await win.evaluate(async () => { await refreshWebOrdersForParkedList(); return window.__srv.gets; }) };
  } catch (e) {
    out.ERROR = String(e && e.message || e).slice(0, 300);
  } finally {
    clearTimeout(hard);
    kill();
    try { server.close(); } catch {}
    const ids = (a) => (a || []).map((c) => c.id).join(",");
    check("La prueba del TPV terminó sin errores", !out.ERROR, out.ERROR || "");
    check("D1 «Todos», «Sin cobrar» y «Cobrados» son solo aparcados: ninguna fila web en ellos y sus contadores no cuentan pedidos web; el boton «Web (2)» aparece aparte", out.pendingView.length === 0 && out.paidView.length === 0 && out.allView.length === 0 && JSON.stringify(out.tabsPending) === JSON.stringify(["Todos (0)", "Sin cobrar (0)", "Cobrados (0)", "Web (2)"]), { p: out.pendingView.length, c: out.paidView.length, a: out.allView.length, t: out.tabsPending });
    check("D1 el boton «Web» se destaca (has-pending) mientras hay pedidos por entregar", out.webBtnHighlight === true, out.webBtnHighlight);
    const all = out.webView || [];
    check("D1 la vista «Web» lleva SOLO los pedidos web (ningun aparcado), queda marcada, y empieza en «Por entregar» con «Todos web (2) / Por entregar (2) / Entregados (0)»", ids(all).split(",").sort().join() === "101,102" && out.webViewTickets === 0 && out.webViewActive === true && JSON.stringify(out.subs0) === JSON.stringify(["Todos web (2)", "Por entregar (2)", "Entregados (0)"]), { w: ids(all), t: out.webViewTickets, a: out.webViewActive, s: out.subs0 });
    check("D1 en la vista «Web» cada pedido sale con su cliente, lo que lleva, el importe y el boton «Entregado»", all.every((c) => c.btn === "Entregado") && /Juan Pérez/.test((all.find((c) => c.id === "101") || {}).text || "") && /2 x Pollo asado, 1 x Patatas/.test((all.find((c) => c.id === "101") || {}).text || "") && !/Gastos/.test((all.find((c) => c.id === "101") || {}).text || "") && /Por entregar/i.test((all.find((c) => c.id === "101") || {}).text || ""), all);
    check("D13 «Por entregar» pone primero el pedido que lleva mas esperando (101 antes que 102)", out.orderPending === "101,102", out.orderPending);
    check("D13 la busqueda funciona dentro de «Web»: «patatas» deja solo el 101; un texto sin resultados avisa", ids(out.searchHit) === "101" && out.searchMiss.rows === 0 && /No hay pedidos web para esa busqueda/.test(out.searchMiss.msg), { h: ids(out.searchHit), m: out.searchMiss });
    check("D2 el boton de imprimir de una fila imprime ESA factura", JSON.stringify(out.printed) === "[101]", out.printed);
    check("D3 «Entregado» manda al servidor la factura, el nº de pedido, la tienda, el terminal y el usuario (y sin delivered=false)", out.post1 && out.post1.idfactura === 101 && out.post1.orderNum === "1001" && out.post1.delivered === true && out.post1.slug === "demo" && "terminalId" in out.post1 && "terminalName" in out.post1 && "user" in out.post1 && "codalmacen" in out.post1, out.post1);
    check("D3 tras marcarlo el pedido sale de «Por entregar» (queda 1) y las subvistas pasan a «Todos web (2) / Por entregar (1) / Entregados (1)»", ids(out.afterMark) === "102" && JSON.stringify(out.subs1) === JSON.stringify(["Todos web (2)", "Por entregar (1)", "Entregados (1)"]), { after: out.afterMark, s: out.subs1 });
    const s1 = out.summary1 || {};
    check("D4 en el Resumen lo entregado ya no cuenta: 1 pedido web, 1 pollo y sin patatas; y viene en «done»", s1.orders === 1 && JSON.stringify(s1.products) === JSON.stringify([["Pollo asado", 1]]) && JSON.stringify(s1.done) === "[101]", s1);
    check("D5 la subvista «Entregados» solo lleva el 101 y «Todos» los dos; el entregado muestra «Desmarcar» y quien/cuando", ids(out.onlyDone) === "101" && ids(out.showDone).split(",").sort().join() === "101,102" && (out.showDone.find((c) => c.id === "101") || {}).btn === "Desmarcar" && (out.showDone.find((c) => c.id === "101") || {}).done === true && /Entregado a las/.test((out.showDone.find((c) => c.id === "101") || {}).text || ""), { d: out.onlyDone, a: out.showDone });
    check("D5 «Desmarcar» lo devuelve a pendientes (delivered=false al servidor) y «Entregados» vuelve a 0", ids(out.afterUnmark).split(",").sort().join() === "101,102" && (out.afterUnmark || []).every((c) => c.btn === "Entregado" && !c.done) && out.post2 && out.post2.delivered === false && out.post2.idfactura === 101, { a: out.afterUnmark, p: out.post2 });
    check("D6 si el servidor falla al marcar, el pedido sigue en la lista con su boton activo y se avisa", ids(out.afterFail).split(",").sort().join() === "101,102" && (out.afterFail || []).every((c) => c.btn === "Entregado") && /No se pudo guardar/.test(out.failToast || ""), { a: out.afterFail, t: out.failToast });
    check("D7 si OTRO TPV marca un pedido, esta lista lo refleja al refrescar (el 102 pasa a entregado con quien/cuando y el 101 sigue pendiente)", (out.otherTpv || []).length === 2 && (out.otherTpv.find((c) => c.id === "101") || {}).done === false && (out.otherTpv.find((c) => c.id === "102") || {}).done === true && /Cocina · ana/.test((out.otherTpv.find((c) => c.id === "102") || {}).text || "") && (out.otherToggle || []).some((h) => /Entregados \(1\)/.test(h)), { c: out.otherTpv, t: out.otherToggle });
    check("D8 si el servidor no da la lista de entregados, se ven todos los pedidos (no se esconde ninguno)", ids(out.getFail).split(",").sort().join() === "101,102", out.getFail);
    const w1 = out.sumWeb1 || {}, w2 = out.sumWeb2 || {}, w3 = out.sumWeb3 || {};
    check("D9 la pestaña «Web» del Resumen lista los 2 pedidos con «Entregado»", w1.rows === 2 && /Pedido web #1001/.test(w1.text || "") && /Pedido web #1002/.test(w1.text || "") && (w1.text.match(/Entregado/g) || []).length >= 2, w1);
    check("D9 marcar desde el Resumen guarda en el servidor, deja la pestaña «Web» activa, rehace las cifras (1 pedido) y ofrece «Desmarcar»", w2.activeTab === "web" && w2.post && w2.post.idfactura === 102 && w2.post.delivered === true && /Desmarcar/.test(w2.text || "") && /Entregados hoy \(1\)/.test(w2.text || "") && JSON.stringify(w2.tabs).includes("Web"), w2);
    check("D9 la pestaña «Web» muestra cuantos pedidos quedan por entregar (no «Web (0)»): antes de marcar 2, tras marcar 1", (w1.tabs || []).some((x) => x === "Web (2)") && (w2.tabs || []).some((x) => x === "Web (1)"), { a: w1.tabs, b: w2.tabs });
    check("D9 «Desmarcar» en el Resumen vuelve a dejar los 2 pendientes", !/Desmarcar/.test(w3.text || "") && /Pedido web #1002/.test(w3.text || ""), w3);
    const rp = out.realPrint || {};
    check("D12 imprimir con la funcion real acepta la factura del pedido web tal como llega de FacturaScripts y manda a la impresora el numero, el total y sus lineas", rp.err === "" && /FAC101/.test(String(rp.numero || "")) && Number(rp.total) === 27.5 && (rp.lineas || []).length >= 2, rp);
    check("D10 en otra tienda (sin la funcion) no hay filas ni se pregunta al servidor por entregados", out.otherStore && out.otherStore.cards === 0 && out.otherStore.gets === 0, out.otherStore);
    const code = fs.readFileSync(path.join(ROOT, "renderer.js"), "utf8");
    const fnStart = code.indexOf("async function setWebOrderDelivered"), fnEnd = code.indexOf("async function printWebOrderTicket");
    const fnText = fnStart > 0 && fnEnd > fnStart ? code.slice(fnStart, fnEnd) : "";
    check("D11 la marca se guarda en el servidor del TPV (set-web-order-delivered) y NO se escribe en la factura de FacturaScripts", /action=set-web-order-delivered/.test(fnText) && !/facturaclientes|fetchApiResourceWithParams|PATCH|PUT/.test(fnText), fnText.slice(0, 80));

    const bad = checks.filter((c) => !c[1]);
    checks.forEach(([n, ok, d]) => console.log((ok ? "[OK]   " : "[FAIL] ") + n + (!ok && d ? " -> " + d : "")));
    console.log("RESULTADO: " + (checks.length - bad.length) + " OK, " + bad.length + " FAIL");
    process.exit(bad.length ? 1 : 0);
  }
})();
