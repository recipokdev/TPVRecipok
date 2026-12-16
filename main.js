// main.js
const { app, BrowserWindow, ipcMain, screen, shell, dialog } = require("electron");
const { autoUpdater } = require("electron-updater");
const { execFile, spawn } = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");
const crypto = require("crypto");
const { globalShortcut } = require("electron");
const https = require("https");
const dns = require("dns");
const { ScaleManager } = require("./js/tpv/scale/scale-manager");
// Red de seguridad de las instalaciones (vigilante PowerShell, instalador de reparacion, antivirus): ver install_watchdog.js
const installWatchdog = require("./install_watchdog");
// Apertura del cajon en Windows: cadena de programas auxiliares (diminuto + el de siempre): ver drawer_helpers.js
const drawerHelpers = require("./drawer_helpers");
const ticketRaster = require("./ticket_raster");
const printDiag = require("./print_diag");
// Diagnostico remoto (foto del equipo, boton «Enviar diagnostico», errores del proceso principal): ver diagnostics.js
const diagnostics = require("./diagnostics");
const { openDrawerViaHelpers } = drawerHelpers;
const { CashlogyManager } = require("./js/tpv/cashlogy/cashlogy-manager");

// Feedback real (pruebas de desarrollo, 2026-09-15): pararlo con Ctrl+C
// (npm start) mataba el proceso en seco, sin pasar por el cierre normal de
// Electron -- la ventana nunca llegaba a disparar su aviso de "me cierro"
// (ver el listener de beforeunload en renderer.js), asi que el servidor
// seguia pensando que este terminal seguia activo hasta que esa marca
// caducaba sola. Con esto, Ctrl+C/kill piden un cierre normal (app.quit())
// en vez de matar el proceso al instante, dando tiempo a ese aviso.
process.on("SIGINT", () => app.quit());
process.on("SIGTERM", () => app.quit());

let isRecreatingWindow = false;
let mainWin = null;
let splashWin = null;
let currentUser = { name: null, isAdmin: false };
let customerWin = null;
let customerCreating = false;
let lastCustomerState = null;
let allowCustomerClose = false;
let lastSecondInstanceUpdateCheckAt = 0;
let forceRelaunchForUpdate = false;
// Feedback de cliente real (incidencia con el TPV colgado a mitad de un
// cobro): el guard de cierre (caja abierta / aparcados pendientes) es
// correcto en el 99% de los casos, pero durante una incidencia de verdad
// (el programa deja de responder al cobrar) se convertia en un callejon sin
// salida -- no podian cobrar (por la incidencia) NI cerrar el programa para
// reiniciarlo (por el guard), ya que ambos requerian que el cobro
// funcionara. Este flag permite saltarse el guard sin tocar la caja ni los
// aparcados (que viven en el servidor, no en la ventana que se cierra) --
// ver tpv:emergencyRestart.
let forceEmergencyRestart = false;
const scaleManager = new ScaleManager();
const cashlogyManager = new CashlogyManager();
let scaleReconnectMonitorTimer = null;
let scaleReconnectInFlight = false;
let lastScaleReconnectAttemptAt = 0;
let cashlogyReconnectMonitorTimer = null;
let cashlogyReconnectInFlight = false;
let lastCashlogyReconnectAttemptAt = 0;
const IS_E2E = String(process.env.TPV_E2E || "") === "1";
const IS_E2E_BACKGROUND =
  IS_E2E && String(process.env.TPV_E2E_BACKGROUND || "") === "1";
// Igual que IS_E2E_BACKGROUND (ventana minimizada, sin robar el foco), pero
// para un arranque REAL (login/empresa/caja de verdad, sin bootstrap E2E
// sintetico) -- para poder probar cosas en la sesion real ya guardada sin
// que la ventana se ponga delante de lo que el usuario este haciendo.
const IS_REAL_BACKGROUND = String(process.env.TPV_RUN_BACKGROUND || "") === "1";
// Modo multi-instancia REAL (no E2E): permite abrir 2 instancias del TPV normal
// en el mismo PC (userData aislado) para probar a mano la sincronizacion entre
// TPV "espejo" contra demo, cobrando de verdad. NO activa E2E, asi que funciona
// como el programa normal (login, abrir caja, cobrar, imprimir...).
const IS_MULTI_INSTANCE =
  String(process.env.TPV_MULTI_INSTANCE || "") === "1";
// Etiqueta opcional para distinguir instancias en pruebas multi-TPV (2 ventanas).
const E2E_TEST_LABEL = String(process.env.TPV_TEST_LABEL || "").trim();

// Modo especial: proceso ligero e independiente que se lanza justo antes de
// autoUpdater.quitAndInstall() (ver spawnPostUpdateSplash) para tapar el
// hueco del instalador NSIS silencioso -- ahi Windows no da ningun progreso
// real (icono del escritorio en blanco un instante) porque el proceso normal
// de la app ya se ha cerrado para poder sobrescribir el .exe. Este proceso no
// hace NADA del arranque normal: solo muestra una ventana y espera a que la
// app real avise de que ya se ve (ver notifyPostUpdateSplashReady), asi que
// debe cortar aqui mismo, antes del bloqueo de instancia unica y de todo lo
// demas (top-level return: main.js es CommonJS, es valido).
const IS_POST_UPDATE_SPLASH = process.argv.includes("--post-update-splash");
if (IS_POST_UPDATE_SPLASH) {
  runPostUpdateSplashProcess();
  return;
}

// Las actualizaciones y la politica de actualizacion salen de repositorios PUBLICOS que solo contienen los
// instaladores y los JSON de politica (sin codigo fuente), para poder hacer privados los repositorios del codigo.
// Ver docs/migracion-repos-privados.md. Mantener en sintonia con "publish" en electron-builder.*.json y con
// build/channel-*.json.
const DEFAULT_UPDATE_POLICY_URLS = {
  stable:
    "https://raw.githubusercontent.com/recipokdev/TPVRecipok-Releases/main/build/update-policy.stable.json",
  beta: "https://raw.githubusercontent.com/recipokdev/TPVRecipok-Beta-Releases/main/build/update-policy.beta.json",
};

const GITHUB_UPDATE_REPOS = {
  stable: "recipokdev/TPVRecipok-Releases",
  beta: "recipokdev/TPVRecipok-Beta-Releases",
};

async function triggerUpdateCheckIfSafe(reason = "manual") {
  // 1 check/min para evitar martillazos
  if (Date.now() - lastSecondInstanceUpdateCheckAt < 60_000) return;
  lastSecondInstanceUpdateCheckAt = Date.now();

  try {
    // intenta un check “pre-caja” (respeta caja abierta)
    await runUpdateCheckOncePreCash();
    // y arranca reintentos si procede
    startPreCashUpdateRetries();
  } catch {}
}

function readChannel() {
  try {
    const p = resolveChannelConfigPath();
    const data = JSON.parse(fs.readFileSync(p, "utf8"));
    return data.channel === "beta" ? "beta" : "stable";
  } catch {
    return "stable";
  }
}

function readChannelConfig() {
  try {
    const p = resolveChannelConfigPath();
    const data = JSON.parse(fs.readFileSync(p, "utf8"));
    const channel = data.channel === "beta" ? "beta" : "stable";
    const updatePolicyUrl = String(data.updatePolicyUrl || "").trim();
    return { channel, updatePolicyUrl };
  } catch {
    return { channel: "stable", updatePolicyUrl: "" };
  }
}

function resolveChannelConfigPath() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "channel.json");
  }

  const forced = String(process.env.TPV_CHANNEL || "")
    .trim()
    .toLowerCase();
  if (forced === "beta" || forced === "stable") {
    return path.join(__dirname, "build", `channel-${forced}.json`);
  }

  let version = "";
  try {
    version = String(app.getVersion() || "")
      .trim()
      .toLowerCase();
  } catch {}

  const inferred = version.includes("-beta") ? "beta" : "stable";
  return path.join(__dirname, "build", `channel-${inferred}.json`);
}

function getChannelSafe() {
  try {
    return readChannel();
  } catch {
    return "stable";
  }
}

(function isolateUserDataPerChannel() {
  const isE2E = String(process.env.TPV_E2E || "") === "1";
  if (isE2E) {
    const forcedPath = String(process.env.TPV_E2E_USER_DATA || "").trim();
    if (forcedPath) {
      app.setPath("userData", forcedPath);
      return;
    }

    const oldPath = app.getPath("userData");
    app.setPath("userData", oldPath + "-e2e");
    return;
  }

  // Multi-instancia real: cada instancia usa su propio userData (aislado), para
  // poder abrir 2 TPV normales a la vez en el mismo PC sin pisarse.
  if (IS_MULTI_INSTANCE) {
    const forcedPath = String(process.env.TPV_USER_DATA || "").trim();
    if (forcedPath) {
      app.setPath("userData", forcedPath);
      return;
    }
    const oldPath = app.getPath("userData");
    app.setPath("userData", oldPath + "-multi");
    return;
  }

  const ch = getChannelSafe();
  if (ch !== "beta") return;
  const oldPath = app.getPath("userData");
  app.setPath("userData", oldPath + "-beta");
})();

// En E2E y en multi-instancia real permitimos varias instancias (pruebas
// multi-TPV: 2 ventanas en el mismo PC). En produccion normal se mantiene el
// bloqueo de instancia unica.
const gotTheLock =
  IS_E2E || IS_MULTI_INSTANCE ? true : app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on("second-instance", async () => {
    // Durante una instalacion se ignora, pero no para siempre: si lleva mas de 90 s algo se atasco.
    if (appIsInstallingUpdate && Date.now() - appInstallingSince < 90_000) return;
    if (appIsInstallingUpdate) logUpdateEventRemote("second-instance-while-install-stuck");

    if (mainWin && !mainWin.isDestroyed()) {
      if (!IS_E2E_BACKGROUND) {
        if (mainWin.isMinimized()) mainWin.restore();
        mainWin.show();
        mainWin.focus();
      }
    } else {
      createWindow();
    }
    // ✅ CLAVE: aunque ya exista instancia, chequear updates
    triggerUpdateCheckIfSafe("second-instance");
  });
}

function queueFilePath() {
  return path.join(app.getPath("userData"), "sync-queue.json");
}

function readQueue() {
  try {
    const p = queueFilePath();
    if (!fs.existsSync(p)) return [];
    return JSON.parse(fs.readFileSync(p, "utf8")) || [];
  } catch {
    return [];
  }
}

function writeQueue(items) {
  const p = queueFilePath();
  fs.writeFileSync(p, JSON.stringify(items, null, 2), "utf8");
}

function getWindowTitle() {
  const ch = readChannel(); // "beta" | "stable"
  const base = ch === "beta" ? "TPV Recipok (BETA)" : "TPV Recipok";
  // En pruebas multi-TPV (2 ventanas), sufijo para distinguir A/B.
  return E2E_TEST_LABEL ? `${base} — ${E2E_TEST_LABEL}` : base;
}

// --- Auto-reparacion de accesos directos (Windows, app instalada) ---
// El nombre del .exe cambio entre versiones (0.1.44 anadio executableName), asi
// que accesos directos antiguos pueden apuntar a un .exe inexistente ("no se
// encuentra el programa"). Al arrancar (y por tanto TRAS CADA ACTUALIZACION, que
// relanza la app) verificamos/reparamos el acceso directo del escritorio y del
// menu Inicio para que apunten al .exe ACTUAL.
function shortcutBaseName() {
  try {
    return readChannel() === "beta" ? "TPV Recipok (Beta)" : "TPV Recipok";
  } catch {
    return "TPV Recipok";
  }
}

function ensureOneShortcut(shortcutPath, exePath, { createIfMissing }) {
  try {
    const exists = fs.existsSync(shortcutPath);
    if (!exists && !createIfMissing) return;

    let ok = false;
    if (exists) {
      try {
        const d = shell.readShortcutLink(shortcutPath);
        const tgt = String(d?.target || "");
        ok =
          !!tgt &&
          path.normalize(tgt).toLowerCase() ===
            path.normalize(exePath).toLowerCase() &&
          fs.existsSync(tgt);
      } catch {
        ok = false;
      }
    }
    if (ok) return; // ya apunta al exe actual y valido

    shell.writeShortcutLink(shortcutPath, exists ? "replace" : "create", {
      target: exePath,
      cwd: path.dirname(exePath),
      description: "TPV Recipok",
      icon: exePath,
      iconIndex: 0,
    });
    console.log(
      `[shortcut] ${exists ? "reparado" : "creado"}: ${shortcutPath} -> ${exePath}`,
    );
    // Que quede constancia en el servidor: un acceso que hay que recrear/reparar suele ser consecuencia de una instalacion rara
    // (Ben_Trempat, 2026-11-18: el icono quedo como un cuadrado en blanco tras una instalacion que no se completo).
    try {
      logUpdater(`acceso directo ${exists ? "reparado" : "creado"}: ${shortcutPath}`);
      logUpdateEventRemote(exists ? "shortcut-repaired" : "shortcut-created", {
        where: /Start Menu/i.test(shortcutPath) ? "inicio" : "escritorio",
      });
    } catch (_) {}
  } catch (e) {
    console.warn("[shortcut] no se pudo verificar/reparar:", e?.message || e);
  }
}

function ensureAppShortcuts() {
  if (process.platform !== "win32") return;
  if (!app.isPackaged) return;
  // Instancias de prueba (TPV_MULTI_INSTANCE): nunca tocan los accesos directos del equipo.
  if (IS_MULTI_INSTANCE) return;
  try {
    const exePath = app.getPath("exe");
    if (!exePath || !fs.existsSync(exePath)) return; // sin exe no hay nada que hacer

    const name = shortcutBaseName();

    const desktop = app.getPath("desktop");
    if (desktop) {
      ensureOneShortcut(path.join(desktop, `${name}.lnk`), exePath, {
        createIfMissing: true,
      });
    }

    // Menu Inicio: salvavidas si el del escritorio muere.
    const startMenu = path.join(
      app.getPath("appData"),
      "Microsoft",
      "Windows",
      "Start Menu",
      "Programs",
      `${name}.lnk`,
    );
    ensureOneShortcut(startMenu, exePath, { createIfMissing: true });
  } catch (e) {
    console.warn("[shortcut] ensureAppShortcuts fallo:", e?.message || e);
  }
}

function lpPdf(deviceName, pdfPath) {
  return new Promise((resolve) => {
    if (!deviceName) return resolve({ ok: false, error: "Falta deviceName" });

    const p = spawn("lp", ["-d", deviceName, pdfPath], {
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stderr = "";
    p.stderr.on("data", (d) => (stderr += d.toString()));

    p.on("close", (code) => {
      if (code === 0) resolve({ ok: true });
      else
        resolve({ ok: false, error: (stderr || `lp exited ${code}`).trim() });
    });
  });
}

async function renderTicketPdf(html) {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { contextIsolation: true, sandbox: false },
  });

  const dataUrl = "data:text/html;charset=utf-8," + encodeURIComponent(html);
  await win.loadURL(dataUrl);

  // Importantísimo: respetar @page size del CSS
  const pdf = await win.webContents.printToPDF({
    printBackground: true,
    preferCSSPageSize: true,
  });

  const tmpDir = app.getPath("temp");
  const pdfPath = path.join(tmpDir, `tpv-ticket-${Date.now()}.pdf`);
  fs.writeFileSync(pdfPath, pdf);

  try {
    win.close();
  } catch (_) {}
  return pdfPath;
}

// Instalacion NUEVA = configuracion totalmente vacia AL EMPEZAR el arranque. Se decide aqui, lo primero de todo, y se guarda al momento: antes se decidia al crear la
// ventana, y para entonces las tareas de fondo (consulta del antivirus, del control de Windows) o una actualizacion en el primer arranque ya habian escrito en la
// configuracion, asi que una instalacion nueva ya no parecia nueva y arrancaba en kiosco (confiteriaochoa / Los_Remedios, 1-dic-2026: «Modo kiosk: sí → no»).
// Las instalaciones existentes (configuracion no vacia al empezar) no se tocan.
function applyFreshInstallDefaults() {
  if (IS_E2E) return;
  try {
    const cfg = readCfg();
    if (Object.keys(cfg).length === 0 && cfg.kioskMode === undefined) {
      writeCfg({ kioskMode: false, "ui.productTileColumns": -1 });
    }
  } catch {}
}

function isKioskMode() {
  // E2E (incluidas las pruebas manuales multi-TPV) nunca en kiosco, para poder
  // ver y colocar las ventanas lado a lado.
  if (IS_E2E) return false;
  try {
    const cfg = readCfg();
    // Instalacion NUEVA (sin ninguna configuracion guardada todavia): el kiosko arranca APAGADO
    // para poder instalar/configurar el TPV (drivers, wifi, impresora...) sin quedar atrapado en
    // pantalla completa siempre encima de todo. Se guarda explicito para que siga apagado en los
    // siguientes arranques (quien lo quiera lo activa en Opciones -> Pantalla). Las instalaciones
    // que ya tienen configuracion NO cambian (siguen con su valor, o con el de siempre: activo).
    if (cfg.kioskMode === undefined && Object.keys(cfg).length === 0) {
      try {
        // Productos por fila en automatico (sin hueco en blanco a la derecha): solo instalaciones nuevas (2026-12-01).
        writeCfg({ kioskMode: false, "ui.productTileColumns": -1 });
      } catch {}
      return false;
    }
    return cfg.kioskMode !== false; // instalaciones existentes: activo salvo que se desactive
  } catch {
    return true;
  }
}

// Kiosco en Windows: que la barra de tareas NUNCA se vea encima del TPV.
// En Windows la barra de tareas solo se oculta cuando una ventana a pantalla completa PASA A SER la ventana activa
// estando ya la barra cargada. Al encender el equipo el TPV arranca (inicio de Windows) antes de que cargue la barra:
// el TPV ya era la ventana activa, la barra aparece despues, encima, y Windows no vuelve a comprobarlo -> se veia la
// barra y se cortaba la parte de abajo del TPV (a mano se arreglaba con "Mostrar escritorio" + pulsar el TPV, que
// vuelve a activar la ventana). Aqui se repite esa reactivacion por codigo (ocultar y volver a mostrar la ventana con
// foco, ~0,3 s) cuando la barra de tareas aparece o cambian las pantallas, ademas de mantener la ventana por encima.
// Solo Windows y solo con el kiosco activo; se para al desactivar el kiosco.
let kioskGuardTimer = null;
let kioskGuardWin = null;
let kioskGuardStartedAt = 0;
let kioskGuardListeners = null;
let kioskGuardTaskbarSeen = false;
let kioskGuardCycling = false;
let kioskGuardDisplayTimer = null;

function raiseKioskWindow(win) {
  try {
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    if (win.isMinimized()) win.restore();
    win.setAlwaysOnTop(true, "screen-saver");
    if (!win.isFullScreen()) win.setFullScreen(true);
    win.moveTop();
  } catch (_) {}
}

// La barra de tareas existe si el area util de la pantalla es menor que la pantalla entera.
function kioskTaskbarPresent(win) {
  try {
    const d = screen.getDisplayMatching(win.getBounds());
    const b = d.bounds;
    const w = d.workArea;
    return w.width < b.width || w.height < b.height;
  } catch (_) {
    return false;
  }
}

// Equivale a "Mostrar escritorio" + pulsar el TPV: la ventana vuelve a ser la activa y Windows oculta la barra.
function reactivateKioskWindow(win) {
  if (kioskGuardCycling) return;
  if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized()) return;
  kioskGuardCycling = true;
  try {
    win.hide();
  } catch (_) {}
  setTimeout(() => {
    try {
      if (win && !win.isDestroyed()) {
        win.show();
        win.setAlwaysOnTop(true, "screen-saver");
        if (!win.isFullScreen()) win.setFullScreen(true);
        win.focus();
        win.moveTop();
      }
    } catch (_) {}
    kioskGuardCycling = false;
  }, 250);
}

function stopKioskTaskbarGuard() {
  if (kioskGuardTimer) clearTimeout(kioskGuardTimer);
  if (kioskGuardDisplayTimer) clearTimeout(kioskGuardDisplayTimer);
  kioskGuardTimer = null;
  kioskGuardDisplayTimer = null;
  if (kioskGuardWin && kioskGuardListeners) {
    try {
      if (!kioskGuardWin.isDestroyed()) kioskGuardWin.removeListener("blur", kioskGuardListeners.onBlur);
    } catch (_) {}
    try {
      screen.removeListener("display-metrics-changed", kioskGuardListeners.onDisplay);
      screen.removeListener("display-added", kioskGuardListeners.onDisplay);
      screen.removeListener("display-removed", kioskGuardListeners.onDisplay);
    } catch (_) {}
  }
  kioskGuardWin = null;
  kioskGuardListeners = null;
  kioskGuardTaskbarSeen = false;
}

function startKioskTaskbarGuard(win) {
  if (process.platform !== "win32") return;
  if (IS_E2E) return;
  stopKioskTaskbarGuard();
  if (!win || win.isDestroyed()) return;
  kioskGuardWin = win;
  kioskGuardStartedAt = Date.now();

  const tick = () => {
    if (!kioskGuardWin || kioskGuardWin !== win || win.isDestroyed()) return stopKioskTaskbarGuard();
    raiseKioskWindow(win);
    const present = kioskTaskbarPresent(win);
    if (!win.isVisible()) {
      // aun no se ha mostrado la ventana: esperar, para que la primera reactivacion cuente
    } else if (present && !kioskGuardTaskbarSeen) {
      // la barra acaba de aparecer (o ya estaba al arrancar): reactivar ahora y otra vez a los 4 s
      kioskGuardTaskbarSeen = true;
      reactivateKioskWindow(win);
      setTimeout(() => reactivateKioskWindow(win), 4000);
    } else if (!present) {
      kioskGuardTaskbarSeen = false;
    }
    const young = Date.now() - kioskGuardStartedAt < 3 * 60 * 1000;
    kioskGuardTimer = setTimeout(tick, young ? 2000 : 15000);
  };

  // Al perder el foco: solo subir la ventana (sin reactivar, para no entrar en bucle).
  const onBlur = () => setTimeout(() => raiseKioskWindow(win), 300);
  // Cambio de pantallas / area util (la barra aparece, Explorer se reinicia, monitor nuevo): reactivar.
  const onDisplay = () => {
    if (kioskGuardDisplayTimer) clearTimeout(kioskGuardDisplayTimer);
    kioskGuardDisplayTimer = setTimeout(() => {
      kioskGuardDisplayTimer = null;
      raiseKioskWindow(win);
      if (kioskTaskbarPresent(win)) reactivateKioskWindow(win);
    }, 800);
  };
  kioskGuardListeners = { onBlur, onDisplay };
  win.on("blur", onBlur);
  screen.on("display-metrics-changed", onDisplay);
  screen.on("display-added", onDisplay);
  screen.on("display-removed", onDisplay);
  win.once("closed", () => {
    if (kioskGuardWin === win) stopKioskTaskbarGuard();
  });

  tick();
}

function applyKioskMode(win, enabled) {
  if (!win || win.isDestroyed()) return;

  const isWin = process.platform === "win32";

  if (enabled) {
    win.setMenuBarVisibility(false);
    win.setAutoHideMenuBar(true);
    // En Windows el nivel "screen-saver" deja la ventana por encima de la barra de tareas.
    if (isWin) win.setAlwaysOnTop(true, "screen-saver");
    else win.setAlwaysOnTop(true);

    // ✅ Windows: NO usar setKiosk (da problemas al salir)
    if (!isWin) win.setKiosk(true);

    // fullscreen “real”
    win.setFullScreen(true);

    win.setResizable(false);
    win.setMinimizable(false);
    win.setMaximizable(false);

    // opcional (evita Alt+F4 fácil, pero no siempre conviene)
    // win.setClosable(false);

    startKioskTaskbarGuard(win);
  } else {
    stopKioskTaskbarGuard();
    // salir: primero quitar kiosk (solo linux/mac), luego fullscreen
    if (!isWin) win.setKiosk(false);

    win.setFullScreen(false);

    win.setAlwaysOnTop(false);
    // ✅ Mantener el menú oculto SIEMPRE
    win.setAutoHideMenuBar(true);
    win.setMenuBarVisibility(false);

    win.setResizable(true);
    win.setMinimizable(true);
    win.setMaximizable(true);

    // win.setClosable(true);

    // ✅ que no quede pequeña
    try {
      win.maximize();
    } catch (_) {}
    try {
      win.focus();
    } catch (_) {}
  }
}

// Auto-escalado de la interfaz segun la resolucion real de pantalla (real de
// cliente 2026-09-24): en una pantalla pequeña/de baja resolucion, el CSS en
// px fijos hace que todo (letra, botones, dialogs) ocupe proporcionalmente
// mas espacio del que cabe -- llego a dejar el boton "Entrar" del login
// fuera de la pantalla, sin ninguna forma de alcanzarlo (el propio dialog ya
// se arreglo aparte para que sea desplazable, ver .simple-dialog en
// styles.css; esto es la causa de fondo, no solo el sintoma puntual).
// 1366x768 es la resolucion de referencia: es donde ya empiezan a activarse
// los @media existentes en styles.css, o sea la que el CSS ya asume que
// "cabe bien". Nunca se AMPLIA por encima del 100% en pantallas grandes
// (dejaria todo mas gordo sin necesidad), y nunca se reduce por debajo del
// 70% (los botones tactiles dejarian de ser usables).
const AUTO_ZOOM_REFERENCE_WIDTH = 1366;
const AUTO_ZOOM_REFERENCE_HEIGHT = 768;
const AUTO_ZOOM_MIN = 0.7;
const AUTO_ZOOM_MAX = 1;
// Tope del ajuste MANUAL (Opciones). El automatico nunca amplia (no sabe el tamaño fisico de la pantalla: una de 1920x1080
// puede ser de 15" o de 24"), pero una sucursal con la pantalla pequeña y letra minuscula (Los Argentinos, 2026-11-17: "el
// texto es muuuy pequeño") puede subirlo a mano hasta 150%.
const MANUAL_ZOOM_MAX = 1.5;

