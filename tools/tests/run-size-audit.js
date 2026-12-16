// run-size-audit.js -- herramienta MANUAL (no esta en la bateria): abre las ventanas del TPV en varios TAMANOS DE PANTALLA DE ORDENADOR, saca una captura de cada una y detecta
// automaticamente lo que se sale de la ventana o de la pantalla, el texto cortado, los botones montados unos sobre otros y los botones que quedan inalcanzables.
// Datos de ejemplo, sin red. Uso: node tools/tests/run-size-audit.js [carpeta] [tamanos 1920x1080,1366x768,...] [solo-escenas-separadas-por-coma] [--dark]
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os"), https = require("https"), fs = require("fs");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const DARK = process.argv.includes("--dark");
// --assert: modo de prueba (batería). Cada ventana x tamano es una comprobacion: falla si hay avisos que no sean falsos positivos conocidos. Termina con codigo 1 si algo falla.
const ASSERT = process.argv.includes("--assert");
const KNOWN_FALSE_POSITIVES = [/pay-amount/, /qwertyDisplay/, /^mesas-/];
let ok = 0, fail = 0;
const OUT = path.resolve(!args[0] || args[0] === "-" ? path.join(os.tmpdir(), "auditoria-tamanos") : args[0]); // "-" = carpeta temporal
// Tamanos por defecto = lo que de verdad ve el programa: el TPV aplica un zoom automatico (70-100 %, referencia 1366x768, ver computeAutoZoomFactor en main.js), asi que una pantalla fisica
// de 800x600 trabaja con ~1143x857 px de CSS y una de 1024x600 con ~1365x800. Para forzar tamanos extremos: segundo argumento.
const SIZES = String(args[1] || "1920x1080,1536x864,1366x768,1301x731,1143x857").split(",").map((s) => s.trim().split("x").map(Number));
const ONLY = String(args[2] || "").split(",").map((s) => s.trim()).filter(Boolean);
fs.mkdirSync(OUT, { recursive: true });
let kill = () => {};
const FIX = path.join(__dirname, "fixtures");
const server = https.createServer({ key: fs.readFileSync(path.join(FIX, "mock-api-test.key")), cert: fs.readFileSync(path.join(FIX, "mock-api-test.crt")) }, (req, res) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Token, Accept, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  res.writeHead(200, { ...cors, "Content-Type": "application/json" });
  res.end(JSON.stringify(/\/api\/3\/?$/.test(req.url.split("?")[0]) ? { resources: ["familias", "productos", "variantes", "tpvterminales", "stocks", "tpvagentes", "impuestos", "empresas"] } : []));
});

