// run-mesas-leave-flush.js -- prueba (entra en la bateria): en Modo Mesas, un producto añadido justo antes de SALIR de la mesa
// (pestaña Mapa + tocar otra mesa en el plano, o cambio directo de mesa) NO se pierde. Causa real (hora punta con 2 TPV, 2-dic-2026): el
// autoguardado espera 700 ms y, si la vista cambiaba antes, ya no guardaba nada; la ultima linea quedaba solo en el borrador, que un
// pedido ya guardado ignora al volver. Con 1 TPV, perfil P1 (sesion iniciada, nunca PIN), tienda de pruebas. Limpia las mesas M1/M3 y
// devuelve el stock.
// Uso: node tools/tests/run-mesas-leave-flush.js --store=zz_bateria_tpv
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
    const viaMap = async (T) => { await win.evaluate(() => { setMesasInlineView("mapa", { persist: false }); }); await sleep(350); await win.evaluate((T) => { window.postMessage({ type: "tpv:mesas-open-table", uid: T, sourceView: "mapa" }, "*"); }, T); };
    const direct = async (T) => { await win.evaluate((T) => { updateMesasSelectionFromContext({ tableUid: T }); }, T); };

    await clean(); await sleep(2000);
    // 2 productos ya guardados, 1 mas y salida a los `d` ms; luego se vuelve a la mesa. Esperado: 3 unidades en M1 (carrito y servidor).
    for (const [nombre, leave, d] of [["Mapa, salida inmediata (0 ms)", viaMap, 0], ["Mapa, salida a los 300 ms", viaMap, 300], ["Cambio directo de mesa, salida inmediata", direct, 0], ["Cambio directo de mesa, salida a los 300 ms", direct, 300]]) {
      await clean(); await sleep(1500);
      await win.evaluate(([M1]) => { updateMesasSelectionFromContext({ tableUid: M1 }); syncTpvCartWithSelectedMesa(); }, [M1]);
      await sleep(800);
      const antes = await units();
      for (let k = 0; k < 2; k++) { await win.evaluate(async () => { await addToCart(findProductByBaseId(window.__pid)); }); await sleep(1500); }
      await win.evaluate(async () => { await addToCart(findProductByBaseId(window.__pid)); });
      await sleep(d);
      await leave(M3);
      await sleep(2000);
      await leave(M1);
      await sleep(3000);
      const r = await units();
      out.casos.push({ nombre, antes, ...r });
    }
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
  for (const c of out.casos) {
    // Relativo a lo que ya hubiera al empezar el caso (la limpieza entre casos a veces deja el pedido anterior): deben sumarse EXACTAMENTE 3.
    const base = Number(c.antes?.servidor?.[0] || 0);
    checks.push([`${c.nombre}: la última línea añadida no se pierde (${base + 3} en el carrito)`, c.carrito === base + 3, `carrito ${c.carrito}, esperado ${base + 3}`]);
    checks.push([`${c.nombre}: ni en el pedido guardado del servidor (sin perder ni duplicar)`, c.servidor.length === 1 && c.servidor[0] === base + 3, `${JSON.stringify(c.servidor)}, esperado [${base + 3}]`]);
  }
  require("./battery/verdict.js").emitVerdict(checks);
  clearTimeout(hard); kill();
  process.exit(checks.some((c) => !c[1]) ? 1 : 0);
})();
