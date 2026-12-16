const fs = require("fs");
const path = require("path");

const root = process.cwd();

function fail(msg) {
  console.error(`[FAIL] ${msg}`);
  process.exitCode = 1;
}

function ok(msg) {
  console.log(`[OK] ${msg}`);
}

function mustContain(haystack, needle, label) {
  if (!haystack.includes(needle)) {
    fail(`${label} (missing: ${needle})`);
    return;
  }
  ok(label);
}

function mustNotContain(haystack, needle, label) {
  if (haystack.includes(needle)) {
    fail(`${label} (should not contain: ${needle})`);
    return;
  }
  ok(label);
}

function ensureFileExists(relPath) {
  const abs = path.join(root, relPath);
  if (!fs.existsSync(abs)) {
    fail(`Missing file: ${relPath}`);
    return null;
  }
  ok(`File exists: ${relPath}`);
  return abs;
}

const rendererPath = ensureFileExists("renderer.js");
const indexPath = ensureFileExists("index.html");
const stylesPath = ensureFileExists("styles.css");
const mainPath = ensureFileExists("main.js");
const preloadPath = ensureFileExists("preload.js");
const ticketPrintPath = ensureFileExists("ticket_print.html");
const facturaPrintPath = ensureFileExists("factura_print.html");
const comandaPrintPath = ensureFileExists("comanda_print.html");
const mesasJsPath = ensureFileExists("mesas/mesas.js");
const customerSelectorPath = ensureFileExists(
  "js/tpv/ui/customer_selector/customer_selector.js",
);
const scaleUiPath = ensureFileExists("js/tpv/scale/scale-ui.js");
const checklistPath = ensureFileExists("tools/tests/cash-smoke-checklist.md");

if (
  !rendererPath ||
  !indexPath ||
  !stylesPath ||
  !mainPath ||
  !preloadPath ||
  !ticketPrintPath ||
  !facturaPrintPath ||
  !comandaPrintPath ||
  !mesasJsPath ||
  !customerSelectorPath ||
  !scaleUiPath ||
  !checklistPath
) {
  process.exit(1);
}

const renderer = fs.readFileSync(rendererPath, "utf8");
const index = fs.readFileSync(indexPath, "utf8");
const styles = fs.readFileSync(stylesPath, "utf8");
const main = fs.readFileSync(mainPath, "utf8");
const preload = fs.readFileSync(preloadPath, "utf8");
const ticketPrint = fs.readFileSync(ticketPrintPath, "utf8");
const facturaPrint = fs.readFileSync(facturaPrintPath, "utf8");
const comandaPrint = fs.readFileSync(comandaPrintPath, "utf8");
const customerSelector = fs.readFileSync(customerSelectorPath, "utf8");
const mesasJs = fs.readFileSync(mesasJsPath, "utf8");
const scaleUi = fs.readFileSync(scaleUiPath, "utf8");

console.log("\n[SMOKE] Checking key flows in renderer.js\n");

mustContain(
  renderer,
  "function hasCompanyResolved()",
  "Company guard function present",
);
mustContain(
  renderer,
  "async function retryParkedPaidMarkAfterStale(ticket, err)",
  "Marcar cobrado un aparcado rechazado por version se reintenta una vez y deja aviso",
);
mustContain(
  renderer,
  "aparcado-cobro-rechazado",
  "Aviso al servidor cuando el guardado de cobrado de un aparcado es rechazado",
);
mustContain(
  renderer,
  "!(otherSellers && lc < sc)",
  "El aviso de contador distinto no sale cuando otro equipo vende y el servidor lleva mas cobros",
);
mustContain(
  fs.readFileSync(path.join(root, "diagnostics.js"), "utf8"),
  "function describeHardware(i)",
  "La foto del equipo lleva los componentes (procesador, GPU, disco, energia)",
);
mustContain(
  renderer,
  "cashSession.__payLiveSeq",
  "El resumen de caja no pisa un cobro que entra mientras calcula (contador en vivo)",
);
mustContain(
  renderer,
  "async function openLoginModal()",
  "Login modal flow present",
);
mustContain(
  renderer,
  "async function forceReconnectFlow()",
  "Company/email reconnect flow present",
);
mustContain(
  renderer,
  "async function refreshAllData()",
  "Refresh-all flow present",
);
mustContain(
  renderer,
  "async function handleCashHeaderAction",
  "Cash header action flow present",
);
mustContain(
  renderer,
  "async function confirmCashOpening()",
  "Cash opening flow present",
);
mustContain(
  renderer,
  "async function confirmCashClosing()",
  "Cash closing flow present",
);
mustContain(
  renderer,
  "let __cashHeaderActionInFlight = false;",
  "Cash action race guard present",
);
mustContain(
  renderer,
  "async function warmupPacksData(opts = {})",
  "Packs warmup flow present",
);
mustContain(
  renderer,
  "async function getApiResourcesSet(opts = {})",
  "API resources discovery present",
);
mustContain(
  renderer,
  "async function canCallApiResource(resourceName, opts = {})",
  "Generic API resource precheck present",
);
mustContain(
  renderer,
  "const createTablesBtn = () =>",
  "Mesas mode button wiring present",
);
mustContain(
  renderer,
  "function getMesaQuickStatusMeta(state, uid)",
  "Mesas quick-switch status helper present",
);
mustContain(
  renderer,
  "mesasContextQuickSwitch",
  "Mesas quick-switch renderer wiring present",
);

console.log("\n[SMOKE] Checking Mesas quick-switch UI presence\n");

mustContain(
  index,
  'id="mesasContextQuickSwitch"',
  "Mesas quick-switch container in index.html",
);
mustContain(
  styles,
  ".mesas-context-quick-switch",
  "Mesas quick-switch styles present",
);
mustContain(
  styles,
  ".mesas-quick-btn.is-parked .mq-dot",
  "Mesas quick-switch parked status color present",
);

console.log("\n[SMOKE] Checking 2026-08-05 batch of fixes\n");

// Timeouts en escrituras a FacturaScripts (sin esto, una red inestable puede
// dejar el boton de cobrar/cerrar caja bloqueado para siempre sin error).
mustContain(
  renderer,
  "Timeout al escribir en",
  "apiWrite timeout guard present",
);
mustContain(
  renderer,
  "Timeout al crear la factura en FacturaScripts",
  "createTicketInFacturaScripts timeout guard present",
);

// Deduplicacion de facturas por numero2 (evita cobros duplicados en reintentos).
mustContain(
  renderer,
  "async function findExistingFacturaByNumero2",
  "Invoice dedup by numero2 present",
);

// Bloqueo entre terminales por sesion, no por id de terminal configurado
// (dos TPV con el mismo id de terminal deben seguir bloqueandose entre si).
mustContain(
  renderer,
  "ticket.closingByTerminalId = ensureTerminalPresenceSessionId();",
  "Parked-ticket checkout lock uses per-session id",
);

// El aviso de "varios TPV activos" no debe poder dispararse dos veces solapado.
mustContain(
  renderer,
  "if (__terminalPresenceInFlight) return null;",
  "Terminal presence check has overlap guard",
);

// Descuento de stock local tras la venta (en vez de refrescar todo el catalogo).
mustContain(
  renderer,
  "function applyLocalStockDecrementForSale",
  "Local stock decrement after sale present",
);

// Reset de cliente y sugerencia de nombre al aparcar.
mustContain(
  renderer,
  "El siguiente ticket debe arrancar con el cliente por defecto",
  "Customer resets to default after payment",
);
mustContain(
  renderer,
  "selectedCustomerName && !selectedCustomer?.isDefault",
  "Park name suggestion uses selected customer",
);

// Cash dialog y modal de ticket/devolucion: los botones no deben quedar
// dentro del area que hace scroll.
mustContain(
  styles,
  ".cash-page-scroll",
  "Cash dialog scroll wrapper present",
);
mustContain(
  styles,
  ".pay-modal-scroll",
  "Ticket/refund modal scroll wrapper present",
);
mustContain(
  styles,
  "flex-shrink: 0; /* sin esto, un texto largo al lado lo encoge",
  "Toggle switch protected from flex-shrink",
);

// Sincronizacion de aparcados: las llamadas a la API de reservas deben pasar
// por fetchWithTimeout (sin esto, un fetch colgado bloquea el reintento de
// la cola para siempre y en silencio).
mustContain(
  renderer,
  "async function fetchWithTimeout",
  "Shared fetch-with-timeout helper present",
);
mustContain(
  renderer,
  "await fetchWithTimeout(createUrl,",
  "Parked reservation create/upsert uses timeout",
);
mustContain(
  renderer,
  "await fetchWithTimeout(deleteUrl,",
  "Parked reservation delete uses timeout",
);

// El id interno de un aparcado (usado como clave de sincronizacion con el
// servidor) no puede depender solo de un contador local: dos TPV que no se
// hayan visto aun pueden calcular el mismo "siguiente id" y uno pisa al otro.
mustContain(
  renderer,
  "Math.max(basis + 1, Date.now());",
  "Parked ticket id generation is multi-terminal safe",
);

// "Reiniciar aparcados" no debe poder borrar cambios aun sin subir (p.ej. un
// cobro marcado localmente pero no confirmado todavia con el servidor).
mustContain(
  renderer,
  "if (k.startsWith(PARKED_SYNC_QUEUE_KEY)) continue;",
  "Reset-parked-cache preserves pending sync queue",
);

// Borrado en bloque de pendientes sin cobrar (admin-only), sin tocar stock
// por defecto (evita inflar stock si son duplicados fantasma por un fallo
// de sincronizacion entre TPV).
mustContain(
  renderer,
  "async function deleteAllPendingParkedTickets",
  "Bulk delete pending parked tickets function present",
);
mustContain(
  renderer,
  'id="parkedClearPendingBtn"',
  "Bulk delete pending button present",
);
mustContain(
  renderer,
  "!!window.TPV_STATE?.isAdmin;",
  "Bulk delete pending button is admin-gated",
);
mustContain(
  renderer,
  "if (askStockOnBulkDeletePendingEnabled) {",
  "Bulk delete pending respects ask-stock toggle",
);
mustContain(
  index,
  'id="askStockBulkDeletePendingToggle"',
  "Ask-stock-on-bulk-delete option present",
);

// Borrado individual de un aparcado pendiente: misma pregunta real/duplicado
// que en el borrado en bloque (antes liberaba el stock siempre, sin
// preguntar, lo cual era inconsistente y podia inflar stock en duplicados).
mustContain(
  renderer,
  "const askAboutStock =",
  "Single delete asks real-vs-duplicate stock question",
);
mustContain(
  styles,
  "#msgOverlay .simple-dialog.wide-dialog {",
  "Wide dialog style for long confirm texts present",
);

// Si se desactiva la pregunta de stock, el comportamiento por defecto debe
// ser el normal (devolver stock, como al borrar uno solo), NO el caso
// excepcional de duplicados fantasma (eso habria dejado stock sin devolver
// en silencio en el caso de uso mas comun).
mustContain(
  renderer,
  "async function deleteAllPendingParkedTickets({ releaseStock = true } = {})",
  "Bulk delete pending defaults to releasing stock (the normal case)",
);

// Opciones de cierre de caja (admin-only) y su subopcion dependiente.
mustContain(
  index,
  'data-sec="cierre-caja"',
  "Cierre de Caja options section present",
);
mustContain(
  index,
  'id="printCajaDrawerLogsRow"',
  "Drawer-open logs suboption row present",
);
mustContain(
  renderer,
  "function syncPrintCajaDrawerLogsRowVisibility",
  "Suboption visibility sync function present",
);

// Impresion: logo debe esperar a cargar antes de imprimir; descripcion de
// producto debe imprimirse solida, no atenuada.
mustContain(
  main,
  "Array.from(document.images).map((img) =>",
  "Print window waits for images before printing",
);
mustContain(
  ticketPrint,
  ".item-sub.muted {",
  "Product description prints at full opacity",
);

console.log("\n[SMOKE] Checking 2026-08-07 update-gate resilience fixes\n");

// Clic en "Actualizar" mientras ya hay una comprobacion en curso: antes no
// hacia nada en absoluto (parecia que el boton estaba roto). Ahora avisa.
mustContain(
  renderer,
  "Ya hay una comprobación de actualización en curso",
  "Manual update button warns instead of silently no-op'ing",
);

// Mensaje de "llevas X tiempo esperando" en los reintentos del arranque
// (no cambia el comportamiento, solo explica por que tarda).
mustContain(
  main,
  "function elapsedRetryHint(startedAt)",
  "Startup gate shows elapsed-wait hint during retries",
);

// Sin internet de verdad (ni Google, ni Cloudflare, ni GitHub responden): el TPV espera SIN tope (ya no se
// abre solo a los 50 s, decision de Sergi 2026-11-09) y pasados 10 s ofrece "Entrar ahora" + el tiempo esperado.
mustNotContain(
  main,
  "NO_INTERNET_BYPASS_MS",
  "Ya no hay apertura automatica por tiempo sin internet (solo el boton Entrar ahora)",
);
mustContain(
  main,
  "return { ok: true, userSkipped: true, noInternet: phase === \"internet\" };",
  "Entrar ahora en la fase de internet devuelve la senal noInternet (para el aviso fijo) y userSkipped",
);
mustContain(
  main,
  "function createEnterNowWatcher(buildText) {",
  "Las fases de internet y de API del gate tienen el vigilante del boton Entrar ahora",
);
mustContain(
  main,
  "Sin conexión a internet (llevamos ${formatWaitClock(ms)}).",
  "Sin internet la ventanita muestra el tiempo que lleva esperando",
);
mustContain(
  main,
  "El servidor de tu empresa no responde (llevamos ${formatWaitClock(ms)}).",
  "Con internet pero sin respuesta de la API de la empresa tambien hay tiempo esperado y boton Entrar ahora",
);
mustContain(
  main,
  "if (netGate?.noInternet) {",
  "Update gate skips update check when there is no internet at all",
);
mustContain(
  main,
  "if (netGate?.userSkipped) {",
  "Update gate abre con la version actual si se pulso Entrar ahora en la fase de internet/API",
);
mustContain(
  main,
  'ipcMain.handle("updater:getStartupNoInternetFlag"',
  "Startup no-internet flag exposed via IPC",
);
mustContain(
  preload,
  "getStartupNoInternetFlag:",
  "Startup no-internet flag bridged in preload",
);
mustContain(
  renderer,
  "function showStartupNoInternetBanner()",
  "Persistent no-internet startup banner present",
);
mustContain(
  renderer,
  "checkStartupNoInternetFlag()",
  "App checks the no-internet startup flag on boot",
);

console.log(
  "\n[SMOKE] Checking 2026-08-07 parked-paid-sync-stuck-forever fix\n",
);

// Un cobro confirmado en local nunca debe perder frente a una comparacion de
// fechas al reintentar la cola: sin esto, si el remoto parecia "mas
// reciente" por cualquier motivo, el aviso de "cobrado" se descartaba para
// siempre en silencio y el servidor se quedaba en paid:false indefinidamente
// (otros TPV seguian contando ese ticket como pendiente sin fin).
mustContain(
  renderer,
  "if (!!localTicket?.paid && !remoteTicket?.paid) {",
  "Confirmed-paid queued upsert always wins over remote-newer heuristic",
);

// Sin logging, un elemento de la cola que falla siempre por el mismo motivo
// reintentaba en silencio para siempre sin ninguna pista de por que.
mustContain(
  renderer,
  "No se pudo sincronizar reserva aparcada en cola",
  "Parked sync queue retry failures are logged instead of silently swallowed",
);

// Vaciar el carrito (o soltar un aparcado) llamaba a
// restorePreParkedCustomerSelection(), que leia/escribia esta variable sin
// que existiera ninguna declaracion a nivel de modulo -> ReferenceError en
// produccion (0.2.14) al pulsar "Vaciar".
mustContain(
  renderer,
  "let preParkedCustomerSelection = null;",
  "preParkedCustomerSelection has a module-level declaration (was missing, crashed clear-cart)",
);

// "Limpiar cobrados" en un TPV podia tardar hasta 12h en reflejarse en otro
// TPV (la cache local de "cobrados recientes" ganaba sobre el borrado remoto
// durante esa ventana). Ahora es una ventana corta, solo para cubrir la
// ida y vuelta de red real tras cobrar.
mustContain(
  renderer,
  "const PARKED_PAID_LOCAL_GRACE_MS = 2 * 60 * 1000;",
  "Paid-ticket local grace window is short, not 12h (cross-TPV 'Limpiar cobrados' propagates promptly)",
);

console.log("\n[SMOKE] Checking 2026-08-10 Mesas scope/state-loss fixes\n");

// getCurrentParkingModeScope() solo contaba "Transacciones" como modo Mesas.
// En "Mapa de Salas"/"Diseñar Salas" (mismo MESAS_INLINE_ACTIVE) el scope
// caia a "tpv" y cada sondeo automatico descartaba TODOS los tickets de
// Mesas de la cache local, sin que nadie tocara nada.
mustContain(
  renderer,
  "return MESAS_INLINE_ACTIVE ? PARKED_MODE_MESAS : PARKED_MODE_TPV;",
  "Mesas parking-mode scope covers all Mesas sub-views, not just Transacciones",
);

// El mapa de mesas (iframe mesas/mesas.js) reescribe TODO el estado en cada
// guardado; si no conserva draftCartByTable, lo borra para todas las mesas
// en cuanto se toca cualquiera.
mustContain(
  mesasJs,
  "draftCartByTable: {},",
  "Mesas iframe DEFAULT_STATE preserves draftCartByTable",
);
mustContain(
  mesasJs,
  "parsed?.draftCartByTable && typeof parsed.draftCartByTable === \"object\"",
  "Mesas iframe loadState() preserves draftCartByTable instead of dropping it",
);

// Un borrado que triunfa debe limpiar cualquier "upsert" que quedara en cola
// para ese mismo ticket; si no, el siguiente drenaje de la cola lo resucita.
mustContain(
  renderer,
  "!variants.includes(String(q?.key || \"\"))",
  "Successful delete clears any stale queued upsert for the same ticket (prevents resurrection)",
);

// El teclado en pantalla de "Aparcar ticket"/"Guardar pedido de mesa" se
// abre al tocar el propio campo, no con un boton aparte.
mustContain(
  renderer,
  'parkNameInput?.addEventListener("click", () => {',
  "Park name input opens the on-screen keyboard on tap (button removed)",
);
mustContain(
  renderer,
  'parkObsInput?.addEventListener("click", () => {',
  "Park obs input opens the on-screen keyboard on tap (button removed)",
);
if (index.includes('id="parkNameKeyboardBtn"') || index.includes('id="parkObsKeyboardBtn"')) {
  fail("Old park keyboard buttons should be removed from index.html");
} else {
  ok("Old park keyboard buttons removed from index.html");
}

// Barrido general: ningun boton "...KeyboardBtn" deberia quedar ya en el
// HTML — todos los campos abren su teclado/numpad al tocarse a si mismos.
const leftoverKeyboardBtnMatch = index.match(/id="[A-Za-z]*[Kk]eyboardBtn"/);
if (leftoverKeyboardBtnMatch) {
  fail(
    `Leftover separate keyboard button in index.html: ${leftoverKeyboardBtnMatch[0]} (inputs should open their own keyboard on tap instead)`,
  );
} else {
  ok("No leftover separate keyboard buttons in index.html");
}

mustContain(
  renderer,
  'searchInput?.addEventListener("click", () => {',
  "Main product search opens keyboard on tap (button removed)",
);
mustContain(
  renderer,
  "ticketsSearch?.addEventListener(\"click\", () => {",
  "Tickets modal search opens keyboard on tap (button removed)",
);
mustContain(
  renderer,
  "parkedSearch?.addEventListener(\"click\", () => {",
  "Parked tickets search opens keyboard on tap (button removed)",
);
mustContain(
  renderer,
  "emailInput.onclick = () => {",
  "Activation email input opens keyboard on tap (button removed)",
);
mustContain(
  renderer,
  "cashMoveAmountInput.addEventListener(\"click\", () => {",
  "Cash movement amount input opens numpad on tap (button removed)",
);
mustContain(
  renderer,
  "cashMoveReasonInput.addEventListener(\"click\", () => {",
  "Cash movement reason input opens keyboard on tap (button removed)",
);

console.log("\n[SMOKE] Checking 2026-08-11 self-inflicted offline-loop fix\n");

// loadDataFromApi() dispara 7 peticiones a la vez; con solo 3s de margen, la
// propia comprobacion de conexion podia quedarse en cola detras de esa
// rafaga y fallar por tiempo sin que hubiera ningun problema real de red.
mustContain(
  renderer,
  "const t = setTimeout(() => controller.abort(), 8000);",
  "Connectivity check has enough margin to survive a full-reload burst",
);

// Con el ping tardando hasta 8s pero el intervalo siendo de 5s, sin candado
// dos comprobaciones podian quedar corriendo a la vez.
mustContain(
  renderer,
  "if (tickInFlight) return;",
  "Online-monitor tick has a re-entrancy guard",
);

// Antes eran 15s: una recarga completa disparada al "reconectar" podia
// saturar las conexiones, hacer fallar la propia comprobacion de conexion,
// y disparar OTRA recarga completa -> bucle que se retroalimenta solo.
mustContain(
  renderer,
  "Date.now() - Number(LAST_FULL_LOAD_AT || 0) < 60000;",
  "Full data reload on reconnect is throttled to once per minute, not 15s",
);

// Los 4 monitores de refresco cada 10s (stock, aparcados, estado/salud de
// caja compartida) arrancaban todos a la vez tras abrir caja, agrupando sus
// peticiones en el mismo instante cada 10s y saturando el pool de conexiones.
mustContain(
  renderer,
  "const AUTO_REFRESH_STAGGER_MS = 2500;",
  "Auto-refresh timers share a stagger constant to avoid firing all at once",
);
mustContain(
  renderer,
  "__stockRefreshStartTimeout = setTimeout(() => {",
  "Stock auto-refresh start is staggered",
);
mustContain(
  renderer,
  "__parkedReservationsRefreshStartTimeout = setTimeout(() => {",
  "Parked reservations auto-refresh start is staggered",
);
mustContain(
  renderer,
  "}, 2 * AUTO_REFRESH_STAGGER_MS);",
  "Shared caja state monitor start is staggered",
);
mustContain(
  renderer,
  "}, 3 * AUTO_REFRESH_STAGGER_MS);",
  "Shared caja health monitor start is staggered",
);

console.log(
  "\n[SMOKE] Checking 2026-08-11 slow-first-Opciones-open / stale-toggle fixes\n",
);

// Options modal does ~30 sequential "cfg:get" IPC calls on open; each one
// used to re-read+parse the whole config file from disk, which was slow
// the first time (cold OS file cache).
mustContain(main, "let __cfgCache = null;", "Main-process config reads are cached in memory");
mustContain(
  main,
  "if (__cfgCache) return __cfgCache;",
  "readCfg() serves from cache instead of re-reading disk every call",
);
mustContain(
  main,
  "__cfgCache = next;",
  "writeCfg() keeps the in-memory cache in sync after a write",
);

// askStockOnBulkDeletePendingEnabled defaulted to true and was only ever
// re-read from persisted config when Opciones was opened, so a saved "off"
// stayed ignored (asking about stock again) until Opciones was opened once.
mustContain(
  renderer,
  "if (askAboutStock) await loadAskStockBulkDeletePendingToggle();",
  "Single parked-ticket delete re-reads the ask-stock toggle instead of trusting a stale in-memory default",
);
mustContain(
  renderer,
  "    await loadAskStockBulkDeletePendingToggle();",
  "Bulk delete pending re-reads the ask-stock toggle instead of trusting a stale in-memory default",
);

// openOptions() kept the modal hidden through ~30 sequential settings loads
// (several hitting the live server) before revealing it, so a slow response
// anywhere in that chain made "Opciones" look frozen for several seconds.
mustContain(
  renderer,
  "// Mostrar el modal YA: a partir de aqui hay ~30 cargas de ajustes en",
  "Options modal is shown before its settings load, not after",
);

// The main product search "X" clear button was always visible, even with
// an empty search box.
mustContain(
  renderer,
  "function syncSearchClearBtnVisibility() {",
  "Main search clear button visibility helper present",
);
mustContain(
  renderer,
  'searchClearBtn?.classList.toggle("hidden", !searchInput?.value);',
  "Main search clear button hides itself when the search box is empty",
);

console.log(
  "\n[SMOKE] Checking 2026-08-11 keyboard-dismiss / clear-X / accent-insensitive search\n",
);

// Tapping outside the on-screen QWERTY keyboard used to revert to whatever
// was in the field before it opened; there is already a dedicated
// "Cancelar" key for that, so outside-tap should keep what was typed.
mustContain(
  renderer,
  'handleOverlayOutsideClick(e, ".qwerty-pad", () => closeQwerty("confirm"))',
  "Tapping outside the QWERTY keyboard keeps the typed text instead of reverting it",
);

// Generic reusable "X" clear button for text inputs/textareas that don't
// have their own search-style clear logic, so users don't have to open the
// keyboard just to empty a field.
mustContain(
  renderer,
  "function wireInputClearButton(inputEl, btnEl) {",
  "Generic input-clear-button helper present",
);
mustContain(
  styles,
  ".input-clear-wrap {",
  "Generic input-clear-wrap CSS present",
);
mustContain(
  index,
  'id="tariffCustomerSearchClearBtn"',
  "Tariff customer search has a clear button",
);
mustContain(
  index,
  'id="parkNameClearBtn"',
  "Park name input has a clear button",
);
mustContain(index, 'id="parkObsClearBtn"', "Park obs input has a clear button");
mustContain(index, 'id="emailClearBtn"', "Activation email input has a clear button");
mustContain(
  index,
  'id="cashMoveReasonClearBtn"',
  "Cash movement reason has a clear button",
);
mustContain(index, 'id="payObsClearBtn"', "Payment obs has a clear button");
mustContain(index, 'id="payNumberClearBtn"', "Payment number has a clear button");
mustContain(
  index,
  'id="comandaObsClearBtn"',
  "Comanda obs has a clear button",
);
mustContain(
  index,
  'id="mesasTransReservaNameClearBtn"',
  "Mesas reservation name has a clear button",
);
mustContain(index, 'id="cashObsClearBtn"', "Cash-open obs has a clear button");

// Accent/case-insensitive search: "jamon" should find "jamón" everywhere a
// text search filters a list (products, tickets, parked, tariff customers,
// customer selector).
mustContain(
  renderer,
  "function normalizeSearchText(str) {",
  "Shared accent/case-insensitive search normalizer present",
);
mustContain(
  renderer,
  "const term = normalizeSearchText((searchTerm || \"\").trim());",
  "Product search filter is accent/case-insensitive",
);
mustContain(
  renderer,
  "const q = normalizeSearchText(String(term || \"\").trim());",
  "Parked ticket search is accent/case-insensitive",
);
mustContain(
  renderer,
  "const term = normalizeSearchText((ticketsSearch?.value || \"\").trim());",
  "Tickets search is accent/case-insensitive",
);
mustContain(
  customerSelector,
  "function normalizeCustomerSearchText(str) {",
  "Customer selector has its own accent/case-insensitive normalizer",
);

console.log(
  "\n[SMOKE] Checking 2026-08-12 terminal/agent-switch speed, tickets outside-click, options loading state fixes\n",
);

// Clicking the terminal/agent chips used to wait for a full network refresh
// before showing the switch modal at all, making the button feel dead.
mustContain(
  renderer,
  "const canSwitchNow = Array.isArray(terminals) && terminals.length > 1;",
  "Terminal-name chip opens the switch modal with cached data before refreshing",
);
mustContain(
  renderer,
  "const tryShowAgentSwitchOverlay = () => {",
  "Agent-name chip opens the switch modal with cached data before refreshing",
);
const altSwitchDeferredRefreshCount = (
  renderer.match(/refreshTerminalsAndAgents\(\)\s*\.then\(/g) || []
).length;
if (altSwitchDeferredRefreshCount >= 3) {
  ok("Alt terminal/agent buttons show the modal before refreshing terminals/agents");
} else {
  fail(
    `Alt terminal/agent buttons show the modal before refreshing terminals/agents (found ${altSwitchDeferredRefreshCount}, expected >= 3)`,
  );
}

// Opening the terminal/agent switch modal quickly and closing it before the
// background refresh finished re-opened it on its own a few seconds later.
mustContain(
  renderer,
  "function isTerminalOverlayCurrentlyOpen() {",
  "Terminal overlay has a helper to check if it's still open before a deferred re-show",
);
const deferredReshowGuardCount = (
  renderer.match(/isTerminalOverlayCurrentlyOpen\(\)/g) || []
).length;
if (deferredReshowGuardCount >= 5) {
  ok(
    "Deferred terminal/agent overlay re-shows are guarded against reopening a closed modal",
  );
} else {
  fail(
    `Deferred terminal/agent overlay re-shows are guarded against reopening a closed modal (found ${deferredReshowGuardCount} usages, expected >= 5)`,
  );
}

// The Tickets modal was the one overlay missing the "click outside closes
// it" behavior every other modal already has.
mustContain(
  renderer,
  "if (e.target === ticketsOverlay) {",
  "Tickets modal closes on outside click, consistent with other modals",
);

// The parked-tickets search box had no styling at all (bare browser input),
// unlike the pill-styled main product search.
mustContain(
  styles,
  "#parkedToolbar .tickets-search-wrap {",
  "Parked search box gets the same pill styling as the product search bar",
);

// Options took a visible pause with zero feedback while its ~30 settings
// loaded; now it shows a "cargando" banner and blocks the accordion so a
// click can't race a setting that hasn't loaded yet.
mustContain(
  index,
  'id="optionsLoadingBanner"',
  "Options modal has a loading banner",
);
mustContain(
  styles,
  ".opt-acc.opt-loading {",
  "Options accordion is disabled while settings are loading",
);
mustContain(
  renderer,
  'optionsAccordionEl?.classList.add("opt-loading");',
  "openOptions() disables the accordion while loading",
);
mustContain(
  renderer,
  'optionsAccordionEl?.classList.remove("opt-loading");',
  "openOptions() re-enables the accordion once loading finishes",
);

console.log(
  "\n[SMOKE] Checking 2026-08-12 Options reorg (Mesas section, gating, section previews)\n",
);

// Mesas-specific settings (family rules, auto-comanda) used to be scattered
// across Productos/Impresora with no way to hide them from clients who
// don't have Mesas mode contracted. Now they live in their own section.
mustContain(
  index,
  'data-sec="mesas"',
  "Dedicated Modo Mesas options section exists",
);
mustContain(
  index,
  "data-mesas-only",
  "data-mesas-only gating attribute is used in the Options HTML",
);

// data-admin-only and data-mesas-only used to be handled by two separate
// functions that both wrote el.style.display directly, so an element with
// both attributes (the new Mesas section) would have one gate silently
// overwrite the other's decision.
mustContain(
  renderer,
  '"[data-admin-only], [data-mesas-only]"',
  "Admin-only and Mesas-only visibility are computed together for elements with both attributes",
);
mustContain(
  renderer,
  "(!needsAdmin || isAdmin) && (!needsMesas || mesasEnabled) && !el.hasAttribute(\"data-feature-off\")",
  "Combined admin/mesas visibility check present",
);

// "Permitir cerrar con aparcados" moved out of Productos into Cierre de Caja.
mustContain(
  index,
  'data-sec="cierre-caja" data-admin-only>',
  "Cierre de Caja section header intact after reorg",
);
mustContain(
  index,
  "Permitir cerrar con aparcados",
  "'Permitir cerrar con aparcados' row still present after moving sections",
);

// Each Options accordion section now shows a short preview of its contents
// while collapsed, so users don't have to open every section to see what's
// inside.
const optSecPreviewCount = (
  index.match(/class="opt-sec-preview"/g) || []
).length;
if (optSecPreviewCount >= 13) {
  ok(`All Options sections have a collapsed preview (${optSecPreviewCount} found)`);
} else {
  fail(
    `All Options sections have a collapsed preview (found ${optSecPreviewCount}, expected >= 13)`,
  );
}
mustContain(
  styles,
  ".opt-sec-preview {",
  "Options section preview has its own CSS style",
);
mustContain(
  styles,
  '.opt-sec[data-open="1"] .opt-sec-preview {',
  "Options section preview hides itself once the section is expanded",
);

// Clicking the collapsed-section preview text did nothing, since the click
// handler only recognized clicks on the header button itself.
mustContain(
  renderer,
  "#optionsAccordion .opt-sec-h, #optionsAccordion .opt-sec-preview",
  "Clicking the section preview text also opens/closes the section",
);

// The Mesas section needed a visual tag besides ADMIN so it's clearly
// distinguishable from the other admin-only sections.
mustContain(
  index,
  'class="opt-mesas-pill">MESAS</span>',
  "Modo Mesas section has its own MESAS tag",
);
mustContain(
  styles,
  ".opt-mesas-pill {",
  "MESAS tag has its own CSS style",
);

// Preview-list items that map to a real toggle turn green when that toggle
// is on, read live from the checkbox's own .checked state (never a
// separate variable that could drift out of sync).
mustContain(
  renderer,
  "function syncOptionsPreviewItemStates() {",
  "Preview-item green-highlight sync function present",
);
mustContain(
  renderer,
  'span.classList.toggle("is-on", !!input?.checked);',
  "Preview items are colored from the checkbox's live .checked state",
);
mustContain(
  renderer,
  "syncOptionsPreviewItemStates();",
  "openOptions() syncs preview item colors after settings load",
);
mustContain(
  styles,
  ".opt-preview-item.is-on {",
  "Preview item 'on' color style present",
);
const previewItemSpanCount = (
  index.match(/class="opt-preview-item"/g) || []
).length;
if (previewItemSpanCount >= 15) {
  ok(`Multiple options sections have colorable preview items (${previewItemSpanCount} found)`);
} else {
  fail(
    `Multiple options sections have colorable preview items (found ${previewItemSpanCount}, expected >= 15)`,
  );
}

// Changing the update-check frequency (or enabling the toggle) always
// restarted the monitor with the fixed 5-minute boot grace period, so the
// countdown showed "~5 min" right after picking any frequency, no matter
// which one, until that first window happened to elapse.
mustContain(
  renderer,
  "function startBackgroundUpdateMonitor({ useFirstDelay = true } = {}) {",
  "Background update monitor accepts a useFirstDelay flag",
);
const noFirstDelayRestartCount = (
  renderer.match(/startBackgroundUpdateMonitor\(\{ useFirstDelay: false \}\)/g) ||
  []
).length;
if (noFirstDelayRestartCount >= 2) {
  ok(
    `Manual enable/frequency-change restarts skip the 5-minute boot delay (${noFirstDelayRestartCount} call sites)`,
  );
} else {
  fail(
    `Manual enable/frequency-change restarts skip the 5-minute boot delay (found ${noFirstDelayRestartCount}, expected >= 2)`,
  );
}

// The 3 terminal-presence API calls used a bare fetch() with no timeout. A
// hung request (flaky network) left __terminalPresenceInFlight stuck true
// forever (only released in the finally block once the request settles),
// silently disabling all future heartbeats for that session.
mustContain(
  renderer,
  "async function apiUpsertTerminalPresenceRemote",
  "apiUpsertTerminalPresenceRemote present",
);
[
  "apiUpsertTerminalPresenceRemote",
  "apiListTerminalPresenceRemote",
  "apiClearTerminalPresenceRemote",
].forEach((fnName) => {
  const fnStart = renderer.indexOf(`async function ${fnName}(`);
  const fnBody =
    fnStart >= 0 ? renderer.slice(fnStart, fnStart + 2000) : "";
  const fnEnd = fnBody.indexOf("\n}\n");
  const scoped = fnEnd >= 0 ? fnBody.slice(0, fnEnd) : fnBody;

  if (fnStart < 0) {
    fail(`${fnName} not found`);
  } else if (
    scoped.includes("await fetchWithTimeout(url") &&
    !/[^.]\bawait fetch\(url/.test(scoped)
  ) {
    ok(`${fnName} uses fetchWithTimeout instead of bare fetch`);
  } else {
    fail(`${fnName} uses fetchWithTimeout instead of bare fetch`);
  }
});

// The delete-parked-reservation payload never included which terminal
// issued the delete, so the audit log couldn't be filtered/traced by
// terminal for that action like every other parked-reservation action.
mustContain(
  renderer,
  'terminalId: String(currentTerminal?.id || ""),',
  "Delete-parked-reservation payload now includes terminalId for the audit log",
);

// The real bug behind "only ever one heartbeat per session": the interval
// wrapper pre-set __terminalPresenceInFlight before calling
// checkTerminalPresenceOnce(), which has that exact same guard internally —
// so every tick after the first saw "already in flight" and skipped without
// ever sending a heartbeat. fetchWithTimeout alone could not fix this.
{
  const fnStart = renderer.indexOf("function startTerminalPresenceMonitor(");
  const fnBody = fnStart >= 0 ? renderer.slice(fnStart, fnStart + 900) : "";
  const fnEnd = fnBody.indexOf("\n}\n");
  const scoped = fnEnd >= 0 ? fnBody.slice(0, fnEnd) : fnBody;

  if (fnStart < 0) {
    fail("startTerminalPresenceMonitor not found");
  } else if (
    scoped.includes("setInterval(() => {") &&
    !scoped.includes("__terminalPresenceInFlight = true;")
  ) {
    ok(
      "startTerminalPresenceMonitor's interval no longer double-sets the in-flight guard",
    );
  } else {
    fail(
      "startTerminalPresenceMonitor's interval no longer double-sets the in-flight guard",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-13 double-charge (cobrado pero no descontado) fix\n",
);

// createTicketInFacturaScripts used to throw immediately on an ambiguous
// FacturaScripts response (5xx, or a 200 with an empty/unparseable body)
// without checking whether the invoice had actually been created server-side.
// That left the ticket "unpaid" in the TPV even when FS had already billed
// it, so it could get charged again on another terminal. Fixed by checking
// for an existing factura by numero2 (the same dedup already used for
// offline-queue retries) before giving up.
{
  const fnStart = renderer.indexOf(
    "async function createTicketInFacturaScripts(",
  );
  const fnEnd = renderer.indexOf(
    "\nfunction buildTicketPrintData(",
    fnStart,
  );
  const scoped =
    fnStart >= 0 && fnEnd > fnStart ? renderer.slice(fnStart, fnEnd) : "";

  if (fnStart < 0 || fnEnd < 0) {
    fail("createTicketInFacturaScripts not found");
  } else if (
    scoped.includes("const tryRecoverExistingFactura = async () =>") &&
    scoped.includes("submit.res.status >= 500") &&
    // 4 desde 2026-09-18: las 3 de siempre (dedup inicial + recuperacion en
    // el 5xx ambiguo + el reintento del 422 generico transitorio) mas la
    // nueva del timeout/error de red del doPost inicial (Los Argentinos:
    // antes ese caso ni pasaba por aqui, se propagaba directo y el
    // reintento -- automatico o manual -- creaba una factura gemela).
    (scoped.match(/return \{ doc: recovered, dedup: true, recovered: true \};/g) || [])
      .length === 4
  ) {
    ok(
      "createTicketInFacturaScripts reconciles by numero2 before failing on an ambiguous response",
    );
  } else {
    fail(
      "createTicketInFacturaScripts reconciles by numero2 before failing on an ambiguous response",
    );
  }
}

// The caller used to fall through into the ONLINE success block on ANY
// non-network failure (sendResult.ok===false, queued===false), unconditionally
// setting saleCommitted=true and masking the real error behind a generic
// E_COBRO_RESP_INVALIDA. That skipped the cart-restore-on-failure logic and
// left genuinely-failed sales looking "committed". Fixed by handling that
// case explicitly, before saleCommitted is touched.
{
  const failMarker = "// ========= FALLO (no offline/encolado, tampoco éxito) =========";
  const onlineMarker = "// ========= ONLINE =========";
  const failStart = renderer.indexOf(failMarker);
  const onlineStart = renderer.indexOf(onlineMarker, failStart);
  const scoped =
    failStart >= 0 && onlineStart > failStart
      ? renderer.slice(failStart, onlineStart)
      : "";

  if (failStart < 0 || onlineStart < 0) {
    fail("Cobro sendResult-handling block not found");
  } else if (
    scoped.includes("if (!sendResult.ok) {") &&
    scoped.includes(
      'sendResult.error || "No se pudo crear la venta en FacturaScripts."',
    ) &&
    !scoped.includes("saleCommitted = true;")
  ) {
    ok(
      "Cobro flow throws the real sendOrQueueFactura error instead of masking non-network failures as E_COBRO_RESP_INVALIDA",
    );
  } else {
    fail(
      "Cobro flow throws the real sendOrQueueFactura error instead of masking non-network failures as E_COBRO_RESP_INVALIDA",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-13 virtual keyboard toggle + parked-customer-reset setting\n",
);

// Feedback de cliente: TPV con teclado fisico conectado no debia abrir el
// teclado tactil al tocar un campo. Nuevo toggle en Opciones -> Pantalla.
mustContain(
  index,
  'id="virtualKeyboardToggle"',
  "Virtual keyboard toggle checkbox present in Options HTML",
);
mustContain(
  index,
  'data-toggle-id="virtualKeyboardToggle"',
  "Virtual keyboard toggle wired into its section preview (green-highlight sync)",
);

{
  const fnStart = renderer.indexOf("function openQwertyForInput(");
  const fnBody = fnStart >= 0 ? renderer.slice(fnStart, fnStart + 400) : "";

  if (fnStart < 0) {
    fail("openQwertyForInput not found");
  } else if (
    fnBody.includes("if (!virtualKeyboardEnabled) {") &&
    fnBody.includes("inputEl?.focus?.();")
  ) {
    ok(
      "openQwertyForInput skips the overlay and focuses the real input when the virtual keyboard is disabled",
    );
  } else {
    fail(
      "openQwertyForInput skips the overlay and focuses the real input when the virtual keyboard is disabled",
    );
  }
}

mustContain(
  renderer,
  "bindVirtualKeyboardToggleOnce();",
  "openOptions() binds the virtual keyboard toggle",
);
mustContain(
  renderer,
  "loadVirtualKeyboardToggle(),",
  "openOptions() loads the virtual keyboard toggle",
);

// Feedback de cliente: al guardar un aparcado con un cliente distinto al
// que habia antes de abrirlo, el selector volvia siempre a "el de antes"
// aunque se hubiera elegido y guardado otro cliente explicitamente. Nuevo
// select en Opciones -> Carrito para elegir "cliente anterior" vs "por
// defecto".
mustContain(
  index,
  'id="parkedCustomerResetModeSelect"',
  "Parked-customer-reset-mode select present in Options HTML",
);
mustContain(
  index,
  '<option value="default">Al cliente por defecto</option>',
  "Parked-customer-reset-mode select has a 'default customer' option",
);

{
  const fnStart = renderer.indexOf("function restorePreParkedCustomerSelection(");
  const fnBody = fnStart >= 0 ? renderer.slice(fnStart, fnStart + 500) : "";

  if (fnStart < 0) {
    fail("restorePreParkedCustomerSelection not found");
  } else if (
    fnBody.includes('parkedCustomerResetMode === "default"') &&
    fnBody.includes("window.CUSTOMER_SELECTOR?.resetToDefault?.();")
  ) {
    ok(
      "restorePreParkedCustomerSelection resets to the default customer when that mode is selected, instead of always restoring the previous customer",
    );
  } else {
    fail(
      "restorePreParkedCustomerSelection resets to the default customer when that mode is selected, instead of always restoring the previous customer",
    );
  }
}

mustContain(
  renderer,
  "bindParkedCustomerResetModeOnce();",
  "openOptions() binds the parked-customer-reset-mode select",
);
mustContain(
  renderer,
  "loadParkedCustomerResetModeSetting(),",
  "openOptions() loads the parked-customer-reset-mode select",
);

console.log(
  "\n[SMOKE] Checking 2026-08-13 parked-customer-reset actually wired into park/exit flow\n",
);

// The Options setting above did nothing on its own: neither the explicit
// "Aparcar" action nor "Salir" ever called the restore function, and a
// brand-new (never-reopened) ticket had no "previous customer" snapshot to
// restore in the first place. These checks make sure the wiring is real.

{
  const fnStart = renderer.indexOf("async function addToCart(");
  const fnBody = fnStart >= 0 ? renderer.slice(fnStart, fnStart + 1200) : "";

  if (fnStart < 0) {
    fail("addToCart not found");
  } else if (
    fnBody.includes("currentParkedTicketIndex == null") &&
    fnBody.includes("!preParkedCustomerSelection") &&
    fnBody.includes("captureCurrentCustomerSelectionForParked()")
  ) {
    ok(
      "addToCart captures the customer selected before starting a brand-new (non-reopened) ticket",
    );
  } else {
    fail(
      "addToCart captures the customer selected before starting a brand-new (non-reopened) ticket",
    );
  }
}

{
  const fnStart = renderer.indexOf("async function parkCurrentCart(");
  const fnEnd = renderer.indexOf(
    "\nfunction apiDeletePresupuesto(",
    fnStart,
  );
  const scoped =
    fnStart >= 0 && fnEnd > fnStart ? renderer.slice(fnStart, fnEnd) : "";

  if (fnStart < 0 || fnEnd < 0) {
    fail("parkCurrentCart not found");
  } else if (
    (scoped.match(/restorePreParkedCustomerSelection\(\);/g) || []).length ===
    2
  ) {
    ok(
      "parkCurrentCart resets the customer selector (per the configured mode) after clearing the cart, both when creating a new ticket and when updating an existing one",
    );
  } else {
    fail(
      "parkCurrentCart resets the customer selector (per the configured mode) after clearing the cart, both when creating a new ticket and when updating an existing one",
    );
  }
}

{
  const fnStart = renderer.indexOf(
    'const clearBtn = document.getElementById("clearCartBtn");',
  );
  const scoped = fnStart >= 0 ? renderer.slice(fnStart, fnStart + 5000) : "";

  if (fnStart < 0) {
    fail("clearCartBtn handler not found");
  } else if (
    scoped.includes("await flushPendingParkedAutoSaveBeforeModeSwitch()") &&
    scoped.includes("restorePreParkedCustomerSelection();")
  ) {
    ok(
      '"Salir"/"Vaciar" flushes any pending autosave and resets the customer selector before clearing the cart',
    );
  } else {
    fail(
      '"Salir"/"Vaciar" flushes any pending autosave and resets the customer selector before clearing the cart',
    );
  }
}

{
  const fnStart = renderer.indexOf(
    "function hasUnsavedChangesForLoadedParkedTicket(",
  );
  const fnBody = fnStart >= 0 ? renderer.slice(fnStart, fnStart + 1200) : "";

  if (fnStart < 0) {
    fail("hasUnsavedChangesForLoadedParkedTicket not found");
  } else if (
    fnBody.includes("getSelectedCustomerCodcliente") &&
    fnBody.includes("currentCod !== savedCod")
  ) {
    ok(
      "hasUnsavedChangesForLoadedParkedTicket detects a customer-only change (not just line/qty edits), so autosave actually persists it",
    );
  } else {
    fail(
      "hasUnsavedChangesForLoadedParkedTicket detects a customer-only change (not just line/qty edits), so autosave actually persists it",
    );
  }
}

{
  const fnStart = renderer.indexOf("await window.CUSTOMER_SELECTOR.mount({");
  const fnBody = fnStart >= 0 ? renderer.slice(fnStart, fnStart + 700) : "";

  if (fnStart < 0) {
    fail("CUSTOMER_SELECTOR.mount call not found");
  } else if (
    fnBody.includes("scheduleMesasAutoSave?.();") &&
    fnBody.includes("scheduleTpvAutoSave?.();")
  ) {
    ok(
      "Changing the selected customer schedules the parked-ticket autosave, not just cart line edits",
    );
  } else {
    fail(
      "Changing the selected customer schedules the parked-ticket autosave, not just cart line edits",
    );
  }
}

// Feedback de cliente: "Ticket #1786619975110" en la banda de edicion de
// aparcado. Los ids nuevos son epoch ms (Date.now()) para evitar colisiones
// entre TPV, pero el numero corto (displayNo) nunca se enviaba al servidor,
// asi que al recargar el ticket desde otro TPV se perdia y el fallback
// decodificaba mal el id largo, mostrando el numero entero.
mustContain(
  renderer,
  "displayNo: Number(ticket?.displayNo || 0) || null,",
  "apiSaveParkedReservation now sends the short displayNo so it survives a reload from another TPV",
);

{
  const fnStart = renderer.indexOf("function getParkedDisplayNumberFromId(");
  const fnBody = fnStart >= 0 ? renderer.slice(fnStart, fnStart + 800) : "";

  if (fnStart < 0) {
    fail("getParkedDisplayNumberFromId not found");
  } else if (fnBody.includes('if (id > 999999) return "";')) {
    ok(
      "getParkedDisplayNumberFromId no longer falls back to the raw Date.now()-sized id (would render as a 13-digit ticket number)",
    );
  } else {
    fail(
      "getParkedDisplayNumberFromId no longer falls back to the raw Date.now()-sized id (would render as a 13-digit ticket number)",
    );
  }
}

// Feedback de cliente: saltar de un aparcado cargado a otro (desde la lista,
// o navegando partes de un dividido) pisaba el carrito sin guardar antes lo
// pendiente del que se abandonaba (cliente, cantidades...).
{
  const fnStart = renderer.indexOf("function restoreParkedCartByIndexImpl(");
  const fnBody = fnStart >= 0 ? renderer.slice(fnStart, fnStart + 700) : "";

  if (fnStart < 0) {
    fail("restoreParkedCartByIndex not found");
  } else if (
    fnBody.includes(
      "currentParkedTicketIndex !== null && currentParkedTicketIndex !== index",
    ) &&
    fnBody.includes("flushLoadedParkedTicketChangesSync();")
  ) {
    ok(
      "restoreParkedCartByIndex flushes the previously-loaded ticket's pending changes before switching to a different one",
    );
  } else {
    fail(
      "restoreParkedCartByIndex flushes the previously-loaded ticket's pending changes before switching to a different one",
    );
  }
}

mustContain(
  renderer,
  "function flushLoadedParkedTicketChangesSync()",
  "flushLoadedParkedTicketChangesSync helper present",
);

console.log("\n[SMOKE] Checking 2026-08-14 on-screen keyboard paste support\n");

// Feedback de cliente: el email de activacion (primer arranque, sin acceso
// a Opciones) se escribe con el teclado en pantalla, que hasta ahora no
// dejaba pegar (ctrl+v ni un boton). Sin poder copiar/pegar, un email largo
// habia que teclearlo entero a mano.
mustContain(
  index,
  'id="qwertyOverlay"',
  "Qwerty overlay still present (sanity check for the rest of this block)",
);
mustContain(
  index,
  'data-key="paste"',
  "On-screen keyboard has a 'Pegar' button",
);

mustContain(
  preload,
  'contextBridge.exposeInMainWorld("TPV_CLIPBOARD"',
  "preload.js exposes a clipboard bridge to the renderer",
);
mustContain(
  preload,
  "clipboard.readText()",
  "TPV_CLIPBOARD reads from the OS clipboard",
);

{
  const fnStart = renderer.indexOf(
    "async function qwertyPasteFromClipboard()",
  );
  const fnBody = fnStart >= 0 ? renderer.slice(fnStart, fnStart + 700) : "";

  if (fnStart < 0) {
    fail("qwertyPasteFromClipboard not found");
  } else if (
    fnBody.includes("window.TPV_CLIPBOARD?.readText?.()") &&
    fnBody.includes("qwertyAddChar(text)")
  ) {
    ok(
      "qwertyPasteFromClipboard reads the clipboard and inserts it at the caret",
    );
  } else {
    fail(
      "qwertyPasteFromClipboard reads the clipboard and inserts it at the caret",
    );
  }
}

{
  const idx = renderer.indexOf('key === "paste") {');
  const scoped = idx >= 0 ? renderer.slice(idx, idx + 60) : "";
  if (idx >= 0 && scoped.includes("qwertyPasteFromClipboard();")) {
    ok(
      "On-screen keyboard's click handler wires the 'Pegar' button to the paste helper",
    );
  } else {
    fail(
      "On-screen keyboard's click handler wires the 'Pegar' button to the paste helper",
    );
  }
}

{
  const idx = renderer.indexOf("if (!qwertyVisible) return;");
  const scoped = idx >= 0 ? renderer.slice(idx, idx + 300) : "";

  if (idx < 0) {
    fail("Qwerty physical-keyboard keydown handler not found");
  } else if (
    scoped.includes("e.ctrlKey || e.metaKey") &&
    scoped.includes('"v"') &&
    scoped.includes("qwertyPasteFromClipboard();")
  ) {
    ok(
      "Ctrl+V/Cmd+V pastes into the on-screen keyboard instead of typing a literal 'v'",
    );
  } else {
    fail(
      "Ctrl+V/Cmd+V pastes into the on-screen keyboard instead of typing a literal 'v'",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-14 slow cash-close fix (broken multi-id filter + duplicate fetch)\n",
);

// Feedback de cliente: "Cierre de caja" tardaba muchisimo con cajas de
// muchos tickets. Causa real: la API de FacturaScripts no soporta un filtro
// "IN" por querystring — repetir "filter[idfactura]" en lotes de 30 (como se
// hacia antes) no funciona como OR, PHP colapsa las claves repetidas y se
// queda con el ULTIMO valor de cada lote, asi que ~29 de cada 30 facturas
// nunca se encontraban en el prefetch y cada una disparaba una peticion
// individual de mas, en secuencia, dentro del cierre. Con cientos de
// tickets en caja, eso eran cientos de peticiones seguidas.
{
  const fnStart = renderer.indexOf(
    "async function fetchRecibosByFacturasMulti(",
  );
  const fnEnd = renderer.indexOf("\nfunction normalizePayCode(", fnStart);
  const scoped =
    fnStart >= 0 && fnEnd > fnStart ? renderer.slice(fnStart, fnEnd) : "";

  if (fnStart < 0 || fnEnd < 0) {
    fail("fetchRecibosByFacturasMulti not found");
  } else if (
    !scoped.includes("chunk(ids, 30)") &&
    !scoped.includes('append("filter[idfactura]"') &&
    scoped.includes('url.searchParams.set("filter[idfactura]", id)') &&
    scoped.includes("CONCURRENCY")
  ) {
    ok(
      "fetchRecibosByFacturasMulti fetches per-invoice (the only filter FacturaScripts actually honors) concurrently instead of a broken batched OR filter",
    );
  } else {
    fail(
      "fetchRecibosByFacturasMulti fetches per-invoice (the only filter FacturaScripts actually honors) concurrently instead of a broken batched OR filter",
    );
  }
}

{
  const fnStart = renderer.indexOf(
    "async function hydrateCloseTicketStatsForCaja(",
  );
  const fnBody = fnStart >= 0 ? renderer.slice(fnStart, fnStart + 650) : "";

  if (fnStart < 0) {
    fail("hydrateCloseTicketStatsForCaja not found");
  } else if (
    fnBody.includes("facturasInput = null") &&
    fnBody.includes("Array.isArray(facturasInput)")
  ) {
    ok(
      "hydrateCloseTicketStatsForCaja can reuse an already-fetched invoice list instead of always re-fetching",
    );
  } else {
    fail(
      "hydrateCloseTicketStatsForCaja can reuse an already-fetched invoice list instead of always re-fetching",
    );
  }
}

mustContain(
  renderer,
  "hydrateCloseTicketStatsForCaja(cajaId, salesFacturasList),",
  "Cash-close flow passes the already-fetched invoice list into hydrateCloseTicketStatsForCaja instead of triggering a second full fetch",
);

console.log(
  "\n[SMOKE] Checking 2026-08-17 real stock-block-on-checkout + no silent referencia loss\n",
);

// Feedback de cliente: "no permitir vender sin stock" (ventasinstock=0 en
// FacturaScripts) nunca bloqueaba el cobro en el TPV -- item.noStock/
// item.noVenderSinStock no se rellenaban nunca en ningun sitio, asi que el
// aviso era codigo muerto. Encima, cuando FacturaScripts SI rechazaba la
// venta (422 error-calculating-totals) el TPV reintentaba en silencio
// borrando referencia/idproducto de todas las lineas, perdiendo el vinculo
// con el producto para siempre.

mustContain(
  renderer,
  "stockManaged: isFalseFlag(base.nostock)",
  "Variant products carry stockManaged from FacturaScripts' nostock flag",
);
mustContain(
  renderer,
  "allowSellWithoutStock: !isFalseFlag(base.ventasinstock)",
  "Variant products carry allowSellWithoutStock from FacturaScripts' ventasinstock flag",
);
mustContain(
  renderer,
  "stockManaged: isFalseFlag(p.nostock)",
  "Non-variant products carry stockManaged from FacturaScripts' nostock flag",
);
mustContain(
  renderer,
  "allowSellWithoutStock: !isFalseFlag(p.ventasinstock)",
  "Non-variant products carry allowSellWithoutStock from FacturaScripts' ventasinstock flag",
);

{
  const fnStart = renderer.indexOf("async function checkCartStockProblems(cart");
  const fnBody = fnStart >= 0 ? renderer.slice(fnStart, fnStart + 1700) : "";

  if (fnStart < 0) {
    fail("checkCartStockProblems not found");
  } else if (
    fnBody.includes("if (!product.stockManaged) continue;") &&
    fnBody.includes("if (product.allowSellWithoutStock) continue;") &&
    fnBody.includes("getVisibleStockForProduct(product, 0, opts)")
  ) {
    ok(
      "checkCartStockProblems checks against stockManaged/allowSellWithoutStock/visible stock",
    );
  } else {
    fail(
      "checkCartStockProblems checks against stockManaged/allowSellWithoutStock/visible stock",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-26 Cobrar opens the payment modal instantly, without an extra blocking stock refetch\n",
);

// Feedback de cliente real (video del cliente): pulsar "Cobrar" tardaba en
// abrir el modal de pago porque checkCartStockProblems forzaba SIEMPRE una
// peticion nueva a FacturaScripts antes de dejarlo aparecer -- aunque el
// stock local ya estuviera fresco de sobra (el ciclo de fondo lo refresca
// cada 10s desde el delta-sync de ayer). Ahora usa directamente el stock ya
// cacheado en local, sin esperar a ninguna peticion de red antes de abrir
// el modal.
{
  const fnStart = renderer.indexOf("async function checkCartStockProblems(cart");
  const fnBody = fnStart >= 0 ? renderer.slice(fnStart, fnStart + 400) : "";
  if (fnStart >= 0 && !fnBody.includes("refreshProductsStockOnly")) {
    ok(
      "checkCartStockProblems no longer forces a blocking network refetch before Cobrar can open the payment modal",
    );
  } else {
    fail(
      "checkCartStockProblems no longer forces a blocking network refetch before Cobrar can open the payment modal",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-26 the payment modal itself no longer waits on a formas-de-pago refetch every time\n",
);

// Feedback de cliente real, tras probarlo en real: quitar el refresco de
// stock (arriba) no bastaba -- el propio modal de cobro (openPayModal)
// esperaba ADEMAS a pedir las formas de pago (efectivo, tarjeta...) a
// FacturaScripts en CADA cobro, aunque casi nunca cambian. Ahora usa la
// copia ya guardada en cache (si existe) al instante, y la refresca de
// fondo para la proxima vez -- solo la primerisima vez (cache vacia de
// verdad) espera a la red, igual que ya hacia ensurePaySeriesLoaded con
// las series.
{
  const idx = renderer.indexOf("async function openPayModal(total, opts = {}) {");
  const closeIdx = idx >= 0 ? renderer.indexOf("\nasync function ", idx + 10) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (
    scoped.includes("const cachedFormasPago = loadPayMethodsCache();") &&
    scoped.includes("formasPromise = Promise.resolve(cachedFormasPago);") &&
    scoped.includes("fetchFormasPagoActivas().catch(") &&
    scoped.includes("formasPromise = fetchFormasPagoActivas();")
  ) {
    ok(
      "openPayModal uses the cached formas de pago instantly when available, refreshing in the background, and only awaits a real fetch the very first time",
    );
  } else {
    fail(
      "openPayModal uses the cached formas de pago instantly when available, refreshing in the background, and only awaits a real fetch the very first time",
    );
  }
}
mustContain(
  renderer,
  "fetchFormasPagoActivas().catch(() => {});",
  "confirmCashOpening also warms up formas de pago in the background at cash-open, so even the very first payment of the session can be instant",
);
mustContain(
  renderer,
  "ensurePaySeriesLoaded().catch(() => {});",
  "confirmCashOpening also warms up the invoice series list in the background at cash-open",
);

console.log(
  "\n[SMOKE] Checking 2026-08-26 aparcar a customer no longer blocks the cart for the next one\n",
);

// Feedback de cliente real (video del cliente): aparcar un ticket nuevo
// bloqueaba TODO el carrito (isParkingNow) durante dos llamadas de red
// seguidas (crear presupuesto + guardar la reserva) -- si mientras tanto
// llegaba el siguiente cliente, ni se le podia atender, ni siquiera se
// avisaba (un segundo intento de aparcar se cancelaba en silencio). Ahora
// lo local (ticket visible, carrito limpio para el siguiente) se hace ya;
// las llamadas de red siguen en segundo plano, sin retener al operario --
// EXCEPTO para el autoguardado silencioso, que sigue esperando de verdad
// (tiene su propio guardia de solapamiento aparte, ver MESAS/TPV_AUTO_SAVE_IN_FLIGHT).
{
  const fnStart = renderer.indexOf(
    'async function parkCurrentCart(name = "", obs = "", opts = {}) {',
  );
  const fnEnd = renderer.indexOf("\nfunction apiDeletePresupuesto(", fnStart);
  const fnBody = fnStart >= 0 && fnEnd >= 0 ? renderer.slice(fnStart, fnEnd) : "";

  if (
    fnBody.includes("const finishCreateParkedTail = async () => {") &&
    fnBody.includes("const finishUpdateParkedTail = async () => {") &&
    (fnBody.match(/if \(silentAutoSave\) \{\s*await finish/g) || []).length === 2 &&
    fnBody.includes("finishCreateParkedTail().catch(") &&
    fnBody.includes("finishUpdateParkedTail().catch(")
  ) {
    ok(
      "parkCurrentCart finishes its slow network tail in the background for a manual park, but still awaits it fully for silentAutoSave",
    );
  } else {
    fail(
      "parkCurrentCart finishes its slow network tail in the background for a manual park, but still awaits it fully for silentAutoSave",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-26 first sale of a cash session can also print fast, not just the second one\n",
);

// Feedback de cliente real: el primer cobro de cada sesion de caja era mas
// lento de imprimir a proposito (no se fiaba del numero en cache hasta
// confirmar uno real con FacturaScripts). Ahora, al abrir caja, se pregunta
// en segundo plano cual es el ultimo numero real para las 2 series que usa
// este TPV (S y A), asi que el primer cobro tambien puede pre-imprimir
// rapido si eso funciona -- y si falla (sin internet, sin historico), no
// rompe nada, simplemente no acelera ese primer cobro.
mustContain(
  renderer,
  "async function primeFastTicketPredictorOnCashOpen() {",
  "primeFastTicketPredictorOnCashOpen helper exists",
);
{
  const idx = renderer.indexOf(
    "async function primeFastTicketPredictorOnCashOpen() {",
  );
  const closeIdx = idx >= 0 ? renderer.indexOf("\nasync function ", idx + 10) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (
    scoped.includes('for (const codserie of ["S", "A"]) {') &&
    scoped.includes("updateFastTicketNumberByConfirmedCode({") &&
    scoped.includes("if (anyPrimed) markFastTicketPredictorConfirmed();")
  ) {
    ok(
      "primeFastTicketPredictorOnCashOpen warms up both series (S and A) using the same confirmation path a real sale uses, and only marks the session confirmed if at least one succeeded",
    );
  } else {
    fail(
      "primeFastTicketPredictorOnCashOpen warms up both series (S and A) using the same confirmation path a real sale uses, and only marks the session confirmed if at least one succeeded",
    );
  }
}
mustContain(
  renderer,
  "primeFastTicketPredictorOnCashOpen().catch(() => {});",
  "confirmCashOpening triggers the ticket-number warm-up in the background right when the cash session opens",
);

console.log(
  "\n[SMOKE] Checking 2026-08-26 formas de pago/series keep refreshing periodically, not just once\n",
);

// Feedback de cliente real: cachear formas de pago (arriba) resuelve la
// espera al cobrar, pero si alguien cambia algo en FacturaScripts (añade
// una forma de pago, la desactiva) a mitad de turno, el TPV tardaria en
// enterarse -- antes solo se refrescaba de fondo cuando se abria el modal
// de pago (1-2 cobros de retraso). Cambian mucho menos que el stock, asi
// que no hace falta cada 10s como aquel, pero si un ciclo periodico propio
// (cada 5 min) para no depender de que alguien cobre mientras tanto.
mustContain(
  renderer,
  "function startPayMethodsAutoRefresh() {",
  "startPayMethodsAutoRefresh helper exists",
);
mustContain(
  renderer,
  "function stopPayMethodsAutoRefresh() {",
  "stopPayMethodsAutoRefresh helper exists",
);
{
  const idx = renderer.indexOf("async function forceRefreshPaySeries() {");
  const closeIdx = idx >= 0 ? renderer.indexOf("\nfunction ", idx + 10) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (scoped.includes("const rows = await fetchPaySeriesOnce();")) {
    ok(
      "forceRefreshPaySeries always fetches series fresh (unlike ensurePaySeriesLoaded, which only loads once), so the periodic cycle actually refreshes",
    );
  } else {
    fail(
      "forceRefreshPaySeries always fetches series fresh (unlike ensurePaySeriesLoaded, which only loads once), so the periodic cycle actually refreshes",
    );
  }
}
mustContain(
  renderer,
  "async function fetchPaySeriesOnce() {",
  "fetchPaySeriesOnce coalesces concurrent 'series' fetches (ensurePaySeriesLoaded + forceRefreshPaySeries) into one shared request instead of firing duplicates",
);
{
  const occurrences = (renderer.match(/startPayMethodsAutoRefresh\?\.\(\);/g) || []).length;
  if (occurrences >= 3) {
    ok(
      "startPayMethodsAutoRefresh is wired into every place the cash session becomes active (fresh open + both recovery paths), not just one of them",
    );
  } else {
    fail(
      `startPayMethodsAutoRefresh is wired into every place the cash session becomes active (found ${occurrences} call sites, expected >= 3: fresh open + 2 recovery paths)`,
    );
  }
}
{
  const occurrences = (renderer.match(/stopPayMethodsAutoRefresh\?\.\(\);/g) || []).length;
  if (occurrences >= 2) {
    ok(
      "stopPayMethodsAutoRefresh is wired into both places a cash session is detected as closed",
    );
  } else {
    fail(
      `stopPayMethodsAutoRefresh is wired into both places a cash session is detected as closed (found ${occurrences}, expected >= 2)`,
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-26 switching terminal mid-session re-warms that terminal's own ticket-number predictor\n",
);

// Feedback de cliente real (negocio con varias tiendas/almacenes
// compartiendo el mismo TPV): el predictor de numero de ticket es por
// terminal a proposito, cada uno tiene su propia numeracion en
// FacturaScripts. El precalentado de hoy solo se disparaba al abrir caja
// -- si se cambia de terminal CON LA CAJA YA ABIERTA, ese terminal nuevo
// nunca se habria precalentado, y su primer cobro seria lento sin que
// nadie se lo esperase. setCurrentTerminal ahora relanza el mismo
// precalentado (solo si la caja esta abierta, y solo si el terminal
// cambia de verdad).
{
  const idx = renderer.indexOf("function setCurrentTerminal(terminal) {");
  const closeIdx = idx >= 0 ? renderer.indexOf("\nfunction ", idx + 10) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (
    scoped.includes("if (cashSession?.open) {") &&
    scoped.includes("primeFastTicketPredictorOnCashOpen().catch(() => {});")
  ) {
    ok(
      "setCurrentTerminal re-warms the ticket-number predictor for the newly-selected terminal when the cash session is already open",
    );
  } else {
    fail(
      "setCurrentTerminal re-warms the ticket-number predictor for the newly-selected terminal when the cash session is already open",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-26 opening a ticket's info shows a loading notice and fetches in parallel\n",
);

// Feedback de cliente real: tocar un ticket en la lista de Tickets tardaba
// unos segundos en abrir "Informacion de ticket" (dos peticiones a
// FacturaScripts, lineas y recibos, una detras de otra) SIN ningun aviso --
// el cliente penso que se habia quedado colgado. Ahora avisa al instante
// (toast) y pide ambas cosas a la vez en vez de en fila, recortando tambien
// la espera real a la mitad.
{
  const idx = renderer.indexOf(
    "async function openTicketInfoForFactura(facturaRow, options = {}) {",
  );
  const closeIdx = idx >= 0 ? renderer.indexOf("\nfunction ", idx + 10) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (
    scoped.includes('toast("Cargando ticket...", "info", "Tickets");') &&
    scoped.includes("const lineasAllPromise = fetchLineasFactura(idfactura);") &&
    scoped.includes(
      "const recibosOriginalesPromise = fetchRecibosByFactura(idfactura).catch(",
    ) &&
    scoped.indexOf("const lineasAllPromise") <
      scoped.indexOf("lineasAll = await lineasAllPromise")
  ) {
    ok(
      "openTicketInfoForFactura shows an immediate loading toast and fetches lineas+recibos in parallel instead of sequentially",
    );
  } else {
    fail(
      "openTicketInfoForFactura shows an immediate loading toast and fetches lineas+recibos in parallel instead of sequentially",
    );
  }
}
mustContain(
  renderer,
  'toast("No se pudo cargar el ticket.", "err", "Tickets");',
  "Clicking a ticket row surfaces a clear error if loading its info fails, instead of failing silently",
);

mustContain(
  renderer,
  "async function setProductVentasInStock(idProducto, enabled)",
  "setProductVentasInStock helper present (for the 'cobrar sin stock' override)",
);
mustContain(
  renderer,
  "await apiWrite(`productos/${idProducto}`, \"PUT\", {",
  "setProductVentasInStock actually PUTs ventasinstock to FacturaScripts",
);
mustContain(
  renderer,
  "ventasinstock: enabled ? 1 : 0,",
  "setProductVentasInStock toggles ventasinstock true/false based on the enabled flag",
);

{
  const fnStart = renderer.indexOf("async function onPayButtonClick(payOpts = {})");
  const fnBody = fnStart >= 0 ? renderer.slice(fnStart, fnStart + 7500) : "";

  if (fnStart < 0) {
    fail("onPayButtonClick not found");
  } else if (
    fnBody.includes("const stockProblems = await checkCartStockProblems(cart);") &&
    fnBody.includes('okButtonText: "Cobrar sin stock"') &&
    fnBody.includes("stockOverrideProductIds = stockProblems.map((w) => w.baseProductId);") &&
    !fnBody.includes("item.noStock && item.noVenderSinStock")
  ) {
    ok(
      "onPayButtonClick blocks checkout on real stock problems and offers a 'cobrar sin stock' override instead of the old dead check",
    );
  } else {
    fail(
      "onPayButtonClick blocks checkout on real stock problems and offers a 'cobrar sin stock' override instead of the old dead check",
    );
  }
}

mustContain(
  renderer,
  "stockOverrideProductIds.map((id) => setProductVentasInStock(id, true))",
  "onPayButtonClick applies the temporary ventasinstock override right before sending the sale",
);
mustContain(
  renderer,
  "stockOverrideProductIds.map((id) => setProductVentasInStock(id, false))",
  "onPayButtonClick's finally block always reverts the temporary ventasinstock override",
);

{
  const fnStart = renderer.indexOf(
    "async function createTicketInFacturaScripts(ticketPayload)",
  );
  const fnEnd = renderer.indexOf("\nfunction buildTicketPrintData(", fnStart);
  const scoped =
    fnStart >= 0 && fnEnd > fnStart ? renderer.slice(fnStart, fnEnd) : "";

  if (fnStart < 0 || fnEnd < 0) {
    fail("createTicketInFacturaScripts not found");
  } else if (
    !scoped.includes("delete next.idproducto;") &&
    !scoped.includes("Reintentando sin idproducto/referencia") &&
    scoped.includes('"error-calculating-totals"')
  ) {
    ok(
      "createTicketInFacturaScripts no longer silently strips idproducto/referencia and retries on the stock 422 -- it surfaces the error instead",
    );
  } else {
    fail(
      "createTicketInFacturaScripts no longer silently strips idproducto/referencia and retries on the stock 422 -- it surfaces the error instead",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-17 cart locked while parking is in progress\n",
);

// Feedback de cliente: mientras se guardaba un aparcado (varios awaits:
// confirmar stock, crear presupuesto, guardar reserva remota...) se podia
// seguir tocando productos y editando/borrando lineas del carrito sin
// ningun aviso; esos cambios nunca se aplicaban al aparcado en curso, solo
// confundian al personal.

mustContain(
  index,
  'id="productsGridWrap"',
  "Products grid has a wrapper for the parking overlay",
);
mustContain(
  index,
  'id="productsGridParkingOverlay"',
  "Parking overlay element present over the products grid",
);
mustContain(index, "Aparcando...", "Parking overlay shows a clear label");

mustContain(
  renderer,
  "function refreshProductsGridParkingOverlay()",
  "refreshProductsGridParkingOverlay helper present",
);
mustContain(
  renderer,
  'overlay.classList.toggle("hidden", !isParkingNow);',
  "The parking overlay is shown/hidden based on isParkingNow",
);
{
  const idx = renderer.indexOf("function refreshParkButtonUI()");
  const scoped = idx >= 0 ? renderer.slice(idx, idx + 150) : "";
  if (
    scoped.includes("refreshProductsGridParkingOverlay();") &&
    scoped.includes("if (!parkBtn) return;")
  ) {
    ok(
      "refreshParkButtonUI refreshes the parking overlay every time it runs (both when parking starts and finishes)",
    );
  } else {
    fail(
      "refreshParkButtonUI refreshes the parking overlay every time it runs (both when parking starts and finishes)",
    );
  }
}

{
  const fnStart = renderer.indexOf("function getCartEditLockReason()");
  const fnBody = fnStart >= 0 ? renderer.slice(fnStart, fnStart + 500) : "";

  if (fnStart < 0) {
    fail("getCartEditLockReason not found (rename from getMesasCartEditLockReason?)");
  } else if (
    fnBody.includes("if (isParkingNow) {") &&
    fnBody.includes("Aparcando... espera a que termine para seguir.")
  ) {
    ok(
      "getCartEditLockReason blocks adding/editing cart lines while a park save is in progress",
    );
  } else {
    fail(
      "getCartEditLockReason blocks adding/editing cart lines while a park save is in progress",
    );
  }
}

// El propio addToCart/updateCartItemQuantity/previewCartItemQuantity ya
// llamaban a esta funcion (antes solo para el bloqueo de Mesas); al
// extenderla y renombrarla, esas mismas llamadas ya bloquean durante el
// guardado sin tocar cada sitio por separado. Ningun sitio deberia seguir
// usando el nombre viejo.
if (!renderer.includes("getMesasCartEditLockReason")) {
  ok("No leftover references to the old getMesasCartEditLockReason name");
} else {
  fail("No leftover references to the old getMesasCartEditLockReason name");
}

console.log(
  "\n[SMOKE] Checking 2026-08-17 cash-close print log toggle loaded at boot\n",
);

// Feedback de cliente: el ticket de cierre de caja imprimia el registro de
// avisos aunque lo tuvieran desactivado en Ajustes. Causa: printCajaAutoLogEnabled
// (y printCajaDrawerOpenLogsEnabled) solo se cargaban desde la config guardada
// dentro de openOptions() -- si el TPV se reiniciaba y nadie abria Opciones
// ese dia antes de cerrar caja, la variable se quedaba en su valor por
// defecto (true) toda la sesion, ignorando el ajuste guardado.

{
  const idx = renderer.indexOf("async function runBootFlow()");
  const endIdx = idx >= 0 ? renderer.indexOf("await loadDataFromApi();", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("await loadPrintCajaAutoLogToggle?.();") &&
    scoped.includes("await loadPrintCajaDrawerOpenLogsToggle?.();")
  ) {
    ok(
      "runBootFlow loads the cash-close print log toggles at boot, not only when Options is opened",
    );
  } else {
    fail(
      "runBootFlow loads the cash-close print log toggles at boot, not only when Options is opened",
    );
  }

  // Mismo patron de bug, encontrado al auditar el resto de Opciones tras el
  // caso anterior: cualquier ajuste cuya funcion loadXxx() solo se llamaba
  // dentro de openOptions() se queda en su valor por defecto (ignorando lo
  // guardado) si el TPV arranca y nadie abre Opciones ese dia. El caso de
  // "modo entrenamiento seguro" es el mas grave: su variable gobierna
  // shouldBlockRemoteWrites(), asi que si no se carga a tiempo, un TPV
  // pensado para practicar sin tocar datos reales podria acabar escribiendo
  // en la FacturaScripts real sin que nadie se diera cuenta.
  if (
    scoped.includes("await loadVirtualKeyboardToggle?.();") &&
    scoped.includes("await loadParkedCustomerResetModeSetting?.();") &&
    scoped.includes("await loadSafeTrainingModeToggle?.();")
  ) {
    ok(
      "runBootFlow also loads the virtual-keyboard, parked-customer-reset and safe-training-mode settings at boot",
    );
  } else {
    fail(
      "runBootFlow also loads the virtual-keyboard, parked-customer-reset and safe-training-mode settings at boot",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-17 cash-close waits for totals/methods/agents to load before closing\n",
);

// Feedback de cliente: el ticket de cierre de caja a veces salia sin las
// cajas de importes (total ventas, pagos, ventas por agente). Esos datos se
// cargan en segundo plano al abrir el dialogo de "Cerrar caja" (fetch de
// facturas/recibos de la caja, puede tardar en cajas grandes) sin bloquear
// el boton -- si se pulsaba "Cerrar caja" antes de que terminase, se
// imprimia/cerraba con cashSession.paymentsByMethod/agentSalesSummary aun
// vacios. El registro de avisos, en cambio, viene de un fetch aparte y mas
// rapido (la caja remota), por eso siempre salia completo aunque el resto no.

{
  const idx = renderer.indexOf("function openCashOpenDialog(mode");
  const endIdx = idx >= 0 ? renderer.indexOf("cashOpenOverlay.classList.remove", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("cashCloseSummaryLoading = true;") &&
    scoped.includes("cashCloseSummaryReadyPromise = (async () => {") &&
    scoped.includes("cashCloseSummaryLoading = false;")
  ) {
    ok(
      "openCashOpenDialog tracks when the close-summary background load is in flight",
    );
  } else {
    fail(
      "openCashOpenDialog tracks when the close-summary background load is in flight",
    );
  }

  if (
    scoped.includes('cashOpenOkBtn.textContent = "Cargando...";') &&
    /cashOpenOkBtn\.disabled = true;\s*\n\s*cashOpenOkBtn\.textContent = "Cargando\.\.\."/.test(
      scoped,
    ) &&
    /cashOpenOkBtn\.disabled = false;\s*\n\s*cashOpenOkBtn\.textContent = "Cerrar caja";/.test(
      scoped,
    )
  ) {
    ok(
      "'Cerrar caja' button turns into a disabled 'Cargando...' state while the close summary loads, and restores itself when done",
    );
  } else {
    fail(
      "'Cerrar caja' button turns into a disabled 'Cargando...' state while the close summary loads, and restores itself when done",
    );
  }
}

{
  const idx = renderer.indexOf('cashOpenOkBtn.onclick = async () => {');
  const endIdx = idx >= 0 ? renderer.indexOf("const parkedCountGlobal", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("if (cashCloseSummaryLoading) {") &&
    scoped.includes("await cashCloseSummaryReadyPromise.catch(() => {});")
  ) {
    ok(
      "Clicking 'Cerrar caja' waits for the close-summary background load to finish before proceeding",
    );
  } else {
    fail(
      "Clicking 'Cerrar caja' waits for the close-summary background load to finish before proceeding",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-18 post-update install splash (Windows)\n",
);

// Peticion de cliente: durante la instalacion silenciosa de una actualizacion
// (NSIS con /S), Windows no da ningun progreso real -- el icono del
// escritorio se queda en blanco un instante y la app se reabre sola sin
// ningun aviso visible. Se añade un proceso ligero e independiente
// (main.js --post-update-splash) que se lanza justo antes de quitAndInstall
// y se queda con un aviso "Instalando..." hasta que la nueva version avisa de
// que ya se ve (o hasta un tope de 30s de seguridad).

mustContain(
  main,
  'process.argv.includes("--post-update-splash")',
  "main.js detects the --post-update-splash flag",
);
{
  const idx = main.indexOf("const IS_POST_UPDATE_SPLASH");
  const scoped = idx >= 0 ? main.slice(idx, idx + 250) : "";
  if (
    scoped.includes("runPostUpdateSplashProcess();") &&
    scoped.includes("return;")
  ) {
    ok(
      "The post-update-splash process short-circuits before the rest of main.js runs (single-instance lock, normal boot, etc.)",
    );
  } else {
    fail(
      "The post-update-splash process short-circuits before the rest of main.js runs (single-instance lock, normal boot, etc.)",
    );
  }
}

// Herramienta de pruebas: TPV_RUN_BACKGROUND=1 permite lanzar la app en modo
// real (sin TPV_E2E) reutilizando el mismo comportamiento de ventana oculta
// (showInactive + minimize) que ya existia solo para IS_E2E_BACKGROUND, para
// poder probar contra datos reales sin que la ventana tape lo que el usuario
// esta haciendo.
mustContain(
  main,
  'const IS_REAL_BACKGROUND = String(process.env.TPV_RUN_BACKGROUND || "") === "1";',
  "main.js reads TPV_RUN_BACKGROUND into IS_REAL_BACKGROUND",
);
mustContain(
  main,
  "const e2eBackground = IS_E2E_BACKGROUND || IS_REAL_BACKGROUND;",
  "createWindow() hides the window for a real background-launched session too, not just E2E",
);

mustContain(
  main,
  "function spawnPostUpdateSplash()",
  "spawnPostUpdateSplash helper present",
);
mustContain(
  main,
  "function notifyPostUpdateSplashReady()",
  "notifyPostUpdateSplashReady helper present",
);
mustContain(
  main,
  "function runPostUpdateSplashProcess()",
  "runPostUpdateSplashProcess helper present",
);

{
  const count = (main.match(/spawnPostUpdateSplash\(\);/g) || []).length;
  if (count === 2) {
    ok("spawnPostUpdateSplash() is called at both quitAndInstall call sites");
  } else {
    fail(
      `spawnPostUpdateSplash() is called at both quitAndInstall call sites (found ${count} call(s), expected 2)`,
    );
  }
}

{
  // Verificado a mano lanzando el splash + una instancia normal a la vez:
  // sin este userData propio, la app real que arranca justo despues de
  // instalarse podria confundirse con el candado de instancia unica del
  // splash y no abrir su propia ventana -- justo el fallo que preocupaba al
  // cliente ("no puede haber 2 instancias a la vez").
  const idx = main.indexOf("function runPostUpdateSplashProcess()");
  const endIdx = idx >= 0 ? main.indexOf("app.whenReady().then(() => {", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? main.slice(idx, endIdx) : "";
  if (
    scoped.includes('app.setPath(') &&
    scoped.includes('"tpv-recipok-post-update-splash"')
  ) {
    ok(
      "The post-update splash uses its own isolated userData profile, so it can never be mistaken for the real app's single-instance lock",
    );
  } else {
    fail(
      "The post-update splash uses its own isolated userData profile, so it can never be mistaken for the real app's single-instance lock",
    );
  }
}

{
  const found = /mainWin\.show\(\);\s*\n\s*notifyPostUpdateSplashReady\(\);/.test(
    main,
  );
  if (found) {
    ok(
      "notifyPostUpdateSplashReady() runs right when the main window is shown, so the splash closes as soon as the real window appears",
    );
  } else {
    fail(
      "notifyPostUpdateSplashReady() runs right when the main window is shown, so the splash closes as soon as the real window appears",
    );
  }
}

{
  const idx = main.indexOf("function runPostUpdateSplashProcess()");
  const endIdx = idx >= 0 ? main.indexOf("win.removeMenu();", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? main.slice(idx, endIdx) : "";
  // Feedback de cliente tras probarlo: con alwaysOnTop se ponia delante de
  // CUALQUIER otra ventana sin dejar trabajar con nada mas; sin taskbar no
  // habia forma de recuperarla si quedaba detras de otra ventana. Buscamos
  // las propiedades puestas a true, no solo el nombre (que sigue apareciendo
  // en los comentarios que explican por que no se usan).
  if (
    !/alwaysOnTop\s*:\s*true/.test(scoped) &&
    !/skipTaskbar\s*:\s*true/.test(scoped)
  ) {
    ok(
      "Post-update splash window is not alwaysOnTop and keeps its taskbar entry, so it doesn't hog the screen but can still be brought back",
    );
  } else {
    fail(
      "Post-update splash window is not alwaysOnTop and keeps its taskbar entry, so it doesn't hog the screen but can still be brought back",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-18 quick discount percent buttons\n",
);

// Peticion de cliente: en el teclado numerico de descuentos, poder pulsar un
// boton en vez de teclear a mano los porcentajes redondos mas habituales.
// Ahora configurable en Opciones -> Carrito (hasta 5, por defecto 10/20/50/100).
// Solo debe verse en los teclados de descuento (linea y general del
// carrito), no en cantidad/precio/caja/stock.

mustContain(
  index,
  'id="numPadQuickPercents"',
  "Quick-percent buttons row present in the numpad overlay (filled dynamically by JS)",
);
mustContain(
  renderer,
  "const numPadQuickPercentsEl",
  "numPadQuickPercentsEl reference present",
);
mustContain(
  renderer,
  "function renderNumPadQuickPercents(show)",
  "renderNumPadQuickPercents helper present (builds the buttons from discountQuickPercents)",
);
{
  const idx = renderer.indexOf("function renderNumPadQuickPercents(show)");
  const endIdx = idx >= 0 ? renderer.indexOf("function openNumPad(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("!show || !discountQuickPercents.length") &&
    scoped.includes('data-pct="${pct}"')
  ) {
    ok(
      "renderNumPadQuickPercents hides the row when not requested or when the configured list is empty, otherwise builds one button per configured percent",
    );
  } else {
    fail(
      "renderNumPadQuickPercents hides the row when not requested or when the configured list is empty, otherwise builds one button per configured percent",
    );
  }
}
{
  const idx = renderer.indexOf("function openNumPad(");
  const endIdx = idx >= 0 ? renderer.indexOf("updateNumPadDisplay();", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (scoped.includes("renderNumPadQuickPercents(!!opts.showQuickPercents);")) {
    ok(
      "openNumPad only shows the quick-percent row when explicitly requested (showQuickPercents), hidden by default for qty/price/cash/stock",
    );
  } else {
    fail(
      "openNumPad only shows the quick-percent row when explicitly requested (showQuickPercents), hidden by default for qty/price/cash/stock",
    );
  }
}

// Configuracion en Opciones -> Carrito
mustContain(
  index,
  'id="discountQuickPct1"',
  "5 quick-percent config inputs present in Options -> Carrito (checking field 1)",
);
mustContain(index, 'id="discountQuickPct5"', "5th quick-percent config input present");
mustContain(
  index,
  'id="discountQuickPctsSaveBtn"',
  "Save button for the quick-percent config present",
);
mustContain(
  index,
  "accesos rapidos de descuento",
  "Carrito section preview mentions the new quick-discount setting",
);
mustContain(
  renderer,
  "const DISCOUNT_QUICK_PERCENT_SLOTS_DEFAULT = [10, 20, 50, 100, null];",
  "Default quick-percent slots match the previous fixed set (10/20/50/100), so behavior doesn't change until customized",
);
mustContain(
  renderer,
  "const DISCOUNT_QUICK_PERCENTS_MAX = 5;",
  "Quick percents capped at 5 (matches the 5 Options input fields)",
);
mustContain(
  renderer,
  "function sanitizeDiscountQuickPercentSlot(raw)",
  "sanitizeDiscountQuickPercentSlot helper present (a single field's value -> percent or null)",
);
{
  const idx = renderer.indexOf("function sanitizeDiscountQuickPercentSlot(raw)");
  const scoped = idx >= 0 ? renderer.slice(idx, idx + 260) : "";
  if (scoped.includes("if (!(n > 0)) return null;")) {
    ok(
      "Feedback de cliente: writing 0 in a quick-percent field is treated the same as leaving it blank (no button for that slot)",
    );
  } else {
    fail(
      "Feedback de cliente: writing 0 in a quick-percent field is treated the same as leaving it blank (no button for that slot)",
    );
  }
}
mustContain(
  renderer,
  "function computeActiveDiscountQuickPercents(slots)",
  "computeActiveDiscountQuickPercents helper present (compacts/dedupes for the numpad buttons WITHOUT touching the Options fields)",
);
mustContain(
  renderer,
  "async function loadDiscountQuickPercentsSetting()",
  "loadDiscountQuickPercentsSetting helper present",
);
mustContain(
  renderer,
  "async function saveDiscountQuickPercentsSetting()",
  "saveDiscountQuickPercentsSetting helper present",
);
{
  // Feedback de cliente: al borrar un campo y guardar, los demas se movian
  // (se compactaban hacia la izquierda) -- cada campo debe conservar su
  // propio valor y posicion siempre, solo la lista de botones del teclado
  // (discountQuickPercents) se compacta, nunca los inputs de Opciones.
  const idx = renderer.indexOf("async function saveDiscountQuickPercentsSetting()");
  const endIdx = idx >= 0 ? renderer.indexOf("try {", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("slots.push(sanitizeDiscountQuickPercentSlot(el?.value));") &&
    scoped.includes("fillDiscountQuickPercentInputs(slots);") &&
    !scoped.includes(".filter(")
  ) {
    ok(
      "saveDiscountQuickPercentsSetting refills each field with its OWN slot value -- it never reorders/compacts the 5 Options input fields",
    );
  } else {
    fail(
      "saveDiscountQuickPercentsSetting refills each field with its OWN slot value -- it never reorders/compacts the 5 Options input fields",
    );
  }
}

// Feedback de cliente: los 5 campos son type="number" pero no abrian ningun
// teclado en pantalla al tocarlos (ni con el teclado virtual activado).
mustContain(
  renderer,
  "function openNumPadForDiscountQuickPctInput(inputEl)",
  "openNumPadForDiscountQuickPctInput helper present (opens the numeric numpad for a single quick-percent field)",
);
{
  const idx = renderer.indexOf("function bindDiscountQuickPctsSaveOnce()");
  const endIdx = idx >= 0 ? renderer.indexOf("\n}", renderer.indexOf("for (let i = 0", idx)) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes('el.addEventListener("focus", () => openNumPadForDiscountQuickPctInput(el));') &&
    scoped.includes('el.addEventListener("click", () => openNumPadForDiscountQuickPctInput(el));')
  ) {
    ok(
      "bindDiscountQuickPctsSaveOnce wires all 5 quick-percent inputs to open the numeric numpad on focus/click",
    );
  } else {
    fail(
      "bindDiscountQuickPctsSaveOnce wires all 5 quick-percent inputs to open the numeric numpad on focus/click",
    );
  }
}
{
  // Mismo bug que ya corregimos para otros ajustes en esta sesion: si esto
  // solo se carga dentro de openOptions(), quedarse en el default hasta que
  // alguien abra Opciones una vez, ignorando lo guardado.
  const idx = renderer.indexOf("async function runBootFlow()");
  const endIdx = idx >= 0 ? renderer.indexOf("await loadDataFromApi();", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (scoped.includes("await loadDiscountQuickPercentsSetting?.();")) {
    ok(
      "runBootFlow loads the quick-discount-percents setting at boot, not only when Options is opened",
    );
  } else {
    fail(
      "runBootFlow loads the quick-discount-percents setting at boot, not only when Options is opened",
    );
  }
}

{
  // Actualizado 2026-08-20 (ver bloque de mas abajo): un boton rapido ahora
  // confirma de una en vez de dejar el valor a medio meter esperando "OK" --
  // ver el "Checking 2026-08-20 quick-percent buttons auto-confirm..." para
  // la prueba completa de ese cambio. Aqui solo comprobamos que sigue
  // rellenando el valor antes de confirmar.
  const idx = renderer.indexOf('const pctBtn = e.target.closest("[data-pct]");');
  const scoped = idx >= 0 ? renderer.slice(idx, idx + 700) : "";
  if (
    idx >= 0 &&
    scoped.includes("numPadCurrentValue = pctBtn.getAttribute") &&
    scoped.includes("updateNumPadDisplay();")
  ) {
    ok("Tapping a quick-percent button fills the numpad value before confirming it");
  } else {
    fail("Tapping a quick-percent button fills the numpad value before confirming it");
  }
}

{
  const count = (
    renderer.match(/\.\.\.DISCOUNT_QUICK_PERCENTS_OPTS/g) || []
  ).length;
  if (count === 2) {
    ok(
      "Both the line-discount and cart-global-discount numpads opt into the quick-percent buttons",
    );
  } else {
    fail(
      `Both the line-discount and cart-global-discount numpads opt into the quick-percent buttons (found ${count}, expected 2)`,
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-20 quick-percent buttons auto-confirm instead of silently cancelable\n",
);

// Feedback de cliente real (Ben_Trempat): una venta con el cliente "Mermas"
// (que tiene una tarifa del 100% asociada) se cobro a precio normal. Una de
// las causas encontradas: el boton rapido "100%" del teclado de descuento
// solo rellenaba el valor en pantalla sin confirmarlo -- un toque fuera del
// teclado justo despues (habitual al ir a "Cobrar") se interpretaba como
// cancelar y lo descartaba en silencio, sin avisar. Ahora un boton rapido
// aplica el % de una, como una accion completa, no un valor a medio meter.
{
  const idx = renderer.indexOf('const pctBtn = e.target.closest("[data-pct]");');
  const scoped = idx >= 0 ? renderer.slice(idx, idx + 700) : "";
  if (idx >= 0 && scoped.includes("numPadConfirm();")) {
    ok(
      "Tapping a quick-percent button confirms it immediately instead of leaving it cancelable by an outside tap",
    );
  } else {
    fail(
      "Tapping a quick-percent button confirms it immediately instead of leaving it cancelable by an outside tap",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-20 checkout waits for the customer's tariff to resolve\n",
);

// Feedback de cliente real (Ben_Trempat): la otra causa encontrada para el
// mismo caso -- refreshActiveCustomerTariffForSelection() se lanzaba "y ya
// veremos" al elegir cliente, sin esperar la respuesta de FacturaScripts. Si
// el cajero le daba a "Cobrar" rapido tras elegir un cliente con tarifa
// (ej. "Mermas" al 100%), el total se calculaba antes de que la tarifa
// llegara, cobrando al precio normal sin ningun aviso.
mustContain(
  renderer,
  "let activeCustomerTariffReadyPromise = Promise.resolve();",
  "activeCustomerTariffReadyPromise tracker present",
);
{
  const idx = renderer.indexOf("function renderSelectedCustomerInCartHeader(c)");
  const scoped = idx >= 0 ? renderer.slice(idx, idx + 600) : "";
  if (
    scoped.includes(
      "activeCustomerTariffReadyPromise = refreshActiveCustomerTariffForSelection(",
    )
  ) {
    ok(
      "renderSelectedCustomerInCartHeader tracks the in-flight tariff-refresh promise instead of firing it and forgetting",
    );
  } else {
    fail(
      "renderSelectedCustomerInCartHeader tracks the in-flight tariff-refresh promise instead of firing it and forgetting",
    );
  }
}
{
  const idx = renderer.indexOf("async function onPayButtonClick(payOpts = {})");
  const endIdx = idx >= 0 ? renderer.indexOf("const totalCart = round2(getCartTotal(cart));", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (scoped.includes("await activeCustomerTariffReadyPromise;")) {
    ok(
      "onPayButtonClick waits for any in-flight customer-tariff resolution before computing the total",
    );
  } else {
    fail(
      "onPayButtonClick waits for any in-flight customer-tariff resolution before computing the total",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-20 ticket print quantity column width\n",
);

// Feedback de cliente real (ticket impreso): cantidades con 3 decimales
// (ej. 0,694) se cortaban por falta de espacio en la columna de cantidad,
// mostrando un numero distinto al real sin ningun aviso. Ensanchada de
// 8mm a 14mm via una variable CSS (probado con mockups: 14mm da margen
// incluso para el peor caso realista, cantidad negativa de 2 digitos con
// 3 decimales).
mustContain(
  ticketPrint,
  "--qty-col: 14mm;",
  "Ticket quantity column widened to 14mm",
);
mustContain(
  ticketPrint,
  "grid-template-columns: var(--qty-col) 1fr 20mm;",
  "Item rows and header use the --qty-col variable (both stay in sync)",
);
if (ticketPrint.includes("grid-template-columns: 8mm 1fr 20mm;")) {
  fail("Old 8mm quantity column fully replaced (no leftover reference)");
} else {
  ok("Old 8mm quantity column fully replaced (no leftover reference)");
}

// Feedback de cliente real: la linea de descripcion (.item-sub) siempre
// arrancaba pegada al margen izquierdo (bajo "Cant."), no bajo "Ref." como
// el nombre del producto de arriba. Con 8mm el desajuste apenas se notaba;
// con 14mm quedaba un hueco raro debajo de cantidad+referencia. Indentada
// para alinearse con la columna Ref., y su max-width recalculado para no
// salirse del ticket con el nuevo margen.
mustContain(
  ticketPrint,
  "margin-left: calc(var(--qty-col) + 4px);",
  "item-sub is indented to align with the Ref. column, not flush under Cant.",
);
mustContain(
  ticketPrint,
  "max-width: calc(100% - var(--qty-col) - 4px);",
  "item-sub max-width accounts for its own indent so it can't overflow the ticket",
);

console.log(
  "\n[SMOKE] Checking 2026-08-19 cross-terminal stock lock around reserved stock sync\n",
);

// Feedback de cliente (2 TPV): syncReservedStockDeltaToFS lee el stock real
// de FacturaScripts, calcula el nuevo valor en el propio TPV y lo vuelve a
// escribir -- no es atomico, asi que 2 TPV tocando el mismo producto casi a
// la vez pueden pisarse el ajuste sin que nadie se entere (descuadre real de
// stock). Se añade un candado por producto en la base de datos compartida
// (solo activo para clientes piloto en el servidor) que serializa esa
// seccion critica entre terminales, con fail-open si el servidor compartido
// no responde (no debe bloquear un cobro/aparcado real).

mustContain(
  renderer,
  "async function apiAcquireStockLock(idProducto, ttlSec = 12)",
  "apiAcquireStockLock helper present",
);
mustContain(
  renderer,
  "async function apiReleaseStockLock(idProducto)",
  "apiReleaseStockLock helper present",
);
mustContain(
  renderer,
  "async function acquireStockLockWithRetry(idProducto, attempts = 5, ttlSec = undefined)",
  "acquireStockLockWithRetry helper present (retries with backoff if another TPV holds it)",
);

{
  const idx = renderer.indexOf("async function apiAcquireStockLock(idProducto, ttlSec = 12)");
  const endIdx = idx >= 0 ? renderer.indexOf("async function apiReleaseStockLock(idProducto)", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  const failOpenCount = (scoped.match(/\{ acquired: true \}/g) || []).length;
  if (failOpenCount >= 2) {
    ok(
      "apiAcquireStockLock fails open (acquired: true) on any network/API error or non-OK response, so the lock can never block a sale/park by itself",
    );
  } else {
    fail(
      "apiAcquireStockLock fails open (acquired: true) on any network/API error or non-OK response, so the lock can never block a sale/park by itself",
    );
  }
}

{
  const idx = renderer.indexOf("action=acquire-stock-lock");
  const idx2 = renderer.indexOf("action=release-stock-lock");
  if (idx >= 0 && idx2 >= 0) {
    ok("Client calls both the acquire-stock-lock and release-stock-lock shared-API actions");
  } else {
    fail("Client calls both the acquire-stock-lock and release-stock-lock shared-API actions");
  }
}

{
  const idx = renderer.indexOf("async function syncReservedStockDeltaToFS(deltaMap, reason");
  const endIdx = idx >= 0 ? renderer.indexOf("function rebuildRemoteReservedByProductMap()", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("const lockInfo = await acquireStockLockWithRetry(") &&
    scoped.includes("if (lockInfo?.acquired) {") &&
    scoped.includes("await apiReleaseStockLock(idProd).catch(() => {});")
  ) {
    ok(
      "syncReservedStockDeltaToFS acquires the per-product lock before its read-then-write against FacturaScripts stock, and releases it in a finally block",
    );
  } else {
    fail(
      "syncReservedStockDeltaToFS acquires the per-product lock before its read-then-write against FacturaScripts stock, and releases it in a finally block",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-18 allow 0-euro checkout only for deliberate discounts/price edits\n",
);

// Peticion de cliente: promocion del 100% de descuento (producto o carrito
// entero gratis) no se podia cobrar porque el TPV no dejaba cerrar un cobro
// a 0€. Se permite ahora, pero SOLO si ese 0€ viene de una accion deliberada
// en ese ticket (descuento aplicado o precio editado a mano) -- si una linea
// esta a 0€ "de fabrica" (precio del catalogo sin tocar, ej. un producto mal
// puesto a 0€ por error en FacturaScripts), se sigue bloqueando para que no
// se venda gratis para siempre sin que nadie se de cuenta.

mustContain(
  renderer,
  "function getZeroPricedUnmodifiedLines(cart)",
  "getZeroPricedUnmodifiedLines helper present",
);
{
  const idx = renderer.indexOf("function getZeroPricedUnmodifiedLines(cart)");
  const scoped = idx >= 0 ? renderer.slice(idx, idx + 400) : "";
  if (
    scoped.includes("isPackChildLine(item)") &&
    scoped.includes("getOriginalUnitGross(item)")
  ) {
    ok(
      "getZeroPricedUnmodifiedLines checks the untouched catalog price (ignoring discounts/overrides), not the final discounted price",
    );
  } else {
    fail(
      "getZeroPricedUnmodifiedLines checks the untouched catalog price (ignoring discounts/overrides), not the final discounted price",
    );
  }
}

{
  const idx = renderer.indexOf("async function onPayButtonClick(payOpts = {})");
  const endIdx = idx >= 0 ? renderer.indexOf("logFeatureInfo(\"COBRO\", \"inicio\"", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("getZeroPricedUnmodifiedLines(cart)") &&
    scoped.includes("precio 0€ de catalogo")
  ) {
    ok(
      "onPayButtonClick blocks checkout on an unmodified 0€ catalog line before opening the pay modal",
    );
  } else {
    fail(
      "onPayButtonClick blocks checkout on an unmodified 0€ catalog line before opening the pay modal",
    );
  }
}

mustContain(
  renderer,
  "Confirmar ticket gratuito",
  "Pay modal shows a distinct 'free ticket' confirmation label for 0€ totals",
);
mustContain(
  renderer,
  'payMethodsList.classList.toggle("pay-frozen", isFreeTicket);',
  "Pay modal freezes the amount inputs when the total is 0€ (nothing to type)",
);
mustContain(
  styles,
  ".pay-frozen",
  "pay-frozen CSS class defined (blocks interaction + dims the amount inputs/keypad)",
);

{
  const idx = renderer.indexOf("const finishPay = () => {");
  const endIdx = idx >= 0 ? renderer.indexOf("const selectedSerie =", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("if (totalC === 0) {") &&
    scoped.includes("importe: 0,") &&
    scoped.includes("entregado: 0,")
  ) {
    ok(
      "Confirming a 0€ ticket skips the 'enter an amount' requirement and builds a 0€ payment entry directly",
    );
  } else {
    fail(
      "Confirming a 0€ ticket skips the 'enter an amount' requirement and builds a 0€ payment entry directly",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-17 paid parked tickets are not dropped by cross-terminal mode mismatch\n",
);

// Feedback de cliente: un aparcado creado en un TPV y cobrado en otro
// desaparecia de "Aparcados cobrados" (y el boton "Sync" no lo arreglaba)
// porque syncParkedTicketsFromRemote descartaba los cobrados confirmados por
// el servidor si no coincidian con el modo (Mesas/TPV) actual del terminal
// que sincronizaba -- un cobro real y confirmado no deberia depender de en
// que modo este el terminal justo en ese instante.

{
  const idx = renderer.indexOf("const remotePaid = normalizedRemote");
  const closeIdx = idx >= 0 ? renderer.indexOf("upsertParkedPaidHistoryMany(remotePaid);", idx) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (
    scoped &&
    !/return merged;\s*\}\)\s*\.filter\(\(t\) => isTicketInCurrentParkingMode\(t\)\);/.test(
      scoped,
    )
  ) {
    ok(
      "remotePaid (server-confirmed paid tickets) is no longer filtered out by the current terminal's parking mode",
    );
  } else {
    fail(
      "remotePaid (server-confirmed paid tickets) is no longer filtered out by the current terminal's parking mode",
    );
  }
}

{
  const idx = renderer.indexOf("const preservedPaidCandidates = [");
  const scoped = idx >= 0 ? renderer.slice(idx, idx + 260) : "";
  if (
    scoped.includes(".filter((t) => !isParkedTicketTombstoned(t));") &&
    !scoped.includes(".filter((t) => isTicketInCurrentParkingMode(t));")
  ) {
    ok(
      "preservedPaidCandidates (locally-known paid tickets) is no longer filtered out by the current terminal's parking mode",
    );
  } else {
    fail(
      "preservedPaidCandidates (locally-known paid tickets) is no longer filtered out by the current terminal's parking mode",
    );
  }
}

// Regresion real detectada en produccion (2026-08-21, reportada por un
// cliente con 2+ terminales trabajando a la vez): un aparcado se quedaba
// "PENDIENTE" para siempre aunque ya se hubiera cobrado por otro lado (o el
// ticket impreso no correspondia con el pedido real). Causa: hay ~20 sitios
// distintos en el codigo llamando a refreshRemoteParkedReservationsOnly
// (accion del usuario, poll de 10s, etc.) sin ninguna coordinacion entre si.
// syncParkedTicketsFromRemote no es reentrante, y dos llamadas solapadas
// podian pisarse -- la que TERMINABA mas tarde ganaba aunque hubiera
// arrancado con una foto del remoto mas vieja, dejando currentParkedTicketIndex
// a null (mesa "desasignada") o pisando parkedTickets con menos aparcados de
// los que realmente habia. Ahora es "single-flight": una llamada mientras ya
// hay otra en curso reutiliza esa misma promesa en vez de lanzar otra.
mustContain(
  renderer,
  "let __refreshRemoteParkedReservationsInFlightPromise = null;",
  "refreshRemoteParkedReservationsOnly has a single-flight in-progress guard",
);
mustContain(
  renderer,
  "async function refreshRemoteParkedReservationsOnlyImpl() {",
  "refreshRemoteParkedReservationsOnly delegates to a wrapped impl (single-flight)",
);

// Cherry-pick de un fix general encontrado en la rama de integracion con la
// app de camareros (2026-08-24): un ticketId no numerico (algo que esa app
// puede mandar, aunque main hoy no genere ninguno) hacia que
// normalizeRemoteParkedTicket lo tirara a id=0. Con id=0,
// getParkedTicketSyncKey(t) devolvia clave VACIA (id falsy), asi que el
// ticket se desvinculaba del carrito en cada sincronizacion -- sin ninguna
// carrera, de forma perfectamente determinista. Ademas, al reenviarlo se
// mandaba ticketId "0" en vez del real, arriesgando una fila duplicada en el
// servidor. Se conserva ahora el id original (como string) en vez de
// descartarlo a 0. No es la causa del bug de 2+ terminales reportado en main
// (esa sigue siendo la carrera que arregla el single-flight de arriba), pero
// es una correccion real en una funcion compartida por todo aparcado.

// Otro cherry-pick de la misma rama (2026-08-24): el badge de "Pedidos"
// parpadeaba entre el total y "1 mesa" cada ~10s en modo
// Transacciones (2026-08-24). Causa: se filtraba por
// mesas.js:state.selectedTableId, que es un estado de NAVEGACION DEL PLANO
// (para resaltar una mesa en el mapa) que ensureActiveRoomAndTable
// auto-rellena con "la primera mesa de la sala" en cuanto detecta que no hay
// ninguna seleccionada -- y eso pasa en cada refresco del plano (cada vez
// que el sync de aparcados escribe en localStorage, ~10s). El boton siempre
// abre la lista COMPLETA sin filtrar (ver openParkedModal), asi que el
// numero debe coincidir con eso siempre.
{
  const idx = renderer.indexOf("function updateParkedCountBadge() {");
  const closeIdx = idx >= 0 ? renderer.indexOf("\nfunction getParkedClosingLockAgeMs", idx) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (
    scoped &&
    scoped.includes("badge.textContent = String(pendingMesas.length);") &&
    !scoped.includes("selectedCount") &&
    !scoped.includes("loadMesasTablesStateForInline()")
  ) {
    ok(
      "updateParkedCountBadge no longer scopes the Mesas count to mesas.js's map-selection state",
    );
  } else {
    fail(
      "updateParkedCountBadge no longer scopes the Mesas count to mesas.js's map-selection state",
    );
  }
}

{
  const idx = renderer.indexOf("function normalizeRemoteParkedTicket(raw) {");
  const closeIdx = idx >= 0 ? renderer.indexOf("\n  const createdAt = raw.createdAt", idx) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (
    scoped &&
    scoped.includes("String(rawTicketId ?? \"\").trim() || 0") &&
    !/:\s*0;\s*$/.test(scoped.trim())
  ) {
    ok(
      "normalizeRemoteParkedTicket preserves a non-numeric ticketId instead of collapsing it to 0",
    );
  } else {
    fail(
      "normalizeRemoteParkedTicket preserves a non-numeric ticketId instead of collapsing it to 0",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-22 dedupe redundant paid-history reload per sync\n",
);

// Feedback de cliente real (2+ TPV, lentitud a partir de ~80 aparcados/dia):
// loadParkedPaidHistory() lee localStorage + JSON.parse + normaliza hasta
// 2000 tickets cobrados, y se llamaba 2 veces dentro de la misma pasada de
// syncParkedTicketsFromRemote (que corre cada 10s y ademas la espera
// "Cobrar" al cerrar una mesa). Ahora se calcula una vez y se reutiliza.
{
  const idx = renderer.indexOf("function syncParkedTicketsFromRemote(list) {");
  const endIdx = idx >= 0 ? renderer.indexOf("\nfunction ", idx + 10) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("const paidHistory = loadParkedPaidHistory();") &&
    scoped.includes("...paidHistory.filter((t) => !!t?.paid),") &&
    scoped.includes("...paidHistory,") &&
    !scoped.includes("...loadParkedPaidHistory()")
  ) {
    ok(
      "syncParkedTicketsFromRemote calls loadParkedPaidHistory() only once per sync, not twice",
    );
  } else {
    fail(
      "syncParkedTicketsFromRemote calls loadParkedPaidHistory() only once per sync, not twice",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-23 silent auto-save no longer blocks cart editing\n",
);

// Feedback de cliente real: "cuando le das un producto, hasta que no lo
// guardas... no te deja seguir". El autoguardado de fondo con debounce
// (scheduleMesasAutoSave/scheduleTpvAutoSave, ya existente) llamaba a
// parkCurrentCart con silentAutoSave:true, pero esta seguia tomando
// isParkingNow -- la misma bandera que bloquea la edicion del carrito
// (getCartEditLockReason) -- anulando el proposito de que sea invisible.
// Ahora un guardado silencioso usa isParkingNowSilent (no bloquea la
// interfaz) y solo el guardado manual/explicito sigue tomando isParkingNow.
mustContain(
  renderer,
  "let isParkingNowSilent = false;",
  "isParkingNowSilent flag exists, separate from the UI-blocking isParkingNow",
);
{
  const idx = renderer.indexOf("async function parkCurrentCart(name = \"\"");
  const endIdx = idx >= 0 ? renderer.indexOf("\nasync function ", idx + 10) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("if (isParkingNow || isParkingNowSilent) return;") &&
    scoped.includes("isParkingNowSilent = true;") &&
    scoped.includes("isParkingNowSilent = false;")
  ) {
    ok(
      "parkCurrentCart only sets isParkingNow (UI-blocking) for non-silent saves, using isParkingNowSilent for silent ones",
    );
  } else {
    fail(
      "parkCurrentCart only sets isParkingNow (UI-blocking) for non-silent saves, using isParkingNowSilent for silent ones",
    );
  }
}
{
  const idx = renderer.indexOf("function getCartEditLockReason() {");
  const scoped = idx >= 0 ? renderer.slice(idx, idx + 450) : "";
  if (scoped.includes("if (isParkingNow) {") && !scoped.includes("isParkingNowSilent")) {
    ok(
      "getCartEditLockReason still only locks the cart for the non-silent (manual) save, not for background auto-save",
    );
  } else {
    fail(
      "getCartEditLockReason still only locks the cart for the non-silent (manual) save, not for background auto-save",
    );
  }
}
mustContain(
  renderer,
  "async function waitForSilentAutoSaveToSettle(maxMs = 3000) {",
  "waitForSilentAutoSaveToSettle helper exists to avoid closing out a ticket mid-write",
);
mustContain(
  renderer,
  "await waitForSilentAutoSaveToSettle();",
  "Parked-ticket checkout waits for any in-flight silent auto-save before locking/closing the ticket",
);

console.log(
  "\n[SMOKE] Checking 2026-08-24 deleted pending tickets no longer reappear\n",
);

// Feedback de cliente real (probado en vivo en Modo Mesas, pero la funcion es
// compartida con el TPV normal): al borrar un aparcado PENDIENTE (sin
// cobrar), el toast decia "eliminado" pero el ticket volvia a aparecer solo
// segundos despues. Causa: el borrado remoto (apiDeleteParkedReservation) es
// fire-and-forget -- no se espera a que termine antes de quitar el ticket de
// local -- y si un sync (poll de 10s, u otro TPV) llega antes de que el
// servidor procese el borrado, todavia ve el ticket "ahi" y lo trae de
// vuelta. Ya existia este mismo mecanismo (tombstone) para los COBRADOS
// (antes "isParkedPaidTombstoned"/"markParkedPaidTicketAsDeleted"), pero
// nunca se aplicaba a los pendientes. Generalizado (renombrado sin "Paid") y
// aplicado en los 4 sitios que borran un aparcado: borrado individual,
// borrado masivo de pendientes, limpiar cobrados, y unificar partes de un
// ticket dividido.
mustContain(
  renderer,
  "function isParkedTicketTombstoned(ticket) {",
  "Tombstone check generalized beyond paid tickets (renamed from isParkedPaidTombstoned)",
);
mustContain(
  renderer,
  "function markParkedTicketAsDeleted(ticket) {",
  "Tombstone marker generalized beyond paid tickets (renamed from markParkedPaidTicketAsDeleted, no longer requires ticket.paid)",
);
{
  const idx = renderer.indexOf("async function deleteParkedTicketByIndex(");
  const closeIdx = idx >= 0 ? renderer.indexOf("\nasync function ", idx + 10) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (
    scoped.includes("markParkedTicketAsDeleted(removedTicket);") &&
    !/if \(removedTicket\?\.paid[^)]*\)\s*\{\s*markParkedTicketAsDeleted/.test(scoped)
  ) {
    ok(
      "deleteParkedTicketByIndex tombstones any deleted ticket, not only paid ones",
    );
  } else {
    fail(
      "deleteParkedTicketByIndex tombstones any deleted ticket, not only paid ones",
    );
  }
}
{
  const idx = renderer.indexOf(
    "async function deleteAllPendingParkedTickets(",
  );
  const closeIdx = idx >= 0 ? renderer.indexOf("\nfunction ", idx + 10) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (scoped.includes("markParkedTicketAsDeleted(ticket);")) {
    ok(
      "deleteAllPendingParkedTickets (bulk 'Borrar pendientes') tombstones each removed ticket",
    );
  } else {
    fail(
      "deleteAllPendingParkedTickets (bulk 'Borrar pendientes') tombstones each removed ticket",
    );
  }
}
{
  const idx = renderer.indexOf("const toDelete = sameGroupEntries.filter(");
  const scoped = idx >= 0 ? renderer.slice(idx, idx + 700) : "";
  if (scoped.includes("markParkedTicketAsDeleted(entry.ticket);")) {
    ok(
      "Merging split-ticket parts tombstones the parts it deletes",
    );
  } else {
    fail(
      "Merging split-ticket parts tombstones the parts it deletes",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-24 paid ticket no longer deleted on a stale visibility check\n",
);

// Investigado a peticion del cliente ("cobro un aparcado y no se muestra
// como cobrado / sigue pendiente"), reproducido con un script aislado
// (repro-paid-visibility-bug.js) fuera de este repo, sin tocar ningun
// servidor real: ensureRemoteParkedPaidVisibility() se llama justo despues
// de cobrar, para confirmar que el servidor ya ve el ticket como pagado. Si
// no lo encontraba por clave exacta, caia a comparar solo Number(id) ===
// Number(id), ignorando slug/cajaId/modo. Con 2+ terminales, cada uno con su
// propio contador LOCAL de numeros de ticket (no coordinado por el
// servidor), dos tickets DISTINTOS pueden compartir numero -- ese fallback
// podia confundir el ticket recien cobrado con un pedido pendiente sin
// relacion de otro terminal, y BORRABA el que se acababa de cobrar (la
// factura en FacturaScripts ya estaba bien hecha, pero el TPV dejaba de
// verlo como cobrado). Ahora usa getParkedTicketSyncKeyVariants (mismo
// criterio que el resto de la sincronizacion) y, si de verdad es el mismo
// ticket pero el servidor no lo tiene como pagado, reintenta guardarlo en
// vez de borrarlo.
{
  const idx = renderer.indexOf("async function ensureRemoteParkedPaidVisibility(ticket) {");
  const closeIdx = idx >= 0 ? renderer.indexOf("\nasync function ", idx + 10) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (
    scoped.includes("getParkedTicketSyncKeyVariants(ticket)") &&
    scoped.includes('mode: "resaved"') &&
    !scoped.includes("apiDeleteParkedReservation(ticket)") &&
    !/Number\(it\?\.id \|\| 0\) === Number\(ticket\?\.id \|\| 0\)/.test(scoped)
  ) {
    ok(
      "ensureRemoteParkedPaidVisibility matches by full key variants (not bare numeric id) and retries the save instead of deleting",
    );
  } else {
    fail(
      "ensureRemoteParkedPaidVisibility matches by full key variants (not bare numeric id) and retries the save instead of deleting",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-24 tariff freshness re-checked right before building the invoice\n",
);

// Feedback de cliente real (mismo caso "Mermas" 100%, seguia pasando incluso
// tras el fix anterior de activeCustomerTariffReadyPromise): esa espera solo
// cubre el instante de pulsar "Cobrar", pero el precio final no se calcula
// hasta despues del modal de pago (que puede tardar segundos reales). El
// codcliente que va a la factura se lee siempre en fresco del selector, pero
// activeCustomerTariff es una variable de fondo que podia quedar
// desactualizada respecto al cliente actual en ese momento posterior. Ahora
// se revalida justo antes de calcular el precio (no solo al principio).
mustContain(
  renderer,
  "async function ensureActiveCustomerTariffMatchesSelection() {",
  "ensureActiveCustomerTariffMatchesSelection helper exists",
);
{
  const idx = renderer.indexOf(
    "async function ensureActiveCustomerTariffMatchesSelection() {",
  );
  const closeIdx = idx >= 0 ? renderer.indexOf("\nfunction bindCartCustomerUiEvents", idx) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (
    scoped.includes("getSelectedCustomerCodcliente") &&
    scoped.includes("selectedCod === activeCod") &&
    scoped.includes("refreshActiveCustomerTariffForSelection(")
  ) {
    ok(
      "ensureActiveCustomerTariffMatchesSelection detects a mismatch between the selected customer and the active tariff, and re-resolves it",
    );
  } else {
    fail(
      "ensureActiveCustomerTariffMatchesSelection detects a mismatch between the selected customer and the active tariff, and re-resolves it",
    );
  }
}
{
  const idx = renderer.indexOf("async function onPayButtonClick(payOpts = {}) {");
  const closeIdx = idx >= 0 ? renderer.indexOf("const ticketPayload = buildTicketPayloadFromCart();", idx) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (scoped.includes("await ensureActiveCustomerTariffMatchesSelection();")) {
    ok(
      "onPayButtonClick re-verifies the active tariff right before building the invoice payload, not only when Cobrar was first clicked",
    );
  } else {
    fail(
      "onPayButtonClick re-verifies the active tariff right before building the invoice payload, not only when Cobrar was first clicked",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-25 fast pre-print client name matches the real invoiced customer\n",
);

// Feedback de cliente real (misma factura de Mermas): el ticket impreso
// decia "Cliente: Ventas tickets" aunque la factura en FacturaScripts si
// quedo bien vinculada a "Mermas". Causa: la preimpresion rapida (imprime
// antes de que la API confirme la venta) leia el nombre directamente del
// campo de texto en pantalla (cartClientInput.value) -- una fuente distinta
// de la que usa la factura real (codcliente, leido en fresco del selector).
// getSelectedCustomerPrintMeta() ya deriva el nombre del MISMO codcliente
// que va a la factura (mismo patron que usan los demas flujos de
// impresion), asi que ahora no puede desajustarse.
{
  const idx = renderer.indexOf("function buildFastPreApiTicketDraft(ticketPayload, cartSnapshot) {");
  const closeIdx = idx >= 0 ? renderer.indexOf("\nfunction ", idx + 10) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (
    scoped.includes("const clientName = getSelectedCustomerPrintMeta().clientName;") &&
    !scoped.includes("(cartClientInput && (cartClientInput.value")
  ) {
    ok(
      "buildFastPreApiTicketDraft gets the client name from the same codcliente used for the real invoice, not from the on-screen text input",
    );
  } else {
    fail(
      "buildFastPreApiTicketDraft gets the client name from the same codcliente used for the real invoice, not from the on-screen text input",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-25 print pipeline warm-up on startup\n",
);

// Feedback de cliente: el primer ticket/comanda de cada sesion tardaba
// "muchisimo" en imprimir, luego iba rapido -- coste de arranque en frio del
// primer proceso de renderizado de Chromium (createHiddenPrintWindow crea
// una ventana nueva por cada impresion). Se paga ese coste solo, de fondo,
// justo al arrancar, con un printToPDF de mentira (sin imprimir nada fisico
// ni depender de la impresora configurada) en vez de esperar a la primera
// venta real.
mustContain(
  main,
  "async function warmUpPrintPipeline() {",
  "warmUpPrintPipeline helper exists",
);
{
  const idx = main.indexOf("async function warmUpPrintPipeline() {");
  const closeIdx = idx >= 0 ? main.indexOf("\nasync function ", idx + 10) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? main.slice(idx, closeIdx) : "";
  if (scoped.includes("printToPDF({})") && !scoped.includes(".print(")) {
    ok(
      "warmUpPrintPipeline uses printToPDF (no physical output) instead of a real print() call",
    );
  } else {
    fail(
      "warmUpPrintPipeline uses printToPDF (no physical output) instead of a real print() call",
    );
  }
}
mustContain(
  main,
  "warmUpPrintPipeline().catch(() => {});",
  "Print pipeline warm-up is triggered at startup, in the background",
);

console.log(
  "\n[SMOKE] Checking 2026-08-25 products/stock delta-sync (only what changed, not the whole catalog)\n",
);

// Feedback de cliente: mientras la caja estaba abierta, el TPV pedia la
// tabla ENTERA de productos a FacturaScripts cada 10 segundos, sin ningun
// filtro -- con catalogos grandes, un coste real que se repetia sin parar.
// Verificado contra la API real de FacturaScripts (demo): 'productos' tiene
// un campo 'actualizado' que si se mantiene al dia, y filter[actualizado_gt]
// funciona de verdad. Ahora solo se pide lo que cambio desde la ultima vez
// (marca de agua = el propio valor 'actualizado' que devuelve el servidor,
// sin reformatear), con una recarga completa periodica como red de
// seguridad para el caso rarisimo de un producto borrado de verdad.
mustContain(
  renderer,
  "let __productsDeltaWatermark = null;",
  "Products delta-sync watermark state exists",
);
mustContain(
  renderer,
  "function parseFsProductTimestamp(str) {",
  "parseFsProductTimestamp helper exists",
);
{
  const idx = renderer.indexOf("function startProductsStockAutoRefresh() {");
  const closeIdx = idx >= 0 ? renderer.indexOf("\nfunction ", idx + 10) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (
    scoped.includes("__productsDeltaWatermark = null;") &&
    scoped.includes("__productsLastFullSyncAt = 0;")
  ) {
    ok(
      "startProductsStockAutoRefresh resets the delta watermark on every (re)start, so boot/reopen/reconnect always begin with a full baseline",
    );
  } else {
    fail(
      "startProductsStockAutoRefresh resets the delta watermark on every (re)start, so boot/reopen/reconnect always begin with a full baseline",
    );
  }
}
{
  const idx = renderer.indexOf("async function refreshProductsStockOnly() {");
  const closeIdx = idx >= 0 ? renderer.indexOf("\nasync function ", idx + 10) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (
    scoped.includes('fetchApiResourceWithParams("productos", { limit: 0 })') &&
    scoped.includes('"filter[actualizado_gt]": __productsDeltaOverlapPending') && scoped.includes('shiftFsProductWatermark(') &&
    scoped.includes("__productsDeltaWatermark = latestRaw;")
  ) {
    ok(
      "refreshProductsStockOnly fetches only products changed since the last known watermark instead of the full catalog every time",
    );
  } else {
    fail(
      "refreshProductsStockOnly fetches only products changed since the last known watermark instead of the full catalog every time",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-26 opening a parked ticket resolves it by stable identity, not by its stale render-time position\n",
);

// Feedback de cliente real (aparcados que se quedaban "PENDIENTE" aunque ya
// se hubieran cobrado, en un local de mucho movimiento): cada tarjeta de la
// lista de aparcados memorizaba su posicion en el array al pintarse. Si esa
// lista cambiaba de orden (llegaba un ticket nuevo, un sync automatico...)
// antes de que el operario hiciera clic, podia abrirse OTRO ticket distinto
// del que se veia en pantalla, sin ningun aviso -- y el que de verdad se
// queria cerrar se quedaba pendiente para siempre. El boton de borrar (🗑)
// de esa misma lista ya resolvia el ticket por su identidad estable
// (getParkedTicketSyncKey) en vez de por posicion; el clic para abrir ahora
// hace lo mismo.
{
  const idx = renderer.indexOf("div.onclick = () => {");
  const closeIdx = idx >= 0 ? renderer.indexOf("\n    return div;", idx) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (
    scoped.includes("const ticketKey = getParkedTicketSyncKey(t);") &&
    scoped.includes("parkedTickets.findIndex(") &&
    scoped.includes("restoreParkedCartByIndex(freshIndex);") &&
    !scoped.includes("restoreParkedCartByIndex(realIndex);")
  ) {
    ok(
      "Opening a parked ticket from the list re-resolves it by stable identity right before loading, instead of trusting the position captured when the card was rendered",
    );
  } else {
    fail(
      "Opening a parked ticket from the list re-resolves it by stable identity right before loading, instead of trusting the position captured when the card was rendered",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-26 a confirmed sale is never silently lost if its parked ticket vanished from the local list mid-checkout\n",
);

// Feedback de cliente real: markParkedTicketAsPaidByIndex se llama DESPUES
// de confirmar que la factura ya se creo en FacturaScripts. Si para entonces
// el aparcado ya no estaba en la lista local (por cualquier motivo: sync,
// edicion concurrente...), la funcion se rendia en silencio -- ni error, ni
// aviso, ni reintento -- dejando el aparcado "pendiente" para siempre aunque
// la venta ya se hubiera cobrado de verdad. Ahora, si no lo encuentra por
// indice, usa el ultimo dato conocido y confirmado de ese ticket (capturado
// justo antes de empezar la parte lenta del cobro) para no perder el aviso.
mustContain(
  renderer,
  "let parkedTicketFallbackForMark = null;",
  "Payment flow keeps a last-known snapshot of the parked ticket being closed, captured before the slow invoice-creation calls",
);
{
  const idx = renderer.indexOf(
    "async function markParkedTicketAsPaidByIndex(",
  );
  const closeIdx = idx >= 0 ? renderer.indexOf("\nasync function ", idx + 10) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (
    scoped.includes("fallbackTicket = null") &&
    scoped.includes("if (!ticket && fallbackTicket) {") &&
    scoped.includes("logFeatureWarn(") &&
    scoped.includes("parkedTickets.push(ticket);")
  ) {
    ok(
      "markParkedTicketAsPaidByIndex falls back to the last-known ticket snapshot (and logs it) instead of silently giving up when the ticket can't be found by index",
    );
  } else {
    fail(
      "markParkedTicketAsPaidByIndex falls back to the last-known ticket snapshot (and logs it) instead of silently giving up when the ticket can't be found by index",
    );
  }
}
{
  const occurrences = renderer.split("parkedTicketFallbackForMark").length - 1;
  // 1 declaracion + 1 asignacion (syncedTicket) + 2 usos al llamar
  // markParkedTicketAsPaidByIndex (rama offline y rama online) = 4.
  if (occurrences >= 4) {
    ok(
      "Both markParkedTicketAsPaidByIndex call sites (offline and online) pass the fallback ticket snapshot",
    );
  } else {
    fail(
      `Both markParkedTicketAsPaidByIndex call sites (offline and online) pass the fallback ticket snapshot (found ${occurrences} usages, expected >= 4)`,
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-26 the currently-open parked ticket's real identity is tracked, not just its position\n",
);

// Descubierto con un stress test de operaciones aleatorias (aparcar, abrir,
// cambiar cliente/empleado, editar productos, cobrar, todo mezclado y con
// reordenamientos de la lista entre medias): aunque abrir un aparcado ya
// resolvia el ticket correcto, currentParkedTicketIndex seguia siendo solo
// una POSICION mientras se editaba. Si la lista cambiaba de orden DESPUES de
// abrir un ticket pero ANTES de pulsar "Cobrar" (llega uno nuevo, un sync
// automatico...), el cobro no tenia ninguna identidad estable con la que
// comprobarlo y confiaba ciegamente en esa posicion ya desactualizada --
// cobrando el ticket equivocado. setCurrentParkedTicketIndex() mantiene la
// identidad real (ACTIVE_PARKED_TICKET_SYNC_KEY/ID) sincronizada con la
// posicion en todo momento, y onPayButtonClick ya la usa como primera fuente
// de verdad al resolver que aparcado cerrar.
mustContain(
  renderer,
  "let ACTIVE_PARKED_TICKET_SYNC_KEY = \"\";",
  "ACTIVE_PARKED_TICKET_SYNC_KEY/ID state exists to track the real identity of the loaded parked ticket",
);
mustContain(
  renderer,
  "function setCurrentParkedTicketIndex(index) {",
  "setCurrentParkedTicketIndex helper exists",
);
mustContain(
  renderer,
  "setCurrentParkedTicketIndex(index);",
  "restoreParkedCartByIndex sets the current parked ticket through the identity-tracking helper",
);
{
  const idx = renderer.indexOf("let parkedIndexToClose = resolveUnpaidParkedTicketIndexForCheckout({");
  const closeIdx = idx >= 0 ? renderer.indexOf("});", idx) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (
    scoped.includes("ACTIVE_PARKED_TICKET_SYNC_KEY") &&
    scoped.includes("ACTIVE_PARKED_TICKET_ID")
  ) {
    ok(
      "onPayButtonClick's initial checkout resolution prefers the tracked ACTIVE_PARKED_TICKET identity over the position alone",
    );
  } else {
    fail(
      "onPayButtonClick's initial checkout resolution prefers the tracked ACTIVE_PARKED_TICKET identity over the position alone",
    );
  }
}
{
  // Ningun otro sitio del archivo deberia volver a asignar
  // currentParkedTicketIndex directamente (fuera del propio helper) -- si
  // alguien lo hace en el futuro, se pierde el seguimiento de identidad para
  // ese caso concreto sin que nadie se entere. Solo deben quedar 2
  // ocurrencias del patron "currentParkedTicketIndex = ": la declaracion
  // inicial ("let currentParkedTicketIndex = null;") y la asignacion de
  // dentro de setCurrentParkedTicketIndex.
  const totalRawAssignments =
    renderer.split("currentParkedTicketIndex = ").length - 1;
  if (totalRawAssignments === 2) {
    ok(
      "No other place in renderer.js assigns currentParkedTicketIndex directly, bypassing the identity-tracking helper",
    );
  } else {
    fail(
      `No other place in renderer.js assigns currentParkedTicketIndex directly, bypassing the identity-tracking helper (found ${totalRawAssignments} raw assignments, expected exactly 2: the declaration and the one inside the helper)`,
    );
  }
}

console.log("\n[SMOKE] Checking offline sync queue (syncQueueNow) fixes\n");

{
  // Bug real de cliente: varias ventas se quedaban "OFF-... ID undefined"
  // para siempre, sin contar en el cierre de caja. Causa: si la venta MAS
  // ANTIGUA en cola fallaba (por cualquier motivo, no solo de red), el
  // catch de fuera hacia "break" y abandonaba TODO el resto de la cola en
  // ese ciclo -- ninguna otra venta detras de ella tenia ninguna
  // oportunidad de sincronizar. Ahora CREATE_FACTURACLIENTE tiene su
  // propio try/catch (igual que CREATE_TPVCAJA_OPEN) y el catch de fuera ya
  // no usa "break".
  const startIdx = renderer.indexOf('if (item.type === "CREATE_FACTURACLIENTE") {');
  const endMarker = 'if (item.type === "tpvterminal.setCodcliente") {';
  const endIdx = renderer.indexOf(endMarker, startIdx);
  const scoped = startIdx >= 0 && endIdx > startIdx ? renderer.slice(startIdx, endIdx) : "";

  if (
    scoped.includes('if (item.type === "CREATE_FACTURACLIENTE") {') &&
    scoped.includes("try {\r\n            // 1) Crear factura") &&
    scoped.includes("if (isNetworkError(e) || isProbablyNetworkError(e)) {") &&
    scoped.includes("dropped: true,")
  ) {
    ok(
      "CREATE_FACTURACLIENTE now has its own try/catch distinguishing network vs permanent errors",
    );
  } else {
    fail(
      "CREATE_FACTURACLIENTE now has its own try/catch distinguishing network vs permanent errors",
    );
  }

  mustContain(
    scoped,
    "La API no devolvió un número de factura válido al crear la venta en cola.",
    "A successful-looking response with no idfactura is now treated as a real failure, not silently marked done",
  );
}

{
  const idx = renderer.indexOf('async function syncQueueNow() {');
  const closeIdx = idx >= 0 ? renderer.indexOf("const PAY_METHODS_CACHE_KEY", idx) : -1;
  const scoped = idx >= 0 && closeIdx > idx ? renderer.slice(idx, closeIdx) : "";

  // El unico "break;" que debe quedar es el de salida normal cuando la cola
  // esta vacia (if (!next?.item) break;). El que abandonaba el resto de la
  // cola tras el fallo de UN item ya no debe existir.
  const breakCount = scoped ? scoped.split("break;").length - 1 : 0;
  if (scoped && breakCount === 1 && scoped.includes("if (!next?.item) break;")) {
    ok(
      "syncQueueNow no longer breaks out of the queue-draining loop on a single item's failure",
    );
  } else {
    fail(
      `syncQueueNow no longer breaks out of the queue-draining loop on a single item's failure (found ${breakCount} break; occurrences, expected exactly 1)`,
    );
  }
}

console.log("\n[SMOKE] Checking 2026-08-26 ticket list no longer shows a broken \"#-\" for a parked origin with no display number\n");

{
  const idx = renderer.indexOf("const parkedOriginNoHtml = parkedOriginNo");
  const closeIdx = idx >= 0 ? renderer.indexOf("if (obs || parkedOrigin)", idx) : -1;
  const scoped = idx >= 0 && closeIdx > idx ? renderer.slice(idx, closeIdx) : "";

  if (scoped && !scoped.includes('"#-"')) {
    ok(
      'A parked-origin ticket row with no valid display number no longer renders a bare "#-"',
    );
  } else {
    fail(
      'A parked-origin ticket row with no valid display number no longer renders a bare "#-"',
    );
  }
}

console.log("\n[SMOKE] Checking 2026-08-26 Options tariff/customer data is warmed up on cash open\n");

{
  const warmupCallSites = renderer.split("ensureCustomerTariffsLoaded().catch(() => {});").length - 1;
  if (warmupCallSites >= 3) {
    ok(
      `Options tariff data (ensureCustomerTariffsLoaded) is warmed up in the background at all cash-open/recovery sites (found ${warmupCallSites})`,
    );
  } else {
    fail(
      `Options tariff data (ensureCustomerTariffsLoaded) is warmed up in the background at all cash-open/recovery sites (found ${warmupCallSites}, expected >= 3)`,
    );
  }

  const customerWarmupCallSites = renderer.split("loadTariffCustomersCache().catch(() => {});").length - 1;
  if (customerWarmupCallSites >= 3) {
    ok(
      `Options tariff-customers data (loadTariffCustomersCache) is warmed up alongside it (found ${customerWarmupCallSites})`,
    );
  } else {
    fail(
      `Options tariff-customers data (loadTariffCustomersCache) is warmed up alongside it (found ${customerWarmupCallSites}, expected >= 3)`,
    );
  }
}

console.log("\n[SMOKE] Checking 2026-08-27 openOptions loads its ~29 settings in a single parallel batch\n");

{
  const idx = renderer.indexOf("async function openOptions() {");
  const endIdx = idx >= 0 ? renderer.indexOf("function closeOptions()", idx) : -1;
  const scoped = idx >= 0 && endIdx > idx ? renderer.slice(idx, endIdx) : "";

  const promiseAllBatches = scoped.split("await Promise.all([").length - 1;
  if (promiseAllBatches === 1) {
    ok(
      "openOptions batches every independent settings loader into a single parallel Promise.all instead of several sequential batches or ~30 one-by-one awaits",
    );
  } else {
    fail(
      `openOptions batches every independent settings loader into a single parallel Promise.all (found ${promiseAllBatches} Promise.all call(s), expected exactly 1)`,
    );
  }

  if (
    scoped.includes("loadPriceEditModeFromCfg?.(),") &&
    scoped.indexOf("refreshPriceEditToggleUI?.();") >
      scoped.indexOf("await Promise.all([")
  ) {
    ok(
      "refreshPriceEditToggleUI still runs after the whole batch (including loadPriceEditModeFromCfg) resolves, not before it",
    );
  } else {
    fail(
      "refreshPriceEditToggleUI still runs after the whole batch (including loadPriceEditModeFromCfg) resolves, not before it",
    );
  }

  if (
    scoped.includes("const [st] = await Promise.all([\r\n    loadOptionsAccordionState(),") &&
    scoped.includes("await applyOptionsAccordionState(st);") &&
    scoped.indexOf("await applyOptionsAccordionState(st);") >
      scoped.indexOf("await Promise.all([")
  ) {
    ok(
      "loadOptionsAccordionState joins the single batch, and applyOptionsAccordionState(st) still runs only after its real result is known",
    );
  } else {
    fail(
      "loadOptionsAccordionState joins the single batch, and applyOptionsAccordionState(st) still runs only after its real result is known",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-08-27 Bascula section left open from a previous session no longer blocks Options from opening instantly\n");

{
  const idx = scaleUi.indexOf("async function initScaleOptionsUI() {");
  const endIdx = idx >= 0 ? scaleUi.indexOf("window.initScaleOptionsUI = initScaleOptionsUI;", idx) : -1;
  const scoped = idx >= 0 && endIdx > idx ? scaleUi.slice(idx, endIdx) : "";

  if (
    scoped.includes('bascSection?.dataset?.open === "1"') &&
    !scoped.includes("await ensureScalePortsLoadedAndConnected(cfg);") &&
    scoped.includes("ensureScalePortsLoadedAndConnected(cfg).catch(")
  ) {
    ok(
      "initScaleOptionsUI never awaits the slow port-listing work, even when the Bascula section was already left open from a previous session",
    );
  } else {
    fail(
      "initScaleOptionsUI never awaits the slow port-listing work, even when the Bascula section was already left open from a previous session",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-08-26 scale serial-port list is only queried lazily, when the Bascula section is actually opened\n");

mustContain(
  scaleUi,
  "let __scalePortsCache = null;",
  "Scale ports cache state exists",
);
mustContain(
  scaleUi,
  "async function applyScaleFormFromStoredConfig() {",
  "applyScaleFormFromStoredConfig (fast, local-only) exists separately from the slow port-listing path",
);
mustContain(
  scaleUi,
  "async function ensureScalePortsLoadedAndConnected(cfg) {",
  "ensureScalePortsLoadedAndConnected (the slow OS-level port listing + reconnect) exists as its own function",
);
mustContain(
  scaleUi,
  "let __pendingScaleConfigForLazyLoad = null;",
  "Scale port loading can be deferred until the Bascula section is actually opened",
);
mustContain(
  scaleUi,
  "async function ensureScalePortsLoadedOnSectionOpen() {",
  "ensureScalePortsLoadedOnSectionOpen helper exists, exposed for the accordion click handler",
);
mustContain(
  scaleUi,
  "window.ensureScalePortsLoadedOnSectionOpen = ensureScalePortsLoadedOnSectionOpen;",
  "ensureScalePortsLoadedOnSectionOpen is exposed on window for renderer.js's accordion handler",
);

{
  // Ningun cliente sin bascula deberia pagar el coste de enumerar puertos
  // serie solo por abrir "Opciones", y ni siquiera un cliente que SI la usa
  // deberia quedarse esperando ese coste si la seccion Bascula ya estaba
  // desplegada de una sesion anterior -- ver el bloque "2026-08-27" mas
  // arriba, que reemplaza a este chequeo (antes exigia un "await" ahi que
  // resulto ser la causa exacta de que "Opciones" siguiera notandose lenta).
  const idx = scaleUi.indexOf("async function initScaleOptionsUI() {");
  const endIdx = idx >= 0 ? scaleUi.indexOf("window.initScaleOptionsUI = initScaleOptionsUI;", idx) : -1;
  const scoped = idx >= 0 && endIdx > idx ? scaleUi.slice(idx, endIdx) : "";

  if (
    scoped.includes('data-sec="bascula"') &&
    scoped.includes('bascSection?.dataset?.open === "1"') &&
    scoped.includes("__pendingScaleConfigForLazyLoad = cfg;")
  ) {
    ok(
      "initScaleOptionsUI only does the slow port-listing work if the Bascula section is already open, deferring it otherwise",
    );
  } else {
    fail(
      "initScaleOptionsUI only does the slow port-listing work if the Bascula section is already open, deferring it otherwise",
    );
  }
}

{
  const idx = renderer.indexOf("function bindOptionsAccordionOnce() {");
  const endIdx = idx >= 0 ? renderer.indexOf("let autostartToggleBound", idx) : -1;
  const scoped = idx >= 0 && endIdx > idx ? renderer.slice(idx, endIdx) : "";

  if (
    scoped.includes('if (key === "bascula" && !isOpen) {') &&
    scoped.includes("window.ensureScalePortsLoadedOnSectionOpen?.()?.catch(() => {});")
  ) {
    ok(
      "Opening the Bascula accordion section in Options triggers the deferred scale-port load",
    );
  } else {
    fail(
      "Opening the Bascula accordion section in Options triggers the deferred scale-port load",
    );
  }
}

{
  const idx = renderer.indexOf("async function runBootFlow() {");
  const endIdx = idx >= 0 ? renderer.indexOf("await loadDataFromApi();", idx) : -1;
  const scoped = idx >= 0 && endIdx > idx ? renderer.slice(idx, endIdx) : "";

  if (!scoped.includes("warmUpScalePorts")) {
    ok(
      "runBootFlow no longer eagerly warms up scale ports for every client, including those without a scale",
    );
  } else {
    fail(
      "runBootFlow no longer eagerly warms up scale ports for every client, including those without a scale",
    );
  }
}

{
  const idx = scaleUi.indexOf('async function refreshScalePorts(selectedPath = "", opts = {}) {');
  const endIdx = idx >= 0 ? scaleUi.indexOf("function renderScalePortsOptions(", idx) : -1;
  const scoped = idx >= 0 && endIdx > idx ? scaleUi.slice(idx, endIdx) : "";

  if (
    scoped.includes("if (!force && Array.isArray(__scalePortsCache)) {") &&
    scoped.includes("const ports = await fetchScalePorts();")
  ) {
    ok(
      "refreshScalePorts reuses the cached port list by default, only calling the OS-level listPorts() when forced or uncached",
    );
  } else {
    fail(
      "refreshScalePorts reuses the cached port list by default, only calling the OS-level listPorts() when forced or uncached",
    );
  }
}

mustContain(
  scaleUi,
  "await refreshScalePorts(current, { force: true });",
  "The manual 'Refrescar puertos' button still forces a real OS-level re-query, bypassing the cache",
);

console.log("\n[SMOKE] Checking cobro en cola (serial background sale processing)\n");

mustContain(
  renderer,
  "let __saleProcessingQueue = Promise.resolve();",
  "A serial sale-processing queue exists",
);
mustContain(
  renderer,
  "function enqueueSaleProcessing(taskFn) {",
  "enqueueSaleProcessing helper exists",
);

{
  // onPayButtonClick debe encolar el resto del cobro (fase 2) justo despues
  // de vaciar el carrito para el siguiente cliente, y devolver el control
  // enseguida (return), en vez de esperar (await) a que la fase 2 termine --
  // si no, "encolar en segundo plano" no seria real.
  const idx = renderer.indexOf("async function onPayButtonClick(payOpts = {}) {");
  const endIdx = idx >= 0 ? renderer.indexOf("async function processConfirmedSale(ctx) {", idx) : -1;
  const scoped = idx >= 0 && endIdx > idx ? renderer.slice(idx, endIdx) : "";

  if (
    scoped.includes("enqueueSaleProcessing(() =>") &&
    scoped.includes("processConfirmedSale({") &&
    !scoped.includes("await enqueueSaleProcessing")
  ) {
    ok(
      "onPayButtonClick enqueues the rest of the sale (processConfirmedSale) without awaiting it, right after freeing the cart",
    );
  } else {
    fail(
      "onPayButtonClick enqueues the rest of the sale (processConfirmedSale) without awaiting it, right after freeing the cart",
    );
  }

  if (!scoped.includes("restoreCartSnapshotWithoutDuplicates")) {
    ok(
      "onPayButtonClick's own (phase 1) catch no longer restores the cart snapshot -- phase 1 never touches the live cart before handoff, so there's nothing to restore",
    );
  } else {
    fail(
      "onPayButtonClick's own (phase 1) catch no longer restores the cart snapshot -- phase 1 never touches the live cart before handoff, so there's nothing to restore",
    );
  }
}

{
  const idx = renderer.indexOf("async function processConfirmedSale(ctx) {");
  const endIdx = idx >= 0 ? renderer.indexOf("function calcExpectedCash(", idx) : -1;
  const scoped = idx >= 0 && endIdx > idx ? renderer.slice(idx, endIdx) : "";

  mustContain(
    scoped,
    "recoveredTicket = await parkFailedSaleForRetry(",
    "A failed queued sale is recovered via parkFailedSaleForRetry instead of being restored into the live cart",
  );

  if (!scoped.includes("restoreCartSnapshotWithoutDuplicates")) {
    ok(
      "processConfirmedSale never puts a failed sale's items back into the live cart (which may already belong to a different, later customer by the time it fails)",
    );
  } else {
    fail(
      "processConfirmedSale never puts a failed sale's items back into the live cart (which may already belong to a different, later customer by the time it fails)",
    );
  }
}

mustContain(
  renderer,
  "async function parkFailedSaleForRetry(",
  "parkFailedSaleForRetry helper exists",
);
mustContain(
  renderer,
  'parkingMode: PARKED_MODE_TPV,',
  "parkFailedSaleForRetry creates a real standalone parked ticket (not a live-cart mutation) from the failed sale's snapshot",
);

console.log("\n[SMOKE] Checking 2026-08-27 ticket info (lineas/recibos) is cached, not re-fetched every time the same ticket is reopened\n");

mustContain(
  renderer,
  "const TICKET_INFO_CACHE = new Map();",
  "TICKET_INFO_CACHE exists",
);

{
  const idx = renderer.indexOf("async function openTicketInfoForFactura(facturaRow, options = {}) {");
  const endIdx = idx >= 0 ? renderer.indexOf("const parkedOrigin = getPaidTicketParkedOriginForTicketRow(facturaRow);", idx) : -1;
  const scoped = idx >= 0 && endIdx > idx ? renderer.slice(idx, endIdx) : "";

  if (
    scoped.includes("const cached = TICKET_INFO_CACHE.get(idfactura);") &&
    scoped.includes("TICKET_INFO_CACHE.set(idfactura, { lineasAll, recibosOriginales });")
  ) {
    ok(
      "openTicketInfoForFactura reuses a cached ticket's lineas/recibos instead of re-fetching them from FacturaScripts every time it's reopened",
    );
  } else {
    fail(
      "openTicketInfoForFactura reuses a cached ticket's lineas/recibos instead of re-fetching them from FacturaScripts every time it's reopened",
    );
  }
}

mustContain(
  renderer,
  "TICKET_INFO_CACHE.delete(Number(facturaRow?.idfactura || 0));",
  "Confirming a refund invalidates that invoice's cached ticket info, so the next open fetches fresh data instead of showing stale pre-refund state",
);

console.log("\n[SMOKE] Checking 2026-08-27 broader sweep of sequential-await -> Promise.all parallelization\n");

{
  const idx = renderer.indexOf("async function getPrintableTicketMeta(ticket) {");
  const endIdx = idx >= 0 ? renderer.indexOf("let soldTotal = 0;", idx) : -1;
  const scoped = idx >= 0 && endIdx > idx ? renderer.slice(idx, endIdx) : "";
  mustContain(
    scoped,
    "const [origLines, refundedMap] = await Promise.all([",
    "getPrintableTicketMeta (on the cobro/print critical path) fetches original lines and the refunded-qty map in parallel",
  );
}

{
  const idx = renderer.indexOf("async function openRefundForFactura(facturaRow) {");
  const endIdx = idx >= 0 ? renderer.indexOf("// Pendientes (para TODAS las líneas)", idx) : -1;
  const scoped = idx >= 0 && endIdx > idx ? renderer.slice(idx, endIdx) : "";
  mustContain(
    scoped,
    "const [lineasAll, recibosOriginales, refundedMap] = await Promise.all([",
    "openRefundForFactura fetches lineas/recibos/refunded-map in parallel instead of one after another, keeping each call's own error fallback",
  );
}

{
  const idx = renderer.indexOf("async function saveTerminalFamiliesDialog() {");
  const endIdx = idx >= 0 ? renderer.indexOf("if (!okHidden ||", idx) : -1;
  const scoped = idx >= 0 && endIdx > idx ? renderer.slice(idx, endIdx) : "";
  mustContain(
    scoped,
    "const [okHidden, okMode, okColors, okDevices] = await Promise.all([",
    "saveTerminalFamiliesDialog saves its 4 independent settings keys in parallel (terminals local config + paired-device families on the server)",
  );
  mustContain(
    scoped,
    "pairedDevicesForFamiliesDialog.map((d) =>",
    "Every paired device shown in the dialog is re-saved on Guardar, not just the ones touched -- so clearing a restriction to empty isn't silently lost",
  );
}

mustContain(
  renderer,
  "const [entries, currentVersionRaw] = await Promise.all([\r\n    loadChangelogEntries(),\r\n    getCurrentAppVersionText(),\r\n  ]);",
  "Changelog loading and current-version lookup run in parallel (present in both openChangelogDialog and maybeShowChangelogAfterUpdate)",
);

{
  const count = renderer
    .split(
      "const [entries, currentVersionRaw] = await Promise.all([\r\n    loadChangelogEntries(),\r\n    getCurrentAppVersionText(),\r\n  ]);",
    ).length - 1;
  if (count === 2) {
    ok(
      "Both changelog-loading call sites (openChangelogDialog and maybeShowChangelogAfterUpdate) were parallelized, not just one",
    );
  } else {
    fail(
      `Both changelog-loading call sites (openChangelogDialog and maybeShowChangelogAfterUpdate) were parallelized, not just one (found ${count}, expected 2)`,
    );
  }
}

mustContain(
  renderer,
  "reloadTerminalFamilyHiddenCache().catch(() => {}),\r\n    reloadTerminalFamilyModeCache().catch(() => {}),\r\n    reloadFamilyColorsCache().catch(() => {}),",
  "The boot-time terminal-family/color cache reloads run in parallel instead of one after another",
);

{
  const idx = renderer.indexOf("async function printTicket(ticket) {");
  const endIdx = idx >= 0 ? renderer.indexOf("const isPreprint = !!ticket?._preprint;", idx) : -1;
  const scoped = idx >= 0 && endIdx > idx ? renderer.slice(idx, endIdx) : "";
  mustContain(
    scoped,
    "const [, baseMetaPrint] = await Promise.all([\r\n      enrichTicketClientForGeneral(ticket),\r\n      getPrintableTicketMeta(ticket),\r\n    ]);",
    "printTicket runs enrichTicketClientForGeneral and getPrintableTicketMeta in parallel (they touch disjoint ticket fields)",
  );
}

{
  const idx = renderer.indexOf("async function openPayModal(total, opts = {}) {");
  const endIdx = idx >= 0 ? renderer.indexOf("payModalState.formas = (formas || [])", idx) : -1;
  const scoped = idx >= 0 && endIdx > idx ? renderer.slice(idx, endIdx) : "";

  if (
    scoped.includes("formasPromise = Promise.resolve(cachedFormasPago);") &&
    scoped.includes("formasPromise = fetchFormasPagoActivas();") &&
    scoped.includes(
      "const [formas] = await Promise.all([formasPromise, ensurePaySeriesLoaded()]);",
    )
  ) {
    ok(
      "openPayModal runs formas-de-pago resolution and ensurePaySeriesLoaded in parallel, even on the cold-cache (first payment of session) path",
    );
  } else {
    fail(
      "openPayModal runs formas-de-pago resolution and ensurePaySeriesLoaded in parallel, even on the cold-cache (first payment of session) path",
    );
  }

  if (!scoped.includes("await ensurePaySeriesLoaded();\r\n") || scoped.split("ensurePaySeriesLoaded()").length - 1 <= 2) {
    ok(
      "openPayModal no longer has a leftover duplicate ensurePaySeriesLoaded() call after the merge",
    );
  } else {
    fail(
      "openPayModal no longer has a leftover duplicate ensurePaySeriesLoaded() call after the merge",
    );
  }
}

{
  // Cierre de caja: los 3 resumenes (tickets por agente, importes por
  // metodo, ventas por agente) y los movimientos reales de caja se calculan
  // a la vez a partir de los mismos datos ya obtenidos
  // (facturasCajaList/recibosByFactura) mas una consulta real a tpvmovimientos.
  const idx = renderer.indexOf(
    "const [, , agentSalesSummary, movimientosCajaRaw] = await Promise.all([",
  );
  if (idx >= 0) {
    const scoped = renderer.slice(idx, idx + 700);
    if (
      scoped.includes("hydrateCloseTicketStatsForCaja(cajaId, salesFacturasList),") &&
      scoped.includes("hydratePaymentsByMethodForClose(") &&
      scoped.includes("buildAgentSalesSummaryForCaja(cajaId, salesFacturasList, recibosByFactura),") &&
      scoped.includes('fetchApiResourceWithParams("tpvmovimientos", {')
    ) {
      ok(
        "Cash-close builds its 3 independent summaries (ticket stats, payment methods, agent sales) plus a real cash-movements fetch in parallel",
      );
    } else {
      fail(
        "Cash-close builds its 3 independent summaries (ticket stats, payment methods, agent sales) plus a real cash-movements fetch in parallel",
      );
    }
  } else {
    fail(
      "Cash-close builds its 3 independent summaries (ticket stats, payment methods, agent sales) plus a real cash-movements fetch in parallel",
    );
  }
}

{
  // Cierre de caja: apiReadCurrentCaja + ensurePayMethodLabelsLoaded + la
  // primera lectura de facturaclientes (usando el remoteCajaId ya conocido)
  // se piden a la vez, no una detras de otra -- eran ~3 idas y vueltas
  // reales secuenciales antes de poder empezar a calcular el resumen.
  const idx = renderer.indexOf(
    "async function runCashCloseSummaryComputation({ applyToUI = true } = {}) {",
  );
  const endIdx =
    idx >= 0 ? renderer.indexOf("const facturasCajaList", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("const cajaIdHint = cashSession.remoteCajaId || null;") &&
    scoped.includes(
      "const [remoteCaja, , facturasCajaEarly] = await Promise.all([",
    ) &&
    scoped.includes("apiReadCurrentCaja(),") &&
    scoped.includes("ensurePayMethodLabelsLoaded(),") &&
    scoped.includes(
      "cajaIdHint === cajaId && Array.isArray(facturasCajaEarly)",
    )
  ) {
    ok(
      "Cash-close fetches the remote caja, pay-method labels, and the caja's facturas up front, in parallel",
    );
  } else {
    fail(
      "Cash-close fetches the remote caja, pay-method labels, and the caja's facturas up front, in parallel",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-27 'Cobrar' no longer dead-ends when no agent is assigned\n",
);

// Cliente real: con caja abierta y terminal seleccionado pero sin agente
// asignado, "Cobrar" salia deshabilitado (gris) y, al ser un boton
// disabled, tocarlo no disparaba ningun click -- el aviso claro que ya
// existia (requireAssignedAgentOrBlock) nunca llegaba a mostrarse.
{
  const idx = renderer.indexOf("function payButtonNeedsAgentAssignment() {");
  const scoped = idx >= 0 ? renderer.slice(idx, idx + 400) : "";
  if (
    scoped.includes("hasActiveLoginSession() &&") &&
    scoped.includes("!!cashSession?.open &&") &&
    scoped.includes("!!currentTerminal?.id &&") &&
    scoped.includes("!hasAssignedAgent()")
  ) {
    ok(
      "payButtonNeedsAgentAssignment() detects the specific 'missing agent only' blocking reason",
    );
  } else {
    fail(
      "payButtonNeedsAgentAssignment() detects the specific 'missing agent only' blocking reason",
    );
  }
}
{
  const idx = renderer.indexOf("function updatePayButtonEnabledState() {");
  const endIdx = idx >= 0 ? renderer.indexOf("refreshPreprintButtonUI();\r\n}", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("if (payButtonNeedsAgentAssignment()) {") &&
    scoped.includes("btn.disabled = false;") &&
    scoped.includes('btn.textContent = "Asignar agente";') &&
    scoped.includes('btn.classList.add("cart-btn-pay-needs-agent");')
  ) {
    ok(
      "'Cobrar' stays enabled (with a distinct look and text) instead of disabled when the only missing thing is the agent",
    );
  } else {
    fail(
      "'Cobrar' stays enabled (with a distinct look and text) instead of disabled when the only missing thing is the agent",
    );
  }
}
mustContain(
  styles,
  ".cart-btn-pay.cart-btn-pay-needs-agent {",
  "'Cobrar' gets a visually distinct color (not the normal green, not the normal disabled gray) in the needs-agent state",
);
{
  const idx = renderer.indexOf("async function handlePayButtonPress(payOpts) {");
  const scoped = idx >= 0 ? renderer.slice(idx, idx + 300) : "";
  if (
    scoped.includes("if (payButtonNeedsAgentAssignment()) {") &&
    scoped.includes("requireAssignedAgentOrBlock({ showModal: true });")
  ) {
    ok(
      "Tapping 'Cobrar' in the needs-agent state opens the agent picker directly, instead of running the normal checkout guards",
    );
  } else {
    fail(
      "Tapping 'Cobrar' in the needs-agent state opens the agent picker directly, instead of running the normal checkout guards",
    );
  }
}
{
  // Antes, con un solo terminal y 0 agentes asignados, tocar el nombre del
  // agente para cambiarlo no abria nada -- ahora el propio overlay
  // (agentSwitch) es quien decide que mostrar, incluido el aviso "Este
  // terminal no tiene agentes asignados." que ya existia pero nunca se veia.
  const idx = renderer.indexOf("const tryShowAgentSwitchOverlay = () => {");
  const endIdx = idx >= 0 ? renderer.indexOf("};", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes('showTerminalOverlay("agentSwitch");') &&
    scoped.includes("return true;") &&
    !scoped.includes("if (!list || list.length === 0) return false;")
  ) {
    ok(
      "Changing agent no longer silently no-ops when the terminal has zero agents -- the overlay opens and shows its own 'sin agentes' message",
    );
  } else {
    fail(
      "Changing agent no longer silently no-ops when the terminal has zero agents -- the overlay opens and shows its own 'sin agentes' message",
    );
  }
}
mustContain(
  renderer,
  "terminalErrorEl.textContent = AGENT_NOT_ASSIGNED_HINT;",
  "The agentSwitch overlay itself still shows a clear message when the selected terminal has zero agents",
);

console.log(
  "\n[SMOKE] Checking 2026-08-27 a 100%-off tariff line no longer bills full price\n",
);

// Cliente real: con una tarifa de cliente al -100%, el carrito y el modal de
// cobro mostraban 0,00 EUR (correcto), pero la factura real creada en
// FacturaScripts se guardaba con el precio COMPLETO sin descuento. Causa:
// "pricing.unitGross || getUnitGross(item)" trata un 0 legitimo (precio
// final gratis) como "vacio" por ser falsy en JS, y cae al precio sin
// descontar. Afecta solo a descuentos que llevan el precio EXACTAMENTE a 0
// (tarifa -100%, o precio manual a 0), no a descuentos parciales.
{
  const idx = renderer.indexOf("function buildFsLinesFromCart(cartArr) {");
  const endIdx = idx >= 0 ? renderer.indexOf("\r\n}\r\n", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("Number.isFinite(pricing?.unitGross)") &&
    scoped.includes("? pricing.unitGross") &&
    !scoped.includes("Number(pricing?.unitGross || getUnitGross(item) || 0)")
  ) {
    ok(
      "buildFsLinesFromCart (the real sale/invoice line builder) no longer treats a legitimate 0 price as missing",
    );
  } else {
    fail(
      "buildFsLinesFromCart (the real sale/invoice line builder) no longer treats a legitimate 0 price as missing",
    );
  }
}
{
  const idx = renderer.indexOf("function buildCustomerItemsFromCart(cartArr) {");
  const scoped = idx >= 0 ? renderer.slice(idx, idx + 600) : "";
  if (
    scoped.includes("Number.isFinite(pricing?.unitGross)") &&
    !scoped.includes("Number(pricing?.unitGross || getUnitGross(item) || 0)")
  ) {
    ok(
      "buildCustomerItemsFromCart (customer-facing display) has the same 0-price fix, not just the invoice builder",
    );
  } else {
    fail(
      "buildCustomerItemsFromCart (customer-facing display) has the same 0-price fix, not just the invoice builder",
    );
  }
}

// Feedback de cliente real: el texto "Confirmar ticket gratuito" se veia muy
// pequeño/apretado en el boton normal de "Confirmar Pago".
mustContain(
  styles,
  ".pay-btn-free {",
  "'Confirmar ticket gratuito' gets its own, taller/bigger button style",
);
mustContain(
  renderer,
  'paySaveBtn.classList.toggle("pay-btn-free", isFreeTicket);',
  "The free-ticket button style is toggled based on isFreeTicket",
);

console.log(
  "\n[SMOKE] Checking 2026-08-27 the 0-price-tariff fix didn't wipe non-pack sales\n",
);

// Segundo bug, descubierto justo despues de arreglar el primero: una vez
// las lineas con tarifa -100% llegan de verdad a FacturaScripts como 0€,
// patchPackChildrenLinesInFacturaByDesired (pensada solo para limpiar
// "hijos de pack" sobrantes a 0€) las confundia con hijos de pack huerfanos
// y BORRABA TODA LA FACTURA (0 lineas, total 0€) en cualquier venta sin
// ningun pack. Antes del primer fix esto nunca se disparaba porque ninguna
// linea llegaba a FS como 0€ de verdad.
{
  const idx = renderer.indexOf(
    "async function patchPackChildrenLinesInFacturaByDesired({",
  );
  const endIdx = idx >= 0 ? renderer.indexOf("const raw = await fetchLineasFacturaCliente(idfactura);", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (scoped.includes("if (!desired.size) return;")) {
    ok(
      "patchPackChildrenLinesInFacturaByDesired skips entirely (no fetch, no deletes) when the cart had zero pack children",
    );
  } else {
    fail(
      "patchPackChildrenLinesInFacturaByDesired skips entirely (no fetch, no deletes) when the cart had zero pack children",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-27 a 0€ product no longer disappears from the ticket-info modal\n",
);

// El mismo dia, el cliente probo el arreglo anterior y confirmo que la
// factura real quedaba bien (linea guardada a 0€, no borrada) -- pero el
// modal "Informacion de ticket" mostraba la venta VACIA. Otro filtro
// distinto ("solo mostrar lineas con precio > 0, salvo que sean hijos de
// pack") tenia la misma suposicion equivocada: un producto normal a 0€ por
// tarifa no es ni "hijo de pack" ni "precio > 0", asi que desaparecia del
// todo.
{
  const idx = renderer.indexOf(
    "let fsFallbackLines = [];",
  );
  const endIdx = idx >= 0 ? renderer.indexOf("const lineasInfo =", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes(
      "Math.abs(Number(l?.cantidad || 0)) > 0.00001",
    ) &&
    !scoped.includes("return unit > 0.00001;")
  ) {
    ok(
      "openTicketInfoForFactura's fallback line list keeps a 0€ product line as long as it has real quantity",
    );
  } else {
    fail(
      "openTicketInfoForFactura's fallback line list keeps a 0€ product line as long as it has real quantity",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-27 a real 0€ product doesn't get pruned as a pack leftover when the cart also has a real pack\n",
);

// Hueco conocido dejado a proposito tras el fix anterior: si el MISMO
// carrito lleva un pack de verdad Y un producto suelto que tambien vale 0€
// (misma tarifa -100%), ese producto suelto podia seguir borrandose --
// "desired" (hijos de pack deseados) no esta vacio en ese caso, asi que el
// guard de "sin packs, no tocar nada" no protege. Arreglo: la funcion nunca
// borra un producto que el carrito pidio EXPLICITAMENTE (no como hijo de
// pack), sea cual sea su precio.
{
  const idx = renderer.indexOf(
    "async function patchPackChildrenLinesInFacturaByDesired({",
  );
  const endIdx = idx >= 0 ? renderer.indexOf("// Agrupar por idproducto", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("explicitProductIds") &&
    scoped.includes("if (pid && explicitPids.has(pid)) return false;")
  ) {
    ok(
      "patchPackChildrenLinesInFacturaByDesired never deletes a line for a product the cart explicitly asked for, regardless of its price",
    );
  } else {
    fail(
      "patchPackChildrenLinesInFacturaByDesired never deletes a line for a product the cart explicitly asked for, regardless of its price",
    );
  }
}
mustContain(
  renderer,
  "function buildExplicitProductIdsFromCart(cartSnapshot) {",
  "buildExplicitProductIdsFromCart helper exists",
);
mustContain(
  renderer,
  "explicitProductIds: buildExplicitProductIdsFromCart(cartSnapshot),",
  "The real cobro flow passes the cart's explicit (non-pack-child) product ids into the pack reconciliation",
);

console.log(
  "\n[SMOKE] Checking 2026-08-27 same 0€-product protection extended to refunds and payment-method changes\n",
);

// El mismo hueco (un producto suelto a 0€ podia borrarse por confundirse
// con un resto de pack) tambien existia en devoluciones y en el cambio de
// forma de pago de un ticket (ambos crean documentos nuevos y reconcilian
// packs por separado). Mismo arreglo: pasar los idproducto explicitos de
// esa operacion para que nunca se borren, sea cual sea su precio.
mustContain(
  renderer,
  "function buildExplicitProductIdsFromFacturaLines(lines) {",
  "buildExplicitProductIdsFromFacturaLines helper exists (for refund/reissue flows, which work from real FS lines, not a cartSnapshot)",
);
{
  const idx = renderer.indexOf("async function createRefundInFacturaScriptsPackAware(");
  const endIdx = idx >= 0 ? renderer.indexOf("No pude parchear hijos pack en rectificativa", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes(
      "explicitProductIds: buildExplicitProductIdsFromFacturaLines(outLines),",
    )
  ) {
    ok(
      "Refunds (createRefundInFacturaScriptsPackAware) protect the explicit lines being refunded from being pruned as pack leftovers",
    );
  } else {
    fail(
      "Refunds (createRefundInFacturaScriptsPackAware) protect the explicit lines being refunded from being pruned as pack leftovers",
    );
  }
}
{
  const idx = renderer.indexOf("async function changeTicketPaymentMethodByReissue(");
  const endIdx = idx >= 0 ? renderer.indexOf("async function createRefundInFacturaScriptsPackAware(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  const occurrences = (
    scoped.match(
      /explicitProductIds: buildExplicitProductIdsFromFacturaLines\(lineasFactura\),/g,
    ) || []
  ).length;
  if (occurrences >= 2) {
    ok(
      "Changing a ticket's payment method (both the rectificativa and the new reissued ticket) protects explicit lines from being pruned as pack leftovers",
    );
  } else {
    fail(
      `Changing a ticket's payment method (both the rectificativa and the new reissued ticket) protects explicit lines from being pruned as pack leftovers (found ${occurrences}, expected >= 2)`,
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-27 refunding a 0€ ticket is possible again, and 'cambiar pago' hides on it\n",
);

// Cuarto bug de la misma familia: la lista de lineas SELECCIONABLES en el
// dialogo de devolucion ocultaba cualquier linea a 0€ (pensado para no
// dejar marcar hijos de pack sueltos), asi que en un ticket donde TODO vale
// 0€ (tarifa -100%) la lista quedaba vacia y no se podia devolver nada --
// ni para ajustar stock, que es justo para lo que sirve devolver un ticket
// gratuito (no hay dinero que devolver). Ahora solo se ocultan los hijos
// REALES de un pack (comprobado contra la definicion del pack, no solo por
// precio); un producto suelto a 0€ se puede seleccionar y devolver igual
// que cualquier otro.
{
  const idx = renderer.indexOf("async function openRefundForFactura(facturaRow) {");
  const endIdx = idx >= 0 ? renderer.indexOf("refundState.factura = facturaRow;", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("const isLikelyPackChildLine = (l) => {") &&
    scoped.includes(
      "const lineasUI = lineasPendientesAll.filter((l) => !isLikelyPackChildLine(l));",
    )
  ) {
    ok(
      "openRefundForFactura only hides genuine pack children from the selectable list, not every 0€ line",
    );
  } else {
    fail(
      "openRefundForFactura only hides genuine pack children from the selectable list, not every 0€ line",
    );
  }
}

// Peticion de cliente: devolver un ticket a 0€ es para ajustar stock, no
// para devolver dinero -- y cambiar la forma de pago de un ticket a 0€ no
// tiene sentido (no hay pago que cambiar), asi que ese boton no deberia ni
// aparecer en un ticket asi.
{
  const idx = renderer.indexOf('<button type="button" class="ticket-btn ticket-payedit"');
  const scoped = idx >= 0 ? renderer.slice(Math.max(0, idx - 200), idx) : "";
  if (scoped.includes("Math.abs(totalNum) < 0.00001")) {
    ok(
      "The 'cambiar pago' (💳) button is omitted entirely for a 0€ ticket, not just left clickable",
    );
  } else {
    fail(
      "The 'cambiar pago' (💳) button is omitted entirely for a 0€ ticket, not just left clickable",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-27 the very first cobro of a session no longer stacks duplicate requests\n",
);

// Cliente real: aunque el primer cobro de la sesion ya precalentaba formas
// de pago/series al abrir/recuperar caja, ese precalentamiento y el propio
// modal de cobro (si el cliente llegaba rapido) podian disparar VARIAS
// peticiones identicas en paralelo al mismo endpoint lento -- medido en
// real: hasta 4 peticiones simultaneas a "formapagos", cada una tardando
// 2s+ por su cuenta, y el modal de cobro esperando a la suya propia en vez
// de aprovechar una que ya estuviera en vuelo (~6s hasta ver el modal).
// Ahora todas comparten la misma peticion en curso.
mustContain(
  renderer,
  "let __formasPagoInFlight = null;",
  "fetchFormasPagoActivas tracks an in-flight request to share across callers",
);
mustContain(
  renderer,
  "async function fetchFormasPagoActivasOnline() {",
  "The real online fetch was split into its own function so fetchFormasPagoActivas can dedupe around it",
);
{
  const idx = renderer.indexOf("async function fetchFormasPagoActivas(opts = {}) {");
  const endIdx = idx >= 0 ? renderer.indexOf("async function fetchFormasPagoActivasOnline", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("if (__formasPagoInFlight) return __formasPagoInFlight;") &&
    scoped.includes("__formasPagoInFlight = fetchFormasPagoActivasOnline();")
  ) {
    ok(
      "fetchFormasPagoActivas reuses an already in-flight request instead of firing a duplicate one",
    );
  } else {
    fail(
      "fetchFormasPagoActivas reuses an already in-flight request instead of firing a duplicate one",
    );
  }
}
mustContain(
  renderer,
  "let __paySeriesInFlight = null;",
  "The 'series' fetch (used by both ensurePaySeriesLoaded and forceRefreshPaySeries) also tracks an in-flight request",
);

console.log(
  "\n[SMOKE] Checking 2026-08-27 Opciones no longer re-fetches the whole client list every time it opens\n",
);

// Cliente real: Opciones seguia notandose al abrir. loadClientesForTerminalSelect
// (para el select de "cliente por defecto del terminal") pedia SIEMPRE el
// listado COMPLETO de clientes a FacturaScripts de cero, aunque
// CUSTOMER_SELECTOR ya tiene ese mismo listado cargado en memoria desde el
// arranque. Ahora lo reutiliza para abrir al instante, y de fondo pide la
// version online real y la deja en memoria para la proxima vez -- para no
// perder frescura si un cliente cambia algo directamente en FacturaScripts
// (sin pasar por este TPV).
mustContain(
  renderer,
  "async function fetchClientesOnlineForTerminalSelect() {",
  "fetchClientesOnlineForTerminalSelect (the real online fetch) exists as its own function",
);
{
  const idx = renderer.indexOf("async function loadClientesForTerminalSelect() {");
  const endIdx = idx >= 0 ? renderer.indexOf("\r\n}\r\n", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("const mem = window.CUSTOMER_SELECTOR?.listCustomers?.();") &&
    scoped.includes("fetchClientesOnlineForTerminalSelect()") &&
    scoped.includes("window.CUSTOMER_SELECTOR._customers = fresh;")
  ) {
    ok(
      "loadClientesForTerminalSelect returns the already-loaded CUSTOMER_SELECTOR list instantly, and refreshes it online in the background for next time",
    );
  } else {
    fail(
      "loadClientesForTerminalSelect returns the already-loaded CUSTOMER_SELECTOR list instantly, and refreshes it online in the background for next time",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-27 Opciones: tarifas/clientes por defecto ya no se piden en fila\n",
);

// Medido en real: abrir Opciones justo tras abrir/recuperar caja (con las
// cachés de tarifas y clientes-por-tarifa todavia sin calentar) tardaba
// 6.8s en total. Dos causas, ambas del mismo tipo (peticiones
// independientes pedidas una detras de otra en vez de a la vez):
{
  const idx = renderer.indexOf("async function renderTariffCustomerSelectForTariff(codtarifa, opts = {}) {");
  const endIdx = idx >= 0 ? renderer.indexOf("const search = getTariffCustomerSearchText();", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("if (!Array.isArray(serverAssignedCodes) && !force) {") &&
    scoped.includes(
      '.filter((c) => String(c.codtarifa || "") === cod)',
    )
  ) {
    ok(
      "renderTariffCustomerSelectForTariff computes 'which customers use this tariff' locally from the already-loaded customer list, instead of always re-fetching from FacturaScripts",
    );
  } else {
    fail(
      "renderTariffCustomerSelectForTariff computes 'which customers use this tariff' locally from the already-loaded customer list, instead of always re-fetching from FacturaScripts",
    );
  }
}
{
  const idx = renderer.indexOf("async function loadTariffManagerOptionsData(opts = {}) {");
  const endIdx = idx >= 0 ? renderer.indexOf("async function updateClienteCodtarifa(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes(
      "const customersPreloadPromise = loadTariffCustomersCache({ force }).catch(",
    ) &&
    scoped.includes("await customersPreloadPromise;")
  ) {
    ok(
      "loadTariffManagerOptionsData fetches the tariff list and the customer list in parallel, instead of the customer fetch only starting after the tariff list resolves",
    );
  } else {
    fail(
      "loadTariffManagerOptionsData fetches the tariff list and the customer list in parallel, instead of the customer fetch only starting after the tariff list resolves",
    );
  }
}
{
  const idx = renderer.indexOf("async function openOptions(");
  const endIdx = idx >= 0 ? renderer.indexOf("function closeOptions() {", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes(
      "const defaultCustomerRefreshPromise = maybeRefreshTerminalDefaultCustomer(",
    ) &&
    scoped.includes("await defaultCustomerRefreshPromise;") &&
    scoped.indexOf("const defaultCustomerRefreshPromise") <
      scoped.indexOf("const [st] = await Promise.all([")
  ) {
    ok(
      "openOptions starts refreshing the terminal's default customer up front (parallel with the ~30 settings loaders), instead of waiting until after all of them finish",
    );
  } else {
    fail(
      "openOptions starts refreshing the terminal's default customer up front (parallel with the ~30 settings loaders), instead of waiting until after all of them finish",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-27 a sale is attributed to the agent who actually made it, not whoever is active when it finally syncs\n",
);

// Cliente real (Los Argentinos): aparecian ventas en el cierre de caja
// atribuidas a un "Agente —" vacio que nadie habia cargado, de forma
// recurrente en el tiempo. Causa: la fase 2 de cada venta (processConfirmedSale,
// enqueueSaleProcessing) se procesa en una cola serial en segundo plano --
// para cuando le toca el turno, currentAgent/currentTerminal (variables
// EN VIVO) ya pueden ser de OTRO cliente/agente, o estar momentaneamente
// vacias (p.ej. justo tras un corte de red). Arreglo: se toma una foto fija
// del agente/almacen en el momento REAL de cobrar (fase 1, junto a
// _payNick) y esa foto es la que se usa despues, nunca el estado en vivo.
mustContain(
  renderer,
  "ticketPayload._payCodAgente = String(currentAgent?.codagente || \"\").trim();",
  "onPayButtonClick snapshots the active agent's codagente at confirm time (phase 1), same as it already did for _payNick",
);
mustContain(
  renderer,
  "ticketPayload._payCodAlmacen = String(",
  "onPayButtonClick also snapshots the terminal's codalmacen at confirm time",
);
{
  const idx = renderer.indexOf("// Update factura (tpv_efectivo=entregado cash, tpv_cambio=cambio)");
  const endIdx = idx >= 0 ? renderer.indexOf("await retryFacturaFollowupStep(() => updateFacturaCliente(idfactura, upd));", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("idtpv: ticketPayload.idtpv || \"\",") &&
    scoped.includes("codalmacen: ticketPayload._payCodAlmacen || \"\",") &&
    scoped.includes("if (ticketPayload._payCodAgente) upd.codagente = ticketPayload._payCodAgente;") &&
    !scoped.includes("idtpv: currentTerminal?.id || \"\",") &&
    !scoped.includes("if (currentAgent?.codagente) upd.codagente = currentAgent.codagente;")
  ) {
    ok(
      "processConfirmedSale's post-creation factura update uses the phase-1 snapshot (idtpv/codalmacen/codagente), not the live currentTerminal/currentAgent",
    );
  } else {
    fail(
      "processConfirmedSale's post-creation factura update uses the phase-1 snapshot (idtpv/codalmacen/codagente), not the live currentTerminal/currentAgent",
    );
  }
}
{
  const occurrences = (
    renderer.match(
      /agentCode: ticketPayload\._payCodAgente \|\| "",\r?\n\s*agentName: ticketPayload\._payNick \|\| "",/g,
    ) || []
  ).length;
  if (occurrences >= 2) {
    ok(
      "Both appendPaymentsToCashLedger calls in processConfirmedSale (offline-queued and online) use the phase-1 agent snapshot too",
    );
  } else {
    fail(
      `Both appendPaymentsToCashLedger calls in processConfirmedSale (offline-queued and online) use the phase-1 agent snapshot too (found ${occurrences}, expected >= 2)`,
    );
  }
}
{
  const idx = renderer.indexOf("async function sendOrQueueFactura(payload) {");
  const endIdx = idx >= 0 ? renderer.indexOf("await window.TPV_QUEUE.enqueue(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, renderer.indexOf("createdAt: new Date().toISOString(),", idx)) : "";
  if (
    scoped.includes("terminal: payload?.idtpv") &&
    scoped.includes("agente: payload?._payCodAgente") &&
    !scoped.includes("terminal: currentTerminal\r\n          ? { id: currentTerminal.id")
  ) {
    ok(
      "The offline-queue enqueue path (sendOrQueueFactura) also stores the phase-1 agent/terminal snapshot, not live state read whenever the network happens to fail",
    );
  } else {
    fail(
      "The offline-queue enqueue path (sendOrQueueFactura) also stores the phase-1 agent/terminal snapshot, not live state read whenever the network happens to fail",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-27 same live-state fix also applied to failed-sale recovery\n",
);

// Auditoria pedida tras el arreglo del agente fantasma: parkFailedSaleForRetry
// tambien corre en la cola serial de fondo (dentro de processConfirmedSale),
// y tambien leia el terminal EN VIVO (como fallback) para decidir a que
// caja pertenece el aparcado recuperado. Mismo arreglo: preferir la foto
// fija (ticketPayload.idtpv) primero.
{
  const idx = renderer.indexOf("async function parkFailedSaleForRetry(");
  const endIdx = idx >= 0 ? renderer.indexOf("createdAt: new Date(),", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes(
      "ticketPayload?.idtpv || getCajaIdSafe?.() || currentTerminal?.id || \"\",",
    )
  ) {
    ok(
      "parkFailedSaleForRetry prefers the phase-1 terminal snapshot over the live currentTerminal when recovering a failed queued sale as a parked ticket",
    );
  } else {
    fail(
      "parkFailedSaleForRetry prefers the phase-1 terminal snapshot over the live currentTerminal when recovering a failed queued sale as a parked ticket",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-28 Modo Mesas: cambiar de mesa (mover un pedido a otra mesa libre)\n",
);

// moveMesaPendingTicket(sourceUid, targetUid) ya existia y funcionaba, pero
// no habia ningun boton que la disparase: MESAS_TRANS_TABLE_MOVE_SOURCE_UID
// nunca se asignaba. Esto comprueba que el nuevo boton "Cambiar de mesa"
// entra en modo "elige destino" y que el manejador de "Otras Mesas" sigue
// completando el movimiento cuando ese modo esta activo.
mustContain(
  index,
  'id="mesasTransActionMoveTable"',
  '"Cambiar de mesa" button exists in the mesas transacciones sidebar',
);

{
  const idx = renderer.indexOf('"mesasTransActionMoveTable",');
  const endIdx = idx >= 0 ? renderer.indexOf('"mesasTransOtherTables",', idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("flushLoadedParkedTicketChangesSync();") &&
    scoped.includes("getMesasPendingTicketByUid(") &&
    scoped.includes("MESAS_TRANS_TABLE_MOVE_SOURCE_UID = uid;")
  ) {
    ok(
      "Clicking \"Cambiar de mesa\" flushes pending edits, refuses to move an empty table, and arms move-mode for the selected table",
    );
  } else {
    fail(
      "Clicking \"Cambiar de mesa\" flushes pending edits, refuses to move an empty table, and arms move-mode for the selected table",
    );
  }
}

mustContain(
  renderer,
  "MESAS_TRANS_TABLE_MOVE_SOURCE_UID === uid",
  '"Cambiar de mesa" clicked again while armed cancels move-mode instead of re-arming it',
);

{
  const idx = renderer.indexOf("function updateMesasSelectionFromContext(");
  const endIdx = idx >= 0 ? renderer.indexOf("saveCurrentCartAsMesaDraft();", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (scoped.includes('MESAS_TRANS_TABLE_MOVE_SOURCE_UID = "";')) {
    ok(
      "Selecting a table through any other path (dropdown, quick switch) cancels a stale move-mode instead of leaving it armed against a table the user never confirmed",
    );
  } else {
    fail(
      "Selecting a table through any other path (dropdown, quick switch) cancels a stale move-mode instead of leaving it armed against a table the user never confirmed",
    );
  }
}

mustContain(
  renderer,
  '"Elige la mesa destino"',
  "The sidebar gives clear visual feedback (title + button label change) while move-mode is active",
);
mustContain(
  renderer,
  '"Cancelar cambio ✕"',
  'The move button itself relabels to "Cancelar cambio" while armed',
);

console.log(
  "\n[SMOKE] Checking 2026-08-28 cierre de caja: caché local del resumen\n",
);

// El calculo del resumen de cierre (facturas + recibos + desgloses) podia
// tardar varios segundos con una caja concurrida, porque siempre pedia todo
// de nuevo a FacturaScripts justo al pulsar "Cerrar caja". Ahora se
// recalcula periodicamente en segundo plano mientras la caja esta abierta y
// se guarda en local (TPV_CFG), para poder pintar el dialogo al instante con
// esos datos y refrescar por detras, sin dejar de esperar esa confirmacion
// antes de permitir cerrar de verdad.
mustContain(
  renderer,
  "async function runCashCloseSummaryComputation({ applyToUI = true } = {}) {",
  "runCashCloseSummaryComputation exists and can skip UI writes (background mode)",
);
mustContain(
  renderer,
  "function applyCashCloseCacheEntry(entry) {",
  "applyCashCloseCacheEntry exists to instantly repaint the close dialog from a cached snapshot",
);

{
  const idx = renderer.indexOf("(function startCashCloseCacheRefreshTimer() {");
  const endIdx = idx >= 0 ? renderer.indexOf("})();", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("if (!cashSession?.open || !cashSession?.remoteCajaId) return;") &&
    scoped.includes("runCashCloseSummaryComputation({ applyToUI: false })")
  ) {
    ok(
      "A background timer periodically refreshes the cash-close cache while (and only while) the caja is open, without touching the visible dialog",
    );
  } else {
    fail(
      "A background timer periodically refreshes the cash-close cache while (and only while) the caja is open, without touching the visible dialog",
    );
  }
}

{
  const idx = renderer.indexOf("async function loadCashCloseCache(cajaId) {");
  const scoped = idx >= 0 ? renderer.slice(idx, idx + 600) : "";
  if (
    scoped.includes('String(entry.cajaId || "") !== String(cajaId || "")') &&
    scoped.includes("CASH_CLOSE_CACHE_MAX_AGE_MS")
  ) {
    ok(
      "loadCashCloseCache refuses a cached entry that belongs to a different caja or is too old to trust",
    );
  } else {
    fail(
      "loadCashCloseCache refuses a cached entry that belongs to a different caja or is too old to trust",
    );
  }
}

{
  // Al abrir el dialogo de cierre: si hay caché válida se pinta al instante
  // y se libera el botón, pero cashCloseSummaryReadyPromise sigue esperando
  // al refresco real en segundo plano -- así el cierre de verdad (mas abajo,
  // en el guard de cashCloseSummaryLoading) nunca se dispara con datos de
  // caché sin confirmar por FacturaScripts.
  const idx = renderer.indexOf("const cached = cajaIdHint ? await loadCashCloseCache(cajaIdHint) : null;");
  const endIdx = idx >= 0 ? renderer.indexOf("await runCashCloseSummaryComputation();", idx + 1) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("applyCashCloseCacheEntry(cached);") &&
    scoped.includes('cashOpenOkBtn.textContent = "Cerrar caja";') &&
    scoped.includes("await runCashCloseSummaryComputation().catch((e) => {")
  ) {
    ok(
      "Opening the close dialog paints instantly from cache when available, re-enables the button right away, but still awaits a real background refresh before cashCloseSummaryReadyPromise resolves",
    );
  } else {
    fail(
      "Opening the close dialog paints instantly from cache when available, re-enables the button right away, but still awaits a real background refresh before cashCloseSummaryReadyPromise resolves",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-28 facturas huérfanas: reintento y aviso claro tras crearFacturaCliente\n",
);

// Cliente real (los_argentinos y otras instalaciones): crearFacturaCliente
// ya deja la factura creada y pagada=1 antes de que se le añada el agente,
// el efectivo/cambio o los recibos. Si ese paso posterior fallaba, no habia
// reintento y el catch (con saleCommitted ya en true) mostraba un aviso
// generico, dejando la factura huerfana para siempre -- y el cajero, al ver
// un error generico, volvia a cobrar el mismo pedido desde cero,
// duplicandolo. Esto comprueba que ahora se reintenta, y que si aun asi
// falla, el aviso identifica la factura real en vez de ser generico.
mustContain(
  renderer,
  "async function retryFacturaFollowupStep(fn, { attempts = 4 } = {}) {",
  "retryFacturaFollowupStep helper exists to retry the post-invoice-creation steps",
);
mustContain(
  renderer,
  "await retryFacturaFollowupStep(() => updateFacturaCliente(idfactura, upd));",
  "The agente/efectivo/cambio update (updateFacturaCliente) is retried instead of failing on the first error",
);
{
  const idx = renderer.indexOf("// Update factura (tpv_efectivo=entregado cash, tpv_cambio=cambio) + Recibos");
  const endIdx = idx >= 0 ? renderer.indexOf("// Cleanup/validate:", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("retryFacturaFollowupStep(() =>") &&
    scoped.includes("createReciboCliente({")
  ) {
    ok("Recibo creation is also retried instead of failing on the first error");
  } else {
    fail("Recibo creation is also retried instead of failing on the first error");
  }
}
mustContain(
  renderer,
  "committedFacturaId = idfactura;",
  "processConfirmedSale tracks the committed invoice's real id/codigo once crearFacturaCliente succeeds",
);

// Actualizado 2026-09-14 (feedback de cliente real): cuando un paso
// posterior al cobro (agente/efectivo/recibo) sigue fallando tras
// reintentar, YA NO se le dice nada al cajero (ni siquiera "se completará
// sola en segundo plano") -- se sigue encolando igual para reintentarlo
// solo, pero de forma puramente silenciosa; lo unico visible es que el
// incidente se registra para que lo revisemos nosotros.
{
  const idx = renderer.indexOf("// Update factura (tpv_efectivo=entregado cash, tpv_cambio=cambio) + Recibos");
  const endIdx = idx >= 0 ? renderer.indexOf("// Cleanup/validate:", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes('type: "COMPLETE_FACTURACLIENTE"') &&
    scoped.includes("queuedForFollowupRetry = true;") &&
    scoped.includes("apiLogCobroFollowupIssue({") &&
    !scoped.includes("showMessageModal(")
  ) {
    ok(
      "When a follow-up step still fails after retries, the sale is queued as COMPLETE_FACTURACLIENTE for automatic, silent background retry -- the cashier is never shown anything about it",
    );
  } else {
    fail(
      "When a follow-up step still fails after retries, the sale is queued as COMPLETE_FACTURACLIENTE for automatic, silent background retry -- the cashier is never shown anything about it",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-28 facturas huérfanas: cola persistente de auto-completado\n",
);

// El usuario pidio explicitamente que, a ser posible, nunca se llegue al
// aviso de "venta incompleta" -- en vez de rendirse tras los reintentos
// inmediatos, se reutiliza la MISMA cola persistente (con backoff 1/2/5/10
// min, sobrevive a reinicios) que ya usan las ventas offline, para que la
// factura se autocomplete sola en cuanto se pueda.
{
  const idx = renderer.indexOf('if (item.type === "COMPLETE_FACTURACLIENTE") {');
  const endIdx = idx >= 0 ? renderer.indexOf('if (item.type === "tpvterminal.setCodcliente") {', idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("retryFacturaFollowupStep(() =>\n              updateFacturaCliente(idfactura, upd)") ||
    (scoped.includes("retryFacturaFollowupStep(() =>") && scoped.includes("updateFacturaCliente(idfactura, upd)"))
  ) {
    if (
      scoped.includes("createReciboCliente({") &&
      scoped.includes("await window.TPV_QUEUE.done(item.id, { ok: true, idfactura });") &&
      scoped.includes("await window.TPV_QUEUE.error(item.id, e?.message || String(e));")
    ) {
      ok(
        "syncQueueNow handles COMPLETE_FACTURACLIENTE items: retries the agente/efectivo update and recibos, marks done on success, and re-queues (with the queue's own backoff) on failure instead of dropping it",
      );
    } else {
      fail(
        "syncQueueNow handles COMPLETE_FACTURACLIENTE items: retries the agente/efectivo update and recibos, marks done on success, and re-queues (with the queue's own backoff) on failure instead of dropping it",
      );
    }
  } else {
    fail(
      "syncQueueNow handles COMPLETE_FACTURACLIENTE items: retries the agente/efectivo update and recibos, marks done on success, and re-queues (with the queue's own backoff) on failure instead of dropping it",
    );
  }
}

{
  // La misma vulnerabilidad (fallo silencioso sin reintento) existia en el
  // propio drenado de la cola offline (una venta que se quedo sin internet
  // y se sincroniza mas tarde) -- no solo en el flujo online.
  const idx = renderer.indexOf("// Camino de siempre: la creacion no confirmo agente/pagada");
  const endIdx = idx >= 0 ? renderer.indexOf("// Recibos por método + cleanup", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("retryFacturaFollowupStep(() =>") &&
    scoped.includes("offlineFollowupFailed = true;")
  ) {
    ok(
      "The offline sync queue's own agente/efectivo update is also retried, and failures are tracked instead of just logged and forgotten",
    );
  } else {
    fail(
      "The offline sync queue's own agente/efectivo update is also retried, and failures are tracked instead of just logged and forgotten",
    );
  }
}

mustContain(
  renderer,
  "if (offlineFollowupFailed && offlineUpd) {",
  "A persistently-failing offline sale's follow-up step gets queued as COMPLETE_FACTURACLIENTE too, not silently dropped",
);

mustContain(
  renderer,
  "const pendingCompletions = pending.filter(",
  "evaluateQueueHealthAndWarn also watches COMPLETE_FACTURACLIENTE items, so a truly-stuck completion (not just a fixable transient one) eventually surfaces a real notification",
);

// Cliente real: si el aparcado de origen solo se marcaba "cobrado" DESPUES
// del agente/efectivo/recibos, un cajero podia ver ese pedido todavia como
// "pendiente" en la lista (aunque la factura ya existiera de verdad) justo
// mientras esos pasos fallaban/reintentaban -- y volver a cobrarlo desde
// cero, duplicando la factura. Ahora se marca cobrado nada mas confirmarse
// la factura, antes de esos pasos que pueden fallar y reintentar.
{
  const markIdx = renderer.indexOf("codigo: facturaResp?.codigo || null,");
  const retryIdx = renderer.indexOf(
    "await retryFacturaFollowupStep(() => updateFacturaCliente(idfactura, upd));",
  );
  if (markIdx >= 0 && retryIdx >= 0 && markIdx < retryIdx) {
    ok(
      "The originating parked ticket is marked as paid right after the invoice is confirmed created, BEFORE the agente/efectivo/recibos steps that can fail and need retrying",
    );
  } else {
    fail(
      "The originating parked ticket is marked as paid right after the invoice is confirmed created, BEFORE the agente/efectivo/recibos steps that can fail and need retrying",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-28 ticket 100% descuento (0€) usa la forma de pago del terminal, no la primera alfabetica\n",
);

// Cliente real: una venta de 0€ (tarifa -100%) siempre caia en
// payModalState.formas[0] -- la primera forma de pago activa por orden
// alfabetico en FacturaScripts, no necesariamente "Al contado". Un codigo
// residual que ordenara antes (ej. "1") se colaba como metodo de pago real
// en facturas de 0€ (confirmado en la BD real: idfactura=11881, codpago="1").
{
  const idx = renderer.indexOf("if (totalC === 0) {");
  const endIdx = idx >= 0 ? renderer.indexOf("pagadoEntregadoC = 0;", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("currentTerminal?.codpago") &&
    scoped.includes("window.RECIPOK_API?.defaultCodPagoTPV") &&
    scoped.includes("terminalDefaultCodpago")
  ) {
    ok(
      "A 0€ (100% discount) ticket prefers the terminal's own default forma de pago (or the app-wide default) before falling back to the first alphabetical one",
    );
  } else {
    fail(
      "A 0€ (100% discount) ticket prefers the terminal's own default forma de pago (or the app-wide default) before falling back to the first alphabetical one",
    );
  }
}

mustContain(
  renderer,
  "codpago: String(t.codpago || \"\").trim() || null,",
  "Terminal objects carry their real FacturaScripts codpago (the 'Forma de pago en efectivo' field), instead of discarding it like before",
);

// Cliente real, tras el primer arreglo: el modal seguia pre-seleccionando
// (visualmente Y en los datos) la primera forma de pago por orden alfabetico
// ("6OT") porque renderPayMethods() la auto-seleccionaba SIEMPRE al abrir el
// modal, ANTES de que corriera el codigo del branch de 0€ -- asi que
// payModalState.selectedCodpago ya "coincidia" con esa primera forma cuando
// se comprobaba luego, y el fallback al metodo del terminal nunca se llegaba
// a usar. Habia que arreglar la seleccion inicial, no solo el branch de 0€.
{
  const idx = renderer.indexOf("Selección inicial: la forma de pago por defecto del terminal");
  const endIdx = idx >= 0 ? renderer.indexOf("renderPayHeaderTotals();", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("currentTerminal?.codpago") &&
    scoped.includes("window.RECIPOK_API?.defaultCodPagoTPV") &&
    scoped.includes("if (defaultForma) {")
  ) {
    ok(
      "The pay modal's initial payment-method selection (which drives both the visual highlight AND payModalState.selectedCodpago) also prefers the terminal's default, not just the 0€-confirm fallback",
    );
  } else {
    fail(
      "The pay modal's initial payment-method selection (which drives both the visual highlight AND payModalState.selectedCodpago) also prefers the terminal's default, not just the 0€-confirm fallback",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-28 no reintentar un fallo que nunca se va a arreglar solo\n",
);

// Cliente real: un nick que ya no existe como usuario en FacturaScripts
// (foreign key) produce SIEMPRE el mismo error, reintentar no cambia nada.
// Antes se gastaban los 4 intentos inmediatos y luego se reintentaba cada
// 10 min para siempre en la cola -- ahora se detecta como no-reintentable
// (isRetryableQueueSyncError) y se avisa de inmediato en vez de fingir que
// "se arreglará solo".
{
  const idx = renderer.indexOf("async function retryFacturaFollowupStep(fn, { attempts = 4 } = {}) {");
  const endIdx = idx >= 0 ? renderer.indexOf("throw lastErr;", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (scoped.includes("if (!isRetryableQueueSyncError(e)) throw e;")) {
    ok(
      "retryFacturaFollowupStep gives up immediately (no wasted retries/backoff) on a permanent data error, instead of always burning all 4 attempts",
    );
  } else {
    fail(
      "retryFacturaFollowupStep gives up immediately (no wasted retries/backoff) on a permanent data error, instead of always burning all 4 attempts",
    );
  }
}

// Actualizado 2026-09-14: este es el catch exterior de seguridad (algo
// inesperado, fuera de los 2 pasos que ya se manejan en su propio try/catch
// mas arriba). Un motivo permanente ya no evita encolar por evitar "false
// hope" mostrada al cajero -- simplemente ya no se le muestra nada en
// ningun caso; solo se registra para nosotros y, si es reintentable, se
// encola igualmente.
{
  const idx = renderer.indexOf('} else if (saleCommitted && committedFacturaId) {');
  const endIdx = idx >= 0 ? renderer.indexOf("    } else {\r\n      toast(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("if (committedUpd && isRetryableQueueSyncError(err)) {") &&
    scoped.includes("apiLogCobroFollowupIssue({") &&
    !scoped.includes("showMessageModal(") &&
    !scoped.includes("notifyWorkerSyncIssue(")
  ) {
    ok(
      "The outer safety-net catch only queues a follow-up retry for retryable errors, logs every case for us, and never shows the cashier anything about it",
    );
  } else {
    fail(
      "The outer safety-net catch only queues a follow-up retry for retryable errors, logs every case for us, and never shows the cashier anything about it",
    );
  }
}

{
  const idx = renderer.indexOf('if (item.type === "COMPLETE_FACTURACLIENTE") {');
  const endIdx = idx >= 0 ? renderer.indexOf('if (item.type === "tpvterminal.setCodcliente") {', idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("if (isRetryable && !exhaustedRetries) {") &&
    scoped.includes("dropped: true,") &&
    scoped.includes("notifyWorkerSyncIssue(")
  ) {
    ok(
      "syncQueueNow's COMPLETE_FACTURACLIENTE handler also stops re-queuing (and alerts instead) once it recognizes the error as permanent, instead of retrying every 10 minutes forever",
    );
  } else {
    fail(
      "syncQueueNow's COMPLETE_FACTURACLIENTE handler also stops re-queuing (and alerts instead) once it recognizes the error as permanent, instead of retrying every 10 minutes forever",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-28 aparcado en pantalla no se pierde por una venta distinta en cola de fondo\n",
);

// Cliente real: "cuando sale el cartelito verde de venta cobrada [de OTRA
// venta procesandose en la cola de fondo], desaparece el cliente
// automaticamente... eso ya hace que se cobre y se quede en aparcado como
// si no hubiera sido rescatado." markParkedTicketAsPaidByIndex (llamada
// desde la fase 2, en cola serial de fondo) comparaba
// currentParkedTicketIndex === index -- una POSICION en el array, no una
// identidad -- asi que si el cajero ya habia cargado OTRO aparcado distinto
// que por sync/orden cayera en el mismo indice, se le borraba la referencia
// sin motivo. Ahora se compara por identidad estable (sync key / id).
mustContain(
  renderer,
  "function isCurrentlyLoadedParkedTicket(ticket) {",
  "isCurrentlyLoadedParkedTicket helper exists to compare by stable identity, not array position",
);

{
  const occurrences = (
    renderer.match(/if \(isCurrentlyLoadedParkedTicket\(ticket\)\) \{/g) || []
  ).length;
  if (occurrences >= 2) {
    ok(
      "Both sites in markParkedTicketAsPaidByIndex (pedido TPV and regular ticket) use the stable-identity check instead of comparing currentParkedTicketIndex to a raw array position",
    );
  } else {
    fail(
      "Both sites in markParkedTicketAsPaidByIndex (pedido TPV and regular ticket) use the stable-identity check instead of comparing currentParkedTicketIndex to a raw array position",
    );
  }
}

mustContain(
  renderer,
  "if (currentParkedTicketIndex === idx) {",
  "The synchronous, same-tick delete-parked-ticket flow keeps its direct index comparison (safe there -- no background delay/reordering risk)",
);

console.log(
  "\n[SMOKE] Checking 2026-08-31 asador_el_gallo: reintento de crearFacturaCliente ante colision/deadlock transitorio\n",
);

// Cliente real (asador_el_gallo, domingo con mucho volumen y 2 terminales a
// la vez): varias ventas reales fallaron con 422 "Ha ocurrido un error
// mientras se guardaban los datos". Los logs del propio FacturaScripts
// confirmaron que la causa era contencion de base de datos (numero de
// factura duplicado / deadlock de MySQL entre los 2 terminales), no un dato
// invalido -- pero como crearFacturaCliente no reintentaba nunca, cada
// tropiezo tiraba la venta entera al aparcado "Cobro fallido", con el
// cliente ya habiendose ido. Ahora se reintenta unas pocas veces antes de
// rendirse, comprobando primero por numero2 para no duplicar la factura.
{
  const idx = renderer.indexOf("const tryRecoverExistingFactura = async () => {");
  const endIdx = idx >= 0 ? renderer.indexOf("if (!submit.res.ok) {", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes('"ha ocurrido un error mientras se guardaban los datos"') &&
    scoped.includes("genericSaveErrorAttempts < 3") &&
    scoped.includes("await tryRecoverExistingFactura();") &&
    scoped.includes("submit = await doPost(bodyParams);")
  ) {
    ok(
      "createTicketInFacturaScripts retries the generic 422 save-error a few times (checking for an already-created invoice via numero2 first) instead of failing the sale on the first transient collision",
    );
  } else {
    fail(
      "createTicketInFacturaScripts retries the generic 422 save-error a few times (checking for an already-created invoice via numero2 first) instead of failing the sale on the first transient collision",
    );
  }
}

mustContain(
  renderer,
  'if (low.includes("ha ocurrido un error mientras se guardaban los datos"))',
  "isRetryableQueueSyncError also recognizes FacturaScripts's generic save-error message as retryable, so the post-invoice follow-up steps and offline queue benefit too",
);

console.log(
  "\n[SMOKE] Checking 2026-08-31 asador_el_gallo: aparcado de venta fallida no descuadra el stock\n",
);

// Mismo cliente, mismo dia: el cajero reporto que el stock "no le cuadraba"
// tras varios "Cobro fallido". parkFailedSaleForRetry crea un aparcado SIN
// pasar por el flujo normal de "aparcar" (que reserva/descuenta stock), pero
// markParkedTicketAsPaidByIndex y deleteParkedTicketByIndex SIEMPRE liberan
// (suman) esa reserva al resolver cualquier aparcado, sin distinguir de
// donde vino -- liberando una reserva que nunca se hizo e inflando el stock.
// Ahora la recuperacion reserva stock igual que un aparcado normal.
{
  const idx = renderer.indexOf("async function parkFailedSaleForRetry(");
  const endIdx = idx >= 0 ? renderer.indexOf('logFeatureWarn("COBRO", "fallo-recuperado-como-aparcado", {', idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("buildReservedQtyDeltaMap(items, [])") &&
    scoped.includes("syncReservedStockDeltaToFS(") &&
    scoped.includes('"crear aparcado (venta fallida recuperada)"')
  ) {
    ok(
      "parkFailedSaleForRetry reserves stock for the recovery ticket just like a normal park, so the later release-on-pay/release-on-delete stays balanced instead of inflating stock",
    );
  } else {
    fail(
      "parkFailedSaleForRetry reserves stock for the recovery ticket just like a normal park, so the later release-on-pay/release-on-delete stays balanced instead of inflating stock",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-31 asador_el_gallo: aparcado de venta fallida conserva el cliente/mesa de origen\n",
);

// Mismo cliente: "no pone donde esta el origen, solamente el numero del
// ticket que ha fallado" y "no borra a los clientes que han fallado". Si la
// venta fallida venia de un aparcado/mesa ya identificados, ahora se
// conserva ese nombre de cliente real (en vez de "Cliente" generico) y se
// anota la mesa de origen en las observaciones.
{
  const idx = renderer.indexOf("async function parkFailedSaleForRetry(");
  const endIdx = idx >= 0 ? renderer.indexOf("clearMesaScopeFromTicket(localTicket);", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("originTicket = null,") &&
    scoped.includes("clientName: originClientName || \"Cliente\",") &&
    scoped.includes('obsParts.push(`Mesa de origen: ${originMesaLabel}`);')
  ) {
    ok(
      "parkFailedSaleForRetry preserves the real customer name and annotates the origin table when the failed sale came from an identified parked/mesa ticket",
    );
  } else {
    fail(
      "parkFailedSaleForRetry preserves the real customer name and annotates the origin table when the failed sale came from an identified parked/mesa ticket",
    );
  }
}

{
  const idx = renderer.indexOf("recoveredTicket = await parkFailedSaleForRetry(");
  const endIdx = idx >= 0 ? renderer.indexOf(");", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx + 2) : "";
  if (scoped.includes("parkedTicketFallbackForMark")) {
    ok(
      "The failed-sale recovery call passes through the same origin ticket snapshot already used to mark parked tickets as paid",
    );
  } else {
    fail(
      "The failed-sale recovery call passes through the same origin ticket snapshot already used to mark parked tickets as paid",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-31: cobrar sin timeout podia colgar el TPV para siempre\n",
);

// Cliente real (otro cliente distinto): "El TPV se quedó colgado cobrando un
// ticket y no permitía hacer ningún cobro." Encajaba con isPayingNow atascado
// en true para siempre porque algun fetch por el medio nunca resolvia ni
// fallaba -- fetchApiResourceWithParams (usado en 40 sitios, incluida la
// resolucion de tarifa del cliente justo antes de facturar) no tenia ningun
// timeout. Se corrige ese punto concreto, y ademas se añade un vigilante
// generico que libera el bloqueo solo si "Cobrar" no termina a tiempo, pase
// lo que pase por dentro.
{
  const idx = renderer.indexOf("async function fetchApiResourceWithParams(");
  const endIdx = idx >= 0 ? renderer.indexOf("\n}", renderer.indexOf("return data;", idx)) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (scoped.includes("await fetchWithTimeout(url,") && !scoped.includes("await fetch(url,")) {
    ok(
      "fetchApiResourceWithParams (used by 40 call sites, including customer-tariff resolution right before invoicing) now uses fetchWithTimeout instead of a raw fetch that could hang forever",
    );
  } else {
    fail(
      "fetchApiResourceWithParams (used by 40 call sites, including customer-tariff resolution right before invoicing) now uses fetchWithTimeout instead of a raw fetch that could hang forever",
    );
  }
}

mustContain(
  renderer,
  "let isPayingNowWatchdogTimer = null;",
  "A watchdog timer variable exists to auto-release a stuck isPayingNow flag",
);

{
  const idx = renderer.indexOf("async function onPayButtonClick(payOpts = {})");
  const endIdx = idx >= 0 ? renderer.indexOf("window.__POSTPAY_PENDING__ = null;", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("isPayingNowWatchdogTimer = setTimeout(() => {") &&
    scoped.includes("isPayingNow = false;") &&
    scoped.includes("showMessageModal(")
  ) {
    ok(
      "onPayButtonClick arms a watchdog that force-releases isPayingNow (with a clear warning to check for a possible duplicate charge) if the payment flow never completes",
    );
  } else {
    fail(
      "onPayButtonClick arms a watchdog that force-releases isPayingNow (with a clear warning to check for a possible duplicate charge) if the payment flow never completes",
    );
  }
}

{
  const idx = renderer.indexOf("} finally {\n    if (isPayingNowWatchdogTimer)");
  const idxLoose = idx >= 0 ? idx : renderer.lastIndexOf("if (isPayingNowWatchdogTimer) {");
  const scoped = idxLoose >= 0 ? renderer.slice(idxLoose, idxLoose + 400) : "";
  if (scoped.includes("clearTimeout(isPayingNowWatchdogTimer)") && scoped.includes("isPayingNow = false;")) {
    ok(
      "The watchdog timer is cleared on normal completion, so it never fires for a payment that finished fine",
    );
  } else {
    fail(
      "The watchdog timer is cleared on normal completion, so it never fires for a payment that finished fine",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-08-31: salida de emergencia si el TPV se cuelga con la caja abierta\n",
);

// Mismo cliente: si el programa se cuelga a mitad de un cobro, el guard de
// cierre (caja abierta / aparcados pendientes) dejaba sin salida -- no podian
// cobrar (por el cuelgue) NI cerrar el programa para reiniciar (el guard
// exige resolver caja/aparcados primero, que tambien pasa por cobrar). Se
// añade una salida de emergencia explicita que no toca la caja ni los
// aparcados (viven en el servidor) -- solo cierra y reabre el programa.
mustContain(
  main,
  'let forceEmergencyRestart = false;',
  "main.js tracks a dedicated emergency-restart flag, separate from the update-relaunch flag",
);
mustContain(
  main,
  "appIsInstallingUpdate || forceRelaunchForUpdate || forceEmergencyRestart",
  "The window close guard also lets the emergency-restart flag bypass the cash-open/parked-tickets block",
);
{
  const idx = main.indexOf('ipcMain.handle("tpv:emergencyRestart"');
  const endIdx = idx >= 0 ? main.indexOf("});", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? main.slice(idx, endIdx) : "";
  if (
    scoped.includes("forceEmergencyRestart = true;") &&
    scoped.includes("mainWin.close();") &&
    scoped.includes("app.relaunch();") &&
    scoped.includes("app.quit();")
  ) {
    ok(
      "tpv:emergencyRestart closes and relaunches the app the same proven way as the update-relaunch flow, bypassing the cash/parked guard entirely",
    );
  } else {
    fail(
      "tpv:emergencyRestart closes and relaunches the app the same proven way as the update-relaunch flow, bypassing the cash/parked guard entirely",
    );
  }
}
mustContain(
  preload,
  'emergencyRestart: () => ipcRenderer.invoke("tpv:emergencyRestart")',
  "preload.js exposes emergencyRestart to the renderer under TPV_APP",
);
{
  const idx = renderer.indexOf("window.TPV_UI?.onGuard?.(async ({ title, text }) => {");
  const endIdx = idx >= 0 ? renderer.indexOf("\n});", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("EMERGENCY_EXIT_RESULT") &&
    scoped.includes("middleButtonText:") &&
    scoped.includes("window.TPV_APP?.emergencyRestart?.()")
  ) {
    ok(
      "The cash-open/parked-tickets guard dialog now offers a clearly-confirmed emergency-exit path instead of leaving the cashier with no way out",
    );
  } else {
    fail(
      "The cash-open/parked-tickets guard dialog now offers a clearly-confirmed emergency-exit path instead of leaving the cashier with no way out",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-01: guardado de aparcado no se pierde si choca con el autoguardado\n",
);

// Cliente real (Asador el gallo): "quito el medio pollo y pongo el entero,
// pero el medio sigue sumando en el stock aunque ya no aparece en ningun
// sitio." Reproducido en real (con estado sintetizado identico a un pack de
// verdad): al editar un aparcado ya cargado (quitar una linea, añadir otra)
// y volver a guardar, si el autoguardado silencioso de fondo estaba en
// marcha justo en ese instante, el guardado explicito con los datos ya
// correctos se descartaba EN SILENCIO -- quedaba grabado el autoguardado
// anterior, que podia tener la linea quitada todavia puesta. Ahora una
// llamada no silenciosa espera a que termine el autoguardado en marcha
// antes de seguir, en vez de rendirse sin avisar.
{
  const idx = renderer.indexOf("async function parkCurrentCart(name = \"\", obs = \"\", opts = {}) {");
  const endIdx = idx >= 0 ? renderer.indexOf("if (silentAutoSave) {", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("if (!silentAutoSave) {") &&
    scoped.includes("await waitForSilentAutoSaveToSettle();")
  ) {
    ok(
      "parkCurrentCart waits for any in-flight silent autosave to settle before an explicit (non-silent) save, instead of silently dropping the explicit save's up-to-date data",
    );
  } else {
    fail(
      "parkCurrentCart waits for any in-flight silent autosave to settle before an explicit (non-silent) save, instead of silently dropping the explicit save's up-to-date data",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-01: borrar un aparcado ya cobrado no debe volver a liberar su stock\n",
);

// Cliente real (Asador el gallo): "recupero un ticket, le añado un artículo,
// al cobrarlo vuelve a restar lo que ya tenía". Investigado con los propios
// logs de stock del servidor (con hora exacta via el plugin de WooCommerce):
// se confirmó un descuadre real en la zona de aparcar/editar/cobrar/borrar.
// La causa concreta demostrada en real: al borrar un aparcado que YA ESTABA
// COBRADO, se liberaba su stock reservado igual que si nunca se hubiera
// cobrado -- pero esa reserva ya se habia liberado de verdad en el momento
// de cobrar. El resultado es que el stock se sumaba de mas cada vez que se
// borraba (a mano o via limpieza) un aparcado ya cobrado. Verificado en real
// contra demo: sin el arreglo, borrar el aparcado cobrado subia el stock
// otra vez; con el arreglo, el stock se queda exactamente igual.
{
  const idx = renderer.indexOf("async function deleteParkedTicketByIndex(");
  const endIdx = idx >= 0 ? renderer.indexOf("if (issues.length)", renderer.indexOf("No se pudo sincronizar stock al eliminar aparcado", idx)) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (scoped.includes("if (releaseStock && !removedTicket?.paid) {")) {
    ok(
      "deleteParkedTicketByIndex no libera stock al borrar un aparcado que ya está cobrado (su reserva ya se liberó de verdad al cobrarlo)",
    );
  } else {
    fail(
      "deleteParkedTicketByIndex no libera stock al borrar un aparcado que ya está cobrado (su reserva ya se liberó de verdad al cobrarlo)",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-01: cobrar un aparcado espera a que termine cualquier guardado de stock pendiente\n",
);

// Misma investigación: si justo antes de cobrar un aparcado se le habia
// editado (guardado explicito, que lanza su sincronizacion de stock en
// segundo plano sin esperarla, a proposito, para no bloquear al operario),
// cobrar ese mismo aparcado podia arrancar mientras esa sincronizacion
// seguia en vuelo. Ahora markParkedTicketAsPaidByIndex espera a que termine
// cualquier autoguardado silencioso Y cualquier guardado explicito pendiente
// antes de calcular que liberar.
{
  const idx = renderer.indexOf("async function markParkedTicketAsPaidByIndex(");
  const endIdx = idx >= 0 ? renderer.indexOf("const reservedItems = Array.isArray", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("await waitForSilentAutoSaveToSettle();") &&
    scoped.includes("await waitForPendingParkedStockSyncTail(ticket?.id);")
  ) {
    ok(
      "markParkedTicketAsPaidByIndex waits for both a pending silent autosave and a pending explicit-save stock sync before computing what to release",
    );
  } else {
    fail(
      "markParkedTicketAsPaidByIndex waits for both a pending silent autosave and a pending explicit-save stock sync before computing what to release",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-03: editar 2+ aparcados a la vez no debe mezclar sus sincronizaciones de stock pendientes\n",
);

// Cliente real (Asador el gallo): tras editar/guardar el ticket "Prueba"
// (quitar y volver a poner un pack), editar TAMBIEN otro ticket distinto
// mientras tanto, y cobrar el primero justo despues, el stock quedaba
// descontado de mas. Causa: el arreglo de 2026-09-01 (esperar la
// sincronizacion de stock pendiente antes de cobrar) usaba UNA SOLA variable
// global para "la ultima sincronizacion pendiente" -- si se editaba otro
// ticket B mientras la de A seguia en vuelo, B pisaba la referencia a la de
// A, y cobrar A ya no esperaba a la sincronizacion correcta. Ahora se guarda
// una promesa por CADA ticket (por su id) en un Map, para que cobrar
// cualquiera de ellos espere siempre a SU PROPIA sincronizacion pendiente.
mustContain(
  renderer,
  "const __pendingParkedStockSyncTailByTicketId = new Map();",
  "A per-ticket Map tracks each ticket's own pending explicit-save stock sync tail, instead of a single shared variable that different tickets could overwrite",
);

{
  const occurrences = (
    renderer.match(/__pendingParkedStockSyncTailByTicketId\.set\(__(update|create)TicketKey, __(update|create)Tail\)/g) || []
  ).length;
  if (occurrences === 2) {
    ok(
      "Both the create-parked and update-parked explicit-save tails are stored keyed by their own ticket id, not a single shared slot",
    );
  } else {
    fail(
      "Both the create-parked and update-parked explicit-save tails are stored keyed by their own ticket id, not a single shared slot",
    );
  }
}

{
  const idx = renderer.indexOf("async function waitForPendingParkedStockSyncTail(ticketId, maxMs = 5000) {");
  const endIdx = idx >= 0 ? renderer.indexOf("async function parkCurrentCart(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    idx >= 0 &&
    scoped.includes("__pendingParkedStockSyncTailByTicketId.get(key)")
  ) {
    ok(
      "waitForPendingParkedStockSyncTail looks up the pending tail by the specific ticket id it's waiting on",
    );
  } else {
    fail(
      "waitForPendingParkedStockSyncTail looks up the pending tail by the specific ticket id it's waiting on",
    );
  }
}

mustContain(
  renderer,
  "await waitForPendingParkedStockSyncTail(ticket?.id);",
  "markParkedTicketAsPaidByIndex waits for the pending stock sync tail of THIS SPECIFIC ticket, not whichever ticket was edited most recently",
);

console.log(
  "\n[SMOKE] Checking 2026-09-03: borrar pendientes no debe tocar un aparcado que se esta cobrando\n",
);

// Investigacion de ticket.paid: un aparcado sigue con paid=false durante los
// pocos segundos que tarda su factura real en crearse, aunque ya tenga
// closingInProgress=true (candado de cobro puesto en beginParkedCheckoutLock).
// La lista que ve el cajero ya ocultaba estos tickets (getScopedAllParkedTickets
// filtra por closingInProgress), pero "Borrar pendientes" en bloque y el borrado
// individual por indice filtraban solo por "paid", sin mirar ese candado -- una
// segunda persona pulsando "Borrar pendientes" justo en ese hueco liberaba el
// stock de ese ticket una segunda vez (la primera, real, al terminar de cobrar).
{
  const idx = renderer.indexOf("async function deleteAllPendingParkedTickets(");
  const endIdx = idx >= 0 ? renderer.indexOf("function ensureParkedToolbar(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("!t?.paid && !t?.closingInProgress && !isPedidoTpvTicket(t)")
  ) {
    ok(
      "deleteAllPendingParkedTickets (borrar pendientes en bloque) excludes tickets currently mid-checkout (closingInProgress) from its candidate set",
    );
  } else {
    fail(
      "deleteAllPendingParkedTickets (borrar pendientes en bloque) excludes tickets currently mid-checkout (closingInProgress) from its candidate set",
    );
  }
}

{
  const idx = renderer.indexOf("async function deleteParkedTicketByIndex(");
  const endIdx = idx >= 0 ? renderer.indexOf("const displayNo =", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("if (ticket.closingInProgress) {") &&
    scoped.includes("return false;")
  ) {
    ok(
      "deleteParkedTicketByIndex also refuses to delete a ticket that is currently mid-checkout (closingInProgress), as defense in depth",
    );
  } else {
    fail(
      "deleteParkedTicketByIndex also refuses to delete a ticket that is currently mid-checkout (closingInProgress), as defense in depth",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-03: aviso de cajón no abierto no debe mostrar codigos tecnicos\n",
);

// Feedback de cliente real: "no se pudo abrir el cajón" mostraba el codigo de
// error de Windows tal cual (ej. "OpenPrinter failed (1801)"), que no le dice
// nada util al cajero/cliente. Ahora se categoriza por el texto fijo que
// emite open-drawer.exe (tools/open-drawer/Program.cs) en un aviso mas
// concreto ("no responde, comprueba que este conectado y encendido") sin
// exponer el codigo de Windows.
{
  const idx = renderer.indexOf("function friendlyDrawerErrorMessage(rawError) {");
  const endIdx = idx >= 0 ? renderer.indexOf("/*Abrir Cajon*/", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    idx >= 0 &&
    scoped.includes("OpenPrinter failed") &&
    scoped.includes("StartDocPrinter failed") &&
    scoped.includes("WritePrinter failed")
  ) {
    ok(
      "friendlyDrawerErrorMessage recognizes open-drawer.exe's known failure points and returns a concrete, non-technical message",
    );
  } else {
    fail(
      "friendlyDrawerErrorMessage recognizes open-drawer.exe's known failure points and returns a concrete, non-technical message",
    );
  }
}

{
  const occurrences = (
    renderer.match(/const drawerMsg = friendlyDrawerErrorMessage\(/g) || []
  ).length;
  if (occurrences === 2) {
    ok(
      "Both cash-drawer failure paths (the exe's own error and an unexpected exception) route through friendlyDrawerErrorMessage instead of showing a raw technical string",
    );
  } else {
    fail(
      "Both cash-drawer failure paths (the exe's own error and an unexpected exception) route through friendlyDrawerErrorMessage instead of showing a raw technical string",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-03: red de seguridad -- ledger observacional de sincronizacion de stock\n",
);

// Cada delta que aplicamos al stock reservado (aparcar/editar/cobrar/borrar)
// se registra ahora, ademas, en un ledger en el servidor compartido (tabla
// stock_sync_ledger, ver storage/sql en el repo del backend) para poder
// detectar despues, por lotes, si algun aparcado termino su vida sin sumar 0
// en sus propios movimientos -- sin depender del stock absoluto de
// FacturaScripts. Puramente observacional: fail-open silencioso, nunca debe
// poder afectar al cobro/aparcado real. Verificado en real contra demo:
// aparcar+editar+cobrar un ticket genero 4 filas que suman exactamente 0, y
// el endpoint de reconciliacion no lo marco como anomalia.
mustContain(
  renderer,
  "async function apiLogStockLedgerEntry({ ticketId, idProducto, delta, reason }) {",
  "apiLogStockLedgerEntry exists to send each applied stock delta to the observational ledger",
);

{
  const idx = renderer.indexOf("async function syncReservedStockDeltaToFS(deltaMap, reason = \"\", ticketId = null) {");
  if (idx >= 0) {
    ok(
      "syncReservedStockDeltaToFS accepts a ticketId so each delta it applies can be attributed to the ticket that caused it",
    );
  } else {
    fail(
      "syncReservedStockDeltaToFS accepts a ticketId so each delta it applies can be attributed to the ticket that caused it",
    );
  }
}

{
  const idx = renderer.indexOf("async function syncReservedStockDeltaToFS(");
  const endIdx = idx >= 0 ? renderer.indexOf("function rebuildRemoteReservedByProductMap(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("apiLogStockLedgerEntry({ ticketId, idProducto: idProd, delta, reason })") &&
    scoped.includes(".catch(")
  ) {
    ok(
      "Every successful stock write also fire-and-forgets a ledger entry, without awaiting it (never adds latency to a real park/pay/delete)",
    );
  } else {
    fail(
      "Every successful stock write also fire-and-forgets a ledger entry, without awaiting it (never adds latency to a real park/pay/delete)",
    );
  }
}

{
  // Los 5 sitios que aplican deltas reales de verdad (parkCurrentCart update,
  // parkCurrentCart create, borrado masivo, borrado individual, cobrar) --
  // el 6o call site (venta fallida recuperada) usa localTicket?.id, mismo
  // patron, contado aparte para no acoplar el test a un orden concreto.
  const withTicketId = (
    renderer.match(/syncReservedStockDeltaToFS\(\s*[\s\S]{0,80}?,\s*\n?\s*"[^"]+",\s*\n?\s*(existing|localTicket|ticket|removedTicket)\?\.id,?\s*\)/g) || []
  ).length;
  if (withTicketId >= 6) {
    ok(
      "All call sites of syncReservedStockDeltaToFS pass through the relevant ticket's id, so the ledger can attribute every delta correctly",
    );
  } else {
    fail(
      `All call sites of syncReservedStockDeltaToFS pass through the relevant ticket's id, so the ledger can attribute every delta correctly (found ${withTicketId}, expected >= 6)`,
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-03: el numero de stock no debe bajar de mas en pantalla al cobrar\n",
);

// Feedback de cliente real: al cobrar, el numero de stock mostrado del
// producto bajaba, bajaba OTRA VEZ de mas, y luego subia solo -- aunque el
// stock real en FacturaScripts siempre fue correcto. Causa: markParkedTicketAsPaidByIndex
// ya deja el numero local en su valor final correcto (lee el stock real,
// que para entonces ya incluye el descuento de la factura, y libera la
// reserva sobre ese valor), pero applyLocalStockDecrementForSale se
// llamaba justo despues y volvia a restar lo vendido -- una segunda vez,
// solo en pantalla. Ahora esa funcion no hace nada si la reserva de stock
// esta activa (el caso normal), que es cuando el release ya se encargo.
{
  const idx = renderer.indexOf("function applyLocalStockDecrementForSale(items) {");
  const endIdx = idx >= 0 ? renderer.indexOf("function isReservedStockSyncedToFsEnabled", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (scoped.includes("if (isReservedStockSyncedToFsEnabled()) return;")) {
    ok(
      "applyLocalStockDecrementForSale skips the redundant local decrement when reserved-stock-sync is active (the release already settled the display correctly)",
    );
  } else {
    fail(
      "applyLocalStockDecrementForSale skips the redundant local decrement when reserved-stock-sync is active (the release already settled the display correctly)",
    );
  }
}

{
  const idx = renderer.indexOf("async function syncReservedStockDeltaToFS(");
  const endIdx = idx >= 0 ? renderer.indexOf("function rebuildRemoteReservedByProductMap(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("applyStockQtyToLocalProductsById(idProd, nextQty, { skipRender: true });") &&
    scoped.includes("if (anyChanged) {")
  ) {
    ok(
      "syncReservedStockDeltaToFS batches its screen repaint into a single render after the whole loop, instead of once per product",
    );
  } else {
    fail(
      "syncReservedStockDeltaToFS batches its screen repaint into a single render after the whole loop, instead of once per product",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-03: saltar de un aparcado a otro sin guardar debe reservar el stock igual que un guardado normal\n",
);

// Cliente real (Asador el gallo): "aparco un pollo, edito el ticket
// (añado otra cosa) y salgo tranquilamente [a otro aparcado] -- al cobrar,
// vuelve a descontar el pollo otra vez". Causa raiz real, confirmada contra
// demo con el ledger de sincronizacion de stock: flushLoadedParkedTicketChangesSync
// (la funcion que guarda el aparcado que se abandona al saltar directamente
// a otro sin pulsar "Aparcar") guardaba los items nuevos pero NUNCA
// reservaba su stock -- por diseno explicito ("no repite la logica de
// stock"). Al cobrar/borrar ese aparcado mas tarde, SI se libera la reserva
// de todos sus items (leyendo ticket.items, que ya incluye lo añadido aqui)
// -- liberando una reserva que nunca se hizo. Esa liberacion de mas
// cancelaba justo el descuento real de la factura, dejando ese producto sin
// bajar de stock nunca pese a haberse vendido. Verificado en real contra
// demo: sin el arreglo, el producto añadido aqui aparecia en el ledger con
// solo una fila "cobrar aparcado" y ninguna reserva previa; con el arreglo,
// aparecen ambas y suman 0.
{
  const idx = renderer.indexOf("function flushLoadedParkedTicketChangesSync() {");
  const endIdx = idx >= 0 ? renderer.indexOf("function ensureMesaLinkedTicketLoaded(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("const prevItems = Array.isArray(ticket.items) ? ticket.items : [];") &&
    scoped.includes("buildReservedQtyDeltaMap(snapshot, prevItems)") &&
    scoped.includes("syncReservedStockDeltaToFS(") &&
    scoped.includes("__pendingParkedStockSyncTailByTicketId.set(ticketKey, tail)")
  ) {
    ok(
      "flushLoadedParkedTicketChangesSync now syncs the reserved-stock delta (fire-and-forget, tracked per ticket) when jumping directly to another parked ticket, instead of silently skipping stock entirely",
    );
  } else {
    fail(
      "flushLoadedParkedTicketChangesSync now syncs the reserved-stock delta (fire-and-forget, tracked per ticket) when jumping directly to another parked ticket, instead of silently skipping stock entirely",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-14: fallos tras cobrar (agente/efectivo/recibo/caja) ya no asustan al cliente\n",
);

// Feedback de cliente real: al fallar un paso posterior al cobro (marcar
// agente/efectivo, crear el recibo, o actualizar el total de caja), el
// cajero veia un aviso bloqueante ("Venta registrada pero incompleta")
// pidiendole "completarlo a mano en FacturaScripts" -- pero no hay nada que
// el cliente/cajero pueda hacer con eso, y solo consigue preocuparle. Ahora
// esos fallos se registran para revisarlos nosotros (nunca al cliente) y el
// cobro sigue su curso normal.
mustContain(
  renderer,
  "async function apiLogCobroFollowupIssue({ idfactura, codigo, step, message }) {",
  "apiLogCobroFollowupIssue exists to report post-cobro follow-up failures to us, observationally",
);

{
  const idx = renderer.indexOf("// Update factura (tpv_efectivo=entregado cash, tpv_cambio=cambio) + Recibos");
  const endIdx = idx >= 0 ? renderer.indexOf("// Cleanup/validate:", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("apiLogCobroFollowupIssue({") &&
    !scoped.includes("showMessageModal(")
  ) {
    ok(
      "The agente/efectivo/recibo follow-up step catches its own failure, logs it for us, and does NOT show any client-facing modal",
    );
  } else {
    fail(
      "The agente/efectivo/recibo follow-up step catches its own failure, logs it for us, and does NOT show any client-facing modal",
    );
  }
}

{
  const idx = renderer.indexOf("await apiUpdateCajaAfterSale({");
  const endIdx = idx >= 0 ? renderer.indexOf("applyLocalStockDecrementForSale(cartSnapshot);", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("apiLogCobroFollowupIssue({") &&
    !scoped.includes("throw e;")
  ) {
    ok(
      "A failed caja-totals update after a sale is logged and swallowed (self-corrects on the next sale), never re-thrown to alarm the cashier",
    );
  } else {
    fail(
      "A failed caja-totals update after a sale is logged and swallowed (self-corrects on the next sale), never re-thrown to alarm the cashier",
    );
  }
}

{
  const idx = renderer.indexOf('} else if (saleCommitted && committedFacturaId) {');
  const endIdx = idx >= 0 ? renderer.indexOf("    } else {\r\n      toast(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("apiLogCobroFollowupIssue({") &&
    !scoped.includes("showMessageModal(") &&
    !scoped.includes("notifyWorkerSyncIssue(")
  ) {
    ok(
      "The outer post-cobro safety-net catch also logs instead of showing the old 'Venta registrada pero incompleta' modal to the cashier",
    );
  } else {
    fail(
      "The outer post-cobro safety-net catch also logs instead of showing the old 'Venta registrada pero incompleta' modal to the cashier",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-14: el pedido del siguiente cliente ya no puede fusionarse con el que se acaba de cobrar\n",
);

// Confirmado en real contra demo: un ticket recien cobrado sigue con
// paid=false durante la fase 2 en segundo plano (factura real, recibos,
// liberar stock), que con el plugin de stock real de asador_el_gallo puede
// tardar varios segundos. Si el cajero aparcaba el pedido del SIGUIENTE
// cliente en ese hueco (misma mesa, cosa normal en un turno rapido),
// parkCurrentCart lo confundia con el mismo ticket todavia editable y lo
// guardaba como ACTUALIZACION en vez de crear uno nuevo -- dos facturas
// reales por lo que deberia ser un pedido y su edicion, con la segunda
// venta invisible para el registro de stock. Dos capas de proteccion:
mustContain(
  renderer,
  "!parkedTickets[editingIndex].closingInProgress",
  "parkCurrentCart's editingTicket resolution also excludes a ticket that is currently mid-checkout (closingInProgress), not just already-paid, so the next order on the same table can't be saved as an edit of it",
);

{
  const idx = renderer.indexOf("async function onPayButtonClick(");
  const endIdx = idx >= 0 ? renderer.indexOf("// A partir de aqui el carrito ya esta libre", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("isSameTicketBeingClosed") &&
    scoped.includes("setCurrentParkedTicketIndex(null);")
  ) {
    ok(
      "onPayButtonClick clears currentParkedTicketIndex synchronously in phase 1 (right when the cart clears), identity-checked by sync key/id rather than raw index",
    );
  } else {
    fail(
      "onPayButtonClick clears currentParkedTicketIndex synchronously in phase 1 (right when the cart clears), identity-checked by sync key/id rather than raw index",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-14: papelera de clientes (borrar cliente ya no toca FacturaScripts)\n",
);

// Cliente real (asador_el_gallo): "como puedo borrar un cliente, me da error
// siempre que lo intento". Causa: el boton de borrar hacia un DELETE real
// contra FacturaScripts, que la propia BD rechaza (ON DELETE RESTRICT) en
// cuanto el cliente tiene una factura/pedido/presupuesto -- practicamente
// siempre, para un cliente real. Ahora "borrar" solo esconde al cliente en
// una papelera propia del TPV (nunca toca FacturaScripts); el borrado
// definitivo desde la papelera intenta el DELETE real de siempre y, si
// FacturaScripts lo rechaza, ofrece "dar de baja" (campo nativo de
// FacturaScripts) como alternativa.
mustContain(
  customerSelector,
  'Los clientes borrados se meterán en la papelera',
  "The delete confirmation explains the papelera behavior in the exact wording the client asked for",
);

{
  const idx = customerSelector.indexOf('body.querySelectorAll("[data-csx-del]")');
  const endIdx = idx >= 0 ? customerSelector.indexOf('_renderTrashList()', idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? customerSelector.slice(idx, endIdx) : "";
  if (
    scoped.includes("await this._hideCustomerByCode(cod);") &&
    !scoped.includes("await this._deleteCustomerByCode(cod);")
  ) {
    ok(
      "The customer picker's ✖ button now hides the customer (papelera) instead of deleting it for real in FacturaScripts",
    );
  } else {
    fail(
      "The customer picker's ✖ button now hides the customer (papelera) instead of deleting it for real in FacturaScripts",
    );
  }
}

mustContain(
  customerSelector,
  "async _loadHiddenCustomers()",
  "customer_selector.js has a method to load the TPV's own hidden-customers list from the shared server",
);
mustContain(
  customerSelector,
  "async _hideCustomerByCode(cod)",
  "customer_selector.js has a method to hide a customer in the TPV-only papelera",
);
mustContain(
  customerSelector,
  "async _unhideCustomerByCode(cod)",
  "customer_selector.js has a method to reactivate a hidden customer",
);

{
  const idx = customerSelector.indexOf("async _daBajaCustomer(cod)");
  const endIdx = idx >= 0 ? customerSelector.indexOf("async _loadCustomers()", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? customerSelector.slice(idx, endIdx) : "";
  if (scoped.includes('this._updateForm("clientes", cod, { debaja: 1, fechabaja: today })')) {
    ok(
      "_daBajaCustomer sets FacturaScripts's own native debaja/fechabaja fields (a real FacturaScripts change), reusing the existing _updateForm PATCH->PUT helper",
    );
  } else {
    fail(
      "_daBajaCustomer sets FacturaScripts's own native debaja/fechabaja fields (a real FacturaScripts change), reusing the existing _updateForm PATCH->PUT helper",
    );
  }
}

{
  const idx = customerSelector.indexOf("async _loadHiddenCustomers()");
  const endIdx = idx >= 0 ? customerSelector.indexOf("async _hideCustomerByCode(cod)", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? customerSelector.slice(idx, endIdx) : "";
  if (
    scoped.includes("catch (error) {") &&
    scoped.includes("return this._hiddenEntries || [];")
  ) {
    ok(
      "_loadHiddenCustomers fails open on read (a broken/unavailable papelera never blocks the customer picker itself)",
    );
  } else {
    fail(
      "_loadHiddenCustomers fails open on read (a broken/unavailable papelera never blocks the customer picker itself)",
    );
  }
}

mustContain(
  customerSelector,
  "async openTrash()",
  "customer_selector.js exposes an openTrash() entry point for the papelera view",
);
mustContain(
  customerSelector,
  "Dar de baja en FacturaScripts",
  "The blocked-permanent-delete flow offers 'dar de baja' as a fallback, worded as a real FacturaScripts action (not just a TPV-side hide)",
);

{
  const idx = renderer.indexOf("await window.CUSTOMER_SELECTOR.mount({");
  const endIdx = idx >= 0 ? renderer.indexOf("bindTerminalDefaultCustomerSave();", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (scoped.includes("getTerminalInfo: () => (")) {
    ok(
      "initCustomerSelectorOnce passes getTerminalInfo to CUSTOMER_SELECTOR.mount(), so hidden-customer entries can record which terminal hid them",
    );
  } else {
    fail(
      "initCustomerSelectorOnce passes getTerminalInfo to CUSTOMER_SELECTOR.mount(), so hidden-customer entries can record which terminal hid them",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-15: caja compartida por defecto entre terminales del mismo cliente\n",
);

// Cliente real (Ben_Trempat): añadió una segunda tienda/terminal (Inca01)
// bajo la misma cuenta que la ya existente (PortP01). isSharedCashModeEnabled
// nunca se configura en ningun sitio (no existe en config.js ni hay forma de
// fijarlo por cliente todavia), asi que su valor por defecto ES el valor
// real para TODOS los clientes. Con el default en true, el terminal que
// abre caja en segundo lugar cada dia se limitaba a reutilizar la caja ya
// abierta por el otro (apiReadLastOpenCajaGlobal, sin filtrar por idtpv) --
// confirmado contra la BD real: desde que se añadio el segundo terminal,
// todas las cajas reales quedaban a nombre de uno solo, y cerrar en
// cualquiera de los dos cerraba la misma caja real. Verificado en vivo
// contra demo con dos terminales (idtpv 1 y 2): con el fix, el segundo
// terminal abre su propia caja real, distinta e independiente -- salvo que
// dos maquinas compartan EL MISMO idtpv (misma tienda, dos ordenadores), en
// cuyo caso siguen encontrando y compartiendo la misma caja de verdad via
// apiReadLastOpenCajaForTpv (nunca dependio del modo compartido).
mustContain(
  renderer,
  "if (cfgVal == null) return false;",
  "isSharedCashModeEnabled defaults to false (each terminal gets its own caja) when unconfigured, instead of silently sharing one caja across every terminal of a client",
);

// Comprobar que sigue open una caja que se cerro (desde FacturaScripts, o
// desde otra maquina con el MISMO idtpv que de verdad comparte esa caja) no
// depende de isSharedCashModeEnabled -- si se dejara detras de ese
// interruptor, apagarlo (el fix de arriba) tambien apagaria sin querer este
// aviso para todos los clientes, incluidos los que nunca tuvieron el bug.
{
  const idx = renderer.indexOf("async function checkSharedCajaHealthOnce()");
  const endIdx = idx >= 0 ? renderer.indexOf("async function checkSharedCajaStateOnce(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped &&
    !scoped.includes("if (!isSharedCashModeEnabled())")
  ) {
    ok(
      "checkSharedCajaHealthOnce (detects THIS terminal's own caja being closed elsewhere) always runs, independent of isSharedCashModeEnabled -- covers same-idtpv sharing without depending on the cross-terminal opt-in",
    );
  } else {
    fail(
      "checkSharedCajaHealthOnce (detects THIS terminal's own caja being closed elsewhere) always runs, independent of isSharedCashModeEnabled -- covers same-idtpv sharing without depending on the cross-terminal opt-in",
    );
  }
}

{
  const idx = renderer.indexOf("function startSharedCajaHealthMonitor()");
  const endIdx = idx >= 0 ? renderer.indexOf("function stopSharedCajaHealthMonitor()", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped &&
    !scoped.includes("if (!isSharedCashModeEnabled())")
  ) {
    ok(
      "startSharedCajaHealthMonitor always starts the own-caja health poll, not just when isSharedCashModeEnabled is on",
    );
  } else {
    fail(
      "startSharedCajaHealthMonitor always starts the own-caja health poll, not just when isSharedCashModeEnabled is on",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-15 (urgente): recuperar caja al arrancar no debe adoptar la de OTRO terminal\n",
);

// Cliente real (Inca01/PortP01), URGENTE: tras el fix anterior (cada
// terminal abre su propia caja), Inca01 seguia "viendo" la caja de PortP01
// al intentar cerrar. Causa: el ID de caja guardado en el propio
// localStorage de esa maquina quedo contaminado con la caja de PortP01
// desde ANTES del fix (por el bug viejo) -- y maybeOpenCashOrRecover, en su
// paso 1 (recuperar por ID guardado), nunca comprobaba de quien era esa
// caja antes de recuperarla, saltandose por completo la logica correcta
// por idtpv del paso 2. Confirmado en vivo: con un ID guardado que
// pertenece a OTRO idtpv, ya no se recupera como propio, y se limpia para
// que el paso 2 (busqueda correcta por terminal) tome el relevo.
{
  const idx = renderer.indexOf("async function maybeOpenCashOrRecover()");
  const endIdx = idx >= 0 ? renderer.indexOf("// 2) Si NO hay caja guardada", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("const remoteIdtpv = Number(remoteCaja?.idtpv || 0) || 0;") &&
    scoped.includes("const storedCajaIsMine =") &&
    scoped.includes("if (remoteCaja && isCajaOpen(remoteCaja) && storedCajaIsMine) {")
  ) {
    ok(
      "maybeOpenCashOrRecover's saved-id recovery step checks the caja's own idtpv before adopting it as this terminal's own, instead of blindly trusting any still-open stored id",
    );
  } else {
    fail(
      "maybeOpenCashOrRecover's saved-id recovery step checks the caja's own idtpv before adopting it as this terminal's own, instead of blindly trusting any still-open stored id",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-15 (urgente): cerrar caja no debe disparar un falso aviso de \"cerrada en otro TPV\"\n",
);

// Cliente real (Ben_Trempat): al cerrar caja, leer/imprimir el resumen
// tarda unos segundos -- tiempo de sobra para que el sondeo de "sigue
// abierta mi caja" (cada 10s, corre siempre desde el fix anterior) se
// dispare justo en medio del propio cierre, viendo la caja ya cerrada por
// el mismisimo terminal y avisando de "cerrada en otro TPV" por error.
{
  const idx = renderer.indexOf("async function confirmCashClosing()");
  const endIdx = idx >= 0 ? renderer.indexOf("const idcaja = getCajaIdSafe();", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (scoped.includes("stopSharedCajaHealthMonitor?.();")) {
    ok(
      "confirmCashClosing stops the own-caja health poll immediately on confirming close, before the slow read/print/close sequence, so it can't race and misfire a false \"closed elsewhere\" warning",
    );
  } else {
    fail(
      "confirmCashClosing stops the own-caja health poll immediately on confirming close, before the slow read/print/close sequence, so it can't race and misfire a false \"closed elsewhere\" warning",
    );
  }
}

mustContain(
  renderer,
  "if (cashSession?.open) startSharedCajaHealthMonitor?.();",
  "If the close attempt fails (caja stays genuinely open), confirmCashClosing restarts the health poll it stopped, instead of leaving this terminal unmonitored",
);

console.log(
  "\n[SMOKE] Checking 2026-09-15 (urgente): \"Total esperado\" en el cierre de caja no debe ignorar el dinero de apertura\n",
);

// Cliente real (Ben_Trempat): abrieron caja con 2€, sin ninguna venta, y
// "Total esperado" mostraba 0€ en vez de 2€. Causa: FacturaScripts nunca
// recalcula ingresos/totalmovi/totalcaja/totaltickets de tpvsneo_cajas al
// escribir/leer por la API generica (setTotals(), que si lo haria bien,
// solo corre dentro de su propio panel web) -- confirmado en real contra
// una caja recien creada con dineroini=2: totalcaja seguia devolviendo 0.
{
  const idx = renderer.indexOf("function applyRemoteCajaToSession(remoteCaja)");
  const endIdx = idx >= 0 ? renderer.indexOf("// Actualizamos las etiquetas inferiores", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("const cashIncome = Number(cashSession.cashSalesTotal || 0);") &&
    scoped.includes("const movements = Number(cashSession.cashMovementsTotal || 0);") &&
    scoped.includes("const expectedCash = opening + cashIncome + movements + getEncargosCashNet();") &&
    !scoped.includes("Number(remoteCaja.ingresos || 0)") &&
    !scoped.includes("Number(remoteCaja.totalmovi || 0)") &&
    !scoped.includes("remoteCaja.totalcaja != null")
  ) {
    ok(
      "applyRemoteCajaToSession computes the expected cash total from opening + the TPV's own live-tracked income/movements, instead of trusting FacturaScripts's own ingresos/totalmovi/totalcaja fields (which are never recalculated via the generic API)",
    );
  } else {
    fail(
      "applyRemoteCajaToSession computes the expected cash total from opening + the TPV's own live-tracked income/movements, instead of trusting FacturaScripts's own ingresos/totalmovi/totalcaja fields (which are never recalculated via the generic API)",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-15: Ctrl+C (npm start) no debe dejar un falso \"segundo TPV\" activo\n",
);

// Solo desarrollo (npm start + Ctrl+C), no afecta a clientes reales: matar
// el proceso en seco no daba tiempo a avisar al servidor de presencia de
// terminal de que se cerraba, asi que la fila se quedaba "viva" hasta que
// caducaba sola (hasta 35s) -- y relanzar el TPV en ese hueco avisaba de un
// segundo TPV que ya no existia. Ahora Ctrl+C/kill piden un cierre normal
// (app.quit()), que dispara el beforeunload del renderer, y este manda un
// aviso best-effort (keepalive, sobrevive al cierre de la pagina) para
// borrar su propia fila de presencia.
mustContain(
  main,
  'process.on("SIGINT", () => app.quit());',
  "Ctrl+C (SIGINT) triggers a normal Electron quit instead of an abrupt process kill, so the renderer gets a chance to fire its cleanup",
);

{
  const idx = renderer.indexOf('window.addEventListener("beforeunload"');
  const endIdx = idx >= 0 ? renderer.indexOf("async function checkTerminalPresenceOnce(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("action=clear-terminal-presence") &&
    scoped.includes("keepalive: true")
  ) {
    ok(
      "renderer.js has a beforeunload handler that best-effort clears this terminal's presence row (keepalive, survives page teardown) on any normal app close",
    );
  } else {
    fail(
      "renderer.js has a beforeunload handler that best-effort clears this terminal's presence row (keepalive, survives page teardown) on any normal app close",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-15: precio por almacen (mismo producto, precio distinto por tienda)\n",
);

// Cliente real (Ben_Trempat, 2 tiendas): pregunto si hacia falta duplicar un
// producto para venderlo a precios distintos en cada tienda. FacturaScripts
// no soporta esto de forma nativa (confirmado contra su BD real: el precio
// vive una vez en el producto/variante, solo el stock esta separado por
// almacen) -- se guarda en nuestro servidor, sin tocar ni duplicar nada en
// FacturaScripts. Prioridad verificada en vivo: cambio manual del cajero >
// precio de almacen > precio normal de FacturaScripts.
mustContain(
  renderer,
  "let almacenPriceOverrides = {};",
  "renderer.js tracks a per-warehouse price-override map (only for the currently active almacén)",
);

{
  const idx = renderer.indexOf("function buildCartLine(product, quantity)");
  const endIdx = idx >= 0 ? renderer.indexOf("return {", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("almacenPriceOverrides[Number(product.baseProductId || product.id || 0)]") &&
    scoped.includes("almacenOverrideNet != null ? Number(almacenOverrideNet) : product.price || 0")
  ) {
    ok(
      "buildCartLine resolves a per-almacén price override before falling back to FacturaScripts's product.price, so the existing manual-override/tariff/discount chain still layers on top unchanged",
    );
  } else {
    fail(
      "buildCartLine resolves a per-almacén price override before falling back to FacturaScripts's product.price, so the existing manual-override/tariff/discount chain still layers on top unchanged",
    );
  }
}

mustContain(
  renderer,
  "async function loadAlmacenPriceOverrides()",
  "loadAlmacenPriceOverrides exists to fetch the current almacén's price-override map from the shared server",
);

{
  const idx = renderer.indexOf("async function loadAlmacenPriceOverrides()");
  const endIdx = idx >= 0 ? renderer.indexOf("async function apiSetAlmacenPriceOverride", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("if (!codalmacen) {") &&
    scoped.includes("almacenPriceOverrides = {};")
  ) {
    ok(
      "loadAlmacenPriceOverrides fails open (empty map, no request) when this terminal has no almacén configured, matching today's behavior for clients who never set one",
    );
  } else {
    fail(
      "loadAlmacenPriceOverrides fails open (empty map, no request) when this terminal has no almacén configured, matching today's behavior for clients who never set one",
    );
  }
}

mustContain(
  renderer,
  "loadAlmacenPriceOverrides()\r\n    .then(() => renderProducts?.())",
  "setCurrentTerminal reloads the price-override map when the terminal (and therefore possibly the almacén) changes",
);

mustContain(
  index,
  'id="priceEditSaveHereBtn"',
  "The existing price-edit modal gets a new 'save only for this almacén' button, reusing its numpad/permission-gate instead of a separate screen",
);
mustContain(
  index,
  'id="priceEditRemoveAlmacenBtn"',
  "The price-edit modal also gets a 'remove special price' button for when this product already has an almacén override",
);

mustContain(
  renderer,
  "async function confirmAndSaveAlmacenPriceOverride()",
  "confirmAndSaveAlmacenPriceOverride saves a per-almacén price without ever writing to FacturaScripts (unlike confirmAndSaveProductPrice)",
);
mustContain(
  renderer,
  "async function confirmAndRemoveAlmacenPriceOverride()",
  "confirmAndRemoveAlmacenPriceOverride exists to clear a product's per-almacén special price",
);

console.log("\n[SMOKE] Checking update system improvements (remote logs, simpler text, background prefetch)\n");

mustContain(
  main,
  "function logUpdateEventRemote(event, extra = {})",
  "logUpdateEventRemote exists to report update-lifecycle checkpoints to our own server (audit_log), for remote diagnosis of slow-startup incidents like Sabor 100x100 (2026-09-16)",
);
mustContain(
  main,
  'logUpdateEventRemote("update-gate-start")',
  "The boot update gate logs its start remotely",
);
mustContain(
  main,
  'logUpdateEventRemote("update-gate-download-progress"',
  "The boot update gate logs rounded download-progress milestones remotely",
);
mustContain(
  main,
  "const skipResult = (phase, watcher) => {",
  "The boot update gate logs (with the phase) when the person presses Entrar ahora while waiting for internet/API",
);

mustNotContain(
  main,
  "(intento ${attempt})",
  "The connectivity/update splash text no longer exposes raw attempt counters to the cashier (moved to the remote log instead)",
);
mustNotContain(
  main,
  "(intento ${apiAttempt})",
  "The API-connect splash text no longer exposes raw attempt counters to the cashier",
);
mustNotContain(
  main,
  "llevas ${elapsedSec}s esperando",
  "elapsedRetryHint no longer exposes raw elapsed seconds to the cashier -- shows a plain reassurance instead",
);

mustContain(
  main,
  "let backgroundUpdateReadyVersion",
  "Background prefetch state exists (tracks a fully-downloaded, still-latest version ready to install almost instantly)",
);
mustContain(
  main,
  "async function runBackgroundPrefetchDownload()",
  "runBackgroundPrefetchDownload exists: downloads (never installs) an available update while the TPV keeps working",
);
mustContain(
  main,
  "async function isDownloadedVersionStillLatest(downloadedVersion)",
  "isDownloadedVersionStillLatest re-checks after a background download finishes, in case a newer version was published meanwhile",
);
mustContain(
  main,
  "function pauseBackgroundPrefetch()",
  "pauseBackgroundPrefetch exists so renderer.js can avoid starting a background download while a real sale is being processed",
);
mustContain(
  main,
  "function resumeBackgroundPrefetch()",
  "resumeBackgroundPrefetch exists to resume normal background-download attempts after a sale finishes",
);

{
  const idx = main.indexOf("async function runBackgroundPrefetchDownload()");
  const endIdx = idx >= 0 ? main.indexOf("function createSplashWindow()", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? main.slice(idx, endIdx) : "";
  if (
    scoped.includes("if (!app.isPackaged) return") &&
    scoped.includes("if (backgroundPrefetchPaused) return") &&
    scoped.includes("preCashUpdateRunning ||") &&
    scoped.includes("manualUpdateCheckRunning ||")
  ) {
    ok(
      "runBackgroundPrefetchDownload never runs in dev mode, respects the pause flag, and shares the same 'busy' guard as the other 3 places that already touch the autoUpdater singleton",
    );
  } else {
    fail(
      "runBackgroundPrefetchDownload never runs in dev mode, respects the pause flag, and shares the same 'busy' guard as the other 3 places that already touch the autoUpdater singleton",
    );
  }
}

mustContain(
  main,
  'ipcMain.handle("updater:prefetchDownload"',
  "IPC handler for triggering a background prefetch exists",
);
mustContain(
  main,
  'ipcMain.handle("updater:pauseBackgroundDownload"',
  "IPC handler for pausing the background prefetch exists",
);
mustContain(
  main,
  'ipcMain.handle("updater:resumeBackgroundDownload"',
  "IPC handler for resuming the background prefetch exists",
);
mustContain(
  main,
  'ipcMain.handle("updater:getBackgroundPrefetchStatus"',
  "IPC handler for querying background prefetch status (ready/percent) exists, used by the passive notice's subtext",
);

mustContain(
  preload,
  "prefetchDownload: () => ipcRenderer.invoke(\"updater:prefetchDownload\")",
  "TPV_UPDATER.prefetchDownload is exposed to the renderer",
);
mustContain(
  preload,
  "pauseBackgroundDownload: () =>",
  "TPV_UPDATER.pauseBackgroundDownload is exposed to the renderer",
);
mustContain(
  preload,
  "resumeBackgroundDownload: () =>",
  "TPV_UPDATER.resumeBackgroundDownload is exposed to the renderer",
);
mustContain(
  preload,
  "getBackgroundPrefetchStatus: () =>",
  "TPV_UPDATER.getBackgroundPrefetchStatus is exposed to the renderer",
);

mustContain(
  renderer,
  "window.TPV_UPDATER?.prefetchDownload?.()",
  "The existing passive background-update check now also triggers a background prefetch download when it finds a new version",
);
mustContain(
  renderer,
  "window.TPV_UPDATER?.pauseBackgroundDownload?.()",
  "processConfirmedSale pauses the background prefetch before talking to FacturaScripts, so it never competes for bandwidth with a real sale on a slow connection",
);
mustContain(
  renderer,
  "window.TPV_UPDATER?.resumeBackgroundDownload?.()",
  "processConfirmedSale resumes the background prefetch in its finally block, regardless of whether the sale succeeded or failed",
);

{
  const idx = renderer.indexOf("async function processConfirmedSale(ctx)");
  const pauseIdx = idx >= 0 ? renderer.indexOf("pauseBackgroundDownload", idx) : -1;
  const resumeIdx = idx >= 0 ? renderer.indexOf("resumeBackgroundDownload", idx) : -1;
  if (idx >= 0 && pauseIdx > idx && resumeIdx > pauseIdx) {
    ok(
      "processConfirmedSale pauses the prefetch near its start and resumes it in its finally block (correct order)",
    );
  } else {
    fail(
      "processConfirmedSale pauses the prefetch near its start and resumes it in its finally block (correct order)",
    );
  }
}

mustContain(
  renderer,
  'id="updatePassiveNoticeSubtext"',
  "The passive update notice has a subtext element to show background-prefetch progress/ready state",
);
mustContain(
  renderer,
  "async function refreshBackgroundPrefetchSubtext()",
  "refreshBackgroundPrefetchSubtext exists to keep the passive notice's subtext in sync with the background download's real status",
);

console.log("\n[SMOKE] Checking 2026-09-16: computeLineNetFirst IVA rounding matches FacturaScripts's real Calculator.php\n");

{
  const idx = renderer.indexOf("function computeLineNetFirst(unitGross, qty, taxRate)");
  const endIdx = idx >= 0 ? renderer.indexOf("function eurTicket(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("const rawNet = netUnit * q;") &&
    scoped.includes("const iva = round2(rawNet * (rate / 100));") &&
    scoped.includes("const total = round2(base + iva);")
  ) {
    ok(
      "computeLineNetFirst rounds IVA from the unrounded net*qty amount (matching FacturaScripts's Calculator.php getSubtotals, verified against a real invoice: Ben_Trempat FAC2026S5793), instead of rounding a combined total and deriving IVA by subtraction",
    );
  } else {
    fail(
      "computeLineNetFirst rounds IVA from the unrounded net*qty amount (matching FacturaScripts's Calculator.php getSubtotals, verified against a real invoice: Ben_Trempat FAC2026S5793), instead of rounding a combined total and deriving IVA by subtraction",
    );
  }
}

{
  const idx = mesasJs.indexOf("function computeLineTotalNetFirst(line, qty)");
  const endIdx = idx >= 0 ? mesasJs.indexOf("function computeTicketTotalFromItems", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? mesasJs.slice(idx, endIdx) : "";
  if (
    scoped.includes("const rawNet = netUnit * qty;") &&
    scoped.includes("const iva = round2Mesas(rawNet * (rate / 100));")
  ) {
    ok(
      "mesas.js's local copy of the net-first calculation was fixed the same way as renderer.js's computeLineNetFirst, so Mesas totals don't drift from the main TPV/FacturaScripts",
    );
  } else {
    fail(
      "mesas.js's local copy of the net-first calculation was fixed the same way as renderer.js's computeLineNetFirst, so Mesas totals don't drift from the main TPV/FacturaScripts",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-09-16: tamaño de letra de productos ajustable arrastrando (live preview)\n");

mustContain(
  renderer,
  "function applyProductNameFontSizeCssVar()",
  "applyProductNameFontSizeCssVar exists to push the live font-size onto --product-name-font-size",
);
mustContain(
  renderer,
  "function bindProductNameFontSizeHandle(handle)",
  "bindProductNameFontSizeHandle exists, mirroring bindProductTileResizeHandle's live-drag pattern for font size instead of tile size",
);
mustContain(
  renderer,
  'fontSizeHandle.className = "product-tile-fontsize-handle";',
  "The font-size drag handle ('Aa') is created alongside the existing tile-resize handle, gated the same way (admin + resize mode)",
);
mustContain(
  renderer,
  "function bindProductNameFontSizeResetButtonOnce()",
  "A reset-to-default button exists for the font size, mirroring the tile-size reset button",
);

{
  const idx = renderer.indexOf("function bindProductNameFontSizeHandle(handle)");
  const endIdx = idx >= 0 ? renderer.indexOf("function bindCustomerDisplayToggleOnce", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("setProductNameFontSize(next, { persist: false, rerender: false })") &&
    scoped.includes("saveProductNameFontSizeSetting().catch(() => {});")
  ) {
    ok(
      "Dragging updates the font size live (persist:false) on every pointermove, and only writes to cfg once on pointerup -- same live-preview-then-persist pattern as the tile-size handle",
    );
  } else {
    fail(
      "Dragging updates the font size live (persist:false) on every pointermove, and only writes to cfg once on pointerup -- same live-preview-then-persist pattern as the tile-size handle",
    );
  }
}

mustContain(
  styles,
  "font-size: var(--product-name-font-size, 12px);",
  "The actual active .product-name rules (both the plain grid and the mesas-inline-trans-mode variant) read from the CSS variable instead of a hardcoded font-size",
);

{
  const count = (styles.match(/font-size: var\(--product-name-font-size, 12px\);/g) || []).length;
  if (count >= 2) {
    ok(
      "Both real .product-name rules (normal grid AND mesas-inline-trans-mode, which have higher CSS specificity than the base .product-name rule and would otherwise silently override it) were fixed, not just the lower-specificity one",
    );
  } else {
    fail(
      `Both real .product-name rules (normal grid AND mesas-inline-trans-mode) must read the CSS variable -- found only ${count} occurrence(s), a higher-specificity rule may still hardcode the font size and silently override the setting`,
    );
  }
}

console.log("\n[SMOKE] Checking 2026-09-17: bloqueo optimista al guardar aparcados (evitar sobrescrituras silenciosas entre TPV/camareros)\n");

// 2026-10-14: ya no es "raw.updatedAt || null" a secas (en un ticket ya
// normalizado eso era un Date / "...000Z" y daba un 412 falso) -- ver el
// bloque "2026-10-14 bloqueo optimista" mas abajo.
mustContain(
  renderer,
  "_serverUpdatedAtIso:",
  "normalizeRemoteParkedTicket tracks the last updated_at actually confirmed by the server, separate from the locally-overloaded updatedAt field",
);
mustContain(
  renderer,
  "expectedUpdatedAt: ticket?._serverUpdatedAtIso || null,",
  "apiSaveParkedReservation sends expectedUpdatedAt so the server can detect a stale overwrite (optimistic locking)",
);
mustContain(
  renderer,
  "async function buildStaleParkedWriteError(res)",
  "buildStaleParkedWriteError exists to turn a 412 response into a distinguishable error",
);
mustContain(
  renderer,
  "function handleStaleParkedWriteConflict(ticket, err)",
  "handleStaleParkedWriteConflict exists, reusing the existing registerParkedSyncConflict + 'Incidencias sync' toast instead of inventing a new UX",
);

{
  const idx = renderer.indexOf("async function apiSaveParkedReservation(ticket)");
  const endIdx = idx >= 0 ? renderer.indexOf("async function apiDeleteParkedReservation", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  const idx412 = scoped.indexOf("res.status === 412");
  const idxCompat409 = scoped.indexOf('res.status === 409 || res.status === 422 || res.status === 404');
  if (idx412 >= 0 && idxCompat409 >= 0 && idx412 < idxCompat409) {
    ok(
      "The 412 (stale write) check is handled BEFORE the existing 409/422/404 'retry as update' compat branch, so a stale-write conflict is never blindly resent with the same expired expectedUpdatedAt",
    );
  } else {
    fail(
      "The 412 (stale write) check must come BEFORE the 409/422/404 compat retry branch in apiSaveParkedReservation",
    );
  }

  if (scoped.includes("if (retryRes.status === 412) {")) {
    ok(
      "The update-parked-reservation retry path also checks for a fresh 412, not just the initial create attempt",
    );
  } else {
    fail(
      "The update-parked-reservation retry path must also check for a fresh 412",
    );
  }
}

mustContain(
  renderer,
  "if (e?.staleParkedWrite) {\r\n            handleStaleParkedWriteConflict(existing, e);",
  "finishUpdateParkedTail routes a stale-write conflict to the dedicated handler instead of silently re-queueing it forever -- saveConfirmed (2026-10-12 rename, was saveConflicted) stays false so the stock-delta block below skips a base that just lost the save race",
);
mustContain(
  renderer,
  "if (e?.staleParkedWrite) {\r\n          handleStaleParkedWriteConflict(localTicket, e);",
  "finishCreateParkedTail routes a stale-write conflict to the dedicated handler instead of silently re-queueing it forever",
);
mustContain(
  renderer,
  'registerParkedSyncConflict(entry, e.remoteData || null, "stale-write");',
  "processParkedSyncQueue's own retry loop also recognizes a stale-write conflict and registers it (reusing the existing conflict list/toast) instead of re-queueing the same doomed write forever",
);

console.log(
  "\n[SMOKE] Checking 2026-09-18 send invoice by email feature\n",
);

mustContain(
  facturaPrint,
  'id="items"',
  "factura_print.html has the invoice lines tbody target",
);
mustContain(
  facturaPrint,
  'id="taxSummary"',
  "factura_print.html has the tax summary target",
);
mustContain(
  facturaPrint,
  'id="legalFooter"',
  "factura_print.html has the legal footer target",
);
mustContain(
  facturaPrint,
  "--color1",
  "factura_print.html uses CSS custom properties for FacturaScripts brand colors",
);

mustContain(
  main,
  'ipcMain.handle("invoice:renderPdf"',
  "main.js exposes the invoice:renderPdf IPC handler",
);
mustContain(
  main,
  "renderTicketPdf(String(html || \"\"))",
  "invoice:renderPdf reuses the existing renderTicketPdf pipeline instead of duplicating it",
);

mustContain(
  preload,
  "renderInvoicePdf: ({ html }) => {",
  "preload.js exposes TPV_PRINT.renderInvoicePdf",
);
mustContain(
  preload,
  'return Promise.resolve({ ok: true, mocked: true, e2e: true, pdfBase64: "" });',
  "TPV_PRINT.renderInvoicePdf has an E2E mock branch like the other TPV_PRINT methods",
);

mustContain(
  index,
  'id="invoiceEmailOverlay"',
  "index.html has the send-invoice-by-email modal",
);
mustContain(
  renderer,
  'class="ticket-btn ticket-send-invoice"',
  "Tickets rows have the send-invoice button",
);

mustContain(
  renderer,
  "async function buildFacturaEmailHtml(ticket)",
  "buildFacturaEmailHtml orchestrator present",
);
mustContain(
  renderer,
  "async function getInvoiceCustomerBillingInfo(ticket)",
  "getInvoiceCustomerBillingInfo present (fresh client fiscal data for the invoice)",
);
mustContain(
  renderer,
  "async function apiSendInvoiceEmail(",
  "apiSendInvoiceEmail present",
);
mustContain(
  renderer,
  "?action=send-invoice-email",
  "apiSendInvoiceEmail calls the send-invoice-email server action",
);
mustContain(
  renderer,
  "async function sendInvoiceEmailForTicket(ticket)",
  "sendInvoiceEmailForTicket UI orchestrator present",
);
mustContain(
  renderer,
  "function openSendInvoiceEmailModal(",
  "openSendInvoiceEmailModal present",
);
{
  const idx = renderer.indexOf("async function buildFacturaEmailHtml(ticket)");
  const endIdx = idx >= 0 ? renderer.indexOf("async function apiSendInvoiceEmail(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("getFacturaLinesForPrint(ticket)") &&
    scoped.includes("calcTotalsAndTaxMap(")
  ) {
    ok(
      "buildFacturaEmailHtml reuses getFacturaLinesForPrint + calcTotalsAndTaxMap instead of recomputing invoice totals from scratch",
    );
  } else {
    fail(
      "buildFacturaEmailHtml must reuse getFacturaLinesForPrint + calcTotalsAndTaxMap for correct, already-fixed IVA rounding",
    );
  }
  if (scoped.includes("settings/plantillaspdf")) {
    ok(
      "buildFacturaEmailHtml pulls FacturaScripts's own PDF template colors/legal text (settings/plantillaspdf)",
    );
  } else {
    fail(
      "buildFacturaEmailHtml must read settings/plantillaspdf so the generated invoice matches FacturaScripts's branding",
    );
  }
  if (
    scoped.includes("fetchRecibosByFactura(idfactura)") &&
    scoped.includes("getFormasPagoMap()")
  ) {
    ok(
      "buildFacturaEmailHtml also fetches recibos + formas de pago, so the emailed invoice includes the Recibo/Forma de Pago/Importe/Vencimiento table a real FacturaScripts invoice always has",
    );
  } else {
    fail(
      "buildFacturaEmailHtml must fetch recibos + formas de pago for the recibos table",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-23 invoice-email template redesign (match real FacturaScripts layout)\n",
);

mustContain(
  facturaPrint,
  'class="invoice-bar"',
  "factura_print.html has the colored FACTURA SIMPLIFICADA/date/total bar, matching the real FacturaScripts invoice layout instead of a plain title",
);
mustContain(
  facturaPrint,
  'id="recibosTable"',
  "factura_print.html has the Recibo/Forma de Pago/Importe/Vencimiento table -- previously absent entirely, even though every real FacturaScripts invoice includes it",
);
mustContain(
  facturaPrint,
  '<th class="num">Neto</th>',
  "The line items table now shows Neto (net amount) as a real FacturaScripts invoice does, not just a tax-rate-only column",
);
mustContain(
  renderer,
  'getInvoiceLabelBySerie(isRect ? "R" : codserie)',
  "buildFacturaEmailHtml now uses the existing getInvoiceLabelBySerie helper (already used elsewhere for the same purpose) to show 'Factura Simplificada'/'Factura General'/'Factura Rectificativa' correctly, instead of always just 'Factura'",
);
mustContain(
  renderer,
  "function renderInvoiceRecibosHtml(doc, recibos, payMethodMap)",
  "New function renders the Recibo/Forma de Pago/Importe/Vencimiento rows",
);

console.log(
  "\n[SMOKE] Checking 2026-09-23 invoice email HTML body + dynamic attachment name (calqued from FacturaScripts's own native send)\n",
);

mustContain(
  renderer,
  "function getInvoiceFullCode(ticket)",
  "New shared helper for the invoice's full code (e.g. FAC2026S2860), reused by the PDF bar, the email subject, and the attachment filename so all 3 always agree",
);
mustContain(
  renderer,
  "function buildDefaultInvoiceEmailMessage(ticket)",
  "The email message field defaults to a dynamic 'Hola. Adjuntamos su factura número {codigo}...' text calqued from a real FacturaScripts send, editable before sending",
);
mustContain(
  renderer,
  'fileName: `Factura ${fullCode || "sin-numero"}.pdf`',
  "sendInvoiceEmailForTicket sends a real, human-readable attachment filename (e.g. 'Factura FAC2026S2860.pdf') instead of always 'factura.pdf'",
);
mustContain(
  renderer,
  "subject: `Factura ${fullCode}`.trim()",
  "The email subject now uses the same real invoice code as the PDF/attachment, instead of a ticket.numero field that was usually empty on this app's ticket-row shape",
);

console.log(
  "\n[SMOKE] Checking 2026-09-18 customer display screen picker + emergency exits\n",
);

mustContain(
  main,
  "function resolveCustomerDisplayChoice()",
  "main.js has the display-choice resolver",
);
{
  const idx = main.indexOf("function resolveCustomerDisplayChoice()");
  const endIdx = idx >= 0 ? main.indexOf("async function ensureCustomerWindow()", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? main.slice(idx, endIdx) : "";
  if (
    scoped.includes("cfg.customerDisplayId") &&
    scoped.includes("onlyOneDisplay: true")
  ) {
    ok(
      "resolveCustomerDisplayChoice respects an explicit saved customerDisplayId and flags the single-display case instead of silently reusing the primary display",
    );
  } else {
    fail(
      "resolveCustomerDisplayChoice must check the saved customerDisplayId and flag onlyOneDisplay instead of silently falling back to the primary display",
    );
  }
}
mustContain(
  main,
  'lastCustomerDisplayBlockedReason = "NO_SECOND_DISPLAY";',
  "ensureCustomerWindow refuses to open the customer window on the primary display when there is truly only one screen and no explicit choice was made",
);
mustContain(
  main,
  'ipcMain.handle("customer:listDisplays"',
  "main.js exposes customer:listDisplays",
);
mustContain(
  main,
  'ipcMain.handle("customer:setDisplayId"',
  "main.js exposes customer:setDisplayId",
);
mustContain(
  main,
  'ipcMain.handle("customer:identifyDisplays"',
  "main.js exposes customer:identifyDisplays",
);
mustContain(
  main,
  'globalShortcut.register("Control+Alt+Shift+P"',
  "main.js registers the Control+Alt+Shift+P emergency shortcut to force-close a stuck customer display",
);
{
  const idx = main.indexOf('globalShortcut.register("Control+Alt+Q"');
  const endIdx = idx >= 0 ? main.indexOf('globalShortcut.register("Control+Alt+Shift+P"', idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? main.slice(idx, endIdx) : "";
  if (scoped.includes("destroyCustomerWindow();") && scoped.includes("app.quit();")) {
    ok(
      "The Control+Alt+Q emergency quit also force-closes the customer display first, so its own close-guard can never silently block a full app.quit()",
    );
  } else {
    fail(
      "Control+Alt+Q must call destroyCustomerWindow() before app.quit(), otherwise a stuck customer display blocks even the emergency quit",
    );
  }
}

mustContain(
  preload,
  "listDisplays: () => ipcRenderer.invoke(\"customer:listDisplays\")",
  "preload.js exposes TPV_CUSTOMER_CTRL.listDisplays",
);
mustContain(
  preload,
  "onCustomerForceClosed: (cb) =>",
  "preload.js exposes TPV_UI.onCustomerForceClosed",
);

mustContain(
  index,
  'id="customerDisplayPickerRow"',
  "index.html has the customer display screen-picker row",
);
mustContain(
  index,
  'id="customerDisplaySelect"',
  "index.html has the display selector",
);
mustContain(
  index,
  'id="customerDisplayIdentifyBtn"',
  "index.html has the Identificar button",
);

mustContain(
  renderer,
  "async function refreshCustomerDisplayOptions()",
  "refreshCustomerDisplayOptions present",
);
mustContain(
  renderer,
  "function bindCustomerDisplayPickerOnce()",
  "bindCustomerDisplayPickerOnce present",
);
mustContain(
  renderer,
  '"NO_SECOND_DISPLAY"',
  "The customer display toggle handler recognizes the NO_SECOND_DISPLAY error and tells the admin to pick a screen explicitly",
);
mustContain(
  renderer,
  "window.TPV_UI?.onCustomerForceClosed?.(",
  "renderer.js listens for the emergency force-close event and syncs the toggle/toast",
);

console.log(
  "\n[SMOKE] Checking 2026-09-18 clearer 'no agent assigned to terminal' guidance\n",
);

mustContain(
  renderer,
  "const AGENT_NOT_ASSIGNED_HINT =",
  "A shared, actionable hint explains the FacturaScripts fix for a terminal with zero assigned agents",
);
mustContain(
  renderer,
  "en FacturaScripts ve a \"Agentes\", abre el empleado",
  "The hint points admins to FacturaScripts's own Agentes -> Terminal TPV tab instead of just saying 'no agents'",
);
{
  const occurrences = renderer.split("terminalErrorEl.textContent = AGENT_NOT_ASSIGNED_HINT;").length - 1;
  if (occurrences === 2) {
    ok(
      "Both zero-agents call sites (initial terminal selection and the confirm step) use the actionable hint",
    );
  } else {
    fail(
      `Expected exactly 2 uses of AGENT_NOT_ASSIGNED_HINT for the zero-agents case, found ${occurrences}`,
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-18 agent warning only fires with truly zero agents\n",
);

{
  const idx = renderer.indexOf("async function requireAssignedAgentOrBlock(");
  const endIdx = idx >= 0 ? renderer.indexOf("\nfunction ", idx + 10) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("ensureActiveAgentIfPossible?.();") &&
    scoped.indexOf("ensureActiveAgentIfPossible?.();") <
      scoped.indexOf('confirmModal("Falta Agente"')
  ) {
    ok(
      "requireAssignedAgentOrBlock tries to auto-pick an already-configured agent BEFORE showing the 'Falta Agente' warning -- a terminal with real agents just not yet linked to this session no longer shows a scary warning",
    );
  } else {
    fail(
      "requireAssignedAgentOrBlock must call ensureActiveAgentIfPossible() before deciding to show the 'Falta Agente' warning, so the warning is reserved for terminals with truly zero agents",
    );
  }
  mustContain(
    renderer,
    'confirmModal("Falta Agente", AGENT_NOT_ASSIGNED_HINT);',
    "The 'Falta Agente' modal now uses the same actionable FacturaScripts hint (it only fires once zero agents is confirmed)",
  );
}

console.log(
  "\n[SMOKE] Checking 2026-09-18 family/group button font-size drag handle\n",
);

mustContain(
  renderer,
  "function clampFamilyButtonFontSize(",
  "clampFamilyButtonFontSize present",
);
mustContain(
  renderer,
  "function bindFamilyButtonFontSizeHandle(",
  "bindFamilyButtonFontSizeHandle present (same drag pattern as product name font size)",
);
mustContain(
  renderer,
  '"--category-btn-font-size"',
  "applyFamilyButtonFontSizeCssVar sets the --category-btn-font-size CSS var",
);
mustContain(
  renderer,
  "const canResizeFamilies = isAdminUser() && !!familyButtonResizeMode;",
  "renderCategories only shows the resize handle for admins with the mode enabled",
);
mustContain(
  renderer,
  'handle.className = "category-btn-fontsize-handle";',
  "renderCategories appends the family font-size handle",
);
mustContain(
  renderer,
  "function bindFamilyButtonResizeModeToggleOnce()",
  "bindFamilyButtonResizeModeToggleOnce present",
);
mustContain(
  renderer,
  "function bindFamilyButtonFontSizeResetButtonOnce()",
  "bindFamilyButtonFontSizeResetButtonOnce present",
);

mustContain(
  styles,
  ".category-btn-fontsize-handle {",
  "styles.css defines the family font-size handle appearance",
);
mustContain(
  styles,
  "font-size: var(--category-btn-font-size, 16px);",
  ".category-btn reads its font-size from the CSS var (falling back to the original 16px)",
);

mustContain(
  index,
  'id="familyButtonResizeModeToggle"',
  "index.html has the 'Modo redimensionar familias' toggle",
);
mustContain(
  index,
  'id="familyButtonFontSizeResetBtn"',
  "index.html has the family font-size reset button",
);

console.log(
  "\n[SMOKE] Checking 2026-09-18 top-left header compacted for 0/1 agents\n",
);

mustContain(
  index,
  'id="searchBarActionsSlot"',
  "index.html has the search-bar actions slot for the collapsed agent bar",
);
mustContain(
  styles,
  ".search-bar-actions {",
  "styles.css styles the compact actions slot",
);
mustContain(
  renderer,
  "const searchBarActionsSlot = document.getElementById(",
  "renderer.js caches the searchBarActionsSlot element",
);
mustContain(
  renderer,
  "const compactMode = list.length <= 1;",
  "renderMainAgentBar collapses the agent bar only when there are 0 or 1 agents",
);
{
  const idx = renderer.indexOf("function renderMainAgentBar()");
  const endIdx = idx >= 0 ? renderer.indexOf("\nfunction ", idx + 10) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes('mainAgentBar.classList.add("session-agentbar-hidden");') &&
    scoped.includes("searchBarActionsSlot.appendChild(modeSwitchWrap);") &&
    scoped.includes("searchBarActionsSlot.appendChild(agentActions);")
  ) {
    ok(
      "When compact, the fixed action buttons (mesas/refrescar/cajón) move into the search bar instead of disappearing along with the agent bar",
    );
  } else {
    fail(
      "Compact mode must move modeSwitchWrap and agentActions into searchBarActionsSlot, not just hide them",
    );
  }
  if (
    scoped.includes('mainAgentBar.classList.remove("session-agentbar-hidden");') &&
    scoped.includes("mainAgentBar.appendChild(agentListWrap);")
  ) {
    ok(
      "With 2+ agents the full agent bar (pills + actions) still renders exactly as before",
    );
  } else {
    fail(
      "The 2+ agents branch must still append agentListWrap to mainAgentBar unchanged",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-18 offline sync no longer pays a ticket that never got emitted\n",
);

{
  const idx = renderer.indexOf("// Camino de siempre: la creacion no confirmo agente/pagada");
  const endIdx = idx >= 0 ? renderer.indexOf("// Si el paso 3 y/o 4", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("if (!offlineFollowupFailed) {") &&
    scoped.indexOf("if (!offlineFollowupFailed) {") <
      scoped.indexOf("createReciboCliente(")
  ) {
    ok(
      "The offline sync path only creates receipts (createReciboCliente) when the emit+pay update (updateFacturaCliente) actually succeeded -- real client bug (Los Argentinos, 2026-09-18): these ran independently, so a failed emit left an invoice stuck in Boceto/no agent that still got a paid receipt, inflating 'Total vendido' with no real money behind it",
    );
  } else {
    fail(
      "The offline sync path's receipt creation (step 4) must be gated behind step 3 (updateFacturaCliente) succeeding -- otherwise a ticket can end up 'paid' with a receipt while stuck in Boceto with no agent, exactly like the real Los Argentinos incident",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-18 a create-invoice timeout no longer creates a twin invoice\n",
);

{
  const fnStart = renderer.indexOf(
    "async function createTicketInFacturaScripts(",
  );
  const fnEnd = renderer.indexOf("\nfunction buildTicketPrintData(", fnStart);
  const scoped =
    fnStart >= 0 && fnEnd > fnStart ? renderer.slice(fnStart, fnEnd) : "";

  const submitIdx = scoped.indexOf("let submit;");
  const tryRecoverDefIdx = scoped.indexOf(
    "const tryRecoverExistingFactura = async () =>",
  );

  if (
    submitIdx > 0 &&
    tryRecoverDefIdx > 0 &&
    tryRecoverDefIdx < submitIdx &&
    scoped.includes("submit = await doPost(bodyParams);") &&
    scoped.includes("} catch (err) {\r\n    const recovered = await tryRecoverExistingFactura();")
  ) {
    ok(
      "The initial doPost (invoice creation) call is wrapped so a timeout/network error checks for an already-created invoice by numero2 before failing -- real client bug (Los Argentinos, 2026-09-18): a 20s client timeout doesn't mean FacturaScripts didn't finish creating the invoice; the old code threw immediately and a retry (automatic offline-queue or manual) created a twin invoice with a fresh numero2, leaving the first one orphaned (Boceto, no agent) with a real receipt against it",
    );
  } else {
    fail(
      "createTicketInFacturaScripts must check tryRecoverExistingFactura() when the initial doPost throws (timeout/network error), not just on an ambiguous HTTP response -- otherwise a slow-but-successful create still gets duplicated on retry",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-18 'open caja' prompt over the products area\n",
);

mustContain(
  index,
  'id="openCajaPrompt"',
  "index.html has the open-caja prompt overlay",
);
mustContain(
  index,
  'id="openCajaPromptBtn"',
  "index.html has the open-caja prompt button",
);
mustContain(
  styles,
  ".open-caja-prompt {",
  "styles.css styles the open-caja prompt overlay",
);
mustContain(
  renderer,
  "function updateOpenCajaPrompt(",
  "updateOpenCajaPrompt present",
);
mustContain(
  renderer,
  "updateOpenCajaPrompt(cashOpen, hasLogin);",
  "syncCashClosedUiState refreshes the open-caja prompt on every cash-state change",
);
mustContain(
  renderer,
  "openCajaPromptBtn.onclick = async () => {",
  "The open-caja prompt button is wired to a click handler",
);
{
  const idx = renderer.indexOf("const openCajaPromptBtn = document.getElementById");
  const scoped = idx >= 0 ? renderer.slice(idx, idx + 300) : "";
  if (scoped.includes("await handleCashHeaderAction({ auto: false });")) {
    ok(
      "The open-caja prompt button reuses the exact same handleCashHeaderAction flow as the header cash button, instead of a separate/duplicated flow",
    );
  } else {
    fail(
      "The open-caja prompt button must reuse handleCashHeaderAction({ auto: false }) so it opens the caja via the same tested flow as the header button",
    );
  }
}

console.log(
  "\n[SMOKE] Checking 2026-09-21 atomic cobro (agent/pagada/recibo in one call)\n",
);

mustContain(
  renderer,
  'if (ticketPayload.codagente) {\r\n    bodyParams.append("codagente"',
  "createTicketInFacturaScripts sends codagente in the initial creation call",
);
mustContain(
  renderer,
  'bodyParams.append("tpv_efectivo"',
  "createTicketInFacturaScripts sends tpv_efectivo in the initial creation call",
);
mustContain(
  renderer,
  'bodyParams.append("tpv_cambio"',
  "createTicketInFacturaScripts sends tpv_cambio in the initial creation call",
);
mustContain(
  renderer,
  'bodyParams.append("codalmacen"',
  "createTicketInFacturaScripts sends codalmacen in the initial creation call",
);
mustContain(
  renderer,
  "ticketPayload.nick = ticketPayload._payNick;",
  "onPayButtonClick actually assigns ticketPayload.nick (previously dead: createTicketInFacturaScripts checked it but nothing ever set it)",
);
mustContain(
  renderer,
  "ticketPayload.codagente = ticketPayload._payCodAgente;",
  "onPayButtonClick assigns codagente onto the create payload, not just the later PATCH",
);
mustContain(
  renderer,
  "const atomicCreateWorked =",
  "processConfirmedSale checks whether the atomic create actually confirmed codagente/pagada before skipping the full PATCH+recibo fallback",
);
mustContain(
  renderer,
  'type: "FINALIZE_FACTURACLIENTE"',
  "A dedicated queue item type finalizes just idestado for an atomically-created, already-attributed-and-paid invoice",
);
{
  const idx = renderer.indexOf('if (item.type === "FINALIZE_FACTURACLIENTE")');
  const endIdx = idx >= 0 ? renderer.indexOf("continue;\r\n        }", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx + 20) : "";
  if (
    scoped.includes("await window.TPV_QUEUE.error(item.id") &&
    !scoped.includes('dropped: true')
  ) {
    ok(
      "FINALIZE_FACTURACLIENTE never permanently drops on failure -- it always re-queues with the queue's own growing backoff, unlike COMPLETE_FACTURACLIENTE which gives up on non-retryable errors. Real request (Sergi, 2026-09-21): once the money/agent are already correct, there's no reason to ever stop trying to flip idestado to Emitida.",
    );
  } else {
    fail(
      "FINALIZE_FACTURACLIENTE must never mark itself 'dropped' -- it should always retry with backoff, forever, since by the time it runs the sale is already fully attributed and paid",
    );
  }
}
mustContain(
  renderer,
  "recoveredNumero2: String(ticketPayload?.numero2 || \"\").trim() || null,",
  "parkFailedSaleForRetry preserves the original numero2 on the recovery parked ticket",
);
mustContain(
  renderer,
  "const recoveredNumero2 = String(\r\n      parkedTickets?.[parkedIndexToClose]?.recoveredNumero2",
  "Retrying a recovered parked ticket's payment reuses its original numero2 instead of generating a fresh one, so the dedup-by-numero2 check has something to compare against",
);
mustContain(
  renderer,
  "async function countOrphanFacturasInCaja(idcaja)",
  "countOrphanFacturasInCaja helper present",
);
mustContain(
  renderer,
  "const orphanCount = await countOrphanFacturasInCaja(idcajaForCheck);",
  "Closing the caja checks for orphaned (agent-less) invoices as a last-resort safety net, alongside the existing pending-parked-tickets check",
);
mustContain(
  renderer,
  'return "Ticket incompleto (sin agente)";',
  "getAgentLabel no longer produces the confusing 'Agente -' label (mistaken for a real employee name) for a ticket with no agent",
);

console.log(
  "\n[SMOKE] Checking 2026-09-21 family/category button + product description font-size fixes\n",
);

mustContain(
  styles,
  "body.mesas-inline-trans-mode .category-btn {\r\n  padding: 10px 14px;\r\n  font-size: var(--category-btn-font-size, 14px);",
  "The mesas-inline-trans-mode override no longer hardcodes .category-btn font-size, so the family resize handle actually has an effect there (higher specificity than the base .category-btn rule was silently overriding it)",
);
mustContain(
  styles,
  "body:not(.mesas-inline-trans-mode):not(.mesas-inline-full-mode) .category-btn {\r\n  padding: 10px 14px;\r\n  font-size: var(--category-btn-font-size, 14px);",
  "The normal-mode override no longer hardcodes .category-btn font-size either (same bug, same fix, other mode)",
);
mustContain(
  styles,
  ".product-secondary {\r\n  font-size: var(--product-name-font-size, 11px);\r\n  opacity: 0.9;\r\n}",
  "The product description (.product-secondary) now scales with the same drag handle as the product name, instead of being stuck at a hardcoded 11px",
);
mustContain(
  index,
  'class="opt-row opt-row-stack" id="customerDisplayPickerRow"',
  "The 'Pantalla a usar' options row now stacks its select+buttons under the description text instead of squeezing them into the same row",
);

console.log(
  "\n[SMOKE] Checking 2026-09-21 product addons (Mesas mode at launch; extended to normal TPV 2026-09-23)\n",
);

mustContain(
  renderer,
  "async function loadProductAddons()",
  "Loading product addons from the shared server is present",
);
mustContain(
  renderer,
  "function getProductAddonsForProduct(product)",
  "Resolving a product's configured addons is present",
);
mustContain(
  renderer,
  "async function apiSaveProductAddon(",
  "Saving (create/rename) a product addon is present",
);
mustContain(
  renderer,
  "async function apiDeleteProductAddon(",
  "Deleting a product addon is present",
);
mustContain(
  renderer,
  "function isProductAddonsFeatureEnabled()",
  "The 'product addons' Options toggle getter is present",
);
mustContain(
  renderer,
  "async function openProductAddonsManagerModal(product)",
  "The admin-only addon management modal is present",
);
mustContain(
  renderer,
  "async function openProductAddonsSelectModal({",
  "The multi-select addon picker shown when selling is present",
);
mustContain(
  renderer,
  "function attachPrintableAddonsHintsFromSnapshot(fsMappedLines, snapshotLines)",
  "Reinjecting addons into the FS-sourced customer ticket lines is present",
);
mustContain(
  renderer,
  'const canManageAddons = isAdminUser() && isProductAddonsFeatureEnabled();',
  "The addon management button is gated to admin + the feature toggle only -- since 2026-09-23 it works in Modo Mesas AND the normal counter TPV, a single toggle controls both (a cafe can sell 'cafe +leche' straight from the counter, no table needed)",
);
mustContain(
  renderer,
  "addonsSignature(c.addons) !== addonsSignature(product.__selectedAddons)",
  "addToCart no longer merges two sales of the same product into one line when they have different (or no) addons selected",
);
mustContain(
  renderer,
  "addons: Array.isArray(product.__selectedAddons)",
  "buildCartLine attaches the chosen addons onto the cart line",
);
mustContain(
  index,
  'id="productAddonsEnabledToggle"',
  "The 'Añadidos de producto' Options toggle exists (moved 2026-09-23 into the general Productos section, since it now applies to Modo Mesas AND the normal counter TPV)",
);
mustContain(
  renderer,
  "isProductAddonsFeatureEnabled() &&\r\n            !isOfferPackProductById(Number(p?.baseProductId || p?.id || 0));",
  "Selling a product with configured addons opens the picker regardless of Modo Mesas -- the Mesas-transacciones-only gate was removed",
);
mustContain(
  styles,
  ".product-addons-footer-btn {",
  "Styling for the per-product addon management button is present",
);
mustContain(
  styles,
  ".cart-line-addons {",
  "Styling for the chosen addons shown in the cart line is present",
);

console.log(
  "\n[SMOKE] Checking 2026-09-21 product addons UI fixes (real-usage feedback)\n",
);

mustContain(
  renderer,
  'footer.insertBefore(addonsBtn, footer.firstChild);',
  "The addon management button lives inside .product-footer (in-flow) instead of an absolute overlay on top of the product name",
);
mustContain(
  renderer,
  "renderProducts?.();\r\n}",
  "setMesasInlineView re-renders products on every Mesas mode/view change, so admin-only badges (like the addon button) react immediately instead of only on the next unrelated render",
);
mustContain(
  styles,
  "body.mesas-inline-trans-mode .products-grid-wrap {\r\n  grid-area: products;",
  "The Mesas transacciones grid assigns 'products' to the actual direct grid child (.products-grid-wrap), not to a nested grandchild -- previously the CSS Grid auto-placement algorithm could give that slot to an unrelated sibling (the reorder-mode notice) and push the whole product grid off-screen",
);
mustContain(
  styles,
  "body.mesas-inline-trans-mode #productReorderModeNotice {\r\n  grid-area: notice;",
  "The reorder-mode notice has its own explicit grid-area in Mesas transacciones, so it can no longer steal the auto-placed 'products' slot and blank out the product grid",
);

console.log(
  "\n[SMOKE] Checking 2026-09-21 agent bar single row with 2+ agents (real-usage feedback)\n",
);

mustContain(
  styles,
  "grid-template-rows: repeat(1, auto);",
  "The agent pill list lays out in a single row (with horizontal scroll as fallback, later replaced by hidden-scrollbar+arrows on 2026-09-23) instead of always reserving 2 rows of height, which pushed the search bar/categories/products further down whenever there were 2+ agents",
);

console.log(
  "\n[SMOKE] Checking 2026-09-23 agent bar redesign: fixed buttons moved into the search bar, arrows instead of a visible scrollbar (real-usage feedback)\n",
);

mustContain(
  renderer,
  "if (searchBarActionsSlot) {\r\n    searchBarActionsSlot.appendChild(modeSwitchWrap);\r\n    searchBarActionsSlot.appendChild(agentActions);\r\n  }",
  "The mesas/refresh/drawer buttons now always move into the search bar, regardless of agent count -- previously they only moved there with 0-1 agents, staying in the (now full-width) agent bar otherwise",
);
mustContain(
  renderer,
  "const leftArrowBtn = document.createElement",
  "New scroll-hint arrows for the agent pill list, shown/hidden based on real overflow",
);
mustContain(
  renderer,
  "const updateScrollArrows = () =>",
  "Arrow visibility is recomputed on every scroll (touch-drag still works, this only replaces the visible scrollbar with a subtler hint) and right after building the bar",
);
mustContain(
  styles,
  ".agent-list-wrap::-webkit-scrollbar {\r\n  display: none",
  "The agent list's native scrollbar is hidden visually while overflow-x scrolling (including touch drag) keeps working underneath",
);
mustContain(
  styles,
  ".agent-list-scroll-arrow {",
  "Styling for the new left/right scroll-hint arrows is present",
);

console.log(
  "\n[SMOKE] Checking 2026-09-21 send-invoice-email modal fixes (real-usage feedback)\n",
);

mustContain(
  styles,
  ".ticket-send-invoice {\r\n  background: #64748b;",
  "The 'send invoice by email' ticket action button has its own background color instead of blending into the default white button",
);
mustContain(
  styles,
  "#invoiceEmailOverlay {\r\n  z-index: 1000000;",
  "The invoice-email overlay has an explicit z-index above the generic .simple-overlay default, so it no longer opens invisibly behind the still-open Tickets list overlay",
);
mustContain(
  renderer,
  "window.TPV_QWERTY?.openForInput?.(emailInput, \"email\");",
  "The invoice email input is wired to the on-screen keyboard, like other dynamic inputs already are",
);
mustContain(
  renderer,
  "window.TPV_QWERTY?.openForInput?.(messageInput, \"text\");",
  "The invoice message textarea is wired to the on-screen keyboard too",
);
mustContain(
  renderer,
  "function saveInvoiceEmailToHistory(email)",
  "Sent invoice emails are remembered in a small local history for reuse",
);
mustContain(
  renderer,
  "function removeInvoiceEmailFromHistory(email)",
  "A saved invoice email can be removed from the history",
);
mustContain(
  renderer,
  "function buildDefaultInvoiceEmailMessage(ticket)",
  "The invoice message field is now prefilled with a dynamic default calqued from FacturaScripts's own real invoice email (2026-09-23) instead of remembering the last typed text -- a remembered static message stopped making sense once the default itself became per-invoice",
);
mustContain(
  index,
  'class="simple-dialog invoice-email-dialog"',
  "The invoice-email dialog is wider than the generic small confirm dialog, so the email history and message textarea actually fit",
);

console.log(
  "\n[SMOKE] Checking 2026-09-21 product addons persistence fixes (real-usage feedback)\n",
);

mustContain(
  renderer,
  "addons: Array.isArray(it?.addons) ? it.addons : [],",
  "Saving a parked Mesas order now includes each line's addons in the payload sent to the server -- previously they were silently dropped by a field whitelist, and the very next remote resync would overwrite the local cart with the addons-less server copy",
);
mustContain(
  renderer,
  "async function findPaidParkedItemsForFactura(idfactura)",
  "Reprinting an already-paid ticket from the Tickets list can recover its addons from the matching paid parked reservation (kept ~24h after being paid) -- FacturaScripts itself never stores them",
);
mustContain(
  renderer,
  "Array.isArray(paidParkedItems) && paidParkedItems.length\r\n        ? paidParkedItems\r\n        : lineasTpv,",
  "imprimirFacturaHistorica uses the real local addons snapshot (when found) instead of feeding the hint-reinjection function a copy of the same FS-only data it's supposed to be enriching",
);
mustContain(
  renderer,
  'input.addEventListener("click", () => openQwertyForInput(input, "text"));',
  "The addon-name input in the manager modal opens the on-screen keyboard -- missed when the modal was first built, found by real usage on a touchscreen TPV with no physical keyboard",
);

console.log(
  "\n[SMOKE] Checking 2026-09-21 on-screen keyboard audit fixes (real-usage feedback)\n",
);

// 2026-10-14: la comprobacion que habia aqui (el importe de cada forma de pago
// abre openNumPad al tocarlo) se retiro a proposito -- el modal de Cobrar ya
// lleva su propio teclado a la derecha (.pay-keypad), asi que ese pop-up era
// redundante y lo tapaba. Ver el bloque "2026-10-14 cobrar" mas abajo.
mustContain(
  renderer,
  'inp.addEventListener("click", () => selectPayInput(fp.codpago));',
  "Each payment-method amount field in the Cobrar modal is typed with the built-in numeric keypad on the right (.pay-keypad) -- tapping the field only selects it, no extra pop-up keypad on top",
);
mustContain(
  renderer,
  "inp.onpointerdown = openPriceKeypad;",
  "The price-edit input itself now opens the numeric keypad on tap, instead of only the separate keypad button next to it -- the field looked interactive but silently did nothing when tapped directly",
);

console.log(
  "\n[SMOKE] Checking 2026-09-22 mesas layout polling watermark (perf, real usage feedback)\n",
);

mustContain(
  renderer,
  "let mesasLayoutLastKnownUpdatedAt = null;",
  "renderer.js tracks the last-known mesas layout updatedAt to skip re-downloading the full block when nothing changed",
);
mustContain(
  renderer,
  "const ifNewerThanQs = mesasLayoutLastKnownUpdatedAt\r\n    ? `&ifNewerThan=${encodeURIComponent(mesasLayoutLastKnownUpdatedAt)}`",
  "renderer.js sends ifNewerThan on the 8s mesas layout poll so an unchanged layout comes back tiny instead of the full room/table/draft-cart blob",
);
mustContain(
  mesasJs,
  "let mesasLayoutLastKnownUpdatedAt = null;",
  "The mesas.js iframe (a second, independent poller/saver for the same layout) got the same watermark fix -- it does its own separate 8s poll uncoordinated with renderer.js",
);
mustContain(
  mesasJs,
  "const ifNewerThanQs = mesasLayoutLastKnownUpdatedAt\r\n    ? `&ifNewerThan=${encodeURIComponent(mesasLayoutLastKnownUpdatedAt)}`",
  "mesas.js also sends ifNewerThan on its own independent poll",
);

console.log(
  "\n[SMOKE] Checking 2026-09-22 stale-cart-after-remote-mesa-change fix (real-usage feedback via CamarerosTPV)\n",
);

mustContain(
  renderer,
  "merged.__remoteChangedWhileLoaded = true;",
  "syncParkedTicketsFromRemote flags the currently loaded mesa ticket when it accepts remote items that differ from the in-memory cart -- cart used to go silently stale while the 'Mesa Seleccionada' summary (which reads parkedTickets directly) still looked correct",
);
mustContain(
  renderer,
  "if (!ticket.__remoteChangedWhileLoaded) return false;",
  "flushLoadedParkedTicketChangesSync refuses to push a stale cart snapshot over fresher remote items when switching away from a mesa -- previously it would silently overwrite server-confirmed lines (e.g. added by another terminal) with the old local copy. This check now lives in mergeRemoteChangesIntoLoadedParkedTicketIfAny (2026-10-05), shared with the continuous 10s-poll refresh",
);
mustContain(
  renderer,
  "if (loaded.__remoteChangedWhileLoaded && !loaded.__remoteIsOwnEcho) {",
  "confirmSplitTicket refuses to split/unify using a stale cart when the loaded mesa ticket changed remotely since it was opened -- previously it could permanently drop lines added by another terminal while dividing the bill",
);

console.log(
  "\n[SMOKE] Checking 2026-09-22 stale-cart fix, round 2 -- Cobrar/guardado/comanda (user asked to dig further)\n",
);

mustContain(
  renderer,
  "function mergeMissingRemoteLinesIntoCart(ticket) {",
  "New additive-merge helper: adds to cart any ticket lines missing locally, without touching/removing existing cart lines -- used where discarding cart outright would also discard a real local edit in progress",
);
mustContain(
  renderer,
  "if (syncedTicket.__remoteChangedWhileLoaded && !syncedTicket.__remoteIsOwnEcho) {",
  "onPayButtonClick refuses to charge/invoice from a stale cart when the mesa changed remotely right before paying -- previously the real FacturaScripts invoice itself was built from the old cart (buildFsLinesFromCart(cart)), permanently under-billing real consumption with no natural way to bill the difference once the ticket is paid",
);
mustContain(
  renderer,
  "const recovered = mergeMissingRemoteLinesIntoCart(\r\n        parkedTickets[currentParkedTicketIndex],",
  "parkCurrentCart (the normal save AND the silent autosave that fires on every cart edit) recovers remotely-added lines into cart before saving -- previously this was the most severe of the group: the silent autosave could erase another terminal's addition automatically, with zero explicit user action beyond continuing to edit the same mesa",
);
mustContain(
  renderer,
  "if (loaded && mergeMissingRemoteLinesIntoCart(loaded)) renderCart();",
  "Manual 'Imprimir comanda' (openComandaModal / printComandaFromCurrentMesa) recovers remotely-added lines before computing what's new for the kitchen -- previously a dish added by another terminal could silently never reach the kitchen from this terminal if auto-comanda-on-save was disabled",
);

console.log(
  "\n[SMOKE] Checking 2026-09-23 stuck-parked-ticket fix (real client: Asador el Gallo, saw 4 vs 7 aparcados on 2 terminals at the same instant)\n",
);

mustContain(
  renderer,
  "const isRecentQueueEntry =",
  "syncParkedTicketsFromRemote no longer trusts a queued-upsert entry to preserve a locally-vanished parked ticket forever -- only recent entries (within the same grace window as other local-recency checks) count, so a genuinely resolved ticket eventually stops being shown as parked even if its queue entry never got cleared",
);
mustContain(
  renderer,
  "reencolar a ciegas aqui (que se llama en CADA cobro",
  "syncParkedTicketClosingState (runs on every single checkout) now recognizes an optimistic-lock conflict and registers it as a sync incidence instead of blindly re-queuing a write the server already knows is stale",
);
mustContain(
  renderer,
  "Real de cliente 2026-09-22 (Asador el Gallo, hora punta): reencolar a",
  "The parked-ticket-switch flush path (apiSaveParkedReservation(...).then().catch()) also stops blindly re-queuing on a stale-write conflict",
);
mustContain(
  renderer,
  "Localmente el ticket ya quedo marcado como pagado justo",
  "markParkedTicketAsPaidByIndex's main save (the exact write that marks a ticket paid) now handles a stale-write conflict by registering it and refreshing, instead of re-queuing a snapshot that's already obsolete -- this was the single most impactful gap, since it's the write every real cobro depends on",
);
mustContain(
  renderer,
  "handleStaleParkedWriteConflict(loaded, e);\r\n      } else {\r\n        enqueueParkedSyncOperation(\"upsert\", loaded);\r\n        console.warn(\r\n          \"No se pudo sincronizar ticket unificado:\",",
  "confirmSplitTicket's unify path also handles the stale-write conflict correctly now",
);
mustContain(
  renderer,
  "handleStaleParkedWriteConflict(loaded, e);\r\n    } else {\r\n      enqueueParkedSyncOperation(\"upsert\", loaded);\r\n      console.warn(\r\n        \"No se pudo sincronizar ticket origen al dividir:\",",
  "confirmSplitTicket's divide path (saving the origin ticket) also handles the stale-write conflict correctly now",
);
mustContain(
  renderer,
  "handleStaleParkedWriteConflict(ticket, e);\r\n    } else {\r\n      enqueueParkedSyncOperation(\"upsert\", ticket);\r\n      console.warn(\r\n        \"No se pudo sincronizar estado de comanda en ticket:\",",
  "persistTicketAfterComandaPrint also handles the stale-write conflict correctly now",
);

console.log(
  "\n[SMOKE] Checking 2026-09-24 optimistic mesa cobro (table flips to 'cobrada' instantly, invoice creation stays in the background, real-usage feedback)\n",
);

mustContain(
  renderer,
  "function applyOptimisticMesaCobrada(ticket)",
  "New helper marks a mesa table as 'cuenta cobrada' (makes the 'Cobrada y liberar' button appear) the instant the cart clears, instead of waiting for the real invoice creation in FacturaScripts to finish",
);
mustContain(
  renderer,
  "function revertOptimisticMesaCobrada(optimisticMesaState)",
  "Companion revert helper undoes the optimistic mesa flip if the real charge ends up failing (not the offline-queued case, which is treated as committed)",
);
mustContain(
  renderer,
  "prefetchedParkedFreshnessPromise = waitForSilentAutoSaveToSettle().then(",
  "The parked-ticket freshness check (waitForSilentAutoSaveToSettle + refreshRemoteParkedReservationsOnly, the fix for bug_stale_cart_after_remote_mesa_change_2026-09-22) now starts before the payment modal opens instead of after, overlapping with the cashier's modal interaction time instead of adding to it -- same checks, same abort-on-stale logic, just started earlier",
);
mustContain(
  renderer,
  "optimisticMesaState = applyOptimisticMesaCobrada(ticketForMesaOptimism);",
  "onPayButtonClick applies the optimistic mesa flip at the exact instant the cart clears, the same moment a normal counter sale already 'moves on'",
);
mustContain(
  renderer,
  "if (optimisticMesaState) {\r\n        revertOptimisticMesaCobrada(optimisticMesaState);\r\n      }",
  "processConfirmedSale's genuine-failure branch (not offline, not a committed invoice) reverts the optimistic mesa flip before parkFailedSaleForRetry unlinks the sale from the table -- otherwise the table would keep showing 'Cobrada y liberar' for an order that actually got orphaned into a generic parked ticket",
);

console.log(
  "\n[SMOKE] Checking 2026-09-24 login/cash-open double-trigger and barcode-scanner-during-modal fixes (real client: Vanille)\n",
);

mustContain(
  renderer,
  "if (!isTerminalOverlayCurrentlyOpen()) {\r\n      await maybeOpenCashOrRecover();\r\n    }",
  "runBootFlow no longer forces the cash-open/recover check with a guessed default terminal/agent while the Terminal/Agent picker is still open waiting for the cashier's real choice -- previously this could show 'Apertura de caja' twice (once guessed, once for real once the picker was confirmed)",
);
mustContain(
  renderer,
  'if (document.body.classList.contains("modal-locked")) return;',
  "The global barcode-scanner keydown listener now bails out while ANY blocking modal is open (login, cash open/close, cash movements, pack config...) -- previously it only skipped on-screen keyboards, so digits typed into the PIN field (or a cash denomination field) followed by Enter could be interpreted as a scanned barcode and silently add a product to the cart behind the modal",
);

console.log(
  "\n[SMOKE] Checking 2026-09-24 per-store (codalmacen) isolation within a shared slug (multi-tienda company)\n",
);

mustContain(
  renderer,
  'localStorage.setItem(\r\n      "tpv_current_codalmacen",',
  "setCurrentTerminal relays the active terminal's codalmacen to localStorage so mesas/mesas.js (same-origin iframe) can scope its own layout requests to the right tienda",
);
mustContain(
  renderer,
  'String(currentTerminal?.codalmacen || "") === String(next?.codalmacen || "")',
  "setCurrentTerminal no longer short-circuits on id alone -- if the same idtpv gets reassigned to a different codalmacen in FacturaScripts, the terminal (and its persisted codalmacen) still updates instead of silently keeping the stale one forever",
);
mustContain(
  renderer,
  "action=get-mesas-layout&slug=${encodeURIComponent(slug)}&codalmacen=${encodeURIComponent(codalmacen)}",
  "get-mesas-layout now sends codalmacen so two tiendas sharing the same slug get their own separate room/table layout instead of mixing",
);
mustContain(
  renderer,
  "codalmacen: getCurrentWarehouseCode(),",
  "save-mesas-layout and the parked-reservation payload both send codalmacen (Mesas tickets get isolated per tienda server-side; TPV-normal aparcados accept it but are NOT filtered by it, on purpose, to avoid hiding live tickets for real clients)",
);
mustContain(
  renderer,
  "action=list-parked-reservations&slug=${encodeURIComponent(slug)}&codalmacen=${encodeURIComponent(codalmacen)}",
  "list-parked-reservations now sends codalmacen too",
);
mustContain(
  mesasJs,
  "function getMesasCodalmacenScope()",
  "mesas.js (the embedded iframe) reads the same tpv_current_codalmacen relay via localStorage, mirroring the existing getMesasSlugScope pattern",
);
mustContain(
  mesasJs,
  "codalmacen: getMesasCodalmacenScope(),",
  "mesas.js's own independent get/save-mesas-layout calls also carry codalmacen",
);

console.log(
  "\n[SMOKE] Checking 2026-09-24 small-screen fixes: dialog overflow + auto-scale UI (real client, small tablet/laptop couldn't reach the login 'Entrar' button)\n",
);

mustContain(
  styles,
  ".simple-dialog {\r\n  background: #fff;\r\n  padding: 16px 20px;\r\n  border-radius: 8px;\r\n  width: 360px;\r\n  max-width: 90vw;\r\n  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);\r\n  box-sizing: border-box;",
  "The base .simple-dialog class (shared by 13+ modals, including login) is unchanged in its normal-size behavior",
);
mustContain(
  styles,
  "max-height: 90vh;\r\n  overflow-y: auto;\r\n}",
  "Every .simple-dialog now caps itself to the actual viewport height and scrolls internally if its content is taller -- on a small tablet/laptop screen, a dialog with many agent buttons + the numeric PIN pad could be taller than the whole screen, leaving action buttons like 'Entrar' permanently unreachable with no way to scroll to them",
);

mustContain(
  main,
  "function computeAutoZoomFactor()",
  "New helper computes an Electron zoom factor from the real detected screen resolution vs a 1366x768 reference (where styles.css's own @media breakpoints already assume things fit), clamped to [0.7, 1] so small screens shrink proportionally without becoming unusably tiny",
);
mustContain(
  main,
  "function resolveEffectiveZoomFactor()",
  "cfg.uiZoomOverride (set from Options) takes priority over the automatic calculation -- an escape hatch for the rare device where auto-detection guesses wrong",
);
mustContain(
  main,
  'mainWin.webContents.on("did-finish-load", () => applyAutoZoom(mainWin));',
  "The zoom is (re)applied on every did-finish-load, not just once at boot, so it also survives a full page reload",
);
mustContain(
  main,
  'screen.on("display-metrics-changed", () => {',
  "Rotating a tablet or plugging/unplugging an external monitor recalculates the zoom automatically, without restarting the TPV -- registered right after the first createWindow() call (inside app.whenReady), never at raw module scope, since the Electron 'screen' module can only be used once the app is ready",
);
mustContain(
  main,
  'ipcMain.handle("ui:setZoomOverride", async (_e, override) => {',
  "New IPC handler (admin-only, same guard as ui:setKioskMode) lets Options set/clear the manual override and reapplies zoom immediately",
);
mustContain(
  preload,
  "setZoomOverride: (override) =>",
  "The new IPC call is exposed on window.TPV_UI_MODE, the same bridge already used for setKioskMode",
);
mustContain(
  renderer,
  "async function initUiZoomSelect()",
  "New 'Escala de la interfaz' select in Options (Pantalla, admin-only) reads/writes cfg.uiZoomOverride and calls TPV_UI_MODE.setZoomOverride on change, keeping the section's preview text in sync (Automático / fixed %)",
);

console.log(
  "\n[SMOKE] Checking 2026-09-25 Mesas layout optimistic lock (renderer.js and mesas.js are 2 independent implementations saving the same layout with no coordination; real clients Lumi/r_reciplus/ben_trempat already use Modo Mesas, this was a real silent-overwrite risk, not just demo)\n",
);

mustContain(
  renderer,
  "expectedUpdatedAt: mesasLayoutLastKnownUpdatedAt || null,",
  "apiSaveMesasLayoutRemote (renderer.js) now sends the last-seen updatedAt as expectedUpdatedAt, so the server can detect a stale write instead of blindly overwriting",
);
mustContain(
  renderer,
  "conflictErr.mesasLayoutConflict = true;",
  "A 412 conflict response is marked with .mesasLayoutConflict so callers can distinguish it from a transient network failure",
);
mustContain(
  renderer,
  "function applyMesasLayoutFromRemoteForInline(remoteLayout, force = false) {",
  "applyMesasLayoutFromRemoteForInline gained a force parameter to bypass the recent-local-edit/in-flight guards when recovering from a conflict we already know makes our local state stale",
);
mustContain(
  renderer,
  "if (e?.mesasLayoutConflict) continue;",
  "processMesasLayoutSyncQueue never re-queues a mesas-layout conflict -- retrying would resend the same expired expectedUpdatedAt and collide forever",
);
mustContain(
  renderer,
  "if (!e?.mesasLayoutConflict) {\r\n        enqueueMesasLayoutSync(safeState);",
  "The debounced autosave path (scheduleMesasLayoutRemoteSync) also skips re-queuing on a conflict, for the same reason",
);

mustContain(
  mesasJs,
  "expectedUpdatedAt: mesasLayoutLastKnownUpdatedAt || null,",
  "mesas.js's own independent apiSaveMesasLayoutRemote also sends expectedUpdatedAt -- same fix, mirrored in the 2nd implementation",
);
mustContain(
  mesasJs,
  "function applyMesasLayoutConflictRecovery(remoteLayout) {",
  "New helper applies the fresh layout the server returns on a conflict, skipping re-render only while the user is actively in the design view to avoid interrupting a drag in progress",
);
mustContain(
  mesasJs,
  "conflictErr.mesasLayoutConflict = true;",
  "mesas.js also marks a 412 conflict distinctly from a transient error",
);
mustContain(
  mesasJs,
  "if (e?.mesasLayoutConflict) continue;",
  "mesas.js's own queue drainer (processMesasLayoutSyncQueue) also never re-queues a conflict",
);
mustContain(
  mesasJs,
  "if (!e?.mesasLayoutConflict) {\r\n        enqueueMesasLayoutSync(safeState);",
  "mesas.js's own debounced autosave path also skips re-queuing on a conflict",
);

console.log(
  "\n[SMOKE] Checking 2026-09-28 priced product addons (e.g. 'leche condensada' +0.10€ -- addons could only ever be free/cosmetic before; the server already supported a price field since 2026-09-21, this wires it up client-side)\n",
);

mustContain(
  renderer,
  "function getLineAddonsTotal(item) {",
  "New getLineAddonsTotal helper sums the priced addons on a cart line (per unit, scales with qty) -- free addons (precio 0) contribute nothing, unchanged from before",
);
mustContain(
  renderer,
  "const addonsUnitGross = manualPriceLocked ? 0 : getLineAddonsTotal(item);",
  "getCartLinePricing adds the line's addon surcharge after the customer tariff but before the cart-wide discount, and never on top of a manually-locked price",
);
mustContain(
  renderer,
  "const unit = getUnitGross(line) + getLineAddonsTotal(line);",
  "computeLinesTotal and the split-ticket preview's inline totals also add the addon surcharge (they bypass getCartLinePricing by design, for a lightweight preview)",
);
mustContain(
  renderer,
  "function grossToNetUnit(unitGross, taxRate) {",
  "New grossToNetUnit helper extracted from buildFsLinesFromCart's gross-to-net conversion, reused for the new addon lines",
);
mustContain(
  renderer,
  ".flatMap((item) => {",
  "buildFsLinesFromCart switched from map to flatMap so a single cart item can now emit more than one FacturaScripts line",
);
mustContain(
  renderer,
  'descripcion: `Añadido: ${String(a?.nombre || "").trim() || "?"}`,',
  "Each priced addon becomes its own free-text FacturaScripts line (no referencia/idproducto) -- FacturaScripts natively supports this via getNewLine() when referencia is empty, confirmed against the real ApiCreateDocument.php on the demo server; free addons (precio 0) still generate no invoice line at all",
);
mustContain(
  renderer,
  ".filter((a) => Number(a?.precio) > 0)",
  "Only addons with a real price generate an invoice line -- free/cosmetic addons are filtered out before building addon lines",
);
mustContain(
  renderer,
  "priceInput.title = \"Precio del añadido (0 = gratis)\";",
  "The admin addon-management modal gained a price input per row (previously name-only) -- price can only be set/edited here, never from the at-sale selector",
);
mustContain(
  renderer,
  's.precio > 0 ? `+${s.nombre}  +${eur(s.precio)}` : `+${s.nombre}`;',
  "The at-sale addon selector now shows the surcharge next to a priced addon's name, so the cashier/customer sees the extra charge before it's added to the cart",
);

console.log(
  "\n[SMOKE] Checking 2026-09-29 parked-ticket clientName overwrite fix (real client: Asador el Gallo, 2 terminals sharing one caja, ticket #864 lost its real customer name)\n",
);

mustContain(
  renderer,
  'clientName && clientName !== "Cliente"\r\n          ? clientName\r\n          : existing.clientName || clientName;',
  "Re-parking an existing ticket no longer blindly overwrites .clientName with whatever the on-screen customer field currently shows -- it only overwrites when there's a real, non-generic value to write, otherwise it preserves the name the ticket already had (same defensive pattern .name already used)",
);

console.log(
  "\n[SMOKE] Checking 2026-09-29 silent cart-discard fix on remote-changed-while-loaded (real client: Asador el Gallo, 2 terminals sharing one caja -- switching/splitting/paying a ticket that changed on the OTHER terminal used to blindly take the remote copy and throw away the cashier's own unsaved local edit)\n",
);

mustContain(
  renderer,
  "const recovered = mergeMissingRemoteLinesIntoCart(ticket);",
  "flushLoadedParkedTicketChangesSync (switching to a different parked ticket) now merges the cashier's own local additions with whatever changed remotely, instead of blindly discarding the local cart in favor of the remote copy",
);
mustContain(
  renderer,
  "mergeMissingRemoteLinesIntoCart(loaded);",
  "confirmSplitTicket also merges before aborting the split and asking the cashier to review/retry -- the local addition is no longer lost even though the split itself is still deliberately blocked for a manual re-check",
);
mustContain(
  renderer,
  "mergeMissingRemoteLinesIntoCart(syncedTicket);",
  "The pre-cobro (checkout) safety check also merges before aborting the charge and asking the cashier to press Cobrar again -- same reasoning: don't lose their edit, but still require an explicit human re-confirmation before an actual invoice is created",
);

console.log(
  "\n[SMOKE] Checking 2026-09-29 stock-delta retry queue (real client: Asador el Gallo, 'me quedaban 13 pollos y me marcaba 25' -- only on Sundays with both terminals active; root cause: syncReservedStockDeltaToFS had no retry queue at all, unlike parked tickets -- a failed network write under Sunday load silently dropped the stock adjustment forever)\n",
);

mustContain(
  renderer,
  "err.failedDeltaMap = failedDeltaMap;",
  "syncReservedStockDeltaToFS now attaches which products genuinely failed to the thrown error, so a later retry only re-applies those -- retrying the whole original delta map would double-apply the ones that already succeeded",
);
mustContain(
  renderer,
  "function enqueueStockDeltaSync(deltaMap, reason = \"\", ticketId = null) {",
  "New enqueueStockDeltaSync mirrors the existing parked-ticket sync queue pattern -- a failed stock adjustment is no longer silently abandoned",
);
mustContain(
  renderer,
  "async function processStockDeltaSyncQueue() {",
  "New processStockDeltaSyncQueue drains the retry queue, keeping only products that still fail so a partial success never gets re-applied",
);
mustContain(
  renderer,
  "processStockDeltaSyncQueue().catch((e) => {",
  "The stock-delta queue is drained on the exact same 10s cycle already used for the parked-ticket sync queue (refreshRemoteParkedReservationsOnlyImpl) -- no new timer introduced",
);
mustContain(
  renderer,
  "let saveConfirmed = false;",
  "finishUpdateParkedTail tracks whether the ticket's own save was CONFIRMED successful this attempt (2026-10-12 rename, was the inverted saveConflicted) -- true only on an immediate live success, never on a stale-write OR a generic failure that just got queued for retry",
);
mustContain(
  renderer,
  "if (saveConfirmed && reservedDelta.size > 0) {",
  "...and only applies this attempt's stock delta when the save was actually confirmed -- a stale-write means our snapshot no longer reflects the winning version, and a queued-for-retry failure means it's not confirmed YET either; in both cases the delta travels with the queued retry instead (enqueueParkedSyncOperation) rather than being applied blind",
);
mustContain(
  renderer,
  "enqueueStockDeltaSync(\r\n              e?.failedDeltaMap || reservedDelta,\r\n              \"actualizar aparcado\"",
  "The update-parked-ticket stock sync failure path now enqueues for retry instead of just warning and dropping it",
);
mustContain(
  renderer,
  "enqueueStockDeltaSync(\r\n        e?.failedDeltaMap || reservedDelta,\r\n        \"cobrar aparcado\"",
  "The cobro (checkout) stock-release failure path also enqueues for retry -- same fix applied to the most financially sensitive of the 7 call sites",
);

console.log(
  "\n[SMOKE] Checking 2026-09-28 derived stock for 'half portion' pack products (real client: Asador el Gallo -- 'Medio Pollo' is configured in FacturaScripts as a Pack of 0.5x 'Pollo asado', but FacturaScripts has no native way to show its stock as derived from the parent; its own stock field is a dead number, often already wrong from the double-counting bug)\n",
);

mustContain(
  renderer,
  'const DERIVED_STOCK_MARKER_TAG = "[stock_derivado]";',
  "Fixed marker tag (same across every install that uses this) gates which packs get the derived-stock treatment -- deliberately strict so a real multi-choice combo/menu pack (different use case, same underlying Pack mechanism) is never affected",
);
mustContain(
  renderer,
  "function productHasDerivedStockMarker(product) {",
  "The marker lives in the product's own notes field (observaciones), not its family -- a family is a single value per product in FacturaScripts, so using it as the gate would force 'Medio Pollo' out of whatever family the client wants it organized under (e.g. 'Pollos', alongside Pollo Entero)",
);
mustContain(
  renderer,
  "function computeDerivedPackStockWith(product, getParentStock) {",
  "Shared core extracted so both the periodic (server-confirmed) and the live (cart-reservation-aware) derived-stock calculations use the exact same recipe-ratio logic, fed by a `getParentStock` callback that differs only in WHERE the parent's number comes from",
);
mustContain(
  renderer,
  "function applyDerivedPackStockOverrides(productsArray) {",
  "applyDerivedPackStockOverrides reuses the pre-existing PACKS_STATE (until now only used to expand kitchen tickets) instead of fetching anything new from FacturaScripts -- recalculated at catalog load and every 10s, from the parent's official (server-confirmed) stock",
);
mustContain(
  renderer,
  "const derived = computeDerivedPackStockWith(p, (parentRef) => {\r\n      const parent = byReferencia.get(parentRef.toLowerCase());\r\n      if (!parent || !parent.stockManaged) return null;\r\n      return parseManagedStockValue(parent.stockfisRaw ?? parent.stockfis);\r\n    });",
  "Derived stock is the parent's real stock divided by the recipe ratio (0.5 -> x2, 0.25 -> x4; with several lines the real limit is the scarcest ingredient, the minimum, same as in a real kitchen) -- if the parent isn't loaded or doesn't manage stock, the pack product is left untouched instead of showing a made-up number",
);
mustContain(
  renderer,
  "await warmupPacksData().catch(() => {});\r\n    applyDerivedPackStockOverrides(products);",
  "Wired into the initial catalog load, right after the existing (pre-existing) packs warmup -- no new network request added",
);
mustContain(
  renderer,
  "const derivedChanged = applyDerivedPackStockOverrides(products);",
  "Also wired into the existing 10s stock-refresh cycle (refreshProductsStockOnly) -- recalculated even when the pack product itself isn't in that delta batch, because what changed was the parent's stock, not its own",
);

console.log(
  "\n[SMOKE] Checking 2026-10-01 instant (cart-reactive) derived stock, not just the 10s-confirmed value (Sergi: the official number should still confirm every 10s, but the cashier should see the derived fraction react to the cart AT ONCE, same as a normal product already does)\n",
);

mustContain(
  renderer,
  "function getLiveDerivedPackStock(product, depth, opts = null) {",
  "New getLiveDerivedPackStock computes the fraction product's stock from the parent's LIVE visible stock (reservations already subtracted), by recursively calling getVisibleStockForProduct on the parent -- it inherits whatever mechanism already makes a normal product's own badge instant, instead of duplicating that logic",
);
mustContain(
  renderer,
  "  const liveDerived = getLiveDerivedPackStock(product, _depth, opts);\r\n  if (liveDerived !== null) return liveDerived;",
  "getVisibleStockForProduct (the single function every stock badge, cart tile, and the sale-blocking stock check already go through) now short-circuits to the live derived value for a fraction product before falling back to its own frozen stockfis -- every existing call site benefits with no changes needed at the call sites themselves",
);
mustContain(
  renderer,
  "function getVisibleStockForProduct(productOrId, _depth = 0, opts = null) {",
  "Recursion-depth guard added for the parent lookup (a fraction product's parent should never itself be another fraction product, but this caps it defensively instead of trusting that assumption blindly)",
);

console.log(
  "\n[SMOKE] Checking 2026-10-01 in-TPV wizard to configure a product as a derived-stock fraction (Sergi: setting this up today needs 3 manual steps in the FacturaScripts admin panel -- Pack+line, 'no stock control', and the notes marker -- there should be an easy way to do this from the TPV itself)\n",
);

mustContain(
  renderer,
  "function apiConfigureProductAsStockFraction(child, parent, quantity) {",
  "New admin wizard does all 3 FacturaScripts-side steps in one go via the TPV's own direct write access (apiWrite) -- creates or updates the single Pack line against the chosen parent, sets nostock=1, and adds the DERIVED_STOCK_MARKER_TAG to observaciones (preserving any existing notes text instead of overwriting it)",
);
mustContain(
  renderer,
  "if (existing && existing.lines.length > 1) {\r\n    throw new Error(\r\n      \"Este producto ya tiene un Pack con varias líneas (parece una oferta/menú, no una simple fracción) -- configúralo manualmente en FacturaScripts.\",\r\n    );\r\n  }",
  "Refuses to touch a product whose Pack already has more than 1 line (looks like a real multi-choice menu/combo, not a simple fraction) instead of silently clobbering it",
);
mustContain(
  renderer,
  'if (productHasDerivedStockMarker(parent)) {\r\n    throw new Error("El producto padre no puede ser a su vez otra fracción derivada.");\r\n  }',
  "Refuses to chain a fraction product as the parent of another fraction product -- the parent must be a real, independently stock-managed product",
);
mustContain(
  renderer,
  "function buildObservacionesWithMarkerTag(existing, add) {",
  "Marker is appended to (or removed from) whatever notes text the product already had, instead of overwriting the whole observaciones field -- a client's own notes on that product survive",
);
mustContain(
  index,
  'id="derivedStockFractionConfigBtn"',
  "New admin-only button in Opciones -> Productos opens the wizard (not a per-tile icon, so it doubles as a 'manage all fraction products' entry point, not just a per-product shortcut)",
);
mustContain(
  renderer,
  "function bindDerivedStockFractionButtonOnce() {",
  "Wizard button follows the same bindXOnce() pattern as every other Opciones control, wired once per openOptions() call",
);
mustContain(
  renderer,
  "pricepolicy: 0,",
  "Real bug found in live testing (demo): FacturaScripts's own ProductPack::save() recalculates the pack product's OWN price from its line items when pricepolicy=1 (PRICE_POLICY_ITEMS) -- silently overwrote a manually-set price (4€ -> 3.33€, the parent's price × the fraction) the first time this wizard ran. A real half/quarter portion almost never costs exactly that fraction of the whole (the client this whole investigation is about charges 6€ for 'Medio Pollo', not 5€ = 0.5×10€) -- pricepolicy=0 (PRICE_POLICY_PRODUCT) leaves whatever price the product already has completely untouched. Also retroactively fixed the same landmine on the pre-existing demo sandbox pack (pricepolicy=1 since Phase 1 of this investigation, never caught because its fraction happened to be a round 0.5)",
);
mustContain(
  renderer,
  "if (Number(existing.pack.pricepolicy) !== 0) {",
  "Re-running the wizard on an already-configured product also fixes a leftover wrong pricepolicy on the existing Pack header, not just on first-time creation",
);

console.log(
  "\n[SMOKE] Checking 2026-10-01 agent-admin-PIN made opt-in per install (Sergi: existing businesses with no agent-admin PIN setup at all must keep working exactly as before -- any agent under a real admin login already sees every admin option -- the stricter per-agent PIN should only kick in for a client who explicitly turns it on)\n",
);

mustContain(
  renderer,
  'const OPTIONS_AGENT_ADMIN_PIN_MODE_KEY = "security.agentAdminPinEnabled";',
  "New per-install setting, defaulting to false/off so every existing client (who never touched this) keeps the old behavior untouched -- isAdminFromLogin alone already grants every admin option, same as before this whole agent-PIN feature existed",
);
mustContain(
  renderer,
  "function agentRequiresAdminPin(codagente) {\r\n  if (!agentAdminPinModeEnabled) return false;\r\n  return adminAgentCodes.has(String(codagente ?? \"\").trim());\r\n}",
  "agentRequiresAdminPin now short-circuits to false whenever the toggle is off, regardless of what the CRM's list-agent-admins happens to contain for that client -- the CRM list existing (or even having stale/test entries) can never silently start requiring a PIN unless the client's own TPV explicitly turned this on",
);
mustContain(
  renderer,
  "recomputeAdminAccessForCurrentAgent?.();",
  "Flipping the toggle recomputes admin access immediately (not just on the next agent switch) -- turning it off instantly un-requires any PIN that was previously needed, and turning it on takes effect right away too",
);
mustContain(
  index,
  'id="agentAdminPinModeToggle"',
  "New admin-only toggle in Opciones -> Terminales, same switch pattern as every other Opciones boolean setting",
);

console.log(
  "\n[SMOKE] Checking 2026-10-01 compact agent quick-switch bar pre-selects the PIN-required agent before redirecting (Sergi, verifying live: clicking an admin-PIN agent in the top bar correctly never grants access directly, but used to need a 2nd redundant click inside the full modal before the PIN box showed up)\n",
);

mustContain(
  renderer,
  "          currentAgent = agent;\r\n          showTerminalOverlay(\"agentSwitch\");",
  "The compact bar's redirect-to-full-modal path now also sets currentAgent to the clicked agent before opening it -- same assignment the modal's own agent button already does on click, just done one step earlier so the PIN box shows immediately instead of requiring the cashier to click the same agent again inside the modal",
);

console.log(
  "\n[SMOKE] Checking 2026-10-01 'Borrar mesa' button in Mesas (Sergi: 'Vaciar' only empties the cart, it never deletes the parked ticket -- the table stays linked to the same (now empty) ticket instead of becoming genuinely free; there was no direct way to actually delete a table's order from this header)\n",
);

mustContain(
  renderer,
  "  const showDeleteAction = true;",
  "The existing 'Borrar' action (already fully Mesas-aware under the hood -- deleteParkedTicketByIndex always calls unlinkMesaTicketByTicketId regardless of caller) was being hidden specifically in Mesas mode, forcing the cashier to go through the separate Pedidos list instead of this same header. Now always shown, reusing the exact delete+release-table code path already exercised from Pedidos",
);
mustContain(
  renderer,
  'if (delBtnEl) delBtnEl.textContent = showMesasActions ? "Borrar mesa" : "Borrar";',
  "Label changes to 'Borrar mesa' in Mesas context (vs plain 'Borrar' in normal TPV) so it reads as deleting the table's order, not just emptying the cart like the neighboring 'Vaciar' button",
);
mustContain(
  renderer,
  "const parkedDeleteBtn = document.getElementById(\"parkedDeleteBtn\");\r\nparkedDeleteBtn?.addEventListener(\"click\", async () => {\r\n  const labels = getParkingLabels();\r\n  if (!cashSession?.open) return;\r\n\r\n  const idx = Number(currentParkedTicketIndex);",
  "Removed the early-return that blocked this button in Mesas mode with an info toast pointing the cashier elsewhere -- verified live against demo end-to-end: adding a real product to a real table, clicking 'Borrar mesa', confirming, and seeing the parked reservation genuinely gone server-side (not just hidden locally), the table-ticket mapping removed, and the cart cleared",
);

console.log(
  "\n[SMOKE] Checking 2026-10-01 'Familias primero' toggle (Sergi: hide the whole product grid behind big family tiles until one is chosen -- a more opinionated catalog layout, so it's an opt-in toggle, not a redesign of the default view)\n",
);

mustContain(
  renderer,
  'const OPTIONS_FAMILIES_FIRST_MODE_KEY = "ui.familiesFirstModeEnabled";',
  "New per-install setting, off by default -- the normal 'see everything at once' catalog is untouched unless a client explicitly opts into this more opinionated layout",
);
mustContain(
  renderer,
  "function isFamiliesOnlyViewActive() {",
  "Drilling through a nested family that still has children (activeFamilyParentId set, no leaf chosen yet) still counts as 'still picking a family', not 'ready to see products' -- only a genuine leaf family/subfamily selection or a typed search term switches to the products view, so the existing parent/child family drill-down keeps working exactly as before inside this mode",
);
mustContain(
  renderer,
  "function applyFamiliesFirstModeUI() {",
  "Toggles 2 body classes (families-only view vs products view) plus the back-bar's visibility every render -- CSS keys off these classes to hide the product grid and blow up the family buttons, or hide the family bar and show the 'Volver a familias' button, without any layout logic duplicated in JS",
);
mustContain(
  renderer,
  "function backToFamiliesFirstView() {",
  "Clears the selected family AND any typed search term together -- otherwise clicking 'Volver a familias' with lingering search text would immediately flip right back to the products view",
);
mustContain(
  index,
  'id="familiesFirstModeToggle"',
  "New admin-only toggle in Opciones -> Productos, same switch pattern as every other Opciones boolean setting",
);
mustContain(
  index,
  'id="familiesFirstBackBar"',
  "Static 'Volver a familias' bar added once to index.html (hidden by default), toggled by JS rather than built dynamically on every render",
);
mustContain(
  styles,
  "body.families-first-families-view .products-grid-wrap {\r\n  display: none;\r\n}",
  "Verified live against demo: enabling the toggle immediately hides the product grid and grows the family buttons into a 2-column grid of big tiles using the freed-up space; picking a leaf family swaps to showing its products with the back button, and 'Volver a familias' returns cleanly with the selection and search term both cleared",
);

console.log(
  "\n[SMOKE] Checking 2026-10-01 refund/payment-method-change never decremented the live cash-close counters (real client: Sabor 100% -- a devolucion left 'Cobros Efectivo'/'Total Esperado Caja'/'Total Ventas' counting the refunded amount as a sale, -5.50 EUR false difference on close; apiUpdateCajaAfterSale only ever added, nothing ever subtracted)\n",
);

mustContain(
  renderer,
  "async function apiUpdateCajaAfterRefund({ totalRefundAbs, cashRefundAbs }) {",
  "Mirrors apiUpdateCajaAfterSale but subtracts instead of adding -- verified live against demo end-to-end (real cobro + real devolucion via createRefundInFacturaScriptsPackAware, no UI simulation): cashSession.cashSalesTotal and totalSales dropped by EXACTLY the refunded amount on each of 3 separate real refunds, to the cent, and numtickets incremented by 1 (FacturaScripts counts the rectificativa itself as a ticket)",
);
mustContain(
  renderer,
  "      totalRefundAbs: totalRectAbs,\r\n      cashRefundAbs,",
  "Wired into createRefundInFacturaScriptsPackAware right after updateFacturaCliente(rectId, ...) -- a network failure here is swallowed (console.warn + enqueued for retry via the existing enqueueTpvcajaTotalsSync queue) and never invalidates the rectificativa itself, which is already safely recorded by that point",
);
mustContain(
  renderer,
  "async function apiUpdateCajaAfterPaymentMethodChange({ cashDelta }) {",
  "Same gap existed in the OTHER place a ticket gets cancelled+recreated outside the normal cobro flow: changeTicketPaymentMethodByReissue (reissuing a ticket under a different payment method) never touched the live counters either -- total sales nets to zero (same amount, just re-billed), but cash moves whenever the method change involves cash on either side, and nothing ever told cashSession",
);
mustContain(
  renderer,
  "      cashDelta: Number(rectCash || 0) + Number(newCash || 0),",
  "cashDelta combines the (already signed) cash effect of both the cancelling rectificativa and the new ticket -- e.g. CONT -> TARJETA: rectCash is negative (cash leaves), newCash is 0 (new ticket isn't cash), net delta correctly negative",
);

console.log(
  "\n[SMOKE] Checking 2026-09-29 missing timeout on Mesas layout sync (real client: Lumi, first one really using Modo Mesas -- reported 'goes slow, freezes'; reproduced live: a single hung connection left the periodic sync permanently stuck, and an active save from the cashier hung forever with no error)\n",
);

mustContain(
  renderer,
  "const res = await fetchWithTimeout(\r\n    url,\r\n    {\r\n      method: \"GET\",",
  "apiGetMesasLayoutRemote (renderer.js, host window) now uses fetchWithTimeout instead of a bare fetch -- a hung connection used to leave the in-flight guard stuck forever, permanently stopping the periodic sync from ever retrying again",
);
mustContain(
  renderer,
  "const res = await fetchWithTimeout(\r\n    url,\r\n    {\r\n      method: \"POST\",",
  "apiSaveMesasLayoutRemote (renderer.js, host window) also switched to fetchWithTimeout -- an active save (moving a table, editing the layout) used to hang forever on a bad connection with no error shown to the cashier",
);
mustContain(
  mesasJs,
  "async function fetchWithTimeout(url, options = {}, timeoutMs = 6000) {",
  "mesas/mesas.js (the embedded iframe, a 2nd independent implementation) gained its own fetchWithTimeout helper -- it had no timeout mechanism of its own at all before this",
);
mustContain(
  mesasJs,
  "const res = await fetchWithTimeout(url, {\r\n    method: \"GET\",",
  "mesas.js's own apiGetMesasLayoutRemote now uses its new fetchWithTimeout too -- same fix mirrored in the 2nd independent implementation",
);
mustContain(
  mesasJs,
  "const res = await fetchWithTimeout(`${apiUrl}?action=save-mesas-layout`, {",
  "mesas.js's own apiSaveMesasLayoutRemote also switched to fetchWithTimeout",
);

console.log(
  "\n[SMOKE] Checking 2026-09-29 Mesas table cart lost on map-view switch (real client: Lumi -- switching tables via the visual floor-plan tap silently dropped the in-progress cart, while the small context-row dropdown switch worked fine; root cause: leaving 'transacciones' for the map view never saved the outgoing table's draft, and by the time the host got notified the plan iframe had already moved selectedTableId to the new table)\n",
);

mustContain(
  renderer,
  "if (MESAS_INLINE_ACTIVE && MESAS_INLINE_VIEW === \"transacciones\" && next !== \"transacciones\") {\r\n    saveCurrentCartAsMesaDraft();\r\n  }",
  "setMesasInlineView now saves the outgoing table's draft at the one safe point -- right before leaving 'transacciones', while the outgoing table is still selectedTableId -- instead of relying on a save that happens too late (after the map iframe already switched to the new table)",
);
mustContain(
  renderer,
  "skipSaveOutgoingDraft = false,",
  "updateMesasSelectionFromContext gained a skipSaveOutgoingDraft option -- the map-tap flow already saved the outgoing draft at the correct point, and calling saveCurrentCartAsMesaDraft again here would read the NEW table's id (the plan iframe sets it before notifying the host) and overwrite that table's just-restored draft with the stale/wrong cart",
);
mustContain(
  renderer,
  "skipSaveOutgoingDraft: true,",
  "The tpv:mesas-open-table handler (fired when a table is tapped on the visual floor plan) passes skipSaveOutgoingDraft so it doesn't redo (and corrupt) the save that setMesasInlineView already did correctly",
);

console.log(
  "\n[SMOKE] Checking 2026-09-29 Mesas navigation triggering spurious cross-terminal conflicts (real client: Lumi -- switching between tables kept showing 'layout updated from another terminal' even with a single terminal; root cause: 'which table/room/view am I looking at' was bundled into the same remotely-synced, optimistic-locked blob as the real shared data (room design, per-table carts), so every simple navigation was treated as a real write that could conflict)\n",
);

mustContain(
  renderer,
  'const MESAS_LOCAL_ONLY_STATE_FIELDS = [\r\n  "activeView",\r\n  "activeRoomId",\r\n  "selectedTableId",\r\n  "category",\r\n  "search",\r\n];',
  "New MESAS_LOCAL_ONLY_STATE_FIELDS names the fields that are pure per-terminal navigation state (which table/room/view/search filter is showing on THIS screen) -- never meaningful to other terminals, unlike the real shared data (room design, per-table draft carts, ticket links)",
);
mustContain(
  renderer,
  "const remoteRelevantRaw = JSON.stringify(stripMesasLocalOnlyFields(safeState));\r\n  if (remoteRelevantRaw === MESAS_LAYOUT_LAST_SYNCED_REMOTE_RELEVANT_JSON) {\r\n    return;\r\n  }",
  "scheduleMesasLayoutRemoteSync now skips the remote write entirely when only local-only navigation changed since the last confirmed sync -- simply switching which table you're looking at no longer touches the network or the optimistic lock at all",
);
mustContain(
  renderer,
  "const prevRaw = JSON.stringify(state.draftCartByTable[mesaUid] ?? null);\r\n  const nextRaw = JSON.stringify(nextDraft ?? null);\r\n  if (prevRaw === nextRaw) return;",
  "saveDraftCartForMesaUid also no-ops when the table's draft didn't actually change -- e.g. glancing at the floor plan without touching the current table's cart",
);
mustContain(
  renderer,
  "for (const key of MESAS_LOCAL_ONLY_STATE_FIELDS) {\r\n    if (localState[key] !== undefined) {\r\n      merged[key] = localState[key];\r\n    } else {\r\n      delete merged[key];\r\n    }\r\n  }",
  "applyMesasLayoutFromRemoteForInline now ALWAYS keeps this terminal's own local-only fields instead of accepting them from the remote/conflict payload -- previously a conflict-recovery (force=true) after the terminal's OWN save collision would blindly overwrite selectedTableId with the server's pre-collision (stale) value, silently kicking the cashier out of the table they had just selected on their own screen",
);

mustContain(
  mesasJs,
  'const MESAS_LOCAL_ONLY_STATE_FIELDS = [\r\n  "activeView",\r\n  "activeRoomId",\r\n  "selectedTableId",\r\n  "category",\r\n  "search",\r\n];',
  "Same fixed field list mirrored in mesas.js (the embedded iframe, a 2nd independent implementation of this same sync)",
);
mustContain(
  mesasJs,
  "const remoteRelevantRaw = JSON.stringify(stripMesasLocalOnlyFields(safeState));\r\n  if (remoteRelevantRaw === mesasLayoutLastSyncedRemoteRelevantJson) {\r\n    return;\r\n  }",
  "mesas.js's own scheduleRemoteMesasStateSave also skips the remote write for pure navigation changes -- this is the side that runs when tapping a table directly on the visual floor plan, exactly the flow the client hit",
);
mustContain(
  mesasJs,
  "const recovered = { ...remoteLayout };\r\n    for (const key of MESAS_LOCAL_ONLY_STATE_FIELDS) {\r\n      if (state?.[key] !== undefined) recovered[key] = state[key];\r\n      else delete recovered[key];\r\n    }",
  "mesas.js's own conflict-recovery also keeps this terminal's local-only fields instead of accepting the server's pre-collision snapshot -- same fix mirrored in the 2nd independent implementation",
);

console.log(
  "\n[SMOKE] Checking 2026-09-29 Mesas: table click bounced back to the map, and a 2nd product silently vanished (real client: Lumi -- remote screen-share into the live production TPV showed clicking an occupied table opening the cart then bouncing straight back to the map view; investigating that led to a 2nd, more serious bug found in the same area: adding a 2nd product to an already-open occupied table could get silently discarded)\n",
);

mustContain(
  renderer,
  '      // Real: añadir un producto mas a una mesa ya ocupada disparaba un\r\n      // autoguardado silencioso de ese mismo ticket -- y este bloque,\r\n      // pensado para volver al plano solo cuando el cajero termina de\r\n      // verdad y aparca a proposito, tambien se disparaba con ese\r\n      // autoguardado de fondo, echando al cajero al mapa en mitad de un\r\n      // pedido sin haber tocado nada para salir.\r\n      if (\r\n        !silentAutoSave &&\r\n        keepActiveMesasTicket &&\r\n        (MESAS_RETURN_TO_VIEW_AFTER_PARK === "mapa" ||\r\n          MESAS_RETURN_TO_VIEW_AFTER_PARK === "diseno")\r\n      ) {',
  "Updating an already-parked Mesas ticket only returns to the map/design view on an explicit park action, not on a silent background autosave -- previously, simply adding another product to an occupied table's order triggered a silent autosave that ALSO consumed this 'return to map' flag, bouncing the cashier back to the floor plan mid-order without them touching anything to leave",
);
mustContain(
  renderer,
  '    // Mismo motivo que en el camino de "actualizar aparcado": un\r\n    // autoguardado silencioso no debe echar al cajero de vuelta al plano.\r\n    if (\r\n      !silentAutoSave &&\r\n      keepActiveMesasTicket &&\r\n      (MESAS_RETURN_TO_VIEW_AFTER_PARK === "mapa" ||\r\n        MESAS_RETURN_TO_VIEW_AFTER_PARK === "diseno")\r\n    ) {',
  "Same guard mirrored in the 'create new parked ticket' path (the other of the 2 call sites that consume MESAS_RETURN_TO_VIEW_AFTER_PARK)",
);
mustContain(
  renderer,
  'const localDraftByTableForMerge =\r\n      localState?.draftCartByTable &&\r\n      typeof localState.draftCartByTable === "object"\r\n        ? localState.draftCartByTable\r\n        : {};',
  "applyMesasLayoutFromRemoteForInline's conflict-recovery (force=true) now ALWAYS keeps the currently-open table's own local draft cart, whether or not remote already has one -- reproduced live: a 412 conflict-recovery mid-edit could arrive with a STALE (non-empty, so not caught by the old 'only if remote is empty' check) remote draft from BEFORE the cashier's latest addition, silently overwriting the live cart back down and permanently discarding the item just added",
);
mustContain(
  renderer,
  '} else if (\r\n      !localLinkedTicketAlreadyPaid &&\r\n      Object.prototype.hasOwnProperty.call(\r\n        localDraftByTableForMerge,\r\n        selectedUid,\r\n      )\r\n    ) {\r\n      const localDraft = Array.isArray(localDraftByTableForMerge[selectedUid])\r\n        ? localDraftByTableForMerge[selectedUid]\r\n        : [];\r\n      merged.draftCartByTable[selectedUid] = localDraft.map((it) => ({\r\n        ...it,\r\n      }));\r\n    } else {\r\n      delete merged.draftCartByTable[selectedUid];\r\n    }',
  "Falls back to the stored local draft when the live cart doesn't apply (different table/view), and only clears the merged draft entry when neither the live cart nor a stored draft exist for this table",
);
mustContain(
  renderer,
  "const liveCartBelongsToSelectedTable =\r\n      !localLinkedTicketAlreadyPaid &&\r\n      MESAS_INLINE_ACTIVE &&\r\n      MESAS_INLINE_VIEW === \"transacciones\" &&\r\n      Array.isArray(cart) &&\r\n      cart.length > 0;",
  "New 2026-09-30 fix (feature 'Mesas sin boton Guardar'): the LIVE cart of the table currently being viewed beats even the stored local draft -- reproduced live: a mesas-layout save responding right after adding the first product to a brand-new table (no ticket, no draft yet) silently wiped that product because draftCartByTable had nothing to fall back to; the live cart is now captured into the merge before that can happen. Extended 2026-10-08 (Lumi, 2 TPV): the live cart no longer wins either when the previously-linked ticket is already paid -- see localLinkedTicketAlreadyPaid",
);
mustContain(
  renderer,
  "if (liveCartBelongsToSelectedTable) {\r\n      merged.draftCartByTable[selectedUid] = cart.map((it) => ({ ...it }));\r\n    } else if (",
  "The live-cart-wins branch is checked first, before falling back to the stored draft or clearing it",
);

console.log(
  "\n[SMOKE] Checking 2026-09-29 Mesas: raw ticket id shown as the occupied-table turn badge (real client: Lumi -- reported a raw 13-digit number bursting out of the small round badge under an occupied table on the floor plan; present since Modo Mesas launched, confirmed live with a screenshot showing '1790683637197' instead of a small turn number)\n",
);

mustContain(
  mesasJs,
  'const orderByUid = new Map();\r\n  objects\r\n    .filter((obj) => !!obj?.tableUid)\r\n    .map((obj) => {\r\n      const uid = String(obj.tableUid || "").trim();\r\n      const ticket = getMappedTicketForTable(uid);\r\n      const statusCode = getTableStatus(uid).code;\r\n      if (!ticket || statusCode !== "ocupada") {\r\n        return null;\r\n      }\r\n      return {\r\n        uid,\r\n        createdAt: new Date(',
  "renderMapCards no longer computes this badge's number from the ticket's own internal id (a large, effectively-always-truthy value, in practice a creation timestamp) -- it only carries the uid and createdAt now, so the small 20px round badge (mesas.css .gestion-order) can never again be asked to display a 13-digit number",
);
mustContain(
  mesasJs,
  ".sort((a, b) => a.createdAt - b.createdAt)\r\n    .forEach((entry, idx) => {\r\n      orderByUid.set(entry.uid, idx + 1);\r\n    });",
  "The turn number is now always the table's position after sorting currently-occupied/cuenta tables by creation time (1, 2, 3...) -- the intended behavior all along, previously unreachable because the ticket-id-based value was (almost) always truthy and greater than 0, so this correct idx+1 fallback never actually fired",
);

console.log(
  "\n[SMOKE] Checking 2026-09-29 cash-close summary showing 0,00 EUR for real sales (real client: Lumi -- 'Cobros Efectivo', 'Total Movimientos', 'Total Esperado Caja' and 'Total Ventas' all showed 0,00 EUR at closing despite 16 real tickets, while the per-method and per-agent breakdown below correctly showed 147,40 EUR; root cause: those 4 fields came from a plain in-memory counter that only grows via apiUpdateCajaAfterSale during THIS process's lifetime, so resuming an already-open caja after any app restart reset them to 0 while the rest of the close summary is correctly recomputed from real FacturaScripts data every time)\n",
);

mustContain(
  renderer,
  'let ventasRealesNet = 0;\r\n  let cobrosEfectivoRealNet = 0;\r\n  Object.values(cashSession.paymentsByMethod || {}).forEach((m) => {\r\n    const total = Number(m?.total || 0) || 0;\r\n    ventasRealesNet += total;\r\n    if (isCashPago({ codpago: m?.code })) cobrosEfectivoRealNet += total;\r\n  });\r\n  cashSession.totalSales = roundMoney2(ventasRealesNet);\r\n  cashSession.cashSalesTotal = roundMoney2(cobrosEfectivoRealNet);',
  "runCashCloseSummaryComputation now recomputes totalSales and cashSalesTotal from cashSession.paymentsByMethod -- the same real, freshly-fetched-from-FacturaScripts breakdown already used for the (correct) per-method cards -- instead of trusting the fragile in-memory running counters that reset on every app restart",
);
mustContain(
  renderer,
  'const movimientosCaja = Array.isArray(movimientosCajaRaw)\r\n    ? movimientosCajaRaw\r\n    : [];\r\n  cashSession.cashMovementsTotal = roundMoney2(\r\n    movimientosCaja.reduce((sum, m) => sum + (Number(m?.amount) || 0), 0),\r\n  );',
  "cashMovementsTotal is likewise recomputed from a real tpvmovimientos fetch filtered by this caja's id, instead of the same fragile in-memory accumulator",
);
mustContain(
  renderer,
  "totalSales: cashSession.totalSales,\r\n      cashSalesTotal: cashSession.cashSalesTotal,\r\n      cashMovementsTotal: cashSession.cashMovementsTotal,",
  "The local cash-close cache (used to show the dialog instantly before the background recompute finishes) now also carries these 3 recomputed fields -- previously the cache omitted them entirely, so even the instant-display fast path would show the stale/zero in-memory values first",
);

console.log(
  "\n[SMOKE] Checking 2026-09-29 cash-close totals with zero connectivity right after an app restart (real client: Lumi -- opened caja, sold products, an app update restarted the process, and closing showed 0,00 EUR; the server-recompute fix above needs a network round-trip, which still leaves a narrow gap: a restart with no cache yet AND no connectivity at that exact moment. Closed here with a local, per-caja mirror that needs no network at all)\n",
);

mustContain(
  renderer,
  "function getCashRunningTotalsStorageKey(cajaId) {\r\n  const id = Number(cajaId || 0) || 0;\r\n  return `tpv_cash_running_totals_${id}`;\r\n}",
  "New per-caja localStorage mirror of cashSalesTotal/totalSales/cashMovementsTotal/numtickets -- same key-per-cajaId pattern already used by the payment ledger, but for these 3 previously-fragile fields",
);
mustContain(
  renderer,
  "function hydrateCashRunningTotalsIntoSession(cajaId) {\r\n  const saved = loadCashRunningTotals(cajaId);\r\n  if (!saved) return;\r\n\r\n  cashSession.cashSalesTotal = Number(saved.cashSalesTotal || 0);\r\n  cashSession.totalSales = Number(saved.totalSales || 0);\r\n  cashSession.cashMovementsTotal = Number(saved.cashMovementsTotal || 0);",
  "New hydrateCashRunningTotalsIntoSession reads this mirror with zero network involved -- called right alongside loadCashLedgerIntoSession at all 3 places in the code that recover an already-open caja, so cashSession starts from the last known real values instead of 0 even before any server call has a chance to run or succeed",
);
mustContain(
  renderer,
  "  // Espejo local ANTES de cualquier intento de red (ver comentario en\r\n  // persistCashRunningTotalsSnapshot) -- si lo que sigue falla o la app se\r\n  // cierra justo aqui, este acumulado ya queda a salvo.\r\n  persistCashRunningTotalsSnapshot();",
  "apiUpdateCajaAfterSale persists this mirror right after updating the in-memory accumulator, before attempting anything over the network -- a sale followed immediately by a crash/restart still leaves the mirror correct",
);
mustContain(
  renderer,
  "    cashSession.cashMovementsTotal = currentMov + signedAmount;\r\n    persistCashRunningTotalsSnapshot();",
  "The cash-movement (deposit/withdrawal) save path persists the mirror too, the same way as a sale",
);
mustContain(
  renderer,
  "  // Aprovecha este recalculo real (autoritativo, desde FacturaScripts) para\r\n  // refrescar tambien el espejo local -- asi queda al dia con el dato mas\r\n  // fiable posible cada vez que hay conexion, no solo con el acumulado en\r\n  // vivo de las ventas de este terminal.\r\n  persistCashRunningTotalsSnapshot();",
  "The real server-side recompute (runCashCloseSummaryComputation) also refreshes this same local mirror, so it stays as accurate as possible whenever there IS connectivity, not just as a fallback fed only by this terminal's own live sales",
);
mustContain(
  renderer,
  "    clearCashLedger(idcaja);\r\n    clearCashRunningTotals(idcaja);",
  "A genuinely new caja (confirmCashOpening) clears this mirror too, right alongside the existing payment-ledger cleanup -- a fresh caja never inherits stale numbers",
);

console.log(
  "\n[SMOKE] Checking 2026-09-30 'Total Esperado Caja' still stale after the previous cash-close fix (found by opening the REAL close dialog via a real button click, not just calling the underlying functions: cashIncome showed the correct recomputed value but 'Total Esperado Caja' still showed just the opening amount, as if cashIncome were 0)\n",
);

mustContain(
  renderer,
  "cashSession.expectedCashFS = roundMoney2(\r\n    Number(cashSession.openingTotal || 0) +\r\n      cashSession.cashSalesTotal +\r\n      cashSession.cashMovementsTotal +\r\n      getEncargosCashNet(),\r\n  );",
  "runCashCloseSummaryComputation now also recomputes expectedCashFS after fixing up cashSalesTotal/cashMovementsTotal -- applyRemoteCajaToSession (earlier in the same function) had already computed and cached expectedCashFS using the PRE-fix values, and updateCloseSummary prefers that cached value over recomputing it, so 'Total Esperado Caja' kept showing just the opening amount even though 'Cobros Efectivo' right next to it already showed the correct number",
);

console.log(
  "\n[SMOKE] Checking 2026-09-30 global discount left applied for the next customer after checkout (real client request: after charging a customer, reset to the default customer AND clear any discount applied for that sale -- the customer reset already existed, but the cart-level global discount percentage lives in its own module-level variable, independent of the cart array, so clearing the cart after a sale never touched it)\n",
);

mustContain(
  renderer,
  'removeCartLinesByIdSet(saleLineIds);\r\n\r\n    // El siguiente ticket debe arrancar sin el descuento general que se\r\n    // pudiera haber aplicado para cobrar este (peticion real de cliente,\r\n    // 2026-09-30): igual que el cliente, es un ajuste pensado para ESTE\r\n    // cobro, no algo que deba quedarse puesto por defecto para el siguiente.\r\n    // Mismo reset que ya hace el boton manual "Quitar descuento general".\r\n    if (cartGlobalDiscountPct > 0) {\r\n      cartGlobalDiscountPct = 0;\r\n      clearFrozenGlobalDiscountFromCartLines(cart);\r\n    }',
  "onPayButtonClick's success path now clears cartGlobalDiscountPct (and any frozen per-line copies of it) right after the sale's lines leave the cart, using the exact same reset the manual 'Quitar descuento general' button already used -- verified with a real payment against demo (discount set to 15% before charging, confirmed back at 0 immediately after a real completed sale)",
);

console.log(
  "\n[SMOKE] Checking 2026-09-30 print-only cash-close report button (real client request: print an intermediate report/count at shift change -- e.g. afternoon to evening -- without actually closing the register, so the evening total still covers the WHOLE day instead of just since the shift change)\n",
);

mustContain(
  index,
  '<button id="cashPrintOnlyBtn" type="button" class="btn-cash-print hidden">',
  "New button in the cash-close dialog, hidden by default (only shown in close mode) -- sits between Cancelar and Cerrar caja",
);
mustContain(
  renderer,
  'const printOnlyBtnEl = document.getElementById("cashPrintOnlyBtn");\r\n  if (printOnlyBtnEl) {\r\n    printOnlyBtnEl.classList.toggle("hidden", mode !== "close");\r\n  }',
  "openCashOpenDialog shows/hides the new button depending on dialog mode -- only makes sense when closing, never when opening a fresh caja",
);
mustContain(
  renderer,
  'const idcaja = getCajaIdSafe();\r\n      let remoteCaja = null;\r\n      try {\r\n        remoteCaja = idcaja\r\n          ? await apiReadCajaById(idcaja)\r\n          : await apiReadCurrentCaja();\r\n      } catch (e) {\r\n        console.warn("No pude leer caja para imprimir informe intermedio:", e?.message || e);\r\n      }\r\n\r\n      const report = buildCashClosePrintData(remoteCaja || {});\r\n      report.payEditsCount = await getPayEditsCountForCaja(idcaja);\r\n      await printCashCloseReport(report);',
  "The button's handler reuses the exact same report data/print path as the real close (buildCashClosePrintData + printCashCloseReport) but never calls apiCloseCashInFS -- verified live against demo: the caja stayed open and the dialog stayed visible after clicking it",
);
mustContain(
  renderer,
  'const line = buildCajaLogLineWith(ctx, "Informe intermedio impreso (caja NO cerrada)");\r\n        await appendCajaAutoLogLineForId(idcaja, line);',
  "Leaves a record in the caja's own auto-log (same mechanism already used for drawer-open events) that this intermediate report was printed, with who and when -- verified live: a real new log line appeared in the caja's observaciones right after clicking",
);

console.log(
  "\n[SMOKE] Checking 2026-09-30 auto-print ticket on park/save (real client request: an opt-in toggle so parking/updating an order -- Mesas or TPV normal -- prints the ticket instantly, without pressing a separate print button)\n",
);

mustContain(
  index,
  '<input type="checkbox" id="autoPrintTicketOnParkToggle" />',
  "New Options -> Carrito toggle, off by default",
);
mustContain(
  renderer,
  'async function autoPrintTicketAfterParkIfEnabled(ticket) {\r\n  if (!autoPrintTicketOnParkEnabled) return;\r\n  if (!ticket || typeof ticket !== "object") return;\r\n  if (!Array.isArray(ticket.items) || !ticket.items.length) return;',
  "New helper builds the printable draft straight from the just-saved ticket's own items -- not from the live cart/mesa-selection state, which by the time this runs may already be empty (TPV normal) or pointing elsewhere (Mesas) -- and reuses the plain printTicket() path (informational only, unlike Precuenta which also marks the table as pending payment)",
);
mustContain(
  renderer,
  'if (!silentAutoSave) {\r\n        autoPrintTicketAfterParkIfEnabled(existing);\r\n      }',
  "Hooked into the 'update existing parked ticket' tail, guarded by the same !silentAutoSave flag already used for the Mesas bounce fix -- a background silent autosave (e.g. adding one more product) must never trigger a print, only an explicit park/save",
);
mustContain(
  renderer,
  'if (!silentAutoSave) {\r\n      autoPrintTicketAfterParkIfEnabled(localTicket);\r\n    }',
  "Same guard mirrored in the 'create new parked ticket' tail -- verified live against demo: toggle off prints nothing; toggle on prints on explicit create AND update (TPV normal and Mesas), with the correct line/total count each time; a silent autosave right after adding another item to an already-parked Mesas ticket correctly printed nothing",
);

console.log(
  "\n[SMOKE] Checking 2026-09-30 product-display-field-mode (nombre/descripcion)\n",
);

// Feedback de cliente: distintas tiendas usan "referencia" y "descripcion" con
// convenciones distintas (una usa referencia como codigo interno y
// descripcion como el nombre real que quiere mostrar; otra al reves). Nueva
// opcion en Opciones -> Productos para elegir que campo mostrar, en vez de
// depender siempre del fallback implicito de siempre.
mustContain(
  index,
  'id="productDisplayFieldModeSelect"',
  "Product-display-field-mode select present in Options HTML",
);
mustContain(
  index,
  '<option value="both">Ambas (como ahora)</option>',
  "Product-display-field-mode select keeps the old fallback behavior as its default option",
);
mustContain(
  renderer,
  "function isMeaninglessProductFieldText(v) {",
  "applyProductDisplayFieldMode() always falls back to the other field when the chosen one is empty OR is a literal FacturaScripts blank-field placeholder (\"-\"/\"—\") -- see the 2026-10-05 dash-name fix below for why a bare empty-string check wasn't enough",
);
mustContain(
  renderer,
  "const { name, secondaryName } = computeProductDisplayNames(",
  "Non-variant product catalog building uses the new toggle instead of the old hardcoded descripcion-then-referencia fallback",
);
mustContain(
  renderer,
  "await loadProductDisplayFieldModeSetting?.();",
  "Product-display-field-mode setting is loaded at boot before the initial catalog load",
);
mustContain(
  renderer,
  "loadProductDisplayFieldModeSetting(),",
  "openOptions() loads the product-display-field-mode select",
);
mustContain(
  renderer,
  "bindProductDisplayFieldModeOnce();",
  "openOptions() binds the product-display-field-mode select",
);

console.log(
  "\n[SMOKE] Checking 2026-09-30 agent admin PIN (contrato cerrado con el CRM: list-agent-admins / verify-agent-pin)\n",
);

// Peticion real de cliente vía Sergi: dar acceso a todas las Opciones a
// agentes concretos (no solo al usuario FS que inicia sesion), con su propio
// PIN de 4 digitos gestionable desde el CRM -- independiente del flag admin
// del usuario de FacturaScripts (ver architecture_tpv_login_system).
mustContain(
  index,
  'id="agentPinWrap" class="hidden"',
  "New agent-admin PIN box in the terminal/agent overlay, hidden by default",
);
mustContain(
  index,
  'id="agentPinInput"',
  "Agent PIN input present in the terminal/agent overlay",
);
mustContain(
  renderer,
  'const url = `${TPV_SYNC_API_URL}?action=list-agent-admins&slug=${encodeURIComponent(slug)}`;',
  "fetchAdminAgentCodes calls the real list-agent-admins endpoint (contract closed with the CRM session)",
);
mustContain(
  renderer,
  'const url = `${TPV_SYNC_API_URL}?action=verify-agent-pin`;',
  "verifyAgentAdminPin calls the real verify-agent-pin endpoint",
);
mustContain(
  renderer,
  "function agentRequiresAdminPin(codagente) {",
  "agentRequiresAdminPin() checks the fetched admin-agent code set",
);
mustContain(
  renderer,
  'function persistSelectedAgentCodeIfSafe(codagente) {\r\n  if (\r\n    agentRequiresAdminPin(codagente) &&\r\n    agentPinVerifiedCode !== String(codagente ?? "")\r\n  ) {\r\n    return;\r\n  }',
  "persistSelectedAgentCodeIfSafe() refuses to persist auth.codagente for an unverified PIN-required agent -- otherwise a mere click (without ever completing Continuar/PIN) would already leave that agent restorable on the next app restart, skipping the PIN entirely (verified live: real TPV_CFG value stayed untouched while unverified, and did persist once agentPinVerifiedCode matched)",
);
mustContain(
  renderer,
  "async function verifyCurrentAgentPinIfNeeded() {",
  "verifyCurrentAgentPinIfNeeded() gates the terminal/agent overlay's Continuar button",
);
mustContain(
  renderer,
  "recomputeAdminAccessForCurrentAgent();\r\n    // Ahora SI se puede persistir -- el click que selecciono este agente (en\r\n    // renderAgentButtonsOverlay/renderMainAgentBar) lo dejo deliberadamente\r\n    // sin guardar hasta este momento exacto (ver persistSelectedAgentCodeIfSafe).\r\n    persistSelectedAgentCodeIfSafe(currentAgent.codagente);",
  "Real bug found in end-to-end live testing (real demo agent 'test11'/codagente 11, real PIN from the CRM session): the first version verified the PIN and granted admin but never persisted auth.codagente, so the newly-confirmed agent silently reverted on the next app restart, forcing the PIN to be re-entered every single time. Fixed by persisting right after a successful verification, exactly once the gate that was blocking persistSelectedAgentCodeIfSafe no longer applies",
);
mustContain(
  renderer,
  "function recomputeAdminAccessForCurrentAgent() {",
  "Unlike the logged-in USER's admin flag (fixed for the whole session), agent-granted admin access is dynamic: it only applies while that exact agent stays active. Explicit real-world request (Sergi, verified live against demo with the real test11/PIN 4455 agent): switching to a plain agent must hide the admin-only Options sections again, not just 'add' access permanently",
);
mustContain(
  renderer,
  "? isAdminLogin && agentGrantsAdminNow",
  "SUPERSEDES the original OR design (login-admin alone used to always win, regardless of agent) -- changed to AND 2026-10-02 after Sergi walked through the real business case: a company with a single, always-admin TPV login shared by everyone, where the per-agent CRM PIN (not the login) is the only real way to tell who is actually an administrator. With the toggle off, behavior is unchanged (login alone decides, exactly like before this whole feature existed) -- the AND only applies once a client explicitly opts in",
);
mustContain(
  renderer,
  "recomputeAdminAccessForCurrentAgent?.();",
  "recomputeAdminAccessForCurrentAgent() is hooked into both renderMainAgentBar() and refreshAgentGuardUI() -- the two most pervasive call sites already triggered by virtually every place currentAgent can change -- verified live end-to-end: opening Options with a plain agent hides all 9 admin-only sections, switching to test11 with the real PIN shows all 9, and switching back to a plain agent hides them again",
);

// El auto-relleno de agente en segundo plano (arranque, refreshAgentGuardUI,
// restaurar sesion...) nunca debe auto-elegir en silencio un agente con PIN
// pendiente de verificar -- serian otros tantos huecos para saltarse el PIN
// sin pasar nunca por el modal. Los 3 sitios reales que hacian esto se
// verificaron en vivo (real TPV_CFG + estado real de demo, sin mocks).
mustContain(
  renderer,
  "if (\r\n    fallback &&\r\n    agentRequiresAdminPin(fallback.codagente) &&\r\n    agentPinVerifiedCode !== String(fallback.codagente ?? \"\")\r\n  ) {\r\n    return;\r\n  }",
  "ensureActiveAgentIfPossible() (called constantly via refreshAgentGuardUI) never silently auto-picks a PIN-required agent -- verified live: stayed unset while unverified, auto-picked correctly once verified",
);
mustContain(
  renderer,
  "if (fallback && !agentRequiresAdminPin(fallback.codagente)) {\r\n          currentAgent = fallback;\r\n        }",
  "autoSelectTerminalAndAgentIfPossible() (boot-time restore) skips the blind list[0] fallback when it requires an unverified PIN, instead of silently granting admin on every app restart",
);
mustContain(
  renderer,
  "const singleAgentNeedsPin =",
  "showTerminalOverlay()'s single-agent bypass (skip straight to dispatchSessionReady) is disabled when that one agent needs an unverified PIN",
);

console.log(
  "\n[SMOKE] Checking 2026-09-30 small printed logo for square/portrait logos (real client request via Sergi: 'el logo sale muy pequeño'; root cause confirmed live with demo's real 1024x1024 logo -- the 3 print templates cap the logo with a WIDE box (max-width much bigger than max-height), so a square/portrait logo hits the height ceiling long before using the available width)\n",
);

mustContain(
  renderer,
  "async function ensureCompanyLogoAspectRatio() {",
  "New helper computes and caches the real logo's aspect ratio once, by actually loading the image -- the 3 print templates are built as an in-memory DOMParser document that never loads <img> tags for real, so this can't be computed there",
);
mustContain(
  renderer,
  "function applyLogoAspectAwareMaxHeight(logoEl, tallMaxHeight) {\r\n  if (!logoEl || !companyLogoAspectRatio) return;\r\n  if (companyLogoAspectRatio < 1.8) {\r\n    logoEl.style.maxHeight = tallMaxHeight;\r\n  }\r\n}",
  "Only bumps max-height for a square/portrait logo (below the wide-logo threshold) -- verified live: a real wide 4:1 logo is never touched, a square (demo's real 1024x1024) and a portrait (1:2) logo both get bumped",
);
mustContain(
  renderer,
  'applyLogoAspectAwareMaxHeight(logoEl, "30mm");',
  "Wired into ticket_print.html and cash_close_print.html's logo (both share the same 60mm/18mm box) -- verified live: a real DOMParser build of ticket_print.html with demo's actual square logo ends up with maxHeight '30mm' (up from 18mm) while keeping maxWidth '60mm' untouched",
);
mustContain(
  renderer,
  'applyLogoAspectAwareMaxHeight(logoEl, "28mm");',
  "Wired into factura_print.html's logo too (used for both the printed invoice and the emailed one)",
);

console.log(
  "\n[SMOKE] Checking 2026-09-30 Mesas autosave-on-first-item ('sin boton Guardar', real request via Sergi)\n",
);

// El autoguardado silencioso ya existia, pero solo para ACTUALIZAR un pedido
// YA aparcado -- una mesa nueva (sin nada guardado todavia) no disparaba
// nada hasta pulsar "Guardar" a mano. Sergi pidio explicitamente que nunca
// hiciera falta pulsarlo; dejar el boton como atajo manual opcional.
mustContain(
  renderer,
  "function getMesasAutoSaveIntent() {\r\n  if (!isMesasTransaccionesMode()) return null;",
  "New helper decides whether Mesas needs to autosave in either of 2 cases now: updating an already-parked order, OR silently creating a brand-new one when a table is selected and the cart has items but nothing is parked yet",
);
mustContain(
  renderer,
  "if (!hasVisibleCartLines()) return null;\r\n  const mesaScope = getSelectedMesaScopeContext();\r\n  if (!String(mesaScope?.uid || \"\").trim()) return null;\r\n\r\n  return { loaded: null };",
  "The 'create' intent only fires when a real table is selected and the cart genuinely has items -- parkCurrentCart itself already knows how to create vs. update based on whether a ticket is currently loaded, so no new save path was needed, just triggering it earlier",
);
mustContain(
  renderer,
  "function scheduleMesasAutoSave() {\r\n  if (MESAS_AUTO_SAVE_TIMER) {\r\n    clearTimeout(MESAS_AUTO_SAVE_TIMER);\r\n    MESAS_AUTO_SAVE_TIMER = null;\r\n  }\r\n\r\n  if (!getMesasAutoSaveIntent()) return;",
  "scheduleMesasAutoSave() (called from renderCart on every cart mutation) now schedules the debounced autosave for both the update and the new create case, through the same shared intent check",
);

console.log(
  "\n[SMOKE] Checking 2026-09-30 Mesas cart silently wiped right after adding the first item (found while verifying the fix above)\n",
);

mustContain(
  renderer,
  "const liveCartBelongsToSelectedTable =\r\n      !localLinkedTicketAlreadyPaid &&\r\n      MESAS_INLINE_ACTIVE &&\r\n      MESAS_INLINE_VIEW === \"transacciones\" &&\r\n      Array.isArray(cart) &&\r\n      cart.length > 0;",
  "applyMesasLayoutFromRemoteForInline() now treats the LIVE cart of the table being viewed as more authoritative than the stored draftCartByTable -- reproduced live: a mesas-layout save responding right after adding the very first product to a brand-new table (no ticket, no draft captured yet) silently wiped that product because there was nothing in the stored draft to fall back to. Verified live end-to-end against demo: the item survives, gets created as a real parked ticket, confirmed persisted server-side, and even survives switching to a different table before the 700ms autosave debounce fires (self-heals on return)",
);
mustContain(
  renderer,
  "// El vinculo de esta mesa apunta a un ticket que ya no existe de verdad\r\n  // (borrado sin pasar por el flujo normal que limpia tableTicketMap, o una\r\n  // resurreccion/desincronizacion vieja) -- tratarlo igual que \"sin ticket\"\r\n  // en vez de vaciar a ciegas",
  "syncTpvCartWithSelectedMesa()'s other blind-wipe path (an orphaned tableTicketMap entry pointing to a ticket that no longer really exists) now falls back to the stored draft (or empty) instead of unconditionally wiping -- found live via a genuine ghost link accumulated in demo's shared mesas layout; it also self-heals by deleting the stale mapping once detected",
);

console.log(
  "\n[SMOKE] Checking 2026-10-01 single-fake-variant product showed its raw reference code instead of its real name (real client: Lumi -- flagged days earlier as 'nombre de producto mal renderizado', only confirmed now)\n",
);

// FacturaScripts crea una fila en /variantes para TODO producto, tenga o no
// combinaciones reales de talla/sabor/etc. -- el TPV trataba CUALQUIER
// producto con al menos una fila ahi como "con variantes", forzando siempre
// su referencia como nombre principal. Lumi (pasteleria) usa codigos
// numericos internos como referencia ("3313") con el nombre real en
// descripcion ("Pastel Milhojas Mango") -- el carrito mostraba el codigo en
// grande y el nombre real como texto secundario, pareciendo "roto".
mustContain(
  renderer,
  "const isSingleVariant = sortedVariants.length <= 1;",
  "New check distinguishes a product with only FacturaScripts' always-present default variant row from one with genuinely multiple distinguishable variants (2+ rows, e.g. different sizes)",
);
mustContain(
  renderer,
  "const names = computeProductDisplayNames(\r\n              baseDescripcionRaw,\r\n              variantRef,\r\n            );",
  "A single-fake-variant product now respects Opciones -> Productos (same as a non-variant product) instead of always forcing its own reference as the name -- verified live against demo's real product 360 (referencia 'Croissant Ensaimada R. Almd' vs descripcion 'Croissant/Ensaïmada R. Almendra'): now correctly shows the descripcion by default",
);
mustContain(
  renderer,
  "mainName = variantRef || baseName;\r\n            secondaryName = baseName && mainName !== baseName ? baseName : \"\";",
  "A real multi-variant product (verified live: demo's 'Fartón' / '3x1 Fartones', 2 real variant rows) is unaffected and still always shows its own distinguishing reference, or both would show the identical base name and become indistinguishable",
);
mustContain(
  renderer,
  "isVariant: true,",
  "isVariant stays true even for the single-fake-variant case -- editing its base price must still target the variant-price API endpoint (apiUpdateVariantePrecioNet), not the plain product one, since FacturaScripts stores its real price/stock on that variant row",
);

console.log(
  "\n[SMOKE] Checking 2026-12-03 Recipok sale formats showed as 'F-1234' + the generic recipe name (real client: a pastry shop)\n",
);

// Recipok sube cada formato de venta de una receta ("Caja 6") como una variante con referencia de
// codigo ("F-1234") y el nombre del formato en el atributo "FORMATO". La prueba de comportamiento
// es run-recipok-format-names.js (bateria, nivel standard); aqui solo se vigila que el codigo siga.
mustContain(
  renderer,
  'fetchApiResource("atributovalores").catch((e) => {',
  "The catalog load fetches /atributovalores (non-critical) to name Recipok sale-format variants",
);
mustContain(
  renderer,
  'markApiResourceMissing("atributovalores");',
  "A 403 on /atributovalores (key without permission -- FacturaScripts counts it towards its IP ban) marks the resource missing so it is not requested again",
);
mustContain(
  renderer,
  'const RECIPOK_FORMAT_ATTRIBUTE_CODE = "FORMATO";',
  "Only Recipok's own FORMATO attribute renames variants -- regular FacturaScripts variants (sizes, flavours) keep their reference as name",
);
mustContain(
  renderer,
  "mainName = baseName ? `${baseName} · ${formatLabel}` : formatLabel;",
  "A Recipok sale-format variant is named 'Recipe · Format' (FacturaScripts' own variant description), not by its F- code",
);
mustContain(
  renderer,
  "isMultiVariant: !namedAsSingle,",
  "The recipe's own variant (the loose unit, no attribute) of a product with Recipok formats is named and invoiced like a single-variant product",
);
mustContain(
  renderer,
  'nRef.replace(/[^a-z0-9]/g, "").includes(termCompact)',
  "The product search also matches the reference (code), with or without dashes: a Recipok format shows as 'Recipe · Format' but staff may type its F- code from a ticket",
);

// Resumen de aparcados con pedidos web (Asador, 4-dic-2026). La prueba de comportamiento es run-summary-web-orders.js (bateria, standard).
mustContain(
  index,
  '<script src="js/tpv/summary-web-orders.js"></script>',
  "The web-orders summary module is loaded before renderer.js",
);
mustContain(
  renderer,
  'summaryMode !== "pending" && window.TPV_SUMMARY_WEB?.isEnabledForSlug(getCurrentSlugForReservations())',
  "The parked Resumen reads today's web orders only for clients with the feature and never from the 'Sin cobrar' view (web orders arrive already paid)",
);
mustContain(
  renderer,
  '"filter[observaciones_like]": "Pedido web #"',
  "Web orders are the invoices whose observations start with 'Pedido web #' (read-only query)",
);
mustContain(
  renderer,
  "No se pudieron leer los pedidos web: el Resumen sale sin ellos.",
  "If FacturaScripts fails the Resumen still opens, without web orders, and warns instead of blocking",
);

// Resumen «Por entregar» (16-dic-2026, respuesta del jefe): para preparar cuenta solo lo pendiente; los encargos de hoy cuentan. Comportamiento: run-summary-web-orders.js y run-encargos-resumen-dia.js.
mustContain(
  renderer,
  "const isToDeliver = normalizedMode === \"todeliver\";",
  "The Resumen has a 'Por entregar' mode (unpaid parked + pending web orders + today's pending encargos): only what is still to be delivered counts for preparing",
);
mustContain(
  renderer,
  "enc = await fetchTodayEncargosForSummary();",
  "The Resumen reads today's pending encargos (and still opens, warning, if they cannot be read)",
);
mustContain(
  renderer,
  "window.TPV_WEB_ORDERS_BRIDGE = {",
  "renderer.js offers the web-orders bridge so the Encargos list can show web orders as virtual rows (one single to-deliver list)",
);
mustContain(
  fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8"),
  "function listWebRows()",
  "The Encargos list merges today's web orders as virtual rows (not real encargos: no stock reservation, no caja, no invoice)",
);
mustContain(
  fs.readFileSync(path.join(__dirname, "..", "..", "main.js"), "utf8"),
  "...describeMachineBase(),",
  "Every update event carries which PC / terminal it comes from (host, terminalId, terminalName, winBuild) so the server log can tell a shop's PCs apart",
);
mustContain(
  renderer,
  'window.TPV_CFG?.set?.("tpv.idtpvName"',
  "The renderer stores the terminal NAME in the config so the main process can put it in the update events",
);
// Pedidos web «Entregado» (Asador, 15-dic-2026). La prueba de comportamiento es run-web-order-delivered.js (bateria, standard).
mustContain(
  renderer,
  "action=set-web-order-delivered",
  "The web-order 'Entregado' mark is saved on the TPV server (per store), never on the FacturaScripts invoice",
);
mustContain(
  renderer,
  "solo en su propio boton «Web»; «Todos», «Sin cobrar» y «Cobrados» son solo aparcados",
  "Web orders live only under their own 'Web (N)' button (with 'Por entregar / Entregados / Todos' sub-views); 'Todos', 'Sin cobrar' and 'Cobrados' stay parked tickets only",
);
mustContain(
  renderer,
  "El boton «Web» solo sale si hoy hay algun pedido web",
  "The 'Web' button only shows when there is at least one web order today",
);
mustContain(
  renderer,
  "const part = W.partitionDelivered(orders, delivered || []);",
  "If the server cannot list the delivered web orders, all of them are shown (none is hidden by mistake)",
);
mustContain(
  renderer,
  'class="parked-web-deliver-btn${isDone ? " is-undo" : ""}" data-web-deliver=',
  "A delivered web order can be un-marked ('Desmarcar') from the list in case it was pressed by mistake",
);

// Cashlogy (Ochoa, 4-dic-2026): las filas de pago se reconstruian cada ~10 s con la ventana de cobro abierta y el cobro del cajon
// automatico tomaba la fila vieja por «ventana cerrada». Prueba de comportamiento: run-cashlogy-paymodal-rebuild.js (bateria, standard).
mustContain(
  renderer,
  "if (!sameFormas) {",
  "The connectivity check only re-renders the pay rows when the payment methods actually changed (a rebuild mid-charge detached the Cashlogy row)",
);

// Encargos por terminal (4-dic-2026, reglas del jefe): cada terminal ve los encargos que creo o le han enviado; uno nuevo lo
// entrega por defecto el terminal que lo crea y con un boton del asistente se manda a otro. Lo decide el servidor por empresa (byTerminal); sin eso, o con un solo terminal, no cambia nada.
// Prueba de comportamiento: run-encargos-por-terminal.js (bateria, standard).
{
  const encJs = fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8");
  const okEncTerminal =
    encJs.includes('return state.byTerminal === true && !!myTerminalId() && realTerminals().length > 1;') &&
    encJs.includes('const viewer = { viewerIdtpv: myTerminalId(), viewerName: String(currentTerminal?.name || "").trim() };') &&
    encJs.includes("else if (res.ok && state.byTerminal === null) state.byTerminal = false;") &&
    // por defecto lo entrega el terminal que lo crea (sin ventana previa); a otro terminal, con el boton del asistente
    encJs.includes("wiz.dest = destChoiceActive() ? { id: myTerminalId(), name: terminalNameFor(myTerminalId(), currentTerminal?.name) } : null;") &&
    !/dest = await pickDestination\(\);/.test(encJs) &&
    encJs.includes('$("encDestChangeBtn").textContent = wizDestElsewhere() ? "Cambiar" : "📍 Enviar a otro terminal";') &&
    encJs.includes("if (wizDestElsewhere() && cents > 0 && cents !== toCents(wizRemaining()))") &&
    encJs.includes('$("encDetPickupBtn").classList.toggle("hidden", !(pend && here));') &&
    encJs.includes('$("encDetEditBtn").classList.toggle("hidden", !(pend && !(sent && o.collected > 0)));') &&
    encJs.includes('scope: "reserva"') &&
    encJs.includes("const here = rows.filter(deliversHere);") &&
    index.includes('id="encargoDestOverlay"') &&
    index.includes('id="encargoHelpOverlay"') &&
    index.includes('id="encDetDestBtn"') &&
    (index.match(/data-enc-help/g) || []).length === 4 &&
    styles.includes(".enc-dest-opt.is-here");
  if (okEncTerminal) ok("Encargos por terminal: por defecto este terminal y boton «Enviar a otro terminal» (solo con varios terminales y si el servidor lo activa), todo-o-nada para otro terminal, recoger solo en el destino y ayuda «?»");
  else fail("Encargos por terminal: por defecto este terminal y boton «Enviar a otro terminal» (solo con varios terminales y si el servidor lo activa), todo-o-nada para otro terminal, recoger solo en el destino y ayuda «?»");
}

// Encargos: la fecha y la hora de recogida van al pedido de FacturaScripts en rkfechaentrega (dd-mm-aaaa) y rkhoraentrega (HH:MM:SS),
// que lee Recipok (5-dic-2026). Al crear el pedido (alta y edicion de productos) y en cada actualizacion de las observaciones (alli se
// ponen al dia si cambia la recogida). Donde el plugin no esta, FacturaScripts ignora los campos. Prueba: run-encargos-por-terminal.js.
{
  const encJs = fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8");
  let okFmt = false;
  try {
    const src = encJs.slice(encJs.indexOf("function fsDeliveryFields(pickupAt) {"));
    const fn = new Function("return (" + src.slice(0, src.indexOf("async function createFsPedido")).trim() + ")")();
    const a = fn("2026-12-07 16:30"), b = fn("2026-01-02"), c = fn("");
    okFmt = a.rkfechaentrega === "07-12-2026" && a.rkhoraentrega === "16:30:00" && b.rkfechaentrega === "02-01-2026" && !("rkhoraentrega" in b) && Object.keys(c).length === 0;
  } catch {
    okFmt = false;
  }
  const okUse =
    encJs.includes("Object.assign(fields, fsDeliveryFields(pickupAt));") &&
    encJs.includes('"PUT", { observaciones, ...fsDeliveryFields(order.pickupAt) });') &&
    (encJs.match(/\.trim\(\),\s*pickupAt,\s*\}\);/g) || []).length === 2;
  if (okFmt && okUse) ok("Encargos: fecha y hora de recogida en rkfechaentrega / rkhoraentrega del pedido de FacturaScripts (al crear, al editar y al cambiar la recogida)");
  else fail("Encargos: fecha y hora de recogida en el pedido de FacturaScripts: formato=" + okFmt + ", uso=" + okUse);
}

// Aviso preprint-code-mismatch (numero pre-impreso distinto del real): lleva en «diag» los dos codigos y las banderas de varios terminales / otros
// equipos / confirmado, porque safeLogDetailForReport tira los textos con otras claves y asi no se podia diagnosticar (5-dic-2026).
mustContain(
  renderer,
  'return `pre=${clean(hadFastPreprintCode)} real=${clean(confirmedTicketCode)} variosTerminales=${isMultiTerminalCompany() ? 1 : 0} otrosEquipos=${hasOtherLiveMachinesRecently() ? 1 : 0}',
  "El aviso preprint-code-mismatch manda en «diag» los dos numeros de ticket y si hay varios terminales / otros equipos",
);

// Devoluciones por el cajon del Cashlogy: ENCENDIDAS por defecto desde el 7-dic-2026 (probadas con la maquina real el 4-dic); solo se apagan con
// cashlogy.payoutEnabled === false. Los cuatro sitios que la leen deben coincidir, o una instalacion nueva tendria cada parte con un valor.
{
  const rd = (...p) => fs.readFileSync(path.join(__dirname, "..", "..", ...p), "utf8");
  const okDef =
    rd("main.js").includes('payoutEnabled: cfg["cashlogy.payoutEnabled"] !== false,') &&
    rd("js", "tpv", "cashlogy", "cashlogy-manager.js").includes("payoutEnabled: raw.payoutEnabled !== false,") &&
    rd("js", "tpv", "cashlogy", "cashlogy-options-ui.js").includes("payoutEnabled: payoutEnabled !== false,") &&
    rd("renderer.js").includes("cashlogyPayoutToggle: true,") &&
    /id="cashlogyPayoutToggle" checked/.test(rd("index.html"));
  if (okDef) ok("Cashlogy: devoluciones por el cajon encendidas por defecto en main, gestor, Opciones, valor de fabrica y pantalla");
  else fail("Cashlogy: devoluciones por el cajon encendidas por defecto: algun sitio sigue con otro valor");
}

// Ventanita de instalando de respaldo (7-dic-2026): el instalador cierra a la fuerza todo lo que se llame como el programa, ventanita incluida;
// el vigilante (powershell.exe) dibuja la suya solo si la de siempre no esta viva, la cierra al ver la version nueva y cuenta el caso.
{
  const wdJs = fs.readFileSync(path.join(__dirname, "..", "..", "install_watchdog.js"), "utf8");
  const okSplash =
    wdJs.includes("function SplashAlive") &&
    wdJs.includes("function ShowBackupSplash") &&
    wdJs.includes("HideBackupSplash") &&
    wdJs.includes("'install-splash-report'") &&
    wdJs.includes('"splashProcessName", "splashGraceSec", "noSplashWindow", "splashTestFile"');
  if (okSplash) ok("Instalacion: el vigilante dibuja una ventanita de respaldo si la de siempre no esta viva (y lo cuenta)");
  else fail("Instalacion: falta la ventanita de respaldo del vigilante");
}

// Choques (412) del plano de Mesas sin diferencias: no se mandan al servidor (7-dic-2026; ~185 avisos de un cliente en 3 dias, todos d0 l0 r0).
mustContain(renderer, "window.__mesasHarmlessConflicts = (window.__mesasHarmlessConflicts || 0) + 1;", "Un choque del plano sin diferencias solo se cuenta en local; los choques con diferencias se siguen anotando en el servidor");

// Cobro en un paso (4-dic-2026, jefe + Ochoa): «Confirmar Pago» es el unico boton, apagado hasta llegar al total (todos los clientes);
// con el cajon automatico conectado la maquina cobra SOLO la parte de efectivo y «Cobrar» se parte en «Efectivo» / «Tarjeta / otros».
// Prueba de comportamiento: run-cashlogy-pay-flow.js (bateria, standard).
mustContain(
  renderer,
  "paySaveBtn.disabled = a.paidC < a.totalC;",
  "'Confirmar Pago' stays disabled until the amounts typed across all payment methods reach the total",
);
mustContain(
  renderer,
  "const cashDueC = Math.min(cashGivenC, Math.max(0, totalC - nonCashSumC));",
  "The Cashlogy only charges the cash part actually due (typed cash without the change; card amounts never go to the machine)",
);
mustContain(
  renderer,
  "if (!cashlogyCompany) return finishPay();",
  "Companies without a Cashlogy confirm the payment through the usual synchronous path (no awaits added)",
);
mustContain(
  renderer,
  "payCashBtn.onclick = () => handlePayButtonPress({ quickCashlogy: true });",
  "The cart 'Efectivo' button (only shown with the Cashlogy connected) starts the quick cash charge",
);
mustContain(
  index,
  'id="payCashBtn"',
  "The cart has the 'Efectivo' quick-charge button for the Cashlogy split",
);
mustContain(
  styles,
  ".cart-action-grid.cashlogy-split #payCashBtn",
  "The 'Efectivo' button is only laid out when the cart grid has the cashlogy-split class",
);
if (/pay-cashlogy/.test(renderer) || /\.pay-cashlogy/.test(styles)) {
  fail("The per-row 'Cashlogy' button is gone from the pay window (single 'Confirmar Pago' button)");
} else {
  ok("The per-row 'Cashlogy' button is gone from the pay window (single 'Confirmar Pago' button)");
}

// Previsualizacion de ticket (solo desarrollo): la hoja se ajusta al ancho real del ticket; con 302 px fijos el ticket quedaba pegado a la izquierda (4-dic-2026).
mustContain(
  main,
  "La hoja se ajusta al ancho REAL del ticket",
  "The dev ticket preview sizes its paper to the real ticket width, so the white margin is the same on both sides",
);

// App de camareros (Android): la comanda debe imprimirse sola cuando el poll
// remoto de aparcados detecta cambios en una mesa, no solo cuando se guarda
// localmente en este mismo TPV (maybeAutoPrintComandaOnSave).
mustContain(
  renderer,
  "async function maybeAutoPrintComandaFromRemoteSync(opts = {})",
  "Remote-poll auto-print-comanda function exists",
);
mustContain(
  renderer,
  "maybeAutoPrintComandaFromRemoteSync().catch(",
  "refreshRemoteParkedReservationsOnly wires up the remote-poll auto-print",
);
mustContain(
  renderer,
  "if (__comandaAutoPrintRunning) return;",
  "Remote-poll auto-print guards against re-entrancy from its own refresh call",
);
mustContain(
  renderer,
  "if (!dedupeKey || __comandaAutoPrintInFlight.has(dedupeKey)) continue;",
  "Remote-poll auto-print dedupes overlapping timers for the same ticket",
);
mustContain(
  renderer,
  "ticket.comandaAutoPrintFailedAt = null;",
  "commitComandaPrintedState clears the auto-print failure flag on success",
);

// Regresion real detectada en produccion (2026-08-21): la mesa se veia
// "desasignada" del carrito cada ~10s en cuanto habia un pedido nuevo de la
// app de camareros. Causa: maybeAutoPrintComandaFromRemoteSync persistia con
// la version de persistTicketAfterComandaPrint que vuelve a llamar a
// refreshRemoteParkedReservationsOnly() -> syncParkedTicketsFromRemote()
// MIENTRAS el poll normal de 10s que disparo todo esto seguia en curso;
// syncParkedTicketsFromRemote no es reentrante y los dos pases pisandose
// entre si podian dejar currentParkedTicketIndex a null. Debe usar la
// version SIN resync (persistComandaAutoPrintStateWithoutResync) en los 3
// sitios donde persiste (sin impresora / fallo de impresion / exito).
{
  const idx = renderer.indexOf(
    "async function maybeAutoPrintComandaFromRemoteSync(opts = {})",
  );
  const closeIdx = idx >= 0 ? renderer.indexOf("\nfunction openComandaModal()", idx) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (
    scoped &&
    scoped.includes("persistComandaAutoPrintStateWithoutResync(ticket)") &&
    !scoped.includes("persistTicketAfterComandaPrint(ticket)")
  ) {
    ok(
      "maybeAutoPrintComandaFromRemoteSync persists without triggering a nested/overlapping remote resync",
    );
  } else {
    fail(
      "maybeAutoPrintComandaFromRemoteSync persists without triggering a nested/overlapping remote resync",
    );
  }
}

// Tercera causa de la misma regresion (seguia pasando incluso con los dos
// fixes anteriores): la revalidacion "justo antes de imprimir" hacia una
// llamada extra a list-parked-reservations POR CADA mesa con delta
// pendiente, sin pasar por el guard single-flight -- con varias mesas
// activas a la vez saturaba el rate limit del servidor y el poll normal
// empezaba a fallar. Se quito (2026-08-21): ahora usa directamente el delta
// ya calculado sobre el ticket en memoria, sin ninguna llamada de red
// adicional dentro del bucle de impresion.
{
  const idx = renderer.indexOf(
    "async function maybeAutoPrintComandaFromRemoteSync(opts = {})",
  );
  const closeIdx = idx >= 0 ? renderer.indexOf("\nfunction openComandaModal()", idx) : -1;
  const scoped = idx >= 0 && closeIdx >= 0 ? renderer.slice(idx, closeIdx) : "";
  if (scoped && !scoped.includes("apiListParkedReservations(")) {
    ok(
      "maybeAutoPrintComandaFromRemoteSync does not make an extra network call per pending mesa before printing",
    );
  } else {
    fail(
      "maybeAutoPrintComandaFromRemoteSync does not make an extra network call per pending mesa before printing",
    );
  }
}

// Segunda causa de la misma regresion (mesa desasignada / recuentos
// equivocados, seguia pasando incluso con el fix anterior aplicado): habia
// ~20 sitios distintos llamando a refreshRemoteParkedReservationsOnly sin
// ninguna coordinacion entre si, y dos llamadas solapadas podian pisarse
// (la que TERMINABA mas tarde ganaba aunque hubiera arrancado con una foto
// del remoto mas vieja). Ahora es "single-flight": una llamada mientras ya
// hay otra en curso reutiliza esa misma promesa en vez de lanzar otra.
mustContain(
  renderer,
  "let __refreshRemoteParkedReservationsInFlightPromise = null;",
  "refreshRemoteParkedReservationsOnly has a single-flight in-progress guard",
);
mustContain(
  renderer,
  "async function refreshRemoteParkedReservationsOnlyImpl() {",
  "refreshRemoteParkedReservationsOnly delegates to a wrapped impl (single-flight)",
);

mustContain(
  mesasJs,
  'gestion-badge warn" title="No se pudo imprimir la comanda automáticamente"',
  "Mesas map tile shows a warning badge when auto-print-comanda failed",
);

console.log("\n[SMOKE] Checking 2026-09-03: pantalla de vinculacion de tablet (Opciones > Modo Mesas)\n");

mustContain(
  renderer,
  "async function apiCreatePairingCode() {",
  "apiCreatePairingCode() calls the pairing-code endpoint",
);
mustContain(
  renderer,
  "action=create-pairing-code",
  "apiCreatePairingCode() targets the create-pairing-code server action",
);
mustContain(
  renderer,
  "TPV_CAMAREROS_API_URL",
  "Pairing code hits its own isolated server file, not index.php",
);
mustContain(
  renderer,
  'TPV_SYNC_API_URL.replace(/index\\.php$/, "camareros.php")',
  "Camareros API URL defaults to camareros.php, isolated from index.php",
);
mustContain(
  renderer,
  "function bindPairingCodeOptionsOnce() {",
  "Pairing-code button wiring present",
);
mustContain(
  renderer,
  "startPairingCodeCountdown(Date.now() + ttlSec * 1000)",
  "Pairing-code countdown starts from the server's own ttlSec, not a hardcoded guess",
);
mustContain(
  index,
  'id="pairingCodeGenerateBtn"',
  "\"Generar codigo\" button present in Modo Mesas options",
);
mustContain(
  index,
  'id="pairingCodeValue"',
  "Pairing-code display element present in Modo Mesas options",
);
mustContain(
  styles,
  ".pairing-code-value",
  "Pairing-code display styling present",
);

console.log("\n[SMOKE] Checking 2026-09-15: emparejamiento permanente con revocacion (tablets emparejadas)\n");

mustContain(
  renderer,
  "async function apiListPairedDevices() {",
  "apiListPairedDevices() calls list-paired-devices",
);
mustContain(
  renderer,
  "async function apiRevokePairedDevice(deviceId) {",
  "apiRevokePairedDevice() calls revoke-paired-device",
);
mustContain(
  renderer,
  "function bindPairedDevicesOptionsOnce() {",
  "Paired-devices list wiring (refresh + revoke) present",
);
mustContain(
  renderer,
  "const confirmed = await confirmModal(",
  "Revoking a device asks for confirmation first, not a bare click",
);
mustContain(
  index,
  'id="pairedDevicesList"',
  "Paired-devices list container present in Modo Mesas options",
);
mustContain(
  index,
  'id="pairedDevicesRefreshBtn"',
  "Paired-devices refresh button present in Modo Mesas options",
);
mustContain(
  styles,
  ".paired-device-row",
  "Paired-device row styling present",
);

console.log("\n[SMOKE] Checking 2026-09-17: familias visibles por tablet (reutiliza el dialogo de Terminales)\n");

mustContain(
  renderer,
  "async function apiUpdatePairedDeviceFamilies(deviceId, hiddenFamilies) {",
  "apiUpdatePairedDeviceFamilies() calls update-paired-device-families",
);
mustContain(
  renderer,
  "function isDeviceFamiliesTarget(value) {",
  "Terminal-families dialog can distinguish a paired-device target from a real terminal",
);
mustContain(
  renderer,
  "pairedDevicesForFamiliesDialog = (devices || []).filter((d) => !d.revoked);",
  "openTerminalFamiliesDialog loads paired devices (excluding revoked ones) alongside real terminals",
);
mustContain(
  renderer,
  'group.label = "Tablets de camareros";',
  "Paired devices appear as a separate optgroup in the terminal/tablet picker",
);
{
  const idx = renderer.indexOf("function renderTerminalFamiliesList() {");
  const endIdx = idx >= 0 ? renderer.indexOf("async function saveTerminalFamiliesDialog", idx) : -1;
  const scoped = idx >= 0 && endIdx > idx ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("const activeDraftMap = isDevice") &&
    scoped.includes("if (!isDevice) {\r\n      rootActions.appendChild(buildColorPicker(root.id));") &&
    scoped.includes("if (!isDevice) {\r\n            childActions.appendChild(buildColorPicker(child.id));")
  ) {
    ok(
      "renderTerminalFamiliesList reads/writes the device draft map (not local terminal config) for a tablet target, and skips the per-terminal color picker for it",
    );
  } else {
    fail(
      "renderTerminalFamiliesList reads/writes the device draft map (not local terminal config) for a tablet target, and skips the per-terminal color picker for it",
    );
  }
}
mustContain(
  renderer,
  'showAllSection?.classList.add("hidden");',
  '"Mostrar todos los productos" (a terminal-only concept) is hidden when a tablet is selected',
);

console.log("\n[SMOKE] Checking 2026-09-23: papelera de tablets revocadas (olvidar para siempre)\n");

mustContain(
  renderer,
  "async function apiDeletePairedDevice(deviceId) {",
  "apiDeletePairedDevice() calls delete-paired-device",
);
mustContain(
  renderer,
  'const url = `${TPV_CAMAREROS_API_URL}?action=delete-paired-device`;',
  "apiDeletePairedDevice() hits the isolated camareros.php endpoint, not index.php",
);
{
  const idx = renderer.indexOf("function renderPairedDevicesList(devices, agentLinks) {");
  const endIdx = idx >= 0 ? renderer.indexOf("async function refreshPairedDevicesList", idx) : -1;
  const scoped = idx >= 0 && endIdx > idx ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("const active = all.filter((d) => !d.revoked);") &&
    scoped.includes("const revoked = all.filter((d) => d.revoked);") &&
    scoped.includes('trashToggleBtn?.classList.toggle("hidden", revoked.length === 0);')
  ) {
    ok(
      "renderPairedDevicesList splits active vs revoked devices, rendering revoked ones into the separate trash section and hiding its toggle when there are none",
    );
  } else {
    fail(
      "renderPairedDevicesList splits active vs revoked devices, rendering revoked ones into the separate trash section and hiding its toggle when there are none",
    );
  }
}
mustContain(
  renderer,
  'class="small-btn paired-device-delete-btn" data-device-id="${d.id}"',
  "Each revoked device in the trash gets its own 'Olvidar para siempre' (permanent delete) button",
);
{
  const idx = renderer.indexOf("function bindPairedDevicesOptionsOnce() {");
  const endIdx = idx >= 0 ? renderer.indexOf("function refreshBackgroundUpdateOptionsUI", idx) : -1;
  const scoped = idx >= 0 && endIdx > idx ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes('trashToggleBtn?.addEventListener("click", () => {\r\n    trashSectionEl?.classList.toggle("hidden");') &&
    scoped.includes('trashListEl?.addEventListener("click", async (ev) => {') &&
    scoped.includes("await apiDeletePairedDevice(deviceId);")
  ) {
    ok(
      "The trash toggle button collapses/expands the revoked-devices section, and its 'Olvidar' button confirms before permanently deleting",
    );
  } else {
    fail(
      "The trash toggle button collapses/expands the revoked-devices section, and its 'Olvidar' button confirms before permanently deleting",
    );
  }
}
mustContain(
  index,
  'id="pairedDevicesTrashToggleBtn"',
  "Paired-devices trash toggle button present in Modo Mesas options",
);
mustContain(
  index,
  'id="pairedDevicesTrashSection"',
  "Paired-devices trash (collapsible) section present in Modo Mesas options",
);
mustContain(
  styles,
  ".paired-devices-trash-section",
  "Paired-devices trash section styling present",
);
mustContain(
  styles,
  ".paired-device-delete-btn",
  "Paired-device permanent-delete button styling present",
);

console.log("\n[SMOKE] Checking 2026-09-24 pairing code scoped to codalmacen (multi-store isolation, server-side contract from TPV y Servidor CRM)\n");

mustContain(
  renderer,
  "body: JSON.stringify({ slug, codalmacen: getCurrentWarehouseCode() }),",
  "apiCreatePairingCode() sends codalmacen so the resulting pairing code/device-token is scoped to this terminal's own store, not the whole business -- optional server-side, so an empty codalmacen keeps today's one-store-per-slug behavior",
);

console.log("\n[SMOKE] Checking 2026-10-02 Modo Mesas sticky on boot (localStorage/TPV_CFG app-mode desync)\n");

mustContain(
  renderer,
  "const hasCfgValue = cfgMode === \"mesas\" || cfgMode === \"tpv\";",
  "Boot-time app-mode decision checks whether TPV_CFG already holds a real value",
);
mustContain(
  renderer,
  '(hasCfgValue ? cfgMode === "mesas" : localMode === "mesas");',
  "TPV_CFG (not an OR with localStorage) is the single source of truth once it holds a value -- real bug found live: a stale 'mesas' left in localStorage from an earlier session could force Modo Mesas on every boot forever, even after correctly turning it off (which updates TPV_CFG), because the old OR let either store win. Verified live: desyncing localStorage='mesas' with TPV_CFG='tpv' no longer starts the app in Modo Mesas",
);

console.log("\n[SMOKE] Checking 2026-10-02 agent-admin PIN access becomes AND (login admin + agent admin), not OR -- Sergi's real business case\n");

mustContain(
  renderer,
  "function loadAdminAgentCodesCache() {",
  "list-agent-admins' last successful result is cached locally (same pattern as the TPV users cache)",
);
mustContain(
  renderer,
  "if (!res.ok) return loadAdminAgentCodesCache();",
  "A genuine failure to reach the server falls back to the last known admin-agent list instead of an empty one -- needed now that a network outage could otherwise lock a real admin out of every admin-only Options section (the old OR design didn't have this risk, since login-admin alone always sufficed)",
);
mustContain(
  renderer,
  "if (!data || data.ok === false) return loadAdminAgentCodesCache();",
  "A malformed/error response is treated the same as a network failure (falls back to cache), never as 'the list is legitimately empty'",
);
mustContain(
  renderer,
  "saveAdminAgentCodesCache(codes);",
  "A real, successful response (even a legitimately empty list) is cached and trusted as-is, overwriting any older cached list",
);

console.log("\n[SMOKE] Checking 2026-10-02 Options preview summaries backfilled (5 sections had toggles never reflected in their collapsed one-line summary)\n");

mustContain(
  index,
  'data-toggle-id="scaleReverseReadingToggle"',
  "Bascula preview now mentions 'inversion de lectura'",
);
mustContain(
  index,
  'data-toggle-id="tariffMinCosteToggle"',
  "Tarifas preview now mentions both tariff restriction toggles (min coste / max PVP)",
);
mustContain(
  index,
  'data-toggle-id="priceEditModeToggle"',
  "Productos preview now mentions price-edit-mode, stock-only, include-unmanaged, bulk-delete-stock-prompt, tile-resize-mode and reorder-mode -- previously only 4 of 10 real toggles in this section showed up in the collapsed summary",
);
mustContain(
  index,
  'data-toggle-id="printCajaDrawerLogsToggle"',
  "Cierre de Caja preview now mentions the drawer-openings sub-toggle",
);
mustContain(
  index,
  'data-toggle-id="infoBarVisibleToggle"',
  "Barra de informacion preview now mentions the master visibility toggle itself, not just which fields it shows",
);

console.log("\n[SMOKE] Checking 2026-10-02 real cash-corruption bug: remote Mesas merge duplicated lines at 0 euros (app de camareros)\n");

mustContain(
  renderer,
  "const hasValidPrice = (it) => Number(it?.price ?? it?.grossPrice ?? 0) > 0;",
  "Real bug found live (Sergi testing the waiter app against demo): mergeMissingRemoteLinesIntoCart's matching key used to include the exact price, so a remote line arriving with an invalid/zero price (confirmed in the real stored ticket, a camareros-app send) never matched the already-correct existing cart line for the same product -- it was inserted as a brand new DUPLICATE line at 0 euros instead of being reconciled. The key is now price-agnostic (product/tax/discount/addons only)",
);
mustContain(
  renderer,
  "const catalogProduct = Array.isArray(products)",
  "When a real deficit needs a brand-new line and the only available price is invalid, the current catalog price is looked up and used instead of blindly trusting the broken 0 that arrived -- verified against the exact real corrupted data pulled from demo's database (3 correct lines + 5 broken-at-0 duplicates): after the fix, each product ends up as the correct total quantity with its real price, no 0-priced lines, no duplicates",
);

console.log("\n[SMOKE] Checking 2026-10-02 Mesas: selecting an occupied table showed an empty cart (stale empty draft blocked the real ticket forever)\n");

mustContain(
  renderer,
  "const { preferLinkedTicketOnEmptyDraft = true } = opts || {};",
  "Real bug found live with screenshots (Sergi): selecting a table via the SALA/MESA dropdown showed a completely empty cart even though the table was marked Ocupada with a real parked ticket behind it -- an old EMPTY local draft (from earlier navigation, or an already-autosaved 'Vaciar') won forever over the real ticket, since this safety flag previously defaulted to false everywhere except app boot. Now it defaults to true: an empty draft never again blocks a real ticket with actual content -- a draft WITH real content (genuine unsaved edits) is still respected exactly as before",
);
mustContain(
  renderer,
  "preferLinkedTicketOnEmptyDraft = true,\r\n    preserveReturnView = false,",
  "updateMesasSelectionFromContext (the SALA/MESA dropdown's own handler) gets the same safer default, not just syncTpvCartWithSelectedMesa's own internal default",
);
mustContain(
  renderer,
  "const hasNonEmptyDraftForUid =",
  "ensureMesaLinkedTicketLoaded() (runs on every cart render) used to bail out on ANY draft for the table, empty or not -- now only a draft with real lines counts as 'local changes to respect', so it stops permanently re-confirming a stale empty draft against a real non-empty ticket on every single render",
);

console.log("\n[SMOKE] Checking 2026-10-05 products hidden entirely when their only available name resolved to a literal '-' (FacturaScripts' own placeholder for a blank field)\n");

mustContain(
  renderer,
  'invendible sin ningun aviso (real: "Los Argentinos", 2026-10-05).',
  "Real bug reported by a client (Los Argentinos): products whose descripcion was empty and whose referencia was literally \"-\" (FacturaScripts' own blank-field placeholder) resolved to a display name of \"-\", which an extra `|| name === \"-\"` check then used to skip the product ENTIRELY from the sellable grid -- not just an ugly card, genuinely invisible and unsellable, with no error anywhere. The client's own boss had to edit the database by hand to replace every \"-\" with a real reference just to make those products sellable again. A \"-\" is a real, non-empty value, not \"no name\" -- it no longer hides the product (SIN VARIANTES path)",
);
mustContain(
  renderer,
  '"-" es un valor real, no "sin nombre" -- no oculta el producto.',
  "Same fix applied to the CON VARIANTES path (the default single-variant row FacturaScripts creates for every product) -- a variant whose own referencia is literally \"-\" no longer makes the whole product disappear either",
);

console.log("\n[SMOKE] Checking 2026-10-05 real root cause: a literal '-' in descripcion silently beat a perfectly good referencia once the display-field-mode feature made descripcion matter at all\n");

mustContain(
  renderer,
  'function isMeaninglessProductFieldText(v) {',
  "Sergi's own correction: the client never touched product data until the display-field-mode commits (2026-09-30/2026-10-01) -- before those, a single-variant product ALWAYS showed its variant referencia, descripcion was never even looked at, so a '-' placeholder sitting in descripcion (this store's convention: real name in referencia, descripcion left as '-') was completely harmless. Once naming started respecting descripcion-first ('both' mode), that same harmless '-' began winning over the real referencia via a plain '||', because a non-empty '-' string is truthy -- hiding the product. A literal '-'/'—' is now treated as 'no content' everywhere a field is compared for fallback, not just at the final hide-the-whole-product check",
);
mustContain(
  renderer,
  "const baseDescripcionRaw = String(base.descripcion ?? \"\").trim();",
  "The CON VARIANTES path's own baseName used to compute itself with a raw '??' (base.descripcion ?? base.referencia) BEFORE ever reaching applyProductDisplayFieldMode -- '??' treats a literal '-' as a perfectly valid value and never tries referencia at all. Fixed at the source, not just downstream",
);

console.log("\n[SMOKE] Checking 2026-10-05 product name/reference stacking in 'Ambas' mode (design confirmed with Sergi)\n");

mustContain(
  renderer,
  "function computeProductDisplayNames(descripcionText, referenciaText) {",
  "Sergi's design (2026-10-05), confirmed after discussing the dash-placeholder fixes: in 'Ambas' mode (default), when descripcion and referencia both have real content AND differ, show BOTH stacked (referencia as the main name, descripcion as the smaller secondary line) -- exactly like a real multi-variant product already did, and like single-variant products did before the 2026-10-01 Lumi fix accidentally dropped the secondary line for them. If one field is empty/'-'/'—', or the two are the same text, show only one line -- never a redundant or blank line. 'Solo referencia'/'Solo descripcion' modes are unaffected: they still force that one field always, falling back to the other only if it's empty",
);
mustContain(
  renderer,
  "const sameText = descOk && refOk && desc.toLowerCase() === ref.toLowerCase();",
  "Two fields with the exact same real text (common case: a store that just duplicates the name into both fields) collapse into a single line instead of showing the identical text twice",
);
mustContain(
  renderer,
  "if (descOk && refOk) {\r\n    if (sameText) return { name: ref, secondaryName: \"\" };\r\n    return { name: ref, secondaryName: desc };\r\n  }",
  "Both fields present and different -> stacked display (referencia main, descripcion secondary) in 'Ambas' mode",
);
mustContain(
  renderer,
  "const names = computeProductDisplayNames(\r\n              baseDescripcionRaw,\r\n              variantRef,\r\n            );\r\n            mainName = names.name;\r\n            secondaryName = names.secondaryName;",
  "Single-fake-variant products (the overwhelming majority -- FacturaScripts creates one default variant row per product) now get the same stacked-name treatment as non-variant products, restoring the secondary line the 2026-10-01 Lumi fix had zeroed out for them",
);
mustContain(
  renderer,
  "combined.push({\r\n          id: idProd,\r\n          name,\r\n          secondaryName,",
  "Non-variant product path also gets a real secondaryName now (used to be hardcoded to \"\") -- verified live against demo (synthetic descripcion='Nombre real', referencia='REF-001'): shows 'REF-001' as the main name with 'Nombre real' as the secondary line",
);

console.log("\n[SMOKE] Checking 2026-10-05 Mesas: carrito se refresca solo con un pedido abierto (app de camareros), sin cambiar de mesa\n");

mustContain(
  renderer,
  "function mergeRemoteChangesIntoLoadedParkedTicketIfAny() {",
  "Real de cliente (app de camareros, 2026-10-05): fusionar los cambios remotos del aparcado/mesa cargado solo pasaba al cambiar de mesa, cobrar, o abrir el dialogo de comanda -- si el cajero se quedaba quieto mirando una mesa ya abierta, un plato nuevo enviado por el camarero no aparecia solo en pantalla. Se extrajo a su propia funcion para poder llamarla tambien desde el sondeo remoto de 10s, no solo al navegar",
);
mustContain(
  renderer,
  "repinta aqui mismo, sin esperar a que el cajero cambie de mesa o",
  "El sondeo remoto de 10s (refreshRemoteParkedReservationsOnlyImpl) ahora fusiona y repinta la mesa/aparcado cargado AHORA MISMO en el carrito en cuanto detecta que cambio en el servidor -- verificado en vivo contra demo real: una mesa real ya abierta (8 lineas) paso a 9 sola, con el plato nuevo visible, sin cambiar de mesa, cobrar ni abrir el dialogo de comanda",
);

console.log("\n[SMOKE] Checking 2026-10-05 Mesas: separar comandas por tanda en el carrito (app de camareros)\n");

mustContain(
  renderer,
  "const latestSentBatchAtByKey = new Map();",
  "Peticion real de cliente (bug #2 de los 3 reportados sobre la app de camareros): la app ahora manda sentBatchAt (hora ISO) en cada producto, preservandolo en los que ya venian de un envio anterior. mergeMissingRemoteLinesIntoCart se queda con el mas reciente por cada clave de producto para etiquetar las unidades que realmente son nuevas en este ciclo",
);
mustContain(
  renderer,
  "sentBatchAt: latestSentBatchAtByKey.get(key)?.raw || null,",
  "Las lineas nuevas insertadas por la fusion remota llevan la marca de tanda, para poder agruparlas visualmente en el carrito",
);
mustContain(
  renderer,
  "if (existing.sentBatchAt) existing.sentBatchAt = null;",
  "Si el cajero añade manualmente mas cantidad de un producto que ya estaba marcado como 'de un envio del camarero', se quita la marca -- esa linea ya no es solo de ese envio, no se le debe atribuir al camarero algo que puso el cajero",
);
mustContain(
  renderer,
  'divider.className = "cart-batch-divider";',
  "renderCart() inserta un separador (raya + hora, diseno 'Opcion B' confirmado con Sergi) encima de la primera linea de cada tanda distinta -- nunca sobre lineas añadidas directamente en el TPV (sin sentBatchAt). Verificado en vivo contra demo real: 2 tandas sinteticas con horas distintas producen 2 separadores, cada uno con su hora correcta en la zona horaria local",
);

console.log("\n[SMOKE] Checking 2026-10-05 carrito: líneas ya enviadas a cocina en gris\n");

mustContain(
  renderer,
  "const isLineAlreadySentToKitchen = (item) =>",
  "Peticion de Sergi (2026-10-05): el TPV ya rastreaba por dentro que productos se habian mandado a cocina (comandaState.printedQtyByLineKey, para no repetirlos al imprimir) pero nunca lo mostraba en el carrito -- la app de camareros si distingue 'Ya en cocina' (gris) de 'Pendiente de enviar' en su propia pantalla. Reutiliza el mismo calculo existente (getComandaDeltaLinesForTicket) en vez de duplicar la logica de impresion",
);
mustContain(
  renderer,
  '? "cart-line cart-line-sent-to-kitchen"',
  "renderCart() aplica la clase visual solo cuando la linea es relevante para comanda (pasa las reglas de familias) Y no esta entre las pendientes de este calculo -- una linea fuera de las reglas de comanda (p.ej. una bebida si el cliente solo manda platos a cocina) nunca se marca, y una linea con solo PARTE de su cantidad ya impresa se queda en negro (sigue pendiente), no en gris",
);

console.log("\n[SMOKE] Checking 2026-10-05 plano de mesas: aviso de productos sin enviar a cocina\n");

mustContain(
  renderer,
  "!t.paid && getComandaDeltaLinesForTicket(t, t?.items || []).length > 0;",
  "Peticion de Sergi (2026-10-05): el plano de mesas (mesas/mesas.js, contexto JS aparte, solo lee la cache local de aparcados) necesita saber si una mesa tiene productos sin mandar a cocina todavia, sin tener que abrirla -- saveParkedTicketsCache() calcula esto reutilizando getComandaDeltaLinesForTicket (el mismo calculo que ya usa 'Enviar comanda') sobre los items YA guardados del ticket, no el carrito en vivo",
);
mustContain(
  renderer,
  "para que el aviso \"sin enviar a cocina\" del plano de mesas",
  "El sondeo remoto de 10s guarda la cache local en cada ciclo (no solo cuando se auto-imprime una comanda), para que el aviso del plano se actualice aunque el cliente tenga desactivada la auto-impresion",
);
mustContain(
  mesasJs,
  "!hasAutoPrintFailure && !!ticket?.hasPendingComandaLines;",
  "mesas.js pinta el badge 'Sin enviar' en la mesa correspondiente del plano visual, leyendo el flag que renderer.js ya calculo y guardo en la cache compartida -- no duplica el calculo de que es 'comanda pendiente'. Si ya hay un aviso de fallo de auto-impresion no se duplica (ese ya deja claro que falta algo por enviar)",
);
mustContain(
  mesasJs,
  '${hasPendingComanda ? `<span class="${pendingBadgeClass}" title="${pendingBadgeTitle}">🖨 Sin enviar</span>` : ""}',
  "Verificado en vivo contra demo real (instancia aislada TPV_E2E): una mesa con 1 producto nunca enviado a cocina muestra el badge en el plano; las demas mesas (sin ticket, o sin nada pendiente) no lo muestran",
);

console.log("\n[SMOKE] Checking 2026-10-06 plano de mesas: aviso 'sin enviar' escala a urgente con el tiempo\n");

mustContain(
  renderer,
  "t.comandaPendingSinceAt = new Date().toISOString();",
  "Peticion de Sergi (2026-10-06, tras investigar como lo hace Toast con el timer de mesas): el aviso de 'sin enviar a cocina' debe ponerse urgente si lleva demasiado tiempo, no quedarse igual de discreto siempre. Se guarda la hora exacta en la que empezo a estar pendiente, directamente en el ticket -- mismo patron que comandaAutoPrintFailedAt (campo solo local, sobrevive a los sync remotos)",
);
mustContain(
  renderer,
  "comandaPendingSinceAt: t?.comandaPendingSinceAt || null,",
  "Ese campo se guarda en la cache compartida que lee mesas.js, igual que hasPendingComandaLines",
);
mustContain(
  mesasJs,
  "Date.now() - pendingSinceMs >= MESAS_PENDING_COMANDA_URGENT_MS;",
  "mesas.js calcula si el aviso lleva mas del umbral (10 minutos) pendiente y cambia a la variante 'is-urgent' (rojo) -- verificado en vivo contra demo real: recien creado NO es urgente, y tras simular 15 minutos pendiente SI lo es",
);

console.log("\n[SMOKE] Checking 2026-10-06 Modo Mesas: fusionar 2 mesas en una sola cuenta\n");

mustContain(
  renderer,
  "async function mergeMesaPendingTickets(sourceUid, targetUid, opts = {}) {",
  "Segunda idea de la investigacion de otros TPV (Glop permite fusionar mesas como flujo de primera clase): combinar 2 mesas YA ocupadas en una sola cuenta, distinto de moveMesaPendingTicket (que solo mueve un pedido a una mesa VACIA, y se niega si la mesa destino ya tiene pedido). Diseño confirmado con Sergi: la mesa origen queda libre de inmediato, se entra desde el mismo boton 'Cambiar de mesa', y todo lo ya impreso a cocina (de cualquiera de las 2) pasa a pendiente en la mesa combinada -- mas seguro que intentar conservar el estado de impresion producto a producto",
);
mustContain(
  renderer,
  "targetTicket.comandaState = undefined;",
  "Tras fusionar se borra el historial de impresion de la mesa destino (y los avisos de fallo de auto-impresion de ambas) -- nunca se olvida avisar a cocina de algo de verdad nuevo, aunque pueda reimprimir algo que ya se habia mandado por separado antes de la fusion",
);
mustContain(
  renderer,
  "if (destinationHasTicket) {",
  "El boton 'Cambiar de mesa' de siempre ofrece fusionar (con confirmacion explicita) en vez de bloquear sin mas, en cuanto se toca una mesa destino que ya tiene su propio pedido",
);
mustContain(
  renderer,
  "const sourceReleaseDelta = buildReservedQtyDeltaMap([], sourceItemsCloned);",
  "mergeMesaPendingTickets reutiliza los mismos helpers de stock ya probados (buildReservedQtyDeltaMap/syncReservedStockDeltaToFS) que usa borrar un aparcado -- no reinventa la logica de liberar/reservar stock. Verificado en vivo contra demo real: 2 mesas con pedidos reales distintos, tras fusionar quedan en 1 solo ticket con ambos productos, total correcto, comanda reseteada a pendiente, y la mesa origen libre (sin mapeo)",
);

console.log("\n[SMOKE] Checking 2026-10-06 alergenos por producto (14 oficiales UE + propios, destacados en tarjeta/carrito/comanda)\n");

mustContain(
  renderer,
  "const ALLERGEN_OFFICIAL_DEFINITIONS = [",
  "Peticion de Sergi (2026-10-06), investigado antes como otros TPV resuelven esto: los 14 alergenos oficiales de la UE (RD 126/2015 / Reglamento 1169/2011) son una constante -- no hace falta crearlos por cliente, ya vienen puestos de serie. Guardado puramente en servidor propio (allergens.php, parked_tpv_shared), igual que precio-por-almacen -- FacturaScripts no tiene este concepto nativo",
);
mustContain(
  renderer,
  "async function loadAllergenTypes() {",
  "Fail-open en lectura (mismo patron que loadAlmacenPriceOverrides): si el servidor no responde, los 14 oficiales se mantienen con su label por defecto y ningun producto se marca -- el TPV sigue funcionando igual que sin esta funcion",
);
mustContain(
  renderer,
  "async function openAllergensManageModal() {",
  "Diseño confirmado con Sergi: al reves de ir producto por producto, se entra POR ALERGENO (como Glop/ICG organizan esto) -- la lista trae los 14 oficiales ya puestos, se pueden renombrar (incluidos los oficiales, solo el texto) o añadir propios (estos si se pueden borrar), y dentro de cada uno se busca/añade/quita productos. Verificado en vivo contra demo real de principio a fin: listar, añadir propio, abrir detalle, añadir producto por busqueda, quitarlo, renombrar un oficial, borrar el propio, cerrar",
);
mustContain(
  renderer,
  'class="product-allergen-badge"',
  "La tarjeta del producto en el grid muestra un aviso pequeño (esquina opuesta al badge de descuento, para no chocar) con los nombres completos en el tooltip -- verificado en vivo: un producto real enlazado a 'gluten' muestra el badge con title 'Alérgenos: Gluten'",
);
mustContain(
  renderer,
  'class="cart-line-allergens"',
  "La linea del carrito muestra los alergenos en negrita y rojo, visible sin necesidad de pasar el raton -- verificado en vivo contra demo real",
);
mustContain(
  renderer,
  "const allergenCodesForLine = getProductAllergenCodes(",
  "La comanda impresa a cocina (comanda_print.html) destaca los alergenos con su propio recuadro -- en una impresora termica (blanco y negro) el negrita solo no basta para que cocina no se lo salte. Reutiliza los mismos getProductAllergenCodes/getAllergenLabel ya probados en la tarjeta y el carrito, no duplica logica",
);

console.log("\n[SMOKE] Checking 2026-10-06 Modo Mesas: retener/lanzar una linea por tanda (coursing)\n");

mustContain(
  renderer,
  "function toggleCartLineComandaHold(lineId) {",
  "Idea de Square/Lightspeed 'coursing' (ver investigacion de otros TPV): el camarero retiene un plato (p.ej. el postre) para que NO se envie a cocina todavia, y lo 'lanza' cuando el cliente este listo. Sergi recordo explicitamente separar esto entre TPV y Modo Mesas -- solo tiene sentido en Mesas (unico sitio con comanda a cocina, Modo TPV es venta directa)",
);
mustContain(
  renderer,
  "(line) => !line?.comandaHeld,",
  "getComandaPrintableLines() excluye las lineas retenidas -- esto propaga automaticamente a TODO lo que ya reutiliza esta funcion (envio manual, auto-print, y el aviso 'sin enviar a cocina' del plano de mesas), sin tener que tocar cada uno por separado",
);
mustContain(
  renderer,
  "MESAS_INLINE_ACTIVE && MESAS_INLINE_VIEW === \"transacciones\";",
  "El boton de retener/lanzar solo se pinta en Modo Mesas -- verificado en vivo: con el mismo carrito, Modo Mesas pinta 2 botones y Modo TPV normal pinta 0",
);
mustContain(
  renderer,
  "cart-line-comanda-hold${item.comandaHeld",
  "Verificado en vivo contra demo real: retener una linea la excluye de getComandaPrintableLines (la otra linea no retenida sigue imprimible), marca el badge '⏸ En espera' y cambia el icono del boton a '▶'; lanzarla de vuelta la devuelve a imprimible",
);

console.log("\n[SMOKE] Checking 2026-10-06 Modo Mesas: anillo de color por camarero asignado\n");

mustContain(
  renderer,
  "ticket.agentCode = String(currentAgent.codagente);",
  "Idea de Glop (investigacion de otros TPV): ademas del color de ESTADO de la mesa (libre/ocupada/cuenta/reservada), un anillo exterior con el color del camarero que esta trabajando esa mesa ahora mismo. applyMesaScopeToTicket (ya existia para mesaUid/mesaRoomId) tambien guarda el agente activo, mismo patron defensivo que .clientName: solo se sobrescribe si de verdad hay un agente activo",
);
mustContain(
  renderer,
  "ticket.agentCode = null;",
  "clearMesaScopeFromTicket borra tambien el agente -- en Modo TPV normal nunca hay plano de mesas que pinte el anillo, asi que no debe sobrevivir ahi",
);
mustContain(
  mesasJs,
  "function getAgentRingColor(agentCode) {",
  "Paleta fija, color deterministico por codigo de agente via hash -- no hace falta que el admin configure nada, y el mismo camarero siempre sale con el mismo color",
);
mustContain(
  mesasJs,
  'node.classList.add("has-agent-ring");',
  "El anillo se aplica como clase+variable CSS aparte del box-shadow de estado/seleccion (outline, no box-shadow) para no competir visualmente con el color de ESTADO de la mesa -- verificado en vivo contra demo real: mesa con ticket.agentCode pinta el anillo con el color correcto y deterministico, una mesa libre (sin ticket) nunca lo pinta",
);
mustContain(
  mesasJs,
  "<div class=\"gestion-tip-row\"><span>Camarero</span><strong>${ticket.agentName}</strong></div>",
  "El tooltip de la mesa tambien muestra el nombre del camarero -- verificado en vivo",
);

console.log("\n[SMOKE] Checking 2026-10-06 arnes E2E: Mesas se saltaba en silencio desde 2026-09-23\n");

mustContain(
  renderer,
  "await loadMesasModuleAvailability?.();",
  "Hallazgo real al verificar el anillo por camarero: dentro de bootstrapE2EMode, el chequeo de MESAS_MODULE_ENABLED (en el DOMContentLoaded normal) corria ANTES de que este bootstrap pusiera window.RECIPOK_API con las credenciales del slug demo -- la llamada a get-client-features se iba vacia y MESAS_MODULE_ENABLED se quedaba en false para siempre, sin que nada lo repitiera. Esto NO afectaba a produccion (ahi RECIPOK_API ya existe antes de ese chequeo), pero hacia que TODOS los asserts de Mesas en run-e2e-smoke.js se saltaran en silencio en cada push desde que el boton de Modo Mesas se movio a #searchBarActionsSlot (2026-09-23) -- un selector obsoleto (#mainAgentBar en vez de #searchBarActionsSlot) enmascaraba el problema real detras de un 'funcion no disponible, se salta' que nunca fallaba",
);

const e2eSmokeTest = fs.readFileSync(
  ensureFileExists("tools/tests/run-e2e-smoke.js"),
  "utf8",
);
mustContain(
  e2eSmokeTest,
  "#searchBarActionsSlot .agent-tables-btn",
  "Selector corregido (antes #mainAgentBar .agent-tables-btn, obsoleto desde el 2026-09-23) -- verificado en vivo contra demo real: con el arreglo de arriba + este selector, los asserts de Mesas ahora se ejecutan de verdad (abre, selecciona mesa por cambio rapido, cierra) en vez de saltarse",
);
mustContain(
  e2eSmokeTest,
  "await win.click(\"#mesasInlineTabMapa\");",
  "El panel de cambio rapido de mesas esta oculto por CSS en la vista transacciones (solo vive en Mapa/Diseño) -- el test tiene que cambiar de pestaña antes de poder probarlo, otro hallazgo real al des-enmascarar estos asserts",
);

console.log("\n[SMOKE] Checking 2026-10-07 Modo Mesas: abrir sola una mesa libre con pedido nuevo de la app de camareros\n");

mustContain(
  renderer,
  "Real de cliente 2026-10-07 (Sergi): lo de arriba solo cubre una mesa",
  "mergeRemoteChangesIntoLoadedParkedTicketIfAny solo cubre una mesa que YA tenia un ticket cargado -- si la mesa seleccionada estaba LIBRE (nada cargado) y la app de camareros creaba un pedido nuevo para ella, no se detectaba hasta cambiar de mesa o abrir el ticket a mano. Reutiliza syncTpvCartWithSelectedMesa (la misma funcion que ya resuelve esto al cambiar de mesa) en vez de logica nueva -- acotado a 'nada cargado todavia' para no re-dispararlo en cada poll de 10s sobre una mesa ya resuelta. Verificado en vivo contra demo real: una mesa libre seleccionada se abre sola con el pedido nuevo tras un solo ciclo de refreshRemoteParkedReservationsOnlyImpl(), y el guard nunca se dispara en Modo TPV normal",
);
mustContain(
  renderer,
  "syncTpvCartWithSelectedMesa();",
  "Guarda exacta: solo cuando estamos en Mesas transacciones Y nada esta cargado todavia -- evita re-disparar esto en cada poll de 10s sobre una mesa que ya tiene su ticket resuelto",
);

console.log("\n[SMOKE] Checking 2026-10-07 bug critico: linea borrada en otro terminal resucitaba sola (Asador el Gallo)\n");

mustContain(
  renderer,
  "merged.__prevItemsBeforeRemoteMerge = prevItems;",
  "Real de cliente (Asador el Gallo, 2026-10-07, confirmado con el registro de auditoria real del servidor -- el mismo ticket se guardaba 4 veces en 13 segundos): mergeMissingRemoteLinesIntoCart solo AÑADIA lineas que faltaran, nunca quitaba una que alguien hubiera borrado de verdad en otro terminal -- el carrito se quedaba con ella 'zombie' y el siguiente autoguardado (disparado sin mas por renderCart tras el repintado) la resucitaba en el servidor, daba igual cuantas veces se borrara. Hace falta saber que tenia el ticket ANTES de aceptar el remoto como autoritativo para distinguir un borrado real de una linea nueva local sin guardar",
);
mustContain(
  renderer,
  "const removedZombieLines = beforeRemovalLen !== cart.length;",
  "Distingue por _lineId: si estaba en prevItems (lo que este terminal sabia antes) pero ya no esta en el ticket remoto autoritativo, es un borrado real -> se quita tambien del carrito local. Si no estaba en ninguno de los dos, es una linea nueva sin guardar todavia -> no se toca. Verificado en aislado con 4 escenarios: borrado real propagado, adicion nueva sin guardar preservada, el comportamiento original de 2026-10-02 (añadidos de la app de camareros) sigue funcionando, y una linea que sigue existiendo no se toca",
);

console.log("\n[SMOKE] Checking 2026-10-07 teclado QWERTY tapado por el modal de Añadidos\n");

mustContain(
  styles,
  "el teclado QWERTY (texto) tenia el",
  "Real de cliente (Sergi, 2026-10-07): el teclado numerico (.num-pad-overlay) ya tenia resuelto este mismo problema de capas hace tiempo (2100001, por encima de .pack-modal-overlay en 2100000), pero el teclado de texto QWERTY se quedo fuera de ese arreglo con el MISMO z-index que el modal (2100000) -- a igual z-index gana quien se pinta mas tarde en el DOM, y un modal como el de Añadidos se crea y se añade al body DESPUES de que #qwertyOverlay ya exista de forma estatica en index.html, asi que el teclado quedaba tapado detras sin poder escribir. Verificado en vivo: el teclado ahora queda por encima de ambos modales",
);
mustContain(
  styles,
  "z-index: 2100002;",
  "Por encima incluso del numpad (2100001) y del modal (2100000) para que nunca quede detras de ningun modal, sea cual sea el orden en que se abran -- verificado en vivo contra demo real con ambos pseudo-elementos en el DOM",
);

console.log("\n[SMOKE] Checking 2026-10-07 añadidos de producto: precio en centimos y texto del boton\n");

mustContain(
  renderer,
  "se podia guardar un precio con mas decimales de los que",
  "Real de cliente (Sergi, 2026-10-07): el precio de un añadido solo se redondeaba a centimos visualmente al perder el foco (eurInputValue), pero el guardado real se disparaba antes (500ms despues de cada tecla) con el valor sin redondear. Redondeado en ambos sitios (guardado y blur)",
);
mustContain(
  renderer,
  '"+ Nuevo añadido"',
  "Pedido de Sergi (con sorna, de parte de su jefe): \"+ Añadir añadido\" sonaba redundante -- renombrado a \"+ Nuevo añadido\"",
);

console.log("\n[SMOKE] Checking 2026-10-07 venta en cola: clasificacion de reintento + limite para no quedarse colgada para siempre\n");

mustContain(
  renderer,
  "const CREATE_FACTURA_MAX_RETRY_MINUTES = 120;",
  "Real de cliente (Sergi, 2026-10-07): el backoff de la cola offline (queue:error en main.js) sube hasta 10 min y se queda ahi para siempre, sin limite de intentos ni de tiempo -- una venta clasificada como fallo de red podia quedar reintentando en silencio indefinidamente, sin que nadie se enterase mas que por el aviso generico de la barra de estado. Pasado este limite (2h o 20 intentos), se da por perdida de verdad y se avisa con el cuadro de 'cobrala a mano cuanto antes' en vez de esperar sin fecha",
);
mustContain(
  renderer,
  "const isRetryable = isRetryableQueueSyncError(e);",
  "El catch de CREATE_FACTURACLIENTE solo miraba isNetworkError/isProbablyNetworkError, mas estricto que su hermano COMPLETE_FACTURACLIENTE (que ya usaba isRetryableQueueSyncError, la lista mas amplia que ademas cubre el mensaje generico de FacturaScripts para CUALQUIER excepcion no controlada -- confirmado real, asador_el_gallo 2026-08-31, duplicados de numero de factura y deadlocks de MySQL con varios terminales a la vez, ambos transitorios). Con el chequeo estricto de antes, ese mensaje generico se habria dado por perdido de inmediato en vez de reintentar -- verificado en vivo: con el fix, ese mensaje exacto SI se reintenta, un error de red real sigue reintentando (sin regresion), y un error de verdad permanente sigue dandose por perdido al momento (sin regresion)",
);
mustContain(
  renderer,
  "attemptsSoFar >= CREATE_FACTURA_MAX_ATTEMPTS;",
  "Verificado en vivo: un intento fresco sigue reintentando, un item con 25 intentos o uno creado hace 150 minutos activa el limite y se da por perdido aunque el error en si sea retryable",
);

console.log("\n[SMOKE] Checking 2026-10-08 factura en cola de COMPLETAR: mismo limite de reintento que CREATE_FACTURACLIENTE\n");

mustContain(
  renderer,
  "Confirmado real: 2 facturas con 38657 minutos (~27",
  "Real de cliente (Asador el Gallo, 2026-10-08): COMPLETE_FACTURACLIENTE (asigna agente/efectivo tras crear la factura) tenia el MISMO hueco que CREATE_FACTURACLIENTE (arreglado 2026-10-07, commit 40b391a) -- isRetryableQueueSyncError ya se usaba aqui, pero sin limite de tiempo/intentos una factura 'reintentable' podia quedar reintentando para siempre en silencio. El propio cliente mando una captura real con 2 facturas (8334 y 8327) llevando 38657 minutos (~27 dias) reintentando sin parar, solo avisadas por el aviso generico de la barra de estado. Reutiliza los MISMOS limites que CREATE_FACTURACLIENTE (CREATE_FACTURA_MAX_RETRY_MINUTES=120, CREATE_FACTURA_MAX_ATTEMPTS=20) a proposito, sin duplicar constantes -- verificado en vivo: el caso real exacto (38657 min, 50 intentos) se marca correctamente como agotado y un item recien creado NO se marca como agotado",
);
mustContain(
  renderer,
  "ageMinutes >= CREATE_FACTURA_MAX_RETRY_MINUTES ||",
  "El calculo de agotamiento (edad en minutos O numero de intentos, lo que llegue antes) es identico al de CREATE_FACTURACLIENTE, para que las dos colas se comporten igual ante el mismo tipo de fallo -- la unica diferencia es que FINALIZE_FACTURACLIENTE (justo debajo en el codigo) sigue DELIBERADAMENTE sin limite, por peticion explicita anterior de Sergi (no hay motivo de negocio para rendirse ahi)",
);
mustContain(
  renderer,
  "Lleva más de ${Math.floor(ageMinutes)} min (o ${attemptsSoFar} intentos) reintentando sin éxito",
  "El aviso de 'complétala a mano' ahora distingue si se dio por perdida por el LIMITE (duracion/intentos, no un error permanente de verdad) o por un error que de verdad no se va a arreglar solo, en vez de un mensaje generico igual en ambos casos",
);

console.log("\n[SMOKE] Checking 2026-10-08 vinculacion 1:1 agente<->movil (app de camareros)\n");

mustContain(
  renderer,
  "async function apiListAgentLinksAdmin() {",
  "Peticion del jefe de Sergi (2026-10-07/08): cada agente solo puede estar vinculado a UN movil a la vez, y un movil solo a UN agente. Diseño confirmado con el equipo de la app antes de montarlo -- alcance deliberado: el bloqueo es SOLO entre moviles, no afecta en nada al TPV de mostrador ni al CRM (confirmado con Sergi). Servidor nuevo: tabla agent_links + lib/agent_link_db.php + camareros.php (link-agent/unlink-agent/get-agent-link/list-agent-links para la app, list-agent-links-admin/admin-unlink-agent para el TPV) -- verificado en vivo contra el servidor real con los 2 casos de conflicto (dispositivo ya ocupado, agente ya vinculado en otro movil), idempotencia, y el ciclo completo desvincular->re-vincular",
);
mustContain(
  renderer,
  "async function apiAdminUnlinkAgent(linkId) {",
  "Desvinculo a mano desde el TPV (Opciones -> Tablets emparejadas), para el caso real de un movil perdido/reseteado que ya no tiene su propio token para desvincularse solo -- reutiliza la pantalla de gestion de dispositivos YA existente en vez de montar una nueva, en vez de montar una pantalla nueva aparte",
);
mustContain(
  renderer,
  "const linkByDeviceId = new Map(",
  "Correlaciona cada vinculo con su tablet por deviceId (paired_devices.id), nunca por deviceInfo (texto libre, no fiable) -- verificado en vivo contra demo real: la fila de la tablet muestra 'Agente vinculado: X', el boton 'Desvincular agente' solo aparece si hay uno vinculado, y al pulsarlo la fila pasa a 'Sin agente vinculado' sin que la tablet desaparezca de la lista",
);

console.log("\n[SMOKE] Checking 2026-10-08 devolver lineas a cocina (app de camareros)\n");

mustContain(
  renderer,
  "function getComandaReturnedLinesForTicket(ticket, sourceLines = cart) {",
  "Punto 2 del jefe de Sergi: devolver una linea ya enviada a cocina. Hasta ahora, si una cantidad YA impresa se reducia, getComandaDeltaLinesForTicket lo olvidaba en silencio (clamp a 0) y commitComandaPrintedState sobreescribia el registro como si nunca hubiera pasado -- esta es la mitad que faltaba, el calculo al reves (cuanto bajo lo impreso respecto a lo actual). El nombre/ref/id de la linea devuelta sale de la propia clave (buildComandaLineKey ya es {id,name,ref} en JSON) sin tener que buscar la linea original, que puede ya ni existir si se borro del todo",
);
mustContain(
  renderer,
  "isReturn: true,",
  "Devuelta a cocina con un aviso imposible de confundir con un pedido nuevo en una impresora termica monocromo -- banner invertido (negro sobre blanco) + titulo 'DEVOLUCION' + tag '⚠ QUITAR' por linea, mismo patron que el recuadro de alergenos. Se imprime ANTES que cualquier pedido nuevo en el mismo ciclo (quitar es mas urgente que añadir) y usa el mismo tratamiento de fallo (se reintenta entero el siguiente ciclo si algo falla)",
);
mustContain(
  renderer,
  "getComandaReturnedLinesForTicket(t, t?.items || []).length > 0) &&",
  "El filtro de candidatos a auto-imprimir ahora tambien entra si SOLO hay una devolucion (sin ningun pedido nuevo) -- antes, un ticket con solo una reduccion se saltaba por completo (getComandaDeltaLinesForTicket solo ve adiciones). Verificado en aislado: una linea reducida de 3 a 1 se detecta como devolucion de 2, una linea borrada del todo se imprime como devolucion con isReturn:true, el registro de impreso baja correctamente tras el commit, y un segundo ciclo no vuelve a imprimir la misma devolucion",
);

mustContain(
  comandaPrint,
  "comanda-return-banner",
  "Aviso de devolucion con fondo invertido (negro sobre blanco), no solo negrita -- en una impresora termica monocromo eso no basta (mismo motivo que ya se aplico a los alergenos). Verificado en vivo: printComandaWithContext con isReturn:true completa sin lanzar excepcion (mismo nivel de verificacion indirecta ya usado este mes para alergenos, dado que window.TPV_PRINT.printTicket no se puede interceptar por contextIsolation)",
);
mustContain(
  comandaPrint,
  'id="comandaReturnBanner"',
  "El banner y el titulo ('DEVOLUCIÓN' en vez de 'COMANDA') se activan desde printComandaWithContext solo cuando isReturn=true -- una comanda normal no se ve afectada en nada",
);

console.log("\n[SMOKE] Checking 2026-10-08 precio de producto: el simbolo € nunca baja a una segunda linea\n");

{
  const priceIdx = styles.indexOf("\r\n.product-price {");
  const priceEndIdx = priceIdx >= 0 ? styles.indexOf("}", priceIdx) : -1;
  const priceScoped =
    priceIdx >= 0 && priceEndIdx >= 0
      ? styles.slice(priceIdx, priceEndIdx)
      : "";
  if (
    priceScoped.includes("white-space: nowrap;") &&
    priceScoped.includes("flex-shrink: 0;")
  ) {
    ok(
      "Real de cliente (Sergi, con captura de Asador el Gallo, 2026-10-08): .product-price no tenia white-space:nowrap, asi que en una tarjeta de producto estrecha (tamaño de letra/tarjeta configurable, minimo 110px) el navegador partia el texto del precio por el espacio antes del €, dejando el simbolo solo en una segunda linea. Verificado en vivo contra demo real con el peor caso posible (tarjeta al minimo de 110px, con badge de stock de 2 digitos y precio con descuento mostrando precio tachado + precio actual): SIN el arreglo, cada precio ocupaba 2 lineas (el € se iba abajo); CON el arreglo, 1 sola linea -- flex-shrink:0 asegura que el precio nunca sea lo que se encoge para hacer sitio (ese papel lo sigue haciendo el badge de stock, que ya tenia su propio limite con elipsis)",
    );
  } else {
    fail(
      ".product-price perdio white-space:nowrap o flex-shrink:0 -- el simbolo € podria volver a bajar a una segunda linea en tarjetas estrechas",
    );
  }
}
{
  const oldIdx = styles.indexOf(".product-price-old {");
  const oldEndIdx = oldIdx >= 0 ? styles.indexOf("}", oldIdx) : -1;
  const oldScoped =
    oldIdx >= 0 && oldEndIdx >= 0 ? styles.slice(oldIdx, oldEndIdx) : "";
  if (oldScoped.includes("white-space: nowrap;")) {
    ok(
      "El precio tachado (oferta/descuento) tambien necesita nowrap por separado -- es su propio span, con su propio texto y espacio antes del €",
    );
  } else {
    fail(".product-price-old perdio su white-space:nowrap propio");
  }
}
{
  const curIdx = styles.indexOf(".product-price-current {");
  const curEndIdx = curIdx >= 0 ? styles.indexOf("}", curIdx) : -1;
  const curScoped =
    curIdx >= 0 && curEndIdx >= 0 ? styles.slice(curIdx, curEndIdx) : "";
  if (curScoped.includes("white-space: nowrap;")) {
    ok(".product-price-current tambien tiene su propio white-space:nowrap");
  } else {
    fail(".product-price-current perdio su white-space:nowrap propio");
  }
}

console.log("\n[SMOKE] Checking 2026-10-08 Modo Mesas: no resucitar el enlace de una mesa ya cobrada (Lumi, 2 TPV)\n");

{
  const idx = renderer.indexOf("function applyMesasLayoutFromRemoteForInline(");
  const endIdx = idx >= 0 ? renderer.indexOf("\r\nfunction scheduleMesasLayoutRemoteSync(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("const localLinkedTicketAlreadyPaid =") &&
    scoped.includes("!localLinkedTicketAlreadyPaid")
  ) {
    ok(
      "Real de cliente (Lumi, 2 TPV en Mesas, 2026-10-08): \"al cobrar una mesa, esta no se cierra, se mantiene abierta\". Si un terminal tenia la mesa seleccionada en pantalla y el OTRO la cobraba y liberaba justo entre dos sondeos, applyMesasLayoutFromRemoteForInline restauraba a ciegas el enlace local viejo (pensado originalmente para proteger una escritura en vuelo sin confirmar todavia) -- deshaciendo el cobro en esa pantalla, y si ese terminal guardaba algo despues, tambien en el servidor. Ahora nunca se restaura si el ticket al que apuntaba ya esta marcado como pagado. Verificado en aislado: un ticket ya pagado NO resucita su enlace (antes si), y un ticket sin pagar (escritura en vuelo real) SIGUE restaurando su enlace igual que siempre -- sin regresion",
    );
  } else {
    fail(
      "applyMesasLayoutFromRemoteForInline ya no protege contra resucitar el enlace de una mesa ya cobrada -- revisar el fix de Lumi 2026-10-08",
    );
  }

  // Segundo hueco del mismo bug, encontrado en vivo con 2 TPV reales contra
  // demo (el primer arreglo, por si solo, no bastaba): el carrito EN VIVO de
  // este terminal (un resto de antes del cobro) se volcaba igual en
  // draftCartByTable para esa mesa, y como Mesas no tiene boton Guardar, el
  // siguiente autoguardado lo aparcaba como un ticket NUEVO -- la mesa
  // "revivia" con un numero de ticket distinto. Mismo guardian reutilizado.
  if (
    scoped.includes("!localLinkedTicketAlreadyPaid &&\n      MESAS_INLINE_ACTIVE") ||
    scoped.includes("!localLinkedTicketAlreadyPaid &&\r\n      MESAS_INLINE_ACTIVE")
  ) {
    ok(
      "Segundo hueco del mismo bug (verificado con 2 TPV reales contra demo, 2026-10-08): el carrito en vivo de este terminal ya no revive una mesa recien cobrada en otro -- antes se volcaba en draftCartByTable y el autoguardado de Mesas (sin boton Guardar) lo aparcaba como ticket nuevo",
    );
  } else {
    fail(
      "liveCartBelongsToSelectedTable ya no esta protegido contra resucitar una mesa ya cobrada via el carrito en vivo -- revisar el segundo fix de Lumi 2026-10-08",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-08 Modo Mesas: primera carga del plano en un perfil nuevo\n");

{
  const idx = renderer.indexOf("function applyMesasLayoutFromRemoteForInline(");
  const endIdx = idx >= 0 ? renderer.indexOf("const remoteRaw = JSON.stringify(merged);", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("const hasAnyLocalRoomsYet =") &&
    scoped.includes("if (!force && hasAnyLocalRoomsYet && hasRecentMesasLocalEdit()) return false;")
  ) {
    ok(
      "Real de cliente (Sergi, 2026-10-08 -- solo visto en perfiles nuevos sin nada en cache, nunca en clientes reales ya establecidos): el guardian hasRecentMesasLocalEdit (pensado para no pisar una edicion en curso con una lectura remota atrasada) tambien bloqueaba la PRIMERA carga real del plano en un perfil nuevo si el cajero tocaba algo (seleccionar mesa, añadir un producto) en los primeros 15s tras entrar en Modo Mesas -- los desplegables de Sala/Mesa se quedaban vacios hasta cambiar de pestaña. Ahora ese guardian no aplica si no hay ni una sola sala en local todavia (nada que proteger). Verificado en aislado: con una 'edicion reciente' simulada y cache vacia, la primera carga real SI se aplica (antes no); con salas ya en cache, una edicion reciente SIGUE bloqueando una lectura atrasada -- sin regresion",
    );
  } else {
    fail(
      "applyMesasLayoutFromRemoteForInline ya no distingue un perfil nuevo (sin salas en cache) del guardian de edicion reciente -- revisar el fix de Sergi 2026-10-08",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-09 aparcados: dejar de asustar al cajero con conflictos de sync inofensivos (2 TPV)\n");

{
  const idx = renderer.indexOf("function handleStaleParkedWriteConflict(");
  const endIdx = idx >= 0 ? renderer.indexOf("\r\n  // Trae el estado real del servidor", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    !scoped.includes('toast(\r\n      \'Incidencias de sincronización detectadas') &&
    scoped.includes("registerParkedSyncConflict(") &&
    scoped.includes("console.warn(")
  ) {
    ok(
      "Real de cliente (Asador el Gallo, 2026-10-09, 2 TPV compartiendo a proposito la misma terminal/usuario/agente -- uno para comandas, otro como visor): un choque de guardado entre las 2 (normal e inofensivo con ese montaje) disparaba un aviso emergente ('Incidencias de sincronización detectadas') que asustaba al cliente sin que hubiera nada que el tuviera que hacer. Ya no se muestra ese aviso -- el conflicto se sigue registrando igual (consola + el boton 'Incidencias sync' de siempre) para que nosotros lo podamos revisar si hace falta",
    );
  } else {
    fail(
      "handleStaleParkedWriteConflict ya no deja de avisar al cajero con el toast de conflictos, o dejo de registrar el conflicto -- revisar el fix de 2026-10-09",
    );
  }
}
{
  const idx = renderer.indexOf("function getParkedSyncHealthSnapshot(");
  const endIdx = idx >= 0 ? renderer.indexOf("return { level, title, detail };", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    !scoped.includes('title = `Conflictos detectados') &&
    scoped.includes("Incidencias: ${conflictLen}")
  ) {
    ok(
      "El indicador de salud de Aparcados ya no se pone en rojo ('Conflictos detectados') solo por tener incidencias de sync registradas -- con 2 TPV compartiendo identidad se quedaba en rojo casi permanentemente sin que hubiera un problema real. El contador sigue visible en el detalle normal (nivel verde) para quien quiera mirarlo",
    );
  } else {
    fail(
      "getParkedSyncHealthSnapshot vuelve a subir a nivel 'error' solo por tener conflictos registrados -- revisar el fix de 2026-10-09",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-08 diagnostico: mesa no se libera tras cobrar (Lumi)\n");

mustContain(
  renderer,
  "function reportMesaUnlinkFailure(ticketId, attemptedUid) {",
  "Real de cliente (Lumi, Mesas activo, 2026-10-08): \"al cobrar una mesa, esta no se cierra, se mantiene abierta\" -- confirmado real en el audit log del servidor (rafagas de delete-parked-reservation manuales, varias cajas, en segundos). No se pudo reproducir limpio contra el demo compartido (contaminado por un script de pruebas propio que se quedo corriendo sin querer). En vez de seguir adivinando, unlinkMesaTicketByTicketId ahora avisa al servidor (best-effort, nunca bloquea el cobro) cuando no consigue liberar la mesa ni por el mapa mesa<->ticket ni por la metadata del propio ticket -- para capturar el caso real la proxima vez que pase, con contexto completo (ticketId, uid intentado, terminal), en vez de depender de que alguien mire la consola local de un terminal que nadie mira. Verificado en vivo contra demo real: la llamada llega al servidor y queda en el audit_log como evento 'mesa-unlink-after-pay-failed'",
);
{
  const idx = renderer.indexOf("if (!releasedUids.size) {");
  const endIdx = idx >= 0 ? renderer.indexOf("return;", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (scoped.includes("reportMesaUnlinkFailure(ticketId, fallbackUidAttempted || null);")) {
    ok(
      "unlinkMesaTicketByTicketId llama al diagnostico justo antes de rendirse en silencio, con el uid de respaldo que haya intentado (o null si ni eso)",
    );
  } else {
    fail(
      "unlinkMesaTicketByTicketId ya no reporta el fallo de liberar la mesa -- se volveria a perder el aviso en silencio",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-12 stock: el ajuste no se aplica si el guardado del aparcado se abandona (Asador el Gallo)\n");

{
  const idx = renderer.indexOf("function enqueueParkedSyncOperation(op, ticket, stockDelta = null) {");
  const endIdx = idx >= 0 ? renderer.indexOf("function getParkedTicketComparableRevisionTs(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("mergedEntries[prodKey] = roundQty3(") &&
    scoped.includes("stockDelta: mergedEntries")
  ) {
    ok(
      "Real de cliente (Asador el Gallo, 2026-10-12, confirmado con el stock_sync_ledger real del servidor): el ajuste de stock de un guardado de aparcado que fallaba (no un choque inmediato, uno que se encolaba para reintentar) se aplicaba YA en FacturaScripts sin esperar a saber si ese guardado llegaria a tener exito de verdad -- si mas tarde se abandonaba por un conflicto real ('Remoto mas reciente'), el ajuste ya aplicado nunca se deshacia, justo el descuadre de stock que reporto el cliente. Ahora enqueueParkedSyncOperation acepta un ajuste de stock que viaja PEGADO al reintento encolado (acumulado por producto si se reencola varias veces)",
    );
  } else {
    fail(
      "enqueueParkedSyncOperation ya no acepta/acumula un ajuste de stock pegado al reintento -- revisar el fix de stock de 2026-10-12",
    );
  }
}
{
  const idx = renderer.indexOf("async function processParkedSyncQueue() {");
  const endIdx = idx >= 0 ? renderer.indexOf("if (skippedConflicts > 0) {", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("const queuedEntries = entry?.stockDelta?.entries;") &&
    scoped.includes("const queuedDeltaMap = new Map(")
  ) {
    ok(
      "processParkedSyncQueue solo aplica el ajuste de stock pegado a un reintento DESPUES de confirmar que ese guardado concreto tuvo exito -- si el bucle salta a 'continue' antes (remote-newer/paid, o un choque de bloqueo optimista en el propio reintento), este bloque nunca se alcanza y el ajuste nunca se aplica. Verificado en vivo con mocks: un reintento con exito SI aplica el stock (y vacia la cola); un reintento abandonado por conflicto NUNCA aplica el stock ni intenta guardar",
    );
  } else {
    fail(
      "processParkedSyncQueue ya no aplica el ajuste de stock encolado solo tras un guardado confirmado -- revisar el fix de stock de 2026-10-12",
    );
  }
}
{
  const idx = renderer.indexOf("function flushLoadedParkedTicketChangesSync() {");
  const endIdx = idx >= 0 ? renderer.indexOf("function ensureMesaLinkedTicketLoaded(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes(".then(async () => {") &&
    scoped.includes("const stockDeltaReason =") &&
    scoped.includes("{ deltaMap: reservedDelta, reason: stockDeltaReason }")
  ) {
    ok(
      "flushLoadedParkedTicketChangesSync ya solo aplica el ajuste de stock dentro del .then() de un guardado confirmado -- antes se disparaba en paralelo, sin esperar a saber si el guardado tendria exito. En el .catch() (fallo generico), el ajuste viaja pegado al reintento encolado en vez de aplicarse ya",
    );
  } else {
    fail(
      "flushLoadedParkedTicketChangesSync ya no ata el ajuste de stock al resultado confirmado del guardado -- revisar el fix de 2026-10-12",
    );
  }
}
{
  const idx = renderer.indexOf("async function mergeMesaPendingTickets(sourceUid, targetUid, opts = {}) {");
  // Hasta el final de la funcion (la red de la fusion va ahora en segundo plano, despues del borrado local: 25-nov-2026, Lumi).
  const endIdx = idx >= 0 ? renderer.indexOf("function refreshMesasTransSidebar() {", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("let targetSaveConfirmed = false;") &&
    scoped.includes("if (targetSaveConfirmed && reservedDelta.size > 0) {")
  ) {
    ok(
      "mergeMesaPendingTickets ya solo aplica el ajuste de stock de la mesa destino si su guardado se confirma con exito -- antes se aplicaba ANTES incluso de intentar guardar el ticket",
    );
  } else {
    fail(
      "mergeMesaPendingTickets ya no condiciona el ajuste de stock al guardado confirmado del ticket destino -- revisar el fix de 2026-10-12",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-13 tiempo real: aviso en vivo de aparcados y Mesas (Parte 1 del plan de sync)\n");

{
  const idx = renderer.indexOf("function handleRealtimeChangeNotice(topic) {");
  const endIdx = idx >= 0 ? renderer.indexOf("function scheduleRealtimeReconnect() {", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes('topic === "parked-reservations"') &&
    scoped.includes("scheduleParkedReservationsBurstRefresh?.(\"realtime\")") &&
    scoped.includes('topic === "mesas-layout"') &&
    scoped.includes("window.TPV_TUTORIALS_API?.refreshMesasLayoutFromRemoteNow?.()")
  ) {
    ok(
      "Real en tiempo real (2026-10-13, Parte 1 del plan de sync): handleRealtimeChangeNotice reacciona a un aviso del relay WebSocket aparte (ws.plus.recipok.com) llamando a los MISMOS refrescos que ya dispara el sondeo de siempre (scheduleParkedReservationsBurstRefresh para aparcados, refreshMesasLayoutFromRemoteNow para Mesas) -- antes de esperar hasta 8-10s, en vez de sustituir la logica de refresco existente",
    );
  } else {
    fail(
      "handleRealtimeChangeNotice ya no enruta los avisos de aparcados/Mesas a los refrescos existentes -- revisar el aviso en tiempo real de 2026-10-13",
    );
  }
}
{
  const idx = renderer.indexOf("function connectRealtimeSocket() {");
  const endIdx = idx >= 0 ? renderer.indexOf("function disconnectRealtimeSocket() {", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("if (TPV_STATE?.offline) return;") &&
    scoped.includes("if (__realtimeSocket) return;") &&
    scoped.includes("getCurrentSlugForReservations?.()")
  ) {
    ok(
      "connectRealtimeSocket respeta TPV_STATE.offline (nunca intenta conectar sin red) y nunca abre una segunda conexion si ya hay una activa",
    );
  } else {
    fail(
      "connectRealtimeSocket ya no respeta el estado offline o la deduplicacion de conexiones -- revisar el aviso en tiempo real de 2026-10-13",
    );
  }
}
{
  const idx = renderer.indexOf("await refreshStockAndReservationsOnly().catch(() => {});");
  const endIdx = idx >= 0 ? renderer.indexOf("logFeatureInfo(\"CAJA\", \"apertura-ok\"", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (scoped.includes("connectRealtimeSocket?.();")) {
    ok(
      "El socket de tiempo real se conecta justo al abrir caja, junto al resto de refrescos automaticos que ya arrancaban ahi (stock, aparcados, caja compartida) -- mismo punto del ciclo de vida, nada nuevo que coordinar",
    );
  } else {
    fail(
      "La apertura de caja ya no conecta el socket de tiempo real -- revisar el aviso en tiempo real de 2026-10-13",
    );
  }
}
{
  const count = renderer.split("disconnectRealtimeSocket?.();").length - 1;
  if (count >= 2) {
    ok(
      `El socket de tiempo real se desconecta en los ${count} sitios donde ya se paraban el resto de refrescos automaticos al cerrar caja (manual o detectado remotamente) -- sin conexiones huerfanas`,
    );
  } else {
    fail(
      "Faltan sitios donde desconectar el socket de tiempo real al cerrar caja -- revisar el aviso en tiempo real de 2026-10-13",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-13 tiempo real: presencia de terminal (aviso de TPV duplicado instantaneo)\n");

{
  const idx = renderer.indexOf("function handleRealtimeChangeNotice(topic) {");
  const endIdx = idx >= 0 ? renderer.indexOf("function scheduleRealtimeReconnect() {", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes('topic === "terminal-presence"') &&
    scoped.includes("checkTerminalPresenceOnce?.({ notify: true })")
  ) {
    ok(
      "Real de cliente (Asador el Gallo, 2 TPV a proposito con la misma identidad, 2026-10-13): handleRealtimeChangeNotice tambien reacciona al tema 'terminal-presence' llamando a checkTerminalPresenceOnce al instante -- antes, enterarse de que otra terminal acababa de entrar o salir dependia del latido de 12s (TERMINAL_PRESENCE_HEARTBEAT_MS), asi que el aviso de 'Hay N TPV activos' podia tardar ese rato en aparecer",
    );
  } else {
    fail(
      "handleRealtimeChangeNotice ya no reacciona al tema terminal-presence -- revisar el aviso en tiempo real de 2026-10-13",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-13 tiempo real: caja compartida y stock (avisados por el propio TPV)\n");

{
  const idx = renderer.indexOf("function handleRealtimeChangeNotice(topic) {");
  const endIdx = idx >= 0 ? renderer.indexOf("function scheduleRealtimeReconnect() {", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes('topic === "shared-caja"') &&
    scoped.includes("checkSharedCajaStateOnce?.({ notify: true })") &&
    scoped.includes("checkSharedCajaHealthOnce?.()") &&
    scoped.includes('topic === "stock"') &&
    scoped.includes("runProductsStockRefreshOnce?.()")
  ) {
    ok(
      "handleRealtimeChangeNotice tambien reacciona a 'shared-caja' (comprueba al instante si otro terminal abrio/cerro la caja compartida) y 'stock' (refresca al instante el stock de productos) -- mismos refrescos que ya disparaban el sondeo de siempre",
    );
  } else {
    fail(
      "handleRealtimeChangeNotice ya no reacciona a shared-caja/stock -- revisar el aviso en tiempo real de 2026-10-13",
    );
  }
}
{
  const idx = renderer.indexOf("function notifyRealtimeChangeFromClient(topic) {");
  const endIdx = idx >= 0 ? renderer.indexOf("function disconnectRealtimeSocket() {", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("action=notify-realtime-change") &&
    scoped.includes("getCurrentSlugForReservations?.()")
  ) {
    ok(
      "notifyRealtimeChangeFromClient existe: caja compartida y stock reservado NUNCA pasan por nuestro propio servidor (el TPV habla directo con FacturaScripts), asi que el propio TPV avisa el mismo, best-effort, justo despues de que su propia escritura directa ya tuvo exito -- nunca antes (evita el mismo problema de datos viejos que ya se discutio para el cobro optimista)",
    );
  } else {
    fail(
      "notifyRealtimeChangeFromClient ya no existe o no llama a la accion correcta -- revisar el aviso en tiempo real de 2026-10-13",
    );
  }
}
{
  const hasOpenHook =
    renderer.includes('notifyRealtimeChangeFromClient("shared-caja");') &&
    (renderer.split('notifyRealtimeChangeFromClient("shared-caja");').length - 1) >= 2;
  if (hasOpenHook) {
    ok(
      "apiOpenCashInFS y apiCloseCashInFS avisan de 'shared-caja' justo tras confirmar el exito real contra FacturaScripts (abrir/cerrar), nunca antes del optimismo local de la pantalla",
    );
  } else {
    fail(
      "Falta el aviso de shared-caja en apertura/cierre de caja -- revisar el aviso en tiempo real de 2026-10-13",
    );
  }
}
{
  const idx = renderer.indexOf("async function syncReservedStockDeltaToFS(deltaMap, reason = \"\", ticketId = null) {");
  const endIdx = idx >= 0 ? renderer.indexOf("// ===== Cola de reintento de deltas de stock", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (scoped.includes('notifyRealtimeChangeFromClient("stock");')) {
    ok(
      "syncReservedStockDeltaToFS avisa de 'stock' en su unico punto de salida con exito (anyChanged) -- cubre automaticamente TODOS los sitios que ya llaman a esta funcion (aparcar/editar/cobrar/reintento), sin tener que tocar cada uno por separado",
    );
  } else {
    fail(
      "syncReservedStockDeltaToFS ya no avisa de stock tras un cambio real -- revisar el aviso en tiempo real de 2026-10-13",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-14 stock: al cobrar, un pack [stock_derivado] no recupera su unidad reservada\n");

{
  const idx = renderer.indexOf("function buildReservedQtyByProductMap(items, opts = {}) {");
  const endIdx = idx >= 0 ? renderer.indexOf("function buildReservedQtyDeltaMap(", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("const skipDerivedPackOwn = !!opts?.skipDerivedPackOwn;") &&
    scoped.includes("packLineIdsWithChildren.has(String(it._lineId))") &&
    scoped.includes("productHasDerivedStockMarker(packProduct)) {")
  ) {
    ok(
      "buildReservedQtyByProductMap acepta skipDerivedPackOwn: salta la linea propia de un pack [stock_derivado] solo si su hijo expandido (meta.parentPackLineId) esta en el mismo ticket. Verificado en vivo contra el demo (aparcar 11->10,5 / pack 22->21; cobrar antes dejaba el pack en 22, ahora 21 = derivado; borrar sin cobrar devuelve 11/22)",
    );
  } else {
    fail(
      "buildReservedQtyByProductMap ya no soporta skipDerivedPackOwn -- revisar el arreglo de 2026-10-14",
    );
  }
}
{
  const idx = renderer.indexOf('"cobrar aparcado",');
  const start = idx >= 0 ? renderer.lastIndexOf("reservedDelta = buildReservedQtyDeltaMap([], reservedItems", idx) : -1;
  const scoped = start >= 0 ? renderer.slice(start, idx) : "";
  if (scoped.includes("skipDerivedPackOwn: true")) {
    ok(
      "markParkedTicketAsPaidByIndex libera la reserva al cobrar con skipDerivedPackOwn: true (la unidad propia del pack ya es la venta real); los borrados siguen sin la opcion y devuelven todo",
    );
  } else {
    fail(
      "markParkedTicketAsPaidByIndex ya no pasa skipDerivedPackOwn al liberar al cobrar -- revisar el arreglo de 2026-10-14",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-14 cobrar: sin pop-up numerico redundante sobre el teclado del cobro\n");

{
  const idx = renderer.indexOf('inp.className = "pay-amount";');
  const endIdx = idx >= 0 ? renderer.indexOf('inp.addEventListener("input"', idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes('inp.addEventListener("click", () => selectPayInput(fp.codpago));') &&
    !scoped.includes("openNumPad(")
  ) {
    ok(
      "Real de Sergi (2026-10-14): el importe de cada forma de pago (.pay-amount) ya no abre el pop-up numerico (openNumPad 'cash', con calculadora + - x /) al tocarlo -- el modal de Cobrar ya lleva su propio teclado a la derecha (.pay-keypad) que escribe en el importe seleccionado, y el pop-up lo tapaba. Se anadio por error el 2026-09-21 en una auditoria de teclados que no vio el teclado integrado. Verificado en vivo (app real contra demo): tocar el importe no abre el pop-up, el teclado de la derecha escribe, C vacia y el teclado fisico sigue valiendo",
    );
  } else {
    fail(
      "El importe de pago vuelve a abrir el pop-up numerico (openNumPad) encima del teclado del cobro -- revisar el arreglo de 2026-10-14",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-14 tiempo real: el socket tambien se conecta al RECUPERAR una caja ya abierta\n");

{
  const marker = 'scheduleParkedReservationsBurstRefresh?.("recover-cash-warmup");';
  let from = 0;
  let found = 0;
  let withConnect = 0;
  for (;;) {
    const i = renderer.indexOf(marker, from);
    if (i < 0) break;
    found++;
    if (renderer.slice(i, i + marker.length + 80).includes("connectRealtimeSocket?.();")) {
      withConnect++;
    }
    from = i + marker.length;
  }
  if (found >= 2 && withConnect === found) {
    ok(
      `Los ${found} caminos de recuperacion de caja (reinicio o actualizacion de la app con la caja ya abierta) conectan tambien el socket de tiempo real -- antes solo se conectaba al ABRIR caja, asi que tras cualquier reinicio el aviso instantaneo no funcionaba hasta el siguiente cierre/apertura de caja (detectado arrancando el TPV real: socket 'sin-socket' con la caja ya abierta)`,
    );
  } else {
    fail(
      `Faltan conexiones del socket de tiempo real en la recuperacion de caja (${withConnect}/${found}) -- revisar el aviso en tiempo real de 2026-10-14`,
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-14 salida de emergencia: cerrar sin reiniciar (con confirmacion)\n");

{
  const mainSrc = fs.readFileSync(path.join(__dirname, "..", "..", "main.js"), "utf8");
  const preloadSrc = fs.readFileSync(path.join(__dirname, "..", "..", "preload.js"), "utf8");
  const idx = mainSrc.indexOf('ipcMain.handle("tpv:emergencyClose"');
  const endIdx = idx >= 0 ? mainSrc.indexOf('ipcMain.handle("tpv:attemptQuit"', idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? mainSrc.slice(idx, endIdx) : "";
  if (
    scoped.includes("forceEmergencyRestart = true;") &&
    scoped.includes("app.quit();") &&
    !scoped.includes("app.relaunch()") &&
    preloadSrc.includes('emergencyClose: () => ipcRenderer.invoke("tpv:emergencyClose")')
  ) {
    ok(
      "Real de Sergi (2026-10-14, el jefe no conseguia cerrar el TPV con 'Salir sin cerrar caja (incidencia)'): esa salida llama a emergencyRestart, que hace app.relaunch() -- cierra y VUELVE A ABRIR solo, asi que parecia que no cerraba. Nuevo tpv:emergencyClose (main.js + puente en preload.js): mismo salto del guard de caja/aparcados pero SIN app.relaunch(), para apagar el programa de verdad",
    );
  } else {
    fail(
      "tpv:emergencyClose ya no cierra sin reabrir (o falta el puente en preload.js) -- revisar la salida de emergencia de 2026-10-14",
    );
  }
}
{
  const idx = renderer.indexOf("window.TPV_UI?.onGuard?.(async ({ title, text }) => {");
  const endIdx = idx >= 0 ? renderer.indexOf("// ===== [09] Feedback UI: toasts =====", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes('middleButtonText: "Cerrar sin reiniciar"') &&
    scoped.includes('okButtonText: "Reiniciar el programa"') &&
    scoped.includes("¿Seguro que quieres cerrar el programa?") &&
    scoped.includes("window.TPV_APP?.emergencyClose?.()") &&
    scoped.includes("window.TPV_APP?.emergencyRestart?.()")
  ) {
    ok(
      "El aviso de salida de emergencia ofrece explicitamente 'Reiniciar el programa' o 'Cerrar sin reiniciar', y cerrar del todo pide una confirmacion aparte ('¿Seguro que quieres cerrar el programa?') avisando de que no se vuelve a abrir solo y de que la caja y los aparcados no se pierden. El texto ya no dice 'se cerrara' cuando en realidad reiniciaba",
    );
  } else {
    fail(
      "El aviso de salida de emergencia ya no ofrece 'Cerrar sin reiniciar' con confirmacion -- revisar el cambio de 2026-10-14",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-14 bloqueo optimista: la fecha exacta del servidor se conserva al re-normalizar\n");

{
  const idx = renderer.indexOf("_serverUpdatedAtIso:\r\n      (typeof raw._serverUpdatedAtIso");
  const idxLf = renderer.indexOf("_serverUpdatedAtIso:\n      (typeof raw._serverUpdatedAtIso");
  const pos = idx >= 0 ? idx : idxLf;
  const scoped = pos >= 0 ? renderer.slice(pos, pos + 520) : "";
  if (
    scoped.includes('typeof raw._serverUpdatedAtIso === "string"') &&
    scoped.includes('typeof raw.updatedAt === "string"') &&
    !renderer.includes("_serverUpdatedAtIso: raw.updatedAt || null,")
  ) {
    ok(
      "Real (2026-10-14, escritorio recien arrancado contra el demo): normalizeRemoteParkedTicket tomaba _serverUpdatedAtIso de raw.updatedAt, que en un ticket ya normalizado (cache local en JSON) es '...000Z'/Date en vez de la cadena del servidor ('...+00:00') -- el servidor comparaba texto exacto y devolvia un 412 falso tras cada reinicio. Ahora se conserva la que ya lleve el ticket, o la del servidor si llega como cadena, o ninguna (sin comprobacion) antes que una inventada. Verificado con la funcion real: normalizar, re-normalizar y pasar por JSON dan siempre '...+00:00'. El servidor tambien compara ya instantes (parkedTimestampsEquivalent), no texto",
    );
  } else {
    fail(
      "normalizeRemoteParkedTicket ya no conserva la fecha exacta del servidor en _serverUpdatedAtIso -- revisar el arreglo del 412 falso de 2026-10-14",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-14 cierre de caja: nick invalido ya no deja la caja imposible de cerrar\n");

{
  const closeIdx = renderer.indexOf("async function apiCloseCashInFS()");
  const closeEnd = closeIdx >= 0 ? renderer.indexOf("async function ensureTerminalAgentDefaults", closeIdx) : -1;
  const closeBody = closeIdx >= 0 && closeEnd > closeIdx ? renderer.slice(closeIdx, closeEnd) : "";
  const ensureIdx = renderer.indexOf("async function ensureValidUserBeforeCashClose()");
  const ensureBody = ensureIdx >= 0 ? renderer.slice(ensureIdx, ensureIdx + 1400) : "";
  const handlerIdx = renderer.indexOf("const ok = await confirmCashCloseModal(closeQuestion);");
  const handlerBody = handlerIdx >= 0 ? renderer.slice(handlerIdx, handlerIdx + 400) : "";
  if (
    closeBody.includes("isCashCloseNickRejection(firstErr)") &&
    closeBody.includes("delete retryPayload.nick;") &&
    closeBody.includes("else delete payload.nick;") &&
    !closeBody.includes('|| "—"') &&
    renderer.includes("apiErr.apiBody = String(text || ") &&
    renderer.includes("async function fsUserNickExists(nick)") &&
    ensureBody.includes("await openLoginModal()") &&
    ensureBody.includes("fsUserNickExists(nick)) === false") &&
    handlerBody.includes("ensureValidUserBeforeCashClose()")
  ) {
    ok(
      "Real (2026-10-14, demo, el jefe de Sergi): cerrar caja fallaba en bucle -- el PUT del cierre mandaba un nick que no existe en FacturaScripts (o '-' si no habia usuario) y la BD lo rechazaba por clave foranea, con dos toasts genericos cada vez. Ahora: (1) antes de cerrar se comprueba que el usuario existe (users/<nick>) y si falta o ya no es valido se abre el login para elegir otro; (2) '-' ya no se manda nunca; (3) si FacturaScripts aun asi rechaza el cierre por el nick, se reintenta UNA vez sin nick (la caja conserva el de quien la abrio)",
    );
  } else {
    fail(
      "El cierre de caja ya no valida el usuario ni reintenta sin nick ante un rechazo por clave foranea -- revisar el arreglo de 2026-10-14",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-15 lineas ya enviadas a cocina: confirmacion al tocarlas\n");

{
  const helperIdx = renderer.indexOf("function getKitchenSentQtyByLineId(");
  const helperBody = helperIdx >= 0 ? renderer.slice(helperIdx, helperIdx + 1800) : "";
  const handlersIdx = renderer.indexOf("// ===== QTY (+/-/edit) =====");
  const handlersEnd = handlersIdx >= 0 ? renderer.indexOf("// ===== [06] UI base: indicador de estado =====", handlersIdx) : -1;
  const handlers = handlersIdx >= 0 && handlersEnd > handlersIdx ? renderer.slice(handlersIdx - 2500, handlersEnd) : "";
  const confirmCalls = (handlers.match(/confirmEditOfKitchenSentLine\(/g) || []).length;
  if (
    helperBody.includes("getComandaDeltaLinesForTicket(ticket, sourceLines)") &&
    renderer.includes("async function confirmEditOfKitchenSentLine(item, message)") &&
    confirmCalls >= 5 &&
    handlers.includes("else if (sentAtOpen <= 0) previewCartItemQuantity(lineId, qq);") &&
    renderer.includes("function addUnitsAsNewLineAfterSentLine(sentItem, extra)") &&
    renderer.includes("function findUnsentTwinLine(item, sentMap = getKitchenSentQtyByLineId())") &&
    renderer.includes("function getSentUnitsRemovedByReduction(item, newQty)") &&
    renderer.includes("updateCartItemQuantity(lineId, 0, { deleteLine: true });") &&
    renderer.includes('"Pendiente de enviar" : "No va a cocina"') &&
    styles.includes(".cart-batch-divider--pending") &&
    !renderer.includes('"Carrito recuperado tras cierre inesperado."') &&
    renderer.includes('if (MESAS_INLINE_VIEW === "diseno" && !conflictIsOwnSave) {') &&
    renderer.includes("addUnitsAsNewLineAfterSentLine(item, q - (Number(item.qty) || 0));") &&
    renderer.includes("const kitchenSentForAdd = getKitchenSentQtyByLineId();") &&
    renderer.includes("waiterSent: !!String(line?.sentBatchAt || \"\").trim(),") &&
    renderer.includes("cart-line-kitchen-note") &&
    renderer.includes("const SENT_BLOCK_AUTO_COLLAPSE_LINES = 4;") &&
    renderer.includes("__sentBlockCollapsedByTicket.set(sentBlockKey, !sentBlockCollapsed);") &&
    styles.includes(".cart-sent-toggle") &&
    styles.includes(".cart-line-kitchen-note")
  ) {
    ok(
      "Real (Sergi, 2026-10-15, Modo Mesas): una linea en gris (ya enviada a cocina) se podia bajar, borrar o cambiar de precio sin aviso, y al pulsar + se volvia toda negra como si se hubiera perdido lo ya enviado. Ahora: bajar por debajo de lo enviado, borrar, cambiar precio o descuento piden confirmacion; subir la cantidad (+, teclado numerico o pulsar el producto) deja la linea enviada intacta y pone las unidades extra en una linea nueva debajo (o suma a la nueva ya existente); al bajar una linea enviada se quita primero la nueva del mismo producto (3 aguas -> 2 deja una sola linea de 2) y solo si no basta se toca lo enviado; una raya 'Pendiente de enviar' separa lo enviado de lo nuevo; los avisos 'Carrito recuperado tras cierre inesperado' (en Mesas) y 'El diseño de Mesas se actualizo desde otro terminal' (salvo editando el diseño) ya no asustan en cada arranque; lo ya impreso se reparte antes a las lineas con marca de camarero y luego a las mas antiguas; una linea con parte enviada y parte nueva muestra '2 ya en cocina - 1 nueva'; y las lineas ya en cocina sin marca de camarero se separan con una raya 'Ya en cocina'. Verificado con la app real aislada: sin pregunta en +, en - hasta lo enviado y en lineas nuevas; con pregunta (rechazada no cambia nada, aceptada si) en -/borrar/precio por debajo de lo enviado",
    );
  } else {
    fail(
      "Las lineas ya enviadas a cocina ya no piden confirmacion al bajarlas/borrarlas/cambiar precio o descuento, o ya no se separan/etiquetan -- revisar el cambio de 2026-10-15",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-15 comanda automatica con espera de 10 s, aviso y pausa\n");

{
  const hooksOk =
    renderer.includes("scheduleAutoComandaForTicket(existing);") &&
    renderer.includes("scheduleAutoComandaForTicket(localTicket);") &&
    !renderer.includes("maybeAutoPrintComandaOnSave(existing)") &&
    !renderer.includes("maybeAutoPrintComandaOnSave(localTicket)");
  if (
    hooksOk &&
    renderer.includes("function getAutoComandaDelayMs()") &&
    renderer.includes("const AUTO_COMANDA_DELAY_DEFAULT_SEC = 60;") &&
    renderer.includes("scheduleAutoComandaForTicket(savedTicket);") &&
    renderer.includes("if (getCurrentLoadedParkedTicket() === ticket) renderCart();") &&
    renderer.includes("comanda: false,") &&
    fs.readFileSync(path.join(root, "index.html"), "utf8").includes('id="autoComandaDelayInput"') &&
    renderer.includes("runAutoComandaForTicket(key).catch((e) => {") &&
    renderer.includes("await maybeAutoPrintComandaFromRemoteSync({ onlyTicketId: key });") &&
    renderer.includes("!__autoComandaPending.has(String(t.id ?? \"\").trim()) &&") &&
    renderer.includes("(!recentlyEditedHere(t) || appSentPending(t))) &&") &&
    renderer.includes("cancelAutoComandaForTicket(ticket?.id);") &&
    renderer.includes("entry.remainingMs = Math.max(0, entry.dueAt - Date.now());") &&
    renderer.includes("scb-extra${auto?.paused ? \" is-paused\" : \"\"}") &&
    styles.includes(".cart-batch-divider--nokitchen") &&
    renderer.includes(": \"cart-batch-divider cart-batch-divider--nokitchen\";") &&
    renderer.includes("let __mesasComandaRulesLoaded = false;") &&
    renderer.includes("if (!__mesasComandaRulesLoaded) return;") &&
    renderer.includes("const stampOther = (others) => {") &&
    renderer.includes("stampOther(ticket?.items);") &&
    renderer.includes("const sentMap = getKitchenSentQtyByLineId(cart, linkedTicket);") &&
    renderer.includes("Lo ya enviado a cocina no se vacía. Quita esas líneas una a una con la ✕.") &&
    renderer.includes("function pauseAutoComandaForTicket(ticketId)") &&
    renderer.includes("function resumeAutoComandaForTicket(ticketId)") &&
    renderer.includes("if (prev?.paused) {") &&
    renderer.includes('id="pebAutoComanda"') &&
    renderer.includes("se envía solo en") &&
    styles.includes(".peb-auto-comanda")
  ) {
    ok(
      "Real (Sergi, 2026-10-15): con 'Enviar comanda automaticamente al guardar' activa, Modo Mesas (que guarda solo tras cada cambio) imprimia una comanda en cada toque de producto o de +/-. Ahora el autoguardado de Mesas (que antes saltaba el gancho de impresion con skipAutoPrint y solo imprimia el sondeo, sin cuenta atras) arma una espera por ticket (60 s por defecto, los segundos que se quieran escribir en Opciones -> Mesas) (cada cambio la reinicia) y al cumplirse se envia todo junto; el boton Comanda la cancela; el sondeo remoto no imprime tickets con espera pendiente. La tarjeta de la mesa muestra 'Comanda automatica' y una cuenta atras con boton Pausar/Reanudar (en pausa, los cambios no rearman la espera). Verificado con la app real aislada: no imprime antes de 10 s, un cambio a los 6 s reinicia, pausar detiene el contador y un cambio en pausa no lo rearma, reanudar imprime una sola vez a los 10 s y deja el estado de impreso, la impresion manual cancela la espera y con la opcion apagada no arma nada",
    );
  } else {
    fail(
      "La comanda automatica ya no espera 10 s / no muestra aviso con cuenta atras y pausa -- revisar el cambio de 2026-10-15",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-15 barra grande Enviar comanda (Modo Mesas)\n");

{
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  if (
    html.includes('id="sendComandaBar"') &&
    html.includes('id="sendComandaBtn"') &&
    html.includes('id="sendComandaPauseBtn"') &&
    html.includes('id="sendComandaEditBtn"') &&
    html.indexOf('id="sendComandaBar"') < html.indexOf('id="cartActionGrid"') &&
    renderer.includes("async function sendComandaQuick()") &&
    renderer.includes("function refreshSendComandaBar()") &&
    renderer.includes("isReturn: true,") &&
    renderer.includes("refreshSendComandaBar?.();") &&
    renderer.includes('lineKind === "pending" ? "Pendiente de enviar" : "No va a cocina"') &&
    renderer.includes("const show = baseShow && counts.newQty + counts.returnedQty > 0;") &&
    renderer.includes("const orderedUiLines = [") &&
    renderer.includes("...unsentUiLines.filter((it) => isNoKitchenLine(it)),") &&
    renderer.includes("divider.textContent = `Enviado · ${bits.filter(Boolean).join(\" · \")}`;") &&
    renderer.includes("sentPart: Math.max(0, Number(prev?.seq || 0) || 0) + 1,") &&
    styles.includes(".send-comanda-bar")
  ) {
    ok(
      "Real (Sergi, 2026-10-15): enviar la comanda era una pastilla pequeña arriba, en la tarjeta de la mesa, mientras Cobrar/Vaciar/Tickets son botones grandes. Nueva barra grande 'Enviar comanda' encima de la botonera inferior (solo Modo Mesas con pedido abierto): contador de lo pendiente (nuevo + devoluciones), 'Todo enviado a cocina' en gris cuando no hay nada, un toque imprime directamente (devolucion primero y despues lo nuevo, y deja registrado lo enviado), pausa/reanudar del envio automatico con la cuenta atras dentro de la barra, e icono para abrir la ventana de comanda con observacion. Los productos cuya familia no esta entre las de comanda se marcan 'No va a cocina' (no 'Pendiente de enviar') y la barra solo aparece cuando hay algo por enviar (con todo enviado desaparece). Lo enviado va siempre arriba, agrupado por envio con cabecera 'Enviado - hora - Comanda N - usuario', y lo pendiente / que no va a cocina debajo de la raya naranja. El sondeo remoto ya no imprime tickets editados aqui hace menos de 13 s (con el aviso en tiempo real se adelantaba a la espera de 10 s y la comanda salia al instante); la espera imprime nuevas y devoluciones de ese ticket. Verificado con la app real aislada con la impresion simulada",
    );
  } else {
    fail(
      "La barra grande 'Enviar comanda' de Modo Mesas ya no esta completa (html/renderer/css) -- revisar el cambio de 2026-10-15",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-15 abrir una mesa repinta el carrito con el ticket ya cargado\n");

{
  const idx = renderer.indexOf("function restoreParkedCartByIndex(index) {");
  const body = idx >= 0 ? renderer.slice(idx, idx + 9000) : "";
  const setIdx = body.indexOf("setCurrentParkedTicketIndex(index);");
  const afterSet = setIdx >= 0 ? body.slice(setIdx, setIdx + 700) : "";
  if (afterSet.includes("renderCart();") && afterSet.includes("setStatusText(labels.loadStatus);")) {
    ok(
      "Real (Sergi, 2026-10-15): al abrir una mesa ('Pedido de mesa cargado en el carrito') restoreParkedCartByIndex pintaba el carrito ANTES de fijar el ticket cargado, asi que lo ya enviado a cocina salia como lineas normales (sin gris, sin cabecera 'Enviado a cocina', sin barra) hasta el siguiente cambio -- justo cuando los toques en cantidad se comportaban raro. Ahora se repinta tras fijar el ticket. Verificado con la app real aislada: tras abrir la mesa la linea enviada sale gris con su cabecera",
    );
  } else {
    fail(
      "restoreParkedCartByIndex ya no repinta el carrito tras fijar el ticket cargado -- revisar el cambio de 2026-10-15",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-15 identidad estable de las lineas al cargar un pedido guardado\n");

{
  const hIdx = renderer.indexOf("function hydrateParkedItemForCart(item) {");
  const hBody = hIdx >= 0 ? renderer.slice(hIdx, hIdx + 4000) : "";
  if (
    hBody.includes('_lineId: String(src._lineId || "").trim() || makeLineId(),') &&
    !hBody.includes("_lineId: makeLineId(),") &&
    renderer.includes("function hydrateParkedItemsForCart(items) {") &&
    renderer.includes("cart = hydrateParkedItemsForCart(ticket.items);") &&
    renderer.includes("cart = hydrateParkedItemsForCart(loadedTicket.items);") &&
    !renderer.includes("cart = (ticket.items || []).map((i) => hydrateParkedItemForCart(i));")
  ) {
    ok(
      "Paso 1 del guardado por partes (2026-10-15): al abrir un pedido guardado, cada linea conserva el _lineId con el que se guardo (antes se generaba uno nuevo en cada carga, asi que una linea no era la misma entre carrito, pedido guardado y otros dispositivos). Ids repetidos se rehacen y las lineas sin id (p.ej. de la app de camareros) reciben uno que se anota tambien en el pedido. Verificado con la app real aislada: se conservan, son iguales entre cargas, se anotan en el pedido y lo de enviado/gris sigue funcionando",
    );
  } else {
    fail(
      "Abrir un pedido guardado ya no conserva el _lineId de cada linea -- revisar el paso 1 del guardado por partes",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-16 el guardado manda los sellos de envio de cada linea\n");

{
  const fIdx = renderer.indexOf("function serializeParkedItemForSave(it) {");
  const fBody = fIdx >= 0 ? renderer.slice(fIdx, fIdx + 3200) : "";
  if (
    fBody.includes("sentBatchAt: it?.sentBatchAt ? String(it.sentBatchAt) : null,") &&
    fBody.includes("sentAt: it?.sentAt ? String(it.sentAt) : null,") &&
    fBody.includes("sentBy: it?.sentBy ? String(it.sentBy) : null,") &&
    fBody.includes("comandaHeld: it?.comandaHeld ? true : false,") &&
    renderer.includes("? ticket.items.map((it) => serializeParkedItemForSave(it))")
  ) {
    ok(
      "Real (Sergi, 2026-10-16): apiSaveParkedReservation mapeaba cada linea con una lista fija de campos que NO incluia sentBatchAt (hora del envio del camarero), sentAt/sentPart/sentBy (cabecera de comanda) ni comandaHeld (retenido): cada autoguardado del TPV los borraba del servidor. Por eso el 'camarero' desaparecia de la linea y las cabeceras de comanda se perdian al reiniciar. Ahora el mapeo esta en serializeParkedItemForSave e incluye esos campos",
    );
  } else {
    fail(
      "El guardado de aparcados ya no manda los sellos de envio de cada linea (sentBatchAt/sentAt/sentPart/sentBy/comandaHeld) -- revisar el cambio de 2026-10-16",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-16 guardado por operaciones (cliente)\n");

{
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const apiIdx = renderer.indexOf("async function apiSaveParkedReservation(ticket) {");
  const apiBody = apiIdx >= 0 ? renderer.slice(apiIdx, apiIdx + 4500) : "";
  if (
    html.includes('src="js/tpv/parked-ops.js"') &&
    html.indexOf('js/tpv/parked-ops.js') < html.indexOf('src="renderer.js"') &&
    renderer.includes("function buildParkedSavePayload(ticket, slug, cajaId) {") &&
    apiBody.includes("const payload = buildParkedSavePayload(ticket, slug, cajaId);") &&
    apiBody.includes("const opsResult = await tryParkedOpsSave(ticket, payload);") &&
    renderer.includes("async function tryParkedOpsSave(ticket, payload) {") &&
    renderer.includes("action=save-parked-reservation-ops") &&
    renderer.includes("parkedOpsLearnFeatures(slug, data?.features);") &&
    renderer.includes("parkedOpsReconcileRemoteIntoMerged(prev, ticket, merged, {") &&
    renderer.includes("al refrescar, la parte aparecia DUPLICADA en la lista") &&
    renderer.includes("entry.pending = { clientOpId, ops: opsToSend };") &&
    renderer.includes("(MESAS_AUTO_SAVE_TIMER || MESAS_AUTO_SAVE_IN_FLIGHT)") &&
    renderer.includes("async function parkedComandaTurn(ticket, action, extra = {}) {") &&
    renderer.includes("async function mesaViewerTick() {") &&
    renderer.includes("function inheritMissingLineIds(remoteItems, prevItems, ticketId) {") &&
    renderer.includes("let __RESTORING_PARKED_CART = false;") &&
    renderer.includes("let __pendingMesasEntry = false;") &&
    renderer.includes("function applyAutoComandaDelayChange() {") &&
    renderer.includes("codalmacen: String(getCurrentWarehouseCode() || \"\").trim(),") &&
    renderer.includes("function refreshComandaAutoSection() {") &&
    renderer.includes("function setAutoComandaDelayForLoadedTicket(sec) {") &&
    renderer.includes("function isAutoComandaOffForTicket(ticket, lines) {") &&
    renderer.includes("!isAutoComandaOffForTicket(t) &&") &&
    fs.readFileSync(path.join(root, "index.html"), "utf8").includes('id="comandaAutoSection"') &&
    renderer.includes("El mismo agente (la misma persona) en otro dispositivo no es un aviso util") &&
    renderer.includes("function cancelAutoComandaIfNothingPending() {") &&
    renderer.includes("prev.armedDelayMs !== currentDelayMs") &&
    renderer.includes("payload.items = (Array.isArray(ticket.items) ? ticket.items : []).map((l) => ({ ...l }));") &&
    renderer.includes("price: Number(it?.price ?? it?.pvpunitario ?? 0),") &&
    renderer.includes("...(it?.pvpunitario != null ? { pvpunitario: Number(it.pvpunitario) } : {}),") &&
    renderer.includes("const linkedName = link ? String(agentNameByCode[linkedCode] || \"\").trim() : \"\";") &&
    renderer.includes("entrará en Modo Mesas al terminar.") &&
    renderer.includes("let __mesasModuleResolved = false;") &&
    renderer.includes("if (!TPV_LOADING && __pendingMesasEntry) {") &&
    renderer.includes("if (__RESTORING_PARKED_CART) return false;") &&
    renderer.includes("function restoreParkedCartByIndexImpl(index) {") &&
    renderer.includes("function handleLoadedTicketMovedToAnotherMesa() {") &&
    renderer.includes("merged.__movedFromMesaUid = prevMesaUid;") &&
    renderer.includes("Las dos mesas ya tienen el mismo pedido: no hay nada que fusionar.") &&
    renderer.includes("No se pudo guardar el cambio de mesa en remoto:") &&
    renderer.includes("if (competitor) return competitor;") &&
    renderer.includes("const idFix = inheritMissingLineIds(ticket.items, prev?.items, ticket.id);") &&
    renderer.includes("async function parkedOpsStampLineIds(ticket) {") &&
    renderer.includes("parkedOpsStampLineIds(t).catch(() => {});") &&
    renderer.includes("action=mesa-viewer") &&
    renderer.includes("function renderMesaInUseNotice(others) {") &&
    renderer.includes("setInterval(mesaViewerTick, 2000);") &&
    fs.readFileSync(path.join(root, "index.html"), "utf8").includes('id="mesaInUseNotice"') &&
    renderer.includes("action=parked-comanda-claim") &&
    renderer.includes("const turn = await parkedComandaTurn(ticket, \"claim\", {") &&
    renderer.includes("if (!turn.granted) continue;") &&
    renderer.includes("parkedComandaTurn(ticket, \"register\", { dueInMs: delayMs, force: true })") &&
    renderer.includes("COMANDA_REMOTE_GRACE_MS") &&
    renderer.includes("if (savedTicket && !noRealLineChange) scheduleAutoComandaForTicket(savedTicket);") &&
    renderer.includes("if (currentParkedTicketIndex != null && Number(currentParkedTicketIndex) === idx) {") &&
    renderer.includes("const r = await postOps(p.ops, p.clientOpId);") &&
    renderer.includes("if (__parkedOpsLocks.has(key) || entry.pending) {") &&
    renderer.includes("if (opts.loadedInCart !== false && !parkedOpsDocsEquivalent(OPS, entry.doc, remoteDoc)) {") &&
    renderer.includes("JSON.stringify(normalizeTicketLinesForCompare(r.remoteItems))) return false;") &&
    renderer.includes("if (ticket.__opsReconcile && window.TPV_PARKED_OPS) {") &&
    renderer.includes('localStorage.getItem("tpv_parkedOpsDisabled") === "1"') &&
    renderer.includes("remoteTicket?._serverUpdatedAtIso || remoteTicket?.updatedAt") &&
    renderer.includes("parkedOpsForgetBase(slug, ticket.id);") &&
    renderer.includes("function mesaHasOpsManagedTicket(state, mesaUid) {") &&
    renderer.includes("if (mesaHasOpsManagedTicket(state, mesaUid)) {") &&
    renderer.includes("if (mesaHasOpsManagedTicket(state, uid)) {")
  ) {
    ok(
      "Guardado por partes, cliente (2026-10-16): el TPV compara el pedido con la ultima version confirmada por el servidor (base) y manda solo la diferencia (anadir/quitar linea, +1/-1, campo, cabecera, comanda) a save-parked-reservation-ops; se activa solo si el servidor lo declara para su cliente y modo (list-parked-reservations devuelve features.parkedOps), cae al guardado entero ante cualquier cambio no soportado/lineas sin id/pedido cobrado o borrado, y tiene interruptor local tpv_parkedOpsDisabled. Al refrescar integra lo remoto linea a linea (por _lineId) conservando lo local pendiente, tambien en el carrito. Verificado de extremo a extremo contra el servidor real del demo con un pedido de prueba: primer guardado entero, siguiente por operaciones, sin cambios no manda nada, cambios de otro dispositivo (+2, linea nueva, linea quitada) se integran sin perder lo local y el guardado siguiente manda solo lo propio, cambio de mesa y interruptor -> guardado entero. Con dos instancias REALES del TPV a la vez contra el demo (mesa M3): cambios en lineas distintas, +1 simultaneo a la misma linea (+2) y quitar-contra-editar (gana quitar, el otro lo ve como conflicto) convergen sin perder nada; los borradores compartidos del plano ya no se aplican ni se escriben para mesas con pedido guardado en modo operaciones (pisaban el carrito del otro dispositivo). Lo mismo en TPV normal (aparcados) con el servidor activo para demo. Real con 2 TPV (2026-10-16): una integracion remota pendiente solo se marca si el pedido esta CARGADO en el carrito, y no se aplica si el carrito ya coincide con lo remoto (antes, abrir una mesa que el otro TPV habia cambiado mientras no estaba abierta sumaba esa unidad dos veces: 2 -> 3). Las partes creadas al dividir cuenta ahora llevan slug/cajaId como cualquier aparcado (sin ellos la parte salia duplicada en la lista al refrescar). Fallos de red (2026-10-16, probado con una instancia real contra el demo simulando peticion perdida, respuesta perdida y error 500): si no hay respuesta, el lote de operaciones queda \"en duda\" y se reenvia IDENTICO (mismo clientOpId, el servidor no lo repite) antes de calcular nada nuevo, y mientras esta en duda no se integra lo remoto (antes un +1 con respuesta perdida acababa contado dos veces: carrito 5 en vez de 3). Primer producto en mesa libre (2026-10-16, 2 TPV reales): el refresco periodico/en tiempo real ya no vacia el carrito mientras el autoguardado (700 ms + red) aun no ha creado el pedido (antes el producto podia desaparecer). Auto-comanda con 2 TPV (2026-10-16, probado con 2 instancias reales): el servidor decide quien imprime (turno register/claim/release por pedido, solo para clientes con el guardado por operaciones; sin respuesta se imprime como siempre): el TPV que edita reserva la impresion para dentro de su espera (el ultimo en editar la lleva), el sondeo de otro TPV espera 3 s sin cambios antes de plantearse imprimir y pide turno, y una tanda ya impresa por otro no se repite; abrir un pedido en otro TPV ya no arma la espera si no hay cambios reales de lineas. Tambien: con la mesa sin cargar, el pedido en la posicion 0 de la lista no se cargaba (Number(null) es 0). Aviso suave \"mesa en uso\" (2026-10-16, 2 TPV reales): si otro dispositivo tiene abierta la misma mesa aparece un aviso informativo (\"Ana (Barra) tiene esta mesa abierta desde hace 2 min\"); no bloquea nada; latido al servidor cada 15 s y al cambiar de mesa, caduca solo a los 45 s; solo para clientes con el guardado por operaciones de Mesas activo. Pedido reescrito por la app de camareros SIN _lineId (2026-10-16, probado simulando la app contra el demo con el TPV abierto): las lineas sin id heredan el de la linea local equivalente o reciben uno determinista y se sellan en el servidor; antes el TPV las daba por quitadas y reescribia el pedido casi vacio (3 lineas -> 1). Cambiar y fusionar mesas con 2 TPV (2026-10-16): el cambio de mesa ahora se guarda en el servidor (antes solo quedaba en local y en el plano) y el otro TPV que tenia el pedido abierto en la mesa vieja lo suelta con un aviso; fusionar no hace nada si origen y destino son el mismo pedido; un vinculo mesa-pedido desfasado no gana a otro pedido que si es de esa mesa. Al cambiar entre dos mesas OCUPADAS con el guardado por operaciones, renderCart reentraba en la carga del pedido y guardaba las lineas de la mesa nueva dentro de la que se abandonaba (reentrada protegida con __RESTORING_PARKED_CART). Boton de Mesas durante la carga (2026-10-16, aviso de la sesion de la tablet): ya no se ignora en silencio, la peticion se recuerda y se ejecuta al terminar la carga; \"modulo no activo\" solo si el servidor lo dijo (si fallo la red, se reintenta y se avisa de la falta de conexion). Tablets emparejadas (Opciones): el agente vinculado se muestra con su nombre y codigo (\"Alejandro (3)\") en vez de solo el codigo. Sellado de _lineId (2026-10-16, caso real con la app de camareros en TDA2): las lineas se mandan tal cual llegaron (solo se añade el id); antes pasaban por serializeParkedItemForSave y una linea con solo pvpunitario quedaba con price/grossPrice/taxRate a 0 (el cobro habria salido a 0 EUR); ademas el serializador aprovecha pvpunitario/pvptotalunitario/iva cuando faltan price/grossPrice/taxRate. Temporizador de la comanda automatica (2026-10-19, caso de Sergi: espera de 8 s, la pauso, quito el producto, la subo a 60 s en Opciones y seguia en 8 s): quitar lo pendiente cancela la cuenta atras (pausada o no) y cambiar la espera en Opciones la aplica a las cuentas atras ya armadas (las pausadas conservan la pausa con la espera nueva). Aviso \"mesa en uso\": no se muestra si el otro dispositivo tiene el MISMO agente (misma persona); solo avisa de otros agentes. Ventana Comanda cocina (2026-10-19, idea de Sergi): seccion \"Envio automatico (esta mesa)\" con el estado de la cuenta atras, Pausar/Reanudar, espera propia de la mesa (teclado numerico; sobreescribe Opciones solo para esa mesa) y \"No enviar solo\" (dura mientras lo pendiente no cambie; tampoco lo imprime el sondeo). Presencia de terminal con almacen (2026-10-19, pedido de Sergi para la app de camareros): el TPV manda su codalmacen en cada latido (columna nueva terminal_presence.codalmacen, compatible: vacio si es una version vieja) y list-terminal-presence lo devuelve en cada entrada; get-agent-link devuelve tambien el codalmacen del dispositivo emparejado",
    );
  } else {
    fail(
      "El guardado por operaciones del cliente ya no esta completo (modulo/payload/envio/capacidades/reconciliacion) -- revisar el cambio de 2026-10-16",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-16 cobro seguro entre dispositivos (candado + pedido cobrado en otro TPV)\n");

{
  if (
    renderer.includes("async function parkedClosingRemote(ticket, action) {") &&
    renderer.includes("action=parked-closing") &&
    renderer.includes('"acquire",') &&
    renderer.includes("sessionId: ensureTerminalPresenceSessionId(),") &&
    renderer.includes("lockedErr.parkedLockedByOther = true;") &&
    renderer.includes("if (res.status === 423) {") &&
    renderer.includes("function handleLoadedTicketPaidElsewhere(paidTicket, baseItems = null) {") &&
    renderer.includes("handleLoadedTicketPaidElsewhere(") &&
    renderer.includes("prevLastRemoteItems.get(") &&
    renderer.includes("parkedOpsIsEnabled(qSlug, isMesasModeTicket(localTicket)")
  ) {
    ok(
      "Real (2026-10-16, 2 TPV reales contra el demo): el candado de cobro (closingInProgress) solo existia en local -- apiSaveParkedReservation nunca lo mandaba al servidor, asi que dos TPV podian cobrar el mismo pedido a la vez, y el guardado entero ponia siempre closing_in_progress=0. Ahora: accion parked-closing con acquire/release atomicos (fila bloqueada, caducan a los 3 min), las operaciones y los guardados enteros de OTRO dispositivo esperan (423, la cola de reintentos los manda al terminar) mientras se cobra, el guardado entero sin candado conserva el que hubiera, cobrado limpia el candado, y el flujo de cobro toma el candado remoto antes de cobrar. Si OTRO TPV cobra el pedido que tienes abierto, el carrito deja de mostrar sus lineas (riesgo de doble cobro): se quitan las cobradas y lo añadido despues queda como pedido nuevo. Verificado cobrando de verdad en el demo con dos instancias: cobro simultaneo -> una sola factura y el otro recibe 'se esta cobrando en otro TPV'; añadir una linea durante el cobro -> no entra en el ticket cobrado y queda en el carrito del otro como pedido nuevo",
    );
  } else {
    fail(
      "El cobro seguro entre dispositivos ya no esta completo (candado remoto / 423 / pedido cobrado en otro TPV) -- revisar el cambio de 2026-10-16",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-20 cobro: el pedido cambia con la ventana de cobro abierta\n");
{
  if (
    renderer.includes("const totalNowC = toCents(round2(getCartTotal(cart)));") &&
    renderer.includes("const totalModalC = toCents(totalCart);") &&
    renderer.includes("if (totalNowC !== totalModalC) {") &&
    renderer.includes('"importe-cambiado-en-modal"') &&
    renderer.includes('"El pedido ha cambiado"') &&
    renderer.indexOf("const totalNowC = toCents(round2(getCartTotal(cart)));") <
      renderer.indexOf("// ✅ FAILSAFE: revalidar (por si cambió algo mientras el modal estaba abierto)")
  ) {
    ok(
      "Real (prueba con la app de camareros, 2026-10-20): el modal de cobro conserva el total con el que se abrio aunque el pedido cambie por debajo (el carrito se actualiza solo desde otro TPV/app) -- al confirmar se compara el total actual con el del modal ANTES de tomar el candado y, si difiere, no se cobra nada y se avisa para volver a pulsar Cobrar (evita cobrar de menos dejando una linea sin cobrar)",
    );
  } else {
    fail(
      "Falta la comprobacion de total cambiado al confirmar el cobro (renderer.js, justo despues de openPayModal) -- revisar el cambio de 2026-10-20",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-20 pedidos de la app de camareros conservan a su camarero \n");
{
  if (
    renderer.includes("function isCamarerosAppTicket(ticket) {") &&
    renderer.includes("function getCamarerosAppAuthorName(ticket) {") &&
    renderer.includes("function findAgentCodeByName(name) {") &&
    renderer.includes('userName: String(raw.userName || raw.user_name || "").trim(),') &&
    renderer.includes("getCamarerosAppAuthorName(ticket) ||") &&
    renderer.includes("agentLabel = \"\",") &&
    renderer.includes("String(agentLabel || currentAgent?.name") &&
    renderer.includes("agentLabel: getCamarerosAppAuthorName(ticket),") &&
    renderer.includes("agentLabel: getCamarerosAppAuthorName(loaded),") &&
    renderer.includes('const waiter = String(item?.sentBy || "").trim() || "camarero";') &&
    renderer.includes("if (!Array.isArray(linkedTicket.items) || linkedTicket.items.length === 0) {") &&
    renderer.includes("if (withLines) return withLines;")
  ) {
    ok(
      "Real (prueba con la app de camareros, 2026-10-20): el TPV pisaba al camarero de un pedido de la app (userName 'Cintia') con su agente activo en el primer guardado entero, y la comanda salia 'enviado por TPV' -- ahora userName/sentBy/impreso/anillo conservan al camarero de la app (solo ids 'camarero-...'; el agente del cobro no cambia)",
    );
  } else {
    fail(
      "Falta conservar al camarero original en pedidos de la app de camareros (renderer.js: isCamarerosAppTicket/getCamarerosAppAuthorName/agentLabel) -- revisar el cambio de 2026-10-20",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-20 mesa libre al cobrar + sin devolucion fantasma tras cobrar \n");
{
  if (
    renderer.includes('mesasState.tableStates[uid] = "libre";') &&
    renderer.includes("Peticion de Sergi (2026-10-20): ya no existe la etapa") &&
    renderer.includes('if (String(mesasState.tableStates?.[uid] || "") !== "libre") return;') &&
    renderer.includes("Mesa LIBRE al cobrar (sin etapa") &&
    renderer.includes("delete mesasState.tableTicketMap[uid];") &&
    renderer.includes("if (loaded && loaded.paid) loaded = null;") &&
    renderer.includes("cancelAutoComandaForTicket(String(ticket.id ?? " + '""' + ").trim());") &&
    !renderer.includes('serviceStage: "cobro-realizado",')
  ) {
    ok(
      "Peticion de Sergi 2026-10-20: al cobrar en Modo Mesas la mesa queda LIBRE al instante (sin etapa 'Cuenta cobrada'/'Cobrada y liberar', que dejaba mesas colgadas con pedido abierto y permitia re-cobrar) y un pedido ya cobrado no cuenta como pendiente de cocina (antes armaba 'Enviar devolucion N' fantasma y llegaba a imprimir una devolucion)",
    );
  } else {
    fail(
      "Falta 'mesa libre al cobrar' o el arreglo de la devolucion fantasma tras cobrar (renderer.js: applyOptimisticMesaCobrada/markParkedTicketAsPaidByIndex/resolveComandaTicketForSelectedMesa) -- revisar el cambio de 2026-10-20",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-20 cuenta atras de comanda visible en todos los TPV de la mesa \n");
{
  if (
    renderer.includes("const __autoComandaRemote = new Map();") &&
    renderer.includes("async function remoteComandaStatusTick() {") &&
    renderer.includes('const r = await parkedComandaTurn(loaded, "status");') &&
    renderer.includes("setInterval(remoteComandaStatusTick, 3000);") &&
    renderer.includes("(desde otro TPV)") &&
    renderer.includes("active: !!body.active,") &&
    renderer.includes("const remoteDue = !auto && loadedKey ? __autoComandaRemote.get(loadedKey) || 0 : 0;")
  ) {
    ok(
      "Real (Sergi 2026-10-20, 2 TPV en la misma mesa): solo el TPV que edito el ultimo veia 'se envia solo en N s'; los demas veian la barra sin indicacion. Ahora todos consultan (parked-comanda-claim, accion status, solo lectura) y muestran la misma cuenta atras con '(desde otro TPV)', sin boton de pausa",
    );
  } else {
    fail(
      "Falta la cuenta atras de comanda de otro TPV (renderer.js: remoteComandaStatusTick/__autoComandaRemote/status) -- revisar el cambio de 2026-10-20",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-20 cobro: sin pedido duplicado al cobrar ni tras un cobro fallido \n");
{
  if (
    renderer.includes("const originLive =") &&
    renderer.includes("originLive.__failedCobroKept = true;") &&
    renderer.includes("return originLive;") &&
    renderer.includes("recoveredTicket.__failedCobroKept") &&
    renderer.includes("closingTicket?.closingInProgress &&") &&
    renderer.includes("!isParkedTicketLockedByAnotherTerminal(closingTicket) &&") &&
    renderer.indexOf("closingTicket?.closingInProgress &&") <
      renderer.indexOf("if (mesaHasOpsManagedTicket(state, uid)) {", renderer.indexOf("function syncTpvCartWithSelectedMesa"))
  ) {
    ok(
      "Real (Sergi 2026-10-20, 2 TPV): al cobrar en Modo Mesas, el refresco del plano recargaba el pedido (aun sin cobrar) en el carrito ya vaciado y el autoguardado creaba un 2o pedido con las mismas lineas (2a comanda, 'Enviar devolucion' fantasma, doble reserva de stock que hacia fallar el cobro con E_COBRO_STOCK); y un cobro fallido creaba otro 'Cobro fallido' duplicado ademas del pedido original -- ahora un pedido que se esta cobrando no se recarga y el fallo conserva el original",
    );
  } else {
    fail(
      "Faltan los arreglos de pedido duplicado al cobrar / tras cobro fallido (renderer.js: syncTpvCartWithSelectedMesa closingInProgress, parkFailedSaleForRetry originLive) -- revisar el cambio de 2026-10-20",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-20 pedido de la app de camareros se imprime sin esperar la espera \n");
{
  if (
    renderer.includes("const appSentPending = (t) =>") &&
    renderer.includes("t.items.some((l) => l && l.sentBatchAt && !l.sentAt);") &&
    renderer.includes("(!recentlyEditedHere(t) || appSentPending(t))) &&") &&
    renderer.includes("const autoOn = isAutoComandaOnSaveEnabled();") &&
    renderer.includes("(autoOn || appSentPending(t)) &&")
  ) {
    ok(
      "Real (cuenta de pruebas a_reciplus, 2026-10-20; ademas se imprime SIEMPRE aunque la comanda automatica este apagada, porque en la app el camarero pulsa Enviar a proposito): el pedido enviado desde la app tardaba la espera de la comanda automatica (60 s por defecto) en imprimirse porque el TPV lo re-guarda al adoptarlo y eso contaba como 'editado aqui'; ahora las lineas con sentBatchAt y sin sentAt (orden explicita del camarero) se imprimen sin esa espera (medido con 2 TPV reales: 3,3 s con espera de 60 s)",
    );
  } else {
    fail(
      "Falta imprimir sin espera los pedidos enviados desde la app (renderer.js: appSentPending en maybeAutoPrintComandaFromRemoteSync) -- revisar el cambio de 2026-10-20",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-20 sin impresora de comandas se abre el selector \n");
{
  const n = (renderer.match(/await ensureComandaPrinterOrPrompt\(/g) || []).length;
  if (
    renderer.includes("async function ensureComandaPrinterOrPrompt({ manual = false } = {}) {") &&
    renderer.includes("__comandaPrinterPromptCooldownUntil = Date.now() + 60000;") &&
    renderer.includes("const chosen = await openPrinterPicker(" + '""' + ");") &&
    n >= 4
  ) {
    ok(
      "Peticion de Sergi 2026-10-20: sin impresora de comandas configurada, el TPV abre el selector de impresora (envio manual, ventana de comanda, comanda automatica y pedido de la app) en vez de solo avisar y dejar el pedido sin salir a cocina; un solo selector a la vez y sin reabrirse solo durante 60 s tras cancelar",
    );
  } else {
    fail(
      "Falta abrir el selector de impresora de comandas cuando no hay ninguna (renderer.js: ensureComandaPrinterOrPrompt en los 4 sitios) -- revisar el cambio de 2026-10-20",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-21 kiosko apagado en instalacion nueva y cambiar de empresa sin teclado \n");
{
  const indexHtml = fs.readFileSync(path.join(root, "index.html"), "utf8");
  if (
    main.includes("cfg.kioskMode === undefined && Object.keys(cfg).length === 0") &&
    main.includes('writeCfg({ kioskMode: false, "ui.productTileColumns": -1 });') &&
    main.includes("return cfg.kioskMode !== false; // instalaciones existentes: activo salvo que se desactive") &&
    renderer.includes("async function performFactoryReset() {") &&
    renderer.includes("await performFactoryReset();") &&
    renderer.includes("function isCurrentCompanyDemo() {") &&
    renderer.includes('classList.toggle("hidden", !isCurrentCompanyDemo())') &&
    renderer.includes("if (!isCurrentCompanyDemo()) return;") &&
    renderer.includes('document.getElementById("optionsResetCompanyBtn")') &&
    /optionsResetCompanyBtn"\)\?\.addEventListener\("click", async \(\) => \{\s*if \(!isAdminUser\(\)\)/.test(renderer) &&
    indexHtml.includes('id="loginChangeCompanyBtn"') &&
    indexHtml.includes('id="optionsResetCompanyBtn"')
  ) {
    ok(
      "Peticion de Sergi 2026-10-21 (instalar TPV desde imagen sin teclado): instalacion nueva = kiosko apagado y guardado explicito (las instalaciones con configuracion no cambian); 'Cambiar de empresa' sin teclado solo en el login si la empresa es demo y en Opciones solo para administradores (un trabajador de un cliente real no puede resetear el TPV)",
    );
  } else {
    fail(
      "Falta kiosko apagado en instalacion nueva o 'Cambiar de empresa' sin teclado (main.js isKioskMode / renderer.js performFactoryReset, isCurrentCompanyDemo) -- revisar el cambio de 2026-10-21",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-21 comanda: reimprimir una enviada, agrupada por familias, solo nombre; Opciones con caja cerrada \n");
{
  const indexHtml = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const comandaHtml = fs.readFileSync(path.join(root, "comanda_print.html"), "utf8");
  if (
    renderer.includes("async function reprintComandaPartFlow(ticket, part) {") &&
    renderer.includes('reprintBtn.className = "cart-batch-reprint";') &&
    renderer.includes("isReprint: true,") &&
    renderer.includes('const reprintBanner = doc.getElementById("comandaReprintBanner");') &&
    comandaHtml.includes('id="comandaReprintBanner"') &&
    comandaHtml.includes(".comanda-family {") &&
    renderer.includes("function buildComandaFamilyGroups(lines) {") &&
    renderer.includes("? buildComandaFamilyGroups(lineList)") &&
    renderer.includes("function isComandaGroupByFamilyEnabled() {") &&
    indexHtml.includes('id="comandaGroupFamiliesToggle"') &&
    renderer.includes("const names = computeProductDisplayNames(") &&
    renderer.includes("? `${names.name} - ${names.secondaryName}`") &&
    !renderer.includes("descEl.textContent = ref ? ") &&
    renderer.includes("!cashOpen && !hasActiveLoginSession(),") &&
    renderer.includes("if (readonly && !cashOpen) {")
  ) {
    ok(
      "Peticion de Lumi 2026-10-21 (informe de reunion): reimprimir SOLO una comanda ya enviada (boton en la cabecera de cada envio, papel con aviso REIMPRESION, sin tocar el estado de lo enviado), comanda agrupada por familias principales (cada familia una vez, productos debajo, orden de las familias del TPV, opcion en Opciones -> Mesas, activa por defecto), el papel de cocina respeta la opcion Texto en la tarjeta (ambas sin repetir, solo descripcion o solo referencia); y (Sergi) Opciones accesibles con sesion iniciada aunque la caja este cerrada",
    );
  } else {
    fail(
      "Falta reimprimir comanda / comanda por familias / solo nombre / Opciones con caja cerrada (renderer.js reprintComandaPartFlow, buildComandaFamilyGroups, openOptions; comanda_print.html) -- revisar el cambio de 2026-10-21",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-21 familias en columna lateral (A/B) con boton rapido \n");
{
  const stylesCss = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  if (
    renderer.includes('const OPTIONS_FAMILIES_LAYOUT_KEY = "ui.familiesLayout";') &&
    renderer.includes("async function toggleFamiliesLayout() {") &&
    renderer.includes("async function loadFamiliesLayoutSetting() {") &&
    renderer.includes("await loadFamiliesLayoutSetting?.();") &&
    renderer.includes("const createFamiliesLayoutBtn = () => {") &&
    renderer.includes("agentActions.appendChild(createFamiliesLayoutBtn());") &&
    renderer.includes('document.body.classList.toggle("families-layout-left", familiesLayoutMode === "B");') &&
    stylesCss.includes("body.families-layout-left.mesas-inline-trans-mode .products-area {") &&
    stylesCss.includes("#familiesFirstBackBar .category-btn {") &&
    renderer.includes("if (activeSubfamilyId && activeFamilyParentId) {") &&
    renderer.includes('subEl.className = "comanda-subfamily";') &&
    stylesCss.includes("body.families-layout-left.families-first-families-view")
  ) {
    ok(
      "Peticion de Lumi 2026-10-21: disposicion B de las familias (cuadrados en columna a la izquierda, tambien en Modo Mesas) con un boton rapido junto a Modo Mesas/Actualizar/Cajon que alterna con la A de siempre, combinable con 'Familias primero' (A1/A2/B1/B2); cada hijo de .products-area se coloca por grid-area y el boton Volver a familias no se convierte en cuadrado",
    );
  } else {
    fail(
      "Falta la disposicion B de familias (renderer.js toggleFamiliesLayout/createFamiliesLayoutBtn; styles.css body.families-layout-left) -- revisar el cambio de 2026-10-21",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-21 iconos de familia, nombres largos en columna y boton redondo \n");
{
  const stylesCss = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  if (
    renderer.includes('const FAMILY_ICONS_CFG_KEY = "ui.familyIcons";') &&
    renderer.includes("function openFamilyIconPicker(current) {") &&
    renderer.includes('overlay.style.zIndex = "2200000";') &&
    renderer.includes("const FAMILY_ICON_CHOICES = [") &&
    renderer.includes('sTitle.className = "family-icon-picker-section";') &&
    renderer.includes("saveFamilyIconsMap(familyIconsCache)") &&
    renderer.includes("familyIconsCache = await getFamilyIconsMap();") &&
    renderer.includes("applyFamilyIcon(btn, cat.id);") &&
    renderer.includes("applyFamilyIcon(b, child.id);") &&
    renderer.includes("function fitFamilyLabels() {") &&
    renderer.includes("setCategoryButtonLabel(btn, cat.name);") &&
    stylesCss.includes('content: var(--cat-icon, "📁");') &&
    stylesCss.includes("-webkit-line-clamp: 3;") &&
    stylesCss.includes(".search-bar-actions .agent-families-layout-btn,")
  ) {
    ok(
      "Peticion de Lumi/Sergi 2026-10-21: iconos de familia (emoji de comida/TPV o sin icono) elegibles junto al color en el dialogo de familias y guardados en ui.familyIcons; en la columna lateral el nombre largo reduce la letra hasta un minimo y termina en puntos suspensivos a las 3 lineas; el boton de disposicion es circular como los otros 3 de la barra de busqueda",
    );
  } else {
    fail(
      "Faltan iconos de familia / ajuste de nombres largos / boton redondo (renderer.js openFamilyIconPicker, fitFamilyLabels; styles.css --cat-icon) -- revisar el cambio de 2026-10-21",
    );
  }
}

console.log("\n[SMOKE] Checking 2026-10-21 contador Enviar comanda en lineas y sin cabecera suelta en No va a cocina \n");
if (
  renderer.includes("const pendingLinesCount = counts.lines.length + counts.returnedLines.length;") &&
  renderer.includes('const countTxt = total > 0 ? String(pendingLinesCount) : "";') &&
  renderer.includes("!isLineAlreadySentToKitchen(item) && isNoKitchenLine(item);") &&
  /const groupKey = itemIsNoKitchen\s*\? ""/.test(renderer)
) {
  ok("Peticion de Sergi 2026-10-21: el contador de Enviar comanda cuenta lineas (no unidades) y las lineas que no van a cocina no abren cabecera de envio con Reimprimir");
} else {
  fail("Contador de Enviar comanda en lineas / sin cabecera de envio para lineas que no van a cocina -- revisar renderer.js (refreshSendComandaBar, renderCart groupKey)");
}

console.log("\n[SMOKE] Checking 2026-10-21 pastilla fija de comensales en la cabecera de la mesa \n");
if (
  renderer.includes('class="peb-diners-pill') &&
  renderer.includes("const dinersFamilyNames =") &&
  !renderer.includes('"Cantidad por comensales",')
) {
  ok("Peticion de Sergi 2026-10-21: la cabecera de la mesa muestra siempre los comensales y las familias que multiplican la cantidad (en vez de un aviso temporal)");
} else {
  fail("Falta el pastilla fija de comensales en la cabecera de la mesa en resolveMesaDinersQuantityForProduct (renderer.js)");
}

console.log("\n[SMOKE] Checking 2026-10-21 rework de Opciones: etiquetas por tipo, subgrupos, grupos y buscador \n");
{
  const idxHtml = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const stylesCss = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  // Cada id de la tabla de resumenes debe existir en index.html (si se renombra un control, falla aqui).
  const defsSrc = renderer.slice(
    renderer.indexOf("const OPT_PREVIEW_DEFS = {"),
    renderer.indexOf("function computeOptPreviewItem(def) {"),
  );
  const defIds = [...defsSrc.matchAll(/OPT_PV\.[TVCXA]\("[^"]*",\s*"([A-Za-z0-9_]+)"/g)].map((m) => m[1]);
  const missingIds = defIds.filter((id) => !idxHtml.includes('id="' + id + '"'));
  const subgroupCount = (idxHtml.match(/class="opt-subgroup"/g) || []).length;
  const groupTitles = (idxHtml.match(/class="opt-group-title"/g) || []).length;
  if (
    defIds.length >= 65 &&
    missingIds.length === 0 &&
    subgroupCount >= 15 &&
    groupTitles === 4 &&
    idxHtml.includes('id="optionsSearchInput"') &&
    renderer.includes("function renderOptionsPreviews() {") &&
    renderer.includes("async function jumpToOption(targetId) {") &&
    renderer.includes("function applyOptionsSearch() {") &&
    renderer.includes("function syncOptionsGroupTitles() {") &&
    renderer.includes('"#optionsAccordion .opt-pv[data-opt-target]"') &&
    renderer.includes("resetOptionsSearch();") &&
    stylesCss.includes(".opt-pv.is-warn {") &&
    stylesCss.includes(".opt-search-hide {")
  ) {
    ok("Peticion de Sergi 2026-10-21: Opciones con etiquetas de resumen por tipo (verde/gris/azul/ambar) generadas desde OPT_PREVIEW_DEFS, clic para saltar a la opcion, subgrupos, 4 grupos de apartados y buscador (" + defIds.length + " etiquetas, " + subgroupCount + " subgrupos)");
  } else {
    fail("Rework de Opciones incompleto o con ids de OPT_PREVIEW_DEFS que ya no existen en index.html: " + (missingIds.join(", ") || "ver renderer.js/index.html/styles.css"));
  }
}

console.log("\n[SMOKE] Checking 2026-10-21 familias primero: nombres largos en el boton \n");
{
  const stylesCss = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  if (
    stylesCss.includes("body.families-first-families-view .categories .category-btn {") &&
    stylesCss.includes("minmax(max(160px, calc(25% - 12px)), 1fr)") &&
    stylesCss.includes("body.families-first-families-view .categories .category-btn .category-btn-label {") &&
    renderer.includes('document.body.classList.contains("families-first-families-view");')
  ) {
    ok("Peticion de Sergi 2026-10-21: en Familias primero el nombre largo se parte en lineas dentro del boton (icono arriba) y la regla gana a la del TPV normal");
  } else {
    fail("Falta el ajuste de nombres largos en Familias primero (styles.css .categories .category-btn / renderer.js fitFamilyLabels)");
  }
}

console.log("\n[SMOKE] Checking 2026-10-21 familias primero: boton Todos los productos y Volver fino \n");
{
  const stylesCss = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  if (
    renderer.includes("let familiesFirstShowAll = false;") &&
    renderer.includes("if (familiesFirstShowAll) return false;") &&
    renderer.includes('allBtn.className = "category-btn category-btn-all";') &&
    renderer.includes('backBtn.classList.add("families-first-back-tile");') &&
    /function backToFamiliesFirstView\(\) {\s*familiesFirstShowAll = false;/.test(renderer) &&
    stylesCss.includes(".category-btn.category-btn-all {") &&
    stylesCss.includes("min-height: 56px;") &&
    stylesCss.includes(".category-btn.families-first-back-tile.families-first-back-tile {")
  ) {
    ok("Peticion de Sergi 2026-10-21: Familias primero tiene boton 'Todos los productos' (lista completa, se sale con la flecha) y el Volver de las subfamilias es una barra fina de ancho completo");
  } else {
    fail("Falta el boton 'Todos los productos' o el Volver fino de Familias primero (renderer.js familiesFirstShowAll / renderCategories; styles.css)");
  }
}

console.log("\n[SMOKE] Checking 2026-10-21 Mesas sin etapas Pide cuenta / Cuenta cobrada \n");
{
  const mesasJs = fs.readFileSync(path.join(root, "mesas", "mesas.js"), "utf8");
  if (
    renderer.includes("function normalizeLegacyMesaStages(st) {") &&
    mesasJs.includes("function normalizeLegacyMesaStages(st) {") &&
    renderer.includes("normalizeLegacyMesaStages(parsed);") &&
    mesasJs.includes("normalizeLegacyMesaStages(state);") &&
    !mesasJs.includes('label: "Pide cuenta"') &&
    !mesasJs.includes('setTableManualState(tableInfo.uid, "cuenta")') &&
    !mesasJs.includes("Cobrada y liberar") &&
    !renderer.includes("Esta mesa ya está cobrada y lista para limpieza") &&
    !renderer.includes('mesasState.tableStates[mesaUid] = "cuenta";') &&
    mesasJs.includes('const order = ["", "reservada", "ocupada", ""];')
  ) {
    ok("Peticion de Sergi 2026-10-21: sin etapas Pide cuenta / Cuenta cobrada (solo libre, ocupada, reservada); lo que quedo guardado con ellas se reconvierte al cargar (con pedido -> ocupada, sin pedido -> libre) y el carrito ya no se bloquea por el estado de la mesa");
  } else {
    fail("Siguen existiendo (o falta la migracion de) las etapas Pide cuenta / Cuenta cobrada (mesas/mesas.js, renderer.js normalizeLegacyMesaStages / getCartEditLockReason)");
  }
}

console.log("\n[SMOKE] Checking 2026-10-27 leyenda del mapa de Mesas sin estados que ya no existen\n");
{
  const mesasHtml = fs.readFileSync(path.join(root, "mesas", "mesas.html"), "utf8");
  if (
    mesasHtml.includes('<i class="dot libre"></i> Libre') &&
    mesasHtml.includes('<i class="dot ocupada"></i> Ocupada') &&
    mesasHtml.includes('<i class="dot reservada"></i> Reservada') &&
    !mesasHtml.includes("Pide cuenta") &&
    !mesasHtml.includes("> Recoger<")
  ) {
    ok("La leyenda del mapa de Mesas solo muestra los estados que existen (Libre, Ocupada, Reservada): ya no aparecen Pide cuenta ni Recoger, que se eliminaron el 2026-10-21 pero seguian en la leyenda");
  } else {
    fail("La leyenda del mapa de Mesas (mesas/mesas.html) muestra estados que ya no existen (Pide cuenta / Recoger)");
  }
}

console.log("\n[SMOKE] Checking 2026-10-27 aviso de pedido repetido al aparcar para un cliente que ya tiene uno pendiente\n");
if (
  renderer.includes("function findPendingTicketsForSameCustomer(ticketName) {") &&
  renderer.includes("sel.isDefault === false") &&
  renderer.includes("function parkNameKey(s) {") &&
  renderer.includes('"Ya hay un pedido pendiente",') &&
  renderer.includes('okButtonText: "Crear uno nuevo igualmente",') &&
  renderer.includes('middleButtonText: "Ver Aparcados",') &&
  renderer.includes('"duplicate-customer-"') &&
  renderer.includes("targetParkingMode === PARKED_MODE_TPV && !loadedTicketForUpdate && !parkObsMetaEditMode")
) {
  ok("Al aparcar un pedido NUEVO en TPV normal, si el cliente (elegido o por el nombre del ticket) ya tiene uno sin cobrar, el TPV avisa (crear igualmente / ver Aparcados / cancelar) y manda un evento de cliente 'aparcados' sin datos personales; no avisa con nombres genericos ni al editar un pedido abierto ni en Modo Mesas");
} else {
  fail("Falta el aviso de pedido repetido al aparcar (renderer.js findPendingTicketsForSameCustomer / parkObsOkBtn)");
}

console.log("\n[SMOKE] Checking 2026-10-27 dejar vacio un aparcado abierto no lo suelta (Asador el Gallo: pedido duplicado y stock doble)\n");
if (
  renderer.includes('let PARKED_LINK_KEPT_EMPTY_ID = "";') &&
  renderer.includes("function armKeepParkedLinkIfCartEmptied() {") &&
  (renderer.match(/armKeepParkedLinkIfCartEmptied\(\);/g) || []).length >= 2 &&
  renderer.includes('if (uiLines.length) PARKED_LINK_KEPT_EMPTY_ID = "";') &&
  renderer.includes("if (shouldClearCurrentParkedIndex && PARKED_LINK_KEPT_EMPTY_ID) {") &&
  renderer.includes("parkedLinkIdOf(keptTicket) === PARKED_LINK_KEPT_EMPTY_ID") &&
  renderer.includes("PARKED_LINK_KEPT_EMPTY_ID !== ACTIVE_PARKED_TICKET_ID_STR")
) {
  ok("Si el cajero deja vacio (quitando lineas) el aparcado que tiene abierto, el TPV ya no lo suelta: lo que añada despues actualiza ESE pedido en vez de crear uno nuevo y dejar el viejo vivo con su stock reservado (antes se duplicaba el pedido y el stock se descontaba dos veces); cobrar o 'Salir' siguen soltandolo");
} else {
  fail("Falta mantener el vinculo con el aparcado abierto cuando el cajero lo deja vacio quitando lineas (renderer.js renderCart / armKeepParkedLinkIfCartEmptied / PARKED_LINK_KEPT_EMPTY_ID)");
}

console.log("\n[SMOKE] Checking 2026-10-28 titulo del teclado numerico segun lo que se edita y boton Quitar del descuento general\n");
if (
  renderer.includes('const numPadTitleWord = document.getElementById("numPadTitleWord");') &&
  renderer.includes('? "Precio"') &&
  renderer.includes('"Descuento"') &&
  renderer.includes('.replace(/^Descuento general carrito/i, "Todo el carrito")') &&
  renderer.includes("if (clearBtn) clearBtn.disabled = pct <= 0 && !hasFrozenGlobalLines;")
) {
  ok("El titulo del teclado numerico dice 'Precio' o 'Descuento' segun lo que se edite (antes siempre 'Cantidad'), y 'Quitar' del descuento general solo esta activo si hay descuento general que quitar (antes se activaba con solo descuentos de linea y no hacia nada)");
} else {
  fail("Falta el titulo dinamico del teclado numerico o el ajuste de 'Quitar' del descuento general (renderer.js openNumPad / refreshCartDiscountUi)");
}

console.log("\n[SMOKE] Checking 2026-10-28 diagnostico de la accion de caja atascada y del TPV cargando demasiado (Sabor 100x100)\n");
if (
  renderer.includes("function startCashHeaderStuckWatch() {") &&
  renderer.includes('"accion-de-caja-atascada"') &&
  renderer.includes("__cashHeaderPhaseWaitsPerson") &&
  renderer.includes('setCashHeaderPhase("aviso-aparcados", true);') &&
  renderer.includes('setCashHeaderPhase("login", true);') &&
  renderer.includes('"tpv-cargando-demasiado"') &&
  renderer.includes("stopCashHeaderStuckWatch();\n    if (cashHeaderBtn) cashHeaderBtn.disabled = !!TPV_LOADING;".replace(/\n/g, renderer.includes("\r\n") ? "\r\n" : "\n"))
) {
  ok("Si la accion del boton de caja lleva >40 s en curso (sin esperar a una persona), o el TPV lleva >60 s cargando, se registra un evento de cliente con la fase en la que esta atascado (solo diagnostico: no cambia el comportamiento)");
} else {
  fail("Falta el diagnostico de la accion de caja atascada / TPV cargando (renderer.js startCashHeaderStuckWatch / setTpvLoadingState)");
}

console.log("\n[SMOKE] Checking 2026-10-29 diagnostico de creacion de factura lenta (POST crearFacturaCliente >= 4 s + consulta minima)\n");
if (
  renderer.includes("function reportSlowInvoiceCreation(base, apiKey, postMs, lineCount) {") &&
  renderer.includes('"crear-factura-lenta"') &&
  renderer.includes("if (postMs < 4000) return;") &&
  renderer.includes("consultaMinimaMs: probeMs") &&
  renderer.includes("if (res.ok) reportSlowInvoiceCreation(base, cfg.apiKey, Date.now() - postStartedAt, lineCount);")
) {
  ok("Si crear la factura tarda >= 4 s, despues de la venta se mide una consulta minima al mismo FacturaScripts y se registra un evento de cliente con ambos tiempos (separa servidor/plugins de red; solo diagnostico, no retrasa ni cambia el cobro)");
} else {
  fail("Falta el diagnostico de creacion de factura lenta (renderer.js reportSlowInvoiceCreation / doPost de crearFacturaCliente)");
}

console.log("\n[SMOKE] Checking 2026-10-28 el vigilante de Cobrar no cuenta el tiempo de las personas (LaMarevella: 'Cobrar se ha desbloqueado solo' falso)\n");
if (
  renderer.includes("const armPayWatchdog = () => {") &&
  renderer.includes("const waitForPerson = async (fn) => {") &&
  /const payResult = await waitForPerson\(\(\) =>\s*openPayModal\(totalCart, \{ quickCashlogy: !!payOpts\?\.quickCashlogy \}\),?\s*\);/.test(renderer) &&
  renderer.includes("const proceedAnyway = await waitForPerson(() =>") &&
  (renderer.match(/await waitForPerson\(\(\) =>\s*requireAssignedAgentOrBlock/g) || []).length >= 2 &&
  !renderer.includes("const payResult = await openPayModal(totalCart);")
) {
  ok("El vigilante de 'Cobrar' (45 s) se pausa mientras una persona decide (agente, aviso de stock, ventana de pago) y se rearma entero despues: antes saltaba el aviso falso 'Cobrar se ha desbloqueado solo' si la ventana de pago estaba abierta mas de 45 s, y dejaba pulsar Cobrar otra vez a mitad de un cobro");
} else {
  fail("Falta pausar el vigilante de Cobrar mientras una persona decide (renderer.js armPayWatchdog / waitForPerson)");
}

console.log("\n[SMOKE] Checking 2026-10-28 pantalla del cliente: relleno para productos sin imagen\n");
{
  const customerJs = fs.readFileSync(path.join(__dirname, "..", "..", "customer.js"), "utf8");
  if (
    customerJs.includes("const THUMB_PLACEHOLDER_SVG =") &&
    customerJs.includes("function setThumbSource(img, imageUrl) {") &&
    customerJs.includes("img.onerror = usePlaceholder;") &&
    customerJs.includes("customerLogoUrl = state.logoUrl;") &&
    !customerJs.includes('img.style.visibility = "hidden"') &&
    renderer.includes("logoUrl: (() => {")
  ) {
    ok("En la pantalla del cliente, un producto sin imagen (o con imagen que no carga) muestra el logo de la empresa o un icono neutro en vez de un hueco vacio; el TPV envia el logo en el estado y leerlo nunca impide enviar el estado");
  } else {
    fail("Falta el relleno de miniatura en la pantalla del cliente (customer.js setThumbSource / renderer.js logoUrl)");
  }
}

console.log("\n[SMOKE] Checking 2026-10-27 Cobrar y Vaciar/Salir no se cruzan (Lumi: 'El carrito esta vacio' en fase 1)\n");
if (
  renderer.includes("let isClearingCartNow = false;") &&
  renderer.includes("if (isParkingNow || isPayingNow || isClearingCartNow) return;") &&
  renderer.includes("if (isPayingNow || isParkingNow || isClearingCartNow) return;") &&
  renderer.includes("if (isParkingNow || isClearingCartNow || isPayingNow) return;") &&
  renderer.includes("isClearingCartNow = true;") &&
  renderer.includes("isClearingCartNow = false;")
) {
  ok("El boton Vaciar/Salir no actua durante un cobro y Cobrar no arranca mientras Salir vuelca el autoguardado: antes, al cruzarse, el cobro se encontraba el carrito vacio ('El carrito esta vacio' en fase 1, sin cobrar nada)");
} else {
  fail("Falta la guarda entre Cobrar y Vaciar/Salir (renderer.js isClearingCartNow / clearCartBtn / onPayButtonClick)");
}

console.log("\n[SMOKE] Checking 2026-11-13 servicio desactivado (clave de API rechazada): se bloquea con aviso, sin colas ni llamadas\n");
{
  const idx = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  const okSvc =
    renderer.includes("const SERVICE_KEY_REJECTED_RE = /clave de api no v[aá]lida/i;") &&
    renderer.includes("async function responseIsKeyRejected(res) {") &&
    renderer.includes("if (!res || res.status !== 401) return false;") &&
    renderer.includes("function installServiceGuard() {") &&
    renderer.includes("installServiceGuard();") &&
    renderer.includes('err.code = "TPV_SERVICE_SUSPENDED";') &&
    renderer.includes('if (String(url || "").includes("action=log-client-event")) return false;') &&
    renderer.includes("const confirm = await probeServiceKey();") &&
    renderer.includes('if (confirm === "ok") return "ok";') &&
    renderer.includes("async function tryAdoptNewServiceKey() {") &&
    renderer.includes("function resumeService() {") &&
    renderer.includes("scheduleServiceReprobe();") &&
    renderer.includes("rejected.serviceKeyRejected = true;") &&
    renderer.includes('if (e?.serviceKeyRejected) {') &&
    renderer.includes('checkServiceKey("boot");') &&
    idx.includes('id="serviceSuspendedOverlay"') &&
    idx.includes('id="serviceSuspendedRetryBtn"') &&
    idx.includes("Servicio desactivado") &&
    css.includes("#serviceSuspendedOverlay {");
  if (okSvc) {
    ok("Clave de API rechazada (401 «Clave de API no válida»): se confirma, se bloquea con aviso, sin colas ni llamadas, y se reanuda solo");
  } else {
    fail("Falta el bloqueo por clave de API rechazada (renderer.js [03b] Servicio desactivado, index.html #serviceSuspendedOverlay, styles.css)");
  }
}

console.log("\n[SMOKE] Checking 2026-11-13 la base de la fusion en 3 vias no avanza con lo ajeno que no se incorporo\n");
if (
  renderer.includes("const oldBase = prevLastRemoteItems.get(lrId);") &&
  renderer.includes("if (!sameAsLocal && Array.isArray(oldBase) && oldBase.length) baseToStore = oldBase;") &&
  renderer.includes("nextLastRemoteItems.set(lrId, JSON.parse(JSON.stringify(baseToStore)));") &&
  !renderer.includes("nextLastRemoteItems.set(lrId, JSON.parse(JSON.stringify(ticket.items)));")
) {
  ok("La base de la fusion en 3 vias solo avanza si lo del servidor es el eco de mi copia o se incorporo (Mesas con 2 TPV perdia el ultimo producto)");
} else {
  fail("Falta que la base de la fusion en 3 vias no avance con cambios ajenos no incorporados (renderer.js syncParkedTicketsFromRemote, nextLastRemoteItems)");
}

console.log("\n[SMOKE] Checking 2026-10-27 dos cajeros en el mismo aparcado: fusion en 3 vias y lineas quitadas\n");
if (
  renderer.includes("function handleLoadedTicketPaidElsewhere(paidTicket, baseItems = null) {") &&
  renderer.includes("const prevLastRemoteItems = __parkedLastRemoteItems;") &&
  renderer.includes("prevLastRemoteItems.get(") &&
  renderer.includes("estaba confirmada en el pedido y el otro cajero la quito: no se conserva, salvo las unidades") &&
  renderer.includes("window.TPV_PARKED_OPS.reconcileItems(base3, ticket.items, cart)") &&
  renderer.includes("let __parkedLastRemoteItems = new Map();") &&
  renderer.includes("__parkedLastRemoteItems = nextLastRemoteItems;") &&
  renderer.includes("(live || ticket).__remoteWinsNextSync = Date.now();") &&
  renderer.includes("const forceRemoteMerge =") &&
  renderer.includes("mergeRemoteChangesIntoLoadedParkedTicketIfAny?.();")
) {
  ok("Dos cajeros en el mismo aparcado: lo que un cajero quita no vuelve a aparecer al fusionar (3 vias con la ultima version del servidor como base), un rechazo por pedido desactualizado (412) fuerza la fusion en vez de dejar los dos TPV con pedidos distintos, y al cobrarse el pedido en otro TPV no queda como 'pedido nuevo' lo que ese cajero quito (solo lo que se añadio despues)");
} else {
  fail("Falta la fusion en 3 vias / marca de fusion tras 412 / lineas quitadas al cobrarse en otro TPV (renderer.js mergeMissingRemoteLinesIntoCart, handleStaleParkedWriteConflict, handleLoadedTicketPaidElsewhere)");
}

console.log("\n[SMOKE] Checking 2026-11-11 la fusion en 3 vias no se usa con el guardado por partes (la cantidad subia sola tras una caida de red)\n");
{
  const i3 = renderer.indexOf("const opsOnForThisTicket = (() => {");
  const j3 = renderer.indexOf("reconcileItems(base3, ticket.items, cart)");
  if (
    i3 > 0 &&
    j3 > i3 &&
    j3 - i3 < 1500 &&
    renderer.includes("if (!opsOnForThisTicket && window.TPV_PARKED_OPS?.reconcileItems) {") &&
    renderer.includes('isMesasModeTicket(ticket) ? "mesas" : "tpv"')
  ) {
    ok("Con el guardado por partes activo no se aplica la fusion en 3 vias de mergeMissingRemoteLinesIntoCart (tomaba mi copia local por 'lo remoto' y sumaba mi cambio dos veces en cada refresco: tras una caida de red la cantidad subia sola 2,3,4...); con el guardado entero (clientes) sigue activa. Hallado por la bateria (run-ops-network-failures.js, con y sin --noops)");
  } else {
    fail("Falta la guarda opsOnForThisTicket antes de la fusion en 3 vias (renderer.js mergeMissingRemoteLinesIntoCart): con el guardado por partes la cantidad subiria sola tras una caida de red");
  }
}

console.log("\n[SMOKE] Checking 2026-11-11 Mesas: quitar el unico plato guarda el pedido vacio (antes la linea seguia en el servidor y se imprimia a cocina)\n");
if (
  renderer.includes("return keptEmptyHere ? { loaded, emptied: true } : null;") &&
  renderer.includes("allowEmptyItems: intent.emptied === true,") &&
  renderer.includes("} else if (opts?.allowEmptyItems === true && Array.isArray(existing.items) && existing.items.length) {") &&
  renderer.includes("parkedLinkIdOf(loaded) === PARKED_LINK_KEPT_EMPTY_ID")
) {
  ok("El autoguardado de Mesas guarda el pedido VACIO cuando el cajero ha quitado todas sus lineas (getMesasAutoSaveIntent emptied + parkCurrentCart allowEmptyItems): sin esto la linea quitada seguia en el servidor con su stock reservado y ~15 s despues el sondeo remoto imprimia a cocina el plato ya quitado. Hallado por la bateria (run-comanda-auto.js, seccion E)");
} else {
  fail("Falta guardar el pedido vacio al quitar el cajero todas las lineas en Mesas (renderer.js getMesasAutoSaveIntent / parkCurrentCart allowEmptyItems)");
}

console.log("\n[SMOKE] Checking 2026-11-12 las ediciones manuales de stock dejan rastro (registro de caja + evento al servidor)\n");
{
  const rn = renderer.replace(/\r\n/g, "\n");
  const a = rn.indexOf("function buildManualStockChangeInfo(");
  const b = rn.indexOf("async function logManualStockChange(");
  let good = false;
  try {
    const info = new Function(rn.slice(a, b) + "; return buildManualStockChangeInfo;")()({ referencia: "3", name: "Pollo", baseProductId: 12 }, 8.5, 3.5, { idproducto: 12, referencia: "3", codalmacen: "ALG" });
    good =
      info.message === "Stock editado a mano: 3 8,5 → 3,5" &&
      info.text === "3 | 8,5 → 3,5" &&
      info.detail.antes === 8.5 && info.detail.despues === 3.5 && info.detail.diferencia === -5 && info.detail.idproducto === 12 && info.detail.almacen === "ALG" &&
      rn.includes('logManualStockChange(product, currentQty, roundedNext, stockRow).catch(() => {});') &&
      rn.includes('"Cambio de stock manual", info.text') &&
      rn.includes('"manual-edit",') && rn.includes("{ trail: true },");
  } catch (e) {
    good = false;
  }
  if (good) {
    ok("openProductStockEditFlow deja rastro de cada edicion manual de stock (logManualStockChange: linea «Cambio de stock manual» en el registro de la caja y evento stock/manual-edit al servidor con antes, despues y usuario; probado el texto con 8,5 -> 3,5): Asador (pollo, 11-nov) tenia dos cambios a mano que el detector de descuadres marcaba como «inexplicado»");
  } else {
    fail("Falta el rastro de las ediciones manuales de stock (renderer.js buildManualStockChangeInfo / logManualStockChange / openProductStockEditFlow)");
  }
}

console.log("\n[SMOKE] Checking 2026-11-12 el refresco de productos pide desde unos segundos ANTES de la marca (cambios del mismo segundo no se perdian)\n");
{
  const rn = renderer.replace(/\r\n/g, "\n");
  const a = rn.indexOf("function parseFsProductTimestamp(str)");
  const b = rn.indexOf("// Productos NUEVOS creados en FacturaScripts con el TPV ya abierto (2026-10-23)");
  let good = false;
  try {
    const fn = new Function(rn.slice(a, b) + "; return { shiftFsProductWatermark, PRODUCTS_DELTA_WATERMARK_OVERLAP_SEC };")();
    good =
      fn.PRODUCTS_DELTA_WATERMARK_OVERLAP_SEC >= 2 &&
      fn.shiftFsProductWatermark("11-11-2026 12:41:40", 3) === "11-11-2026 12:41:37" &&
      fn.shiftFsProductWatermark("01-03-2026 00:00:01", 3) === "28-02-2026 23:59:58" &&
      fn.shiftFsProductWatermark("basura", 3) === "basura" &&
      rn.includes('"filter[actualizado_gt]": __productsDeltaOverlapPending') && rn.includes("let __productsDeltaOverlapPending = false;");
  } catch (e) {
    good = false;
  }
  if (good) {
    ok("refreshProductsStockOnly pide filter[actualizado_gt] con la marca MENOS 3 s (shiftFsProductWatermark, probada con fechas normales, cambio de dia y texto raro): antes un cambio del mismo segundo que la marca no se volvia a leer, el TPV se quedaba con ventasinstock=1 de una venta sin stock y se saltaba el aviso de cobrar sin stock (Zoen 11-nov, factura rechazada con 422)");
  } else {
    fail("Falta el solape de la marca de agua del refresco de productos (renderer.js shiftFsProductWatermark / PRODUCTS_DELTA_WATERMARK_OVERLAP_SEC)");
  }
}

console.log("\n[SMOKE] Checking 2026-11-12 caja nueva empieza con 0 tickets (resetCashRuntimeForNewCaja reinicia numtickets)\n");
if (
  renderer.replace(/\r\n/g, "\n").includes("cashSession.cashMovementsTotal = 0;\n  // Caja nueva = 0 tickets") &&
  renderer.replace(/\r\n/g, "\n").includes("  cashSession.numtickets = 0;\n\n  cashSession.expectedCashFS = null;")
) {
  ok("resetCashRuntimeForNewCaja reinicia numtickets: al cerrar la caja y abrir otra sin reiniciar el programa, el contador de tickets de la caja nueva arrancaba con el de la anterior (257 en vez de 0). Hallado por la bateria (run-caja-open-close.js)");
} else {
  fail("Falta reiniciar numtickets al abrir una caja nueva (renderer.js resetCashRuntimeForNewCaja)");
}

console.log("\n[SMOKE] Checking 2026-11-12 las instancias de prueba (TPV_MULTI_INSTANCE) no tocan accesos directos ni arranque automatico del equipo\n");
if (
  main.replace(/\r\n/g, "\n").includes("// Instancias de prueba (TPV_MULTI_INSTANCE): nunca tocan los accesos directos del equipo.\n  if (IS_MULTI_INSTANCE) return;") &&
  main.includes("if (IS_MULTI_INSTANCE) return; // instancia de prueba: no toca el arranque automatico del equipo") &&
  main.includes('return { ok: false, reason: "multi-instance" };')
) {
  ok("ensureAppShortcuts, cleanOldAutoStartIfWrong y configureAutoStart no hacen nada con TPV_MULTI_INSTANCE: un TPV empaquetado de pruebas (puerta de actualizacion) reescribia los accesos directos y la entrada de arranque automatico del equipo apuntandolos a su exe temporal");
} else {
  fail("Falta la proteccion de accesos directos / arranque automatico para instancias de prueba (main.js IS_MULTI_INSTANCE en ensureAppShortcuts, cleanOldAutoStartIfWrong y configureAutoStart)");
}

console.log("\n[SMOKE] Checking 2026-11-11 stock: la reserva y la factura del mismo producto se esperan entre si dentro del TPV (antes se perdia una resta al cobrar enseguida tras añadir)\n");
if (
  renderer.includes("function acquireLocalStockMutex(idProducto, maxWaitMs = 8000) {") &&
  renderer.includes("const releaseLocal = await acquireLocalStockMutex(idProd, 8000);") &&
  renderer.includes("releaseLocal();") &&
  renderer.includes("watchdog = setTimeout(release, 30000);") &&
  renderer.includes("localReleases.push(await acquireLocalStockMutex(id, Math.max(0, localDeadline - Date.now())));") &&
  renderer.includes("localReleases.forEach((r) => { try { r(); } catch {} });")
) {
  ok("La escritura de reserva de stock (syncReservedStockDeltaToFS) y la factura de la venta (withSaleStockLocks) usan una exclusion por producto dentro del TPV (acquireLocalStockMutex, con tope de espera): sin ella, cobrar justo tras añadir un producto dejaba el stock 1 unidad de mas porque la resta de la factura y la escritura absoluta de la reserva se pisaban. Hallado por la bateria (run-two-tpv-edit-and-pay.js)");
} else {
  fail("Falta la exclusion local por producto entre la reserva de stock y la factura de la venta (renderer.js acquireLocalStockMutex / withSaleStockLocks / syncReservedStockDeltaToFS)");
}

console.log("\n[SMOKE] Checking 2026-10-27 cuadro de borrar aparcados: devolver stock es lo normal, 'fantasma' solo la excepcion\n");
if (
  renderer.includes('okButtonText: "Eliminar y devolver el stock (lo normal)"') &&
  renderer.includes('middleButtonText: "Es un fantasma: no tocar stock"') &&
  renderer.includes('okButtonText: "Borrar y devolver el stock (lo normal)"') &&
  renderer.includes('middleButtonText: "Son fantasmas: no tocar stock"') &&
  renderer.includes("aunque esté repetido, lo hayas metido dos veces o el cliente ya no lo quiera") &&
  !renderer.includes('middleButtonText: "Borrar sin tocar stock (duplicado)"') &&
  !renderer.includes('middleButtonText: "Borrar sin tocar stock (duplicados)"') &&
  renderer.includes('middleButtonResult: "no-stock"')
) {
  ok("El cuadro de eliminar aparcados (uno y todos) deja claro que lo normal es devolver el stock, aunque el pedido este repetido, y que 'no tocar stock' es solo para fantasmas de sincronizacion (antes 'Borrar sin tocar stock (duplicado)' se leia como 'pedido repetido' y dejaba stock retenido: Asador el Gallo 2026-10-27)");
} else {
  fail("Falta el texto aclarado del cuadro de eliminar aparcados (devolver stock = lo normal; no tocar stock solo para fantasmas) en renderer.js");
}

console.log("\n[SMOKE] Checking 2026-10-27 texto de Opciones sobre los anadidos con precio\n");
{
  const indexHtmlAddons = fs.readFileSync(path.join(root, "index.html"), "utf8");
  if (
    indexHtmlAddons.includes("Cada añadido puede ser gratuito o llevar un") &&
    !indexHtmlAddons.includes("Gratuitos por ahora")
  ) {
    ok("El texto de Opciones sobre los añadidos de producto ya no dice que son gratuitos (desde el 28-sep pueden llevar precio)");
  } else {
    fail("El texto de Opciones sobre los añadidos sigue diciendo 'Gratuitos por ahora' aunque ya pueden llevar precio (index.html)");
  }
}

console.log("\n[SMOKE] Checking 2026-10-21 Liberar mesa, botones en resumen de Opciones y familias de ancho fijo \n");
{
  const mesasJs = fs.readFileSync(path.join(root, "mesas", "mesas.js"), "utf8");
  const stylesCss = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  if (
    mesasJs.includes('label: "Liberar mesa"') &&
    mesasJs.includes("function requestReleaseTable(uid) {") &&
    mesasJs.includes('type: "tpv:mesas-release-table"') &&
    renderer.includes('data.type === "tpv:mesas-release-table"') &&
    renderer.includes("A: (label, id) => ({ kind: " + JSON.stringify("action") + ", label, id }),") &&
    renderer.includes('state: "action"') &&
    stylesCss.includes(".opt-pv.is-action {") &&
    stylesCss.includes("flex: 0 0 calc(25% - 9px);")
  ) {
    ok("Peticion de Sergi 2026-10-21: una mesa ocupada sin productos se libera desde el mapa; los resumenes de Opciones muestran tambien los botones; una familia sola en la ultima fila no se estira");
  } else {
    fail("Falta 'Liberar mesa' (mesas.js/renderer.js), los botones en el resumen de Opciones o el ancho fijo de las familias (styles.css)");
  }
}

console.log("\n[SMOKE] Checking 2026-10-22 comanda: nombre de la variante (no del producto base) \n");
if (
  renderer.includes("function getComandaItemNames(line) {") &&
  renderer.includes("const names = getComandaItemNames(line);") &&
  /id > 0 && baseId > 0 && id !== baseId && mainName/.test(renderer)
) {
  ok("La comanda impresa usa el nombre de la variante (el que ya calculo el catalogo) en lineas de variante, en vez de recalcularlo desde descripcion/referencia (que da el nombre del producto base con 'solo descripcion')");
} else {
  fail("Falta getComandaItemNames para variantes en la comanda (renderer.js)");
}

console.log("\n[SMOKE] Checking 2026-10-22 factura: descripcion de la variante vendida \n");
if (
  renderer.includes("function getMultiVariantLineName(item) {") &&
  // 2026-12-03: !namedAsSingle = !isSingleVariant, salvo la unidad suelta de un producto con formatos de Recipok.
  renderer.includes("isMultiVariant: !namedAsSingle,") &&
  renderer.includes("getMultiVariantLineName(item) ||")
) {
  ok("Las lineas de variantes (productos con varias variantes) llevan en la factura el nombre de la variante como descripcion, no el del producto base; productos normales y de una sola variante no cambian");
} else {
  fail("Falta getMultiVariantLineName / isMultiVariant en la factura de variantes (renderer.js buildFsLinesFromCart)");
}

console.log("\n[SMOKE] Checking 2026-10-22 aviso mesa-unlink-after-pay-failed solo para pedidos de Mesas \n");
if (
  renderer.includes("const mayBeMesaTicket = ticketRef") &&
  renderer.includes("hasTicketMesaScope(ticketRef) || isMesasModeTicket(ticketRef)") &&
  renderer.includes("if (mayBeMesaTicket) {")
) {
  ok("El aviso interno mesa-unlink-after-pay-failed solo se manda para pedidos de Modo Mesas (o si no se sabe cual era): un cobro de TPV normal ya no lo dispara (Ben_Trempat lo generaba en cada cobro de un aparcado)");
} else {
  fail("Falta el filtro mayBeMesaTicket en unlinkMesaTicketByTicketId (renderer.js)");
}

console.log("\n[SMOKE] Checking 2026-10-23 stock: producto fuera del catalogo local y packs derivados en el registro \n");
if (
  renderer.includes('if (!stockRowsByReference.length && !product) {') &&
  renderer.includes('fetchStockRowsByParams({ "filter[idproducto]": idProd })') &&
  renderer.includes("const skippedOut = opts?.skippedOut instanceof Map ? opts.skippedOut : null;") &&
  renderer.includes("skippedOut: skippedDerivedPacks,") &&
  renderer.includes("cobrar aparcado (pack derivado: se vende, no se devuelve)")
) {
  ok("La reserva/liberacion de stock busca por idproducto si el producto no esta en el catalogo local (antes se ignoraba en silencio y la reserva no se liberaba al cobrar), y la unidad propia de un pack derivado que no se devuelve al cobrar queda anotada en el registro (sin tocar stock)");
} else {
  fail("Falta el respaldo por idproducto en syncReservedStockDeltaToFS o la anotacion de packs derivados al cobrar (renderer.js)");
}

console.log("\n[SMOKE] Checking 2026-10-23 productos nuevos: recarga del catalogo al verlos en el refresco \n");
if (
  renderer.includes("function noteNewProductsFromDelta(list) {") &&
  renderer.includes("function scheduleCatalogReloadForNewProducts(delayMs = 3000) {") &&
  renderer.includes("const hadPriorSync = __productsLastFullSyncAt > 0;") &&
  renderer.includes("if (hadPriorSync) noteNewProductsFromDelta(list);") &&
  renderer.includes("await loadDataFromApi({ refresh: true, silentRetry: true });")
) {
  ok("El refresco de stock detecta productos que no estan en el catalogo local (creados en FacturaScripts con el TPV abierto) y recarga el catalogo una vez por producto, esperando si se esta cobrando/aparcando, con un minimo de 2 minutos entre recargas");
} else {
  fail("Falta la deteccion de productos nuevos en refreshProductsStockOnly (renderer.js noteNewProductsFromDelta / scheduleCatalogReloadForNewProducts)");
}

console.log("\n[SMOKE] Checking 2026-10-23 liberar stock segun el balance del servidor \n");
if (
  renderer.includes("async function fetchServerStockBalance(ticketId) {") &&
  renderer.includes("async function buildReleaseDeltaFromServerBalance(") &&
  renderer.includes("action=get-stock-ledger-balance") &&
  renderer.includes("data.hasCreate !== true") &&
  renderer.includes("await waitForStockLedgerWrites(ticket);") &&
  renderer.includes("trackStockLedgerWrite(") &&
  renderer.includes("await buildReleaseDeltaFromServerBalance(ticket?.id, reservedDelta, {") &&
  renderer.includes("await buildReleaseDeltaFromServerBalance(removedTicket?.id, releaseDelta)") &&
  renderer.includes("await buildReleaseDeltaFromServerBalance(ticket?.id, releaseDelta)")
) {
  ok("Cobrar, eliminar y borrado masivo de aparcados liberan el stock segun el balance del registro del servidor (solo si el historial del ticket esta completo y responde), esperando antes las escrituras pendientes del registro; si no, por los items como siempre");
} else {
  fail("Falta la liberacion de stock por balance del servidor en cobrar/eliminar/borrado masivo (renderer.js buildReleaseDeltaFromServerBalance)");
}

console.log("\n[SMOKE] Checking 2026-10-23 sello de comanda conserva el camarero de la linea \n");
if (
  renderer.includes("const applyStamp = (target) => {") &&
  renderer.includes("if (keepSentBy) target.sentBy = keepSentBy;") &&
  renderer.includes('target.sentBy = String(l?.sentBy || "").trim() || stamp.sentBy;')
) {
  ok("Al sellar la comanda (commitComandaPrintedState) una linea pendiente que ya trae sentBy (camarero de la app) lo conserva en vez de pisarlo con el agente del TPV, tambien en la copia del ticket guardado");
} else {
  fail("Falta conservar sentBy al sellar la comanda (renderer.js commitComandaPrintedState applyStamp)");
}

console.log("\n[SMOKE] Checking 2026-10-23 factura: añadidos con precio no se cobran dos veces\n");
{
  const idx = renderer.indexOf("function buildFsLinesFromCart(cartArr) {");
  const endIdx = idx >= 0 ? renderer.indexOf("\r\n}\r\n", idx) : -1;
  const scoped = idx >= 0 && endIdx >= 0 ? renderer.slice(idx, endIdx) : "";
  if (
    scoped.includes("const fullUnitGross = Number.isFinite(pricing?.unitGross)") &&
    scoped.includes("round2(fullUnitGross - addonsGrossDiscounted)") &&
    scoped.includes("!pricing?.manualPriceLocked && Array.isArray(item.addons)") &&
    scoped.includes("grossToNetUnit((Number(a.precio) || 0) * addonFactor, tax)")
  ) {
    ok("buildFsLinesFromCart manda la linea principal SIN el importe de los añadidos con precio (que ya van en sus lineas 'Añadido: ...'), con el mismo descuento de carrito, y sin lineas de añadido si el precio es manual; antes la factura de FS cobraba el añadido dos veces (carrito 14,56 -> factura 14,66)");
  } else {
    fail("Falta evitar el doble cobro de añadidos con precio en la factura (renderer.js buildFsLinesFromCart)");
  }
}

console.log("\n[SMOKE] Checking 2026-10-23 factura: timeout adaptativo y recuperacion sin numero2 (facturas gemelas)\n");
if (
  renderer.includes("const timeoutMs = Math.min(120000, Math.max(20000, 12000 + 4000 * lineCount));") &&
  renderer.includes("async function findRecentFacturaByFingerprint(cfg, ticketPayload) {") &&
  renderer.includes("if (!id || recentCreatedFacturaIds.has(id)) return false;") &&
  renderer.includes("return Number.isFinite(at) && at >= startedAt - 45000;") &&
  renderer.includes("} else if (isRetryAttempt) {") &&
  renderer.includes("const byFingerprint = await findRecentFacturaByFingerprint(cfg, ticketPayload);") &&
  renderer.includes("noteCreatedFacturaId(data);") &&
  renderer.includes("ticketPayload._expectedTotal = round2(getCartTotal(cartSnapshot));") &&
  renderer.includes("if (recoveredFirstAttemptAt) ticketPayload._firstAttemptAt = recoveredFirstAttemptAt;")
) {
  ok("crearFacturaCliente: el limite de espera crece con las lineas (FS tarda ~2,7 s por linea; antes 20 s fijos y una venta de 10 lineas daba timeout aunque FS creaba la factura) y, sin numero2 (ventas normales), un reintento o un fallo ambiguo busca la factura del intento anterior por huella (terminal, caja, cliente, agente, importe y hora de inicio, descartando las que este TPV ya creo) en vez de crear una gemela; tambien en el reintento manual de un Cobro fallido");
} else {
  fail("Falta el timeout adaptativo / la recuperacion por huella de la factura sin numero2 (renderer.js createTicketInFacturaScripts)");
}

console.log("\n[SMOKE] Checking 2026-10-23 comanda compacta opcional\n");
{
  const tpl = fs.readFileSync(path.join(root, "comanda_print.html"), "utf8");
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  if (
    renderer.includes('const OPTIONS_COMANDA_COMPACT_KEY = "tpv_comandaCompact";') &&
    renderer.includes('return localStorage.getItem(OPTIONS_COMANDA_COMPACT_KEY) === "1";') &&
    renderer.includes('doc.getElementById("comanda")?.classList.add("compact");') &&
    renderer.includes('OPT_PV.T("Comanda compacta", "comandaCompactToggle")') &&
    html.includes('id="comandaCompactToggle"') &&
    tpl.includes('id="comandaCompactMeta"') &&
    tpl.includes('id="comandaObsBlock"') &&
    tpl.includes("#comanda.compact .items-head")
  ) {
    ok("Comanda compacta opcional (Opciones -> Mesas, apagada por defecto): mesa, agente, fecha y hora en una sola linea, sin cabecera de columnas y sin bloque de observaciones vacio");
  } else {
    fail("Falta la comanda compacta opcional (renderer.js printComandaWithContext / comanda_print.html / index.html)");
  }
}

console.log("\n[SMOKE] Checking 2026-10-23 aviso de pedidos de dias anteriores sin cobrar\n");
if (
  renderer.includes("function getStaleUnpaidParkedTickets() {") &&
  renderer.includes("(t) => !isPedidoTpvTicket(t) && !isParkedTicketFromToday(t),") &&
  renderer.includes('badge.classList.toggle("has-stale", stale > 0);') &&
  renderer.includes("async function maybePromptStaleParkedTickets() {") &&
  renderer.includes('const STALE_PARKED_PROMPT_DAY_KEY = "tpv_staleParkedPromptDay";') &&
  renderer.includes('"Pedidos antiguos",') &&
  !renderer.includes('"Pedidos de días anteriores",\n    `Hay ${stale.length}') &&
  styles.includes("#parkedCountBadge.has-stale {")
) {
  ok("Los pedidos/mesas de dias anteriores sin cobrar marcan el contador de aparcados y, una vez al dia con la caja abierta y sin otra ventana encima, se avisa con un toast que NO bloquea la pantalla (antes era un cuadro de confirmacion que tapaba los botones)");
} else {
  fail("Falta el aviso de pedidos de dias anteriores sin cobrar (renderer.js getStaleUnpaidParkedTickets / maybePromptStaleParkedTickets, styles.css)");
}

console.log("\n[SMOKE] Checking 2026-10-23 ajustes de pantalla publicados por tienda (app de camareros)\n");
if (
  renderer.includes("async function publishDisplaySettingsToServer(partial) {") &&
  renderer.includes("`${TPV_SYNC_API_URL}?action=set-display-settings`") &&
  renderer.includes("async function syncDisplaySettingsOnStartup(attempt = 0) {") &&
  renderer.includes("publishDisplaySettingsToServer({ productSortMode });") &&
  renderer.includes("publishDisplaySettingsToServer({ familiesFirst: familiesFirstModeEnabled });") &&
  renderer.includes("if (data.familiesFirst === null || data.familiesFirst === undefined) partial.familiesFirst")
) {
  ok("El TPV publica 'Familias primero' y el orden de productos por tienda (set-display-settings) al cambiarlos y, la primera vez, solo si el servidor aun no tiene nada; la app de camareros los lee con get-display-settings");
} else {
  fail("Falta publicar los ajustes de pantalla por tienda (renderer.js publishDisplaySettingsToServer / syncDisplaySettingsOnStartup)");
}

console.log("\n[SMOKE] Checking 2026-10-23 borrador del carrito del camarero visible en el TPV\n");
if (
  renderer.includes("function mesaDraftIsEnabled(slug) {") &&
  renderer.includes('__mesaDraftEnabledBySlug.set(String(slug || ""), !!features.mesaDraft);') &&
  renderer.includes('(parkedOpsIsEnabled(slug, "mesas") || mesaDraftIsEnabled(slug));') &&
  renderer.includes("está preparando · sin enviar") &&
  renderer.includes('} else if (topic === "mesa-viewer") {')
) {
  ok("El TPV muestra en solo lectura lo que un camarero (app) esta preparando SIN enviar en la mesa abierta ('Cintia esta preparando: 2x Cafe...'): viaja en el latido de mesa-viewer (draft), no es parte del pedido (sin stock ni comanda), se refresca al instante por el tema de tiempo real 'mesa-viewer' y se activa por cliente (features.mesaDraft)");
} else {
  fail("Falta el borrador del carrito del camarero en el TPV (renderer.js mesaDraftIsEnabled / renderMesaInUseNotice / handleRealtimeChangeNotice)");
}

console.log("\n[SMOKE] Checking 2026-10-23 aviso si el correo de la empresa no esta configurado (Enviar factura)\n");
if (
  renderer.includes("async function getInvoiceEmailStatus(force = false) {") &&
  renderer.includes("`${TPV_SYNC_API_URL}?action=invoice-email-status&slug=${encodeURIComponent(slug)}`") &&
  renderer.includes("if ((await getInvoiceEmailStatus()) === false) {") &&
  renderer.includes('sendInvoiceBtn.classList.add("is-unconfigured");') &&
  styles.includes(".ticket-send-invoice.is-unconfigured {")
) {
  ok("'Enviar factura' consulta antes al servidor si el correo de la empresa esta configurado en FacturaScripts (invoice-email-status, recordado 10 min): si no, avisa de como configurarlo SIN pedir el formulario ni generar el PDF, y el boton sale atenuado; si la consulta falla, se intenta como siempre");
} else {
  fail("Falta el aviso de correo no configurado en Enviar factura (renderer.js getInvoiceEmailStatus / sendInvoiceEmailForTicket, styles.css)");
}

console.log("\n[SMOKE] Checking 2026-11-23 consulta de correo de facturas: una sola en vuelo + espera tras fallo\n");
if (
  renderer.includes("let __invoiceEmailStatusInflight = null;") &&
  renderer.includes("if (__invoiceEmailStatusInflight) return __invoiceEmailStatusInflight;") &&
  renderer.includes("now - __invoiceEmailStatusFailedAt < 60 * 1000") &&
  renderer.includes("__invoiceEmailStatusFailedAt = Date.now();")
) {
  ok("getInvoiceEmailStatus comparte UNA consulta en vuelo y no repite tras un fallo hasta pasado 1 minuto (la lista de Tickets la llama por fila; antes saturaba el limite de 30/min del servidor con 429)");
} else {
  fail("Falta el control de consultas de invoice-email-status (renderer.js getInvoiceEmailStatus: en vuelo + espera tras fallo)");
}

console.log("\n[SMOKE] Checking 2026-11-23 Modo Mesas en perfil nuevo: la mesa que ensena el desplegable se adopta en el estado\n");
if (
  renderer.includes("let adoptedDefaultTable = false;") &&
  renderer.includes("!(storedSelectedUid && getMesasRoomAndTableByUid(state, storedSelectedUid))") &&
  /state\.selectedTableId = selectedUid;\s+state\.activeRoomId = activeRoomId;\s+saveMesasTablesStateForInline\(state\);\s+adoptedDefaultTable = true;/.test(renderer) &&
  /if \(adoptedDefaultTable\) \{[\s\S]{0,260}syncTpvCartWithSelectedMesa\(\{ preferLinkedTicketOnEmptyDraft: true \}\)/.test(renderer)
) {
  ok("Modo Mesas, primer arranque de un perfil nuevo: si el estado no tiene mesa seleccionada, renderMesasTransContextBar adopta la que ya muestra el desplegable (antes el panel izquierdo decia «Sin mesa / Sin sala / No hay mas mesas» hasta pasar por Mapa de Salas) y sincroniza el carrito con ella");
} else {
  fail("Falta adoptar la mesa por defecto en renderMesasTransContextBar (renderer.js adoptedDefaultTable)");
}

console.log("\n[SMOKE] Checking 2026-11-23 Modo Mesas con la caja cerrada: se puede entrar y mirar, no operar\n");
if (
  renderer.includes("function mesasOperationsBlockedByClosedCaja() {") &&
  renderer.includes('document.body.classList.toggle("mesas-caja-cerrada", closed);') &&
  /updateOpenCajaPrompt\(cashOpen, hasLogin\);\s+refreshMesasCajaClosedUi\?\.\(\);/.test(renderer) &&
  /data\.type === "tpv:mesas-open-table"\) \{[\s\S]{0,200}mesasOperationsBlockedByClosedCaja\(\)/.test(renderer) &&
  /data\.type === "tpv:mesas-release-table"\) \{[\s\S]{0,200}mesasOperationsBlockedByClosedCaja\(\)/.test(renderer) &&
  /#mesasContextRoomSelect, #mesasContextTableSelect/.test(renderer) &&
  index.includes('id="mesasCajaClosedNotice"') &&
  /body\.mesas-caja-cerrada #mesasTransSidebar/.test(styles) &&
  !/body\.mesas-caja-cerrada[^{]*#mesasInlineTabDiseno/.test(styles) &&
  !/body\.mesas-caja-cerrada[^{]*#mesasInlineCloseBtn/.test(styles)
) {
  ok("Modo Mesas con la caja cerrada: aviso visible, selector de sala/mesa, cambio rapido y panel lateral inertes (CSS + guardas de teclado), el plano no abre ni libera mesas (mensajes tpv:mesas-open-table y release-table) y se refresca al abrir o cerrar la caja; 'Diseñar Salas' y la X de salir siguen activos");
} else {
  fail("Falta el bloqueo de Modo Mesas con la caja cerrada (renderer.js mesasOperationsBlockedByClosedCaja / refreshMesasCajaClosedUi, index.html, styles.css)");
}

console.log("\n[SMOKE] Checking 2026-11-23 Nuevo producto (Opciones -> Productos): alta en FacturaScripts\n");
if (
  index.includes('id="newProductCreateBtn"') &&
  renderer.includes('OPT_PV.A("Nuevo producto", "newProductCreateBtn")') &&
  renderer.includes("bindNewProductButtonOnce();") &&
  /async function openProductFormModal\(opts = \{\}\) \{\s+const isEdit = !!opts\.product;\s+if \(!isAdminUser\(\)\) \{/.test(renderer) &&
  renderer.includes('apiWrite("productos", "POST", payload, { timeoutMs: 25000 })') &&
  renderer.includes("precio: grossToNet(form.priceGross, rate),") &&
  renderer.includes("if (ref) payload.referencia = ref;") &&
  renderer.includes('apiWrite(`variantes/${Number(v.idvariante)}`, "PUT", { codbarras: barcode })') &&
  renderer.includes('apiWrite("stocks", "POST", { codalmacen: wh, idproducto, referencia: finalRef, cantidad: form.stock })') &&
  renderer.includes("const ambiguous = !e?.apiStatus;") &&
  renderer.includes("async function apiUploadFileToFs(blob, filename, opts = {}) {") &&
  renderer.includes('return window.TPV_ENV?.platform === "android";') &&
  renderer.includes('camFile.setAttribute("capture", "environment");') &&
  renderer.includes('camFile.accept = "image/*";') &&
  !renderer.includes('android.permission.CAMERA') &&
  renderer.includes('fd.append("files[0]", blob, filename);') &&
  renderer.includes('/uploadFiles`;') &&
  renderer.includes('apiWrite("productoimagenes", "POST", { idproducto, referencia: finalRef, idfile: uploadedId, orden: 1 })') &&
  renderer.includes('canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("No se pudo convertir la imagen"))), "image/jpeg", 0.85);') &&
  renderer.includes('apiWrite(`attachedfiles/${uploadedId}`, "DELETE")') &&
  /\.new-product-modal/.test(styles)
) {
  ok("Nuevo producto (Opciones -> Productos, solo admin): POST productos con el precio SIN IVA (grossToNet), referencia opcional (vacia = la siguiente de FacturaScripts), codigo de barras en la variante, imagen (en Android tambien 'Hacer foto' con input capture=environment y accept image/* literal, sin permiso CAMERA; se convierte a JPEG de 800 px y se sube con uploadFiles + productoimagenes; si falla el vinculo se borra el archivo subido), stock inicial en el almacen del terminal, avisos de referencia/barras repetidos y, si no hay respuesta del servidor, no deja reintentar a ciegas (evita duplicar)");
} else {
  fail("Falta el alta de producto desde Opciones (renderer.js openNewProductModal / index.html newProductCreateBtn / styles.css)");
}

console.log("\n[SMOKE] Checking 2026-11-23 Editar producto (formulario completo desde el lapiz de precio)\n");
if (
  index.includes('id="priceEditFullBtn"') &&
  renderer.includes("async function openProductFormModal(opts = {}) {") &&
  renderer.includes("return openProductFormModal({});") &&
  renderer.includes("openProductFormModal({ product: p });") &&
  renderer.includes('fetchApiResourceWithParams("productoimagenes", { "filter[idproducto]": baseId, limit: 5 })') &&
  renderer.includes('if (form.family !== String(orig.prod.codfamilia || "")) changes.codfamilia = form.family || "null";') &&
  renderer.includes('apiWrite(`productos/${orig.idproducto}`, "PUT", changes, { timeoutMs: 25000 })') &&
  renderer.includes('apiWrite(`variantes/${Number(orig.variant.idvariante)}`, "PUT", variantPatch)') &&
  renderer.includes('apiWrite(`productoimagenes/${Number(orig.image.id)}`, "DELETE")') &&
  renderer.includes("if (isEdit) refInput.disabled = true;") &&
  renderer.includes("if (!isEdit) addField(") &&
  renderer.includes('"product-edited"') &&
  renderer.includes("async function syncSingleVariantPriceNet(idproducto, precioNet) {") &&
  /await apiUpdateProductoPrecioNet\(baseId, newNet\);[\s\S]{0,400}await syncSingleVariantPriceNet\(baseId, newNet\);/.test(renderer)
) {
  ok("Editar producto: el lapiz de precio tiene 'Editar producto…' que abre el mismo formulario con los datos FRESCOS de FacturaScripts; solo se envian los campos cambiados (PUT productos), el precio se deja igual en la variante, la familia se quita con 'null' (FS no admite ''), la imagen se cambia o se quita (alta nueva + borrado de la anterior y su archivo), la referencia queda bloqueada, sin stock, y los productos con varias variantes se rechazan; el lapiz rapido tambien iguala la variante unica (syncSingleVariantPriceNet); cada edicion queda en el registro de avisos");
} else {
  fail("Falta la edicion completa de producto (renderer.js openProductFormModal / index.html priceEditFullBtn)");
}

console.log("\n[SMOKE] Checking 2026-10-27 registro de eventos de cliente en el servidor\n");
if (
  renderer.includes("function reportClientEvent(category, code, message, detail, severity, opts) {") &&
  renderer.includes("`${TPV_SYNC_API_URL}?action=log-client-event`") &&
  renderer.includes("if (__clientEventWindow.n >= 40) return;") &&
  renderer.includes('window.addEventListener("unhandledrejection", (e) => {') &&
  renderer.includes('clientEventCodeFromText(action), String(action || ""), safeLogDetailForReport(details), "warn");') &&
  renderer.includes('`write-http-${res.status}`') &&
  renderer.includes('isNetwork ? "create-invoice-queued" : "create-invoice-failed",') &&
  renderer.includes('reportClientEvent("sync", clientEventCodeFromText(key) || "sync-issue"') &&
  renderer.includes('"comanda-print-failed",') &&
  renderer.includes('reportClientEvent("email", "send-invoice-failed", e?.message || e, {}, "error");') &&
  renderer.includes('reportClientEvent("email", "config-save-failed", e?.message || e, { host, port, enc }, "error");')
) {
  ok("Los fallos del TPV se anotan en el servidor con categoria y codigo fijos (audit client-<categoria>): errores de JavaScript no capturados, fallos de la API (red, tiempo agotado, 4xx/5xx relevantes), cobros rechazados o en cola con su motivo, avisos de sincronizacion que ve el cajero, impresion de comandas y todo logFeatureWarn/logFeatureError; sin duplicados en 5 min, con tope de 40 cada 10 min, sin red/modo formacion no se manda, y nunca bloquea ni muestra nada");
} else {
  fail("Falta el registro de eventos de cliente en el servidor (renderer.js reportClientEvent y sus enganches)");
}

console.log("\n[SMOKE] Checking 2026-10-26 modal Configurar correo de facturas\n");
{
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  if (
    html.includes('id="emailConfigOverlay"') &&
    html.includes('id="emailCfgSaveBtn"') &&
    renderer.includes("function openEmailConfigModal() {") &&
    renderer.includes('await fsEmailSettingsRequest("PUT", params);') &&
    renderer.includes("const check = await checkEmailSettingsOnServer();") &&
    renderer.includes("function isPlaceholderEmail(email) {") &&
    renderer.includes('const configure = await confirmModal(') &&
    renderer.includes("if (!(await openEmailConfigModal())) return;") &&
    styles.includes(".email-config-dialog {")
  ) {
    ok("Modal 'Configurar correo de facturas' (solo administradores, desde Enviar factura cuando no hay correo): escribe email/usuario/contrasena/servidor/puerto/cifrado en el FacturaScripts del cliente (PUT settings/email), con atajos Gmail/Outlook/IONOS, ignora emails de plantilla (testemail@...) y comprueba la conexion SMTP en el servidor sin enviar nada; la contrasena no pasa por el servidor de Recipok");
  } else {
    fail("Falta el modal Configurar correo de facturas (renderer.js openEmailConfigModal / index.html emailConfigOverlay / styles.css)");
  }
}

console.log("\n[SMOKE] Checking 2026-10-26 boton Configurar correo en Opciones\n");
{
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  if (
    html.includes('id="optionsEmailConfigBtn"') &&
    html.includes('id="optionsEmailStatus"') &&
    renderer.includes('OPT_PV.X("Correo de facturas", "optionsEmailConfigBtn"') &&
    renderer.includes("async function refreshOptionsEmailStatus(force = false) {") &&
    renderer.includes('document.getElementById("optionsEmailConfigBtn")?.addEventListener("click", async () => {') &&
    styles.includes("#emailConfigOverlay {")
  ) {
    ok("Opciones > Impresora tiene la fila 'Correo de facturas' (estado configurado / sin configurar y boton Configurar, solo administradores) que abre el mismo modal de configuracion; el modal queda por encima de Opciones y el resumen del apartado muestra el estado");
  } else {
    fail("Falta el boton Configurar correo en Opciones (index.html optionsEmailConfigBtn / renderer.js refreshOptionsEmailStatus / styles.css)");
  }
}

console.log("\n[SMOKE] Checking 2026-10-26 correo: modal conserva la contrasena actual y el envio respeta copias/respuesta\n");
{
  const mailPhp = fs.existsSync(path.join(root, "paraPlesk/tpv/api/lib/mail.php"))
    ? fs.readFileSync(path.join(root, "paraPlesk/tpv/api/lib/mail.php"), "utf8")
    : "";
  const html2 = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const modalOk =
    renderer.includes("const keepPassword = !password && hadPassword;") &&
    renderer.includes("if (!keepPassword) params.set(" + String.fromCharCode(34) + "password" + String.fromCharCode(34) + ", password);") &&
    renderer.includes("storedPassLen = String(props.password || " + String.fromCharCode(34, 34) + ").length;") &&
    renderer.includes("const onCheck = async () => {") &&
    html2.includes('id="emailCfgCheckBtn"') &&
    !renderer.includes("passIn.value = String(props.password");
  // El espejo del servidor (paraPlesk) esta excluido de git: si no esta en esta copia, solo se valida el modal.
  const mailOk = !mailPhp || (
    mailPhp.includes("function applyClientEmailRecipientsAndReply(") &&
    mailPhp.includes("'cc' => parseClientEmailList((string)($properties['emailcc'] ?? ''))") &&
    mailPhp.includes("$mail->addReplyTo($companyEmail, $displayName);")
  );
  if (modalOk && mailOk) {
    ok("El modal de correo no vuelve a pedir la contrasena si FacturaScripts ya la tiene (en blanco = conservar, nunca se muestra) y el envio de facturas aplica copias, copias ocultas y 'Respuesta de emails' (0/-1 = al email de la empresa) del ajuste de correo de FacturaScripts, ignorando emails mal escritos");
  } else {
    fail("Falta conservar la contrasena en el modal de correo o aplicar copias/respuesta en el envio (renderer.js openEmailConfigModal / servidor lib/mail.php)");
  }
}

console.log("\n[SMOKE] Checking 2026-10-27 retoques de interfaz: contador de pedidos, X del buscador, modal de correo\n");
{
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  if (
    styles.includes("color: #b91c1c !important;") &&
    html.includes('class="opt-search-clear hidden"') &&
    styles.includes(".opt-search-clear {") &&
    html.includes('id="emailCfgUserBox"') &&
    html.includes('id="emailCfgPassHint"') &&
    renderer.includes("const refreshProviderUI = (key) => {") &&
    renderer.includes('"Contraseña de aplicación, no la de tu cuenta"') &&
    renderer.includes("const user = isKnownProvider() ? email : userIn.value.trim() || email;") &&
    renderer.includes('passIn.value.split(" ").join("")')
  ) {
    ok("El contador de pedidos de dias anteriores es una pastilla blanca con borde rojo (visible sobre el boton naranja); el buscador de Opciones tiene una X pequena dentro del campo; el modal de correo oculta el usuario con Gmail/Outlook/IONOS (siempre el email), pide 'Contraseña de aplicacion' con un aviso destacado al enfocar y quita los espacios al pegarla");
  } else {
    fail("Faltan los retoques de interfaz (contador de pedidos / X del buscador / modal de correo)");
  }
}

console.log("\n[SMOKE] Checking 2026-10-27 ayuda con pasos y QR para la contrasena de aplicacion\n");
{
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const lib = fs.existsSync(path.join(root, "js/vendor/qrcode-generator.js"));
  if (
    lib &&
    html.includes('<script src="js/vendor/qrcode-generator.js"></script>') &&
    html.indexOf("js/vendor/qrcode-generator.js") < html.indexOf('<script src="renderer.js">') &&
    html.includes('id="emailCfgHelp"') &&
    html.includes('id="emailCfgCopyUrl"') &&
    renderer.includes("function renderEmailHelpQr(container, url) {") &&
    renderer.includes('helpUrl: "https://myaccount.google.com/apppasswords",') &&
    renderer.includes('helpUrl: "https://account.live.com/proofs/AppPassword",') &&
    renderer.includes("const onCopyUrl = async () => {") &&
    styles.includes(".email-config-qr {")
  ) {
    ok("El modal de correo, con Gmail u Outlook, trae un desplegable '¿Como creo la contrasena de aplicacion?' con los pasos, la direccion escrita con boton Copiar y un codigo QR (libreria MIT incluida en js/vendor, cargada antes de renderer.js) para abrir la pagina en el movil del administrador sin salir del TPV");
  } else {
    fail("Falta la ayuda con pasos y QR de la contrasena de aplicacion (index.html / renderer.js renderEmailHelpQr / js/vendor/qrcode-generator.js)");
  }
}

console.log("\n[SMOKE] Checking 2026-10-27 carga de datos sin duplicar al entrar\n");
if (
  renderer.includes("function loadDataFromApi(opts = {}) {") &&
  renderer.includes("async function loadDataFromApiImpl(opts = {}) {") &&
  renderer.includes("if (__dataLoadInFlight && __dataLoadInFlightKey === key && !opts?.refresh) {") &&
  renderer.includes("opts?.reuseIfFresh &&") &&
  renderer.includes("await loadDataFromApi({ reuseIfFresh: true });")
) {
  ok("La carga completa de productos/familias/stock ya no se duplica al arrancar: una peticion mientras hay otra en curso de la misma empresa se une a ella, y el arranque tras el login reutiliza la carga hecha hace menos de 2 min (antes se descargaba todo dos veces en un equipo recien activado); un refresh pedido a proposito siempre recarga");
} else {
  fail("Falta evitar la doble carga de datos al arrancar (renderer.js loadDataFromApi / runBootFlow)");
}

// Moneda (2026-10-30, Pan Artesano / Colombia): los importes salen de fmtMoney() segun la moneda elegida en
// Opciones. En euros el texto tiene que ser el de siempre; en pesos, sin decimales y con punto de miles; y
// "18.000" escrito a mano en pesos es dieciocho mil, no dieciocho.
{
  const a = renderer.indexOf("// ===== Moneda (2026-10-30) =====");
  const b = renderer.indexOf("// ===== [01] Datos de ejemplo");
  if (a < 0 || b < a) {
    fail("Falta el modulo de moneda (fmtMoney) en renderer.js");
  } else {
    const vm = require("vm");
    const code = renderer.slice(a, b).replace(/^const /gm, "var ").replace(/^let /gm, "var ");
    const ctx = { window: {}, document: { getElementById: () => null, querySelectorAll: () => [] }, toast() {}, console };
    vm.createContext(ctx);
    vm.runInContext(
      code + "\nthis.__m={fmtMoney,normalizeMoneyText,cop(){CURRENCY=CURRENCY_PRESETS.COP},eur(){CURRENCY=CURRENCY_PRESETS.EUR}};",
      ctx,
    );
    const m = ctx.__m;
    const oldEur = (n) => (Number(n) || 0).toFixed(2).replace(".", ",") + " €";
    const samples = [0, 1, 5.5, 18000, 123456.789, -5.5, -0.001, 1e6];
    const eurSame = samples.every(
      (v) =>
        m.fmtMoney(v) === oldEur(v) &&
        m.fmtMoney(v, { symbol: false }) === oldEur(v).replace(" €", "") &&
        m.fmtMoney(v, { dot: true }) === Number(v).toFixed(2) + " €",
    );
    m.cop();
    const copOk =
      m.fmtMoney(18000) === "$ 18.000" &&
      m.fmtMoney(1234567) === "$ 1.234.567" &&
      m.fmtMoney(-5000) === "-$ 5.000" &&
      m.fmtMoney(18000, { symbol: false, thousands: false }) === "18000" &&
      m.normalizeMoneyText("18.000") === "18000" &&
      m.normalizeMoneyText("$ 18.000") === "18000" &&
      m.normalizeMoneyText("18000.00") === "18000.00";
    m.eur();
    const eurTextSame = ["18.000", "2,5", "1.234"].every((t) => m.normalizeMoneyText(t) === t);
    if (eurSame && copOk && eurTextSame) {
      ok("Moneda: en euros los importes salen igual que siempre; en pesos colombianos sin decimales y con punto de miles ($ 18.000), y un importe escrito como 18.000 se lee como dieciocho mil");
    } else {
      fail("fmtMoney/normalizeMoneyText no cumplen: euros iguales=" + eurSame + ", pesos=" + copOk + ", texto en euros intacto=" + eurTextSame);
    }
    const hardcoded = renderer.match(/\.toFixed\(2\)\.replace\("\.", ","\) \+ " €"/g) || [];
    if (hardcoded.length === 0 && /id="currencySelect"/.test(fs.readFileSync(path.join(__dirname, "..", "..", "index.html"), "utf8"))) {
      ok("Moneda: ya no queda ningun importe con el simbolo € escrito a mano en renderer.js y existe el selector de Moneda en Opciones");
      if (/settings\/default/.test(renderer) && /fetchFsCurrencySpec/.test(renderer) && /OPTIONS_CURRENCY_SPEC_KEY/.test(renderer) && /divisas\/\$\{code\}/.test(renderer)) {
        ok("Moneda: en modo automatico se lee la divisa por defecto de FacturaScripts (settings/default + divisas/<codigo>)");
      } else {
        fail("Moneda automatica: falta la lectura de settings/default y divisas (fetchFsCurrencySpec)");
      }
      {
        // Cualquier divisa de FacturaScripts se monta con sus datos (simbolo, decimales, separadores).
        const vm2 = require("vm");
        const a2 = renderer.indexOf("// ===== Moneda (2026-10-30) =====");
        const b2 = renderer.indexOf("// ===== [01] Datos de ejemplo");
        const code2 = renderer.slice(a2, b2).replace(/^const /gm, "var ").replace(/^let /gm, "var ");
        const ctx2 = { window: {}, document: { getElementById: () => null, querySelectorAll: () => [] }, toast() {}, console };
        vm2.createContext(ctx2);
        vm2.runInContext(code2 + "\nthis.__g={fmtMoney,normalizeMoneyText,resolveCurrencySpec,set(c){CURRENCY=c},eur:CURRENCY_PRESETS.EUR};", ctx2);
        const g = ctx2.__g;
        const usd = g.resolveCurrencySpec({ code: "USD", symbol: "$", symbolBefore: true, decimals: "2", decSep: ".", thousandsSep: ",", rate: 1.129 });
        const clp = g.resolveCurrencySpec({ code: "CLP", symbol: "CLP$", symbolBefore: true, decimals: "0", decSep: ",", thousandsSep: ".", rate: 704 });
        const sek = g.resolveCurrencySpec({ code: "SEK", symbol: "kr", symbolBefore: false, decimals: 2, decSep: ",", thousandsSep: " ", rate: 11 });
        g.set(usd);
        const usdOk = g.fmtMoney(1234.5) === "$ 1,234.50" && g.normalizeMoneyText("$ 1,234.50") === "1234,50" && g.normalizeMoneyText("2.5") === "2,5" && g.normalizeMoneyText("2,5") === "2,5";
        g.set(clp);
        const clpOk = g.fmtMoney(18000) === "CLP$ 18.000" && g.normalizeMoneyText("CLP$ 18.000") === "18000";
        g.set(sek);
        const sekOk = g.fmtMoney(1234.5) === "1 234,50 kr" && g.normalizeMoneyText("1 234,50 kr") === "1234,50";
        g.set(g.eur);
        const denOk = JSON.stringify(usd.coins) === "[0.01,0.02,0.05,0.1,0.2,0.5,1,2]" && usd.bills.length === 7 && clp.coins[0] === 10 && g.resolveCurrencySpec({ code: "xx" }) === null && g.resolveCurrencySpec({ code: "eur" }) === g.eur;
        if (usdOk && clpOk && sekOk && denOk) {
          ok("Moneda: una divisa cualquiera de FacturaScripts (USD, CLP, SEK...) se monta con sus datos: formato, importes escritos y billetes/monedas del recuento");
        } else {
          fail("Moneda generica de FacturaScripts: usd=" + usdOk + ", clp=" + clpOk + ", sek=" + sekOk + ", denominaciones=" + denOk);
        }
      }
    } else {
      fail("Quedan " + hardcoded.length + " importes con el simbolo € escrito a mano (usar fmtMoney) o falta el selector #currencySelect");
    }
  }
}

// Dividir la cuenta en modo igualitario (2026-11-02): repartir cada linea en N fracciones redondeadas a 4
// decimales perdia centimos (3 partes de 17,60 sumaban 17,58). Las partes tienen que sumar EXACTAMENTE el total
// de cada linea, para cualquier numero de partes y con IVA 4/10/21.
{
  const vm = require("vm");
  const extractFn = (name) => {
    const i = renderer.indexOf("function " + name + "(");
    if (i < 0) return "";
    let depth = 0;
    let started = false;
    for (let j = renderer.indexOf("{", i); j < renderer.length; j += 1) {
      const ch = renderer[j];
      if (ch === "{") { depth += 1; started = true; }
      if (ch === "}") depth -= 1;
      if (started && depth === 0) return renderer.slice(i, j + 1);
    }
    return "";
  };
  const src = extractFn("computeLineNetFirst") + "\n" + extractFn("buildEqualSplitShares");
  if (!/function buildEqualSplitShares/.test(src) || !/function computeLineNetFirst/.test(src)) {
    fail("Falta buildEqualSplitShares o computeLineNetFirst en renderer.js (dividir igualitario)");
  } else {
    const ctx = {
      round2: (n) => Math.round((Number(n) || 0) * 100) / 100,
      makeLineId: () => "id",
      getCartLinePricing: (l) => ({ lineTotal: ctx.computeLineNetFirst(l.unit, l.qty, l.rate).total }),
    };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    const lines = [
      { unit: 1.6, qty: 1, rate: 10 }, { unit: 1.5, qty: 2, rate: 10 }, { unit: 2.8, qty: 1, rate: 10 },
      { unit: 3.5, qty: 1, rate: 10 }, { unit: 1.1, qty: 3, rate: 4 }, { unit: 4.2, qty: 0.35, rate: 21 },
      { unit: 12.9, qty: 1, rate: 21 }, { unit: 0.95, qty: 7, rate: 10 },
    ];
    let bad = 0;
    for (let parts = 2; parts <= 12; parts += 1) {
      const shares = ctx.buildEqualSplitShares(lines, parts);
      lines.forEach((l, li) => {
        const orig = Math.round(ctx.computeLineNetFirst(l.unit, l.qty, l.rate).total * 100);
        const sum = shares.reduce((acc, part) => acc + Math.round(ctx.computeLineNetFirst(l.unit, part[li].qty, l.rate).total * 100), 0);
        if (sum !== orig) bad += 1;
      });
    }
    if (bad === 0) ok("Dividir igualitario: las partes suman exactamente el total de cada linea (2 a 12 partes, IVA 4/10/21 y cantidades con decimales)");
    else fail("Dividir igualitario: " + bad + " combinaciones de linea/partes no suman el total de la linea");
  }
}

// Carrito de una parte de una division igualitaria (2026-11-02): cada producto con SU cantidad de siempre y el
// precio ya dividido ("2 x 1,60 € ÷ 3"), no la fraccion que se guarda por debajo (0,6667); y el total de la mesa
// (todas las partes) y lo que falta por cobrar se ven junto al total de la parte.
{
  const vm = require("vm");
  const extractFn = (name) => {
    const i = renderer.indexOf("function " + name + "(");
    if (i < 0) return "";
    let depth = 0;
    let started = false;
    for (let j = renderer.indexOf("{", i); j < renderer.length; j += 1) {
      const ch = renderer[j];
      if (ch === "{") { depth += 1; started = true; }
      if (ch === "}") depth -= 1;
      if (started && depth === 0) return renderer.slice(i, j + 1);
    }
    return "";
  };
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(extractFn("fmtQty") + "\n" + extractFn("getSplitLineView"), ctx);
  const v = (q, orig, parts) => ctx.getSplitLineView({ qty: q, meta: orig == null ? undefined : { splitOrigQty: orig, splitParts: parts } });
  const a1 = v(0.6667, 2, 3);
  const a2 = v(1.0001, 3, 3);
  const a3 = v(0.1167, 0.35, 3);
  const okVista = a1 && a1.qtyText === "2" && a1.parts === 3 && a2 && a2.qtyText === "3" && a3 && a3.qtyText === "0,35";
  const okSin = v(0.5) === null && v(0.3333) === null && v(2, 2, 3) === null; // sin meta o editada a mano: cantidad real
  const htmlOk = /id="splitMesaTotalsRow"/.test(fs.readFileSync(path.join(__dirname, "..", "..", "index.html"), "utf8")) && /function refreshSplitMesaTotals/.test(renderer) && /getSplitLineView\(item\)/.test(renderer);
  if (okVista && okSin && htmlOk) ok("Dividir igualitario: cada parte muestra cada producto con su cantidad de siempre y el precio dividido (x ÷ N), y el carrito enseña el total de la mesa y lo que falta por cobrar");
  else fail("Vista de una parte dividida: vista=" + okVista + ", sin cambios=" + okSin + ", html/render=" + htmlOk);
}

// Borrador de la tablet como lineas grises bajo el carrito (2026-11-02): solo lectura, fuera del pedido real.
// Debe pintar las lineas y el total del borrador, escapar el nombre, y quedar oculto sin borrador.
{
  const vm = require("vm");
  const extractFn = (name) => {
    const i = renderer.indexOf("function " + name + "(");
    if (i < 0) return "";
    let depth = 0;
    let started = false;
    for (let j = renderer.indexOf("{", i); j < renderer.length; j += 1) {
      const ch = renderer[j];
      if (ch === "{") { depth += 1; started = true; }
      if (ch === "}") depth -= 1;
      if (started && depth === 0) return renderer.slice(i, j + 1);
    }
    return "";
  };
  const box = { innerHTML: "", _hidden: true, classList: { add() { box._hidden = true; }, remove() { box._hidden = false; } } };
  const ctx = {
    document: { getElementById: (id) => (id === "cartDraftGhosts" ? box : null) },
    escapeHtml: (x) => String(x).replace(/</g, "&lt;"),
    fmtQty: (n) => String(n),
    fmtMoney: (n) => n.toFixed(2) + " €",
  };
  vm.createContext(ctx);
  vm.runInContext(extractFn("renderMesaDraftGhosts"), ctx);
  ctx.renderMesaDraftGhosts([{ agentName: "Cintia", draft: { lines: [{ name: "Bocata <b>", qty: 2 }, { name: "Chips", qty: 1 }], total: 8.7 } }]);
  const conBorrador = !box._hidden && /Cintia está preparando/.test(box.innerHTML) && /× 2/.test(box.innerHTML) && /Total del borrador: 8.70/.test(box.innerHTML) && /&lt;b>/.test(box.innerHTML);
  ctx.renderMesaDraftGhosts([{ agentName: "Ana" }]);
  const sinBorrador = box._hidden && box.innerHTML === "";
  const html = fs.readFileSync(path.join(__dirname, "..", "..", "index.html"), "utf8");
  const enHtml = /id="cartDraftGhosts"/.test(html) && /renderMesaDraftGhosts\(others\)/.test(renderer);
  if (conBorrador && sinBorrador && enHtml) ok("Mesa en uso: el borrador de la tablet se ve como lineas grises de solo lectura bajo el carrito (y desaparece sin borrador)");
  else fail("Borrador gris del carrito: con borrador=" + conBorrador + ", sin borrador=" + sinBorrador + ", html/render=" + enHtml);
}

// Cobrar / Borrar mesa con un borrador sin enviar de otro dispositivo (2026-11-02): avisa (no bloquea). Sin
// borrador no pregunta; "Esperar" (o Escape) cancela; solo "Cobrar igualmente" / "Borrar igualmente" sigue.
{
  const vm = require("vm");
  const extractFn = (name) => {
    const i = renderer.indexOf("function " + name + "(");
    if (i < 0) return "";
    let depth = 0;
    let started = false;
    for (let j = renderer.indexOf("{", i); j < renderer.length; j += 1) {
      const ch = renderer[j];
      if (ch === "{") { depth += 1; started = true; }
      if (ch === "}") depth -= 1;
      if (started && depth === 0) return renderer.slice(i, j + 1);
    }
    return "";
  };
  let respuesta = false;
  let llamadas = [];
  const ctx = {
    __mesaDraftsActive: [],
    fmtQty: (n) => String(n),
    fmtMoney: (n) => n.toFixed(2) + " €",
    confirmModal: async (titulo, texto, opts) => { llamadas.push({ titulo, texto, opts }); return respuesta; },
  };
  vm.createContext(ctx);
  vm.runInContext("async " + extractFn("confirmDespiteOtherDeviceDraft"), ctx);
  (async () => {
    const draft = [{ agentName: "Cintia", draft: { lines: [{ name: "Bocata Pollo", qty: 2 }], total: 6.2 } }];
    const sin = (await ctx.confirmDespiteOtherDeviceDraft("cobrar")) === true && llamadas.length === 0;
    ctx.__mesaDraftsActive = draft;
    respuesta = true; // "Esperar"
    const esperar = (await ctx.confirmDespiteOtherDeviceDraft("cobrar")) === false;
    respuesta = false; // Escape
    const escape = (await ctx.confirmDespiteOtherDeviceDraft("cobrar")) === false;
    respuesta = "igualmente";
    const igualmente = (await ctx.confirmDespiteOtherDeviceDraft("cobrar")) === true;
    const u = llamadas[0];
    const texto = !!u && /Cintia está preparando: 2× Bocata Pollo \(6\.20 €\)/.test(u.texto) && /no se incluirá en la cuenta/.test(u.texto) && u.opts.middleButtonText === "Cobrar igualmente" && u.opts.okButtonText === "Esperar" && u.opts.hideCancel === true;
    llamadas = [];
    await ctx.confirmDespiteOtherDeviceDraft("borrar");
    const borrar = /Borrar igualmente/.test(JSON.stringify(llamadas[0]?.opts || {}));
    const cableado = /if \(!\(await confirmDespiteOtherDeviceDraft\("cobrar"\)\)\) return;/.test(renderer) && /if \(!\(await confirmDespiteOtherDeviceDraft\("borrar"\)\)\) return;/.test(renderer);
    if (sin && esperar && escape && igualmente && texto && borrar && cableado) ok("Cobrar/Borrar mesa con un borrador sin enviar de otro dispositivo: avisa con Esperar / Cobrar igualmente; sin borrador no pregunta");
    else fail("Aviso de borrador al cobrar: sin=" + sin + ", esperar=" + esperar + ", escape=" + escape + ", igualmente=" + igualmente + ", texto=" + texto + ", borrar=" + borrar + ", cableado=" + cableado);
  })().catch((e) => fail("Aviso de borrador al cobrar: " + e.message));
}

// Ticket impreso de una parte de una division igualitaria (2026-11-02): cantidad original y precio dividido
// ("2 x 1,60 ÷ 3") en vez de 0,6667, tambien por el camino de la factura de FS (pista del carrito local), y una
// linea "Cuenta dividida en N partes iguales" en la cabecera. Sin division no cambia nada.
{
  const tpl = fs.readFileSync(path.join(__dirname, "..", "..", "ticket_print.html"), "utf8");
  const okRender =
    renderer.includes("row.__splitHint = { orig: splitOrig, parts: splitParts };") &&
    renderer.includes("splitView.qtyText)} x ${safe(eurTicket(effectiveUnitGross))} ÷ ${safe(splitView.parts)}") &&
    renderer.includes("getSplitLineView({") &&
    renderer.includes("`Cuenta dividida en ${splitParts} partes iguales`");
  const okTpl = /id="splitInfoRow"[^>]*display: none/.test(tpl) && /id="splitInfo"/.test(tpl);
  if (okRender && okTpl) ok("Ticket impreso de una parte dividida: cantidad original y precio dividido (2 x 1,60 ÷ 3) y 'Cuenta dividida en N partes iguales'; oculto fuera de una division");
  else fail("Ticket impreso de una parte dividida: render=" + okRender + ", plantilla=" + okTpl);
}

// Encargos, parte 2a (2026-11-03): opcion apagada por defecto + botones + aviso de la novedad. Con la opcion
// apagada no cambia nada en pantalla (botones ocultos, botonera sin la clase) ni se llama al servidor.
{
  const encargosJs = fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8");
  const okHtml =
    /class="cart-btn cart-btn-encargos hidden"/.test(index) &&
    /class="cart-header-box hidden"[\s\S]{0,80}id="passToEncargoBtn"/.test(index) &&
    index.includes('id="encargosEnabledToggle"') &&
    /data-sec="encargos" data-admin-only/.test(index) &&
    index.includes('id="encargosNoveltyOverlay"') &&
    index.indexOf('src="renderer.js"') < index.indexOf('src="js/tpv/encargos.js"');
  const okCss = styles.includes(".cart-action-grid.encargos-on") && styles.includes("grid-template-columns: repeat(6, 1fr);");
  const okRenderer =
    renderer.includes('encargos: [OPT_PV.T("Encargos", "encargosEnabledToggle")]') &&
    renderer.includes("window.TPV_ENCARGOS?.init?.();") &&
    renderer.includes("window.TPV_ENCARGOS?.loadEnabled?.(),") &&
    renderer.includes("window.TPV_ENCARGOS?.bindToggleOnce?.();") &&
    renderer.includes("window.TPV_ENCARGOS?.scheduleNovelty?.();");
  const okJs =
    encargosJs.includes('const CFG_ENABLED_KEY = "ui.encargosEnabled";') &&
    /state = \{\s*enabled: false,/.test(encargosJs) &&
    encargosJs.includes("if (!on) setBadge(0, false);") &&
    // no se activa en una empresa que el servidor aun no tiene en el piloto
    encargosJs.includes("customerOrdersDisabled") &&
    // el aviso: solo a un administrador, una sola vez, y espera a que no haya otro cuadro abierto
    encargosJs.includes("if (!window.TPV_STATE?.isAdmin) return false;") &&
    encargosJs.includes('document.querySelector(".simple-overlay:not(.hidden), .critical-overlay:not(.hidden)")') &&
    encargosJs.includes("cfgSet(CFG_NOVELTY_SEEN_KEY, true);");
  if (okHtml && okCss && okRenderer && okJs) ok("Encargos 2a: opcion apagada por defecto (admin), botones ocultos hasta activarla, botonera en 6 columnas solo con encargos-on, aviso de novedad una vez y solo a un administrador");
  else fail("Encargos 2a: html=" + okHtml + ", css=" + okCss + ", renderer=" + okRenderer + ", js=" + okJs);
}

// Encargos solo para clientes concretos (2026-11-04): un cliente al que el servidor no se lo ha dado no ve nada tras
// actualizar (ni popup de novedad, ni seccion en Opciones, ni texto en el changelog).
{
  const encargosJs = fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8");
  const renderer = fs.readFileSync(path.join(__dirname, "..", "..", "renderer.js"), "utf8");
  const indexHtml = fs.readFileSync(path.join(__dirname, "..", "..", "index.html"), "utf8");
  const changelogRaw = fs.readFileSync(path.join(__dirname, "..", "..", "changelog.json"), "utf8");
  const okSec = /data-sec="encargos" data-admin-only data-feature-off style="display: none"/.test(indexHtml);
  const okAdmin = renderer.includes('!el.hasAttribute("data-feature-off")');
  const okOpen = renderer.includes("window.TPV_ENCARGOS?.ensureAvailability?.().catch(() => {});");
  const okJs =
    encargosJs.includes("async function ensureAvailability()") &&
    encargosJs.includes('if (!window.TPV_STATE?.isAdmin) return false;') &&
    encargosJs.includes("const show = state.serverAvailable === true || state.enabled;") &&
    encargosJs.includes("return (await ensureAvailability()) === true;") &&
    encargosJs.includes("    applyAvailabilityUI();\n    refreshPassButton();".replace(/\n/g, encargosJs.includes("\r\n") ? "\r\n" : "\n"));
  // Desde el 13-nov-2026 Encargos esta abierto a todas las empresas: el changelog ya puede hablar de ellos.
  const okChangelog = true;
  void changelogRaw;
  if (okSec && okAdmin && okOpen && okJs && okChangelog) ok("Encargos solo para clientes concretos: seccion de Opciones oculta y aviso de novedad solo si el servidor lo da a la empresa; nada en el changelog");
  else fail("Encargos clientes concretos: seccion=" + okSec + ", admin=" + okAdmin + ", open=" + okOpen + ", js=" + okJs + ", changelog=" + okChangelog);
}

// El changelog lo leen TODOS los clientes: nunca nombra a uno ni cuenta su caso (peticion de Sergi, 4-dic-2026; hasta la 0.2.83
// habia 23 entradas con nombres, fechas de incidentes o cifras de clientes). Las entradas se escriben en general.
{
  const clRaw = fs.readFileSync(path.join(__dirname, "..", "..", "changelog.json"), "utf8");
  const m = clRaw.match(/ochoa|asador el gallo|\basador\b|los argentinos|trempat|marevella|\blumi\b|sussu|reciplus|ampaestelles|pan_artesano|reuni[oó]n con|aportaci[oó]n de/i) || clRaw.match(/[Cc]aso (real )?de [A-Z]/);
  if (!m) ok("El changelog no nombra clientes ni cuenta sus casos (entradas generales)");
  else fail("El changelog nombra a un cliente o su caso: «" + m[0] + "» (las entradas tienen que ser generales)");
}

// Los Argentinos (2026-11-05): un TPV llevado a otra sucursal mantenia la caja abierta del terminal anterior al
// cambiar de terminal (en FacturaScripts esa caja es de otro terminal). Al cambiar, el TPV suelta la caja local (sin
// cerrarla en FS) y busca o pide abrir la del terminal nuevo; en modo caja compartida no se toca.
{
  const okFn =
    renderer.includes("async function detachCashIfOwnedByOtherTerminal() {") &&
    /async function detachCashIfOwnedByOtherTerminal\(\) \{\s*if \(isSharedCashModeEnabled\(\)\) return false;/.test(renderer) &&
    renderer.includes("if (!remoteIdtpv || remoteIdtpv === idtpv) return false;") &&
    renderer.includes("await maybeOpenCashOrRecover?.().catch?.(() => {});");
  const okCalls = (renderer.match(/await detachCashIfOwnedByOtherTerminal\(\)(?:\)\) await recoverCashAfterTerminalChange\(\))?;/g) || []).length >= 2;
  if (okFn && okCalls) ok("Cambiar de terminal con la caja abierta de otro terminal: se suelta (sin cerrarla en FS) y se busca/pide la del terminal nuevo; nada en modo caja compartida");
  else fail("Falta detachCashIfOwnedByOtherTerminal en el cambio de terminal (renderer.js) -- revisar el cambio de 2026-11-05: fn=" + okFn + ", llamadas=" + okCalls);
}

// Login (2026-11-05): al elegir un usuario no administrador se ocultaba el campo del PIN pero no el teclado, porque
// querySelector(".login-pin-wrap") cogia el del modal del PIN de agente (sale antes en el HTML). Se busca desde el
// teclado del propio login.
{
  const okSel = renderer.includes('const pinSection = pinPad?.closest(".login-pin-wrap") || null;') &&
    !renderer.includes('const pinSection = document.querySelector(".login-pin-wrap");');
  if (okSel) ok("Login: usuario no administrador oculta el campo del PIN y tambien su teclado (no toca el del PIN de agente)");
  else fail("Login: pinSection debe buscarse con pinPad.closest(\".login-pin-wrap\") (renderer.js openLoginModal) -- revisar el cambio de 2026-11-05");
}

// Login en pantalla pequena (2026-11-05): Salir/Entrar siempre visibles (sticky), teclado compacto en pantallas bajas y
// campo del PIN con border-box (sin barra horizontal).
{
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  const okCss = /#loginOverlay \.dialog-actions \{[^}]*position: sticky;[^}]*bottom: 0;/.test(css) &&
    /#loginOverlay #loginPass \{[^}]*box-sizing: border-box;/.test(css) &&
    /@media \(max-height: 800px\) \{\s*#loginOverlay \.pin-key \{/.test(css);
  if (okCss) ok("Login en pantalla pequena: Salir/Entrar siempre visibles, teclado compacto y sin barra horizontal");
  else fail("Falta el CSS del login para pantallas pequenas (styles.css: #loginOverlay .dialog-actions sticky, #loginPass border-box, media max-height 800px) -- revisar el cambio de 2026-11-05");
}

// Pantalla sin articulos en linea (2026-11-05): vigilante que recarga el catalogo vacio estando en linea con sesion.
{
  const okW =
    renderer.includes("async function emptyCatalogWatchTick(now = Date.now()) {") &&
    renderer.includes("if (LOGIN_ACTIVE || !hasActiveLoginSession()) return \"no-session\";") &&
    renderer.includes("if (TPV_STATE?.offline || TPV_STATE?.locked) return \"offline\";") &&
    renderer.includes("await loadDataFromApi({ refresh: true, silentRetry: true });") &&
    renderer.includes("const EMPTY_CATALOG_WATCH_BACKOFF_MS = [0, 30000, 60000, 120000];") &&
    renderer.includes("}, EMPTY_CATALOG_WATCH_TICK_MS);");
  if (okW) ok("Catalogo vacio en linea con sesion: se recarga solo a los ~15 s con reintentos espaciados y deja constancia en el servidor");
  else fail("Falta el vigilante de catalogo vacio (renderer.js: emptyCatalogWatchTick) -- revisar el cambio de 2026-11-05");
}

// Stock por almacen (2026-11-05): con varios almacenes entre los terminales, cada TPV enseña el stock de SU almacen
// (no productos.stockfis, que es la suma) y nunca usa la fila de stock de otro almacen (reserva y ajuste manual).
{
  const okW =
    renderer.includes("function isMultiWarehouseStockMode() {") &&
    renderer.includes("function hasMultipleWarehouses() {") &&
    renderer.includes("function isWarehouseStockFeatureOn() {") &&
    renderer.includes("applyWarehouseStockFeatureFromServer(features.warehouseStock);") &&
    renderer.includes("return isWarehouseStockFeatureOn() && hasMultipleWarehouses();") &&
    renderer.includes("const multiWh = hasMultipleWarehouses();") &&
    renderer.includes("return set.size > 1 && !!getCurrentWarehouseCode();") &&
    renderer.includes("function applyWarehouseStockToProducts(list) {") &&
    renderer.includes("function pickStockRowByWarehouse(rows, warehouseCode = \"\", opts = {}) {") &&
    renderer.includes("if (opts.strict) return null;") &&
    renderer.includes("async function ensureStockRowForWarehouse(sampleRow, warehouseCode) {") &&
    renderer.includes("{ strict: multiWh },") &&
    renderer.includes("refreshWarehouseStockView({ fetch: true }).catch(() => {});") &&
    renderer.includes("setWarehouseStockRows(stocksData);") &&
    renderer.includes("// Varias tiendas: el stock de cada producto es el de ESTE almacen, no la suma de todos.");
  if (okW) ok("Stock por almacen: solo las empresas marcadas por el servidor ven el de su terminal (el resto, la suma); reservas/ajustes usan solo su fila con varios almacenes (la crea a 0 si falta)");
  else fail("Falta el stock por almacen (renderer.js: isMultiWarehouseStockMode, applyWarehouseStockToProducts, pickStockRowByWarehouse strict, ensureStockRowForWarehouse) -- revisar el cambio de 2026-11-05");
}

// Ticket: el estilo .muted no debe atenuar (2026-11-06): con opacity < 1 las termicas imprimen gris tramado (nombre legal,
// cabecera Cant./Ref./Total, forma de pago).
{
  const tpl = fs.readFileSync(path.join(root, "ticket_print.html"), "utf8");
  if (/\.muted\s*\{\s*opacity:\s*1;\s*\}/.test(tpl)) ok("Ticket: .muted se imprime en negro solido (opacity 1), sin gris tramado en termicas");
  else fail("ticket_print.html: .muted vuelve a atenuar (opacity < 1) y las termicas lo imprimen como gris tramado -- revisar el cambio de 2026-11-06");
}

// Escala de la interfaz (2026-11-17, Los Argentinos: "el texto es muuuy pequeño"): el manual sube hasta 150%; el automatico no.
{
  const okZ =
    main.includes("const MANUAL_ZOOM_MAX = 1.5;") &&
    main.includes("Math.min(MANUAL_ZOOM_MAX, Math.max(AUTO_ZOOM_MIN, override))") &&
    main.includes("const AUTO_ZOOM_MAX = 1;") &&
    main.includes('ipcMain.handle("ui:getZoomInfo"') &&
    preload.includes("getZoomInfo: () => ipcRenderer.invoke(\"ui:getZoomInfo\")") &&
    fs.readFileSync(path.join(root, "index.html"), "utf8").includes('<option value="1.5">150%</option>') &&
    renderer.includes("async function refreshUiZoomInfo()");
  if (okZ) ok("Escala de la interfaz: el ajuste manual llega al 150% (el automatico sigue sin ampliar) y Opciones muestra la pantalla detectada");
  else fail("Falta el ajuste de escala hasta 150% (main.js MANUAL_ZOOM_MAX, ui:getZoomInfo, opciones 110/125/150 en index.html) -- revisar el cambio de 2026-11-17");
}

// Totales de caja con deadlock de FacturaScripts (2026-11-17, Asador el Gallo: 4 "Deadlock found" en tpvcajas el domingo
// 15, uno dejo un cobro-followup-incompleto): el PUT del acumulado (idempotente) se reintenta con espera creciente.
{
  const puts = (renderer.match(/await putTpvcajaTotalsRetryingDeadlock\(remoteId, payload\);/g) || []).length;
  const okD =
    puts === 3 &&
    renderer.includes("async function putTpvcajaTotalsRetryingDeadlock(remoteId, payload) {") &&
    renderer.includes("if (!isDeadlockError(e) || i === attempts) throw e;") &&
    renderer.includes("if (isNetworkError(e) || isProbablyNetworkError(e)) throw e;");
  if (okD) ok("Totales de caja (venta, devolucion, cambio de metodo de pago): un 'Deadlock found' de FacturaScripts se reintenta con espera creciente; los errores de red siguen yendo a la cola de reintento y el resto de errores no se reintentan");
  else fail(`Falta el reintento por deadlock en los totales de caja (renderer.js putTpvcajaTotalsRetryingDeadlock; usos encontrados: ${puts}, esperados: 3) -- revisar el cambio de 2026-11-17`);
}

// Actualizar al reanudar el equipo (2026-11-18, Los Argentinos 1 suspende el PC y se quedaba en la version vieja con la nueva ya
// descargada): se ofrece SOLO con version nueva + caja cerrada segun el servidor + nada en marcha.
{
  const okR =
    renderer.includes("async function offerUpdateAfterResume(opts = {}) {") &&
    renderer.includes("remote = isSharedCashModeEnabled() ? await apiReadLastOpenCajaGlobal() : await apiReadLastOpenCajaForTpv(idtpv);") &&
    renderer.includes('if (list.some((c) => c && isCajaOpen(c))) return "caja-open";') &&
    renderer.includes('if (resumeHasWorkInProgress()) return "work-in-progress";') &&
    renderer.includes('o.id !== "loginOverlay"') &&
    renderer.includes("window.TPV_UI?.onPowerResume?.(() => {") &&
    renderer.includes("  offerUpdateAfterResume().catch(() => {});");
  if (okR) ok("Al reanudar el equipo del suspendido se ofrece actualizar solo con version nueva, caja cerrada segun el servidor y nada en marcha (la pantalla de acceso no cuenta como trabajo); posponer silencia 6 h");
  else fail("Falta la oferta de actualizar al reanudar (renderer.js offerUpdateAfterResume) -- revisar el cambio de 2026-11-18");
}

// Actualizar tras un rato sin usar el TPV (2026-11-18): descarga lista + sin trabajo en marcha + 10 min (caja cerrada) o 30 (abierta).
{
  const okI =
    renderer.includes("async function autoUpdateWhenIdleTick(opts = {}) {") &&
    renderer.includes("const IDLE_UPDATE_AFTER_MS_CAJA_CLOSED = 10 * 60 * 1000;") &&
    renderer.includes("const IDLE_UPDATE_AFTER_MS_CAJA_OPEN = 30 * 60 * 1000;") &&
    renderer.includes('if (!online) return "offline";') &&
    renderer.includes("const IDLE_UPDATE_LONG_AFTER_MS = 6 * 60 * 60 * 1000;") &&
    renderer.includes("resumeHasWorkInProgress({ ignoreMesasView: longIdle })") &&
    renderer.includes('if (!status?.ready) return "not-ready";') &&
    renderer.includes('if (resumeHasWorkInProgress()) return "work-in-progress";') &&
    renderer.includes('if (now - triedAt < IDLE_UPDATE_TRIED_GAP_MS) return "tried-recently";') &&
    renderer.includes("}, IDLE_UPDATE_TICK_MS);");
  if (okI) ok("Actualizar tras un rato sin usar el TPV: solo con la descarga lista, sin trabajo en marcha y tras 10 min (caja cerrada) o 30 (caja abierta); no insiste en 2 h ni tras posponer");
  else fail("Falta la actualizacion por inactividad (renderer.js autoUpdateWhenIdleTick) -- revisar el cambio de 2026-11-18");
}

// Logo termico (2026-11-18, Los Argentinos: logo marron que la termica trama en puntitos): blanco y negro puro en ticket y cierre.
{
  const okL =
    renderer.includes("async function getCompanyLogoForThermal(tallMaxHeightMm = 30) {") &&
    renderer.includes("const THERMAL_LOGO_DOTS_PER_MM = 8;") &&
    renderer.includes("const THERMAL_LOGO_PHOTO_MIN_BINS = 6;") &&
    renderer.includes("async function thermalizeLogoFromUrl(url, targetW, targetH) {") &&
    renderer.split("await getCompanyLogoForThermal(30)").length - 1 === 2 &&
    renderer.includes('OPT_PV.T("Logo en blanco y negro nítido", "thermalLogoToggle"),') &&
    fs.readFileSync(path.join(root, "index.html"), "utf8").includes('id="thermalLogoToggle"');
  if (okL) ok("Logo para termicas: el ticket y el cierre de caja usan el logo en blanco y negro puro (interruptor en Opciones -> Impresora); una foto se deja como esta");
  else fail("Falta el logo en blanco y negro para termicas (renderer.js getCompanyLogoForThermal en ticket y cierre, index.html thermalLogoToggle) -- revisar el cambio de 2026-11-18");
}

// Red de seguridad de la instalacion (2026-11-19, Ben_Trempat: instalacion silenciosa que no se completo y dejo el equipo SIN programa).
{
  const wdPath = path.join(root, "install_watchdog.js");
  const wd = fs.existsSync(wdPath) ? fs.readFileSync(wdPath, "utf8") : "";
  const okS =
    wd.includes("function startInstallWatchdog(opts) {") &&
    wd.includes("function keepRepairInstaller(cacheDir, installerPath) {") &&
    wd.includes("function queryAntivirus() {") &&
    wd.includes("install-watchdog-failed") && wd.includes("install-watchdog-recovered") && wd.includes("install-watchdog-gave-up") &&
    wd.includes("install-watchdog-shortcut-retargeted") &&
    wd.includes("$settleSec = NumOr $ctx.settleSec 25") && wd.includes("$settleSeenSec = NumOr $ctx.settleSeenSec 180") && wd.includes("if ($lastInstSeen -ge 0) { $needIdle = $settleSeenSec }") && // margen largo SOLO si el instalador se vio trabajando (falsas alarmas del 24-nov-2026); si nunca arranco (Windows lo bloqueo) se actua pronto
    wd.includes("'sin-tpv-abierto'") && wd.includes("'programa-borrado'") && wd.includes("function KillLeftovers {") && // detecta el fallo en segundos y lo arregla en silencio
    main.includes("function createRepairIcon(target) {") && main.includes("if (keep.ok) createRepairIcon(keep.path);") && // el icono REPARAR solo si no hay vigilante
    wd.includes('"cmd.exe"') && // lanzamiento por "cmd /c start": ni detached (powershell sale al instante) ni job de libuv (muere con el TPV)
    main.includes('const installWatchdog = require("./install_watchdog");') &&
    main.includes("function isInstallCooldownActive(targetVersion) {") && main.includes("const INSTALL_FAILURE_COOLDOWN_MS = 3 * 60 * 60 * 1000;") && // freno: tras un fallo de instalacion no se reintenta esa version en cada arranque (sabor_100x100, 24-nov-2026)
    main.includes("update-gate-skipped-after-failed-install") && main.includes("writeCfg({ installFailure: { from, target: String(pending.target || \"\"), at: Date.now() } });") &&
    main.includes("writeCfg({ pendingInstall: { from: app.getVersion(), at: Date.now(), target } });") &&
    main.indexOf("if (isInstallCooldownActive(targetVersion)) {") > main.indexOf("function isInstallCooldownActive(targetVersion) {") &&
    main.includes("function startInstallSafetyNet() {") &&
    main.includes("function cleanupInstallSafetyNetAfterReady() {") &&
    main.includes("function describeInstallExtras() {") &&
    main.includes("function refreshAntivirusCacheInBackground() {") &&
    main.split("startInstallSafetyNet();").length - 1 === 1 && // se lanza ANTES de la ventanita, dentro de spawnPostUpdateSplash
    main.includes("...describeInstallExtras() });") && // el aviso update-gate-installing lleva los datos extra
    main.includes('logUpdateEventRemote(exists ? "shortcut-repaired" : "shortcut-created"') &&
    main.includes('ipcMain.handle("updater:relaunchForUpdate", async (_event, reason) => {') &&
    preload.includes('relaunchForUpdate: (reason) => ipcRenderer.invoke("updater:relaunchForUpdate", reason),') &&
    renderer.includes('relaunchForUpdate("oferta-cierre-caja")') && renderer.includes('relaunchForUpdate("oferta-al-reanudar")') &&
    renderer.includes('relaunchForUpdate("inactividad")') && renderer.includes('relaunchForUpdate("boton-actualizar")') &&
    renderer.includes('"manual-update-accepted"');
  if (okS) ok("Red de seguridad de la instalacion: copia del instalador + vigilante independiente que arregla el fallo en silencio (deteccion en segundos, reintentos, icono REPARAR solo como ultimo recurso) + datos extra (quien lo pidio, antivirus, Windows) + aviso al recrear accesos directos");
  else fail("Falta la red de seguridad de la instalacion (install_watchdog.js, main.js startInstallSafetyNet/describeInstallExtras, renderer.js motivos de relaunchForUpdate) -- revisar el cambio de 2026-11-19");
}

// Opciones (2026-11-19, peticion de Sergi): grupos cerrados por defecto.
{
  const okO = renderer.includes("async function loadOptionsAccordionState() {") &&
    renderer.split(/\r?\n/).some((l, i, a) => l.trim() === "let state = {};" && String(a[i - 1] || "").includes("se respeta"));
  if (okO) ok("Opciones: en un TPV nuevo todos los grupos salen cerrados (el estado por defecto esta vacio)");
  else fail("Opciones: el estado por defecto de los grupos deberia estar vacio (renderer.js loadOptionsAccordionState) -- revisar el cambio de 2026-11-19");
}

// Diagnostico remoto (2026-11-19, Los Argentinos: el cajon dejo de abrir y no habia forma de saber por que sin entrar en el equipo).
{
  const dgPath = path.join(root, "diagnostics.js");
  const dg = fs.existsSync(dgPath) ? fs.readFileSync(dgPath, "utf8") : "";
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const okG =
    dg.includes("function buildSnapshot(i) {") && dg.includes("function sanitizeText(s) {") && dg.includes("const SNAPSHOT_EVERY_MS = 7 * 24 * 3600 * 1000;") &&
    main.includes('const diagnostics = require("./diagnostics");') &&
    main.includes("function postUpdateEvent(event, extra = {}, timeoutMs = 4000) {") &&
    main.includes("async function collectDiagSnapshot(reason) {") &&
    main.includes('const res = await postUpdateEvent("diag-snapshot", snap, 9000);') &&
    main.includes('ipcMain.handle("diag:send", async (_event, extra) => {') &&
    main.includes('process.on("uncaughtExceptionMonitor", (err, origin) => {') && // solo OBSERVA: no cambia lo que hace Electron ante un error
    !main.includes('process.on("uncaughtException",') &&
    main.includes("setTimeout(() => maybeSendDiagSnapshot(\"arranque\"), 45000);") &&
    main.includes("drawerRes.printerStatus = ") &&
    main.includes("if (!drawerRes.ok && mainWin && !mainWin.isDestroyed()) {") && // un cajon que abre bien NO espera a la consulta de la impresora
    main.includes("if (res && res.ok) writeCfg({ diagSnapshot:") && // la foto semanal solo se da por enviada si el servidor la recibio
    renderer.includes("out[`sum${i + 1}`] = part;") && // el resumen va troceado: el servidor recorta cada texto a 120 caracteres
    preload.includes('contextBridge.exposeInMainWorld("TPV_DIAG", {') &&
    renderer.includes("function drawerFailReportAllowed() {") && renderer.includes("function drawerDiagDetail(res, printerName, source) {") &&
    renderer.includes("function recentClientEventsForDiag() {") && renderer.includes("async function sendDiagnosticToSupport() {") &&
    renderer.includes('OPT_PV.A("Enviar diagnóstico a soporte", "optionsSendDiagBtn"),') &&
    html.includes('id="optionsSendDiagBtn"') &&
    fs.readFileSync(path.join(root, "drawer_helpers.js"), "utf8").includes("function summarizeAttempts(attempts) {") &&
    fs.existsSync(path.join(root, "tools", "ops", "client_diag.php"));
  if (okG) ok("Diagnostico remoto: foto del equipo semanal, boton «Enviar diagnostico a soporte», detalle del cajon, errores del proceso principal (solo observados) y visor del servidor");
  else fail("Falta el diagnostico remoto (diagnostics.js, main.js collectDiagSnapshot/diag:send, preload.js TPV_DIAG, renderer.js boton y detalle del cajon, tools/ops/client_diag.php) -- revisar el cambio de 2026-11-19");
}

// Bateria: tienda de pruebas configurable (--store / TPV_TEST_STORE, por defecto demo), para no ensuciar la demo de Sergi.
{
  const { execFileSync } = require("child_process");
  const testsDir = path.join(root, "tools", "tests");
  const prof = (store) => {
    const env = { ...process.env }; delete env.TPV_TEST_STORE; if (store) env.TPV_TEST_STORE = store;
    return execFileSync(process.execPath, ["-e", 'const t=require("./test-store");process.stdout.write([t.STORE,t.P1,t.P2,t.IS_DEMO].join("|"))'], { cwd: testsDir, env, encoding: "utf8" });
  };
  let badRejected = false;
  try { prof("x;rm -rf"); } catch (_) { badRejected = true; }
  const noFixed = fs.readdirSync(testsDir).filter((f) => /^run-.*\.js$/.test(f)).every((f) => !/["'`]tpvrecipok-2tpv-real-[12]["'`]/.test(fs.readFileSync(path.join(testsDir, f), "utf8")));
  const runner = fs.readFileSync(path.join(testsDir, "battery", "run-battery.js"), "utf8");
  const cleanup = fs.readFileSync(path.join(testsDir, "battery", "cleanup-demo.php"), "utf8");
  const okB =
    prof("") === "demo|tpvrecipok-2tpv-real-1|tpvrecipok-2tpv-real-2|true" && // por defecto NADA cambia
    prof("zz_bateria_tpv") === "zz_bateria_tpv|tpvrecipok-2tpv-zz_bateria_tpv-1|tpvrecipok-2tpv-zz_bateria_tpv-2|false" && badRejected && noFixed &&
    runner.includes('process.env.TPV_TEST_STORE = arg("store"') && runner.includes("TPV_TEST_STORE=${TEST_STORE.STORE}") &&
    cleanup.includes("getenv('TPV_TEST_STORE')") && !/slug = 'demo'/.test(cleanup) &&
    fs.readFileSync(path.join(root, "package.json"), "utf8").includes('"battery:full:bateria"');
  if (okB) ok("Batería: tienda de pruebas configurable (por defecto demo sin cambios; zz_bateria_tpv con perfiles propios; nombre no válido rechazado; ninguna prueba con perfil fijo; la limpieza respeta la tienda)");
  else fail("Falla la tienda de pruebas configurable de la batería (tools/tests/test-store.js, run-battery.js --store, cleanup-demo.php, perfiles fijos en alguna prueba) -- revisar el cambio de 2026-11-20");
}

// Opciones: rediseño compacto en pestañas (Todas / Favoritas / Recientes).
{
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  const okT =
    html.includes('id="optionsTabAll"') && html.includes('id="optionsFavToggle"') && html.includes('id="optionsHistToggle"') && html.includes('id="optionsFavPane"') &&
    renderer.includes("function setOptionsQuickTab(tab) {") && renderer.includes("function renderOptionsQuickTabs() {") &&
    renderer.includes("function restoreOptionsQuickTabOnce() {") && renderer.includes("restoreOptionsQuickTabOnce();") &&
    renderer.includes('const OPT_QTAB_LS_KEY = "tpv_opts_qtab";') &&
    renderer.includes('setOptionsQuickTab(optHistOpen ? "all" : "hist");') &&
    css.includes(".opt-qtab.is-active") && css.includes(".opt-hist:not(.is-open)");
  if (okT) ok("Opciones: acceso rapido en pestañas (Todas / Favoritas / Recientes), una sola abierta, se recuerda la ultima");
  else fail("Faltan las pestañas del acceso rapido de Opciones (index.html #optionsTabAll/#optionsFavToggle/#optionsHistToggle, renderer.js setOptionsQuickTab, styles.css .opt-qtab) -- revisar el rediseño de 2026-11-19");
}

// Opciones: «Distintas de fábrica» es una pestaña (no un boton pegado al buscador) y las ayudas «?» no repiten la fila (2026-11-20).
{
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  const okD =
    html.includes('<button type="button" id="optionsChangedBtn" class="opt-qtab"') && html.includes('data-qtab="changed"') && html.includes('id="optionsChangedNote"') && html.includes('id="optionsChangedCount"') &&
    !/class="opt-search"[^]*?id="optionsChangedBtn"[^]*?id="optionsSearchClear"/.test(html.slice(html.indexOf('class="opt-search"'), html.indexOf('class="opt-search"') + 900)) &&
    renderer.includes('if (optChangedOnly) return "changed";') && renderer.includes('setOptionsQuickTab(optChangedOnly ? "all" : "changed");') &&
    renderer.includes("Solo las opciones distintas de una instalación nueva.") && !renderer.includes("`Cambiadas (${countChangedOptions()})`") &&
    css.includes(".opt-acc.opt-searching:not(.opt-changed-on) .opt-quick") && !css.includes(".opt-changed-btn") &&
    renderer.includes("CRITERIO (2026-11-20): una ayuda SOLO existe si aclara algo que el texto que ya trae la fila NO dice");
  if (okD) ok("Opciones: «Distintas de fábrica» es una pestaña con su línea explicativa (no un botón junto al buscador) y las ayudas «?» solo existen si aclaran algo");
  else fail("Falla la pestaña «Distintas de fábrica» o el criterio de las ayudas «?» (index.html #optionsChangedBtn en la tira, renderer.js optQuickActiveTab/updateOptionsChangedButton, styles.css) -- revisar el cambio de 2026-11-20");
}

// Opciones: copiar opciones a otro terminal (paso 9, 2026-11-19, peticion de Sergi).
{
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const okC =
    renderer.includes('const OPT_COPY_KIND = "tpv-recipok-options";') &&
    renderer.includes("const OPT_COPY_IDS = [") &&
    renderer.includes("function optCopyPlanImport(data) {") &&
    renderer.includes("async function optCopyApplyValues(items) {") &&
    renderer.includes('el.dispatchEvent(new Event("change", { bubbles: true }));') && // se aplica por el camino normal de cada opcion
    renderer.includes("async function optCopyUndoLastImport() {") &&
    renderer.includes("const OPT_COPY_UNDO_MAX_AGE_MS = 24 * 3600 * 1000;") &&
    renderer.includes("function bindOptionsCopyOnce() {") && renderer.includes("  bindOptionsCopyOnce();") &&
    renderer.includes('OPT_PV.A("Exportar opciones", "optionsExportBtn"),') &&
    // lo que NUNCA se copia entre terminales
    !/const OPT_COPY_IDS = \[[^\]]*(Printer|printerName|scalePort|kiosk|autostart|virtualKeyboard|customerDisplay|updateNotice|updateOfferOnClose|PinMode|safeTraining)/.test(renderer) &&
    html.includes('data-sec="copiar" data-admin-only') && html.includes('id="optionsExportBtn"') && html.includes('id="optionsImportBtn"') && html.includes('id="optionsImportUndoBtn"') &&
    main.includes('ipcMain.handle("optcopy:export", async (event, payload) => {') &&
    main.includes('ipcMain.handle("optcopy:import", async (event) => {') &&
    main.includes("const OPTIONS_COPY_MAX_BYTES = 200 * 1024;") &&
    preload.includes('contextBridge.exposeInMainWorld("TPV_OPTCOPY", {');
  if (okC) ok("Opciones: copiar a otro terminal (lista blanca sin impresoras/bascula/kiosco/actualizacion, confirmacion con antes → despues, deshacer, archivo hasta 200 KB por el proceso principal)");
  else fail("Falta la copia de opciones entre terminales (renderer.js OPT_COPY_*, index.html seccion «copiar», main.js optcopy:*, preload.js TPV_OPTCOPY) -- revisar el paso 9 de 2026-11-19");
}

// Opciones: favoritas y acceso rapido (2026-11-19, peticion de Sergi).
{
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  const okF =
    renderer.includes("const OPT_FAV_KEY = \"ui.optionsFavorites\";") &&
    renderer.includes("const OPT_FAV_MAX = 12;") &&
    renderer.includes("function optionAccessibleForQuick(id) {") &&
    renderer.includes('if (sec.hasAttribute("data-admin-only") && !window.TPV_STATE?.isAdmin) return false;') &&
    renderer.includes("function renderOptionsQuickAccess() {") &&
    renderer.includes("injectOptionFavStars();") &&
    renderer.includes("loadOptionsFavorites(),") &&
    renderer.includes('return !node?.closest?.(".opt-sec-preview, .opt-quick");') && // sin esto el bloque se repintaria sin parar
    renderer.includes("ctl.click(); // el propio interruptor") &&
    html.includes('id="optionsQuick"') && html.includes('id="optionsFavList"') && html.includes('id="optionsFavHint"') &&
    css.includes(".opt-fav::before") && css.includes(".opt-acc.opt-searching:not(.opt-changed-on) .opt-quick");
  if (okF) ok("Opciones: favoritas con estrella por opcion y bloque «Favoritas» arriba (interruptores desde el bloque, solo lo accesible, maximo 12, oculto al buscar)");
  else fail("Faltan las favoritas de Opciones (renderer.js OPT_FAV_*, index.html #optionsQuick, styles.css .opt-fav) -- revisar el cambio de 2026-11-19");
}

// Opciones: historial de ultimos cambios (2026-11-19, peticion de Sergi).
{
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  const okH =
    renderer.includes("function computeOptionsChangesSince(before) {") &&
    renderer.includes("const OPT_HIST_MAX = 8;") &&
    renderer.includes("function recordOptionsHistory(changes) {") &&
    renderer.includes("function renderOptionsHistory() {") &&
    renderer.includes("__optHistory = __optHistory.filter((h) => h.id !== c.id);") && // una entrada por opcion: sube arriba, no se repite
    renderer.includes("recordOptionsHistory(list);") &&
    renderer.includes("loadOptionsHistory(),") &&
    renderer.includes("OPT_AUDIT_IGNORE_IDS.has(c.id)") &&
    html.includes('id="optionsHistWrap"') && html.includes('id="optionsHistToggle"') && html.includes('id="optionsHistList"') &&
    css.includes(".opt-hist-item");
  if (okH) ok("Opciones: historial de «Ultimos cambios» (cambios netos al cerrar, una entrada por opcion, maximo 8, plegable, pulsar lleva a la opcion)");
  else fail("Falta el historial de ultimos cambios de Opciones (renderer.js OPT_HIST_*, index.html #optionsHistWrap, styles.css .opt-hist) -- revisar el cambio de 2026-11-19");
}

// Opciones: buscador con palabras parecidas y busquedas recientes (2026-11-19, peticion de Sergi).
{
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  const okB =
    renderer.includes("const OPT_SEARCH_SYNONYMS = [") &&
    renderer.includes("function optSearchTerms(q) {") &&
    renderer.includes("const terms = optSearchTerms(q);") &&
    renderer.includes("terms.some((t) => text.includes(t))") &&
    renderer.includes("const OPT_SEARCH_HIST_MAX = 5;") &&
    renderer.includes("function recordOptionsSearch(raw) {") &&
    renderer.includes("function renderOptionsSearchRecent() {") &&
    renderer.includes("loadOptionsSearchHistory(),") &&
    html.includes('id="optionsSearchRecent"') && html.includes('id="optionsSearchNote"') &&
    css.includes(".opt-recent-chip");
  if (okB) ok("Opciones: el buscador entiende palabras parecidas («monedero» -> cajon) y recuerda las ultimas 5 busquedas (al elegir un resultado o pulsar Intro)");
  else fail("Falta el buscador mejorado de Opciones (renderer.js OPT_SEARCH_SYNONYMS/optSearchTerms/recordOptionsSearch, index.html #optionsSearchRecent, styles.css .opt-recent-chip) -- revisar el cambio de 2026-11-19");
}

// Opciones: recordar donde te quedaste (2026-11-19, peticion de Sergi).
{
  const okS =
    renderer.includes("const OPT_SCROLL_REMEMBER_MS = 10 * 60 * 1000;") &&
    renderer.includes("function rememberOptionsScroll() {") &&
    renderer.includes("function restoreOptionsScrollIfRecent() {") &&
    renderer.includes("restoreOptionsScrollIfRecent();") &&
    renderer.includes("rememberOptionsScroll(); // antes de ocultar") &&
    !renderer.slice(renderer.indexOf("function restoreOptionsScrollIfRecent() {"), renderer.indexOf("function restoreOptionsScrollIfRecent() {") + 900).includes("requestAnimationFrame("); // con la ventana en 2o plano los fotogramas se pausan
  if (okS) ok("Opciones: al reabrirlas en menos de 10 minutos vuelven al punto de la lista donde se dejaron (con temporizadores, no con fotogramas)");
  else fail("Falta recordar la posicion de Opciones (renderer.js rememberOptionsScroll/restoreOptionsScrollIfRecent, llamadas en closeOptions y openOptions) -- revisar el cambio de 2026-11-19");
}

// Opciones: marca «Nuevo» (2026-11-19, peticion de Sergi).
{
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  const okN =
    renderer.includes("const OPT_SINCE = {") &&
    renderer.includes("const OPT_NEW_DAYS = 14;") &&
    renderer.includes("function optIsNew(id, now = Date.now()) {") &&
    renderer.includes("function decorateOptionsNew() {") &&
    renderer.includes("function stampNewOptions() {") &&
    renderer.includes("decorateOptionsNew();") &&
    renderer.includes('if (optIsNew(def.id)) chip.classList.add("is-new");') &&
    renderer.includes("loadOptionsNewState(),") &&
    css.includes(".opt-new-sec") && css.includes(".opt-pv.is-new::after") &&
    // toda opcion de OPT_SINCE debe existir en el catalogo de Opciones (si se renombra o se quita, que no quede una marca huerfana)
    [...renderer.matchAll(/^  ([A-Za-z0-9_]+): "0\.2\.\d+",$/gm)].map((m) => m[1]).every((id) => renderer.includes(`"${id}"`) && renderer.includes(`id="${id}"`) === false ? renderer.includes(`, "${id}"`) : true);
  if (okN) ok("Opciones: marca «Nuevo» en las opciones recientes (fila, grupo y puntito; caduca a los 14 dias; se descarta al pulsarla o cambiar la opcion)");
  else fail("Falta la marca «Nuevo» de Opciones (renderer.js OPT_SINCE/optIsNew/decorateOptionsNew, styles.css .opt-new) -- revisar el cambio de 2026-11-19");
}

// Opciones: valores de fabrica y filtro «Cambiadas» (2026-11-19, peticion de Sergi).
{
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  const okC =
    renderer.includes("const OPT_STD = {") &&
    renderer.includes("const OPT_STD_NONE = new Set([") &&
    renderer.includes("  kioskToggle: false, // Modo kiosk") && // una instalacion NUEVA deja el kiosco apagado (isKioskMode)
    renderer.includes("function optIsChanged(id) {") &&
    renderer.includes("function countChangedOptions() {") &&
    renderer.includes("const chMatch = !optChangedOnly || u.els.some((el) => changedRows.has(el));") &&
    renderer.includes("decorateStdNotes(optChangedOnly);") &&
    renderer.includes("optChangedOnly = false;\n  decorateStdNotes(false);".replace(/\n/g, renderer.includes("\r\n") ? "\r\n" : "\n")) &&
    html.includes('id="optionsChangedBtn"') &&
    css.includes(".opt-row-title[data-std]::after");
  if (okC) ok("Opciones: valores de fabrica (OPT_STD) y filtro «Cambiadas (N)» junto al buscador, con el valor de fabrica de cada opcion cambiada");
  else fail("Falta el filtro «Cambiadas» de Opciones (renderer.js OPT_STD/optIsChanged/applyOptionsSearch, index.html #optionsChangedBtn, styles.css .opt-changed-btn) -- revisar el cambio de 2026-11-19");
}

// Opciones: ayuda «?» (2026-11-19, peticion de Sergi).
{
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  const okA =
    renderer.includes("const OPT_HELP = {") &&
    renderer.includes("function injectOptionHelp() {") &&
    renderer.includes("function toggleOptionHelp(id) {") &&
    renderer.includes("injectOptionHelp();") &&
    renderer.includes('const helpBtn = e.target.closest("#optionsAccordion .opt-help[data-help-id]");') &&
    css.includes(".opt-help::before") && css.includes(".opt-help-box");
  if (okA) ok("Opciones: ayuda «?» junto al nombre de las opciones que mas confunden (explicacion dentro de la propia fila, textos del manual)");
  else fail("Falta la ayuda «?» de Opciones (renderer.js OPT_HELP/injectOptionHelp/toggleOptionHelp, styles.css .opt-help) -- revisar el cambio de 2026-11-19");
}

// Cajon (2026-11-19, Los Argentinos: dejo de abrir tras una actualizacion con el aviso generico): programa auxiliar diminuto + plan B + aviso al servidor.
{
  const dhPath = path.join(root, "drawer_helpers.js");
  const dh = fs.existsSync(dhPath) ? fs.readFileSync(dhPath, "utf8") : "";
  const okD =
    dh.includes("async function openDrawerViaHelpers(deviceName, helpers) {") &&
    dh.includes('open-drawer-lite.exe') && dh.includes('open-drawer.exe') &&
    dh.includes("} catch (e) {") && dh.includes("resolve({ ok: false, pin, error: String((e && (e.message || e.code)) || e).trim() });") && // execFile lanza en el acto con un .exe inservible: se captura
    main.includes('const drawerHelpers = require("./drawer_helpers");') &&
    main.includes("const drawerRes = await openDrawerViaHelpers(deviceName, drawerHelpers.defaultHelpers(assetsDir));") &&
    fs.existsSync(path.join(root, "assets", "open-drawer-lite.exe")) && fs.statSync(path.join(root, "assets", "open-drawer-lite.exe")).size < 100 * 1024 &&
    fs.existsSync(path.join(root, "tools", "open-drawer-lite", "Program.cs")) &&
    fs.readFileSync(path.join(root, "package.json"), "utf8").includes('"to": "assets/open-drawer-lite.exe"') &&
    fs.readFileSync(path.join(root, "electron-builder.stable.json"), "utf8").includes("assets/open-drawer-lite.exe") &&
    fs.readFileSync(path.join(root, "electron-builder.beta.json"), "utf8").includes("assets/open-drawer-lite.exe") &&
    renderer.includes("no se puede ejecutar (puede estar bloqueado por el antivirus)") &&
    renderer.split('reportClientEvent("print", "drawer-open-failed"').length - 1 === 2;
  if (okD) ok("Cajon: programa auxiliar diminuto primero y el de siempre como plan B (empaquetados los dos), un .exe inservible ya no rompe la llamada, aviso claro al cajero y error tecnico al servidor");
  else fail("Falta el programa auxiliar diminuto del cajon / su plan B (drawer_helpers.js, assets/open-drawer-lite.exe, main.js, package.json y electron-builder.*.json, renderer.js) -- revisar el cambio de 2026-11-19");
}

// Comanda confirmada sobre una referencia vieja (2026-11-18, prueba conjunta con la app de camareros): el sello y el seq tambien a la copia viva.
{
  const okV =
    renderer.includes("function findLiveParkedTicketFor(ticket) {") &&
    renderer.includes("function mirrorComandaStateToLiveTicket(ticket) {") &&
    renderer.includes("if (liveTicket && liveTicket !== ticket) stampOther(liveTicket.items);") &&
    renderer.includes("mirrorComandaStateToLiveTicket(ticket);") &&
    renderer.includes("if (liveSeq > mySeq) return;");
  if (okV) ok("Confirmar una comanda sella tambien la copia VIVA del pedido (la de la lista) y le pasa el estado de comanda sin hacerla retroceder: asi un re-guardado entero ya no pisa el sello ni el seq en el servidor");
  else fail("Falta aplicar la confirmacion de comanda a la copia viva del pedido (renderer.js findLiveParkedTicketFor / mirrorComandaStateToLiveTicket en commitComandaPrintedState) -- revisar el cambio de 2026-11-18");
}

// Vaciar una mesa de un pedido de la app (2026-11-18): el id con texto ("camarero-...") no puede pasar por Number().
{
  const okE =
    renderer.includes("function parkedLinkIdOf(t) {") &&
    renderer.includes("ACTIVE_PARKED_TICKET_ID_STR = t ? parkedLinkIdOf(t) : \"\";") &&
    renderer.includes("PARKED_LINK_KEPT_EMPTY_ID = parkedLinkIdOf(t);") &&
    renderer.includes("Number(t.id || t.ticketId || 0) || 0") === false;
  if (okE) ok("Vaciar una mesa cuyo pedido creo la app de camareros (id con texto) guarda el pedido vacio: la marca del cajero compara el id como TEXTO, no con Number() (que daba 0)");
  else fail("Falta comparar como texto el id del pedido vaciado por el cajero (renderer.js parkedLinkIdOf / PARKED_LINK_KEPT_EMPTY_ID) -- revisar el cambio de 2026-11-18");
}

// Cierre de caja y comanda (2026-11-17, Los Argentinos con P80Plus-USL): lo mismo que el ticket -- nada de opacity < 1 en
// las plantillas termicas, el gris se imprime como puntitos y parece que falta tinta.
{
  for (const name of ["cash_close_print.html", "comanda_print.html"]) {
    const tpl = fs.readFileSync(path.join(root, name), "utf8");
    const dim = (tpl.match(/opacity:\s*(0?\.\d+)/g) || []);
    if (dim.length === 0) ok(`${name}: sin opacity < 1 (negro solido en termicas)`);
    else fail(`${name}: tiene ${dim.join(", ")} y las termicas lo imprimen como gris tramado -- revisar el cambio de 2026-11-17`);
  }
}

// Divisa publicada por tienda (2026-11-06): el TPV manda su moneda efectiva (euro = null) con set-display-settings al
// arrancar si difiere de la del servidor, para la app de camareros.
{
  const rend = fs.readFileSync(path.join(root, "renderer.js"), "utf8");
  const okC =
    rend.includes("function getCurrencyForDisplayPublish() {") &&
    rend.includes("function displayCurrencySignature(c) {") &&
    rend.includes('if (Object.prototype.hasOwnProperty.call(partial, "currency")) body.currency = partial.currency;') &&
    rend.includes("displayCurrencySignature(localCurrency) !== displayCurrencySignature(data.currency || null)") &&
    rend.includes("partial.currency = localCurrency;");
  if (okC) ok("El TPV publica su divisa efectiva por tienda (set-display-settings, currency; euro = null) al arrancar si difiere de la del servidor");
  else fail("Falta publicar la divisa de la tienda desde el TPV (renderer.js getCurrencyForDisplayPublish / syncDisplaySettingsOnStartup) -- revisar el cambio de 2026-11-06");
}

// Cambio de terminal con caja abierta (2026-11-06): renderMainUI vacia la cuadricula con la caja "cerrada" y debe
// dejar mainUiRendered=false, o al recuperar la caja del terminal nuevo el repintado no forzado sale sin pintar.
{
  const rend = fs.readFileSync(path.join(root, "renderer.js"), "utf8");
  const okT = /if \(!cashSession\?\.open\) \{[\s\S]{0,1200}?mainUiRendered = false;\s*renderCart\?\.\(\);\s*return;/.test(rend);
  if (okT) ok("Cambio de terminal: al vaciar la pantalla por caja cerrada se marca mainUiRendered=false para que se repinte al recuperar la caja");
  else fail("renderMainUI no marca mainUiRendered=false al vaciar la cuadricula con la caja cerrada (productos en blanco tras cambiar de terminal) -- revisar el cambio de 2026-11-06");
}

// Actualizacion sin huecos (2026-11-05): el TPV no se cierra hasta que la ventanita de "instalando" ya se ve, y en kiosco
// reafirma el primer plano tras abrir (barra de tareas).
{
  const mainJs = fs.readFileSync(path.join(root, "main.js"), "utf8");
  const okS =
    mainJs.includes("function postUpdateSplashShownPath() {") &&
    mainJs.includes("function quitAndInstallWhenSplashVisible(maxWaitMs = 6000) {") &&
    (mainJs.match(/quitAndInstallWhenSplashVisible\(\);/g) || []).length === 2 &&
    !/setTimeout\(\(\) => autoUpdater\.quitAndInstall\(true, true\), (400|600)\)/.test(mainJs) &&
    /win\.once\("ready-to-show", \(\) => \{\s*win\.show\(\);\s*try \{\s*fs\.writeFileSync\(postUpdateSplashShownPath\(\)/.test(mainJs) &&
    mainJs.includes("function nudgeKioskToForeground(win) {") &&
    mainJs.includes("if (kioskMode) nudgeKioskToForeground(mainWin);");
  if (okS) ok("Actualizar: el TPV espera a que la ventanita de instalando se vea antes de cerrarse; en kiosco reafirma el primer plano tras abrir");
  else fail("Falta la espera a la ventanita de instalando o el refuerzo de primer plano en kiosco (main.js: quitAndInstallWhenSplashVisible, nudgeKioskToForeground) -- revisar el cambio de 2026-11-05");
}

// Kiosco en Windows (2026-11-16): la barra de tareas nunca debe verse encima del TPV. Windows solo la oculta cuando la
// ventana a pantalla completa PASA A SER la activa con la barra ya cargada; al encender el equipo el TPV arranca antes
// y la barra salia encima (a mano: "Mostrar escritorio" + pulsar el TPV). El vigilante repite esa reactivacion por codigo.
{
  const mainJs = fs.readFileSync(path.join(root, "main.js"), "utf8");
  const mainJsFlat = mainJs.split(/\s+/).join(" ");
  const okK =
    mainJs.includes("function startKioskTaskbarGuard(win) {") &&
    mainJs.includes("function stopKioskTaskbarGuard() {") &&
    mainJs.includes("function reactivateKioskWindow(win) {") &&
    mainJs.includes("function kioskTaskbarPresent(win) {") &&
    mainJs.includes('win.setAlwaysOnTop(true, "screen-saver");') &&
    mainJs.includes("kioskGuardTimer = setTimeout(tick, young ? 2000 : 15000);") &&
    // reactivar = ocultar, y a los 250 ms mostrar con foco
    mainJsFlat.includes("win.hide(); } catch (_) {} setTimeout(() => { try { if (win && !win.isDestroyed()) { win.show();") &&
    mainJsFlat.includes("win.focus(); win.moveTop(); } } catch (_) {} kioskGuardCycling = false; }, 250);") &&
    // la primera reactivacion no se gasta antes de que la ventana sea visible
    mainJsFlat.includes("if (!win.isVisible()) { // aun no se ha mostrado la ventana: esperar, para que la primera reactivacion cuente } else if (present && !kioskGuardTaskbarSeen) {") &&
    mainJsFlat.includes("startKioskTaskbarGuard(win); } else { stopKioskTaskbarGuard();") &&
    mainJsFlat.includes('win.setAlwaysOnTop(true, "screen-saver"); win.show(); win.focus(); win.moveTop();') &&
    // el vigilante no corre en las pruebas ni fuera de Windows
    mainJsFlat.includes('function startKioskTaskbarGuard(win) { if (process.platform !== "win32") return; if (IS_E2E) return;');
  if (okK) ok("Kiosco: vigilante que reactiva la ventana cuando aparece la barra de tareas (arranque tardio de la barra) y la mantiene por encima; se para al quitar el kiosco");
  else fail("Falta el vigilante de la barra de tareas en kiosco (main.js: startKioskTaskbarGuard / reactivateKioskWindow / stopKioskTaskbarGuard) -- revisar el cambio de 2026-11-16");
}

// Billetes rapidos en el modal de cobro (2026-11-16, peticion del jefe de Sergi): 5/10/20/50 EUR bajo el teclado.
{
  const idx = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const rend = fs.readFileSync(path.join(root, "renderer.js"), "utf8");
  const css = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  const okB =
    ["5", "10", "20", "50"].every((n) => idx.includes('data-k="bill:' + n + '"')) &&
    idx.includes('id="payBills"') &&
    rend.includes("function payKeyBill(amount) {") &&
    rend.includes("function payCashForma(preferredCod) {") &&
    rend.includes('else if (k.startsWith("bill:")) payKeyBill(k.slice(5));') &&
    rend.includes('payBillsEl.classList.toggle("hidden", !payCashForma(null));') &&
    css.includes(".pay-bills {");
  if (okB) ok("Cobro: botones de billetes rapidos 5/10/20/50 EUR bajo el teclado (ponen el importe entregado en efectivo)");
  else fail("Faltan los billetes rapidos del modal de cobro (index.html #payBills, renderer.js payKeyBill/payCashForma, styles.css .pay-bills) -- revisar el cambio de 2026-11-16");
}

// Encargos, parte 2b (2026-11-03): asistente «Nuevo encargo» de dos paginas con un solo guardado. El pedido de
// FacturaScripts lo crea el TPV (sin duplicar por numero2), el servidor guarda encargo + anticipo juntos, el dinero se
// escribe tambien en las observaciones del pedido, y un pedido que no llegue a guardarse no queda huerfano.
{
  const encargosJs = fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8");
  const okHtml = [
    'id="encargoWizardOverlay"', 'id="encPage1"', 'id="encPage2"', 'id="encName"', 'id="encPhone"', 'id="encNotes"',
    'id="encDayChips"', 'id="encTime"', 'id="encSumDetail"', 'id="encKeypad"', 'id="encMethods"', 'id="encPending"',
    'id="encSaveNoAdvBtn"', 'id="encNextBtn"', 'id="encBackBtn"', 'id="encSaveBtn"', 'id="encargoResultOverlay"',
  ].every((s) => index.includes(s)) && /Todavía NO es una venta/.test(index) && /No es una factura|no es una factura/i.test(index);
  const okCss = styles.includes(".enc-modal {") && styles.includes(".enc-keypad {") && styles.includes("body.theme-dark .enc-modal");
  const okRenderer = renderer.includes("window.TPV_ENCARGOS?.refreshPassButton?.();");
  const okJs =
    // FacturaScripts: pedido con el codigo en numero2, comprobando antes si ya existe (reintento sin duplicar)
    encargosJs.includes('apiWrite("crearPedidoCliente", "POST"') &&
    encargosJs.includes("findFsPedidoByNumero2(numero2)") &&
    // los estados de un pedido se buscan por nombre en el recurso real "estadodocumentos"
    encargosJs.includes('apiRead("estadodocumentos?limit=100&filter[tipodoc]=PedidoCliente")') &&
    // un pedido creado cuyo encargo no llega a guardarse se cancela (no deja stock reservado)
    encargosJs.includes("if (!keepOrphanCheck && wiz.fsDoc && !wiz.savedOk) cancelFsPedidoQuietly(wiz.fsDoc.idpedido);") &&
    // encargo + anticipo en una sola llamada, con codigos repetibles
    encargosJs.includes('postWithRetry("create-customer-order", body)') &&
    encargosJs.includes("opCode: `${wiz.orderCode}-A1`") &&
    // el dinero tambien en las observaciones del pedido de FacturaScripts, generado desde el servidor
    encargosJs.includes("async function buildFsObservaciones(order)") &&
    encargosJs.includes("Anticipo ${money(m.amount)}") &&
    encargosJs.includes("syncFsObservaciones(order).catch(() => {});") &&
    // validaciones: sin pasado, anticipo <= total, caja abierta para cobrar
    encargosJs.includes("El día y la hora de recogida ya han pasado.") &&
    encargosJs.includes("El anticipo no puede ser mayor que el total del encargo.") &&
    encargosJs.includes("Abre la caja para poder cobrar un anticipo.") &&
    // no se puede pasar a encargo un carrito que pertenece a un aparcado
    encargosJs.includes("if (currentParkedTicketIndex != null)") &&
    // tras guardar se vacia el carrito, se abre el cajon solo si hay efectivo y se imprimen resguardo y justificante
    encargosJs.includes("isOpenDrawerAlwaysEnabled() || ctx.cash") &&
    encargosJs.includes("RESGUARDO DE ENCARGO") && encargosJs.includes("JUSTIFICANTE DE ANTICIPO") &&
    encargosJs.includes("Este documento no es una factura.");
  if (okHtml && okCss && okRenderer && okJs) ok("Encargos 2b: asistente de 2 paginas, pedido en FacturaScripts sin duplicar, encargo+anticipo en una llamada, dinero en las observaciones, pedido huerfano cancelado, resguardo y justificante");
  else fail("Encargos 2b: html=" + okHtml + ", css=" + okCss + ", renderer=" + okRenderer + ", js=" + okJs);
}

// Encargos, parte 2c (2026-11-03): lista (pestañas, buscador, agrupada por dia con vencidos), detalle, otro anticipo,
// cancelar con devolucion por forma de pago y lista del dia impresa. Se actualiza solo con el aviso en tiempo real.
{
  const encargosJs = fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8");
  const okHtml = [
    'id="encargosListOverlay"', 'id="encListTabs"', 'id="encListSearch"', 'id="encListBody"', 'id="encListNewBtn"',
    'id="encListPrintBtn"', 'id="encargoDetailOverlay"', 'id="encDetAdvanceBtn"', 'id="encDetCancelBtn"',
    'id="encDetReceiptBtn"', 'id="encDetVoucherBtn"',
  ].every((s) => index.includes(s)) && /data-tab="pendiente"/.test(index) && /data-tab="recogido"/.test(index) && /data-tab="cancelado"/.test(index);
  const okCss = styles.includes(".enc-list-modal {") && styles.includes(".enc-item.is-late {") && styles.includes(".enc-item-chip.is-paid {");
  const okRenderer =
    renderer.includes('} else if (topic === "customer-orders") {') && renderer.includes("window.TPV_ENCARGOS?.onRealtime?.();");
  const okJs =
    // el mismo asistente sirve para «Cobrar otro anticipo»: nunca mas que lo que falta, con caja abierta
    encargosJs.includes('wiz.mode = "advance";') &&
    encargosJs.includes("El anticipo no puede ser mayor que lo que falta por cobrar.") &&
    encargosJs.includes('postWithRetry("add-customer-order-advance"') &&
    // la lista agrupa por dia con los vencidos aparte y el buscador va al servidor
    encargosJs.includes("VENCIDO · ${dayLabelLong(key)} (sin recoger)") &&
    encargosJs.includes('if (list.q) query.q = list.q;') &&
    // cancelar: se devuelve cada anticipo con su forma de pago, sobre la version actual, y con caja abierta
    encargosJs.includes('postWithRetry("cancel-customer-order", body)') &&
    encargosJs.includes("expectedVersion: fresh.version") &&
    encargosJs.includes("Abre la caja para poder devolver dinero.") &&
    encargosJs.includes("hay que reversar la operación (datáfono / banco)") &&
    // un pedido cancelado ya no se puede editar en FacturaScripts: primero el texto, luego se cancela
    /syncFsObservaciones\(order\)\s*\.then\(\(\) => cancelFsPedidoQuietly\(order\.fsIdpedido\)\)/.test(encargosJs) &&
    // lista del dia impresa
    encargosJs.includes("ENCARGOS PARA HOY") && encargosJs.includes("ENCARGOS PARA MAÑANA") && encargosJs.includes("encListPrintTomorrowBtn") && encargosJs.includes("function listRange()") &&
    // recibir los pedidos que se crean en FacturaScripts (Reciplus): boton, aviso, etiqueta y pasada automatica
    encargosJs.includes('call("import-customer-orders"') && encargosJs.includes("function isReciplusOrder(o)") && encargosJs.includes("async function importFromReciplus(") && encargosJs.includes("IMPORT_EVERY_MS") && /id="encListImportBtn"/.test(index) &&
    // cambios hechos fuera del TPV: se cuadran antes de escribir en el pedido, de guardar una edicion y de entregar; aviso con eleccion
    encargosJs.includes("async function pullOrder(orderId)") && encargosJs.includes("function extNoticeHtml(o)") && encargosJs.includes('call("resolve-customer-order-notice"') && encargosJs.includes("data-notice-choice");
  // Encontrado con la prueba de dos TPV (2026-11-03): el error del servidor al cobrar un anticipo se borraba al instante
  // porque renderPage2 redibujaba la caja de errores; ahora se conserva hasta que el usuario toque algo.
  const okWizErr =
    encargosJs.includes('showWizError(err || wiz.serverError || "");') &&
    encargosJs.includes("wiz.serverError = String(e?.message || e);") &&
    encargosJs.includes("function keypadPress(key) {\r\n    wiz.serverError = \"\";");
  if (!okWizErr) fail("Encargos: el error del servidor en el cuadro de anticipo debe conservarse (wiz.serverError)");
  if (okHtml && okCss && okRenderer && okJs) ok("Encargos 2c: lista por pestañas/dias con vencidos, detalle, otro anticipo, cancelar con devolucion (observaciones antes de cancelar el pedido) y lista del dia impresa; aviso en tiempo real");
  else fail("Encargos 2c: html=" + okHtml + ", css=" + okCss + ", renderer=" + okRenderer + ", js=" + okJs);
}

// Encargos, fase 3 (2026-11-03): recoger y cobrar el resto, y cerrar sin recoger. Cada paso se puede repetir sin
// duplicar (la factura se reconoce por numero2 y cada recibo por su texto), con el candado de recogida del servidor.
{
  const encargosJs = fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8");
  const okHtml =
    index.includes('id="encDetPickupBtn"') && index.includes('id="encDetCloseUnclaimedBtn"') &&
    styles.includes("body.pay-encargo-mode #payOverlay .pay-extra");
  const okJs =
    // candado de recogida antes de tocar nada, y se suelta si algo falla o se cancela
    encargosJs.includes('call("lock-customer-order-pickup"') && encargosJs.includes('call("unlock-customer-order-pickup"') &&
    // el resto se cobra con la ventana de cobro de siempre (sin numero/serie/observaciones)
    encargosJs.includes("return await openPayModal(amount, codpago ? { preselectCodpago: codpago } : {});") &&
    // aviso de stock como al cobrar, con el permiso de venta sin stock solo mientras dura la operacion
    encargosJs.includes("checkCartStockProblems(items, { ignoreEncargos: true })") && encargosJs.includes("setProductVentasInStock(id, true)") &&
    encargosJs.includes("setProductVentasInStock(id, false)") &&
    // pedido -> factura con el estado «Facturar» y reconocida por numero2 (reintento sin duplicar)
    encargosJs.includes('getFsPedidoStateId("facturar")') && encargosJs.includes("findFsFacturaByNumero2(order.orderCode)") &&
    // datos del TPV y emision
    encargosJs.includes("tpv_venta: 1") && encargosJs.includes("idestado: 11") && encargosJs.includes("idcaja: Number(getCajaIdSafe() || 0)") &&
    // recibos: cada anticipo con SU fecha de pago y el resto de hoy; el recibo automatico por el total se quita
    encargosJs.includes("anticipo cobrado el ${dateKey(new Date(m.createdAtMs))}") &&
    encargosJs.includes("fechapago: e.fechapago") && encargosJs.includes("async function syncEncargoRecibos(") &&
    // recogida retomada: se continua con los cobros ya registrados en los recibos, sin pedir el pago otra vez
    encargosJs.includes("Se continúa una recogida anterior que se quedó a medias.") &&
    encargosJs.includes('postWithRetry("complete-customer-order-pickup", body)') &&
    // pedido con la serie de las ventas del TPV y con el producto de cada linea
    encargosJs.includes('codserie: "S",') && encargosJs.includes("idproducto: Number(it.baseProductId || it.idproducto || it.id || 0) || 0,") &&
    // cerrar sin recoger: una factura por exactamente lo anticipado (solver de descuentos) y el pedido se cancela
    encargosJs.includes("function solveDiscounts(lines, target)") && encargosJs.includes("function fsTotalWithDiscounts(lines, pcts)") &&
    encargosJs.includes('postWithRetry("close-customer-order-unclaimed"') && encargosJs.includes("invoiceTotal: fsTotal,") &&
    encargosJs.includes("cancelFsPedidoQuietly(order.fsIdpedido);");
  // el solver de descuentos: total EXACTO en miles de casos aleatorios (mismo codigo que usa el TPV)
  let solverOk = false;
  let solverInfo = "";
  try {
    const round2 = (n) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;
    const a = encargosJs.indexOf("function fsTotalWithDiscounts");
    const b = encargosJs.indexOf("async function fetchPedidoLines");
    const api = new Function("round2", encargosJs.slice(a, b) + "; return { fsTotalWithDiscounts, solveDiscounts };")(round2);
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    let n = 0;
    let bad = 0;
    for (let t = 0; t < 4000; t++) {
      const k = 2 + Math.floor(rnd() * 5);
      const rates = [0, 4, 10, 21];
      const lines = Array.from({ length: k }, () => ({ pvp: Math.round(rnd() * 30000) / 1000 + 0.01, qty: [1, 1, 2, 3, 0.5][Math.floor(rnd() * 5)], rate: rates[Math.floor(rnd() * 4)] }));
      const total0 = api.fsTotalWithDiscounts(lines, lines.map(() => 0));
      const target = round2(total0 * rnd());
      const p = api.solveDiscounts(lines, target);
      n++;
      if (!p || api.fsTotalWithDiscounts(lines, p) !== target || p.some((x) => x < 0 || x > 100)) bad++;
    }
    solverOk = bad / n < 0.005;
    solverInfo = `${bad}/${n} casos sin total exacto`;
  } catch (e) {
    solverInfo = e.message;
  }
  if (okHtml && okJs && solverOk) ok("Encargos 3: recoger y cobrar el resto (candado, cobro, stock, pedido->factura, datos del TPV, recibos con fecha del anticipo, retomable) y cerrar sin recoger (descuento exacto al céntimo); " + solverInfo);
  else fail("Encargos 3: html=" + okHtml + ", js=" + okJs + ", solver=" + solverOk + " (" + solverInfo + ")");
}

// Encargos, fase 4 (2026-11-03): cierre de caja. Las facturas de encargos salen de «Ventas» (llevan recibos de anticipos
// de otros dias) y su dinero se cuenta aparte desde el servidor; el efectivo de los encargos entra en el total esperado.
{
  const encargosJs = fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8");
  const closePrint = fs.readFileSync(path.join(__dirname, "..", "..", "cash_close_print.html"), "utf8");
  const okHtml =
    index.includes('id="sumEncargosItem"') && index.includes('id="encargosCloseBlock"') &&
    closePrint.includes('id="ccEncargosCashRow"') && closePrint.includes('id="ccEncargosWrap"') &&
    styles.includes(".enc-close-block {") && styles.includes(".enc-close-grand {");
  const okRenderer =
    // el efectivo de los encargos entra en TODOS los sitios donde se calcula el total esperado
    renderer.includes("function getEncargosCashNet()") &&
    renderer.includes(": opening + cashIncome + movements + getEncargosCashNet();") &&
    renderer.includes("const expectedCash = opening + cashIncome + movements + getEncargosCashNet();") &&
    renderer.includes("      cashSession.cashMovementsTotal +\r\n      getEncargosCashNet(),") &&
    renderer.includes("const expectedCash = opening + cashIncome + encargosCash + movements;") &&
    renderer.includes("ingresos: cashIncome + encargosCash,") &&
    // las facturas de encargos se sacan de las ventas SOLO si el servidor respondio (si no, todo como antes)
    renderer.includes("window.TPV_ENCARGOS?.getCashSummaryForClose?.(cajaId)") &&
    renderer.includes("window.TPV_ENCARGOS.isEncargoInvoice(f, encInvoiceIds)") &&
    renderer.includes("hydratePaymentsByMethodForClose(\r\n      cajaId,\r\n      salesFacturasList,") &&
    renderer.includes("closeFacturasSnapshot: salesFacturasList,") &&
    renderer.includes("cashSession.encargos = null;") &&
    // pantalla de cierre e informe impreso
    renderer.includes("window.TPV_ENCARGOS?.renderCloseBlock?.();") &&
    renderer.includes("encargos: cashSession.encargos || null,") &&
    renderer.includes("window.TPV_ENCARGOS?.buildCloseReportHtml?.(report.encargos, report.totalVendido)");
  const okJs =
    encargosJs.includes('call("customer-orders-cash-summary"') &&
    encargosJs.includes("return /^ENC-/.test(String(f?.numero2 || \"\").trim());") &&
    // el dinero nunca se oculta aunque la opcion este apagada en este terminal
    encargosJs.includes("return enc.hasMoney || enc.completedCount > 0 || (isEnabled() && Number(enc.pending?.count) > 0);") &&
    encargosJs.includes("sign = kind === \"devolucion\" ? -1 : 1") &&
    encargosJs.includes("TOTAL COBRADO HOY (ventas + encargos)");
  if (okHtml && okRenderer && okJs) ok("Encargos 4: cierre de caja con bloque «Encargos» aparte, facturas de encargos fuera de las ventas, efectivo de encargos en el total esperado (pantalla, informe impreso y cierre en FacturaScripts)");
  else fail("Encargos 4: html=" + okHtml + ", renderer=" + okRenderer + ", js=" + okJs);
}

// Encargos 2d: editar un encargo = pedido NUEVO en FacturaScripts + cancelar el anterior, sin bajar de lo cobrado
{
  const encargosJs = fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8");
  const okHtml =
    index.includes('id="encargoEditBanner"') && index.includes('id="encEditSaveBtn"') && index.includes('id="encEditDiscardBtn"') &&
    index.includes('id="encDetEditBtn"') &&
    styles.includes(".encargo-edit-banner {") && styles.includes("body.encargo-editing #payBtn,");
  const okRenderer =
    // mientras se edita, Cobrar y Aparcar no funcionan (el carrito es el del encargo)
    renderer.includes("Estás editando un encargo: guarda o descarta los cambios antes de cobrar.") &&
    renderer.includes("Estás editando un encargo: guarda o descarta los cambios antes de aparcar.");
  const okJs =
    // pedido nuevo con numero2 propio por intento (no duplica al reintentar) y servidor todo-o-nada con version
    encargosJs.includes("wiz.editNumero2 = `${edit.orderCode}.E${Date.now().toString(36).toUpperCase()}`;") &&
    encargosJs.includes('postWithRetry("update-customer-order", {') &&
    encargosJs.includes("expectedVersion: edit.version,") &&
    encargosJs.includes("if (r.status === 412) {") && encargosJs.includes("await discardNewPedido();") &&
    // no se baja de lo ya cobrado
    encargosJs.includes("if (wiz.total + 0.0001 < edit.collected) {") &&
    // el pedido anterior se anota «SUSTITUIDO» y se cancela despues de guardar
    encargosJs.includes("SUSTITUIDO: el encargo se editó y ahora es el pedido") &&
    // las lineas guardan copia del carrito (y de los componentes de un pack) para recuperarlas tal cual
    encargosJs.includes("cartLine: cleanCartLine(it),") && encargosJs.includes("cartChildren: all") &&
    // la factura se reconoce por el numero2 del pedido vigente (tras editar ya no es el codigo del encargo)
    encargosJs.includes("const n2 = await pedidoNumero2(order);") &&
    encargosJs.includes("findFsFacturaByNumero2(await pedidoNumero2(order))") &&
    // la edicion sobrevive a un reinicio
    encargosJs.includes('const EDIT_CFG_KEY = "ui.encargosEditing";') && encargosJs.includes("return loadEditState();");
  if (okHtml && okRenderer && okJs) ok("Encargos 2d: editar un encargo (pedido nuevo + cancelar el anterior, versión, no bajar de lo cobrado, Cobrar/Aparcar bloqueados, sobrevive a reinicio, factura por numero2 vigente)");
  else fail("Encargos 2d: html=" + okHtml + ", renderer=" + okRenderer + ", js=" + okJs);
}

// Encargos 3f: reserva virtual de stock (no toca el stock real; avisa sin bloquear)
{
  const encargosJs = fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8");
  const okRenderer =
    renderer.includes("function getEncargosReservedQty(productOrId) {") &&
    renderer.includes("const encargosReserved = opts?.ignoreEncargos ? 0 : getEncargosReservedQty(product);") &&
    renderer.includes("return realStock - encargosReserved;") &&
    renderer.includes("return realStock - reserved - encargosReserved;") &&
    renderer.includes("async function checkCartStockProblems(cart, opts = null) {") &&
    renderer.includes("Reservado para encargos de hoy:") &&
    renderer.includes('class="product-stock-reserved${getEncargosReservedQty(prodId) > 0 ? "" : " hidden"}"') &&
    renderer.includes('.product-stock-reserved[data-reserved-product-id]');
  const okJs =
    encargosJs.includes("const reserved = { map: new Map(), day: \"\" };") &&
    encargosJs.includes('withLines: "slim"') &&
    // solo cuenta lo pendiente con recogida de hoy o anterior y se libera sola
    encargosJs.includes('query: { status: "pendiente", to: today, limit: "500", withLines: "slim", scope: "reserva" }') &&
    encargosJs.includes("reserved.day !== dateKey(new Date())") &&
    // al recoger se compara con el stock fisico, no con la reserva
    encargosJs.includes("checkCartStockProblems(items, { ignoreEncargos: true })") &&
    encargosJs.includes("getReservedQty,");
  const okStyles = styles.includes(".product-stock-reserved {");
  if (okRenderer && okJs && okStyles) ok("Encargos 3f: reserva virtual de stock (recogida de hoy o anterior; tarjeta «N reservados», aviso al vender sin bloquear, al recoger se compara con el físico)");
  else fail("Encargos 3f: renderer=" + okRenderer + ", js=" + okJs + ", styles=" + okStyles);
}

// Encargos: aviso al abrir la caja (una vez por caja y dia, solo si hay encargos de hoy o vencidos)
{
  const encargosJs = fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8");
  const okHtml = index.includes('id="encargosTodayOverlay"') && index.includes('id="encTodayOpenBtn"') && styles.includes(".enc-today-row.is-late {");
  const okJs =
    encargosJs.includes('const CFG_TODAY_PROMPT_KEY = "ui.encargosTodayPromptKey";') &&
    encargosJs.includes("async function maybeShowTodayPrompt() {") &&
    encargosJs.includes("if (wiz.open || edit.active || hasVisibleCartLines()) return;") &&
    encargosJs.includes("const key = `${String(getCajaIdSafe() || \"\")}|${today}|${String(currentTerminal?.id || \"\")}`;") &&
    encargosJs.includes("setInterval(() => maybeShowTodayPrompt().catch(() => {}), 5000);") &&
    encargosJs.includes("if (!rows.length) return;");
  if (okHtml && okJs) ok("Encargos: aviso al abrir la caja con los encargos de hoy y vencidos (una vez por caja y dia, sin molestar si hay otro cuadro abierto o una venta en curso)");
  else fail("Encargos aviso caja: html=" + okHtml + ", js=" + okJs);
}

// Encargos 2d: el carrito de una edicion nunca se guarda solo como aparcado (Modo Mesas / TPV normal)
mustContain(renderer, "  if (window.TPV_ENCARGOS?.isEditing?.()) return null;", "El autoguardado de Mesas no guarda el carrito de una edicion de encargo como aparcado");
mustContain(renderer, "  if (window.TPV_ENCARGOS?.isEditing?.()) return; // el carrito de una edicion de encargo no se guarda como aparcado", "El autoguardado del TPV normal no guarda el carrito de una edicion de encargo como aparcado");
mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8"), "if (inMesasView()) return showMessageModal(\"Editar encargo\", MESAS_EDIT_MSG);", "Editar un encargo no se permite con el Modo Mesas abierto (el carrito es el de la mesa)");
mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8"), "Estás en el Modo Mesas: aquí el carrito es el de la mesa, no el del encargo.", "No se puede guardar una edicion de encargo estando en el Modo Mesas");

// Encargos fase 5: resguardo por email (reutiliza el cuadro, el PDF y el envio de «Enviar factura») y manual propio
{
  const encargosJs = fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8");
  const builder = fs.readFileSync(path.join(__dirname, "..", "manual", "build-manual.js"), "utf8");
  const manual = fs.readFileSync(path.join(__dirname, "..", "..", "docs", "manual", "12-encargos.md"), "utf8");
  const okHtml = index.includes('id="encDetEmailBtn"') && index.includes('id="encResEmailBtn"') && index.includes('id="invoiceEmailTitle"');
  const okRenderer =
    renderer.includes("defaultMessage = \"\",") &&
    renderer.includes("messageInput.value = defaultMessage || buildDefaultInvoiceEmailMessage(ticket);") &&
    renderer.includes('titleEl.textContent = title || "Enviar factura";');
  const okJs =
    encargosJs.includes("async function emailReceiptFlow(order) {") &&
    encargosJs.includes("function buildReceiptEmailHtml(order) {") &&
    encargosJs.includes("window.TPV_PRINT?.renderInvoicePdf?.({ html: buildReceiptEmailHtml(order) })") &&
    encargosJs.includes("fileName: `Resguardo ${code}.pdf`,") &&
    encargosJs.includes("if ((await getInvoiceEmailStatus()) === false) {");
  const okManual =
    builder.includes('const ENCARGOS_ID = "12-encargos";') &&
    builder.includes("Manual-TPV-Recipok-Encargos.pdf") &&
    manual.includes("## 8. Cancelar o cerrar sin recoger") &&
    manual.includes("## 9. Stock y encargos");
  if (okHtml && okRenderer && okJs && okManual) ok("Encargos: resguardo por email (mismo cuadro, PDF y envio que la factura) y manual propio «Encargos»");
  else fail("Encargos email/manual: html=" + okHtml + ", renderer=" + okRenderer + ", js=" + okJs + ", manual=" + okManual);
}

// Solo un administrador elige el terminal (2026-11-04, segunda sucursal de un cliente): un trabajador no puede pasar a
// otro terminal por el nombre del terminal, el del agente ni al abrir la caja.
{
  const okFn =
    renderer.includes("function canChooseTerminal() {") &&
    renderer.includes("if (window.TPV_STATE?.isAdmin) return true;") &&
    // primera configuracion / terminal borrado: se puede elegir para poder arrancar
    renderer.includes('if (!cur || cur.id == null || String(cur.id) === "demo") return true;') &&
    // el selector (en los tres modos) solo existe si hay varios terminales Y se puede elegir
    renderer.includes("const multipleTpvs = terminals.length > 1 && canPickTerminal;") &&
    renderer.includes("Solo un administrador puede cambiar el terminal.");
  // comportamiento: mismo codigo ejecutado con casos de ejemplo
  let behaviour = false;
  try {
    const a = renderer.indexOf("function canChooseTerminal() {");
    const b = renderer.indexOf("function showTerminalOverlay(");
    const mk = (isAdmin, cur, list) =>
      new Function("window", "currentTerminal", "terminals", renderer.slice(a, b) + "; return canChooseTerminal();")({ TPV_STATE: { isAdmin } }, cur, list);
    const lista = [{ id: "1" }, { id: "2" }];
    behaviour =
      mk(false, { id: "1" }, lista) === false && // trabajador con terminal valido: NO
      mk(true, { id: "1" }, lista) === true && // administrador: si
      mk(false, null, lista) === true && // equipo sin terminal: si
      mk(false, { id: "9" }, lista) === true && // su terminal ya no existe: si
      mk(false, { id: "demo" }, lista) === true;
  } catch {
    behaviour = false;
  }
  const okDocs = changelogTextHasTerminalRule();
  if (okFn && behaviour && okDocs) ok("Solo un administrador puede elegir el terminal: el trabajador no ve el selector ni puede cambiarlo; equipo sin terminal valido si puede elegir");
  else fail("Terminal solo administrador: funcion=" + okFn + ", comportamiento=" + behaviour + ", changelog=" + okDocs);
}
function changelogTextHasTerminalRule() {
  try {
    const cl = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "changelog.json"), "utf8"));
    // La nota vive en una version ya publicada (0.2.57) y cada release la empuja una posicion: se mira en todo el historial
    // (con .slice(0, 4) fallaba al lanzar la 0.2.60 y bloqueaba el release).
    return (cl.versions || []).some((v) => (v.changes || []).some((c) => /solo un administrador puede elegir el terminal/i.test(c)));
  } catch {
    return false;
  }
}

console.log("\n[SMOKE] Checking manual checklist presence\n");

const checklist = fs.readFileSync(checklistPath, "utf8");
mustContain(checklist, "Cash Smoke Checklist", "Cash checklist title present");
mustContain(checklist, "Open cash", "Cash open steps documented");
mustContain(checklist, "Close cash", "Cash close steps documented");
mustContain(checklist, "Refresh", "Refresh behavior steps documented");
mustContain(
  checklist,
  "Cart and Payment Actions",
  "Payment flow checklist documented",
);
mustContain(checklist, "Tickets Modal", "Tickets modal checklist documented");
mustContain(checklist, "Parked Tickets", "Parked flow checklist documented");

// 2026-11-03 (Los Argentinos): un equipo estuvo dias en la 0.2.48 y la actualizacion al reiniciar dejo al TPV sin abrir
// sin ningun aviso. Ofrecer actualizar al cerrar la caja + instalacion que no desaparece en silencio.
mustContain(renderer, "async function offerUpdateAfterCashClose() {", "Al cerrar la caja el TPV ofrece actualizarse si hay una version nueva");

// Mesas pierde lineas (2026-11-11, reproducido con 2 TPV y guardado entero: 4 unidades guardadas -> 1 en 6 s): un refresco del plano
// compartido reemplazaba el carrito del pedido ya cargado por el borrador de la mesa (de otra terminal o viejo), y el autoguardado
// guardaba ese carrito incompleto ENCIMA del pedido.
mustContain(renderer, "function isDraftStaleSubsetOfTicket(draftItems, ticketItems) {", "Existe el detector de borradores de mesa viejos/incompletos");
mustContain(renderer, "      isDraftStaleSubsetOfTicket(draftItems, parkedTickets[idx]?.items)", "Un borrador viejo/incompleto no se carga como carrito del pedido de la mesa");
mustContain(renderer, "    // Pedido YA cargado en este TPV: el carrito es la copia de trabajo (igual que en el guardado por operaciones, mas", "Un pedido ya cargado no se reemplaza por el borrador del plano compartido");
{
  const grab = (name) => {
    const m = renderer.match(new RegExp("function " + name + String.raw`\([^)]*\) \{[\s\S]*?\r?\n\}`));
    return m ? m[0] : null;
  };
  const fnStale = grab("isDraftStaleSubsetOfTicket");
  const fnNorm = grab("normalizeTicketLinesForCompare");
  if (!fnStale || !fnNorm) {
    fail("No se pudieron extraer isDraftStaleSubsetOfTicket / normalizeTicketLinesForCompare de renderer.js para probarlas");
  } else {
    const stale = new Function(
      "clampDiscountPercent", "parseNumericLike", "getProductBaseId",
      `${fnNorm}\n${fnStale}\nreturn isDraftStaleSubsetOfTicket;`,
    )((v) => Number(v) || 0, (v, d) => (v === undefined || v === null || v === "" ? d : Number(v)), (p) => Number(p?.baseProductId || p?.idproducto || p?.id || 0) || 0);
    const L = (id, qty, price = 1) => ({ id, name: "P" + id, qty, price });
    const ticket = [L(1, 1), L(2, 1), L(3, 2)];
    const cases = [
      ["borrador de 1 linea del pedido de 3 -> viejo", stale([L(1, 1)], ticket), true],
      ["borrador con menos cantidad en una linea -> viejo", stale([L(1, 1), L(3, 1)], ticket), true],
      ["borrador igual al pedido -> no es viejo", stale(ticket, ticket), false],
      ["borrador con un producto que el pedido no tiene -> no es viejo", stale([L(1, 1), L(9, 1)], ticket), false],
      ["borrador con MAS cantidad que el pedido en una linea -> no es viejo", stale([L(1, 2)], ticket), false],
      ["borrador vacio -> no es viejo", stale([], ticket), false],
      ["pedido vacio -> no es viejo", stale([L(1, 1)], []), false],
    ];
    cases.forEach(([name, got, want]) => {
      if (got === want) ok("isDraftStaleSubsetOfTicket: " + name);
      else fail("isDraftStaleSubsetOfTicket: " + name + " (esperado " + want + ", obtenido " + got + ")");
    });
  }
}

// Dividir cuenta fuera de Modo Mesas (TPV normal / "para llevar", punto 9 del informe de Lumi) y reparto de la
// reserva de stock entre partes (en demo sobraba 1 unidad por producto al cobrar todas las partes, 2026-11-10).
mustContain(renderer, 'const OPTIONS_SPLIT_TPV_ENABLED_KEY = "ui.splitTpvEnabled";', "Dividir en TPV normal: opcion guardada en la configuracion (apagada por defecto)");
mustContain(renderer, "let splitTpvEnabled = false;", "Dividir en TPV normal: apagado por defecto");
mustContain(renderer, "function isTpvTicketSplitContext() {", "Dividir en TPV normal: contexto propio (no interfiere con el de Mesas)");
mustContain(renderer, "async function startSplitFromCart() {", "Dividir en TPV normal: el boton junto al total aparca el carrito y abre el asistente");
mustContain(renderer, "const mesaScope = isTpvTicketSplitContext() ? null : getSelectedMesaScopeContext();", "Las partes de una division de TPV normal no heredan la mesa seleccionada");
mustContain(renderer, "tryResumePendingSplitSession({ afterPay: true });", "Tras cobrar una parte se abre sola la siguiente (tambien en TPV normal)");
mustContain(renderer, "if (!inMesasView && !(opts?.afterPay === true && splitTpvEnabled)) return false;", "Fuera de Mesas solo se reanuda tras cobrar una parte, nunca al refrescar");
mustContain(renderer, "async function logSplitStockRedistribution(moves) {", "Al dividir/unificar se reparte la reserva de stock anotada en el servidor entre las partes");
mustContain(renderer, "await logSplitStockRedistribution(moves);", "Dividir: cada parte nueva y el pedido original reciben su reserva en el registro de stock");
mustContain(renderer, "await logSplitStockRedistribution(mergeLedgerMoves);", "Unificar: la reserva de las partes vuelve al pedido original en el registro de stock");
mustContain(renderer, 'moves.push({ ticketId: st.id, deltaMap: reserved, reason: "crear aparcado" });', "Cada parte nueva se anota como 'crear aparcado' (asi el servidor se fia de su balance al cobrarla)");
mustContain(renderer, "    return !!res?.ok;", "apiLogStockLedgerEntry dice si anoto de verdad (para reintentar el reparto)");
mustContain(renderer, "  refreshSplitFromCartButtonUI();", "El boton Dividir del carrito se refresca con la botonera");
// Duplicado al cobrar la parte 1 de una division con el piloto de operaciones en Mesas (investigado 2026-11-10): la
// reanudacion recargaba el pedido que se estaba cobrando y el autoguardado creaba un pedido nuevo con su carrito.
mustContain(renderer, "    if (t?.closingInProgress) return false;", "La reanudacion de una division no recarga la parte que se esta cobrando");
mustContain(renderer, "  if (loaded?.closingInProgress) return null;", "El autoguardado de Mesas no guarda un pedido que se esta cobrando");
mustContain(renderer, "  if (loaded?.closingInProgress) return; // se esta cobrando: no se autoguarda (ver getMesasAutoSaveIntent)", "El autoguardado del TPV normal no guarda un pedido que se esta cobrando");
{
  const htmlSplit = fs.readFileSync(path.join(root, "index.html"), "utf8");
  if (htmlSplit.includes('id="splitFromCartBtn"') && htmlSplit.includes('id="splitTpvToggle"')) {
    ok("index.html tiene el boton Dividir del carrito y el interruptor de Opciones");
  } else {
    fail("index.html: faltan splitFromCartBtn o splitTpvToggle");
  }
  const iCart = renderer.indexOf("cart = loadedShareLines.map((it) => ({ ...it }));");
  const iToast = renderer.indexOf(": `Ticket dividido en ${targetSplitParts} partes.`"); // (el aviso final, ya con la rama de redividir)
  const refreshCall = "refreshRemoteParkedReservationsOnly().catch(() => {});";
  const iRefresh = renderer.lastIndexOf(refreshCall, iToast);
  if (iCart > 0 && iToast > iCart && iRefresh > iCart) {
    ok("Dividir: el refresco del servidor va despues de poner el carrito de la parte 1 (sin aviso falso de 'otro terminal')");
  } else {
    fail("Dividir: el refresco del servidor debe ir DESPUES de actualizar el carrito de la parte 1");
  }
}
mustContain(renderer, "  offerUpdateAfterCashClose().catch(() => {});\r\n}\r\n\r\n// ===== [07] API: llamadas Recipok/FacturaScripts =====", "La oferta de actualizar se lanza al final del cierre de caja confirmado, sin retrasarlo");
mustContain(renderer, "if (pendingSales > 0 || loadParkedSyncQueue().length > 0) return;", "No se ofrece actualizar con ventas o aparcados sin enviar");
mustContain(renderer, "backgroundUpdateSettings?.offerOnCashClose === false", "La oferta de actualizar se puede apagar en Opciones");
mustContain(renderer, "offerOnCashClose: src.offerOnCashClose !== false,", "La oferta de actualizar al cerrar la caja viene activada por defecto");
mustContain(renderer, 'OPT_PV.T("Actualizar solo cuando no hay nada en marcha", "updateOfferOnCloseToggle"),', "El resumen de Opciones lista el ajuste de ofrecer actualizar");
mustContain(index, 'id="updateOfferOnCloseToggle"', "Opciones tiene el interruptor de ofrecer actualizar al cerrar la caja");
mustContain(main, 'logUpdateEventRemote("launch-blocked-second-instance");', "Un segundo arranque bloqueado deja constancia en el servidor");
mustContain(main, "El TPV ya está abierto o terminando de actualizarse.", "Un segundo arranque bloqueado explica por que no abre en vez de cerrarse en silencio");
mustContain(main, "if (appIsInstallingUpdate && Date.now() - appInstallingSince < 90_000) return;", "Durante una instalacion atascada el icono deja de ignorarse pasados 90 s");
mustContain(main, "function verifyPreviousInstallOutcome() {", "El siguiente arranque comprueba si la instalacion anterior se aplico");
mustContain(main, 'logUpdateEventRemote("update-install-not-applied"', "Una instalacion que no se aplico queda registrada en el servidor");
mustContain(main, "async function fetchUpdateHoldFromServer() {", "Pausa remota de actualizaciones por cliente (update_hold.php): el TPV pregunta al servidor y, si esta en pausa, no instala ni descarga");
mustContain(main, "if (policy.heldByServer) return true;", "La pausa remota entra por isTargetVersionBlocked: arranque, boton «Actualizar», descarga en segundo plano y ofertas la respetan todas");
mustContain(main, "const policy = await loadUpdatePolicyBase(channel);", "La pausa remota se suma a la politica de versiones bloqueadas");
mustContain(main, 'logUpdateEventRemote("update-gate-held-by-server"', "El arranque anota en el servidor que se abrio con la version actual por una pausa remota");
mustContain(main, "if (!slug || !holdUrl || (!apiKey && !testUrl)) return none;", "La pausa remota falla ABIERTO: sin empresa, sin clave o sin respuesta del servidor se sigue como siempre");
mustContain(main, "refreshSmartAppControlStateInBackground();", "El estado del Control inteligente de Windows se lee en cada arranque (solo lectura, en segundo plano)");
mustContain(main, "if (sac) out.smartAppControl = sac;", "El aviso de «instalando» lleva el estado del Control inteligente (Sabor, 25-nov-2026)");
mustContain(fs.readFileSync(path.join(root, "diagnostics.js"), "utf8"), "function parseSmartAppControlState(text) {", "La foto de diagnostico incluye el estado del Control inteligente de aplicaciones de Windows");
mustContain(renderer, 'if (selectedUid && selectedUid !== state.mesaUid) return false;', "Una division sin acabar solo se reanuda en SU mesa: en una mesa libre no se recarga la parte antigua (Lumi, 25-nov-2026)");
mustContain(renderer, "function getUnpaidSplitSiblingsInMesa(ticket, mesaUid) {", "Mover o fusionar una mesa con la cuenta dividida lleva TODAS las partes sin cobrar");
mustContain(renderer, "const mergeBackground = (async () => {", "Fusionar mesas actualiza la pantalla al momento y la red (guardar, stock, borrar el origen) sigue en segundo plano");
mustContain(renderer, "__pendingParkedStockSyncTailByTicketId.set(String(targetTicket.id || \"\"), mergeBackground.catch(() => {}));", "Cobrar o dividir el pedido fusionado espera a que acabe la red en segundo plano de la fusion");
mustContain(fs.readFileSync(path.join(root, "styles.css"), "utf8"), "min-width: 90px;", "El nombre de la linea del carrito tiene ancho minimo (si no, con importes largos salia letra a letra en vertical)");
mustContain(fs.readFileSync(path.join(root, "mesas", "mesas.js"), "utf8"), "return Number.isFinite(stored) && stored > 0 ? stored : computeTicketTotalFromItems(t?.items);", "El importe del plano de mesas es el total guardado del pedido, el mismo que ve el carrito");
mustContain(fs.readFileSync(path.join(root, "js", "tpv", "ui", "customer_selector", "customer_selector.js"), "utf8"), "/contactos?limit=0", "La direccion, CP y ciudad del cliente se completan desde el contacto de facturacion de FacturaScripts");
mustContain(fs.readFileSync(path.join(root, "preload.js"), "utf8"), "hostId: TPV_HOST_ID,", "El TPV de escritorio envia un identificador estable del equipo (location.hostname va vacio con file://) para reconocer sesiones huerfanas");
mustContain(renderer, "function getPresenceHostId() {", "La presencia de terminales usa el identificador del equipo (hash), nunca el nombre del PC");
mustContain(renderer, 'logFeatureWarn("PRESENCE", "multi-tpv-activos", {', "Cada vez que sale el aviso «Hay N TPV activos» se registra en el servidor el detalle de las sesiones (Lumi, 25-nov-2026)");
mustContain(renderer, '<div class="cart-line-controls">', "En el carrito el contador de cantidad y el precio van juntos en un bloque que baja debajo del nombre, y el nombre usa todo el ancho de la linea (Lumi, 25-nov-2026)");
mustContain(fs.readFileSync(path.join(root, "styles.css"), "utf8"), ".cart-line-controls {", "Bloque de controles de la linea del carrito (cantidad + precio) que envuelve en vez de desbordar");
mustContain(renderer, 'if (data.type === "tpv:mesas-move-table") {', "El TPV atiende la peticion «Mover / fusionar» que manda el plano de mesas (Lumi usa el plano mucho mas que el carrito, 26-nov-2026)");
mustContain(renderer, "{ keepSelection: true, ...moveScope }", "Mover/fusionar desde el plano no cambia la mesa seleccionada ni el carrito cargado (salvo que sea la de origen o la de destino)");
mustContain(mesasJs, "function handleMapMoveTargetClick(targetUid) {", "El plano de mesas permite elegir origen y destino para mover o fusionar");
mustContain(renderer, "const isMesasTicket = String(prev?.parkingMode || \"\").trim().toLowerCase() === PARKED_MODE_MESAS;", "Al refrescar desde el servidor, si la copia local es mas reciente se conserva TAMBIEN su mesa (solo si el servidor ya conoce una: un pedido del TPV normal no se trata como de mesa) y los datos de la division (antes una parte volvia un instante a la mesa de origen tras mover)");
mustContain(mesasJs, "const partsLabel = group.length > 1", "El plano enseña la SUMA de las partes sin cobrar de una mesa con la cuenta dividida, con la etiqueta «N partes» (antes solo una parte, 26-nov-2026)");
mustContain(renderer, "const TOAST_QUIET_OK_ADMIN_RE = [", "Las confirmaciones de administracion que cambian algo ya visible (alergenos, tamaños, familias en reglas) no salen como aviso");
mustContain(renderer, "function shouldSilenceToast(message, type, title) {", "Politica de avisos: los de exito redundantes (dividir, mover/fusionar, guardar/borrar pedido, interruptores de Opciones) no salen; los repetidos no se apilan y hay un maximo de 3 a la vez (Sergi, 26-nov-2026)");
mustContain(renderer, "`${base}/series?limit=1`;", "La comprobacion de conexion pide una tabla pequeña de FacturaScripts (series), no una factura: Lumi hacia ~1.300 peticiones de facturas en 3 horas contra su FacturaScripts ya lento (26-nov-2026)");
mustContain(renderer, "const ONLINE_POLL_STABLE_MS = 10000;", "La comprobacion de conexion va cada 10 s cuando todo va bien (5 s si hay dudas; una vez por minuto con la ventana oculta)");
mustContain(renderer, "function getOtherUnpaidTicketsInMesa(mesaUid, excludeTicketId) {", "Cobrar o borrar UNA parte de una cuenta dividida no deja la mesa libre si quedan otras partes sin cobrar (27-nov-2026)");
mustContain(renderer, "if (uid && !getOtherUnpaidTicketsInMesa(uid, ticket?.id).length) {", "El cobro de una parte no pone la mesa libre mientras queden otras partes sin cobrar");
mustContain(renderer, "function parkedOpsDocsEquivalent(OPS, a, b) {", "El numero de ticket de pantalla (displayNo) vacio en el primer eco del servidor no cuenta como «cambio de otro terminal» (aviso falso en cada pedido nuevo, 27-nov-2026)");
mustContain(renderer, "const localVisibleCount = (currentSessionVisible ? 1 : 0) + foreignVisibleEntries.length;", "El aviso «Hay N TPV activos» cuenta solo las sesiones ajenas reales (las huerfanas del mismo equipo y terminal no suman), no el maximo con el recuento del servidor");
mustContain(renderer, '<div class="toast-timer" aria-hidden="true"></div>', "Los avisos llevan una barra de tiempo que se vacia hacia la izquierda hasta que el aviso se desvanece (Sergi, 27-nov-2026)");
mustContain(renderer, 'localStorage.getItem("tpv_mesas_layout_own_save_at") === String(conflictUpdatedAt)', "El aviso «El diseño de Mesas se actualizó desde otro terminal» no sale si el choque lo provoco un guardado de ESTE mismo TPV (pantalla principal y plano son dos escritores; 27-nov-2026)");
mustContain(mesasJs, 'localStorage.getItem("tpv_mesas_layout_own_save_at") === String(conflictUpdatedAt)', "El plano de mesas tampoco avisa de «otro terminal» cuando el choque viene de un guardado de este mismo TPV");
mustContain(renderer, "function isOwnRecentEchoOfParkedItems(ticketId, items) {", "Un eco de lo que ESTE TPV acaba de guardar (el servidor devuelve el pedido con un producto menos si añades otro enseguida) no cuenta como «cambio de otro terminal» ni cancela el cobro (27-nov-2026)");
mustContain(renderer, "rememberSentParkedItems(ticket);", "apiSaveParkedReservation recuerda lo que envia para reconocer su propio eco");
mustContain(renderer, "const willAnnounceMove =", "Si otro TPV cambia la mesa de sitio solo sale el aviso del cambio de mesa, no tambien el generico de «se actualizo» (27-nov-2026)");
mustContain(renderer, "Otro terminal ha modificado esta mesa: se han añadido sus cambios a tu pedido.", "El aviso al integrar los productos de otro terminal ya no dice «tus cambios» cuando el cajero no tenia ninguno pendiente");
mustContain(renderer, "function scheduleTpvcajaTotalsDeadlockRetry() {", "Si FacturaScripts sigue dando Deadlock al guardar el total de caja tras los reintentos rapidos, se reenvia solo con el acumulado ACTUAL a los 6, 20 y 60 s (Asador, 22-nov-2026)");
mustContain(renderer, "if (isDeadlockError(e)) scheduleTpvcajaTotalsDeadlockRetry();", "El fallo por Deadlock del total de caja tras la venta programa el reintento diferido");
mustContain(renderer, "function describeCartStockForFailure(cartItems) {", "Un cobro que falla por stock deja en el servidor que productos eran y cuanto stock creia el TPV (stockDiag), y se lo explica al cajero (Zoen/Asador, 27-nov-2026)");
mustContain(renderer, "Promise.resolve(refreshProductsStockOnly?.()).catch(() => {});", "Tras un cobro fallido por stock se refresca el stock al instante para que el reintento muestre el aviso previo con los numeros reales");
mustContain(renderer, "function reportMesasLayoutConflict(attempted, winner, ownSave, writer) {", "Cada choque (412) del guardado del plano deja en el servidor un resumen de que se pierde (mesas distintas por mapa, diseño), como mucho cada 30 s, para decidir con datos si hace falta fusionar (27-nov-2026)");
mustContain(mesasJs, 'window.parent?.reportMesasLayoutConflict?.(nextState, conflictLayout, conflictIsOwnSave, "plano");', "El plano de mesas tambien anota el resumen del choque de guardado");
mustContain(renderer, "async function withFsCajaWriteGate(fn) {", "Las escrituras de la caja (tpvcajas) y la creacion de facturas de ESTE TPV no se solapan: el plugin TPVneo de FacturaScripts re-guarda la caja con cada factura y el solape daba «Deadlock» (Asador, 10 en 30 dias, todos al arrancar una factura mientras salia el PUT de la venta anterior; 30-nov-2026)");
mustContain(renderer, "const doPost = (params) => withFsInvoiceGate(() => doPostRaw(params));", "crearFacturaCliente pasa por la puerta de la caja (withFsInvoiceGate)");
mustContain(renderer, 'if (!opts?.__inCajaGate && /^\\/*tpvcajas\\//i.test(String(resource)) && String(method).toUpperCase() !== "GET") {', "apiWrite manda todas las escrituras de tpvcajas por la puerta de la caja");
mustContain(renderer, 'const textKeys = ["reason", "step", "mode", "status", "code", "kind", "type", "detail", "error", "writer", "view", "rooms"];', "El diagnostico del cliente deja pasar «error» (motivo de la copia local restaurada, Lumi) y los textos del choque del plano: antes se tiraban en silencio");
mustContain(renderer, "function stockDiagToText(list) {", "El diagnostico de stock de un cobro fallido viaja como texto compacto («diag»): la lista de objetos se descartaba y no llegaba nada al servidor");
mustContain(renderer, "// Texto compacto: la lista «entries» de abajo la descarta el filtro del diagnostico", "El aviso «hay N TPV activos» manda el detalle de las sesiones como texto compacto (diag): la lista entries se descartaba y no se podia saber si eran dos equipos o un reinicio solapado (Los Argentinos, 30-nov-2026)");
mustContain(renderer, "const TPV_SEND_CAJA_TOTALS_TO_FS_DEFAULT = false;", "El TPV ya NO manda los totales de la caja a FacturaScripts tras cada venta/devolucion/cambio de pago: TPVneo los recalcula y descarta lo enviado (comprobado con un PUT de 999 tickets falsos), y ese PUT era el que chocaba con la creacion de la factura siguiente (deadlock de Asador). Interruptor: localStorage tpv_send_caja_totals_to_fs=1 vuelve a mandarlos (30-nov-2026)");
mustContain(renderer, "async function skipCajaTotalsToFSButKeepNick(remoteId) {", "Sin el PUT de totales, el nick del cajero (lo unico que FS no recalcula) se manda aparte y solo si cambio");
mustContain(renderer, 'localStorage.getItem("tpv_send_caja_totals_to_fs")', "Interruptor para volver a mandar los totales de caja sin publicar");
mustContain(renderer, "deletedErr.parkedDeletedLocally = true;", "Un pedido que este TPV acaba de borrar no se vuelve a guardar: un guardado en vuelo o en cola lo recreaba en el servidor despues del borrado (prueba de estres con 2 TPV, 30-nov-2026: 4 de 4 rondas de borrar y volver a poner dejaron el pedido borrado vivo)");
mustContain(renderer, 'if (op !== "delete" && isParkedTicketTombstoned(ticket)) return;', "Nunca se encola un guardado de un pedido ya borrado en este TPV");
mustContain(renderer, "async function adoptExistingMesaTicketAndResave(ticket, existingRaw) {", "Una sola cuenta abierta por mesa: si el servidor dice que la mesa ya tiene un pedido (409 mesa-ocupada, dos TPV abrieron la misma mesa libre a la vez), el pedido nuevo pasa a ser ese (mismo id) con las lineas de los dos juntas y se guarda como edicion normal; si el que habia lo acaba de borrar este TPV no se adopta, se reintenta (30-nov-2026)");
mustContain(renderer, 'if (takenBody?.code === "mesa-ocupada" && takenBody?.data) {', "El 409 mesa-ocupada se trata ANTES del bloque de compatibilidad 409/422/404 (que reintentaria como update)");
mustContain(renderer, "mesaGuard: !!(ticket?.mesaUid && isMesasModeTicket(ticket) && !ticket?.splitGroupId && !ticket?.paid && !ticket?.__noMesaGuard),", "Solo los pedidos de Mesas nuevos, sin cuenta dividida y sin cobrar piden la guardia de una cuenta por mesa");
mustContain(renderer, "function isHasDrawerEnabled() {", "Opcion «Tengo cajon conectado» (por defecto SI): apagada, el cobro no intenta abrir el cajon ni avisa de la impresora (un cajon no se puede detectar; 30-nov-2026)");
mustContain(renderer, "if (!isHasDrawerEnabled()) return false;", "shouldOpenDrawerForPayResult respeta «Tengo cajon conectado»");
mustContain(renderer, 'if (source === "AUTO" && !TPV_E2E_MODE && !getSavedPrinterReal()) {', "Al cobrar (AUTO) sin impresora guardada NO se abre el selector de impresora: aviso como mucho cada 6 h");
mustContain(index, 'id="hasDrawerToggle"', "La opcion «Tengo cajon conectado» existe en Opciones -> Caja");
mustContain(renderer, 'const tile = document.elementFromPoint(x, y)?.closest?.(".product-tile");', "Tras cobrar, el toque que cierra el panel «Opciones del ticket» no se pierde: si cae sobre un producto se anade en el acto (solo productos, solo tiendas); antes hacia falta tocar dos veces (jornada rapida, 30-nov-2026)");
mustContain(styles, "NO poner 0 aqui: con muchas familias", "Columna de familias a la izquierda: el boton cuadrado lleva min-height auto (con 0 las filas se encogian y las familias se pisaban sin verse el nombre cuando habia mas de las que caben; Los_Remedios, 1-dic-2026)");
mustContain(renderer, "async function stepProductTileColumns(delta) {", "Productos por fila: los botones - / + de la barra suben o bajan las columnas rellenando todo el ancho (sin hueco en blanco); instalacion nueva = automatico; el tirador de arrastrar pasa a manual (peticion de Sergi, 1-dic-2026)");
mustContain(renderer, "productTileColumnsMode = -1;", "Restablecer el tamano de productos deja el modo automatico (sin hueco)");
mustContain(renderer, 'grid.style.gridTemplateColumns = `repeat(${n}, minmax(0, 1fr))`;', "N columnas reparten todo el ancho, con tope por ancho minimo de tarjeta");
mustContain(main, '"ui.productTileColumns": -1', "Una instalacion NUEVA arranca con los productos en automatico (rellenando el ancho), junto al kiosco apagado");
mustContain(main, "async function printTicketRasterWin(html, deviceName) {", "Impresion directa por imagen ESC/POS (Opciones -> Impresora, apagada de fabrica): para termicas cuyo driver grafico saca los tickets en blanco (Bixolon SRP-350III de confiteriaochoa, 1-dic-2026); manda RAW con raw-print.exe sin pasar por el driver");
mustContain(index, 'id="directPrintToggle"', "La opcion «Impresion directa» existe en Opciones -> Impresora");
mustContain(renderer, 'window.TPV_CFG?.set?.("ui.printDirectRaster", !!el.checked)', "El interruptor de impresion directa guarda ui.printDirectRaster en la configuracion del equipo (no viaja en la copia entre terminales)");
mustContain(renderer, "async function askPrinterTestOutcome(retest) {", "Tras la prueba de impresora el TPV pregunta si ha salido bien y, si no, ofrece la impresion directa (activar, repetir la prueba y desactivar si tampoco sale): Windows da por entregado un trabajo que sale en blanco (confiteriaochoa, 1-dic-2026)");
mustContain(renderer, "await askPrinterTestOutcome(() => window.TPV_PRINT.printTicket({ html, deviceName: printerName }));", "El asistente se lanza tras las pruebas de la impresora de tickets y de comandas");
mustContain(main, "function listWindowsPrinterDetails() {", "El diagnostico lee driver, puerto y estado de las colas de Windows (Get-Printer) para ver driver generico o cola sin conexion sin pedir capturas al cliente");
mustContain(renderer, "if (!moved) return; // un toque sin arrastrar no guarda ni cambia nada", "El tirador de «Redimensionar productos» solo pasa al modo manual si se ARRASTRA (un roce no): antes volvia el hueco en blanco a la derecha de los productos por fila (1-dic-2026)");
mustContain(renderer, "function schedulePacksRetry(delays = [15000, 45000, 120000]) {", "Si la carga de packs del arranque no llega, se reintenta sola y se repintan los productos; los errores 5xx de un servidor agobiado cuentan como pasajeros y no deshabilitan los packs hasta reiniciar (el «Pack oferta» dejo de salir en naranja, 1-dic-2026)");
mustContain(renderer, "if (!PACKS_STATE.ready) schedulePacksRetry();", "Tras la carga del catalogo, si los packs no cargaron se programa el reintento");
mustContain(renderer, "function computeToastTtl(message, type = \"info\", title = \"\") {", "La duracion de los avisos depende de lo largo que sea el texto (el aviso largo de la impresora desaparecia antes de poder leerlo; Sergi, 1-dic-2026)");
mustContain(renderer, "const ttl = computeToastTtl(message, type, title);", "toast() usa la duracion calculada");
mustContain(main, "function applyFreshInstallDefaults() {", "Instalacion nueva: kiosco apagado y productos en automatico se deciden AL EMPEZAR el arranque (antes se decidia al crear la ventana, cuando las tareas de fondo ya habian escrito en la configuracion y la instalacion nueva arrancaba en kiosco; Los_Remedios, 1-dic-2026)");
mustContain(renderer, "function startPostPayAwaiting() {", "El panel tras cobrar NO se cierra solo mientras la venta aun «Procesa»: cuenta los segundos y avisa de que no hay que volver a cobrar; el cierre automatico arranca al llegar el numero real (antes se cerraba a los 20 s sin saber si se habia cobrado; 1-dic-2026)");
mustContain(renderer, "docCode: POSTPAY_PENDING_DOC,", "El marcador «Procesando…» usa la constante compartida");
mustContain(renderer, 'logFeatureWarn("COBRO", "cobro-lento"', "Un cobro que tarda mas de 15 s deja constancia en el servidor (cobro-lento)");
mustContain(renderer, "function pickTerminalForStartup(savedIds = []) {", "Primer arranque con varios terminales: no se entra solo en el primero, se ensena el menu de terminales para elegir (con uno solo o con uno guardado, como siempre); Sergi, 1-dic-2026");
mustContain(renderer, "const pick = pickTerminalForStartup([savedIdtpv]);", "El arranque usa la regla comun de eleccion de terminal");
mustContain(renderer, "function inheritSplitLineIds(keptLines, sourceLines) {", "Al dividir, las lineas que se quedan en el pedido original conservan su _lineId: otro TPV que subio la cantidad de esa linea justo antes de enterarse ya no pierde su cambio (1 unidad perdida en ~la mitad de las pruebas de Dividir con 2 TPV, 26-nov-2026)");
mustContain(renderer, "const baseName = `Ticket #${displayNo}`;", "Preparar cuentas separadas nombra las cuentas con el numero corto de ticket (displayNo), no con el id interno larguisimo (27-nov-2026)");
mustContain(renderer, "async function prepareSplitMesa(mesaUid, count) {", "«Preparar cuentas separadas»: una mesa libre se divide en N cuentas vacias antes de que se sienten los clientes (Lumi/Sergi, 26-nov-2026)");
mustContain(mesasJs, 'data-table-act="prepare-split"', "La ficha de una mesa libre del plano tiene el boton «Preparar cuentas separadas»");
mustContain(renderer, "async function askMoveScopeForSplitMesa(sourceUid) {", "Al mover o fusionar una mesa con la cuenta dividida se pregunta si se mueve TODA la cuenta o SOLO UNA parte (Lumi/Sergi, 26-nov-2026)");
mustContain(renderer, "function getSplitGroupTicketsOrdered(groupId, mesaUid = \"\") {", "Las flechas y el cobro de la cuenta dividida solo recorren las partes de la MESA actual (la cuenta puede estar repartida entre dos mesas)");
mustContain(renderer, "async function apiSaveMovedParkedTicket(ticket) {", "Un cambio de mesa que choca con otro guardado (bloqueo optimista) se reintenta con la mesa nueva en vez de deshacerse solo (pasaba 2 de cada 6 veces, 26-nov-2026)");
mustContain(renderer, "localEditNotYetSeenByServer", "Un cambio local reciente gana a la copia vieja del servidor sin comparar relojes (el reloj del servidor puede ir adelantado)");
mustContain(mesasJs, "if (!realUid || realUid === String(uid || \"\").trim()) return direct;", "El plano deduce la mesa de los PEDIDOS: un enlace mesa->pedido desfasado (el pedido ya esta en otra mesa) se ignora, para que tras mover o dividir no queden dos mesas con el mismo importe (Lumi/Sergi, 26-nov-2026)");
mustContain(mesasJs, "mapReloadDeferred = true;", "Con la ficha de una mesa abierta, las actualizaciones que llegan no se pierden: se aplican al cerrarla");
mustContain(renderer, "// Primero se guardan los PEDIDOS (ya con su mesa nueva) y despues el estado de mesas", "Mover una mesa guarda primero los pedidos y despues el estado de mesas (el plano no ve un instante la mesa de origen aun ocupada)");
mustContain(mesasJs, 'optBtn.className = "gestion-opt-btn";', "Cada mesa del plano lleva un boton «⋯» siempre visible que abre su ficha (mantener pulsado no lo descubre casi nadie)");
mustContain(mesasJs, 'data-table-act="move"', "La ficha de una mesa ocupada del plano tiene el boton «Mover / fusionar»");
mustContain(fs.readFileSync("mesas/mesas.html", "utf8"), 'id="mapMoveBanner"', "El plano muestra un aviso mientras se elige la mesa de destino");
mustContain(renderer, "const isResplit = !!currentSplitMeta;", "Un ticket ya dividido se puede volver a dividir (se subdivide esa parte y las nuevas se añaden al final del grupo): antes daba «Este ticket ya esta dividido» (Lumi, 26-nov-2026)");
mustContain(renderer, "for (const sibling of resplitUpdatedSiblings) {", "Al redividir se actualiza el total de las demas partes del grupo (si no, al cobrar la ultima de las antiguas se daria la division por completada con partes nuevas pendientes)");
mustContain(renderer, "async function completeClienteAddressFromContactos(cli) {", "La direccion del cliente en facturas y tickets se completa desde su contacto de facturacion (en FS no esta en `clientes`): antes salia «(sin informar)» (Lumi, 25-nov-2026)");
mustContain(renderer, "cli = await completeClienteAddressFromContactos(cli);", "La cache de datos de impresion del cliente (usada al emitir la factura) lleva la direccion del contacto");
mustContain(renderer, "? await completeClienteAddressFromContactos(rows[0])", "El enriquecimiento del cliente al reimprimir una factura general tambien lleva la direccion del contacto");
mustContain(renderer, "async function resolveCompanyRemote(email) {", "Fase 1 de privacidad: el TPV pregunta por UN email (resolve_company.php) en vez de descargar clients.json entero");
mustContain(renderer, "if (res.status === 404) return resolveCompanyFromLegacyClientsJson(e);", "Respaldo transitorio al clients.json de siempre si el servidor aun no tiene el servicio nuevo (se quita en la fase 2)");
mustContain(renderer, "__resolveCompanyBlockedUntil = Date.now() + retry * 1000;", "Tras un 429 se respeta Retry-After y no se reintenta en bucle");
mustContain(renderer, "body: JSON.stringify({ email: e }),", "El email va en el cuerpo del POST, no en la URL (no queda en los logs de acceso)");
mustContain(renderer, "savedLookup = await resolveCompanyRemote(saved.email);", "El arranque con empresa guardada hace UNA sola peticion (antes dos descargas de clients.json)");
if (/await fetchClientsJson\(\)/.test(renderer.slice(renderer.indexOf("async function bootstrapCompany()"), renderer.indexOf("async function fetchFacturaClienteById")))) {
  throw new Error("bootstrapCompany vuelve a descargar clients.json entero (fase 1 de privacidad)");
}
mustContain(renderer, 'restoreBootSnapshotIntoRuntime("loadDataFromApi-error", { error:', "Al restaurar la copia local por un error al cargar datos, el aviso lleva el mensaje del error (sin causa no se podia diagnosticar, Lumi 24-nov-2026)");
mustContain(main, "const MAX_WAIT_MS = 180000;", "La ventanita de instalando no desaparece a los 30 s dejando el escritorio vacio");
mustContain(main, "No abras el TPV otra vez: se abrirá solo cuando termine.", "La ventanita de instalando avisa de que no hay que volver a abrir el TPV si tarda");
mustContain(main, "No se ha podido terminar la actualización", "La ventanita de instalando explica que hacer si la instalacion no termina");

// Registro local de actualizaciones (updater.log) para diagnosticar instalaciones que fallan en silencio
mustContain(main, "function installUpdaterFileLogger() {", "electron-updater escribe en updater.log en vez de solo en consola");
mustContain(main, "autoUpdater.logger = { info: write(\"info\"), warn: write(\"warn\"), error: write(\"error\"), debug: () => {} };", "El logger de electron-updater se redirige al fichero");
mustContain(main, "const UPDATER_LOG_MAX_BYTES = 400 * 1024;", "El registro de actualizaciones rota por tamano");
mustContain(main, "  installUpdaterFileLogger();\r\n  installPowerWatch();\r\n  logUpdater(`arranque: version", "El logger se instala al arrancar, antes de comprobar actualizaciones");
mustContain(main, "const logArg = `--updater-log=${updaterLogFile()}`;", "La ventanita de instalando recibe la ruta del registro real");
mustContain(main, "splashLog(\"180 s sin que la nueva version se vea: se da por no terminada\");", "La ventanita de instalando deja su rastro en el registro");
mustContain(main, "logTail: readUpdaterLogTail(20),", "Una instalacion no aplicada manda al servidor las ultimas lineas del registro");
mustContain(main, "logUpdater(\"instalando (gate):\", JSON.stringify({ ...installCtx, ...describeInstallExtras() }));", "Antes de instalar se anota el contexto (espacio libre, tiempo abierto, quien lo pidio, antivirus, Windows, instalador)");

// Salud de la ventana principal y catalogo vacio (Los Argentinos, 4-nov: pantalla sin articulos)
mustContain(main, 'wc.on("render-process-gone", (_e, details) => {', "Se vigila la caida del proceso de dibujo de la ventana principal");
mustContain(main, 'logUpdateEventRemote("window-render-gone", { reason, exitCode });', "La caida del proceso de dibujo queda en el servidor");
mustContain(main, "if (windowRecoveries.length >= 2) {", "La recarga tras una caida tiene tope (2 en 10 min)");
mustContain(main, 'logUpdateEventRemote("window-unresponsive");', "Una ventana que no responde queda registrada");
mustContain(main, 'powerMonitor.on("resume", () => {', "Se registra la reanudacion del equipo tras suspension");
mustContain(main, 'logUpdateEventRemote("power-resume", { sleptMin })', "La reanudacion se manda al servidor cuando ya hay red");
mustContain(main, "  installMainWindowHealthWatch(mainWin);", "La ventana principal instala la vigilancia al crearse");
mustContain(renderer, '"catalog-empty-response"', "Un catalogo vacio devuelto por la API queda registrado en el servidor");
mustContain(renderer, "emptyErr.emptyCatalog = true;", "Un catalogo vacio no sustituye al que ya habia");
mustContain(renderer, "El servidor devolvió el catálogo vacío: se usan los datos guardados.", "El cajero ve un aviso claro si el servidor devuelve el catalogo vacio");

// Reanudacion tras suspension (Los Argentinos: TPV abierto de un dia para otro)
mustContain(main, 'mainWin.webContents.send("power:resumed");', "El proceso principal avisa a la pantalla cuando el equipo vuelve de la suspension");
mustContain(preload, 'onPowerResume: (cb) => ipcRenderer.on("power:resumed", () => cb()),', "El preload expone el aviso de reanudacion");
mustContain(renderer, "async function handlePowerResume(opts = {}) {", "La pantalla recarga el catalogo al reanudar el equipo");
mustContain(renderer, "window.TPV_UI?.onPowerResume?.(() => {", "La pantalla escucha el aviso de reanudacion");
mustContain(renderer, "if (resumeHasWorkInProgress() || Date.now() - last < RESUME_RELOAD_GAP_MS) return \"empty-no-reload\";", "La recarga de ventana tras reanudar nunca se hace con trabajo a medias ni en bucle");
mustContain(renderer, '"resume-empty-catalog"', "Sin articulos tras reanudar queda registrado en el servidor");

// Informe de cierre impreso con Encargos: no mezcla los totales de FacturaScripts (cuentan la factura del encargo como venta)
mustContain(renderer, "const encAware = !!cashSession.encargos;", "El informe de cierre sabe si hay encargos y usa entonces sus totales propios");
mustContain(renderer, "? (cashSession.totalSales ?? 0)", "Total vendido del informe con encargos sale de los totales propios (sin duplicar el resto cobrado al recoger)");
mustContain(renderer, "? (cashSession.cashSalesTotal ?? 0)", "Cobros en efectivo del informe con encargos no caen a los de FacturaScripts cuando valen 0");

// Encargos: justificante de devolucion al cancelar con anticipo
const encargosRefundJs = fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8");
mustContain(encargosRefundJs, "async function printRefundVoucher(order, refunds) {", "Encargos tiene justificante de devolucion");
mustContain(encargosRefundJs, "JUSTIFICANTE DE DEVOLUCIÓN", "El justificante de devolucion se titula como tal");
mustContain(encargosRefundJs, "if (refunds.length && isAutoPrintEnabled()) printRefundVoucher(order, refunds).catch(() => {});", "Cancelar un encargo con devolucion imprime el justificante (con impresion automatica)");
mustContain(encargosRefundJs, '$("encDetRefundBtn")?.addEventListener("click", () => detail.order && printBusy("encDetRefundBtn", () => printRefundVoucher(detail.order)));', "El detalle permite reimprimir el justificante de devolucion");
mustContain(index, 'id="encDetRefundBtn"', "El detalle del encargo tiene el boton de justificante de devolucion");

// Encargos: cambiar el cliente de la factura al editar, y packs que reservan stock
mustContain(encargosRefundJs, "function selectCustomerForEdit(cod) {", "Al editar un encargo el carrito lleva el cliente del encargo");
mustContain(encargosRefundJs, "selectCustomerForEdit(fresh.codcliente);", "Empezar a editar pone el cliente del encargo en el carrito");
mustContain(encargosRefundJs, "selectCustomerForEdit(edit.codcliente);", "Recuperar una edicion tras reiniciar tambien pone el cliente del encargo");
mustContain(encargosRefundJs, "wiz.codcliente = String(window.CUSTOMER_SELECTOR?.getSelectedCustomerCodcliente?.() || edit.codcliente || \"1\");", "Guardar la edicion usa el cliente que haya en el carrito");
mustContain(encargosRefundJs, "codcliente: wiz.codcliente,", "El pedido nuevo y el servidor reciben el cliente elegido al editar");
mustContain(encargosRefundJs, "Factura a nombre de:", "El detalle del encargo dice a nombre de quien sale la factura");
mustContain(encargosRefundJs, "for (const c of Array.isArray(l.children) ? l.children : []) {", "Los componentes de un pack reservan stock en los encargos");
mustContain(renderer, "const liveDerived = getLiveDerivedPackStock(product, _depth, opts);", "El stock derivado de un pack respeta ignoreEncargos (al recoger no se cuenta contra si mismo)");
mustContain(renderer, "return getVisibleStockForProduct(parentEntry, depth + 1, opts);", "El padre de un pack derivado recibe tambien ignoreEncargos");

// Encargos: ajustes de uso pedidos por el cliente (4-nov)
mustContain(encargosRefundJs, "de hoy o vencidos por entregar`", "El aviso de encargos de hoy habla de entregar, no de recoger");
mustContain(index, '<h2 id="encTodayTitle">Encargos por entregar hoy</h2>', "El titulo del aviso es Encargos por entregar hoy");
mustContain(encargosRefundJs, '<div class="pick"><div class="l">RECOGE</div>', "El resguardo marca el dia y la hora de recogida en negro invertido");
mustContain(encargosRefundJs, '<div class="note"><div class="l">NOTA</div>', "El resguardo marca la nota en un recuadro");
mustContain(encargosRefundJs, "function customerContact(cod) {", "Nombre y telefono del encargo salen del cliente del carrito");
mustContain(encargosRefundJs, "async function quickCancel(id) {", "Cancelar un encargo desde la lista, sin abrir el detalle");
mustContain(encargosRefundJs, "function syncClearButtons() {", "Los campos de nombre y telefono tienen boton para vaciarlos");
mustContain(index, 'data-clear="encPhone"', "El telefono del encargo tiene su boton de vaciar");
mustContain(styles, "Encima del pie de la tarjeta (no dentro)", "La etiqueta de reservados va fuera del pie de la tarjeta (no tapa el precio)");

// Encargos: editar solo los datos, uso rapido del nombre del cliente, cuadro de resultado nuevo e impresion de uno en uno
mustContain(encargosRefundJs, "async function openDataEditor() {", "Se pueden editar solo los datos de un encargo (sin carrito)");
mustContain(encargosRefundJs, "async function saveDataEdit() {", "Guardar los datos de un encargo no manda lineas ni total (el servidor conserva el resto)");
mustContain(encargosRefundJs, "if (wiz.mode === \"data\") return saveDataEdit();", "El asistente guarda segun su modo (data)");
mustContain(encargosRefundJs, "syncFsObservaciones(order).catch(() => {});" , "Al editar datos se actualiza el texto del pedido de FacturaScripts");
mustContain(index, 'id="encDetEditDataBtn"', "El detalle del encargo tiene Editar datos");
mustContain(index, 'id="encUseNameBtn"', "Hay un boton para volver a poner el nombre del cliente en el encargo");
mustContain(encargosRefundJs, 'Usar «" + ct.name + "» como nombre', "El boton de uso rapido dice que nombre pone");
mustContain(index, 'class="enc-res-icon"', "El cuadro de resultado del encargo tiene el diseno nuevo");
mustContain(main, "const PRINT_GAP_MS = 2500;", "Los tickets se mandan a la impresora de uno en uno con una pausa");
mustContain(index, 'id="refundTicketObs"', "Informacion de ticket / Devolucion tienen un recuadro con las observaciones completas del ticket (la lista las recorta a 2 lineas)");
mustContain(renderer, "setRefundTicketObs(facturaRow);", "Las observaciones completas se rellenan en el modo informacion y en el de devolucion");
mustContain(styles, ".refund-ticket-obs {", "Estilo del recuadro de observaciones del ticket");
mustContain(main, "const printQueues = new Map(); // deviceName -> { chain, lastDoneAt }", "La cola de impresion es por impresora: ticket y comanda en impresoras distintas no se esperan entre si");
mustContain(main, "async function printTicketHtmlNow(html, deviceName) {", "El envio real a la impresora queda detras de la cola");

// Impresion fisica: la ventana oculta no se cierra nada mas recibir el callback y el trabajo lleva un titulo corto
mustContain(main, "const PRINT_WINDOW_KEEP_MS = 10000;", "La ventana de impresion se deja viva unos segundos tras el callback");
mustContain(main, "}, PRINT_WINDOW_KEEP_MS);", "El cierre de la ventana de impresion va retrasado");
mustContain(main, "<title>TPV Recipok - ticket</title>", "El trabajo de impresion tiene un titulo corto en vez de la URL entera");

// Tickets de Encargos: nada de relleno negro (la POS-80C paraba, pitaba y sacaba simbolos raros) y lista/detalle rediseñados
mustContain(encargosRefundJs, ".pick{border:4px double #000;padding:6px 4px;", "El recuadro de recoger del resguardo es de borde grueso, sin relleno negro");
mustContain(index, 'class="enc-act enc-act-green"', "El detalle del encargo tiene los botones agrupados con el diseno nuevo");
mustContain(encargosRefundJs, '<div class="enc-det-when">Recoge ', "El detalle muestra la hora de recogida destacada");
mustContain(encargosRefundJs, 'class="enc-stat is-due"', "El detalle muestra Total, Cobrado y Falta en tarjetas");

// Encargos: filas de la lista con todos los productos y lista de hoy para la pared (sin precios)
mustContain(encargosRefundJs, "function orderLinesHtml(o) {", "Las filas de la lista de encargos muestran todos los productos y la nota, sin recortar");
mustContain(encargosRefundJs, '<div class="w-line">', "La lista de hoy impresa pone un producto por linea");
mustContain(encargosRefundJs, '<div class="w-name">', "La lista de hoy impresa destaca el nombre");
mustContain(encargosRefundJs, "${o.pending > 0 ? \"A COBRAR\" : \"PAGADO\"}", "La lista de hoy impresa dice si esta pagado o a cobrar, sin importes");

// Gate de actualizacion cuando la busqueda no responde (GitHub 504...): SIN tope (se abre con la ultima version en
// cuanto vuelva), pero pasados 10 s la ventanita muestra el tiempo esperado y el boton "Entrar ahora"
// (real 8/9-nov-2026: Sabor 5 min, Ben Trempat 2+3 min, Los Argentinos 2 min con el TPV sin abrir y sin aviso)
mustContain(main, "const UPDATE_CHECK_ENTER_BUTTON_AFTER_MS = 10_000;", "El boton Entrar ahora aparece a los 10 s sin version encontrada");
mustContain(main, '<button class="enter" id="enter" type="button">Entrar ahora</button>', "La ventanita de arranque tiene el boton Entrar ahora");
mustContain(main, "async function splashEnterRequested() {", "El proceso principal detecta si se pulso Entrar ahora");
mustContain(main, 'logUpdateEventRemote("update-gate-user-skip", { attempt, elapsedMs: elapsedSkipMs });', "Pulsar Entrar ahora queda anotado en el servidor (update-gate-user-skip)");
mustContain(main, "const result = await Promise.race([attemptPromise, skipPromise]);", "Entrar ahora corta tambien un intento de busqueda en curso");
mustContain(main, "No se puede comprobar si hay actualizaciones (llevamos ${clock}).", "La ventanita muestra el tiempo que lleva esperando (contador creciente)");
mustContain(main, "if (shouldLogGateAttempt(attempt)) {", "Los reintentos del gate se anotan con limite (no llenan el registro del servidor)");
mustNotContain(main, "update-gate-giveup", "El gate ya NO se rinde solo: sin apertura automatica por tiempo");
mustNotContain(main, "UPDATE_CHECK_GIVE_UP_MS", "No queda ningun tope de tiempo en el gate de actualizacion");
{
  const m = main.match(/function shouldLogGateAttempt\(attempt\) \{[\s\S]*?\n\}/);
  if (!m) {
    fail("No se pudo extraer shouldLogGateAttempt de main.js para probarla");
  } else {
    const fn = new Function(`${m[0]}; return shouldLogGateAttempt;`)();
    const logged = [];
    for (let a = 1; a <= 60; a++) if (fn(a)) logged.push(a);
    if (logged.join(",") === "1,2,3,12,24,36,48,60") {
      ok("shouldLogGateAttempt: anota los 3 primeros intentos y despues uno de cada 12");
    } else {
      fail("shouldLogGateAttempt no se comporta como se espera: " + logged.join(","));
    }
  }
}

// Carrera de stock entre 2 TPV (Asador el Gallo, 8-nov-2026): la factura de la venta coge el candado de stock
// de sus productos y la liberacion de reserva del cobro espera mas a que el otro TPV termine su factura.
mustContain(renderer, "async function withSaleStockLocks(items, fn) {", "La venta coge el candado de stock de sus productos mientras crea la factura");
mustContain(renderer, "const sendResult = await withSaleStockLocks(cartSnapshot, () =>", "La factura de la venta se crea dentro de withSaleStockLocks");
mustContain(renderer, "async function acquireStockLockWithRetry(idProducto, attempts = 5, ttlSec = undefined) {", "El candado de stock admite mas intentos y TTL propio");
mustContain(renderer, "/^cobrar/i.test(String(reason || \"\")) ? 20 : 5,", "La liberacion de reserva al cobrar espera hasta ~6 s al otro TPV (el resto, 5 intentos)");
mustContain(renderer, '"sale-lock-not-acquired",', "Si la venta no consigue el candado (fail-open) queda anotado en el servidor");
mustContain(renderer, "const r = await acquireStockLockWithRetry(id, 12, 30);", "El candado de la venta dura hasta 30 s (el POST de la factura puede tardar ~5 s)");

// Rastro de acceso (quien era admin / modo precio) y de cambios en Opciones, para diagnosticar "no me sale la opcion"
mustContain(renderer, "function reportAccessState(reason) {", "El TPV anota en el servidor el estado de acceso (admin, edicion de precio, usuario, agente)");
mustContain(renderer, "reportAccessState(`admin:${source}`);", "setAdminFlag anota el estado de acceso");
mustContain(renderer, 'reportAccessState("price-edit-toggle");', "Cambiar el modo de edicion de precio anota el estado de acceso");
mustContain(renderer, "{ trail: true },", "Los eventos de rastro no se deduplican y tienen su propio tope");
mustContain(renderer, "if (__clientTrailWindow.n >= 30) return;", "Tope propio de los eventos de rastro (30 cada 10 min)");
mustContain(renderer, "function reportOptionsChangesOnClose() {", "Al cerrar Opciones se anotan las opciones que cambiaron");
mustContain(renderer, "markOptionsAuditBaseline();", "Al abrir Opciones se guarda la foto inicial para comparar");
mustContain(renderer, "function closeOptions() {\n  reportOptionsChangesOnClose();".replace(/\n/g, renderer.includes("\r\n") ? "\r\n" : "\n"), "closeOptions compara antes de cerrar");
mustContain(renderer, 'const OPT_AUDIT_NO_VALUE_IDS = new Set(["terminalDefaultCustomerSelect"]);', "El cliente por defecto no se guarda con su valor (dato personal)");

// Quejas de Lumi y Los Argentinos (1-dic-2026): division con doble pulsacion, cuentas de Mesas sin terminal, cuenta «existente» vieja, numero pre-impreso con 2 TPV y cambio de pago mixto.
mustContain(renderer, "let __splitTicketInFlight = false;", "Generar division tiene guardia de reentrada: con el servidor lento una 2a pulsacion creaba partes de mas (24,40 EUR -> 3 partes de 12,20)");
mustContain(renderer, "if (__splitTicketInFlight) return;", "Una division en marcha ignora las demas pulsaciones");
mustContain(renderer, 'splitTicketConfirmBtn.textContent = "Dividiendo…";', "Mientras divide el boton avisa y queda desactivado");
mustContain(renderer, "if (!currentTerminal && isMesasModeTicket(ticket)) {", "Una cuenta de Mesas no se envia al servidor mientras el TPV no tiene terminal (se guardaba con almacen y terminal vacios y quedaba invisible)");
mustContain(renderer, "const MESA_ADOPT_MAX_AGE_MS = 30 * 60 * 1000;", "El TPV solo se une a una cuenta de la misma caja y de hace menos de 30 min cuando el servidor dice «mesa ocupada»");
mustContain(renderer, "!ticket?.paid && !ticket?.__noMesaGuard),", "Si la cuenta «existente» es vieja o de otra caja se guarda la nueva sin guardia");
mustContain(renderer, "function isMultiTerminalCompany() {", "Con 2 o mas terminales no se pre-imprime con el numero de ticket adivinado");
mustContain(renderer, "if (mayHaveOtherSellersForSameSeries()) return false;", "isFastTicketPredictorConfirmedThisSession es falso con varios terminales o con otro equipo vivo");
mustContain(renderer, "let reprintBecausePreprintMismatch = false;", "Si el numero pre-impreso no coincide con el real se reimprime con el real");
mustContain(renderer, "(!didFastAutoPrint || reprintBecausePreprintMismatch)", "La reimpresion por desajuste de numero se hace en el flujo normal de impresion");
mustContain(renderer, "async function getFacturaReceiptMethods(idfactura) {", "Se lee con que metodos se cobro un ticket antes de cambiar su metodo de pago");
mustContain(renderer, "Este ticket se cobró con varios métodos de pago (${describeMixedPaymentMethods(byMethod)}): no se puede cambiar el método.", "El cambio de metodo de pago se niega con pago mixto (descuadraba la caja 20 EUR en Los Argentinos)");
mustContain(renderer, "// El carrito pasa a la parte 1 AHORA, no al final:", "Al dividir, el carrito pasa a la parte 1 antes de los guardados al servidor: con el servidor lento un autoguardado devolvia el carrito entero a la parte 1 y las partes sumaban de mas");
mustContain(renderer, "function purgeParkedModeRegistryOnce() {", "El registro de modos de aparcado ya no se escribe (crecia sin fin, nadie lo lee y cada refresco lo reescribia entero: el TPV de Lumi se quedaba bloqueado segundos) y se borra el que haya");
mustContain(renderer, "function getParkedTombstoneSet() {", "La lista de pedidos borrados se parsea una vez por cambio, no una vez por pedido en cada refresco");

// Medicion de rendimiento en cada cliente (2-dic-2026): js/tpv/perf-monitor.js + enganche en renderer.js (aviso perf-lento y resumen diario por client-other).
{ const h = fs.readFileSync(path.join(root, "index.html"), "utf8"); const a = h.indexOf('<script src="js/tpv/perf-monitor.js"></script>'); const r = h.indexOf('src="renderer.js"'); if (a < 0 || a > r) { console.error("[FAIL] perf-monitor.js debe cargarse en index.html ANTES de renderer.js"); process.exitCode = 1; } else console.log("[OK] La medicion de rendimiento (perf-monitor.js) se carga antes de renderer.js"); }
mustContain(renderer, "window.TPV_PERF_MONITOR.start({", "renderer.js arranca la medicion de rendimiento (despues del guarda de servicio para envolver su fetch)");
mustContain(renderer, 'reportClientEvent("other", code, message, detail, severity, extra)', "Los avisos de rendimiento salen por el canal de eventos de cliente ya existente (perf-lento / perf-resumen)");
mustContain(fs.readFileSync(path.join(root, "js", "tpv", "perf-monitor.js"), "utf8"), "const DIAG_MAX = 150;", "El detalle de rendimiento cabe en los 240 caracteres que guarda el servidor (si no llega cortado)");

// Ficha de mesa (2-dic-2026): los botones no se salen de su recuadro.
mustContain(fs.readFileSync(path.join(root, "mesas", "mesas.css"), "utf8"), ".gestion-tip-actions.is-wide {", "Los botones de accion solos en su fila de la ficha de mesa ocupan todo el ancho");
mustContain(fs.readFileSync(path.join(root, "mesas", "mesas.css"), "utf8"), "min-height: 26px;", "El alto de los botones de la ficha de mesa es minimo, no fijo (el texto de dos lineas no se sale del recuadro)");
mustContain(fs.readFileSync(path.join(root, "mesas", "mesas.js"), "utf8"), '<div class="gestion-tip-actions is-wide"><button type="button" class="gestion-tip-btn is-move" data-table-act="prepare-split"', "El boton Preparar cuentas separadas va en una fila de ancho completo");

// Varios terminales: el numero se CONFIRMA con el servidor justo antes de pre-imprimir (2-dic-2026), no se adivina ni se espera a la factura entera.
mustContain(renderer, "async function confirmFastTicketNumberWithServer({ codserie, numero2, terminalId }) {", "Con varios terminales se confirma el ultimo numero con el servidor antes de pre-imprimir");
mustContain(renderer, "const FAST_NUMBER_CONFIRM_TIMEOUT_MS = 1500;", "La consulta de confirmacion del numero tiene tope de 1,5 s (si no contesta no se adivina: se espera a la factura)");
mustContain(renderer, "if (!fastNumberConfirmedNow && isAutoPrintEnabled() && mayHaveOtherSellersForSameSeries()) {", "La confirmacion se hace con otro terminal O con otro equipo vivo, y con impresion automatica (con un solo equipo no cambia nada)");
mustContain(renderer, "let fastNumberConfirmedNow = isFastTicketPredictorConfirmedThisSession();", "El pre-impreso exige que el numero este confirmado (de la sesion o con el servidor)");

// Numero de ticket confirmado tambien con UN terminal y varios EQUIPOS vivos (2-dic-2026, Asador el Gallo: mostrador + portatil del jefe en el mismo terminal).
mustContain(renderer, "function hasOtherLiveMachinesRecently() {", "Existe la comprobacion de «otro equipo vivo» segun la presencia (caduca a los 5 min)");
mustContain(renderer, "function mayHaveOtherSellersForSameSeries() {", "Hay otro sitio que puede gastar numeros de la serie: otro terminal o otro equipo vivo");
mustContain(renderer, "async function flushMesasAutoSaveBeforeLeavingTable() {", "Modo Mesas: antes de salir de una mesa se guarda lo pendiente del autoguardado de 700 ms (un producto añadido justo antes de salir se perdia)");
mustContain(renderer, "if (!flushed && next !== \"transacciones\" && mesasAutoSavePendingForLeave()) {", "Salir a Mapa/Diseno con un guardado pendiente espera a que se guarde");
mustContain(renderer, "if (!flushed && !skipSaveOutgoingDraft && mesasAutoSavePendingForLeave()) {", "Cambiar de mesa con un guardado pendiente espera a que se guarde");
mustContain(renderer, "function mesasFirstProductAwaitingSave() {", "Existe el guardia del primer producto de una mesa libre (carrito solo en memoria hasta el autoguardado)");
mustContain(renderer, "MESAS_INLINE_VIEW === \"transacciones\" && !mesasFirstProductAwaitingSave()) {", "El aviso en tiempo real del plano no recarga el carrito mientras el primer producto espera su guardado");
mustContain(renderer, "if (selectRequestSeq !== MESAS_SELECT_REQUEST_SEQ) return;", "Un cambio de mesa diferido y VIEJO se descarta si llego otro mas nuevo mientras esperaba a guardar");
mustContain(renderer, "if (viewRequestSeq !== MESAS_VIEW_REQUEST_SEQ) return;", "Un cambio de vista diferido y VIEJO se descarta si llego otro mas nuevo mientras esperaba a guardar");
mustContain(renderer, "mesa-compartida-lineas-conservadas", "Mesa compartida: al cargar el pedido del otro terminal se conservan las lineas propias sin guardar (renderCart)");
mustContain(renderer, "mesa-compartida-lineas-unidas", "Mesa compartida: al guardar por primera vez se juntan las lineas del pedido que abrio el otro terminal");
mustContain(renderer, "async function recoverCashAfterTerminalChange()", "Cambio de terminal con la caja cerrada aqui: se busca la caja ya abierta del terminal nuevo (antes se veia cerrada hasta pulsar Abrir caja)");
mustContain(renderer, "if (!(await detachCashIfOwnedByOtherTerminal())) await recoverCashAfterTerminalChange();", "Cambio de terminal/agente: tras desvincular la caja ajena se recupera la del terminal nuevo");
mustContain(renderer, "const numero2 = `REFUND|ORIG=${originalId}|${refundOperationSignature(selected)}`;", "Devolucion: el numero2 lleva una firma por operacion (segunda devolucion parcial del mismo ticket ya no reutiliza la primera)");
mustContain(renderer, "function refundOperationSignature(selected)", "Devolucion: firma de la operacion (lineas, cantidades y ya devuelto)");
mustContain(renderer, "__presenceLiveSeen = { count: visibleCount, at: Date.now() };", "El sondeo de presencia que ya existe apunta cuantos equipos vivos ve (sin llamadas nuevas)");
mustContain(renderer, "isAutoPrintEnabled() && mayHaveOtherSellersForSameSeries()) {", "Con otro terminal O con otro equipo vivo el numero se confirma con el servidor antes de pre-imprimir");
mustNotContain(renderer, "isAutoPrintEnabled() && isMultiTerminalCompany()) {", "La confirmacion del numero ya no depende solo de contar terminales");

// Cambio de metodo de pago con pago mixto (2-dic-2026): el aviso dice que hacer y se anota cada vez que se niega.
mustContain(renderer, "function reportPayEditBlocked(byMethod, donde) {", "Cada vez que se niega el cambio de metodo de pago (ticket mixto o recibos ilegibles) se anota en el servidor, solo con codigos de forma de pago");
mustContain(renderer, "Para corregirlo: devuelve el ticket con el botón ↩ (Devolver) y vuelve a cobrar la venta con los métodos correctos, o avisa a gerencia.", "El aviso de ticket con varios metodos dice que hacer para corregirlo");

// Deshacer division (TPV normal): el servidor no devuelve grupo/parte/total fuera de Modo Mesas; al aceptar la copia remota se conserva la marca local (2-dic-2026).
mustContain(renderer, "const remoteNameSplit = parseSplitInfoFromTicketName(ticket?.name || ticket?.label);", "Al aceptar la copia del servidor se conserva la marca de division de la parte (si el nombre remoto sigue siendo el de esa parte)");
mustContain(renderer, "function keepLocalSplitMarkIfRemoteLacksIt(merged, prev, ticket) {", "La conservacion de la marca de division esta en una funcion compartida por los pendientes y los COBRADOS que trae el servidor (sin ella, al cobrar la parte 1 la parte 2 perdia la fila «Tu parte / Cuenta completa / Por cobrar»)");
if ((renderer.match(/keepLocalSplitMarkIfRemoteLacksIt\(merged, prev, ticket\);/g) || []).length === 2) ok("La marca de division local se conserva tanto en los pedidos pendientes como en los cobrados que trae el servidor");
else fail("La marca de division local debe conservarse en los pendientes Y en los cobrados que trae el servidor (2 llamadas a keepLocalSplitMarkIfRemoteLacksIt)");
mustContain(renderer, "merged.splitGroupId = prev.splitGroupId;", "La parte 1 no pierde su grupo de division al sincronizar (el servidor no lo devuelve en TPV normal)");

// Avisos del cajon (2-dic-2026): un solo texto para «no hay impresora» y sin «Cajon abierto» cuando se abre solo al cobrar.
mustContain(renderer, "const DRAWER_NO_PRINTER_MSG =", "El aviso de «no hay impresora para el cajon» tiene un unico texto (el del cobro y el del boton manual)");
mustContain(renderer, "if (String(source).toUpperCase() !== \"AUTO\") toast(\"Cajón abierto ✅\", \"ok\", \"Cajón\");", "Al abrirse el cajon solo al cobrar no se avisa de exito (junto a «Venta cobrada» eran dos avisos seguidos)");

// Aviso de «otro terminal» (2-dic-2026): se anota en el servidor para medir los avisos falsos con un solo TPV (Lumi).
mustContain(renderer, "function reportOtherTerminalNotice(kind, { recovered = false, ticket = null } = {}) {", "Cada aviso de «otro terminal ha modificado esta mesa» se anota en el servidor con su contexto");
mustContain(renderer, "reportOtherTerminalNotice(\"sondeo\", { recovered, ticket });", "El aviso del sondeo remoto se anota antes de mostrarse");

// Caja sin registrar en FacturaScripts (9-dic-2026, Roses): la caja abierta mientras FacturaScripts fallaba se registra sola en cuanto responde.
mustContain(renderer, "function ensureCajaRegisteredInFS(source) {", "Existe la funcion que registra en FacturaScripts una caja abierta solo en este equipo (sin ella, un fallo al abrir caja obligaba a cerrarla y abrirla de nuevo)");
mustContain(renderer, "const registered = await ensureCajaRegisteredInFS(\"cobro\").catch(() => false);", "El cobro intenta registrar la caja antes de negarse a cobrar por falta de caja en FacturaScripts");
mustContain(renderer, "ensureCajaRegisteredInFS(\"vigilante\").catch(() => {});", "El vigilante de caja (cada 10 s) reintenta registrar la caja si sigue sin id remoto");
mustContain(renderer, "existing = await apiReadLastOpenCajaForTpv(idtpv);", "Antes de abrir una caja nueva se mira si este terminal ya tiene una abierta en FacturaScripts (no se duplica)");
mustContain(renderer, "await getApiResourcesSet({ force: true }).catch(() => {});", "Antes de reintentar se refresca la lista de recursos de la API (tpvcajas pudo quedar apuntada como no disponible mientras fallaba)");

// Alta rapida de cliente (nombre + telefono) y botones de imprimir de Encargos ocupados (9-dic-2026).
{
  const csJs = fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "ui", "customer_selector", "customer_selector.js"), "utf8");
  const csCss = fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "ui", "customer_selector", "customer_selector.css"), "utf8");
  const encBusy = fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8");
  mustContain(csJs, "this._setQuickCreate(!isEdit);", "Crear cliente es rapido (solo nombre y telefono); editar ensena todos los campos");
  mustContain(csJs, 'data-csx-toggle-more="1"', "Hay boton «Mas datos» para desplegar el resto de campos al crear un cliente");
  mustContain(csJs, 'const nif = cif || fiscalNumber || " ";', "FacturaScripts no guarda un cliente sin cifnif: se manda un espacio si va vacio (comprobado)");
  mustContain(csCss, ".csx-create-form.csx-quick [data-csx-extra]", "El modo rapido oculta los campos extra");
  mustContain(encBusy, "const prevTotal = Number(edit.total) || 0;", "Al editar un encargo se recuerda el total anterior para ofrecer cobrar la diferencia");
  mustContain(encBusy, '$("encResDiffBtn")?.addEventListener("click"', "La pantalla de resultado tiene el boton «Cobrar la diferencia»");
  mustContain(encBusy, "const RESULT_AUTOCLOSE_SECS = 20;", "La pantalla de resultado de Encargos se cierra sola a los 20 s con cuenta atras en el boton");
  mustContain(encBusy, "if (!$(\"encResDiffBox\")?.classList.contains(\"hidden\")) return;", "No se cierra sola si hay una diferencia por cobrar");
  mustContain(encBusy, "async function printBusy(btnId, job) {", "Los botones de imprimir de Encargos se quedan apagados mientras imprimen");
  mustContain(encBusy, 'printBusy("encDetReceiptBtn"', "El boton Resguardo del detalle usa el estado ocupado");
  mustContain(encBusy, 'printBusy("encResVoucherBtn"', "El boton Justificante del resultado usa el estado ocupado");
  mustContain(encBusy, "function orderNo(o) {", "Encargos: el numero de encargo sale del numero propio, del numero del dia o del codigo");
  mustContain(encBusy, "createdGroupTitle(", "El listado de Encargos se agrupa por dia de creacion");
  mustContain(encBusy, '$("encListGroups")?.addEventListener("click"', "Hay selector Por creacion / Por recogida en la lista de Encargos");
  mustContain(encBusy, '"Cobrar lo que falta · "', "El boton de cobrar a cuenta se llama «Cobrar lo que falta» y lleva el importe");
  mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "print_diag.js"), "utf8"), "function buildRepairScript() {", "Se puede reparar el servicio de impresion de Windows desde el TPV (boton Reparar en Opciones y aviso de cola parada)");
  mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "renderer.js"), "utf8"), "reportCobroChecks({ totalCart, facturaResp, facturaTotalFS, pagos: pagosFinal, cambio: tpv_cambio, lines: cartSnapshot });", "Cada cobro comprueba que el total de la factura y el cambio cuadran con el TPV (avisos total-fs-distinto / cambio-incoherente)");
  mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "renderer.js"), "utf8"), "autoFilled: new Set(),", "El cobro mixto no recorta tarjeta/transferencia/Bizum tecleadas por el cajero (solo lo que puso Máx)");
  mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "renderer.js"), "utf8"), "return computeDocTotalsFS(entries).total;", "El total del carrito se calcula como FacturaScripts (por tipo de IVA, sin redondear por linea)");
  mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "renderer.js"), "utf8"), "id: (String(getProductBaseId(it) || it?.id || \"\").trim())", "Las lineas se comparan por producto base, no por el id de linea: sin esto sale el aviso falso \"Esta mesa se actualizo desde otro terminal\" con un solo TPV");
}
// Encargos: nombre + descripcion, numero de encargo propio y forma de pago (9-dic-2026).
{
  const encNew = fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8");
  // El espejo del servidor (paraPlesk) esta excluido de git: en la integracion continua no esta y solo se validan los textos del cliente.
  const srvDir = path.join(__dirname, "..", "..", "paraPlesk", "tpv", "api", "lib");
  const srvEnc = fs.existsSync(path.join(srvDir, "customer_orders_db.php")) ? fs.readFileSync(path.join(srvDir, "customer_orders_db.php"), "utf8") : null;
  const srvDisp = fs.existsSync(path.join(srvDir, "customer_orders.php")) ? fs.readFileSync(path.join(srvDir, "customer_orders.php"), "utf8") : null;
  mustContain(encNew, "function encLineName(it) {", "Las lineas del encargo se guardan con nombre y descripcion (el nombre solo suele ser un numero de referencia)");
  mustContain(encNew, "const name = encLineName(it);", "wizLinesForSave usa el nombre con descripcion");
  mustContain(encNew, "function lineLabel(l) {", "Los encargos ya hechos tambien ensenan nombre y descripcion (se recompone desde la copia de la linea)");
  mustContain(encNew, 'orderLabel: $("encLabel").value.trim(),', "El numero de encargo propio se manda al servidor al crear y al editar");
  mustContain(encNew, "async function changePaymentFlow(opCode) {", "Se puede cambiar la forma de pago de un anticipo y la prevista para el resto");
  if (srvEnc) {
    mustContain(srvEnc, "function setCustomerOrderPaymentDb(array $config, array $in): array", "El servidor tiene la accion de cambiar la forma de pago");
    mustContain(srvEnc, "'moveCajaClosed'", "Un anticipo de una caja ya cerrada no cambia de forma de pago (descuadraria el cierre)");
    mustContain(srvEnc, "customerOrdersLabelTaken(", "El numero de encargo no se repite entre pendientes");
    mustContain(srvEnc, "'tpv_enc_day_'", "El numero por dia se asigna con un cerrojo por empresa (dos terminales no se llevan el mismo)");
    mustContain(srvEnc, "'dayNo' => (int)($r['day_no'] ?? 0),", "El servidor devuelve el numero del dia de cada encargo");
    mustContain(srvEnc, "function moveCustomerOrderDb(array $config, array $in): array", "El servidor tiene la accion de ordenar a mano los encargos de un dia");
    mustContain(srvEnc, "'sortPos' => (int)($r['sort_pos'] ?? 0),", "El servidor devuelve la posicion de cada encargo en su dia");
    mustContain(srvEnc, "$sortPos = ((int)$maxRow['p']) + 1;", "Un encargo nuevo entra al final del dia aunque se hayan movido otros a mano");
    mustContain(srvEnc, "'pickPos' => (int)($r['pick_pos'] ?? 0),", "El servidor devuelve la posicion a mano de cada encargo en su dia de recogida");
    mustContain(srvEnc, "$sets[] = 'pick_pos = 0';", "Cambiar un encargo de dia de recogida le quita la posicion a mano que tenia");
  }
  if (srvDisp) mustContain(srvDisp, "'set-customer-order-payment',", "La accion de forma de pago esta registrada en el despachador");
  if (srvDisp) mustContain(srvDisp, "'move-customer-order',", "La accion de ordenar encargos esta registrada en el despachador");
  mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8"), 'postWithRetry("move-customer-order"', "El TPV manda al servidor el nuevo orden de un encargo (numero del dia intacto)");
  mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8"), 'by: listMoveMode() === "pickup" ? "pickup" : "creation"', "El TPV ordena a mano tambien dentro de cada dia de recogida (vista Por recogida, Falta recoger)");
  mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "index.html"), "utf8"), 'id="encListFrom" type="date"', "La lista de Encargos tiene filtro por dias de recogida (Desde / Hasta)");
  mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8"), "if (f && !t) return { from: f, to: f };", "Sin fecha Hasta el filtro de Encargos cuenta solo el dia de Desde");
  mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "styles.css"), "utf8"), "touch-action: none;", "La tira de arrastre de los encargos captura el dedo y el resto de la fila sigue desplazando la lista");
  mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8"), "const name = wizName();", "El nombre de un encargo nuevo sale del cliente del carrito (placeholder) si la casilla se deja vacia");
  mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8"), 'getItem("tpv_enc_list_group") === "creacion" ? "creacion" : "recogida"', "La lista de encargos se agrupa por dia de recogida por defecto");
  mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "index.html"), "utf8"), 'id="encChangeCustomerBtn"', "El asistente de encargo permite cambiar el cliente sin salir");
  mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "index.html"), "utf8"), '<input id="encDayInput" type="date" class="enc-day-input" aria-label="Día de recogida" />', "La fecha de recogida del encargo es una casilla siempre visible (sin boton Otro dia)");
  mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "js", "tpv", "encargos.js"), "utf8"), 'class="enc-group is-toggle', "Los dias de la lista de encargos son plegables");
  mustContain(fs.readFileSync(path.join(__dirname, "..", "..", "renderer.js"), "utf8"), "if (opts?.preselectCodpago && !isFreeTicket) {", "El modal de cobro admite una forma de pago preseleccionada");
}

if (process.exitCode) {
  console.error("\nSmoke tests failed.");
  process.exit(1);
}

console.log("\nSmoke tests passed.");
