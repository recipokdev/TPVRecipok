// Cashlogy Connector — text protocol (TCP), per "CashlogyConnector Integration Manual" (Azkoyen).
// Frames look like "#C#00001#1#1220#0#0#0#1#1#1#1#1#": a leading command letter/code,
// then "#"-separated fields, always closed with a trailing "#".
// Pure functions only: no socket, no Electron. Keeps this file testable without hardware.

// Warning/error codes CashlogyConnector can return (manual, 6.3 "Error Codes").
const ERROR_CODES = Object.freeze({
  GENERIC: "ER:GENERIC", // Cashlogy failure.
  LEVEL: "WR:LEVEL", // a coin/note out of its limit — a warning, not a stopping error.
  BUSY: "ER:BUSY", // a new request arrived before the previous one finished.
  BAD_DATA: "ER:BAD_DATA", // the POS sent malformed parameters.
  CANCEL: "WR:CANCEL", // the user cancelled the operation.
  CLAIM: "ER:CLAIM", // another POS is already using this Cashlogy (only one TPV per cajón).
});

// Los campos son opcionales: "#ER:BUSY#" es una respuesta valida solo con el codigo.
const FRAME_RE = /^#([^#]*)#(?:(.*)#)?$/;

function splitFrame(raw) {
  const text = String(raw || "").trim();
  const m = FRAME_RE.exec(text);
  if (!m) return { code: "", fields: [] };
  const code = m[1];
  const rest = m[2] || "";
  const fields = rest.length ? rest.split("#") : [];
  return { code, fields };
}

// amountToCents: the manual expresses every amount (charge, change, coin/note value) in
// integer cents. Never send/parse floats here — that is exactly the class of bug the
// manual warns about ("Charging function does not accept negative values").
function amountToCents(amount) {
  const n = Math.round(Number(amount) * 100);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`cashlogy: invalid amount "${amount}"`);
  }
  return n;
}

function centsToAmount(cents) {
  const n = Number(cents);
  return Number.isFinite(n) ? n / 100 : 0;
}

// #I# — "Set up the machine". Executed once, right after launching CashlogyConnector.
// Response: "#0#x.yy#" (protocol version) or "#ER:GENERIC#x.yy#".
function buildSetupCommand() {
  return "#I#";
}

function parseSetupResponse(raw) {
  const { code, fields } = splitFrame(raw);
  return {
    ok: code === "0",
    errorCode: code === "0" ? null : code,
    protocolVersion: fields[0] || "",
  };
}

// #E# — closes CashlogyConnector's connection with this POS. Sent once, when the TPV quits.
function buildCloseCommand({ onTop = true } = {}) {
  return `#E#${onTop ? 1 : 0}#`;
}

function parseCloseResponse(raw) {
  const { code } = splitFrame(raw);
  return { ok: code === "0", errorCode: code === "0" ? null : code };
}

// #D# — "Status of the machine". Read-only: total cash amount currently in Cashlogy.
function buildStatusCommand({ onTop = true } = {}) {
  return `#D#${onTop ? 1 : 0}#`;
}

function parseStatusResponse(raw) {
  const { code, fields } = splitFrame(raw);
  return {
    ok: code === "0",
    errorCode: code === "0" ? null : code,
    totalCash: centsToAmount(fields[0]),
  };
}

// #C# — "Charging" (Express Integration mode): "send the amount to charge, the machine collects it and
// gives the change back". Con #P# (abajo, devoluciones en efectivo) son las unicas ordenes que mueven
// dinero. Deliberately, this module never builds the Backoffice (#G#), Empty (#V#) or Remove cash (#R#)
// frames: those are destructive (a real "vaciado") and must stay out of an automated client's reach.
// If a future need arises, add them explicitly and with their own confirmation step — do not
// widen this file "for completeness".
function buildChargeCommand({
  operationNumber,
  tillCode = 1,
  amount,
  showSecondScreen = true,
  secondScreenX = 0,
  secondScreenY = 0,
  showAcceptIcon = true,
  acceptPartialCharge = false,
  onTop = true,
  showManualCentsBox = false,
  showManualDepositButton = false,
} = {}) {
  const op = String(operationNumber ?? "").padStart(5, "0");
  if (!/^\d{5}$/.test(op)) {
    throw new Error(`cashlogy: operationNumber must fit 5 digits, got "${operationNumber}"`);
  }
  const cents = amountToCents(amount);
  const flag = (v) => (v ? 1 : 0);
  return [
    "#C",
    op,
    tillCode,
    cents,
    flag(showSecondScreen),
    secondScreenX,
    secondScreenY,
    flag(showAcceptIcon),
    flag(acceptPartialCharge),
    flag(onTop),
    flag(showManualCentsBox),
    flag(showManualDepositButton),
    "",
  ].join("#");
}

