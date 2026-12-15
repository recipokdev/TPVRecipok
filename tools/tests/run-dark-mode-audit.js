// run-dark-mode-audit.js -- herramienta MANUAL (no esta en la bateria): abre las ventanas del TPV en MODO NOCHE, saca una captura de cada una y detecta
// automaticamente (a) bloques con fondo claro y (b) textos con poco contraste contra su fondo. Datos de ejemplo, sin red.
// Uso: node tools/tests/run-dark-mode-audit.js [carpeta] [solo-escenas-separadas-por-coma]
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os"), https = require("https"), fs = require("fs");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = path.resolve(process.argv[2] || path.join(os.tmpdir(), "auditoria-oscuro"));
const ONLY = String(process.argv[3] || "").split(",").map((s) => s.trim()).filter(Boolean);
fs.mkdirSync(OUT, { recursive: true });
let kill = () => {};
const FIX = path.join(__dirname, "fixtures");
const server = https.createServer({ key: fs.readFileSync(path.join(FIX, "mock-api-test.key")), cert: fs.readFileSync(path.join(FIX, "mock-api-test.crt")) }, (req, res) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Token, Accept, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  res.writeHead(200, { ...cors, "Content-Type": "application/json" });
  res.end(JSON.stringify(/\/api\/3\/?$/.test(req.url.split("?")[0]) ? { resources: ["familias", "productos", "variantes", "tpvterminales", "stocks", "tpvagentes", "impuestos", "empresas"] } : []));
});

// Escenas: open = codigo que se ejecuta en la pagina para abrir la ventana; force = ids de overlays estaticos que se fuerzan a verse.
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
  { n: "mesas-mapa", open: "localStorage.setItem('tpv_theme_mode','dark'); await setMesasInlineModeEnabled(true,{persist:false,saveOutgoingSnapshot:false,restoreIncomingSnapshot:false}); setMesasInlineView('mapa',{persist:false}); await new Promise(r=>setTimeout(r,2500));" },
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

