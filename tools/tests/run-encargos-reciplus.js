// run-encargos-reciplus.js -- «Recibir de Reciplus» en la lista de Encargos: el boton solo sale si el servidor lo activa (importEnabled), llama a
// import-customer-orders, cuenta lo recibido/cancelado/por atender, los encargos importados (codigo RK-...) llevan la etiqueta «Reciplus» y el
// carrito de un encargo importado se reconstruye por referencia cuando la linea no trae producto. Servidor FALSO en la pagina.
// Uso: node tools/tests/run-encargos-reciplus.js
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
      TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-encreciplus-${Date.now()}`),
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
    await win.waitForFunction(() => !!window.TPV_ENCARGOS && !!window.TPV_CFG && typeof products !== "undefined" && products.length > 0, null, { timeout: 60000 });

    await win.evaluate(async () => {
      const dk = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
      const mk = (id, code, name) => ({ id, orderCode: code, orderLabel: "", dayKey: dk(0), dayNo: id, sortPos: id, pickPos: 0, status: "pendiente", customerName: name, customerPhone: "600000000", notes: "",
        pickupAt: dk(1) + " 10:00", total: 10, collected: 0, pending: 10, lines: [{ name: "Tarta", qty: 1, total: 10 }], version: 1, codcliente: "1" });
      window.__fake = {
        enabled: false, importCalls: 0, toasts: [],
        rows: [mk(1, "ENC-1-AAA", "Cliente del TPV")],
        // respuestas que dara la siguiente llamada a import-customer-orders
        next: { imported: [], cancelled: [], attention: [], warnings: [], skipped: 0, baselineSet: false, error: "" },
      };
      window.__mk = mk;
      const realFetch = window.fetch.bind(window);
      window.fetch = async (url, init) => {
        const u = String(url);
        const m = u.match(/[?&]action=([a-z-]+)/);
        if (!m || !/customer-order/.test(m[1])) return realFetch(url, init);
        const F = window.__fake;
        if (m[1] === "import-customer-orders") {
          F.importCalls++;
          const d = F.next;
          (d.imported || []).forEach((c, i) => F.rows.push(window.__mk(100 + F.importCalls * 10 + i, c, "Cliente de Reciplus")));
          return new Response(JSON.stringify({ ok: true, byTerminal: false, data: d }), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        return new Response(JSON.stringify({ ok: true, byTerminal: false, importEnabled: F.enabled, data: F.rows }), { status: 200, headers: { "Content-Type": "application/json" } });
      };
      const realToast = window.toast;
      window.toast = (message, type, title) => { window.__fake.toasts.push(String(message)); return realToast(message, type, title); };
      try { TPV_STATE.offline = false; } catch {}
      await window.TPV_CFG.set("ui.encargosEnabled", true);
      await window.TPV_ENCARGOS.loadEnabled();
      window.TPV_ENCARGOS.init();
    });
    const vis = (id) => win.evaluate((i) => { const e = document.getElementById(i); return !!e && !e.classList.contains("hidden") && e.getBoundingClientRect().width > 0; }, id);
    const ids = () => win.evaluate(() => [...document.querySelectorAll("#encListBody .enc-item")].map((e) => e.dataset.id).join(","));
    const expand = async () => { for (let i = 0; i < 12; i++) { const n = await win.evaluate(() => { const g = document.querySelector('#encListBody .enc-group.is-toggle[data-open="0"]'); if (g) g.click(); return !!g; }); if (!n) break; await win.waitForTimeout(150); } };
    const lastToast = () => win.evaluate(() => window.__fake.toasts.at(-1) || "");
    const toastCount = () => win.evaluate(() => window.__fake.toasts.length);
    const reload = async () => { await win.evaluate(() => window.TPV_ENCARGOS.openList()); for (let i = 0; i < 40 && !(await ids()); i++) await win.waitForTimeout(300); await expand(); };

    // 1) servidor sin la funcion: no hay boton
    await reload();
    check("sin importEnabled el boton «Recibir de Reciplus» no sale", !(await vis("encListImportBtn")));
    check("un encargo del TPV no lleva la etiqueta «Reciplus»", (await win.evaluate(() => document.querySelectorAll("#encListBody .is-reciplus").length)) === 0);

    // 2) activado: el boton sale
    await win.evaluate(() => { window.__fake.enabled = true; });
    await reload();
    check("con importEnabled el boton sale", await vis("encListImportBtn"));

    // 3) primera vez: linea base
    await win.evaluate(() => { window.__fake.next = { imported: [], cancelled: [], attention: [], warnings: [], skipped: 0, baselineSet: true, baseline: 5, error: "" }; });
    await win.evaluate(() => document.getElementById("encListImportBtn").click());
    await win.waitForTimeout(600);
    check("primera pasada: avisa de que desde ahora se recibiran los nuevos", /a partir de ahora/.test(await lastToast()), await lastToast());

    // 4) nada nuevo
    await win.evaluate(() => { window.__fake.next = { imported: [], cancelled: [], attention: [], warnings: [], skipped: 2, baselineSet: false, error: "" }; });
    await win.evaluate(() => document.getElementById("encListImportBtn").click());
    await win.waitForTimeout(600);
    check("sin novedades: «No hay pedidos nuevos de Reciplus.»", /No hay pedidos nuevos/.test(await lastToast()), await lastToast());

    // 5) llegan 2 encargos: avisa, recarga la lista y salen con la etiqueta
    await win.evaluate(() => { window.__fake.next = { imported: ["RK-501", "RK-502"], cancelled: [], attention: [], warnings: [], skipped: 0, baselineSet: false, error: "" }; });
    await win.evaluate(() => document.getElementById("encListImportBtn").click());
    for (let i = 0; i < 30 && (await ids()).split(",").length < 3; i++) await win.waitForTimeout(300);
    await expand();
    check("llegan 2: el aviso lo dice", /2 encargos nuevos de Reciplus/.test(await lastToast()), await lastToast());
    check("la lista se recarga con los 3 encargos", (await ids()).split(",").length === 3, await ids());
    check("los importados llevan la etiqueta «Reciplus» (2) y el del TPV no", (await win.evaluate(() => document.querySelectorAll("#encListBody .enc-item-route.is-reciplus").length)) === 2);
    check("el boton vuelve a decir «Recibir de Reciplus» al terminar", /Recibir de Reciplus/.test(await win.evaluate(() => document.getElementById("encListImportBtn").textContent)));

    // 6) cancelado desde fuera
    await win.evaluate(() => { window.__fake.next = { imported: [], cancelled: ["RK-501"], attention: [], warnings: [], skipped: 0, baselineSet: false, error: "" }; });
    await win.evaluate(() => document.getElementById("encListImportBtn").click());
    await win.waitForTimeout(600);
    check("cancelado desde Reciplus: lo avisa", /1 cancelado desde Reciplus/.test(await lastToast()), await lastToast());

    // 7) con dinero cobrado: se pide atencion (cuadro)
    await win.evaluate(() => { window.__fake.next = { imported: [], cancelled: [], attention: ["RK-502: cancelado fuera pero tiene dinero cobrado (devuelvelo desde el TPV)"], warnings: [], skipped: 0, baselineSet: false, error: "" }; });
    await win.evaluate(() => document.getElementById("encListImportBtn").click());
    await win.waitForTimeout(700);
    const modal = await win.evaluate(() => (document.getElementById("msgText")?.textContent || ""));
    check("cancelado con dinero cobrado: un cuadro dice que se devuelva desde el TPV", /RK-502/.test(modal) && /dinero cobrado/.test(modal), modal);
    await win.evaluate(() => document.getElementById("msgOkBtn")?.click());

    // 8) otro terminal esta recibiendo / error de FacturaScripts
    await win.evaluate(() => { window.__fake.next = { imported: [], cancelled: [], attention: [], warnings: [], skipped: 0, baselineSet: false, error: "busy" }; });
    await win.evaluate(() => document.getElementById("encListImportBtn").click());
    await win.waitForTimeout(600);
    check("otro terminal recibiendo: mensaje amable", /Otro terminal/.test(await lastToast()), await lastToast());

    // 9) pasada automatica (silenciosa): sin novedades no dice nada; con novedades avisa
    await win.evaluate(() => { window.__fake.next = { imported: [], cancelled: [], attention: [], warnings: [], skipped: 0, baselineSet: false, error: "" }; });
    const n0 = await toastCount();
    await win.evaluate(() => window.TPV_ENCARGOS.importFromReciplus({ silent: true }));
    check("pasada automatica sin novedades: no saca ningun aviso", (await toastCount()) === n0);
    await win.evaluate(() => { window.__fake.next = { imported: ["RK-600"], cancelled: [], attention: [], warnings: [], skipped: 0, baselineSet: false, error: "" }; });
    await win.evaluate(() => window.TPV_ENCARGOS.importFromReciplus({ silent: true }));
    await win.waitForTimeout(300);
    check("pasada automatica con novedades: avisa", /1 encargo nuevo de Reciplus/.test(await lastToast()), await lastToast());

    // 10) carrito de un encargo importado con la linea solo con referencia (sin producto)
    const cart = await win.evaluate(() => {
      // producto de prueba con referencia (el catalogo del modo de pruebas no siempre la trae)
      const fake = { id: 987654, name: "Producto RK", price: 5, category: "", referencia: "RKREF-1", taxRate: 10 };
      products.push(fake);
      try {
        const order = { lines: [{ name: "Producto RK", idproducto: 0, referencia: "RKREF-1", qty: 2, unit: 5, total: 10 }] };
        const c = window.TPV_ENCARGOS.buildCartFromOrder(order);
        return { n: c.length, qty: c[0]?.qty, ref: c[0]?.referencia, want: "RKREF-1" };
      } catch (e) { return { error: String(e?.message || e) }; }
      finally { products.splice(products.indexOf(fake), 1); }
    });
    check("carrito: una linea sin producto se encuentra por su referencia", cart.n === 1 && cart.qty === 2 && cart.ref === cart.want, cart);
  } catch (e) {
    bad++; console.log("[FAIL] excepcion:", e && e.message);
  } finally {
    clearTimeout(hard);
    await Promise.race([app.close().catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
    try { require("child_process").execSync(`taskkill /PID ${app.process().pid} /T /F`, { stdio: "ignore" }); } catch {}
    console.log(`\nRESULTADO: ${ok} OK, ${bad} FAIL`);
    process.exit(bad ? 1 : 0);
  }
})();
