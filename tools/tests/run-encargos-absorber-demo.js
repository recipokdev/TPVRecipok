// run-encargos-absorber-demo.js -- prueba MANUAL (no entra en npm test) de la idea «el TPV absorbe los pedidos que crea Reciplus»:
// 1) simula a Reciplus creando un pedido de venta directamente en FacturaScripts (sin pasar por el TPV: numero2 sin «ENC-»);
// 2) prototipo de «absorber»: lee el pedido y sus lineas de FS y crea el encargo en el servidor del TPV apuntando a ESE pedido
//    (create-customer-order con fsIdpedido); repetirlo no duplica;
// 3) comprueba que el encargo funciona como uno nacido en el TPV: sale en la lista, se reconstruye su carrito, se cambia el dia/hora/nota
//    (y el pedido de FS se pone al dia) y se cancela (y el pedido de FS pasa a Cancelado).
// Solo toca la DEMO (datos marcados «[PRUEBA RECIPLUS]») y al final cancela y borra lo que crea. No factura nada.
// Uso: node tools/tests/run-encargos-absorber-demo.js
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = 0, bad = 0, kill = () => {};
const check = (n, c, x) => { if (c) { ok++; console.log("[OK]  ", n); } else { bad++; console.log("[FAIL]", n, x === undefined ? "" : "-> " + JSON.stringify(x)); } };

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kill(); process.exit(1); }, 240000);
  try {
    const store = require("./test-store");
    if (!store.IS_DEMO) throw new Error("Esta prueba solo corre sobre la demo.");
    const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), store.P1), TPV_TEST_LABEL: "A" };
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
    await win.waitForFunction(() => typeof currentTerminal !== "undefined" && !!currentTerminal && !!window.TPV_ENCARGOS && typeof products !== "undefined" && products.length > 0, null, { timeout: 90000 });
    await sleep(2500);

    const r = await win.evaluate(async () => {
      const E = window.TPV_ENCARGOS;
      const out = { log: [] };
      const TAG = "[PRUEBA RECIPLUS]";
      const stamp = Date.now().toString(36).toUpperCase();
      const unwrap = (d) => (Array.isArray(d) ? d : Array.isArray(d?.data) ? d.data : d?.data ? [d.data] : d ? [d] : []);
      const dd = (n) => String(n).padStart(2, "0");
      const today = () => `${dd(new Date().getDate())}-${dd(new Date().getMonth() + 1)}-${new Date().getFullYear()}`;
      const runImport = async () => { const x = await E.call("import-customer-orders", { method: "POST", body: { terminalId: String(currentTerminal.id) }, timeoutMs: 90000 }); return { ok: x.ok, status: x.status, d: x.json?.data || null, err: x.json?.error }; };

      // 0) la primera pasada solo fija la linea base (o, si ya existia, importa lo pendiente): despues, todo lo nuevo se importa
      out.imp0 = await runImport();

      const picks = products.filter((p) => String(p.referencia || "").trim() && Number(p.price ?? p.grossPrice ?? 1) > 0 && !(p.variants && p.variants.length)).slice(0, 2);
      const cart = picks.map((p, i) => buildCartLine(p, i + 1));
      const lineas = buildFsLinesFromCart(cart);
      const pickDay = new Date(); pickDay.setDate(pickDay.getDate() + 2);
      const mk = async (numero2, obs, extra) => {
        const c = await apiWrite("crearPedidoCliente", "POST", {
          codcliente: String(currentTerminal.codcliente || "1"), codserie: "S", numero2, observaciones: obs, fecha: today(),
          codalmacen: String(currentTerminal.codalmacen || ""), lineas: JSON.stringify(lineas),
          rkfechaentrega: `${dd(pickDay.getDate())}-${dd(pickDay.getMonth() + 1)}-${pickDay.getFullYear()}`, rkhoraentrega: "11:30:00", ...(extra || {}),
        }, { timeoutMs: 60000 });
        const d = c?.doc || c?.data; return { idpedido: String(d?.idpedido || ""), codigo: d?.codigo, total: Number(d?.total) };
      };
      // A: de Reciplus (se importa); B: del TPV (ENC-, se salta); C: de Reciplus que luego se cancela fuera
      out.A = await mk(`RKTEST-A-${stamp}`, `${TAG} sin gluten, que este bien envuelto`);
      out.B = await mk(`ENC-9-${stamp}`, `${TAG} simula un encargo del propio TPV`);
      out.C = await mk(`RKTEST-C-${stamp}`, `${TAG} este se cancelara en Reciplus`);

      out.imp1 = await runImport();
      out.imp2 = await runImport(); // repetir no duplica
      const listed = (await E.call("list-customer-orders", { query: { status: "pendiente", withLines: "1", limit: "500" } })).json?.data || [];
      const find = (id) => listed.find((x) => x.fsIdpedido === String(id));
      const oa = find(out.A.idpedido);
      out.orderA = oa ? { code: oa.orderCode, status: oa.status, total: oa.total, notes: oa.notes, pickupAt: oa.pickupAt, nLines: (oa.lines || []).length, name: oa.customerName } : null;
      out.inListB = !!find(out.B.idpedido);
      out.importEnabled = E.state.importEnabled;
      out.badgeOk = E.isReciplusOrder(oa);
      try { const c = E.buildCartFromOrder(oa); out.cartLines = c.length; out.cartTotal = Math.round(c.reduce((s, it) => s + getCartLinePricing(it).lineTotal, 0) * 100) / 100; }
      catch (e) { out.cartError = String(e?.message || e); }

      // C se cancela en FS (fuera del TPV) y la siguiente pasada lo cancela en el TPV
      const stCan = await E.getFsPedidoStateId("cancelado");
      await apiWrite(`pedidoclientes/${encodeURIComponent(out.C.idpedido)}`, "PUT", { idestado: stCan });
      out.imp3 = await runImport();
      const listed2 = (await E.call("list-customer-orders", { query: { status: "cancelado", limit: "500" } })).json?.data || [];
      out.cancelledInTpv = listed2.some((x) => x.fsIdpedido === String(out.C.idpedido) && x.status === "cancelado");

      // A se trabaja desde el TPV: cambiar hora y nota, y cancelar
      const newPick = `${new Date(pickDay.getTime() + 86400000).toISOString().slice(0, 10)} 17:00`;
      const up = await E.postWithRetry("update-customer-order", { orderId: oa.id, expectedVersion: oa.version, customerName: oa.customerName, customerPhone: oa.customerPhone, notes: `${oa.notes}\n(hora cambiada en el TPV)`, pickupAt: newPick, userName: "Prueba", terminalId: String(currentTerminal.id), sessionId: "prueba" });
      out.update = { ok: up.ok, status: up.status, err: up.json?.error };
      if (up.json?.data) await E.syncFsObservaciones(up.json.data);
      const fsA = unwrap(await apiRead(`pedidoclientes/${encodeURIComponent(out.A.idpedido)}`))[0] || {};
      out.fsA = { obs: String(fsA.observaciones || "").slice(0, 300) };
      const cn = await E.postWithRetry("cancel-customer-order", { orderId: up.json.data.id, expectedVersion: up.json.data.version, refunds: [], cajaId: "", userName: "Prueba", terminalId: String(currentTerminal.id), sessionId: "prueba" });
      out.cancelA = { ok: cn.ok, st: cn.json?.data?.status };
      if (cn.json?.data) { await E.syncFsObservaciones(cn.json.data); await E.cancelFsPedidoQuietly(cn.json.data.fsIdpedido); }
      const fsEnd = unwrap(await apiRead(`pedidoclientes/${encodeURIComponent(out.A.idpedido)}`))[0] || {};
      const states = unwrap(await apiRead("estadodocumentos?limit=100&filter[tipodoc]=PedidoCliente"));
      out.fsEndA = (states.find((s) => String(s.idestado) === String(fsEnd.idestado)) || {}).nombre;
      // limpieza de FS (cancelados, sin factura)
      out.deleted = [];
      for (const x of [out.A, out.B, out.C]) { try { await apiWrite(`pedidoclientes/${encodeURIComponent(x.idpedido)}`, "DELETE", null); out.deleted.push(x.idpedido); } catch {} }
      return out;
    });
    console.log(JSON.stringify(r, null, 1));
    check("el servidor dice importEnabled=true a la demo y el TPV reconoce el encargo como de Reciplus (RK-)", r.importEnabled === true && r.badgeOk, { e: r.importEnabled, b: r.badgeOk });
    check("la primera pasada funciona (linea base o importacion previa)", r.imp0?.ok, r.imp0);
    check("importa el pedido de Reciplus A y el C, y SALTA el del TPV (ENC-)", r.imp1?.ok && r.imp1.d.imported.includes(`RK-${r.A.idpedido}`) && r.imp1.d.imported.includes(`RK-${r.C.idpedido}`) && !r.inListB, { i: r.imp1, b: r.inListB });
    check("una segunda pasada no importa nada mas (no duplica)", r.imp2?.ok && r.imp2.d.imported.length === 0, r.imp2);
    check("el encargo conserva lineas, total, recogida y la nota de Reciplus tal cual (la demo no tiene el plugin rk*: recogida 12:00 del dia del pedido; con el plugin se lee rkfechaentrega/rkhoraentrega, ver tools/customer_orders_import_test.php)", r.orderA && r.orderA.nLines === 2 && Math.abs(r.orderA.total - r.A.total) < 0.011 && / (11:30|12:00)$/.test(r.orderA.pickupAt) && r.orderA.notes.includes("sin gluten"), r.orderA);
    check("el carrito se reconstruye y cuadra con el total", r.cartLines === 2 && Math.abs((r.cartTotal || 0) - r.A.total) < 0.06, { l: r.cartLines, t: r.cartTotal, e: r.cartError });
    check("cancelar el pedido en FS (fuera del TPV) cancela el encargo en la siguiente pasada", r.imp3?.ok && r.imp3.d.cancelled.includes(`RK-${r.C.idpedido}`) && r.cancelledInTpv, { i: r.imp3, c: r.cancelledInTpv });
    check("cambiar hora y nota desde el TPV funciona y la nota de Reciplus sigue en las observaciones de FS", r.update?.ok && r.fsA.obs.includes("sin gluten") && r.fsA.obs.includes("hora cambiada"), r);
    check("cancelar desde el TPV deja el pedido de FS en Cancelado", r.cancelA?.ok && /cancel/i.test(String(r.fsEndA)), { c: r.cancelA, f: r.fsEndA });
  } catch (e) { bad++; console.log("[FAIL] excepcion:", e && e.message); }
  finally { clearTimeout(hard); kill(); console.log(`\nRESULTADO: ${ok} OK, ${bad} FAIL`); process.exit(bad ? 1 : 0); }
})();
