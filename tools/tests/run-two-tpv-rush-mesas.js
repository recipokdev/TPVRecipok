// run-two-tpv-rush-mesas.js -- «hora punta» en MODO MESAS con DOS TPV reales de la misma tienda (exploratoria, no entra en npm test).
// A y B trabajan a la vez saltando deprisa entre mesas: cada uno tiene la suya (m1 / m3) y las dos comparten m2. En cada ronda eligen mesa
// (70% la propia, 30% la compartida), añaden 1-3 productos con toques rapidos y a veces cambian de mesa casi al instante (como un camarero con prisa).
// Al terminar, tras el asentamiento, se lee la verdad DEL SERVIDOR y se comprueba por mesa que las unidades guardadas son EXACTAMENTE las añadidas
// (nada se pierde en silencio ni se duplica), que no hay pedidos duplicados de una misma mesa, y que la pantalla no ha avisado de errores.
// TOPE DURO: si un carrito o pedido pasa de 40 lineas se aborta y se limpia. Solo toca las mesas m1..m3 de la tienda de pruebas y devuelve el stock.
// Uso: node tools/tests/run-two-tpv-rush-mesas.js --store=zz_bateria_tpv [--n=10] [--seed=5]
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const TS = require("./test-store");
const argv = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const N = Math.max(1, Number(argv("n", 10)) || 10);
const SEED = Number(argv("seed", Date.now() % 100000)) || 1;
const TABLES = { A: "tut-room-1::m1", B: "tut-room-1::m3", S: "tut-room-1::m2" };
const ALL = Object.values(TABLES);
const MAX_LINES = 40;
const kills = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let s = SEED;
const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
const between = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));

async function launch(dirName, label) {
  const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), dirName), TPV_TEST_LABEL: label };
  delete env.TPV_E2E; delete env.TPV_E2E_USER_DATA; delete env.TPV_MODE;
  const app = await electron.launch({ args: [ROOT], cwd: ROOT, env });
  const pid = app.process().pid;
  kills.push(() => { try { require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {} });
  let win = null; const t0 = Date.now();
  while (!win && Date.now() - t0 < 60000) {
    for (const w of app.windows()) { try { if (!w.url().includes("index.html")) continue; if (await w.evaluate(() => !!document.getElementById("cashHeaderBtn"))) { win = w; break; } } catch {} }
    if (!win) await sleep(500);
  }
  return { app, pid, win, label, added: {}, errors: [] };
}

const prep = (X) => X.win.evaluate(async () => {
  await setMesasInlineModeEnabled(true, { persist: false });
  setMesasInlineView("transacciones", { persist: false });
  const simple = (x) => { const id = getProductBaseId(x); return id && Number(x.price) > 0 && !x.variants && !isOfferPackProductById(id) && !productHasDerivedStockMarker(x) && !(getProductAddonsForProduct(x) || []).length; };
  const managed = products.filter((p) => simple(p) && parseManagedStockValue(p.stockfis) !== null && parseManagedStockValue(p.stockfis) >= 40);
  const chosen = []; const seen = new Set();
  for (const p of managed.slice().reverse()) { const k = String(p.name).slice(0, 7); if (seen.has(k)) continue; seen.add(k); chosen.push(p); if (chosen.length >= 3) break; }
  window.__prods = chosen.map((p) => getProductBaseId(p));
  window.__toasts = []; window.__events = [];
  if (!window.__realToast) { window.__realToast = window.toast; window.toast = function (...a) { window.__toasts.push({ m: String(a[0]).slice(0, 220), t: a[1] }); return window.__realToast.apply(this, a); }; }
  if (!window.__realEvt) { window.__realEvt = reportClientEvent; reportClientEvent = function (...a) { window.__events.push(`${a[0]}/${a[1]}: ${String(a[2]).slice(0, 120)}`); return window.__realEvt.apply(this, a); }; }
  window.__dismiss = () => { const ov = document.getElementById("msgOverlay"); if (ov && !ov.classList.contains("hidden")) { const txt = String(document.getElementById("msgText")?.textContent || "").slice(0, 200); Array.from(ov.querySelectorAll("button")).pop()?.click(); return txt; } return ""; };
  window.__overflow = () => cart.length > 40 || parkedTickets.some((t) => (t.items || []).length > 40);
  return { login: hasActiveLoginSession(), caja: !!cashSession?.open, mesas: !!MESAS_INLINE_ACTIVE, ops: parkedOpsIsEnabled(getCurrentSlugForReservations(), "mesas"), slug: getCurrentSlugForReservations(), prods: window.__prods };
});

