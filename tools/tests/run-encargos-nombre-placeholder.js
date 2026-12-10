// run-encargos-nombre-placeholder.js -- en un encargo NUEVO el cliente del carrito sale de fondo (placeholder) en Nombre y Telefono, sin escribirlo:
// vacio se usa ese, lo escrito manda, y con el cliente generico el nombre sigue siendo obligatorio. Servidor FALSO en la pagina (fetch simulado).
// Uso: node tools/tests/run-encargos-nombre-placeholder.js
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
      TPV_E2E_USER_DATA: path.join(os.tmpdir(), `tpvrecipok-encplace-${Date.now()}`),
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

    await win.evaluate(async () => {
      const realFetch = window.fetch.bind(window);
      window.fetch = async (url, init) => {
        const u = String(url);
        if (!/action=[a-z-]*customer-order/.test(u)) return realFetch(url, init);
        return new Response(JSON.stringify({ ok: true, byTerminal: false, data: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
      };
      const CS = window.CUSTOMER_SELECTOR;
      const maria = { codcliente: "777", nombre: "María Pérez", telefono1: "600111222" };
      window.__sel = maria;
      CS.getSelectedCustomer = () => window.__sel;
      CS.getSelectedCustomerCodcliente = () => String(window.__sel.codcliente);
      CS.listCustomers = () => [maria, { codcliente: "1", nombre: "Ventas tickets" }];
      await window.TPV_CFG.set("ui.encargosEnabled", true);
      await window.TPV_ENCARGOS.loadEnabled();
      window.TPV_ENCARGOS.init(); // enlaza los botones del asistente (en la app real lo hace el arranque; es idempotente)
      for (let i = 0; i < 60 && !(Array.isArray(products) && products.length); i++) await new Promise((r) => setTimeout(r, 500));
      const p = products.find((x) => Number(x.price) > 0 && !x.variants);
      addToCart(p);
      TPV_STATE.offline = false;
      renderCart();
    });
    const state = () => win.evaluate(() => ({
      open: !document.getElementById("encargoWizardOverlay").classList.contains("hidden"),
      nameVal: document.getElementById("encName").value, namePh: document.getElementById("encName").placeholder,
      phoneVal: document.getElementById("encPhone").value, phonePh: document.getElementById("encPhone").placeholder,
      useBtn: !document.getElementById("encUseNameBtn").classList.contains("hidden"),
      err: document.getElementById("encWizError")?.textContent || "",
      p2: document.getElementById("encP2Name").textContent,
      page2: !document.getElementById("encPage2").classList.contains("hidden"),
    }));
    const close = () => win.evaluate(() => document.getElementById("encWizCloseBtn").click()).then(() => win.waitForTimeout(400));
    const next = () => win.evaluate(() => { document.getElementById("encDayChips")?.querySelector('[data-day="tomorrow"]')?.click(); document.getElementById("encNextBtn").click(); }).then(() => win.waitForTimeout(500));

    for (let i = 0; i < 10; i++) { // espera a que el carrito tenga lineas visibles (el pintado del carrito es asincrono)
      if (await win.evaluate(() => typeof hasVisibleCartLines === "function" && hasVisibleCartLines() && !TPV_STATE.offline)) break;
      await win.waitForTimeout(500);
    }
    await win.evaluate(() => window.TPV_ENCARGOS.openWizard());
    await win.waitForTimeout(1500);
    if (0) console.log("DIAG", JSON.stringify(await win.evaluate(() => ({ toasts: [...document.querySelectorAll("#toastContainer .toast")].map((t) => t.textContent.replace(/\\s+/g, " ").trim()), msg: document.getElementById("msgOverlay") && !document.getElementById("msgOverlay").classList.contains("hidden") ? document.getElementById("msgTitle").textContent + " / " + document.getElementById("msgBody")?.textContent : "", cash: !!window.cashSession?.open, off: typeof TPV_STATE !== "undefined" && TPV_STATE.offline, cartN: cart.length }))));
    if (process.env.ENC_SHOT) await win.screenshot({ path: process.env.ENC_SHOT });
    let st = await state();
    check("con un cliente en el carrito, el asistente se abre", st.open, st);
    check("su nombre y telefono salen de fondo (placeholder) y las casillas estan vacias", st.nameVal === "" && st.namePh === "María Pérez" && st.phoneVal === "" && st.phonePh === "600111222", st);
    check("no sale el boton «Usar … como nombre» (ya esta de fondo)", !st.useBtn, st);
    await next();
    st = await state();
    check("dejar Nombre vacio vale: usa el del cliente del carrito (paso 2 enseña «María Pérez»)", st.page2 && st.p2 === "María Pérez", st);
    await close();

    // lo escrito manda
    await win.evaluate(() => window.TPV_ENCARGOS.openWizard());
    await win.waitForTimeout(1000);
    await win.evaluate(() => { document.getElementById("encName").value = "Otra Persona"; document.getElementById("encName").dispatchEvent(new Event("input")); });
    await next();
    st = await state();
    check("si se escribe un nombre, manda el escrito", st.page2 && st.p2 === "Otra Persona", st);
    await close();

    // cambiar el cliente SIN salir del asistente
    await win.evaluate(() => window.TPV_ENCARGOS.openWizard());
    await win.waitForTimeout(1000);
    const cs = () => win.evaluate(() => ({
      btn: !document.getElementById("encChangeCustomerBtn").classList.contains("hidden"),
      cust: document.getElementById("encCustomer").textContent,
      namePh: document.getElementById("encName").placeholder, phonePh: document.getElementById("encPhone").placeholder,
      total: document.getElementById("encSumTotal").textContent,
    }));
    let c0 = await cs();
    check("el asistente trae el boton «Cambiar cliente» y el cliente actual", c0.btn && c0.cust === "María Pérez", c0);
    await win.evaluate(() => {
      window.CUSTOMER_SELECTOR.open = () => { // simula elegir otro cliente en el listado
        window.__sel = { codcliente: "888", nombre: "Pedro Gómez", telefono1: "611222333" };
        window.CUSTOMER_SELECTOR.listCustomers = () => [{ codcliente: "777", nombre: "María Pérez", telefono1: "600111222" }, window.__sel, { codcliente: "1", nombre: "Ventas tickets" }];
        window.CUSTOMER_SELECTOR._emitChange();
      };
      document.getElementById("encChangeCustomerBtn").click();
    });
    await win.waitForTimeout(700);
    c0 = await cs();
    check("al elegir otro cliente cambia el de la factura y el nombre/telefono de fondo, sin cerrar el asistente", c0.cust === "Pedro Gómez" && c0.namePh === "Pedro Gómez" && c0.phonePh === "611222333", c0);
    await next();
    st = await state();
    check("...y dejar Nombre vacio usa el del NUEVO cliente", st.page2 && st.p2 === "Pedro Gómez", st);
    await close();

    // fecha de recogida: la casilla esta siempre a la vista; Hoy / Mañana la rellenan; sin boton «Otro dia»
    await win.evaluate(() => { window.__sel = { codcliente: "777", nombre: "María Pérez", telefono1: "600111222" }; window.TPV_ENCARGOS.openWizard(); });
    await win.waitForTimeout(1200);
    const dk = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
    const day = () => win.evaluate(() => {
      const i = document.getElementById("encDayInput"), r = i.getBoundingClientRect();
      return { val: i.value, visible: r.width > 50 && r.height > 10 && !i.classList.contains("hidden"), on: [...document.querySelectorAll("#encDayChips button.is-on")].map((b) => b.dataset.day).join(","), custom: !!document.getElementById("encDayCustomBtn") };
    });
    let dy = await day();
    check("la casilla de fecha esta visible, con la fecha de hoy y «Hoy» marcado; no hay «Otro dia»", dy.visible && dy.val === dk(0) && dy.on === "today" && !dy.custom, dy);
    await win.evaluate(() => document.querySelector('#encDayChips button[data-day="tomorrow"]').click());
    await win.waitForTimeout(300);
    dy = await day();
    check("pulsar «Mañana» pone la fecha de mañana en la casilla", dy.val === dk(1) && dy.on === "tomorrow", dy);
    await win.evaluate((v) => { const i = document.getElementById("encDayInput"); i.value = v; i.dispatchEvent(new Event("change", { bubbles: true })); }, dk(5));
    await win.waitForTimeout(300);
    dy = await day();
    check("elegir otra fecha en la casilla la mantiene y apaga Hoy y Mañana", dy.val === dk(5) && dy.on === "", dy);
    await win.evaluate((v) => { const i = document.getElementById("encDayInput"); i.value = v; i.dispatchEvent(new Event("change", { bubbles: true })); }, dk(1));
    await win.waitForTimeout(300);
    dy = await day();
    check("escribir la fecha de mañana en la casilla marca el boton «Mañana»", dy.val === dk(1) && dy.on === "tomorrow", dy);
    await win.evaluate((v) => { const i = document.getElementById("encDayInput"); i.value = v; i.dispatchEvent(new Event("change", { bubbles: true })); }, dk(-3));
    await win.waitForTimeout(300);
    dy = await day();
    check("una fecha que ya paso se rechaza (vuelve a la anterior)", dy.val === dk(1), dy);
    await close();

    // cliente generico (sin nombre util): sigue siendo obligatorio
    await win.evaluate(() => { window.__sel = { codcliente: "1", nombre: "Ventas tickets" }; });
    await win.evaluate(() => window.TPV_ENCARGOS.openWizard());
    await win.waitForTimeout(1000);
    st = await state();
    check("con el cliente generico no hay nombre de fondo", st.namePh === "" && st.nameVal === "", st);
    await next();
    st = await state();
    check("...y el nombre sigue siendo obligatorio (no pasa al paso 2)", !st.page2, st);
    await close();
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
