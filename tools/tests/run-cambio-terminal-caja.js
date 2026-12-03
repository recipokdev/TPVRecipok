// run-cambio-terminal-caja.js -- prueba (entra en la bateria): al CAMBIAR DE TERMINAL con la caja cerrada en este equipo, si el terminal al que se
// cambia ya tiene su caja abierta en FacturaScripts, el TPV la recupera solo (antes se veia «Abrir caja» y los productos en gris hasta pulsar el
// boton, que entonces la recuperaba sin pedir importe). Caso real (instalacion nueva en Ochoa, 3-dic-2026): terminal 1 con caja abierta, terminal 2
// sin caja; se entra en el 2 y se cambia al 1. SOLO LEE de FacturaScripts (nunca abre ni cierra una caja); solo toca el estado local del equipo.
// Con 1 TPV, perfil P1, tienda de pruebas (2 terminales; uno con caja abierta). Uso: node tools/tests/run-cambio-terminal-caja.js --store=zz_bateria_tpv
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const TS = require("./test-store");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let okN = 0, failN = 0, kill = () => {};
function check(name, cond, detail) {
  if (cond) { okN++; console.log("[OK]   " + name); } else { failN++; console.log("[FAIL] " + name + (detail !== undefined ? " -> " + JSON.stringify(detail) : "")); }
}

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kill(); process.exit(1); }, 180000);
  try {
    const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), TS.P1), TPV_TEST_LABEL: "A" };
    delete env.TPV_E2E; delete env.TPV_E2E_USER_DATA; delete env.TPV_MODE;
    const app = await electron.launch({ args: [ROOT], cwd: ROOT, env });
    const pid = app.process().pid;
    kill = () => { try { require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {} };
    let win = null; const t0 = Date.now();
    while (!win && Date.now() - t0 < 60000) { for (const w of app.windows()) { try { if (w.url().includes("index.html") && (await w.evaluate(() => !!document.getElementById("cashHeaderBtn")))) { win = w; break; } } catch {} } if (!win) await sleep(500); }
    if (!win) throw new Error("No se abrio la ventana del TPV");
    for (let i = 0; i < 150; i++) { if (await win.evaluate(() => typeof TPV_LOADING !== "undefined" && TPV_LOADING === false && !!window.RECIPOK_API?.apiKey).catch(() => false)) break; await sleep(200); }
    await sleep(2500);

    // Terminales de la tienda y cual tiene caja abierta en FacturaScripts (solo lectura)
    const info = await win.evaluate(async () => {
      const out = { slug: getCurrentSlugForReservations(), terminales: terminals.map((t) => String(t.id)), actual: String(currentTerminal?.id || ""), cajas: {} };
      for (const t of terminals) {
        try { const r = await apiReadLastOpenCajaForTpv(Number(t.id)); const l = Array.isArray(r) ? r : r ? [r] : []; out.cajas[String(t.id)] = l.filter((c) => c && isCajaOpen(c)).map((c) => Number(c.idcaja)); }
        catch (e) { out.cajas[String(t.id)] = "ERR " + e.message; }
      }
      return out;
    });
    if (info.slug !== TS.STORE) throw new Error("La tienda del TPV (" + info.slug + ") no es la de la prueba");
    const conCaja = info.terminales.filter((id) => Array.isArray(info.cajas[id]) && info.cajas[id].length === 1);
    const sinCaja = info.terminales.filter((id) => Array.isArray(info.cajas[id]) && info.cajas[id].length === 0);
    if (!conCaja.length || !sinCaja.length) throw new Error("Hace falta un terminal con caja abierta y otro sin caja: " + JSON.stringify(info));
    const T1 = conCaja[0], T2 = sinCaja[0], caja1 = info.cajas[T1][0];

    const sw = (id) => win.evaluate(async (id) => {
      showTerminalOverlay("terminalSwitch");
      terminalSelect.value = String(id);
      await terminalOkBtn.onclick();
      await new Promise((r) => setTimeout(r, 2500));
      try { hideCashOpenDialog(); } catch {}
      return { terminal: String(currentTerminal?.id || ""), abierta: !!cashSession?.open, cajaId: Number(cashSession?.remoteCajaId || 0) || null, boton: String(document.getElementById("cashHeaderBtn")?.textContent || "").trim() };
    }, id);

    // Estado de partida: en el terminal con caja
    if (info.actual !== T1) await sw(T1);
    const s0 = await win.evaluate(() => ({ terminal: String(currentTerminal?.id || ""), abierta: !!cashSession?.open, cajaId: Number(cashSession?.remoteCajaId || 0) || null }));
    check("Partida: el terminal con caja abierta en el servidor la tiene en el TPV", s0.terminal === T1 && s0.abierta && s0.cajaId === caja1, s0);

    const a = await sw(T2);
    check("Cambio a un terminal SIN caja: se queda cerrada y no abre ninguna sola", a.terminal === T2 && a.abierta === false && a.cajaId === null && /Abrir caja/.test(a.boton), a);

    const srvT2 = await win.evaluate(async (id) => { const r = await apiReadLastOpenCajaForTpv(Number(id)); const l = Array.isArray(r) ? r : r ? [r] : []; return l.filter((c) => c && isCajaOpen(c)).length; }, T2);
    check("El cambio de terminal no ha abierto ninguna caja nueva en el servidor", srvT2 === 0, srvT2);

    const b = await sw(T1);
    check("Cambio de vuelta al terminal CON caja abierta en el servidor: se recupera sola (antes seguia «Abrir caja»)", b.terminal === T1 && b.abierta === true && b.cajaId === caja1 && /Cerrar caja/.test(b.boton), b);

    const guard = require("fs").readFileSync(path.join(ROOT, "renderer.js"), "utf8");
    check("Cambio de terminal y de agente: tras desvincular la caja ajena se busca la del terminal nuevo (recoverCashAfterTerminalChange)", (guard.match(/if \(!\(await detachCashIfOwnedByOtherTerminal\(\)\)\) await recoverCashAfterTerminalChange\(\);/g) || []).length === 2 && /async function recoverCashAfterTerminalChange\(\)/.test(guard));
  } catch (e) { failN++; console.log("[FAIL] error inesperado: " + String((e && e.message) || e).slice(0, 400)); }
  try { kill(); } catch {}
  clearTimeout(hard);
  console.log("RESULTADO: " + okN + " OK, " + failN + " FAIL");
  process.exit(failN ? 1 : 0);
})();