function computeAutoZoomFactor() {
  try {
    const { width, height } = screen.getPrimaryDisplay().workAreaSize;
    if (!width || !height) return AUTO_ZOOM_MAX;

    const raw = Math.min(
      width / AUTO_ZOOM_REFERENCE_WIDTH,
      height / AUTO_ZOOM_REFERENCE_HEIGHT,
      AUTO_ZOOM_MAX,
    );

    // Redondeado a multiplos de 0.05 -- valores predecibles y faciles de
    // verificar, en vez de un decimal casi arbitrario segun el pixel exacto
    // de cada pantalla.
    const rounded = Math.round(raw * 20) / 20;
    return Math.min(AUTO_ZOOM_MAX, Math.max(AUTO_ZOOM_MIN, rounded));
  } catch {
    return AUTO_ZOOM_MAX;
  }
}

// cfg.uiZoomOverride: null/ausente = automatico (por defecto); un numero
// (0.7-1) = fijado a mano desde Opciones, ignora la resolucion detectada --
// red de seguridad por si el calculo automatico no acierta en algun equipo
// con una configuracion rara (pantalla pequeña de alta densidad, escalado de
// Windows ya aplicado, etc.). Mismo patron que isKioskMode() de arriba.
function resolveEffectiveZoomFactor() {
  try {
    const cfg = readCfg();
    const override = cfg.uiZoomOverride;
    if (typeof override === "number" && override > 0) {
      return Math.min(MANUAL_ZOOM_MAX, Math.max(AUTO_ZOOM_MIN, override));
    }
  } catch {}
  return computeAutoZoomFactor();
}

// Para mostrar en Opciones que pantalla detecta el TPV y que escala esta aplicando (asi se sabe la resolucion de cada sucursal).
function getZoomInfo() {
  let width = 0;
  let height = 0;
  let scaleFactor = 1;
  try {
    const d = screen.getPrimaryDisplay();
    width = d.workAreaSize.width;
    height = d.workAreaSize.height;
    scaleFactor = d.scaleFactor || 1;
  } catch {}
  return {
    width,
    height,
    windowsScale: scaleFactor,
    autoZoom: computeAutoZoomFactor(),
    effectiveZoom: resolveEffectiveZoomFactor(),
  };
}

function applyAutoZoom(win) {
  if (!win || win.isDestroyed()) return;
  try {
    win.webContents.setZoomFactor(resolveEffectiveZoomFactor());
  } catch (_) {}
}

// Salud de la ventana principal. Hasta ahora, si el motor de dibujo de la ventana se caia (o el equipo volvia de
// la suspension con la ventana mal), no quedaba ningun rastro ni se recuperaba solo: pantalla en blanco o sin
// contenido hasta que alguien reiniciaba el programa. Ahora queda en updater.log y en el servidor (eventos
// window-* / power-*), y si el motor de dibujo se cae se recarga la ventana (como mucho 2 veces en 10 minutos).
let windowRecoveries = [];

function installMainWindowHealthWatch(win) {
  const wc = win.webContents;

  wc.on("render-process-gone", (_e, details) => {
    const reason = String(details?.reason || "?");
    const exitCode = details?.exitCode ?? null;
    logUpdater("ventana principal: proceso de dibujo caido:", reason, "codigo", exitCode);
    logUpdateEventRemote("window-render-gone", { reason, exitCode });
    if (reason === "clean-exit" || appIsInstallingUpdate || win.isDestroyed()) return;

    const now = Date.now();
    windowRecoveries = windowRecoveries.filter((t) => now - t < 10 * 60 * 1000);
    if (windowRecoveries.length >= 2) {
      logUpdater("ventana principal: ya se recargo 2 veces en 10 min, no se recarga mas");
      return;
    }
    windowRecoveries.push(now);
    setTimeout(() => {
      try {
        if (!win.isDestroyed()) {
          logUpdater("ventana principal: recargando tras la caida");
          wc.reload();
        }
      } catch (_) {}
    }, 1000);
  });

  wc.on("did-fail-load", (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3 = carga cancelada a proposito
    logUpdater("ventana principal: fallo al cargar la pantalla:", code, desc);
    logUpdateEventRemote("window-load-failed", { code, desc: String(desc || "").slice(0, 80) });
  });

  win.on("unresponsive", () => {
    logUpdater("ventana principal: no responde");
    logUpdateEventRemote("window-unresponsive");
  });
  win.on("responsive", () => {
    logUpdater("ventana principal: vuelve a responder");
  });
}

// Suspension/reanudacion del equipo: un TPV que se queda abierto de un dia para otro "despierta" con la red aun
// sin conectar y datos viejos. Se deja constancia (local al momento; en el servidor unos segundos despues, cuando
// ya hay red) para poder relacionarlo con un problema al abrir por la manana.
let powerMonitorInstalled = false;
function installPowerWatch() {
  if (powerMonitorInstalled) return;
  powerMonitorInstalled = true;
  try {
    const { powerMonitor } = require("electron");
    let suspendedAt = 0;
    powerMonitor.on("suspend", () => {
      suspendedAt = Date.now();
      logUpdater("equipo: suspendido");
    });
    powerMonitor.on("resume", () => {
      const sleptMin = suspendedAt ? Math.round((Date.now() - suspendedAt) / 60000) : null;
      logUpdater("equipo: reanudado tras", sleptMin == null ? "?" : sleptMin, "min");
      try {
        if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send("power:resumed");
      } catch (_) {}
      setTimeout(() => logUpdateEventRemote("power-resume", { sleptMin }), 20000);
    });
  } catch (_) {}
}

// Tras una actualizacion el TPV lo abre el instalador, y Windows no le da el foco a una ventana abierta por otro
// proceso: en kiosco la barra de tareas se quedaba encima (se iba al hacer clic varias veces en el TPV). Se reafirma el
// primer plano unas cuantas veces justo despues de mostrar la ventana. No hace nada fuera del kiosco.
function nudgeKioskToForeground(win) {
  if (process.platform !== "win32") return;
  [0, 400, 1500, 4000].forEach((delay) => {
    setTimeout(() => {
      try {
        if (!win || win.isDestroyed() || !win.isVisible()) return;
        win.setAlwaysOnTop(true, "screen-saver");
        win.show();
        win.focus();
        win.moveTop();
        if (!win.isFullScreen()) win.setFullScreen(true);
      } catch (_) {}
    }, delay);
  });
}

function createWindow() {
  if (appIsInstallingUpdate) return;
  const isDev = !app.isPackaged;
  const e2eBackground = IS_E2E_BACKGROUND || IS_REAL_BACKGROUND;
  const kioskMode = isKioskMode();

  mainWin = new BrowserWindow({
    title: getWindowTitle(),
    frame: true,
    show: false,
    icon: path.join(__dirname, "assets", "icon.png"),
    webPreferences: {
      contextIsolation: true,
      preload: path.join(__dirname, "preload.js"),
      sandbox: false,
      devTools: isDev && !e2eBackground,
      // No frenar timers cuando la ventana no esta enfocada/visible: un TPV en
      // segundo plano debe seguir sincronizando aparcados (cada 10s) y su
      // contador de "ultimo sync" no debe congelarse. Importante en multi-TPV.
      backgroundThrottling: false,
    },
  });

  if (e2eBackground) {
    try {
      mainWin.setSkipTaskbar(false);
    } catch (_) {}
  }

  mainWin.setTitle(getWindowTitle());

  // ✅ Bloquear cierre con la X si hay caja abierta o tickets aparcados
  let allowMainClose = false;

  mainWin.on("close", async (e) => {
    // Si el cierre viene “permitido” (ej: app.quit controlado), dejamos pasar
    if (allowMainClose) return;

    // Cierre especial para actualización manual/programática, o para la
    // salida de emergencia (ver tpv:emergencyRestart).
    if (appIsInstallingUpdate || forceRelaunchForUpdate || forceEmergencyRestart) {
      allowMainClose = true;
      return;
    }

    // Si estás en pleno cambio de modo o recreando (por si vuelves a hacerlo)
    if (isRecreatingWindow) return;

    e.preventDefault();

    let guards = { cashOpen: false, parkedCount: 0 };
    try {
      guards = await mainWin.webContents.executeJavaScript(
        "window.__TPV_GUARDS__ && window.__TPV_GUARDS__()",
      );
      guards = guards || { cashOpen: false, parkedCount: 0 };
    } catch (_) {}

    if (guards.cashOpen) {
      mainWin.webContents.send("tpv:guard", {
        title: "Terminal abierta",
        text: "No puedes cerrar el programa hasta que cierres la caja.",
      });
      return;
    }

    if ((guards.parkedCount || 0) > 0 && !guards.allowCloseWithParked) {
      mainWin.webContents.send("tpv:guard", {
        title: "Tickets aparcados",
        text: "No puedes cerrar el programa hasta recuperar o eliminar los tickets aparcados.",
      });
      return;
    }

    // ✅ permitir cierre real
    allowMainClose = true;
    mainWin.close();
    destroyCustomerWindow();
  });

  // aplica el modo inicial
  applyKioskMode(mainWin, kioskMode);

  // Auto-escalado de la interfaz segun la resolucion real de pantalla (ver
  // computeAutoZoomFactor). En did-finish-load (no solo aqui, una vez) para
  // que sobreviva tambien a una recarga completa de la pagina, no solo al
  // arranque.
  mainWin.webContents.on("did-finish-load", () => applyAutoZoom(mainWin));
  installMainWindowHealthWatch(mainWin);

  // carga UI
  loadUI(mainWin);

  if (!app.isPackaged) {
    if (e2eBackground) {
      mainWin.webContents.openDevTools({ mode: "detach", activate: false });
    } else {
      mainWin.webContents.openDevTools({ mode: "right" }); // o "detach"
    }
  }

  mainWin.once("ready-to-show", () => {
    if (appIsInstallingUpdate) return;
    if (!mainWin || mainWin.isDestroyed()) return;

    if (e2eBackground) {
      try {
        if (typeof mainWin.showInactive === "function") {
          mainWin.showInactive();
        } else {
          mainWin.show();
        }
      } catch (_) {}

      try {
        mainWin.minimize();
      } catch (_) {}

      notifyPostUpdateSplashReady(); // modo segundo plano (pruebas): tambien avisa de que ya se ve
      return;
    }

    mainWin.show();
    notifyPostUpdateSplashReady();
    if (kioskMode) nudgeKioskToForeground(mainWin);
    // si NO es kiosk, maximiza al arrancar
    if (!kioskMode) {
      try {
        mainWin.maximize();
      } catch (_) {}
    }
  });
}

let preCashUpdateTimer = null;
let preCashUpdateRunning = false;
let manualUpdateCheckRunning = false;

// Descarga en 2º plano mientras el TPV sigue en uso (ver
// runBackgroundPrefetchDownload) -- nunca instala sola, solo deja el
// instalador ya descargado y validado para que "Actualizar" sea casi
// instantaneo. `backgroundPrefetchPaused` se activa/desactiva desde
// renderer.js justo antes/despues de la peticion real a FacturaScripts de un
// cobro, para no competir con ella por ancho de banda en conexiones malas.
let backgroundPrefetchRunning = false;
let backgroundPrefetchPaused = false;
let backgroundPrefetchPercent = 0;
let backgroundUpdateReadyVersion = "";

async function isCashOpenSafe() {
  if (!mainWin || mainWin.isDestroyed()) return false;
  try {
    const guards = await mainWin.webContents.executeJavaScript(
      "window.__TPV_GUARDS__ && window.__TPV_GUARDS__()",
      true,
    );
    return !!guards?.cashOpen;
  } catch {
    return false;
  }
}

async function runUpdateCheckOncePreCash() {
  // evita solapes
  if (preCashUpdateRunning) return { ok: false, reason: "busy" };
  preCashUpdateRunning = true;

  try {
    // si ya hay caja, no tocar
    if (await isCashOpenSafe()) return { ok: false, reason: "cashOpen" };

    // listeners locales SOLO para este intento
    autoUpdater.removeAllListeners();

    const channel = readChannel();
    const policy = await loadUpdatePolicy(channel);
    const currentVersion = app.getVersion();

    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowPrerelease = channel === "beta";
    autoUpdater.allowDowngrade = shouldAllowDowngrade(policy, currentVersion);

    return await new Promise((resolve) => {
      let finished = false;
      const done = (r) => {
        if (finished) return;
        finished = true;
        try {
          autoUpdater.removeAllListeners();
        } catch {}
        resolve(r);
      };

      autoUpdater.once("error", (err) => {
        done({
          ok: false,
          reason: "error",
          error: err?.message || String(err),
        });
      });

      autoUpdater.once("update-not-available", () => {
        done({ ok: true, updated: false });
      });

      autoUpdater.once("update-available", (info) => {
        const targetVersion = String(info?.version || "").trim();
        if (isTargetVersionBlocked(policy, targetVersion)) {
          logUpdater(
            `[POLICY] blocked update pre-cash: ${currentVersion} -> ${targetVersion}`,
          );
          return done({
            ok: true,
            updated: false,
            blockedByPolicy: true,
            targetVersion,
          });
        }

        try {
          autoUpdater.downloadUpdate();
        } catch (err) {
          done({
            ok: false,
            reason: "download-throw",
            error: err?.message || String(err),
          });
        }
      });

      autoUpdater.once("update-downloaded", async () => {
        // última comprobación: si alguien abrió caja justo ahora, NO instalar
        const cashOpen = await isCashOpenSafe();
        if (cashOpen)
          return done({ ok: false, reason: "cashOpenedDuringDownload" });

        // instalar (tu comportamiento actual)
        try {
          logUpdater("instalando (pre-caja):", JSON.stringify({ ...describeInstallContext(), ...describeInstallExtras() }));
          spawnPostUpdateSplash();
          quitAndInstallWhenSplashVisible();
        } catch {}
        done({ ok: true, updated: true, installing: true });
      });

      try {
        autoUpdater.checkForUpdates();
      } catch (e) {
        done({ ok: false, reason: "throw", error: e?.message || String(e) });
      }
    });
  } finally {
    preCashUpdateRunning = false;
  }
}

async function runManualUpdateAvailabilityCheck() {
  if (!app.isPackaged) {
    const channel = readChannel();
    const policy = await loadUpdatePolicy(channel);
    const currentVersion = app.getVersion();
    const probe = await fetchLatestGithubReleaseVersion(channel);

    if (!probe.ok) {
      return {
        ok: false,
        devMode: true,
        updateAvailable: false,
        reason: "dev-probe-failed",
        message: `No se pudo consultar GitHub (${probe.error || "error desconocido"}).`,
      };
    }

    const targetVersion = String(probe.version || "").trim();
    const isNewer =
      compareVersionsSemverLoose(targetVersion, currentVersion) > 0;
    const blockedByPolicy = isTargetVersionBlocked(policy, targetVersion);
    const wouldDownload = isNewer && !blockedByPolicy;

    const message = blockedByPolicy
      ? `Simulación npm start: GitHub tiene ${targetVersion}, pero está bloqueada por policy.`
      : wouldDownload
        ? `Simulación npm start: Detectada ${targetVersion}. En app instalada se descargaría e instalaría al reiniciar.`
        : `Simulación npm start: Estás al día (${currentVersion}).`;

    return {
      ok: true,
      devMode: true,
      updateAvailable: wouldDownload,
      blockedByPolicy,
      currentVersion,
      targetVersion,
      wouldDownload,
      githubRepo: probe.repo,
      githubTag: probe.tag,
      message,
    };
  }

  if (manualUpdateCheckRunning || preCashUpdateRunning) {
    return { ok: false, reason: "busy", message: "Comprobación en curso." };
  }

  manualUpdateCheckRunning = true;
  try {
    autoUpdater.removeAllListeners();

    const channel = readChannel();
    const policy = await loadUpdatePolicy(channel);
    const currentVersion = app.getVersion();

    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowPrerelease = channel === "beta";
    autoUpdater.allowDowngrade = shouldAllowDowngrade(policy, currentVersion);

    return await new Promise((resolve) => {
      let finished = false;
      const done = (payload) => {
        if (finished) return;
        finished = true;
        try {
          autoUpdater.removeAllListeners();
        } catch {}
        resolve(payload);
      };

      autoUpdater.once("error", (err) => {
        done({
          ok: false,
          reason: "error",
          message: err?.message || String(err),
        });
      });

      autoUpdater.once("update-not-available", () => {
        done({
          ok: true,
          updateAvailable: false,
          currentVersion,
          message: "Estás en la versión más reciente.",
        });
      });

      autoUpdater.once("update-available", (info) => {
        const targetVersion = String(info?.version || "").trim();
        if (isTargetVersionBlocked(policy, targetVersion)) {
          return done({
            ok: true,
            updateAvailable: false,
            blockedByPolicy: true,
            targetVersion,
            message: `La versión ${targetVersion || "nueva"} está bloqueada por política.`,
          });
        }

        done({
          ok: true,
          updateAvailable: true,
          currentVersion,
          targetVersion,
          message: "Nueva versión encontrada.",
        });
      });

      try {
        autoUpdater.checkForUpdates();
      } catch (err) {
        done({
          ok: false,
          reason: "throw",
          message: err?.message || String(err),
        });
      }

      setTimeout(() => {
        done({
          ok: false,
          reason: "timeout",
          message: "No se pudo comprobar actualización a tiempo.",
        });
      }, 25000);
    });
  } finally {
    manualUpdateCheckRunning = false;
  }
}

function startPreCashUpdateRetries() {
  // seguridad
  stopPreCashUpdateRetries();

  const maxMinutes = 12; // límite total de reintentos
  const everyMs = 45 * 1000; // cada 45s
  const startedAt = Date.now();

  preCashUpdateTimer = setInterval(async () => {
    // corta por tiempo
    if (Date.now() - startedAt > maxMinutes * 60 * 1000) {
      stopPreCashUpdateRetries();
      return;
    }

    // si ya hay caja abierta, parar
    const cashOpen = await isCashOpenSafe();
    if (cashOpen) {
      stopPreCashUpdateRetries();
      return;
    }

    // intenta check
    await runUpdateCheckOncePreCash();
  }, everyMs);
}

function stopPreCashUpdateRetries() {
  if (preCashUpdateTimer) clearInterval(preCashUpdateTimer);
  preCashUpdateTimer = null;
}

function pauseBackgroundPrefetch() {
  backgroundPrefetchPaused = true;
}

function resumeBackgroundPrefetch() {
  backgroundPrefetchPaused = false;
}

// Tras terminar de descargar en 2º plano, vuelve a preguntar si esa version
// sigue siendo la ultima -- por si se publico una version mas nueva mientras
// bajaba (electron-updater no lo detecta solo a mitad de una descarga ya en
// marcha). Fail-open: si esta comprobacion falla, no bloqueamos dar la
// descarga por buena solo por esto.
async function isDownloadedVersionStillLatest(downloadedVersion) {
  try {
    autoUpdater.removeAllListeners();
    const result = await new Promise((resolve) => {
      let finished = false;
      const done = (r) => {
        if (finished) return;
        finished = true;
        try {
          autoUpdater.removeAllListeners();
        } catch {}
        resolve(r);
      };

      autoUpdater.once("update-not-available", () => done(true));
      autoUpdater.once("update-available", (info) => {
        const v = String(info?.version || "").trim();
        done(!v || v === downloadedVersion);
      });
      autoUpdater.once("error", () => done(true));

      try {
        autoUpdater.checkForUpdates();
      } catch {
        done(true);
      }

      setTimeout(() => done(true), 15000);
    });
    return result;
  } catch {
    return true;
  }
}

// Descarga (nunca instala) una actualizacion disponible mientras el TPV
// sigue en uso -- para que pulsar "Actualizar" mas tarde, o el siguiente
// arranque, sea casi instantaneo en vez de tener que bajar el instalador
// entero (~140MB) con la app ya cerrada. Comparte el mismo singleton
// `autoUpdater` que runUpdateCheckOncePreCash/runManualUpdateAvailabilityCheck/
// runAutoUpdateGate -- por eso respeta sus mismas banderas de "ocupado"
// (solo puede haber un listener activo sobre autoUpdater a la vez).
async function runBackgroundPrefetchDownload() {
  if (!app.isPackaged) return { ok: false, reason: "dev-mode" };
  if (backgroundPrefetchPaused) return { ok: false, reason: "paused" };
  if (
    backgroundPrefetchRunning ||
    preCashUpdateRunning ||
    manualUpdateCheckRunning ||
    appIsInstallingUpdate
  ) {
    return { ok: false, reason: "busy" };
  }

  backgroundPrefetchRunning = true;
  backgroundPrefetchPercent = 0;

  try {
    autoUpdater.removeAllListeners();
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;

    const channel = readChannel();
    autoUpdater.allowPrerelease = channel === "beta";
    try {
      delete autoUpdater.channel;
    } catch {}

    const policy = await loadUpdatePolicy(channel);
    const currentVersion = app.getVersion();
    autoUpdater.allowDowngrade = shouldAllowDowngrade(policy, currentVersion);

    logUpdateEventRemote("prefetch-start");

    const result = await new Promise((resolve) => {
      let finished = false;
      const done = (r) => {
        if (finished) return;
        finished = true;
        try {
          autoUpdater.removeAllListeners();
        } catch {}
        resolve(r);
      };

      const onProgress = (p) => {
        backgroundPrefetchPercent =
          typeof p?.percent === "number"
            ? p.percent
            : backgroundPrefetchPercent;
      };

      autoUpdater.once("error", (err) => {
        logUpdateEventRemote("prefetch-error", {
          message: err?.message || String(err),
        });
        done({ ok: false, reason: "error" });
      });

      autoUpdater.once("update-not-available", () => {
        done({ ok: true, updateAvailable: false });
      });

      autoUpdater.once("update-available", (info) => {
        const targetVersion = String(info?.version || "").trim();
        if (isTargetVersionBlocked(policy, targetVersion)) {
          return done({
            ok: true,
            updateAvailable: false,
            blockedByPolicy: true,
          });
        }

        // Ya la tenemos descargada y validada de un ciclo anterior: nada que
        // hacer, seguimos "listos" tal cual.
        if (targetVersion && targetVersion === backgroundUpdateReadyVersion) {
          return done({
            ok: true,
            downloaded: true,
            alreadyReady: true,
            targetVersion,
          });
        }

        logUpdateEventRemote("prefetch-download-start", { targetVersion });
        try {
          autoUpdater.downloadUpdate();
        } catch {
          done({ ok: false, reason: "download-throw" });
        }
      });

      autoUpdater.on("download-progress", onProgress);

      autoUpdater.once("update-downloaded", (info) => {
        done({
          ok: true,
          downloaded: true,
          targetVersion: String(info?.version || "").trim(),
        });
      });

      try {
        autoUpdater.checkForUpdates();
      } catch {
        done({ ok: false, reason: "throw" });
      }
    });

    if (result?.downloaded && !result.alreadyReady) {
      // Puede que, mientras bajaba, se haya publicado una version mas nueva
      // -- no lo sabriamos hasta volver a preguntar.
      const stillLatest = await isDownloadedVersionStillLatest(
        result.targetVersion,
      );

      if (stillLatest) {
        backgroundUpdateReadyVersion = result.targetVersion;
        backgroundPrefetchPercent = 100;
        logUpdateEventRemote("prefetch-ready", {
          targetVersion: result.targetVersion,
        });
      } else {
        backgroundUpdateReadyVersion = "";
        logUpdateEventRemote("prefetch-superseded", {
          targetVersion: result.targetVersion,
        });
        backgroundPrefetchRunning = false;
        return runBackgroundPrefetchDownload();
      }
    }

    return result;
  } finally {
    backgroundPrefetchRunning = false;
  }
}