// Codigo que se ejecuta en la pagina: devuelve los elementos problematicos de la ventana superior visible.
const AUDIT = `(() => {
  const lum = (r, g, b) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const parse = (s) => { const m = String(s || "").match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(parseFloat); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const bgOf = (cs) => { let c = parse(cs.backgroundColor); if ((!c || c.a < 0.05) && /gradient/.test(cs.backgroundImage)) { const m = cs.backgroundImage.match(/rgba?\\([^)]+\\)/); if (m) c = parse(m[0]); } return c; };
  const effBg = (el) => { const layers = []; for (let e = el; e; e = e.parentElement) { const c = bgOf(getComputedStyle(e)); if (c && c.a > 0.02) { layers.push(c); if (c.a >= 0.98) break; } } let base = { r: 12, g: 18, b: 30 }; for (let i = layers.length - 1; i >= 0; i--) { const l = layers[i]; base = { r: l.r * l.a + base.r * (1 - l.a), g: l.g * l.a + base.g * (1 - l.a), b: l.b * l.a + base.b * (1 - l.a) }; } return base; };
  const vis = (el) => { const cs = getComputedStyle(el); if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.1) return false; const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth; };
  const sig = (el) => { const parts = []; for (let e = el, i = 0; e && i < 3 && e !== document.body; e = e.parentElement, i++) parts.unshift(e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\\s+/).slice(0, 2).join(".") : "")); return parts.join(" > "); };
  // ventana superior: el contenedor fijo mas grande y visible con mayor z-index
  let top = null, topZ = -1;
  document.querySelectorAll("body *").forEach((e) => { const cs = getComputedStyle(e); if (cs.position !== "fixed" || !vis(e)) return; const r = e.getBoundingClientRect(); if (r.width < innerWidth * 0.6 || r.height < innerHeight * 0.5) return; const z = Number(cs.zIndex) || 0; if (z >= topZ) { top = e; topZ = z; } });
  const root = (window.__AUDIT_ROOT && vis(window.__AUDIT_ROOT)) ? window.__AUDIT_ROOT : top || document.body;
  const found = new Map();
  const add = (kind, el, extra) => { const key = kind + "|" + sig(el); const prev = found.get(key); if (prev) { prev.count++; return; } found.set(key, { kind, sig: sig(el), count: 1, text: (el.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 40), ...extra }); };
  root.querySelectorAll("*").forEach((el) => {
    if (!vis(el)) return;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const bg = bgOf(cs);
    if (bg && bg.a > 0.8 && lum(bg.r, bg.g, bg.b) > 0.78 && r.width * r.height > 900 && !["IMG", "CANVAS", "SVG"].includes(el.tagName)) add("FONDO-CLARO", el, { bg: cs.backgroundColor });
    const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
    if (own) {
      const fg = parse(cs.color); const b = effBg(el);
      if (fg) { const L1 = lum(fg.r, fg.g, fg.b), L2 = lum(b.r, b.g, b.b); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); if (ratio < 3) add("POCO-CONTRASTE", el, { color: cs.color, fondo: "rgb(" + Math.round(b.r) + "," + Math.round(b.g) + "," + Math.round(b.b) + ")", ratio: Number(ratio.toFixed(2)) }); }
    }
  });
  return { root: sig(root), texto: (root.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 160), items: Array.from(found.values()).slice(0, 60) };
})()`;

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kill(); try { server.close(); } catch {} process.exit(1); }, 560000);
  let app = null;
  const report = {};
  try {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const mockBase = `https://127.0.0.1:${server.address().port}/demo/api/3`;
    const env = { ...process.env, TPV_E2E: "1", TPV_MODE: "demo", TPV_E2E_BACKGROUND: "1", TPV_E2E_REQUIRE_ONLINE: "0", TPV_E2E_ALLOW_WRITES: "0",
      TPV_E2E_BASE_URL: "https://127.0.0.1:9/demo/api/3", TPV_E2E_API_KEY: "", TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-dark-${Date.now()}`) };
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
    await win.setViewportSize({ width: 1280, height: 860 }).catch(() => {});
    await win.evaluate((mockBase) => {
      window.RECIPOK_API = Object.assign(window.RECIPOK_API || {}, { baseUrl: mockBase, apiKey: "K-PRUEBA" });
      reportClientEvent = () => {};
      getCurrentSlugForReservations = () => "demo";
      applyThemeMode("dark", { persist: false });
      setInterval(() => { try { TPV_STATE.offline = false; } catch {} }, 100);
      try { startParkedModalAutoSync = () => {}; } catch {}
      window.__encReady = (async () => { try { await window.TPV_CFG.set('ui.encargosEnabled', true); await window.TPV_ENCARGOS.loadEnabled(); } catch (e) { window.__encErr = String(e); } })();
      const today = new Date().toISOString().slice(0, 10);
      const order = { id: 7, orderCode: "E-007", customerName: "Cliente de ejemplo", customerPhone: "600123123", pickupAt: today + " 18:30:00", status: "pendiente", total: 42.5, collected: 10, pending: 32.5, notes: "Sin sal", dayNo: 1, dayKey: today, sortPos: 1, lines: [{ referencia: "POLLO", descripcion: "Pollo asado", cantidad: 2, qty: 2, pvp: 10 }, { referencia: "PAT", descripcion: "Patatas fritas", cantidad: 1, qty: 1, pvp: 4 }], moves: [], methods: {} };
      const orig = fetchWithTimeout;
      fetchWithTimeout = async (url, opts, t) => {
        const u = String(url);
        const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
        if (u.includes("action=list-customer-orders")) return json({ ok: true, data: [order, { ...order, id: 8, orderCode: "E-008", customerName: "Otro cliente", status: "pendiente", pending: 0 }] });
        if (u.includes("action=get-customer-order")) return json({ ok: true, data: order });
        return orig(url, opts, t);
      };
    }, mockBase);

    const closeAll = () => win.evaluate(() => {
      document.querySelectorAll('[id$="Overlay"]').forEach((e) => e.classList.add("hidden"));
      document.querySelectorAll(".parked-summary-dialog, .modal-backdrop, .msg-overlay-dyn").forEach((d) => d.remove());
      try { closeParkedModal(); } catch {}
      try { window.TPV_ENCARGOS && document.getElementById("encargosListOverlay")?.classList.add("hidden"); } catch {}
      window.__AUDIT_ROOT = null;
    }).catch(() => {});

    for (const sc of SCENES) {
      if (ONLY.length && !ONLY.includes(sc.n)) continue;
      await closeAll();
      await sleep(250);
      let err = "";
      try {
        if (sc.open) await win.evaluate(`(async () => { ${sc.open} })()`);
        if (sc.force) await win.evaluate((ids) => { ids.forEach((id) => { const e = document.getElementById(id); if (e) { e.classList.remove("hidden"); if (getComputedStyle(e).display === "none") e.style.display = "flex"; window.__AUDIT_ROOT = e; } }); }, sc.force);
      } catch (e) { err = String(e && e.message || e).slice(0, 160); }
      await sleep(900);
      let res = null;
      try { res = await win.evaluate(AUDIT); } catch (e) { err = err || String(e && e.message || e).slice(0, 160); }
      try { await win.screenshot({ path: path.join(OUT, `${sc.n}.png`) }); } catch {}
      report[sc.n] = { err, ...(res || { items: [] }) };
      console.log(`${sc.n}: ${res ? res.items.length : "?"} avisos${err ? " (ERR " + err + ")" : ""}`);
    }
    fs.writeFileSync(path.join(OUT, "informe.json"), JSON.stringify(report, null, 2));
  } catch (e) {
    console.log("ERROR", String(e && e.message || e).slice(0, 400));
  } finally {
    clearTimeout(hard); kill(); try { server.close(); } catch {}
    process.exit(0);
  }
})();
