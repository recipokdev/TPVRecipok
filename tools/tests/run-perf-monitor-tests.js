// Medicion de rendimiento en cada cliente (js/tpv/perf-monitor.js): solo codigo, sin abrir el TPV.
// Comprueba que mide bien (bloqueos, toques, respuesta del servidor), que SOLO avisa cuando hay lentitud real, que no avisa de mas (1 por hora),
// que manda un resumen al dia, que no se rompe con el equipo dormido ni sin red, y que lo que manda cabe en los limites del servidor.
// Uso: node tools/tests/run-perf-monitor-tests.js
"use strict";
const path = require("path");
const PM = require(path.join(__dirname, "..", "..", "js", "tpv", "perf-monitor.js"));
const C = PM.CONSTANTS;

let okN = 0;
let failN = 0;
function check(name, cond, extra) {
  if (cond) { okN++; console.log("[OK]   " + name); }
  else { failN++; console.log("[FAIL] " + name + (extra !== undefined ? " -> " + (typeof extra === "string" ? extra : JSON.stringify(extra)) : "")); }
}

// ventana falsa con reloj controlado
function makeEnv(extra) {
  const env = { t: 1790000000000, reports: [], offline: false, ls: {}, fetchImpl: null };
  const doc = { visibilityState: "visible", addEventListener() {} };
  const win = {
    document: doc,
    localStorage: { getItem: (k) => (k in env.ls ? env.ls[k] : null), setItem: (k, v) => { env.ls[k] = String(v); } },
    fetch: function (input, init) { return env.fetchImpl ? env.fetchImpl(input, init) : Promise.resolve({ ok: true, status: 200 }); },
  };
  env.win = win;
  env.api = PM.start(Object.assign({
    window: win,
    now: () => env.t,
    noWarmup: true,
    report: (code, message, detail, severity, ex) => env.reports.push({ code, message, detail, severity, ex }),
    canReport: () => !env.offline,
  }, extra || {}));
  return env;
}
function beat(env, gapMs) { env.t += gapMs; env.api.__heartbeat(); }
// n latidos normales (500 ms)
function calm(env, n) { for (let i = 0; i < n; i++) beat(env, 500); }