function createSplashWindow() {
  splashWin = new BrowserWindow({
    width: 520,
    height: 310,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    closable: true, // ✅ que el código pueda cerrarlo
    skipTaskbar: true, // ✅ no aparece en la barra
    show: false,
    alwaysOnTop: true,
    center: true,
    backgroundColor: "#111827",
    icon: path.join(__dirname, "assets", "icon.png"),
    webPreferences: {
      contextIsolation: true,
      sandbox: false,
    },
  });

  splashWin.removeMenu();
  let allowSplashClose = false;

  splashWin.on("close", (e) => {
    if (!allowSplashClose) e.preventDefault();
  });

  // guarda el flag a nivel global
  splashWin.__allowClose = () => {
    allowSplashClose = true;
  };

  // HTML inline sencillo con barra de progreso
  const html = `
  <!doctype html>
  <html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>TPV Recipok</title>
    <style>
      body{
        margin:0;
        font-family: Arial, Helvetica, sans-serif;
        background:#111827;
        color:#e5e7eb;
        display:flex;
        align-items:center;
        justify-content:center;
        height:100vh;
      }
      .box{
        width: 86%;
      }
      .title{
        font-size: 18px;
        font-weight: 700;
        margin-bottom: 10px;
      }
      .status{
        font-size: 14px;
        opacity: 0.9;
        margin-bottom: 16px;
        min-height: 18px;
      }
      .bar{
        width:100%;
        height:14px;
        background:#1f2937;
        border-radius:999px;
        overflow:hidden;
        border:1px solid rgba(255,255,255,0.08);
      }
      .fill{
        height:100%;
        width:0%;
        background:#22c55e;
        border-radius:999px;
        transition: width .2s ease;
      }
      .pct{
        margin-top: 10px;
        font-size: 13px;
        opacity: 0.85;
      }
      .hint{
        margin-top: 14px;
        font-size: 12px;
        opacity: 0.6;
      }
      .enter{
        display:none;
        margin-top: 14px;
        padding: 9px 20px;
        font-size: 14px;
        font-weight: 700;
        color:#052e16;
        background:#22c55e;
        border:0;
        border-radius:10px;
        cursor:pointer;
      }
      .enter:disabled{ opacity:.6; cursor:default; }
    </style>
  </head>
  <body>
    <div class="box">
      <div class="title">TPV Recipok</div>
      <div class="status" id="status">Buscando actualizaciones...</div>
      <div class="bar"><div class="fill" id="fill"></div></div>
      <div class="pct" id="pct">0%</div>
      <div class="hint">No cierres esta ventana.</div>
      <button class="enter" id="enter" type="button">Entrar ahora</button>

      <script>
        const enterBtn = document.getElementById("enter");
        // El proceso principal lee este indicador (la ventanita no tiene canal propio hacia el).
        enterBtn.addEventListener("click", () => {
          window.__enterNow = true;
          enterBtn.disabled = true;
          enterBtn.textContent = "Abriendo…";
        });
        const set = (text, percent, showEnter) => {
          const s = document.getElementById("status");
          const f = document.getElementById("fill");
          const p = document.getElementById("pct");
          if (typeof text === "string") s.textContent = text;
          if (typeof percent === "number") {
            const clamped = Math.max(0, Math.min(100, percent));
            f.style.width = clamped + "%";
            p.textContent = clamped.toFixed(0) + "%";
          }
          if (typeof showEnter === "boolean") {
            enterBtn.style.display = showEnter ? "inline-block" : "none";
          }
        };

        // Recibimos mensajes desde el proceso principal
        window.addEventListener("message", (ev) => {
          if (!ev || !ev.data) return;
          const { text, percent, showEnter } = ev.data;
          set(text, percent, showEnter);
        });
      </script>
    </div>
  </body>
  </html>
  `;

  const dataUrl = "data:text/html;charset=utf-8," + encodeURIComponent(html);
  splashWin.loadURL(dataUrl);

  splashWin.once("ready-to-show", () => {
    splashWin.show();
  });

  return splashWin;
}

function splashSet(text, percent, showEnter) {
  if (!splashWin || splashWin.isDestroyed()) return;
  splashWin.webContents
    .executeJavaScript(
      `window.postMessage(${JSON.stringify({ text, percent, showEnter })}, "*");`,
    )
    .catch(() => {});
}

// true si la persona ha pulsado "Entrar ahora" en la ventanita de arranque.
async function splashEnterRequested() {
  if (!splashWin || splashWin.isDestroyed()) return false;
  try {
    return !!(await splashWin.webContents.executeJavaScript("window.__enterNow === true"));
  } catch {
    return false;
  }
}

function closeSplash() {
  if (splashWin && !splashWin.isDestroyed()) {
    try {
      // permite cerrar desde código
      if (typeof splashWin.__allowClose === "function")
        splashWin.__allowClose();
      splashWin.destroy(); // 👈 cierre forzado (no se queda pegado)
    } catch (_) {}
  }
  splashWin = null;
}

// ===== Splash de "instalando" (hueco del instalador NSIS silencioso) =====
// Ver nota junto a IS_POST_UPDATE_SPLASH mas arriba. Solo tiene sentido en
// Windows: es el unico caso donde quitAndInstall cierra la app, lanza un
// instalador SILENCIOSO (sin ninguna ventana propia) y vuelve a abrir la app
// sola, dejando un hueco sin ningun indicador visual.
function postUpdateSplashMarkerPath() {
  return path.join(app.getPath("temp"), "tpv-recipok-post-update-ready.flag");
}

// La ventanita (otro proceso de Electron, tarda 1-3 s en arrancar) escribe esto en cuanto ya se ve. El TPV espera a
// verlo antes de llamar a quitAndInstall: antes cerraba a los 400-600 ms y el escritorio quedaba vacio hasta que la
// ventanita aparecia (Sergi, 2026-11-05: "hay un momento durante la actualizacion que no aparece nada").
function postUpdateSplashShownPath() {
  return path.join(app.getPath("temp"), "tpv-recipok-post-update-shown.flag");
}

function quitAndInstallWhenSplashVisible(maxWaitMs = 6000) {
  const startedAt = Date.now();
  const tick = () => {
    let shown = false;
    try {
      shown = fs.existsSync(postUpdateSplashShownPath());
    } catch (_) {}
    const elapsed = Date.now() - startedAt;
    if (shown || elapsed >= maxWaitMs || process.platform !== "win32") {
      logUpdater(
        shown
          ? `ventanita de instalando visible tras ${elapsed} ms: se cierra el TPV e instala`
          : `ventanita de instalando sin confirmar tras ${elapsed} ms: se instala igualmente`,
      );
      try {
        autoUpdater.quitAndInstall(true, true);
      } catch (e) {
        logUpdater(`quitAndInstall fallo: ${e?.message || e}`);
      }
      return;
    }
    setTimeout(tick, 100);
  };
  setTimeout(tick, 300);
}

// ===== Red de seguridad de la instalacion (ver install_watchdog.js) =====
// Caso real (Ben_Trempat, 2026-11-18): el instalador silencioso quito la version vieja y no llego a poner la nueva; el equipo se quedo SIN
// programa (icono en blanco, ni en el buscador de aplicaciones) y, al no haber programa, nada podia avisar ni arreglarlo. Antes de instalar:
//  1) copia del instalador fuera de la carpeta que electron-updater vacia;
//  2) vigilante PowerShell independiente que ARREGLA EL FALLO EN SILENCIO: si la version nueva no se ve (detecta el fallo en segundos, no en
//     minutos), lo cuenta al servidor, reabre el programa o reinstala (hasta 3 veces, con pausas, quitando antes los restos que bloquean).
//     Solo si nada funciona deja a la vista el icono «REPARAR TPV Recipok» (y reapunta el icono en blanco) y abre el instalador con ventanas.
//     El icono REPARAR se quita solo en cuanto la version nueva se ve.
const REPAIR_SHORTCUT_NAME = "REPARAR TPV Recipok.lnk";

// Ganchos SOLO para la prueba tools/tests/run-install-safetynet.js (no existen en uso normal): TPV_TEST_INSTALL_SAFETYNET deja correr esto
// aunque sea instancia de prueba, TPV_TEST_DESKTOP_DIR evita tocar el escritorio real y TPV_TEST_WATCHDOG_TIMES acorta los tiempos.
const SAFETYNET_TEST_HOOKS = String(process.env.TPV_TEST_INSTALL_SAFETYNET || "") === "1";

function installSafetyNetDisabled() {
  if (process.platform !== "win32" || !app.isPackaged) return true;
  return (IS_E2E || IS_MULTI_INSTANCE) && !SAFETYNET_TEST_HOOKS;
}

function repairShortcutPath() {
  return path.join(SAFETYNET_TEST_HOOKS && process.env.TPV_TEST_DESKTOP_DIR ? process.env.TPV_TEST_DESKTOP_DIR : app.getPath("desktop"), REPAIR_SHORTCUT_NAME);
}

// Con el vigilante en marcha el icono REPARAR NO se pone a la vista: la persona no debe enterarse de nada si el vigilante lo arregla solo
// (lo crea el propio vigilante si agota los reintentos). Solo lo crea el TPV si no se ha podido lanzar el vigilante.
function createRepairIcon(target) {
  try {
    shell.writeShortcutLink(repairShortcutPath(), "create", {
      target,
      cwd: path.dirname(target),
      description: "Reinstalar el TPV Recipok (usar solo si el TPV no abre)",
      icon: target,
      iconIndex: 0,
    });
  } catch (e) {
    logUpdater(`no se pudo crear el icono REPARAR: ${e?.message || e}`);
  }
}

function startInstallSafetyNet() {
  if (installSafetyNetDisabled()) return; // nunca en pruebas ni en desarrollo
  try {
    const cacheDir = installWatchdog.getUpdaterCacheDir(process.resourcesPath);
    const pending = installWatchdog.findPendingInstaller(cacheDir);
    const keep = pending ? installWatchdog.keepRepairInstaller(cacheDir, pending) : { ok: false, error: "sin-instalador-descargado" };
    logUpdater(
      `red de seguridad: instalador ${pending ? path.basename(pending) : "?"}, copia de reparacion ${keep.ok ? `${keep.method} ${keep.sizeMb} MB` : `NO (${keep.error})`}`,
    );
    const { baseUrl } = getCompanyFromCfgForMain();
    const { url, apiKey } = readTpvSyncConfig();
    const wd = installWatchdog.startInstallWatchdog({
      cacheDir,
      exePath: process.execPath,
      installerPath: pending,
      repairInstallerPath: keep.ok ? keep.path : "",
      markerFile: postUpdateSplashMarkerPath(),
      logFile: updaterLogFile(),
      fromVersion: app.getVersion(),
      targetVersion: installWatchdog.versionFromInstallerName(pending),
      url,
      apiKey,
      slug: getSlugFromBaseUrl(baseUrl),
      shortcutName: `${shortcutBaseName()}.lnk`,
      repairShortcutName: REPAIR_SHORTCUT_NAME,
      ...(SAFETYNET_TEST_HOOKS
        ? { desktopDir: process.env.TPV_TEST_DESKTOP_DIR, noDialog: true, ...JSON.parse(process.env.TPV_TEST_WATCHDOG_TIMES || "{}") }
        : {}),
    });
    logUpdater(wd.ok ? `vigilante de instalacion lanzado (pid ${wd.pid})` : `vigilante de instalacion NO lanzado: ${wd.error}`);
    if (!wd.ok) {
      logUpdateEventRemote("install-watchdog-unavailable", { error: wd.error });
      // Sin vigilante no hay quien arregle un fallo: aqui si se deja ya el icono REPARAR a la vista, como unica red de seguridad.
      if (keep.ok) createRepairIcon(keep.path);
    }
  } catch (e) {
    logUpdater(`red de seguridad de la instalacion fallo: ${e?.message || e}`);
  }
}

// La version nueva ya se ve: la instalacion salio bien, el icono REPARAR y la copia del instalador sobran.
function cleanupInstallSafetyNetAfterReady() {
  if (installSafetyNetDisabled()) return;
  try {
    fs.rmSync(repairShortcutPath(), { force: true });
  } catch (_) {}
  try {
    installWatchdog.removeRepairInstaller(installWatchdog.getUpdaterCacheDir(process.resourcesPath));
  } catch (_) {}
}

// Llamar justo antes de quitAndInstall(): lanza un proceso independiente
// (mismo ejecutable, con un flag especial) que sobrevive a que esta app se
// cierre, y que se queda mostrando "Instalando..." hasta que la nueva version
// avise de que ya se ve (o hasta un tope de seguridad).
function spawnPostUpdateSplash() {
  // Se anota que se lanza una instalacion: en el siguiente arranque se comprueba si de verdad se aplico.
  try {
    let target = "";
    try {
      const pend = installWatchdog.findPendingInstaller(installWatchdog.getUpdaterCacheDir(process.resourcesPath));
      target = pend ? installWatchdog.versionFromInstallerName(pend) : "";
    } catch {}
    writeCfg({ pendingInstall: { from: app.getVersion(), at: Date.now(), target } });
  } catch {}
  if (process.platform !== "win32") return;
  try {
    try {
      fs.unlinkSync(postUpdateSplashMarkerPath());
    } catch (_) {}
    try {
      fs.unlinkSync(postUpdateSplashShownPath());
    } catch (_) {}

    // Red de seguridad FUERA de la app (vigilante + instalador de reparacion + icono REPARAR): ver startInstallSafetyNet.
    startInstallSafetyNet();

    // La ventanita usa su propia carpeta de datos: se le pasa la ruta del registro real.
    const logArg = `--updater-log=${updaterLogFile()}`;
    const args = app.isPackaged
      ? ["--post-update-splash", logArg]
      : [app.getAppPath(), "--post-update-splash", logArg];
    logUpdater("lanzando ventanita de instalando y llamando a quitAndInstall");

    const child = spawn(process.execPath, args, {
      detached: true,
      stdio: "ignore",
    });
    child.unref();
  } catch (e) {
    logUpdater(
      `No se pudo lanzar la ventana de "instalando": ${e?.message || e}`,
    );
  }
}

// Freno por fallo de instalacion (2026-11-25, sabor_100x100): Windows bloqueaba el instalador nuevo ("Una directiva de Control de
// aplicaciones bloqueo este archivo") y el TPV, que reintenta la instalacion en CADA arranque, enseno 4 veces seguidas la pantalla de
// "Instalando..." (9 minutos) en plena cena. Tras un fallo se sigue trabajando con la version actual y NO se reintenta esa misma version
// en el arranque hasta pasadas unas horas (el bloqueo de reputacion de Windows suele levantarse solo; el 23-nov le paso lo mismo y a los
// ~10 min se instalo bien). Otra version distinta, o pasado el plazo, se intenta con normalidad.
const INSTALL_FAILURE_COOLDOWN_MS = 3 * 60 * 60 * 1000;
function isInstallCooldownActive(targetVersion) {
  try {
    const f = readCfg().installFailure;
    if (!f || typeof f !== "object") return false;
    if (String(f.from || "") !== app.getVersion()) return false; // ya es otra version instalada: no aplica
    const ft = String(f.target || "").trim();
    const tv = String(targetVersion || "").trim();
    if (ft && tv && ft !== tv) return false; // otra version distinta: se intenta
    const age = Date.now() - Number(f.at || 0);
    return age >= 0 && age < INSTALL_FAILURE_COOLDOWN_MS;
  } catch {
    return false;
  }
}

// Primer arranque tras lanzar una instalacion (ver spawnPostUpdateSplash): si la version cambio, se aplico; si sigue
// siendo la misma, la instalacion fallo en silencio (instalador SILENCIOSO, sin ningun aviso) y el cajero solo ve que
// "el TPV desaparece y no vuelve". Solo observacional: deja constancia en el servidor, no cambia nada.
function verifyPreviousInstallOutcome() {
  try {
    const pending = readCfg().pendingInstall;
    if (!pending || typeof pending !== "object") return;
    writeCfg({ pendingInstall: null });
    const secs = Math.round((Date.now() - Number(pending.at || Date.now())) / 1000);
    const from = String(pending.from || "");
    if (from && from !== app.getVersion()) {
      logUpdater(`instalacion anterior APLICADA: ${from} -> ${app.getVersion()} (${secs}s hasta volver a abrir)`);
      if (readCfg().installFailure) writeCfg({ installFailure: null });
      logUpdateEventRemote("update-install-ok", { fromVersion: from, secondsToReopen: secs });
    } else {
      logUpdater(`instalacion anterior NO APLICADA: sigue en ${app.getVersion()} (${secs}s desde el intento)`);
      writeCfg({ installFailure: { from, target: String(pending.target || ""), at: Date.now() } });
      logUpdateEventRemote("update-install-not-applied", {
        fromVersion: from,
        secondsSinceAttempt: secs,
        logTail: readUpdaterLogTail(20),
      });
    }
  } catch {}
}

// Llamar en cuanto la ventana principal de una nueva version ya se muestra
// (ver mainWin.show() en createWindow): si hay un splash de instalacion
// esperando, esto es su señal para cerrarse.
function notifyPostUpdateSplashReady() {
  try {
    fs.writeFileSync(postUpdateSplashMarkerPath(), String(Date.now()));
  } catch (_) {}
  cleanupInstallSafetyNetAfterReady();
}

// Cuerpo completo del proceso "--post-update-splash": no hace nada del
// arranque normal (sin instancia unica, sin login, sin auto-update...), solo
// una ventanita que espera a que aparezca el marcador de "ya se ve la app
// real" (o un tope de 30s por si algo falla) y luego se cierra sola.
function runPostUpdateSplashProcess() {
  // Perfil de Chromium propio y separado del de la app real: este proceso
  // nunca pide el bloqueo de instancia unica (requestSingleInstanceLock), y
  // ademas al usar su propia carpeta de userData no puede llegar a compartir
  // ningun candado/fichero de sesion con el perfil real -- la nueva version
  // real, cuando arranque, no debe encontrarse NADA que le haga pensar que ya
  // hay una instancia corriendo.
  try {
    app.setPath(
      "userData",
      path.join(app.getPath("temp"), "tpv-recipok-post-update-splash"),
    );
  } catch (_) {}

  app.whenReady().then(() => {
    const win = new BrowserWindow({
      width: 420,
      height: 220,
      frame: false,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      closable: false,
      // Sin skipTaskbar: si el usuario pone otra ventana delante (no es
      // alwaysOnTop, ver mas abajo), necesita algun sitio desde donde
      // recuperarla -- sin icono en la barra de tareas se quedaria sin forma
      // de volver a verla salvo minimizando todo.
      show: false,
      // Sin alwaysOnTop: aparece delante al crearse (como cualquier ventana
      // nueva), pero no se impone sobre lo que el usuario haga despues en
      // otras ventanas mientras dura la instalacion.
      center: true,
      backgroundColor: "#111827",
      icon: path.join(__dirname, "assets", "icon.png"),
      webPreferences: {
        contextIsolation: true,
        sandbox: false,
      },
    });

    win.removeMenu();

    const html = `
    <!doctype html>
    <html lang="es">
    <head>
      <meta charset="UTF-8" />
      <title>TPV Recipok</title>
      <style>
        body{
          margin:0;
          font-family: Arial, Helvetica, sans-serif;
          background:#111827;
          color:#e5e7eb;
          display:flex;
          align-items:center;
          justify-content:center;
          height:100vh;
        }
        .box{ width: 84%; text-align:center; }
        .title{ font-size: 17px; font-weight: 700; margin-bottom: 14px; }
        .bar{
          width:100%;
          height:10px;
          background:#1f2937;
          border-radius:999px;
          overflow:hidden;
          border:1px solid rgba(255,255,255,0.08);
          position:relative;
        }
        .bar .fill{
          position:absolute;
          top:0; left:-40%;
          height:100%;
          width:40%;
          background:#22c55e;
          border-radius:999px;
          animation: slide 1.1s ease-in-out infinite;
        }
        @keyframes slide{
          0% { left: -40%; }
          100% { left: 100%; }
        }
        .hint{ margin-top: 16px; font-size: 12px; opacity: 0.65; }
      </style>
    </head>
    <body>
      <div class="box">
        <div class="title">Instalando TPV Recipok...</div>
        <div class="bar"><div class="fill"></div></div>
        <div class="hint">No apagues el ordenador. Esto tarda solo unos segundos.</div>
      </div>
    </body>
    </html>
    `;

    win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
    win.once("ready-to-show", () => {
      win.show();
      try {
        fs.writeFileSync(postUpdateSplashShownPath(), String(Date.now()));
      } catch (_) {}
    });

    const markerPath = postUpdateSplashMarkerPath();
    const POLL_MS = 300;
    // Una instalacion lenta (disco/antivirus) puede pasar de los 30 s: si la ventanita desaparecia antes, el cajero
    // veia el escritorio vacio, creia que "el TPV no abre" y lo volvia a lanzar en mitad de la instalacion.
    const SLOW_MS = 30000;
    const MAX_WAIT_MS = 180000;
    const FAIL_SHOW_MS = 25000;
    const startedAt = Date.now();
    let slowShown = false;
    let failUntil = 0;
    const logArg = process.argv.find((a) => a.startsWith("--updater-log="));
    const splashLog = (msg) => {
      if (logArg) appendUpdaterLogFile(logArg.slice("--updater-log=".length), `${new Date().toISOString()} [ventanita] ${msg}`);
    };
    splashLog("abierta, esperando a que la nueva version se vea");
    const setSplashText = (title, hint) => {
      try {
        win.webContents.executeJavaScript(
          `document.querySelector('.title').textContent = ${JSON.stringify(title)};` +
            `document.querySelector('.hint').textContent = ${JSON.stringify(hint)};`,
        );
      } catch (_) {}
    };

    const timer = setInterval(() => {
      let ready = false;
      try {
        ready = fs.existsSync(markerPath);
      } catch (_) {}

      const elapsed = Date.now() - startedAt;
      if (!ready && !slowShown && elapsed >= SLOW_MS) {
        slowShown = true;
        splashLog("30 s sin que la nueva version se vea: la instalacion tarda mas de lo normal");
        setSplashText(
          "Instalando TPV Recipok...",
          "Está tardando más de lo normal. No abras el TPV otra vez: se abrirá solo cuando termine.",
        );
      }
      if (!ready && elapsed < MAX_WAIT_MS) return;
      if (!ready && !failUntil) {
        failUntil = Date.now() + FAIL_SHOW_MS;
        splashLog("180 s sin que la nueva version se vea: se da por no terminada");
        setSplashText(
          "No se ha podido terminar la actualización",
          "Abre el TPV con su icono. Si no se abre, reinicia el ordenador. Si sigue sin funcionar, llama a soporte.",
        );
        return;
      }
      if (!ready && Date.now() < failUntil) return;

      if (ready) splashLog(`la nueva version se ve tras ${Math.round(elapsed / 1000)} s: instalacion correcta`);
      clearInterval(timer);
      try {
        fs.unlinkSync(markerPath);
      } catch (_) {}
      try {
        win.destroy();
      } catch (_) {}
      app.quit();
    }, POLL_MS);
  });
}

// Registro local de actualizaciones: <carpeta de datos>/updater.log (rota a updater.log.old pasados ~400 KB).
// Lo escriben el propio TPV, electron-updater (descarga, comprobacion de integridad, lanzamiento del instalador) y la
// ventanita de "instalando", que sobrevive al cierre del TPV. Asi, si una instalacion falla en silencio (el instalador
// NSIS no tiene ventana ni log propio), queda al menos todo lo que pasa ANTES y el resultado en el siguiente arranque.
const UPDATER_LOG_MAX_BYTES = 400 * 1024;

function updaterLogFile() {
  return path.join(app.getPath("userData"), "updater.log");
}

function appendUpdaterLogFile(file, text) {
  try {
    try {
      if (fs.statSync(file).size > UPDATER_LOG_MAX_BYTES) fs.renameSync(file, file + ".old");
    } catch (_) {}
    fs.appendFileSync(file, text + "\n");
  } catch (_) {}
}

function logUpdater(...args) {
  let version = "?";
  try {
    version = app.getVersion();
  } catch (_) {}
  appendUpdaterLogFile(
    updaterLogFile(),
    `${new Date().toISOString()} [v${version}] ${args.map((a) => String(a)).join(" ")}`,
  );
}

// electron-updater escribia solo en consola (que en un TPV instalado nadie ve): se redirige al fichero.
function installUpdaterFileLogger() {
  const write = (level) => (m) =>
    logUpdater(`[electron-updater:${level}]`, typeof m === "string" ? m : (m && (m.stack || m.message)) || JSON.stringify(m));
  autoUpdater.logger = { info: write("info"), warn: write("warn"), error: write("error"), debug: () => {} };
}

// Ultimas lineas del registro, para adjuntarlas al evento remoto cuando una instalacion no se aplico
// (el servidor recorta cada texto a 240 caracteres y cada lista a 25 elementos).
function readUpdaterLogTail(lines = 20) {
  try {
    const all = fs.readFileSync(updaterLogFile(), "utf8").split(/\r?\n/).filter(Boolean);
    return all.slice(-lines).map((l) => l.slice(0, 230));
  } catch (_) {
    return [];
  }
}

// Datos utiles para entender por que una instalacion pudo fallar (espacio libre, ruta, cuanto lleva abierto el TPV).
function describeInstallContext() {
  let free = "?";
  try {
    const st = fs.statfsSync(app.getPath("temp"));
    free = `${Math.round((st.bavail * st.bsize) / 1048576)} MB`;
  } catch (_) {}
  return { freeTempMb: free, uptimeMin: Math.round(process.uptime() / 60), exe: process.execPath };
}

// ===== Diagnostico remoto (2026-11-19): foto del equipo, boton «Enviar diagnostico» y errores del proceso principal =====
// Ver diagnostics.js (limites del servidor y privacidad). Nada de esto toca ventas ni datos de clientes.
// Contadores del cajon DESDE EL ARRANQUE del TPV (en memoria): salen en la foto, asi no hace falta un aviso por cada apertura buena.
const drawerStats = { ok: 0, fail: 0, lastVia: "", lastMs: 0, lastOkAt: 0, lastFailAt: 0, lastStatus: "" };
function drawerStatsText() {
  if (!drawerStats.ok && !drawerStats.fail) return "";
  const hhmm = (t) => (t ? new Date(t).toTimeString().slice(0, 5) : "-");
  return `ok ${drawerStats.ok} (ult ${hhmm(drawerStats.lastOkAt)}) · fallos ${drawerStats.fail} (ult ${hhmm(drawerStats.lastFailAt)}) · via ${drawerStats.lastVia || "?"} ${drawerStats.lastMs}ms · impresora ${drawerStats.lastStatus || "?"}`;
}

function assetsDirForDiag() {
  return app.isPackaged ? path.join(process.resourcesPath, "assets") : path.join(__dirname, "assets");
}

