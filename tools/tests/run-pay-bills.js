// Billetes rapidos del modal de cobro (5/10/20/50 EUR bajo el teclado). TPV real en perfil aislado y SIN red (no toca la
// demo ni ningun servidor): se prepara el estado del modal en memoria y se pulsan los botones de verdad.
const path = require("path");
const os = require("os");
const fs = require("fs");
const { _electron: electron } = require("playwright");

const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let okN = 0, failN = 0;
function check(label, cond, extra) {
  if (cond) { okN++; console.log(`[OK] ${label}`); }
  else { failN++; console.log(`[FAIL] ${label}${extra ? " -- " + extra : ""}`); }
}

(async () => {
  const userData = path.join(os.tmpdir(), `tpvrecipok-paybills-${Date.now()}`);
  const env = {
    ...process.env, TPV_E2E: "1", TPV_MODE: "demo", TPV_E2E_BACKGROUND: "1", TPV_E2E_REQUIRE_ONLINE: "0",
    TPV_E2E_ALLOW_WRITES: "0", TPV_E2E_BASE_URL: "https://127.0.0.1:9/demo/api/3", TPV_E2E_API_KEY: "", TPV_E2E_USER_DATA: userData,
  };
  const app = await electron.launch({ args: [ROOT], cwd: ROOT, env });
  const pid = app.process().pid;
  const kill = () => { try { require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {} };
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kill(); process.exit(1); }, 120000);
  try {
    let win = null;
    const t0 = Date.now();
    while (!win && Date.now() - t0 < 40000) {
      for (const w of app.windows()) { try { if (await w.evaluate(() => !!document.getElementById("payBills"))) { win = w; break; } } catch {} }
      if (!win) await sleep(250);
    }
    if (!win) throw new Error("no se encontro la ventana del TPV");
    await win.waitForFunction(() => typeof payKeyBill === "function" && typeof renderPayMethods === "function", null, { timeout: 30000 });
    await sleep(1500);

    // Estado del modal: efectivo + tarjeta, total 13,50 EUR. Se muestra el modal para poder pulsar de verdad.
    await win.evaluate(() => {
      bindPayKeypadOnce();
      payModalState.formas = [{ codpago: "CONT", descripcion: "Efectivo", imprimir: true }, { codpago: "TARJ", descripcion: "Tarjeta", imprimir: true }];
      payModalState.totalCents = 1350; payModalState.values = {}; payModalState.selectedCodpago = null;
      renderPayMethods();
      payOverlay.classList.remove("hidden");
    });
    const cash = () => win.evaluate(() => document.querySelector('.pay-amount[data-codpago="CONT"]').value);
    const card = () => win.evaluate(() => document.querySelector('.pay-amount[data-codpago="TARJ"]').value);
    const change = () => win.evaluate(() => document.getElementById("payChangeBig").textContent);
    const sel = () => win.evaluate(() => payModalState.selectedCodpago);
    // El teclado de cobro ignora la MISMA tecla repetida en menos de 90 ms (antirrebote, ver bindPayKeypadOnce): con la pagina animada (barra de tiempo de los avisos)
    // los clics seguidos de Playwright podian llegar mas juntos que eso, algo que una persona no puede hacer. Se deja un respiro entre billetes.
    const bill = async (n) => { await win.click(`#payBills [data-k="bill:${n}"]`); await new Promise((r) => setTimeout(r, 130)); };

    const labels = await win.evaluate(() => [...document.querySelectorAll("#payBills .pay-bill")].map((b) => b.textContent.trim()));
    check("Salen los 4 billetes: 5, 10, 20 y 50 €", JSON.stringify(labels) === JSON.stringify(["5 €", "10 €", "20 €", "50 €"]), JSON.stringify(labels));
    check("Los billetes estan dentro del teclado, debajo de la fila del 0", await win.evaluate(() => {
      const bills = document.getElementById("payBills").getBoundingClientRect();
      const zero = document.querySelector('.pay-keypad [data-k="0"]').getBoundingClientRect();
      return bills.top >= zero.bottom - 1 && bills.left >= zero.left - 1;
    }));
    check("Los billetes se ven (no estan ocultos)", await win.evaluate(() => { const r = document.getElementById("payBills").getBoundingClientRect(); return r.width > 50 && r.height > 20; }));

    await bill(20);
    check("20 € -> entregado 20 en efectivo", (await cash()) === "20", await cash());
    check("20 € con total 13,50 -> cambio 6,50", /6,50/.test(await change()), await change());

    if (process.env.PAYBILLS_SHOT) await win.screenshot({ path: process.env.PAYBILLS_SHOT });

    // los billetes SUMAN (el cliente los va dando uno a uno)
    await bill(50);
    check("50 € despues de 20 € SUMA: entregado 70", (await cash()) === "70", await cash());
    check("70 entregados -> cambio 56,50", /56,50/.test(await change()), await change());

    await win.click('.pay-keypad [data-k="clear"]');
    await bill(5); await bill(5);
    check("Dos billetes de 5 -> entregado 10 (suma, no se queda en 5)", (await cash()) === "10", await cash());
    check("10 entregados con total 13,50 -> falta 3,50 (cambio negativo)", /-/.test(await change()) && /3,50/.test(await change()), await change());
    await bill(5);
    check("Un tercer billete de 5 -> 15 y ya cubre el total, cambio 1,50", (await cash()) === "15" && /1,50/.test(await change()) && !/-/.test(await change()), `${await cash()} / ${await change()}`);

    await win.click('.pay-keypad [data-k="clear"]');
    await bill(5); await bill(10); await bill(20);
    check("5 + 10 + 20 -> entregado 35, cambio 21,50", (await cash()) === "35" && /21,50/.test(await change()), `${await cash()} / ${await change()}`);

    // suma sobre un importe tecleado a mano, con decimales, sin errores de coma flotante
    await win.click('.pay-keypad [data-k="clear"]');
    await win.click('.pay-keypad [data-k="0"]');
    await win.evaluate(() => { payModalState.values = { CONT: "0.1" }; renderPayMethods(); });
    await bill(5); await bill(5);
    check("0,10 tecleados + 5 + 5 -> 10.1 (sin 10.100000000000001)", (await cash()) === "10.1", await cash());
    await win.evaluate(() => { payModalState.values = { CONT: "1,5" }; renderPayMethods(); });
    await bill(5);
    check("Un importe con coma (1,5) + 5 -> 6.5", (await cash()) === "6.5", await cash());

    // con la tarjeta seleccionada, el billete va al efectivo y lo selecciona
    await win.evaluate(() => { payModalState.values = {}; renderPayMethods(); });
    await win.evaluate(() => { document.querySelector('.pay-amount[data-codpago="TARJ"]').click(); });
    check("Tarjeta seleccionada", (await sel()) === "TARJ");
    await bill(10);
    check("Con la tarjeta seleccionada, 10 € se pone en el efectivo", (await cash()) === "10", await cash());
    check("... y selecciona la fila de efectivo", (await sel()) === "CONT", await sel());
    check("... sin tocar la tarjeta", (await card()) === "", await card());
    await bill(10);
    check("... y el siguiente billete sigue sumando en el efectivo (20)", (await cash()) === "20", await cash());

    // tarjeta TECLEADA por el cajero (13,50 de total) + billete de 20: la tarjeta ya esta cobrada en el datafono, NO se toca; el efectivo da cambio
    await win.evaluate(() => { payModalState.values = { TARJ: "5" }; payModalState.autoFilled = new Set(); renderPayMethods(); });
    await bill(20);
    check("Tarjeta 5 tecleada + billete de 20: la tarjeta se queda en 5 (no se recorta)", (await card()) === "5", await card());
    check("... y el cambio es 11,50 (20 - lo que falta, 8,50)", /11,50/.test(await change()), await change());

    // ---- cobro mixto de un ticket real: 20,85 EUR, transferencia 10 + efectivo 11 (fallo de 9-dic: la transferencia bajaba a 9,85)
    const setup = (formas) => win.evaluate((f) => {
      payModalState.formas = f; payModalState.totalCents = 2085; payModalState.values = {}; payModalState.autoFilled = new Set(); payModalState.selectedCodpago = null;
      renderPayMethods();
    }, formas);
    const F = [{ codpago: "CONT", descripcion: "Efectivo", imprimir: true }, { codpago: "TRANS", descripcion: "Transferencia bancaria", imprimir: true }, { codpago: "TARJ", descripcion: "Tarjeta", imprimir: true }];
    const val = (c) => win.evaluate((x) => document.querySelector(`.pay-amount[data-codpago="${x}"]`).value, c);
    const typeInto = async (cod, text) => {
      await win.evaluate((x) => document.querySelector(`.pay-amount[data-codpago="${x}"]`).click(), cod);
      for (const ch of text) await win.click(`.pay-keypad [data-k="${ch === "," ? "." : ch}"]`);
    };
    await setup(F);
    await typeInto("TRANS", "10"); await typeInto("CONT", "11");
    check("Transferencia 10 y luego efectivo 11 (ticket 20,85): la transferencia sigue en 10", (await val("TRANS")) === "10", await val("TRANS"));
    check("... y el cambio es 0,15", /0,15/.test(await change()), await change());
    check("... y el reparto es efectivo 10,85 + transferencia 10 (cashDue 1085)", await win.evaluate(() => { const a = computePayAmounts(); return a.cashDueC === 1085 && a.nonCashSumC === 1000; }));

    await setup(F);
    await typeInto("CONT", "11"); await typeInto("TRANS", "10");
    check("Efectivo 11 y luego transferencia 10: la transferencia se queda en 10", (await val("TRANS")) === "10", await val("TRANS"));
    check("... y el cambio es 0,15", /0,15/.test(await change()), await change());

    // Máx en tarjeta y luego efectivo 5: la tarjeta (puesta por la app) baja sola a 15,85 y no hay cambio
    await setup(F);
    await win.evaluate(() => document.querySelector('.pay-amount[data-codpago="TARJ"]').closest(".pay-method-row").querySelector(".pay-max").click());
    check("Máx en tarjeta pone el total (20,85)", /^20[.,]85$/.test(await val("TARJ")), await val("TARJ"));
    await typeInto("CONT", "5");
    check("... y al teclear 5 de efectivo la tarjeta baja sola a 15,85", /^15[.,]85$/.test(await val("TARJ")), await val("TARJ"));
    check("... sin cambio", !/[1-9]/.test((await change()).replace(/[^0-9,]/g, "").replace(/0,00/, "")) || /0,00/.test(await change()), await change());

    // tarjeta tecleada 10,85 + billete rapido de 10: cambio 0
    await setup(F);
    await typeInto("TARJ", "10.85"); await bill(10);
    check("Tarjeta 10,85 tecleada + billete de 10: la tarjeta no se toca", (await val("TARJ")) === "10.85", await val("TARJ"));
    check("... y no hay cambio (10 de efectivo = lo que falta)", await win.evaluate(() => { const a = computePayAmounts(); return a.cashGivenC === 1000 && a.cashDueC === 1000; }));

    // tarjeta sola de 25 en un ticket de 20,85: se limita al total
    await setup(F);
    await typeInto("TARJ", "25");
    check("Tarjeta 25 sola en un ticket de 20,85: se limita a 20,85", /^20[.,]85$/.test(await val("TARJ")), await val("TARJ"));

    // solo efectivo 50: cambio 29,15
    await setup(F);
    await typeInto("CONT", "50");
    check("Solo efectivo 50 en 20,85: cambio 29,15", /29,15/.test(await change()), await change());

    // dos formas no efectivo que juntas pasan del total: se recorta la que se esta editando
    await setup(F);
    await typeInto("TRANS", "15"); await typeInto("TARJ", "10");
    check("Transferencia 15 + tarjeta 10 (25 > 20,85): la tarjeta se recorta a 5,85", /^5[.,]85$/.test(await val("TARJ")), await val("TARJ"));
    check("... y la transferencia sigue en 15", (await val("TRANS")) === "15", await val("TRANS"));

    // Máx en tarjeta (la app) y luego una transferencia tecleada de 10: la tarjeta cede (10,85) y la transferencia se respeta
    await setup(F);
    await win.evaluate(() => document.querySelector('.pay-amount[data-codpago="TARJ"]').closest(".pay-method-row").querySelector(".pay-max").click());
    await typeInto("TRANS", "10");
    check("Máx en tarjeta y luego transferencia 10 tecleada: la transferencia se queda en 10", (await val("TRANS")) === "10", await val("TRANS"));
    check("... y la tarjeta automatica baja a 10,85", /^10[.,]85$/.test(await val("TARJ")), await val("TARJ"));

    // el borrado de la tecla <- tambien deja de considerar automatico el importe
    await setup(F);
    await win.evaluate(() => document.querySelector('.pay-amount[data-codpago="TARJ"]').closest(".pay-method-row").querySelector(".pay-max").click());
    await win.click('.pay-keypad [data-k="back"]');
    check("Tras borrar un digito de un importe de Máx, deja de ser automatico", await win.evaluate(() => !payModalState.autoFilled.has("TARJ")));

    // restaura el modal original (13,50 EUR, efectivo + tarjeta) para los casos siguientes
    await win.evaluate(() => {
      payModalState.formas = [{ codpago: "CONT", descripcion: "Efectivo", imprimir: true }, { codpago: "TARJ", descripcion: "Tarjeta", imprimir: true }];
      payModalState.totalCents = 1350; payModalState.values = {}; payModalState.autoFilled = new Set(); payModalState.selectedCodpago = null;
      renderPayMethods();
    });
    await win.click('.pay-keypad [data-k="clear"]');
    // la tecla C borra y el teclado normal sigue funcionando despues de usar un billete
    await win.click('.pay-keypad [data-k="clear"]');
    check("C borra los importes tras usar billetes", (await cash()) === "" && (await card()) === "");
    await win.click('.pay-keypad [data-k="1"]'); await win.click('.pay-keypad [data-k="2"]');
    check("El teclado numerico sigue escribiendo despues de usar billetes", (await cash()) === "12", await cash());

    // sin ninguna forma de efectivo, los billetes no salen
    await win.evaluate(() => { payModalState.formas = [{ codpago: "TARJ", descripcion: "Tarjeta", imprimir: true }]; payModalState.values = {}; payModalState.selectedCodpago = null; renderPayMethods(); });
    check("Sin forma de pago en efectivo, los billetes se ocultan", await win.evaluate(() => document.getElementById("payBills").classList.contains("hidden") && document.getElementById("payBills").getBoundingClientRect().width === 0));
    await win.evaluate(() => { payKeyBill(20); });
    check("... y aunque se llamara, no escribe nada", (await card()) === "", await card());

    // ticket gratuito (0 €): el teclado entero esta bloqueado, tambien los billetes
    await win.evaluate(() => { payModalState.formas = [{ codpago: "CONT", descripcion: "Efectivo", imprimir: true }]; payModalState.totalCents = 0; renderPayMethods(); document.querySelector(".pay-keypad").classList.add("pay-frozen"); });
    check("Con el cobro bloqueado (ticket a 0 €) los billetes no reciben pulsaciones", await win.evaluate(() => getComputedStyle(document.querySelector(".pay-keypad")).pointerEvents === "none"));
  } catch (e) {
    failN++; console.log("[FAIL] error: " + (e && e.stack || e));
  } finally {
    clearTimeout(hard);
    kill();
    try { fs.rmSync(userData, { recursive: true, force: true }); } catch {}
  }
  console.log(`\nRESULTADO: ${okN} OK, ${failN} FAIL`);
  process.exit(failN ? 1 : 0);
})();
