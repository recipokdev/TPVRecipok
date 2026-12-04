// Cajon automatico Cashlogy (js/tpv/cashlogy/*): solo codigo, sin abrir el TPV y sin cajon real.
// Un servidor TCP falso hace de CashlogyConnector (127.0.0.1) y contesta como el manual. Comprueba el protocolo, el gestor
// (cobro normal, pagar de mas, cancelar, cliente lento, aviso WR:LEVEL, trama cortada, conexion perdida) y la interfaz de cobro
// (filtro por empresa, avisos con el importe cuando se queda dinero dentro).
// Revision del 2-dic-2026 de la rama del jefe: cada caso de aqui fallaba o no existia antes de los arreglos.
// Uso: node tools/tests/run-cashlogy.js
"use strict";
const fs = require("fs");
const net = require("net");
const path = require("path");
const vm = require("vm");
const ROOT = process.env.TPV_ROOT ? path.resolve(process.env.TPV_ROOT) : path.join(__dirname, "..", "..");
const P = require(path.join(ROOT, "js", "tpv", "cashlogy", "cashlogy-protocol.js"));
const { CashlogyManager } = require(path.join(ROOT, "js", "tpv", "cashlogy", "cashlogy-manager.js"));

let okN = 0;
let failN = 0;
function check(name, cond, extra) {
  if (cond) { okN++; console.log("[OK]   " + name); }
  else { failN++; console.log("[FAIL] " + name + (extra !== undefined ? " -> " + (typeof extra === "string" ? extra : JSON.stringify(extra)) : "")); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- servidor falso
async function startFakeConnector() {
  const fake = { received: [], onFrame: null, sockets: new Set() };
  const reply = (s, d) => {
    fake.received.push(d);
    if (d.startsWith("#I#")) return fake.setupDelayMs ? setTimeout(() => { try { s.write("#0#1.04#"); } catch {} }, fake.setupDelayMs) : s.write("#0#1.04#");
    if (d.startsWith("#E#")) return s.write("#0#");
    if (fake.onFrame) fake.onFrame(s, d);
  };
  fake.server = net.createServer((s) => {
    fake.sockets.add(s);
    s.on("close", () => fake.sockets.delete(s));
    s.on("error", () => {});
    s.on("data", (d) => reply(s, d.toString("latin1")));
  });
  await new Promise((r) => fake.server.listen(0, "127.0.0.1", r));
  fake.port = fake.server.address().port;
  fake.stop = async () => { for (const s of fake.sockets) s.destroy(); await new Promise((r) => fake.server.close(r)); };
  return fake;
}
async function newManager(fake, extra) {
  const m = new CashlogyManager();
  await m.setEnabled(true, Object.assign({ host: "127.0.0.1", port: fake.port, chargeTimeoutMs: 600 }, extra || {}));
  return m;
}

(async () => {
  // ---------------------------------------------------------------- protocolo
  check("Protocolo: importes siempre en centimos enteros (12,20 -> 1220; 0,1+0,2 no deriva)", P.amountToCents(12.2) === 1220 && P.amountToCents(0.3) === 30 && P.amountToCents(19.99) === 1999);
  check("Protocolo: un importe negativo o no numerico se rechaza", (() => { try { P.amountToCents(-1); return false; } catch { return true; } })() && (() => { try { P.amountToCents("x"); return false; } catch { return true; } })());
  check("Protocolo: la orden de cobro lleva el importe en centimos y 12 campos", P.buildChargeCommand({ operationNumber: 1, amount: 12.2 }) === "#C#00001#1#1220#1#0#0#1#0#1#0#0#", P.buildChargeCommand({ operationNumber: 1, amount: 12.2 }));
  check("Protocolo: no existe ninguna orden destructiva (vaciar, retirar efectivo, backoffice)", !Object.keys(P).some((k) => /empty|remove|backoffice|vaciar/i.test(k)));
  check("Protocolo: una respuesta SIN campos (#ER:BUSY#) se reconoce (antes salia con codigo vacio)", P.parseChargeResponse("#ER:BUSY#").errorCode === "ER:BUSY" && P.splitFrame("#ER:BUSY#").code === "ER:BUSY");
  let r = P.parseChargeResponse("#0#2000#780#0#0#");
  check("Protocolo: pagar de mas (20 con cambio 7,80) -> neto 12,20", r.ok && Math.abs(r.netCollected - 12.2) < 1e-9, r);
  r = P.parseChargeResponse("#WR:LEVEL#1220#0#0#0#");
  check("Protocolo: WR:LEVEL con importes es un cobro HECHO con aviso (antes se trataba como error)", r.ok && r.warning === "WR:LEVEL" && Math.abs(r.netCollected - 12.2) < 1e-9, r);
  r = P.parseChargeResponse("#WR:CANCEL#500#500#0#0#");
  check("Protocolo: cancelar tras meter 5 y devolverlos -> cancelado, neto 0", r.cancelled && !r.ok && r.netCollected === 0, r);
  check("Protocolo: trama cortada tras un # (\"#0#2000#\") NO se da por completa; la entera si", !P.isChargeFrameComplete("#0#2000#") && P.isChargeFrameComplete("#0#2000#780#0#0#") && P.isChargeFrameComplete("#ER:BUSY#") && !P.isChargeFrameComplete("#WR:CANCEL#500#"));

  // ---------------------------------------------------------------- gestor contra el cajon falso
  let fake = await startFakeConnector();
  let m = await newManager(fake);
  check("Gestor: conecta, hace #I# una vez y queda conectado con la version del protocolo", m.getState().connected && m.getState().protocolVersion === "1.04" && fake.received.filter((x) => x.startsWith("#I#")).length === 1, m.getState());

  fake.onFrame = (s) => s.write("#0#2000#780#0#0#");
  r = await m.charge(12.2);
  check("Gestor: cobro pagando de mas -> neto 12,20 y el cajon vuelve a quedar libre", r.ok && Math.abs(r.netCollected - 12.2) < 1e-9 && m.getState().busy === false, r);

  fake.onFrame = (s) => s.write("#WR:CANCEL#0#0#0#0#");
  r = await m.charge(12.2);
  check("Gestor: cancelar en la maquina sin meter dinero -> cancelado, neto 0", r.cancelled && r.netCollected === 0, r);

  fake.onFrame = (s) => { s.write("#0#2000#"); setTimeout(() => s.write("780#0#0#"), 80); };
  r = await m.charge(12.2);
  check("Gestor: respuesta partida en dos paquetes -> espera al resto y calcula 12,20 (antes daba 20)", r.ok && Math.abs(r.netCollected - 12.2) < 1e-9, r);

  fake.onFrame = (s) => s.write("#WR:LEVEL#1220#0#0#0#");
  r = await m.charge(12.2);
  check("Gestor: WR:LEVEL -> cobro correcto con aviso", r.ok && r.warning === "WR:LEVEL" && Math.abs(r.netCollected - 12.2) < 1e-9, r);

  fake.onFrame = (s) => s.write("#ER:BUSY#");
  r = await m.charge(5);
  check("Gestor: ER:BUSY sin campos -> error con su codigo", !r.ok && r.errorCode === "ER:BUSY", r);

  // dos cobros a la vez: el segundo se rechaza sin tocar la maquina
  fake.onFrame = (s) => setTimeout(() => s.write("#0#1000#0#0#0#"), 150);
  const before = fake.received.filter((x) => x.startsWith("#C")).length;
  const p1 = m.charge(10);
  let second = null; try { await m.charge(10); } catch (e) { second = e.message; }
  await p1;
  check("Gestor: un segundo cobro con otro en marcha se rechaza y solo llega UNA orden al cajon", /already in progress/.test(second || "") && fake.received.filter((x) => x.startsWith("#C")).length === before + 1, { second });

  // cliente lento: el plazo se agota y la maquina contesta DESPUES
  fake.onFrame = (s) => setTimeout(() => s.write("#0#1220#0#0#0#"), 1000);
  let err = null; const t0 = Date.now();
  try { await m.charge(12.2); } catch (e) { err = e.message; }
  check("Cliente lento: pasado el plazo el TPV avisa con TIMEOUT_CHARGE", err === "TIMEOUT_CHARGE" && Date.now() - t0 < 900, { err, ms: Date.now() - t0 });
  check("Cliente lento: el cajon sigue OCUPADO (la maquina aun puede estar cobrando) y no admite otro cobro", m.getState().busy === true);
  let third = null; try { await m.charge(5); } catch (e) { third = e.message; }
  check("Cliente lento: un nuevo cobro mientras tanto se rechaza (antes se mandaba y la maquina contestaba ER:BUSY)", /already in progress/.test(third || ""), third);
  await sleep(900);
  const late = m.getState().lateCharge;
  check("Cliente lento: la respuesta TARDIA se conserva (antes se tiraba: dinero dentro sin venta) con su importe", !!late && late.result && late.result.ok && Math.abs(late.result.netCollected - 12.2) < 1e-9 && late.requested === 12.2, late);
  check("Cliente lento: tras la respuesta tardia el cajon vuelve a estar libre", m.getState().busy === false);

  // conexion perdida a mitad de un cobro cuyo plazo ya se agoto: se avisa de que no se sabe que paso
  fake.onFrame = () => {}; // no contesta nunca
  err = null; try { await m.charge(7); } catch (e) { err = e.message; }
  const lateBefore = m.getState().lateCharge && m.getState().lateCharge.at;
  for (const s of fake.sockets) s.destroy();
  await sleep(200);
  const l2 = m.getState().lateCharge;
  check("Conexion perdida tras agotar el plazo: queda anotado un cobro de resultado desconocido y el cajon se libera", err === "TIMEOUT_CHARGE" && l2 && l2.unknown === true && l2.requested === 7 && l2.at !== lateBefore && m.getState().busy === false && m.getState().connected === false, { err, l2 });

  // conexion perdida a mitad de un cobro EN PLAZO: el cobro falla con SOCKET_CLOSED
  await m.disconnect({ closeConnector: false });
  await m.setEnabled(true, { host: "127.0.0.1", port: fake.port, chargeTimeoutMs: 5000 });
  fake.onFrame = (s) => setTimeout(() => s.destroy(), 100);
  err = null; try { await m.charge(9); } catch (e) { err = e.message; }
  check("Conexion perdida con el cobro en plazo: el cobro falla con SOCKET_CLOSED y el cajon se libera", err === "SOCKET_CLOSED" && m.getState().busy === false, err);

  // cierre: #E# solo cuando se pide (cierre normal), no al reconectar/reiniciar
  await m.setEnabled(true, { host: "127.0.0.1", port: fake.port });
  fake.received.length = 0;
  await m.disconnect({ closeConnector: false });
  check("Cierre: soltar la conexion SIN cerrar el conector no manda #E# (reinicio del TPV, «Reconectar»)", !fake.received.some((x) => x.startsWith("#E#")), fake.received);
  await m.setEnabled(true, { host: "127.0.0.1", port: fake.port });
  fake.received.length = 0;
  await m.disconnect({ closeConnector: true });
  check("Cierre: el cierre normal del TPV si manda #E#", fake.received.some((x) => x.startsWith("#E#")), fake.received);
  await fake.stop();

  // Primera conexion de una maquina lenta en prepararse (Ochoa, 3-dic-2026: «Conectar» daba error y «Reconectar» funcionaba): el #I# tarda
  // 6,5 s, mas que el plazo de 5 s para abrir el TCP. Antes ese mismo plazo cortaba la conexion (TIMEOUT_CONNECT).
  fake = await startFakeConnector();
  fake.setupDelayMs = 6500;
  m = new CashlogyManager();
  await m.setEnabled(true, { host: "127.0.0.1", port: fake.port });
  check("Conexion: una maquina que tarda 6,5 s en el #I# conecta a la primera (antes TIMEOUT_CONNECT a los 5 s)", m.getState().connected === true && m.getState().protocolVersion === "1.04" && !m.getState().lastError, m.getState());
  await m.disconnect({ closeConnector: false });
  await fake.stop();
  check("Conexion: el plazo del #I# es propio y largo (45 s) y el de abrir el TCP sigue siendo 5 s", new CashlogyManager().config.setupTimeoutMs === 45000 && new CashlogyManager().config.connectTimeoutMs === 5000);

  // ---------------------------------------------------------------- interfaz de cobro (js/tpv/cashlogy/cashlogy-payment-ui.js)
  function loadPaymentUi(slug, chargeImpl, stateImpl) {
    const toasts = [];
    const events = [];
    const stateListeners = [];
    const win = {
      getCurrentSlugForReservations: () => slug,
      reportClientEvent: (...a) => events.push(a),
      TPV_CASHLOGY: {
        getState: async () => stateImpl || { ok: true, state: { enabled: true, connected: true } },
        charge: async (a) => { win.__charges = (win.__charges || 0) + 1; return chargeImpl(a); },
        onState: (cb) => stateListeners.push(cb),
      },
    };
    const sandbox = { window: win, document: { querySelectorAll: () => [] }, console, setTimeout, toast: (m, t) => toasts.push({ m, t }), Date };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, "js", "tpv", "cashlogy", "cashlogy-payment-ui.js"), "utf8"), sandbox);
    return { api: win.TPV_CASHLOGY_PAYMENT, toasts, events, win, stateListeners };
  }
  const okRes = (net) => async () => ({ ok: true, result: { ok: true, cancelled: false, netCollected: net, autoCharged: net, returned: 0, manualEntered: 0 } });

  let ui = loadPaymentUi("confiteriaochoa", okRes(12.2));
  check("Empresa permitida: confiteriaochoa -> disponible y listo", ui.api.isCashlogyAvailableForCompany() === true && (await ui.api.isCashlogyReady()) === true);
  for (const other of ["demo", "los_argentinos", "asador_el_gallo", "", "confiteriaochoa2"]) {
    ui = loadPaymentUi(other, okRes(12.2));
    const ready = await ui.api.isCashlogyReady();
    const got = await ui.api.chargeViaCashlogy(12.2);
    check("Otra empresa (" + (other || "sin empresa") + "): sin boton y sin cobro, aunque la clave este activada", ready === false && got === null && !ui.win.__charges, { ready, got });
  }
  ui = loadPaymentUi("ConfiteriaOchoa", okRes(12.2));
  check("La comprobacion de empresa no distingue mayusculas", ui.api.isCashlogyAvailableForCompany() === true);

  ui = loadPaymentUi("confiteriaochoa", okRes(12.2));
  check("Cobro correcto: devuelve el importe neto y deja rastro en el servidor", (await ui.api.chargeViaCashlogy(12.2)) === 12.2 && ui.events.some((e) => e[1] === "cashlogy-cobro" && e[5] && e[5].trail === true), ui.events);

  ui = loadPaymentUi("confiteriaochoa", async () => ({ ok: true, result: { ok: true, warning: "WR:LEVEL", netCollected: 12.2 } }));
  check("WR:LEVEL: se rellena el importe cobrado y solo se avisa (antes: error y 0 rellenado)", (await ui.api.chargeViaCashlogy(12.2)) === 12.2 && ui.toasts.some((t) => t.t === "warn" && /nivel/.test(t.m)), ui.toasts);

  ui = loadPaymentUi("confiteriaochoa", async () => ({ ok: true, result: { ok: false, cancelled: true, netCollected: 5 } }));
  check("Cancelado con 5 € dentro: no rellena nada y el aviso dice CUANTO se ha quedado la maquina", (await ui.api.chargeViaCashlogy(12.2)) === null && ui.toasts.some((t) => t.t === "err" && /5,00 €/.test(t.m)), ui.toasts);

  ui = loadPaymentUi("confiteriaochoa", async () => ({ ok: true, result: { ok: false, errorCode: "ER:GENERIC", netCollected: 3.5 } }));
  check("Error del cajon con 3,50 € dentro: el aviso dice cuanto y deja rastro de error", (await ui.api.chargeViaCashlogy(12.2)) === null && ui.toasts.some((t) => /3,50 €/.test(t.m)) && ui.events.some((e) => e[1] === "cashlogy-error"), { toasts: ui.toasts, events: ui.events });

  ui = loadPaymentUi("confiteriaochoa", async () => ({ ok: false, error: "TIMEOUT_CHARGE" }));
  check("Plazo agotado: avisa de que NO se cobre otra vez (el dinero puede estar ya dentro)", (await ui.api.chargeViaCashlogy(12.2)) === null && ui.toasts.some((t) => t.t === "err" && /no cobres otra vez/.test(t.m)), ui.toasts);

  ui = loadPaymentUi("confiteriaochoa", okRes(10));
  check("Cobro parcial (10 de 12,20): devuelve 10 y avisa de completar con otra forma de pago", (await ui.api.chargeViaCashlogy(12.2)) === 10 && ui.toasts.some((t) => /Completa el resto/.test(t.m)), ui.toasts);

  // cobro tardio que llega por el estado en vivo: se avisa UNA vez, con el importe
  ui = loadPaymentUi("confiteriaochoa", okRes(12.2));
  const lateAt = Date.now() + 1000;
  const lateState = { enabled: true, connected: true, lateCharge: { at: lateAt, requested: 12.2, result: { ok: true, netCollected: 12.2 } } };
  ui.stateListeners.forEach((cb) => cb(lateState));
  ui.stateListeners.forEach((cb) => cb(lateState));
  const lateToasts = ui.toasts.filter((t) => /sin respuesta/.test(t.m));
  check("Cobro tardio: se avisa con el importe cobrado (12,20 €) y SOLO una vez aunque el estado se repita", lateToasts.length === 1 && /12,20 €/.test(lateToasts[0].m) && lateToasts[0].t === "err", ui.toasts);

  // Devolucion con parte en efectivo: de momento el cajon NO suelta dinero; se avisa con el importe a entregar a mano y se deja rastro
  ui = loadPaymentUi("confiteriaochoa", okRes(1));
  await ui.api.noteCashRefund(7.5);
  check("Devolucion en efectivo (Ochoa, cajon activado): avisa con el importe a entregar a mano y deja rastro", ui.toasts.some((x) => /entrega 7,50 €/.test(x.m)) && ui.events.some((e) => e[1] === "cashlogy-devolucion-manual" && e[5] && e[5].trail === true), { toasts: ui.toasts, events: ui.events });
  ui = loadPaymentUi("confiteriaochoa", okRes(1));
  await ui.api.noteCashRefund(0);
  check("Devolucion sin efectivo: no avisa", ui.toasts.length === 0 && ui.events.length === 0, ui.toasts);
  ui = loadPaymentUi("demo", okRes(1));
  await ui.api.noteCashRefund(7.5);
  check("Devolucion en efectivo en otra empresa: no avisa de nada", ui.toasts.length === 0 && ui.events.length === 0, ui.toasts);
  ui = loadPaymentUi("confiteriaochoa", okRes(1), { ok: true, state: { enabled: false, connected: false } });
  await ui.api.noteCashRefund(7.5);
  check("Devolucion en efectivo con el cajon desactivado: no avisa", ui.toasts.length === 0, ui.toasts);
  ui = loadPaymentUi("confiteriaochoa", async () => ({ ok: true, result: { ok: true, warning: "WR:LEVEL", netCollected: 2.5 } }));
  await ui.api.chargeViaCashlogy(2.5);
  check("WR:LEVEL: el aviso dice claramente que el cobro SI se ha hecho", ui.toasts.some((x) => /El cobro SÍ se ha hecho/.test(x.m)), ui.toasts);
  ui = loadPaymentUi("confiteriaochoa", okRes(1));
  ui.stateListeners.forEach((cb) => cb({ enabled: true, connected: false, connecting: false, lastError: "TIMEOUT_CONNECT", host: "127.0.0.1", port: 8092 }));
  ui.stateListeners.forEach((cb) => cb({ enabled: true, connected: false, connecting: false, lastError: "TIMEOUT_CONNECT", host: "127.0.0.1", port: 8092 }));
  check("Conexion fallida: queda rastro en el servidor (una vez por error distinto)", ui.events.filter((e) => e[1] === "cashlogy-conexion-error").length === 1, ui.events);

  // Cliente que paga de mas (3-dic-2026): el ticket debe decir lo que METIO (10), no solo el neto (7)
  ui = loadPaymentUi("confiteriaochoa", async () => ({ ok: true, result: { ok: true, autoCharged: 10, manualEntered: 0, returned: 3, netCollected: 7 } }));
  const netPaid = await ui.api.chargeViaCashlogy(7);
  const lc = ui.api.getLastCharge && ui.api.getLastCharge();
  check("Paga de mas (10 por 7): el cobro devuelve el neto 7 y recuerda que el cliente entrego 10 y la maquina devolvio 3", netPaid === 7 && lc && lc.net === 7 && lc.given === 10 && lc.returned === 3 && ui.toasts.length === 0, { netPaid, lc, toasts: ui.toasts });
  ui = loadPaymentUi("confiteriaochoa", async () => ({ ok: true, result: { ok: true, autoCharged: 7, manualEntered: 0, returned: 0, netCollected: 7 } }));
  await ui.api.chargeViaCashlogy(7);
  const lc2 = ui.api.getLastCharge();
  check("Importe justo: entregado = neto y nada devuelto", lc2 && lc2.given === 7 && lc2.returned === 0, lc2);

  // ---------------------------------------------------------------- textos del programa (guardas)
  const rend = fs.readFileSync(path.join(ROOT, "renderer.js"), "utf8");
  const mainJs = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
  const opts = fs.readFileSync(path.join(ROOT, "js", "tpv", "cashlogy", "cashlogy-options-ui.js"), "utf8");
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  check("Cobro: con un cobro ya hecho por la maquina en la ventana, «Confirmar Pago» NO vuelve a cobrar en la maquina", /if \(!CASHLOGY_READY_FLAG \|\| payModalState\.cashManual \|\| payModalState\.cashlogyCents > 0\) return 0;/.test(rend) && /payModalState\.cashlogyCents = netC;/.test(rend) && /payModalState\.cashlogyCents = 0;\s*\n\s*\n\s*\/\/ Ticket a 0/.test(rend.replace(/\r/g, "")));
  check("Cobro: cerrar la ventana con dinero ya cobrado en el cajon avisa y deja rastro", /cashlogy-cobro-sin-venta/.test(rend) && /Se cobraron \$\{c\} € en el cajón automático pero la venta no se ha completado/.test(rend));
  check("Cobro: cobrado ENTERO en la maquina (importe exacto) la venta se confirma sola y deja rastro; cobro parcial o con ventana cerrada no", /if \(Math\.abs\(netC - machineC\) <= 1\) \{[\s\S]{0,700}cashlogy-confirmacion-automatica[\s\S]{0,300}return true;/.test(rend) && /if \(done\) finishPay\(\);/.test(rend) && /ya estaba cerrada y la venta no se ha completado/.test(rend));
  check("Cobro: con cambio devuelto por el cajon se rellena lo ENTREGADO (el ticket dice entregado 10 / cambio 3) y el panel post-pago avisa de que el cambio YA esta devuelto", /api\?\.getLastCharge\?\.\(\)/.test(rend) && /filledC = toCents\(lc\.given\)/.test(rend) && /__CASHLOGY_CHANGE_RETURNED__ = \{ cambio: lc\.returned/.test(rend) && /Cambio \(YA devuelto por el cajón\)/.test(rend));
  check("Devoluciones: tras una devolucion con efectivo se avisa del importe a entregar a mano (el cajon aun no devuelve solo)", /window\.TPV_CASHLOGY_PAYMENT\?\.noteCashRefund\?\.\(cashRefundAbs\)/.test(rend));
  check("Cobro: ya no hay boton por fila; «Confirmar Pago» dice lo que cobrara la maquina y la nombra «Cashlogy» (no «Cajon», que se confunde con el cajon portamonedas)", !/cashlogyBtn/.test(rend) && /sub = `Cashlogy cobra \$\{centsToEuro2es\(machineC\)\}`;/.test(rend));
  check("Cobro: a la maquina se le pide SOLO la parte de efectivo (lo tecleado en efectivo sin el cambio; la tarjeta no pasa por ella)", /const cashDueC = Math\.min\(cashGivenC, Math\.max\(0, totalC - nonCashSumC\)\);/.test(rend) && /chargeViaCashlogy\?\.\(fromCents\(machineC\)\)/.test(rend));
  check("Cobro: con la maquina cobrando no se puede cerrar la ventana desde el TPV (solo CANCELAR en la maquina)", /if \(payModalState\.cashlogyBusy\) \{\s*toast\("El Cashlogy está cobrando\./.test(rend));
  check("Reinicio: al cerrar el TPV para reiniciarse (actualizacion o emergencia) NO se manda #E#", /const restarting = appIsInstallingUpdate \|\| forceRelaunchForUpdate \|\| forceEmergencyRestart;\s*\n\s*cashlogyManager\.disconnect\(\{ closeConnector: !restarting \}\);/.test(mainJs.replace(/\r/g, "")));
  check("Opciones: la seccion viene oculta (data-feature-off) y solo se muestra a un administrador de una empresa permitida", /data-sec="cashlogy" data-admin-only data-feature-off style="display: none"/.test(html) && /isCashlogyAvailableForCompany/.test(opts) && /if \(!applyAvailabilityUI\(\)\) return;/.test(opts));
  check("Empresas permitidas: solo confiteriaochoa", /const CASHLOGY_ALLOWED_SLUGS = \["confiteriaochoa"\];/.test(fs.readFileSync(path.join(ROOT, "js", "tpv", "cashlogy", "cashlogy-payment-ui.js"), "utf8")));

  console.log("RESULTADO: " + okN + " OK, " + failN + " FAIL");
  process.exit(failN ? 1 : 0);
})().catch((e) => { console.log("[FAIL] error inesperado: " + (e && e.stack || e)); console.log("RESULTADO: " + okN + " OK, " + (failN + 1) + " FAIL"); process.exit(1); });