// Driver, puerto y estado de cada cola de impresion de Windows (Get-Printer). Solo lectura; si no se puede consultar devuelve [].
function listWindowsPrinterDetails() {
  if (process.platform !== "win32") return Promise.resolve([]);
  return new Promise((resolve) => {
    const script =
      "$ErrorActionPreference='SilentlyContinue';" +
      "Get-Printer | Select-Object Name,DriverName,PortName,@{n='Status';e={[string]$_.PrinterStatus}},WorkOffline | ConvertTo-Json -Compress";
    try {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
        { timeout: 9000, windowsHide: true, maxBuffer: 1024 * 1024 },
        (err, stdout) => {
          try {
            if (err) return resolve([]);
            let j = JSON.parse(String(stdout || "").trim() || "[]");
            if (!Array.isArray(j)) j = [j];
            resolve(
              j
                .filter((x) => x && x.Name)
                .map((x) => ({ name: String(x.Name), driver: String(x.DriverName || ""), port: String(x.PortName || ""), status: String(x.Status || ""), offline: x.WorkOffline === true })),
            );
          } catch (_) {
            resolve([]);
          }
        },
      );
    } catch (_) {
      resolve([]);
    }
  });
}

// Componentes del equipo para la foto (ver diagnostics.describeHardware). Solo lectura; cada consulta tiene su tiempo maximo y si falla queda en «?».
function execText(file, args, timeoutMs) {
  return new Promise((resolve) => {
    try {
      execFile(file, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 256 * 1024 }, (err, stdout) => resolve(err ? "" : String(stdout || "")));
    } catch (_) {
      resolve("");
    }
  });
}
// full=false (boton «Enviar diagnostico», lo espera una persona): solo lo rapido (procesador, aceleracion, memoria del TPV) y, si ya se consultaron
// en una foto automatica, la grafica, el disco y la energia de entonces. full=true (foto automatica): todo, con PowerShell y GPU (hasta ~6 s).
let hardwareInfoCache = null;
async function collectHardwareInfo(full = true) {
  const out = hardwareInfoCache && !full ? { ...hardwareInfoCache } : {};
  try {
    const c = os.cpus() || [];
    out.cpuModel = c[0] && c[0].model;
    out.cpus = c.length;
    out.mhz = c[0] && c[0].speed;
  } catch (_) {}
  try {
    out.hwAccel = app.isHardwareAccelerationEnabled();
  } catch (_) {}
  try {
    const m = app.getAppMetrics() || [];
    out.procs = m.length;
    out.appMemMb = m.reduce((a, p) => a + Number((p.memory && p.memory.workingSetSize) || 0), 0) / 1024;
  } catch (_) {}
  if (!full) return out;
  const gpuP = (async () => {
    try {
      const info = await Promise.race([app.getGPUInfo("basic"), new Promise((r) => setTimeout(() => r(null), 2500))]);
      const d = info && Array.isArray(info.gpuDevice) ? info.gpuDevice.find((x) => x.active) || info.gpuDevice[0] : null;
      if (d) out.gpu = String(d.deviceString || "").trim() || `${Number(d.vendorId || 0).toString(16)}:${Number(d.deviceId || 0).toString(16)}`;
    } catch (_) {}
  })();
  const diskP = (async () => {
    if (process.platform !== "win32") return;
    const t = await execText(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command",
        "$ErrorActionPreference='SilentlyContinue';Get-PhysicalDisk | ForEach-Object { '{0} {1} {2}GB {3}' -f $_.MediaType,$_.BusType,[math]::Round($_.Size/1GB),$_.HealthStatus }"],
      6000,
    );
    const lines = t.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    if (lines.length) out.disks = lines.slice(0, 2).join(" + ");
  })();
  const powerP = (async () => {
    if (process.platform !== "win32") return;
    const t = await execText("powercfg.exe", ["/getactivescheme"], 3000);
    const m = /\(([^)]+)\)\s*$/.exec(t.trim());
    if (m) out.power = m[1];
  })();
  await Promise.all([gpuP, diskP, powerP]);
  hardwareInfoCache = { gpu: out.gpu, disks: out.disks, power: out.power };
  return out;
}

async function collectDiagSnapshot(reason) {
  let printers = [];
  try {
    if (mainWin && !mainWin.isDestroyed()) {
      const list = await Promise.race([
        mainWin.webContents.getPrintersAsync(),
        new Promise((r) => setTimeout(() => r([]), 3000)),
      ]);
      printers = (list || []).map((p) => ({ name: p.name, state: diagnostics.decodePrinterStatus(p.status) }));
    }
  } catch (_) {}
  let printerDetails = [];
  try {
    printerDetails = await listWindowsPrinterDetails();
  } catch (_) {}
  let diskFree = NaN;
  let tempFree = NaN;
  try {
    const st = fs.statfsSync(path.parse(process.execPath).root || "C:\\");
    diskFree = st.bavail * st.bsize;
  } catch (_) {}
  try {
    const st = fs.statfsSync(app.getPath("temp"));
    tempFree = st.bavail * st.bsize;
  } catch (_) {}
  let displays = [];
  try {
    displays = screen.getAllDisplays().map((d) => ({ w: d.size.width, h: d.size.height, scale: d.scaleFactor }));
  } catch (_) {}
  let av = null;
  try {
    const a = readCfg().avProducts;
    if (a && Array.isArray(a.list)) av = a.list;
  } catch (_) {}
  let kiosk = false;
  try { kiosk = !!isKioskMode(); } catch (_) {}
  return diagnostics.buildSnapshot({
    reason,
    appVersion: app.getVersion(),
    electron: process.versions.electron,
    hw: await collectHardwareInfo(reason !== "manual"),
    drawer: drawerStatsText(),
    os: `${os.release()} ${os.arch()}`,
    uptimeSec: os.uptime(),
    totalMem: os.totalmem(),
    freeMem: os.freemem(),
    diskFree,
    tempFree,
    displays,
    kiosk,
    av,
    smartAppControl: readSmartAppControlStateCached() || "?",
    printers,
    printerDetails,
    helpers: diagnostics.describeHelperFiles(assetsDirForDiag(), ["open-drawer-lite.exe", "open-drawer.exe", "raw-print.exe"]),
    installDir: path.dirname(process.execPath),
    locale: app.getLocale(),
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
}

// Foto automatica: una vez por semana y al cambiar de version (no en pruebas ni en desarrollo).
function maybeSendDiagSnapshot(reason = "arranque") {
  try {
    if (!app.isPackaged || IS_E2E || IS_MULTI_INSTANCE) return;
    const prev = readCfg().diagSnapshot;
    if (!diagnostics.shouldSendSnapshot(prev, Date.now(), app.getVersion())) return;
    collectDiagSnapshot(reason)
      .then(async (snap) => {
        // Solo se da por enviada si el servidor la recibio: un TPV que arranca sin internet debe reintentarlo en el siguiente arranque.
        const res = await postUpdateEvent("diag-snapshot", snap, 9000);
        if (res && res.ok) writeCfg({ diagSnapshot: { at: Date.now(), version: app.getVersion() } });
      })
      .catch(() => {});
  } catch (_) {}
}

ipcMain.handle("diag:collect", async () => {
  try {
    return { ok: true, snapshot: await collectDiagSnapshot("manual"), log: diagnostics.tailLines(updaterLogFile(), 20) };
  } catch (e) {
    return { ok: false, reason: String((e && e.message) || e).slice(0, 120) };
  }
});

// Boton «Enviar diagnostico a soporte»: la foto + las ultimas lineas del registro del actualizador + los ultimos avisos del TPV.
ipcMain.handle("diag:send", async (_event, extra) => {
  try {
    const snap = await collectDiagSnapshot("manual");
    const events = (Array.isArray(extra?.events) ? extra.events : [])
      .slice(-10)
      .map((l) => diagnostics.clip(diagnostics.sanitizeText(l), 230));
    const res = await postUpdateEvent(
      "diag-report",
      { ...snap, log: diagnostics.tailLines(updaterLogFile(), 18), events },
      9000,
    );
    return res;
  } catch (e) {
    return { ok: false, reason: String((e && e.message) || e).slice(0, 120) };
  }
});

// ===== Copiar opciones entre terminales (paso 9) =====
// Solo lee/escribe el archivo que elige la persona en el cuadro de Windows; la validacion de lo que contiene la hace el renderer.
const OPTIONS_COPY_MAX_BYTES = 200 * 1024;
ipcMain.handle("optcopy:export", async (event, payload) => {
  try {
    const win = BrowserWindow.fromWebContents(event.sender) || undefined;
    const stamp = new Date().toISOString().slice(0, 10);
    const res = await dialog.showSaveDialog(win, {
      title: "Exportar opciones del TPV",
      defaultPath: path.join(app.getPath("documents"), `opciones-tpv-${stamp}.json`),
      filters: [{ name: "Opciones del TPV", extensions: ["json"] }],
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    const text = JSON.stringify(payload, null, 2);
    if (text.length > OPTIONS_COPY_MAX_BYTES) return { ok: false, reason: "demasiado-grande" };
    fs.writeFileSync(res.filePath, text, "utf8");
    return { ok: true, path: res.filePath };
  } catch (e) {
    return { ok: false, reason: String((e && e.message) || e).slice(0, 120) };
  }
});

ipcMain.handle("optcopy:import", async (event) => {
  try {
    const win = BrowserWindow.fromWebContents(event.sender) || undefined;
    const res = await dialog.showOpenDialog(win, {
      title: "Importar opciones del TPV",
      defaultPath: app.getPath("documents"),
      properties: ["openFile"],
      filters: [{ name: "Opciones del TPV", extensions: ["json"] }],
    });
    if (res.canceled || !res.filePaths?.[0]) return { ok: false, canceled: true };
    const file = res.filePaths[0];
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > OPTIONS_COPY_MAX_BYTES) return { ok: false, reason: "archivo-no-valido" };
    let data;
    try {
      data = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (_) {
      return { ok: false, reason: "no-es-json" };
    }
    return { ok: true, data, name: path.basename(file) };
  } catch (e) {
    return { ok: false, reason: String((e && e.message) || e).slice(0, 120) };
  }
});

// Errores del proceso principal: SOLO se observan (el monitor no cambia lo que hace Electron al fallar) y se avisa con limite de frecuencia.
const mainErrorThrottle = diagnostics.makeThrottle(5, 10 * 60 * 1000);
const mainErrorDayThrottle = diagnostics.makeThrottle(10, 24 * 3600 * 1000); // y como mucho 10 al dia
try {
  process.on("uncaughtExceptionMonitor", (err, origin) => {
    try {
      const info = diagnostics.summarizeError(err, origin);
      logUpdater(`ERROR proceso principal (${info.origin}): ${info.name}: ${info.message}`);
      if (mainErrorThrottle() && mainErrorDayThrottle()) logUpdateEventRemote("main-error", info);
    } catch (_) {}
  });
} catch (_) {}

// Datos extra para el aviso de "instalando": con ellos se ve si un fallo coincide con un antivirus, con una version de Windows
// o con quien pidio la actualizacion (arranque, oferta de cierre de caja/reanudar/inactividad o boton «Actualizar»).
// Todo sale de cache o de cosas baratas: nunca debe retrasar el momento de instalar.
function describeInstallExtras() {
  const out = {};
  try {
    out.os = `${os.release()} ${os.arch()}`;
    out.installDir = path.dirname(process.execPath);
  } catch (_) {}
  try {
    const sac = readSmartAppControlStateCached();
    if (sac) out.smartAppControl = sac;
  } catch (_) {}
  try {
    const av = readCfg().avProducts;
    if (av && Array.isArray(av.list)) out.av = av.list.join(" | ").slice(0, 160) || "ninguno-registrado";
  } catch (_) {}
  try {
    const rr = readCfg().relaunchReason;
    if (rr && Date.now() - Number(rr.at || 0) < 10 * 60 * 1000) out.trigger = String(rr.reason || "").slice(0, 40);
  } catch (_) {}
  if (!out.trigger) out.trigger = "arranque";
  try {
    const cacheDir = installWatchdog.getUpdaterCacheDir(process.resourcesPath);
    const inst = installWatchdog.findPendingInstaller(cacheDir);
    if (inst) {
      out.installerFile = path.basename(inst);
      out.installerMb = Math.round(fs.statSync(inst).size / 1048576);
    }
  } catch (_) {}
  return out;
}

// Estado del Control inteligente de aplicaciones de Windows 11 (Smart App Control; 25-nov-2026 bloqueaba el instalador en Sabor por no
// estar firmado). Solo LECTURA de una clave del registro, en segundo plano y en cada arranque (no retrasa nada); se guarda en la
// configuracion para el aviso "instalando" y la foto de diagnostico. Valores: activo | evaluacion | desactivado | no-disponible.
function refreshSmartAppControlStateInBackground() {
  if (process.platform !== "win32" || !app.isPackaged || IS_E2E || IS_MULTI_INSTANCE) return;
  try {
    execFile(
      "reg.exe",
      ["query", "HKLM\\SYSTEM\\CurrentControlSet\\Control\\CI\\Policy", "/v", "VerifiedAndReputablePolicyState"],
      { windowsHide: true, timeout: 5000 },
      (err, stdout) => {
        try {
          writeCfg({ sacState: { state: diagnostics.parseSmartAppControlState(String(stdout || "")), at: Date.now() } });
        } catch (_) {}
      },
    );
  } catch (_) {}
}

function readSmartAppControlStateCached() {
  try {
    const st = readCfg().sacState;
    return st && typeof st.state === "string" ? st.state : "";
  } catch (_) {
    return "";
  }
}

// Los antivirus instalados casi nunca cambian: se consulta en segundo plano una vez por semana y se guarda en la configuracion.
function refreshAntivirusCacheInBackground() {
  if (process.platform !== "win32" || !app.isPackaged || IS_E2E || IS_MULTI_INSTANCE) return;
  try {
    const cur = readCfg().avProducts;
    if (cur && Number(cur.at) && Date.now() - Number(cur.at) < 7 * 24 * 3600 * 1000) return;
  } catch (_) {}
  setTimeout(() => {
    installWatchdog
      .queryAntivirus()
      .then((list) => {
        try { writeCfg({ avProducts: { list, at: Date.now() } }); } catch (_) {}
      })
      .catch(() => {});
  }, 45000);
}


// Mismas credenciales que usa renderer.js (TPV_SYNC_API_URL/tpvApiKey en
// config.js), leidas aqui a mano porque main.js (proceso Node) no tiene
// "window" -- config.js solo declara globals de navegador.
function readTpvSyncConfig() {
  try {
    const raw = fs.readFileSync(path.join(__dirname, "config.js"), "utf8");
    const urlMatch = raw.match(/tpvSyncApiUrl:\s*"([^"]+)"/);
    const keyMatch = raw.match(/tpvApiKey:\s*"([^"]+)"/);
    return {
      url:
        (urlMatch && urlMatch[1]) ||
        "https://plus.recipok.com/tpv/api/index.php",
      apiKey: (keyMatch && keyMatch[1]) || "",
    };
  } catch {
    return { url: "https://plus.recipok.com/tpv/api/index.php", apiKey: "" };
  }
}

// Mismo patron que getCurrentSlugForReservations() en renderer.js.
function getSlugFromBaseUrl(baseUrl) {
  const m = String(baseUrl || "").match(
    /plus\.recipok\.com\/([^/]+)\/api\/\d+/i,
  );
  return m ? String(m[1]).trim() : "";
}

// Aviso best-effort a nuestro propio servidor (tabla audit_log, ya usada por
// terminal-presence/reservas) de cada etapa relevante del ciclo de
// actualizacion -- para poder diagnosticar en remoto un arranque lento sin
// depender de que el cliente nos pase el log local (updater.log). Caso real
// que motiva esto: Sabor 100x100, 2026-09-16, ~20 min de espera sin ningun
// rastro consultable en remoto de en que fase se habia quedado. Nunca debe
// retrasar ni romper el flujo real de actualizacion: fire-and-forget, nunca
// lanza, timeout corto.
// Igual que logUpdateEventRemote pero devolviendo el resultado ({ ok, status? , reason? }), para el boton «Enviar diagnostico».
// Quien es este equipo, para los eventos de actualizacion (16-dic-2026): sin esto el servidor solo ve la IP (que cambia) y no se sabe cuantos equipos
// tiene una tienda ni cual sigue desactualizado. Nombre del PC (corto), terminal del TPV (id y nombre, los guarda la pantalla en la configuracion),
// Windows y arquitectura. Nada personal: ni usuario de Windows ni rutas. Se calcula una vez; nunca debe romper el envio del evento.
let __machineBaseCache = null;
function describeMachineBase() {
  if (__machineBaseCache) return __machineBaseCache;
  const out = {};
  try {
    out.host = String(os.hostname() || "").slice(0, 40);
    out.winBuild = `${os.release()} ${os.arch()}`;
  } catch (_) {}
  try {
    const cfg = readCfg();
    const id = String(cfg["tpv.idtpv"] || "").trim();
    const name = String(cfg["tpv.idtpvName"] || "").trim();
    if (id) out.terminalId = id.slice(0, 20);
    if (name) out.terminalName = name.slice(0, 40);
  } catch (_) {}
  // El terminal puede cambiar mientras la app esta abierta: se vuelve a leer a los 10 minutos.
  __machineBaseCache = out;
  setTimeout(() => { __machineBaseCache = null; }, 10 * 60 * 1000).unref?.();
  return out;
}

function postUpdateEvent(event, extra = {}, timeoutMs = 4000) {
  return new Promise((resolve) => {
    try {
      const { baseUrl } = getCompanyFromCfgForMain();
      const slug = getSlugFromBaseUrl(baseUrl);
      if (!slug) return resolve({ ok: false, reason: "sin-servidor" });

      const { url, apiKey } = readTpvSyncConfig();
      if (!url || !apiKey) return resolve({ ok: false, reason: "sin-servidor" });

      const u = new URL(`${url}?action=log-update-event`);
      const body = JSON.stringify({
        slug,
        event: String(event || ""),
        currentVersion: app.getVersion(),
        ...describeMachineBase(),
        ...extra,
      });

      const req = https.request(
        {
          method: "POST",
          hostname: u.hostname,
          path: u.pathname + (u.search || ""),
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(body),
            "X-TPV-API-KEY": apiKey,
          },
          timeout: timeoutMs,
        },
        (res) => {
          res.resume();
          resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode });
        },
      );
      req.on("timeout", () => {
        req.destroy();
        resolve({ ok: false, reason: "tiempo-agotado" });
      });
      req.on("error", () => resolve({ ok: false, reason: "sin-red" }));
      req.end(body);
    } catch {
      resolve({ ok: false, reason: "error" });
    }
  });
}

function logUpdateEventRemote(event, extra = {}) {
  postUpdateEvent(event, extra).catch(() => {});
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function dnsOk(hostname) {
  try {
    await dns.promises.lookup(hostname);
    return true;
  } catch {
    return false;
  }
}

function httpsGetOk(url, { headers = {}, timeoutMs = 7000 } = {}) {
  return new Promise((resolve) => {
    try {
      const u = new URL(url);

      const req = https.request(
        {
          method: "GET",
          hostname: u.hostname,
          path: u.pathname + (u.search || ""),
          headers,
          timeout: timeoutMs,
        },
        (res) => {
          const ok = res.statusCode >= 200 && res.statusCode < 400;
          res.resume();
          resolve({ ok, status: res.statusCode || 0 });
        },
      );

      req.on("timeout", () => {
        req.destroy();
        resolve({ ok: false, status: 0, error: "timeout" });
      });
      req.on("error", (e) =>
        resolve({ ok: false, status: 0, error: e?.message || String(e) }),
      );
      req.end();
    } catch (e) {
      resolve({ ok: false, status: 0, error: e?.message || String(e) });
    }
  });
}

function httpsGetJson(url, { headers = {}, timeoutMs = 7000 } = {}) {
  return new Promise((resolve) => {
    try {
      const u = new URL(url);

      const req = https.request(
        {
          method: "GET",
          hostname: u.hostname,
          path: u.pathname + (u.search || ""),
          headers,
          timeout: timeoutMs,
        },
        (res) => {
          const chunks = [];
          res.on("data", (d) => chunks.push(d));
          res.on("end", () => {
            const body = Buffer.concat(chunks).toString("utf8");
            const status = res.statusCode || 0;
            if (status < 200 || status >= 300) {
              return resolve({ ok: false, status, error: "http-status" });
            }
            try {
              const json = JSON.parse(body || "{}");
              resolve({ ok: true, status, json });
            } catch {
              resolve({ ok: false, status, error: "invalid-json" });
            }
          });
        },
      );

      req.on("timeout", () => {
        req.destroy();
        resolve({ ok: false, status: 0, error: "timeout" });
      });
      req.on("error", (e) =>
        resolve({ ok: false, status: 0, error: e?.message || String(e) }),
      );
      req.end();
    } catch (e) {
      resolve({ ok: false, status: 0, error: e?.message || String(e) });
    }
  });
}

function normalizeUpdatePolicy(raw, channel) {
  const src = raw && typeof raw === "object" ? raw : {};
  const blocked = Array.isArray(src.blockUpdateToVersions)
    ? src.blockUpdateToVersions
    : [];
  const downgradeFrom = Array.isArray(src.allowDowngradeFromVersions)
    ? src.allowDowngradeFromVersions
    : [];

  const normalizeVersionList = (list) => [
    ...new Set(list.map((v) => String(v || "").trim()).filter(Boolean)),
  ];

  return {
    channel,
    blockUpdateToVersions: normalizeVersionList(blocked),
    allowDowngrade: src.allowDowngrade === true,
    allowDowngradeFromVersions: normalizeVersionList(downgradeFrom),
  };
}

// ===== Pausa remota de actualizaciones por cliente (2026-11-25; caso Sabor: Windows bloqueaba el instalador y el TPV no podia abrir) =====
// Al buscar actualizaciones el TPV pregunta a update_hold.php (servidor, tools/update_hold.php) si su cliente esta en pausa. Si lo esta, no
// instala ni descarga nada (arranque, boton «Actualizar», descarga en segundo plano y ofertas pasan todas por isTargetVersionBlocked).
// FALLA ABIERTO: si no hay empresa configurada, el servidor no contesta o responde algo raro, se sigue como siempre (nunca puede dejar a
// nadie sin actualizar ni sin TPV). Se recuerda 60 s solo cuando el servidor contesto bien.
let __updateHoldCache = null;
async function fetchUpdateHoldFromServer() {
  const none = { hold: false };
  try {
    if (__updateHoldCache && Date.now() - __updateHoldCache.at < 60_000) return __updateHoldCache.value;
    // Ganchos SOLO para pruebas (instancia de pruebas): direccion y cliente alternativos.
    const testUrl = IS_MULTI_INSTANCE ? String(process.env.TPV_TEST_UPDATE_HOLD_URL || "") : "";
    const testSlug = IS_MULTI_INSTANCE ? String(process.env.TPV_TEST_UPDATE_HOLD_SLUG || "") : "";
    const { baseUrl } = getCompanyFromCfgForMain();
    const slug = testSlug || getSlugFromBaseUrl(baseUrl);
    const { url: syncUrl, apiKey } = readTpvSyncConfig();
    const holdUrl = testUrl || String(syncUrl || "").replace(/index\.php(\?.*)?$/i, "update_hold.php");
    if (!slug || !holdUrl || (!apiKey && !testUrl)) return none;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(`${holdUrl}${holdUrl.includes("?") ? "&" : "?"}slug=${encodeURIComponent(slug)}`, {
        headers: { Accept: "application/json", "X-TPV-API-KEY": apiKey },
        signal: controller.signal,
      });
      if (!res.ok) return none;
      const j = await res.json().catch(() => null);
      const value = j && j.ok === true && j.hold === true ? { hold: true, reason: String(j.reason || "").slice(0, 120) } : none;
      __updateHoldCache = { at: Date.now(), value };
      return value;
    } finally {
      clearTimeout(timer);
    }
  } catch (_) {
    return none;
  }
}

async function loadUpdatePolicy(channel) {
  const policy = await loadUpdatePolicyBase(channel);
  try {
    const hold = await fetchUpdateHoldFromServer();
    if (hold && hold.hold) {
      policy.heldByServer = true;
      policy.heldReason = hold.reason || "";
    }
  } catch (_) {}
  return policy;
}

async function loadUpdatePolicyBase(channel) {
  const channelCfg = readChannelConfig();
  const policyUrl =
    String(channelCfg.updatePolicyUrl || "").trim() ||
    DEFAULT_UPDATE_POLICY_URLS[channel] ||
    "";

  if (!policyUrl) {
    return normalizeUpdatePolicy({}, channel);
  }

  const headers = {
    Accept: "application/json",
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
  };

  const res = await httpsGetJson(policyUrl, { headers, timeoutMs: 7000 });
  if (!res.ok) {
    logUpdater(
      `[POLICY] fallback local defaults: channel=${channel} url=${policyUrl} error=${res.error || res.status}`,
    );
    return normalizeUpdatePolicy({}, channel);
  }

  return normalizeUpdatePolicy(res.json, channel);
}

function shouldAllowDowngrade(policy, currentVersion) {
  if (!policy) return false;
  if (policy.allowDowngrade) return true;
  const current = String(currentVersion || "").trim();
  if (!current) return false;
  return policy.allowDowngradeFromVersions.includes(current);
}

function isTargetVersionBlocked(policy, targetVersion) {
  if (!policy) return false;
  // Pausa remota de actualizaciones de este cliente (ver fetchUpdateHoldFromServer): ninguna version se instala mientras dure.
  if (policy.heldByServer) return true;
  const target = String(targetVersion || "").trim();
  if (!target) return false;
  return policy.blockUpdateToVersions.includes(target);
}