// Response shapes (all amounts in cents on the wire, converted to units here):
//   "#0#<auto>#<returned>#<manual>#<changeAdded>#"          -> ok
//   "#ER:xxx#<auto>#<returned>#<manual>#<changeAdded>#"     -> Cashlogy-side error
//   "#WR:CANCEL#<auto>#<returned>#<manual>#<changeAdded>#"  -> user cancelled
function parseChargeResponse(raw) {
  const { code, fields } = splitFrame(raw);
  const cancelled = code === "WR:CANCEL";
  // WR:LEVEL (una moneda/billete fuera de su limite) es un AVISO, no un error: el cobro se ha
  // hecho igualmente y trae sus importes. Antes se trataba como fallo y el dinero recibido no
  // se reflejaba en el TPV (revision 2-dic-2026).
  const levelWarning = code === ERROR_CODES.LEVEL && fields.length >= CHARGE_AMOUNT_FIELDS;
  const ok = code === "0" || levelWarning;
  const autoCharged = centsToAmount(fields[0]);
  const returned = centsToAmount(fields[1]);
  const manualEntered = centsToAmount(fields[2]);
  const changeAdded = centsToAmount(fields[3]);
  return {
    ok,
    cancelled,
    warning: levelWarning ? code : null,
    errorCode: ok ? null : code,
    autoCharged,
    returned,
    manualEntered,
    changeAdded,
    // What the POS actually collected net of change given back — the number that
    // must reconcile against the sale total (see manual, 6.2.2: "the amount introduced
    // ... less the amount returned [should] coincide with the amount to be charged").
    netCollected: autoCharged + manualEntered - returned,
  };
}

// Una respuesta de cobro "#0#a#b#c#d#" (o con WR:...) lleva SIEMPRE los 4 importes. Una trama
// que acaba en "#" pero trae menos campos esta cortada a medias (el TCP puede partirla donde sea):
// darla por buena calculaba mal lo cobrado (p. ej. 20 EUR en vez de 12,20). Los errores (ER:...)
// pueden venir sin importes, asi que esos se aceptan en cuanto terminan.
const CHARGE_AMOUNT_FIELDS = 4;
function isChargeFrameComplete(raw) {
  const { code, fields } = splitFrame(raw);
  if (code === "0" || code.startsWith("WR:")) return fields.length >= CHARGE_AMOUNT_FIELDS;
  return true;
}

// ---------------------------------------------------------------------------------------------
// #P# — "Payout amount" (manual 6.2.14): el cajon ENTREGA un importe al cliente (devoluciones en efectivo).
//   Se envia:   #P#<importe en centimos>#<1 encima de otras ventanas>#<1 ver la pantalla durante el pago>#<1 solo monedas>#
//               (ejemplo del manual: #P#1000#1#1#1#). OJO: a diferencia de #C#, NO lleva numero de operacion ni codigo de caja.
//   Responde:   #0#<importe devuelto>#<importe anadido como cambio>#          -> ejecucion correcta
//               #ER:xxxx#<devuelto>#<anadido>#                                 -> error (codigos de 6.3)
//               (el manual escribe #0#1000#0 sin la # final: es una errata, todas las respuestas acaban en #)
//   Si hubo un error al dar cambio, el propio cajon ofrece «anadir cambio» en su pantalla; entonces el segundo
//   importe es lo anadido. El manual pide comprobar que lo devuelto coincide con lo pedido: eso es classifyPayout.
// Se envia siempre con la pantalla visible y con billetes y monedas (el TPV no ofrece ninguna otra opcion).
function buildPayoutCommand({ amount, onTop = true, showScreen = true, coinsOnly = false } = {}) {
  const cents = amountToCents(amount);
  if (!(cents > 0)) {
    throw new Error(`cashlogy: invalid payout amount "${amount}"`);
  }
  const flag = (v) => (v ? 1 : 0);
  return ["#P", cents, flag(onTop), flag(showScreen), flag(coinsOnly), ""].join("#");
}