(async () => {
  // ---------- clasificacion de peticiones: sin ids ni parametros
  check("classifyUrl: accion de la API propia", PM.classifyUrl("https://plus.recipok.com/tpv/api/index.php?action=list-parked-reservations&slug=x&codalmacen=ALG") === "tpv:list-parked-reservations");
  check("classifyUrl: recurso de FacturaScripts sin id ni filtros", PM.classifyUrl("https://plus.recipok.com/demo/api/3/tpvcajas/535?x=1") === "fs:tpvcajas/{id}" && PM.classifyUrl("https://plus.recipok.com/demo/api/3/facturaclientes?limit=1&filter[a]=b") === "fs:facturaclientes");
  check("classifyUrl: lo que no es API (imagenes, actualizaciones, vacio) no se mide", PM.classifyUrl("https://plus.recipok.com/demo/MyFiles/2026/11/191.png") === "" && PM.classifyUrl("") === "" && PM.classifyUrl(null) === "");

  // ---------- histogramas
  const h = PM.newHist(PM.API_EDGES);
  for (const v of [100, 150, 300, 700, 1200, 2500, 9000]) PM.histAdd(h, v);
  check("Histograma: cuenta, maximo, y cuantos pasan de 3 s", h.n === 7 && h.max === 9000 && PM.histOver(h, 3000) === 1 && PM.histOver(h, 1000) === 3, { n: h.n, max: h.max });
  check("Histograma: el percentil 95 es una cota superior y el maximo si cae en el ultimo cubo", PM.histPercentile(h, 0.5) === 1000 && PM.histPercentile(h, 0.95) === 9000, { p50: PM.histPercentile(h, 0.5), p95: PM.histPercentile(h, 0.95) });

  // ---------- resumen: sano, y cada tipo de lentitud por separado
  const st = () => PM.newStats(0);
  const healthy = st();
  for (let i = 0; i < 3600; i++) PM.histAdd(healthy.lag, i % 50 === 0 ? 120 : 3);
  healthy.taps.n = 400; PM.tapAdd(healthy.taps, 130); PM.tapAdd(healthy.taps, 210);
  for (let i = 0; i < 100; i++) PM.apiAdd(healthy, "tpv:list-parked-reservations", 250 + (i % 7) * 20, true);
  let s = PM.summarize(healthy, 30);
  check("Una ventana sana (latidos al dia, toques normales, servidor ~300 ms) NO se considera lenta", !s.bad && s.reasons.length === 0, s.reasons);

  const blocked = st();
  for (let i = 0; i < 3600; i++) PM.histAdd(blocked.lag, 3);
  PM.histAdd(blocked.lag, 1800); PM.histAdd(blocked.lag, 1500); // dos bloqueos de >1 s (el caso de Lumi)
  s = PM.summarize(blocked, 30);
  check("Dos bloqueos de pantalla de mas de 1 s en una ventana = lento («bloqueos»)", s.bad && s.reasons.includes("bloqueos") && s.detail.l1 === 2 && s.diag.includes("max 1.8s"), s);
  const one = st(); PM.histAdd(one.lag, 1800); for (let i = 0; i < 100; i++) PM.histAdd(one.lag, 3);
  check("Un unico bloqueo suelto NO da aviso (ruido: antivirus, una impresion...)", !PM.summarize(one, 30).bad);
  const halfSec = st(); for (let i = 0; i < 6; i++) PM.histAdd(halfSec.lag, 700);
  check("Seis bloqueos de medio segundo sí dan aviso", PM.summarize(halfSec, 30).reasons.includes("bloqueos"));

  const slowTaps = st(); slowTaps.taps.n = 300; for (let i = 0; i < 4; i++) PM.tapAdd(slowTaps.taps, 600);
  check("Cuatro toques que tardaron 0,5 s o mas = lento («toques»); tres no", PM.summarize(slowTaps, 30).reasons.includes("toques") && !(() => { const x = st(); for (let i = 0; i < 3; i++) PM.tapAdd(x.taps, 600); return PM.summarize(x, 30).bad; })());

  const slowApi = st();
  for (let i = 0; i < 5; i++) PM.apiAdd(slowApi, "fs:facturaclientes", 4200, true);
  for (let i = 0; i < 50; i++) PM.apiAdd(slowApi, "tpv:list-parked-reservations", 200, true);
  s = PM.summarize(slowApi, 30);
  check("Una peticion que tarda mas de 3 s de forma repetida (5 de 5) = lento («servidor») y se nombra cual", s.bad && s.reasons.includes("servidor") && s.slowApi.join() === "fs:facturaclientes", s);
  // Fallo real (Asador el Gallo, 13-dic-2026): peticiones de 1-1,9 s caian en el cubo «1-3 s», se tomaba su borde (3000) como p95 y se avisaba de «TPV lento: servidor».
  const midApi = st(); for (let i = 0; i < 20; i++) PM.apiAdd(midApi, "fs:crearFacturaClient", 1100 + (i % 8) * 100, true);
  s = PM.summarize(midApi, 30);
  check("Peticiones de 1 a 1,8 s (ninguna llega a 3 s) NO son «servidor lento» y el p95 mostrado no pasa del maximo", !s.bad && !s.reasons.includes("servidor") && !/p95<=3\.0s/.test(s.diag) && /max 1\.8s/.test(s.diag), s);
  const mixApi = st(); for (let i = 0; i < 20; i++) PM.apiAdd(mixApi, "fs:crearFacturaClient", i < 4 ? 3500 : 1200, true);
  check("Si mas del 5 % de las peticiones llegan a 3 s (4 de 20) SI es «servidor lento»", PM.summarize(mixApi, 30).reasons.includes("servidor"));
  const oneApi = st(); for (let i = 0; i < 40; i++) PM.apiAdd(oneApi, "fs:crearFacturaClient", i === 0 ? 3500 : 1200, true);
  check("Una sola peticion de 3,5 s entre 40 (2,5 %) no es lentitud", !PM.summarize(oneApi, 30).reasons.includes("servidor"));
  const fewApi = st(); for (let i = 0; i < 3; i++) PM.apiAdd(fewApi, "fs:facturaclientes", 9000, true);
  check("Con solo 3 peticiones lentas (muestra pequeña) no se avisa", !PM.summarize(fewApi, 30).bad);

  // lo que se manda debe caber en los limites de reportClientEvent/servidor
  const big = st();
  for (let k = 0; k < 40; k++) for (let i = 0; i < 6; i++) PM.apiAdd(big, `fs:recurso-largo-numero-${k}/{id}/otra-parte`, 5000 + k, i % 2 === 0);
  for (let i = 0; i < 3600; i++) PM.histAdd(big.lag, 600);
  s = PM.summarize(big, 30);
  const keys = Object.keys(s.detail);
  check("El texto «diag» no pasa de 150 caracteres aunque haya 40 tipos de peticion lentos", s.diag.length <= 150 && s.detail.diag.length <= 150, s.diag.length);
  check("El detalle tiene como mucho 10 claves, todas numeros o texto", keys.length <= 10 && keys.every((k) => ["number", "string"].includes(typeof s.detail[k])), keys);
  check("El detalle completo en JSON cabe en los 240 caracteres que guarda el servidor (si no, llega cortado y sin cerrar; fallo real visto en la primera version) ni siquiera con cifras enormes", (() => { const w = st(); for (let i = 0; i < 3600; i++) PM.histAdd(w.lag, 600); PM.histAdd(w.lag, 123456); w.taps.n = 999999; PM.tapAdd(w.taps, 150000); for (let k = 0; k < 40; k++) for (let i = 0; i < 6; i++) PM.apiAdd(w, `fs:recurso-largo-numero-${k}/{id}/otra-parte`, 90000 + k, i % 2 === 0); const j = JSON.stringify(PM.summarize(w, 14400).detail); return j.length <= 240 && JSON.stringify(s.detail).length <= 240; })(), JSON.stringify(s.detail).length);
  check("Solo se vigilan 40 tipos de peticion distintos (no crece sin limite)", (() => { const x = st(); for (let k = 0; k < 500; k++) PM.apiAdd(x, "fs:k" + k, 100, true); return x.api.size === 40; })());

  // ---------- el monitor en marcha
  let env = makeEnv();
  check("Arranca y se deja en window.__TPV_PERF__", !!env.api && env.win.__TPV_PERF__ === env.api);
  check("Arrancarlo dos veces no duplica nada (devuelve el mismo)", PM.start({ window: env.win }) === env.api);
  calm(env, 20);
  beat(env, 2300); // un bloqueo de 1,8 s
  let cur = env.api.getStats().cur;
  check("Un latido que llega 1,8 s tarde se anota como bloqueo de 1,8 s", cur.lag.n === 21 && Math.round(cur.lag.max) === 1800 && PM.histOver(cur.lag, 1000) === 1, { n: cur.lag.n, max: cur.lag.max });
  beat(env, 120000); // equipo dormido
  cur = env.api.getStats().cur;
  check("Un hueco de 2 minutos (equipo dormido) no cuenta como bloqueo", cur.lag.n === 21 && cur.lag.max < 2000, { n: cur.lag.n, max: cur.lag.max });
  env.win.document.visibilityState = "hidden";
  beat(env, 5000);
  check("Con la ventana oculta no se mide (el navegador frena los temporizadores)", env.api.getStats().cur.lag.n === 21);
  env.win.document.visibilityState = "visible";
  beat(env, 700); // justo al volver a ser visible el primer hueco no debe contar
  env.api.stop();

  // calentamiento del arranque
  env = makeEnv({ noWarmup: false });
  calm(env, 50); // 25 s: dentro del calentamiento
  check("Los primeros 90 s tras abrir no se miden (el arranque carga mucho a proposito)", env.api.getStats().cur.lag.n === 0);
  for (let i = 0; i < 200; i++) beat(env, 500);
  check("Pasado el calentamiento ya se mide", env.api.getStats().cur.lag.n > 0);
  env.api.stop();

  // peticiones: mide, no altera nada
  env = makeEnv();
  env.fetchImpl = (input) => new Promise((resolve) => { env.t += 4200; resolve({ ok: true, status: 200, tag: "R" }); });
  const r1 = await env.win.fetch("https://plus.recipok.com/tpv/api/index.php?action=list-parked-reservations&slug=x");
  check("El envoltorio de fetch devuelve exactamente la respuesta del servidor", r1 && r1.tag === "R");
  let e = env.api.getStats().cur.api.get("tpv:list-parked-reservations");
  check("Anota cuanto tardo la peticion (4,2 s) bajo el nombre de la accion", e && e.h.n === 1 && Math.round(e.h.max) === 4200 && e.fail === 0, e && e.h);
  env.fetchImpl = () => new Promise((_, rej) => { env.t += 20000; rej(new Error("Timeout")); });
  let rejected = null;
  try { await env.win.fetch("https://plus.recipok.com/demo/api/3/facturaclientes", { method: "POST", body: "{}" }); } catch (err) { rejected = err; }
  e = env.api.getStats().cur.api.get("POST fs:facturaclientes");
  check("Un fallo de red se sigue propagando igual que sin el monitor y queda anotado como fallo (POST aparte del GET)", rejected && rejected.message === "Timeout" && e && e.fail === 1 && Math.round(e.h.max) === 20000, { rejected: rejected && rejected.message, e: e && e.fail });
  env.fetchImpl = () => Promise.resolve({ ok: false, status: 409 });
  await env.win.fetch("https://plus.recipok.com/tpv/api/index.php?action=save-parked-reservation", { method: "POST" });
  env.fetchImpl = () => Promise.resolve({ ok: false, status: 503 });
  await env.win.fetch("https://plus.recipok.com/tpv/api/index.php?action=x-error", { method: "POST" });
  check("Un 409/412 (conflicto normal de guardado) no es fallo; un 5xx sí", env.api.getStats().cur.api.get("POST tpv:save-parked-reservation").fail === 0 && env.api.getStats().cur.api.get("POST tpv:x-error").fail === 1);
  const before = env.api.getStats().cur.api.size;
  await env.win.fetch("https://plus.recipok.com/demo/MyFiles/x.png");
  check("Lo que no es API (imagenes) no se anota", env.api.getStats().cur.api.size === before);
  env.api.stop();

  // avisos: solo con lentitud, 1 por hora, sin red no, resumen diario
  env = makeEnv();
  calm(env, 600);
  env.t += C.WINDOW_MS; env.api.rollover();
  check("Ventana sana: no se manda aviso de lentitud", env.reports.filter((r) => r.code === "perf-lento").length === 0);
  check("... pero sí el primer resumen (tras unos minutos de uso real), como evento de rastro que no se deduplica", env.reports.length === 1 && env.reports[0].code === "perf-resumen" && env.reports[0].ex && env.reports[0].ex.trail === true, env.reports.map((r) => r.code));
  check("El resumen lleva las cifras y el texto compacto", env.reports[0].detail.min >= 0 && typeof env.reports[0].detail.diag === "string" && env.reports[0].detail.diag.startsWith("pant 6") && env.reports[0].message.startsWith("Rendimiento del TPV"));
  check("La fecha del resumen se recuerda (no se repite al reiniciar el TPV)", Number(env.ls.tpv_perf_last_summary_at) > 0);
  env.reports.length = 0;
  // segunda ventana sana: aun no toca otro resumen
  calm(env, 600); env.t += C.WINDOW_MS; env.api.rollover();
  check("No se manda otro resumen hasta pasadas ~20 h", env.reports.length === 0, env.reports.map((r) => r.code));
  env.t += C.SUMMARY_EVERY_MS; calm(env, 600); env.t += C.WINDOW_MS; env.api.rollover();
  check("Pasadas 20 h, un resumen nuevo", env.reports.length === 1 && env.reports[0].code === "perf-resumen");
  env.reports.length = 0;

  // lentitud: un aviso, no mas de uno por hora
  const slowEnv = (() => { const x = makeEnv(); x.ls.tpv_perf_last_summary_at = String(x.t); return x; })(); // sin resumen pendiente
  const slowWindow = (x) => { calm(x, 300); beat(x, 2400); beat(x, 2100); beat(x, 2600); x.t += C.WINDOW_MS; x.api.rollover(); };
  slowWindow(slowEnv);
  const alerts1 = slowEnv.reports.filter((r) => r.code === "perf-lento");
  check("Ventana con bloqueos: un aviso «perf-lento» con el motivo, cifras y severidad warn", alerts1.length === 1 && alerts1[0].message.includes("bloqueos") && alerts1[0].detail.l1 === 3 && alerts1[0].severity === "warn", slowEnv.reports);
  slowWindow(slowEnv);
  check("Otra ventana lenta a los 30 min NO repite el aviso (maximo 1 por hora)", slowEnv.reports.filter((r) => r.code === "perf-lento").length === 1);
  slowEnv.t += C.ALERT_COOLDOWN_MS; slowWindow(slowEnv);
  check("Pasada la hora, si sigue lento, avisa otra vez", slowEnv.reports.filter((r) => r.code === "perf-lento").length === 2);
  slowEnv.api.stop();

  const offEnv = makeEnv(); offEnv.offline = true; offEnv.ls.tpv_perf_last_summary_at = String(offEnv.t);
  slowWindow(offEnv);
  check("Sin conexion/tienda no se manda nada (y el aviso no se da por gastado)", offEnv.reports.length === 0);
  offEnv.offline = false; slowWindow(offEnv);
  check("... al volver la red, el siguiente aviso sale", offEnv.reports.filter((r) => r.code === "perf-lento").length === 1);
  offEnv.api.stop();

  check("Un fallo dentro de report() no rompe el monitor", (() => { const x = makeEnv({ report: () => { throw new Error("boom"); } }); calm(x, 700); x.t += C.WINDOW_MS; const r = x.api.rollover(); x.api.stop(); return r !== undefined; })());

  console.log(`\nRESULTADO: ${okN} OK, ${failN} FAIL`);
  process.exit(failN ? 1 : 0);
})();