function cleanVersionTag(value) {
  return String(value || "")
    .trim()
    .replace(/^v/i, "");
}

function parseComparableVersion(value) {
  const src = cleanVersionTag(value);
  if (!src) return null;

  const [mainPart, prePart] = src.split("-");
  const nums = String(mainPart || "")
    .split(".")
    .map((x) => Number(x));

  if (!nums.length || nums.some((n) => !Number.isFinite(n) || n < 0)) {
    return null;
  }

  while (nums.length < 3) nums.push(0);

  const pre = String(prePart || "")
    .split(".")
    .map((x) => x.trim())
    .filter(Boolean);

  return { nums, pre };
}

function compareVersionsSemverLoose(a, b) {
  const va = parseComparableVersion(a);
  const vb = parseComparableVersion(b);
  if (!va || !vb) return 0;

  for (let i = 0; i < 3; i++) {
    const da = Number(va.nums[i] || 0);
    const db = Number(vb.nums[i] || 0);
    if (da > db) return 1;
    if (da < db) return -1;
  }

  const aPre = va.pre;
  const bPre = vb.pre;

  if (!aPre.length && !bPre.length) return 0;
  if (!aPre.length) return 1;
  if (!bPre.length) return -1;

  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    const pa = aPre[i];
    const pb = bPre[i];
    if (pa == null) return -1;
    if (pb == null) return 1;

    const na = Number(pa);
    const nb = Number(pb);
    const aNum = Number.isFinite(na) && String(na) === pa;
    const bNum = Number.isFinite(nb) && String(nb) === pb;

    if (aNum && bNum) {
      if (na > nb) return 1;
      if (na < nb) return -1;
      continue;
    }
    if (aNum && !bNum) return -1;
    if (!aNum && bNum) return 1;

    const cmp = String(pa).localeCompare(String(pb), "en", {
      sensitivity: "base",
      numeric: true,
    });
    if (cmp > 0) return 1;
    if (cmp < 0) return -1;
  }

  return 0;
}

async function fetchLatestGithubReleaseVersion(channel) {
  const ch = channel === "beta" ? "beta" : "stable";
  const repo = GITHUB_UPDATE_REPOS[ch] || GITHUB_UPDATE_REPOS.stable;
  const url = `https://api.github.com/repos/${repo}/releases?per_page=20`;

  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "TPVRecipok-Updater",
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
  };

  const res = await httpsGetJson(url, { headers, timeoutMs: 8000 });
  if (!res.ok || !Array.isArray(res.json)) {
    return {
      ok: false,
      error: res.error || `http-${res.status || 0}`,
      repo,
    };
  }

  const releases = res.json.filter((r) => r && r.draft !== true);
  if (!releases.length) {
    return { ok: false, error: "no-releases", repo };
  }

  let pick = null;
  if (ch === "beta") {
    pick = releases.find((r) => r.prerelease === true) || releases[0];
  } else {
    pick = releases.find((r) => r.prerelease !== true) || releases[0];
  }

  const tag = String(pick?.tag_name || pick?.name || "").trim();
  const version = cleanVersionTag(tag);
  if (!version) {
    return { ok: false, error: "invalid-tag", repo };
  }

  return {
    ok: true,
    repo,
    tag,
    version,
    prerelease: !!pick?.prerelease,
    publishedAt: pick?.published_at || "",
  };
}

function getCompanyFromCfgForMain() {
  const cfg = readCfg();
  const baseUrl = String(cfg["company.baseUrl"] || "").trim();
  const apiKey = String(cfg["company.apiKey"] || "").trim();
  const email = String(cfg["company.email"] || "").trim();
  return { baseUrl, apiKey, email };
}

// A partir de este tiempo esperando en un mismo reintento, se añade una
// pista visible en pantalla (sigue reintentando igual, solo que ahora se
// entiende por que: evita que parezca que el programa se ha colgado).
const SLOW_RETRY_HINT_MS = 20_000;

// Sin salida real a internet (ni Google, ni Cloudflare, ni GitHub responden), o con internet pero sin que
// conteste la API de la empresa: el TPV espera SIN tope y se abre cuando vuelva la conexion (con la ultima
// version si la hay). Antes, sin internet, se abria solo con la version actual a los 50 s; Sergi (2026-11-09)
// prefiere esperar: un TPV que se actualiza despues, con el cajero ya delante, es peor. Para que nadie se
// quede bloqueado, pasados 10 s la ventanita muestra el tiempo esperado y el boton "Entrar ahora".
// Sin internet el TPV puede vender sin conexion (cola offline), asi que esa salida manual importa.


// Cuando la BUSQUEDA de actualizacion no responde (GitHub da 504/5xx, no contesta o la red falla a medias)
// aunque SI haya internet, el TPV sigue reintentando SIN tope: en cuanto vuelva se actualiza y se abre ya
// con la ultima version (Sergi, 2026-11-09: un TPV abierto con la version vieja, que se actualiza despues
// con el cajero ya delante, es peor que uno que espera). Para que nadie se quede bloqueado, pasados 10 s
// sin version encontrada la ventanita muestra un contador de tiempo y el boton "Entrar ahora", que abre ya
// con la version actual (la actualizacion se ofrece despues: aviso de version nueva, actualizar al cerrar
// la caja, comprobacion manual). Real (2026-11-08/09): Sabor esperaba 5 min, Ben Trempat 2 y 3 min y Los
// Argentinos 2 min sin ningun aviso. Si ya se encontro una version, no hay boton: se espera la instalacion.
const UPDATE_CHECK_ENTER_BUTTON_AFTER_MS = 10_000;

// Con la espera sin tope, cada intento fallido no debe llenar el registro del servidor (uno cada ~5 s
// durante horas): solo se anotan los 3 primeros y despues uno de cada 12 (~1 min).
function shouldLogGateAttempt(attempt) {
  return attempt <= 3 || attempt % 12 === 0;
}

// Texto pensado para el cajero (nada tecnico: sin numero de intento ni
// segundos en crudo) -- el detalle fino de cuanto lleva esperando y en que
// intento va se manda al log remoto (ver logUpdateEventRemote), no a la
// pantalla.
function elapsedRetryHint(startedAt) {
  const elapsedMs = Date.now() - startedAt;
  if (elapsedMs < SLOW_RETRY_HINT_MS) return "";
  return " Esto puede tardar unos minutos. No cierres el programa.";
}

// Vigilante del boton "Entrar ahora" de la ventanita de arranque (fases de conexion/API): pasados 10 s
// muestra el texto que devuelve buildText(ms) y el boton; resuelve `promise` si la persona lo pulsa.
function createEnterNowWatcher(buildText) {
  const startedAt = Date.now();
  let resolveFn = null;
  let skipped = false;
  let stopped = false;
  const promise = new Promise((resolve) => {
    resolveFn = resolve;
  });
  const timer = setInterval(async () => {
    try {
      if (stopped || skipped || !splashWin || splashWin.isDestroyed()) return;
      const elapsed = Date.now() - startedAt;
      if (elapsed < UPDATE_CHECK_ENTER_BUTTON_AFTER_MS) return;
      splashSet(buildText(elapsed), undefined, true);
      if (await splashEnterRequested()) {
        skipped = true;
        resolveFn({ skipped: true });
      }
    } catch {}
  }, 1000);
  return {
    promise,
    isSkipped: () => skipped,
    // Mientras true, el texto de la ventanita lo pone este vigilante (no las llamadas normales de splashSet).
    ownsText: () => Date.now() - startedAt >= UPDATE_CHECK_ENTER_BUTTON_AFTER_MS,
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
    elapsedMs: () => Date.now() - startedAt,
  };
}

function formatWaitClock(elapsedMs) {
  const totalSec = Math.floor(elapsedMs / 1000);
  return `${Math.floor(totalSec / 60)}:${String(totalSec % 60).padStart(2, "0")}`;
}

async function waitForInternetAndApiGate() {
  // 1) Internet real (evita "wifi con portal cautivo" o sin salida)
  // Probes: si alguno responde, consideramos "hay salida"
  // (usa varios por si GitHub está bloqueado en alguna red)
  const internetProbes = [
    // Google 204: si devuelve 204/3xx suele indicar salida real
    { url: "https://www.google.com/generate_204", label: "Google" },
    // Cloudflare: muy disponible
    { url: "https://1.1.1.1", label: "Cloudflare" },
    // GitHub: útil para tu updater (pero no depender SOLO de él)
    { url: "https://github.com", label: "GitHub" },
  ];

  // "Entrar ahora" pulsado: se abre con la version actual sin esperar a la conexion/API.
  const skipResult = (phase, watcher) => {
    logUpdater(
      `[GATE] "Entrar ahora" pulsado en la fase ${phase} tras ${Math.round(watcher.elapsedMs() / 1000)} s; se abre con la version actual.`,
    );
    logUpdateEventRemote("update-gate-user-skip", {
      phase,
      elapsedMs: watcher.elapsedMs(),
    });
    splashSet("Abriendo el TPV…", 90, false);
    watcher.stop();
    return { ok: true, userSkipped: true, noInternet: phase === "internet" };
  };

  const netWatcher = createEnterNowWatcher(
    (ms) =>
      `Sin conexión a internet (llevamos ${formatWaitClock(ms)}). Seguimos intentándolo. Si necesitas empezar ya, entra sin conexión con la versión actual.`,
  );
  const netSet = (text, pct) => {
    if (!netWatcher.ownsText()) splashSet(text, pct);
  };
  const SKIP = Symbol("skip");
  const raceSkip = (watcher, p) =>
    Promise.race([p, watcher.promise.then(() => SKIP)]);

  while (true) {
    if (netWatcher.isSkipped()) return skipResult("internet", netWatcher);

    netSet(
      `Comprobando tu conexión a internet...${elapsedRetryHint(Date.now() - netWatcher.elapsedMs())}`,
      10,
    );

    // DNS rápido (con 2-3 hosts distintos)
    const dnsAny = await raceSkip(
      netWatcher,
      (async () =>
        (await dnsOk("google.com")) ||
        (await dnsOk("cloudflare.com")) ||
        (await dnsOk("github.com")))(),
    );
    if (dnsAny === SKIP) return skipResult("internet", netWatcher);

    if (!dnsAny) {
      netSet(
        `Sin internet (DNS). Esperando conexión...${elapsedRetryHint(Date.now() - netWatcher.elapsedMs())}`,
        10,
      );
      if ((await raceSkip(netWatcher, sleep(2500))) === SKIP)
        return skipResult("internet", netWatcher);
      continue;
    }

    netSet("Internet detectado. Verificando salida...", 25);

    // HTTPS real: basta con que UNO funcione
    let okOut = false;
    for (const p of internetProbes) {
      const r = await raceSkip(netWatcher, httpsGetOk(p.url, { timeoutMs: 7000 }));
      if (r === SKIP) return skipResult("internet", netWatcher);
      if (r.ok || (r.status >= 200 && r.status < 500)) {
        // Nota: algunos probes pueden devolver 403/404 pero eso confirma salida.
        // Con tu httpsGetOk actual, ok = 200..399, pero aquí aceptamos 4xx como "hay internet".
        okOut = true;
        break;
      }
    }

    if (!okOut) {
      netSet(
        `Conectado a red, pero sin salida a internet. Reintentando...${elapsedRetryHint(Date.now() - netWatcher.elapsedMs())}`,
        25,
      );
      if ((await raceSkip(netWatcher, sleep(2500))) === SKIP)
        return skipResult("internet", netWatcher);
      continue;
    }

    break; // ✅ Internet OK
  }
  netWatcher.stop();
  splashSet(undefined, undefined, false); // quita "Entrar ahora" si se habia mostrado en la fase de internet

  // 2) API OK (solo si ya hay empresa configurada en cfg)
  // A partir de aqui SI hay internet real: si esta parte falla (servidor del
  // cliente caido, etc.) se sigue reintentando sin tope, con el boton "Entrar ahora" pasados 10 s.
  const { baseUrl, apiKey, email } = getCompanyFromCfgForMain();

  // Si todavía no hay empresa resuelta, no bloqueamos por API:
  // la UI necesitará internet igual para activarse (y pedirá email).
  if (!baseUrl || !apiKey) {
    splashSet("Internet OK. Preparando...", 55, false);
    return { ok: true };
  }

  logUpdateEventRemote("update-gate-api-connecting");
  const apiWatcher = createEnterNowWatcher(
    (ms) =>
      `El servidor de tu empresa no responde (llevamos ${formatWaitClock(ms)}). Seguimos intentándolo. Si necesitas empezar ya, entra con la versión actual.`,
  );
  const apiSet = (text, pct) => {
    if (!apiWatcher.ownsText()) splashSet(text, pct);
  };
  while (true) {
    if (apiWatcher.isSkipped()) return skipResult("api", apiWatcher);
    apiSet(
      `Conectando con el servidor (${email || "tu empresa"})...${elapsedRetryHint(Date.now() - apiWatcher.elapsedMs())}`,
      55,
    );

    const url = `${baseUrl.replace(/\/+$/, "")}/productos?limit=1`;
    const rr = await raceSkip(
      apiWatcher,
      httpsGetOk(url, {
        timeoutMs: 7000,
        headers: { Accept: "application/json", Token: apiKey },
      }),
    );
    if (rr === SKIP) return skipResult("api", apiWatcher);

    if (rr.ok) {
      apiWatcher.stop();
      splashSet("Servidor OK. Buscando actualizaciones...", 70, false);
      return { ok: true };
    }

    // Si el token/baseUrl están mal, no nos quedamos en bucle infinito:
    // dejamos que la UI gestione re-activación / re-login.
    if ([401, 403, 404].includes(rr.status)) {
      apiWatcher.stop();
      splashSet(
        "Servidor responde pero credenciales no válidas. Abriendo...",
        70,
        false,
      );
      await sleep(400);
      return { ok: true };
    }

    apiSet(
      `Servidor no disponible todavía. Esperando...${elapsedRetryHint(Date.now() - apiWatcher.elapsedMs())}`,
      55,
    );
    if ((await raceSkip(apiWatcher, sleep(2500))) === SKIP)
      return skipResult("api", apiWatcher);
  }
}

let appIsInstallingUpdate = false;
let appInstallingSince = 0;
// Se puso true en este arranque porque no habia internet de verdad y la persona
// pulso "Entrar ahora" (ver waitForInternetAndApiGate): la app se abrio con la
// version actual sin poder comprobar actualizaciones. La UI lo consulta una vez al arrancar para
// mostrar un aviso fijo.
let startupNoInternetFlag = false;

async function runAutoUpdateGate() {
  if (IS_E2E_BACKGROUND) {
    return { updatedOrReady: true };
  }

  if (process.platform === "linux" && !process.env.APPIMAGE) {
    return { updatedOrReady: true };
  }
  if (!app.isPackaged) return { updatedOrReady: true };

  createSplashWindow();
  splashSet("Comprobando conexión…", 5);
  logUpdateEventRemote("update-gate-start");

  // Bloquea hasta internet + API si hay cfg
  const netGate = await waitForInternetAndApiGate();

  // La persona pulso "Entrar ahora" sin internet (o sin que conteste la API): se abre con la
  // version actual sin buscar actualizacion, avisando en la propia app si no habia internet.
  if (netGate?.userSkipped) {
    return {
      updatedOrReady: true,
      updateCheckFailed: true,
      userSkipped: true,
      noInternet: !!netGate.noInternet,
    };
  }
  if (netGate?.noInternet) {
    return { updatedOrReady: true, noInternet: true };
  }

  splashSet("Buscando actualizaciones...", 20);

  autoUpdater.removeAllListeners();
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;

  const channel = readChannel();
  autoUpdater.allowPrerelease = channel === "beta";

  try {
    delete autoUpdater.channel;
  } catch {}

  // ✅ REINTENTO: si el updater se queda pillado o tarda demasiado, reintenta
  const CHECK_TIMEOUT_MS = 60_000; // 60s para cada intento
  const RETRY_WAIT_MS = 5_000; // espera entre intentos
  let attempt = 0;
  const updateCheckStartedAt = Date.now();
  logUpdateEventRemote("update-gate-searching");
  let lastLoggedDownloadPct = -1;
  // true en cuanto se encuentra una version nueva que se va a descargar: a partir de ahi no se abandona.
  let updateFoundSeen = false;

  // Pasados 10 s sin version encontrada la ventanita muestra el tiempo que lleva esperando y el boton
  // "Entrar ahora" (abre ya con la version actual; la actualizacion se ofrece despues). Sin tope: si nadie lo
  // pulsa se sigue reintentando hasta que vuelva la conexion y se instale la ultima version. Una vez
  // encontrada una version se quita el boton y se espera la descarga/instalacion como siempre.
  let enterButtonShown = false;
  let skipResolve = null;
  const skipPromise = new Promise((resolve) => {
    skipResolve = resolve;
  });
  const gateUiTimer = setInterval(async () => {
    try {
      if (!splashWin || splashWin.isDestroyed()) return;
      if (updateFoundSeen) {
        if (enterButtonShown) {
          enterButtonShown = false;
          splashSet(undefined, undefined, false);
        }
        return;
      }
      const elapsed = Date.now() - updateCheckStartedAt;
      if (elapsed < UPDATE_CHECK_ENTER_BUTTON_AFTER_MS) return;
      const totalSec = Math.floor(elapsed / 1000);
      const clock = `${Math.floor(totalSec / 60)}:${String(totalSec % 60).padStart(2, "0")}`;
      enterButtonShown = true;
      splashSet(
        `No se puede comprobar si hay actualizaciones (llevamos ${clock}). Seguimos intentándolo. Si necesitas empezar ya, entra con la versión actual.`,
        undefined,
        true,
      );
      if (await splashEnterRequested()) skipResolve({ skipped: true });
    } catch {}
  }, 1000);
  // Texto de la ventanita durante la busqueda: pasados 10 s lo gobierna la cuenta atras de arriba.
  const gateSplashText = (text, pct) => {
    if (!updateFoundSeen && Date.now() - updateCheckStartedAt >= UPDATE_CHECK_ENTER_BUTTON_AFTER_MS) return;
    splashSet(text, pct);
  };

  while (true) {
    attempt++;
    gateSplashText(
      `Buscando actualizaciones...${elapsedRetryHint(updateCheckStartedAt)}`,
      25,
    );

    const policy = await loadUpdatePolicy(channel);
    const currentVersion = app.getVersion();
    autoUpdater.allowDowngrade = shouldAllowDowngrade(policy, currentVersion);

    const attemptPromise = new Promise((resolve) => {
      let finished = false;
      const done = (r) => {
        if (finished) return;
        finished = true;
        try {
          autoUpdater.removeAllListeners();
        } catch {}
        resolve(r);
      };

      const onProgress = (p) => {
        const pct = typeof p?.percent === "number" ? p.percent : 0;
        splashSet("Descargando actualización…", pct);

        const milestone = Math.floor(pct / 25) * 25;
        if (milestone > lastLoggedDownloadPct) {
          lastLoggedDownloadPct = milestone;
          logUpdateEventRemote("update-gate-download-progress", {
            percent: milestone,
          });
        }
      };

      autoUpdater.once("error", (err) => {
        if (shouldLogGateAttempt(attempt)) {
          logUpdateEventRemote("update-gate-error", {
            message: err?.message || String(err),
            attempt,
          });
        }
        done({ ok: false, reason: "error" });
      });

      autoUpdater.once("update-not-available", () => {
        logUpdateEventRemote("update-gate-no-update");
        done({ ok: true, updatedOrReady: true, updated: false });
      });

      autoUpdater.once("update-available", (info) => {
        const targetVersion = String(info?.version || "").trim();
        if (isTargetVersionBlocked(policy, targetVersion)) {
          if (policy?.heldByServer) {
            splashSet("Actualizaciones en pausa para este equipo. Abriendo TPV...", 30);
            logUpdater(`[GATE] actualizaciones en pausa para este cliente (${policy.heldReason || "sin motivo"}): se abre con ${currentVersion}`);
            logUpdateEventRemote("update-gate-held-by-server", { targetVersion, reason: policy.heldReason || "" });
          } else {
            splashSet(
              `Version ${targetVersion} bloqueada por seguridad. Abriendo TPV...`,
              30,
            );
            logUpdater(
              `[POLICY] blocked update startup: ${currentVersion} -> ${targetVersion}`,
            );
            logUpdateEventRemote("update-gate-blocked-by-policy", {
              targetVersion,
            });
          }
          return done({
            ok: true,
            updatedOrReady: true,
            updated: false,
            blockedByPolicy: true,
            targetVersion,
          });
        }

        if (isInstallCooldownActive(targetVersion)) {
          splashSet(`Abriendo TPV (la instalacion de ${targetVersion} fallo hace poco; se reintentara mas tarde)...`, 30);
          logUpdater(`[GATE] instalacion de ${targetVersion} fallida hace poco: se abre con ${currentVersion} y se reintenta mas tarde`);
          logUpdateEventRemote("update-gate-skipped-after-failed-install", { targetVersion });
          return done({ ok: true, updatedOrReady: true, updated: false, targetVersion, installCooldown: true });
        }

        updateFoundSeen = true;
        logUpdateEventRemote("update-gate-update-found", { targetVersion });
        splashSet("Actualización encontrada. Descargando…", 30);
        try {
          autoUpdater.downloadUpdate();
        } catch {
          done({ ok: false, reason: "download-throw" });
        }
      });

      autoUpdater.on("download-progress", onProgress);

      autoUpdater.once("update-downloaded", () => {
        appIsInstallingUpdate = true;
        appInstallingSince = Date.now();
        const installCtx = describeInstallContext();
        logUpdater("instalando (gate):", JSON.stringify({ ...installCtx, ...describeInstallExtras() }));
        logUpdateEventRemote("update-gate-installing", { freeTempMb: installCtx.freeTempMb, uptimeMin: installCtx.uptimeMin, ...describeInstallExtras() });
        splashSet("Instalando actualización…", 100);
        spawnPostUpdateSplash();
        quitAndInstallWhenSplashVisible();
        setTimeout(() => {
          try {
            app.exit(0);
          } catch {}
        }, 20000);
        done({ ok: true, updatedOrReady: false, installing: true });
      });

      try {
        autoUpdater.checkForUpdates();
      } catch {
        done({ ok: false, reason: "throw" });
      }

      // ✅ timeout de este intento: NO ABRIR, solo resolver para reintentar ("Entrar ahora" corta la espera)
      setTimeout(() => {
        done({ ok: false, reason: "timeout" });
      }, CHECK_TIMEOUT_MS);
    });
    const result = await Promise.race([attemptPromise, skipPromise]);

    // La persona ha pulsado "Entrar ahora": se abre con la version actual.
    if (result?.skipped) {
      clearInterval(gateUiTimer);
      const elapsedSkipMs = Date.now() - updateCheckStartedAt;
      logUpdater(
        `[GATE] "Entrar ahora" pulsado tras ${Math.round(elapsedSkipMs / 1000)} s (${attempt} intentos); se abre con la version actual.`,
      );
      logUpdateEventRemote("update-gate-user-skip", { attempt, elapsedMs: elapsedSkipMs });
      splashSet("Abriendo el TPV…", 90, false);
      try {
        autoUpdater.removeAllListeners();
      } catch {}
      await sleep(400);
      return { updatedOrReady: true, updateCheckFailed: true, userSkipped: true };
    }

    // Si todo ok y no hay update -> salimos y abrimos TPV
    if (result?.ok && result.updatedOrReady) {
      clearInterval(gateUiTimer);
      return { updatedOrReady: true };
    }

    // Si está instalando -> no seguimos
    if (result?.installing) {
      clearInterval(gateUiTimer);
      return result;
    }

    // Si falló/timeout -> esperar y reintentar (sin tope; la persona puede pulsar "Entrar ahora")
    if (shouldLogGateAttempt(attempt)) {
      logUpdateEventRemote("update-gate-retry", {
        attempt,
        reason: result?.reason || "",
        elapsedMs: Date.now() - updateCheckStartedAt,
      });
    }
    gateSplashText(
      updateFoundSeen
        ? `Actualizando el programa, no lo cierres...${elapsedRetryHint(updateCheckStartedAt)}`
        : "No se pudo comprobar si hay actualizaciones. Reintentando…",
      25,
    );
    // La espera entre intentos tambien se corta si se pulsa "Entrar ahora".
    await Promise.race([sleep(RETRY_WAIT_MS), skipPromise]);

    // Muy importante: limpiar listeners antes del siguiente intento
    try {
      autoUpdater.removeAllListeners();
    } catch {}
  }
}

// Feedback de cliente: el primer ticket/comanda de cada sesion tarda
// "muchisimo" en imprimir, y los siguientes van rapido. createHiddenPrintWindow
// crea una BrowserWindow nueva por cada impresion; el coste que se nota es el
// arranque en frio del primer proceso de renderizado de Chromium en toda la
// vida de la app (tipico de Electron), no algo especifico de comandas/Mesas
// -- afecta igual al primer ticket normal. Se "paga" ese coste solo, en
// segundo plano, justo al arrancar el TPV, antes de que haya una venta real
// esperando. printToPDF() (no print()) para no imprimir nada fisico ni
// depender de que impresora este configurada -- ejercita el mismo motor de
// maquetacion/impresion de Chromium que usa cualquier impresion real
// (Windows via print(), Linux via printToPDF en renderTicketPdf).
async function warmUpPrintPipeline() {
  let win = null;
  try {
    win = new BrowserWindow({
      show: false,
      webPreferences: { contextIsolation: true, sandbox: false },
    });
    await win.loadURL(
      "data:text/html;charset=utf-8," +
        encodeURIComponent("<!doctype html><meta charset=\"utf-8\">"),
    );
    await win.webContents.printToPDF({});
  } catch (e) {
    console.warn("[print-warmup] fallo (no critico):", e?.message || e);
  } finally {
    if (win) {
      try {
        win.close();
      } catch (_) {}
    }
  }
}

