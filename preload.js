// preload.js
const { contextBridge, ipcRenderer, clipboard } = require("electron");
const { initTPVBootstrap } = require("./js/tpv/bootstrap.js");

const TPV_E2E_MODE = String(process.env.TPV_E2E || "") === "1";
const TPV_MODE = String(process.env.TPV_MODE || "")
  .trim()
  .toLowerCase();
const tpvE2EPrintJobs = [];

function pushE2EPrintJob(job) {
  tpvE2EPrintJobs.push({
    at: Date.now(),
    ...job,
  });
}

function safeRawPreview(bytes) {
  try {
    if (Array.isArray(bytes)) return Buffer.from(bytes).toString("utf8");
    if (Buffer.isBuffer(bytes)) return bytes.toString("utf8");
    return String(bytes || "");
  } catch {
    return "";
  }
}

let e2ePrintFailLeft = TPV_E2E_MODE ? Number(process.env.TPV_E2E_PRINT_FAIL_FIRST || 0) || 0 : 0;
contextBridge.exposeInMainWorld("TPV_PRINT", {
  listPrinters: () => {
    if (TPV_E2E_MODE) {
      return [{ name: "E2E Mock Printer", isDefault: true }];
    }
    return ipcRenderer.invoke("printers:list");
  },
  printTicket: ({ html, deviceName }) => {
    if (TPV_E2E_MODE) {
      // Pruebas: TPV_E2E_PRINT_FAIL_FIRST=N hace que las N primeras impresiones fallen como «No se pudo abrir la impresora».
      if (e2ePrintFailLeft > 0) {
        e2ePrintFailLeft--;
        return Promise.resolve({ ok: false, error: "No se pudo abrir la impresora", mocked: true, e2e: true });
      }
      pushE2EPrintJob({
        type: "ticket",
        deviceName: deviceName || "E2E Mock Printer",
        payload: { html: String(html || "") },
      });
      return Promise.resolve({ ok: true, mocked: true, e2e: true });
    }
    return ipcRenderer.invoke("ticket:print", { html, deviceName });
  },
  printRaw: ({ bytes, deviceName }) => {
    if (TPV_E2E_MODE) {
      pushE2EPrintJob({
        type: "raw",
        deviceName: deviceName || "E2E Mock Printer",
        payload: {
          bytesLength: Array.isArray(bytes)
            ? bytes.length
            : Buffer.isBuffer(bytes)
              ? bytes.length
              : 0,
          previewText: safeRawPreview(bytes),
        },
      });
      return Promise.resolve({ ok: true, mocked: true, e2e: true });
    }
    return ipcRenderer.invoke("ticket:printRaw", { bytes, deviceName });
  },
  repairPrintService: async () => {
    if (TPV_E2E_MODE) return { ok: true, step: "started", status: "Running", denied: false, mocked: true, e2e: true };
    return await ipcRenderer.invoke("printer:repairSpooler");
  },
  openCashDrawer: async (deviceName) => {
    if (TPV_E2E_MODE) {
      return { ok: true, mocked: true, e2e: true, deviceName };
    }
    return await ipcRenderer.invoke("tpv:openCashDrawer", { deviceName });
  },
  renderInvoicePdf: ({ html }) => {
    if (TPV_E2E_MODE) {
      return Promise.resolve({ ok: true, mocked: true, e2e: true, pdfBase64: "" });
    }
    return ipcRenderer.invoke("invoice:renderPdf", { html });
  },
});

contextBridge.exposeInMainWorld("TPV_APP", {
  getGuards: () => ipcRenderer.invoke("tpv:getGuards"),
  attemptQuit: () => ipcRenderer.invoke("tpv:attemptQuit"),
  emergencyRestart: () => ipcRenderer.invoke("tpv:emergencyRestart"),
  emergencyClose: () => ipcRenderer.invoke("tpv:emergencyClose"),
  setKioskMode: (enabled) => ipcRenderer.invoke("ui:setKioskMode", !!enabled),
  setCurrentUser: (payload) =>
    ipcRenderer.invoke("auth:setCurrentUser", payload),
});

contextBridge.exposeInMainWorld("TPV_UI", {
  onGuard: (cb) => ipcRenderer.on("tpv:guard", (_e, payload) => cb(payload)),
  onCustomerForceClosed: (cb) =>
    ipcRenderer.on("customer:forceClosed", () => cb()),
  onPowerResume: (cb) => ipcRenderer.on("power:resumed", () => cb()),
});

