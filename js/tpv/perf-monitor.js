// Medicion de rendimiento del TPV EN CADA CLIENTE (2-dic-2026).
// Motivo: con Lumi el TPV fue empeorando semanas (bloqueos de ~2 s por un registro que crecia sin fin) y nos enteramos por sus quejas, no por datos.
// Esto mide, en segundo plano y sin tocar ninguna venta:
//   - BLOQUEOS de pantalla: un latido cada 500 ms; si llega tarde, el TPV estuvo ocupado y la persona habria notado el toque «pegado».
//   - TOQUES LENTOS: el navegador (Event Timing) avisa de los clics que tardaron mas de ~100 ms en verse reflejados.
//   - RESPUESTA DEL SERVIDOR: cuanto tarda cada tipo de peticion (por nombre de accion/recurso, sin ids ni datos de clientes).
// Cada 30 min se evalua la ventana: si hay lentitud real se manda UN aviso «perf-lento» (como mucho 1 por hora); y una vez al dia se manda
// un «perf-resumen» con las cifras (aunque todo vaya bien), para tener una referencia de cada tienda y detectar que empeora antes de que se queje nadie.
// Todo va por el canal de eventos que ya existe (reportClientEvent -> audit_log «client-other»); se lee con tools/ops/perf_digest.php.
// Solo observacional: nunca bloquea, no muestra nada al cajero y cualquier fallo aqui se traga en silencio.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TPV_PERF_MONITOR = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const HEARTBEAT_MS = 500;
  const WINDOW_MS = 30 * 60 * 1000; // cada cuanto se evalua
  const ALERT_COOLDOWN_MS = 60 * 60 * 1000; // como mucho un aviso de lentitud por hora
  const SUMMARY_EVERY_MS = 20 * 60 * 60 * 1000; // un resumen cada ~20 h de TPV abierto
  const SUMMARY_MIN_SAMPLES = 600; // al menos ~5 min de uso real para que el resumen valga
  const WARMUP_MS = 90 * 1000; // el arranque carga mucho a proposito: no se mide
  const SUSPEND_GAP_MS = 30 * 1000; // un hueco mayor es el equipo dormido, no un bloqueo
  const MAX_API_KEYS = 40;
  const DIAG_MAX = 150; // el detalle entero (claves + diag) debe caber en los 240 caracteres que guarda el servidor
  const LS_LAST_SUMMARY = "tpv_perf_last_summary_at";

  // Umbrales de «hay lentitud de verdad» por ventana de 30 min (~3.600 latidos).
  const BAD_LAG_OVER_1S = 2; // 2 bloqueos de 1 s o mas
  const BAD_LAG_OVER_500 = 6; // o 6 de medio segundo o mas
  const BAD_TAPS_OVER_500 = 4; // 4 toques que tardaron 0,5 s o mas
  const BAD_API_MIN_CALLS = 4;
  const BAD_API_P95_MS = 3000;

  const LAG_EDGES = [50, 100, 200, 500, 1000, 2000]; // cubos: <50, 50-100, 100-200, 200-500, 500-1000, 1000-2000, 2000+
  const API_EDGES = [200, 500, 1000, 3000, 8000]; // <200, 200-500, 500-1000, 1-3 s, 3-8 s, 8 s+

  function newHist(edges) {
    return { edges, counts: new Array(edges.length + 1).fill(0), n: 0, sum: 0, max: 0 };
  }
  function histAdd(h, v) {
    v = Math.max(0, Number(v) || 0);
    let i = 0;
    while (i < h.edges.length && v >= h.edges[i]) i++;
    h.counts[i] += 1;
    h.n += 1;
    h.sum += v;
    if (v > h.max) h.max = v;
  }
  // Cota superior del percentil p (0-1): el borde del cubo donde cae. En el ultimo cubo (abierto) devuelve el maximo visto.
  function histPercentile(h, p) {
    if (!h.n) return 0;
    const target = Math.ceil(h.n * p);
    let acc = 0;
    for (let i = 0; i < h.counts.length; i++) {
      acc += h.counts[i];
      if (acc >= target) return i < h.edges.length ? h.edges[i] : Math.round(h.max);
    }
    return Math.round(h.max);
  }
  function histOver(h, edge) {
    const idx = h.edges.indexOf(edge);
    if (idx < 0) return 0;
    let n = 0;
    for (let i = idx + 1; i < h.counts.length; i++) n += h.counts[i];
    return n;
  }
  function histMerge(a, b) {
    for (let i = 0; i < a.counts.length; i++) a.counts[i] += b.counts[i] || 0;
    a.n += b.n;
    a.sum += b.sum;
    if (b.max > a.max) a.max = b.max;
  }

  function newStats(now) {
    return {
      startedAt: now || 0,
      lag: newHist(LAG_EDGES),
      taps: { n: 0, over100: 0, over200: 0, over500: 0, over1000: 0, max: 0 },
      api: new Map(), // clave -> { h, fail }
    };
  }
  function tapAdd(taps, ms) {
    ms = Number(ms) || 0;
    if (ms >= 100) taps.over100++;
    if (ms >= 200) taps.over200++;
    if (ms >= 500) taps.over500++;
    if (ms >= 1000) taps.over1000++;
    if (ms > taps.max) taps.max = ms;
  }
  function apiAdd(stats, key, ms, ok) {
    if (!key) return;
    let e = stats.api.get(key);
    if (!e) {
      if (stats.api.size >= MAX_API_KEYS) return;
      e = { h: newHist(API_EDGES), fail: 0 };
      stats.api.set(key, e);
    }
    histAdd(e.h, ms);
    if (!ok) e.fail++;
  }
  function mergeStats(into, from) {
    histMerge(into.lag, from.lag);
    for (const k of Object.keys(into.taps)) {
      if (k === "max") into.taps.max = Math.max(into.taps.max, from.taps.max);
      else into.taps[k] += from.taps[k] || 0;
    }
    for (const [key, e] of from.api) {
      let t = into.api.get(key);
      if (!t) {
        if (into.api.size >= MAX_API_KEYS) continue;
        t = { h: newHist(API_EDGES), fail: 0 };
        into.api.set(key, t);
      }
      histMerge(t.h, e.h);
      t.fail += e.fail;
    }
  }

  // Que peticion es y como se llama, sin parametros ni ids: "tpv:list-parked-reservations", "fs:facturaclientes", "fs:tpvcajas/{id}".
  function classifyUrl(url) {
    const s = String(url || "");
    let m = s.match(/[?&]action=([a-z0-9-]+)/i);
    if (m && /\/tpv\/api\//.test(s)) return "tpv:" + m[1].toLowerCase();
    m = s.match(/\/api\/3\/([^?#]*)/);
    if (m) {
      const res = m[1]
        .split("/")
        .map((seg) => (/^[0-9]+$/.test(seg) ? "{id}" : seg))
        .join("/")
        .replace(/\/$/, "")
        .slice(0, 50);
      if (res) return "fs:" + res;
    }
    return "";
  }

  function fmtMs(ms) {
    ms = Math.round(Number(ms) || 0);
    return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
  }

  // Lo que se ve de una ventana: cifras, motivos de lentitud y una linea de texto compacta (<= 380 caracteres, el limite de «diag»).
  function summarize(stats, minutes) {
    const lag = stats.lag;
    const lagOver500 = histOver(lag, 500);
    const lagOver1s = histOver(lag, 1000);
    const lagP95 = histPercentile(lag, 0.95);
    const taps = stats.taps;
    const apiRows = [];
    let apiN = 0;
    let apiOver3s = 0;
    for (const [key, e] of stats.api) {
      // El histograma agrupa «1-3 s» en un solo cubo y histPercentile devuelve el BORDE del cubo (3000): con un maximo de 1,8 s salia «p95<=3,0 s» y se avisaba de lentitud
      // aunque ninguna peticion llegara a 3 s (Asador el Gallo, 13-dic-2026). La cifra que se muestra nunca pasa del maximo real.
      const p95 = Math.min(histPercentile(e.h, 0.95), Math.round(e.h.max));
      const over3s = histOver(e.h, 3000);
      apiN += e.h.n;
      apiOver3s += over3s;
      apiRows.push({ key, n: e.h.n, p95, max: Math.round(e.h.max), over3s, fail: e.fail, avg: Math.round(e.h.sum / Math.max(1, e.h.n)) });
    }
    const reasons = [];
    if (lagOver1s >= BAD_LAG_OVER_1S || lagOver500 >= BAD_LAG_OVER_500) reasons.push("bloqueos");
    if (taps.over500 >= BAD_TAPS_OVER_500) reasons.push("toques");
    const slowApi = apiRows.filter((r) => r.n >= BAD_API_MIN_CALLS && r.over3s > Math.floor(r.n * 0.05)).sort((a, b) => b.p95 - a.p95 || b.max - a.max);
    if (slowApi.length) reasons.push("servidor");

    // Texto compacto. OJO: el servidor guarda como mucho 240 caracteres de todo el detalle (auditSanitizeValue), asi que el detalle entero
    // (claves cortas + «diag») tiene que caber ahi o llega cortado y sin cerrar. Lo mas lento primero y solo las 2 peticiones peores.
    const worst = apiRows.slice().sort((a, b) => b.p95 - a.p95 || b.max - a.max).slice(0, 2);
    const parts = [];
    parts.push(`pant ${lag.n}: >=0,5s ${lagOver500}, >=1s ${lagOver1s}, max ${fmtMs(lag.max)}`);
    parts.push(`toques ${taps.n}: >=0,5s ${taps.over500}, max ${fmtMs(taps.max)}`);
    parts.push(
      "srv " +
        (worst.length ? worst.map((r) => `${r.key.slice(0, 26)} n${r.n} p95<=${fmtMs(r.p95)} max ${fmtMs(r.max)}${r.fail ? ` e${r.fail}` : ""}`).join("; ") : "-"),
    );
    let diag = parts.join(" | ");
    if (diag.length > DIAG_MAX) diag = diag.slice(0, DIAG_MAX - 1) + "…";

    return {
      reasons,
      bad: reasons.length > 0,
      slowApi: slowApi.map((r) => r.key),
      diag,
      detail: {
        min: Math.round(Number(minutes) || 0),
        l1: lagOver1s,
        t5: taps.over500,
        a3: apiOver3s,
        diag,
      },
    };
  }

  // ---- parte de navegador -------------------------------------------------------------------------------------------------------
  // opts: report(code, message, detail, severity, extra) -> manda el evento; canReport() -> hay red, tienda y clave; isSuppressed() -> no medir ahora;
  //       now() para pruebas; ignoreVisibility para pruebas con ventana oculta.
  function start(opts) {
    opts = opts || {};
    const win = opts.window || (typeof window !== "undefined" ? window : null);
    if (!win || !win.document) return null;
    if (win.__TPV_PERF__) return win.__TPV_PERF__;
    const doc = win.document;
    const now = typeof opts.now === "function" ? opts.now : () => Date.now();
    const report = typeof opts.report === "function" ? opts.report : () => {};
    const canReport = typeof opts.canReport === "function" ? opts.canReport : () => true;
    const isSuppressed = typeof opts.isSuppressed === "function" ? opts.isSuppressed : () => false;

    const t0 = now();
    let cur = newStats(t0);
    let day = newStats(t0);
    let last = t0;
    let lastAlertAt = 0;
    let lastSummaryAt = 0;
    try {
      lastSummaryAt = Number(win.localStorage.getItem(LS_LAST_SUMMARY)) || 0;
    } catch (_) {}

    const measuring = () => {
      if (now() - t0 < WARMUP_MS && !opts.noWarmup) return false;
      if (!opts.ignoreVisibility && doc.visibilityState !== "visible") return false;
      try {
        if (isSuppressed()) return false;
      } catch (_) {}
      return true;
    };

    function heartbeat() {
      const t = now();
      const gap = t - last;
      last = t;
      if (gap > SUSPEND_GAP_MS || !measuring()) return;
      histAdd(cur.lag, Math.max(0, gap - HEARTBEAT_MS));
    }

    function rollover(force) {
      try {
        const t = now();
        const minutes = (t - cur.startedAt) / 60000;
        const sum = summarize(cur, minutes);
        if (sum.bad && t - lastAlertAt >= ALERT_COOLDOWN_MS && canReport()) {
          lastAlertAt = t;
          report("perf-lento", "TPV lento: " + sum.reasons.join(", "), sum.detail, "warn", {});
        }
        mergeStats(day, cur);
        cur = newStats(t);
        if (day.lag.n >= SUMMARY_MIN_SAMPLES && t - lastSummaryAt >= SUMMARY_EVERY_MS && canReport()) {
          const dsum = summarize(day, (t - day.startedAt) / 60000);
          report("perf-resumen", "Rendimiento del TPV (" + (dsum.detail.min >= 90 ? Math.round(dsum.detail.min / 60) + " h" : dsum.detail.min + " min") + ")", dsum.detail, "warn", { trail: true });
          lastSummaryAt = t;
          try {
            win.localStorage.setItem(LS_LAST_SUMMARY, String(t));
          } catch (_) {}
          day = newStats(t);
        }
        return sum;
      } catch (_) {
        return null;
      }
    }

    try {
      doc.addEventListener("visibilitychange", () => {
        last = now();
      });
      doc.addEventListener(
        "click",
        () => {
          if (measuring()) cur.taps.n++;
        },
        true,
      );
    } catch (_) {}

    try {
      if (typeof win.PerformanceObserver === "function") {
        const po = new win.PerformanceObserver((list) => {
          try {
            if (!measuring()) return;
            for (const e of list.getEntries()) {
              if (!e.interactionId) continue;
              if (e.name === "click" || e.name === "keydown") tapAdd(cur.taps, e.duration);
            }
          } catch (_) {}
        });
        po.observe({ type: "event", durationThreshold: 104 });
      }
    } catch (_) {}

    try {
      const orig = win.fetch;
      if (typeof orig === "function") {
        win.fetch = function (input, init) {
          let key = "";
          let method = "GET";
          try {
            const url = typeof input === "string" ? input : (input && input.url) || "";
            key = classifyUrl(url);
            method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
          } catch (_) {}
          const started = now();
          const p = orig.apply(this, arguments);
          if (key) {
            const k = method === "GET" ? key : method + " " + key;
            Promise.resolve(p).then(
              (res) => {
                try {
                  if (measuring()) apiAdd(cur, k, now() - started, !!res && (res.ok || res.status < 500));
                } catch (_) {}
              },
              () => {
                try {
                  if (measuring()) apiAdd(cur, k, now() - started, false);
                } catch (_) {}
              },
            );
          }
          return p;
        };
      }
    } catch (_) {}

    const hbTimer = setInterval(heartbeat, HEARTBEAT_MS);
    const winTimer = setInterval(() => {
      if (now() - cur.startedAt >= WINDOW_MS) rollover();
    }, 60 * 1000);

    const api = {
      getStats: () => ({ cur, day }),
      summarizeNow: () => summarize(cur, (now() - cur.startedAt) / 60000),
      rollover,
      __heartbeat: heartbeat,
      __recordApi: (key, ms, ok) => apiAdd(cur, key, ms, ok !== false),
      __recordTap: (ms) => tapAdd(cur.taps, ms),
      stop: () => {
        clearInterval(hbTimer);
        clearInterval(winTimer);
      },
    };
    win.__TPV_PERF__ = api;
    return api;
  }

  return {
    start,
    summarize,
    classifyUrl,
    newStats,
    mergeStats,
    histAdd,
    histPercentile,
    histOver,
    newHist,
    apiAdd,
    tapAdd,
    LAG_EDGES,
    API_EDGES,
    CONSTANTS: { HEARTBEAT_MS, WINDOW_MS, ALERT_COOLDOWN_MS, SUMMARY_EVERY_MS, SUMMARY_MIN_SAMPLES, WARMUP_MS, BAD_LAG_OVER_1S, BAD_LAG_OVER_500, BAD_TAPS_OVER_500, BAD_API_MIN_CALLS, BAD_API_P95_MS },
  };
});
