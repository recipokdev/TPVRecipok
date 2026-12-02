// Pagos mixtos y numeracion con varios terminales (Los Argentinos, 29-nov-2026). Corre contra la tienda de pruebas de la bateria (vende de verdad en ella, 1 articulo cada vez).
//   a) Un ticket cobrado con DOS metodos (efectivo + tarjeta): «Cambiar metodo de pago» se niega, con aviso, y no crea rectificativa ni ticket nuevo.
//      (Antes pasaba TODO el importe a un solo metodo y descuadraba la caja: -19,91 EUR.)
//   b) Un ticket de UN metodo si se puede cambiar, y la caja queda bien: por metodo, lo cobrado + la rectificativa + el nuevo suman lo que toca.
//   c) Numero de ticket con varios terminales: el TPV CONFIRMA el ultimo numero con el servidor justo antes de pre-imprimir (consulta minima, tope 1,5 s) y asi no imprime con un numero adivinado ni espera a la factura entera.
//   d) Si aun asi el numero pre-impreso no coincide con el real (caso de un solo terminal registrado cuyo predictor se quedo atras), se avisa y se reimprime con el real.
// No se puede arrancar un segundo TPV con sesion en la tienda de pruebas sin el PIN de admin, asi que «el otro terminal» se simula dejando atras el predictor de numeros de este TPV
// (es exactamente lo que le pasa cuando el otro TPV cobra entre medias). Uso: node tools/tests/run-pay-mixed-numbers.js [--store=zz_bateria_tpv]
"use strict";
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path");
const os = require("os");
const ROOT = process.env.TPV_ROOT ? path.resolve(process.env.TPV_ROOT) : path.join(__dirname, "..", "..");
const { _electron: electron } = require("playwright");
const TS = require("./test-store");

