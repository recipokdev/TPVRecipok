// run-print-diag.js -- rastro de impresion y chequeo de la cola de Windows (print_diag.js + enganches en main.js / renderer.js).
// Sin impresora real ni red: prueba la clasificacion de documentos, la decision «hay problema en la cola» con casos de Windows reales
// (servicio parado, sin conexion, trabajos atascados, un solo trabajo sin array...) y, en Windows, que el script de PowerShell se ejecuta
// y devuelve JSON valido tanto para una cola que no existe como para una real.
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const diag = require("../../print_diag");

let ok = 0, bad = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log(`[OK]   ${name}`); }
  else { bad++; console.log(`[FAIL] ${name}${extra !== undefined ? " -> " + JSON.stringify(extra) : ""}`); }
}

// --- clasificacion
check("resguardo de encargo", diag.classifyPrintKind("<div>RESGUARDO DE ENCARGO</div>") === "resguardo-encargo");
check("justificante de anticipo", diag.classifyPrintKind("<b>JUSTIFICANTE DE ANTICIPO</b>") === "justificante-anticipo");
check("justificante de devolucion", diag.classifyPrintKind("JUSTIFICANTE DE DEVOLUCIÓN") === "justificante-devolucion");
check("cierre de caja", diag.classifyPrintKind("<h1>Cierre de caja</h1>") === "cierre-caja");
check("comanda", diag.classifyPrintKind("<div>COMANDA mesa 4</div>") === "comanda");
check("ticket normal por defecto", diag.classifyPrintKind("<div>Pan 1,20</div>") === "ticket");
check("html vacio no rompe", diag.classifyPrintKind(undefined) === "ticket");

// --- decision sobre la cola
const okQueue = { spooler: "Running", printer: { Status: "Normal", WorkOffline: false, PortName: "USB001", DriverName: "EPSON" }, jobs: [] };
check("cola sana: sin problema", diag.evaluateQueue(okQueue).problem === false);
check("cola con un trabajo reciente imprimiendo: sin problema", diag.evaluateQueue({ ...okQueue, jobs: { Id: 3, S: "Printing", Age: 4 } }).problem === false);
let v = diag.evaluateQueue({ ...okQueue, spooler: "Stopped" });
check("servicio de impresion parado", v.problem && v.reasons.includes("servicio-de-impresion-stopped"), v);
v = diag.evaluateQueue({ spooler: "Running", printer: null, jobs: [] });
check("cola que no existe", v.problem && v.reasons.includes("cola-no-encontrada"), v);
v = diag.evaluateQueue({ ...okQueue, printer: { ...okQueue.printer, WorkOffline: true } });
check("impresora sin conexion", v.problem && v.reasons.includes("impresora-sin-conexion"), v);
v = diag.evaluateQueue({ ...okQueue, printer: { ...okQueue.printer, Status: "PaperOut" } });
check("estado de impresora raro (sin papel)", v.problem && v.reasons.some((r) => r.startsWith("estado-")), v);
v = diag.evaluateQueue({ ...okQueue, jobs: [{ Id: 1, S: "Error, Printing", Age: 5 }] });
check("trabajo con error", v.problem && v.reasons.includes("trabajos-con-error-1"), v);
v = diag.evaluateQueue({ ...okQueue, jobs: [{ Id: 1, S: "Normal", Age: 200 }, { Id: 2, S: "Normal", Age: 100 }] });
check("trabajos atascados mas de 60 s", v.problem && v.reasons.includes("trabajos-parados-2") && v.summary.oldestSec === 200, v);
check("sin respuesta de PowerShell no se inventa un problema", diag.evaluateQueue(null).problem === false);

// --- el script se arma con el nombre bien escapado
const script = diag.buildQueueScript("BARRA 'ABAJO'");
check("el nombre de la impresora se escapa (comillas simples)", script.includes("$n='BARRA ''ABAJO''';"));

// --- PowerShell real (solo Windows)
if (process.platform === "win32") {
  const run = (name) => JSON.parse(execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", diag.buildQueueScript(name)], { encoding: "utf8", timeout: 20000 }).trim());
  let r = run("ESTA IMPRESORA NO EXISTE 12345");
  check("PowerShell: cola inexistente -> JSON con el servicio y sin impresora", typeof r.spooler === "string" && (!r.printer || !Object.keys(r.printer).length), r);
  const ev = diag.evaluateQueue(r);
  check("PowerShell: la decision marca la cola inexistente", ev.problem && (ev.reasons.includes("cola-no-encontrada") || ev.reasons.some((x) => x.startsWith("servicio-de-impresion"))), ev);
  let real = "";
  try { real = String(execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "(Get-Printer | Select-Object -First 1).Name"], { encoding: "utf8", timeout: 20000 })).trim(); } catch {}
  if (real) {
    r = run(real);
    check(`PowerShell: impresora real «${real}» -> JSON valido`, typeof r.spooler === "string" && r.printer && typeof r.printer.PortName === "string", r);
  } else console.log("[INFO] este PC no tiene impresoras: se omite la prueba con una real");
}

