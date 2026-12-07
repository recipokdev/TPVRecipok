// Devoluciones en efectivo con el cajon automatico Cashlogy (el cajon ENTREGA dinero): solo codigo, sin abrir el TPV y
// sin cajon real. Un servidor TCP falso hace de CashlogyConnector y contesta como el manual (6.2.14 «Payout amount»,
// orden #P#). Comprueba el formato de la orden y de su respuesta, el gestor (un solo envio, plazos, respuestas tardias,
// conexion perdida), la interfaz de cobro, el diario y las decisiones del controlador de entregas, y las guardas de
// renderer.js / main.js / preload.js. NO prueba la maquina real: la trama sigue el manual pero hay que probarla con
// la maquina (importes pequenos, fuera de horario) antes de activar cashlogy.payoutEnabled.
// Uso: node tools/tests/run-cashlogy-refunds.js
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
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");

// ------------------------------------------------------------ servidor falso
async function startFake() {
  const fake = { received: [], onFrame: null, sockets: new Set() };
  fake.server = net.createServer((s) => {
    fake.sockets.add(s);
    s.on("close", () => fake.sockets.delete(s));
    s.on("error", () => {});
    s.on("data", (d) => {
      const f = d.toString("latin1");
      fake.received.push(f);
      if (f.startsWith("#I#")) return s.write("#0#2.05#");
      if (f.startsWith("#E#")) return s.write("#0#");
      if (fake.onFrame) fake.onFrame(s, f);
    });
  });
  await new Promise((r) => fake.server.listen(0, "127.0.0.1", r));
  fake.port = fake.server.address().port;
  fake.count = (letter) => fake.received.filter((x) => x.startsWith("#" + letter + "#")).length;
  fake.stop = async () => { for (const s of fake.sockets) s.destroy(); await new Promise((r) => fake.server.close(r)); };
  return fake;
}
async function newMgr(fake, extra) {
  const m = new CashlogyManager();
  await m.setEnabled(true, Object.assign({ host: "127.0.0.1", port: fake.port, chargeTimeoutMs: 600, payoutTimeoutMs: 600, payoutEnabled: true }, extra || {}));
  return m;
}
async function rejectionOf(p) { try { await p; return null; } catch (e) { return e; } }

