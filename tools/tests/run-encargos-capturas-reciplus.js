// run-encargos-capturas-reciplus.js -- NO es una prueba: saca CAPTURAS de la demo para ensenar como se ve un encargo creado en Reciplus dentro del TPV
// (lista con la etiqueta gris, ficha, aviso de cambio y eleccion en conflicto). Crea y borra sus pedidos de FS. Uso: node tools/tests/run-encargos-capturas-reciplus.js [carpeta]
// (cabecera heredada de) run-encargos-absorber-demo.js -- prueba MANUAL (no entra en npm test) de la idea «el TPV absorbe los pedidos que crea Reciplus»:
// 1) simula a Reciplus creando un pedido de venta directamente en FacturaScripts (sin pasar por el TPV: numero2 sin «ENC-»);
// 2) prototipo de «absorber»: lee el pedido y sus lineas de FS y crea el encargo en el servidor del TPV apuntando a ESE pedido
//    (create-customer-order con fsIdpedido); repetirlo no duplica;
// 3) comprueba que el encargo funciona como uno nacido en el TPV: sale en la lista, se reconstruye su carrito, se cambia el dia/hora/nota
//    (y el pedido de FS se pone al dia) y se cancela (y el pedido de FS pasa a Cancelado).
// Solo toca la DEMO (datos marcados «[PRUEBA RECIPLUS]») y al final cancela y borra lo que crea. No factura nada.
// Uso: node tools/tests/run-encargos-absorber-demo.js
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os"), fs = require("fs");
const OUT = path.resolve(process.argv[2] || "C:/tmp/capturas_reciplus"); fs.mkdirSync(OUT, { recursive: true });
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

    const shot = async (name) => { await sleep(700); await win.screenshot({ path: path.join(OUT, name) }); console.log("captura", name); };
    const ev = (fn, arg) => win.evaluate(fn, arg);
    await ev(async () => {
      try { TPV_STATE.offline = false; } catch {}
      document.querySelectorAll(".simple-overlay:not(.hidden)").forEach((o) => o.classList.add("hidden")); document.body.classList.remove("modal-locked");
    });
    const expand = async () => { for (let i = 0; i < 12; i++) { const n = await ev(() => { const g = document.querySelector('#encListBody .enc-group.is-toggle[data-open="0"]'); if (g) g.click(); return !!g; }); if (!n) break; await sleep(200); } };
    const openList = async () => { await ev(() => window.TPV_ENCARGOS.openList()); await sleep(2500); await expand(); };

    // preparar: un pedido «creado en Reciplus» (directamente en FacturaScripts) con 2 productos y una nota
    const made = await ev(async () => {
      const E = window.TPV_ENCARGOS;
      await E.call("import-customer-orders", { method: "POST", body: { terminalId: String(currentTerminal.id) }, timeoutMs: 90000 });
      const nice = (p) => /^[A-Za-zÁÉÍÓÚáéíóúñÑ ]{5,26}$/.test(String(p.name || p.descripcion || "")) && !/varios|oferta|pack/i.test(String(p.name || p.descripcion || ""));
      const picks = products.filter((p) => String(p.referencia || "").trim() && Number(p.price ?? 1) > 0 && !(p.variants && p.variants.length) && nice(p)).slice(0, 2);
      const lineas = buildFsLinesFromCart(picks.map((p, i) => buildCartLine(p, i + 1)));
      const dd = (n) => String(n).padStart(2, "0"); const d = new Date(); d.setDate(d.getDate() + 1);
      const f = `${dd(d.getDate())}-${dd(d.getMonth() + 1)}-${d.getFullYear()}`;
      const c = await apiWrite("crearPedidoCliente", "POST", { codcliente: String(currentTerminal.codcliente || "1"), codserie: "S", numero2: `RECIPLUS-${Date.now().toString(36)}`, observaciones: "Para el cumpleaños de Marta. Sin frutos secos.", fecha: f, codalmacen: String(currentTerminal.codalmacen || ""), lineas: JSON.stringify(lineas), rkfechaentrega: f, rkhoraentrega: "17:30:00" }, { timeoutMs: 60000 });
      const doc = c?.doc || c?.data; return String(doc?.idpedido || "");
    });
    console.log("pedido de Reciplus en FS:", made);
    // 1) la lista antes de recibir: se ve el boton
    await openList(); await shot("1-lista-con-boton-recibir.png");
    // 2) pulsar «Recibir de Reciplus»
    await ev(() => document.getElementById("encListImportBtn").click()); await sleep(1200); await shot("2-aviso-recibido.png");
    await sleep(3500); await expand();
    await ev((fsid) => { const rows = [...document.querySelectorAll("#encListBody .enc-item")]; const r = rows.find((e) => /Reciplus/.test(e.textContent)); if (r) r.scrollIntoView({ block: "center" }); }, made); await shot("3-lista-con-etiqueta-reciplus.png");
    // 3) la ficha del encargo
    const id = await ev(async (fsid) => { const l = (await window.TPV_ENCARGOS.call("list-customer-orders", { query: { status: "pendiente", limit: "500" } })).json?.data || []; return (l.find((x) => x.fsIdpedido === String(fsid)) || {}).id; }, made);
    await ev((i) => window.TPV_ENCARGOS.openDetail(String(i)), id); await sleep(1500); await shot("4-ficha-del-encargo-de-reciplus.png");
    // 4) alguien cambia la nota en Reciplus y el TPV lo recibe
    await ev(() => window.TPV_ENCARGOS.closeDetail?.() || document.getElementById("encDetCloseBtn")?.click());
    await ev(async (fsid) => { await apiWrite(`pedidoclientes/${encodeURIComponent(fsid)}`, "PUT", { observaciones: "Para el cumpleaños de Marta. Sin frutos secos. Poner velas." }); }, made);
    await openList(); await ev(() => document.getElementById("encListImportBtn").click()); await sleep(5000); await expand();
    await ev(() => { const r = [...document.querySelectorAll("#encListBody .enc-item")].find((e) => /Reciplus/.test(e.textContent)); if (r) r.scrollIntoView({ block: "center" }); }); await shot("5-lista-con-aviso-de-cambio.png");
    await ev((i) => window.TPV_ENCARGOS.openDetail(String(i)), id); await sleep(1500); await shot("6-ficha-con-el-cambio-de-reciplus.png");
    // 5) conflicto: el TPV y Reciplus cambian la nota a la vez
    await ev(() => window.TPV_ENCARGOS.resolveNotice("ack")); await sleep(1500);
    await ev(async ([i]) => {
      const E = window.TPV_ENCARGOS; const o = (await E.call("get-customer-order", { query: { orderId: String(i) } })).json.data;
      await E.postWithRetry("update-customer-order", { orderId: o.id, expectedVersion: o.version, customerName: o.customerName, customerPhone: o.customerPhone, notes: "Recoge la abuela. Sin frutos secos.", pickupAt: o.pickupAt, userName: "Prueba", terminalId: String(currentTerminal.id), sessionId: "capturas" });
    }, [id]);
    await ev(async (fsid) => { await apiWrite(`pedidoclientes/${encodeURIComponent(fsid)}`, "PUT", { observaciones: "Para el cumpleaños de Marta. Con vela de número 7." }); }, made);
    await ev(async (i) => { await window.TPV_ENCARGOS.pullOrder(i); }, id);
    await ev((i) => window.TPV_ENCARGOS.openDetail(String(i)), id); await sleep(1500); await shot("7-ficha-conflicto-elegir.png");
    // limpieza: se cancela el encargo y se borra el pedido de FS
    await ev(async ([i, fsid]) => {
      const E = window.TPV_ENCARGOS; const o = (await E.call("get-customer-order", { query: { orderId: String(i) } })).json.data;
      await E.postWithRetry("cancel-customer-order", { orderId: o.id, expectedVersion: o.version, refunds: [], cajaId: "", userName: "Prueba", terminalId: String(currentTerminal.id), sessionId: "capturas" });
      try { await apiWrite(`pedidoclientes/${encodeURIComponent(fsid)}`, "DELETE", null); } catch {}
    }, [id, made]);
    console.log("RK code:", "RK-" + made);
  } catch (e) { bad++; console.log("[FAIL] excepcion:", e && e.message); }
  finally { clearTimeout(hard); kill(); process.exit(bad ? 1 : 0); }
})();
