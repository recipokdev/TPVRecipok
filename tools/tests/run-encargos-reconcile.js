// run-encargos-reconcile.js -- pruebas en PHP (sin red) de la importacion de pedidos de FacturaScripts (Reciplus) y del cuadre de cambios hechos
// fuera del TPV: traduccion de pedidos (sin base de datos) y cuadre con tres valores contra una MariaDB TEMPORAL de este PC (XAMPP). Si no hay
// XAMPP o la carpeta paraPlesk/, se omite. Uso: node tools/tests/run-encargos-reconcile.js
const fs = require("fs"), os = require("os"), path = require("path"), net = require("net");
const { spawn, spawnSync } = require("child_process");
const ROOT = path.resolve(__dirname, "..", "..");
const PHP = "C:\\xampp\\php\\php.exe", MYSQL_BIN = "C:\\xampp\\mysql\\bin";
const API = path.join(ROOT, "paraPlesk", "tpv", "api");
const T1 = path.join(API, "tools", "customer_orders_import_test.php"), T2 = path.join(API, "tools", "customer_orders_reconcile_test.php");
if (!fs.existsSync(PHP) || !fs.existsSync(path.join(MYSQL_BIN, "mysqld.exe")) || !fs.existsSync(T2)) { console.log("OMITIDA: faltan XAMPP o la carpeta paraPlesk/ en este PC."); process.exit(0); }
const freePort = () => new Promise((res) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
const waitPort = async (port, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await new Promise((r) => { const c = net.connect(port, "127.0.0.1", () => { c.destroy(); r(true); }); c.on("error", () => r(false)); })) return true; await new Promise((r) => setTimeout(r, 400)); } return false; };
let db = null, tmp = null;
const done = (code) => { try { if (db) spawnSync("taskkill", ["/PID", String(db.pid), "/T", "/F"], { stdio: "ignore" }); } catch {} setTimeout(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} process.exit(code); }, 1200); };
(async () => {
  let bad = 0;
  const r1 = spawnSync(PHP, [T1], { encoding: "utf8" });
  console.log(r1.stdout.trim()); if (r1.status !== 0) bad++;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tpv-enc-reconcile-"));
  const port = await freePort(), dataDir = path.join(tmp, "data");
  const ins = spawnSync(path.join(MYSQL_BIN, "mysql_install_db.exe"), [`--datadir=${dataDir}`, `--port=${port}`], { encoding: "utf8" });
  if (ins.status !== 0) { console.log("[FAIL] mysql_install_db", (ins.stderr || ins.stdout || "").slice(-200)); return done(1); }
  db = spawn(path.join(MYSQL_BIN, "mysqld.exe"), [`--defaults-file=${path.join(dataDir, "my.ini")}`, "--bind-address=127.0.0.1", "--console"], { stdio: "ignore" });
  if (!(await waitPort(port, 40000))) { console.log("[FAIL] la MariaDB temporal no arranco"); return done(1); }
  const dbName = `tpv_enc_test_${Date.now().toString(36)}`;
  spawnSync(PHP, ["-r", `(new PDO('mysql:host=127.0.0.1;port=${port}', 'root', ''))->exec('CREATE DATABASE ${dbName} CHARACTER SET utf8mb4');`]);
  const r2 = spawnSync(PHP, [T2], { encoding: "utf8", env: { ...process.env, ENC_TEST_DB_HOST: "127.0.0.1", ENC_TEST_DB_PORT: String(port), ENC_TEST_DB_NAME: dbName, ENC_TEST_DB_USER: "root", ENC_TEST_DB_PASS: "" } });
  console.log((r2.stdout || "").trim(), (r2.stderr || "").trim()); if (r2.status !== 0) bad++;
  console.log(bad ? "\nHAY FALLOS" : "\nTODO OK");
  done(bad ? 1 : 0);
})().catch((e) => { console.log("[FAIL] excepcion:", e && e.message); done(1); });
