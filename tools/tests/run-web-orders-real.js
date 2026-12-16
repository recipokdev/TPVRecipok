// run-web-orders-real.js -- prueba MANUAL (no entra en npm test): los pedidos web con FacturaScripts REAL, en la tienda de pruebas zz_bateria_tpv
// (perfil persistente tpvrecipok-2tpv-zz_bateria_tpv-1, con sesion y caja ya abiertas; nunca teclea PIN). Crea 2 facturas «Pedido web #9990x» con lineas
// libres (sin stock, sin caja, sin imprimir), mira la lista de Encargos, «Entregado»/«Desmarcar» contra el servidor real y el Resumen, y BORRA las facturas.
// Uso: node tools/tests/run-web-orders-real.js [--shot=C:/tmp/carpeta]
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os");
const { execSync } = require("child_process");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const SHOT = (process.argv.find((a) => a.startsWith("--shot=")) || "").slice(7);
let ok = 0, bad = 0;
const check = (n, c, x) => { if (c) { ok++; console.log("[OK]   " + n); } else { bad++; console.log("[FAIL] " + n + (x !== undefined ? " -> " + JSON.stringify(x) : "")); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const hard = setTimeout(() => { console.log("[FAIL] no termino a tiempo"); process.exit(1); }, 280000);
  const dir = path.join(os.tmpdir(), "tpvrecipok-2tpv-zz_bateria_tpv-1");
  const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: dir, TPV_TEST_LABEL: "web-real" };
  delete env.TPV_E2E; delete env.TPV_E2E_USER_DATA; delete env.TPV_MODE;
  const app = await electron.launch({ args: [ROOT], cwd: ROOT, env });
  const pid = app.process().pid;
  let win = null; const created = [];
  try {
    const t0 = Date.now();
    while (!win && Date.now() - t0 < 60000) {
      for (const w of app.windows()) if (await w.evaluate(() => !!document.getElementById("cashHeaderBtn")).catch(() => false)) { win = w; break; }
      if (!win) await sleep(1000);
    }
    await win.waitForFunction(() => typeof currentTerminal !== "undefined" && !!currentTerminal && typeof cashSession !== "undefined" && typeof cashSession.open === "boolean" && !!window.TPV_WEB_ORDERS_BRIDGE, null, { timeout: 40000 });
    await sleep(8000);
    const st = await win.evaluate(() => ({ slug: getCurrentSlugForReservations(), caja: cashSession.open, web: isWebOrdersFeatureOn(), enc: window.TPV_ENCARGOS?.isEnabled?.() }));
    check("sesion de la tienda de pruebas, caja abierta y funcion de pedidos web activa", st.slug === "zz_bateria_tpv" && st.caja && st.web && st.enc, st);
    if (!(st.slug === "zz_bateria_tpv")) throw new Error("no es la tienda de pruebas: no sigo");

    // 0) limpiar marcas de entregado que pudieran quedar de pruebas anteriores con estos numeros
    // 1) crear 2 pedidos web de prueba (lineas libres: sin referencia -> sin stock)
    const mk = (num, client, lines) => win.evaluate(async ({ num, client, lines }) => {
      const cfg = window.RECIPOK_API; const base = cfg.baseUrl.replace(/\/+$/, "");
      const body = new URLSearchParams();
      body.append("codcliente", String(currentTerminal?.codcliente || "1"));
      body.append("codalmacen", String(getCurrentWarehouseCode() || ""));
      body.append("observaciones", `Pedido web #${num}`);
      body.append("pagada", "0");
      body.append("lineas", JSON.stringify(lines));
      const r = await fetch(`${base}/crearFacturaCliente`, { method: "POST", headers: { Accept: "application/json", Token: cfg.apiKey, "Content-Type": "application/x-www-form-urlencoded" }, body: body.toString() });
      const j = await r.json().catch(() => null);
      const doc = j?.doc || j?.data || j || {};
      return { status: r.status, idfactura: doc.idfactura || doc.id || null, total: doc.total ?? null, obs: doc.observaciones ?? null, keys: Object.keys(j || {}).slice(0, 8) };
    }, { num, client, lines });
    // Referencias de dos productos reales de la tienda de pruebas (los pedidos web llevan referencia; sin ella el Resumen ignora la linea). Al borrar la factura FS devuelve el stock.
    const prods = await win.evaluate(async () => (await fetchApiResourceWithParams("productos", { limit: 40 })).filter((p) => String(p.referencia || "").trim() && !p.bloqueado && p.sevende !== false).slice(0, 2).map((p) => ({ ref: p.referencia, nombre: p.descripcion })));
    check("hay dos productos reales con referencia para el pedido de prueba", prods.length === 2, prods);
    const [P1, P2] = prods;
    const a = await mk("99901", "Cliente Web Uno", [{ referencia: P1.ref, descripcion: "Pollo asado [PRUEBA WEB]", cantidad: 2, pvpunitario: 8 }, { referencia: P2.ref, descripcion: "Patatas [PRUEBA WEB]", cantidad: 1, pvpunitario: 3 }]);
    const b = await mk("99902", "Cliente Web Dos", [{ referencia: P1.ref, descripcion: "Pollo asado [PRUEBA WEB]", cantidad: 1, pvpunitario: 8 }]);
    console.log("creadas:", JSON.stringify({ a, b }));
    check("se crean los 2 pedidos web de prueba en FacturaScripts", a.idfactura && b.idfactura, { a, b });
    if (a.idfactura) created.push(a.idfactura); if (b.idfactura) created.push(b.idfactura);
    check("la factura guarda «Pedido web #…» en observaciones", /Pedido web #99901/.test(String(a.obs || "")), a.obs);
    await sleep(2500);

    // 2) leer con el codigo real
    const rd = await win.evaluate(async () => { const s = await loadWebOrdersState({ force: true }); return { pend: s.pending.map((o) => ({ num: o.num, total: o.total, name: o.clientName, lines: o.lines.length })), done: s.done.length, known: s.deliveredKnown }; });
    check("el TPV lee los dos pedidos de FacturaScripts como pendientes", rd.pend.filter((o) => ["99901", "99902"].includes(String(o.num))).length === 2 && rd.known, rd);

    // 3) lista de Encargos
    await win.evaluate(() => window.TPV_ENCARGOS.openList());
    for (let i = 0; i < 40 && !(await win.evaluate(() => document.querySelectorAll("#encListBody .enc-item.is-web").length)); i++) await sleep(400);
    await sleep(800);
    const rows = await win.evaluate(() => [...document.querySelectorAll("#encListBody .enc-item.is-web")].map((e) => ({ id: e.dataset.webId, text: e.textContent.replace(/\s+/g, " ").trim(), btn: e.querySelector(".enc-web-deliver")?.textContent.trim() })));
    const r1 = rows.find((r) => /#99901/.test(r.text)), r2 = rows.find((r) => /#99902/.test(r.text));
    check("la lista de Encargos enseña los dos pedidos reales con «Entregado»", !!r1 && !!r2 && r1.btn === "Entregado", rows.map((r) => r.text.slice(0, 120)));
    check("lleva el cliente y los productos del pedido real", !!r1 && /2 × Pollo asado/.test(r1.text) && /1 × Patatas/.test(r1.text), r1?.text);
    const tab = await win.evaluate(() => document.querySelector('#encListTabs button[data-tab="pendiente"]').textContent.trim());
    check("la pestaña «Falta recoger» los cuenta", /\((\d+)\)/.test(tab) && Number(tab.match(/\((\d+)\)/)[1]) >= 2, tab);
    if (SHOT) await win.screenshot({ path: path.join(SHOT, "real-1-lista.png") });

    // 4) Entregado contra el servidor real
    await win.evaluate((id) => document.querySelector(`#encListBody .enc-item.is-web[data-web-id="${id}"] .enc-web-deliver`).click(), r1.id);
    await sleep(2500);
    const srv = await win.evaluate(async () => (await fetchWebOrdersDelivered()).map((d) => ({ id: d.idfactura, n: d.orderNum, by: d.terminalName })));
    check("«Entregado» queda guardado en el servidor real", srv.some((d) => String(d.n) === "99901"), srv.slice(-3));
    const rows2 = await win.evaluate(() => [...document.querySelectorAll("#encListBody .enc-item.is-web")].map((e) => e.textContent.replace(/\s+/g, " ").trim()));
    check("el pedido entregado sale de «Falta recoger» y queda el otro", !rows2.some((t) => /#99901/.test(t)) && rows2.some((t) => /#99902/.test(t)), rows2.map((t) => t.slice(0, 40)));
    await win.evaluate(() => document.querySelector('#encListTabs button[data-tab="recogido"]').click());
    await sleep(2500);
    const rows3 = await win.evaluate(() => [...document.querySelectorAll("#encListBody .enc-item.is-web")].map((e) => ({ t: e.textContent.replace(/\s+/g, " ").trim(), btn: e.querySelector(".enc-web-deliver")?.textContent.trim() })));
    check("en «Recogidos» sale con «Desmarcar», quien y cuando", rows3.some((r) => /#99901/.test(r.t) && r.btn === "Desmarcar" && /Entregado a las/.test(r.t)), rows3);
    if (SHOT) await win.screenshot({ path: path.join(SHOT, "real-2-recogidos.png") });
    await win.evaluate(() => document.querySelector('#encListBody .enc-item.is-web[data-web-id] .enc-web-deliver.is-undo')?.click());
    await sleep(2500);
    const srv2 = await win.evaluate(async () => (await fetchWebOrdersDelivered()).map((d) => String(d.orderNum)));
    check("«Desmarcar» lo quita del servidor", !srv2.includes("99901"), srv2.slice(-4));

    // 5) Resumen por dia y «Por entregar»
    await win.evaluate(() => document.querySelector('#encListTabs button[data-tab="pendiente"]').click());
    await sleep(1500);
    const day = await win.evaluate(() => window.TPV_ENCARGOS.loadDaySummary().then((d) => d.days.filter((x) => x.orders.some((o) => o.isWeb)).map((x) => ({ web: x.orders.filter((o) => o.isWeb).length, prods: x.products.map((p) => `${p.name}:${p.qty}`) }))));
    check("el «Resumen por día» suma los pedidos web reales (pollo 3 y patatas 1, de estos dos)", day.length === 1 && day[0].prods.some((p) => /^Pollo asado \[PRUEBA WEB\]:3$/.test(p)) && day[0].prods.some((p) => /^Patatas \[PRUEBA WEB\]:1$/.test(p)), day);
    await win.evaluate(() => window.TPV_ENCARGOS.closeList?.());
  } catch (e) {
    bad++; console.log("[FAIL] error:", String(e?.message || e).slice(0, 400));
  } finally {
    // limpieza: desmarcar (por si acaso) y borrar las facturas de prueba
    try {
      if (win) {
        const res = await win.evaluate(async (ids) => {
          const out = [];
          for (const id of ids) { try { const r = await apiWrite(`facturaclientes/${id}`, "DELETE", {}); out.push({ id, ok: true }); } catch (e) { out.push({ id, ok: false, err: String(e?.message || e).slice(0, 80) }); } }
          return out;
        }, created);
        console.log("limpieza:", JSON.stringify(res));
        check("las facturas de prueba se borran", res.length === created.length && res.every((r) => r.ok), res);
      }
    } catch (e) { console.log("[FAIL] limpieza:", String(e?.message || e).slice(0, 200)); bad++; }
    clearTimeout(hard);
    try { execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {}
    console.log(`RESULTADO: ${ok} OK, ${bad} FAIL`);
    process.exit(bad ? 1 : 0);
  }
})();
