// run-encargos-cambios-demo.js -- prueba MANUAL (no entra en npm test) de los CAMBIOS hechos en Reciplus sobre un encargo ya recibido:
// nota cambiada fuera (se aplica y avisa), «Entendido», productos/total cambiados fuera, conflicto (los dos cambian la nota) y elegir
// «Fusionar las notas», y que el texto que escribe el TPV en el pedido no cuenta como cambio de Reciplus.
// Solo toca la DEMO (datos marcados «[PRUEBA RECIPLUS]») y al final cancela y borra lo que crea. No factura nada.
// Uso: node tools/tests/run-encargos-absorber-demo.js
process.env.TPV_RUN_BACKGROUND = "1";
const path = require("path"), os = require("os");
const { _electron: electron } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = 0, bad = 0, kill = () => {};
const check = (n, c, x) => { if (c) { ok++; console.log("[OK]  ", n); } else { bad++; console.log("[FAIL]", n, x === undefined ? "" : "-> " + JSON.stringify(x)); } };

(async () => {
  const hard = setTimeout(() => { console.log("HARD TIMEOUT"); kill(); process.exit(1); }, 240000);
  try {
    const store = require("./test-store");
    if (!store.IS_DEMO) throw new Error("Esta prueba solo corre sobre la demo.");
    const env = { ...process.env, TPV_MULTI_INSTANCE: "1", TPV_USER_DATA: path.join(os.tmpdir(), store.P1), TPV_TEST_LABEL: "A" };
    delete env.TPV_E2E; delete env.TPV_E2E_USER_DATA; delete env.TPV_MODE;
    const app = await electron.launch({ args: [ROOT], cwd: ROOT, env });
    const pid = app.process().pid;
    kill = () => { try { require("child_process").execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch {} };
    let win = null; const t0 = Date.now();
    while (!win && Date.now() - t0 < 60000) {
      for (const w of app.windows()) { try { if (!w.url().includes("index.html")) continue; if (await w.evaluate(() => !!document.getElementById("cashHeaderBtn"))) { win = w; break; } } catch {} }
      if (!win) await sleep(500);
    }
    if (!win) throw new Error("sin ventana");
    await win.waitForFunction(() => typeof currentTerminal !== "undefined" && !!currentTerminal && !!window.TPV_ENCARGOS && typeof products !== "undefined" && products.length > 0, null, { timeout: 90000 });
    await sleep(2500);

    const r = await win.evaluate(async () => {
      const E = window.TPV_ENCARGOS;
      const out = {};
      const TAG = "[PRUEBA RECIPLUS]";
      const stamp = Date.now().toString(36).toUpperCase();
      const unwrap = (d) => (Array.isArray(d) ? d : Array.isArray(d?.data) ? d.data : d?.data ? [d.data] : d ? [d] : []);
      const dd = (n) => String(n).padStart(2, "0");
      const today = () => `${dd(new Date().getDate())}-${dd(new Date().getMonth() + 1)}-${new Date().getFullYear()}`;
      const runImport = async () => { const x = await E.call("import-customer-orders", { method: "POST", body: { terminalId: String(currentTerminal.id) }, timeoutMs: 90000 }); return { ok: x.ok, status: x.status, d: x.json?.data }; };
      const getOrder = async (id) => ((await E.call("list-customer-orders", { query: { status: "pendiente", withLines: "1", limit: "500" } })).json?.data || []).find((x) => x.id === id || x.fsIdpedido === String(id));
      out.imp0 = await runImport();
      const picks = products.filter((p) => String(p.referencia || "").trim() && Number(p.price ?? p.grossPrice ?? 1) > 0 && !(p.variants && p.variants.length)).slice(0, 2);
      const lineas = buildFsLinesFromCart(picks.map((p, i) => buildCartLine(p, i + 1)));
      const c = await apiWrite("crearPedidoCliente", "POST", { codcliente: String(currentTerminal.codcliente || "1"), codserie: "S", numero2: `RKTEST-CH-${stamp}`, observaciones: `${TAG} nota original`, fecha: today(), codalmacen: String(currentTerminal.codalmacen || ""), lineas: JSON.stringify(lineas) }, { timeoutMs: 60000 });
      const d = c?.doc || c?.data; out.A = { idpedido: String(d?.idpedido || ""), total: Number(d?.total) };
      out.imp1 = await runImport();
      let o = await getOrder(out.A.idpedido);
      out.nota0 = o?.notes; out.ver0 = o?.version;
      // 1) Reciplus cambia la nota; el TPV no ha tocado nada -> la pasada de un solo encargo la aplica y avisa
      await apiWrite(`pedidoclientes/${encodeURIComponent(out.A.idpedido)}`, "PUT", { observaciones: `${TAG} nota cambiada en Reciplus` });
      const batch = await runImport(); // la pasada de todos los encargos (la de cada 5 minutos)
      out.batch = batch.d;
      o = await getOrder(out.A.idpedido);
      const p1 = { changed: (batch.d?.changed || []).includes(`RK-${out.A.idpedido}`) };
      out.p1 = { changed: p1?.changed, conflict: p1?.conflict, notes: o?.notes, notice: o?.extNotice, ver: o?.version };
      out.html1 = E.extNoticeHtml(o);
      const listed = await getOrder(out.A.idpedido); out.inList = !!listed?.extNotice;
      const p1b = await E.pullOrder(o.id); out.p1b = { changed: p1b?.changed, ver: p1b?.order?.version };
      // 2) «Entendido» borra el aviso
      E.detail.order = o; // la ficha que usa resolveNotice
      await E.resolveNotice("ack");
      o = await getOrder(out.A.idpedido); out.afterAck = o?.extNotice || null;
      // 3) el TPV escribe SU texto en el pedido (empieza por ENCARGO): no cuenta como cambio de Reciplus
      await E.syncFsObservaciones(o);
      const p2 = await E.pullOrder(o.id); out.p2 = { changed: p2?.changed, conflict: p2?.conflict, notes: p2?.order?.notes };
      o = p2.order;
      // 4) el TPV cambia la nota y Reciplus tambien -> conflicto
      const up = await E.postWithRetry("update-customer-order", { orderId: o.id, expectedVersion: o.version, customerName: o.customerName, customerPhone: o.customerPhone, notes: `${TAG} nota del TPV`, pickupAt: o.pickupAt, userName: "Prueba", terminalId: String(currentTerminal.id), sessionId: "prueba-cambios" });
      out.up = { ok: up.ok, status: up.status, err: up.json?.error };
      await apiWrite(`pedidoclientes/${encodeURIComponent(out.A.idpedido)}`, "PUT", { observaciones: `${TAG} otra nota de Reciplus` });
      const p3 = await E.pullOrder(o.id);
      o = p3?.order;
      out.p3 = { conflict: p3?.conflict, notes: o?.notes, conf: o?.extNotice?.conflicts };
      out.html3 = E.extNoticeHtml(o);
      // 5) fusionar las notas
      E.detail.order = o;
      await E.resolveNotice("merge");
      await new Promise((r) => setTimeout(r, 3500)); // la escritura en FS tras elegir va en segundo plano
      o = await getOrder(out.A.idpedido);
      out.merged = { notes: o?.notes, notice: o?.extNotice || null };
      const fsA = unwrap(await apiRead(`pedidoclientes/${encodeURIComponent(out.A.idpedido)}`))[0] || {};
      out.fsObs = String(fsA.observaciones || "");
      // (el cambio de productos/total no se puede simular por la API: FS no recalcula el total al tocar una linea; lo cubre la prueba PHP)
      // 7) edicion de datos mientras Reciplus cambia, con un pedido nuevo (A2): (a) cosas distintas -> se unen sin preguntar; (b) la misma nota -> pregunta
      const sleep2 = (ms) => new Promise((r) => setTimeout(r, ms));
      const c2 = await apiWrite("crearPedidoCliente", "POST", { codcliente: String(currentTerminal.codcliente || "1"), codserie: "S", numero2: `RKTEST-ED-${stamp}`, observaciones: `${TAG} nota A2`, fecha: today(), codalmacen: String(currentTerminal.codalmacen || ""), lineas: JSON.stringify(lineas) }, { timeoutMs: 60000 });
      out.A2 = String((c2?.doc || c2?.data)?.idpedido || "");
      await runImport();
      let o2 = await getOrder(out.A2);
      const reload = async () => (await E.call("get-customer-order", { query: { orderId: String(o2.id) } })).json.data;
      o2 = await reload(); E.detail.order = o2;
      await E.openDataEditor();
      document.getElementById("encName").value = "Nombre cambiado en TPV";
      await apiWrite(`pedidoclientes/${encodeURIComponent(out.A2)}`, "PUT", { observaciones: `${TAG} nota B de Reciplus` });
      await E.saveDataEdit();
      o2 = await reload();
      out.edA = { name: o2.customerName, notes: o2.notes, notice: o2.extNotice || null, modal: !document.getElementById("msgOverlay").classList.contains("hidden") };
      E.detail.order = o2;
      await E.openDataEditor();
      document.getElementById("encNotes").value = `${TAG} nota C del TPV`;
      await sleep2(2500); // la escritura en FS de la edicion anterior va en segundo plano: que acabe antes de cambiar la nota fuera
      await apiWrite(`pedidoclientes/${encodeURIComponent(out.A2)}`, "PUT", { observaciones: `${TAG} nota C de Reciplus` });
      const pSave = E.saveDataEdit();
      let t0m = Date.now(); while (document.getElementById("msgOverlay").classList.contains("hidden") && Date.now() - t0m < 15000) await sleep2(200);
      out.edBModal = { visible: !document.getElementById("msgOverlay").classList.contains("hidden"), text: document.getElementById("msgText")?.textContent || "", mid: document.getElementById("msgMidBtn")?.textContent, ok: document.getElementById("msgOkBtn")?.textContent, cancel: document.getElementById("msgCancelBtn")?.textContent };
      document.getElementById("msgMidBtn").click();
      await pSave; await sleep2(1500);
      o2 = await reload();
      out.edB = { notes: o2.notes, notice: o2.extNotice || null };
      E.detail.order = o2;
      await E.postWithRetry("cancel-customer-order", { orderId: o2.id, expectedVersion: o2.version, refunds: [], cajaId: "", userName: "Prueba", terminalId: String(currentTerminal.id), sessionId: "prueba-cambios" });
      try { await apiWrite(`pedidoclientes/${encodeURIComponent(out.A2)}`, "DELETE", null); } catch {}
      // limpieza: cancelar el encargo y borrar el pedido de FS
      E.detail.order = o;
      const cn = await E.postWithRetry("cancel-customer-order", { orderId: o.id, expectedVersion: o.version, refunds: [], cajaId: "", userName: "Prueba", terminalId: String(currentTerminal.id), sessionId: "prueba-cambios" });
      out.cancel = cn.ok;
      try { await apiWrite(`pedidoclientes/${encodeURIComponent(out.A.idpedido)}`, "DELETE", null); } catch {}
      return out;
    });
    console.log(JSON.stringify(r, null, 1));
    check("pasada general: aplica la nota cambiada en Reciplus y deja aviso", r.p1?.changed && /cambiada en Reciplus/.test(r.p1.notes || "") && (r.p1.notice?.changes || []).some((x) => x.f === "note"), r.p1);
    check("la ficha pinta el aviso con el boton Entendido y la lista lo marca", /Reciplus cambió la nota/.test(r.html1 || "") && /data-notice-choice="ack"/.test(r.html1 || "") && r.inList, { h: r.html1, l: r.inList });
    check("repetir la pasada no cambia nada", r.p1b && !r.p1b.changed, r.p1b);
    check("Entendido borra el aviso", r.afterAck === null, r.afterAck);
    check("lo que el TPV escribe en el pedido de FS no cuenta como cambio de Reciplus", r.p2 && !r.p2.changed && !r.p2.conflict, r.p2);
    check("TPV y Reciplus cambian la nota: conflicto con las dos versiones y 3 botones", r.up?.ok && r.p3?.conflict && /nota del TPV/.test(r.p3.conf?.[0]?.tpv || "") && /otra nota de Reciplus/.test(r.p3.conf?.[0]?.reciplus || "") && /data-notice-choice="merge"/.test(r.html3 || ""), { p3: r.p3, up: r.up });
    check("fusionar: «Reciplus - TPV» y el pedido de FS se actualiza con eso", /otra nota de Reciplus.* - .*nota del TPV/.test(r.merged?.notes || "") && r.merged.notice === null && /otra nota de Reciplus.* - .*nota del TPV/.test(r.fsObs), r);
    check("editar datos mientras Reciplus cambia OTRA cosa: se unen sin preguntar", r.edA?.name === "Nombre cambiado en TPV" && /nota B de Reciplus/.test(r.edA.notes || "") && !r.edA.modal && !r.edA.notice?.conflicts?.length, r.edA);
    check("editar la misma nota que cambia Reciplus: pregunta con 3 opciones y fusiona", r.edBModal?.visible && /se cambió lo mismo/.test(r.edBModal.text + "") && r.edBModal.mid === "Fusionar las notas" && /nota C de Reciplus.* - .*nota C del TPV/.test(r.edB?.notes || "") && !r.edB.notice, { m: r.edBModal, b: r.edB });
    check("limpieza: encargo cancelado", r.cancel, r.cancel);
  } catch (e) { bad++; console.log("[FAIL] excepcion:", e && e.message); }
  finally { clearTimeout(hard); kill(); console.log(`\nRESULTADO: ${ok} OK, ${bad} FAIL`); process.exit(bad ? 1 : 0); }
})();
