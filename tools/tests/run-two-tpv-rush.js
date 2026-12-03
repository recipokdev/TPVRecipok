// run-two-tpv-rush.js -- «hora punta» con DOS TPV reales en la MISMA tienda y el MISMO terminal (TPV normal), vendiendo a la vez y deprisa.
// Exploratoria: busca problemas que las pruebas de un escenario concreto no ven. Cada TPV hace N rondas de una mezcla aleatoria (con semilla, repetible):
//   directa  = añade 1-4 lineas con toques rapidos y cobra;  aparcada = añade, aparca, la retoma, añade otra y cobra.
// Los dos trabajan A LA VEZ. Al terminar comprueba contra el servidor: facturas creadas (ni de mas ni de menos, sin numeros repetidos, mismos importes),
// stock (se descuenta exactamente lo vendido), aparcados sueltos, y todo lo que haya avisado la pantalla (avisos, errores, eventos al servidor).
// COBRA DE VERDAD en la tienda de pruebas (facturas marcadas «[RUSH 2 TPV]») y deja el stock como estaba. Perfiles persistentes (sesion ya iniciada, nunca PIN).
// Uso: node tools/tests/run-two-tpv-rush.js --store=zz_bateria_tpv [--n=6] [--seed=123]
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const TS = require("./test-store");
const argv = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const N = Math.max(1, Number(argv("n", 6)) || 6);
const SEED = Number(argv("seed", Date.now() % 100000)) || 1;
const TAG = "[RUSH 2 TPV]";
const PREFIX = "ZZ rush " + String(Date.now()).slice(-6);
const kills = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let s = SEED;
const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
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
  return { app, pid, win, label, sold: [], fails: [], log: [] };
}

// Cobra con el efectivo (Maximo) y espera a que el carrito se vacie o salga un cuadro de aviso. Devuelve { ok, ms, msg }.
async function pay(X) {
  const t0 = Date.now();
  await X.win.evaluate(() => { document.querySelector("#payBtn")?.click(); });
  await X.win.waitForSelector(".pay-modal:not(.hidden)", { timeout: 8000 }).catch(() => {});
  await sleep(150);
  const clicked = await X.win.evaluate(() => {
    const f = (payModalState.formas || []).find((x) => isCashPago({ codpago: x.codpago, descripcion: x.descripcion })) || (payModalState.formas || [])[0];
    if (!f) return false;
    const b = document.querySelector(`input.pay-amount[data-codpago="${f.codpago}"]`)?.parentElement?.querySelector("button.pay-max");
    if (!b) return false; b.click(); return true;
  });
  if (!clicked) return { ok: false, ms: Date.now() - t0, msg: "sin boton Maximo" };
  await sleep(120);
  await X.win.evaluate(() => { document.getElementById("paySaveBtn")?.click(); });
  while (Date.now() - t0 < 30000) {
    const st = await X.win.evaluate(() => {
      const ov = document.getElementById("msgOverlay");
      const msg = ov && !ov.classList.contains("hidden") ? (document.getElementById("msgText")?.textContent || "").slice(0, 200) : "";
      return { vacio: Array.isArray(cart) && cart.length === 0, msg };
    });
    if (st.msg) { await X.win.evaluate(() => { const ov = document.getElementById("msgOverlay"); Array.from(ov?.querySelectorAll("button") || []).pop()?.click(); }); return { ok: false, ms: Date.now() - t0, msg: st.msg }; }
    if (st.vacio) return { ok: true, ms: Date.now() - t0 };
    await sleep(250);
  }
  return { ok: false, ms: Date.now() - t0, msg: "timeout" };
}

const snapshot = (X) => X.win.evaluate(() => ({ total: round2(getCartTotal(cart)), lines: cart.map((l) => ({ id: String(l.baseProductId ?? l.id), qty: Number(l.qty) || 0 })) }));
const taps = (X, pi, qty) => X.win.evaluate(async ([pi, qty]) => { for (let i = 0; i < qty; i++) { addToCart(__prods[pi]); await new Promise((r) => setTimeout(r, 50 + Math.random() * 200)); } }, [pi, qty]);

