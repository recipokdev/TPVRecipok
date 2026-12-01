// Instalacion NUEVA: el kiosco arranca apagado y los productos en «automatico» (rellenan el ancho), decidido al EMPEZAR el arranque.
// Caso real (confiteriaochoa / Los_Remedios, 1-dic-2026): una instalacion nueva arranco en kiosco porque, al crear la ventana, las tareas de fondo ya habian escrito
// en la configuracion y el TPV dejo de verla como nueva. Abre el TPV (perfil nuevo y aislado, sin tocar la demo) y mira lo que se guardo. Uso: node tools/tests/run-fresh-install.js
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.join(__dirname, "..", "..");
const { _electron: electron } = require("playwright");

let okN = 0;
let failN = 0;
function check(name, cond, extra) {
  if (cond) { okN++; console.log("[OK]   " + name); }
  else { failN++; console.log("[FAIL] " + name + (extra !== undefined ? " -> " + (typeof extra === "string" ? extra : JSON.stringify(extra)) : "")); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // ---- orden en el codigo: lo primero del arranque, antes de las tareas de fondo y de la comprobacion de actualizaciones
  const main = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
  const iFresh = main.indexOf("  applyFreshInstallDefaults(); // lo primero");
  const iAv = main.indexOf("  refreshAntivirusCacheInBackground();");
  const iSac = main.indexOf("  refreshSmartAppControlStateInBackground();");
  const iGate = main.indexOf("  const updateGate = await runAutoUpdateGate();");
  check("main.js decide si la instalacion es nueva ANTES de las tareas de fondo (antivirus, control de Windows) y de la comprobacion de actualizaciones", iFresh > 0 && iAv > iFresh && iSac > iFresh && iGate > iFresh, { iFresh, iAv, iSac, iGate });

  // ---- perfil nuevo: se guardan los valores de instalacion nueva
  const userData = path.join(os.tmpdir(), `tpvrecipok-fresh-${Date.now()}`);
  fs.mkdirSync(userData, { recursive: true });
  const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: userData, TPV_RUN_BACKGROUND: "1" };
  for (const k of ["TPV_E2E", "TPV_E2E_USER_DATA", "TPV_MODE", "ELECTRON_RUN_AS_NODE"]) delete env[k];
  let app = null;
  try {
    app = await electron.launch({ args: [ROOT], cwd: ROOT, env });
    const pid = app.process().pid;
    const cfgFile = path.join(userData, "tpv-config.json");
    let cfg = null;
    for (let i = 0; i < 60 && !cfg; i++) {
      try { cfg = JSON.parse(fs.readFileSync(cfgFile, "utf8")); } catch (e) { await sleep(500); }
    }
    check("Un perfil nuevo crea su configuracion al arrancar", !!cfg, "sin fichero");
    check("Instalacion nueva: el kiosco queda APAGADO (se ve la barra de tareas)", cfg && cfg.kioskMode === false, cfg && cfg.kioskMode);
    check("Instalacion nueva: los productos arrancan en «automatico» (rellenan el ancho, sin hueco a la derecha)", cfg && cfg["ui.productTileColumns"] === -1, cfg && cfg["ui.productTileColumns"]);
    // pasado un rato (las tareas de fondo ya han escrito sus cosas) los valores siguen ahi
    await sleep(6000);
    let cfg2 = null;
    try { cfg2 = JSON.parse(fs.readFileSync(cfgFile, "utf8")); } catch (e) {}
    check("... y siguen igual cuando las tareas de fondo ya han escrito en la configuracion", cfg2 && cfg2.kioskMode === false && cfg2["ui.productTileColumns"] === -1, cfg2 && { k: cfg2.kioskMode, c: cfg2["ui.productTileColumns"], claves: Object.keys(cfg2).length });
    try { require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch (e) {}
  } catch (e) {
    check("El TPV arranca con un perfil nuevo", false, String((e && e.message) || e).slice(0, 200));
  }
  try { fs.rmSync(userData, { recursive: true, force: true }); } catch (e) {}

  console.log(`\nRESULTADO: ${okN} OK, ${failN} FAIL`);
  process.exit(failN ? 1 : 0);
})();