async function createHiddenPrintWindow(html) {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: false,
    },
  });

  // Sin <title>, Windows pone de nombre del trabajo la URL entera (el HTML codificado, miles de caracteres), y si falla
  // el aviso de Windows enseña ese churro. Con un titulo corto el nombre del trabajo es legible.
  const titled = /<title[\s>]/i.test(html) ? html : String(html).replace(/<head([^>]*)>/i, "<head$1><title>TPV Recipok - ticket</title>");
  const dataUrl = "data:text/html;charset=utf-8," + encodeURIComponent(titled);
  await win.loadURL(dataUrl);

  // Espera a que las imagenes (p.ej. el logo de la empresa) terminen de
  // cargar antes de imprimir. Si no, con "size: 80mm auto" Chromium a veces
  // calcula la altura de la pagina con el logo aun sin cargar, y el
  // contenido que viene despues (resumen de caja, etc.) se corta al
  // imprimir. Timeout de seguridad por si una imagen no llega a cargar.
  try {
    await win.webContents.executeJavaScript(`
      Promise.race([
        Promise.all(
          Array.from(document.images).map((img) =>
            img.complete
              ? Promise.resolve()
              : new Promise((resolve) => {
                  img.addEventListener("load", resolve, { once: true });
                  img.addEventListener("error", resolve, { once: true });
                })
          )
        ),
        new Promise((resolve) => setTimeout(resolve, 2000)),
      ])
    `);
  } catch (_) {}

  return win;
}

// ---------------------------------------------------------------------------------------------------------------------
// Impresion DIRECTA por imagen (ESC/POS), solo Windows (2026-12-01, confiteriaochoa / Los_Remedios).
// Una Bixolon SRP-350III con su driver oficial sacaba la pagina de prueba de Windows bien pero TODO lo del TPV en blanco (el driver grafico
// no digeria lo que imprime Chromium; con la opcion de fuentes TrueType tampoco cambiaba). Con esta opcion (Opciones -> Impresora, apagada por
// defecto) el ticket se dibuja como imagen de 1 bit y se manda tal cual a la cola de Windows como datos RAW con raw-print.exe: el driver grafico
// no interviene y vale cualquier termica ESC/POS, incluso con el driver «Generic / Text Only». Sirve para ticket, cierre de caja y comanda.
// ---------------------------------------------------------------------------------------------------------------------
const DIRECT_RASTER_CFG_KEY = "ui.printDirectRaster";
const DIRECT_RASTER_DOTS_CFG_KEY = "ui.printDirectDots";
const DIRECT_RASTER_SCALE_CFG_KEY = "ui.printDirectScale";

function isDirectRasterPrintEnabled() {
  if (process.platform !== "win32") return false;
  try {
    return readCfg()[DIRECT_RASTER_CFG_KEY] === true;
  } catch {
    return false;
  }
}

function rawPrintHelperPath() {
  const assetsDir = app.isPackaged ? path.join(process.resourcesPath, "assets") : path.join(__dirname, "assets");
  return path.join(assetsDir, "raw-print.exe");
}

function friendlyRawPrintError(code, stderr, deviceName) {
  const detail = String(stderr || "").trim().slice(0, 200);
  if (code === 3) return `No se pudo abrir la impresora «${deviceName}» (¿está instalada, encendida y bien conectada?)`;
  if (code === 4 || code === 5 || code === 6) return `La impresora «${deviceName}» no aceptó los datos (${detail || "código " + code})`;
  return detail || `error ${code}`;
}

// Manda unos bytes tal cual a una cola de Windows (datos RAW).
function sendRawToWindowsPrinter(bytes, deviceName) {
  return new Promise((resolve) => {
    const helper = rawPrintHelperPath();
    if (!fs.existsSync(helper)) return resolve({ ok: false, error: "Falta el programa auxiliar de impresión directa (raw-print.exe)" });
    const tmp = path.join(os.tmpdir(), `tpv-raw-${Date.now()}-${Math.floor(Math.random() * 1e6)}.bin`);
    try {
      fs.writeFileSync(tmp, Buffer.from(bytes));
    } catch (e) {
      return resolve({ ok: false, error: "No se pudo preparar el trabajo: " + (e?.message || e) });
    }
    const done = (r) => {
      try {
        fs.unlinkSync(tmp);
      } catch (_) {}
      resolve(r);
    };
    try {
      execFile(helper, [String(deviceName), tmp], { timeout: 20000, windowsHide: true }, (err, stdout, stderr) => {
        if (!err) return done({ ok: true });
        const code = typeof err.code === "number" ? err.code : null;
        done({ ok: false, error: friendlyRawPrintError(code, stderr || err.message, deviceName) });
      });
    } catch (e) {
      done({ ok: false, error: "No se pudo lanzar raw-print.exe: " + (e?.message || e) });
    }
  });
}

// Ancho de la impresora en puntos, sacado de lo que dice su driver de Windows (ancho imprimible y resolucion). Se pregunta una vez por impresora y
// se recuerda mientras el programa este abierto. Si el driver no lo dice (p. ej. «Generic / Text Only») devuelve null.
const printerDotsCache = new Map();
function detectPrinterDots(deviceName) {
  const key = String(deviceName || "");
  if (printerDotsCache.has(key)) return Promise.resolve(printerDotsCache.get(key));
  return new Promise((resolve) => {
    const script =
      "$ErrorActionPreference='Stop';" +
      "$c = Get-PrintConfiguration -PrinterName $env:TPV_PRN;" +
      "$x = [string]$c.PrintCapabilitiesXML;" +
      "$w = [regex]::Match($x,'ImageableSizeWidth[^>]*>\\s*<psf:Value[^>]*>(\\d+)').Groups[1].Value;" +
      "$d = [regex]::Match($x,'ResolutionX[^>]*>\\s*<psf:Value[^>]*>(\\d+)').Groups[1].Value;" +
      "Write-Output ($w + ',' + $d)";
    const done = (dots) => {
      printerDotsCache.set(key, dots);
      resolve(dots);
    };
    try {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
        { timeout: 12000, windowsHide: true, env: { ...process.env, TPV_PRN: key } },
        (err, stdout) => {
          try {
            if (err) return done(null);
            const m = String(stdout || "").trim().match(/^(\d+),(\d+)$/);
            done(m ? ticketRaster.dotsFromPrinterWidth(Number(m[1]), Number(m[2])) : null);
          } catch (_) {
            done(null);
          }
        },
      );
    } catch (_) {
      done(null);
    }
  });
}

async function printTicketRasterWin(html, deviceName) {
  try {
    // Ancho: lo que fije el usuario (512/576) o, por defecto, el que dice el driver de la impresora; si no lo dice, 512 (vale para casi todas).
    const dotsCfg = Number(readCfg()[DIRECT_RASTER_DOTS_CFG_KEY]);
    let dots = [384, 448, 512, 576, 640].includes(dotsCfg) ? dotsCfg : null;
    if (!dots) dots = (await detectPrinterDots(deviceName)) || ticketRaster.DEFAULT_DOTS;
    const scaleCfg = Number(readCfg()[DIRECT_RASTER_SCALE_CFG_KEY]);
    // «Normal» = 1,1: con 1,0 el ticket directo salia un poco mas pequeno que el del driver normal (foto de Sergi, POS-80C, 1-dic-2026).
    const textScale = [1.2, 1.35].includes(scaleCfg) ? scaleCfg : 1.1;
    const r = await ticketRaster.renderHtmlToEscPos(html, { createWindow: createHiddenPrintWindow, dots, textScale });
    const sent = await sendRawToWindowsPrinter(r.bytes, deviceName); // (raw-print.exe tiene su propio tope: aborta el trabajo a los 18 s)
    return { ...sent, dots, bytes: r.bytes.length };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
}

// --- IPC: obtener estado de guardias ---
ipcMain.handle("tpv:getGuards", async (event) => {
  try {
    // pide al renderer el estado
    const wc = event.sender;
    const guards = await wc.executeJavaScript(
      "window.__TPV_GUARDS__ && window.__TPV_GUARDS__()",
    );
    return guards || { cashOpen: false, parkedCount: 0 };
  } catch (e) {
    // si falla, por seguridad NO bloqueamos (o si quieres, sí bloqueas)
    return { cashOpen: false, parkedCount: 0 };
  }
});

// --- IPC: listado de impresoras ---
ipcMain.handle("printers:list", async () => {
  const w = BrowserWindow.getFocusedWindow() || mainWin;
  if (!w) return [];
  const printers = await w.webContents.getPrintersAsync();
  return printers.map((p) => ({
    name: p.name,
    displayName: p.displayName || p.name,
    isDefault: !!p.isDefault,
    status: p.status || 0,
  }));
});

// --- IPC: imprimir silencioso en una impresora concreta ---
// Impresion real de un ticket HTML (Windows: silencioso; Linux: PDF + lp).
// Extraido a funcion para reutilizarlo desde el handler normal y desde el boton
// "Imprimir" de la ventana de previsualizacion (modo pruebas).
// Los trabajos de impresion se mandan de uno en uno, con una pausa entre ellos. El callback de webContents.print solo
// dice que el trabajo llego al spooler, no que la impresora terminara: al mandar dos tickets seguidos (resguardo y
// justificante de un encargo, ticket y comanda...) una termica USB (POS-80C) se cortaba a mitad del primero y sacaba
// simbolos raros en los dos, mientras que desde la vista previa (un trabajo cada vez) salia bien.
// La cola es POR IMPRESORA: un ticket en el mostrador y una comanda en la cocina (impresoras distintas) no se esperan.
const PRINT_GAP_MS = 2500;
const PRINT_WINDOW_KEEP_MS = 10000;
const printQueues = new Map(); // deviceName -> { chain, lastDoneAt }

function printTicketHtml(html, deviceName) {
  const key = String(deviceName || "");
  let q = printQueues.get(key);
  if (!q) {
    q = { chain: Promise.resolve(), lastDoneAt: 0 };
    printQueues.set(key, q);
  }
  const run = async () => {
    const wait = q.lastDoneAt + PRINT_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      return await printTicketHtmlNow(html, deviceName);
    } finally {
      q.lastDoneAt = Date.now();
    }
  };
  const p = q.chain.then(run, run);
  q.chain = p.catch(() => {});
  return p;
}

async function printTicketHtmlNow(html, deviceName) {
  if (!html) return { ok: false, error: "Falta html" };
  if (!deviceName) return { ok: false, error: "Falta deviceName" };

  if (process.platform === "win32") {
    if (isDirectRasterPrintEnabled()) return printTicketRasterWin(html, deviceName);
    let win = null;
    try {
      win = await createHiddenPrintWindow(html);
      const result = await new Promise((resolve) => {
        win.webContents.print(
          { silent: true, deviceName, printBackground: true },
          (success, failureReason) => {
            if (!success)
              resolve({
                ok: false,
                error: failureReason || "No se pudo imprimir",
              });
            else resolve({ ok: true });
          },
        );
      });
      return result;
    } catch (e) {
      return { ok: false, error: e?.message || String(e) };
    } finally {
      // El callback de print() avisa de que el trabajo llego al spooler, pero la ventana sigue alimentando a la
      // impresora: cerrarla de golpe cortaba el ticket a mitad (la termica paraba, pitaba y Windows lo reintentaba
      // con un aviso de error). Se deja viva unos segundos antes de cerrarla.
      if (win) {
        setTimeout(() => {
          try {
            win.close();
          } catch (_) {}
        }, PRINT_WINDOW_KEEP_MS);
      }
    }
  }

  if (process.platform === "linux") {
    try {
      const pdfPath = await renderTicketPdf(html);
      const r = await lpPdf(deviceName, pdfPath);
      try {
        fs.unlinkSync(pdfPath);
      } catch (_) {}
      return r;
    } catch (e) {
      return { ok: false, error: e?.message || String(e) };
    }
  }

  return { ok: false, error: `Sistema no soportado: ${process.platform}` };
}

// Previsualizacion de ticket SOLO en desarrollo (npm start) Y con el toggle de
// Opciones activado. Doble candado: nunca se activa en la app instalada
// (app.isPackaged) aunque existiera la cfg. Ver toggle en Opciones (renderer).
function isDevTicketPreviewActive() {
  try {
    return !app.isPackaged && readCfg().devTicketPreview === true;
  } catch {
    return false;
  }
}

function escapeForSrcdoc(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

function buildTicketPreviewWrapper(html, rawText) {
  const inner =
    typeof html === "string" && html.trim()
      ? html
      : "<!doctype html><meta charset=\"utf-8\">" +
        "<body style=\"font-family:monospace;white-space:pre-wrap;padding:12px;\">" +
        String(rawText || "(ticket vacio)")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;") +
        "</body>";
  const srcdoc = escapeForSrcdoc(inner);
  return `<!doctype html><html><head><meta charset="utf-8"><title>Previsualizacion de ticket (pruebas)</title>
<style>
  html,body{margin:0;height:100%;background:#525659;font-family:system-ui,Arial,sans-serif;}
  .bar{position:sticky;top:0;z-index:2;display:flex;gap:10px;align-items:center;padding:8px 10px;background:#2b2f31;color:#fff;font-size:13px;}
  .bar button{cursor:pointer;border:0;border-radius:6px;padding:7px 14px;font-weight:600;background:#2563eb;color:#fff;font-size:13px;}
  .bar button:active{transform:translateY(1px);}
  .bar .msg{opacity:.85;}
  .paper{background:#fff;margin:14px auto;width:302px;box-shadow:0 2px 14px rgba(0,0,0,.45);}
  iframe{border:0;width:302px;display:block;min-height:120px;}
</style></head>
<body>
  <div class="bar">
    <button id="btnPrint" type="button">🖨 Imprimir</button>
    <span class="msg" id="msg">Previsualizacion (solo pruebas) — no se ha impreso nada</span>
  </div>
  <div class="paper"><iframe id="tk" srcdoc="${srcdoc}"></iframe></div>
  <script>
    var msg=document.getElementById('msg');
    var tk=document.getElementById('tk');
    var paper=document.querySelector('.paper');
    tk.addEventListener('load',function(){try{
      // La hoja se ajusta al ancho REAL del ticket (70 mm el ticket, 72 la comanda): con una hoja fija de 302 px el ticket quedaba pegado a la izquierda y sobraba blanco solo a la derecha.
      var d=tk.contentDocument,r=0;
      for(var i=0;i<d.body.children.length;i++){var el=d.body.children[i];if(/^(SCRIPT|STYLE|LINK|META)$/.test(el.tagName))continue;var b=el.getBoundingClientRect();if(b.width>=1&&b.height>=1&&b.right>r)r=b.right;}
      r=Math.ceil(r);
      if(r>=150&&r<=400&&d.documentElement.scrollWidth<=Math.max(r,302)){paper.style.width=r+'px';tk.style.width=r+'px';}
      tk.style.height=(d.body.scrollHeight+24)+'px';
    }catch(e){}});
    document.getElementById('btnPrint').addEventListener('click',async function(){
      msg.textContent='Imprimiendo...';
      try{
        var r=(window.PREVIEW&&window.PREVIEW.print)?await window.PREVIEW.print():{ok:false,error:'sin puente'};
        msg.textContent=(r&&r.ok)?'Enviado a la impresora.':('Error: '+((r&&r.error)||'desconocido'));
      }catch(e){msg.textContent='Error: '+((e&&e.message)||e);}
    });
  </script>
</body></html>`;
}

let ticketPreviewWin = null;
let lastPreviewJob = null; // { html, deviceName }

async function openTicketPreview({ html, deviceName, rawText } = {}) {
  lastPreviewJob = { html: html || "", deviceName: deviceName || "" };
  const wrapper = buildTicketPreviewWrapper(html, rawText);
  try {
    if (!ticketPreviewWin || ticketPreviewWin.isDestroyed()) {
      ticketPreviewWin = new BrowserWindow({
        width: 380,
        height: 820,
        title: "Previsualizacion de ticket (solo pruebas)",
        autoHideMenuBar: true,
        webPreferences: {
          preload: path.join(__dirname, "preview_preload.js"),
          contextIsolation: true,
          sandbox: false,
        },
      });
      ticketPreviewWin.on("closed", () => {
        ticketPreviewWin = null;
      });
    }
    const dataUrl =
      "data:text/html;charset=utf-8," + encodeURIComponent(wrapper);
    await ticketPreviewWin.loadURL(dataUrl);
    ticketPreviewWin.show();
    ticketPreviewWin.focus();
    return { ok: true, preview: true };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Rastro de impresion (9-dic-2026): que se pidio imprimir, en que impresora y con que resultado, mas un chequeo de la cola de
// Windows unos segundos despues (servicio parado, impresora sin conexion, trabajos atascados). Todo va al servidor como avisos
// «print» via el renderer (window.__tpvPrintLog -> reportClientEvent). Sin datos de ventas: solo el tipo de documento.
function tpvPrintLog(evt) {
  try {
    if (!mainWin || mainWin.isDestroyed()) return;
    mainWin.webContents
      .executeJavaScript(`window.__tpvPrintLog && window.__tpvPrintLog(${JSON.stringify(evt)})`)
      .catch(() => {});
  } catch (_) {}
}

const PRINT_QUEUE_CHECK_DELAY_MS = 6000;
const PRINT_QUEUE_CHECK_MIN_GAP_MS = 45000;
const printQueueCheckAt = new Map(); // deviceName -> ultima consulta

function schedulePrintQueueCheck(deviceName, kind) {
  if (process.platform !== "win32" || !deviceName) return;
  const key = String(deviceName);
  const last = printQueueCheckAt.get(key) || 0;
  if (Date.now() - last < PRINT_QUEUE_CHECK_MIN_GAP_MS) return;
  printQueueCheckAt.set(key, Date.now());
  setTimeout(() => {
    try {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", printDiag.buildQueueScript(key)],
        { timeout: 9000, windowsHide: true, maxBuffer: 1024 * 1024 },
        (err, stdout) => {
          try {
            let parsed = null;
            if (!err) parsed = JSON.parse(String(stdout || "").trim() || "null");
            const v = printDiag.evaluateQueue(parsed);
            if (v.problem) tpvPrintLog({ code: "print-queue-stuck", kind, printer: key, reasons: v.reasons.join(","), ...v.summary });
          } catch (_) {}
        },
      );
    } catch (_) {}
  }, PRINT_QUEUE_CHECK_DELAY_MS);
}

// ---- Rastro de impresion, parte 2 (9-dic-2026): entorno de la impresora, vigilante del servicio de Windows y resumen periodico ----
const printStats = { ok: 0, failed: 0, slow: 0, ms: 0, maxMs: 0, kb: 0 };
const printDevicesSeen = new Set();
let spoolerWatchTimer = null;
let spoolerLastState = null;
let printSummaryTimer = null;
const PRINT_SUMMARY_EVERY_MS = 4 * 60 * 60 * 1000;

function psJson(script, timeoutMs, cb) {
  try {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 },
      (err, stdout) => {
        let parsed = null;
        try {
          if (!err) parsed = JSON.parse(String(stdout || "").trim() || "null");
        } catch (_) {}
        cb(parsed);
      },
    );
  } catch (_) {
    cb(null);
  }
}

function reportPrintEnv(deviceName) {
  psJson(printDiag.buildEnvScript(deviceName), 12000, (e) => {
    if (!e || typeof e !== "object") return;
    tpvPrintLog({ code: "print-env", printer: deviceName, direct: isDirectRasterPrintEnabled() ? "si" : "no", ...e });
  });
}

function checkSpoolerState() {
  execFile("sc.exe", ["query", "spooler"], { timeout: 5000, windowsHide: true }, (err, stdout) => {
    const state = printDiag.parseScState(stdout);
    if (!state) return;
    const prev = spoolerLastState;
    spoolerLastState = state;
    if (state === prev) return;
    if (prev === null && state === "RUNNING") return; // primera lectura y todo bien: nada que contar
    if (state === "RUNNING") {
      tpvPrintLog({ code: "spooler-state", state, prev: prev || "" });
      return;
    }
    // se ha parado (o arrancaba/paraba): se buscan pistas del motivo en el registro de Windows y se manda todo junto
    psJson(printDiag.buildCrashScript(), 15000, (c) => {
      tpvPrintLog({ code: "spooler-state", state, prev: prev || "", scm: c && Array.isArray(c.scm) ? c.scm.join(",") : "", crash: c && c.crash ? String(c.crash) : "" });
    });
  });
}

function startSpoolerWatch() {
  if (spoolerWatchTimer || process.platform !== "win32") return;
  checkSpoolerState();
  spoolerWatchTimer = setInterval(checkSpoolerState, 60 * 1000);
  if (spoolerWatchTimer.unref) spoolerWatchTimer.unref();
}

function flushPrintSummary() {
  const n = printStats.ok + printStats.failed;
  if (n > 0) {
    tpvPrintLog({
      code: "print-summary",
      ok: printStats.ok,
      failed: printStats.failed,
      slow: printStats.slow,
      avgMs: printStats.ok ? Math.round(printStats.ms / printStats.ok) : 0,
      maxMs: printStats.maxMs,
      kb: printStats.kb,
      hours: PRINT_SUMMARY_EVERY_MS / 3600000,
    });
  }
  Object.assign(printStats, { ok: 0, failed: 0, slow: 0, ms: 0, maxMs: 0, kb: 0 });
}

function notePrintDevice(deviceName) {
  if (process.platform !== "win32" || !deviceName) return;
  const key = String(deviceName);
  if (!printDevicesSeen.has(key)) {
    printDevicesSeen.add(key);
    reportPrintEnv(key);
  }
  startSpoolerWatch();
  if (!printSummaryTimer) {
    printSummaryTimer = setInterval(flushPrintSummary, PRINT_SUMMARY_EVERY_MS);
    if (printSummaryTimer.unref) printSummaryTimer.unref();
  }
}

async function printTicketLogged(html, deviceName) {
  notePrintDevice(deviceName);
  const t0 = Date.now();
  const kind = printDiag.classifyPrintKind(html);
  const mode = process.platform === "win32" ? (isDirectRasterPrintEnabled() ? "directa" : "driver") : process.platform;
  // Si el trabajo sigue sin terminar a los 12 s (cola de espera + impresion), se anota: es el «le doy a imprimir y no pasa nada».
  const slowTimer = setTimeout(() => {
    printStats.slow++;
    tpvPrintLog({ code: "print-slow", kind, printer: String(deviceName || ""), mode, waitedSec: 12 });
  }, 12000);
  let r;
  try {
    r = await printTicketHtml(html, deviceName);
  } catch (e) {
    r = { ok: false, error: e?.message || String(e) };
  } finally {
    clearTimeout(slowTimer);
  }
  const ms = Date.now() - t0;
  if (r && r.ok) {
    printStats.ok++;
    printStats.ms += ms;
    printStats.maxMs = Math.max(printStats.maxMs, ms);
    printStats.kb += Math.round((Number(r.bytes) || 0) / 1024);
  } else printStats.failed++;
  if (r && r.ok) tpvPrintLog({ code: "print-sent", kind, printer: String(deviceName || ""), mode, ms, dots: Number(r.dots) || 0, kb: Math.round((Number(r.bytes) || 0) / 1024) });
  else tpvPrintLog({ code: "print-failed", kind, printer: String(deviceName || ""), mode, ms, error: String(r?.error || "sin detalle").slice(0, 110), kb: Math.round(String(html || "").length / 1024) });
  schedulePrintQueueCheck(deviceName, kind);
  return r;
}

// Reparar el servicio «Cola de impresion» de Windows desde el TPV (boton «Reparar impresion»). Puede salir la ventana de permiso de Windows.
ipcMain.handle("printer:repairSpooler", async () => {
  if (process.platform !== "win32") return { ok: false, step: "no-windows", status: "", denied: false };
  return await new Promise((resolve) => {
    try {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", printDiag.buildRepairScript()],
        { timeout: 120000, windowsHide: true, maxBuffer: 1024 * 1024 },
        (err, stdout) => {
          const r = printDiag.parseRepairResult(stdout);
          if (err && !r.ok && r.step === "unknown") r.error = String(err.message || err).slice(0, 160);
          resolve(r);
        },
      );
    } catch (e) {
      resolve({ ok: false, step: "unknown", status: "", denied: false, error: String(e?.message || e).slice(0, 160) });
    }
  });
});

ipcMain.handle("ticket:print", async (_event, { html, deviceName }) => {
  if (isDevTicketPreviewActive()) {
    return openTicketPreview({ html, deviceName });
  }
  return printTicketLogged(html, deviceName);
});

// Genera un PDF de verdad a partir de HTML (reutiliza renderTicketPdf, la
// misma funcion que ya usa el ticket en Linux) y lo devuelve como base64 en
// vez de una ruta de fichero -- para "enviar factura por email", el
// renderer nunca necesita tocar el sistema de ficheros, solo mandar el
// resultado al servidor. Fichero temporal borrado en cuanto se lee.
ipcMain.handle("invoice:renderPdf", async (_event, { html }) => {
  let pdfPath = null;
  try {
    pdfPath = await renderTicketPdf(String(html || ""));
    const buffer = fs.readFileSync(pdfPath);
    return { ok: true, pdfBase64: buffer.toString("base64") };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  } finally {
    if (pdfPath) {
      try {
        fs.unlinkSync(pdfPath);
      } catch (_) {}
    }
  }
});