async function worker(X) {
  for (let i = 1; i <= N; i++) {
    const kind = pick(["directa", "directa", "aparcada"]);
    const tag = `${X.label}${i}`;
    try {
      await X.win.evaluate(() => { cart = []; renderCart(); });
      const nLines = between(1, 3);
      for (let k = 0; k < nLines; k++) await taps(X, between(0, 2), between(1, 2));
      if (kind === "aparcada") {
        const NAME = `${PREFIX} ${tag}`;
        await X.win.evaluate(async (NAME) => { await parkCurrentCart(NAME, "", { openListAfterSave: false, skipAutoPrint: true, skipStockConfirm: true, parkingMode: PARKED_MODE_TPV }); }, NAME);
        await sleep(between(200, 1500));
        const back = await X.win.evaluate(async (NAME) => { await refreshRemoteParkedReservationsOnly(); const i = parkedTickets.findIndex((t) => !t.paid && String(t.name || "") === NAME); if (i < 0) return "no-esta"; restoreParkedCartByIndex(i); return cart.length; }, NAME);
        if (back === "no-esta") { X.fails.push({ tag, kind, motivo: "el aparcado no aparece al retomarlo" }); continue; }
        await taps(X, between(0, 2), 1);
      }
      const snap = await snapshot(X);
      if (!snap.lines.length) { X.fails.push({ tag, kind, motivo: "carrito vacio antes de cobrar" }); continue; }
      const r = await pay(X);
      if (r.ok) X.sold.push({ tag, kind, ...snap, ms: r.ms }); else X.fails.push({ tag, kind, motivo: r.msg || "no cobro", snap });
    } catch (e) { X.fails.push({ tag, kind, motivo: "excepcion: " + String(e.message || e).slice(0, 160) }); }
    await sleep(between(0, 700));
  }
}