// --- enganches
const main = fs.readFileSync(path.join(__dirname, "..", "..", "main.js"), "utf8");
const rend = fs.readFileSync(path.join(__dirname, "..", "..", "renderer.js"), "utf8");
check("main: ticket:print pasa por el rastro", main.includes("return printTicketLogged(html, deviceName);"));
check("main: aviso de trabajo lento a los 12 s", main.includes('code: "print-slow"') && main.includes("waitedSec: 12 });") && main.includes("}, 12000);") && main.includes("printStats.slow++;"));
check("main: la cola se consulta con el script de print_diag, a los 6 s y como mucho cada 45 s", main.includes("printDiag.buildQueueScript(key)") && main.includes("PRINT_QUEUE_CHECK_DELAY_MS = 6000") && main.includes("PRINT_QUEUE_CHECK_MIN_GAP_MS = 45000"));
check("renderer: recibe el rastro y lo manda como avisos «print»", rend.includes("window.__tpvPrintLog = function (evt)") && rend.includes('"print-queue-stuck"') && rend.includes('"print-failed"'));
const rawSrc = fs.readFileSync(path.join(__dirname, "..", "..", "tools", "raw-print", "Program.cs"), "utf8");
check("raw-print: un trabajo que falla o pasa de 18 s se ABORTA (no se cierra a medias, para que no desincronice el ticket siguiente)", rawSrc.includes("AbortPrinter(hPrinter);") && rawSrc.includes("18000") && rawSrc.includes("if (completed) EndDocPrinter(hPrinter);"));
check("raw-print: envia en trozos de 4 KB con pausa corta", rawSrc.includes("Math.Min(4096, data.Length - offset)") && rawSrc.includes("Thread.Sleep(8)"));
check("el rastro de «enviado» lleva los puntos de ancho y el tamano del trabajo", main.includes("dots: Number(r.dots) || 0") && rend.includes("dots: Number(e.dots) || 0"));
check("renderer: el aviso a la cajera de cola atascada esta limitado a uno cada 5 min", rend.includes("now - __printQueueToastAt > 5 * 60 * 1000"));

// --- reparar el servicio de impresion de Windows
const rs = diag.buildRepairScript();
check("reparar: intenta primero arrancar sin permisos y luego pide permiso (RunAs) con el reinicio codificado", rs.includes("Start-Service Spooler") && rs.includes("-Verb RunAs") && rs.includes("-EncodedCommand"));
check("reparar: el reinicio vacia la cola atascada y arranca el servicio", rs.includes("Stop-Service Spooler -Force") && rs.includes("PRINTERS") && rs.includes("Remove-Item"));
check("reparar: resultado «arrancado sin permisos» = ok", diag.parseRepairResult('{"step":"started","status":"Running"}').ok === true);
check("reparar: resultado «reiniciado con permiso» = ok", diag.parseRepairResult('{"step":"restarted","status":"Running"}').ok === true);
check("reparar: sin permiso (UAC rechazado) = no ok y denied", (() => { const x = diag.parseRepairResult('{"step":"denied","status":"Stopped"}'); return !x.ok && x.denied; })());
check("reparar: reiniciado pero sigue parado = no ok", diag.parseRepairResult('{"step":"restarted","status":"Stopped"}').ok === false);
check("reparar: salida vacia o rota no revienta", diag.parseRepairResult("").ok === false && diag.parseRepairResult("{no json").step === "unknown");
if (process.platform === "win32") {
  let parseErrors = -1;
  try {
    const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "$e=$null;[void][System.Management.Automation.Language.Parser]::ParseInput($env:TPV_REPAIR_SCRIPT,[ref]$null,[ref]$e);$e.Count"], { encoding: "utf8", timeout: 20000, env: { ...process.env, TPV_REPAIR_SCRIPT: rs } });
    parseErrors = Number(String(out).trim());
  } catch (e) { parseErrors = -2; }
  check("reparar: el script de PowerShell se interpreta sin errores (no se ejecuta)", parseErrors === 0, parseErrors);
}
check("main: el IPC printer:repairSpooler existe y usa el script de print_diag", main.includes('ipcMain.handle("printer:repairSpooler"') && main.includes("printDiag.buildRepairScript()"));
const pre = fs.readFileSync(path.join(__dirname, "..", "..", "preload.js"), "utf8");
check("preload: expone repairPrintService (con simulacion en E2E)", pre.includes("repairPrintService: async () =>") && pre.includes('ipcRenderer.invoke("printer:repairSpooler")'));
check("renderer: servicio parado -> ofrece «Reparar ahora» (una vez cada 10 min) y hay boton Reparar en Opciones", rend.includes('okButtonText: "Reparar ahora"') && rend.includes("now - __printRepairAskAt > 10 * 60 * 1000") && rend.includes('getElementById("optionsRepairPrintBtn")'));
const idx = fs.readFileSync(path.join(__dirname, "..", "..", "index.html"), "utf8");
check("Opciones: fila «Reparar impresión de Windows»", idx.includes('id="optionsRepairPrintBtn"'));

