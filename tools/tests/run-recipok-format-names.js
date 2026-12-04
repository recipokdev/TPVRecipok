// run-recipok-format-names.js -- prueba (bateria, nivel standard, sin demo ni red real) del nombre de los FORMATOS DE VENTA de
// Recipok en el TPV (2026-12-03, peticion de una pasteleria). Recipok sube cada formato de una receta ("Caja 6", "Pack 3") como una
// variante del producto con referencia de codigo ("F-1234") y el nombre del formato en el atributo "FORMATO"; el TPV los mostraba
// como "F-1234" con el nombre generico de la receta debajo, y la factura los describia como "F-1234".
// Arranca el TPV en modo E2E "seguro" (perfil aislado, sin escrituras) y, solo en memoria de la pagina, apunta la API a un
// servidor falso local que imita a FacturaScripts (productos, variantes, atributos). Comprueba:
//   F1 cada formato se llama "Receta · Formato" y conserva su referencia F- para FacturaScripts;
//   F2 la variante de la propia receta (la unidad suelta) se nombra como un producto normal y no como un formato;
//   F3 las variantes de siempre (tallas/tamaños con su propio atributo) NO cambian;
//   F4 la factura describe cada formato como "Receta · Formato" y la unidad suelta como "Receta";
//   F5 si la clave no tiene permiso para /atributovalores (403, que FacturaScripts cuenta para bloquear la IP), el TPV carga igual,
//      con los nombres de antes, no bloquea el servicio y no lo vuelve a pedir en la siguiente carga.
// Uso: node tools/tests/run-recipok-format-names.js [--shot=ruta.png]
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os"), https = require("https"), fs = require("fs");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOT = (process.argv.find((a) => a.startsWith("--shot=")) || "").slice("--shot=".length);
let kill = () => {};

const DATA = {
  familias: [{ codfamilia: "PAST", descripcion: "Pastelería", tpv_show: true }],
  productos: [
    { idproducto: 1, referencia: "R-55", descripcion: "Croissant", codfamilia: "PAST", codimpuesto: "IVA10", sevende: true, bloqueado: false, nostock: true, precio: 1.5, tpv_sort: 1 },
    { idproducto: 2, referencia: "Agua", descripcion: "Agua", codfamilia: "PAST", codimpuesto: "IVA10", sevende: true, bloqueado: false, nostock: true, precio: 1, tpv_sort: 2 },
    { idproducto: 3, referencia: "R-60", descripcion: "Ensaimada", codfamilia: "PAST", codimpuesto: "IVA10", sevende: true, bloqueado: false, nostock: true, precio: 2, tpv_sort: 3 },
  ],
  variantes: [
    { idvariante: 10, idproducto: 1, referencia: "R-55", precio: 1.5 },
    { idvariante: 11, idproducto: 1, referencia: "F-1234", precio: 8, idatributovalor1: 100 },
    { idvariante: 12, idproducto: 1, referencia: "F-1235", precio: 4, idatributovalor1: 101 },
    { idvariante: 20, idproducto: 2, referencia: "Agua 33 c.", precio: 1, idatributovalor1: 200 },
    { idvariante: 21, idproducto: 2, referencia: "Agua 0,5 Lt.", precio: 1.5, idatributovalor1: 201 },
    { idvariante: 30, idproducto: 3, referencia: "R-60", precio: 2 },
  ],
  atributovalores: [
    { id: 100, codatributo: "FORMATO", valor: "Caja 6", descripcion: "Formato Caja 6" },
    { id: 101, codatributo: "FORMATO", valor: "Pack 3", descripcion: "Formato Pack 3" },
    { id: 200, codatributo: "TAMANO", valor: "33 cl", descripcion: "Tamaño 33 cl" },
    { id: 201, codatributo: "TAMANO", valor: "0,5 L", descripcion: "Tamaño 0,5 L" },
  ],
  impuestos: [{ codimpuesto: "IVA10", iva: 10 }],
  empresas: [{ idempresa: 1, nombre: "Pastelería de prueba" }],
};