contextBridge.exposeInMainWorld("TPV_UI_MODE", {
  setKioskMode: (enabled) => ipcRenderer.invoke("ui:setKioskMode", enabled),
  setZoomOverride: (override) =>
    ipcRenderer.invoke("ui:setZoomOverride", override),
  getZoomInfo: () => ipcRenderer.invoke("ui:getZoomInfo"),
});

contextBridge.exposeInMainWorld("TPV_QUEUE", {
  enqueue: (item) => ipcRenderer.invoke("queue:enqueue", item),
  count: () => ipcRenderer.invoke("queue:count"),
  next: () => ipcRenderer.invoke("queue:next"),
  done: (id, remote) => ipcRenderer.invoke("queue:done", { id, remote }),
  error: (id, error) => ipcRenderer.invoke("queue:error", { id, error }),
  list: () => ipcRenderer.invoke("queue:list"), // ✅ NUEVO
});

contextBridge.exposeInMainWorld("TPV_SYS", {
  quit: () => ipcRenderer.invoke("app:quit"),
  getVersion: () => ipcRenderer.invoke("app:getVersion"),
});

// Diagnostico remoto: foto del equipo + envio a soporte (boton «Enviar diagnostico» de Opciones)
contextBridge.exposeInMainWorld("TPV_DIAG", {
  collect: () => ipcRenderer.invoke("diag:collect"),
  send: (extra) => ipcRenderer.invoke("diag:send", extra),
});

// Copiar opciones entre terminales: cuadros de «guardar»/«abrir» archivo de Windows (la validacion la hace el renderer)
contextBridge.exposeInMainWorld("TPV_OPTCOPY", {
  exportFile: (payload) => ipcRenderer.invoke("optcopy:export", payload),
  importFile: () => ipcRenderer.invoke("optcopy:import"),
});

contextBridge.exposeInMainWorld("TPV_UPDATER", {
  checkNow: () => ipcRenderer.invoke("updater:checkManual"),
  relaunchForUpdate: (reason) => ipcRenderer.invoke("updater:relaunchForUpdate", reason),
  getStartupNoInternetFlag: () =>
    ipcRenderer.invoke("updater:getStartupNoInternetFlag"),
  prefetchDownload: () => ipcRenderer.invoke("updater:prefetchDownload"),
  pauseBackgroundDownload: () =>
    ipcRenderer.invoke("updater:pauseBackgroundDownload"),
  resumeBackgroundDownload: () =>
    ipcRenderer.invoke("updater:resumeBackgroundDownload"),
  getBackgroundPrefetchStatus: () =>
    ipcRenderer.invoke("updater:getBackgroundPrefetchStatus"),
});

contextBridge.exposeInMainWorld("TPV_SETUP", {
  setupPosPrinter: (printerName) =>
    ipcRenderer.invoke("setup:posPrinter", { printerName }),
  testPosPrinter: (queueName) =>
    ipcRenderer.invoke("setup:testPosPrinter", { queueName }),
});

// Identificador estable del EQUIPO (hash corto del nombre del PC, nunca el nombre): la presencia de terminales lo usa para reconocer que dos sesiones
// son del mismo ordenador. `location.hostname` va siempre vacio en la version de escritorio (file://) y por eso el filtro de sesiones huerfanas
// nunca funcionaba (2026-11-25, aviso falso «Hay 2 TPV activos» en Lumi).
let TPV_HOST_ID = "";
try {
  TPV_HOST_ID = require("crypto").createHash("sha256").update(String(require("os").hostname() || "")).digest("hex").slice(0, 12);
} catch (_) {}

contextBridge.exposeInMainWorld("TPV_ENV", {
  hostId: TPV_HOST_ID,
  platform: process.platform, // "linux" / "win32"
  defaultApp: !!process.defaultApp,
  e2e: TPV_E2E_MODE,
  // Pruebas automaticas (E2E o TPV real lanzado por el arnes con TPV_RUN_BACKGROUND / TPV_MULTI_INSTANCE): los temporizadores largos de la
  // interfaz (p. ej. el panel «Opciones del ticket», 20 s) se acortan para no hacer esperar a las pruebas. Los usuarios nunca tienen estas variables.
  testRun: TPV_E2E_MODE || String(process.env.TPV_RUN_BACKGROUND || "") === "1" || String(process.env.TPV_MULTI_INSTANCE || "") === "1",
  mode: TPV_MODE,
  e2eApiBaseUrl: String(process.env.TPV_E2E_BASE_URL || "").trim(),
  e2eApiKey: String(process.env.TPV_E2E_API_KEY || "").trim(),
  e2eRequireOnline: String(process.env.TPV_E2E_REQUIRE_ONLINE || "") === "1",
  e2eAllowWrites: String(process.env.TPV_E2E_ALLOW_WRITES || "") === "1",
});

