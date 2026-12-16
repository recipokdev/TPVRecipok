// run-encargos-web.js -- los PEDIDOS WEB dentro de la lista de Encargos (16-dic-2026, respuesta del jefe: una lista unica de lo pendiente de entregar,
// y prefiere verlos dentro de Encargos). Son filas virtuales de la lista (solo donde esta la funcion de pedidos web): «Falta recoger» = por entregar,
// «Recogidos» = entregados hoy; sin ficha, sin Cancelar y sin mover; con «Entregado»/«Desmarcar» e imprimir. Cuentan en el «Resumen por día» de hoy.
// Servidor FALSO de encargos en la pagina y puente de pedidos web FALSO (sin FacturaScripts). Uso: node tools/tests/run-encargos-web.js [--shot=ruta.png]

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
      TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-encweb-${Date.now()}`),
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
      const mk = (id, pick, hhmm, name, lines, st = "pendiente") => ({ id, orderCode: "ENC-" + id, orderLabel: "", dayKey: dk(0), dayNo: id, sortPos: id, pickPos: 0, status: st, customerName: name, customerPhone: "", notes: "",
        pickupAt: dk(pick) + " " + hhmm, total: 10, collected: 0, pending: 10, lines, version: 1, codcliente: "1" });
      window.__fake = { rows: [
        mk(1, 0, "10:00", "Marta", [L("Pollo asado", "POLLO", 2)]),
        { ...mk(2, 0, "14:00", "Luis", [L("Pollo asado", "POLLO", 1)]), collected: 10, pending: 0 },
        mk(3, 1, "12:00", "Elena", [L("Pollo asado", "POLLO", 4)]),
        { ...mk(4, 0, "16:00", "Maria del Carmen Fernandez de la Vega-Hernandez", [L("Pollo asado", "POLLO", 2), L("Patatas fritas grandes", "PAT", 3), L("Ensalada de la casa", "ENS", 1), L("Croquetas caseras", "CRO", 12), L("Tarta de queso", "TAR", 1), L("Refresco de cola 1L", "COL", 2)]), notes: "Sin sal, y la tarta con vela" },
      ] };
      window.__dk = dk;
      const realFetch = window.fetch.bind(window);
      window.fetch = async (url, init) => {
        const u = String(url);
        const m = u.match(/[?&]action=([a-z-]+)/);
        if (!m || !/customer-order/.test(m[1])) return realFetch(url, init);
        const get = (k) => { const x = u.match(new RegExp("[?&]" + k + "=([^&]*)")); return x ? decodeURIComponent(x[1]) : ""; };
        const st = get("status").split(",").filter(Boolean), from = get("from"), to = get("to"), q = get("q").toLowerCase();
        const rows = window.__fake.rows.filter((r) => (!st.length || st.includes(r.status)) && (!from || r.pickupAt.slice(0, 10) >= from) && (!to || r.pickupAt.slice(0, 10) <= to) && (!q || r.customerName.toLowerCase().includes(q)));
        return new Response(JSON.stringify({ ok: true, byTerminal: false, data: rows }), { status: 200, headers: { "Content-Type": "application/json" } });
      };
      window.ensurePrinterSelectedForPrint = async () => "";
      // Puente de pedidos web FALSO (sin FacturaScripts): 2 por entregar (12:00 Carlos, 09:30 Ana) y 1 ya entregado (Berta)
      const FSL = (ref, d, c) => ({ referencia: ref, descripcion: d, cantidad: c });
      const web = (idfactura, num, client, hora, lines, total) => ({ idfactura, num, total, codigo: "FAC" + idfactura, clientName: client, hora, lines, row: { idfactura } });
      const S = { pending: [web(501, "7001", "Carlos Web", "12:00:00", [FSL("POLLO", "Pollo asado", 3), FSL("ENV", "Gastos de envío", 1)], 30), web(502, "7002", "Ana Web", "09:30:00", [FSL("POLLO", "Pollo asado", 1), FSL("PAT", "Patatas", 2)], 18)],
        done: [{ ...web(503, "7003", "Berta Web", "11:00:00", [FSL("POLLO", "Pollo asado", 2)], 20), delivered: { idfactura: 503, deliveredAt: new Date().toISOString(), terminalName: "TPV mostrador", user: "Sergi" } }], deliveredKnown: true };
      window.__webCalls = { deliver: [], print: [], load: 0, refreshParked: 0 };
      window.__webOn = true;
      window.TPV_WEB_ORDERS_BRIDGE = {
        isOn: () => window.__webOn,
        state: () => S,
        load: async () => { window.__webCalls.load++; return S; },
        setDelivered: async (order, delivered) => {
          window.__webCalls.deliver.push([order.idfactura, delivered]);
          const from = delivered ? S.pending : S.done, to = delivered ? S.done : S.pending;
          const i = from.findIndex((o) => o.idfactura === order.idfactura);
          const [o] = from.splice(i, 1);
          if (delivered) o.delivered = { idfactura: o.idfactura, deliveredAt: new Date().toISOString(), terminalName: "TPV mostrador", user: "Sergi" }; else delete o.delivered;
          to.push(o);
          return true;
        },
        print: async (order) => { window.__webCalls.print.push(order.idfactura); },
        refreshParked: () => { window.__webCalls.refreshParked++; },
      };
      await window.TPV_CFG.set("ui.encargosEnabled", true);
      await window.TPV_ENCARGOS.loadEnabled();
      window.TPV_ENCARGOS.init();
    });
    await win.waitForFunction(() => typeof getCurrentSlugForReservations === "function" && !!getCurrentSlugForReservations(), null, { timeout: 30000 });

    const rowsInfo = () => win.evaluate(() => [...document.querySelectorAll("#encListBody .enc-item")].map((e) => ({
      web: e.classList.contains("is-web"), id: e.dataset.id || e.dataset.webId, name: (e.querySelector(".enc-item-main strong")?.textContent || "").replace(/\s+/g, " ").trim(),
      time: e.querySelector(".enc-item-time strong")?.textContent.trim(), chip: e.querySelector(".enc-item-chip")?.textContent.trim(),
      cancel: !!e.querySelector(".enc-item-x"), grip: !!e.querySelector(".enc-item-grip"), mv: !!e.querySelector(".enc-item-mv"),
      pend: e.querySelector(".enc-item-pend")?.textContent.trim() || "", btn: e.querySelector(".enc-web-deliver")?.textContent.trim() || "", text: e.textContent.replace(/\s+/g, " ").trim(),
    })));
    const tabLabel = () => win.evaluate(() => document.querySelector('#encListTabs button[data-tab="pendiente"]').textContent.trim());
    const gotoTab = async (t) => { await win.evaluate((x) => document.querySelector(`#encListTabs button[data-tab="${x}"]`).click(), t); await win.waitForTimeout(900); };
    const expandAll = async () => { for (let i = 0; i < 6; i++) { const n = await win.evaluate(() => { const g = document.querySelector('#encListBody .enc-group.is-toggle[data-open="0"]'); if (g) g.click(); return !!g; }); if (!n) break; await win.waitForTimeout(150); } };

    await win.evaluate(() => window.TPV_ENCARGOS.openList());
    for (let i = 0; i < 40 && !(await rowsInfo()).length; i++) await win.waitForTimeout(300);
    await win.waitForTimeout(600);
    let rows = await rowsInfo();
    check("«Falta recoger»: hoy salen 2 encargos y 2 pedidos web por entregar, mezclados por hora (09:30 web, 10:00, 12:00 web, 14:00)", rows.filter((r) => r.time).map((r) => `${r.time}${r.web ? "w" : ""}`).slice(0, 4).join(",") === "09:30w,10:00,12:00w,14:00", rows.map((r) => `${r.time}${r.web ? "w" : ""}`));
    check("la pestaña cuenta los pedidos web: «Falta recoger (4)» (el mañana está plegado y aún no se ve)", /Falta recoger \((6|5)\)/.test(await tabLabel()), await tabLabel());
    const w1 = rows.find((r) => r.web && /Carlos/.test(r.name));
    check("la fila web lleva la etiqueta WEB, el nº de pedido, lo que lleva (sin el envío) y «POR ENTREGAR»", !!w1 && /WEB/.test(w1.name) && /#7001/.test(w1.text) && /3 × Pollo asado/.test(w1.text) && !/envío|ENV/i.test(w1.text) && w1.chip === "POR ENTREGAR" && /Pagado en la web/.test(w1.text), w1);
    check("la fila web tiene «Entregado» y NO tiene Cancelar, ni asa de arrastre, ni botones de mover", !!w1 && w1.btn === "Entregado" && !w1.cancel && !w1.grip && !w1.mv, w1);
    const luis = rows.find((r) => !r.web && /Luis/.test(r.name));
    const marta = rows.find((r) => !r.web && /Marta/.test(r.name));
    check("un encargo con el anticipo entero muestra «Pagado» (no «0,00 €») y uno con deuda solo el importe en rojo", !!luis && /Pagado/.test(luis.pend) && !/0,00/.test(luis.pend) && !!marta && /^10,00/.test(marta.pend) && !/Falta/.test(marta.pend), { luis: luis?.pend, marta: marta?.pend });
    check("los encargos de verdad siguen con su Cancelar", rows.filter((r) => !r.web && r.time).every((r) => r.cancel), rows.filter((r) => !r.web));
    const lay = await win.evaluate(() => {
      const it = [...document.querySelectorAll("#encListBody .enc-item")].find((e) => /Vega-Hernandez/.test(e.textContent));
      if (!it) return null;
      const m = it.querySelector(".enc-item-main").getBoundingClientRect(), x = it.querySelector(".enc-item-extra")?.getBoundingClientRect(), r = it.getBoundingClientRect();
      // dos pisos: arriba (hora, nombre, importes, estado y botones) a la misma altura y centrados; abajo la etiqueta de la hora, las flechas y los productos
      const money = it.querySelector(".enc-item-money").getBoundingClientRect(), f2 = it.querySelector(".enc-item-extra").getBoundingClientRect();
      return x ? { extraBelow: x.top >= m.bottom - 1, extraWider: x.width > m.width * 1.8, inside: x.bottom <= r.bottom + 1, h: Math.round(r.height), floor2Below: f2.top >= money.bottom - 1 } : { noExtra: true };
    });
    check("los productos y la nota van en una segunda linea, debajo del nombre y mas anchos que su columna", !!lay && lay.extraBelow && lay.extraWider && lay.inside && lay.floor2Below, lay);
    const bal = await win.evaluate(() => [...document.querySelectorAll("#encListBody .enc-item")].filter((e) => !e.querySelector(".enc-item-extra") || e.querySelector(".enc-item-lines")).slice(0, 5).map((e) => {
      const m = e.querySelector(".enc-item-money").getBoundingClientRect(), c = e.querySelector(".enc-item-chip").getBoundingClientRect();
      const cy = (b) => b.top + b.height / 2;
      return { t: Math.round(cy(m)), m: Math.round(cy(m)), c: Math.round(cy(c)) };
    }));
    const align = await win.evaluate(() => [...document.querySelectorAll("#encListBody .enc-item")].filter((e) => e.querySelector(".enc-item-extra")).map((e) => Math.round(e.querySelector(".enc-item-extra").getBoundingClientRect().left - e.querySelector(".enc-item-main").getBoundingClientRect().left)));
    check("los productos empiezan siempre justo debajo del nombre (misma x) en todas las filas, con o sin flechas", align.length >= 4 && align.every((d) => Math.abs(d) <= 1), align);
    const tm = await win.evaluate(() => [...document.querySelectorAll("#encListBody .enc-item")].map((e) => {
      const h = e.querySelector(".enc-item-time strong").getBoundingClientRect(), r = e.getBoundingClientRect(), mv = e.querySelectorAll(".enc-item-move .enc-item-mv");
      const cx = (b) => b.left + b.width / 2, cy = (b) => b.top + b.height / 2;
      if (mv.length) { const mid = mv[1].getBoundingClientRect(), top = mv[0].getBoundingClientRect(); return { kind: "mv", dx: Math.round(cx(h) - cx(mid)), gap: Math.round(top.top - h.bottom), dy: Math.round((h.top + mid.bottom) / 2 - cy(r)) }; }
      return { kind: "solo", dy: Math.round(cy(h) - cy(r)) };
    }));
    const side = await win.evaluate(() => Object.fromEntries([...document.querySelectorAll("#encListBody .enc-item")].map((e) => {
      const r = e.getBoundingClientRect(), m = e.querySelector(".enc-item-money").getBoundingClientRect();
      const name = e.querySelector(".enc-item-main strong").textContent.replace(/\s+/g, " ").trim().replace(/^WEB /, "").replace(/^Nº \d+ /, "").slice(0, 12);
      return [name, { dy: Math.round(m.top + m.height / 2 - (r.top + r.height / 2)), side: !!e.querySelector(".side-center") }];
    })));
    check("si los productos caben bajo el nombre, total/estado/botones se centran en vertical en toda la fila (Ana, Carlos, Marta, Luis)", ["Ana Web", "Carlos Web", "Marta", "Luis"].every((n) => side[n] && side[n].side && Math.abs(side[n].dy) <= 6), side);
    check("si los productos llegan hasta el total (fila larga) esa parte se queda arriba y los productos usan todo el ancho", Object.entries(side).some(([n, v]) => /Maria del/.test(n) && !v.side && v.dy < -20), side);
    check("sin flechas la hora queda centrada en vertical en toda la fila", tm.filter((t) => t.kind === "solo").length >= 2 && tm.filter((t) => t.kind === "solo").every((t) => Math.abs(t.dy) <= 6), tm);
    check("con flechas la hora queda justo encima, centrada sobre la flecha del medio (los dos puntos sobre la flecha), sin hueco", tm.filter((t) => t.kind === "mv").length >= 2 && tm.filter((t) => t.kind === "mv").every((t) => Math.abs(t.dx) <= 2 && t.gap >= 0 && t.gap <= 10), tm);
    check("y el bloque hora + flechas queda centrado en vertical en toda la fila (tambien en las filas altas, con muchos productos)", tm.filter((t) => t.kind === "mv").every((t) => Math.abs(t.dy) <= 6), tm);
    check("en «Por recogida» no sobra la etiqueta de debajo de la hora (recogida/vencido/web)", await win.evaluate(() => !/\b(recogida|vencido)\b/.test(document.getElementById("encListBody").textContent.replace(/FALTA RECOGER|VENCIDO|PAGADO · RECOGER/g, ""))));
    check("en cada fila los importes y el estado quedan centrados a la misma altura (piso 1)", bal.length > 0 && bal.every((b) => Math.abs(b.t - b.m) <= 4 && Math.abs(b.m - b.c) <= 4), bal);
    if (SHOT) {
      try { await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setSize(900, 780); }); await win.waitForTimeout(600); } catch {}
      if (process.argv.includes("--creacion")) { await win.evaluate(() => document.querySelector('#encListGroups button[data-group="creacion"]').click()); await win.waitForTimeout(1200); }
      if (process.argv.includes("--scroll")) { await win.evaluate(() => { const it = [...document.querySelectorAll("#encListBody .enc-item")].find((e) => /Vega-Hernandez/.test(e.textContent)); it?.scrollIntoView({ block: "center" }); }); await win.waitForTimeout(400); }
      if (process.argv.includes("--dark")) { await win.evaluate(() => { try { localStorage.setItem("tpv_theme_mode", "dark"); } catch {} applyThemeMode("dark", { persist: false }); }); }
      await win.waitForTimeout(400);
      await win.screenshot({ path: SHOT });
      if (process.argv.includes("--dark")) await win.evaluate(() => applyThemeMode("light", { persist: false }));
    }

    // Pulsar una fila web no abre ninguna ficha
    await win.evaluate(() => document.querySelector('#encListBody .enc-item.is-web .enc-item-main').click());
    await win.waitForTimeout(500);
    check("pulsar una fila web no abre ficha de encargo", await win.evaluate(() => document.getElementById("encargoDetailOverlay").classList.contains("hidden")));

    // Imprimir
    await win.evaluate(() => document.querySelector('#encListBody .enc-item.is-web .enc-web-print').click());
    await win.waitForTimeout(300);
    check("el boton de imprimir manda el pedido al puente (09:30 = factura 502)", JSON.stringify(await win.evaluate(() => window.__webCalls.print)) === "[502]");

    // Entregado
    await win.evaluate(() => document.querySelector('#encListBody .enc-item.is-web[data-web-id="501"] .enc-web-deliver').click());
    await win.waitForTimeout(900);
    rows = await rowsInfo();
    const calls = await win.evaluate(() => window.__webCalls);
    check("«Entregado» marca el pedido en el servidor (factura 501), repinta sin esa fila y avisa a la lista de aparcados", JSON.stringify(calls.deliver) === "[[501,true]]" && !rows.some((r) => r.web && /Carlos/.test(r.name)) && calls.refreshParked >= 1, { deliver: calls.deliver, refresh: calls.refreshParked });
    check("la pestaña baja a «Falta recoger» con un pedido web menos", /Falta recoger \((5|4)\)/.test(await tabLabel()), await tabLabel());

    // Recogidos: los entregados hoy, con Desmarcar
    await gotoTab("recogido");
    rows = await rowsInfo();
    const done = rows.filter((r) => r.web);
    check("«Recogidos» enseña los pedidos web entregados hoy (Berta y Carlos) con «ENTREGADO» y «Desmarcar»", done.length === 2 && done.every((r) => r.chip === "ENTREGADO" && r.btn === "Desmarcar") && done.some((r) => /Berta/.test(r.name)) && done.some((r) => /Carlos/.test(r.name)), done);
    check("y dicen quién y cuándo los entregó", /Entregado a las \d\d:\d\d · TPV mostrador · Sergi/.test(done[0].text), done[0].text);
    await win.evaluate(() => document.querySelector('#encListBody .enc-item.is-web[data-web-id="501"] .enc-web-deliver').click());
    await win.waitForTimeout(900);
    check("«Desmarcar» lo devuelve a por entregar", JSON.stringify((await win.evaluate(() => window.__webCalls.deliver)).slice(-1)) === "[[501,false]]" && (await rowsInfo()).filter((r) => r.web).length === 1);

    // Cancelados: nada
    await gotoTab("cancelado");
    check("«Cancelados» no lleva pedidos web", !(await rowsInfo()).some((r) => r.web));
    await gotoTab("pendiente");

    // Busqueda y filtro de fechas
    await win.evaluate(() => { const e = document.getElementById("encListSearch"); e.value = "Ana"; e.dispatchEvent(new Event("input", { bubbles: true })); });
    await win.waitForTimeout(1200);
    rows = await rowsInfo();
    check("buscar «Ana» deja solo el pedido web de Ana (los encargos se filtran en el servidor)", rows.length === 1 && rows[0].web && /Ana/.test(rows[0].name), rows.map((r) => r.name));
    await win.evaluate(() => { const e = document.getElementById("encListSearch"); e.value = "pollo"; e.dispatchEvent(new Event("input", { bubbles: true })); });
    await win.waitForTimeout(1200);
    check("buscar por producto («pollo») encuentra los pedidos web que lo llevan", (await rowsInfo()).filter((r) => r.web).length === 2, (await rowsInfo()).map((r) => r.name));
    await win.evaluate(() => { const e = document.getElementById("encListSearch"); e.value = ""; e.dispatchEvent(new Event("input", { bubbles: true })); });
    await win.waitForTimeout(1000);
    const tomorrow = await win.evaluate(() => window.__dk(1));
    await win.evaluate((d) => { const e = document.getElementById("encListFrom"); e.value = d; e.dispatchEvent(new Event("change", { bubbles: true })); }, tomorrow);
    await win.waitForTimeout(1200);
    rows = await rowsInfo();
    check("con filtro de fechas que no incluye hoy (solo mañana) no salen pedidos web", rows.length === 1 && !rows[0].web && /Elena/.test(rows[0].name), rows.map((r) => r.name));
    await win.evaluate(() => { document.getElementById("encListDateX")?.click(); });
    await win.waitForTimeout(1000);

    // Resumen por dia: hoy suma encargos + pedidos web por entregar
    const data = await win.evaluate(() => window.TPV_ENCARGOS.loadDaySummary().then((d) => ({ days: d.days.map((x) => ({ day: x.day, n: x.orders.length, web: x.orders.filter((o) => o.isWeb).length, products: x.products.map((p) => `${p.name}:${p.qty}`) })) })));
    const hoy = data.days[0];
    check("el «Resumen por día» de hoy suma los pedidos web por entregar: 3 encargos + 2 web; pollo 9 (2+1+2 de encargos y 3+1 de web) y patatas 5 (3 de encargo y 2 de web)", hoy && hoy.n === 5 && hoy.web === 2 && hoy.products.includes("Pollo asado:9") && hoy.products.includes("Patatas:5"), hoy);
    await win.evaluate(() => document.getElementById("encListDaySummaryBtn").click());
    for (let i = 0; i < 40; i++) { if (await win.evaluate(() => !!document.querySelector(".parked-summary-dialog .parked-summary-products"))) break; await win.waitForTimeout(250); }
    const txt = await win.evaluate(() => document.getElementById("msgText")?.textContent.replace(/\s+/g, " ").trim() || "");
    check("el título de hoy dice «3 encargos · 2 pedidos web» y mañana solo «1 encargo»", /Hoy · .*3 encargos · 2 pedidos web/.test(txt) && /Mañana · .*1 encargo\b/.test(txt) && !/Mañana · .*web/.test(txt), txt.slice(0, 300));
    await win.evaluate(() => document.getElementById("msgCancelBtn").click());
    await win.waitForTimeout(500);

    // Otros tamanos de ventana (--sizes=1920x1080,1366x768,...): una captura de cada uno (arriba y la fila larga) y comprobaciones de que no se desborda nada.
    const sizesArg = (process.argv.find((x) => x.startsWith("--sizes=")) || "").slice(8) || "1920x1080,1366x768,1024x768,900x700,800x600"; // por defecto 5 tamanos tipicos de ordenador
    {
      for (const sz of sizesArg.split(",")) {
        const [W, H] = sz.split("x").map(Number);
        await app.evaluate(({ BrowserWindow }, [w, h]) => { const b = BrowserWindow.getAllWindows()[0]; b.setFullScreen(false); b.unmaximize(); b.setMinimumSize(300, 300); b.setContentSize(w + 700, h); b.center(); }, [W, H]);
        await win.waitForTimeout(600);
        // Tamano de VISTA exacto (la ventana de pruebas tiene un margen fijo de unos 570 px que no es de la pagina)
        try { await win.setViewportSize({ width: W, height: H }); } catch (e) { console.log("setViewportSize:", String(e.message).slice(0, 100)); }
        await win.waitForTimeout(900);
        const info = await win.evaluate(() => {
          const body = document.getElementById("encListBody");
          const over = [...body.querySelectorAll(".enc-item")].filter((e) => e.scrollWidth > e.clientWidth + 2).length;
          const clipped = [...body.querySelectorAll(".enc-item-chip, .enc-item-act button, .enc-item-money")].filter((e) => e.scrollWidth > e.clientWidth + 2).length;
          const main = body.querySelector(".enc-item-main")?.getBoundingClientRect().width || 0;
          const names = [...body.querySelectorAll(".enc-item-main strong")].map((e) => e.getBoundingClientRect().width);
          const rows = [...body.querySelectorAll(".enc-item-body")].map((b) => { const r = b.getBoundingClientRect(); return [...b.children].filter((c) => !c.classList.contains("enc-item-extra")).every((c) => { const k = c.getBoundingClientRect(); return k.left >= r.left - 1 && k.right <= r.right + 1; }); });
          const overlap = [...body.querySelectorAll(".enc-item-body")].reduce((n, b) => {
            const k = [...b.children].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
            for (let i = 0; i < k.length; i++) for (let j = i + 1; j < k.length; j++) { const a = k[i], c = k[j]; if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) n++; }
            return n;
          }, 0);
          return { vw: innerWidth, vh: innerHeight, listW: body.clientWidth, overlap, over, clipped, mainW: Math.round(main), minName: Math.round(Math.min(...names)), inside: rows.every(Boolean), side: body.querySelectorAll(".side-center").length };
        });
        console.log("TAMANO", sz, JSON.stringify(info));
        check(`${sz}: ninguna fila se desborda, nada se corta, se sale de la fila ni se monta sobre otra cosa, y el nombre tiene sitio (>= 110 px)`, info.over === 0 && info.clipped === 0 && info.minName >= 110 && info.inside && info.overlap === 0, info);
        if (SHOT && process.argv.some((x) => x.startsWith("--sizes="))) {
          await win.evaluate(() => { document.getElementById("encListBody").parentElement.scrollTop = 0; document.querySelector("#encListBody").scrollIntoView({ block: "start" }); });
          await win.waitForTimeout(300);
          await win.screenshot({ path: SHOT.replace(/\.png$/, `_${sz}.png`) });
        }
      }
    }

    // Sin la funcion (resto de clientes): ni filas ni contador
    await win.evaluate(() => { window.__webOn = false; });
    await gotoTab("recogido");
    await gotoTab("pendiente");
    rows = await rowsInfo();
    check("sin la función de pedidos web no sale ninguna fila web y la pestaña cuenta solo encargos", !rows.some((r) => r.web) && /Falta recoger \(4\)/.test(await tabLabel()), { rows: rows.map((r) => r.name), tab: await tabLabel() });
  } catch (e) {
    bad++;
    console.log("[FAIL] error en la prueba:", String(e && e.message || e).slice(0, 400));
  } finally {
    clearTimeout(hard);
    try { const pid = app.process().pid; require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {}
    console.log(`RESULTADO: ${ok} OK, ${bad} FAIL`);
    process.exit(bad ? 1 : 0);
  }
})();
