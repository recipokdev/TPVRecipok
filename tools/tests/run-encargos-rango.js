// run-encargos-rango.js -- filtro de la lista de Encargos por dias de RECOGIDA (Desde / Hasta; sin Hasta, solo el dia de Desde) y listas
// impresas de hoy, de mañana y de lo filtrado. Servidor FALSO en la pagina (entiende from/to). Uso: node tools/tests/run-encargos-rango.js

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
  const hard = setTimeout(() => { console.log("[FAIL] la prueba no termino a tiempo"); process.exit(1); }, 170000);
  const app = await electron.launch({
    args: [root],
    cwd: root,
    env: {
      ...process.env, TPV_E2E: "1", TPV_MODE: "demo", TPV_E2E_BACKGROUND: "1", TPV_E2E_REQUIRE_ONLINE: "0", TPV_E2E_ALLOW_WRITES: "0",
      TPV_E2E_BASE_URL: "https://plus.recipok.com/demo/api/3", TPV_E2E_API_KEY: "",
      TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-encrango-${Date.now()}`),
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
    await win.waitForFunction(() => !!window.TPV_ENCARGOS && !!window.TPV_CFG, null, { timeout: 30000 });

    await win.evaluate(async () => {
      const dk = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
      const mk = (id, pick, dayNo, st = "pendiente") => ({ id, orderCode: "ENC-" + id, orderLabel: "", dayKey: dk(0), dayNo, sortPos: dayNo, pickPos: 0, status: st, customerName: "Cliente " + id, customerPhone: "", notes: "",
        pickupAt: dk(pick) + " 10:00", total: 10, collected: 0, pending: 10, lines: [{ name: "Tarta " + id, qty: 1, total: 10 }], version: 1, codcliente: "1" });
      // pendientes: 1 vencido (ayer), 2 y 3 hoy, 4 mañana, 5 y 6 dentro de 2 dias, 7 dentro de 5 dias; recogido: 8 (hoy)
      window.__fake = { queries: [], rows: [mk(1, -1, 1), mk(2, 0, 2), mk(3, 0, 3), mk(4, 1, 4), mk(5, 2, 5), mk(6, 2, 6), mk(7, 5, 7), mk(8, 0, 8, "recogido")] };
      window.__dk = dk;
      const realFetch = window.fetch.bind(window);
      window.fetch = async (url, init) => {
        const u = String(url);
        const m = u.match(/[?&]action=([a-z-]+)/);
        if (!m || !/customer-order/.test(m[1])) return realFetch(url, init);
        const get = (k) => { const x = u.match(new RegExp("[?&]" + k + "=([^&]*)")); return x ? decodeURIComponent(x[1]) : ""; };
        window.__fake.queries.push({ status: get("status"), from: get("from"), to: get("to") });
        const st = get("status").split(",").filter(Boolean), from = get("from"), to = get("to");
        const rows = window.__fake.rows.filter((r) => (!st.length || st.includes(r.status)) && (!from || r.pickupAt.slice(0, 10) >= from) && (!to || r.pickupAt.slice(0, 10) <= to));
        return new Response(JSON.stringify({ ok: true, byTerminal: false, data: rows }), { status: 200, headers: { "Content-Type": "application/json" } });
      };
      window.ensurePrinterSelectedForPrint = async () => ""; // sin impresora: el html se queda guardado en lastPrintHtml y no se imprime nada
      await window.TPV_CFG.set("ui.encargosEnabled", true);
      await window.TPV_ENCARGOS.loadEnabled();
      window.TPV_ENCARGOS.init();
    });
    const ids = () => win.evaluate(() => [...document.querySelectorAll("#encListBody .enc-item")].map((e) => e.dataset.id).join(","));
    const expand = async () => { for (let i = 0; i < 12; i++) { const n = await win.evaluate(() => { const g = document.querySelector('#encListBody .enc-group.is-toggle[data-open="0"]'); if (g) g.click(); return !!g; }); if (!n) break; } await win.waitForTimeout(200); };
    const setDate = async (id, v) => { await win.evaluate(([i, val]) => { const e = document.getElementById(i); e.value = val; e.dispatchEvent(new Event("change", { bubbles: true })); }, [id, v]); await win.waitForTimeout(700); await expand(); };
    const dk = (n) => win.evaluate((x) => window.__dk(x), n);
    const vis = (id) => win.evaluate((i) => { const e = document.getElementById(i); return !!e && !e.classList.contains("hidden") && e.getBoundingClientRect().width > 0; }, id);
    const lastHtml = () => win.evaluate(() => window.TPV_ENCARGOS.getLastPrintHtml());
    const waitPrint = async (prev) => { for (let i = 0; i < 25; i++) { const h = await lastHtml(); if (h && h !== prev) return h; await win.waitForTimeout(300); } return ""; };
    const strip = (h) => h.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

    await win.evaluate(() => window.TPV_ENCARGOS.openList());
    for (let i = 0; i < 60 && !(await ids()); i++) { await win.waitForTimeout(300); if (i % 12 === 11) await win.evaluate(async () => { await window.TPV_CFG.set("ui.encargosEnabled", true); await window.TPV_ENCARGOS.loadEnabled(); window.TPV_ENCARGOS.openList(); }); } // reintenta si la lista no llego a abrirse (arranque lento)
    await expand();
    check("sin filtro salen todos los pendientes", (await ids()) === "1,2,3,4,5,6,7", await ids());
    const label = () => win.evaluate(() => document.getElementById("encListDateLabel").textContent.trim());
    const popOpen = (id) => win.evaluate((i) => !document.getElementById(i).classList.contains("hidden"), id);
    check("sin filtro: un solo boton de fecha que dice «Todas las fechas» y el cuadrito esta cerrado", (await vis("encListDateBtn")) && (await label()) === "Todas las fechas" && !(await popOpen("encListDatePop")), await label());
    check("hay un unico boton Imprimir (con menu cerrado)", (await vis("encListPrintMenuBtn")) && !(await popOpen("encListPrintPop")) && !(await vis("encListPrintBtn")));
    await win.evaluate(() => document.getElementById("encListDateBtn").click());
    check("pulsar el boton de fecha abre el cuadrito con UNA sola fecha («Día») y la opcion «+ Hasta otro día»", (await popOpen("encListDatePop")) && (await vis("encListFrom")) && !(await vis("encListTo")) && (await vis("encListAddTo")) && !(await vis("encListRangeClear")));
    await win.evaluate(() => document.getElementById("encListAddTo").click());
    check("«+ Hasta otro día» enseña la segunda fecha y la primera pasa a llamarse «Desde»", (await vis("encListTo")) && !(await vis("encListAddTo")) && (await win.evaluate(() => document.getElementById("encListFromLbl").textContent)) === "Desde");
    check("con la segunda fecha visible hay «− Solo un día»", await vis("encListDropTo"));
    await win.evaluate(() => document.getElementById("encListDropTo").click());
    check("«− Solo un día» vuelve a UNA sola fecha («Día») y la opcion «+ Hasta otro día»", !(await vis("encListTo")) && (await vis("encListAddTo")) && !(await vis("encListDropTo")) && (await win.evaluate(() => document.getElementById("encListFromLbl").textContent)) === "Día");
    await win.evaluate(() => document.getElementById("encListAddTo").click());
    await win.evaluate(() => document.getElementById("encListDateBtn").click());
    check("pulsar otra vez el boton cierra el cuadrito", !(await popOpen("encListDatePop")));
    await win.evaluate(() => document.getElementById("encListPrintMenuBtn").click());
    check("el menu Imprimir ofrece hoy y mañana (y no «lo filtrado» sin filtro)", (await vis("encListPrintBtn")) && (await vis("encListPrintTomorrowBtn")) && !(await vis("encListPrintRangeBtn")));
    await win.evaluate(() => document.getElementById("encListDateBtn").click());
    check("abrir el de fecha cierra el de imprimir (solo uno abierto)", (await popOpen("encListDatePop")) && !(await popOpen("encListPrintPop")));
    await win.mouse.click(5, 5);
    await win.waitForTimeout(200);
    check("tocar fuera cierra el cuadrito", !(await popOpen("encListDatePop")));

    // Solo «Desde»: ese unico dia
    await setDate("encListFrom", await dk(2));
    check("solo Desde (dentro de 2 dias): salen solo ese dia (5,6)", (await ids()) === "5,6", await ids());
    check("...y el boton de fecha se marca con la fecha elegida y una ✕ para quitarla", (await win.evaluate(() => document.getElementById("encListDateBtn").classList.contains("is-on"))) && (await vis("encListDateX")) && (await label()) !== "Todas las fechas", await label());
    const q = await win.evaluate(() => window.__fake.queries.at(-1));
    check("el servidor recibe from = to = ese dia", q.from === (await dk(2)) && q.to === (await dk(2)), q);

    // Desde y Hasta
    await setDate("encListTo", await dk(5));
    if (process.env.ENC_SHOT) {
      await win.screenshot({ path: process.env.ENC_SHOT });
      await win.evaluate(() => document.getElementById("encListDateBtn").click()); await win.waitForTimeout(250);
      await win.screenshot({ path: process.env.ENC_SHOT.replace(".png", "-fecha.png") });
      await win.evaluate(() => document.getElementById("encListPrintMenuBtn").click()); await win.waitForTimeout(250);
      await win.screenshot({ path: process.env.ENC_SHOT.replace(".png", "-imprimir.png") });
      await win.evaluate(() => document.getElementById("encListPrintMenuBtn").click());
    }
    check("Desde +2 hasta +5: 5,6,7 (el boton dice «… – …»)", (await ids()) === "5,6,7" && / – /.test(await label()), [await ids(), await label()]);
    await setDate("encListFrom", await dk(0));
    await setDate("encListTo", await dk(1));
    check("Desde hoy hasta mañana: 2,3,4 (no el vencido)", (await ids()) === "2,3,4", await ids());

    // al reves: se dan la vuelta
    await setDate("encListFrom", await dk(1));
    await setDate("encListTo", await dk(0));
    check("fechas puestas al reves (mañana → hoy): se interpreta de hoy a mañana (2,3,4)", (await ids()) === "2,3,4", await ids());

    // Hasta sin Desde
    await setDate("encListFrom", "");
    await setDate("encListTo", await dk(0));
    check("solo Hasta (hoy): todo hasta hoy, vencidos incluidos (1,2,3)", (await ids()) === "1,2,3", await ids());

    // Quitar la segunda fecha con el filtro ya puesto: queda solo el dia de Desde
    await setDate("encListFrom", await dk(2));
    await setDate("encListTo", await dk(5));
    await win.evaluate(() => document.getElementById("encListDateBtn").click());
    await win.evaluate(() => document.getElementById("encListDropTo").click());
    await win.waitForTimeout(700); await expand();
    check("«− Solo un día» con rango puesto: queda solo el dia de Desde (5,6) y se quita la segunda fecha", (await ids()) === "5,6" && !(await win.evaluate(() => document.getElementById("encListTo").value)) && !(await vis("encListTo")), [await ids()]);
    await win.evaluate(() => document.getElementById("encListDateBtn").click());
    // Imprimir lo filtrado: Desde +2, Hasta +5
    await setDate("encListFrom", await dk(2));
    await setDate("encListTo", await dk(5));
    await win.evaluate(() => document.getElementById("encListPrintMenuBtn").click());
    check("con filtro el menu Imprimir añade «Lo filtrado» con el rango", (await vis("encListPrintRangeBtn")) && /–/.test(await win.evaluate(() => document.getElementById("encListPrintRangeInfo").textContent)));
    await win.evaluate(() => document.getElementById("encListPrintRangeBtn").click());
    const h1 = await waitPrint("");
    let t = strip(h1);
    check("imprimir lo filtrado: pone titulo con el rango y los 3 encargos (5,6,7), sin hoy ni el vencido", /ENCARGOS \(3\)/.test(t) && /Tarta 5/.test(t) && /Tarta 6/.test(t) && /Tarta 7/.test(t) && !/Tarta 2/.test(t) && !/Tarta 1\b/.test(t), t.slice(0, 300));
    check("...con un titulo por cada dia (2 dias distintos)", (strip(h1).match(/\b(LUNES|MARTES|MI[ÉE]RCOLES|JUEVES|VIERNES|S[ÁA]BADO|DOMINGO)\b/g) || []).length >= 2, t.slice(0, 400));

    // Imprimir mañana: solo mañana, aunque haya filtro
    await win.waitForTimeout(1800); // el boton Imprimir queda «Imprimiendo…» un minimo de 1,5 s (evita copias de mas)
    await win.evaluate(() => { document.getElementById("encListPrintMenuBtn").click(); document.getElementById("encListPrintTomorrowBtn").click(); });
    const h2 = await waitPrint(h1);
    t = strip(h2);
    check("imprimir mañana: «ENCARGOS PARA MAÑANA (1)» solo con el 4", /ENCARGOS PARA MA[ÑN]ANA \(1\)/.test(t) && /Tarta 4/.test(t) && !/Tarta 5/.test(t) && !/Tarta 2/.test(t), t.slice(0, 300));
    const qt = await win.evaluate(() => window.__fake.queries.at(-1));
    check("...pidiendo al servidor solo el dia de mañana", qt.from === (await dk(1)) && qt.to === (await dk(1)), qt);

    // Imprimir hoy: hoy y vencidos (como siempre), con el filtro puesto
    await win.waitForTimeout(1800); // el boton Imprimir queda «Imprimiendo…» un minimo de 1,5 s (evita copias de mas)
    await win.evaluate(() => { document.getElementById("encListPrintMenuBtn").click(); document.getElementById("encListPrintBtn").click(); });
    const h3 = await waitPrint(h2);
    t = strip(h3);
    check("imprimir hoy: «ENCARGOS PARA HOY (3)» con el vencido y los de hoy (1,2,3)", /ENCARGOS PARA HOY \(3\)/.test(t) && /Tarta 1\b/.test(t) && /Tarta 2/.test(t) && /Tarta 3/.test(t) && /VENCIDO/.test(t), t.slice(0, 300));

    // Quitar filtro
    await win.evaluate(() => document.getElementById("encListDateBtn").click());
    check("con filtro el cuadrito trae «Quitar filtro»", await vis("encListRangeClear"));
    await win.evaluate(() => document.getElementById("encListRangeClear").click());
    await win.waitForTimeout(700); await expand();
    check("«Quitar filtro» vuelve a mostrar todo y el boton vuelve a «Todas las fechas»", (await ids()) === "1,2,3,4,5,6,7" && (await label()) === "Todas las fechas" && !(await popOpen("encListDatePop")), await ids());
    check("las casillas se vacian", await win.evaluate(() => !document.getElementById("encListFrom").value && !document.getElementById("encListTo").value));

    // Atajos Hoy / Mañana
    await win.evaluate(() => { document.getElementById("encListDateBtn").click(); document.querySelector('#encListDatePop button[data-q="tomorrow"]').click(); });
    await win.waitForTimeout(700); await expand();
    check("atajo «Mañana»: solo el 4, el boton dice «Mañana» y el cuadrito se cierra", (await ids()) === "4" && (await label()) === "Mañana" && !(await popOpen("encListDatePop")) && (await win.evaluate(() => document.getElementById("encListFrom").value)) === (await dk(1)), [await ids(), await label()]);
    await win.evaluate(() => document.getElementById("encListDateX").click());
    await win.waitForTimeout(700); await expand();
    check("la ✕ del boton quita el filtro de un toque", (await ids()) === "1,2,3,4,5,6,7" && (await label()) === "Todas las fechas", await ids());

    // Dias plegables: con filtro se abren todos; al quitarlo vuelve cada uno a como estaba
    await win.evaluate(() => document.getElementById("encListCloseBtn").click());
    await win.waitForTimeout(300);
    await win.evaluate(() => window.TPV_ENCARGOS.openList());
    for (let i = 0; i < 60 && !(await ids()); i++) await win.waitForTimeout(300);
    check("lista recien abierta: solo vencido y hoy abiertos (1,2,3)", (await ids()) === "1,2,3", await ids());
    await win.evaluate(() => { const g = [...document.querySelectorAll("#encListBody .enc-group")].find((x) => x.dataset.open === "0"); g.click(); }); // abre «mañana» a mano
    await win.waitForTimeout(250);
    check("abro «mañana» a mano (1,2,3,4)", (await ids()) === "1,2,3,4", await ids());
    await win.evaluate(([f, t]) => { for (const [id, v] of [["encListFrom", f], ["encListTo", t]]) { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })); } }, [await dk(1), await dk(5)]);
    await win.waitForTimeout(800);
    check("con filtro (mañana → +5) se abren TODOS los dias automaticamente (4,5,6,7)", (await ids()) === "4,5,6,7", await ids());
    await win.evaluate(() => document.querySelector("#encListBody .enc-group").click()); // pliego «mañana» durante el filtro
    await win.waitForTimeout(250);
    check("lo que se pliega durante el filtro se respeta mientras dura (5,6,7)", (await ids()) === "5,6,7", await ids());
    await win.evaluate(() => { document.getElementById("encListDateBtn").click(); document.getElementById("encListRangeClear").click(); });
    await win.waitForTimeout(800);
    check("al quitar el filtro: los que estaban plegados se pliegan y los que estaban abiertos se mantienen (1,2,3,4)", (await ids()) === "1,2,3,4", await ids());

    // Pestaña Recogidos con filtro
    await win.evaluate(() => document.querySelector('#encListTabs button[data-tab="recogido"]').click());
    await win.waitForTimeout(700); await expand();
    check("Recogidos sin filtro: sale el 8", (await ids()) === "8", await ids());
    await setDate("encListFrom", await dk(1));
    check("Recogidos con filtro de mañana: ninguno, con el mensaje del rango", (await ids()) === "" && /Ningún encargo con recogida/.test(await win.evaluate(() => document.getElementById("encListBody").textContent)), await win.evaluate(() => document.getElementById("encListBody").textContent.slice(0, 120)));

    // Reabrir la lista: filtro limpio
    await win.evaluate(() => document.getElementById("encListCloseBtn").click());
    await win.waitForTimeout(300);
    await win.evaluate(() => window.TPV_ENCARGOS.openList());
    await win.waitForTimeout(900);
    check("al reabrir la lista el filtro vuelve a estar vacio", await win.evaluate(() => !document.getElementById("encListFrom").value && !document.getElementById("encListTo").value) && (await label()) === "Todas las fechas");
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
