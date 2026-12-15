// Pedidos web en el Resumen de aparcados (4-dic-2026, encargo del jefe para Asador el Gallo).
// Los pedidos web son facturas de cliente que crea la web del cliente (WordPress) con crearFacturaCliente: observaciones «Pedido web #NNNN»
// (y, si el conector la pone, «Preparar: AAAA-MM-DD»). Ya llegan pagadas. Este modulo SOLO tiene la logica pura (sin red ni pantalla):
//   - reconocer un pedido web y su dia de preparacion,
//   - quedarse con los de HOY,
//   - sumar sus lineas por REFERENCIA (no por nombre), ignorando «Gastos de envio» y las lineas sin referencia.
// La lectura de FacturaScripts y la pantalla estan en renderer.js (fetchTodayWebOrdersForSummary / buildParkedSummary*).
// «Entregado» (15-dic-2026): marca guardada en el servidor del TPV, por tienda; los entregados no cuentan en el Resumen.
// Respuesta del jefe (16-dic): para preparar cuenta SOLO lo pendiente de entregar (aparcados sin cobrar + pedidos web por entregar + encargos de hoy por recoger).
// Pendiente (a la espera del jefe): medios (linkedstockref/factor) y pantalla de cocina.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TPV_SUMMARY_WEB = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  // Clientes con el Resumen de pedidos web (el de Asador; la demo y la tienda de pruebas para poder probarlo).
  const ENABLED_SLUGS = ["asador_el_gallo", "demo", "zz_bateria_tpv"];

  const norm = (s) =>
    String(s == null ? "" : s)
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .trim();

  function isEnabledForSlug(slug) {
    const s = String(slug || "").trim().toLowerCase();
    return !!s && ENABLED_SLUGS.some((x) => x.toLowerCase() === s);
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  // Dia local de hoy como AAAA-MM-DD.
  function todayIso(date) {
    const d = date instanceof Date ? date : new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  // Fecha de FacturaScripts («dd-mm-aaaa» o «aaaa-mm-dd», a veces con hora detras) -> AAAA-MM-DD ("" si no se entiende).
  function fsDateToIso(value) {
    const f = String(value == null ? "" : value).trim();
    let m = f.match(/^(\d{2})-(\d{2})-(\d{4})/);
    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
    m = f.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    return "";
  }

  // ¿Es un pedido web? Las observaciones empiezan por «Pedido web #NNNN». -> { num, prepIso } o null.
  // prepIso = el dia de «Preparar: AAAA-MM-DD» si lo trae; si no, el dia de la factura.
  function parseWebOrder(row) {
    const obs = String((row && (row.observaciones != null ? row.observaciones : row.obs)) || "");
    const m = norm(obs).match(/^pedido\s+web\s*#\s*(\d+)/);
    if (!m) return null;
    const prep = obs.match(/preparar\s*:\s*(\d{4}-\d{2}-\d{2})/i);
    return { num: m[1], prepIso: prep ? prep[1] : fsDateToIso(row.fecha) };
  }

  // De una lista de facturas, los pedidos web que hay que preparar HOY. Devuelve [{ idfactura, num, prepIso, total, codigo, row }].
  function selectTodayWebOrders(rows, todayIsoStr) {
    const today = String(todayIsoStr || todayIso());
    const out = [];
    const seen = new Set();
    (Array.isArray(rows) ? rows : []).forEach((row) => {
      const info = parseWebOrder(row);
      if (!info || info.prepIso !== today) return;
      const id = Number(row.idfactura || 0);
      if (!id || seen.has(id)) return;
      seen.add(id);
      out.push({
        idfactura: id,
        num: info.num,
        prepIso: info.prepIso,
        total: Number(row.total || 0) || 0,
        codigo: String(row.codigo || ""),
        row,
      });
    });
    return out;
  }

  // Lineas que no cuentan para preparar: sin referencia y los gastos de envio.
  function isIgnoredWebLine(line) {
    if (!String((line && line.referencia) || "").trim()) return true;
    return /gastos?\s+de\s+envio/.test(norm(line && line.descripcion));
  }

  // Suma las lineas de varios pedidos por REFERENCIA. -> [{ key, ref, name, qty }] (sin ordenar).
  function aggregateWebLines(lines) {
    const map = new Map();
    (Array.isArray(lines) ? lines : []).forEach((l) => {
      if (isIgnoredWebLine(l)) return;
      const qty = Number(l.cantidad ?? l.qty ?? 0);
      if (!Number.isFinite(qty) || qty === 0) return;
      const ref = String(l.referencia).trim();
      const key = norm(ref);
      const prev = map.get(key) || { key, ref, name: String(l.descripcion || ref).trim() || ref, qty: 0 };
      prev.qty += qty;
      map.set(key, prev);
    });
    return Array.from(map.values());
  }

  // «Entregado» (15-dic-2026): la marca vive en el servidor del TPV (tabla web_orders_delivered), NO en la factura. `delivered` es la lista que devuelve
  // el servidor ([{ idfactura, orderNum, deliveredAt, terminalName, user }]). -> { pending: [...], done: [...] } (cada pedido de `done` lleva su `delivered`).
  function partitionDelivered(orders, delivered) {
    const byId = new Map();
    (Array.isArray(delivered) ? delivered : []).forEach((d) => {
      const id = Number(d && d.idfactura);
      if (id) byId.set(id, d);
    });
    const pending = [];
    const done = [];
    (Array.isArray(orders) ? orders : []).forEach((o) => {
      const d = byId.get(Number(o && o.idfactura));
      if (d) done.push({ ...o, delivered: d });
      else pending.push(o);
    });
    return { pending, done };
  }

  // Productos (sumados por referencia) de una lista de pedidos que llevan sus lineas en `lines`.
  function productsOfOrders(orders) {
    const lines = [];
    (Array.isArray(orders) ? orders : []).forEach((o) => {
      if (o && Array.isArray(o.lines)) lines.push(...o.lines);
    });
    return aggregateWebLines(lines);
  }

  // Texto corto de lo que lleva un pedido: «2 x Pollo asado, 1 x Patatas» (sin envio ni lineas sin referencia).
  function describeOrderLines(lines, max) {
    const fmt = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100).replace(".", ","));
    const parts = aggregateWebLines(lines).map((p) => `${fmt(p.qty)} x ${p.name}`);
    const limit = Number(max) > 0 ? Number(max) : parts.length;
    return parts.length > limit ? `${parts.slice(0, limit).join(", ")} y ${parts.length - limit} mas` : parts.join(", ");
  }

  // Encargos (16-dic-2026, respuesta del jefe): los encargos PENDIENTES que se recogen hoy tambien cuentan en el Resumen («TPV x · Web y · Encargos z»).
  // Sus lineas guardadas son { name, referencia, qty }. Se suman por REFERENCIA y, si una linea no la trae, por nombre (un encargo a mano puede no tener
  // referencia y no por eso deja de prepararse). Los componentes de un pack no se desglosan: se cuenta la linea del pack, como en los aparcados.
  function aggregateEncargoLines(lines) {
    const map = new Map();
    (Array.isArray(lines) ? lines : []).forEach((l) => {
      if (!l) return;
      const qty = Number(l.qty ?? l.cantidad ?? 0);
      if (!Number.isFinite(qty) || qty === 0) return;
      const ref = String(l.referencia || "").trim();
      const name = String(l.name || l.descripcion || ref || "").trim();
      if (!ref && !name) return;
      const key = ref ? norm(ref) : "n:" + norm(name);
      const prev = map.get(key) || { key, ref, name: name || ref, qty: 0 };
      prev.qty += qty;
      map.set(key, prev);
    });
    return Array.from(map.values());
  }

  // Productos (sumados) de una lista de encargos que llevan sus lineas en `lines`.
  function productsOfEncargos(orders) {
    const lines = [];
    (Array.isArray(orders) ? orders : []).forEach((o) => {
      if (o && Array.isArray(o.lines)) lines.push(...o.lines);
    });
    return aggregateEncargoLines(lines);
  }

  // Texto corto de lo que lleva un encargo: «2 x Pollo asado, 1 x Patatas».
  function describeEncargoLines(lines, max) {
    const fmt = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100).replace(".", ","));
    const parts = aggregateEncargoLines(lines).map((p) => `${fmt(p.qty)} x ${p.name}`);
    const limit = Number(max) > 0 ? Number(max) : parts.length;
    return parts.length > limit ? `${parts.slice(0, limit).join(", ")} y ${parts.length - limit} mas` : parts.join(", ");
  }

  return {
    ENABLED_SLUGS, norm, isEnabledForSlug, todayIso, fsDateToIso, parseWebOrder, selectTodayWebOrders, isIgnoredWebLine, aggregateWebLines,
    partitionDelivered, productsOfOrders, describeOrderLines, aggregateEncargoLines, productsOfEncargos, describeEncargoLines,
  };
});
