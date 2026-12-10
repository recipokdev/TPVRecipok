// run-cobro-checks.js -- comprobaciones del cobro (evaluateCobroTotals en renderer.js): total del TPV vs total de la factura de FacturaScripts,
// cambio coherente con lo entregado y pagos que suman el total. Extrae la funcion del renderer y la prueba con casos reales (1 centimo de
// diferencia con productos al peso, cambio mal calculado, pagos que no suman, pago mixto). Sin app, sin red.
const fs = require("fs");
const path = require("path");

let ok = 0, bad = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log(`[OK]   ${name}`); }
  else { bad++; console.log(`[FAIL] ${name}${extra !== undefined ? " -> " + JSON.stringify(extra) : ""}`); }
}

const src = fs.readFileSync(path.join(__dirname, "..", "..", "renderer.js"), "utf8");
const a = src.indexOf("// EVALUAR_COBRO_INICIO");
const b = src.indexOf("// EVALUAR_COBRO_FIN");
check("la funcion esta marcada en renderer.js", a > 0 && b > a);
const isCashPago = ({ codpago, descripcion }) => /^(CONT|EFECTIVO)$/i.test(String(codpago || "")) || /efectivo|contado/i.test(String(descripcion || ""));
const evaluateCobroTotals = new Function("isCashPago", src.slice(a, b) + "\nreturn evaluateCobroTotals;")(isCashPago);
const codes = (r) => r.map((x) => x.code).join(",");

let r = evaluateCobroTotals({ totalCart: 28.55, facturaTotalFS: 28.55, pagos: [{ codpago: "CONT", importe: 28.55, entregado: 30 }], cambio: 1.45 });
check("todo cuadra: sin avisos", r.length === 0, r);

r = evaluateCobroTotals({ totalCart: 18.22, facturaTotalFS: 18.21, pagos: [{ codpago: "CONT", importe: 18.22, entregado: 20 }], cambio: 1.78 });
check("la factura sale 1 centimo menos que el TPV (producto al peso): avisa solo del total", codes(r) === "total-fs-distinto" && r[0].diffC === -1, r);

r = evaluateCobroTotals({ totalCart: 5.69, facturaTotalFS: 5.7, pagos: [{ codpago: "TARJETA", importe: 5.69, entregado: 5.69 }], cambio: 0 });
check("1 centimo mas en la factura, pago con tarjeta: avisa del total y no del cambio", codes(r) === "total-fs-distinto" && r[0].diffC === 1, r);

r = evaluateCobroTotals({ totalCart: 28.55, facturaTotalFS: 28.55, pagos: [{ codpago: "CONT", importe: 28.55, entregado: 30 }], cambio: 1.46 });
check("billete de 30 a 28,55 con cambio 1,46: cambio incoherente", codes(r) === "cambio-incoherente" && r[0].expectedChangeC === 145 && r[0].changeC === 146, r);

r = evaluateCobroTotals({ totalCart: 28.55, facturaTotalFS: 28.55, pagos: [{ codpago: "CONT", importe: 28, entregado: 28 }], cambio: 0 });
check("los pagos no suman el total de la factura", codes(r) === "pagos-no-suman-total" && r[0].unpaidC === 55, r);

r = evaluateCobroTotals({ totalCart: 40, facturaTotalFS: 40, pagos: [{ codpago: "TARJETA", importe: 25, entregado: 25 }, { codpago: "CONT", importe: 15, entregado: 20 }], cambio: 5 });
check("pago mixto tarjeta + efectivo con cambio: cuadra", r.length === 0, r);

r = evaluateCobroTotals({ totalCart: 10, facturaTotalFS: 10, pagos: [], cambio: 0 });
check("sin pagos informados no revienta (avisa de que no suman)", codes(r) === "pagos-no-suman-total", r);

r = evaluateCobroTotals({ totalCart: 0, facturaTotalFS: 0, pagos: [], cambio: 0 });
check("ticket a 0 € sin pagos: sin avisos", r.length === 0, r);

check("renderer: la comprobacion se ejecuta antes del ajuste de centimos", src.indexOf("reportCobroChecks({ totalCart, facturaResp, facturaTotalFS, pagos: pagosFinal") > 0 && src.indexOf("reportCobroChecks({ totalCart, facturaResp") < src.indexOf("// Ajuste céntimos: recibos deben sumar totalFS"));
check("renderer: los avisos van al servidor como categoria «cobro»", src.includes('"cobro",\n        it.code,') || src.includes('"cobro",\r\n        it.code,'));

console.log(`\nRESULTADO: ${ok} OK, ${bad} FAIL`);
process.exit(bad ? 1 : 0);
