// run-encargos-por-terminal.js -- ENCARGOS POR TERMINAL (reglas del jefe, 4-dic-2026) de punta a punta y sin tocar nada real:
// el TPV de verdad (Electron) contra el codigo REAL de servidor de Encargos (paraPlesk/tpv/api/lib/customer_orders*.php, servido
// en local con php-cgi y una MariaDB temporal) y un FacturaScripts de mentira. Tres terminales de la misma empresa; se cambia de
// terminal dentro de la misma ventana.
//   - cada terminal ve solo los encargos que creo o que le han enviado;
//   - un encargo nuevo lo entrega por defecto el terminal que lo crea (sin ventana previa); con «Enviar a otro terminal», dentro
//     del asistente, se elige otro (el boton solo sale si hay mas de un terminal);
//   - a otro terminal va SIN cobrar o cobrado ENTERO (con un anticipo a medias no deja guardar ni cambiar el destino);
//   - enviado y cobrado: no se editan los productos; se recoge solo en el destino; el «?» recuerda las reglas;
//   - la fecha y la hora de recogida van al pedido de FacturaScripts (rkfechaentrega / rkhoraentrega) al crear y al cambiarlas.
// Necesita en este PC: XAMPP (C:\xampp\php\php.exe y C:\xampp\mysql\bin\mysqld.exe) y la carpeta paraPlesk/. Sin ellos se omite
// (sale con 0 y lo dice). Nada de esto habla con plus.recipok.com: ese nombre se resuelve al servidor de mentira de esta prueba.
// Uso: node tools/tests/run-encargos-por-terminal.js      (ENC_SHOTS=carpeta guarda capturas; ENC_TEST_DB_PORT=n usa una MariaDB ya arrancada)
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os"), https = require("https"), fs = require("fs"), net = require("net");
const { spawn, spawnSync, execSync } = require("child_process");
const { _electron: electron } = require("playwright");
const { emitVerdict } = require("./battery/verdict.js");
const ROOT = path.resolve(__dirname, "..", "..");
const FIX = path.join(__dirname, "fixtures");
const PHP = process.env.ENC_PHP || "C:\\xampp\\php\\php.exe";
const PHP_CGI = path.join(path.dirname(PHP), "php-cgi.exe");
const STUB = path.join(__dirname, "fixtures", "encargos-api-stub.php");
const MYSQL_BIN = process.env.ENC_MYSQL_BIN || "C:\\xampp\\mysql\\bin";
const LIB = path.join(ROOT, "paraPlesk", "tpv", "api", "lib");
const SHOTS = process.env.ENC_SHOTS || "";
const SLUG = "zzenc";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cleanups = [];
const cleanup = () => { while (cleanups.length) { try { cleanups.pop()(); } catch {} } };
const killTree = (pid) => { try { execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {} };
const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.once("error", rej); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
const waitPort = async (port, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const ok = await new Promise((r) => { const c = net.connect(port, "127.0.0.1"); c.once("connect", () => { c.destroy(); r(true); }); c.once("error", () => r(false)); }); if (ok) return true; await sleep(300); } return false; };

const missing = [];
if (!fs.existsSync(PHP) || !fs.existsSync(PHP_CGI)) missing.push("PHP de XAMPP (php.exe y php-cgi.exe)");
if (!fs.existsSync(path.join(LIB, "customer_orders_db.php"))) missing.push("paraPlesk/tpv/api/lib");
if (!process.env.ENC_TEST_DB_PORT && !fs.existsSync(path.join(MYSQL_BIN, "mysqld.exe"))) missing.push("MariaDB de XAMPP");
if (missing.length) {
  console.log(`OMITIDA: falta en este PC: ${missing.join(", ")}.`);
  emitVerdict([[`Prueba omitida (falta ${missing.join(", ")})`, true]]);
  process.exit(0);
}