contextBridge.exposeInMainWorld("TPV_TEST", {
  isE2E: TPV_E2E_MODE,
  getPrintJobs: () => tpvE2EPrintJobs.slice(),
  clearPrintJobs: () => {
    tpvE2EPrintJobs.length = 0;
    return { ok: true };
  },
});

contextBridge.exposeInMainWorld("TPV_CFG", {
  get: (key) => ipcRenderer.invoke("cfg:get", key),
  set: (key, value) => ipcRenderer.invoke("cfg:set", key, value),
});

contextBridge.exposeInMainWorld("TPV_AUTH", {
  setCurrentUser: (user, isAdmin) =>
    ipcRenderer.invoke("auth:setCurrentUser", { user, isAdmin }),
});

contextBridge.exposeInMainWorld("TPV_BOOTSTRAP", {
  init: (payload) => {
    try {
      console.log("[BOOT payload]", {
        nick: payload?.nick,
        apiKeyLen: String(payload?.apiKey || "").length,
        baseUrl: payload?.baseUrl,
        idtpv: payload?.idtpv,
      });
    } catch {}
    return initTPVBootstrap(payload);
  },
});

contextBridge.exposeInMainWorld("TPV_AUTOSTART", {
  get: () => ipcRenderer.invoke("cfg:getAutostart"),
  set: (val) => ipcRenderer.invoke("cfg:setAutostart", !!val),
});

contextBridge.exposeInMainWorld("TPV_CUSTOMER", {
  setState: (state) => ipcRenderer.send("customer:setState", state),
});

contextBridge.exposeInMainWorld("TPV_CUSTOMER_CTRL", {
  getEnabled: () => ipcRenderer.invoke("customer:getEnabled"),
  setEnabled: (val) => ipcRenderer.invoke("customer:setEnabled", !!val),
  getTheme: () => ipcRenderer.invoke("customer:getTheme"),
  setTheme: (mode) => ipcRenderer.invoke("customer:setTheme", mode),
  listDisplays: () => ipcRenderer.invoke("customer:listDisplays"),
  setDisplayId: (id) => ipcRenderer.invoke("customer:setDisplayId", id),
  identifyDisplays: () => ipcRenderer.invoke("customer:identifyDisplays"),
});

contextBridge.exposeInMainWorld("TPV_CLIPBOARD", {
  readText: () => {
    try {
      return clipboard.readText() || "";
    } catch {
      return "";
    }
  },
});

contextBridge.exposeInMainWorld("TPV_SCALE", {
  listPorts: () => ipcRenderer.invoke("scale:listPorts"),
  getState: () => ipcRenderer.invoke("scale:getState"),
  connect: (config) => ipcRenderer.invoke("scale:connect", config),
  disconnect: () => ipcRenderer.invoke("scale:disconnect"),
  setEnabled: (enabled, config) =>
    ipcRenderer.invoke("scale:setEnabled", !!enabled, config || null),
  consumeWeight: () => ipcRenderer.invoke("scale:consumeWeight"),
  onState: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on("scale:state", handler);
    return () => ipcRenderer.removeListener("scale:state", handler);
  },
});

// Cashlogy — only what Recipok needs: connect, charge (amount in euros), disconnect.
// No backoffice / empty-machine call is exposed here, by design.
contextBridge.exposeInMainWorld("TPV_CASHLOGY", {
  getState: () => ipcRenderer.invoke("cashlogy:getState"),
  connect: (config) => ipcRenderer.invoke("cashlogy:connect", config),
  disconnect: () => ipcRenderer.invoke("cashlogy:disconnect"),
  setEnabled: (enabled, config) =>
    ipcRenderer.invoke("cashlogy:setEnabled", !!enabled, config || null),
  getMachineStatus: () => ipcRenderer.invoke("cashlogy:getMachineStatus"),
  charge: (amount, opts) => ipcRenderer.invoke("cashlogy:charge", amount, opts || null),
  // Devolucion en efectivo: el cajon entrega `amount` euros. Solo el importe, sin opciones.
  payout: (amount) => ipcRenderer.invoke("cashlogy:payout", amount),
  onState: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on("cashlogy:state", handler);
    return () => ipcRenderer.removeListener("cashlogy:state", handler);
  },
});
