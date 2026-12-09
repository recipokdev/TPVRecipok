// print_diag.js -- diagnostico de impresion (9-dic-2026, confiteriaochoa: «le doy a imprimir y no sale nada»).
// El TPV da un trabajo por bueno en cuanto Windows lo acepta, y no sabe si la impresora lo saco. Este modulo, sin datos de ventas:
//  - clasifica QUE se imprime (resguardo, justificante, cierre, comanda...) mirando el HTML, para el rastro de «se pulso imprimir»;
//  - arma la consulta a la cola de Windows (servicio, estado de la impresora, trabajos parados) y decide si hay problema.

// Tipo de documento por palabras clave del propio HTML. Solo devuelve una etiqueta fija; nunca texto del ticket.
function classifyPrintKind(html) {
  const t = String(html || "").toUpperCase();
  if (t.includes("RESGUARDO DE ENCARGO")) return "resguardo-encargo";
  if (t.includes("JUSTIFICANTE DE ANTICIPO")) return "justificante-anticipo";
  if (t.includes("JUSTIFICANTE DE DEVOLUCI")) return "justificante-devolucion";
  if (t.includes("ENCARGOS DE HOY") || t.includes("ENCARGOS PARA")) return "hoja-encargos";
  if (t.includes("CIERRE DE CAJA") || t.includes("CIERRE Z")) return "cierre-caja";
  if (t.includes("COMANDA")) return "comanda";
  if (t.includes("FACTURA")) return "factura";
  if (t.includes("PRUEBA DE IMPRESORA") || t.includes("PRUEBA DE IMPRESI")) return "prueba";
  return "ticket";
}