// Imprimir de verdad el ticket que se esta previsualizando (boton de la ventana).
ipcMain.handle("ticket:previewPrint", async () => {
  if (!lastPreviewJob || !lastPreviewJob.html) {
    return { ok: false, error: "No hay ticket para imprimir" };
  }
  return printTicketHtml(lastPreviewJob.html, lastPreviewJob.deviceName);
});

ipcMain.handle("ticket:printRaw", async (_event, { bytes, deviceName }) => {
  if (isDevTicketPreviewActive()) {
    let rawText = "";
    try {
      rawText = Buffer.from(bytes || []).toString("utf8");
    } catch {
      /* bytes no convertibles a texto */
    }
    return openTicketPreview({ rawText });
  }
  if (!bytes || !Array.isArray(bytes) || bytes.length === 0) {
    return { ok: false, error: "Faltan bytes" };
  }
  if (!deviceName) return { ok: false, error: "Falta deviceName" };

  if (process.platform !== "linux") {
    return { ok: false, error: "printRaw solo se usa en Linux" };
  }

  try {
    const { spawn } = require("child_process");
    const buf = Buffer.from(bytes);

    const r = await new Promise((resolve) => {
      const p = spawn("lp", ["-d", deviceName, "-o", "raw"], {
        stdio: ["pipe", "pipe", "pipe"],
      });

      let err = "";
      p.stderr.on("data", (d) => (err += d.toString()));
      p.on("close", (code) => {
        if (code === 0) resolve({ ok: true });
        else resolve({ ok: false, error: err.trim() || `lp exit ${code}` });
      });

      p.stdin.write(buf);
      p.stdin.end();
    });

    return r;
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
});

if (process.platform === "linux") {
  // Evita el error del chrome-sandbox en AppImage en algunos Ubuntus
  app.commandLine.appendSwitch("no-sandbox");
  app.commandLine.appendSwitch("disable-setuid-sandbox");
}

if (IS_E2E) {
  // Los runners de E2E (sandboxed, sin GPU real) hacen que el proceso de
  // GPU (y a veces el de red) de Electron se caiga a media prueba ("Target
  // crashed"). Nunca pasa en un PC real (esto solo se activa con
  // TPV_E2E=1, que el instalador normal jamas pone), asi que desactivar
  // aceleracion por hardware y el sandbox de Chromium aqui es seguro y no
  // cambia nada del comportamiento en produccion.
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch("disable-gpu");
  app.commandLine.appendSwitch("disable-software-rasterizer");
  app.commandLine.appendSwitch("no-sandbox");
  app.commandLine.appendSwitch("disable-setuid-sandbox");
  app.commandLine.appendSwitch("disable-dev-shm-usage");
}

if (process.platform === "win32") {
  const ch = readChannel();
  app.setAppUserModelId(
    ch === "beta" ? "com.recipok.tpvrecipok.beta" : "com.recipok.tpvrecipok",
  );
}

function cleanOldAutoStartIfWrong() {
  if (!app.isPackaged) return;
  if (IS_MULTI_INSTANCE) return; // instancia de prueba: no toca el arranque automatico del equipo

  try {
    const cur = app.getLoginItemSettings();
    console.log("[AUTOSTART] Estado detectado al arrancar:", cur);

    if (!cur?.openAtLogin) return;

    const exe = String(cur?.executable || "");
    const isSquirrelUpdateExe =
      process.platform === "win32" &&
      exe &&
      exe.toLowerCase().endsWith("\\update.exe");

    const isExactExe = exe === process.execPath;

    if (!isExactExe && !isSquirrelUpdateExe) {
      console.log(
        "[AUTOSTART] Entrada antigua o extraña detectada. Se desactiva.",
      );
      app.setLoginItemSettings({ openAtLogin: false });
    }
  } catch (e) {
    console.log(
      "[AUTOSTART] Error limpiando autostart antiguo:",
      e?.message || e,
    );
  }
}

function configureAutoStart() {
  if (!app.isPackaged) {
    return { ok: false, reason: "not-packaged" };
  }
  if (IS_MULTI_INSTANCE) {
    return { ok: false, reason: "multi-instance" }; // instancia de prueba: no toca el arranque automatico del equipo
  }

  const cfg = readCfg();
  const want = cfg.autostart !== false; // default ON

  try {
    if (!want) {
      app.setLoginItemSettings({
        openAtLogin: false,
      });

      return { ok: true, enabled: false };
    }

    const autostartArgs = ["--autostart"];

    if (process.platform === "win32") {
      try {
        const exePath = process.execPath;
        const exeName = path.basename(exePath);
        const appFolder = path.dirname(exePath);
        const updateExe = path.resolve(appFolder, "..", "Update.exe");

        if (fs.existsSync(updateExe)) {
          app.setLoginItemSettings({
            openAtLogin: true,
            openAsHidden: false,
            path: updateExe,
            args: [
              "--processStart",
              exeName,
              "--process-start-args",
              autostartArgs.join(" "),
            ],
          });

          return { ok: true, mode: "squirrel" };
        }
      } catch {}
    }

    app.setLoginItemSettings({
      openAtLogin: true,
      openAsHidden: false,
      path: process.execPath,
      args: autostartArgs,
    });

    return { ok: true, mode: "direct" };
  } catch (e) {
    console.log("[AUTOSTART] error:", e);
    return { ok: false, error: e?.message };
  }
}

function bootstrapCurrentUserFromCfg() {
  try {
    const cfg = readCfg();
    currentUser = {
      name: String(
        cfg["auth.username"] || cfg["tpv.lastUser"] || "",
      ).toLowerCase(),
      isAdmin: !!cfg["auth.isAdmin"],
    };
  } catch {}
}

function readStoredScaleConfigFromCfg() {
  const cfg = readCfg();

  return {
    enabled: !!cfg["scale.enabled"],
    portPath: String(cfg["scale.portPath"] || "").trim(),
    baudRate: Number(cfg["scale.baudRate"] || 9600),
    dataBits: Number(cfg["scale.dataBits"] || 8) === 7 ? 7 : 8,
    parity: ["none", "even", "odd", "mark", "space"].includes(
      String(cfg["scale.parity"] || "none").toLowerCase(),
    )
      ? String(cfg["scale.parity"] || "none").toLowerCase()
      : "none",
    stopBits: Number(cfg["scale.stopBits"] || 1) === 2 ? 2 : 1,
    chargeUnit: cfg["scale.chargeUnit"] === "kg" ? "kg" : "g",
    decimalPlaces: Number.isFinite(Number(cfg["scale.decimalPlaces"]))
      ? Number(cfg["scale.decimalPlaces"])
      : 4,
    consumeMode:
      cfg["scale.consumeMode"] === "single" ? "single" : "continuous",
    parserMode:
      cfg["scale.parserMode"] === "delimiter" ? "delimiter" : "timeout",
    delimiter: ["\\r\\n", "\\r", "\\n"].includes(
      String(cfg["scale.delimiter"] || ""),
    )
      ? String(cfg["scale.delimiter"])
      : "\\r\\n",
    interByteMs: Number.isFinite(Number(cfg["scale.interByteMs"]))
      ? Math.max(5, Number(cfg["scale.interByteMs"]))
      : 20,
    sourceUnit: cfg["scale.sourceUnit"] === "kg" ? "kg" : "g",
    reverseReading: !!cfg["scale.reverseReading"],
    conversionFactor: 1,
  };
}

function readStoredCashlogyConfigFromCfg() {
  const cfg = readCfg();

  return {
    enabled: !!cfg["cashlogy.enabled"],
    host: String(cfg["cashlogy.host"] || "127.0.0.1").trim() || "127.0.0.1",
    port: Number.isFinite(Number(cfg["cashlogy.port"]))
      ? Number(cfg["cashlogy.port"])
      : 8092,
    tillCode: Number.isFinite(Number(cfg["cashlogy.tillCode"]))
      ? Number(cfg["cashlogy.tillCode"])
      : 1,
    // Devoluciones por el cajon: encendidas salvo que se apaguen a proposito (Opciones o esta clave a false).
    payoutEnabled: cfg["cashlogy.payoutEnabled"] !== false,
  };
}

async function tryReconnectScaleFromMain(reason = "timer") {
  if (scaleReconnectInFlight) return;

  const now = Date.now();
  if (now - lastScaleReconnectAttemptAt < 5000) return;
  lastScaleReconnectAttemptAt = now;

  const cfg = readStoredScaleConfigFromCfg();
  if (!cfg.enabled || !cfg.portPath) return;

  const state = scaleManager.getState();
  if (state?.enabled && state?.connected) return;

  scaleReconnectInFlight = true;
  try {
    await scaleManager.setEnabled(true, cfg);
    console.log("[SCALE] Reconexion OK desde main (", reason, ")");
  } catch (e) {
    console.log(
      "[SCALE] Reconexion pendiente desde main (",
      reason,
      "):",
      e?.message || String(e),
    );
  } finally {
    scaleReconnectInFlight = false;
  }
}

function startScaleReconnectMonitor() {
  if (scaleReconnectMonitorTimer) return;

  setTimeout(() => {
    tryReconnectScaleFromMain("startup-delay").catch(() => {});
  }, 2500);

  scaleReconnectMonitorTimer = setInterval(() => {
    tryReconnectScaleFromMain("interval").catch(() => {});
  }, 20000);
}

function stopScaleReconnectMonitor() {
  if (!scaleReconnectMonitorTimer) return;
  clearInterval(scaleReconnectMonitorTimer);
  scaleReconnectMonitorTimer = null;
}

async function tryReconnectCashlogyFromMain(reason = "timer") {
  if (cashlogyReconnectInFlight) return;

  const now = Date.now();
  if (now - lastCashlogyReconnectAttemptAt < 5000) return;
  lastCashlogyReconnectAttemptAt = now;

  const cfg = readStoredCashlogyConfigFromCfg();
  if (!cfg.enabled) return;

  const state = cashlogyManager.getState();
  if (state?.enabled && state?.connected) return;

  cashlogyReconnectInFlight = true;
  try {
    await cashlogyManager.setEnabled(true, cfg);
    console.log("[CASHLOGY] Reconexion OK desde main (", reason, ")");
  } catch (e) {
    console.log(
      "[CASHLOGY] Reconexion pendiente desde main (",
      reason,
      "):",
      e?.message || e,
    );
  } finally {
    cashlogyReconnectInFlight = false;
  }
}

function startCashlogyReconnectMonitor() {
  if (cashlogyReconnectMonitorTimer) return;

  setTimeout(() => {
    tryReconnectCashlogyFromMain("startup-delay").catch(() => {});
  }, 2500);

  cashlogyReconnectMonitorTimer = setInterval(() => {
    tryReconnectCashlogyFromMain("interval").catch(() => {});
  }, 20000);
}

function stopCashlogyReconnectMonitor() {
  if (!cashlogyReconnectMonitorTimer) return;
  clearInterval(cashlogyReconnectMonitorTimer);
  cashlogyReconnectMonitorTimer = null;
}

scaleManager.setOnStateChange((payload) => {
  for (const win of BrowserWindow.getAllWindows()) {
    try {
      if (!win || win.isDestroyed()) continue;
      win.webContents.send("scale:state", payload);
    } catch (_) {}
  }
});

cashlogyManager.setOnStateChange((payload) => {
  for (const win of BrowserWindow.getAllWindows()) {
    try {
      if (!win || win.isDestroyed()) continue;
      win.webContents.send("cashlogy:state", payload);
    } catch (_) {}
  }
});

app.whenReady().then(async () => {
  if (!gotTheLock) {
    // Ya hay un TPV en marcha (o terminando de actualizarse): antes este segundo arranque se cerraba sin decir
    // nada y el cajero creia que "el TPV no abre". Ahora se explica y se deja constancia en el servidor.
    logUpdateEventRemote("launch-blocked-second-instance");
    logUpdater("arranque bloqueado: ya hay otra instancia del TPV en marcha (o terminando de actualizarse)");
    try {
      await dialog.showMessageBox({
        type: "info",
        title: "TPV Recipok",
        message: "El TPV ya está abierto o terminando de actualizarse.",
        detail:
          "Espera un minuto: si se está actualizando, se abrirá solo. Si no aparece, reinicia el ordenador.\n\nSi sigue sin funcionar, llama a soporte.",
        buttons: ["Entendido"],
      });
    } catch {}
    app.quit();
    return;
  }

  applyFreshInstallDefaults(); // lo primero: antes de que ninguna tarea de fondo escriba en la configuracion
  installUpdaterFileLogger();
  installPowerWatch();
  logUpdater(`arranque: version ${app.getVersion()}, pid ${process.pid}`);
  verifyPreviousInstallOutcome();
  refreshAntivirusCacheInBackground();
  refreshSmartAppControlStateInBackground();

  bootstrapCurrentUserFromCfg();
  cleanOldAutoStartIfWrong();
  configureAutoStart();

  const updateGate = await runAutoUpdateGate();

  // Si hay instalación en curso, NO abrir el TPV.
  if (updateGate?.installing) {
    console.log(
      "[UPDATER] Instalando actualización. No se abre la ventana principal.",
    );
    return;
  }

  startupNoInternetFlag = !!updateGate?.noInternet;

  createWindow();

  // Tablet reorientada, monitor externo conectado/desconectado... recalcula
  // el auto-escalado solo, sin tener que reiniciar el TPV. Un unico listener
  // (no por ventana) que siempre actua sobre la ventana principal vigente en
  // ese momento.
  screen.on("display-metrics-changed", () => {
    if (mainWin && !mainWin.isDestroyed()) applyAutoZoom(mainWin);
  });

  ensureAppShortcuts(); // verifica/repara acceso directo escritorio + Inicio
  setTimeout(() => maybeSendDiagSnapshot("arranque"), 45000);
  startScaleReconnectMonitor();
  startCashlogyReconnectMonitor();
  startPreCashUpdateRetries();

  if (isCustomerDisplayEnabled()) ensureCustomerWindow();
  registerShortcuts();
  closeSplash();

  // De fondo, sin bloquear el arranque ni el login: ver warmUpPrintPipeline.
  if (!IS_E2E) {
    warmUpPrintPipeline().catch(() => {});
  }
});

app.on("window-all-closed", () => {
  // ✅ Si estamos recreando la ventana (toggle kiosk), NO quitamos la app
  if (isRecreatingWindow) return;

  if (process.platform !== "darwin") app.quit();
});

function escposOpenDrawerBuffer(pin = 0, t1 = 25, t2 = 250) {
  const m = pin === 1 ? 1 : 0;
  const a = Math.max(0, Math.min(255, Number(t1) || 25));
  const b = Math.max(0, Math.min(255, Number(t2) || 250));
  return Buffer.from([0x1b, 0x70, m, a, b]);
}

function registerShortcuts() {
  // Evita doble registro si reinicias ventana, etc.
  globalShortcut.unregisterAll();

  const ok = globalShortcut.register("Control+Alt+Q", async () => {
    if (!mainWin || mainWin.isDestroyed()) return;

    let guards = { cashOpen: false, parkedCount: 0 };
    try {
      guards = await mainWin.webContents.executeJavaScript(
        "window.__TPV_GUARDS__ && window.__TPV_GUARDS__()",
      );
      guards = guards || { cashOpen: false, parkedCount: 0 };
    } catch (_) {}

    if (guards.cashOpen) {
      mainWin.webContents.send("tpv:guard", {
        title: "Terminal abierta",
        text: "No puedes cerrar el programa hasta que cierres la caja.",
      });
      return;
    }

    if ((guards.parkedCount || 0) > 0 && !guards.allowCloseWithParked) {
      mainWin.webContents.send("tpv:guard", {
        title: "Tickets aparcados",
        text: "No puedes cerrar el programa hasta recuperar o eliminar los tickets aparcados.",
      });
      return;
    }

    // La pantalla de cliente bloquea su propio cierre mientras siga activada
    // (para que un cliente no la cierre sin querer) -- eso mismo frenaria
    // app.quit() de seguir abierta, dejando este atajo de emergencia sin
    // efecto justo cuando mas falta hace.
    destroyCustomerWindow();
    app.quit();
  });

  if (!ok) console.log("No se pudo registrar Control+Alt+Q");

  // Atajo de emergencia SOLO para la pantalla de cliente: si por lo que sea
  // se queda tapando toda la pantalla (p.ej. solo hay 1 monitor y "2
  // pantallas" se activo igualmente), esto la cierra al momento sin tener
  // que cerrar el TPV entero ni perder el ticket en curso. No depende de
  // login/caja porque el problema es precisamente no poder interactuar con
  // el TPV para nada.
  const okCustomer = globalShortcut.register("Control+Alt+Shift+P", () => {
    console.log(
      "[SHORTCUT] Control+Alt+Shift+P -- cerrando pantalla de cliente de emergencia.",
    );
    writeCfg({ customerDisplay: false });
    destroyCustomerWindow();
    try {
      mainWin?.webContents?.send("customer:forceClosed");
    } catch {}
  });

  if (!okCustomer) console.log("No se pudo registrar Control+Alt+Shift+P");
}

ipcMain.handle("tpv:openCashDrawer", async (_event, { deviceName }) => {
  // Modo pruebas (npm start + toggle): no abrir el cajon fisico en la oficina.
  if (isDevTicketPreviewActive()) {
    return { ok: true, mocked: true, devPreview: true, deviceName };
  }

  // Windows: deviceName = nombre impresora
  // Linux: deviceName opcional (si viene vacío, autodetecta)

  if (process.platform === "win32") {
    if (!deviceName) return { ok: false, error: "Falta deviceName" };

    // Cadena de dos programas auxiliares equivalentes (el diminuto primero, el de 64 MB como plan B): ver drawer_helpers.js
    const assetsDir = app.isPackaged ? path.join(process.resourcesPath, "assets") : path.join(__dirname, "assets");
    const drawerRes = await openDrawerViaHelpers(deviceName, drawerHelpers.defaultHelpers(assetsDir));
    // Estado de la impresora para Windows (sin conexion, sin papel...): solo hace falta cuando FALLA la apertura, asi que un cajon que abre bien
    // no espera nunca a esta consulta (puede tardar si la cola de impresion va lenta). Nunca debe retrasar ni romper nada.
    try {
      if (!drawerRes.ok && mainWin && !mainWin.isDestroyed()) {
        const list = await Promise.race([
          mainWin.webContents.getPrintersAsync(),
          new Promise((r) => setTimeout(() => r([]), 1500)),
        ]);
        const p = (list || []).find((x) => x.name === deviceName);
        drawerRes.printerStatus = p ? diagnostics.decodePrinterStatus(p.status) : "no-instalada";
      }
    } catch (_) {}
    try {
      if (drawerRes.ok) { drawerStats.ok += 1; drawerStats.lastOkAt = Date.now(); } else { drawerStats.fail += 1; drawerStats.lastFailAt = Date.now(); }
      drawerStats.lastVia = String(drawerRes.via || "");
      drawerStats.lastMs = Number(drawerRes.ms) || 0;
      if (drawerRes.printerStatus) drawerStats.lastStatus = String(drawerRes.printerStatus);
    } catch (_) {}
    return drawerRes;
  }

  if (process.platform === "linux") {
    // En Linux abrimos cajón vía CUPS RAW usando el nombre de impresora (deviceName)
    if (!deviceName) {
      return { ok: false, error: "Falta deviceName (nombre de impresora)" };
    }

    // ESC p m t1 t2
    const buf0 = escposOpenDrawerBuffer(0, 25, 250);
    const buf1 = escposOpenDrawerBuffer(1, 25, 250);

    const trySend = (buf) =>
      new Promise((resolve) => {
        const { spawn } = require("child_process");
        const p = spawn("lp", ["-d", deviceName, "-o", "raw"], {
          stdio: ["pipe", "pipe", "pipe"],
        });

        let err = "";
        p.stderr.on("data", (d) => (err += d.toString()));
        p.on("close", (code) => {
          if (code === 0) resolve({ ok: true });
          else resolve({ ok: false, error: err.trim() || `lp exit ${code}` });
        });

        p.stdin.write(buf);
        p.stdin.end();
      });

    // probamos pin 0 y luego pin 1
    let r = await trySend(buf0);
    if (!r.ok) r = await trySend(buf1);

    if (!r.ok) {
      return {
        ok: false,
        error:
          "No se pudo enviar comando al cajón por CUPS. " +
          "Revisa que la impresora exista en Ubuntu con ese nombre.",
      };
    }

    return { ok: true };
  }

  return { ok: false, error: `Sistema no soportado: ${process.platform}` };
});

/* Cola de sincronización */
ipcMain.handle("queue:enqueue", async (_e, item) => {
  const q = readQueue();
  q.push({
    id: crypto.randomUUID?.() || String(Date.now()) + "_" + Math.random(),
    createdAt: new Date().toISOString(),
    attempts: 0,
    status: "pending",
    ...item,
  });
  writeQueue(q);
  return { ok: true, pending: q.filter((x) => x.status === "pending").length };
});

/* ver contador de items en cola */
ipcMain.handle("queue:count", async () => {
  const q = readQueue();
  const pending = q.filter((x) => x.status === "pending").length;
  const error = q.filter((x) => x.status === "error").length;
  return { pending, error, total: q.length };
});

/* listar items de cola (sin consumir) */
ipcMain.handle("queue:list", async () => {
  const q = readQueue();

  const pending = q
    .filter((x) => x.status === "pending" || x.status === "processing")
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );

  const done = q
    .filter((x) => x.status === "done")
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );

  const error = q
    .filter((x) => x.status === "error")
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );

  return { pending, done, error, total: q.length };
});

/* obtener siguiente item pendiente y marcar resuelto*/
ipcMain.handle("queue:next", async () => {
  const q = readQueue();
  const now = Date.now();

  // 1) Si quedó algo en processing (crash / cierre), lo devolvemos a pending
  for (const it of q) {
    if (it.status === "processing") {
      it.status = "pending";
    }
  }

  // 2) Elegir el primer "pending" cuyo nextRetryAt ya haya pasado (o no exista)
  const idx = q.findIndex((x) => {
    if (x.status !== "pending") return false;
    if (!x.nextRetryAt) return true;
    return new Date(x.nextRetryAt).getTime() <= now;
  });

  if (idx === -1) {
    writeQueue(q);
    return { ok: true, item: null };
  }

  q[idx].status = "processing";
  q[idx].attempts = (q[idx].attempts || 0) + 1;
  q[idx].lastAttemptAt = new Date().toISOString();
  writeQueue(q);

  return { ok: true, item: q[idx] };
});

ipcMain.handle("queue:done", async (_e, { id, remote }) => {
  const q = readQueue();
  const idx = q.findIndex((x) => x.id === id);
  if (idx === -1) return { ok: false, error: "No existe item" };
  q[idx].status = "done";
  q[idx].remote = remote || null;
  writeQueue(q);
  return { ok: true };
});

ipcMain.handle("queue:error", async (_e, { id, error }) => {
  const q = readQueue();
  const idx = q.findIndex((x) => x.id === id);
  if (idx === -1) return { ok: false, error: "No existe item" };

  // reintentos: 1, 2, 5, 10 min
  const att = q[idx].attempts || 1;
  const delayMin = att <= 1 ? 1 : att === 2 ? 2 : att === 3 ? 5 : 10;

  q[idx].status = "pending"; // vuelve a pending para reintentar
  q[idx].lastError = String(error || "Error");
  q[idx].nextRetryAt = new Date(Date.now() + delayMin * 60000).toISOString();

  writeQueue(q);
  return { ok: true, nextRetryAt: q[idx].nextRetryAt };
});

ipcMain.handle("app:quit", async () => {
  if (!isAdmin()) return { ok: false, error: "FORBIDDEN" };
  if (!mainWin || mainWin.isDestroyed()) return { ok: false };

  let guards = { cashOpen: false, parkedCount: 0 };
  try {
    guards = await mainWin.webContents.executeJavaScript(
      "window.__TPV_GUARDS__ && window.__TPV_GUARDS__()",
    );
    guards = guards || { cashOpen: false, parkedCount: 0 };
  } catch (_) {}

  if (guards.cashOpen) {
    mainWin.webContents.send("tpv:guard", {
      title: "Terminal abierta",
      text: "No puedes cerrar el programa hasta que cierres la caja.",
    });
    return { ok: false, reason: "cashOpen" };
  }

  if ((guards.parkedCount || 0) > 0 && !guards.allowCloseWithParked) {
    mainWin.webContents.send("tpv:guard", {
      title: "Tickets aparcados",
      text: "No puedes cerrar el programa hasta recuperar o eliminar los tickets aparcados.",
    });
    return { ok: false, reason: "parked" };
  }

  app.quit();
  return { ok: true };
});

ipcMain.handle("updater:getStartupNoInternetFlag", async () => {
  return { noInternet: startupNoInternetFlag };
});

ipcMain.handle("updater:checkManual", async () => {
  try {
    return await runManualUpdateAvailabilityCheck();
  } catch (e) {
    return {
      ok: false,
      reason: "exception",
      message: e?.message || String(e),
    };
  }
});