// --- rastro parte 2: estado del servicio, entorno, pistas de caida, resumen
const scEn = "SERVICE_NAME: spooler\nDISPLAY_NAME: Print Spooler\n        TYPE               : 110  WIN32_OWN_PROCESS  (interactive)\n        STATE              : 4  RUNNING\n                                (STOPPABLE, NOT_PAUSABLE, ACCEPTS_SHUTDOWN)\n        WIN32_EXIT_CODE    : 0  (0x0)\n";
const scEs = "NOMBRE_SERVICIO: spooler\n        TIPO               : 110  WIN32_OWN_PROCESS  (interactive)\n        ESTADO             : 1  STOPPED\n        WIN32_EXIT_CODE    : 1066  (0x42a)\n";
check("sc query (ingles): RUNNING", diag.parseScState(scEn) === "RUNNING");
check("sc query (espanol): STOPPED, sin confundirlo con la linea TIPO", diag.parseScState(scEs) === "STOPPED");
check("sc query: salida vacia o de error no inventa estado", diag.parseScState("") === "" && diag.parseScState("[SC] OpenService FAILED 1060") === "");
if (process.platform === "win32") {
  const parseErrs = (script) => {
    try {
      const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "$e=$null;[void][System.Management.Automation.Language.Parser]::ParseInput($env:TPV_S,[ref]$null,[ref]$e);$e.Count"], { encoding: "utf8", timeout: 20000, env: { ...process.env, TPV_S: script } });
      return Number(String(out).trim());
    } catch (e) { return -2; }
  };
  check("el script de entorno de la impresora se interpreta sin errores", parseErrs(diag.buildEnvScript("EPSON TM-T20III Receipt")) === 0);
  check("el script de entorno escapa las comillas del nombre de la impresora", parseErrs(diag.buildEnvScript("Cocina d'Ana")) === 0);
  check("el script de pistas de caida se interpreta sin errores", parseErrs(diag.buildCrashScript()) === 0);
  let env = null;
  try { env = JSON.parse(String(execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", diag.buildEnvScript("No existe esta impresora 12345")], { encoding: "utf8", timeout: 30000 })).trim()); } catch (e) { env = { error: String(e).slice(0, 100) }; }
  check("el script de entorno devuelve JSON con el sistema aunque la impresora no exista", env && typeof env.os === "string" && env.os.length > 3, env);
  let crash = null;
  try { crash = JSON.parse(String(execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", diag.buildCrashScript()], { encoding: "utf8", timeout: 40000 })).trim()); } catch (e) { crash = { error: String(e).slice(0, 100) }; }
  check("el script de pistas de caida devuelve JSON (scm y crash)", crash && "scm" in crash && "crash" in crash, crash);
}
check("main: vigila el servicio de impresion cada minuto con sc.exe y avisa solo al cambiar de estado", main.includes('execFile("sc.exe", ["query", "spooler"]') && main.includes("setInterval(checkSpoolerState, 60 * 1000)") && main.includes("if (state === prev) return;"));
check("main: al pararse el servicio se buscan pistas (registro de Windows) antes de avisar", main.includes("printDiag.buildCrashScript()"));
check("main: el entorno de cada impresora se manda una vez por sesion y hay resumen cada 4 h", main.includes("printDevicesSeen.has(key)") && main.includes("PRINT_SUMMARY_EVERY_MS = 4 * 60 * 60 * 1000"));
check("renderer: print-env, spooler-state y print-summary llegan como avisos «print» (rastro sin limite de repeticion)", rend.includes('code === "print-env"') && rend.includes('code === "spooler-state"') && rend.includes('code === "print-summary"'));

console.log(`\nRESULTADO: ${ok} OK, ${bad} FAIL`);
process.exit(bad ? 1 : 0);
