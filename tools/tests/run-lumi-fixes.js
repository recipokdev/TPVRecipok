// run-lumi-fixes.js -- prueba (bateria, nivel full) de los fallos que dio Lumi en la reunion del 25-nov-2026 (Modo Mesas, dividir cuenta):
//   1) con una division SIN ACABAR, ir a una mesa libre recargaba la parte antigua una y otra vez («Reanudado cobro dividido») y no se podia salir;
//   2) mover una mesa con la cuenta dividida llevaba solo UNA parte (la otra se quedaba en la mesa de origen);
//   3) fusionar mesas ocupadas esperaba a tres operaciones de red seguidas (tardaba segundos) y no fusionaba las partes de una cuenta dividida;
//   4) los clientes no traian direccion/CP/ciudad (en FacturaScripts reciente viven en `contactos`, no en `clientes`);
//   5) el nombre del producto en el carrito salia en vertical (letra por letra) cuando la fila llevaba mucho importe/cantidad;
//   6) la direccion del cliente en facturas/tickets salia «(sin informar)» (hay que leerla del contacto de facturacion);
//   7) un ticket ya dividido no se podia volver a dividir («usa Partes = 1 para unificar primero»): ahora se subdivide esa parte;
//   8) mover / fusionar mesas DESDE EL PLANO (antes solo desde el carrito): elegir origen y destino en el plano, sin cambiar la mesa seleccionada.
// Un solo TPV real contra la tienda de pruebas (perfil persistente con sesion ya iniciada; nunca se escribe PIN). Deja las mesas M1-M4 limpias.
// Uso: node tools/tests/run-lumi-fixes.js [--store=zz_bateria_tpv]
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const M1 = "tut-room-1::m1", M2 = "tut-room-1::m2", M3 = "tut-room-1::m3";
let kill = () => {};

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kill(); process.exit(1); }, 420000);
  const out = {};
  let app = null, win = null;
  try {
    const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), require("./test-store").P1), TPV_TEST_LABEL: "A" };
    delete env.TPV_E2E; delete env.TPV_E2E_USER_DATA; delete env.TPV_MODE;
    app = await electron.launch({ args: [ROOT], cwd: ROOT, env });
    const pid = app.process().pid;
    kill = () => { try { require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {} };
    const t0 = Date.now();
    while (!win && Date.now() - t0 < 60000) {
      for (const w of app.windows()) { try { if (!w.url().includes("index.html")) continue; if (await w.evaluate(() => !!document.getElementById("cashHeaderBtn"))) { win = w; break; } } catch {} }
      if (!win) await sleep(400);
    }
    if (!win) throw new Error("No se encontro la ventana principal");
    for (let i = 0; i < 150; i++) { if (await win.evaluate(() => typeof TPV_LOADING !== "undefined" && TPV_LOADING === false && !!window.RECIPOK_API?.apiKey).catch(() => false)) break; await sleep(200); }
    await sleep(3000);

    // ---------- preparacion: Modo Mesas, productos de prueba, limpieza de las mesas M1-M4
    out.prep = await win.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await setMesasInlineModeEnabled(true, { persist: false }); setMesasInlineView("transacciones", { persist: false });
      const seen = new Set(); window.__prods = [];
      for (const p of products.filter((x) => Number(x.price) > 0 && !x.variants && !isOfferPackProductById(getProductBaseId(x)) && !(getProductAddonsForProduct(x) || []).length && !productHasDerivedStockMarker(x))) {
        const k = String(p.name).slice(0, 7); if (seen.has(k)) continue; seen.add(k); window.__prods.push(p); if (window.__prods.length >= 6) break;
      }
      window.__sel = (u) => { updateMesasSelectionFromContext({ tableUid: u }); syncTpvCartWithSelectedMesa(); };
      window.__cart = () => cart.map((c) => String(c.name).slice(0, 8) + ":" + c.qty).sort().join(",");
      window.__mine = () => parkedTickets.filter((t) => !t.paid && ["tut-room-1::m1", "tut-room-1::m2", "tut-room-1::m3", "tut-room-1::m4"].includes(String(t.mesaUid || "")));
      window.__loc = () => window.__mine().map((t) => ({ mesa: String(t.mesaUid).slice(-2), nombre: String(t.name || ""), n: (t.items || []).length, u: Math.round((t.items || []).reduce((a, l) => a + (Number(l.qty) || 0), 0) * 1000) / 1000, total: Number(t.total) }));
      window.__clean = async () => {
        for (let n = 0; n < 10; n++) { const i = parkedTickets.findIndex((t) => !t.paid && ["tut-room-1::m1", "tut-room-1::m2", "tut-room-1::m3", "tut-room-1::m4"].includes(String(t.mesaUid || ""))); if (i < 0) break; try { await deleteParkedTicketByIndex(i, { confirm: false }); } catch (e) {} await sleep(500); }
        localStorage.removeItem(SPLIT_SESSION_STATE_KEY); cart = []; setCurrentParkedTicketIndex(null); renderCart(); await sleep(1200);
      };
      window.__toasts = []; const ot = window.toast; window.toast = function (...a) { window.__toasts.push(String(a[0])); return ot.apply(this, a); };
      await window.__clean();
      return { prods: window.__prods.length, mesas: MESAS_INLINE_ACTIVE };
    });

    // ---------- 1) mesa M3 con 4 lineas, dividir en 2 partes; despues ir a la mesa LIBRE M2
    out.t1 = await win.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const r = {};
      __sel("tut-room-1::m3"); await sleep(800);
      addToCart(__prods[0]); addToCart(__prods[1]); addToCart(__prods[0]); addToCart(__prods[2]); await sleep(6000);
      document.getElementById("parkedSplitBtn").click();
      for (let i = 0; i < 40 && document.getElementById("splitTicketOverlay").classList.contains("hidden"); i++) await sleep(300);
      const sel = document.getElementById("splitTicketModeSelect"); sel.value = "items"; sel.dispatchEvent(new Event("change"));
      splitTicketPartsCount = 2; if (splitTicketPartsInput) splitTicketPartsInput.value = "2"; splitTicketMode = "items";
      initSplitItemsMatrixFromCurrentCart();
      splitTicketItemsMatrix = cart.map((l, i) => (i % 2 === 0 ? [Number(l.qty), 0] : [0, Number(l.qty)]));
      await confirmSplitTicket(); await sleep(2500);
      r.partes = __loc();
      window.__toasts.length = 0;
      __sel("tut-room-1::m2"); await sleep(5000);
      r.enMesaLibre = { cart: __cart(), cargado: getCurrentLoadedParkedTicket()?.name || null, toasts: window.__toasts.slice() };
      r.partesSiguen = __loc().filter((t) => t.mesa === "m3").length;
      __sel("tut-room-1::m3"); await sleep(1500);
      r.alVolver = { cargado: getCurrentLoadedParkedTicket()?.name || null, cart: __cart() };
      return r;
    });

    // ---------- 2) mover M3 (con las 2 partes) a la mesa libre M2
    out.t2 = await win.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const ok = await moveMesaPendingTicket("tut-room-1::m3", "tut-room-1::m2"); await sleep(3000);
      const loc = __loc();
      let st = null; try { st = JSON.parse(localStorage.getItem(SPLIT_SESSION_STATE_KEY) || "null"); } catch {}
      return { ok, enM2: loc.filter((t) => t.mesa === "m2").length, enM3: loc.filter((t) => t.mesa === "m3").length, sesionMesa: st && st.mesaUid };
    });

    // ---------- 3) fusionar M2 (con las 2 partes) en M1 ocupada, con el stock de FS LENTO (3 s por operacion): la pantalla no debe esperar
    out.t3 = await win.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const r = {};
      __sel("tut-room-1::m1"); await sleep(800);
      addToCart(__prods[3]); addToCart(__prods[4]); await sleep(6000);
      r.antes = __loc();
      const sumaAntes = r.antes.reduce((a, t) => a + t.total, 0);
      const lineasAntes = r.antes.reduce((a, t) => a + t.n, 0);
      r.unidadesAntes = Math.round(r.antes.reduce((a, t) => a + t.u, 0) * 1000) / 1000;
      const realSync = syncReservedStockDeltaToFS;
      syncReservedStockDeltaToFS = async (...a) => { await sleep(3000); return realSync(...a); };
      const t0 = Date.now();
      r.ok = await mergeMesaPendingTickets("tut-room-1::m2", "tut-room-1::m1");
      r.fusionMs = Date.now() - t0;
      r.alMomento = __loc();
      r.sumaAntes = Math.round(sumaAntes * 100) / 100; r.lineasAntes = lineasAntes;
      await sleep(11000); // da tiempo a las operaciones lentas en segundo plano
      syncReservedStockDeltaToFS = realSync;
      r.local = __loc();
      const resp = await fetch(`${TPV_SYNC_API_URL}?action=list-parked-reservations&slug=${encodeURIComponent(getCurrentSlugForReservations())}&codalmacen=${encodeURIComponent(getCurrentWarehouseCode())}`, { headers: { "X-TPV-API-KEY": getTpvSyncApiKey() }, cache: "no-store" });
      const j = await resp.json();
      r.servidor = (Array.isArray(j?.data) ? j.data : []).filter((x) => !x.paid && ["tut-room-1::m1", "tut-room-1::m2", "tut-room-1::m3"].includes(String(x.mesaUid || ""))).map((x) => ({ mesa: String(x.mesaUid).slice(-2), n: (x.items || []).length, u: Math.round((x.items || []).reduce((a, l) => a + (Number(l.qty) || 0), 0) * 1000) / 1000, total: Number(x.total) }));
      return r;
    });

    // ---------- 4) clientes: direccion/CP/ciudad desde `contactos` (la lista de clientes de FS no los trae)
    out.t4 = await win.evaluate(async () => {
      const cs = window.CUSTOMER_SELECTOR; if (!cs) return { sinSelector: true };
      const oldCfg = cs._cfg, oldFetch = cs._fetchJson;
      cs._cfg = { baseUrl: "https://prueba.local/x/api/3" };
      cs._fetchJson = async (url) => {
        if (String(url).includes("/contactos")) return [{ idcontacto: 7, codcliente: "5", direccion: "Calle Mayor 3", codpostal: "08001", ciudad: "Barcelona", provincia: "Barcelona", email: "contacto@x.es" }, { idcontacto: 8, codcliente: "9", direccion: "Otra 1", codpostal: "28001", ciudad: "Madrid" }];
        return [{ codcliente: "5", nombre: "Cliente Cinco", razonsocial: "Cliente Cinco SL", cifnif: "B123", email: "", idcontactofact: 7 }, { codcliente: "9", nombre: "Cliente Nueve", cifnif: "A1", email: "propio@x.es", idcontactofact: 99 }, { codcliente: "11", nombre: "Sin contacto", cifnif: "C1", idcontactofact: 0 }];
      };
      let lista = [];
      try { lista = await cs._loadCustomers(); } finally { cs._cfg = oldCfg; cs._fetchJson = oldFetch; }
      const por = (c) => (lista.find((x) => x.codcliente === c) || {})._raw || {};
      // si falla la peticion de contactos se sigue sin ellos (como hasta ahora)
      cs._cfg = { baseUrl: "https://prueba.local/x/api/3" };
      cs._fetchJson = async (url) => { if (String(url).includes("/contactos")) throw new Error("caido"); return [{ codcliente: "5", nombre: "Cliente Cinco", cifnif: "B123" }]; };
      let sinContactos = []; try { sinContactos = await cs._loadCustomers(); } finally { cs._cfg = oldCfg; cs._fetchJson = oldFetch; }
      return { c5: por("5"), c9: por("9"), c11: por("11"), total: lista.length, sinContactos: sinContactos.length };
    });

    // ---------- 5) texto vertical del carrito: ancho minimo del nombre (con control: con las reglas ANTIGUAS se reproduce el colapso)
    out.t5 = await win.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await window.__clean();
      __sel("tut-room-1::m4"); await sleep(800);
      addToCart(__prods[1]); await sleep(1200);
      // El carrito de Lumi mide ~300 px (clamp(300px,29vw,356px) en pantallas de ~1000 px): se fija ese ancho para que no dependa de la ventana.
      const ancho = document.createElement("style"); ancho.id = "__ancho"; ancho.textContent = ".cart-card{width:300px!important;min-width:300px!important;max-width:300px!important;flex:0 0 300px!important}"; document.head.appendChild(ancho);
      cart[0].name = "Hamburguesa especial de la casa con queso"; cart[0].qty = 12.375; cart[0].price = 1234.5; cart[0].grossPrice = 1358.0; renderCart(); await sleep(500);
      const medir = () => { const el = document.querySelector(".cart-line .cart-line-name"); const line = document.querySelector(".cart-line"); return { nombre: el ? Math.round(el.getBoundingClientRect().width) : -1, fila: line ? Math.round(line.getBoundingClientRect().width) : -1, alto: el ? Math.round(el.getBoundingClientRect().height) : -1, controlesDebajo: (() => { const q = document.querySelector(".cart-line .qty-controls"); return !!(el && q && q.getBoundingClientRect().top >= el.getBoundingClientRect().bottom - 1); })(), carrito: Math.round((document.querySelector(".cart-card")?.getBoundingClientRect().width) || 0) }; };
      const r = { conArreglo: medir() };
      const st = document.createElement("style"); st.id = "__viejo"; st.textContent = ".cart-line-name{flex:1 1 0%!important;min-width:0!important}.cart-line{flex-wrap:nowrap!important}.cart-line-controls{display:contents!important}"; document.head.appendChild(st);
      await sleep(300); r.reglasAntiguas = medir(); st.remove();
      await sleep(300); r.otraVez = medir();
      document.getElementById("__ancho")?.remove();
      return r;
    });

    // ---------- 6) factura/ticket: la direccion del cliente sale del contacto (en `clientes` de FS no esta) y no se pierde si falla la peticion
    out.t6 = await win.evaluate(async () => {
      const COD = "ZZTEST6";
      const realFetch = fetchApiResourceWithParams;
      const llamadas = [];
      const r = {};
      try {
        let contactosCaido = false;
        fetchApiResourceWithParams = async (recurso, params) => {
          llamadas.push(recurso);
          if (recurso === "contactos") { if (contactosCaido) throw new Error("caido"); return [{ idcontacto: 3, codcliente: COD, direccion: "Otra calle 9", codpostal: "00000", ciudad: "Nada" }, { idcontacto: 7, codcliente: COD, direccion: "Calle Mayor 3", codpostal: "08001", ciudad: "Barcelona", provincia: "Barcelona" }]; }
          return [{ codcliente: COD, nombre: "Cliente Seis", razonsocial: "Cliente Seis SL", cifnif: "B6666", idcontactofact: 7 }];
        };
        delete customerPrintCache[COD];
        r.refresco = await refreshCustomerPrintCacheByCod(COD);
        r.cache = { ...(getCustomerPrintCacheByCod(COD) || {}) };
        r.facturaDatos = await getInvoiceCustomerBillingInfo({ codcliente: COD, clientName: "x" });
        r.ficha = await fetchClienteByCodcliente(COD);
        // la peticion del contacto falla: se sigue y la cache conserva la direccion buena
        contactosCaido = true;
        r.refrescoCaido = await refreshCustomerPrintCacheByCod(COD);
        r.cacheTrasCaida = { ...(getCustomerPrintCacheByCod(COD) || {}) };
        r.facturaTrasCaida = await getInvoiceCustomerBillingInfo({ codcliente: COD, clientName: "x" });
        // un cliente que YA trae direccion no pide contactos
        const antes = llamadas.length;
        const propio = await completeClienteAddressFromContactos({ codcliente: COD, direccion: "Propia 1", codpostal: "1", ciudad: "C" });
        r.propio = { direccion: propio.direccion, pidioContactos: llamadas.length > antes };
      } catch (e) { r.error = String(e && e.message || e); }
      finally { fetchApiResourceWithParams = realFetch; delete customerPrintCache[COD]; saveCustomerPrintCache(); }
      return r;
    });

    // ---------- 7) redividir: dividir en 2 y luego dividir la parte 1 en 2 -> 3 partes (1/3, 2/3, 3/3) en la misma mesa, mismas unidades y mismo total
    out.t7 = await win.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const r = {};
      try {
        await window.__clean();
        __sel("tut-room-1::m4"); await sleep(800);
        addToCart(__prods[0]); addToCart(__prods[1]); addToCart(__prods[0]); addToCart(__prods[2]); await sleep(6000);
        const suma = (k) => Math.round(window.__loc().reduce((a, t) => a + t[k], 0) * 1000) / 1000;
        r.antes = { n: window.__loc().length, u: suma("u"), total: suma("total") };
        const dividir = async (matriz, partes) => {
          document.getElementById("parkedSplitBtn").click();
          for (let i = 0; i < 40 && document.getElementById("splitTicketOverlay").classList.contains("hidden"); i++) await sleep(300);
          const sel = document.getElementById("splitTicketModeSelect"); sel.value = "items"; sel.dispatchEvent(new Event("change"));
          splitTicketPartsCount = partes; if (splitTicketPartsInput) splitTicketPartsInput.value = String(partes); splitTicketMode = "items";
          initSplitItemsMatrixFromCurrentCart();
          splitTicketItemsMatrix = matriz(cart);
          const errAntes = splitTicketError ? splitTicketError.textContent : "";
          await confirmSplitTicket(); await sleep(2500);
          return { error: splitTicketError ? splitTicketError.textContent : "", errAntes };
        };
        r.d1 = await dividir((c) => c.map((l, i) => (i % 2 === 0 ? [Number(l.qty), 0] : [0, Number(l.qty)])), 2);
        r.tras1 = window.__loc();
        r.cargado1 = getCurrentLoadedParkedTicket()?.name || null;
        // ahora el cargado es la parte 1/2 (2 lineas): se divide ESA parte en 2, una linea a cada nueva parte
        r.lineasParte1 = cart.map((l) => String(l.name).slice(0, 8) + ":" + l.qty);
        r.d2 = await dividir((c) => c.map((l, i) => (i === 0 ? [Number(l.qty), 0] : [0, Number(l.qty)])), 2);
        r.tras2 = window.__loc();
        r.cargado2 = getCurrentLoadedParkedTicket()?.name || null;
        r.totalesAlmacenados = window.__mine().map((t) => ({ name: String(t.name), part: t.splitPart, total: t.splitTotal, grupo: String(t.splitGroupId || "").slice(0, 6) }));
        try { r.sesion = JSON.parse(localStorage.getItem(SPLIT_SESSION_STATE_KEY) || "null"); } catch {}
        r.despues = { n: window.__loc().length, u: suma("u"), total: suma("total") };
        // «Revertir division» sigue funcionando con las 3 partes
        document.getElementById("parkedSplitBtn").click();
        for (let i = 0; i < 40 && document.getElementById("splitTicketOverlay").classList.contains("hidden"); i++) await sleep(300);
        splitTicketPartsCount = 1; if (splitTicketPartsInput) splitTicketPartsInput.value = "1";
        await confirmSplitTicket(); await sleep(2500);
        r.unificado = { n: window.__loc().length, u: suma("u"), total: suma("total"), nombre: window.__loc()[0] && window.__loc()[0].nombre };
      } catch (e) { r.error = String(e && e.message || e); }
      return r;
    });

    // ---------- 8) plano de mesas: «Mover / fusionar» (elegir origen y luego destino en el propio plano)
    out.t8 = {};
    try {
      out.t8.prep = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        await window.__clean();
        __sel("tut-room-1::m1"); await sleep(800); addToCart(__prods[0]); addToCart(__prods[1]); await sleep(6000);
        __sel("tut-room-1::m2"); await sleep(800); addToCart(__prods[2]); addToCart(__prods[3]); await sleep(6000);
        window.__confirmReal = confirmModal; window.__confirmCalls = [];
        confirmModal = async (t, x) => { window.__confirmCalls.push(String(t) + ": " + String(x)); return true; };
        const suma = (k) => Math.round(window.__loc().reduce((a, t) => a + t[k], 0) * 1000) / 1000;
        const r = { antes: window.__loc(), u: suma("u"), total: suma("total"), sel: loadMesasTablesStateForInline().selectedTableId };
        setMesasInlineView("mapa", { persist: false }); await sleep(3500);
        return r;
      });
      let frame = null;
      for (let i = 0; i < 60 && !frame; i++) {
        frame = win.frames().find((f) => f.url().includes("mesas.html")) || null;
        if (frame && !(await frame.evaluate(() => typeof startMapMove === "function" && !!document.querySelector(".gestion-obj.table")).catch(() => false))) frame = null;
        if (!frame) await sleep(500);
      }
      if (!frame) throw new Error("No se encontro el plano de mesas (iframe)");
      const refrescarPlano = async () => { await frame.evaluate(() => { window.postMessage({ type: "tpv:mesas-state-changed" }, "*"); }); await sleep(900); };
      await refrescarPlano();
      // por el boton «⋯» visible de la mesa (sin mantener pulsado): ficha -> «Mover / fusionar» -> aviso de mover
      out.t8.viaBoton = await frame.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const nodos = document.querySelectorAll(".gestion-obj.table");
        const conBoton = document.querySelectorAll(".gestion-obj.table .gestion-opt-btn").length;
        const btn = document.querySelector('.gestion-obj.table[data-table-uid="tut-room-1::m1"] .gestion-opt-btn');
        const r = { mesas: nodos.length, conBoton, ancho: btn ? Math.round(btn.getBoundingClientRect().width) : 0 };
        if (!btn) return r;
        btn.click(); await sleep(300);
        r.fichaAbierta = !!document.querySelector(".gestion-tooltip");
        const mover = document.querySelector('.gestion-tooltip [data-table-act="move"]');
        r.hayMover = !!mover;
        if (mover) { mover.click(); await sleep(300); }
        const b = document.getElementById("mapMoveBanner");
        r.avisoMover = !!b && !b.classList.contains("hidden");
        r.sinBotonesEnMover = document.querySelectorAll(".gestion-obj.table .gestion-opt-btn").length === 0;
        cancelMapMove(); await sleep(300);
        r.botonesVuelven = document.querySelectorAll(".gestion-obj.table .gestion-opt-btn").length === conBoton;
        return r;
      });
      out.t8.eligiendo = await frame.evaluate(() => {
        startMapMove("tut-room-1::m1");
        const b = document.getElementById("mapMoveBanner");
        return { banner: !!b && !b.classList.contains("hidden"), texto: String(document.getElementById("mapMoveBannerText")?.textContent || ""), origen: document.querySelectorAll(".gestion-obj.table.is-move-source").length, destinos: document.querySelectorAll(".gestion-obj.table.is-move-target").length };
      });
      out.t8.cancelado = await frame.evaluate(() => {
        cancelMapMove();
        const b = document.getElementById("mapMoveBanner");
        return { banner: !!b && !b.classList.contains("hidden"), origen: document.querySelectorAll(".gestion-obj.table.is-move-source").length };
      });
      out.t8.sinCambios = await win.evaluate(() => window.__loc().map((t) => t.mesa).sort());
      // mover m1 -> m3 (libre)
      out.t8.avisosAntesDeMover = await win.evaluate(() => { const a = window.__toasts.slice(); window.__toasts.length = 0; return a; });
      await frame.evaluate(() => { startMapMove("tut-room-1::m1"); handleMapMoveTargetClick("tut-room-1::m3"); });
      await sleep(3500);
      out.t8.tras_mover = await win.evaluate(() => ({ loc: window.__loc(), sel: loadMesasTablesStateForInline().selectedTableId, avisos: window.__toasts.slice() }));
      await refrescarPlano();
      // fusionar m3 -> m2 (ocupada), con confirmacion
      await frame.evaluate(() => { startMapMove("tut-room-1::m3"); handleMapMoveTargetClick("tut-room-1::m2"); });
      await sleep(4500);
      out.t8.tras_fusion = await win.evaluate(() => ({ loc: window.__loc(), sel: loadMesasTablesStateForInline().selectedTableId, confirmaciones: window.__confirmCalls.slice(), cart: window.__cart() }));
    } catch (e) { out.t8.error = String(e && e.message || e).slice(0, 300); }
    finally {
      await win.evaluate(async () => { try { if (window.__confirmReal) confirmModal = window.__confirmReal; setMesasInlineView("transacciones", { persist: false }); } catch (e) {} });
    }

    // ---------- 9) plano: tras mover una cuenta DIVIDIDA no queda ningun instante la mesa de origen ocupada, ni dos mesas con el mismo importe; y con la ficha abierta no se pierden actualizaciones
    out.t9 = {};
    try {
      out.t9.prep = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        await window.__clean();
        __sel("tut-room-1::m3"); await sleep(800);
        addToCart(__prods[0]); addToCart(__prods[1]); addToCart(__prods[0]); addToCart(__prods[2]); await sleep(6000);
        document.getElementById("parkedSplitBtn").click();
        for (let i = 0; i < 40 && document.getElementById("splitTicketOverlay").classList.contains("hidden"); i++) await sleep(300);
        const sel = document.getElementById("splitTicketModeSelect"); sel.value = "items"; sel.dispatchEvent(new Event("change"));
        splitTicketPartsCount = 2; if (splitTicketPartsInput) splitTicketPartsInput.value = "2"; splitTicketMode = "items";
        initSplitItemsMatrixFromCurrentCart();
        splitTicketItemsMatrix = cart.map((l, i) => (i % 2 === 0 ? [Number(l.qty), 0] : [0, Number(l.qty)]));
        await confirmSplitTicket(); await sleep(2500);
        setMesasInlineView("mapa", { persist: false }); await sleep(3500);
        return window.__loc();
      });
      let frame9 = null;
      for (let i = 0; i < 60 && !frame9; i++) {
        frame9 = win.frames().find((f) => f.url().includes("mesas.html")) || null;
        if (frame9 && !(await frame9.evaluate(() => typeof startMapMove === "function" && !!document.querySelector(".gestion-obj.table")).catch(() => false))) frame9 = null;
        if (!frame9) await sleep(500);
      }
      if (!frame9) throw new Error("No se encontro el plano de mesas (iframe)");
      await frame9.evaluate(() => { window.postMessage({ type: "tpv:mesas-state-changed" }, "*"); }); await sleep(1200);
      await frame9.evaluate(() => {
        window.__rec = []; window.__recT0 = performance.now(); let last = "";
        const f = () => { const g = (u) => { const n = document.querySelector('.gestion-obj.table[data-table-uid="tut-room-1::' + u + '"]'); return n ? (n.className.match(/state-\w+/) || [""])[0] : "-"; }; const cur = "m3=" + g("m3") + " m2=" + g("m2"); if (cur !== last) { window.__rec.push([Math.round(performance.now() - window.__recT0), cur]); last = cur; } window.__recRaf = requestAnimationFrame(f); };
        f();
      });
      out.t9.etiqueta = await frame9.evaluate(() => { const n = document.querySelector('.gestion-obj.table[data-table-uid="tut-room-1::m3"]'); return { total: (n && n.querySelector(".gestion-total") || {}).textContent || "", partes: (n && n.querySelector(".gestion-parts") || {}).textContent || "" }; });
      await win.evaluate(() => { window.__hrec = []; let last = ""; const f = () => { const cur = window.__mine().map((t) => String(t.name).slice(-5) + "@" + String(t.mesaUid).slice(-2)).join(" "); if (cur !== last) { window.__hrec.push(cur); last = cur; } window.__hRaf = requestAnimationFrame(f); }; f(); });
      await win.evaluate(() => { window.__moved = moveMesaPendingTicket("tut-room-1::m3", "tut-room-1::m2"); });
      await sleep(7000);
      out.t9.mapa = await frame9.evaluate(() => { cancelAnimationFrame(window.__recRaf); return window.__rec; });
      out.t9.host = await win.evaluate(() => { cancelAnimationFrame(window.__hRaf); return window.__hrec; });
      // con la ficha de la mesa M2 abierta, la cuenta se mueve a M3 desde el TPV: al cerrar la ficha el plano debe ponerse al dia
      await frame9.evaluate(async () => { const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); document.querySelector('.gestion-obj.table[data-table-uid="tut-room-1::m2"] .gestion-opt-btn').click(); await sleep(300); });
      await win.evaluate(() => { window.__moved2 = moveMesaPendingTicket("tut-room-1::m2", "tut-room-1::m3"); });
      await sleep(1200);
      out.t9.conFichaAbierta = await frame9.evaluate(() => ({ ficha: !!document.querySelector(".gestion-tooltip"), m3: (document.querySelector('.gestion-obj.table[data-table-uid="tut-room-1::m3"]').className.match(/state-\w+/) || [""])[0] }));
      await frame9.evaluate(async () => { closeMapTooltip(); await new Promise((r) => setTimeout(r, 900)); });
      out.t9.alCerrarFicha = await frame9.evaluate(() => ({ m3: (document.querySelector('.gestion-obj.table[data-table-uid="tut-room-1::m3"]').className.match(/state-\w+/) || [""])[0], m2: (document.querySelector('.gestion-obj.table[data-table-uid="tut-room-1::m2"]').className.match(/state-\w+/) || [""])[0] }));
    } catch (e) { out.t9.error = String(e && e.message || e).slice(0, 300); }
    finally {
      await win.evaluate(async () => { try { setMesasInlineView("transacciones", { persist: false }); } catch (e) {} });
    }

    // ---------- 10) mover una cuenta SIN dividir justo despues de tocarla: el cambio de mesa no se deshace solo (antes, 2 de cada 6 veces el guardado chocaba con otro y se revertia)
    out.t10 = { vueltas: [] };
    try {
      await win.evaluate(async () => { await window.__clean(); });
      const prep10 = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        __sel("tut-room-1::m3"); await sleep(800);
        addToCart(__prods[0]); addToCart(__prods[1]); await sleep(6000);
        setMesasInlineView("mapa", { persist: false }); await sleep(3000);
        return window.__loc();
      });
      out.t10.prep = prep10;
      for (let i = 0; i < 6; i++) {
        const desde = i % 2 === 0 ? "m3" : "m2", hasta = i % 2 === 0 ? "m2" : "m3";
        const r = await win.evaluate(async ([d, h]) => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const ok = moveMesaPendingTicket("tut-room-1::" + d, "tut-room-1::" + h, { keepSelection: true });
          await sleep(3000);
          return { ok, loc: window.__loc().map((t) => t.mesa) };
        }, [desde, hasta]);
        out.t10.vueltas.push({ desde, hasta, ...r });
      }
    } catch (e) { out.t10.error = String(e && e.message || e).slice(0, 300); }
    finally { await win.evaluate(async () => { try { setMesasInlineView("transacciones", { persist: false }); } catch (e) {} }); }

    // ---------- 11) avisos: los de «exito» redundantes no salen; los demas si; un aviso repetido no se apila y nunca hay mas de 3 a la vez
    out.t11 = await win.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const c = document.getElementById("toastContainer");
      const limpiar = async () => { c.innerHTML = ""; __toastLive.clear(); await sleep(50); };
      const n = () => c.children.length;
      const r = {};
      await limpiar();
      toast("Ticket dividido en 2 partes.", "ok", "Dividir"); toast("Mesas fusionadas en M2 (Sala 1).", "ok", "Mesas"); toast("Pedido de mesa eliminado.", "ok", "Pedidos"); toast("Pedido actualizado ✅", "ok", "Aparcados");
      toast("Alérgeno añadido.", "ok", "Alérgenos"); toast("Tamaño de letra restablecido.", "ok", "Productos"); toast("Familia añadida a reglas de comanda.", "ok", "Comandas");
      toast("Auto-impresión activada ✅", "info", "Opciones"); toast("Siguiente parte lista: 2/2.", "info", "Dividir"); toast("Reanudado cobro dividido: parte 1/2.", "info", "Dividir");
      r.silenciados = n();
      await limpiar();
      toast("Venta cobrada ✅ (Efectivo - A-1)", "ok", "Cobrar"); r.cobro = n();
      await limpiar(); toast("Sync completada.", "ok", "Aparcados"); r.sync = n();
      await limpiar(); toast("Stock actualizado correctamente.", "ok", "Stock"); r.stock = n();
      await limpiar(); toast("Precio base actualizado correctamente ✅", "ok", "Productos"); r.precio = n();
      await limpiar(); toast("Opciones importadas (3) ✅", "ok", "Opciones"); r.importadas = n();
      await limpiar(); toast("No se pudo guardar.", "err", "Pedidos"); r.error = n();
      await limpiar(); toast("Esta mesa se actualizó desde otro terminal mientras estaba abierta.", "info", "Mesas"); r.otroTerminal = n();
      await limpiar();
      for (let i = 0; i < 4; i++) toast("Esta mesa se actualizó desde otro terminal mientras estaba abierta.", "info", "Mesas");
      r.repetido = n();
      await limpiar();
      for (let i = 0; i < 6; i++) toast("Aviso distinto " + i, "warn", "Prueba");
      r.tope = n();
      await limpiar();
      toast("A", "err", "Prueba"); toast("B", "warn", "Prueba"); toast("C", "warn", "Prueba"); toast("D", "warn", "Prueba");
      r.conErrorTope = { n: n(), hayError: !!c.querySelector(".toast.err") };
      await limpiar();
      return r;
    });

    // ---------- 12) mover SOLO UNA PARTE de una cuenta dividida a otra mesa (la cuenta queda repartida entre dos mesas)
    out.t12 = {};
    try {
      const dividirM3 = async () => win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        await window.__clean();
        __sel("tut-room-1::m3"); await sleep(800);
        addToCart(__prods[0]); addToCart(__prods[1]); addToCart(__prods[0]); addToCart(__prods[2]); await sleep(6000);
        document.getElementById("parkedSplitBtn").click();
        for (let i = 0; i < 40 && document.getElementById("splitTicketOverlay").classList.contains("hidden"); i++) await sleep(300);
        const sel = document.getElementById("splitTicketModeSelect"); sel.value = "items"; sel.dispatchEvent(new Event("change"));
        splitTicketPartsCount = 2; if (splitTicketPartsInput) splitTicketPartsInput.value = "2"; splitTicketMode = "items";
        initSplitItemsMatrixFromCurrentCart();
        splitTicketItemsMatrix = cart.map((l, i) => (i % 2 === 0 ? [Number(l.qty), 0] : [0, Number(l.qty)]));
        await confirmSplitTicket(); await sleep(2500);
        const partes = window.__mine().map((t) => ({ id: String(t.id), name: String(t.name), mesa: String(t.mesaUid).slice(-2), part: t.splitPart, total: Number(t.total) }));
        return { partes };
      });
      const s1 = await dividirM3();
      out.t12.s1_antes = s1;
      const part2 = s1.partes.find((p) => p.part === 2);
      out.t12.s1_pregunta = await win.evaluate(async (id2) => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const real = confirmModal; let n = 0;
        confirmModal = (t, x, o) => { n++; if (n === 1) return Promise.resolve("part"); return real(t, x, o); };
        const p = askMoveScopeForSplitMesa("tut-room-1::m3");
        await sleep(500);
        const hay = document.querySelectorAll("#pickPartList [data-pick-part]").length;
        const botones = Array.from(document.querySelectorAll("#pickPartList [data-pick-part]")).map((b) => b.textContent.trim());
        const b2 = document.querySelector('#pickPartList [data-pick-part="1"]'); if (b2) b2.click();
        const r = await p; confirmModal = real;
        return { r, hay, botones, esperado: id2 };
      }, part2.id);
      out.t12.s1_mover = await win.evaluate(async (id2) => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const ok = moveMesaPendingTicket("tut-room-1::m3", "tut-room-1::m2", { keepSelection: true, onlyTicketId: id2 });
        await sleep(3000);
        const st = loadMesasTablesStateForInline();
        const p1 = window.__mine().find((t) => t.splitPart === 1), p2 = window.__mine().find((t) => t.splitPart === 2);
        const nav1 = getCurrentSplitNavigationState(p1), nav2 = getCurrentSplitNavigationState(p2);
        return {
          ok, loc: window.__loc().map((t) => t.mesa + ":" + String(t.nombre).slice(-5)).sort(),
          enlaceM3: String((st.tableTicketMap || {})["tut-room-1::m3"] || ""), enlaceM2: String((st.tableTicketMap || {})["tut-room-1::m2"] || ""),
          idP1: String(p1.id), idP2: String(p2.id), estadoM3: (st.tableStates || {})["tut-room-1::m3"],
          navP1: { prev: nav1.prevIndex, next: nav1.nextIndex }, navP2: { prev: nav2.prevIndex, next: nav2.nextIndex },
          grupoEntero: getSplitGroupTicketsOrdered(p1.splitGroupId).length, soloM3: getSplitGroupTicketsOrdered(p1.splitGroupId, "tut-room-1::m3").length,
        };
      }, part2.id);
      out.t12.s1_revertir = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        __sel("tut-room-1::m3"); await sleep(1500);
        document.getElementById("parkedSplitBtn").click();
        for (let i = 0; i < 40 && document.getElementById("splitTicketOverlay").classList.contains("hidden"); i++) await sleep(300);
        splitTicketPartsCount = 1; if (splitTicketPartsInput) splitTicketPartsInput.value = "1";
        await confirmSplitTicket(); await sleep(2500);
        return { error: splitTicketError ? splitTicketError.textContent : "", loc: window.__loc().map((t) => t.mesa + ":" + String(t.nombre).slice(-6)).sort() };
      });
      const s2 = await dividirM3();
      const p2b = s2.partes.find((p) => p.part === 2);
      out.t12.s2 = await win.evaluate(async (id2) => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        __sel("tut-room-1::m1"); await sleep(800); addToCart(__prods[3]); addToCart(__prods[4]); await sleep(6000);
        const suma = (k, d) => Math.round(window.__loc().reduce((a, t) => a + t[k], 0) * d) / d;
        const antes = { u: suma("u", 1000), total: suma("total", 100) };
        const ok = await mergeMesaPendingTickets("tut-room-1::m3", "tut-room-1::m1", { keepSelection: true, onlyTicketId: id2 });
        await sleep(3500);
        const st = loadMesasTablesStateForInline();
        const despues = { u: suma("u", 1000), total: suma("total", 100) };
        return { ok, antes, despues, loc: window.__loc().map((t) => t.mesa + ":" + t.n).sort(), estadoM3: (st.tableStates || {})["tut-room-1::m3"], enM3: (getMesasPendingTicketByUid(st, "tut-room-1::m3") || {}).name || null };
      }, p2b.id);
    } catch (e) { out.t12.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 13) «Preparar cuentas separadas»: una mesa LIBRE se divide en N cuentas vacias antes de que se sienten
    out.t13 = {};
    try {
      out.t13.prep = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        await window.__clean();
        const realPad = openNumPad; let preguntado = null;
        openNumPad = (v, cb, titulo) => { preguntado = { v, titulo }; cb("3", { phase: "confirm" }); };
        setMesasInlineView("mapa", { persist: false }); await sleep(2500);
        window.postMessage({ type: "tpv:mesas-prepare-split", uid: "tut-room-1::m4" }, "*");
        await sleep(2500);
        openNumPad = realPad;
        const st = loadMesasTablesStateForInline();
        return { preguntado, tickets: window.__mine().map((t) => ({ id: String(t.id), name: String(t.name), mesa: String(t.mesaUid).slice(-2), n: (t.items || []).length, part: t.splitPart, tot: t.splitTotal, grupo: String(t.splitGroupId || "").slice(0, 6) })), enlace: String((st.tableTicketMap || {})["tut-room-1::m4"] || ""), estado: (st.tableStates || {})["tut-room-1::m4"] };
      });
      let frame13 = null;
      for (let i = 0; i < 60 && !frame13; i++) {
        frame13 = win.frames().find((f) => f.url().includes("mesas.html")) || null;
        if (frame13 && !(await frame13.evaluate(() => typeof startMapMove === "function" && !!document.querySelector(".gestion-obj.table")).catch(() => false))) frame13 = null;
        if (!frame13) await sleep(500);
      }
      if (!frame13) throw new Error("No se encontro el plano de mesas (iframe)");
      await frame13.evaluate(() => { window.postMessage({ type: "tpv:mesas-state-changed" }, "*"); }); await sleep(1500);
      out.t13.plano = await frame13.evaluate(() => { const n = document.querySelector('.gestion-obj.table[data-table-uid="tut-room-1::m4"]'); return { clase: n ? (n.className.match(/state-\w+/) || [""])[0] : "-", partes: (n && n.querySelector(".gestion-parts") || {}).textContent || "" }; });
      // el boton de la ficha de una mesa libre
      out.t13.boton = await frame13.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const b = document.querySelector('.gestion-obj.table[data-table-uid="tut-room-1::m3"] .gestion-opt-btn'); if (!b) return { b: false };
        b.click(); await sleep(300);
        const act = document.querySelector('.gestion-tooltip [data-table-act="prepare-split"]');
        const r = { b: true, hayPreparar: !!act };
        // Ningun boton de la ficha debe salirse de su recuadro (2-dic-2026: «Preparar cuentas separadas» se partia en 2 lineas dentro de un boton de 26 px).
        const tip = document.querySelector(".gestion-tooltip");
        r.desbordan = tip ? Array.from(tip.querySelectorAll(".gestion-tip-btn, .gestion-tip-primary")).filter((x) => x.scrollHeight > x.clientHeight + 1 || x.scrollWidth > x.clientWidth + 1).map((x) => String(x.textContent || "").trim().slice(0, 40)) : ["sin ficha"];
        r.botonesFicha = tip ? tip.querySelectorAll(".gestion-tip-btn").length : 0;
        closeMapTooltip(); return r;
      });
      // sobreviven a un refresco desde el servidor y estan en el servidor
      out.t13.servidor = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        await refreshRemoteParkedReservationsOnly(); await sleep(2500);
        const locales = window.__mine().filter((t) => String(t.mesaUid).endsWith("m4")).length;
        const resp = await fetch(`${TPV_SYNC_API_URL}?action=list-parked-reservations&slug=${encodeURIComponent(getCurrentSlugForReservations())}&codalmacen=${encodeURIComponent(getCurrentWarehouseCode())}`, { headers: { "X-TPV-API-KEY": getTpvSyncApiKey() }, cache: "no-store" });
        const j = await resp.json();
        const rem = (Array.isArray(j?.data) ? j.data : []).filter((x) => !x.paid && String(x.mesaUid || "").endsWith("m4")).map((x) => ({ name: String(x.name || ""), n: (x.items || []).length }));
        return { locales, remotas: rem };
      });
      // se abre la mesa: carga la cuenta 1, se le añade un producto y las flechas llevan a la 2
      out.t13.abrir = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        setMesasInlineView("transacciones", { persist: false }); await sleep(800);
        __sel("tut-room-1::m4"); await sleep(1500);
        const cargada = String(getCurrentLoadedParkedTicket()?.name || "");
        addToCart(__prods[0]); await sleep(3000);
        const t1 = getCurrentLoadedParkedTicket();
        const nav = getCurrentSplitNavigationState(t1);
        const lineas = window.__mine().filter((t) => String(t.mesaUid).endsWith("m4")).map((t) => String(t.name).slice(-5) + ":" + (t.items || []).length).sort();
        return { cargada, nav: { prev: nav.prevIndex, next: nav.nextIndex }, lineas };
      });
    } catch (e) { out.t13.error = String(e && e.message || e).slice(0, 300); }
    finally { await win.evaluate(async () => { try { setMesasInlineView("transacciones", { persist: false }); } catch (e) {} }); }

    // ---------- 14) comprobacion de conexion: pide una tabla pequeña (series) cada ~10 s si todo va bien, no la de facturas cada 5 s; y un corte se sigue detectando
    out.t14 = await win.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const r = {};
      const urls = [];
      const real = window.fetch;
      window.fetch = function (u, o) { urls.push([Date.now(), String(u)]); return real.apply(this, arguments); };
      await sleep(36000);
      const pings = urls.filter((x) => /\/series\?limit=1/.test(x[1])).map((x) => x[0]);
      r.pings = pings.length;
      r.facturas = urls.filter((x) => /\/facturaclientes\?limit=1/.test(x[1])).length;
      const gaps = pings.slice(1).map((t, i) => Math.round((t - pings[i]) / 100) / 10);
      r.huecos = gaps;
      // corte: la consulta de conexion falla
      window.fetch = function (u, o) { urls.push([Date.now(), String(u)]); if (/\/series\?limit=1/.test(String(u))) return Promise.reject(new TypeError("Failed to fetch")); return real.apply(this, arguments); };
      const t0 = Date.now(); r.offlineTras = null;
      for (let i = 0; i < 60 && r.offlineTras === null; i++) { await sleep(500); if (TPV_STATE.offline === true) r.offlineTras = Math.round((Date.now() - t0) / 1000); }
      window.fetch = real;
      const t1 = Date.now(); r.onlineTras = null;
      for (let i = 0; i < 80 && r.onlineTras === null; i++) { await sleep(500); if (TPV_STATE.offline === false) r.onlineTras = Math.round((Date.now() - t1) / 1000); }
      // permisos: si la clave no puede leer las series (403), vuelve a la consulta de siempre y NO se da por desconectado
      r.fallback = await (async () => {
        __fsPingUseFacturas = false;
        const seen = [];
        window.fetch = function (u, o) { const url = String(u); seen.push(url); if (/\/series\?limit=1/.test(url)) return Promise.resolve(new Response("{}", { status: 403 })); return real.apply(this, arguments); };
        for (let i = 0; i < 40 && !seen.some((x) => /facturaclientes\?limit=1/.test(x)); i++) await sleep(500);
        await sleep(1500);
        const res = { facturasUsadas: seen.some((x) => /facturaclientes\?limit=1/.test(x)), desconectado: TPV_STATE.offline === true, usaFacturas: __fsPingUseFacturas === true };
        window.fetch = real; __fsPingUseFacturas = false;
        return res;
      })();
      return r;
    });

    // ---------- 15) cobrar o borrar UNA parte de una cuenta dividida NO deja la mesa libre mientras queden partes sin cobrar
    out.t15 = {};
    try {
      out.t15 = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const uid = "tut-room-1::m4";
        const r = {};
        await window.__clean();
        setMesasInlineView("mapa", { persist: false }); await sleep(1500);
        const created = await prepareSplitMesa(uid, 3);
        r.creadas = created ? created.length : 0;
        const snap = () => { const st = loadMesasTablesStateForInline(); return { estado: String((st.tableStates || {})[uid] || ""), enlace: String((st.tableTicketMap || {})[uid] || ""), etapa: String(((st.tableMeta || {})[uid] || {}).serviceStage || "") }; };
        const mine = () => parkedTickets.filter((x) => !x.paid && String(x.mesaUid || "") === uid);
        const byPart = (n) => parkedTickets.find((x) => String(x.mesaUid || "") === uid && Number(x.splitPart) === n);
        const p1 = created[0], p2 = created[1], p3 = created[2];
        r.inicio = snap();
        // cobro optimista + desvinculo de la parte 1 (lo que hace el cobro real)
        const opt = applyOptimisticMesaCobrada(p1);
        r.optimista = { keptOccupied: !!(opt && opt.keptOccupied), tras: snap() };
        p1.paid = true; saveParkedTicketsCache();
        unlinkMesaTicketByTicketId(p1.id, p1);
        r.trasCobrar1 = Object.assign(snap(), { quedan: mine().length, esperado: String(p2.id) });
        // borrar la parte 2 (queda la 3)
        p2.paid = true; saveParkedTicketsCache();
        unlinkMesaTicketByTicketId(p2.id, p2);
        r.trasCobrar2 = Object.assign(snap(), { quedan: mine().length, esperado: String(p3.id) });
        // cobrar la ultima: ahora SI queda libre
        applyOptimisticMesaCobrada(p3);
        p3.paid = true; saveParkedTicketsCache();
        unlinkMesaTicketByTicketId(p3.id, p3);
        r.trasCobrar3 = Object.assign(snap(), { quedan: mine().length });
        // El «cobro» de esta prueba es solo local: se desmarcan para que la limpieza las borre tambien del servidor (si no, reaparecian en la siguiente ejecucion).
        [p1, p2, p3].forEach((x) => { x.paid = false; }); saveParkedTicketsCache();
        r.nombres = created.map((x) => String(x.name));
        return r;
      });
    } catch (e) { out.t15.error = String(e && e.message || e).slice(0, 300); }
    finally { await win.evaluate(async () => { try { await window.__clean(); setMesasInlineView("transacciones", { persist: false }); } catch (e) {} }); }

    // ---------- 16) iniciar un pedido con UN solo TPV no avisa de «otro terminal» (el numero de ticket de pantalla aun vacio en el servidor no es un cambio ajeno)
    out.t16 = {};
    try {
      out.t16 = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        await window.__clean();
        const vistos = []; const ot = window.toast;
        window.toast = function (...a) { vistos.push(String(a[0])); return ot.apply(this, a); };
        const r = {};
        try {
          // (mesa, productos, pausa entre productos): 0,5 s = un cajero rapido, cuando el servidor aun devuelve el pedido con UN producto (eco de su propio guardado)
          for (const [mesa, n, pausa] of [["tut-room-1::m1", 1, 1200], ["tut-room-1::m2", 3, 1200], ["tut-room-1::m1", 4, 500]]) {
            window.__sel(mesa); await sleep(800);
            for (let i = 0; i < n; i++) { addToCart(window.__prods[i]); await sleep(pausa); }
            await sleep(7000);
          }
          r.cart = cart.length;
        } finally { window.toast = ot; }
        r.avisosOtroTerminal = vistos.filter((x) => /desde otro terminal/i.test(x));
        r.todos = vistos.slice(0, 6);
        await window.__clean();
        return r;
      });
    } catch (e) { out.t16.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 17) total de caja: si FacturaScripts da «Deadlock» incluso tras los reintentos rapidos, se reintenta solo (diferido) con el acumulado ACTUAL
    out.t17 = {};
    try {
      out.t17 = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const r = { llamadas: 0 };
        const realWrite = window.apiWrite;
        let fallos = 0; const cuerpos = [];
        window.__cajaTotalsRetryDelaysMs = [150, 150, 150];
        window.apiWrite = async function (res, method, body) {
          if (/^tpvcajas\//.test(String(res)) && method === "PUT") {
            r.llamadas += 1; cuerpos.push(body);
            if (fallos < 4) { fallos += 1; throw new Error("HTTP 400: Ha ocurrido un error mientras se guardaban los datos - Deadlock found when trying to get lock; try restarting transaction"); }
            return { ok: true };
          }
          return realWrite.apply(this, arguments);
        };
        try {
          // se agotan los 4 reintentos rapidos (lo que hace la venta) y luego entra el diferido
          let err = null; try { await putTpvcajaTotalsRetryingDeadlock(String(cashSession.remoteCajaId || "1"), buildTpvcajaTotalsPayload()); } catch (e) { err = e; }
          r.rapidosFallaron = !!err && isDeadlockError(err);
          // mientras tanto el acumulado sube (otra venta): el reintento debe mandar el NUEVO, no el viejo
          const antes = Number(cashSession.numtickets || 0);
          cashSession.numtickets = antes + 7;
          scheduleTpvcajaTotalsDeadlockRetry(); scheduleTpvcajaTotalsDeadlockRetry();
          for (let i = 0; i < 40 && r.llamadas < 5; i++) await sleep(100);
          await sleep(300);
          r.llamadasTotal = r.llamadas;
          r.ultimoNumtickets = cuerpos.length ? cuerpos[cuerpos.length - 1].numtickets : null;
          r.esperadoNumtickets = antes + 7;
          cashSession.numtickets = antes;
        } finally { window.apiWrite = realWrite; delete window.__cajaTotalsRetryDelaysMs; }
        return r;
      });
    } catch (e) { out.t17.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 18) un cobro que FALLA por stock (carrera): el aviso explica CUALES son los productos, el servidor recibe el diagnostico y el stock se refresca al instante
    out.t18 = {};
    try {
      await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        await window.__clean();
        const base = getProductBaseId(window.__prods[0]);
        const prod = products.find((x) => getProductBaseId(x) === base);
        window.__o18 = { prod, m: prod.stockManaged, a: prod.allowSellWithoutStock, s: prod.stockfis, create: window.createTicketInFacturaScripts, msg: window.showMessageModal, refresh: window.refreshProductsStockOnly, logErr: window.logFeatureError };
        window.__rec18 = { modales: [], refrescos: 0, armed: false, diag: null, avisoPrevio: null };
        prod.stockManaged = true; prod.allowSellWithoutStock = false; prod.stockfis = 50;
        window.showMessageModal = function (t, m) { window.__rec18.modales.push([String(t), String(m)]); };
        window.refreshProductsStockOnly = async function () { if (window.__rec18.armed) window.__rec18.refrescos += 1; return true; };
        window.logFeatureError = function (f, a, e, d) { if (d && d.stockDiag) window.__rec18.diag = d.stockDiag; return window.__o18.logErr.apply(this, arguments); };
        window.createTicketInFacturaScripts = async function () { prod.stockfis = 1; throw new Error("No se puede cobrar: probablemente uno de los productos se quedó sin stock justo ahora. Vuelve a intentar el cobro."); };
        window.__sel("tut-room-1::m1"); await sleep(800);
        addToCart(window.__prods[0]); await sleep(600); addToCart(window.__prods[0]); await sleep(3500);
        document.querySelector("#payBtn")?.click(); await sleep(2000);
        // si el aviso previo de «sin stock» sale (depende de las reservas del producto), se acepta: es el flujo guiado de siempre
        const mo = document.getElementById("msgOverlay");
        if (mo && !mo.classList.contains("hidden") && /Sin stock suficiente/.test(mo.innerText)) {
          window.__rec18.avisoPrevio = mo.innerText.replace(/\s+/g, " ").slice(0, 120);
          Array.from(mo.querySelectorAll("button")).find((x) => /Cobrar sin stock/i.test(x.textContent))?.click(); await sleep(2500);
        }
        document.querySelector('.pay-amount[data-codpago="CONT"]')?.click(); await sleep(400);
      });
      await win.click('#payBills [data-k="bill:50"]').catch(() => {});
      await sleep(500);
      await win.evaluate(() => { window.__rec18.armed = true; document.getElementById("paySaveBtn")?.click(); });
      await sleep(10000);
      out.t18 = await win.evaluate(() => ({ rec: window.__rec18 }));
    } catch (e) { out.t18.error = String(e && e.message || e).slice(0, 300); }
    finally {
      await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        try {
          const o = window.__o18; if (o) { o.prod.stockManaged = o.m; o.prod.allowSellWithoutStock = o.a; o.prod.stockfis = o.s; window.createTicketInFacturaScripts = o.create; window.showMessageModal = o.msg; window.refreshProductsStockOnly = o.refresh; window.logFeatureError = o.logErr; }
          for (let n = 0; n < 10; n++) { const i = parkedTickets.findIndex((t) => !t.paid && (Date.now() - new Date(t.createdAt || 0).getTime()) < 6 * 60 * 1000 && /Cobro fallido|Ticket/.test(String(t.name || ""))); if (i < 0) break; try { await deleteParkedTicketByIndex(i, { confirm: false }); } catch (e) {} await sleep(500); }
          await window.__clean();
        } catch (e) {}
      }).catch(() => {});
    }

    // ---------- 19) puerta caja/facturas + filtros de diagnostico (30-nov)
    out.t19 = {};
    try {
      out.t19 = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const r = {};
        window.__fsCajaGateInvoiceCapMs = 1500; window.__fsCajaGateWriterCapMs = 1500;
        try {
          // a) una escritura de caja espera a la factura en curso, y una factura que llega con la escritura esperando va DETRAS de ella
          const log = [];
          const inv = withFsInvoiceGate(async () => { log.push("inv-start"); await sleep(400); log.push("inv-end"); });
          await sleep(60);
          const wr = withFsCajaWriteGate(async () => { log.push("wr-start"); await sleep(200); log.push("wr-end"); });
          await sleep(60);
          const inv2 = withFsInvoiceGate(async () => { log.push("inv2-start"); await sleep(30); log.push("inv2-end"); });
          await Promise.all([inv, wr, inv2]);
          r.orden = log.join(",");
          // b) dos facturas a la vez NO se frenan entre si
          const log2 = [];
          const a = withFsInvoiceGate(async () => { log2.push("a-start"); await sleep(250); log2.push("a-end"); });
          const b = withFsInvoiceGate(async () => { log2.push("b-start"); await sleep(250); log2.push("b-end"); });
          await Promise.all([a, b]);
          r.paralelo = log2.join(",");
          // c) dos escrituras de caja van de una en una
          const log3 = [];
          const w1 = withFsCajaWriteGate(async () => { log3.push("w1-start"); await sleep(150); log3.push("w1-end"); });
          const w2 = withFsCajaWriteGate(async () => { log3.push("w2-start"); await sleep(50); log3.push("w2-end"); });
          await Promise.all([w1, w2]);
          r.escrituras = log3.join(",");
          // d) tope: una factura eterna no atasca la caja para siempre
          const t0 = Date.now();
          const hang = withFsInvoiceGate(() => sleep(3000));
          await sleep(30);
          await withFsCajaWriteGate(async () => {});
          r.esperaTope = Date.now() - t0;
          await hang;
          // e) apiWrite de tpvcajas pasa por la puerta (fetch simulado: no sale nada a la red)
          const realFetch = window.fetch;
          const seen = [];
          window.fetch = function (url, init) {
            if (/\/tpvcajas\//.test(String(url))) {
              const g = window.__fsCajaGate;
              seen.push({ metodo: init && init.method, facturasEnCurso: g.invoices, escritores: g.writers });
              return Promise.resolve(new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }));
            }
            return realFetch.apply(this, arguments);
          };
          try {
            const holder = withFsInvoiceGate(async () => { await sleep(350); });
            await sleep(40);
            const t1 = Date.now();
            await apiWrite("tpvcajas/999999", "PUT", { numtickets: 0 });
            r.apiWriteEspero = Date.now() - t1;
            await holder;
            r.apiWriteVio = seen.slice();
            seen.length = 0;
            await apiWrite("tpvcajas/999999", "PATCH", { nick: "x" }, { timeoutMs: 5000 });
            r.patchVio = seen.slice();
          } finally { window.fetch = realFetch; }
          const g2 = window.__fsCajaGate; r.final = { invoices: g2.invoices, writers: g2.writers, writersWaiting: g2.writersWaiting };
        } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
        finally { delete window.__fsCajaGateInvoiceCapMs; delete window.__fsCajaGateWriterCapMs; }
        try {
          const longTxt = "x".repeat(300);
          const a = safeLogDetailForReport({ error: "boom", writer: "plano", view: "mesas", rooms: "igual", diag: longTxt, arr: [1, 2], obj: { a: 1 }, secreto: "no-debe-pasar", n: 3, ok: true });
          const b = sanitizeClientEventDetail({ error: "boom", diag: longTxt, otro: longTxt });
          r.filtroA = { error: a.error, writer: a.writer, view: a.view, rooms: a.rooms, diagLen: (a.diag || "").length, arr: "arr" in a, obj: "obj" in a, secreto: "secreto" in a, n: a.n, ok: a.ok };
          r.filtroB = { error: b.error, diagLen: (b.diag || "").length, otroLen: (b.otro || "").length };
          r.stockTxt = stockDiagToText([{ id: "12", name: "Pollo asado entero grande", qty: 2, visible: 1, raw: 1, tight: true }, { id: "7", name: "Agua", qty: 1, visible: null, raw: null, tight: false }]);
        } catch (e) { r.errorFiltros = String(e && e.message || e).slice(0, 200); }
        return r;
      });
    } catch (e) { out.t19.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 20) la caja ya no recibe los totales tras cada venta (FS los recalcula); el nick se manda aparte y solo si cambia; el interruptor lo devuelve
    out.t20 = {};
    try {
      out.t20 = await win.evaluate(async () => {
        const r = {};
        const realWrite = window.apiWrite;
        const calls = [];
        const snap = { open: cashSession.open, id: cashSession.remoteCajaId, nt: cashSession.numtickets, ts: cashSession.totalSales, cs: cashSession.cashSalesTotal };
        const lsPrev = (() => { try { return localStorage.getItem("tpv_send_caja_totals_to_fs"); } catch (e) { return null; } })();
        window.apiWrite = async function (res, method, body) {
          if (/^\/*tpvcajas\//.test(String(res))) { calls.push({ res: String(res), method, body: { ...(body || {}) } }); return { ok: true }; }
          return realWrite.apply(this, arguments);
        };
        try {
          localStorage.removeItem("tpv_send_caja_totals_to_fs");
          cashSession.open = true; cashSession.remoteCajaId = "777001";
          __cajaNickSent = { id: "", nick: "" };
          const pagos = [{ codpago: "CONT", importe: 5, descripcion: "Efectivo" }];
          const nt0 = Number(cashSession.numtickets || 0), ts0 = Number(cashSession.totalSales || 0), cs0 = Number(cashSession.cashSalesTotal || 0);
          await apiUpdateCajaAfterSale({ totalVenta: 5, pagos });
          await apiUpdateCajaAfterSale({ totalVenta: 5, pagos });
          r.venta = { llamadas: calls.map((c) => c.method + " " + Object.keys(c.body).sort().join(",")), numtickets: Number(cashSession.numtickets) - nt0, total: Math.round((Number(cashSession.totalSales) - ts0) * 100) / 100, efectivo: Math.round((Number(cashSession.cashSalesTotal) - cs0) * 100) / 100 };
          calls.length = 0;
          await apiUpdateCajaAfterRefund({ totalRefundAbs: 5, cashRefundAbs: 5 });
          await apiUpdateCajaAfterPaymentMethodChange({ cashDelta: -5 });
          r.otros = calls.map((c) => c.method + " " + Object.keys(c.body).sort().join(","));
          // con el interruptor activo vuelve el PUT de totales
          calls.length = 0;
          localStorage.setItem("tpv_send_caja_totals_to_fs", "1");
          await apiUpdateCajaAfterSale({ totalVenta: 5, pagos });
          r.conInterruptor = calls.map((c) => c.method + " " + Object.keys(c.body).sort().join(","));
          // un cambio de cajero SI manda el nick
          localStorage.removeItem("tpv_send_caja_totals_to_fs");
          calls.length = 0;
          __cajaNickSent = { id: "777001", nick: "otro-cajero-antiguo" };
          await apiUpdateCajaAfterSale({ totalVenta: 1, pagos });
          r.nickCambiado = calls.map((c) => c.method + " " + JSON.stringify(c.body));
        } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
        finally {
          window.apiWrite = realWrite;
          try { if (lsPrev === null) localStorage.removeItem("tpv_send_caja_totals_to_fs"); else localStorage.setItem("tpv_send_caja_totals_to_fs", lsPrev); } catch (e) {}
          cashSession.open = snap.open; cashSession.remoteCajaId = snap.id; cashSession.numtickets = snap.nt; cashSession.totalSales = snap.ts; cashSession.cashSalesTotal = snap.cs;
          try { persistCashRunningTotalsSnapshot(); } catch (e) {}
        }
        return r;
      });
    } catch (e) { out.t20.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 21) un pedido que ESTE TPV acaba de borrar no se vuelve a guardar ni se encola (antes un guardado en vuelo lo recreaba en el servidor)
    out.t21 = {};
    try {
      out.t21 = await win.evaluate(async () => {
        const r = {};
        const realFetch = window.fetch;
        const llamadas = [];
        const queueBefore = JSON.stringify(loadParkedSyncQueue());
        const tk = { id: String(9990000000000 + Math.floor(Math.random() * 1e6)), name: "T21 prueba", items: [], total: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
        window.fetch = function (url, init) {
          if (/parked-reservation/.test(String(url))) { llamadas.push(String(url).replace(/^.*action=/, "")); return Promise.resolve(new Response(JSON.stringify({ ok: true, data: {}, updatedAt: new Date().toISOString() }), { status: 200, headers: { "Content-Type": "application/json" } })); }
          return realFetch.apply(this, arguments);
        };
        try {
          // control: un pedido normal SI se guarda (no se marca como borrado)
          try { await apiSaveParkedReservation(tk); } catch (e) { r.controlError = String(e && e.message || e).slice(0, 160); r.controlMarcado = !!(e && e.parkedDeletedLocally); }
          r.controlLlamadas = llamadas.length;
          llamadas.length = 0;
          // borrado: se marca igual que lo hace deleteParkedTicketByIndex
          markParkedTicketAsDeleted(tk);
          try { await apiSaveParkedReservation(tk); r.guardoTrasBorrar = true; } catch (e) { r.rechazo = { marcado: !!(e && e.parkedDeletedLocally), mensaje: String(e && e.message || e).slice(0, 120), pareceRed: isParkedSyncTransientError(e) }; }
          r.llamadasTrasBorrar = llamadas.length;
          // la cola: un guardado de un borrado no se encola; un borrado si
          enqueueParkedSyncOperation("upsert", tk);
          r.colaTrasUpsert = JSON.stringify(loadParkedSyncQueue()) === queueBefore;
          enqueueParkedSyncOperation("delete", tk);
          r.colaTrasDelete = JSON.parse(JSON.stringify(loadParkedSyncQueue())).length > JSON.parse(queueBefore).length;
        } catch (e) { r.error = String(e && e.message || e).slice(0, 200); }
        finally {
          window.fetch = realFetch;
          try { saveParkedSyncQueue(JSON.parse(queueBefore)); } catch (e) {}
          try { purgeParkedTombstonesByTickets([tk]); } catch (e) {}
        }
        return r;
      });
    } catch (e) { out.t21.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 22) una sola cuenta ABIERTA por mesa: el servidor serializa la creacion y el segundo pedido se une al primero
    out.t22 = {};
    try {
      out.t22 = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        await window.__clean();
        const r = {};
        const slug = String(getCurrentSlugForReservations());
        const cajaId = String(getCajaIdSafe?.() || currentTerminal?.id || "");
        const key = getTpvSyncApiKey();
        const pid = getProductBaseId(window.__prods[0]);
        const uid = "tut-room-1::m3";
        const mk = (id, opts = {}) => ({
          slug, cajaId, ticketId: String(id), codalmacen: getCurrentWarehouseCode(), ticketName: "T22 " + String(id).slice(-4), total: 1, terminalId: String(currentTerminal?.id || ""),
          sessionId: ensureTerminalPresenceSessionId(), parkingMode: "mesas", modoMesas: 1, modeMesas: 1, mesaUid: uid, mesaRoomId: "tut-room-1", mesaTableId: "m3", mesaTableName: "M3",
          items: [{ _lineId: "L22" + String(id).slice(-6), id: pid, baseProductId: pid, idproducto: pid, qty: 1, cantidad: 1, name: "T22", descripcion: "T22", price: 1, grossPrice: 1 }],
          ...opts,
        });
        const post = async (payload) => {
          const res = await fetch(`${TPV_SYNC_API_URL}?action=create-parked-reservation`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json", "X-TPV-API-KEY": key }, body: JSON.stringify(payload) });
          const body = await res.json().catch(() => null);
          return { status: res.status, code: body?.code || null, ticketId: String(body?.data?.ticketId || "") };
        };
        const del = (id) => apiDeleteParkedReservation({ id: String(id), slug, cajaId }).catch(() => {});
        const base = Date.now();
        const created = [];
        try {
          // a) dos creaciones a la vez para la misma mesa: una entra (201) y la otra recibe 409 mesa-ocupada con el pedido que ya existe
          const idA = base + 1, idB = base + 2;
          const [pa, pb] = await Promise.all([post(mk(idA, { mesaGuard: true })), post(mk(idB, { mesaGuard: true }))]);
          created.push(idA, idB);
          r.carrera = { estados: [pa.status, pb.status].sort(), codigo409: [pa, pb].find((x) => x.status === 409)?.code || null, ganador: [pa, pb].find((x) => x.status === 409)?.ticketId || null, ids: [String(idA), String(idB)] };
          await del(idA); await del(idB); await sleep(600);
          // b) cuentas divididas: no cuentan (las dos entran)
          const idS1 = base + 3, idS2 = base + 4;
          const ps = [await post(mk(idS1, { mesaGuard: true, splitGroupId: "g22", splitPart: 1, splitTotal: 2 })), await post(mk(idS2, { mesaGuard: true, splitGroupId: "g22", splitPart: 2, splitTotal: 2 }))];
          created.push(idS1, idS2);
          r.divididas = ps.map((x) => x.status);
          await del(idS1); await del(idS2); await sleep(600);
          // c) sin la marca (apps viejas, app de camareros): como siempre, las dos entran
          const idN1 = base + 5, idN2 = base + 6;
          const pn = [await post(mk(idN1)), await post(mk(idN2))];
          created.push(idN1, idN2);
          r.sinMarca = pn.map((x) => x.status);
          await del(idN1); await del(idN2); await sleep(600);
          // d) otra mesa: no choca
          const idO1 = base + 7, idO2 = base + 8;
          const po = [await post(mk(idO1, { mesaGuard: true })), await post(mk(idO2, { mesaGuard: true, mesaUid: "tut-room-1::m2", mesaTableId: "m2", mesaTableName: "M2" }))];
          created.push(idO1, idO2);
          r.otraMesa = po.map((x) => x.status);
          await del(idO1); await del(idO2); await sleep(600);
          // d2) cuenta SIN COBRAR de OTRA CAJA en la misma mesa (Lumi 1-dic-2026: 14 cuentas olvidadas de cajas anteriores hacian dar 409 «mesa-ocupada» a cada mesa nueva):
          // no bloquea; y otra de la MISMA caja si bloquea (asi se prueba que la regla sigue activa, no que este apagada)
          const idC1 = base + 11, idC2 = base + 12, idC3 = base + 13;
          const pc1 = await post(mk(idC1, { mesaGuard: true, cajaId: "OTRA-" + String(base).slice(-6) }));
          created.push(idC1);
          const pc2 = await post(mk(idC2, { mesaGuard: true }));
          created.push(idC2);
          const pc3 = await post(mk(idC3, { mesaGuard: true }));
          created.push(idC3);
          r.otraCaja = { vieja: pc1.status, mismaCajaPrimera: pc2.status, mismaCajaSegunda: pc3.status, codigoSegunda: pc3.code };
          // la de otra caja se borra con SU caja (con la actual no se encuentra y se quedaria en la tienda de pruebas)
          await apiDeleteParkedReservation({ id: String(idC1), slug, cajaId: "OTRA-" + String(base).slice(-6) }).catch(() => {});
          await del(idC2); await del(idC3); await sleep(600);

          // e) cliente: otro TPV ya creo el pedido de la mesa (el servidor lo tiene) y este TPV guarda UN PEDIDO NUEVO para la misma mesa sin saberlo -> se une al existente
          const idY = base + 9, idX = base + 10;
          const py = await post(mk(idY, { mesaGuard: true }));
          created.push(idY);
          r.pedidoPrevio = py.status;
          const toasts = []; const ot = window.toast; window.toast = function (m) { toasts.push(String(m)); return ot.apply(this, arguments); };
          try {
            const nowIso = new Date().toISOString();
            const nuevo = normalizeRemoteParkedTicket({ ...mk(idX), createdAt: nowIso, updatedAt: nowIso });
            nuevo._serverUpdatedAtIso = null;
            parkedTickets.push(nuevo);
            created.push(idX);
            try { await apiSaveParkedReservation(nuevo); r.guardado = true; } catch (e) { r.guardadoError = String(e && e.message || e).slice(0, 160); }
            await sleep(800);
          } finally { window.toast = ot; }
          const locales = parkedTickets.filter((tk) => !tk.paid && String(tk.mesaUid || "") === uid);
          const lista = await apiListParkedReservations();
          const enServidor = lista.filter((e) => !e.paid && String(e.mesaUid || "") === uid);
          r.union = {
            locales: locales.map((tk) => ({ id: String(tk.id), lineas: (tk.items || []).length })),
            servidor: enServidor.map((e) => ({ id: String(e.ticketId), lineas: (e.items || []).length })),
            esperadoId: String(idY),
            aviso: toasts.filter((x) => /se han juntado los dos/.test(x)).length,
            enlace: String(loadMesasTablesStateForInline()?.tableTicketMap?.[uid] || ""),
          };
        } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
        finally {
          for (const id of created) { await del(id); }
          try { await window.__clean(); } catch (e) {}
        }
        return r;
      });
    } catch (e) { out.t22.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 23) cajon: «Tengo cajon conectado» y que al cobrar (AUTO) sin impresora NO se abra el selector de impresora
    out.t23 = {};
    try {
      out.t23 = await win.evaluate(async () => {
        const r = {};
        const keys = ["tpv_hasDrawer", "tpv_openDrawerAlways", "tpv_drawerNoPrinterHintAt", "tpv_printerRealName"];
        const prev = {}; keys.forEach((k) => { try { prev[k] = localStorage.getItem(k); } catch (e) {} });
        const realGet = window.getSavedPrinterReal, realPicker = window.openPrinterPicker, realToast = window.toast;
        const hintPrev = __drawerNoPrinterHintShown;
        const toasts = []; let pickers = 0;
        try {
          const cash = { pagos: [{ codpago: "CONT", descripcion: "Al contado", importe: 5, entregado: 5 }] };
          const card = { pagos: [{ codpago: "TARJETA", descripcion: "Tarjeta de crédito", importe: 5, entregado: 5 }] };
          // a) por defecto (sin clave): como siempre -> solo con efectivo
          localStorage.removeItem("tpv_hasDrawer"); localStorage.removeItem("tpv_openDrawerAlways");
          r.porDefecto = { tiene: isHasDrawerEnabled(), efectivo: shouldOpenDrawerForPayResult(cash), tarjeta: shouldOpenDrawerForPayResult(card) };
          // b) con «abrir con todos los pagos»
          localStorage.setItem("tpv_openDrawerAlways", "1");
          r.todos = { efectivo: shouldOpenDrawerForPayResult(cash), tarjeta: shouldOpenDrawerForPayResult(card) };
          // c) sin cajon: nunca, ni con todos los pagos
          localStorage.setItem("tpv_hasDrawer", "0");
          r.sinCajon = { tiene: isHasDrawerEnabled(), efectivo: shouldOpenDrawerForPayResult(cash), tarjeta: shouldOpenDrawerForPayResult(card) };
          localStorage.removeItem("tpv_hasDrawer"); localStorage.removeItem("tpv_openDrawerAlways");
          // d) al cobrar sin impresora: ni selector ni aviso repetido
          window.getSavedPrinterReal = function () { return ""; };
          window.openPrinterPicker = async function () { pickers += 1; return ""; };
          window.toast = function (m) { toasts.push(String(m)); return realToast.apply(this, arguments); };
          localStorage.removeItem("tpv_drawerNoPrinterHintAt"); __drawerNoPrinterHintShown = false;
          const a1 = await openDrawerNow({ source: "AUTO" });
          const a2 = await openDrawerNow({ source: "AUTO" });
          const a3 = await openDrawerNow({ source: "AUTO" });
          r.auto = { resultados: [a1, a2, a3], selectores: pickers, avisos: toasts.filter((x) => /No hay impresora para abrir el cajón/.test(x)).length, avisoMencionaOpcion: toasts.some((x) => /Tengo cajón conectado/.test(x)) };
          // e) el boton manual SI abre el selector (para poder elegir impresora)
          pickers = 0; toasts.length = 0;
          await openDrawerNow({ source: "MAIN" });
          r.manual = { selectores: pickers, avisos: toasts.slice(), textoUnico: toasts.length > 0 && toasts.every((x) => x === DRAWER_NO_PRINTER_MSG) };
          // f) con el aviso ya dado hace menos de 6 h no vuelve a salir aunque sea otra sesion
          __drawerNoPrinterHintShown = false;
          toasts.length = 0; pickers = 0;
          await openDrawerNow({ source: "AUTO" });
          r.otraSesionPronto = { avisos: toasts.filter((x) => /No hay impresora para abrir el cajón/.test(x)).length, selectores: pickers };
          // g) pasadas 6 h vuelve a avisar una vez
          localStorage.setItem("tpv_drawerNoPrinterHintAt", String(Date.now() - 7 * 60 * 60 * 1000)); __drawerNoPrinterHintShown = false;
          toasts.length = 0;
          await openDrawerNow({ source: "AUTO" });
          r.tras6h = { avisos: toasts.filter((x) => /No hay impresora para abrir el cajón/.test(x)).length };
          // h) la opcion existe en Opciones -> Caja y refleja el valor
          const el = document.getElementById("hasDrawerToggle");
          r.opcion = { existe: !!el, enCaja: !!el?.closest('[data-sec="caja"]'), marcadaPorDefecto: !!el && (localStorage.removeItem("tpv_hasDrawer"), isHasDrawerEnabled()) };
        } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
        finally {
          window.getSavedPrinterReal = realGet; window.openPrinterPicker = realPicker; window.toast = realToast; __drawerNoPrinterHintShown = hintPrev;
          keys.forEach((k) => { try { if (prev[k] === null || prev[k] === undefined) localStorage.removeItem(k); else localStorage.setItem(k, prev[k]); } catch (e) {} });
        }
        return r;
      });
    } catch (e) { out.t23.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 24) tras cobrar, el toque que cierra el panel «Opciones del ticket» no se pierde (si cae sobre un producto, lo anade); sobre otros botones NO se reenvia
    out.t24 = {};
    try {
      out.t24 = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const r = {};
        try {
          await window.__clean();
          // el comportamiento nuevo es de tiendas (en Mesas cerrar el panel lleva al plano): se pasa un momento al modo tienda, donde se ve la rejilla de productos
          await setMesasInlineModeEnabled(false, { persist: false });
          await sleep(900);
          const visible = (e) => !!e && e.getClientRects().length > 0 && e.getBoundingClientRect().width > 0;
          const tile = Array.from(document.querySelectorAll(".product-tile")).find(visible);
          r.hayProducto = !!tile;
          if (!tile) return r;
          const rc = tile.getBoundingClientRect();
          const toque = (x, y) => postPayOverlay.dispatchEvent(new MouseEvent("click", { clientX: x, clientY: y, bubbles: true }));
          // a) un toque sobre un producto con el panel abierto: cierra el panel Y anade el producto
          cart = []; renderCart();
          openPostPayModal({ docCode: "T24", total: 1, cambio: 0 });
          r.abierto = isPostPayOpen();
          toque(rc.left + rc.width / 2, rc.top + rc.height / 2);
          await sleep(500);
          r.sobreProducto = { abierto: isPostPayOpen(), lineas: cart.length };
          // b) un toque sobre otro boton (Vaciar carrito) cierra el panel pero NO lo reenvia: el carrito se queda como estaba
          const clear = document.getElementById("clearCartBtn");
          const cr = clear.getBoundingClientRect();
          openPostPayModal({ docCode: "T24b", total: 1, cambio: 0 });
          toque(cr.left + cr.width / 2, cr.top + cr.height / 2);
          await sleep(400);
          r.sobreVaciar = { abierto: isPostPayOpen(), lineas: cart.length, modalVaciar: !!document.querySelector("#msgOverlay:not(.hidden), #confirmOverlay:not(.hidden)") };
          // c) un toque sobre el propio panel (su cuadro) no lo cierra
          openPostPayModal({ docCode: "T24c", total: 1, cambio: 0 });
          document.querySelector("#postPayOverlay .postpay-dialog").dispatchEvent(new MouseEvent("click", { bubbles: true }));
          r.sobrePanel = { abierto: isPostPayOpen() };
        } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
        finally {
          try { closePostPayModal(); } catch (e) {}
          try { document.querySelectorAll("#msgOverlay, #confirmOverlay").forEach((e) => e.classList.add("hidden")); } catch (e) {}
          try { cart = []; renderCart(); } catch (e) {}
          try { await setMesasInlineModeEnabled(true, { persist: false }); setMesasInlineView("transacciones", { persist: false }); await sleep(600); } catch (e) {}
          try { await window.__clean(); } catch (e) {}
        }
        return r;
      });
    } catch (e) { out.t24.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 25) productos por fila: modo "N columnas" que rellena todo el ancho, botones - / +, tope y paso a manual al arrastrar
    out.t25 = {};
    try {
      out.t25 = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const r = {};
        const prevMode = productTileColumnsMode, prevSize = productTileMinSize, prevResize = productTileResizeMode, prevActive = MESAS_INLINE_ACTIVE;
        const grid = document.getElementById("productsGrid");
        // ancho ocupado: borde derecho de la tarjeta mas a la derecha frente al borde derecho util de la cuadricula
        const fill = () => {
          const tiles = Array.from(grid.querySelectorAll(".product-tile")).filter((e) => e.getClientRects().length);
          if (!tiles.length) return null;
          const gr = grid.getBoundingClientRect();
          const pr = parseFloat(getComputedStyle(grid).paddingRight) || 0;
          const right = Math.max(...tiles.map((e) => e.getBoundingClientRect().right));
          const cols = getProductGridColumnCount();
          return { cols, hueco: Math.round((gr.left + grid.clientLeft + grid.clientWidth - pr - right) * 10) / 10, tiles: tiles.length };
        };
        try {
          await window.__clean();
          MESAS_INLINE_ACTIVE = false;
          renderProducts();
          await sleep(300);
          r.hayProductos = !!grid && !!grid.querySelector(".product-tile");
          if (!r.hayProductos) return r;
          // a) automatico: sin hueco
          productTileColumnsMode = -1; applyProductTileMinSizeCssVar(); await sleep(250);
          r.auto = fill();
          // b) + sube una columna y sigue sin hueco; - la baja
          const antes = getProductGridColumnCount();
          const max = getProductGridMaxColumns(grid);
          r.max = max;
          await stepProductTileColumns(1); await sleep(250);
          r.mas = { esperado: Math.min(max, antes + 1), ...fill(), modo: productTileColumnsMode };
          await stepProductTileColumns(-1); await sleep(250);
          r.menos = { esperado: Math.max(1, Math.min(max, antes + 1) - 1), ...fill(), modo: productTileColumnsMode };
          // c) el numerito de la barra coincide con lo que se ve
          await sleep(120);
          updateProductTileColsCtl();
          r.ctl = { existe: !!document.querySelector(".agent-tile-cols"), numero: document.querySelector(".agent-tile-cols-count")?.textContent, real: getProductGridColumnCount() };
          // d) tope: pedir 12 nunca da mas columnas de las que caben con tarjetas legibles
          productTileColumnsMode = 12; applyProductTileMinSizeCssVar(); await sleep(250);
          r.tope = { cols: getProductGridColumnCount(), max, anchoTarjeta: Math.round(grid.querySelector(".product-tile").getBoundingClientRect().width) };
          // e) 1 columna: el boton - queda desactivado
          productTileColumnsMode = 1; applyProductTileMinSizeCssVar(); await sleep(250);
          updateProductTileColsCtl(); // (en una ventana de prueba en segundo plano requestAnimationFrame va frenado)
          r.una = { cols: getProductGridColumnCount(), menosDesactivado: !!document.querySelector(".agent-tile-cols-minus")?.disabled };
          // f) arrastrar el tirador pasa a manual partiendo del ancho que tenia la tarjeta
          productTileColumnsMode = 6; applyProductTileMinSizeCssVar(); await sleep(200);
          productTileResizeMode = true; renderProducts(); await sleep(300);
          const h = grid.querySelector(".product-tile-resize-handle");
          r.tirador = !!h;
          if (h) {
            const anchoAntes = Math.round(h.closest(".product-tile").getBoundingClientRect().width);
            // un simple toque en el tirador (sin mover) NO pasa a manual
            h.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 6, clientX: 100, clientY: 100 }));
            window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 6, clientX: 100, clientY: 100 }));
            await sleep(200);
            r.toque = { modo: productTileColumnsMode };
            // arrastrar 40 px SI pasa a manual, partiendo del ancho de la tarjeta (+40)
            h.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 7, clientX: 100, clientY: 100 }));
            window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 7, clientX: 140, clientY: 100 }));
            window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 7, clientX: 140, clientY: 100 }));
            await sleep(250);
            r.arrastre = { modo: productTileColumnsMode, tamano: productTileMinSize, anchoAntes };
          }
        } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
        finally {
          productTileColumnsMode = prevMode; productTileMinSize = prevSize; productTileResizeMode = prevResize; MESAS_INLINE_ACTIVE = prevActive;
          try { applyProductTileMinSizeCssVar(); renderProducts(); } catch (e) {}
          // el arrastre guarda en el perfil: se devuelve tambien lo guardado (sin residuo en el perfil de pruebas)
          try { await saveProductTileSizeSetting(); await saveProductTileColumnsSetting(); } catch (e) {}
          try { await window.__clean(); } catch (e) {}
        }
        return r;
      });
    } catch (e) { out.t25.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 26) asistente tras la prueba de impresion: «¿ha salido bien?» -> si no, ofrece la impresion directa, repite la prueba y la deja o la vuelve a quitar
    out.t26 = {};
    try {
      out.t26 = await win.evaluate(async () => {
        const r = {};
        const realConfirm = window.confirmModal, realToast = window.toast;
        const prev = await window.TPV_CFG.get("ui.printDirectRaster");
        const asked = [];
        // respuestas guiadas: cada llamada a confirmModal consume la siguiente
        const guion = (resp) => { let i = 0; window.confirmModal = async (title) => { asked.push(title); return resp[i++]; }; };
        const estado = async () => ({ cfg: (await window.TPV_CFG.get("ui.printDirectRaster")) === true, check: !!document.getElementById("directPrintToggle")?.checked });
        window.toast = function () { return undefined; };
        let reintentos = 0;
        const retestOk = async () => { reintentos += 1; return { ok: true }; };
        const retestMal = async () => { reintentos += 1; return { ok: false, error: "fallo simulado" }; };
        try {
          // a) «Sí, ha salido bien»: no se toca nada ni se repite la prueba
          await window.setDirectPrintEnabled(false); asked.length = 0; reintentos = 0;
          guion([true]); await window.askPrinterTestOutcome(retestOk);
          r.a = { preguntas: asked.length, reintentos, ...(await estado()) };
          // b) «No» y la directa YA estaba activada: solo un aviso con otros consejos, sin cambiar nada
          await window.setDirectPrintEnabled(true); asked.length = 0; reintentos = 0;
          guion(["no", true]); await window.askPrinterTestOutcome(retestOk);
          r.b = { preguntas: asked.length, reintentos, ...(await estado()) };
          // c) «No», acepta activar, repite la prueba y esta vez «Sí»: queda activada
          await window.setDirectPrintEnabled(false); asked.length = 0; reintentos = 0;
          guion(["no", true, true]); await window.askPrinterTestOutcome(retestOk);
          r.c = { preguntas: asked.length, reintentos, ...(await estado()) };
          // d) «No», acepta, repite y sigue mal: se vuelve a desactivar (no se deja nada cambiado)
          await window.setDirectPrintEnabled(false); asked.length = 0; reintentos = 0;
          guion(["no", true, "no"]); await window.askPrinterTestOutcome(retestOk);
          r.d = { preguntas: asked.length, reintentos, ...(await estado()) };
          // e) «No» pero NO quiere activarla: no cambia nada y no repite
          await window.setDirectPrintEnabled(false); asked.length = 0; reintentos = 0;
          guion(["no", false]); await window.askPrinterTestOutcome(retestOk);
          r.e = { preguntas: asked.length, reintentos, ...(await estado()) };
          // f) acepta activarla pero la prueba repetida da error: se vuelve a desactivar
          await window.setDirectPrintEnabled(false); asked.length = 0; reintentos = 0;
          guion(["no", true]); await window.askPrinterTestOutcome(retestMal);
          r.f = { preguntas: asked.length, reintentos, ...(await estado()) };
          // g) cerrar el cuadro de la pregunta (Esc = false) no cambia nada
          await window.setDirectPrintEnabled(false); asked.length = 0; reintentos = 0;
          guion([false]); await window.askPrinterTestOutcome(retestOk);
          r.g = { preguntas: asked.length, reintentos, ...(await estado()) };
        } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
        finally {
          window.confirmModal = realConfirm; window.toast = realToast;
          try { await window.TPV_CFG.set("ui.printDirectRaster", prev === true); const el = document.getElementById("directPrintToggle"); if (el) el.checked = prev === true; } catch (e) {}
        }
        return r;
      });
    } catch (e) { out.t26.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 27) packs: un servidor agobiado (503 seguidos) NO da los packs por inexistentes y la carga se reintenta sola; al llegar, la tarjeta del pack sale en naranja
    out.t27 = {};
    try {
      out.t27 = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const r = {};
        const realFetch = window.fetchApiResource, realAvail = window.isApiFeatureAvailable, prevActive = MESAS_INLINE_ACTIVE;
        try {
          await window.__clean();
          MESAS_INLINE_ACTIVE = false;
          renderProducts(); await sleep(300);
          const prod = products.find((p) => p && p.id && !isOfferPackProductById(getProductBaseId(p)));
          const pid = Number(getProductBaseId(prod));
          r.hayProducto = !!pid;
          // estado limpio: sin packs cargados
          PACKS_STATE.ready = false; PACKS_STATE.apiUnsupported = false; PACKS_STATE.unsupportedFailCount = 0; PACKS_STATE.packsByOfferProductId.clear(); PACKS_STATE.linesByPackId.clear();
          let llamadas = 0, fallar = true;
          window.isApiFeatureAvailable = async () => ({ known: false, ok: true, missing: [] });
          window.fetchApiResource = async (res) => {
            llamadas += 1;
            if (fallar) throw new Error("HTTP 503 Service Unavailable");
            if (res === "productpacks") return [{ id: 99001, idproduct: pid, name: "pack de prueba", reference: "PK-T27" }];
            if (res === "productpacklines") return [{ idpack: 99001, reference: "X", quantity: 1 }];
            return [];
          };
          // dos cargas seguidas con 503: antes la segunda dejaba apiUnsupported = true para siempre
          const a = await warmupPacksData({ force: true }); const b = await warmupPacksData({ force: true });
          r.tras503 = { a, b, ready: PACKS_STATE.ready, unsupported: PACKS_STATE.apiUnsupported };
          // el servidor se recupera: el reintento automatico lo carga y repinta
          fallar = false; __packsRetryAttempt = 0; __packsRetryTimer = null;
          schedulePacksRetry([60, 60, 60]);
          for (let i = 0; i < 40 && !PACKS_STATE.ready; i++) await sleep(50);
          await sleep(300);
          const tile = Array.from(document.querySelectorAll(".product-tile")).find((t) => isOfferPackProductById(pid) && (t.textContent || "").includes(String(prod.name || prod.nombre || "").slice(0, 8)));
          r.recuperado = { ready: PACKS_STATE.ready, esPack: isOfferPackProductById(pid), tileNaranja: tile ? tile.classList.contains("is-offer") : "sin tarjeta", llamadas };
          // un error 404 SI sigue dando el endpoint por inexistente (cliente sin la funcion de packs)
          PACKS_STATE.ready = false; PACKS_STATE.packsByOfferProductId.clear();
          window.fetchApiResource = async () => { throw new Error("HTTP 404 Not Found"); };
          await warmupPacksData({ force: true });
          r.cliente404 = { unsupported: PACKS_STATE.apiUnsupported, ready: PACKS_STATE.ready };
        } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
        finally {
          window.fetchApiResource = realFetch; window.isApiFeatureAvailable = realAvail; MESAS_INLINE_ACTIVE = prevActive;
          try { PACKS_STATE.apiUnsupported = false; PACKS_STATE.unsupportedFailCount = 0; await warmupPacksData({ force: true }); renderProducts(); } catch (e) {}
          try { await window.__clean(); } catch (e) {}
        }
        return r;
      });
    } catch (e) { out.t27.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 28) avisos (toast): la duracion depende de lo largo que sea el texto
    out.t28 = {};
    try {
      out.t28 = await win.evaluate(async () => {
        const r = {};
        try {
          const corto = computeToastTtl("Impresora lista", "warn", "Impresión");
          const largo = computeToastTtl("No hay impresora para abrir el cajón. Elige una en Opciones → Impresión o, si no tienes cajón, desactiva «Tengo cajón conectado» en Opciones → Caja.", "warn", "Cajón");
          r.valores = { cortoOk: computeToastTtl("Hecho", "ok", ""), cortoErr: computeToastTtl("Error", "err", ""), corto, largo, enorme: computeToastTtl("x".repeat(500), "info", ""), conHtml: computeToastTtl("<b>Hecho</b>", "ok", "") };
          // el aviso real lleva esa duracion (y su barra de tiempo, que la lee de --toast-ttl)
          const cont = document.getElementById("toastContainer");
          cont.innerHTML = "";
          toast("No hay impresora para abrir el cajón. Elige una en Opciones → Impresión o, si no tienes cajón, desactiva «Tengo cajón conectado» en Opciones → Caja.", "warn", "Cajón");
          const el = cont.lastElementChild;
          r.enPantalla = el ? el.style.getPropertyValue("--toast-ttl") : "sin aviso";
          cont.innerHTML = "";
        } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
        return r;
      });
    } catch (e) { out.t28.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 29) panel «Opciones del ticket» tras cobrar: mientras la venta aun «Procesa», NO se cierra solo (cuenta segundos y avisa); al llegar el numero real arranca la cuenta atras
    out.t29 = {};
    try {
      out.t29 = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const r = {};
        const prevActive = MESAS_INLINE_ACTIVE, prevMax = POSTPAY_AWAIT_MAX_MS, realNow = Date.now;
        const texto = () => String(document.getElementById("postPayAutoCloseText")?.textContent || "");
        try {
          MESAS_INLINE_ACTIVE = false;
          closePostPayModal();
          // a) vendiendo: abierto, SIN cierre automatico, y avisa de que se esta registrando
          openPostPayModal({ docCode: POSTPAY_PENDING_DOC, total: 5, cambio: 1 });
          await sleep(1300);
          r.a = { abierto: isPostPayOpen(), esperando: __postPayAwaiting, cierreAuto: __postPayTimer !== null, texto: texto() };
          // b) pasados 15 s avisa de que tarda mas de lo normal (se adelanta el reloj para no esperar)
          const t0 = realNow.call(Date);
          Date.now = () => t0 + 20000;
          await sleep(1300);
          r.b = { texto: texto() };
          Date.now = realNow;
          // c) llega el numero real: deja de esperar y arranca la cuenta atras de siempre
          updatePostPayModal({ docCode: "S-77", total: 5, cambio: 1, enablePrint: true });
          r.c = { esperando: __postPayAwaiting, cierreAuto: __postPayTimer !== null, doc: String(document.getElementById("postPayDoc")?.textContent || ""), texto: texto() };
          closePostPayModal();
          r.cerrado = { abierto: isPostPayOpen(), esperando: __postPayAwaiting, cierreAuto: __postPayTimer !== null };
          // d) el resultado llega por openPostPayModal con el panel ya abierto (venta offline): tambien arranca el cierre
          openPostPayModal({ docCode: POSTPAY_PENDING_DOC, total: 3, cambio: 0 });
          openPostPayModal({ docCode: "OFF-1", total: 3, cambio: 0 });
          r.d = { esperando: __postPayAwaiting, cierreAuto: __postPayTimer !== null, texto: texto() };
          closePostPayModal();
          // e) tope de seguridad: si el resultado no llega nunca, se cierra solo (aqui con 300 ms en vez de 90 s)
          POSTPAY_AWAIT_MAX_MS = 300;
          openPostPayModal({ docCode: POSTPAY_PENDING_DOC, total: 2, cambio: 0 });
          await sleep(800);
          r.e = { abierto: isPostPayOpen(), esperando: __postPayAwaiting };
          // f) una venta normal (con numero desde el principio) conserva el cierre automatico de siempre
          POSTPAY_AWAIT_MAX_MS = prevMax;
          openPostPayModal({ docCode: "S-5", total: 2, cambio: 0 });
          r.f = { esperando: __postPayAwaiting, cierreAuto: __postPayTimer !== null, texto: texto() };
        } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
        finally {
          Date.now = realNow; POSTPAY_AWAIT_MAX_MS = prevMax; MESAS_INLINE_ACTIVE = prevActive;
          try { closePostPayModal(); } catch (e) {}
        }
        return r;
      });
    } catch (e) { out.t29.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 30) primer arranque con VARIOS terminales: no se entra solo en el primero (se ensena el menu); con uno solo o con uno guardado, como siempre
    out.t30 = {};
    try {
      out.t30 = await win.evaluate(async () => {
        const r = {};
        const prevTerm = currentTerminal, prevTerminals = terminals, prevAgent = currentAgent;
        const prevCfg = await window.TPV_CFG.get("tpv.idtpv");
        let prevLs = null; try { prevLs = localStorage.getItem("tpv_terminal"); } catch (e) {}
        const setSaved = async (v) => { await window.TPV_CFG.set("tpv.idtpv", v); try { if (v) localStorage.setItem("tpv_terminal", v); else localStorage.removeItem("tpv_terminal"); } catch (e) {} };
        try {
          const dos = [{ id: "1", name: "Terminal 1" }, { id: "2", name: "Terminal 2" }];
          r.hayVarios = Array.isArray(terminals) && terminals.length >= 2;
          terminals = dos;
          // a) varios terminales y NINGUNO guardado: no se elige ninguno (el arranque ensena el menu) y tampoco se cae a «demo»
          await setSaved(""); currentTerminal = null; currentAgent = null;
          await autoSelectTerminalAndAgentIfPossible();
          const trasAuto = currentTerminal ? String(currentTerminal.id) : null;
          currentTerminal = null;
          await ensureTerminalAgentDefaults();
          r.sinGuardado = { trasAuto, trasDefaults: currentTerminal ? String(currentTerminal.id) : null };
          // b) hay uno guardado (el 2): se entra en ese, como siempre, sin preguntar
          await setSaved("2"); currentTerminal = null; currentAgent = null;
          await autoSelectTerminalAndAgentIfPossible();
          r.guardado = { id: currentTerminal ? String(currentTerminal.id) : null };
          // c) lo guardado ya no existe (terminal borrado) y hay varios: se pregunta, no se entra en el primero
          await setSaved("999"); currentTerminal = null; currentAgent = null;
          await autoSelectTerminalAndAgentIfPossible();
          r.guardadoInexistente = { id: currentTerminal ? String(currentTerminal.id) : null };
          // d) UN solo terminal y nada guardado: se entra solo en ese (no hay nada que elegir)
          terminals = [dos[0]];
          await setSaved(""); currentTerminal = null; currentAgent = null;
          await autoSelectTerminalAndAgentIfPossible();
          r.unico = { id: currentTerminal ? String(currentTerminal.id) : null };
          // e) la regla comun
          terminals = dos;
          r.regla = { vacio: pickTerminalForStartup([]) === null, guardado: pickTerminalForStartup(["", "2"])?.id, ls: pickTerminalForStartup(["", "", "1"])?.id };
        } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
        finally {
          terminals = prevTerminals; currentTerminal = prevTerm; currentAgent = prevAgent;
          try { await window.TPV_CFG.set("tpv.idtpv", prevCfg == null ? "" : prevCfg); if (prevLs === null) localStorage.removeItem("tpv_terminal"); else localStorage.setItem("tpv_terminal", prevLs); } catch (e) {}
        }
        return r;
      });
    } catch (e) { out.t30.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 31) «Generar division» no se puede pulsar dos veces: con el servidor lento una 2a pulsacion creaba partes de mas (Lumi, 1-dic-2026)
    out.t31 = {};
    try {
      out.t31 = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const r = {};
        const origSave = apiSaveParkedReservation;
        try {
          await window.__clean();
          await setMesasInlineModeEnabled(false, { persist: false });
          await sleep(700);
          const prevSplit = splitTpvEnabled; splitTpvEnabled = true; refreshSplitFromCartButtonUI();
          const base = products.filter((x) => Number(x.price) > 0 && !x.variants && !isOfferPackProductById(getProductBaseId(x)) && !productHasDerivedStockMarker(x));
          setCurrentParkedTicketIndex(null); // sin ningun pedido cargado de pruebas anteriores
          cart = base.slice(0, 4).map((p) => buildCartLine(p, 1));
          renderCart();
          r.total = Math.round(getCartTotal(cart) * 100) / 100;
          document.getElementById("splitFromCartBtn").click();
          for (let i = 0; i < 50 && document.getElementById("splitTicketOverlay").classList.contains("hidden"); i++) await sleep(100);
          const sel = document.getElementById("splitTicketModeSelect"); sel.value = "equal"; sel.dispatchEvent(new Event("change"));
          await sleep(300);
          // servidor lento: cada guardado tarda 1,2 s
          const traza = []; r.traza = traza; const T0 = performance.now();
          const qsum = (t) => Math.round((t.items || []).reduce((a, l) => a + Number(l.qty || 0), 0) * 100) / 100;
          apiSaveParkedReservation = async function (tk) { traza.push({ ms: Math.round(performance.now() - T0), ini: String(tk.id).slice(-4), q: qsum(tk) }); await sleep(1200); const res = await origSave.apply(this, arguments); traza.push({ ms: Math.round(performance.now() - T0), fin: String(tk.id).slice(-4), q: qsum(tk), ops: !!(res && res.ops) }); return res; };
          const btn = document.getElementById("splitTicketConfirmBtn");
          btn.click();
          await sleep(500);
          r.durante = { texto: btn.textContent, desactivado: btn.disabled, abierto: !document.getElementById("splitTicketOverlay").classList.contains("hidden") };
          btn.click(); btn.click(); // pulsaciones de mas mientras trabaja
          for (let i = 0; i < 150 && !document.getElementById("splitTicketOverlay").classList.contains("hidden"); i++) await sleep(200);
          await sleep(1500);
          apiSaveParkedReservation = origSave;
          const parts = parkedTickets.filter((t) => !t.paid && getTicketSplitMeta(t));
          r.partes = parts.length;
          r.suma = Math.round(parts.reduce((a, t) => a + getCartTotal(t.items || []), 0) * 100) / 100;
          r.detalle = parts.map((t) => ({ total: t.total, calc: Math.round(getCartTotal(t.items || []) * 100) / 100, lineas: (t.items || []).map((l) => l.qty).join(",") }));
          r.nombres = parts.map((t) => t.name);
          r.despues = { texto: btn.textContent, desactivado: btn.disabled };
          // el segundo uso normal (redividir a proposito) sigue funcionando una vez terminado el primero
          for (const t of parts) { try { await apiDeleteParkedReservation(t); } catch (e) {} }
          for (let i = parkedTickets.length - 1; i >= 0; i--) if (getTicketSplitMeta(parkedTickets[i]) && !parkedTickets[i].paid) parkedTickets.splice(i, 1);
          saveParkedTicketsCache();
          splitTpvEnabled = prevSplit; refreshSplitFromCartButtonUI();
        } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
        finally {
          apiSaveParkedReservation = origSave;
          try { document.getElementById("splitTicketOverlay").classList.add("hidden"); } catch (e) {}
          try { cart = []; setCurrentParkedTicketIndex(null); renderCart(); } catch (e) {}
          try { await setMesasInlineModeEnabled(true, { persist: false }); setMesasInlineView("transacciones", { persist: false }); await sleep(600); } catch (e) {}
          try { await window.__clean(); } catch (e) {}
        }
        return r;
      });
    } catch (e) { out.t31.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 32) cuentas de Mesas sin terminal (arranque) y cuenta «existente» vieja (Lumi, 1-dic-2026)
    out.t32 = {};
    try {
      out.t32 = await win.evaluate(async () => {
        const r = {};
        const prevTerm = currentTerminal, origFetch = fetchWithTimeout, origSave = apiSaveParkedReservation;
        try {
          const slug = String(getCurrentSlugForReservations() || "");
          const mk = (id) => ({ id, slug, cajaId: String(getCajaIdSafe() || "1"), mesaUid: "t32-room::t1", mesaRoomId: "t32-room", mesaTableId: "t1", mesaTableName: "T1", parkingMode: "mesas", modoMesas: 1, items: [{ _lineId: "L-t32", id: 1, name: "x", qty: 1, price: 1 }], total: 1, createdAt: new Date(), updatedAt: new Date() });
          // a) sin terminal (arranque): una cuenta de Mesas NO se envia (se queda en la cola), no sale ninguna peticion
          let llamadas = 0;
          fetchWithTimeout = async function () { llamadas++; return { ok: true, status: 200, json: async () => ({}), clone() { return this; } }; };
          currentTerminal = null;
          let err = null;
          try { await apiSaveParkedReservation(mk(990001)); } catch (e) { err = e; }
          r.sinTerminal = { lanza: !!err, marcado: !!(err && err.parkedTerminalNotReady), peticiones: llamadas };
          // b) con terminal si se envia
          currentTerminal = prevTerm || { id: "1", name: "T", codalmacen: "" };
          llamadas = 0; err = null;
          try { await apiSaveParkedReservation(mk(990002)); } catch (e) { err = e; }
          r.conTerminal = { error: err ? String(err.message || err).slice(0, 120) : null, peticiones: llamadas };
          fetchWithTimeout = origFetch;
          // c) la guardia solo se manda mientras no se haya visto que la existente es vieja
          const t1 = mk(990003);
          r.guardia = { antes: buildParkedSavePayload(t1, slug, t1.cajaId).mesaGuard === true };
          t1.__noMesaGuard = true;
          r.guardia.despues = buildParkedSavePayload(t1, slug, t1.cajaId).mesaGuard === false;
          // d) el servidor dice «mesa ocupada» con una cuenta de OTRA caja o de hace horas: no se une a ella, se guarda la nueva sin guardia
          const vistos = [];
          apiSaveParkedReservation = async function (t) { vistos.push({ id: t.id, sinGuardia: !!t.__noMesaGuard, items: (t.items || []).length }); return {}; };
          const tOtraCaja = mk(990004);
          await adoptExistingMesaTicketAndResave(tOtraCaja, { ticketId: "990005", cajaId: "OTRA-CAJA", mesaUid: "t32-room::t1", items: [{ _lineId: "L-vieja", id: 2, name: "vieja", qty: 1, price: 1 }], updatedAt: new Date().toISOString() });
          const tVieja = mk(990006);
          await adoptExistingMesaTicketAndResave(tVieja, { ticketId: "990007", cajaId: tVieja.cajaId, mesaUid: "t32-room::t1", items: [{ _lineId: "L-vieja2", id: 2, name: "vieja", qty: 1, price: 1 }], updatedAt: new Date(Date.now() - 3 * 3600 * 1000).toISOString() });
          r.vieja = { otraCaja: { id: tOtraCaja.id, items: tOtraCaja.items.length, sinGuardia: !!tOtraCaja.__noMesaGuard }, horas: { id: tVieja.id, items: tVieja.items.length, sinGuardia: !!tVieja.__noMesaGuard }, guardados: vistos };
        } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
        finally { fetchWithTimeout = origFetch; apiSaveParkedReservation = origSave; currentTerminal = prevTerm; }
        return r;
      });
    } catch (e) { out.t32.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 33) cambio de metodo de pago: NO con tickets cobrados con varios metodos (Los Argentinos, 29-nov-2026: descuadre de 20 EUR en caja)
    out.t33 = {};
    try {
      out.t33 = await win.evaluate(async () => {
        const r = {};
        const origFetch = fetchApiResourceWithParams, origConfirm = confirmModal, origCreate = createTicketInFacturaScripts;
        try {
          let recibos = [];
          let creados = 0, confirmaciones = 0;
          fetchApiResourceWithParams = async function (res) { if (res === "reciboclientes") return recibos; return []; };
          createTicketInFacturaScripts = async function () { creados++; throw new Error("no deberia crear nada"); };
          confirmModal = async function () { confirmaciones++; return false; };
          const fila = { idfactura: 777001, codigo: "FAC-T33", codpago: "TARJETA", total: 42.05 };
          // a) pago mixto (tarjeta 22,05 + transferencia 20): la funcion se niega, no crea nada
          recibos = [{ idfactura: 777001, codpago: "TARJETA", importe: 22.05 }, { idfactura: 777001, codpago: "TRANS", importe: 20 }];
          let msgA = null; try { await changeTicketPaymentMethodByReissue({ facturaRow: fila, newCodpago: "CONT" }); } catch (e) { msgA = String(e && e.message || e); }
          r.mixto = { error: msgA, creados };
          // b) el aviso previo: sale el cuadro y NO se llega a pedir la confirmacion de «Atencion»
          document.querySelectorAll("#msgOverlay").forEach((e) => e.classList.add("hidden"));
          await openPayEditForFactura(fila);
          const ov = document.getElementById("msgOverlay");
          r.aviso = { visible: !!ov && !ov.classList.contains("hidden"), texto: String(document.getElementById("msgText")?.textContent || "").slice(0, 300), confirmaciones };
          document.querySelectorAll("#msgOverlay").forEach((e) => e.classList.add("hidden"));
          // c) un solo metodo: pasa la comprobacion (falla mas adelante, al no haber lineas, con otro mensaje)
          recibos = [{ idfactura: 777001, codpago: "TARJETA", importe: 42.05 }];
          let msgC = null; try { await changeTicketPaymentMethodByReissue({ facturaRow: fila, newCodpago: "CONT" }); } catch (e) { msgC = String(e && e.message || e); }
          r.unico = { error: msgC, creados };
          // d) no se pueden leer los recibos: tampoco se reemite a ciegas
          fetchApiResourceWithParams = async function () { throw new Error("sin red"); };
          let msgD = null; try { await changeTicketPaymentMethodByReissue({ facturaRow: fila, newCodpago: "CONT" }); } catch (e) { msgD = String(e && e.message || e); }
          r.ilegible = { error: msgD, creados };
        } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
        finally { fetchApiResourceWithParams = origFetch; confirmModal = origConfirm; createTicketInFacturaScripts = origCreate; try { document.querySelectorAll("#msgOverlay").forEach((e) => e.classList.add("hidden")); } catch (e) {} }
        return r;
      });
    } catch (e) { out.t33.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 34) rendimiento: el registro de modos de aparcado ya no se escribe (crecia sin fin y bloqueaba el TPV en cada refresco) y los borrados se leen una vez (Lumi, 1-dic-2026)
    out.t34 = {};
    try {
      out.t34 = await win.evaluate(async () => {
        const r = {};
        const slug = String(getCurrentSlugForReservations() || "");
        const regKey = `${PARKED_MODE_REGISTRY_KEY}::${slug}`;
        const snap = {}; Object.keys(localStorage).filter((k) => /parked/i.test(k)).forEach((k) => { snap[k] = localStorage.getItem(k); });
        const snapTickets = parkedTickets, snapRemote = REMOTE_PARKED_RESERVATIONS;
        try {
          // a) un registro enorme de una tienda con semanas de uso: guardar la copia local lo BORRA (y no lo vuelve a escribir) y deja de costar segundos
          const reg = {}; for (let i = 0; i < 16000; i++) reg[`mesas|${slug}|80|${1790000000000 + i}`] = "mesas";
          localStorage.setItem(regKey, JSON.stringify(reg));
          r.registroAntesKB = Math.round(localStorage.getItem(regKey).length / 1024);
          const mk = (i) => ({ id: 1800000000000 + i, slug, cajaId: "80", createdAt: new Date(), updatedAt: new Date(), items: [{ _lineId: `L${i}`, id: 1, name: "x", qty: 1, price: 1 }], total: 1, name: `T${i}`, paid: i >= 6, parkingMode: "mesas", modoMesas: 1, mesaUid: `s1::m${(i % 12) + 1}` });
          parkedTickets = Array.from({ length: 62 }, (_, i) => mk(i));
          __parkedModeRegistryPurged = false; // como en un arranque: la primera vez que se guarda, se borra el registro viejo
          const a = performance.now(); saveParkedTicketsCache(); saveParkedTicketsCache(); saveParkedTicketsCache();
          r.tresGuardadosMs = Math.round(performance.now() - a);
          r.registroDespues = localStorage.getItem(regKey);
          // y ya no se vuelve a escribir: si apareciera otro, un guardado no lo toca ni lo hace crecer
          localStorage.setItem(regKey, JSON.stringify({ x: "tpv" })); saveParkedTicketsCache();
          r.registroNoSeToca = localStorage.getItem(regKey) === JSON.stringify({ x: "tpv" });
          // b) los borrados: marcar uno se nota al instante y quitarlo tambien (la copia en memoria se invalida sola)
          const tk = mk(990999); delete tk.paid;
          r.tombAntes = isParkedTicketTombstoned(tk);
          markParkedTicketAsDeleted(tk);
          r.tombTras = isParkedTicketTombstoned(tk);
          purgeParkedTombstonesByTickets([tk]);
          r.tombPurgado = isParkedTicketTombstoned(tk);
        } catch (e) { r.error = String(e && e.message || e).slice(0, 300); }
        finally {
          Object.keys(localStorage).filter((k) => /parked/i.test(k) && !(k in snap)).forEach((k) => localStorage.removeItem(k));
          Object.entries(snap).forEach(([k, v]) => localStorage.setItem(k, v));
          parkedTickets = snapTickets; REMOTE_PARKED_RESERVATIONS = snapRemote;
        }
        return r;
      });
    } catch (e) { out.t34.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 35) medicion de rendimiento en el cliente (2-dic-2026): bloqueos de pantalla y respuesta del servidor llegan a un aviso «perf-lento» (client-other)
    out.t35 = {};
    try {
      out.t35 = await win.evaluate(async () => {
        const r = {};
        const sleep = (ms) => new Promise((x) => setTimeout(x, ms));
        r.cargado = !!window.TPV_PERF_MONITOR;
        r.arrancado = !!window.__TPV_PERF__ && typeof window.__TPV_PERF__.getStats === "function";
        try { window.__TPV_PERF__.stop(); } catch (e) {}
        delete window.__TPV_PERF__;
        const eventos = [];
        // Instancia de prueba con el MISMO enganche que renderer.js (reportClientEvent), sin calentamiento y con la ventana oculta permitida.
        const inst = window.TPV_PERF_MONITOR.start({
          noWarmup: true, ignoreVisibility: true,
          report: (code, message, detail, sev, extra) => { eventos.push({ code, message, detail }); reportClientEvent("other", code, message, detail, sev, extra); },
          canReport: () => true,
        });
        await refreshRemoteParkedReservationsOnly().catch(() => {});
        await sleep(300);
        r.apiClaves = Array.from(inst.getStats().cur.api.keys()).slice(0, 12);
        for (let i = 0; i < 2; i++) { await sleep(800); const t = performance.now(); while (performance.now() - t < 1900) {} await sleep(800); } // dos bloqueos reales del hilo de ~1,9 s
        const cur = inst.getStats().cur;
        r.lagMax = Math.round(cur.lag.max);
        r.lagOver1s = window.TPV_PERF_MONITOR.histOver(cur.lag, 1000);
        const sum = inst.rollover();
        r.reasons = sum && sum.reasons;
        r.eventos = eventos.map((e) => e.code);
        r.detailKeys = eventos[0] ? Object.keys(eventos[0].detail || {}).length : -1;
        r.diagLen = eventos[0] ? String(eventos[0].detail.diag || "").length : -1; r.detailLen = eventos[0] ? JSON.stringify(eventos[0].detail || {}).length : -1;
        inst.stop();
        return r;
      });
    } catch (e) { out.t35.error = String(e && e.message || e).slice(0, 300); }

    // ---------- 36) el carrito no se queda estrecho ni el nombre sale letra a letra en vertical (Lumi 25-nov; visto de nuevo 1-dic con un producto suelto)
    out.t36 = {};
    try {
      out.t36 = await win.evaluate(async () => {
        const sleep = (ms) => new Promise((x) => setTimeout(x, ms));
        const r = { casos: [] };
        const prevW = cartPanelWidthPx; const prevCart = cart;
        try {
          const mk = (id, name, price) => ({ id, baseProductId: id, name, descripcion: name, price, taxRate: 10, codimpuesto: "IVA10", stock: 99 });
          const variantes = [
            { n: "suelto", name: "Magdalenas", price: 1.5, qty: 1, disc: 0 },
            { n: "decimal+descuento", name: "Magdalenas", price: 1234.56, qty: 0.5, disc: 15 },
            { n: "largo", name: "Bizcocho de zanahoria con nueces y glaseado de limon", price: 3.2, qty: 12, disc: 0 },
            { n: "grandes", name: "Cafe", price: 99999.99, qty: 1234, disc: 0 },
          ];
          for (const w of [0, 280, 320, 400, 520]) {
            for (const v of variantes) {
              cartPanelWidthPx = w; applyCartPanelWidth();
              const line = buildCartLine(mk(9001, v.name, v.price), v.qty); if (v.disc) line.discount = v.disc;
              cart = [line]; renderCart(); await sleep(250);
              const card = document.querySelector(".cart-card").getBoundingClientRect();
              const nm = document.querySelector(".cart-line-name"); const nr = nm ? nm.getBoundingClientRect() : null;
              const lh = nm ? parseFloat(getComputedStyle(nm).lineHeight) || 16 : 16;
              r.casos.push({ w, n: v.n, cartW: Math.round(card.width), nameW: nr ? Math.round(nr.width) : -1, lineas: nr ? Math.round(nr.height / lh) : -1 });
            }
          }
        } catch (e) { r.error = String(e && e.message || e).slice(0, 200); }
        finally { cartPanelWidthPx = prevW; try { applyCartPanelWidth(); } catch (e) {} cart = prevCart; try { renderCart(); } catch (e) {} }
        return r;
      });
    } catch (e) { out.t36.error = String(e && e.message || e).slice(0, 300); }

    // ---------- limpieza
    await win.evaluate(async () => { await window.__clean(); });
    out.limpio = await win.evaluate(() => __loc());
  } catch (e) {
    out.ERROR = String(e && e.message || e).slice(0, 300);
  } finally {
    try { await win.evaluate(async () => { await window.__clean(); }); } catch {}
    try { await Promise.race([app.evaluate(({ session }) => session.defaultSession.flushStorageData()), sleep(4000)]); } catch {}
    console.log(JSON.stringify(out, null, 1));
    const ok = (name, cond, extra) => [name, !!cond, extra === undefined ? "" : typeof extra === "string" ? extra : JSON.stringify(extra)];
    const t1 = out.t1 || {}, t2 = out.t2 || {}, t3 = out.t3 || {}, t4 = out.t4 || {}, t5 = out.t5 || {}, t6 = out.t6 || {}, t7 = out.t7 || {}, t8 = out.t8 || {}, t9 = out.t9 || {}, t10 = out.t10 || {}, t11 = out.t11 || {}, t12 = out.t12 || {}, t13 = out.t13 || {}, t14 = out.t14 || {}, t15 = out.t15 || {}, t16 = out.t16 || {}, t17 = out.t17 || {}, t18 = out.t18 || {}, t19 = out.t19 || {}, t20 = out.t20 || {}, t21 = out.t21 || {}, t22 = out.t22 || {}, t23 = out.t23 || {}, t24 = out.t24 || {}, t25 = out.t25 || {}, t26 = out.t26 || {}, t27 = out.t27 || {}, t28 = out.t28 || {}, t29 = out.t29 || {}, t30 = out.t30 || {}, t31 = out.t31 || {}, t32 = out.t32 || {}, t33 = out.t33 || {}, t34 = out.t34 || {}, t35 = out.t35 || {}, t36 = out.t36 || {};
    const c5 = t4.c5 || {}, c9 = t4.c9 || {}, c11 = t4.c11 || {};
    const verdict = require("./battery/verdict.js").emitVerdict([
      ok("La prueba terminó sin errores", !out.ERROR, out.ERROR || ""),
      ok("Preparación: Modo Mesas activo y productos de prueba", out.prep && out.prep.mesas === true && out.prep.prods >= 5, out.prep),
      ok("1) Dividir en 2 partes deja las dos partes en la mesa M3", (t1.partes || []).filter((t) => t.mesa === "m3").length === 2 && /\(1\/2\)/.test(JSON.stringify(t1.partes || [])), t1.partes),
      ok("1) Con la división sin acabar, ir a una mesa LIBRE deja el carrito vacío y no carga ningún pedido (antes recargaba la parte de M3 sin parar)", t1.enMesaLibre && t1.enMesaLibre.cart === "" && t1.enMesaLibre.cargado === null, t1.enMesaLibre),
      ok("1) ... y sin el aviso «Reanudado cobro dividido»", t1.enMesaLibre && !(t1.enMesaLibre.toasts || []).some((m) => /Reanudado cobro dividido/.test(m)), t1.enMesaLibre && t1.enMesaLibre.toasts),
      ok("1) Las dos partes siguen guardadas en su mesa, y al volver a ella se reanuda la parte 1/2", t1.partesSiguen === 2 && /\(1\/2\)/.test(String((t1.alVolver || {}).cargado || "")), { siguen: t1.partesSiguen, alVolver: t1.alVolver }),
      ok("2) Mover la mesa con la cuenta dividida lleva LAS DOS partes (antes una se quedaba en el origen)", t2.ok === true && t2.enM2 === 2 && t2.enM3 === 0, t2),
      ok("2) La división guardada pasa a la mesa nueva (para poder reanudarla allí)", t2.sesionMesa === "tut-room-1::m2", t2.sesionMesa),
      ok("3) Fusionar con el stock de FS LENTO (3 s por operación) responde al momento (< 1 s), sin esperar a la red", t3.ok === true && t3.fusionMs < 1000, { ms: t3.fusionMs }),
      ok("3) Al momento: la mesa de origen queda libre y el destino lleva TODAS las unidades (partes incluidas) y el total suma lo de las dos", (t3.alMomento || []).length === 1 && (t3.alMomento || [])[0].mesa === "m1" && (t3.alMomento || [])[0].u === t3.unidadesAntes && Math.abs((t3.alMomento || [])[0].total - t3.sumaAntes) < 0.02, { antes: t3.antes, alMomento: t3.alMomento, sumaAntes: t3.sumaAntes }),
      ok("3) Tras terminar la red en segundo plano, la copia local y el SERVIDOR coinciden: solo queda la mesa de destino fusionada, con las mismas unidades y el mismo total", (t3.local || []).length === 1 && (t3.servidor || []).length === 1 && (t3.servidor || [])[0].mesa === "m1" && (t3.servidor || [])[0].u === t3.unidadesAntes && Math.abs((t3.servidor || [])[0].total - t3.sumaAntes) < 0.02 && (t3.local || [])[0].u === t3.unidadesAntes, { unidadesAntes: t3.unidadesAntes, sumaAntes: t3.sumaAntes, local: t3.local, servidor: t3.servidor }),
      ok("4) Clientes: dirección, código postal, ciudad y email se completan desde el contacto de facturación (idcontactofact)", c5.direccion === "Calle Mayor 3" && c5.codpostal === "08001" && c5.ciudad === "Barcelona" && c5.email === "contacto@x.es", c5),
      ok("4) Sin contacto de facturación se usa el primer contacto del cliente; y lo que el cliente ya tenía propio no se pisa", c9.direccion === "Otra 1" && c9.codpostal === "28001" && c9.email === "propio@x.es", c9),
      ok("4) Un cliente sin contactos queda como estaba y si falla la petición de contactos se sigue sin ellos (no rompe la lista)", !c11.direccion && t4.total === 3 && t4.sinContactos === 1, { c11, total: t4.total, sinContactos: t4.sinContactos }),
      ok("5) Texto del carrito: con importe largo y cantidad decimal, el nombre ocupa su propia línea a todo el ancho (≥ 80 px) y el contador y el precio quedan debajo", t5.conArreglo && t5.conArreglo.nombre >= 80 && t5.conArreglo.controlesDebajo === true, t5.conArreglo),
      ok("5) Control: con las reglas ANTIGUAS el nombre se encoge (< 60 px); si no se reproduce, esta prueba no demostraría nada", t5.reglasAntiguas && t5.reglasAntiguas.nombre < 60, t5.reglasAntiguas),
      ok("5) Al quitar las reglas antiguas vuelve a quedar bien", t5.otraVez && t5.otraVez.nombre >= 80, t5.otraVez),
      ok("6) Factura/ticket: la dirección, CP y ciudad del cliente salen del contacto de facturación (antes «(sin informar)») y el NIF se mantiene", !t6.error && (t6.refresco || {}).direccion === "Calle Mayor 3" && (t6.cache || {}).direccion === "Calle Mayor 3" && (t6.cache || {}).codpostal === "08001" && (t6.cache || {}).cifnif === "B6666" && (t6.facturaDatos || {}).clientAddress === "Calle Mayor 3 08001 Barcelona" && (t6.facturaDatos || {}).clientFiscalId === "B6666" && (t6.ficha || {}).direccion === "Calle Mayor 3", t6),
      ok("6) Si falla la petición del contacto no se rompe la impresión ni se pierde la dirección que ya estaba guardada; y un cliente con dirección propia no pide contactos", !t6.error && (t6.cacheTrasCaida || {}).direccion === "Calle Mayor 3" && (t6.facturaTrasCaida || {}).clientAddress === "Calle Mayor 3 08001 Barcelona" && (t6.propio || {}).direccion === "Propia 1" && (t6.propio || {}).pidioContactos === false, { cacheTrasCaida: t6.cacheTrasCaida, facturaTrasCaida: t6.facturaTrasCaida, propio: t6.propio }),
      ok("7) Redividir: dividir la parte 1/2 en 2 deja 3 partes en la misma mesa, numeradas 1/3, 2/3 y 3/3 (antes: «Este ticket ya está dividido»)", !t7.error && (t7.tras1 || []).length === 2 && (t7.tras2 || []).length === 3 && JSON.stringify((t7.tras2 || []).map((t) => (/\((\d)\/(\d)\)\s*$/.exec(t.nombre) || [])[0]).sort()) === JSON.stringify(["(1/3)", "(2/3)", "(3/3)"]) && !/dividido/i.test((t7.d2 || {}).error || ""), { d2: t7.d2, tras2: t7.tras2, error: t7.error }),
      ok("7) Redividir no pierde ni inventa nada: mismas unidades y mismo total que antes de dividir, y las 3 partes siguen en la mesa", !t7.error && (t7.despues || {}).u === (t7.antes || {}).u && Math.abs((t7.despues || {}).total - (t7.antes || {}).total) < 0.02 && (t7.tras2 || []).every((t) => t.mesa === "m4"), { antes: t7.antes, despues: t7.despues }),
      ok("7) Las partes que ya existían conservan su número y solo cambian el total (2/2 pasa a 2/3); todas del mismo grupo; se queda cargada la 1/3 y la división en curso lleva total 3", !t7.error && (t7.totalesAlmacenados || []).length === 3 && (t7.totalesAlmacenados || []).every((t) => t.total === 3 && t.grupo === (t7.totalesAlmacenados || [])[0].grupo) && /\(1\/3\)\s*$/.test(String(t7.cargado2 || "")) && (t7.sesion || {}).totalParts === 3, { cargado2: t7.cargado2, totalesAlmacenados: t7.totalesAlmacenados, sesion: t7.sesion }),
      ok("7) «Revertir división» sigue funcionando con las 3 partes: queda un solo pedido con las mismas unidades y el mismo total", !t7.error && (t7.unificado || {}).n === 1 && (t7.unificado || {}).u === (t7.antes || {}).u && Math.abs((t7.unificado || {}).total - (t7.antes || {}).total) < 0.02 && !/\(\d+\/\d+\)/.test(String((t7.unificado || {}).nombre || "")), t7.unificado),
      ok("8) Plano: «Mover / fusionar» pone el aviso arriba, marca la mesa de origen y deja el resto como posible destino; «Cancelar» lo quita y no cambia nada", !t8.error && (t8.eligiendo || {}).banner === true && /Moviendo la mesa/.test((t8.eligiendo || {}).texto || "") && (t8.eligiendo || {}).origen === 1 && (t8.eligiendo || {}).destinos >= 1 && (t8.cancelado || {}).banner === false && (t8.cancelado || {}).origen === 0 && JSON.stringify(t8.sinCambios) === JSON.stringify(["m1", "m2"]), { eligiendo: t8.eligiendo, cancelado: t8.cancelado, sinCambios: t8.sinCambios, error: t8.error }),
      ok("8) Plano: cada mesa lleva un botón «⋯» visible (≥ 36 px) que abre su ficha sin mantener pulsado; desde ahí se llega a «Mover / fusionar», el aviso aparece sin botones y al cancelar vuelven", !t8.error && (t8.viaBoton || {}).conBoton === (t8.viaBoton || {}).mesas && (t8.viaBoton || {}).mesas >= 3 && (t8.viaBoton || {}).ancho >= 36 && (t8.viaBoton || {}).fichaAbierta === true && (t8.viaBoton || {}).hayMover === true && (t8.viaBoton || {}).avisoMover === true && (t8.viaBoton || {}).sinBotonesEnMover === true && (t8.viaBoton || {}).botonesVuelven === true, t8.viaBoton),
      ok("8) Plano: mover a una mesa LIBRE lleva el pedido a la nueva mesa, deja la de origen libre y NO cambia la mesa seleccionada en el TPV", !t8.error && ((t8.tras_mover || {}).loc || []).map((t) => t.mesa).sort().join() === "m2,m3" && ((t8.tras_mover || {}).sel || "") === ((t8.prep || {}).sel || "x"), { prep: t8.prep && { sel: t8.prep.sel, u: t8.prep.u }, tras_mover: t8.tras_mover }),
      ok("8) Plano: fusionar con una mesa OCUPADA pide confirmación con los totales y deja UNA sola mesa con las mismas unidades y el mismo total", !t8.error && ((t8.tras_fusion || {}).loc || []).length === 1 && (((t8.tras_fusion || {}).loc || [])[0] || {}).mesa === "m2" && (((t8.tras_fusion || {}).loc || [])[0] || {}).u === (t8.prep || {}).u && Math.abs((((t8.tras_fusion || {}).loc || [])[0] || {}).total - (t8.prep || {}).total) < 0.02 && ((t8.tras_fusion || {}).confirmaciones || []).some((c) => /^Fusionar mesas: Se juntará la mesa .* con la mesa /.test(c)), t8.tras_fusion),
      ok("9) Plano: tras mover una cuenta dividida la mesa de origen se ve libre y la de destino ocupada, y NUNCA vuelve a verse la de origen ocupada (antes quedaban dos mesas con el mismo importe)", !t9.error && (t9.mapa || []).length >= 2 && (t9.mapa || []).slice(-1)[0][1] === "m3=state-libre m2=state-ocupada" && !(t9.mapa || []).slice(1).some((r) => /m3=state-ocupada/.test(r[1])), t9.mapa),
      ok("9) Plano: una mesa con la cuenta dividida enseña la SUMA de las partes y la etiqueta «2 partes» (antes solo el importe de una parte)", !t9.error && (t9.etiqueta || {}).partes === "2 partes" && Math.abs(Number(String((t9.etiqueta || {}).total || "").replace(/[^0-9,]/g, "").replace(",", ".")) - ((t9.prep || []).reduce((a, t) => a + t.total, 0))) < 0.02, { etiqueta: t9.etiqueta, partes: (t9.prep || []).map((t) => t.total) }),
      ok("9) En el TPV ninguna parte de la cuenta dividida vuelve un instante a la mesa de origen al refrescar desde el servidor", !t9.error && (t9.host || []).length >= 2 && !(t9.host || []).slice(1).some((r) => /@m3/.test(r)), t9.host),
      ok("9) Con la ficha de una mesa abierta, un cambio hecho mientras tanto se aplica al cerrarla (antes el plano se quedaba desfasado)", !t9.error && (t9.conFichaAbierta || {}).ficha === true && (t9.alCerrarFicha || {}).m3 === "state-ocupada" && (t9.alCerrarFicha || {}).m2 === "state-libre", { conFichaAbierta: t9.conFichaAbierta, alCerrarFicha: t9.alCerrarFicha }),
      ok("10) Mover una cuenta sin dividir 6 veces seguidas (ida y vuelta) deja SIEMPRE el pedido en la mesa de destino (antes se deshacia solo cuando el guardado chocaba con otro)", !t10.error && (t10.vueltas || []).length === 6 && (t10.vueltas || []).every((v) => v.ok === true && v.loc.length === 1 && v.loc[0] === v.hasta), t10),
      ok("11) Avisos: los de éxito redundantes (dividir, mover/fusionar, guardar/borrar pedido, interruptores de Opciones) no salen", (t11.silenciados) === 0, t11),
      ok("11) Avisos: los de cobro, sincronización manual, importación de opciones, errores y cambios hechos desde otro terminal SÍ salen", t11.cobro === 1 && t11.sync === 1 && t11.stock === 1 && t11.precio === 1 && t11.importadas === 1 && t11.error === 1 && t11.otroTerminal === 1, t11),
      ok("11) Avisos: uno idéntico repetido 4 veces sale UNA vez, nunca hay más de 3 a la vez y un error no se retira por el tope si hay otros", t11.repetido === 1 && t11.tope === 3 && (t11.conErrorTope || {}).n === 3 && (t11.conErrorTope || {}).hayError === true, t11),
      ok("12) Cuenta dividida: el cuadro pregunta «toda la cuenta o una parte» y, con «una parte», deja elegir cual (devuelve el pedido de esa parte)", !t12.error && (t12.s1_pregunta || {}).hay === 2 && !!(t12.s1_pregunta || {}).r && (t12.s1_pregunta || {}).r.onlyTicketId === (t12.s1_pregunta || {}).esperado, t12.s1_pregunta),
      ok("12) Mover SOLO una parte: la 1/2 se queda en M3 y la 2/2 pasa a M2; cada mesa enlaza con su parte y M3 sigue ocupada", !t12.error && JSON.stringify((t12.s1_mover || {}).loc) === JSON.stringify(["m2:(2/2)", "m3:(1/2)"]) && (t12.s1_mover || {}).enlaceM3 === (t12.s1_mover || {}).idP1 && (t12.s1_mover || {}).enlaceM2 === (t12.s1_mover || {}).idP2 && (t12.s1_mover || {}).estadoM3 === "ocupada", t12.s1_mover),
      ok("12) Con la cuenta repartida entre dos mesas, las flechas del carrito no saltan a la parte de la OTRA mesa (el grupo tiene 2 partes pero cada mesa solo ve la suya)", !t12.error && (t12.s1_mover || {}).grupoEntero === 2 && (t12.s1_mover || {}).soloM3 === 1 && ((t12.s1_mover || {}).navP1 || {}).prev < 0 && ((t12.s1_mover || {}).navP1 || {}).next < 0 && ((t12.s1_mover || {}).navP2 || {}).prev < 0 && ((t12.s1_mover || {}).navP2 || {}).next < 0, t12.s1_mover),
      ok("12) Revertir la división desde M3 solo une lo de M3: la parte de M2 no se toca", !t12.error && (t12.s1_revertir || {}).error === "" && ((t12.s1_revertir || {}).loc || []).some((l) => /^m2:.*\(2\/2\)$/.test(l)) && ((t12.s1_revertir || {}).loc || []).some((l) => /^m3:/.test(l)), t12.s1_revertir),
      ok("12) Fusionar SOLO una parte con otra mesa ocupada: la mesa de origen sigue ocupada con la parte que se queda y no se pierden unidades ni importe", !t12.error && (t12.s2 || {}).ok === true && (t12.s2 || {}).estadoM3 === "ocupada" && /\(1\/2\)$/.test(String((t12.s2 || {}).enM3 || "")) && ((t12.s2 || {}).despues || {}).u === ((t12.s2 || {}).antes || {}).u && Math.abs(((t12.s2 || {}).despues || {}).total - ((t12.s2 || {}).antes || {}).total) < 0.02, t12.s2),
      ok("13) Preparar cuentas separadas: pregunta cuantas y crea 3 cuentas vacías (1/3, 2/3 y 3/3) del mismo grupo en la mesa libre, que pasa a ocupada y enlaza con la 1/3", !t13.error && (t13.prep || {}).preguntado && (t13.prep.tickets || []).length === 3 && JSON.stringify(t13.prep.tickets.map((x) => x.name.slice(-5)).sort()) === JSON.stringify(["(1/3)", "(2/3)", "(3/3)"]) && t13.prep.tickets.every((x) => x.mesa === "m4" && x.n === 0 && x.tot === 3 && x.grupo === t13.prep.tickets[0].grupo) && t13.prep.estado === "ocupada" && t13.prep.enlace === (t13.prep.tickets.find((x) => x.part === 1) || {}).id, t13.prep),
      ok("13) Preparar cuentas separadas: el plano enseña la mesa ocupada con la etiqueta «3 partes» y la ficha de una mesa LIBRE trae el botón «Preparar cuentas separadas»", !t13.error && (t13.plano || {}).clase === "state-ocupada" && (t13.plano || {}).partes === "3 partes" && (t13.boton || {}).hayPreparar === true, { plano: t13.plano, boton: t13.boton }),
      ok("13) Las cuentas preparadas (vacías) no se pierden: sobreviven a un refresco desde el servidor y están guardadas en el servidor", !t13.error && (t13.servidor || {}).locales === 3 && ((t13.servidor || {}).remotas || []).length === 3, t13.servidor),
      ok("13) Al abrir la mesa se carga la cuenta 1/3, se le añade un producto sin tocar las demás, y las flechas llevan a las otras cuentas de la misma mesa", !t13.error && /\(1\/3\)$/.test((t13.abrir || {}).cargada || "") && JSON.stringify(((t13.abrir || {}).lineas || [])) === JSON.stringify(["(1/3):1", "(2/3):0", "(3/3):0"]) && ((t13.abrir || {}).nav || {}).next >= 0, t13.abrir),
      ok("14) Conexión: el TPV comprueba FacturaScripts con una tabla pequeña (series) y ya NO pide una factura cada 5 s", (t14.pings || 0) >= 2 && t14.facturas === 0, t14),
      ok("14) Conexión: con todo bien comprueba cada ~10 s (no cada 5 s)", (t14.huecos || []).length >= 1 && (t14.huecos || []).every((g) => g >= 8 && g <= 14), t14.huecos),
      ok("14) Conexión: si falla la comprobación, el TPV detecta el corte en menos de 25 s y recupera la conexión en menos de 20 s al volver", t14.offlineTras !== null && t14.offlineTras <= 25 && t14.onlineTras !== null && t14.onlineTras <= 20, { offlineTras: t14.offlineTras, onlineTras: t14.onlineTras }),
      ok("14) Conexión: si la clave de un cliente no puede leer las series (403), el TPV vuelve a la consulta de siempre y no se da por desconectado", ((t14.fallback || {}).facturasUsadas === true) && ((t14.fallback || {}).desconectado === false) && ((t14.fallback || {}).usaFacturas === true), t14.fallback),
      ok("15) Cobrar una parte de una cuenta dividida NO libera la mesa mientras queden partes sin cobrar: sigue ocupada, conserva su etapa de servicio y se re-enlaza con la siguiente parte", !t15.error && t15.creadas === 3 && (t15.optimista || {}).keptOccupied === true && (t15.optimista.tras || {}).estado === "ocupada" && (t15.trasCobrar1 || {}).estado === "ocupada" && t15.trasCobrar1.enlace === t15.trasCobrar1.esperado && t15.trasCobrar1.quedan === 2 && t15.trasCobrar1.etapa === t15.inicio.etapa && (t15.trasCobrar2 || {}).estado === "ocupada" && t15.trasCobrar2.enlace === t15.trasCobrar2.esperado && t15.trasCobrar2.quedan === 1, t15),
      ok("15) Al cobrar la ULTIMA parte la mesa SÍ queda libre y sin enlace", !t15.error && (t15.trasCobrar3 || {}).estado === "libre" && (t15.trasCobrar3 || {}).enlace === "" && (t15.trasCobrar3 || {}).quedan === 0, t15.trasCobrar3),
      ok("15) Las cuentas preparadas se llaman con el numero corto de ticket (Ticket #123 (1/3)), no con el id interno larguisimo", !t15.error && (t15.nombres || []).length === 3 && t15.nombres.every((n, i) => /^Ticket #\d{1,4} \([123]\/3\)$/.test(n) && n.endsWith("(" + (i + 1) + "/3)")), t15.nombres),
      ok("16) Iniciar un pedido (1 o varios productos seguidos) con un solo TPV NO enseña «Esta mesa se actualizó desde otro terminal»", !t16.error && t16.cart === 5 && (t16.avisosOtroTerminal || []).length === 0, t16),
      ok("17) Total de caja: si FacturaScripts da «Deadlock» tras los 4 reintentos rápidos, el reintento diferido lo reenvía solo, con el acumulado ACTUAL (no el viejo), y varias llamadas seguidas comparten un solo temporizador", !t17.error && t17.rapidosFallaron === true && t17.llamadasTotal === 5 && t17.ultimoNumtickets === t17.esperadoNumtickets, t17),
      ok("18) Un cobro que falla por stock (carrera) explica CUALES son los productos y que el cobro NO se hizo, deja el diagnóstico (id, cantidad, stock) para el servidor y refresca el stock al instante", !t18.error && (((t18.rec || {}).modales || []).find((m) => /Cobro fallido/.test(m[0])) || [""])[1].includes("Productos con poco stock") && (((t18.rec || {}).modales || []).find((m) => /Cobro fallido/.test(m[0])) || [0, ""])[1].includes("NO se ha hecho") && Array.isArray((t18.rec || {}).diag) && t18.rec.diag.length >= 1 && t18.rec.diag[0].qty === 2 && t18.rec.diag[0].tight === true && t18.rec.refrescos >= 1, t18),
      ok("19a) Puerta caja/facturas: la escritura de caja espera a la factura en curso y una factura que llega con la escritura esperando va detras", !t19.error && t19.orden === "inv-start,inv-end,wr-start,wr-end,inv2-start,inv2-end", t19),
      ok("19b) Dos facturas a la vez no se frenan entre si; dos escrituras de caja van de una en una", !t19.error && t19.paralelo === "a-start,b-start,a-end,b-end" && t19.escrituras === "w1-start,w1-end,w2-start,w2-end", t19),
      ok("19c) El tope evita el atasco: una factura que no termina no bloquea la caja mas de ~1,5 s (tope de prueba)", !t19.error && t19.esperaTope >= 1300 && t19.esperaTope < 2600, t19),
      ok("19d) apiWrite de tpvcajas (PUT y PATCH) pasa por la puerta: no sale a la red mientras hay una factura en curso, y la puerta queda libre", !t19.error && (t19.apiWriteVio || []).length === 1 && t19.apiWriteVio[0].facturasEnCurso === 0 && t19.apiWriteVio[0].escritores === 1 && t19.apiWriteEspero >= 250 && (t19.patchVio || []).length === 1 && t19.patchVio[0].metodo === "PATCH" && t19.final && t19.final.invoices === 0 && t19.final.writers === 0 && t19.final.writersWaiting === 0, t19),
      ok("19e) Los filtros del diagnostico dejan pasar «error», los textos del plano y «diag» (hasta 380) y siguen descartando listas, objetos y claves ajenas; el diagnostico de stock viaja como texto compacto", !t19.errorFiltros && t19.filtroA && t19.filtroA.error === "boom" && t19.filtroA.writer === "plano" && t19.filtroA.view === "mesas" && t19.filtroA.rooms === "igual" && t19.filtroA.diagLen === 300 && !t19.filtroA.arr && !t19.filtroA.obj && !t19.filtroA.secreto && t19.filtroA.n === 3 && t19.filtroA.ok === true && t19.filtroB.error === "boom" && t19.filtroB.diagLen === 300 && t19.filtroB.otroLen === 120 && /^12:Pollo asado ente q2 v1 r1!; 7:Agua q1 v\? r\?$/.test(t19.stockTxt || ""), t19),
      ok("20a) Sin el interruptor, una venta NO manda el PUT de totales a la caja de FS: solo, como mucho, un PATCH con el nick (una vez, no en cada venta); el acumulado local sigue subiendo", !t20.error && t20.venta && t20.venta.llamadas.every((l) => !/PUT/.test(l)) && t20.venta.llamadas.length <= 1 && t20.venta.numtickets === 2 && t20.venta.total === 10 && t20.venta.efectivo === 10, t20),
      ok("20b) Devolucion y cambio de metodo de pago tampoco mandan el PUT de totales", !t20.error && Array.isArray(t20.otros) && t20.otros.every((l) => !/PUT/.test(l)) && t20.otros.length === 0, t20),
      ok("20c) Con el interruptor tpv_send_caja_totals_to_fs=1 vuelve el PUT de totales (volver atras sin publicar)", !t20.error && Array.isArray(t20.conInterruptor) && t20.conInterruptor.length === 1 && /^PUT /.test(t20.conInterruptor[0]) && /ingresos/.test(t20.conInterruptor[0]) && /numtickets/.test(t20.conInterruptor[0]) && /totalcaja/.test(t20.conInterruptor[0]), t20),
      ok("20d) Si cambia el cajero, se manda el nick (PATCH solo con idcaja y nick), que FS no recalcula", !t20.error && Array.isArray(t20.nickCambiado) && t20.nickCambiado.length === 1 && /^PATCH /.test(t20.nickCambiado[0]) && /"idcaja":"777001"/.test(t20.nickCambiado[0]) && /"nick"/.test(t20.nickCambiado[0]) && !/ingresos|numtickets|totalcaja/.test(t20.nickCambiado[0]), t20),
      ok("21a) Un pedido que este TPV acaba de borrar NO se vuelve a guardar en el servidor (antes un guardado en vuelo lo recreaba y el otro TPV lo veia resucitar): se rechaza sin llamar a la red y sin parecer un fallo de red", !t21.error && !t21.guardoTrasBorrar && t21.rechazo && t21.rechazo.marcado === true && t21.rechazo.pareceRed === false && t21.llamadasTrasBorrar === 0, t21),
      ok("21b) El control: un pedido normal no se marca como borrado, y un guardado de un pedido borrado no se encola (el borrado si)", !t21.error && t21.controlMarcado !== true && t21.colaTrasUpsert === true && t21.colaTrasDelete === true, t21),
      ok("22a) Dos pedidos nuevos para la MISMA mesa creados a la vez: el servidor deja entrar a uno (201) y al otro le dice 409 «mesa-ocupada» con el pedido que ya existe", !t22.error && t22.carrera && JSON.stringify(t22.carrera.estados) === JSON.stringify([201, 409]) && t22.carrera.codigo409 === "mesa-ocupada" && t22.carrera.ids.includes(t22.carrera.ganador), t22),
      ok("22b) No afecta a lo demas: partes de una cuenta dividida, peticiones sin la marca (apps viejas) y mesas distintas siguen entrando todas", !t22.error && JSON.stringify(t22.divididas) === JSON.stringify([201, 201]) && JSON.stringify(t22.sinMarca) === JSON.stringify([201, 201]) && JSON.stringify(t22.otraMesa) === JSON.stringify([201, 201]), t22),
      ok("22c) Un pedido nuevo en una mesa que ya tiene uno en el servidor se UNE a el: queda un solo pedido (el que ya existia, con las lineas de los dos), el plano apunta a el y sale el aviso", !t22.error && t22.pedidoPrevio === 201 && t22.guardado === true && t22.union && t22.union.locales.length === 1 && t22.union.locales[0].id === t22.union.esperadoId && t22.union.locales[0].lineas === 2 && t22.union.servidor.length === 1 && t22.union.servidor[0].id === t22.union.esperadoId && t22.union.servidor[0].lineas === 2 && t22.union.enlace === t22.union.esperadoId && t22.union.aviso === 1, t22),
      ok("22d) Una cuenta SIN COBRAR de OTRA CAJA en la misma mesa (como las 14 olvidadas de Lumi) NO bloquea la mesa (201), mientras que una de la misma caja SI (409 mesa-ocupada)", !t22.error && t22.otraCaja && t22.otraCaja.vieja === 201 && t22.otraCaja.mismaCajaPrimera === 201 && t22.otraCaja.mismaCajaSegunda === 409 && t22.otraCaja.codigoSegunda === "mesa-ocupada", t22),
      ok("23a) Cajon al cobrar: por defecto abre solo con efectivo, con «todos los pagos» abre con cualquiera, y con «Tengo cajon conectado» apagado NUNCA se intenta abrir (ni con todos los pagos)", !t23.error && t23.porDefecto && t23.porDefecto.tiene === true && t23.porDefecto.efectivo === true && t23.porDefecto.tarjeta === false && t23.todos.efectivo === true && t23.todos.tarjeta === true && t23.sinCajon.tiene === false && t23.sinCajon.efectivo === false && t23.sinCajon.tarjeta === false, t23),
      ok("23b) Al cobrar sin impresora guardada NO se abre el selector de impresora y el aviso sale UNA vez (no en cada cobro) y explica como desactivar el cajon", !t23.error && t23.auto && t23.auto.selectores === 0 && t23.auto.avisos === 1 && t23.auto.avisoMencionaOpcion === true && t23.auto.resultados.every((x) => x === false), t23),
      ok("23c) El boton manual «Abrir cajon» SI abre el selector (para poder elegir impresora) y, si no hay impresora, avisa con el MISMO texto que el aviso al cobrar (un solo mensaje, no dos distintos); el aviso no se repite antes de 6 h aunque sea otra sesion y vuelve a salir pasadas 6 h", !t23.error && t23.manual && t23.manual.selectores === 1 && t23.manual.textoUnico === true && t23.otraSesionPronto.avisos === 0 && t23.otraSesionPronto.selectores === 0 && t23.tras6h.avisos === 1, t23),
      ok("23d) La opcion «Tengo cajon conectado» esta en Opciones -> Caja y viene marcada por defecto", !t23.error && t23.opcion && t23.opcion.existe === true && t23.opcion.enCaja === true && t23.opcion.marcadaPorDefecto === true, t23),
      ok("24a) Tras cobrar, el toque que cierra el panel «Opciones del ticket» sobre un PRODUCTO cierra el panel y anade el producto a la vez (antes el primer toque se perdia y habia que repetirlo)", !t24.error && t24.hayProducto === true && t24.abierto === true && t24.sobreProducto && t24.sobreProducto.abierto === false && t24.sobreProducto.lineas === 1, t24),
      ok("24b) Un toque sobre otro boton (Vaciar) cierra el panel pero NUNCA se reenvia (no se vacia nada ni se abre ningun aviso); un toque sobre el propio panel no lo cierra", !t24.error && t24.sobreVaciar && t24.sobreVaciar.abierto === false && t24.sobreVaciar.lineas === 1 && t24.sobreVaciar.modalVaciar === false && t24.sobrePanel && t24.sobrePanel.abierto === true, t24),
      ok("25a) Productos por fila en automatico: las tarjetas rellenan todo el ancho (sin hueco en blanco a la derecha)", !t25.error && t25.hayProductos === true && t25.auto && t25.auto.cols >= 1 && Math.abs(t25.auto.hueco) <= 1.5, t25),
      ok("25b) El boton + sube una columna y el - la baja, siempre rellenando todo el ancho, y queda guardado el modo «N columnas»", !t25.error && t25.mas && t25.mas.cols === t25.mas.esperado && Math.abs(t25.mas.hueco) <= 1.5 && t25.mas.modo === t25.mas.cols && t25.menos && t25.menos.cols === t25.menos.esperado && Math.abs(t25.menos.hueco) <= 1.5, t25),
      ok("25c) El numerito de la barra coincide con las columnas que se ven; pedir 12 nunca da tarjetas ilegibles (tope por ancho) y con 1 columna el - queda desactivado", !t25.error && t25.ctl && t25.ctl.existe === true && String(t25.ctl.numero) === String(t25.ctl.real) && t25.tope && t25.tope.cols <= t25.max && t25.tope.anchoTarjeta >= 85 && t25.una && t25.una.cols === 1 && t25.una.menosDesactivado === true, t25),
      ok("25d) Arrastrar el tirador de tamano pasa al modo manual (0) partiendo del ancho que tenia la tarjeta (+ lo arrastrado), pero un simple toque sin mover NO cambia el modo (antes volvia el hueco en blanco a la derecha)", !t25.error && t25.tirador === true && t25.toque && t25.toque.modo === 6 && t25.arrastre && t25.arrastre.modo === 0 && Math.abs(t25.arrastre.tamano - (t25.arrastre.anchoAntes + 40)) <= 3, t25),
      ok("26a) Asistente de la prueba de impresion: si dice «Sí, ha salido bien» no se cambia nada ni se repite la prueba", !t26.error && t26.a && t26.a.preguntas === 1 && t26.a.reintentos === 0 && t26.a.cfg === false && t26.a.check === false, t26),
      ok("26b) Si dice «No» y la impresion directa ya estaba activada, solo se le dan otros consejos (2 cuadros) y no se cambia nada", !t26.error && t26.b && t26.b.preguntas === 2 && t26.b.reintentos === 0 && t26.b.cfg === true && t26.b.check === true, t26),
      ok("26c) Si dice «No», acepta activarla, se repite la prueba y dice «Sí»: la impresion directa queda activada (en la configuracion y en el interruptor de Opciones)", !t26.error && t26.c && t26.c.preguntas === 3 && t26.c.reintentos === 1 && t26.c.cfg === true && t26.c.check === true, t26),
      ok("26d) Si tras activarla la prueba sigue mal, se vuelve a desactivar (no se deja nada cambiado)", !t26.error && t26.d && t26.d.preguntas === 3 && t26.d.reintentos === 1 && t26.d.cfg === false && t26.d.check === false, t26),
      ok("26e) Si dice «No» pero no quiere activarla (o cierra el cuadro), no cambia nada y no repite la prueba", !t26.error && t26.e && t26.e.preguntas === 2 && t26.e.reintentos === 0 && t26.e.cfg === false && t26.g && t26.g.preguntas === 1 && t26.g.reintentos === 0 && t26.g.cfg === false, t26),
      ok("26f) Si acepta activarla pero la prueba repetida da error, se vuelve a desactivar y no se pregunta mas", !t26.error && t26.f && t26.f.preguntas === 2 && t26.f.reintentos === 1 && t26.f.cfg === false && t26.f.check === false, t26),
      ok("27a) Packs con el servidor agobiado: dos cargas seguidas con error 503 NO dan los packs por inexistentes (antes quedaban deshabilitados hasta reiniciar y «Pack oferta» dejaba de salir en naranja)", !t27.error && t27.hayProducto === true && t27.tras503 && t27.tras503.ready === false && t27.tras503.unsupported === false, t27),
      ok("27b) Cuando el servidor se recupera, la carga se reintenta sola, los packs se reconocen y la tarjeta del pack sale en naranja sin reiniciar", !t27.error && t27.recuperado && t27.recuperado.ready === true && t27.recuperado.esPack === true && t27.recuperado.tileNaranja === true, t27),
      ok("27c) Un cliente que de verdad no tiene la funcion de packs (error 404) sigue dandola por no disponible", !t27.error && t27.cliente404 && t27.cliente404.unsupported === true && t27.cliente404.ready === false, t27),
      ok("28a) Avisos: uno corto dura lo de siempre (2,8 s los normales, 4,5 s los errores) y no cambia por llevar etiquetas HTML; uno largo (el de la impresora, ~150 letras) dura mucho mas (de 9 a 14 s) y nunca mas de 14 s", !t28.error && t28.valores && t28.valores.cortoOk >= 2800 && t28.valores.cortoOk <= 3000 && t28.valores.cortoErr === 4500 && t28.valores.largo >= 9000 && t28.valores.largo <= 14000 && t28.valores.enorme === 14000 && t28.valores.conHtml === t28.valores.cortoOk, t28),
      ok("28b) El aviso largo que sale en pantalla lleva esa duracion en su barra de tiempo", !t28.error && String(t28.enPantalla) === t28.valores.largo + "ms", t28),
      ok("29a) Tras confirmar el cobro, mientras la venta aun «Procesa», el panel se queda abierto SIN cierre automatico y cuenta los segundos avisando de que no hay que volver a cobrar (antes se cerraba solo a los 20 s aunque no hubiera terminado)", !t29.error && t29.a && t29.a.abierto === true && t29.a.esperando === true && t29.a.cierreAuto === false && /Registrando la venta/.test(t29.a.texto) && /no vuelvas a cobrar/.test(t29.a.texto), t29),
      ok("29b) Pasados 15 s sin resultado avisa de que tarda mas de lo normal y manda comprobar en «Tickets» antes de volver a cobrar", !t29.error && t29.b && /tarda más de lo normal/.test(t29.b.texto) && /Tickets/.test(t29.b.texto), t29),
      ok("29c) Cuando llega el numero real del ticket deja de esperar, lo muestra y arranca la cuenta atras de cierre de siempre", !t29.error && t29.c && t29.c.esperando === false && t29.c.cierreAuto === true && t29.c.doc === "S-77" && /Se cerrará en/.test(t29.c.texto) && t29.cerrado && t29.cerrado.abierto === false && t29.cerrado.esperando === false && t29.cerrado.cierreAuto === false, t29),
      ok("29d) Si el resultado llega con el panel ya abierto (venta offline) tambien arranca el cierre automatico; una venta con numero desde el principio lo conserva; y si el resultado no llega nunca (tope), se cierra solo", !t29.error && t29.d && t29.d.esperando === false && t29.d.cierreAuto === true && /Se cerrará en/.test(t29.d.texto) && t29.e && t29.e.abierto === false && t29.e.esperando === false && t29.f && t29.f.esperando === false && t29.f.cierreAuto === true, t29),
      ok("30a) Primer arranque con VARIOS terminales y ninguno guardado: no se entra solo en el primero ni se cae a «demo» (el arranque ensena el menu de terminales para elegir)", !t30.error && t30.sinGuardado && t30.sinGuardado.trasAuto === null && t30.sinGuardado.trasDefaults === null, t30),
      ok("30b) Con un terminal guardado se entra en ese, como siempre (no se vuelve a preguntar); si el guardado ya no existe y hay varios, se pregunta", !t30.error && t30.guardado && t30.guardado.id === "2" && t30.guardadoInexistente && t30.guardadoInexistente.id === null, t30),
      ok("30c) Con UN solo terminal y nada guardado se entra solo en ese (no hay nada que elegir); la regla comun lo confirma", !t30.error && t30.unico && t30.unico.id === "1" && t30.regla && t30.regla.vacio === true && t30.regla.guardado === "2" && t30.regla.ls === "1", t30),
      ok("31a) «Generar division» con el servidor lento: mientras guarda el boton avisa («Dividiendo…») y queda desactivado", !t31.error && t31.durante && t31.durante.desactivado === true && /Dividiendo/.test(t31.durante.texto), t31),
      ok("31b) Pulsarlo varias veces mientras trabaja NO crea partes de mas: quedan exactamente 2 y suman el total del ticket (antes 3 partes que sumaban un 50 % de mas)", !t31.error && t31.partes === 2 && Math.abs((t31.suma || 0) - (t31.total || -1)) <= 0.02, t31),
      ok("31c) Terminada la division el boton vuelve a estar activo", !t31.error && t31.despues && t31.despues.desactivado === false && !/Dividiendo/.test(t31.despues.texto), t31),
      ok("32a) Sin terminal (arranque) una cuenta de Mesas NO se envia al servidor (se queda en la cola, sin peticion) y con terminal si se envia: ya no se guarda con almacen y terminal vacios", !t32.error && t32.sinTerminal && t32.sinTerminal.lanza === true && t32.sinTerminal.marcado === true && t32.sinTerminal.peticiones === 0 && t32.conTerminal && !t32.conTerminal.error && t32.conTerminal.peticiones >= 1, t32),
      ok("32b) Si el servidor dice «mesa ocupada» con una cuenta de OTRA caja o de hace horas, el TPV no se une a ella: guarda la nueva sin guardia y con sus lineas", !t32.error && t32.guardia && t32.guardia.antes === true && t32.guardia.despues === true && t32.vieja && t32.vieja.otraCaja.id === 990004 && t32.vieja.otraCaja.items === 1 && t32.vieja.otraCaja.sinGuardia === true && t32.vieja.horas.id === 990006 && t32.vieja.horas.items === 1 && t32.vieja.horas.sinGuardia === true && t32.vieja.guardados.length === 2, t32),
      ok("33a) El cambio de metodo de pago se niega con un ticket cobrado con VARIOS metodos (tarjeta + transferencia): no crea rectificativa ni ticket nuevo", !t33.error && t33.mixto && /varios métodos/.test(t33.mixto.error || "") && t33.mixto.creados === 0, t33),
      ok("33b) Antes de pedir confirmacion se avisa con un cuadro claro de que el ticket se cobro con varios metodos y por que no se puede (sin llegar a la pregunta de «Atencion»)", !t33.error && t33.aviso && t33.aviso.visible === true && /varios métodos/.test(t33.aviso.texto) && /descuadrados/.test(t33.aviso.texto) && t33.aviso.confirmaciones === 0, t33),
      ok("33c) Con un solo metodo pasa la comprobacion y sigue adelante como siempre; si no se pueden leer los recibos tampoco se reemite a ciegas", !t33.error && t33.unico && !/varios métodos/.test(t33.unico.error || "") && /líneas/.test(t33.unico.error || "") && t33.ilegible && /No se pudo comprobar/.test(t33.ilegible.error || "") && t33.ilegible.creados === 0, t33),
      ok("34a) Guardar la copia local de aparcados ya no reescribe el registro de modos (que crecia sin fin y nadie lee): el registro viejo se borra y tres guardados con 62 pedidos tardan menos de 150 ms (con un registro de 600 KB tardaban ~5 s)", !t34.error && t34.registroAntesKB > 100 && t34.registroDespues === null && t34.registroNoSeToca === true && t34.tresGuardadosMs < 150, t34),
      ok("34b) La lista de pedidos borrados se lee una sola vez por refresco pero sigue al dia: marcar un pedido como borrado se nota al instante y quitarlo tambien", !t34.error && t34.tombAntes === false && t34.tombTras === true && t34.tombPurgado === false, t34),
      ok("35a) La medicion de rendimiento esta cargada y arrancada en el TPV (window.__TPV_PERF__), y ya mide las peticiones reales al servidor por nombre de accion", !t35.error && t35.cargado === true && t35.arrancado === true && Array.isArray(t35.apiClaves) && t35.apiClaves.some((k) => /^tpv:/.test(k)), t35),
      ok("35b) Dos bloqueos reales del hilo de ~1,9 s se anotan como bloqueos de mas de 1 s y la ventana se considera lenta (aviso «perf-lento» con motivo «bloqueos»)", !t35.error && t35.lagMax >= 1500 && t35.lagOver1s >= 2 && Array.isArray(t35.reasons) && t35.reasons.includes("bloqueos") && Array.isArray(t35.eventos) && t35.eventos.includes("perf-lento"), t35),
      ok("35c) Lo que se manda cabe en los limites del canal de eventos (como mucho 10 claves y 240 caracteres en total, que es lo que guarda el servidor: si no, llega cortado)", !t35.error && t35.detailKeys > 0 && t35.detailKeys <= 10 && t35.diagLen > 0 && t35.diagLen <= 150 && t35.detailLen > 0 && t35.detailLen <= 240, t35),
      ok("13b) Ningun boton de la ficha de una mesa libre se sale de su recuadro (antes «Preparar cuentas separadas» se partia en 2 lineas fuera del rectangulo naranja)", !t13.error && (t13.boton || {}).botonesFicha > 0 && Array.isArray((t13.boton || {}).desbordan) && t13.boton.desbordan.length === 0, t13.boton),
      ok("36) El carrito nunca queda estrecho: con 1 producto suelto, precio y cantidad enormes, descuento o nombre largo y cualquier ancho (280 a 520 px y el de por defecto) el carrito mide al menos 280 px y la columna del nombre al menos 90 px (el nombre nunca sale letra a letra en vertical)", !t36.error && Array.isArray(t36.casos) && t36.casos.length === 20 && t36.casos.every((c) => c.cartW >= 280 && c.nameW >= 90 && c.lineas >= 1 && c.lineas <= 6), (t36.casos || []).filter((c) => !(c.cartW >= 280 && c.nameW >= 90 && c.lineas >= 1 && c.lineas <= 6)).concat(t36.error ? [t36.error] : [])),
      ok("Al terminar las mesas de prueba quedan limpias", Array.isArray(out.limpio) && out.limpio.length === 0, out.limpio),
    ]);
    clearTimeout(hard); kill();
    process.exit(verdict.fails ? 1 : 0);
  }
})();