(async () => {
  // =========================================================== protocolo: clasificacion conservadora
  const cls = (req, parsed) => P.classifyPayout(req, parsed);
  check("Clasificar: entregado EXACTO y dado por bueno -> paid", cls(1250, { ok: true, paid: 12.5 }).status === "paid");
  check("Clasificar: WR:LEVEL con el importe exacto -> paid CON aviso", (() => { const r = cls(1250, { ok: true, warning: "WR:LEVEL", paid: 12.5 }); return r.status === "paid" && r.warning === "WR:LEVEL"; })());
  check("Clasificar: WR:LEVEL con MENOS de lo pedido -> partial (no es exito automatico, a diferencia de un cobro)", cls(1250, { ok: true, warning: "WR:LEVEL", paid: 8 }).status === "partial");
  check("Clasificar: entregado 8 de 12,50 -> partial con 800 centimos", (() => { const r = cls(1250, { ok: true, paid: 8 }); return r.status === "partial" && r.paidCents === 800; })());
  check("Clasificar: WR:CANCEL con 0 entregados -> nothing", cls(1250, { cancelled: true, paid: 0 }).status === "nothing");
  check("Clasificar: WR:CANCEL con dinero ya entregado -> partial", cls(1250, { cancelled: true, paid: 5 }).status === "partial");
  check("Clasificar: ER:BUSY / ER:BAD_DATA / ER:CLAIM (no llego a actuar) -> nothing aunque no traigan importe", ["ER:BUSY", "ER:BAD_DATA", "ER:CLAIM"].every((c) => cls(1250, { errorCode: c, paid: null }).status === "nothing"));
  check("Clasificar: ER:GENERIC SIN importe -> unknown (nunca se reintenta solo)", cls(1250, { errorCode: "ER:GENERIC", paid: null }).status === "unknown");
  check("Clasificar: ER:GENERIC con 0 entregados explicito -> nothing", cls(1250, { errorCode: "ER:GENERIC", paid: 0 }).status === "nothing");
  check("Clasificar: respuesta que dice 0 entregados pero «ok» -> unknown (incoherente)", cls(1250, { ok: true, paid: 0 }).status === "unknown");
  check("Clasificar: entregado MAS de lo pedido -> unknown", cls(1250, { ok: true, paid: 20 }).status === "unknown");
  check("Clasificar: importe ausente o no numerico -> unknown", cls(1250, { ok: true, paid: null }).status === "unknown" && cls(1250, { ok: true, paid: "x" }).status === "unknown");
  check("Clasificar: importe pedido 0 o negativo -> unknown", cls(0, { ok: true, paid: 0 }).status === "unknown" && cls(-5, { ok: true, paid: 1 }).status === "unknown");
  check("Clasificar: exacto pero la maquina NO lo dio por bueno (ER:GENERIC con el importe) -> unknown", cls(1250, { ok: false, errorCode: "ER:GENERIC", paid: 12.5 }).status === "unknown");
  check("Protocolo: sigue sin existir ninguna orden destructiva", !Object.keys(P).some((k) => /empty|remove|backoffice|vaciar/i.test(k)));
  check("Orden #P# (manual 6.2.14): importe en centimos, encima, ver pantalla, solo monedas -> #P#1250#1#1#0#", P.buildPayoutCommand({ amount: 12.5 }) === "#P#1250#1#1#0#" && P.buildPayoutCommand({ amount: 10 }) === "#P#1000#1#1#0#", P.buildPayoutCommand({ amount: 12.5 }));
  check("Orden #P#: el ejemplo del manual (#P#1000#1#1#1#) se reproduce con solo monedas activado", P.buildPayoutCommand({ amount: 10, coinsOnly: true }) === "#P#1000#1#1#1#");
  check("Orden #P#: NO lleva numero de operacion ni codigo de caja (4 campos, a diferencia de #C#)", P.buildPayoutCommand({ amount: 3.07 }).split("#").filter(Boolean).length === 5 && P.buildPayoutCommand({ amount: 3.07 }) === "#P#307#1#1#0#");
  check("Orden #P#: un importe 0, negativo o no numerico se rechaza antes de generar nada", [0, -1, "x", NaN, null].every((v) => { try { P.buildPayoutCommand({ amount: v }); return false; } catch (e) { return /invalid/.test(e.message); } }));
  check("Respuesta #P#: «#0#1000#0#» -> correcta, 10,00 devueltos, 0 de cambio anadido", (() => { const r = P.parsePayoutResponse("#0#1000#0#"); return r.ok && r.paid === 10 && r.addedChange === 0 && !r.errorCode && !r.cancelled; })());
  check("Respuesta #P#: cambio anadido en la pantalla del cajon (#0#1000#50#) -> devuelto 10,00, anadido 0,50", (() => { const r = P.parsePayoutResponse("#0#1000#50#"); return r.paid === 10 && r.addedChange === 0.5; })());
  check("Respuesta #P#: errores con y sin importes (#ER:GENERIC#400#0#, #ER:BUSY#, #WR:CANCEL#0#0#, #WR:LEVEL#1000#0#)", (() => {
    const a = P.parsePayoutResponse("#ER:GENERIC#400#0#"); const b = P.parsePayoutResponse("#ER:BUSY#"); const c = P.parsePayoutResponse("#WR:CANCEL#0#0#"); const d = P.parsePayoutResponse("#WR:LEVEL#1000#0#");
    return !a.ok && a.errorCode === "ER:GENERIC" && a.paid === 4 && b.errorCode === "ER:BUSY" && b.paid === null && c.cancelled && c.paid === 0 && d.ok && d.warning === "WR:LEVEL" && d.paid === 10;
  })());
  check("Respuesta #P#: una trama cortada tras un # («#0#1000#», «#ER:GENERIC#400#», «#WR:CANCEL#0#») NO se da por completa; las enteras si", !P.isPayoutFrameComplete("#0#1000#") && !P.isPayoutFrameComplete("#ER:GENERIC#400#") && !P.isPayoutFrameComplete("#WR:CANCEL#0#") && P.isPayoutFrameComplete("#0#1000#0#") && P.isPayoutFrameComplete("#ER:GENERIC#400#0#") && P.isPayoutFrameComplete("#ER:BUSY#") && P.isPayoutFrameComplete("#WR:CANCEL#0#0#"));
  check("Clasificar con respuestas reales: «#0#1250#0#» -> paid; «#0#800#0#» -> partial; «#WR:CANCEL#0#0#» -> nothing; «#ER:GENERIC#» -> unknown", cls(1250, P.parsePayoutResponse("#0#1250#0#")).status === "paid" && cls(1250, P.parsePayoutResponse("#0#800#0#")).status === "partial" && cls(1250, P.parsePayoutResponse("#WR:CANCEL#0#0#")).status === "nothing" && cls(1250, P.parsePayoutResponse("#ER:GENERIC#")).status === "unknown");
  check("El codec por defecto es el del manual (construye #P#...)", P.DEFAULT_PAYOUT_CODEC.buildFrame({ amount: 2 }) === "#P#200#1#1#0#");

  // =========================================================== gestor contra el cajon falso
  let fake = await startFake();

  let e = null;
  // apagado a proposito (por defecto esta ENCENDIDO desde el 7-dic-2026)
  let mOff = new CashlogyManager();
  await mOff.setEnabled(true, { host: "127.0.0.1", port: fake.port, payoutEnabled: false });
  fake.received.length = 0;
  e = await rejectionOf(mOff.payout(5));
  check("payoutEnabled apagado a proposito: payout() se rechaza y no llega ninguna orden", !!e && /disabled/.test(e.message) && fake.received.length === 0, { msg: e && e.message, recv: fake.received });
  await mOff.disconnect({ closeConnector: false });
  const mDef = new CashlogyManager();
  await mDef.setEnabled(true, { host: "127.0.0.1", port: fake.port });
  check("Sin tocar nada, las devoluciones por el cajon estan ENCENDIDAS (desde el 7-dic-2026)", mDef.config.payoutEnabled === true, { cfg: mDef.config && mDef.config.payoutEnabled });
  await mDef.disconnect({ closeConnector: false });

  let m = await newMgr(fake);
  fake.received.length = 0;
  fake.onFrame = (s) => s.write("#0#1250#0#");
  let r = await m.payout(12.5);
  check("Gestor: entrega correcta -> clasificada paid, 1250 centimos, con numero de operacion interno, y llega UNA sola orden", r.status === "paid" && r.paidCents === 1250 && Number.isInteger(r.operationNumber) && fake.count("P") === 1, { r, recv: fake.received });
  check("Gestor: la orden que llega a la maquina es EXACTAMENTE la del manual (12,50 -> #P#1250#1#1#0#)", fake.received.filter((x) => x.startsWith("#P#")).join() === "#P#1250#1#1#0#", fake.received);
  check("Gestor: tras la entrega queda libre (busy false, busyKind null)", m.getState().busy === false && m.getState().busyKind === null);

  fake.onFrame = (s) => s.write("#0#800#0#");
  r = await m.payout(12.5);
  check("Gestor: entrega parcial (8 de 12,50) -> partial con 800 centimos", r.status === "partial" && r.paidCents === 800, r);
  fake.onFrame = (s) => s.write("#WR:CANCEL#0#0#");
  r = await m.payout(12.5);
  check("Gestor: cancelada en la maquina sin entregar -> nothing", r.status === "nothing" && r.paidCents === 0, r);
  fake.onFrame = (s) => s.write("#ER:BUSY#");
  r = await m.payout(12.5);
  check("Gestor: ER:BUSY sin campos -> nothing (no llego a actuar)", r.status === "nothing", r);
  fake.onFrame = (s) => s.write("#ER:GENERIC#");
  r = await m.payout(12.5);
  check("Gestor: ER:GENERIC sin importes -> unknown", r.status === "unknown", r);
  fake.onFrame = (s) => { s.write("#0#12"); setTimeout(() => s.write("50#0#"), 80); };
  r = await m.payout(12.5);
  check("Gestor: respuesta partida en dos paquetes -> espera al resto (1250, no 12)", r.status === "paid" && r.paidCents === 1250, r);
  fake.onFrame = (s) => { s.write("#0#1250#"); setTimeout(() => s.write("0#"), 80); };
  r = await m.payout(12.5);
  check("Gestor: respuesta cortada JUSTO tras un # (#0#1250#) NO se da por completa: espera el segundo importe", r.status === "paid" && r.paidCents === 1250 && r.addedChange === 0, r);

  for (const bad of [0, -3, "x", NaN]) {
    fake.received.length = 0;
    e = await rejectionOf(m.payout(bad));
    check("Gestor: importe invalido (" + String(bad) + ") se rechaza sin tocar la maquina", !!e && /invalid payout amount/.test(e.message) && fake.received.length === 0, { msg: e && e.message });
  }

  // una orden a la vez: pagar durante un cobro y cobrar durante un pago
  fake.received.length = 0;
  fake.onFrame = (s) => setTimeout(() => s.write("#0#1000#0#"), 200);
  const pPay = m.payout(10);
  const e1 = await rejectionOf(m.charge(5));
  const e2 = await rejectionOf(m.payout(4));
  await pPay;
  check("Gestor: cobrar o pagar con una entrega en marcha se rechaza y SOLO llega una orden", /already in progress/.test(e1 && e1.message) && /already in progress/.test(e2 && e2.message) && fake.count("P") === 1 && fake.count("C") === 0, { e1: e1 && e1.message, e2: e2 && e2.message, recv: fake.received });
  fake.received.length = 0;
  fake.onFrame = (s, f) => setTimeout(() => s.write(f.startsWith("#C#") ? "#0#500#0#0#0#" : "#0#400#0#"), 200);
  const pCharge = m.charge(5);
  const e3 = await rejectionOf(m.payout(4));
  await pCharge;
  check("Gestor: pagar con un cobro en marcha se rechaza y SOLO llega la orden de cobro", /already in progress/.test(e3 && e3.message) && fake.count("C") === 1 && fake.count("P") === 0, { e3: e3 && e3.message, recv: fake.received });

  // plazo agotado: la maquina puede seguir entregando
  fake.received.length = 0;
  fake.onFrame = (s) => setTimeout(() => s.write("#0#1250#0#"), 1000);
  const t0 = Date.now();
  e = await rejectionOf(m.payout(12.5));
  check("Entrega lenta: pasado el plazo falla con TIMEOUT_PAYOUT (no con TIMEOUT_CHARGE) y lleva su numero de operacion", !!e && e.message === "TIMEOUT_PAYOUT" && Number.isInteger(e.operationNumber) && Date.now() - t0 < 900, { msg: e && e.message, op: e && e.operationNumber });
  check("Entrega lenta: el cajon sigue OCUPADO con busyKind 'payout'", m.getState().busy === true && m.getState().busyKind === "payout", m.getState());
  fake.received.length = 0;
  const eStatus = await rejectionOf(m.getMachineStatus());
  check("Entrega lenta: pedir el estado (#D#) mientras tanto se rechaza y NO se manda (su respuesta tardia no puede ir al sitio equivocado)", !!eStatus && /ER:BUSY/.test(eStatus.message) && fake.count("D") === 0, { msg: eStatus && eStatus.message, recv: fake.received });
  const e4 = await rejectionOf(m.payout(3));
  check("Entrega lenta: otra entrega mientras tanto se rechaza", /already in progress/.test(e4 && e4.message) && fake.count("P") === 0, e4 && e4.message);
  await sleep(900);
  const late = m.getState().lateCharge;
  check("Entrega lenta: la respuesta TARDIA se conserva con kind 'payout', su importe y ya CLASIFICADA (paid)", !!late && late.kind === "payout" && late.requested === 12.5 && late.result && late.result.status === "paid" && late.result.paidCents === 1250, late);
  check("Entrega lenta: tras la respuesta tardia el cajon vuelve a estar libre", m.getState().busy === false && m.getState().busyKind === null);

  // conexion perdida tras agotar el plazo: resultado desconocido
  fake.onFrame = () => {};
  e = await rejectionOf(m.payout(7));
  const opTimedOut = e && e.operationNumber;
  for (const s of fake.sockets) s.destroy();
  await sleep(200);
  const l2 = m.getState().lateCharge;
  check("Conexion perdida tras el plazo: queda anotada una entrega de resultado DESCONOCIDO (kind payout) y el cajon se libera", e && e.message === "TIMEOUT_PAYOUT" && l2 && l2.kind === "payout" && l2.unknown === true && l2.requested === 7 && l2.operationNumber === opTimedOut && m.getState().busy === false, { l2, opTimedOut });

  // conexion perdida EN plazo
  await m.disconnect({ closeConnector: false });
  await m.setEnabled(true, { host: "127.0.0.1", port: fake.port, payoutTimeoutMs: 5000, payoutEnabled: true });
  fake.onFrame = (s) => setTimeout(() => s.destroy(), 100);
  e = await rejectionOf(m.payout(9));
  check("Conexion perdida con la entrega en plazo: SOCKET_CLOSED con su numero de operacion y el cajon se libera", !!e && e.message === "SOCKET_CLOSED" && Number.isInteger(e.operationNumber) && m.getState().busy === false, { msg: e && e.message });

  // regresion del cobro: su respuesta tardia sigue siendo kind 'charge'
  await m.disconnect({ closeConnector: false });
  await m.setEnabled(true, { host: "127.0.0.1", port: fake.port, chargeTimeoutMs: 400, payoutEnabled: true });
  fake.onFrame = (s) => setTimeout(() => s.write("#0#1220#0#0#0#"), 800);
  e = await rejectionOf(m.charge(12.2));
  await sleep(700);
  check("Regresion del cobro: su respuesta tardia sigue marcada kind 'charge' y con su resultado", e && e.message === "TIMEOUT_CHARGE" && m.getState().lateCharge && m.getState().lateCharge.kind === "charge" && Math.abs(m.getState().lateCharge.result.netCollected - 12.2) < 1e-9, m.getState().lateCharge);
  await fake.stop();

  // =========================================================== interfaz de cobro: payoutViaCashlogy y avisos tardios
  function loadPaymentUi(slug, payoutImpl, state) {
    const toasts = [];
    const events = [];
    const stateListeners = [];
    const late = [];
    const win = {
      getCurrentSlugForReservations: () => slug,
      reportClientEvent: (...a) => events.push(a),
      TPV_CASHLOGY_REFUND: { onLatePayout: (i) => late.push(i), surfacePending: () => { win.__surfaced = (win.__surfaced || 0) + 1; } },
      TPV_CASHLOGY: {
        getState: async () => state || { ok: true, state: { enabled: true, connected: true, busy: false, config: { payoutEnabled: true } } },
        payout: async (a) => { win.__payouts = (win.__payouts || 0) + 1; return payoutImpl(a); },
        onState: (cb) => stateListeners.push(cb),
      },
    };
    const sandbox = { window: win, document: { querySelectorAll: () => [] }, console, setTimeout, toast: (m, t) => toasts.push({ m, t }), Date };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(read("js", "tpv", "cashlogy", "cashlogy-payment-ui.js"), sandbox);
    return { api: win.TPV_CASHLOGY_PAYMENT, toasts, events, win, stateListeners, late };
  }
  const okPayout = (status, paidCents, extra) => async () => ({ ok: true, result: Object.assign({ status, paidCents, errorCode: null, warning: null, operationNumber: 41 }, extra || {}) });

  let ui = loadPaymentUi("confiteriaochoa", okPayout("paid", 1250));
  let pr = await ui.api.payoutViaCashlogy(12.5);
  check("Interfaz: entrega correcta -> status paid, importe 12,50 y rastro en el servidor", pr.status === "paid" && pr.paid === 12.5 && pr.operationNumber === 41 && ui.events.some((x) => x[1] === "cashlogy-entrega" && x[5] && x[5].trail === true), { pr, events: ui.events });
  for (const other of ["demo", "los_argentinos", "", "confiteriaochoa2"]) {
    ui = loadPaymentUi(other, okPayout("paid", 1250));
    pr = await ui.api.payoutViaCashlogy(12.5);
    check("Interfaz: otra empresa (" + (other || "sin empresa") + ") -> no se entrega nada ni se llama al cajon", pr.status === "nothing" && !ui.win.__payouts, pr);
  }
  ui = loadPaymentUi("confiteriaochoa", async () => ({ ok: false, error: "cashlogy: not connected" }));
  check("Interfaz: 'not connected' (error antes de escribir) -> nothing", (await ui.api.payoutViaCashlogy(5)).status === "nothing");
  ui = loadPaymentUi("confiteriaochoa", async () => ({ ok: false, error: "ER:BUSY" }));
  check("Interfaz: ER:BUSY lanzado por el gestor antes de escribir -> nothing", (await ui.api.payoutViaCashlogy(5)).status === "nothing");
  ui = loadPaymentUi("confiteriaochoa", async () => ({ ok: false, error: "TIMEOUT_PAYOUT", operationNumber: 9 }));
  pr = await ui.api.payoutViaCashlogy(5);
  check("Interfaz: TIMEOUT_PAYOUT -> unknown (nunca nothing) y conserva el numero de operacion", pr.status === "unknown" && pr.operationNumber === 9, pr);
  ui = loadPaymentUi("confiteriaochoa", async () => ({ ok: false, error: "SOCKET_CLOSED" }));
  check("Interfaz: SOCKET_CLOSED -> unknown", (await ui.api.payoutViaCashlogy(5)).status === "unknown");
  ui = loadPaymentUi("confiteriaochoa", async () => ({ ok: false, error: "EPIPE" }));
  check("Interfaz: un error de escritura (ambiguo) -> unknown", (await ui.api.payoutViaCashlogy(5)).status === "unknown");
  ui = loadPaymentUi("confiteriaochoa", async () => { throw new Error("ipc roto"); });
  check("Interfaz: si el IPC lanza, NO se lanza hacia fuera y se trata como unknown", (await ui.api.payoutViaCashlogy(5)).status === "unknown");
  ui = loadPaymentUi("confiteriaochoa", okPayout("partial", 800));
  pr = await ui.api.payoutViaCashlogy(12.5);
  check("Interfaz: entrega parcial -> partial con lo entregado (8,00)", pr.status === "partial" && pr.paid === 8, pr);
  ui = loadPaymentUi("confiteriaochoa", async () => ({ ok: true, result: { ok: true } }));
  check("Interfaz: una respuesta SIN clasificar (status ausente) -> unknown, nunca paid", (await ui.api.payoutViaCashlogy(5)).status === "unknown");
  ui = loadPaymentUi("confiteriaochoa", okPayout("paid", 1250));
  check("Interfaz: importe 0 o negativo -> nothing sin llamar al cajon", (await ui.api.payoutViaCashlogy(0)).status === "nothing" && (await ui.api.payoutViaCashlogy(-4)).status === "nothing" && !ui.win.__payouts);

  const stateOf = (cfg, extra) => ({ ok: true, state: Object.assign({ enabled: true, connected: true, busy: false, config: cfg }, extra || {}) });
  ui = loadPaymentUi("confiteriaochoa", okPayout("paid", 1));
  check("Estado de entregas: listo solo con cajon encendido, conectado, libre y la clave de devoluciones activa", (await ui.api.getPayoutStatus()).ready === true);
  ui = loadPaymentUi("confiteriaochoa", okPayout("paid", 1), stateOf({ payoutEnabled: false }));
  pr = await ui.api.getPayoutStatus();
  check("Estado de entregas: con la clave de devoluciones APAGADA -> disponible pero no activado ni listo", pr.available && !pr.enabled && !pr.ready, pr);
  ui = loadPaymentUi("confiteriaochoa", okPayout("paid", 1), stateOf({ payoutEnabled: true }, { busy: true }));
  pr = await ui.api.getPayoutStatus();
  check("Estado de entregas: con el cajon ocupado -> activado pero NO listo", pr.enabled && !pr.ready, pr);
  ui = loadPaymentUi("demo", okPayout("paid", 1));
  pr = await ui.api.getPayoutStatus();
  check("Estado de entregas: otra empresa -> no disponible", !pr.available && !pr.enabled && !pr.ready, pr);

  // el aviso «entrega a mano» del jefe (noteCashRefund) cede el sitio al nuevo flujo cuando las devoluciones por el cajon estan activadas
  ui = loadPaymentUi("confiteriaochoa", okPayout("paid", 1), stateOf({ payoutEnabled: false }));
  await ui.api.noteCashRefund(10);
  check("Devoluciones por el cajon APAGADAS: sigue el aviso de siempre «entrega 10,00 € a mano»", ui.toasts.some((t) => /entrega 10,00 €/.test(t.m) && /a mano/.test(t.m)), ui.toasts);
  ui = loadPaymentUi("confiteriaochoa", okPayout("paid", 1), stateOf({ payoutEnabled: true }));
  await ui.api.noteCashRefund(10);
  check("Devoluciones por el cajon ACTIVADAS: el aviso «entrega a mano» NO sale (lo gestiona el controlador de entregas)", ui.toasts.length === 0 && !ui.events.some((e) => e[1] === "cashlogy-devolucion-manual"), { toasts: ui.toasts, events: ui.events });

  // aviso tardio de una ENTREGA: nunca dice «cobro» y se reenvia al controlador de devoluciones
  ui = loadPaymentUi("confiteriaochoa", okPayout("paid", 1250));
  const lateAt = Date.now() + 1000;
  const lateSt = { enabled: true, connected: true, lateCharge: { at: lateAt, kind: "payout", requested: 12.5, operationNumber: 41, result: { status: "paid", paidCents: 1250 } } };
  ui.stateListeners.forEach((cb) => cb(lateSt));
  ui.stateListeners.forEach((cb) => cb(lateSt));
  const lt = ui.toasts.filter((t) => /entrega/.test(t.m));
  check("Entrega tardia: se avisa UNA vez, con 12,50 €, hablando de ENTREGA (nunca «se cobraron») y se pasa al controlador", lt.length === 1 && /12,50 €/.test(lt[0].m) && !ui.toasts.some((t) => /cobraron|cobro tard/i.test(t.m)) && ui.late.length === 1 && ui.late[0].status === "paid" && ui.late[0].operationNumber === 41, { toasts: ui.toasts, late: ui.late });
  ui = loadPaymentUi("confiteriaochoa", okPayout("paid", 1250));
  ui.stateListeners.forEach((cb) => cb({ enabled: true, connected: true, lateCharge: { at: Date.now() + 1000, kind: "payout", unknown: true, requested: 7, operationNumber: 3 } }));
  check("Entrega con conexion perdida: aviso de ERROR con el importe (7,00 €) que dice que NO se repita, y se pasa como unknown", ui.toasts.some((t) => t.t === "err" && /7,00 €/.test(t.m) && /No repitas/.test(t.m)) && ui.late.length === 1 && ui.late[0].status === "unknown", { toasts: ui.toasts, late: ui.late });
  ui = loadPaymentUi("confiteriaochoa", okPayout("paid", 1250));
  ui.stateListeners.forEach((cb) => cb({ enabled: true, connected: true, lateCharge: { at: Date.now() + 1000, kind: "charge", requested: 12.2, result: { ok: true, netCollected: 12.2 } } }));
  check("Un aviso tardio de COBRO sigue diciendo «cobraron» y no toca el controlador de devoluciones", ui.toasts.some((t) => /se cobraron/.test(t.m)) && ui.late.length === 0, { toasts: ui.toasts, late: ui.late });
  ui = loadPaymentUi("confiteriaochoa", okPayout("paid", 1250));
  ui.stateListeners.forEach((cb) => cb({ enabled: true, connected: true }));
  ui.stateListeners.forEach((cb) => cb({ enabled: true, connected: true }));
  await sleep(3300);
  check("Al conectar el cajon por primera vez se ofrece resolver las entregas pendientes (UNA vez por sesion)", ui.win.__surfaced === 1, ui.win.__surfaced);

  // =========================================================== controlador de devoluciones (diario + decisiones)
  function loadRefundFactory() {
    const win = {};
    const sandbox = { window: win, document: { getElementById: () => null }, console, setTimeout, Date };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(read("js", "tpv", "cashlogy", "cashlogy-refund-ui.js"), sandbox);
    return win.TPV_CASHLOGY_REFUND_FACTORY;
  }
  const factory = loadRefundFactory();
  check("Controlador: el modulo exporta su fabrica y el controlador real", typeof factory === "function");

  function memStorage(opts) {
    const o = opts || {};
    const m = new Map(o.initial ? Object.entries(o.initial) : []);
    return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { if (o.failWrites && o.failWrites()) throw new Error("quota"); if (o.silentFail && o.silentFail()) return; m.set(k, String(v)); } };
  }
  const KEY = "tpv_cashlogy_payouts_v1";
  function setup(over) {
    const o = over || {};
    const storage = o.storage || memStorage();
    const log = { toasts: [], events: [], caja: [], dialogs: [], calls: [] };
    const answers = (o.answers || []).slice();
    let ctl;
    const payment = {
      getPayoutStatus: async () => ({ available: true, enabled: true, ready: o.ready !== false }),
      isPayoutReady: async () => o.ready !== false,
      isMachineBusy: async () => !!o.machineBusy,
      isCashlogyAvailableForCompany: () => true,
      payoutViaCashlogy: async (amount) => {
        log.calls.push(amount);
        if (o.onCall) o.onCall(ctl, amount, log.calls.length);
        const script = (o.results || []).shift();
        if (typeof script === "function") return script(amount);
        if (script instanceof Error) throw script;
        return Object.assign({ status: "paid", paid: amount, requested: amount, code: "", warning: null, operationNumber: 100 + log.calls.length, error: "" }, script || {});
      },
    };
    const deps = {
      storage, now: (() => { let t = 1000; return () => (t += 1); })(), payment,
      askChoice: async (spec) => { log.dialogs.push(spec); const a = answers.shift(); return a === undefined ? null : typeof a === "function" ? a(spec) : a; },
      toast: (m, t) => log.toasts.push({ m, t }),
      trace: (c, m, d, s) => log.events.push({ c, m, d, s }),
      cajaLog: async (n, x) => log.caja.push({ n, x }),
      isOfflineOrTraining: () => !!o.offline,
    };
    ctl = factory(deps);
    return { ctl, storage, log, deps };
  }
  const base = (over) => Object.assign({ rectId: 501, rectCode: "R-501", origId: 77, origCode: "T-77", cashCents: 1250, wantMachine: true, splitFromReceipts: true, dedup: false }, over || {});
  const entryOf = (c, id = 501) => c.ctl.journal.get(id);

  // -- caminos sin maquina
  let c = setup();
  let res = await c.ctl.settle(base({ wantMachine: false }));
  check("Entrega: si el cajero desmarca «Entregar con Cashlogy» -> se anota como a mano, NO se llama al cajon", res.status === "manual" && c.log.calls.length === 0 && entryOf(c).status === "manual" && c.log.caja.some((x) => /A MANO/.test(x.x)), { res, calls: c.log.calls });
  c = setup({ offline: true });
  res = await c.ctl.settle(base());
  check("Entrega: sin conexion o en modo formacion -> a mano en silencio, NO se llama al cajon", res.status === "manual" && c.log.calls.length === 0 && c.log.toasts.length === 0, { res, toasts: c.log.toasts });
  c = setup();
  res = await c.ctl.settle(base({ dedup: true }));
  check("Entrega: documento ya existente (numero2 repetido) -> NO se entrega nada, estado 'dedup', aviso de error con el importe", res.status === "dedup" && c.log.calls.length === 0 && c.ctl.journal.list().length === 0 && c.log.toasts.some((t) => t.t === "err" && /12,50 €/.test(t.m) && /ya existía/.test(t.m)), { res, toasts: c.log.toasts });
  c = setup();
  res = await c.ctl.settle(base({ splitFromReceipts: false }));
  check("Entrega: el reparto NO salio de recibos reales (podria ser un ticket de tarjeta) -> NO se entrega nada", res.status === "manual" && c.log.calls.length === 0 && c.log.toasts.some((t) => t.t === "err" && /no se ha podido comprobar/i.test(t.m)), { res, toasts: c.log.toasts });
  c = setup();
  res = await c.ctl.settle(base({ cashCents: 0 }));
  check("Entrega: sin efectivo que devolver no hay nada que hacer ni se anota nada", res.status === "none" && c.log.calls.length === 0 && c.ctl.journal.list().length === 0);

  // -- camino feliz
  let statusAtCall = null;
  c = setup({ onCall: (ctl) => { statusAtCall = ctl.journal.get(501) && ctl.journal.get(501).status; } });
  res = await c.ctl.settle(base());
  check("Entrega correcta: se paga UNA vez el importe EXACTO del documento (12,50) y queda 'paid'", res.status === "paid" && res.paidCents === 1250 && c.log.calls.length === 1 && c.log.calls[0] === 12.5 && entryOf(c).status === "paid", { res, calls: c.log.calls });
  check("Seguridad: el diario ya decia 'sending' en el INSTANTE en que se llamo al cajon", statusAtCall === "sending", statusAtCall);
  check("Rastro: linea de caja «ENTREGA EFECTIVO DEVOLUCIÓN» con el importe y el ticket original, y eventos al servidor", c.log.caja.some((x) => /ENTREGA EFECTIVO DEVOLUCIÓN : R-501/.test(x.n) && /T-77/.test(x.x) && /12,50 €/.test(x.x)) && c.log.events.some((x) => x.c === "cashlogy-entrega-estado"), { caja: c.log.caja });
  res = await c.ctl.settle(base());
  check("Doble pago: repetir la entrega del MISMO documento (paid) NO vuelve a llamar al cajon", res.status === "paid" && c.log.calls.length === 1, { res, calls: c.log.calls });

  // -- diario que no se puede escribir: falla cerrado
  c = setup({ storage: memStorage({ failWrites: () => true }), answers: [{ id: "manual" }] });
  res = await c.ctl.settle(base());
  check("Diario ilegible/lleno: NO se llama al cajon (falla cerrado), se avisa y se ofrece pagar a mano", c.log.calls.length === 0 && res.status === "pending" && c.log.dialogs.some((d) => /NO entrega dinero/.test(d.text) && /12,50 €/.test(d.text)), { calls: c.log.calls, res });
  c = setup({ storage: memStorage({ silentFail: () => true }), answers: [{ id: "manual" }] });
  res = await c.ctl.settle(base());
  check("Diario que falla EN SILENCIO (no guarda y no avisa): se detecta al leerlo de vuelta y tampoco se paga", c.log.calls.length === 0 && res.status === "pending", { calls: c.log.calls, res });

  // -- dos a la vez
  let release;
  c = setup({ results: [() => new Promise((rs) => { release = () => rs({ status: "paid", paid: 12.5, requested: 12.5, operationNumber: 5 }); })] });
  const first = c.ctl.settle(base());
  await sleep(20);
  const second = await c.ctl.settle(base());
  const otherRect = await c.ctl.settle(base({ rectId: 502, rectCode: "R-502", cashCents: 700 }));
  release();
  const firstRes = await first;
  check("Doble clic: la MISMA entrega otra vez mientras corre -> no hace nada nuevo y el cajon recibe UNA sola orden", second.status === "pending" && second.busy === true && firstRes.status === "paid" && c.log.calls.length === 1 && entryOf(c).status === "paid", { second, calls: c.log.calls });
  check("Otra devolucion mientras hay una entrega en curso: NO se pierde, queda anotada como pendiente (se recordara al cerrar caja) sin llamar al cajon", otherRect.status === "pending" && otherRect.pendingCents === 700 && entryOf(c, 502).status === "pending" && c.log.calls.length === 1 && c.log.toasts.some((t) => /otra entrega del cajón en curso/.test(t.m)), { otherRect, entry: entryOf(c, 502) });

  // -- parcial: reintento solo del resto
  c = setup({ results: [{ status: "partial", paid: 8, requested: 12.5 }, { status: "paid" }], answers: [{ id: "retry" }] });
  res = await c.ctl.settle(base());
  check("Parcial (8 de 12,50): se ofrece reintentar y el reintento pide SOLO el resto (4,50), no el total", res.status === "paid" && c.log.calls.length === 2 && c.log.calls[0] === 12.5 && c.log.calls[1] === 4.5 && entryOf(c).paidCents === 1250, { calls: c.log.calls, res });
  check("Parcial: el cuadro dice cuanto se entrego y cuanto falta, con los importes exactos", c.log.dialogs[0] && /8,00 €/.test(c.log.dialogs[0].text) && /12,50 €/.test(c.log.dialogs[0].text) && /4,50 €/.test(c.log.dialogs[0].text), c.log.dialogs[0] && c.log.dialogs[0].text);
  c = setup({ results: [{ status: "partial", paid: 8 }], answers: [{ id: "manual" }] });
  res = await c.ctl.settle(base());
  check("Parcial -> «lo entrego a mano»: queda como manual, con 8,00 € ya entregados por la maquina, sin mas llamadas", res.status === "manual" && c.log.calls.length === 1 && entryOf(c).status === "manual" && entryOf(c).paidCents === 800, { res, entry: entryOf(c) });
  c = setup({ results: [{ status: "partial", paid: 8 }], answers: [{ id: "later" }] });
  res = await c.ctl.settle(base());
  check("Parcial -> «dejar pendiente»: sigue abierta (partial) con 4,50 € pendientes", res.status === "pending" && res.pendingCents === 450 && entryOf(c).status === "partial", { res, entry: entryOf(c) });

  // -- nada entregado
  c = setup({ results: [{ status: "nothing", paid: 0, error: "WR:CANCEL" }, { status: "paid" }], answers: [{ id: "retry" }] });
  res = await c.ctl.settle(base());
  check("Nada entregado (cancelado en la maquina): se ofrece reintentar y el reintento pide el importe completo", res.status === "paid" && c.log.calls.length === 2 && c.log.calls[1] === 12.5, { calls: c.log.calls, res });

  // -- unknown: NUNCA se reintenta solo
  c = setup({ results: [{ status: "unknown", error: "SOCKET_CLOSED", operationNumber: 9 }], answers: [{ id: "manual" }] });
  res = await c.ctl.settle(base());
  check("Resultado desconocido (conexion cortada): el cuadro NO ofrece reintentar, solo comprobar la maquina", c.log.calls.length === 1 && c.log.dialogs.length === 1 && !c.log.dialogs[0].choices.some((x) => x.id === "retry") && c.log.dialogs[0].choices.map((x) => x.id).join() === "all,none,some,manual,later" && /No se repetirá la entrega/.test(c.log.dialogs[0].text), { dialogs: c.log.dialogs.map((d) => d.choices.map((x) => x.id)) });
  c = setup({ results: [{ status: "unknown", error: "SOCKET_CLOSED" }], answers: [{ id: "all" }] });
  res = await c.ctl.settle(base());
  check("Desconocido -> «se entrego todo»: queda paid (declarado por el cajero) sin repetir el pago", res.status === "paid" && c.log.calls.length === 1 && entryOf(c).paidCents === 1250 && /declarado por el cajero/.test(c.log.caja.map((x) => x.x).join("|")), { res, caja: c.log.caja });
  c = setup({ results: [{ status: "unknown", error: "SOCKET_CLOSED" }, { status: "paid" }], answers: [{ id: "none" }, { id: "retry" }] });
  res = await c.ctl.settle(base());
  check("Desconocido -> «no se entrego nada»: solo ENTONCES se ofrece reintentar (y el reintento paga el total)", res.status === "paid" && c.log.calls.length === 2 && c.log.calls[1] === 12.5 && c.log.dialogs[1].choices.some((x) => x.id === "retry"), { calls: c.log.calls, dialogs: c.log.dialogs.map((d) => d.choices.map((x) => x.id)) });
  c = setup({ results: [{ status: "unknown", error: "SOCKET_CLOSED" }, { status: "paid" }], answers: [{ id: "some", amountCents: 700 }, { id: "retry" }] });
  res = await c.ctl.settle(base());
  check("Desconocido -> «se entrego una parte (7,00)»: queda parcial y el reintento pide SOLO el resto (5,50)", res.status === "paid" && c.log.calls.length === 2 && c.log.calls[1] === 5.5, { calls: c.log.calls, res });
  c = setup({ results: [{ status: "unknown", error: "SOCKET_CLOSED" }], answers: [{ id: "some", amountCents: 9999 }] });
  res = await c.ctl.settle(base());
  check("Desconocido -> un importe declarado MAYOR que lo pedido se rechaza (queda sin resolver) y no se paga nada mas", res.status === "pending" && c.log.calls.length === 1 && entryOf(c).status === "unknown" && c.log.toasts.some((t) => /máximo 12,50 €/.test(t.m)), { res, toasts: c.log.toasts });
  c = setup({ results: [{ status: "unknown", error: "SOCKET_CLOSED" }], answers: [{ id: "later" }] });
  res = await c.ctl.settle(base());
  check("Desconocido -> «decidir mas tarde»: queda 'unknown' abierta", res.status === "pending" && entryOf(c).status === "unknown");
  res = await c.ctl.settle(base());
  check("Reintentar la entrega de un documento 'unknown' NO llama al cajon: vuelve a pedir que se compruebe la maquina", c.log.calls.length === 1 && c.log.dialogs.length === 2 && /comprueba la máquina/.test(c.log.dialogs[1].title), { calls: c.log.calls, titles: c.log.dialogs.map((d) => d.title) });

  // plazo agotado: la maquina puede seguir entregando
  c = setup({ results: [{ status: "unknown", error: "TIMEOUT_PAYOUT", operationNumber: 12 }], answers: [{ id: "wait" }] });
  res = await c.ctl.settle(base());
  check("Plazo agotado: solo se informa («no pagues a mano ni repitas»), NO se pide resolver y queda 'unknown' con su operacion", res.status === "pending" && c.log.dialogs.length === 1 && /No pagues a mano ni repitas/.test(c.log.dialogs[0].text) && entryOf(c).status === "unknown" && entryOf(c).operationNumber === 12, { dialogs: c.log.dialogs, entry: entryOf(c) });
  await c.ctl.onLatePayout({ at: 1, requested: 12.5, operationNumber: 12, status: "paid", paid: 12.5, unknown: false });
  check("Respuesta tardia de esa operacion: la entrada pasa SOLA a 'paid' (casada por numero de operacion) y deja linea de caja", entryOf(c).status === "paid" && entryOf(c).paidCents === 1250 && c.log.caja.some((x) => /respuesta tardía/.test(x.x)), { entry: entryOf(c), caja: c.log.caja });
  c = setup({ results: [{ status: "unknown", error: "TIMEOUT_PAYOUT", operationNumber: 13 }], answers: [{ id: "wait" }, { id: "later" }] });
  await c.ctl.settle(base());
  await c.ctl.onLatePayout({ at: 1, requested: 12.5, operationNumber: 13, status: "partial", paid: 8, unknown: false });
  check("Respuesta tardia parcial: queda 'partial' con 8,00 € y se ofrece resolver el resto", entryOf(c).status === "partial" && entryOf(c).paidCents === 800 && c.log.dialogs.length === 2 && /Devolución con efectivo pendiente/.test(c.log.dialogs[1].title), { entry: entryOf(c), dialogs: c.log.dialogs.map((d) => d.title) });
  c = setup({ results: [{ status: "unknown", error: "TIMEOUT_PAYOUT", operationNumber: 14 }], answers: [{ id: "wait" }] });
  await c.ctl.settle(base());
  await c.ctl.onLatePayout({ at: 2, requested: 12.5, operationNumber: 999, status: "paid", paid: 12.5 });
  check("Respuesta tardia con OTRO numero de operacion: NO se adivina ni con una sola abierta (sigue 'unknown' y queda rastro de error)", entryOf(c).status === "unknown" && c.log.events.some((x) => x.c === "cashlogy-entrega-tardia-sin-entrada"), entryOf(c));
  await c.ctl.onLatePayout({ at: 3, requested: 12.5, operationNumber: null, status: "paid", paid: 12.5 });
  check("Respuesta tardia SIN numero de operacion con una sola abierta en esta sesion: se asocia a ella", entryOf(c).status === "paid");
  {
    // los numeros de operacion se repiten en cada arranque: una abierta de un arranque anterior con el mismo numero NO se toca
    const old = { rectId: 801, rectCode: "R-OLD", origId: 1, requestedCents: 500, paidCents: 0, status: "unknown", operationNumber: 1, sessionId: 1, createdAt: 1 };
    const cc = setup({ storage: memStorage({ initial: { [KEY]: JSON.stringify([old]) } }), results: [{ status: "unknown", error: "TIMEOUT_PAYOUT", operationNumber: 1 }], answers: [{ id: "wait" }] });
    await cc.ctl.settle(base({ rectId: 802, rectCode: "R-NEW" }));
    await cc.ctl.onLatePayout({ at: 4, requested: 12.5, operationNumber: 1, status: "paid", paid: 12.5 });
    check("Operaciones repetidas entre arranques: la respuesta tardia de ESTE arranque (op 1) cierra la entrada de este arranque y NO la antigua con el mismo numero", entryOf(cc, 802).status === "paid" && entryOf(cc, 801).status === "unknown" && entryOf(cc, 801).paidCents === 0, { n: entryOf(cc, 802), o: entryOf(cc, 801) });
  }
  c = setup({ results: [{ status: "unknown", error: "TIMEOUT_PAYOUT", operationNumber: 20 }, { status: "unknown", error: "TIMEOUT_PAYOUT", operationNumber: 21 }], answers: [{ id: "wait" }, { id: "wait" }] });
  await c.ctl.settle(base({ rectId: 601, rectCode: "R-601" }));
  await c.ctl.settle(base({ rectId: 602, rectCode: "R-602" }));
  await c.ctl.onLatePayout({ at: 3, requested: 12.5, operationNumber: 555, status: "paid", paid: 12.5 });
  check("Respuesta tardia ambigua (2 abiertas, numero que no coincide): NO se adivina; las dos siguen 'unknown' y queda rastro de error", entryOf(c, 601).status === "unknown" && entryOf(c, 602).status === "unknown" && c.log.events.some((x) => x.c === "cashlogy-entrega-tardia-sin-entrada" && x.s === "error"), { e601: entryOf(c, 601), e602: entryOf(c, 602) });

  // respuesta incoherente
  c = setup({ results: [{ status: "paid", paid: 12 }], answers: [{ id: "later" }] });
  res = await c.ctl.settle(base());
  check("Respuesta incoherente (dice 'paid' pero entrega 12,00 de 12,50): se trata como DESCONOCIDA, no se da por hecha", res.status === "pending" && entryOf(c).status === "unknown" && c.log.dialogs[0].choices.every((x) => x.id !== "retry"), { res, entry: entryOf(c) });

  // WR:LEVEL
  c = setup({ results: [{ status: "paid", warning: "WR:LEVEL" }] });
  res = await c.ctl.settle(base());
  check("WR:LEVEL con el importe exacto: entregado, con aviso de nivel", res.status === "paid" && c.log.toasts.some((t) => /nivel/.test(t.m)), c.log.toasts);

  // la maquina ya no esta lista
  c = setup({ ready: false, answers: [{ id: "manual" }] });
  res = await c.ctl.settle(base());
  check("Cajon no disponible AL CONFIRMAR: no se llama, se ofrece a mano / pendiente y queda anotado", res.status === "manual" && c.log.calls.length === 0 && /no está disponible/.test(c.log.dialogs[0].text) && entryOf(c).status === "manual", { res, dialogs: c.log.dialogs });
  c = setup({ ready: false, answers: [{ id: "later" }] });
  res = await c.ctl.settle(base());
  check("Cajon no disponible -> «dejar pendiente»: queda 'pending' con los 12,50 €", res.status === "pending" && res.pendingCents === 1250 && entryOf(c).status === "pending");

  // fallo inesperado
  c = setup({ results: [new Error("boom")] });
  res = await c.ctl.settle(base());
  check("Fallo inesperado dentro de la entrega: NO se lanza hacia fuera (la devolucion ya existe) y se avisa con el importe", res.status === "pending" && c.log.toasts.some((t) => t.t === "err" && /12,50 €/.test(t.m) && /a mano/.test(t.m)), { res, toasts: c.log.toasts });
  check("Fallo inesperado: la entrega queda como 'unknown' (no 'sending'): nadie la reenviara sola", entryOf(c).status === "unknown", entryOf(c));
  {
    // La orden SALIO (la maquina entrego 12,50) y despues fallo guardar el resultado: al cerrar caja NO se ofrece «entregar ahora»
    let failFrom = Infinity; let writes = 0;
    const st = memStorage({ failWrites: () => ++writes > failFrom });
    const cc = setup({ storage: st, onCall: () => { failFrom = writes; }, answers: [{ id: "later" }, { id: "later" }] });
    await cc.ctl.settle(base());
    const afterFail = entryOf(cc);
    check("Orden enviada y luego fallo el diario: la entrada se queda 'sending' en disco (no se pudo escribir mas)", afterFail && afterFail.status === "sending", afterFail);
    const cc2 = setup({ storage: st, answers: [{ id: "later" }] });
    failFrom = Infinity;
    await cc2.ctl.surfacePending({ reason: "close" });
    check("Al cerrar caja una entrega 'sending' huerfana se trata como DESCONOCIDA: se pide comprobar la maquina y NO se ofrece «entregar ahora con el Cashlogy»", cc2.log.dialogs.length === 1 && cc2.log.dialogs[0].choices.map((x) => x.id).join() === "all,none,some,manual,later" && cc2.log.calls.length === 0, cc2.log.dialogs.map((d) => d.choices.map((x) => x.id)));
  }

  // reinicio con 'sending'
  const persisted = memStorage();
  c = setup({ storage: persisted, results: [() => new Promise(() => {})] }); // la orden queda en vuelo: el programa "muere" aqui
  void c.ctl.settle(base());
  await sleep(20);
  check("Antes del reinicio la entrega consta como 'sending' en el diario", entryOf(c).status === "sending", entryOf(c));
  const c2 = setup({ storage: persisted });
  check("Reinicio del programa con una entrega 'sending': pasa a 'unknown' (nunca se reenvia sola)", entryOf(c2).status === "unknown" && /se cerró/.test(entryOf(c2).note || ""), entryOf(c2));

  // dedup / manual no pisan entregas ya anotadas
  c = setup({ results: [{ status: "paid" }] });
  await c.ctl.settle(base());
  res = await c.ctl.settle(base({ dedup: true, cashCents: 400 }));
  check("Documento ya existente con una entrega ya PAGADA: NO dice «entregado» (estado 'dedup'), no llama al cajon y no toca la entrada", res.status === "dedup" && c.log.calls.length === 1 && entryOf(c).status === "paid" && entryOf(c).paidCents === 1250 && c.log.toasts.some((t) => /NO ha entregado dinero/.test(t.m)), { res, toasts: c.log.toasts });
  c = setup({ results: [{ status: "partial", paid: 8 }], answers: [{ id: "later" }] });
  await c.ctl.settle(base());
  res = await c.ctl.settle(base({ dedup: true }));
  check("Documento ya existente con una entrega PARCIAL abierta: sigue abierta (partial, 4,50 € por entregar) y el aviso lo dice", res.status === "dedup" && res.pendingCents === 450 && entryOf(c).status === "partial" && c.log.toasts.some((t) => /4,50 € sin entregar/.test(t.m)), { res, entry: entryOf(c) });
  c = setup({ offline: true, results: [{ status: "partial", paid: 8 }], answers: [{ id: "later" }] });
  c.deps.isOfflineOrTraining = () => false;
  await c.ctl.settle(base());
  const off = setup({ storage: c.storage, offline: true });
  res = await off.ctl.settle(base({ wantMachine: false }));
  check("Una entrega abierta NO se cierra sola como «a mano» (sin Cashlogy / sin conexion): sigue partial y se avisa", res.status === "pending" && res.pendingCents === 450 && entryOf(off).status === "partial" && off.log.toasts.some((t) => /sigue pendiente/.test(t.m)), { res, entry: entryOf(off) });
  c = setup({ results: [{ status: "unknown", error: "TIMEOUT_PAYOUT", operationNumber: 31 }], answers: [(spec) => { void spec; return c.ctl.onLatePayout({ at: 9, requested: 12.5, operationNumber: 31, status: "paid", paid: 12.5 }).then(() => ({ id: "wait" })); }] });
  res = await c.ctl.settle(base());
  check("Plazo agotado y la respuesta tardia llega MIENTRAS el cuadro esta abierto: settle devuelve 'paid' (no un «pendiente» obsoleto que invite a pagar dos veces)", res.status === "paid" && res.pendingCents === 0 && entryOf(c).status === "paid", { res, entry: entryOf(c) });
  c = setup({ storage: memStorage({ initial: { [KEY]: JSON.stringify([{ rectId: 901, rectCode: "R-901", origId: 1, requestedCents: 1000, paidCents: 0, status: "unknown", createdAt: 1, sessionId: 1 }]) } }), answers: [{ id: "none" }, { id: "manual" }] });
  await c.ctl.surfacePending({ reason: "start" });
  check("Pendientes: un «unknown» resuelto como «no se entrego nada» ofrece AHORA entregar con el Cashlogy / a mano (antes quedaba mudo)", c.log.dialogs.length === 2 && c.log.dialogs[1].choices.map((x) => x.id).join() === "machine,manual,later" && entryOf(c, 901).status === "manual", { dialogs: c.log.dialogs.map((d) => d.choices.map((x) => x.id)), entry: entryOf(c, 901) });
  c = setup({ results: [{ status: "unknown", error: "SOCKET_CLOSED" }, { status: "partial", paid: 5 }, { status: "nothing" }], answers: [{ id: "later" }] });
  await c.ctl.settle(base());
  check("Todos los avisos de error de la entrega usan el tipo «err» (el unico que la aplicacion protege)", c.log.toasts.every((t) => t.t !== "error"), c.log.toasts);

  // pendientes
  c = setup({ storage: memStorage({ initial: { [KEY]: JSON.stringify([{ rectId: 701, rectCode: "R-701", origId: 1, requestedCents: 1000, paidCents: 0, status: "pending", createdAt: 1 }]) } }), answers: [{ id: "manual" }] });
  let sp = await c.ctl.surfacePending({ reason: "close" });
  check("Pendientes: al cerrar caja se ofrece entregar con el Cashlogy / a mano / mas tarde, y «a mano» la cierra", sp.shown === 1 && c.log.dialogs[0].choices.map((x) => x.id).join() === "machine,manual,later" && entryOf(c, 701).status === "manual", { sp, dialogs: c.log.dialogs.map((d) => d.choices.map((x) => x.id)) });
  c = setup({ ready: false, storage: memStorage({ initial: { [KEY]: JSON.stringify([{ rectId: 702, rectCode: "R-702", origId: 1, requestedCents: 1000, paidCents: 0, status: "pending", createdAt: 1 }]) } }), answers: [{ id: "later" }] });
  await c.ctl.surfacePending({});
  check("Pendientes con el cajon NO listo: no se ofrece «entregar ahora con el Cashlogy»", !c.log.dialogs[0].choices.some((x) => x.id === "machine"), c.log.dialogs[0].choices.map((x) => x.id));
  c = setup({ storage: memStorage({ initial: { [KEY]: JSON.stringify([{ rectId: 703, rectCode: "R-703", origId: 1, requestedCents: 1000, paidCents: 0, status: "pending", createdAt: 1 }]) } }), answers: [{ id: "machine" }] });
  await c.ctl.surfacePending({});
  check("Pendientes -> «entregar ahora»: se llama al cajon por el importe pendiente y queda 'paid'", c.log.calls.length === 1 && c.log.calls[0] === 10 && entryOf(c, 703).status === "paid", { calls: c.log.calls, entry: entryOf(c, 703) });
  c = setup({ machineBusy: true, storage: memStorage({ initial: { [KEY]: JSON.stringify([{ rectId: 704, rectCode: "R-704", origId: 1, requestedCents: 1000, paidCents: 0, status: "unknown", createdAt: 1 }]) } }) });
  sp = await c.ctl.surfacePending({});
  check("Un 'unknown' mientras la maquina sigue ocupada NO se pregunta (su respuesta tardia lo resolvera sola)", sp.shown === 0 && c.log.dialogs.length === 0, { sp });
  c = setup({ storage: memStorage({ initial: { [KEY]: JSON.stringify([{ rectId: 705, rectCode: "R-705", origId: 1, requestedCents: 1000, paidCents: 0, status: "paid", createdAt: 1 }, { rectId: 706, rectCode: "R-706", origId: 1, requestedCents: 500, paidCents: 500, status: "manual", createdAt: 1 }]) } }) });
  sp = await c.ctl.surfacePending({});
  check("Las entregas terminadas (paid / manual) no se vuelven a ofrecer nunca", sp.shown === 0 && c.log.dialogs.length === 0);
  c = setup({ results: [() => new Promise((rs) => { release = () => rs({ status: "paid", paid: 12.5, operationNumber: 1 }); })] });
  const inflight = c.ctl.settle(base());
  await sleep(20);
  sp = await c.ctl.surfacePending({});
  release();
  await inflight;
  check("Con una entrega en marcha no se abren cuadros de pendientes encima", sp.shown === 0 && c.log.dialogs.length === 0);

  // preflight
  c = setup({ offline: true });
  let pf = await c.ctl.preflight();
  check("Preflight sin conexion o en formacion: cajon no disponible (la ventana de devolucion queda como siempre)", pf.available === false && pf.ready === false);
  c = setup();
  pf = await c.ctl.preflight();
  check("Preflight normal: devuelve el estado del cajon sin mandarle ninguna orden", pf.available && pf.enabled && pf.ready && c.log.calls.length === 0, pf);

  // diario: tamano acotado
  const bigStore = memStorage();
  c = setup({ storage: bigStore });
  for (let i = 0; i < 130; i++) await c.ctl.settle(base({ rectId: 1000 + i, wantMachine: false }));
  check("Diario: las entregas terminadas se recortan a las ultimas 100 (no crece sin limite)", c.ctl.journal.list().length === 100, c.ctl.journal.list().length);

  // =========================================================== reparto de la devolucion (renderer.js) y guardas
  const rend = read("renderer.js");
  function extractFunction(src, name) {
    const i = src.indexOf("function " + name + "(");
    if (i < 0) throw new Error("no se encuentra " + name);
    let depth = 0; let started = false;
    for (let k = src.indexOf("{", i); k < src.length; k++) {
      const ch = src[k];
      if (ch === "{") { depth++; started = true; }
      else if (ch === "}") { depth--; if (started && depth === 0) return src.slice(i, k + 1); }
    }
    throw new Error("sin cierre " + name);
  }
  const split = vm.runInNewContext(extractFunction(rend, "computeRefundSplitFromRecibos") + "; computeRefundSplitFromRecibos", {});
  let sr = split([{ codpago: "CONT", importe: 12 }, { codpago: "TARJ", importe: 8 }], 10, "CONT");
  check("Reparto: ticket mixto 12 € efectivo + 8 € tarjeta, devolver 10 -> 6,00 efectivo y 4,00 tarjeta, desde recibos reales", sr.fromReceipts === true && sr.breakdown.length === 2 && Math.abs(sr.breakdown[0].importe + 6) < 1e-9 && Math.abs(sr.breakdown[1].importe + 4) < 1e-9, sr);
  sr = split([{ codpago: "TARJ", importe: 20 }], 5, "CONT");
  check("Reparto: ticket solo de tarjeta -> todo a TARJ y nada a efectivo", sr.fromReceipts && sr.breakdown.length === 1 && sr.breakdown[0].codpago === "TARJ", sr);
  sr = split([], 5, "CONT");
  check("Reparto: sin recibos -> usa el metodo de respaldo y lo marca como NO fiable (fromReceipts false)", sr.fromReceipts === false && sr.breakdown[0].codpago === "CONT" && sr.breakdown[0].importe === -5, sr);
  sr = split(null, 5, "tarj");
  check("Reparto: recibos ilegibles (null) -> respaldo en mayusculas, NO fiable", sr.fromReceipts === false && sr.breakdown[0].codpago === "TARJ", sr);
  sr = split([{ codpago: "CONT", importe: 0 }, { codpago: "", importe: 5 }], 5, "CONT");
  check("Reparto: recibos a 0 o sin metodo no cuentan -> respaldo, NO fiable", sr.fromReceipts === false, sr);
  sr = split([{ codpago: "CONT", importe: 1 }, { codpago: "TARJ", importe: 1 }, { codpago: "BIZUM", importe: 1 }], 1, "CONT");
  check("Reparto: el ultimo metodo absorbe el centimo sobrante (suma exacta -1,00)", Math.abs(sr.breakdown.reduce((s, x) => s + x.importe, 0) + 1) < 1e-9 && sr.breakdown.length === 3, sr);
  sr = split([{ codpago: "CONT", importe: 5 }], 0, "CONT");
  check("Reparto: devolver 0 -> sin reparto", sr.breakdown.length === 0 && sr.fromReceipts === false);

  const handler = rend.slice(rend.indexOf("confirmBtn.onclick = async () => {\r\n      if (refundState.busy) return;"));
  const handlerN = rend.replace(/\r/g, "");
  check("Devolucion: la entrega se hace DESPUES de crear el documento y en su propio try (nunca puede dar «Error en devolución»)", /created = await createRefundInFacturaScriptsPackAware\([\s\S]{0,2500}?try \{[\s\S]{0,900}?payout = await window\.TPV_CASHLOGY_REFUND\?\.settle\?\.\(\{[\s\S]{0,900}?\} catch \(e\) \{\s*console\.warn\("Entrega del efectivo con Cashlogy:"/.test(handlerN));
  check("Devolucion: el importe entregado sale del documento (cashRefundCents) y se pasa el origen del reparto y si ya existia", /cashCents: created\.cashRefundCents,[\s\S]{0,120}splitFromReceipts: created\.splitFromReceipts,\s*dedup: created\.dedup,/.test(handlerN) && /cashRefundCents: Math\.round\(cashRefundAbs \* 100\),\s*splitFromReceipts: !!refundSplit\.fromReceipts,\s*dedup: !!respRect\?\.dedup,/.test(handlerN));
  check("Devolucion: bloqueo contra doble clic con refundState.busy (confirmBtn se rehabilita en el finally) y X/Cancelar no cierran con una entrega en marcha", /if \(refundState\.busy\) return;\s*refundState\.busy = true;/.test(handlerN) && /x\.onclick = \(\) => \{ if \(!refundState\.busy\) overlay/.test(handlerN) && /cancel\.onclick = \(\) => \{ if \(!refundState\.busy\) overlay/.test(handlerN) && /\} finally \{\s*refundState\.busy = false;\s*confirmBtn\.disabled = false;/.test(handlerN));
  check("Devolucion: si el cajero quiere el Cashlogy y ya no esta listo se pregunta ANTES de crear el documento", /if \(wantMachine\) \{\s*const live = await window\.TPV_CASHLOGY_REFUND\?\.preflight\?\.\(\);\s*if \(!live\?\.ready\) \{[\s\S]{0,500}if \(!go\) return;\s*\}\s*\}\s*created = await createRefund/.test(handlerN));
  check("Devolucion: con un documento ya existente (dedup) NO se dice «Devolución creada» ni «Efectivo entregado»", /payout\.status === "dedup"\) \{\s*\/\/ Documento que ya existia/.test(handlerN));
  check("Devolucion simulada (formacion / sin conexion): no toca el cajon", !/TPV_CASHLOGY/.test(extractFunction(rend, "refundSimulatedTicketLocal").replace(/\r/g, "")));
  check("Cambio de metodo de pago (PAYCHG): sigue sin pasar por el cajon (fuera de alcance)", !/TPV_CASHLOGY/.test(rend.slice(rend.indexOf("[PAYCHG]") - 6000, rend.indexOf("[PAYCHG]") + 6000)));
  check("Cierre de caja: antes de la pregunta se resuelven las entregas pendientes y se avisa si quedan", /surfacePending\?\.\(\{ reason: "close" \}\);[\s\S]{0,500}sin entregar al cliente\.`;[\s\S]{0,200}const ok = await confirmCashCloseModal\(closeQuestion\);/.test(handlerN));
  const preload = read("preload.js");
  const mainJs = read("main.js").replace(/\r/g, "");
  check("Preload: expone payout con SOLO el importe (sin opciones de trama)", /payout: \(amount\) => ipcRenderer\.invoke\("cashlogy:payout", amount\),/.test(preload));
  check("IPC: cashlogy:payout valida el importe, solo reenvia el importe al gestor y no existe ningun IPC destructivo", /ipcMain\.handle\("cashlogy:payout", async \(_e, amount\) => \{[\s\S]{0,400}cashlogyManager\.payout\(n\)/.test(mainJs) && !/ipcMain\.handle\("cashlogy:(empty|remove|backoffice|vaciar)/i.test(mainJs));
  check("Config: cashlogy.payoutEnabled se lee del almacen del TPV (encendido por defecto, solo se apaga con false)", /payoutEnabled: cfg\["cashlogy\.payoutEnabled"\] !== false/.test(mainJs));
  const html = read("index.html").replace(/\r/g, "");
  check("Pantalla: existen la fila «Entregar con Cashlogy», el cuadro de opciones del cajero y el script del controlador", /id="refundCashUseMachine"/.test(html) && /id="cashlogyChoiceOverlay"/.test(html) && /cashlogy-refund-ui\.js/.test(html) && /id="cashlogyPayoutToggle"/.test(html));
  check("Opciones: la clave de devoluciones se guarda y se aplica al gestor", /payoutEnabled: "cashlogy\.payoutEnabled"/.test(read("js", "tpv", "cashlogy", "cashlogy-options-ui.js")) && /const live = \{ host: cfg\.host, port: cfg\.port, payoutEnabled: !!cfg\.payoutEnabled \};/.test(read("js", "tpv", "cashlogy", "cashlogy-options-ui.js").replace(/\r/g, "")));
  void handler;

  console.log("RESULTADO: " + okN + " OK, " + failN + " FAIL");
  process.exit(failN ? 1 : 0);
})().catch((e) => { console.log("[FAIL] error inesperado: " + (e && e.stack || e)); console.log("RESULTADO: " + okN + " OK, " + (failN + 1) + " FAIL"); process.exit(1); });