// Escenas (las mismas que la auditoria de modo noche): open = codigo que se ejecuta en la pagina para abrir la ventana; force = ids de overlays estaticos que se fuerzan a verse.
const SCENES = [
  { n: "principal", open: "" },
  { n: "aparcados", open: "openParkedModal(); await new Promise(r=>setTimeout(r,800));" },
  { n: "aparcados-resumen", open: "openParkedModal(); await new Promise(r=>setTimeout(r,800)); document.getElementById('parkedSummaryBtn').click(); await new Promise(r=>setTimeout(r,1200));" },
  { n: "historial-tickets", open: "await openTicketsModal(); await new Promise(r=>setTimeout(r,800));" },
  { n: "opciones", open: "await openOptions(); await new Promise(r=>setTimeout(r,1200));" },
  { n: "caja-abrir", open: "openCashOpenDialog('open');" },
  { n: "caja-cerrar", open: "openCashOpenDialog('close');" },
  { n: "caja-movimiento", open: "openCashMoveDialog();" },
  { n: "impresora", open: "openPrinterPicker();" },
  { n: "email-config", open: "openEmailConfigModal();" },
  { n: "dividir-ticket", open: "", force: ["splitTicketOverlay"] },
  { n: "comanda", open: "", force: ["comandaOverlay"] },
  { n: "familias-terminal", open: "openTerminalFamiliesDialog();" },
  { n: "mensaje", open: "showMessageModal('Titulo de ejemplo','Texto de ejemplo del mensaje con varias palabras para ver el contraste.');" },
  { n: "encargos-lista", open: "await window.__encReady; TPV_ENCARGOS.openList(); await new Promise(r=>setTimeout(r,1500));" },
  { n: "cobro-real", open: "openPayModal(18.5, {}); await new Promise(r=>setTimeout(r,1200));" },
  { n: "mesas-mapa", open: "await setMesasInlineModeEnabled(true,{persist:false,saveOutgoingSnapshot:false,restoreIncomingSnapshot:false}); setMesasInlineView('mapa',{persist:false}); await new Promise(r=>setTimeout(r,2500));" },
  { n: "mesas-transacciones", open: "setMesasInlineView('transacciones',{persist:false}); await new Promise(r=>setTimeout(r,2000));" },
  { n: "encargos-nuevo", open: "", force: ["encargoWizardOverlay"] },
  { n: "encargos-detalle", open: "await window.__encReady; await TPV_ENCARGOS.openDetail(7); await new Promise(r=>setTimeout(r,1500));" },
  { n: "encargos-ayuda", open: "", force: ["encargoHelpOverlay"] },
  { n: "encargos-destino", open: "", force: ["encargoDestOverlay"] },
  { n: "encargos-resultado", open: "", force: ["encargoResultOverlay"] },
  { n: "encargos-novedad", open: "", force: ["encargosNoveltyOverlay"] },
  { n: "encargos-hoy", open: "", force: ["encargosTodayOverlay"] },
  { n: "cobro", open: "", force: ["payOverlay"] },
  { n: "post-cobro", open: "", force: ["postPayOverlay"] },
  { n: "cobro-editar", open: "", force: ["payEditOverlay"] },
  { n: "teclado-numerico", open: "", force: ["numPadOverlay"] },
  { n: "teclado-qwerty", open: "", force: ["qwertyOverlay"] },
  { n: "login", open: "", force: ["loginOverlay"] },
  { n: "terminal", open: "", force: ["terminalOverlay"] },
  { n: "agentes", open: "", force: ["agentButtonsOverlay"] },
  { n: "observacion-aparcar", open: "", force: ["parkObsOverlay"] },
  { n: "precio-editar", open: "", force: ["priceEditOverlay"] },
  { n: "aparcar-grid", open: "", force: ["productsGridParkingOverlay"] },
  { n: "reconexion", open: "", force: ["reconnectOverlay"] },
  { n: "servicio-suspendido", open: "", force: ["serviceSuspendedOverlay"] },
  { n: "factura-email", open: "", force: ["invoiceEmailOverlay"] },
  { n: "email", open: "", force: ["emailOverlay"] },
  { n: "cashlogy", open: "", force: ["cashlogyChoiceOverlay"] },
  { n: "cierre-confirmar", open: "", force: ["cashCloseConfirmOverlay"] },
  { n: "devolucion", open: "", force: ["refundOverlay"] },
];