let okN = 0;
let failN = 0;
function check(name, cond, extra) {
  if (cond) { okN++; console.log("[OK]   " + name); }
  else { failN++; console.log("[FAIL] " + name + (extra !== undefined ? " -> " + (typeof extra === "string" ? extra : JSON.stringify(extra)) : "")); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), TS.P1), TPV_TEST_LABEL: "A" };
  for (const k of ["TPV_E2E", "TPV_E2E_USER_DATA", "TPV_MODE", "ELECTRON_RUN_AS_NODE"]) delete env[k];
  let pid = 0;
  try {
    const app = await electron.launch({ args: [ROOT], cwd: ROOT, env });
    pid = app.process().pid;
    let win = null;
    const t0 = Date.now();
    while (!win && Date.now() - t0 < 60000) {
      for (const w of app.windows()) {
        try { if (w.url().includes("index.html") && (await w.evaluate(() => !!document.getElementById("cashHeaderBtn")))) { win = w; break; } } catch (e) {}
      }
      if (!win) await sleep(400);
    }
    check("El TPV arranca con el perfil de pruebas", !!win);
    if (!win) throw new Error("sin ventana");
    for (let i = 0; i < 150; i++) {
      if (await win.evaluate(() => typeof TPV_LOADING !== "undefined" && TPV_LOADING === false && !!window.RECIPOK_API?.apiKey).catch(() => false)) break;
      await sleep(200);
    }
    await sleep(2500);
    await win.evaluate(async () => {
      await setMesasInlineModeEnabled(false, { persist: false });
      window.__sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      // Vende 1 articulo. split = [[codpago, centimos], ...] o null (todo en efectivo). Devuelve lo que se imprimio.
      window.__sell = async function (idx, splitSpec) {
        const sleep = window.__sleep;
        const out = { impresos: [] };
        const origPrint = printTicket, origAuto = isAutoPrintEnabled;
        printTicket = async function (t) { out.impresos.push({ numero: String(t?.numero || ""), pre: !!t?._preprint, t: Math.round(performance.now()) }); };
        isAutoPrintEnabled = function () { return true; };
        try {
          cart = []; renderCart(); closePostPayModal();
          const p = products.filter((x) => Number(x.price) >= 2 && Number(x.price) <= 15 && !x.variants && !isOfferPackProductById(getProductBaseId(x)) && !(getProductAddonsForProduct(x) || []).length && !productHasDerivedStockMarker(x))[idx];
          const tile = Array.from(document.querySelectorAll(".product-tile")).find((t) => (t.textContent || "").includes(String(p.name || p.nombre || "").slice(0, 10)));
          tile.click(); await sleep(400);
          document.querySelector("#payBtn").click();
          for (let i = 0; i < 80 && document.getElementById("payOverlay").classList.contains("hidden"); i++) await sleep(100);
          const mo = document.getElementById("msgOverlay");
          if (mo && !mo.classList.contains("hidden") && /Sin stock suficiente/.test(mo.innerText)) { Array.from(mo.querySelectorAll("button")).find((x) => /Cobrar sin stock/i.test(x.textContent))?.click(); await sleep(1500); }
          { const ag = document.getElementById("agentButtonsOverlay"); if (ag && !ag.classList.contains("hidden")) { const b = ag.querySelector("button"); if (b) { b.click(); await sleep(600); } } }
          const total = payModalState.totalCents;
          out.total = total / 100;
          const formas = payModalState.formas || [];
          const cash = formas.find((f) => isCashPago({ codpago: f.codpago, descripcion: f.descripcion }));
          const other = formas.find((f) => !isCashPago({ codpago: f.codpago, descripcion: f.descripcion }));
          const setAmt = async (cod, cents) => { const i = document.querySelector(`.pay-amount[data-codpago="${cod}"]`); i.click(); i.value = String((cents / 100).toFixed(2)).replace(".", ","); i.dispatchEvent(new Event("input", { bubbles: true })); await sleep(250); };
          if (splitSpec === "mixto") {
            const half = Math.floor(total / 2);
            await setAmt(other.codpago, half);
            await setAmt(cash.codpago, total - half);
            out.metodos = [other.codpago, cash.codpago];
          } else {
            await setAmt(cash.codpago, Math.ceil(total / 500) * 500);
            out.metodos = [cash.codpago];
          }
          document.getElementById("paySaveBtn").click();
          let doc = "";
          for (let i = 0; i < 300; i++) { doc = String(document.getElementById("postPayDoc")?.textContent || ""); if (doc && doc !== "Procesando…" && doc !== "—") break; await sleep(100); }
          out.doc = doc;
          await sleep(2500);
          closePostPayModal();
        } catch (e) { out.error = String(e && e.message || e).slice(0, 300); }
        finally { printTicket = origPrint; isAutoPrintEnabled = origAuto; }
        return out;
      };
      window.__ultimaFactura = async function () {
        const rows = await fetchApiResourceWithParams("facturaclientes", { limit: 1, "sort[idfactura]": "DESC", "filter[idcaja]": getCajaIdSafe() });
        return Array.isArray(rows) ? rows[0] : null;
      };
      window.__recibos = async function (id) {
        const rows = await fetchApiResourceWithParams("reciboclientes", { limit: 0, "filter[idfactura]": id });
        return (Array.isArray(rows) ? rows : []).map((r) => ({ cod: String(r.codpago), imp: Math.round(Number(r.importe) * 100) / 100 }));
      };
      window.__cuentaFacturas = async function () {
        const rows = await fetchApiResourceWithParams("facturaclientes", { limit: 0, "filter[idcaja]": getCajaIdSafe() });
        return Array.isArray(rows) ? rows.length : -1;
      };
    });

    // ---------- a) ticket con DOS metodos: el cambio de metodo se niega
    const mixto = await win.evaluate(async () => {
      const r = {};
      try {
        r.venta = await window.__sell(0, "mixto");
        await window.__sleep(1500);
        const f = await window.__ultimaFactura();
        r.factura = f ? { id: f.idfactura, codigo: f.codigo, total: f.total } : null;
        r.recibos = f ? await window.__recibos(f.idfactura) : [];
        const antes = await window.__cuentaFacturas();
        const evs = []; const origEv = reportClientEvent; reportClientEvent = function (...a) { evs.push({ cat: a[0], code: a[1], msg: String(a[2] || ""), det: a[3] || null, sev: a[4] }); return origEv.apply(this, a); };
        let err = null; try { await changeTicketPaymentMethodByReissue({ facturaRow: f, newCodpago: "TARJETA" }); } catch (e) { err = String(e && e.message || e); }
        const origConfirm = confirmModal; let preguntas = 0; confirmModal = async function () { preguntas++; return false; };
        document.querySelectorAll("#msgOverlay").forEach((e) => e.classList.add("hidden"));
        await openPayEditForFactura(f);
        const ov = document.getElementById("msgOverlay");
        r.aviso = { visible: !!ov && !ov.classList.contains("hidden"), texto: String(document.getElementById("msgText")?.textContent || "").slice(0, 600), preguntas };
        reportClientEvent = origEv; r.eventos = evs.filter((e) => e.code === "cambio-metodo-bloqueado");
        confirmModal = origConfirm; ov && ov.classList.add("hidden");
        await window.__sleep(1000);
        r.cambio = { error: err, facturasAntes: antes, facturasDespues: await window.__cuentaFacturas() };
      } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
      return r;
    });
    check("Se cobra un ticket con DOS metodos de pago (queda con 2 recibos)", !mixto.error && mixto.recibos && mixto.recibos.length === 2 && new Set(mixto.recibos.map((x) => x.cod)).size === 2, mixto);
    check("Cambiar el metodo de pago de ese ticket se niega («varios metodos») y NO crea rectificativa ni ticket nuevo", !mixto.error && /varios métodos/.test((mixto.cambio && mixto.cambio.error) || "") && mixto.cambio.facturasAntes === mixto.cambio.facturasDespues, mixto.cambio);
    check("La pantalla avisa con un cuadro claro y no llega a pedir la confirmacion de «Atencion»", !mixto.error && mixto.aviso && mixto.aviso.visible === true && /varios métodos/.test(mixto.aviso.texto) && mixto.aviso.preguntas === 0, mixto.aviso);
    check("El cuadro dice QUE HACER para corregirlo (devolver con ↩ y volver a cobrar, o avisar a gerencia)", !mixto.error && mixto.aviso && /Devolver/.test(mixto.aviso.texto) && /volver a cobrar|vuelve a cobrar/.test(mixto.aviso.texto) && /gerencia/.test(mixto.aviso.texto), mixto.aviso);
    check("Cada vez que se niega un cambio queda un evento en el servidor («aviso» y «red»), solo con los codigos de forma de pago y sin importes", !mixto.error && Array.isArray(mixto.eventos) && mixto.eventos.some((e) => e.det && e.det.donde === "aviso") && mixto.eventos.some((e) => e.det && e.det.donde === "red") && mixto.eventos.every((e) => e.cat === "cobro" && e.sev === "info" && /^[A-Z0-9_+]+$/i.test(String(e.det.metodos || "")) && !/\d+[.,]\d{2}/.test(JSON.stringify(e))), mixto.eventos);

    // ---------- b) ticket de UN metodo: se puede cambiar y la caja queda bien
    const unico = await win.evaluate(async () => {
      const r = {};
      try {
        r.venta = await window.__sell(1, null);
        await window.__sleep(1500);
        const f = await window.__ultimaFactura();
        r.factura = f ? { id: f.idfactura, codigo: f.codigo, total: f.total, codpago: f.codpago } : null;
        const metodoOrigen = String(f.codpago || "").toUpperCase();
        const destino = (payModalState.formas || []).map((x) => String(x.codpago).toUpperCase()).find((c) => c !== metodoOrigen && !isCashPago({ codpago: c, descripcion: c })) || "TARJETA";
        const antes = await window.__cuentaFacturas();
        let err = null; try { await changeTicketPaymentMethodByReissue({ facturaRow: f, newCodpago: destino }); } catch (e) { err = String(e && e.message || e); }
        await window.__sleep(2500);
        const despues = await window.__cuentaFacturas();
        const rows = await fetchApiResourceWithParams("facturaclientes", { limit: 3, "sort[idfactura]": "DESC", "filter[idcaja]": getCajaIdSafe() });
        const tres = (Array.isArray(rows) ? rows : []).slice(0, 3);
        const porMetodo = {};
        for (const x of tres) { for (const rc of await window.__recibos(x.idfactura)) { porMetodo[rc.cod] = Math.round(((porMetodo[rc.cod] || 0) + rc.imp) * 100) / 100; } }
        r.cambio = { error: err, destino, facturasAntes: antes, facturasDespues: despues, porMetodo, total: f ? Number(f.total) : null, origen: metodoOrigen };
      } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
      return r;
    });
    check("Un ticket de UN solo metodo si se puede cambiar: se crean la rectificativa y el ticket nuevo (2 facturas mas)", !unico.error && !unico.cambio.error && unico.cambio.facturasDespues === unico.cambio.facturasAntes + 2, unico);
    check("... y la caja queda bien: el metodo de origen suma 0 (cobrado - rectificado) y el de destino suma el total", !unico.error && unico.cambio && Math.abs((unico.cambio.porMetodo[unico.cambio.origen] || 0)) < 0.01 && Math.abs((unico.cambio.porMetodo[unico.cambio.destino] || 0) - unico.cambio.total) < 0.01, unico.cambio);

    // ---------- c) con VARIOS terminales: el numero se CONFIRMA con el servidor justo antes de pre-imprimir (ya no se adivina ni se espera a la factura entera)
    // Se retrasa la creacion de la factura 1,5 s para que el orden sea inequivoco: lo pre-impreso debe salir ANTES de que la factura exista.
    const venderMulti = (prepara) => win.evaluate(async (prep) => {
      const r = { confirmaciones: 0 };
      const prevTerminals = terminals; const origCreate = createTicketInFacturaScripts; const hayConfirm = typeof confirmFastTicketNumberWithServer === "function"; const origConfirm = hayConfirm ? confirmFastTicketNumberWithServer : null; const origFetch = fetchApiResourceWithParams;
      try {
        const real = (Array.isArray(terminals) ? terminals : []).filter((t) => String(t?.id || "") && String(t.id) !== "demo");
        // dos terminales registrados (si la tienda de pruebas solo tiene uno, se anade uno de mentira solo en memoria)
        terminals = real.length > 1 ? real : [...real, { id: "9999", name: "Otro TPV (simulado)" }];
        r.multi = isMultiTerminalCompany();
        const last = await window.__ultimaFactura();
        const n = Number(String(last.codigo).match(/(\d+)(?!.*\d)/)[1]);
        const w = (k) => String(last.codigo).replace(/(\d+)(?!.*\d)/, String(k).padStart(String(n).length, "0"));
        r.ultimo = last.codigo;
        setFastTicketNumberCache({});
        if (prep === "atrasado") updateFastTicketNumberByConfirmedCode({ codigo: w(n - 3), codserie: last.codserie || "S", numero2: "", idfactura: 1, terminalId: currentTerminal.id });
        // contador de confirmaciones (se cuenta sin cambiar lo que hace)
        if (hayConfirm) confirmFastTicketNumberWithServer = async function () { r.confirmaciones++; return await origConfirm.apply(this, arguments); };
        if (prep === "otroTPVcobra" && hayConfirm) {
          // el otro TPV cobra justo entre la consulta y la factura: la confirmacion llega con un numero que ya se quedo corto
          confirmFastTicketNumberWithServer = async function (a) { r.confirmaciones++; updateFastTicketNumberByConfirmedCode({ codigo: w(n - 2), codserie: a.codserie, numero2: a.numero2 || "", idfactura: 1, terminalId: a.terminalId }); return true; };
        }
        if (prep === "sinRespuesta") {
          fetchApiResourceWithParams = function (res, params) {
            if (res === "facturaclientes" && params && params["filter[codserie]"] && params.limit === 1 && params["sort[idfactura]"] === "DESC") return new Promise(() => {}); // el servidor no contesta
            return origFetch.apply(this, arguments);
          };
        }
        createTicketInFacturaScripts = async function () { await window.__sleep(1500); const res = await origCreate.apply(this, arguments); r.createEnd = Math.round(performance.now()); return res; };
        document.querySelectorAll(".toast").forEach((t) => t.remove());
        r.ini = Math.round(performance.now());
        r.venta = await window.__sell(2, null);
        fetchApiResourceWithParams = origFetch;
        const f = await window.__ultimaFactura();
        r.real = f ? f.codigo : null;
        r.avisos = Array.from(document.querySelectorAll(".toast")).map((t) => String(t.innerText || "").slice(0, 160));
      } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
      finally { terminals = prevTerminals; createTicketInFacturaScripts = origCreate; if (hayConfirm) confirmFastTicketNumberWithServer = origConfirm; fetchApiResourceWithParams = origFetch; }
      return r;
    }, prepara);
    const okMulti = (x) => !x.error && x.multi === true && x.venta && x.venta.impresos.length === 1 && x.venta.impresos[0].numero === x.real && !(x.avisos || []).some((a) => /el correcto es/.test(a));
    const c1 = await venderMulti("atrasado");
    check("Con 2 terminales y el numero local ATRASADO (el otro TPV cobro entre medias) se confirma con el servidor: se imprime UNA vez, con el numero REAL y sin avisos de desajuste", okMulti(c1) && c1.confirmaciones === 1, c1);
    check("... y se imprime ANTES de que termine de crearse la factura (ya no se espera a ella: eso eran 1-6 s segun el cliente)", !c1.error && c1.venta && c1.venta.impresos.length === 1 && c1.createEnd && c1.venta.impresos[0].t < c1.createEnd - 1000, c1);
    const c2 = await venderMulti("vacio");
    check("Con 2 terminales y SIN numero previo (primer cobro de la sesion) tambien se pre-imprime con el numero confirmado, una sola vez y correcto", okMulti(c2) && c2.confirmaciones === 1 && c2.venta.impresos[0].t < c2.createEnd - 1000, c2);
    const c3 = await venderMulti("sinRespuesta");
    check("Si el servidor NO contesta a la consulta (tope de 1,5 s) no se adivina: se espera a la factura y se imprime UNA vez con el numero real", okMulti(c3) && c3.venta.impresos[0].t >= c3.createEnd - 50, c3);
    check("... y el cobro no se retrasa mas que ese tope (1,5 s) respecto a una venta normal", !c3.error && c3.venta && c3.createEnd && c3.createEnd - c3.ini < 6000, c3);
    const c4 = await venderMulti("otroTPVcobra");
    check("Si el otro TPV cobra justo en medio (numero confirmado ya corto) se pre-imprime con un numero que resulta equivocado, y el TPV lo detecta: avisa y REIMPRIME con el correcto", !c4.error && c4.venta && c4.venta.impresos.length >= 2 && c4.venta.impresos[0].numero !== c4.real && c4.venta.impresos[c4.venta.impresos.length - 1].numero === c4.real && c4.avisos.some((a) => /el correcto es/.test(a)), c4);

    // c5) sin conexion (el TPV ya sabe que esta offline): la confirmacion no espera ni consulta, devuelve false al instante y no se pre-imprime
    const off = await win.evaluate(async () => {
      const r = { llamadas: 0 };
      const prevOffline = TPV_STATE.offline; const origFetch = fetchApiResourceWithParams;
      try {
        fetchApiResourceWithParams = function () { r.llamadas++; return origFetch.apply(this, arguments); };
        TPV_STATE.offline = true;
        const a = performance.now();
        r.resultado = await confirmFastTicketNumberWithServer({ codserie: "S", numero2: "", terminalId: currentTerminal.id });
        r.ms = Math.round(performance.now() - a);
      } catch (e) { r.error = String(e && e.message || e).slice(0, 200); }
      finally { TPV_STATE.offline = prevOffline; fetchApiResourceWithParams = origFetch; }
      return r;
    });
    check("Sin conexion (TPV offline) la confirmacion del numero no consulta ni espera: devuelve false al instante, asi que no se pre-imprime y la venta va a la cola", !off.error && off.resultado === false && off.llamadas === 0 && off.ms < 100, off);

    // ---------- d) un solo terminal con el predictor atrasado: se pre-imprime mal, se detecta, avisa y se reimprime con el real
    const uno = await win.evaluate(async () => {
      const r = {};
      const prevTerminals = terminals; const prevSeenD = __presenceLiveSeen; const prevListD = apiListTerminalPresenceRemote;
      try {
        // La demo es compartida: otro equipo conectado a la vez (visto el 2-dic-2026) cambiaria el resultado. Se anula el sondeo real y se fija «un solo equipo».
        apiListTerminalPresenceRemote = async () => null;
        __presenceLiveSeen = { count: 1, at: Date.now() };
        terminals = (Array.isArray(terminals) ? terminals : []).filter((t) => String(t?.id || "") === String(currentTerminal.id)).slice(0, 1);
        r.multi = isMultiTerminalCompany();
        const last = await window.__ultimaFactura();
        const n = Number(String(last.codigo).match(/(\d+)(?!.*\d)/)[1]);
        const w = (k) => String(last.codigo).replace(/(\d+)(?!.*\d)/, String(k).padStart(String(n).length, "0"));
        setFastTicketNumberCache({});
        updateFastTicketNumberByConfirmedCode({ codigo: w(n - 3), codserie: last.codserie || "S", numero2: "", idfactura: 1, terminalId: currentTerminal.id });
        markFastTicketPredictorConfirmed();
        document.querySelectorAll(".toast").forEach((t) => t.remove());
        r.confirmaciones = 0; const hayConfirm1 = typeof confirmFastTicketNumberWithServer === "function"; const origConfirm1 = hayConfirm1 ? confirmFastTicketNumberWithServer : null; if (hayConfirm1) confirmFastTicketNumberWithServer = async function () { r.confirmaciones++; return await origConfirm1.apply(this, arguments); };
        try { r.venta = await window.__sell(3, null); } finally { if (hayConfirm1) confirmFastTicketNumberWithServer = origConfirm1; }
        const f = await window.__ultimaFactura();
        r.real = f ? f.codigo : null;
        r.avisos = Array.from(document.querySelectorAll(".toast")).map((t) => String(t.innerText || "").slice(0, 160));
      } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
      finally { terminals = prevTerminals; __presenceLiveSeen = prevSeenD; apiListTerminalPresenceRemote = prevListD; }
      return r;
    });
    const imp = (uno.venta && uno.venta.impresos) || [];
    check("Con un solo terminal NO se consulta al servidor antes de imprimir (sigue igual de rapido que siempre)", !uno.error && uno.multi === false && uno.confirmaciones === 0, uno);
    check("Con un solo terminal y el predictor atrasado se pre-imprime (numero que luego resulta equivocado)", !uno.error && uno.multi === false && imp.length >= 1 && imp[0].numero !== uno.real && imp[0].numero !== "", uno);
    check("... al llegar el numero real se detecta: avisa y se REIMPRIME con el numero correcto", !uno.error && imp.length >= 2 && imp[imp.length - 1].numero === uno.real && uno.avisos.some((a) => /el correcto es/.test(a)), uno);

    // ---------- e) UN terminal pero con OTRO EQUIPO vivo en el mismo terminal (Asador el Gallo: TPV del mostrador + portatil del jefe, 2-dic-2026)
    // La presencia (sondeo que ya existe) dice cuantos equipos vivos hay; con mas de uno se confirma el numero con el servidor igual que con 2 terminales.
    const venderPresencia = (presencia) => win.evaluate(async (pres) => {
      const r = { confirmaciones: 0 };
      const prevTerminals = terminals; const prevSeen = __presenceLiveSeen; const prevListP = apiListTerminalPresenceRemote; const origCreate = createTicketInFacturaScripts; const hayConfirm = typeof confirmFastTicketNumberWithServer === "function"; const origConfirm = hayConfirm ? confirmFastTicketNumberWithServer : null;
      try {
        apiListTerminalPresenceRemote = async () => null; // el sondeo real no pisa lo que fija la prueba
        terminals = (Array.isArray(terminals) ? terminals : []).filter((t) => String(t?.id || "") === String(currentTerminal.id)).slice(0, 1);
        r.multiTerminales = isMultiTerminalCompany();
        __presenceLiveSeen = pres === "otroEquipo" ? { count: 2, at: Date.now() } : pres === "caducado" ? { count: 2, at: Date.now() - 10 * 60 * 1000 } : { count: 1, at: Date.now() };
        r.otrosEquipos = hasOtherLiveMachinesRecently();
        const last = await window.__ultimaFactura();
        const n = Number(String(last.codigo).match(/(\d+)(?!.*\d)/)[1]);
        const w = (k) => String(last.codigo).replace(/(\d+)(?!.*\d)/, String(k).padStart(String(n).length, "0"));
        setFastTicketNumberCache({});
        updateFastTicketNumberByConfirmedCode({ codigo: w(n - 3), codserie: last.codserie || "S", numero2: "", idfactura: 1, terminalId: currentTerminal.id });
        markFastTicketPredictorConfirmed();
        if (hayConfirm) confirmFastTicketNumberWithServer = async function () { r.confirmaciones++; return await origConfirm.apply(this, arguments); };
        createTicketInFacturaScripts = async function () { await window.__sleep(1500); const res = await origCreate.apply(this, arguments); r.createEnd = Math.round(performance.now()); return res; };
        document.querySelectorAll(".toast").forEach((t) => t.remove());
        r.venta = await window.__sell(2, null);
        const f = await window.__ultimaFactura();
        r.real = f ? f.codigo : null;
        r.avisos = Array.from(document.querySelectorAll(".toast")).map((t) => String(t.innerText || "").slice(0, 160));
      } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
      finally { terminals = prevTerminals; __presenceLiveSeen = prevSeen; apiListTerminalPresenceRemote = prevListP; createTicketInFacturaScripts = origCreate; if (hayConfirm) confirmFastTicketNumberWithServer = origConfirm; }
      return r;
    }, presencia);
    const pe = await venderPresencia("otroEquipo");
    check("Un solo terminal pero la presencia ve OTRO EQUIPO vivo: se confirma el numero con el servidor, se imprime UNA vez con el numero REAL y sin avisos de desajuste", !pe.error && pe.multiTerminales === false && pe.otrosEquipos === true && pe.confirmaciones === 1 && pe.venta && pe.venta.impresos.length === 1 && pe.venta.impresos[0].numero === pe.real && !(pe.avisos || []).some((a) => /el correcto es/.test(a)), pe);
    check("... y sigue imprimiendo ANTES de que termine de crearse la factura (no se espera a ella)", !pe.error && pe.venta && pe.venta.impresos.length === 1 && pe.createEnd && pe.venta.impresos[0].t < pe.createEnd - 1000, pe);
    const pc = await venderPresencia("caducado");
    check("Si el ultimo sondeo de presencia es viejo (10 min) no se supone nada: no se consulta al servidor (el dato caduca solo)", !pc.error && pc.otrosEquipos === false && pc.confirmaciones === 0, pc);
    const p1 = await venderPresencia("solo");
    check("Con un solo equipo vivo en presencia no se consulta al servidor (sigue igual de rapido que siempre)", !p1.error && p1.otrosEquipos === false && p1.confirmaciones === 0, p1);
  } catch (e) {
    check("La prueba termina sin errores", false, String((e && e.message) || e).slice(0, 300));
  } finally {
    try { if (pid) require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch (e) {}
  }
  console.log(`\nRESULTADO: ${okN} OK, ${failN} FAIL`);
  process.exit(failN ? 1 : 0);
})();