// ---- FacturaScripts de mentira (lo justo para Encargos) + pasarela a la API de Encargos en PHP
const TERMINALS = [
  { idtpv: 1, name: "Sierpes 1", codalmacen: "ALG", codcliente: "1" },
  { idtpv: 2, name: "Sierpes 2", codalmacen: "ALG", codcliente: "1" },
  { idtpv: 3, name: "Remedios", codalmacen: "ALG", codcliente: "1" },
];
const DATA = {
  familias: [{ codfamilia: "PAST", descripcion: "Pastelería", tpv_show: true }],
  productos: [{ idproducto: 1, referencia: "R-55", descripcion: "Tarta", codfamilia: "PAST", codimpuesto: "IVA10", sevende: true, bloqueado: false, nostock: true, precio: 18.18, tpv_sort: 1 }],
  variantes: [{ idvariante: 10, idproducto: 1, referencia: "R-55", precio: 18.18 }],
  formapagos: [{ codpago: "CONT", descripcion: "Efectivo", imprimir: true, activado: true }, { codpago: "TARJETA", descripcion: "Tarjeta de crédito", imprimir: true, activado: true }],
  impuestos: [{ codimpuesto: "IVA10", iva: 10 }],
  empresas: [{ idempresa: 1, nombre: "Confitería de prueba" }],
  tpvterminales: TERMINALS,
};
const pedidos = [];
let phpEnv = null;
const encCalls = [];
const server = https.createServer({ key: fs.readFileSync(path.join(FIX, "mock-api-test.key")), cert: fs.readFileSync(path.join(FIX, "mock-api-test.crt")) }, (req, res) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  const send = (code, body) => { res.writeHead(code, { ...cors, "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
  const [pathname, qs = ""] = req.url.split("?");
  if (process.env.ENC_VERBOSE && req.method !== "GET" || process.env.ENC_VERBOSE && pathname.startsWith("/tpv/api/")) { const t0 = Date.now(); const tag = `${req.method} ${pathname.split("/").slice(-2).join("/")} ${(new URLSearchParams(qs).get("action") || "")}`; console.log(new Date().toISOString().slice(14, 23), "  >>", tag); res.on("finish", () => console.log(new Date().toISOString().slice(14, 23), "  <<", tag, res.statusCode, Date.now() - t0, "ms")); }
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    // API del TPV (plus.recipok.com/tpv/api/index.php): Encargos va al PHP de verdad; lo demas no existe aqui.
    if (pathname.startsWith("/tpv/api/")) {
      const action = new URLSearchParams(qs).get("action") || "";
      if (!/customer-order/.test(action)) return send(404, { ok: false, error: "no disponible en la prueba" });
      encCalls.push(`${req.method} ${action}`);
      // Cada peticion ejecuta el PHP de Encargos con php-cgi (un proceso por peticion), sin servidor intermedio. Antes se usaba
      // `php -S`, pero en este PC deja de aceptar conexiones a los 8-10 s de arrancar (incluso con un script de una linea) y la
      // prueba se colgaba a mitad (4-dic-2026).
      const cgi = spawn(PHP_CGI, [], { env: { ...phpEnv, REDIRECT_STATUS: "200", GATEWAY_INTERFACE: "CGI/1.1", SERVER_PROTOCOL: "HTTP/1.1", REQUEST_METHOD: req.method, QUERY_STRING: qs, SCRIPT_FILENAME: STUB, SCRIPT_NAME: "/index.php", REQUEST_URI: `/index.php?${qs}`, CONTENT_TYPE: req.headers["content-type"] || "application/json", CONTENT_LENGTH: String(body.length), REMOTE_ADDR: "127.0.0.1" } });
      const out = [];
      cgi.stdout.on("data", (c) => out.push(c));
      cgi.on("error", (e) => send(502, { ok: false, error: String(e.message) }));
      cgi.on("close", () => {
        const raw = Buffer.concat(out);
        let cut = raw.indexOf("\r\n\r\n"); let skip = 4;
        if (cut < 0) { cut = raw.indexOf("\n\n"); skip = 2; }
        if (cut < 0) return send(502, { ok: false, error: "php-cgi sin cabeceras: " + raw.toString("utf8").slice(0, 200) });
        const st = /^Status:\s*(\d{3})/im.exec(raw.subarray(0, cut).toString("latin1"));
        res.writeHead(st ? Number(st[1]) : 200, { ...cors, "Content-Type": "application/json" });
        res.end(raw.subarray(cut + skip));
      });
      cgi.stdin.on("error", () => {});
      cgi.stdin.end(body);
      return;
    }
    const m = pathname.match(/^\/[^/]+\/api\/3\/?(.*)$/);
    if (!m) return send(404, { ok: false });
    const [resource, id] = m[1].split("/");
    if (req.method === "GET") {
      if (!resource) return send(200, { resources: [...Object.keys(DATA), "stocks", "tpvagentes", "agentes", "productoimagenes", "series", "pedidoclientes"] });
      if (resource === "pedidoclientes") {
        const n2 = new URLSearchParams(qs).get("filter[numero2]");
        return send(200, id ? pedidos.find((p) => String(p.idpedido) === id) || {} : pedidos.filter((p) => !n2 || p.numero2 === n2));
      }
      return send(200, DATA[resource] || []);
    }
    const form = Object.fromEntries(new URLSearchParams(body.toString("utf8")));
    if (resource === "crearPedidoCliente") {
      const doc = { idpedido: pedidos.length + 1, codigo: `PED2026A${pedidos.length + 1}`, numero2: form.numero2 || "", observaciones: form.observaciones || "", codalmacen: form.codalmacen || "", creadoCon: { rkfechaentrega: form.rkfechaentrega, rkhoraentrega: form.rkhoraentrega } };
      pedidos.push(doc);
      return send(200, { doc });
    }
    if (resource === "pedidoclientes" && id) {
      const p = pedidos.find((x) => String(x.idpedido) === id);
      if (p) Object.assign(p, form);
      return send(200, { ok: true, data: p || {} });
    }
    return send(200, { ok: true });
  });
});

