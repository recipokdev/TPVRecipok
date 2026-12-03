// run-mesas-compartida-y-seleccion.js -- prueba (entra en la bateria): dos fallos de Modo Mesas vistos en la hora punta con 2 TPV (3-dic-2026).
// 1) MESA COMPARTIDA: este TPV tiene lineas SIN GUARDAR en una mesa libre y justo entonces llega por el sondeo el pedido que OTRO terminal acaba de abrir
//    para esa misma mesa. Antes, el carrito se recargaba desde ese pedido y las lineas propias desaparecian (o, al guardar, se mandaba «quitar la linea del
//    otro»). Ahora se carga el pedido del otro y se CONSERVAN encima las lineas propias.
// 2) SALIDAS DIFERIDAS EN ORDEN: dos cambios de mesa seguidos con un guardado pendiente; si el viejo terminaba de esperar DESPUES del nuevo, devolvia la
//    seleccion a la mesa anterior y lo siguiente que se añadia caia en la mesa equivocada. Ahora el viejo se descarta.
// Con 1 TPV, perfil P1 (sesion iniciada, nunca PIN), tienda de pruebas. Limpia las mesas M1/M3 y devuelve el stock.
// Uso: node tools/tests/run-mesas-compartida-y-seleccion.js --store=zz_bateria_tpv
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const TS = require("./test-store");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const M1 = "tut-room-1::m1", M3 = "tut-room-1::m3";
let kill = () => {};

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kill(); process.exit(1); }, 240000);
  const out = { casos: [] }; let win = null; let stock0 = null;
  try {
    const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), TS.P1), TPV_TEST_LABEL: "A" };
    delete env.TPV_E2E; delete env.TPV_E2E_USER_DATA; delete env.TPV_MODE;
    const app = await electron.launch({ args: [ROOT], cwd: ROOT, env });
    const pid = app.process().pid;
    kill = () => { try { require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {} };
    const t0 = Date.now();
    while (!win && Date.now() - t0 < 60000) { for (const w of app.windows()) { try { if (!w.url().includes("index.html")) continue; if (await w.evaluate(() => !!document.getElementById("cashHeaderBtn"))) { win = w; break; } } catch {} } if (!win) await sleep(500); }
    await sleep(8000);
    const info = await win.evaluate(async () => {
      await setMesasInlineModeEnabled(true, { persist: false }); setMesasInlineView("transacciones", { persist: false });
      const p = products.filter((x) => getProductBaseId(x) && Number(x.price) > 0 && !x.variants && !isOfferPackProductById(getProductBaseId(x)) && !productHasDerivedStockMarker(x) && !(getProductAddonsForProduct(x) || []).length && parseManagedStockValue(x.stockfis) >= 20).slice(-1)[0];
      if (!p) return { error: "sin producto con stock" };
      window.__pid = getProductBaseId(p);
      const rows = await fetchStockRowsByProductReference(findProductByBaseId(window.__pid)); const row = pickStockRowByWarehouse(rows, getCurrentWarehouseCode(), { strict: false });
      return { stock: Number(row.cantidad), login: hasActiveLoginSession(), caja: !!cashSession?.open, slug: getCurrentSlugForReservations() };
    });
    if (info.error || !info.login || !info.caja) throw new Error("Falta sesion/caja/producto: " + JSON.stringify(info));
    if (info.slug !== TS.STORE) throw new Error("La tienda del TPV (" + info.slug + ") no es la de la prueba");
    stock0 = info.stock;
    const clean = () => win.evaluate(async ([M1, M3]) => {
      cart = []; setCurrentParkedTicketIndex(null); renderCart();
      for (let r = 0; r < 3; r++) {
        await refreshRemoteParkedReservationsOnly().catch(() => {});
        const mine = parkedTickets.filter((t) => !t.paid && [M1, M3].includes(t.mesaUid));
        if (!mine.length) break;
        for (const t of mine) { try { await apiDeleteParkedReservation(t); } catch {} }
        for (let i = parkedTickets.length - 1; i >= 0; i--) if (!parkedTickets[i].paid && [M1, M3].includes(parkedTickets[i].mesaUid)) parkedTickets.splice(i, 1);
        saveParkedTicketsCache(); await new Promise((r) => setTimeout(r, 1500));
      }
      const st = loadMesasTablesStateForInline(); for (const T of [M1, M3]) { delete st?.tableTicketMap?.[T]; delete st?.draftCartByTable?.[T]; } saveMesasTablesStateForInline(st);
    }, [M1, M3]);
    const units = () => win.evaluate(async ([M1]) => { await refreshRemoteParkedReservationsOnly().catch(() => {}); const l = await apiListParkedReservations(); return { carrito: cart.reduce((a, x) => a + Number(x.qty || 0), 0), servidor: (l || []).filter((t) => !t.paid && t.mesaUid === M1).map((t) => (t.items || []).reduce((a, x) => a + Number(x.qty || 0), 0)) }; }, [M1]);

    // La mesa tiene que estar LIBRE de verdad (la limpieza de la prueba anterior a veces deja su pedido): se repite hasta que no quede ninguno.
    for (let t = 0; t < 4; t++) { await clean(); await sleep(2500); const u = await units(); if (!u.servidor.length) break; }
    // --- 1) mesa compartida: pedido del otro terminal llega con lineas propias sin guardar ---
    await win.evaluate(([M1]) => { updateMesasSelectionFromContext({ tableUid: M1 }); syncTpvCartWithSelectedMesa(); }, [M1]);
    await sleep(800);
    out.libre = await win.evaluate(() => ({ cargado: currentParkedTicketIndex != null, lineas: cart.length }));
    if (out.libre.cargado || out.libre.lineas) throw new Error("La mesa de la prueba no estaba libre: " + JSON.stringify(out.libre));
    out.compartida = await win.evaluate(async ([M1]) => {
      const p = findProductByBaseId(window.__pid);
      await addToCart(p); // linea propia, sin guardar todavia (el autoguardado espera 700 ms)
      const mine = cart.map((l) => String(l._lineId));
      // pedido que «otro terminal» acaba de abrir para la misma mesa (llega ya hecho por el sondeo)
      const theirLine = { ...JSON.parse(JSON.stringify(cart[0])), _lineId: "otro-" + Date.now().toString(36), qty: 1, cantidad: 1 };
      const st = loadMesasTablesStateForInline();
      const ticket = { id: 990000 + Math.floor(Math.random() * 9000), name: "Otro TPV", items: [theirLine], mesaUid: M1, parkingMode: "mesas", modoMesas: true, paid: false, createdAt: new Date(), updatedAt: new Date(), slug: getCurrentSlugForReservations(), cajaId: getCajaIdSafe?.() || "", total: 0 };
      parkedTickets.push(ticket);
      st.tableTicketMap = st.tableTicketMap || {}; st.tableTicketMap[M1] = ticket.id; saveMesasTablesStateForInline(st);
      renderCart(); // cualquier repintado con la mesa enlazada al pedido del otro
      const ids = cart.map((l) => String(l._lineId));
      return { propiaSigue: mine.every((id) => ids.includes(id)), suyaEsta: ids.includes(String(theirLine._lineId)), lineas: cart.length, cargado: currentParkedTicketIndex != null };
    }, [M1]);
    await sleep(3500);
    // el carrito no debe haberse vaciado ni haber perdido la linea propia tras el autoguardado
    out.compartidaDespues = await win.evaluate(() => ({ unidades: cart.reduce((a, x) => a + Number(x.qty || 0), 0) }));
    await win.evaluate(async ([M1]) => { cart = []; setCurrentParkedTicketIndex(null); renderCart(); for (let i = parkedTickets.length - 1; i >= 0; i--) if (String(parkedTickets[i].name) === "Otro TPV") parkedTickets.splice(i, 1); }, [M1]);
    await clean(); await sleep(1500);
    // --- 2) dos salidas diferidas: la VIEJA tarda mas en terminar que la NUEVA ---
    await win.evaluate(([M1]) => { updateMesasSelectionFromContext({ tableUid: M1 }); syncTpvCartWithSelectedMesa(); }, [M1]);
    await sleep(800);
    out.orden = await win.evaluate(async ([M1, M3]) => {
      await addToCart(findProductByBaseId(window.__pid)); // deja un guardado pendiente (700 ms)
      const real = flushMesasAutoSaveBeforeLeavingTable; let n = 0;
      flushMesasAutoSaveBeforeLeavingTable = async function () { n++; if (n === 1) await new Promise((r) => setTimeout(r, 900)); return real.apply(this, arguments); };
      try {
        updateMesasSelectionFromContext({ tableUid: M3 }); // vieja: espera 900 ms
        updateMesasSelectionFromContext({ tableUid: M1 }); // nueva: espera poco
        await new Promise((r) => setTimeout(r, 2500));
      } finally { flushMesasAutoSaveBeforeLeavingTable = real; }
      return { seleccionada: loadMesasTablesStateForInline()?.selectedTableId, esperaba: M1 };
    }, [M1, M3]);
  } catch (e) { out.ERROR = String((e && e.message) || e).slice(0, 300); }
  try {
    if (win) {
      await win.evaluate(async () => { cart = []; renderCart(); });
      await win.evaluate(async ([M1, M3]) => { for (let r = 0; r < 3; r++) { await refreshRemoteParkedReservationsOnly().catch(() => {}); const mine = parkedTickets.filter((t) => !t.paid && [M1, M3].includes(t.mesaUid)); if (!mine.length) break; for (const t of mine) { try { await apiDeleteParkedReservation(t); } catch {} } for (let i = parkedTickets.length - 1; i >= 0; i--) if (!parkedTickets[i].paid && [M1, M3].includes(parkedTickets[i].mesaUid)) parkedTickets.splice(i, 1); saveParkedTicketsCache(); await new Promise((r) => setTimeout(r, 1500)); } const st = loadMesasTablesStateForInline(); for (const T of [M1, M3]) { delete st?.tableTicketMap?.[T]; delete st?.draftCartByTable?.[T]; } saveMesasTablesStateForInline(st); }, [M1, M3]);
      await sleep(6000);
      if (stock0 !== null) await win.evaluate(async (ini) => { const rows = await fetchStockRowsByProductReference(findProductByBaseId(window.__pid)); const row = pickStockRowByWarehouse(rows, getCurrentWarehouseCode(), { strict: false }); if (row) await updateStockRowCantidad(row, ini); }, stock0);
    }
  } catch (e) { out.limpiezaERR = String(e.message || e).slice(0, 160); }
  console.log(JSON.stringify(out, null, 1));
  const checks = [["La prueba terminó sin errores", !out.ERROR, out.ERROR || ""]];
  const c1 = out.compartida || {}, c2 = out.compartidaDespues || {}, o = out.orden || {};
  checks.push(["Mesa compartida: la línea propia sin guardar sigue en el carrito al llegar el pedido del otro terminal", c1.propiaSigue === true, JSON.stringify(c1)]);
  checks.push(["Mesa compartida: las líneas del otro terminal también están (se juntan)", c1.suyaEsta === true && c1.lineas === 2, JSON.stringify(c1)]);
  checks.push(["Mesa compartida: tras el autoguardado el carrito conserva las 2 unidades", c2.unidades === 2, JSON.stringify(c2)]);
  checks.push(["Salidas diferidas: gana la selección MÁS NUEVA (la vieja, que terminó después, se descarta)", o.seleccionada === o.esperaba, JSON.stringify(o)]);
  require("./battery/verdict.js").emitVerdict(checks);
  clearTimeout(hard); kill();
  process.exit(checks.some((c) => !c[1]) ? 1 : 0);
})();