const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;
(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kills.forEach((f) => f()); process.exit(1); }, 540000);
  const out = { seed: SEED, n: N, tienda: TS.STORE };
  let A, B;
  try {
    A = await launch(TS.P1, "A");
    B = await launch(TS.P2, "B");
    await sleep(8000);
    const prep = (X) => X.win.evaluate(async () => {
      await setMesasInlineModeEnabled(false, { persist: false });
      const simple = (x) => { const id = getProductBaseId(x); return id && Number(x.price) > 0 && !x.variants && !isOfferPackProductById(id) && !productHasDerivedStockMarker(x) && !(getProductAddonsForProduct(x) || []).length; };
      const managed = products.filter((p) => simple(p) && parseManagedStockValue(p.stockfis) !== null && parseManagedStockValue(p.stockfis) >= 40);
      const chosen = []; const seen = new Set();
      for (const p of managed.slice().reverse()) { const k = String(p.name).slice(0, 7); if (seen.has(k)) continue; seen.add(k); chosen.push(p); if (chosen.length >= 3) break; }
      window.__prods = chosen;
      window.__sent = []; window.__toasts = []; window.__events = [];
      if (!window.__realSend) { window.__realSend = sendOrQueueFactura; sendOrQueueFactura = async (...a) => { const r = await window.__realSend(...a); window.__sent.push(!!(r && r.ok)); return r; }; }
      if (!window.__realBuild) { window.__realBuild = window.buildFsLinesFromCart; window.buildFsLinesFromCart = (c) => window.__realBuild(c).map((l) => ({ ...l, descripcion: String(l.descripcion || "") + " [RUSH 2 TPV]" })); }
      if (!window.__realToast) { window.__realToast = window.toast; window.toast = function (...a) { window.__toasts.push({ m: String(a[0]).slice(0, 200), t: a[1], title: a[2] }); return window.__realToast.apply(this, a); }; }
      if (!window.__realEvt) { window.__realEvt = reportClientEvent; reportClientEvent = function (...a) { window.__events.push(`${a[0]}/${a[1]}: ${String(a[2]).slice(0, 120)}`); return window.__realEvt.apply(this, a); }; }
      return { opsTpv: parkedOpsIsEnabled(getCurrentSlugForReservations(), "tpv"), mesas: MESAS_INLINE_ACTIVE, caja: !!cashSession?.open, login: hasActiveLoginSession(), prods: chosen.map((p) => ({ id: getProductBaseId(p), n: String(p.name).slice(0, 18) })), slug: getCurrentSlugForReservations(), terminal: currentTerminal?.id };
    });
    out.modo = [await prep(A), await prep(B)];
    if (!out.modo.every((m) => m.login && m.caja && m.prods.length >= 3)) throw new Error("Falta sesion, caja abierta o productos con stock >= 40: " + JSON.stringify(out.modo));
    if (out.modo[0].slug !== TS.STORE) throw new Error("La tienda del TPV (" + out.modo[0].slug + ") no es la de la prueba (" + TS.STORE + ")");
    await sleep(6000);
    const readStocks = () => A.win.evaluate(async () => { const o = {}; for (const p of __prods) { const id = getProductBaseId(p); const rows = await fetchStockRowsByProductReference(findProductByBaseId(id)); const row = pickStockRowByWarehouse(rows, getCurrentWarehouseCode(), { strict: false }); o[id] = Number(row?.cantidad); } return o; });
    out.stock_ini = await readStocks();
    out.factura_ini = await A.win.evaluate(async () => { const r = await fetchApiResourceWithParams("facturaclientes", { limit: 1, "sort[idfactura]": "DESC" }); return Number(r?.[0]?.idfactura || 0); });
    out.nombres_aparcados_ini = await A.win.evaluate(() => parkedTickets.filter((t) => !t.paid).length);

    // ---- HORA PUNTA: los dos a la vez
    const t0 = Date.now();
    await Promise.all([worker(A), worker(B)]);
    out.segundos = Math.round((Date.now() - t0) / 1000);
    // dejar que terminen los guardados y descuentos de stock de fondo
    await sleep(15000);
    for (const X of [A, B]) await X.win.evaluate(async () => { try { await refreshRemoteParkedReservationsOnly(); } catch {} });
    await sleep(3000);

    // ---- comprobaciones
    out.vendidos = { A: A.sold.length, B: B.sold.length, fallos: { A: A.fails, B: B.fails } };
    const facts = await A.win.evaluate(async (ini) => {
      const rows = await fetchApiResourceWithParams("facturaclientes", { limit: 0, "filter[idcaja]": getCajaIdSafe() });
      const nuevas = (Array.isArray(rows) ? rows : []).filter((f) => Number(f.idfactura) > ini);
      const res = [];
      for (const f of nuevas) {
        const ls = await fetchApiResourceWithParams("lineafacturaclientes", { limit: 0, "filter[idfactura]": f.idfactura });
        const mine = (ls || []).some((l) => /\[RUSH 2 TPV\]/.test(String(l.descripcion || "")));
        res.push({ id: Number(f.idfactura), codigo: f.codigo, total: Number(f.total), anulada: !!(f.anulada || f.idfacturarect), mine, lineas: (ls || []).map((l) => ({ ref: String(l.referencia || ""), q: Number(l.cantidad), d: String(l.descripcion || "").slice(0, 30) })) });
      }
      return res;
    }, out.factura_ini);
    const mine = facts.filter((f) => f.mine);
    out.facturas = { nuevas: facts.length, mias: mine.length, codigos: mine.map((f) => f.codigo) };
    const dup = mine.map((f) => f.codigo).filter((c, i, a) => a.indexOf(c) !== i);
    const expectedTotals = [...A.sold, ...B.sold].map((x) => Math.round(x.total * 100)).sort((a, b) => a - b);
    const gotTotals = mine.map((f) => Math.round(f.total * 100)).sort((a, b) => a - b);
    // stock
    let stock = null;
    for (let k = 0; k < 8; k++) {
      stock = await readStocks();
      const exp = {};
      for (const x of [...A.sold, ...B.sold]) for (const l of x.lines) exp[l.id] = (exp[l.id] || 0) + l.qty;
      out.vendido_por_producto = exp;
      const bad = Object.keys(out.stock_ini).filter((id) => Math.abs((out.stock_ini[id] - (exp[id] || 0)) - stock[id]) > 0.001);
      if (!bad.length) break;
      await sleep(5000);
    }
    out.stock_fin = stock;
    out.descuadre_stock = Object.keys(out.stock_ini).map((id) => ({ id, ini: out.stock_ini[id], vendido: out.vendido_por_producto[id] || 0, fin: stock[id], DESCUADRE: Math.round((out.stock_ini[id] - (out.vendido_por_producto[id] || 0) - stock[id]) * 1000) / 1000 })).filter((x) => x.DESCUADRE !== 0);
    // aparcados sueltos de esta prueba (en cada TPV y en el servidor)
    out.aparcados_sueltos = [];
    for (const X of [A, B]) out.aparcados_sueltos.push(await X.win.evaluate((P) => parkedTickets.filter((t) => !t.paid && String(t.name || "").startsWith(P)).map((t) => ({ id: String(t.id).slice(-5), name: t.name, lineas: (t.items || []).length })), PREFIX));
    out.remotos_sueltos = await A.win.evaluate(async (P) => { const l = await apiListParkedReservations(); return (Array.isArray(l) ? l : []).filter((t) => !t.paid && String(t.name || t.label || "").startsWith(P)).length; }, PREFIX);
    // lo que ha avisado la pantalla
    const avisos = {};
    for (const X of [A, B]) {
      const t = await X.win.evaluate(() => ({ toasts: window.__toasts, events: window.__events }));
      X.toasts = t.toasts; X.events = t.events;
    }
    const count = (arr) => arr.reduce((m, x) => { m[x] = (m[x] || 0) + 1; return m; }, {});
    out.avisos_pantalla = { A: count(A.toasts.map((t) => `[${t.t}] ${t.m}`)), B: count(B.toasts.map((t) => `[${t.t}] ${t.m}`)) };
    out.eventos_servidor = { A: count(A.events), B: count(B.events) };
    out.tiempos_cobro_ms = [...A.sold, ...B.sold].map((x) => x.ms).sort((a, b) => a - b);

    out.checks = [];
    const ok = (name, cond, extra) => out.checks.push([name, !!cond, extra === undefined ? "" : typeof extra === "string" ? extra : JSON.stringify(extra)]);
    ok("Todas las ventas intentadas se cobraron (ninguna se quedo colgada ni dio error)", A.fails.length + B.fails.length === 0, [...A.fails, ...B.fails]);
    ok("Se crean EXACTAMENTE tantas facturas como cobros confirmados (ni una de mas ni una de menos)", mine.length === A.sold.length + B.sold.length, { facturas: mine.length, cobros: A.sold.length + B.sold.length });
    ok("Ningun numero de factura repetido", dup.length === 0, dup);
    ok("Los importes de las facturas coinciden uno a uno con lo cobrado", JSON.stringify(expectedTotals) === JSON.stringify(gotTotals), { esperado: expectedTotals, factura: gotTotals });
    ok("El stock cuadra: se descuenta justo lo vendido", out.descuadre_stock.length === 0, out.descuadre_stock);
    ok("No quedan aparcados de la prueba sin cobrar (ni en los TPV ni en el servidor)", out.aparcados_sueltos.every((l) => l.length === 0) && out.remotos_sueltos === 0, { tpv: out.aparcados_sueltos, servidor: out.remotos_sueltos });
    const sospechosos = [...A.toasts, ...B.toasts].filter((t) => /otro terminal|conflicto|412|no se pudo|fall|error|desajuste|duplic/i.test(t.m + " " + (t.t || "")) || t.t === "error" || t.t === "err");
    ok("La pantalla no ha mostrado ningun aviso de error, conflicto o «otro terminal» durante la hora punta", sospechosos.length === 0, sospechosos.map((t) => `[${t.t}] ${t.m}`));
    const evMalos = [...A.events, ...B.events].filter((e) => !/^(perf|update)/.test(e) && !/aviso-otro-terminal|preprint/.test(e) ? /cobro\/|mesas\/|aparcados\/|aparcar\/|sync\/|stock\/|api\/|queue\//.test(e) : /aviso-otro-terminal|preprint/.test(e));
    ok("Ningun evento de problema enviado al servidor (cobro, sync, stock, cola, aviso de otro terminal, numero pre-impreso)", evMalos.length === 0, evMalos);
  } catch (e) {
    out.ERROR = String((e && e.stack) || e).slice(0, 700);
  }
  // limpieza: stock como estaba, aparcados sueltos fuera
  try {
    if (A && A.win && out.stock_ini) {
      out.limpieza = await A.win.evaluate(async (P) => {
        let borrados = 0;
        for (let n = 0; n < 20; n++) { const i = parkedTickets.findIndex((t) => !t.paid && String(t.name || "").startsWith(P)); if (i < 0) break; try { await apiDeleteParkedReservation(parkedTickets[i]); } catch {} parkedTickets.splice(i, 1); borrados++; }
        saveParkedTicketsCache();
        return { aparcadosBorrados: borrados };
      }, PREFIX);
      await sleep(2000);
      const cur = await A.win.evaluate(async () => { const o = {}; for (const p of __prods) { const id = getProductBaseId(p); const rows = await fetchStockRowsByProductReference(findProductByBaseId(id)); const row = pickStockRowByWarehouse(rows, getCurrentWarehouseCode(), { strict: false }); o[id] = { stock: Number(row?.cantidad) }; } return o; });
      out.limpieza.stock = await A.win.evaluate(async (ini) => { const r = {}; for (const p of __prods) { const id = getProductBaseId(p); const rows = await fetchStockRowsByProductReference(findProductByBaseId(id)); const row = pickStockRowByWarehouse(rows, getCurrentWarehouseCode(), { strict: false }); if (row && Number.isFinite(ini[id])) { await updateStockRowCantidad(row, ini[id]); r[id] = "restaurado a " + ini[id]; } } return r; }, out.stock_ini);
      out.limpieza.stock_antes = cur;
    }
  } catch (e) { out.limpiezaERR = String(e.message || e).slice(0, 160); }
  console.log(JSON.stringify(out, null, 1));
  const failed = (out.checks || []).filter((c) => !c[1]);
  for (const c of out.checks || []) console.log(`[${c[1] ? "OK" : "FAIL"}] ${c[0]}${c[1] ? "" : " -> " + c[2]}`);
  console.log(`\nRESULTADO: ${(out.checks || []).length - failed.length} OK, ${failed.length + (out.ERROR ? 1 : 0)} FAIL`);
  clearTimeout(hard);
  kills.forEach((f) => f());
  process.exit(failed.length || out.ERROR ? 1 : 0);
})();
