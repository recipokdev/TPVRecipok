// run-fs-totals.js -- el total del ticket se calcula como FacturaScripts (computeDocTotalsFS en renderer.js): por tipo de IVA, sumando sin
// redondear por linea. Se prueba con 200 facturas reales (solo cantidades, precios netos y tipos de IVA; sin nombres ni clientes) y con casos
// a mano. Antes (suma de totales de linea redondeados) 2 de las 200 salian 1 centimo distintas. Sin app, sin red.
const fs = require("fs");
const path = require("path");

let ok = 0, bad = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log(`[OK]   ${name}`); }
  else { bad++; console.log(`[FAIL] ${name}${extra !== undefined ? " -> " + JSON.stringify(extra) : ""}`); }
}

const src = fs.readFileSync(path.join(__dirname, "..", "..", "renderer.js"), "utf8").replace(/\r\n/g, "\n");
const a = src.indexOf("// EVALUAR_FS_INICIO");
const b = src.indexOf("// EVALUAR_FS_FIN");
check("las funciones estan marcadas en renderer.js", a > 0 && b > a);
const g0 = src.indexOf("function grossToNetUnit(");
const g1 = src.indexOf("\n}\n", g0) + 3;
const round2 = (n) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;
const mod = new Function("round2", src.slice(g0, g1) + "\n" + src.slice(a, b) + "\nreturn { computeDocTotalsFS, roundFS, grossToNetUnit };")(round2);
const { computeDocTotalsFS, roundFS } = mod;

// ---- 200 facturas reales: el bruto del carrito se reconstruye como round2(neto*(1+iva/100)), igual que lo tenia el TPV al cobrar
const real = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "fs-totals-real.json"), "utf8"));
check("hay facturas reales de prueba", real.length >= 150, real.length);
let fail = 0, perLineFail = 0; const ex = [];
for (const f of real) {
  const entries = f.lineas.map(([qty, pvp, rate]) => ({ qty, rate, unitGross: round2(pvp * (1 + rate / 100)) }));
  const t = computeDocTotalsFS(entries).total;
  if (Math.abs(t - f.total) >= 0.005) { fail++; if (ex.length < 3) ex.push({ esperado: f.total, calculado: t }); }
  // calculo anterior (por linea) para comparar
  let pl = 0;
  for (const e of entries) {
    const net = e.unitGross / (1 + e.rate / 100), raw = net * e.qty;
    pl += round2(round2(raw) + round2(raw * e.rate / 100));
  }
  if (Math.abs(round2(pl) - f.total) >= 0.005) perLineFail++;
}
check(`El total calculado coincide con el de FacturaScripts en las ${real.length} facturas reales`, fail === 0, { fail, ex });
check("(el calculo por linea de antes fallaba en alguna: la prueba es util)", perLineFail >= 1, perLineFail);

// ---- casos a mano
const t = (entries) => computeDocTotalsFS(entries);
check("un producto de 20,85 al 10 %", t([{ unitGross: 20.85, qty: 1, rate: 10 }]).total === 20.85);
let r = t([{ unitGross: 2.5, qty: 1, rate: 10 }, { unitGross: 3.5, qty: 1, rate: 10 }, { unitGross: 1.9, qty: 1, rate: 10 }]);
check("tres lineas al 10 %: 7,90 con base 7,18 e IVA 0,72", r.total === 7.9 && r.base === 7.18 && r.iva === 0.72, r);
r = t([{ unitGross: 10, qty: 1, rate: 21 }, { unitGross: 11, qty: 1, rate: 10 }, { unitGross: 4, qty: 1, rate: 4 }]);
check("IVA mixto 21/10/4: un grupo por tipo y total = suma de grupos", Object.keys(r.groups).length === 3 && Math.abs(r.total - (r.base + r.iva)) < 1e-9 && r.total === 25, r);
r = t([{ unitGross: 5, qty: 2, rate: 0 }]);
check("IVA 0 %: sin IVA, total = base", r.total === 10 && r.iva === 0 && r.base === 10, r);
r = t([{ unitGross: 12.1, qty: 1, rate: 21 }, { unitGross: 12.1, qty: -1, rate: 21 }]);
check("una linea y su devolucion se anulan (total 0)", r.total === 0, r);
r = t([{ unitGross: 5.5, qty: -2, rate: 10 }]);
check("devolucion de 2 uds. de 5,50: -11", r.total === -11, r);
check("ticket vacio: 0", t([]).total === 0 && t(undefined).total === 0);
check("producto al peso 0,318 kg a 27,90 el kilo (10 %): 8,88", t([{ unitGross: 27.9, qty: 0.318, rate: 10 }]).total === 8.88, t([{ unitGross: 27.9, qty: 0.318, rate: 10 }]));
check("roundFS redondea el medio centimo hacia fuera de cero (1,005 -> 1,01 y -1,005 -> -1,01)", roundFS(1.005) === 1.01 && roundFS(-1.005) === -1.01, [roundFS(1.005), roundFS(-1.005)]);
check("roundFS(2,675) = 2,68 (el pre-redondeo de PHP)", roundFS(2.675) === 2.68, roundFS(2.675));

// ---- el renderer usa la funcion en el carrito y en el ticket impreso
check("getCartTotal usa computeDocTotalsFS", /function getCartTotal\(items\) \{[\s\S]{0,700}computeDocTotalsFS\(entries\)\.total/.test(src));
check("el ticket impreso (calcTotalsAndTaxMap) usa computeDocTotalsFS", /function calcTotalsAndTaxMap[\s\S]{0,1200}computeDocTotalsFS\(entries\)/.test(src));

console.log(`\nRESULTADO: ${ok} OK, ${bad} FAIL`);
process.exit(bad ? 1 : 0);