// Codigo que se ejecuta en la pagina: devuelve los problemas de tamano de la ventana superior visible.
const AUDIT = `(() => {
  const vw = innerWidth, vh = innerHeight;
  const vis = (el) => { const cs = getComputedStyle(el); if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.1) return false; const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  const sig = (el) => { const parts = []; for (let e = el, i = 0; e && i < 2 && e !== document.body; e = e.parentElement, i++) parts.unshift(e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\\s+/).slice(0, 2).join(".") : "")); return parts.join(" > "); };
  let top = null, topZ = -1;
  document.querySelectorAll("body *").forEach((e) => { const cs = getComputedStyle(e); if (cs.position !== "fixed" || !vis(e)) return; const r = e.getBoundingClientRect(); if (r.width < innerWidth * 0.3 || r.height < innerHeight * 0.3) return; const z = parseInt(cs.zIndex, 10) || 0; if (z >= topZ) { top = e; topZ = z; } });
  let root = (window.__AUDIT_ROOT && vis(window.__AUDIT_ROOT)) ? window.__AUDIT_ROOT : top;
  const mainScreen = !root;
  if (mainScreen) { root = document.body; }
  // panel = el hijo visible mas grande del overlay (si el propio overlay no es ya la ventana)
  let panel = root; let best = 0;
  if (!mainScreen) for (const c of root.children) { if (!vis(c)) continue; const r = c.getBoundingClientRect(); if (r.width * r.height > best) { best = r.width * r.height; panel = c; } }
  const pr = mainScreen ? { left: 0, top: 0, right: vw, bottom: vh, width: vw, height: vh } : panel.getBoundingClientRect();
  const found = new Map();
  if (mainScreen && (document.documentElement.scrollWidth > vw + 2)) found.set("DOC", { kind: "PANTALLA-DESBORDA-LATERAL", sig: "document", count: 1, text: "", ancho: document.documentElement.scrollWidth, vista: vw });
  const add = (kind, el, extra) => { const key = kind + "|" + sig(el); const prev = found.get(key); if (prev) { prev.count++; return; } found.set(key, { kind, sig: sig(el), count: 1, text: (el.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 36), ...extra }); };
  if (pr.right > vw + 1 || pr.left < -1 || pr.bottom > vh + 1 || pr.top < -1) add("VENTANA-FUERA-DE-PANTALLA", panel, { rect: [Math.round(pr.left), Math.round(pr.top), Math.round(pr.right), Math.round(pr.bottom)], vista: [vw, vh] });
  const scrollY = (el) => { for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); if (/(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 2) return true; } return false; };
  const inter = [];
  panel.querySelectorAll("*").forEach((el) => {
    if (!vis(el)) return;
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    const isInter = /^(BUTTON|INPUT|SELECT|TEXTAREA|A)$/.test(el.tagName) || el.getAttribute("role") === "button";
    if (isInter && r.width > 4 && r.height > 4) inter.push({ el, r });
    // texto cortado: overflow oculto con contenido mas ancho que la caja (puntos suspensivos incluidos)
    const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
    if (own && el.scrollWidth > el.clientWidth + 2 && /(hidden|clip)/.test(cs.overflowX) && el.clientWidth > 0) add("TEXTO-CORTADO", el, { ancho: el.clientWidth, contenido: el.scrollWidth, elipsis: cs.textOverflow === "ellipsis" });
    // texto que se sale de su propia caja sin recortarse (se pisa con lo de al lado)
    if (own && el.scrollWidth > el.clientWidth + 6 && cs.overflowX === "visible" && cs.display !== "inline" && el.clientWidth > 0) add("TEXTO-DESBORDA", el, { ancho: el.clientWidth, contenido: el.scrollWidth });
    // cualquier cosa que se sale del panel por los lados
    if ((r.right > pr.right + 2 || r.left < pr.left - 2) && !el.closest("[data-scroll-x]")) { let sx = false; for (let e = el.parentElement; e && e !== panel.parentElement; e = e.parentElement) { if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(e).overflowX) && e !== document.body) { const er = e.getBoundingClientRect(); if (er.right <= pr.right + 2 && er.left >= pr.left - 2) { sx = true; break; } } } if (!sx) add("FUERA-DEL-PANEL-LATERAL", el, { fuera: Math.round(Math.max(r.right - pr.right, pr.left - r.left)) }); }
    // botones / campos que no se alcanzan: por debajo de la pantalla o del panel y sin zona con scroll que los lleve
    if (isInter && !scrollY(el) && (r.bottom > Math.min(vh, pr.bottom) + 2 || r.top < Math.max(0, pr.top) - 2)) add("INALCANZABLE-VERTICAL", el, { fuera: Math.round(r.bottom - Math.min(vh, pr.bottom)) });
  });
  for (let i = 0; i < inter.length; i++) for (let j = i + 1; j < inter.length; j++) {
    const a = inter[i], b = inter[j];
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
    if (scrollY(a.el) !== scrollY(b.el)) continue; // lo que se desplaza pasa por detras del pie fijo: normal
    const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (ox > 3 && oy > 3) add("BOTONES-MONTADOS", a.el, { con: sig(b.el), solape: [Math.round(ox), Math.round(oy)] });
  }
  return { root: sig(root), panel: sig(panel), panelRect: [Math.round(pr.width), Math.round(pr.height)], issues: Array.from(found.values()).slice(0, 40) };
})()`;

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kill(); try { server.close(); } catch {} process.exit(1); }, 1700000);
  let app = null;
  const report = {};
  try {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const mockBase = `https://127.0.0.1:${server.address().port}/demo/api/3`;
    const env = { ...process.env, TPV_E2E: "1", TPV_MODE: "demo", TPV_E2E_BACKGROUND: "1", TPV_E2E_REQUIRE_ONLINE: "0", TPV_E2E_ALLOW_WRITES: "0",
      TPV_E2E_BASE_URL: "https://127.0.0.1:9/demo/api/3", TPV_E2E_API_KEY: "", TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-size-${Date.now()}`) };
    app = await electron.launch({ args: [ROOT, "--ignore-certificate-errors"], cwd: ROOT, env });
    const pid = app.process().pid;
    kill = () => { try { require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {} };
    let win = null; const t0 = Date.now();
    while (!win && Date.now() - t0 < 45000) {
      for (const w of app.windows()) { try { if (await w.evaluate(() => !!document.getElementById("cashHeaderBtn"))) { win = w; break; } } catch {} }
      if (!win) await sleep(300);
    }
    if (!win) throw new Error("No se encontro la ventana principal");
    await sleep(2000);
    await win.evaluate(({ mockBase, dark }) => {
      window.RECIPOK_API = Object.assign(window.RECIPOK_API || {}, { baseUrl: mockBase, apiKey: "K-PRUEBA" });
      reportClientEvent = () => {};
      getCurrentSlugForReservations = () => "demo";
      applyThemeMode(dark ? "dark" : "light", { persist: false });
      setInterval(() => { try { TPV_STATE.offline = false; } catch {} }, 100);
      try { startParkedModalAutoSync = () => {}; } catch {}
      window.__encReady = (async () => { try { await window.TPV_CFG.set('ui.encargosEnabled', true); await window.TPV_ENCARGOS.loadEnabled(); } catch (e) { window.__encErr = String(e); } })();
      const today = new Date().toISOString().slice(0, 10);
      const order = { id: 7, orderCode: "E-007", customerName: "Cliente de ejemplo con un nombre bastante largo", customerPhone: "600123123", pickupAt: today + " 18:30:00", status: "pendiente", total: 42.5, collected: 10, pending: 32.5, notes: "Sin sal", dayNo: 1, dayKey: today, sortPos: 1 };
      const orig = fetchWithTimeout;
      fetchWithTimeout = async (url, opts, t) => {
        const u = String(url);
        const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
        if (u.includes("action=list-customer-orders")) return json({ ok: true, data: [order, { ...order, id: 8, orderCode: "E-008", customerName: "Otro cliente", status: "pendiente", pending: 0 }] });
        if (u.includes("action=get-customer-order")) return json({ ok: true, data: order });
        return orig(url, opts, t);
      };
    }, { mockBase, dark: DARK });

    const closeAll = () => win.evaluate(() => {
      document.querySelectorAll('[id$="Overlay"]').forEach((e) => e.classList.add("hidden"));
      document.querySelectorAll(".parked-summary-dialog, .modal-backdrop, .msg-overlay-dyn").forEach((d) => d.remove());
      try { closeParkedModal(); } catch {}
      try { window.TPV_ENCARGOS && document.getElementById("encargosListOverlay")?.classList.add("hidden"); } catch {}
      window.__AUDIT_ROOT = null;
    }).catch(() => {});

    for (const [W, H] of SIZES) {
      await app.evaluate(({ BrowserWindow }, [w, h]) => { const b = BrowserWindow.getAllWindows()[0]; b.setFullScreen(false); b.unmaximize(); b.setMinimumSize(300, 300); b.setContentSize(w + 700, h); b.center(); }, [W, H]);
      await sleep(500);
      try { await win.setViewportSize({ width: W, height: H }); } catch (e) { console.log("setViewportSize:", String(e.message).slice(0, 80)); }
      await sleep(900);
      const tag = `${W}x${H}`;
      let mesasOn = false;
      const ordered = [...SCENES.filter((s) => !/^mesas-/.test(s.n)), ...SCENES.filter((s) => /^mesas-/.test(s.n))];
      for (const sc of ordered) {
        if (ONLY.length && !ONLY.includes(sc.n)) continue;
        if (mesasOn && !/^mesas-/.test(sc.n)) { await win.evaluate("(async()=>{ await setMesasInlineModeEnabled(false,{persist:false,saveOutgoingSnapshot:false,restoreIncomingSnapshot:false}); })()").catch(() => {}); mesasOn = false; await sleep(900); }
        if (/^mesas-/.test(sc.n)) mesasOn = true;
        await closeAll();
        await sleep(200);
        let err = "";
        try {
          if (sc.open) await win.evaluate(`(async () => { ${sc.open} })()`);
          if (sc.force) await win.evaluate((ids) => { ids.forEach((id) => { const e = document.getElementById(id); if (e) { e.classList.remove("hidden"); if (getComputedStyle(e).display === "none") e.style.display = "flex"; window.__AUDIT_ROOT = e; } }); }, sc.force);
        } catch (e) { err = String(e && e.message || e).slice(0, 160); }
        await sleep(800);
        let res = null;
        try { res = await win.evaluate(AUDIT); } catch (e) { err = err || String(e && e.message || e).slice(0, 160); }
        try { await win.screenshot({ path: path.join(OUT, `${sc.n}__${tag}.png`) }); } catch {}
        (report[sc.n] = report[sc.n] || {})[tag] = { err, ...(res || { issues: [] }) };
        const kinds = {}; (res ? res.issues : []).forEach((i) => { kinds[i.kind] = (kinds[i.kind] || 0) + 1; });
        if (ASSERT) { const bad = (res ? res.issues : []).filter((i) => !KNOWN_FALSE_POSITIVES.some((re) => re.test(i.sig) || re.test(sc.n))); const good = res && !bad.length && !err; good ? ok++ : fail++; console.log(`[${good ? "OK" : "FAIL"}] ${sc.n} a ${tag}${good ? "" : " -> " + (err || JSON.stringify(bad.map((b) => b.kind + " " + b.sig.slice(0, 60))))}`.slice(0, 400)); }
        else console.log(`${tag} ${sc.n}: ${res ? res.issues.length : "?"} avisos ${Object.keys(kinds).length ? JSON.stringify(kinds) : ""}${err ? " (ERR " + err + ")" : ""}`);
      }
      if (mesasOn) { await win.evaluate("(async()=>{ await setMesasInlineModeEnabled(false,{persist:false,saveOutgoingSnapshot:false,restoreIncomingSnapshot:false}); })()").catch(() => {}); await sleep(900); }
      fs.writeFileSync(path.join(OUT, "informe.json"), JSON.stringify(report, null, 2));
    }
  } catch (e) {
    console.log("ERROR", String(e && e.message || e).slice(0, 400));
  } finally {
    clearTimeout(hard); kill(); try { server.close(); } catch {}
    if (ASSERT) { console.log(`RESULTADO: ${ok} OK, ${fail} FAIL`); process.exit(fail || !ok ? 1 : 0); }
    process.exit(0);
  }
})();