// Script de PowerShell (una sola linea de comando) que devuelve JSON: { spooler, printer, jobs }.
function buildQueueScript(printerName) {
  const n = String(printerName || "").replace(/'/g, "''");
  return (
    "$ErrorActionPreference='SilentlyContinue';" +
    `$n='${n}';` +
    "$sp=[string](Get-Service Spooler).Status;" +
    "$p=Get-Printer -Name $n | Select-Object DriverName,PortName,@{n='Status';e={[string]$_.PrinterStatus}},WorkOffline;" +
    "$j=@(Get-PrintJob -PrinterName $n | Select-Object Id,@{n='S';e={[string]$_.JobStatus}},@{n='Age';e={[int]((Get-Date)-$_.SubmittedTime).TotalSeconds}});" +
    "ConvertTo-Json -Compress -Depth 4 -InputObject @{spooler=$sp;printer=$p;jobs=$j}"
  );
}

const STUCK_AGE_SEC = 60; // un trabajo normal sale de la cola en pocos segundos; un cierre de caja largo en una termica lenta puede tardar casi un minuto
const BAD_JOB_STATUS = /error|paus|offline|intervention|paper|blocked|deleting|restart/i;
const OK_PRINTER_STATUS = /^(normal|idle|printing|0)$/i;

// parsed = JSON de buildQueueScript (o null si no se pudo consultar). Devuelve { problem, reasons[], summary }.
function evaluateQueue(parsed) {
  if (!parsed || typeof parsed !== "object") return { problem: false, reasons: [], summary: { checked: false } };
  const reasons = [];
  const spooler = String(parsed.spooler || "");
  let printer = parsed.printer;
  if (Array.isArray(printer)) printer = printer[0];
  // Si la cola no existe, Select-Object de $null da «{}» (objeto vacio), no null: se trata como no encontrada.
  if (printer && typeof printer === "object" && !Object.keys(printer).length) printer = null;
  let jobs = parsed.jobs;
  if (jobs && !Array.isArray(jobs)) jobs = [jobs];
  jobs = (jobs || []).filter((j) => j && typeof j === "object");

  if (spooler && !/^running$/i.test(spooler)) reasons.push(`servicio-de-impresion-${spooler.toLowerCase()}`);
  else if (!spooler) reasons.push("servicio-de-impresion-no-consultable");
  if (!printer) {
    if (/^running$/i.test(spooler)) reasons.push("cola-no-encontrada");
  } else {
    if (printer.WorkOffline === true) reasons.push("impresora-sin-conexion");
    const st = String(printer.Status || "");
    if (st && !OK_PRINTER_STATUS.test(st)) reasons.push(`estado-${st.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`);
  }
  const badJobs = jobs.filter((j) => BAD_JOB_STATUS.test(String(j.S || "")));
  if (badJobs.length) reasons.push(`trabajos-con-error-${badJobs.length}`);
  const oldest = jobs.reduce((m, j) => Math.max(m, Number(j.Age) || 0), 0);
  const stuck = jobs.filter((j) => (Number(j.Age) || 0) > STUCK_AGE_SEC);
  if (stuck.length && !badJobs.length) reasons.push(`trabajos-parados-${stuck.length}`);

  return {
    problem: reasons.length > 0,
    reasons,
    summary: {
      checked: true,
      spooler,
      status: String(printer?.Status || ""),
      offline: printer?.WorkOffline === true,
      port: String(printer?.PortName || ""),
      driver: String(printer?.DriverName || ""),
      jobs: jobs.length,
      oldestSec: oldest,
      jobStatus: String(jobs[0]?.S || ""),
    },
  };
}

// Reparar el servicio «Cola de impresion» de Windows (9-dic-2026): si esta parado (o muerto: error 1722 al abrir la impresora o el cajon) se
// intenta arrancarlo sin permisos de administrador; si no basta, se pide permiso a Windows (la ventana de «Control de cuentas de usuario»)
// y se reinicia el servicio vaciando los trabajos atascados de la cola (a menudo son ellos los que lo tumban). Devuelve JSON {step,status}.
function buildRepairScript() {
  const inner =
    "Stop-Service Spooler -Force; Start-Sleep -Seconds 1; " +
    "Remove-Item (Join-Path $env:SystemRoot ''System32\\spool\\PRINTERS\\*'') -Force -Recurse; " +
    "Start-Service Spooler";
  return (
    "$ErrorActionPreference='SilentlyContinue';" +
    "$res=@{step='';status=''};" +
    "$s=[string](Get-Service Spooler).Status;" +
    "if($s -eq 'Stopped'){Start-Service Spooler;$s=[string](Get-Service Spooler).Status;if($s -eq 'Running'){$res.step='started'}}" +
    "if($res.step -eq ''){" +
    `$inner='${inner}';` +
    "$enc=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($inner));" +
    "try{Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ErrorAction Stop -ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand',$enc;$res.step='restarted'}catch{$res.step='denied'}" +
    "}" +
    "$res.status=[string](Get-Service Spooler).Status;" +
    "ConvertTo-Json -Compress -InputObject $res"
  );
}

// stdout = JSON de buildRepairScript. ok = el servicio queda en marcha; denied = la persona (o Windows) no dio el permiso.
function parseRepairResult(stdout) {
  let r = null;
  try {
    r = JSON.parse(String(stdout || "").trim() || "null");
  } catch (_) {}
  if (!r || typeof r !== "object") return { ok: false, step: "unknown", status: "", denied: false };
  const step = String(r.step || "");
  const status = String(r.status || "");
  return { ok: status === "Running" && (step === "started" || step === "restarted"), step, status, denied: step === "denied" };
}

// Estado del servicio «Cola de impresion» con sc.exe (rapido, sin PowerShell): se mira cada minuto para dejar rastro de CUANDO se para.
// La palabra del estado no se traduce en Windows en espanol (solo la etiqueta «ESTADO»), asi que se busca por la palabra.
const SC_STATES = ["RUNNING", "STOPPED", "START_PENDING", "STOP_PENDING", "PAUSED", "PAUSE_PENDING", "CONTINUE_PENDING"];
function parseScState(text) {
  const m = new RegExp("^\\s*[^:\\r\\n]+:\\s*\\d+\\s+(" + SC_STATES.join("|") + ")\\b", "mi").exec(String(text || ""));
  return m ? m[1].toUpperCase() : "";
}

// Datos de la impresora y de Windows para saber con que se trabaja sin pedir capturas: sistema, controlador (y version), puerto, tipo de datos.
function buildEnvScript(printerName) {
  const n = String(printerName || "").replace(/'/g, "''");
  return (
    "$ErrorActionPreference='SilentlyContinue';" +
    `$n='${n}';` +
    "$p=Get-Printer -Name $n;" +
    "$d=Get-PrinterDriver -Name $p.DriverName;" +
    "$o=Get-CimInstance Win32_OperatingSystem;" +
    "$v='';if($d.DriverVersion){$u=[uint64]$d.DriverVersion;$v='{0}.{1}.{2}.{3}' -f (($u -shr 48) -band 65535),(($u -shr 32) -band 65535),(($u -shr 16) -band 65535),($u -band 65535)}" +
    "$pt=Get-PrinterPort -Name $p.PortName;" +
    "ConvertTo-Json -Compress -InputObject @{os=[string]($o.Caption+' '+$o.BuildNumber);driver=[string]$p.DriverName;dver=$v;mfr=[string]$d.Manufacturer;port=[string]$p.PortName;portdesc=[string]$pt.Description;datatype=[string]$p.Datatype;status=[string]$p.PrinterStatus;shared=[bool]$p.Shared}"
  );
}

// Pistas de por que se cayo el servicio de impresion: avisos del Administrador de servicios y el modulo que fallo en spoolsv.exe (normalmente un
// controlador o un monitor de puerto). Se consulta solo cuando el servicio pasa a no estar en marcha. Devuelve JSON {scm:[«id:hora»...],crash:«modulo codigo»}.
function buildCrashScript() {
  return (
    "$ErrorActionPreference='SilentlyContinue';" +
    "$s=(Get-Date).AddMinutes(-20);" +
    "$a=@(Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Service Control Manager';StartTime=$s} -MaxEvents 40 | Where-Object {$_.Message -match 'Spooler|Cola de impresi'} | Select-Object -First 4 | ForEach-Object {'{0}:{1}' -f $_.Id,$_.TimeCreated.ToString('HH:mm:ss')});" +
    "$b=@(Get-WinEvent -FilterHashtable @{LogName='Application';ProviderName='Application Error';StartTime=$s} -MaxEvents 30 | Where-Object {$_.Message -match 'spoolsv'} | Select-Object -First 1 | ForEach-Object {[string]$_.Properties[3].Value+' '+[string]$_.Properties[6].Value});" +
    "ConvertTo-Json -Compress -InputObject @{scm=$a;crash=[string]($b -join '')}"
  );
}

module.exports = { classifyPrintKind, buildQueueScript, evaluateQueue, STUCK_AGE_SEC, buildRepairScript, parseRepairResult, parseScState, buildEnvScript, buildCrashScript };
