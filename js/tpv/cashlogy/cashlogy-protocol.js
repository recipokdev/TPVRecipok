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

// #C# — "Charging" (Express Integration mode). This is the ONE command that covers
// "send the amount to charge, the machine collects it and gives the change back" —
// the only scope Recipok asked for. Deliberately, this module never builds the
// Backoffice (#G#), Empty (#V#) or Remove cash (#R#) frames: those are destructive
// (a real "vaciado") and must stay out of an automated client's reach. If a future
// need arises, add them explicitly and with their own confirmation step — do not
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
  ERROR_CODES,
  isRecoverableBusy,
};