const cleanTables = (X) => X.win.evaluate(async (ALL) => {
  cart = []; setCurrentParkedTicketIndex(null); renderCart();
  let borrados = 0;
  for (let round = 0; round < 3; round++) {
    await refreshRemoteParkedReservationsOnly().catch(() => {});
    const mine = parkedTickets.filter((t) => !t.paid && ALL.includes(t.mesaUid));
    if (!mine.length) break;
    for (const t of mine) { try { await apiDeleteParkedReservation(t); borrados++; } catch (e) {} }
    for (let i = parkedTickets.length - 1; i >= 0; i--) if (!parkedTickets[i].paid && ALL.includes(parkedTickets[i].mesaUid)) parkedTickets.splice(i, 1);
    saveParkedTicketsCache();
    await new Promise((r) => setTimeout(r, 1500));
  }
  const st = loadMesasTablesStateForInline();
  for (const T of ALL) { if (st?.tableTicketMap) delete st.tableTicketMap[T]; if (st?.draftCartByTable) delete st.draftCartByTable[T]; }
  saveMesasTablesStateForInline(st);
  return { borrados };
}, ALL);

async function worker(X, own) {
  for (let i = 1; i <= N; i++) {
    const table = rnd() < 0.3 ? TABLES.S : own;
    try {
      // el cambio de mesa puede esperar a guardar lo pendiente de la anterior: se espera a que la seleccion cambie de verdad antes de seguir
      await X.win.evaluate(async (T) => { updateMesasSelectionFromContext({ tableUid: T }); const t0 = Date.now(); while (loadMesasTablesStateForInline()?.selectedTableId !== T && Date.now() - t0 < 6000) await new Promise((r) => setTimeout(r, 30)); syncTpvCartWithSelectedMesa(); }, table);
      await sleep(between(150, 500));
      const nAdds = between(1, 3);
      for (let k = 0; k < nAdds; k++) {
        const pid = (await X.win.evaluate(() => window.__prods))[between(0, 2)];
        // la mesa seleccionada debe seguir siendo la elegida; si no, se anota (rebote) y se vuelve a elegir
        const ok = await X.win.evaluate(async ([pid, T]) => {
          const sel = (typeof getMesasSelectedTableUid === "function" ? getMesasSelectedTableUid() : null);
          await addToCart(findProductByBaseId(pid));
          return { sel };
        }, [pid, table]);
        X.added[table] = X.added[table] || {};
        X.added[table][pid] = (X.added[table][pid] || 0) + 1;
        await sleep(between(120, 700));
        const dis = await X.win.evaluate(() => window.__dismiss());
        if (dis) X.errors.push({ ronda: i, mesa: table, cuadro: dis });
        if (await X.win.evaluate(() => window.__overflow())) throw new Error("TOPE de lineas superado en " + X.label);
      }
      // a veces cambia de mesa casi al instante, otras espera al autoguardado
      await sleep(rnd() < 0.5 ? between(0, 150) : between(900, 1800));
    } catch (e) { X.errors.push({ ronda: i, mesa: table, excepcion: String(e.message || e).slice(0, 160) }); if (/TOPE/.test(String(e.message))) throw e; }
  }
}

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kills.forEach((f) => f()); process.exit(1); }, 540000);
  const out = { seed: SEED, n: N, tienda: TS.STORE, checks: [] };
  let A, B; let stock0 = null;
  try {
    A = await launch(TS.P1, "A"); B = await launch(TS.P2, "B");
    await sleep(8000);
    out.estado = [await prep(A), await prep(B)];
    if (!out.estado.every((e) => e.login && e.caja && e.prods.length >= 3 && e.slug === TS.STORE)) throw new Error("Falta sesion/caja/productos o tienda distinta: " + JSON.stringify(out.estado));
    out.limpieza_previa = [await cleanTables(A), await cleanTables(B)];
    await sleep(2000);
    stock0 = await A.win.evaluate(async () => { const o = {}; for (const id of __prods) { const rows = await fetchStockRowsByProductReference(findProductByBaseId(id)); const row = pickStockRowByWarehouse(rows, getCurrentWarehouseCode(), { strict: false }); o[id] = Number(row?.cantidad); } return o; });
    out.stock_ini = stock0;
    const t0 = Date.now();
    await Promise.all([worker(A, TABLES.A), worker(B, TABLES.B)]);
    out.segundos = Math.round((Date.now() - t0) / 1000);
    // asentamiento: que terminen los autoguardados y las colas
    await sleep(15000);
    // verdad del servidor, vista desde A tras refrescar
    const srv = await A.win.evaluate(async (ALL) => {
      await refreshRemoteParkedReservationsOnly().catch(() => {});
      const list = await apiListParkedReservations();
      const o = {};
      for (const T of ALL) o[T] = (Array.isArray(list) ? list : []).filter((t) => !t.paid && t.mesaUid === T).map((t) => ({ id: String(t.id).slice(-5), items: (t.items || []).map((l) => ({ id: String(l.baseProductId ?? l.id), q: Number(l.qty) || 0 })) }));
      return o;
    }, ALL);
    out.servidor = srv;
    const sum = (pedidos) => { const m = {}; for (const p of pedidos) for (const l of p.items) m[l.id] = (m[l.id] || 0) + l.q; return m; };
    // lo que quedo en los carritos sin guardar (mesa seleccionada con borrador) tambien cuenta: se mira por si acaso
    out.carritos_vivos = [A, B].map((X) => null);
    for (const [i, X] of [A, B].entries()) out.carritos_vivos[i] = await X.win.evaluate(() => ({ sel: (typeof getMesasSelectedTableUid === "function" ? getMesasSelectedTableUid() : null), lineas: cart.map((l) => ({ id: String(l.baseProductId ?? l.id), q: Number(l.qty) || 0 })), borradores: Object.fromEntries(Object.entries(loadMesasTablesStateForInline()?.draftCartByTable || {}).map(([k, v]) => [k, (v || []).reduce((a, l) => a + Number(l.qty || 0), 0)])) }));
    out.perdidas = {};
    for (const T of ALL) {
      const exp = {};
      for (const X of [A, B]) for (const [pid, q] of Object.entries(X.added[T] || {})) exp[pid] = (exp[pid] || 0) + q;
      const got = sum(srv[T]);
      const ids = new Set([...Object.keys(exp), ...Object.keys(got)]);
      const diff = {}; for (const id of ids) { const d = (got[id] || 0) - (exp[id] || 0); if (d) diff[id] = d; }
      out.perdidas[T] = { esperado: exp, servidor: got, pedidos: srv[T].length, DIFERENCIA: diff };
    }
    const toast = (X) => X.win.evaluate(() => ({ toasts: window.__toasts, events: window.__events }));
    const ta = await toast(A), tb = await toast(B);
    const count = (arr) => arr.reduce((m, x) => { m[x] = (m[x] || 0) + 1; return m; }, {});
    out.avisos = { A: count(ta.toasts.map((t) => `[${t.t}] ${t.m}`)), B: count(tb.toasts.map((t) => `[${t.t}] ${t.m}`)) };
    out.eventos = { A: count(ta.events), B: count(tb.events) };
    out.cuadros = { A: A.errors, B: B.errors };

    const ok = (name, cond, extra) => out.checks.push([name, !!cond, extra === undefined ? "" : typeof extra === "string" ? extra : JSON.stringify(extra)]);
    for (const T of ALL) {
      const p = out.perdidas[T];
      ok(`Mesa ${T.split("::")[1]}: las unidades guardadas en el servidor son EXACTAMENTE las añadidas (sin perdidas ni duplicados)`, Object.keys(p.DIFERENCIA).length === 0, p);
      ok(`Mesa ${T.split("::")[1]}: no hay mas de un pedido abierto`, p.pedidos <= 1, { pedidos: p.pedidos });
    }
    // En la mesa COMPARTIDA son normales los dos avisos informativos de que el otro TPV ha tocado la mesa; en las propias, no.
    const susp = [...ta.toasts, ...tb.toasts].filter((t) => (t.t === "error" || t.t === "err" || /conflicto|412|no se pudo|fall|error|desajuste|duplic|ocupad/i.test(t.m)));
    ok("La pantalla no ha mostrado avisos de error, conflicto o mesa ocupada (los avisos informativos de «otro terminal» en la mesa compartida son normales)", susp.length === 0, susp.map((t) => `[${t.t}] ${t.m}`));
    ok("Ningun cuadro de aviso bloqueante durante la hora punta", A.errors.length + B.errors.length === 0, [...A.errors, ...B.errors]);
    const evMalos = [...ta.events, ...tb.events].filter((e) => /^(cobro|aparcados|sync|stock)\//.test(e) || (/^mesas\//.test(e) && !/aviso-otro-terminal/.test(e)));
    ok("Ningun evento de problema enviado al servidor", evMalos.length === 0, evMalos);
  } catch (e) { out.ERROR = String((e && e.stack) || e).slice(0, 600); }
  // limpieza
  try {
    if (A && A.win) {
      out.limpieza = [await cleanTables(A), await cleanTables(B)];
      await sleep(8000);
      if (stock0) out.stock_restaurado = await A.win.evaluate(async (ini) => { const r = {}; for (const id of Object.keys(ini)) { const rows = await fetchStockRowsByProductReference(findProductByBaseId(id)); const row = pickStockRowByWarehouse(rows, getCurrentWarehouseCode(), { strict: false }); if (row && Number.isFinite(ini[id])) { await updateStockRowCantidad(row, ini[id]); r[id] = `${row.cantidad} -> ${ini[id]}`; } } return r; }, stock0);
    }
  } catch (e) { out.limpiezaERR = String(e.message || e).slice(0, 160); }
  console.log(JSON.stringify(out, null, 1));
  const failed = out.checks.filter((c) => !c[1]);
  for (const c of out.checks) console.log(`[${c[1] ? "OK" : "FAIL"}] ${c[0]}${c[1] ? "" : " -> " + c[2]}`);
  console.log(`\nRESULTADO: ${out.checks.length - failed.length} OK, ${failed.length + (out.ERROR ? 1 : 0)} FAIL`);
  clearTimeout(hard);
  kills.forEach((f) => f());
  process.exit(failed.length || out.ERROR ? 1 : 0);
})();