(async () => {
  const checks = [];
  const log = (...a) => { if (process.env.ENC_VERBOSE) console.log(new Date().toISOString().slice(14, 23), ...a); };
  const hard = setTimeout(() => { checks.push(["La prueba termina a tiempo", false, "HARD TIMEOUT"]); emitVerdict(checks); cleanup(); process.exit(1); }, 280000);
  const check = (name, ok, extra = "") => { log(ok ? "ok" : "FAIL", name); checks.push([name, !!ok, ok ? "" : typeof extra === "string" ? extra : JSON.stringify(extra)]); };
  try {
    // 1) MariaDB temporal (o la que se indique) y la API de Encargos en PHP
    let dbPort = Number(process.env.ENC_TEST_DB_PORT || 0);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tpv-enc-terminal-"));
    if (!dbPort) {
      dbPort = await freePort();
      const dataDir = path.join(tmp, "data");
      const ins = spawnSync(path.join(MYSQL_BIN, "mysql_install_db.exe"), [`--datadir=${dataDir}`, `--port=${dbPort}`], { encoding: "utf8" });
      if (ins.status !== 0) throw new Error("mysql_install_db: " + (ins.stderr || ins.stdout || "").slice(-300));
      const db = spawn(path.join(MYSQL_BIN, "mysqld.exe"), [`--defaults-file=${path.join(dataDir, "my.ini")}`, "--bind-address=127.0.0.1", "--console"], { stdio: "ignore" });
      cleanups.push(() => { killTree(db.pid); setTimeout(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} }, 1500); });
      if (!(await waitPort(dbPort, 40000))) throw new Error("la MariaDB temporal no arranco");
    }
    const dbName = `tpv_enc_test_${Date.now().toString(36)}`;
    const mk = spawnSync(PHP, ["-r", `(new PDO('mysql:host=127.0.0.1;port=${dbPort}', 'root', ''))->exec('CREATE DATABASE ${dbName} CHARACTER SET utf8mb4');`], { encoding: "utf8" });
    if (mk.status !== 0) throw new Error("crear base de prueba: " + (mk.stderr || mk.stdout));
    cleanups.push(() => spawnSync(PHP, ["-r", `(new PDO('mysql:host=127.0.0.1;port=${dbPort}', 'root', ''))->exec('DROP DATABASE IF EXISTS ${dbName}');`]));
    log("db lista", dbPort, dbName);
    global.__dbPort = dbPort;
    // 1b) las reglas del servidor, una a una (prueba en PHP, contra la misma base de prueba: crea y borra sus tablas)
    const rulesTest = path.join(ROOT, "paraPlesk", "tpv", "api", "tools", "customer_orders_by_terminal_test.php");
    if (fs.existsSync(rulesTest)) {
      const rt = spawnSync(PHP, [rulesTest], { encoding: "utf8", env: { ...process.env, ENC_TEST_DB_HOST: "127.0.0.1", ENC_TEST_DB_PORT: String(dbPort), ENC_TEST_DB_NAME: dbName, ENC_TEST_DB_USER: "root", ENC_TEST_DB_PASS: "" } });
      const lines = String(rt.stdout || "").split(/\r?\n/).filter((l) => /^\[(OK|FAIL)\]/.test(l));
      for (const l of lines) check("Servidor · " + l.replace(/^\[(OK|FAIL)\]\s*/, ""), l.startsWith("[OK]"), l);
      check("Servidor: la prueba de reglas en PHP se ejecuta entera", rt.status === 0 && lines.length >= 50, `salida ${rt.status}, ${lines.length} comprobaciones: ${String(rt.stderr || rt.stdout || "").slice(-300)}`);
      spawnSync(PHP, ["-r", `(new PDO('mysql:host=127.0.0.1;port=${dbPort};dbname=${dbName}', 'root', ''))->exec('DROP TABLE IF EXISTS customer_order_moves, customer_orders');`]);
    }
    // 1c) numero de encargo por dia (migracion, numeracion, empresas, creaciones simultaneas): otra prueba en PHP contra la misma base
    const dayTest = path.join(ROOT, "paraPlesk", "tpv", "api", "tools", "customer_orders_dayno_test.php");
    if (fs.existsSync(dayTest)) {
      const dt = spawnSync(PHP, [dayTest], { encoding: "utf8", env: { ...process.env, ENC_TEST_DB_HOST: "127.0.0.1", ENC_TEST_DB_PORT: String(dbPort), ENC_TEST_DB_NAME: dbName, ENC_TEST_DB_USER: "root", ENC_TEST_DB_PASS: "" } });
      const dl = String(dt.stdout || "").split(/\r?\n/).filter((l) => /^\[(OK|FAIL)\]/.test(l));
      for (const l of dl) check("Numero por dia - " + l.replace(/^\[(OK|FAIL)\]\s*/, ""), l.startsWith("[OK]"), l);
      check("Numero por dia: la prueba en PHP se ejecuta entera", dt.status === 0 && dl.length >= 12, `salida ${dt.status}, ${dl.length} comprobaciones: ${String(dt.stderr || dt.stdout || "").slice(-300)}`);
      spawnSync(PHP, ["-r", `(new PDO('mysql:host=127.0.0.1;port=${dbPort};dbname=${dbName}', 'root', ''))->exec('DROP TABLE IF EXISTS customer_order_moves, customer_orders');`]);
    }
    phpEnv = { ...process.env, ENC_API_LIB: LIB, ENC_TEST_DB_HOST: "127.0.0.1", ENC_TEST_DB_PORT: String(dbPort), ENC_TEST_DB_NAME: dbName, ENC_TEST_DB_USER: "root", ENC_TEST_DB_PASS: "", ENC_BY_TERMINAL_SLUGS: SLUG };
    log("php listo (php-cgi por peticion)");
    // 2) el servidor de mentira y el TPV: plus.recipok.com se resuelve a este servidor (nada sale a internet)
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    cleanups.push(() => server.close());
    const port = server.address().port;
    const env = {
      ...process.env, TPV_E2E: "1", TPV_MODE: "demo", TPV_E2E_BACKGROUND: "1", TPV_E2E_REQUIRE_ONLINE: "0", TPV_E2E_ALLOW_WRITES: "1",
      TPV_E2E_BASE_URL: "https://127.0.0.1:9/demo/api/3", TPV_E2E_API_KEY: "", TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-enc-terminal-${Date.now()}`),
    };
    const app = await electron.launch({ args: [ROOT, "--ignore-certificate-errors", `--host-resolver-rules=MAP plus.recipok.com 127.0.0.1:${port}`], cwd: ROOT, env });
    const pid = app.process().pid;
    cleanups.push(() => killTree(pid));
    let win = null; const t0 = Date.now();
    while (!win && Date.now() - t0 < 45000) {
      for (const w of app.windows()) { try { if (await w.evaluate(() => !!document.getElementById("cashHeaderBtn"))) { win = w; break; } } catch {} }
      if (!win) await sleep(300);
    }
    if (!win) throw new Error("No se encontro la ventana principal");
    log("ventana lista");
    await sleep(2000);
    const shot = async (name) => { if (!SHOTS) return; try { fs.mkdirSync(SHOTS, { recursive: true }); await win.screenshot({ path: path.join(SHOTS, `${name}.png`) }); } catch {} };

    const setup = await win.evaluate(async (slug) => {
      window.RECIPOK_API = Object.assign(window.RECIPOK_API || {}, { baseUrl: `https://plus.recipok.com/${slug}/api/3`, apiKey: "K-PRUEBA" });
      try { localStorage.removeItem(API_MISSING_RESOURCES_CACHE_KEY); } catch {}
      apiMissingResourcesSet = new Set(); apiMissingResourcesBaseUrl = ""; apiResourcesCacheSet = null; apiResourcesCacheBaseUrl = "";
      await loadDataFromApi({ refresh: true });
      requireAssignedAgentOrBlock = async () => true;
      isAutoPrintEnabled = () => false;
      openDrawerNow = async () => true;
      window.__toasts = [];
      const realToast = toast;
      toast = (m, t, ti) => { window.__toasts.push(String(m)); return realToast(m, t, ti); };
      cashSession.open = true; cashSession.remoteCajaId = 501;
      window.__as = async (id) => {
        currentTerminal = terminals.find((t) => String(t.id) === String(id));
        cashSession.remoteCajaId = 500 + Number(id);
        await window.TPV_ENCARGOS.refreshCount();
      };
      await window.TPV_CFG.set("ui.encargosEnabled", true); await window.TPV_CFG.set("ui.encargosNoveltySeen", true);
      await window.TPV_CFG.set("ui.encargosTodayPromptKey", "x");
      // En el modo de pruebas el arranque normal (tras el login) no corre: se enlazan aqui los botones de Encargos.
      window.TPV_ENCARGOS.init();
      await window.TPV_ENCARGOS.loadEnabled();
      document.querySelectorAll(".simple-overlay:not(.hidden)").forEach((o) => o.classList.add("hidden")); document.body.classList.remove("modal-locked");
      await window.__as(1);
      return { slug: getCurrentSlugForReservations(), terminals: terminals.map((t) => t.name), me: currentTerminal?.name, byTerminal: window.TPV_ENCARGOS.state.byTerminal, enabled: window.TPV_ENCARGOS.isEnabled() };
    }, SLUG);
    check("Preparación: 3 terminales, Encargos activado y el servidor dice «por terminal»", setup.slug === SLUG && setup.terminals.length === 3 && setup.byTerminal === true && setup.enabled, setup);

    const vis = (id) => win.evaluate((id) => { const e = document.getElementById(id); return !!e && !e.classList.contains("hidden"); }, id);
    const waitVis = (id, ms = 15000) => win.waitForFunction((id) => { const e = document.getElementById(id); return !!e && !e.classList.contains("hidden"); }, id, { timeout: ms }).then(() => true).catch(() => false);
    const click = (sel) => win.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return false; e.click(); return true; }, sel);
    const as = (id) => win.evaluate((id) => window.__as(id), id);
    const startWizard = async () => {
      await win.evaluate(async () => { cart = []; renderCart(); await addToCart(products[0], 1); renderCart(); window.TPV_ENCARGOS.refreshPassButton(); });
      await click("#passToEncargoBtn");
    };
    const pickDest = (name) => win.evaluate((name) => { const b = [...document.querySelectorAll("#encDestList .enc-dest-opt")].find((x) => x.querySelector("strong").textContent === name); if (!b) return false; b.click(); return true; }, name);
    let resBtnChecked = false;
    const closeResult = async () => {
      await waitVis("encargoResultOverlay", 30000);
      const t = await win.evaluate(() => document.getElementById("encResText").innerText);
      if (!resBtnChecked) {
        resBtnChecked = true;
        const bt = await win.evaluate(() => document.getElementById("encResCloseBtn").textContent.trim());
        check("La pantalla de resultado se cierra sola: el boton «Cerrar» lleva la cuenta atras", /^Cerrar \(\d+\)$/.test(bt), bt);
      }
      await click("#encResCloseBtn");
      return t;
    };
    const typeAmount = async (digits) => { for (const k of digits.split("")) await click(`#encKeypad [data-key="${k}"]`); };
    const listRows = async (id) => {
      await as(id);
      await win.evaluate(() => { window.TPV_ENCARGOS.openList(); });
      await sleep(900);
      const rows = await win.evaluate(() => [...document.querySelectorAll("#encListBody .enc-item")].map((r) => ({ id: r.dataset.id, name: r.querySelector(".enc-item-main strong").textContent, route: r.querySelector(".enc-item-route")?.textContent || "" })));
      return rows;
    };
    const closeList = () => click("#encListCloseBtn");
    const detailState = async (orderId) => {
      await win.evaluate((id) => window.TPV_ENCARGOS.openDetail(id), orderId);
      await waitVis("encargoDetailOverlay");
      return win.evaluate(() => {
        const v = (id) => { const e = document.getElementById(id); return !!e && !e.classList.contains("hidden"); };
        return {
          pickup: v("encDetPickupBtn"), pickupText: document.getElementById("encDetPickupBtn").textContent, advance: v("encDetAdvanceBtn"), advanceText: document.getElementById("encDetAdvanceBtn").textContent,
          edit: v("encDetEditBtn"), editData: v("encDetEditDataBtn"), dest: v("encDetDestBtn"), cancel: v("encDetCancelBtn"), closeUnclaimed: v("encDetCloseUnclaimedBtn"),
          notices: [...document.querySelectorAll("#encDetInfo .enc-det-notice")].map((n) => n.textContent), tags: [...document.querySelectorAll("#encDetInfo .enc-det-tag")].map((n) => n.textContent),
        };
      });
    };
    const closeDetail = () => click("#encDetCloseBtn");
    const badge = () => win.evaluate(() => document.getElementById("encargosCountBadge").textContent);
    const dismissMsg = async () => { if (!(await waitVis("msgOverlay", 8000))) return ""; const t = await win.evaluate(() => document.getElementById("msgText").innerText.replace(/\s+/g, " ")); await click("#msgOkBtn"); return t; };

    log("setup", JSON.stringify(setup));
    // ---- A) encargo local con anticipo a medias (Sierpes 1 lo crea y lo entrega)
    await startWizard();
    const openedA = await waitVis("encargoWizardOverlay");
    const dbgA = openedA ? null : await win.evaluate(() => ({ btn: { disabled: document.getElementById("passToEncargoBtn").disabled, hidden: document.getElementById("passToEncargoBtn").classList.contains("hidden"), title: document.getElementById("passToEncargoBtn").title }, cart: cart.length, toasts: window.__toasts, overlays: [...document.querySelectorAll(".simple-overlay:not(.hidden)")].map((o) => o.id) }));
    if (dbgA) throw new Error("no se abrio el asistente: " + JSON.stringify(dbgA));
    await sleep(300);
    check("Al pasar a encargo el asistente abre directo, SIN preguntar el destino (por defecto, este terminal)", openedA && !(await vis("encargoDestOverlay")));
    const barA = await win.evaluate(() => ({ shown: !document.getElementById("encDestBar").classList.contains("hidden"), name: document.getElementById("encDestBarName").textContent, elsewhere: document.getElementById("encDestBar").classList.contains("is-elsewhere"), btn: document.getElementById("encDestChangeBtn").textContent }));
    check("El asistente enseña «Se recoge en Sierpes 1» (este terminal) y el botón «Enviar a otro terminal»", barA.shown && barA.name === "Sierpes 1" && !barA.elsewhere && /Enviar a otro terminal/.test(barA.btn), barA);
    await win.evaluate(() => { document.getElementById("encName").value = "Ana Local"; });
    await click("#encNextBtn");
    await sleep(300);
    check("Encargo para este terminal: se puede cobrar un anticipo a medias (50 % y 25 % visibles)", (await vis("encHalfBtn")) && (await vis("encQuarterBtn")));
    await typeAmount("5");
    await sleep(200);
    await click("#encSaveBtn");
    await closeResult();
    const idA = await win.evaluate(async () => (await window.TPV_ENCARGOS.call("list-customer-orders", { query: { status: "pendiente" } })).json.data.find((o) => o.customerName === "Ana Local"));
    check("Encargo local guardado: origen y destino Sierpes 1, 5 € cobrados", idA && idA.originIdtpv === "1" && idA.destIdtpv === "1" && idA.collected === 5, idA);

    // ---- B) encargo para OTRO terminal: todo o nada
    await startWizard();
    await waitVis("encargoWizardOverlay");
    await sleep(300);
    await click("#encDestChangeBtn");
    const pickerB = (await waitVis("encargoDestOverlay")) ? await win.evaluate(() => [...document.querySelectorAll("#encDestList .enc-dest-opt")].map((b) => ({ name: b.querySelector("strong").textContent, here: b.classList.contains("is-here"), on: b.classList.contains("is-on") }))) : [];
    check("«Enviar a otro terminal» abre la ventana con los 3 terminales, el propio primero y marcado", pickerB.length === 3 && pickerB[0].name === "Sierpes 1" && pickerB[0].here && pickerB[0].on && !pickerB[1].here, pickerB);
    await shot("1-elegir-destino");
    await pickDest("Remedios");
    await sleep(300);
    const barB = await win.evaluate(() => ({ name: document.getElementById("encDestBarName").textContent, elsewhere: document.getElementById("encDestBar").classList.contains("is-elsewhere"), hint: document.getElementById("encDestBarHint").textContent, btn: document.getElementById("encDestChangeBtn").textContent }));
    check("Eligiendo otro terminal, el asistente avisa «se cobra todo ahora o todo allí» y el botón pasa a «Cambiar»", barB.name === "Remedios" && barB.elsewhere && /todo ahora o todo allí/.test(barB.hint) && barB.btn === "Cambiar", barB);
    await win.evaluate(() => { document.getElementById("encName").value = "Berta Pagada"; });
    await click("#encNextBtn");
    await sleep(300);
    check("Para otro terminal no se ofrecen 50 % ni 25 %", !(await vis("encHalfBtn")) && !(await vis("encQuarterBtn")) && (await vis("encAllBtn")) && (await vis("encNoneBtn")));
    await typeAmount("5");
    await sleep(200);
    const errB = await win.evaluate(() => ({ err: document.getElementById("encWizError").textContent, disabled: document.getElementById("encSaveBtn").disabled }));
    check("Con un anticipo a medias no deja guardar y explica por qué", errB.disabled && /cobra todo ahora o nada/.test(errB.err), errB);
    await shot("2-anticipo-a-medias-no-deja");
    await click("#encAllBtn");
    await sleep(200);
    check("Con «Todo» ya deja guardar", !(await win.evaluate(() => document.getElementById("encSaveBtn").disabled)));
    await click("#encSaveBtn");
    const resB = await closeResult();
    check("El resultado recuerda que se recoge en Remedios", /Se recoge en Remedios/.test(resB), resB);

    // ---- C) para otro terminal SIN cobrar, y cambiando el destino dentro del asistente
    await startWizard();
    await waitVis("encargoWizardOverlay");
    await sleep(300);
    await click("#encDestChangeBtn");
    await waitVis("encargoDestOverlay");
    await pickDest("Sierpes 2");
    await sleep(300);
    await click("#encDestChangeBtn");
    await waitVis("encargoDestOverlay");
    const curMark = await win.evaluate(() => document.querySelector("#encDestList .enc-dest-opt.is-on strong")?.textContent || "");
    await pickDest("Remedios");
    await sleep(300);
    check("«Cambiar» dentro del asistente vuelve a abrir la ventana (marca el elegido) y aplica el nuevo destino", curMark === "Sierpes 2" && (await win.evaluate(() => document.getElementById("encDestBarName").textContent)) === "Remedios", curMark);
    // volver a «este terminal» desde la misma ventana: vuelve el botón «Enviar a otro terminal» y los anticipos a medias
    await click("#encDestChangeBtn");
    await waitVis("encargoDestOverlay");
    await pickDest("Sierpes 1");
    await sleep(300);
    const backC = await win.evaluate(() => ({ name: document.getElementById("encDestBarName").textContent, elsewhere: document.getElementById("encDestBar").classList.contains("is-elsewhere"), btn: document.getElementById("encDestChangeBtn").textContent }));
    check("Eligiendo de nuevo el propio terminal, el encargo vuelve a ser local", backC.name === "Sierpes 1" && !backC.elsewhere && /Enviar a otro terminal/.test(backC.btn), backC);
    await click("#encDestChangeBtn");
    await waitVis("encargoDestOverlay");
    await pickDest("Remedios");
    await sleep(300);
    await win.evaluate(() => { document.getElementById("encName").value = "Carla Sin Cobrar"; });
    await click("#encSaveNoAdvBtn");
    await closeResult();

    // ---- D) qué ve cada terminal
    let rows = await listRows(1);
    const byName = (n) => rows.find((r) => r.name === n) || {};
    check("Sierpes 1 (origen) ve sus 3 encargos; los 2 enviados llevan «Se entrega en Remedios»", rows.length === 3 && byName("Ana Local").route === "" && byName("Berta Pagada").route === "Se entrega en Remedios" && byName("Carla Sin Cobrar").route === "Se entrega en Remedios", rows);
    check("El contador de Sierpes 1 cuenta solo el que entrega él", (await badge()) === "1", await badge());
    check("El «?» de ayuda está en la cabecera de la lista", await win.evaluate(() => { const b = document.querySelector("#encargosListOverlay [data-enc-help]"); return !!b && !b.classList.contains("hidden"); }));
    await shot("3-lista-origen");
    const idB = byName("Berta Pagada").id, idC = byName("Carla Sin Cobrar").id, idLocal = byName("Ana Local").id;

    let d = await detailState(idB);
    check("Origen, enviado y cobrado entero: no se recoge aquí, no se editan productos, sí datos, destino y cancelar (el dinero está en su caja)", !d.pickup && !d.edit && d.editData && d.dest && d.cancel && !d.advance && !d.closeUnclaimed && d.notices.length === 2 && d.tags.includes("Se entrega en: Remedios"), d);
    await shot("4-detalle-enviado-cobrado");
    await closeDetail();
    d = await detailState(idC);
    check("Origen, enviado sin cobrar: se puede editar y «Cobrar entero», pero no recoger", !d.pickup && d.edit && d.advance && /^Cobrar entero/.test(d.advanceText) && d.cancel && d.notices.length === 1, d);
    await closeDetail();
    d = await detailState(idLocal);
    check("Encargo local con anticipo: todo como siempre (recoger, anticipo, editar, cancelar) y además «Cambiar dónde se entrega»", d.pickup && d.advance && /^Cobrar lo que falta/.test(d.advanceText) && d.edit && d.cancel && d.dest && d.notices.length === 0, d);
    await click("#encDetDestBtn");
    const msgLocal = await dismissMsg();
    check("Cambiar el destino con un anticipo a medias: explica que antes hay que cobrarlo entero y no abre la ventana", /cobra primero lo que falta/.test(msgLocal) && !(await vis("encargoDestOverlay")), msgLocal);
    await closeDetail();
    await closeList();

    rows = await listRows(2);
    check("Sierpes 2 (ni lo creó ni lo entrega) no ve ninguno", rows.length === 0 && (await badge()) === "0", rows);
    await closeList();

    rows = await listRows(3);
    check("Remedios (destino) ve los 2 que le han enviado, con «Enviado desde Sierpes 1»", rows.length === 2 && rows.every((r) => r.route === "Enviado desde Sierpes 1"), rows);
    check("El contador de Remedios cuenta los 2 que entrega", (await badge()) === "2", await badge());
    await shot("5-lista-destino");
    d = await detailState(idB);
    check("Destino, cobrado entero en el origen: «Entregar (ya pagado)», sin editar productos y sin cancelar (el dinero no está en su caja)", d.pickup && /ya pagado/.test(d.pickupText) && !d.edit && !d.cancel && d.dest && d.notices.length === 2, d);

    // ---- E) el destino lo reenvía a otro terminal
    await click("#encDetDestBtn");
    await waitVis("encargoDestOverlay");
    const subE = await win.evaluate(() => ({ sub: document.getElementById("encDestSub").textContent, on: document.querySelector("#encDestList .enc-dest-opt.is-on strong")?.textContent || "" }));
    check("La ventana de cambio marca el destino actual y recuerda que está cobrado entero", subE.on === "Remedios" && /cobrado entero/.test(subE.sub), subE);
    await pickDest("Sierpes 2");
    await sleep(1500);
    const afterE = await win.evaluate(() => ({ detail: !document.getElementById("encargoDetailOverlay").classList.contains("hidden"), toast: window.__toasts.slice(-1)[0] || "" }));
    check("Al reenviarlo, deja de ser de Remedios: se cierra el detalle y lo avisa", !afterE.detail && /Enviado a Sierpes 2/.test(afterE.toast), afterE);
    d = await detailState(idC);
    check("Destino, sin cobrar: «Recoger y cobrar», anticipo normal, editar y cancelar", d.pickup && /^Recoger y cobrar/.test(d.pickupText) && d.advance && /^Cobrar lo que falta/.test(d.advanceText) && d.edit && d.cancel && d.notices.length === 0, d);
    await closeDetail();
    await closeList();
    rows = await listRows(3);
    check("Remedios ya solo ve 1", rows.length === 1 && rows[0].name === "Carla Sin Cobrar", rows);
    await closeList();
    rows = await listRows(2);
    check("Sierpes 2 ve ahora el reenviado («Enviado desde Sierpes 1») y puede entregarlo", rows.length === 1 && rows[0].name === "Berta Pagada" && rows[0].route === "Enviado desde Sierpes 1", rows);
    d = await detailState(idB);
    check("...con «Entregar (ya pagado)»", d.pickup && /ya pagado/.test(d.pickupText), d);
    await closeDetail();
    await closeList();

    // ---- F) «Cobrar entero» en el origen de un encargo enviado sin cobrar
    await listRows(1);
    await detailState(idC);
    await click("#encDetAdvanceBtn");
    await waitVis("encargoWizardOverlay");
    await sleep(400);
    const fullF = await win.evaluate(() => ({ amount: document.getElementById("encAmountDisplay").textContent, half: !document.getElementById("encHalfBtn").classList.contains("hidden"), none: !document.getElementById("encNoneBtn").classList.contains("hidden"), disabled: document.getElementById("encSaveBtn").disabled }));
    check("«Cobrar entero» viene con el total puesto, sin 50 %/25 %/«Sin anticipo»", /20,00/.test(fullF.amount) && !fullF.half && !fullF.none && !fullF.disabled, fullF);
    for (let i = 0; i < 4; i++) await click('#encKeypad [data-key="back"]'); // 20,00 -> 2
    await sleep(200);
    const partF = await win.evaluate(() => ({ err: document.getElementById("encWizError").textContent, disabled: document.getElementById("encSaveBtn").disabled }));
    check("...y si se cambia a otro importe, no deja cobrar", partF.disabled && /solo se puede cobrar entero/.test(partF.err), partF);
    await click("#encBackBtn");
    await closeDetail();
    await closeList();

    // ---- G) ayuda «?»
    await win.evaluate(() => window.TPV_ENCARGOS.openList());
    await sleep(500);
    await click("#encargosListOverlay [data-enc-help]");
    const help = (await waitVis("encargoHelpOverlay")) ? await win.evaluate(() => document.querySelector("#encargoHelpOverlay .enc-help-list").innerText) : "";
    check("El «?» abre el recordatorio de reglas (sin cobrar o cobrado entero, recoger en el destino, cancelar donde se cobró)", /sin cobrar o cobrado entero/.test(help) && /solo en el terminal de destino/.test(help) && /en el terminal que lo cobró/.test(help), help.slice(0, 200));
    await shot("6-ayuda");
    await click("#encHelpCloseBtn");
    check("...y «Entendido» lo cierra", !(await vis("encargoHelpOverlay")));
    await closeList();

    // ---- H) con un solo terminal no sale la ventana ni el «?»
    await win.evaluate(() => { window.__allTerminals = terminals; terminals = terminals.filter((t) => String(t.id) === "1"); });
    await startWizard();
    const single = { wizard: await waitVis("encargoWizardOverlay"), picker: await vis("encargoDestOverlay"), bar: await vis("encDestBar"), help: await win.evaluate(() => !document.querySelector("#encargoWizardOverlay [data-enc-help]").classList.contains("hidden")) };
    check("Empresa con UN solo terminal: el asistente abre directo, sin ventana de destino, sin barra y sin «?»", single.wizard && !single.picker && !single.bar && !single.help, single);
    await click("#encCancelBtn");
    await win.evaluate(() => { terminals = window.__allTerminals; });

    // ---- J) la fecha y la hora de recogida van en dos campos del pedido de FacturaScripts (los lee Recipok)
    await as(1);
    const rk = (o) => { const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(String(o?.pickupAt || "")); return m ? { f: `${m[3]}-${m[2]}-${m[1]}`, h: `${m[4]}:${m[5]}:00` } : {}; };
    const getOrder = (id) => win.evaluate(async (id) => (await window.TPV_ENCARGOS.call("get-customer-order", { query: { orderId: String(id) } })).json.data, id);
    const pedidoDe = (o) => pedidos.find((p) => String(p.idpedido) === String(o?.fsIdpedido)) || {};
    const oJ = await getOrder(idLocal);
    const pJ = pedidoDe(oJ);
    check("Al crear el encargo, el pedido de FacturaScripts lleva la fecha (dd-mm-aaaa) y la hora (HH:MM:SS) de recogida", /^\d{2}-\d{2}-\d{4}$/.test(String(rk(oJ).f)) && /^\d{2}:\d{2}:00$/.test(String(rk(oJ).h)) && pJ.creadoCon?.rkfechaentrega === rk(oJ).f && pJ.creadoCon?.rkhoraentrega === rk(oJ).h, { pickupAt: oJ?.pickupAt, creadoCon: pJ.creadoCon });
    check("...y se repiten al actualizar el pedido justo después (por si al crearlo no se guardan)", pJ.rkfechaentrega === rk(oJ).f && pJ.rkhoraentrega === rk(oJ).h, { pickupAt: oJ?.pickupAt, f: pJ.rkfechaentrega, h: pJ.rkhoraentrega });
    await win.evaluate((id) => window.TPV_ENCARGOS.openDetail(id), idLocal);
    await waitVis("encargoDetailOverlay");
    await click("#encDetEditDataBtn");
    await waitVis("encargoWizardOverlay");
    await sleep(400);
    await win.evaluate(() => document.querySelector('#encDayChips [data-day="tomorrow"]').click());
    await click("#encTimePlus");
    await click("#encSaveNoAdvBtn");
    for (let i = 0; i < 40 && (await vis("encargoWizardOverlay")); i++) await sleep(250);
    let oJ2 = null, pJ2 = {};
    for (let i = 0; i < 20; i++) { oJ2 = await getOrder(idLocal); pJ2 = pedidoDe(oJ2); if (pJ2.rkfechaentrega === rk(oJ2).f && pJ2.rkhoraentrega === rk(oJ2).h && oJ2.pickupAt !== oJ.pickupAt) break; await sleep(250); }
    check("Al cambiar el día y la hora de recogida, el pedido de FacturaScripts se pone al día", oJ2 && oJ2.pickupAt !== oJ.pickupAt && pJ2.rkfechaentrega === rk(oJ2).f && pJ2.rkhoraentrega === rk(oJ2).h, { antes: oJ?.pickupAt, ahora: oJ2?.pickupAt, f: pJ2.rkfechaentrega, h: pJ2.rkhoraentrega, error: await win.evaluate(() => document.getElementById("encWizError").textContent) });
    await win.evaluate(() => { document.getElementById("encDetCloseBtn")?.click(); });

    // ---- K) número de encargo propio y forma de pago (9-dic-2026)
    await as(1);
    await win.evaluate((id) => window.TPV_ENCARGOS.openDetail(id), idLocal);
    await waitVis("encargoDetailOverlay");
    await click("#encDetEditDataBtn");
    await waitVis("encargoWizardOverlay");
    await sleep(400);
    const labelField = await win.evaluate(() => { const i = document.getElementById("encLabel"); return !!i && i.offsetParent !== null; });
    check("El asistente de editar datos enseña el campo «Nº de encargo»", labelField);
    await win.evaluate(() => { document.getElementById("encLabel").value = "1523"; });
    await click("#encSaveNoAdvBtn");
    for (let i = 0; i < 40 && (await vis("encargoWizardOverlay")); i++) await sleep(250);
    const oK = await getOrder(idLocal);
    check("El número de encargo puesto a mano se guarda y el código automático no cambia", oK.orderLabel === "1523" && /^ENC-/.test(String(oK.orderCode)), { label: oK.orderLabel, code: oK.orderCode });
    await win.evaluate((id) => window.TPV_ENCARGOS.openDetail(id), idLocal);
    await waitVis("encargoDetailOverlay");
    const tagTxt = await win.evaluate(() => document.getElementById("encDetInfo").textContent);
    check("El detalle enseña el número propio", /Nº de encargo 1523/.test(tagTxt), tagTxt.slice(0, 200));
    // forma de pago prevista para el resto
    const restBtn = await win.evaluate(() => !!document.querySelector("#encDetMoves [data-fix-rest]"));
    check("Un encargo con algo por cobrar ofrece elegir la forma de pago del resto", restBtn);
    await win.evaluate(() => document.querySelector("#encDetMoves [data-fix-rest]").click());
    await waitVis("encargoDestOverlay");
    const optsTxt = await win.evaluate(() => Array.from(document.querySelectorAll("#encDestList [data-cod]")).map((b) => b.dataset.cod));
    check("La ventana ofrece las formas de pago y «Sin elegir»", optsTxt.length >= 2 && optsTxt.includes(""), optsTxt);
    const pickCod = optsTxt.find((c) => c !== "");
    await win.evaluate((c) => document.querySelector(`#encDestList [data-cod="${c}"]`).click(), pickCod);
    let oK2 = null;
    for (let i = 0; i < 20; i++) { oK2 = await getOrder(idLocal); if (oK2.restCodpago === pickCod) break; await sleep(250); }
    check("La forma de pago del resto queda guardada en el servidor", oK2.restCodpago === pickCod, { want: pickCod, got: oK2.restCodpago });
    await win.evaluate(() => { document.getElementById("encDetCloseBtn")?.click(); });
    // corregir la forma de pago de un anticipo (caja abierta de este terminal)
    await win.evaluate((id) => window.TPV_ENCARGOS.openDetail(id), idB);
    await waitVis("encargoDetailOverlay");
    const fixBtn = await win.evaluate(() => !!document.querySelector("#encDetMoves [data-fix-op]"));
    check("Un anticipo cobrado en la caja abierta ofrece «Cambiar forma de pago»", fixBtn);
    if (fixBtn) {
      const before = (await getOrder(idB)).moves.find((m) => m.kind === "anticipo");
      await win.evaluate(() => document.querySelector("#encDetMoves [data-fix-op]").click());
      await waitVis("encargoDestOverlay");
      const other = await win.evaluate((cur) => Array.from(document.querySelectorAll("#encDestList [data-cod]")).map((b) => b.dataset.cod).find((c) => c && c.toUpperCase() !== String(cur).toUpperCase()), before.codpago);
      await win.evaluate((c) => document.querySelector(`#encDestList [data-cod="${c}"]`).click(), other);
      let after = null;
      for (let i = 0; i < 20; i++) { after = (await getOrder(idB)).moves.find((m) => m.kind === "anticipo"); if (after.codpago === other) break; await sleep(250); }
      check("La forma de pago del anticipo cambia y el importe no", after.codpago === other && after.amount === before.amount, { before, after });
    }
    await win.evaluate(() => { document.getElementById("encDetCloseBtn")?.click(); });

    // ---- I) el servidor recibió quién es cada terminal
    check("Las llamadas de Encargos fueron al servidor local de la prueba", encCalls.length > 20 && encCalls.includes("POST set-customer-order-destination") && encCalls.includes("POST create-customer-order"), encCalls.length);
    check("El pedido de FacturaScripts del reenviado dice dónde se entrega", pedidos.some((p) => /Se entrega en: Sierpes 2 \(creado en Sierpes 1\)/.test(String(p.observaciones))), pedidos.map((p) => p.observaciones));
  } catch (e) {
    if (process.env.ENC_VERBOSE) { try { const pl = spawnSync(PHP, ["-r", `$p=new PDO('mysql:host=127.0.0.1;port=${global.__dbPort}', 'root', ''); foreach($p->query('SHOW FULL PROCESSLIST') as $r) echo json_encode($r), PHP_EOL; foreach($p->query('SELECT * FROM information_schema.INNODB_TRX') as $r) echo 'TRX ', json_encode($r), PHP_EOL;`], { encoding: "utf8", timeout: 15000 }); console.log("PROCESSLIST", pl.status, pl.stdout, pl.stderr); } catch (e2) { console.log("diag", e2.message); } }
    checks.push(["La prueba se ha ejecutado entera", false, String(e?.stack || e).slice(0, 600)]);
  }
  clearTimeout(hard);
  cleanup();
  const { fails } = emitVerdict(checks);
  setTimeout(() => process.exit(fails ? 1 : 0), 2500);
})();