const mock = { attrMode: "ok", hits: {} };
// https (la pagina solo permite conectar a https) con un certificado de pruebas; Electron se lanza con --ignore-certificate-errors.
const FIX = path.join(__dirname, "fixtures");
const server = https.createServer({ key: fs.readFileSync(path.join(FIX, "mock-api-test.key")), cert: fs.readFileSync(path.join(FIX, "mock-api-test.crt")) }, (req, res) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Token, Accept, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  const send = (code, body) => { res.writeHead(code, { ...cors, "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
  const resource = (req.url.split("?")[0].replace(/^\/demo\/api\/3\/?/, "").split("/")[0]) || "";
  mock.hits[resource] = (mock.hits[resource] || 0) + 1;
  if (req.method !== "GET") return send(405, { status: "error", message: "solo lectura" });
  if (!resource) return send(200, { resources: [...Object.keys(DATA), "tpvterminales", "stocks", "tpvagentes", "agentes", "productoimagenes"] });
  if (resource === "atributovalores" && mock.attrMode === "forbidden") return send(403, { status: "error", message: "Acceso denegado" });
  return send(200, DATA[resource] || []);
});

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kill(); try { server.close(); } catch {} process.exit(1); }, 200000);
  const out = {};
  let app = null;
  try {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const mockBase = `https://127.0.0.1:${server.address().port}/demo/api/3`;
    const env = {
      ...process.env, TPV_E2E: "1", TPV_MODE: "demo", TPV_E2E_BACKGROUND: SHOT ? "0" : "1", TPV_E2E_REQUIRE_ONLINE: "0", TPV_E2E_ALLOW_WRITES: "0",
      TPV_E2E_BASE_URL: "https://127.0.0.1:9/demo/api/3", TPV_E2E_API_KEY: "", TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-format-names-${Date.now()}`),
    };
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

    // Apuntar la API al servidor falso (solo en memoria de la pagina); nada sale a la sincronizacion real.
    await win.evaluate((mockBase) => {
      window.RECIPOK_API = Object.assign(window.RECIPOK_API || {}, { baseUrl: mockBase, apiKey: "K-PRUEBA" });
      warmupPacksData = async () => {};
      reportClientEvent = () => {};
      try { localStorage.removeItem(API_MISSING_RESOURCES_CACHE_KEY); } catch {}
      apiMissingResourcesSet = new Set();
      apiMissingResourcesBaseUrl = "";
      apiResourcesCacheSet = null;
      apiResourcesCacheBaseUrl = "";
    }, mockBase);

    const load = () => win.evaluate(async () => {
      await loadDataFromApi({ refresh: true });
      const view = (p) => p && { id: p.id, name: p.name, sec: p.secondaryName, ref: p.referencia, multi: !!p.isMultiVariant };
      const byId = (id) => products.find((p) => Number(p.id) === id);
      const lines = buildFsLinesFromCart([10, 11, 12, 21].map((id) => buildCartLine(byId(id), 1)));
      return {
        p: Object.fromEntries([10, 11, 12, 20, 21, 30].map((id) => [id, view(byId(id))])),
        lines: lines.map((l) => ({ ref: l.referencia, desc: l.descripcion })),
        suspended: typeof __serviceSuspended !== "undefined" && __serviceSuspended === true,
        missing: Array.from(apiMissingResourcesSet || []),
      };
    });

    // ---------- F1-F4: con /atributovalores disponible
    out.ok = await load();
    // F6 el buscador de productos tambien encuentra un formato por su CODIGO (el de un ticket o albaran), con o sin guion
    out.search = await win.evaluate(() => {
      const run = (t) => { searchTerm = t; renderProducts(); return Array.from(document.getElementById("productsGrid").children).map((c) => c.textContent.replace(/\s+/g, " ").trim()); };
      const r = {};
      for (const t of ["f-1234", "F1234", "caja 6", "zzzz"]) r[t] = run(t);
      searchTerm = ""; renderProducts();
      return r;
    });
    if (SHOT) {
      await win.evaluate(() => { try { renderMainUI(); } catch {} });
      await sleep(1200);
      await win.screenshot({ path: SHOT });
    }

    // ---------- F5: clave sin permiso para /atributovalores (403)
    mock.attrMode = "forbidden";
    const before = mock.hits.atributovalores || 0;
    out.forbidden = await load();
    out.forbiddenHits = (mock.hits.atributovalores || 0) - before;
    const before2 = mock.hits.atributovalores || 0;
    out.forbiddenAgain = await load();
    out.forbiddenAgainHits = (mock.hits.atributovalores || 0) - before2;
  } catch (e) {
    out.ERROR = String(e && e.message || e).slice(0, 300);
  } finally {
    clearTimeout(hard);
    kill();
    try { server.close(); } catch {}
    console.log(JSON.stringify(out, null, 1));
    const p = (out.ok || {}).p || {}, f = (out.forbidden || {}).p || {};
    const lines = (out.ok || {}).lines || [];
    const desc = (ref) => (lines.find((l) => l.ref === ref) || {}).desc;
    const verdict = require("./battery/verdict.js").emitVerdict([
      ["La prueba terminó sin errores", !out.ERROR, out.ERROR || ""],
      ["F1 el formato «Caja 6» se llama «Croissant · Caja 6» y sin texto secundario", p[11] && p[11].name === "Croissant · Caja 6" && p[11].sec === "", JSON.stringify(p[11])],
      ["F1 el formato «Pack 3» se llama «Croissant · Pack 3»", p[12] && p[12].name === "Croissant · Pack 3", JSON.stringify(p[12])],
      ["F1 los formatos conservan su referencia F- (con la que FacturaScripts encuentra la variante)", p[11] && p[11].ref === "F-1234" && p[12] && p[12].ref === "F-1235", JSON.stringify([p[11], p[12]])],
      ["F2 la unidad suelta del producto con formatos se nombra como un producto normal (igual que la Ensaimada, de una sola variante)", p[10] && p[30] && p[10].multi === false && p[10].ref === "R-55" && p[10].sec === p[30].sec.replace("Ensaimada", "Croissant") && p[10].name === p[30].name.replace("R-60", "R-55").replace("Ensaimada", "Croissant"), JSON.stringify([p[10], p[30]])],
      ["F3 las variantes de tamaño (atributo propio, no de Recipok) no cambian: referencia arriba y producto debajo", p[21] && p[21].name === "Agua 0,5 Lt." && p[21].sec === "Agua" && p[21].multi === true && p[20] && p[20].name === "Agua 33 c.", JSON.stringify([p[20], p[21]])],
      ["F4 la factura describe cada formato como «Receta · Formato»", desc("F-1234") === "Croissant · Caja 6" && desc("F-1235") === "Croissant · Pack 3", JSON.stringify(lines)],
      ["F4 la factura describe la unidad suelta como «Croissant» y la variante de tamaño como siempre", desc("R-55") === "Croissant" && desc("Agua 0,5 Lt.") === "Agua 0,5 Lt.", JSON.stringify(lines)],
      ["F6 el buscador encuentra el formato por su nombre («caja 6») y por su codigo, con guion («f-1234») y sin el («F1234»)", ["caja 6", "f-1234", "F1234"].every((t) => ((out.search || {})[t] || []).length === 1 && /Caja 6/.test(out.search[t][0])), JSON.stringify(out.search)],
      ["F6 el codigo de un formato no trae el otro formato ni una busqueda sin sentido devuelve nada", ((out.search || {})["f-1234"] || []).every((x) => !/Pack 3/.test(x)) && ((out.search || {})["zzzz"] || []).length === 0, JSON.stringify(out.search)],
      ["F5 con un 403 en /atributovalores el catálogo carga igual y los formatos vuelven a los nombres de antes (F-1234 / Croissant)", f[11] && f[11].name === "F-1234" && f[11].sec === "Croissant" && f[30] && f[30].name === "R-60", JSON.stringify([f[11], f[30]])],
      ["F5 el 403 no bloquea el servicio y el recurso queda marcado como no disponible", out.forbidden && out.forbidden.suspended === false && (out.forbidden.missing || []).includes("atributovalores"), JSON.stringify(out.forbidden && { suspended: out.forbidden.suspended, missing: out.forbidden.missing })],
      ["F5 tras el 403 la siguiente carga NO vuelve a pedir /atributovalores (cada 403 cuenta para el bloqueo de IP)", out.forbiddenHits === 1 && out.forbiddenAgainHits === 0, JSON.stringify({ primera: out.forbiddenHits, segunda: out.forbiddenAgainHits })],
    ]);
    process.exit(verdict.fails ? 1 : 0);
  }
})();