ipcMain.handle("updater:relaunchForUpdate", async (_event, reason) => {
  try {
    // Quien pidio el reinicio (oferta al cerrar caja, al reanudar, por inactividad, boton «Actualizar»): el arranque que sigue lo
    // incluye en el aviso "update-gate-installing" para poder diagnosticar instalaciones raras.
    try {
      writeCfg({ relaunchReason: { reason: String(reason || "desconocido").slice(0, 40), at: Date.now() } });
    } catch (_) {}
    forceRelaunchForUpdate = true;
    appIsInstallingUpdate = true;
    appInstallingSince = Date.now();

    // Evitar que queden timers/reintentos vivos durante el reinicio.
    stopPreCashUpdateRetries();

    // Cerrar explícitamente la pantalla de cliente para no dejarla colgada.
    destroyCustomerWindow();

    // Forzar cierre de la principal (su guard ya permite cerrar en modo update).
    if (mainWin && !mainWin.isDestroyed()) {
      try {
        mainWin.close();
      } catch {}
    }

    app.relaunch();

    setTimeout(() => {
      try {
        app.exit(0);
      } catch {}
    }, 20000);

    app.quit();
    return { ok: true };
  } catch (e) {
    forceRelaunchForUpdate = false;
    appIsInstallingUpdate = false;
    return {
      ok: false,
      reason: "relaunch-failed",
      message: e?.message || String(e),
    };
  }
});

ipcMain.handle("updater:prefetchDownload", async () => {
  try {
    return await runBackgroundPrefetchDownload();
  } catch (e) {
    return {
      ok: false,
      reason: "exception",
      message: e?.message || String(e),
    };
  }
});

ipcMain.handle("updater:pauseBackgroundDownload", async () => {
  pauseBackgroundPrefetch();
  return { ok: true };
});

ipcMain.handle("updater:resumeBackgroundDownload", async () => {
  resumeBackgroundPrefetch();
  return { ok: true };
});

ipcMain.handle("updater:getBackgroundPrefetchStatus", async () => {
  return {
    ready: !!backgroundUpdateReadyVersion,
    readyVersion: backgroundUpdateReadyVersion,
    percent: backgroundPrefetchPercent,
    running: backgroundPrefetchRunning,
  };
});

// Salida de emergencia (ver forceEmergencyRestart mas arriba): cierra y
// reabre el programa SIN pasar por el guard de caja abierta / aparcados
// pendientes. No toca la caja ni los aparcados -- ambos viven en el
// servidor (FacturaScripts / la cola de sincronizacion), no en esta
// ventana, asi que cerrar el proceso local no los pierde ni los altera.
// Pensado solo para cuando el programa deja de responder y el cajero
// necesita reiniciar sin poder primero cobrar/cerrar caja normalmente.
ipcMain.handle("tpv:emergencyRestart", async () => {
  try {
    forceEmergencyRestart = true;

    stopPreCashUpdateRetries();
    destroyCustomerWindow();

    if (mainWin && !mainWin.isDestroyed()) {
      try {
        mainWin.close();
      } catch {}
    }

    app.relaunch();

    setTimeout(() => {
      try {
        app.exit(0);
      } catch {}
    }, 20000);

    app.quit();
    return { ok: true };
  } catch (e) {
    forceEmergencyRestart = false;
    return {
      ok: false,
      reason: "emergency-restart-failed",
      message: e?.message || String(e),
    };
  }
});

// Igual que tpv:emergencyRestart pero SIN reabrir el programa: para quien
// necesita apagarlo de verdad (p.ej. dejar de usar un TPV que esta
// interfiriendo con otro) y no puede cerrar caja. Mismas garantias: no toca la
// caja ni los aparcados, que viven en el servidor.
ipcMain.handle("tpv:emergencyClose", async () => {
  try {
    forceEmergencyRestart = true;

    stopPreCashUpdateRetries();
    destroyCustomerWindow();

    if (mainWin && !mainWin.isDestroyed()) {
      try {
        mainWin.close();
      } catch {}
    }

    setTimeout(() => {
      try {
        app.exit(0);
      } catch {}
    }, 20000);

    app.quit();
    return { ok: true };
  } catch (e) {
    forceEmergencyRestart = false;
    return {
      ok: false,
      reason: "emergency-close-failed",
      message: e?.message || String(e),
    };
  }
});

ipcMain.handle("tpv:attemptQuit", async () => {
  if (!mainWin || mainWin.isDestroyed()) return { ok: true };

  let guards = { cashOpen: false, parkedCount: 0 };
  try {
    guards = await mainWin.webContents.executeJavaScript(
      "window.__TPV_GUARDS__ && window.__TPV_GUARDS__()",
    );
    guards = guards || { cashOpen: false, parkedCount: 0 };
  } catch (_) {}

  if (guards.cashOpen) {
    mainWin.webContents.send("tpv:guard", {
      title: "Terminal abierta",
      text: "No puedes cerrar el programa hasta que cierres la caja.",
    });
    return { ok: false, blocked: "cashOpen" };
  }

  if ((guards.parkedCount || 0) > 0 && !guards.allowCloseWithParked) {
    mainWin.webContents.send("tpv:guard", {
      title: "Tickets aparcados",
      text: "No puedes cerrar el programa hasta recuperar o eliminar los tickets aparcados.",
    });
    return { ok: false, blocked: "parked" };
  }

  app.quit();
  return { ok: true };
});

app.on("will-quit", () => {
  stopScaleReconnectMonitor();
  stopCashlogyReconnectMonitor();
  try {
    // #E# cierra CashlogyConnector y su vigilante tarda hasta 2 min en relanzarlo: si el TPV se cierra para
    // REINICIARSE (actualizacion, reinicio de emergencia) solo se suelta la conexion, igual que hace «Reconectar»
    // en Opciones; asi el cajon vuelve a estar listo en cuanto arranca el TPV. En un cierre normal se manda #E#.
    const restarting = appIsInstallingUpdate || forceRelaunchForUpdate || forceEmergencyRestart;
    cashlogyManager.disconnect({ closeConnector: !restarting });
  } catch {}

  // Red de seguridad: al cerrar la app, nunca dejar viva la ventana cliente.
  try {
    destroyCustomerWindow();
  } catch {}
  globalShortcut.unregisterAll();
});

ipcMain.handle("setup:testPosPrinter", async (_evt, { queueName } = {}) => {
  const target = queueName || "RECIPOK_POS";

  // ✅ WINDOWS: test por webContents.print (sin bash, sin exe externo)
  if (process.platform === "win32") {
    let win = null;
    try {
      const html = `
        <html><body style="font-family: Arial; font-size: 12px;">
          <div><b>PRUEBA RECIPOK</b></div>
          <div>------------------------</div>
          <div>OK</div>
          <div style="margin-top:10px;">${new Date().toLocaleString()}</div>
        </body></html>
      `;
      if (isDirectRasterPrintEnabled()) return await printTicketRasterWin(html, target);
      win = await createHiddenPrintWindow(html);

      const r = await new Promise((resolve) => {
        win.webContents.print(
          { silent: true, deviceName: target, printBackground: true },
          (success, failureReason) => {
            if (!success)
              resolve({
                ok: false,
                error: failureReason || "No se pudo imprimir",
              });
            else resolve({ ok: true });
          },
        );
      });

      return r;
    } catch (e) {
      return { ok: false, error: e?.message || String(e) };
    } finally {
      if (win) {
        try {
          win.close();
        } catch (_) {}
      }
    }
  }

  // ✅ LINUX: script (sin pkexec)
  if (process.platform === "linux") {
    const bundled = app.isPackaged
      ? path.join(
          process.resourcesPath,
          "linux-tools",
          "recipok-pos-printer-test.sh",
        )
      : path.join(
          __dirname,
          "assets",
          "linux-tools",
          "recipok-pos-printer-test.sh",
        );

    const localScript = ensureExecutableCopy(
      bundled,
      "recipok-pos-printer-test.sh",
    );

    return await new Promise((resolve) => {
      const p = spawn("bash", [localScript, target], {
        stdio: ["ignore", "pipe", "pipe"],
      });

      let out = "",
        err = "";
      p.stdout.on("data", (d) => (out += d.toString()));
      p.stderr.on("data", (d) => (err += d.toString()));

      p.on("close", (code) => {
        if (code === 0) resolve({ ok: true, out: out.trim() });
        else resolve({ ok: false, error: (err || `exit ${code}`).trim() });
      });

      p.on("error", (e) =>
        resolve({ ok: false, error: e?.message || String(e) }),
      );
    });
  }

  return { ok: false, error: `Sistema no soportado: ${process.platform}` };
});

ipcMain.handle("ui:setKioskMode", async (_e, enabled) => {
  if (!isAdmin()) return { ok: false, error: "FORBIDDEN" };

  writeCfg({ kioskMode: !!enabled });
  applyKioskMode(mainWin, !!enabled);
  return { ok: true };
});

ipcMain.handle("ui:getZoomInfo", async () => getZoomInfo());

// override: null/"auto" = vuelve al calculo automatico; un numero (0.7-1.5) =
// fijado a mano. Reaplica al instante, sin reiniciar el TPV -- ver
// resolveEffectiveZoomFactor/computeAutoZoomFactor mas arriba.
ipcMain.handle("ui:setZoomOverride", async (_e, override) => {
  if (!isAdmin()) return { ok: false, error: "FORBIDDEN" };

  const value =
    typeof override === "number" && override > 0 ? override : null;
  writeCfg({ uiZoomOverride: value });
  applyAutoZoom(mainWin);
  return { ok: true, effectiveZoom: resolveEffectiveZoomFactor() };
});

function cfgPath() {
  return path.join(app.getPath("userData"), "tpv-config.json");
}
// La pantalla de Opciones dispara ~30 llamadas "cfg:get" seguidas al abrirse,
// y cada una releia y parseaba el JSON entero desde disco. Con el fichero
// aun frio en cache del SO, esa primera tanda de lecturas podia notarse como
// varios segundos de espera. Se cachea en memoria y se invalida al escribir.
let __cfgCache = null;
function readCfg() {
  if (__cfgCache) return __cfgCache;
  try {
    __cfgCache = JSON.parse(fs.readFileSync(cfgPath(), "utf8"));
  } catch {
    __cfgCache = {};
  }
  return __cfgCache;
}
function writeCfg(patch) {
  const cur = readCfg();
  const next = { ...cur, ...patch };
  fs.writeFileSync(cfgPath(), JSON.stringify(next, null, 2), "utf8");
  __cfgCache = next;
  return next;
}

function isCustomerDisplayEnabled() {
  const cfg = readCfg();
  return cfg.customerDisplay === true; // default OFF
}

function getCustomerDisplayThemeMode() {
  const cfg = readCfg();
  return cfg.customerDisplayTheme === "light" ? "light" : "dark";
}

ipcMain.handle("cfg:get", (_e, key) => readCfg()[key]);
ipcMain.handle("cfg:set", (_e, key, value) => writeCfg({ [key]: value }));

ipcMain.handle("scale:listPorts", async () => {
  try {
    const ports = await scaleManager.listPorts();
    return { ok: true, ports };
  } catch (e) {
    return { ok: false, error: e?.message || String(e), ports: [] };
  }
});

ipcMain.handle("scale:getState", async () => {
  try {
    return { ok: true, state: scaleManager.getState() };
  } catch (e) {
    return { ok: false, error: e?.message || String(e), state: null };
  }
});

ipcMain.handle("scale:connect", async (_e, config) => {
  try {
    const state = await scaleManager.connect(config || {});
    return { ok: true, state };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
});

ipcMain.handle("scale:disconnect", async () => {
  try {
    await scaleManager.disconnect();
    return { ok: true, state: scaleManager.getState() };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
});

ipcMain.handle("scale:setEnabled", async (_e, enabled, config) => {
  try {
    const state = await scaleManager.setEnabled(!!enabled, config || null);
    return { ok: true, state };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
});

ipcMain.handle("scale:consumeWeight", async () => {
  try {
    return scaleManager.consumeWeight();
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
});

// Cashlogy — Express Integration only (see js/tpv/cashlogy/cashlogy-protocol.js header):
// setup/status/charge/close. No backoffice or empty-machine command is reachable from
// here on purpose.
ipcMain.handle("cashlogy:getState", async () => {
  try {
    return { ok: true, state: cashlogyManager.getState() };
  } catch (e) {
    return { ok: false, error: e?.message || String(e), state: null };
  }
});

ipcMain.handle("cashlogy:setEnabled", async (_e, enabled, config) => {
  try {
    const state = await cashlogyManager.setEnabled(!!enabled, config || null);
    return { ok: true, state };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
});

ipcMain.handle("cashlogy:connect", async (_e, config) => {
  try {
    const state = await cashlogyManager.connect(config || null);
    return { ok: true, state };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
});

ipcMain.handle("cashlogy:disconnect", async () => {
  try {
    const state = await cashlogyManager.disconnect();
    return { ok: true, state };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
});

ipcMain.handle("cashlogy:getMachineStatus", async () => {
  try {
    const status = await cashlogyManager.getMachineStatus();
    return { ok: true, status };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
});

// amount goes in euros (units, not cents) — cashlogy-protocol.js converts to the cents
// the wire protocol actually uses. opts covers the optional #C# screen flags.
ipcMain.handle("cashlogy:charge", async (_e, amount, opts) => {
  try {
    const result = await cashlogyManager.charge(amount, opts || {});
    return { ok: true, result };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
});

// Devolucion: el cajon ENTREGA `amount` euros al cliente. Solo el importe cruza el IPC (sin opciones de
// trama como en cobrar) y se valida aqui tambien: esta orden mueve dinero hacia fuera.
ipcMain.handle("cashlogy:payout", async (_e, amount) => {
  try {
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0 || n > 100000) {
      return { ok: false, error: "cashlogy: invalid payout amount" };
    }
    const result = await cashlogyManager.payout(n);
    return { ok: true, result };
  } catch (e) {
    return { ok: false, error: e?.message || String(e), operationNumber: e?.operationNumber ?? null };
  }
});

function ensureExecutableCopy(srcPath, dstName) {
  const dstDir = path.join(app.getPath("userData"), "linux-tools");
  if (!fs.existsSync(dstDir)) fs.mkdirSync(dstDir, { recursive: true });

  const dstPath = path.join(dstDir, dstName);

  // Copia si no existe o si cambió tamaño/mtime (simple)
  let needCopy = true;
  if (fs.existsSync(dstPath)) {
    try {
      const a = fs.statSync(srcPath);
      const b = fs.statSync(dstPath);
      needCopy = a.size !== b.size;
    } catch (_) {}
  }
  if (needCopy) fs.copyFileSync(srcPath, dstPath);

  try {
    fs.chmodSync(dstPath, 0o755);
  } catch (_) {}
  return dstPath;
}

function lpRawUser(deviceName, buffer) {
  return new Promise((resolve) => {
    if (!deviceName) return resolve({ ok: false, error: "Falta deviceName" });

    const p = spawn("lp", ["-d", deviceName, "-o", "raw"], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stderr = "";
    p.stderr.on("data", (d) => (stderr += d.toString()));

    p.on("close", (code) => {
      if (code === 0) resolve({ ok: true });
      else resolve({ ok: false, error: (stderr || `lp exit ${code}`).trim() });
    });

    p.stdin.write(buffer);
    p.stdin.end();
  });
}

function getIndexHtmlPath() {
  const candidates = [
    path.join(__dirname, "index.html"),
    path.join(__dirname, "src", "index.html"),
    path.join(app.getAppPath(), "index.html"),
    path.join(app.getAppPath(), "src", "index.html"),
  ];

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }

  // Log útil
  console.log("No encontré index.html. Probé:", candidates);
  return candidates[0]; // devuelve algo para que el error sea explícito
}

const { pathToFileURL } = require("url");

const APP_MODE_CFG_KEY = "app.mode";

function getConfiguredAppMode() {
  const cfg = readCfg();
  const raw = String(cfg?.[APP_MODE_CFG_KEY] || "")
    .trim()
    .toLowerCase();
  return raw === "mesas" ? "mesas" : "tpv";
}

function getUiEntryPath() {
  const candidates = [
    path.join(__dirname, "index.html"),
    path.join(app.getAppPath(), "index.html"),
    path.join(__dirname, "mesas", "mesas.html"),
    path.join(app.getAppPath(), "mesas", "mesas.html"),
  ];

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }

  return candidates[0];
}

function loadUI(win) {
  const entryPath = getUiEntryPath();
  const url = pathToFileURL(entryPath).toString();

  console.log("Loading UI:", entryPath);
  console.log("Loading URL:", url);

  return win.loadFile(entryPath).catch(console.log);
}

ipcMain.handle("auth:setCurrentUser", async (_e, { user, isAdmin } = {}) => {
  currentUser = {
    name: String(user || "").toLowerCase(),
    isAdmin: !!isAdmin,
  };
  return { ok: true };
});

function isAdmin() {
  return !!currentUser?.isAdmin;
}

ipcMain.handle("cfg:getAutostart", () => {
  const cfg = readCfg();

  return {
    ok: true,
    autostart: cfg.autostart !== false, // default ON
    packaged: app.isPackaged,
  };
});

ipcMain.handle("cfg:setAutostart", (_e, val) => {
  const want = !!val;

  writeCfg({ autostart: want });

  if (!app.isPackaged) {
    console.log("[AUTOSTART] Guardado pero ignorado (dev mode)");
    return {
      ok: true,
      autostart: want,
      packaged: false,
    };
  }

  const result = configureAutoStart();

  return {
    ok: !!result?.ok,
    autostart: want,
    packaged: true,
    result,
  };
});

ipcMain.handle("app:getVersion", () => {
  return {
    ok: true,
    version: app.getVersion(),
    packaged: !!app.isPackaged,
  };
});

function describeDisplay(d, primaryId) {
  return {
    id: d.id,
    isPrimary: d.id === primaryId,
    width: d.bounds.width,
    height: d.bounds.height,
    x: d.bounds.x,
    y: d.bounds.y,
  };
}

// Elige la pantalla para la ventana de cliente. Si el admin ha elegido una
// explícitamente desde Opciones (customerDisplayId) y sigue conectada, se
// respeta esa elección aunque sea la misma que la principal -- el aviso ya
// se lo dimos en el propio selector. Si no hay elección guardada (instalación
// vieja, o la pantalla elegida se desconectó), usamos cualquier otra distinta
// a la principal; si de verdad solo hay una pantalla, NO la usamos en
// silencio (eso fue justo lo que dejó un TPV atascado el 2026-09-18) --
// `explicit` indica si la elección venía de una decisión real del admin.
function resolveCustomerDisplayChoice() {
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const cfg = readCfg();

  const savedId = cfg.customerDisplayId;
  if (savedId != null && savedId !== "") {
    const saved = displays.find((d) => String(d.id) === String(savedId));
    if (saved) return { display: saved, explicit: true };
  }

  const other = displays.find((d) => d.id !== primary.id);
  if (other) return { display: other, explicit: false };

  return { display: primary, explicit: false, onlyOneDisplay: true };
}

let lastCustomerDisplayBlockedReason = null;

async function ensureCustomerWindow() {
  lastCustomerDisplayBlockedReason = null;
  if (IS_E2E_BACKGROUND) return null;
  if (!isCustomerDisplayEnabled()) return null;
  if (customerWin && !customerWin.isDestroyed()) return customerWin;
  if (customerCreating) return null;

  const choice = resolveCustomerDisplayChoice();
  if (choice.onlyOneDisplay && !choice.explicit) {
    lastCustomerDisplayBlockedReason = "NO_SECOND_DISPLAY";
    writeCfg({ customerDisplay: false });
    console.log(
      "[CUSTOMER] Solo se detecta una pantalla y no se ha elegido ninguna desde Opciones -- no se abre encima de la principal.",
    );
    return null;
  }

  customerCreating = true;

  try {
    const isDev = !app.isPackaged;
    const target = choice.display;
    const b = target.bounds;

    customerWin = new BrowserWindow({
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      frame: false,
      show: false,
      backgroundColor: "#0b1220",
      webPreferences: {
        contextIsolation: true,
        preload: path.join(__dirname, "customer_preload.js"),
        sandbox: false,
        devTools: isDev,
      },
    });

    customerWin.on("close", (e) => {
      if (!allowCustomerClose && isCustomerDisplayEnabled()) {
        e.preventDefault();
      }
    });

    customerWin.on("closed", () => {
      customerWin = null;
    });

    customerWin.setMenuBarVisibility(false);
    customerWin.setAutoHideMenuBar(true);
    customerWin.setBounds(b);

    customerWin.once("ready-to-show", () => {
      if (!customerWin || customerWin.isDestroyed()) return;
      customerWin.show();
      try {
        customerWin.setFullScreen(true);
      } catch {}
    });

    customerWin.webContents.on("did-finish-load", () => {
      const themeMode = getCustomerDisplayThemeMode();
      try {
        customerWin?.webContents?.send("customer:theme", themeMode);
      } catch {}

      if (lastCustomerState && customerWin && !customerWin.isDestroyed()) {
        customerWin.webContents.send("customer:state", lastCustomerState);
      }
    });

    await customerWin.loadFile(path.join(__dirname, "customer.html"));

    // red de seguridad
    if (customerWin && !customerWin.isDestroyed()) {
      customerWin.show();
      try {
        customerWin.setFullScreen(true);
      } catch {}
    }

    return customerWin;
  } catch (e) {
    try {
      if (customerWin && !customerWin.isDestroyed()) {
        allowCustomerClose = true;
        customerWin.destroy();
      }
    } catch {}
    customerWin = null;
    return null;
  } finally {
    customerCreating = false;
    allowCustomerClose = false;
  }
}

// Recibe estado desde TPV (renderer) y lo manda a la pantalla cliente
ipcMain.on("customer:setState", async (_e, state) => {
  lastCustomerState = state || null;

  if (!isCustomerDisplayEnabled()) return; // ✅ NO crear si está OFF

  const win = await ensureCustomerWindow();
  if (!win || win.isDestroyed()) return;

  try {
    if (win.webContents.isLoading()) return;
  } catch {}

  win.webContents.send("customer:state", lastCustomerState);
});

function destroyCustomerWindow() {
  if (!customerWin || customerWin.isDestroyed()) {
    customerWin = null;
    allowCustomerClose = false;
    return;
  }

  try {
    allowCustomerClose = true;

    customerWin.removeAllListeners("close");
    customerWin.close();

    if (customerWin && !customerWin.isDestroyed()) {
      customerWin.destroy();
    }
  } catch (e) {
    console.log("[CUSTOMER] error al destruir:", e?.message || e);
  } finally {
    customerWin = null;
    allowCustomerClose = false;
  }
}

ipcMain.handle("customer:getEnabled", async () => {
  return { ok: true, enabled: isCustomerDisplayEnabled() };
});

ipcMain.handle("customer:setEnabled", async (_e, enabled) => {
  if (!isAdmin()) return { ok: false, error: "FORBIDDEN" };

  const val = !!enabled;

  writeCfg({ customerDisplay: val });

  if (val) {
    const win = await ensureCustomerWindow();
    if (!win) {
      return {
        ok: false,
        error: lastCustomerDisplayBlockedReason || "CUSTOMER_WINDOW_FAILED",
        enabled: isCustomerDisplayEnabled(),
      };
    }
    if (lastCustomerState && !win.isDestroyed()) {
      try {
        win.webContents.send("customer:state", lastCustomerState);
      } catch {}
    }
  } else {
    destroyCustomerWindow();
  }

  return { ok: true, enabled: isCustomerDisplayEnabled() };
});

ipcMain.handle("customer:listDisplays", () => {
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const cfg = readCfg();
  return {
    ok: true,
    displays: displays.map((d) => describeDisplay(d, primary.id)),
    savedId: cfg.customerDisplayId != null ? String(cfg.customerDisplayId) : null,
  };
});

ipcMain.handle("customer:setDisplayId", async (_e, id) => {
  if (!isAdmin()) return { ok: false, error: "FORBIDDEN" };

  const displays = screen.getAllDisplays();
  const found = displays.find((d) => String(d.id) === String(id));
  if (!found) return { ok: false, error: "DISPLAY_NOT_FOUND" };

  writeCfg({ customerDisplayId: String(id) });

  // Si la pantalla de cliente ya está abierta, la movemos ya mismo en vez de
  // esperar al próximo activar/desactivar.
  if (customerWin && !customerWin.isDestroyed()) {
    destroyCustomerWindow();
    await ensureCustomerWindow();
  }

  return { ok: true };
});

ipcMain.handle("customer:identifyDisplays", async () => {
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const overlays = displays.map((d, idx) => {
    const b = d.bounds;
    const win = new BrowserWindow({
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      focusable: false,
      show: false,
      webPreferences: { contextIsolation: true, sandbox: true },
    });
    try {
      win.setIgnoreMouseEvents(true);
    } catch {}
    const label = d.id === primary.id ? `${idx + 1} (principal)` : String(idx + 1);
    const html =
      "data:text/html;charset=utf-8," +
      encodeURIComponent(
        `<body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;background:rgba(11,18,32,.55)"><div style="font:bold 22vh sans-serif;color:#fff;text-shadow:0 0 40px #000">${label}</div></body>`,
      );
    win.loadURL(html).then(() => {
      if (!win.isDestroyed()) win.showInactive();
    });
    return win;
  });

  setTimeout(() => {
    overlays.forEach((w) => {
      try {
        if (!w.isDestroyed()) w.destroy();
      } catch {}
    });
  }, 3000);

  return { ok: true, count: overlays.length };
});

ipcMain.handle("customer:getTheme", async () => {
  return { ok: true, mode: getCustomerDisplayThemeMode() };
});

ipcMain.handle("customer:setTheme", async (_e, mode) => {
  const val = mode === "light" ? "light" : "dark";
  writeCfg({ customerDisplayTheme: val });

  if (customerWin && !customerWin.isDestroyed()) {
    try {
      customerWin.webContents.send("customer:theme", val);
    } catch {}
  }

  return { ok: true, mode: val };
});
