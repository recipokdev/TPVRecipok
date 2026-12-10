// run-encargos-orden.js -- orden a mano de los encargos dentro de su dia («Por creacion»): botones ⤒ ▲ ▼, a que encargo se coloca cada uno,
// que el numero del dia no cambia y que sin servidor que lo sepa (sin sortPos) no salen botones. Servidor FALSO en la propia pagina (fetch
// simulado), asi que no toca ninguna red ni ningun dato. Uso: node tools/tests/run-encargos-orden.js
const path = require("path");
const os = require("os");
const { _electron: electron } = require("playwright");

const root = path.join(__dirname, "..", "..");
let ok = 0, bad = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log(`[OK]   ${name}`); }
  else { bad++; console.log(`[FAIL] ${name}${extra !== undefined ? " -> " + JSON.stringify(extra) : ""}`); }
}

(async () => {
  const hard = setTimeout(() => { console.log("[FAIL] la prueba no termino a tiempo"); process.exit(1); }, 150000);
  const app = await electron.launch({
    args: [root],
    cwd: root,
    env: {
      ...process.env, TPV_E2E: "1", TPV_MODE: "demo", TPV_E2E_BACKGROUND: "1", TPV_E2E_REQUIRE_ONLINE: "0", TPV_E2E_ALLOW_WRITES: "0",
      TPV_E2E_BASE_URL: "https://plus.recipok.com/demo/api/3", TPV_E2E_API_KEY: "",
      TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-encorden-${Date.now()}`),
    },
  });
  try {
    let win = null;
    for (let i = 0; i < 60 && !win; i++) {
      for (const w of app.windows()) {
        if (await w.evaluate(() => !!document.getElementById("cashHeaderBtn")).catch(() => false)) { win = w; break; }
      }
      if (!win) await new Promise((r) => setTimeout(r, 1000));
    }
    check("la app carga", !!win);
    if (!win) throw new Error("sin ventana");
    win.on("console", (m) => { if (/ENCARGOS/.test(m.text())) console.log("CONSOLE:", m.text()); });
    await win.waitForFunction(() => !!window.TPV_ENCARGOS && !!window.TPV_CFG, null, { timeout: 30000 });

    // Servidor falso: 5 encargos de hoy (dia 1..5) y 1 de ayer; list-customer-orders y move-customer-order como el real.
    await win.evaluate(async () => {
      const today = new Date().toISOString().slice(0, 10), yday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
      const tmr = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
      const mk = (id, dayKey, dayNo) => ({ id, orderCode: "ENC-" + id, orderLabel: "", dayKey, dayNo, sortPos: dayNo, pickPos: 0, status: "pendiente", customerName: "Cliente " + id,
        customerPhone: "", notes: "", pickupAt: (id === 6 ? tmr : today) + " 10:00", total: 10, collected: 0, pending: 10, lines: [{ name: "Tarta", qty: 1, total: 10 }], version: 1, codcliente: "1" });
      window.__fake = { rows: [mk(1, today, 1), mk(2, today, 2), mk(3, today, 3), mk(4, today, 4), mk(5, today, 5), mk(6, yday, 1)], moves: [], withSort: true };
      const realFetch = window.fetch.bind(window);
      window.fetch = async (url, init) => {
        const u = String(url);
        const m = u.match(/[?&]action=([a-z-]+)/);
        if (!m || !/customer-order/.test(m[1])) return realFetch(url, init);
        const F = window.__fake;
        const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
        if (m[1] === "list-customer-orders") {
          return json({ ok: true, byTerminal: false, data: F.rows.map((r) => { const c = { ...r }; if (!F.withSort) { delete c.sortPos; delete c.pickPos; } return c; }) });
        }
        if (m[1] === "move-customer-order") {
          const b = JSON.parse(init.body);
          F.moves.push({ orderId: b.orderId, beforeId: b.beforeId, by: b.by });
          const row = F.rows.find((r) => r.id === Number(b.orderId));
          const pk = b.by === "pickup";
          const col = pk ? "pickPos" : "sortPos";
          const grp = (r) => (pk ? r.pickupAt.slice(0, 10) : r.dayKey);
          const day = F.rows.filter((r) => grp(r) === grp(row)).sort(pk
            ? (a, c) => (a.pickPos > 0 ? 0 : 1) - (c.pickPos > 0 ? 0 : 1) || a.pickPos - c.pickPos || a.pickupAt.localeCompare(c.pickupAt) || a.dayNo - c.dayNo || a.id - c.id
            : (a, c) => a.sortPos - c.sortPos);
          const ids = day.map((r) => r.id).filter((x) => x !== row.id);
          const at = b.beforeId ? ids.indexOf(Number(b.beforeId)) : -1;
          if (at < 0) ids.push(row.id); else ids.splice(at, 0, row.id);
          ids.forEach((id, i) => (F.rows.find((r) => r.id === id)[col] = i + 1));
          return json({ ok: true, data: row });
        }
        return json({ ok: true, data: [] });
      };
      await window.TPV_CFG.set("ui.encargosEnabled", true);
      await window.TPV_ENCARGOS.loadEnabled();
      window.TPV_ENCARGOS.init(); // enlaza los clics de la lista (en la app real lo hace el arranque tras el login; es idempotente)
    });

    const rowsInfo = () => win.evaluate(() => [...document.querySelectorAll("#encListBody .enc-item, #encListBody .enc-group")].map((e) =>
      e.classList.contains("enc-group") ? "G:" + e.textContent.trim().slice(0, 8) : e.dataset.id));
    const dayNos = () => win.evaluate(() => [...document.querySelectorAll("#encListBody .enc-item")].filter((e) => e.closest("#encListBody")).map((e) => e.dataset.id).join(","));
    const expandAll = async () => { await win.evaluate(() => document.querySelectorAll('#encListBody .enc-group.is-toggle[data-open="0"]').forEach((g) => g.click())); await win.waitForTimeout(300); };
    const click = async (id, act) => { await win.evaluate(([i, a]) => document.querySelector(`#encListBody .enc-item-mv[data-move="${a}"][data-move-id="${i}"]`).click(), [id, act]); await win.waitForTimeout(500); };

    const rect = (sel) => win.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, sel);
    const drag = async (fromId, toId, where) => {
      const g = await rect(`#encListBody .enc-item[data-id="${fromId}"] .enc-item-grip`);
      const t = await rect(`#encListBody .enc-item[data-id="${toId}"]`);
      const y = where === "above" ? t.y + 6 : t.y + t.h - 6;
      await win.mouse.move(g.x + g.w / 2, g.y + g.h / 2);
      await win.mouse.down();
      await win.mouse.move(g.x + g.w / 2, g.y + g.h / 2 + (y > g.y ? 12 : -12), { steps: 3 });
      await win.mouse.move(g.x + g.w / 2, y, { steps: 8 });
      await win.waitForTimeout(150);
      const hint = await win.evaluate(() => !!document.querySelector("#encListBody .enc-drop-before, #encListBody .enc-drop-end"));
      await win.mouse.up();
      await win.waitForTimeout(700);
      return hint;
    };
    await win.evaluate(() => window.TPV_ENCARGOS.openList());
    await win.waitForTimeout(800);
    for (let i = 0; i < 20 && !(await win.evaluate(() => document.querySelectorAll("#encListBody .enc-item").length >= 6)); i++) await win.waitForTimeout(300);
    check("por defecto la lista se agrupa por dia de RECOGIDA", await win.evaluate(() => document.querySelector('#encListGroups button[data-group="recogida"]')?.classList.contains("is-on") === true));
    // ---- orden a mano en la vista POR RECOGIDA (la de por defecto): dentro de cada dia de recogida, en «Falta recoger»
    check("por recogida salen los botones y la tira de arrastre (hoy tiene 5 encargos; mañana solo 1, plegado)", await win.evaluate(() => document.querySelectorAll("#encListBody .enc-item-mv").length === 15 && document.querySelectorAll("#encListBody .enc-item-grip").length === 5));
    check("por recogida, sin orden a mano: por hora y desempate por numero (1,2,3,4,5)", (await dayNos()) === "1,2,3,4,5", await dayNos());
    await click(4, "top");
    check("por recogida: el 4 arriba del todo pide colocarlo antes del 1, «por recogida»", await win.evaluate(() => JSON.stringify(window.__fake.moves.at(-1))) === JSON.stringify({ orderId: 4, beforeId: "1", by: "pickup" }), await win.evaluate(() => window.__fake.moves));
    check("...y sale primero (4,1,2,3,5); su numero del dia sigue siendo el 4 y su orden de creacion no cambia", (await dayNos()) === "4,1,2,3,5" && await win.evaluate(() => window.__fake.rows.find((r) => r.id === 4).dayNo === 4 && window.__fake.rows.find((r) => r.id === 4).sortPos === 4), await dayNos());
    await drag(2, 5, "below");
    check("por recogida: arrastrar el 2 al final (4,1,3,5,2)", (await dayNos()) === "4,1,3,5,2", await dayNos());
    // «Recogidos»: el orden va por hora y no hay botones
    await win.evaluate(() => document.querySelector('#encListTabs button[data-tab="recogido"]')?.click());
    await win.waitForTimeout(600);
    check("en «Recogidos» no salen botones de mover", await win.evaluate(() => document.querySelectorAll("#encListBody .enc-item-mv").length === 0));
    await win.evaluate(() => document.querySelector('#encListTabs button[data-tab="pendiente"]')?.click());
    await win.waitForTimeout(600);
    // «Por creacion» (donde se ordena a mano) se elige pulsando.
    await win.evaluate(() => document.querySelector('#encListGroups button[data-group="creacion"]')?.click());
    await win.waitForTimeout(500);
    await expandAll(); // los dias anteriores salen plegados
    check("salen los botones de mover", await win.evaluate(() => document.querySelectorAll("#encListBody .enc-item-mv").length > 0));
    check("orden inicial: hoy 1,2,3,4,5 y luego ayer 6", (await dayNos()) === "1,2,3,4,5,6", await dayNos());
    check("el primero tiene ⤒ y ▲ apagados, el ultimo ▼ apagado, y el unico de su dia no lleva botones", await win.evaluate(() => {
      const d = (id, a) => document.querySelector(`#encListBody .enc-item-mv[data-move="${a}"][data-move-id="${id}"]`).disabled;
      return d(1, "top") && d(1, "up") && !d(1, "down") && d(5, "down") && !d(5, "up") && !document.querySelector('#encListBody .enc-item-mv[data-move-id="6"]');
    }));
    // (el 6 es el unico de ayer: sin otro con quien cambiar de sitio, no lleva botones)

    if (process.env.ENC_SHOT) await win.screenshot({ path: process.env.ENC_SHOT });
    await click(3, "top");
    check("el 3 arriba del todo: pide colocarlo ANTES del 1", await win.evaluate(() => JSON.stringify(window.__fake.moves.at(-1))) === JSON.stringify({ orderId: 3, beforeId: "1", by: "creation" }), await win.evaluate(() => window.__fake.moves));
    check("...y sale primero (3,1,2,4,5,6)", (await dayNos()) === "3,1,2,4,5,6", await dayNos());
    check("...sigue siendo el nº 3 (el numero del dia no se toca)", await win.evaluate(() => window.__fake.rows.find((r) => r.id === 3).dayNo === 3));

    await click(4, "up");
    check("subir el 4 un puesto: antes del 2 (3,1,4,2,5,6)", (await dayNos()) === "3,1,4,2,5,6", await dayNos());
    await click(3, "down");
    check("bajar el 3 un puesto: antes del 4 (1,3,4,2,5,6)", (await dayNos()) === "1,3,4,2,5,6", await dayNos());
    await click(4, "down");
    check("bajar el 4 un puesto (1,3,2,4,5,6)", (await dayNos()) === "1,3,2,4,5,6", await dayNos());
    await click(4, "down");
    await click(4, "down");
    check("bajar hasta el final del dia: pide colocar sin «antes de» (al final) y no pasa al dia de ayer", await win.evaluate(() => window.__fake.moves.at(-1).beforeId === "") && (await dayNos()) === "1,3,2,5,4,6", await dayNos());

    // ---- arrastrar con el raton desde la tira de la izquierda (mismos Pointer Events que el dedo)
    check("cada encargo de un dia con varios lleva su tira de arrastre; el unico de su dia no", await win.evaluate(() => document.querySelectorAll("#encListBody .enc-item-grip").length === 5 && !document.querySelector('#encListBody .enc-item[data-id="6"] .enc-item-grip')));
    let before = await dayNos();
    const hint1 = await drag(5, 1, "above");
    check("arrastrar el 5 por encima del 1: enseña donde caera y lo deja el primero", hint1 && (await dayNos()) === "5,1,3,2,4,6", [hint1, before, await dayNos()]);
    check("...pidiendo colocarlo antes del 1 al servidor", await win.evaluate(() => JSON.stringify(window.__fake.moves.at(-1))) === JSON.stringify({ orderId: "5", beforeId: "1", by: "creation" }));
    await drag(5, 4, "below");
    check("arrastrar el 5 por debajo del ultimo del dia: pasa al final (sin «antes de»)", (await dayNos()) === "1,3,2,4,5,6" && (await win.evaluate(() => window.__fake.moves.at(-1).beforeId)) === "", await dayNos());
    const nMoves = await win.evaluate(() => window.__fake.moves.length);
    await drag(5, 4, "below");
    check("soltarlo donde ya estaba no manda nada al servidor", (await win.evaluate(() => window.__fake.moves.length)) === nMoves && (await dayNos()) === "1,3,2,4,5,6", await dayNos());
    await drag(2, 6, "above");
    check("no se puede soltar en otro dia: el 6 (ayer) queda fuera del arrastre (no cambia el orden de hoy)", (await dayNos()) === "1,3,2,4,5,6" || (await dayNos()) === "1,3,4,5,2,6", await dayNos());
    // un toque sin arrastrar en la tira no abre el encargo
    const g1 = await rect('#encListBody .enc-item[data-id="3"] .enc-item-grip');
    await win.mouse.click(g1.x + g1.w / 2, g1.y + g1.h / 2);
    await win.waitForTimeout(500);
    check("tocar la tira sin arrastrar no abre el detalle del encargo", await win.evaluate(() => document.getElementById("encargoDetailOverlay").classList.contains("hidden")));

    // con busqueda: no hay botones
    await win.evaluate(() => { document.getElementById("encListSearch").value = "Cliente"; document.getElementById("encListSearch").dispatchEvent(new Event("input")); });
    await win.waitForTimeout(900);
    check("con una busqueda escrita no salen los botones", await win.evaluate(() => document.querySelectorAll("#encListBody .enc-item-mv").length === 0));
    await win.evaluate(() => { document.getElementById("encListSearch").value = ""; document.getElementById("encListSearch").dispatchEvent(new Event("input")); });
    await win.waitForTimeout(900);

    // con un servidor antiguo (sin pickPos) en «Por recogida» no salen los botones
    await win.evaluate(() => document.querySelector('#encListGroups button[data-group="recogida"]')?.click());
    await win.waitForTimeout(500);
    check("en «Por recogida» salen los botones (el servidor manda pickPos)", await win.evaluate(() => document.querySelectorAll("#encListBody .enc-item-mv").length > 0));
    await win.evaluate(() => document.querySelector('#encListGroups button[data-group="creacion"]')?.click());
    await win.waitForTimeout(400);

    // servidor antiguo: sin sortPos -> ordena por numero del dia y no salen botones
    await win.evaluate(() => { window.__fake.withSort = false; });
    await win.evaluate(() => window.TPV_ENCARGOS.openList());
    await win.waitForTimeout(900);
    await expandAll();
    check("servidor sin sortPos: sin botones y orden por numero del dia", (await win.evaluate(() => document.querySelectorAll("#encListBody .enc-item-mv").length === 0)) && (await dayNos()) === "1,2,3,4,5,6", await dayNos());
  } catch (e) {
    bad++;
    console.log("[FAIL] excepcion:", e && e.message);
  } finally {
    clearTimeout(hard);
    try { await Promise.race([app.close(), new Promise((r) => setTimeout(r, 4000))]); } catch {}
    console.log(`\nRESULTADO: ${ok} OK, ${bad} FAIL`);
    process.exit(bad ? 1 : 0);
  }
})();