// paid = euros que dice haber devuelto el cajon (o null si la respuesta no trae el importe); addedChange = cambio
// que se anadio en la pantalla del cajon (informativo).
function parsePayoutResponse(raw) {
  const { code, fields } = splitFrame(raw);
  const num = (v) => (v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : centsToAmount(v));
  const ok = code === "0" || code === ERROR_CODES.LEVEL;
  return {
    ok,
    cancelled: code === ERROR_CODES.CANCEL,
    warning: code === ERROR_CODES.LEVEL ? code : null,
    errorCode: ok ? null : code,
    paid: num(fields[0]),
    addedChange: num(fields[1]),
  };
}

// La respuesta correcta o con aviso lleva SIEMPRE los dos importes; una trama que ya acaba en "#" pero trae
// menos esta cortada a medias (el TCP puede partirla donde sea) y no se da por buena. Un error puede venir sin
// importes (#ER:BUSY#) o con los dos, pero no con uno solo.
const PAYOUT_AMOUNT_FIELDS = 2;
function isPayoutFrameComplete(raw) {
  const { code, fields } = splitFrame(raw);
  if (code === "0" || code.startsWith("WR:")) return fields.length >= PAYOUT_AMOUNT_FIELDS;
  return fields.length === 0 || fields.length >= PAYOUT_AMOUNT_FIELDS;
}

// Un codec es { buildFrame({amount}) -> string, parseResponse(raw) -> { ok, cancelled, warning, errorCode, paid },
//               isComplete(raw) -> boolean }. El gestor lo recibe por constructor (los tests inyectan el suyo si hace falta).
const DEFAULT_PAYOUT_CODEC = Object.freeze({
  buildFrame: ({ amount }) => buildPayoutCommand({ amount }),
  parseResponse: parsePayoutResponse,
  isComplete: isPayoutFrameComplete,
});

// classifyPayout: traduce lo que dijo la maquina a lo UNICO que le importa al TPV: cuanto se entrego y si se
// puede dar por hecho. Es deliberadamente conservador porque la entrega es dinero que ya salio:
//   paid     -> el importe entregado es EXACTAMENTE el pedido y la maquina lo dio por bueno (0, o WR:LEVEL = aviso)
//   partial  -> entrego algo, pero menos de lo pedido (incluye WR:CANCEL con dinero ya entregado)
//   nothing  -> la maquina confirma que no entrego nada (cancelado, o ER:BUSY/BAD_DATA/CLAIM: no llego a actuar)
//   unknown  -> todo lo demas: respuesta sin importe, error generico, mas de lo pedido... NUNCA se reintenta solo
function classifyPayout(requestedCents, parsed) {
  const req = Math.round(Number(requestedCents));
  const p = parsed || {};
  const code = String(p.errorCode || "");
  const notActed = code === ERROR_CODES.BUSY || code === ERROR_CODES.BAD_DATA || code === ERROR_CODES.CLAIM;
  const paidKnown = Number.isFinite(Number(p.paid)) && p.paid !== null && p.paid !== "";
  if (!paidKnown) {
    return { status: notActed ? "nothing" : "unknown", paidCents: null, warning: p.warning || null };
  }
  const paidCents = Math.round(Number(p.paid) * 100);
  if (!(req > 0) || paidCents < 0 || paidCents > req) {
    return { status: "unknown", paidCents, warning: p.warning || null };
  }
  if (paidCents === 0) {
    const confirmedNothing = p.cancelled || notActed || code === ERROR_CODES.GENERIC;
    return { status: confirmedNothing ? "nothing" : "unknown", paidCents, warning: p.warning || null };
  }
  if (paidCents < req) return { status: "partial", paidCents, warning: p.warning || null };
  // paidCents === req
  return { status: p.ok ? "paid" : "unknown", paidCents, warning: p.warning || null };
}

function isRecoverableBusy(errorCode) {
  return errorCode === ERROR_CODES.BUSY || errorCode === ERROR_CODES.CLAIM;
}

module.exports = {
  splitFrame,
  amountToCents,
  centsToAmount,
  buildSetupCommand,
  parseSetupResponse,
  buildCloseCommand,
  parseCloseResponse,
  buildStatusCommand,
  parseStatusResponse,
  buildChargeCommand,
  parseChargeResponse,
  isChargeFrameComplete,
  buildPayoutCommand,
  parsePayoutResponse,
  isPayoutFrameComplete,
  DEFAULT_PAYOUT_CODEC,
  classifyPayout,
  ERROR_CODES,
  isRecoverableBusy,
};
