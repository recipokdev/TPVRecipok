const net = require("net");
const {
  buildSetupCommand,
  parseSetupResponse,
  buildCloseCommand,
  buildStatusCommand,
  parseStatusResponse,
  buildChargeCommand,
  parseChargeResponse,
  isChargeFrameComplete,
  DEFAULT_PAYOUT_CODEC,
  classifyPayout,
  ERROR_CODES,
} = require("./cashlogy-protocol");

// Mirrors the shape ScaleManager uses for its own config (js/tpv/scale/scale-manager.js):
// a small, explicit default plus whatever the settings store overrides.
function normalizeCashlogyConfig(raw = {}) {
  return {
    enabled: !!raw.enabled,
    host: String(raw.host || "127.0.0.1").trim() || "127.0.0.1",
    port: Number.isFinite(Number(raw.port)) ? Number(raw.port) : 8092,
    tillCode: Number.isFinite(Number(raw.tillCode)) ? Number(raw.tillCode) : 1,
    // The manual (6.4.1) treats charge as a human-paced operation: the customer has to
    // find and insert cash. This is NOT a network timeout, it is "give up waiting for a
    // person", so it defaults much longer than a normal API call (5 min; antes 2 min).
    // Si se agota, la maquina puede seguir esperando: ver this._orphan y state.lateCharge.
    connectTimeoutMs: Number.isFinite(Number(raw.connectTimeoutMs))
      ? Number(raw.connectTimeoutMs)
      : 5000,
    // El #I# («preparar la maquina») la deja lista y puede tardar bastante mas que abrir el TCP, sobre todo la primera vez tras
    // arrancar el programa (3-dic-2026: en Ochoa la primera conexion daba error y «Reconectar» funcionaba). Plazo propio, largo.
    setupTimeoutMs: Number.isFinite(Number(raw.setupTimeoutMs))
      ? Number(raw.setupTimeoutMs)
      : 45000,
    chargeTimeoutMs: Number.isFinite(Number(raw.chargeTimeoutMs))
      ? Number(raw.chargeTimeoutMs)
      : 300000,
    // Devoluciones por el cajon (manual 6.2.14 "Payout amount", orden #P#). ENCENDIDO por defecto desde el 7-dic-2026: probado con
    // la maquina real el 4-dic (venta de 1,20 € y devolucion entregada por el cajon). Solo se apaga si cashlogy.payoutEnabled vale
    // false en tpv-config.json o desde Opciones.
    payoutEnabled: raw.payoutEnabled !== false,
    // Entregar dinero tambien depende de una persona (el cliente recoge el efectivo): mismo orden de plazo que un cobro.
    payoutTimeoutMs: Number.isFinite(Number(raw.payoutTimeoutMs))
      ? Number(raw.payoutTimeoutMs)
      : 300000,
  };
}

// CashlogyManager — TCP client for CashlogyConnector's "Express Integration" mode
// (manual 5.2.1): only Setup (#I#), Status (#D#), Charge (#C#) and Close (#E#).
// No Backoffice/Empty/RemoveCash here on purpose — see cashlogy-protocol.js header.
//
// One command in flight at a time: CashlogyConnector itself rejects a second command
// with #ER:BUSY# while one is pending, and this text protocol carries no request id to
// match a reply back to its request, so we never pipeline writes on the same socket.
class CashlogyManager {
  // payoutCodec: { buildFrame, parseResponse, isComplete } de la orden #P# "Payout amount" (manual 6.2.14).
  // Por defecto el de cashlogy-protocol.js; los tests pueden inyectar uno propio.
  constructor({ payoutCodec = DEFAULT_PAYOUT_CODEC } = {}) {
    this.payoutCodec = payoutCodec;
    this.config = normalizeCashlogyConfig({});
    this.socket = null;
    this.onStateChange = null;
    this._nextOperationNumber = 1;
    this._pending = null; // { resolve, reject, timer, parse, socket, isComplete }
    // Cobro cuyo plazo se agoto sin respuesta pero que la maquina puede estar terminando todavia
    // (cliente lento). Mientras exista, el cajon sigue "ocupado" y su respuesta tardia NO se descarta.
    this._orphan = null; // { kind, parse, isComplete, requested, operationNumber, startedAt, socket }

    this.state = {
      enabled: false,
      connected: false,
      connecting: false,
      busy: false,
      // Que operacion de dinero esta en marcha: "charge" | "payout" | null.
      busyKind: null,
      host: this.config.host,
      port: this.config.port,
      protocolVersion: "",
      lastError: null,
      // Resultado de una operacion de dinero que llego DESPUES de que el TPV dejara de esperar (o se perdio la
      // conexion a medias): un cobro (dinero ya en la maquina sin venta) o una entrega (dinero ya entregado al
      // cliente). `kind` dice cual. La interfaz lo avisa una vez por `at`. (Se llama lateCharge por historia.)
      lateCharge: null,
      updatedAt: 0,
    };
  }

  setOnStateChange(fn) {
    this.onStateChange = fn;
  }

  getState() {
    return { ...this.state, config: this.config };
  }

  emitState() {
    this.state.updatedAt = Date.now();
    if (typeof this.onStateChange === "function") this.onStateChange(this.getState());
  }

  setStatePatch(patch = {}) {
    this.state = { ...this.state, ...patch };
    this.emitState();
  }

  async setEnabled(enabled, config) {
    if (config) this.config = normalizeCashlogyConfig({ ...this.config, ...config });
    if (!enabled) {
      // Apagarlo (p. ej. desde Opciones) no debe cerrar CashlogyConnector: #E# termina el
      // programa y su vigilante tarda hasta 2 min en relanzarlo. Solo se suelta la conexión.
      await this.disconnect({ closeConnector: false });
      this.setStatePatch({ enabled: false });
      return this.getState();
    }
    this.setStatePatch({ enabled: true });
    return this.connect(this.config);
  }

  connect(config) {
    if (config) this.config = normalizeCashlogyConfig({ ...this.config, ...config });
    if (this.socket && this.state.connected) return Promise.resolve(this.getState());
    if (this.state.connecting) return Promise.resolve(this.getState());

    this.setStatePatch({
      connecting: true,
      lastError: null,
      host: this.config.host,
      port: this.config.port,
    });

    return new Promise((resolve) => {
      const socket = new net.Socket();
      let settled = false;
      let buffer = "";

      const finish = (patch) => {
        if (settled) return;
        settled = true;
        clearTimeout(connectTimer);
        this.setStatePatch(patch);
        resolve(this.getState());
      };

      // Plazo solo para ABRIR la conexion TCP: en cuanto se abre se cancela (el #I# tiene el suyo, setupTimeoutMs).
      // Antes este mismo plazo de 5 s cubria tambien el #I#, y una maquina que tarda en prepararse daba TIMEOUT_CONNECT.
      const connectTimer = setTimeout(() => {
        socket.destroy();
        finish({ connecting: false, connected: false, lastError: "TIMEOUT_CONNECT" });
      }, this.config.connectTimeoutMs);

      socket.once("error", (err) => {
        finish({ connecting: false, connected: false, lastError: err.message || String(err) });
      });

      // Un error posterior a la conexion (p. ej. ECONNRESET) sin escuchador tumbaba el proceso principal.
      socket.on("error", () => {});

      socket.once("connect", () => {
        clearTimeout(connectTimer);
        this.socket = socket;
        // #I# handshake, exactly once right after the socket opens (manual 6.4:
        // "The first command we execute is set up #I#, ... except if we execute #E#").
        this._sendAndAwait(buildSetupCommand(), parseSetupResponse, this.config.setupTimeoutMs)
          .then((setup) => {
            finish({
              connecting: false,
              connected: true,
              protocolVersion: setup.protocolVersion,
              lastError: setup.ok ? null : setup.errorCode,
            });
          })
          .catch((err) => {
            // Setup failed (timeout or bad reply): don't leave an orphaned open socket
            // behind — only one TPV may hold a connection to a given Cashlogy (#ER:CLAIM).
            socket.destroy();
            finish({ connecting: false, connected: false, lastError: err.message || String(err) });
          });
      });

      socket.on("data", (chunk) => {
        buffer += chunk.toString("latin1");
        this._drainBuffer(() => buffer, (v) => (buffer = v));
      });

      socket.on("close", () => {
        // Un socket viejo (p. ej. tras reconectar desde Opciones) cierra tarde: no debe tocar
        // la conexión nueva ni su petición en curso.
        if (this._pending && this._pending.socket === socket) {
          const { reject, timer } = this._pending;
          clearTimeout(timer);
          this._pending = null;
          reject(new Error("SOCKET_CLOSED"));
        }
        if (this._orphan && this._orphan.socket === socket) {
          // Se cayo la conexion mientras la maquina podia estar cobrando o entregando: no sabemos que paso.
          const { kind, requested, operationNumber } = this._orphan;
          this._orphan = null;
          this.setStatePatch({
            busy: false,
            busyKind: null,
            lateCharge: { at: Date.now(), kind, unknown: true, requested, operationNumber },
          });
        }
        if (this.socket === socket) {
          this.socket = null;
          this.setStatePatch({ connected: false, busy: false, busyKind: null });
        }
      });

      socket.connect(this.config.port, this.config.host);
    });
  }

  // closeConnector=true (al cerrar el TPV) manda #E#, que el manual pide al terminar la
  // sesión y que cierra CashlogyConnector. Con false solo se suelta la conexión TCP.
  async disconnect({ closeConnector = true } = {}) {
    if (!this.socket) return this.getState();
    if (closeConnector) {
      try {
        await this._sendAndAwait(buildCloseCommand({ onTop: true }), (raw) => raw, 3000);
      } catch {
        // best-effort: closing should not throw even if the frame never comes back.
      }
    }
    try {
      this.socket.destroy();
    } catch {
      // ignore
    }
    this.socket = null;
    this.setStatePatch({ connected: false, busy: false, busyKind: null });
    return this.getState();
  }

  async getMachineStatus({ onTop = true } = {}) {
    return this._sendAndAwait(
      buildStatusCommand({ onTop }),
      parseStatusResponse,
      this.config.connectTimeoutMs
    );
  }

  // The operation Recipok needs for a sale: send the sale amount, let CashlogyConnector
  // drive its own on-screen wizard, and resolve with what was collected / returned.
  async charge(amount, opts = {}) {
    return this._runMoneyCommand({
      kind: "charge",
      amount,
      busyMessage: "cashlogy: a charge is already in progress",
      buildFrame: (operationNumber) =>
        buildChargeCommand({ operationNumber, tillCode: this.config.tillCode, amount, ...opts }),
      parse: parseChargeResponse,
      isComplete: isChargeFrameComplete,
      timeoutMs: this.config.chargeTimeoutMs,
      timeoutCode: "TIMEOUT_CHARGE",
    });
  }

  // Devolucion: el cajon ENTREGA `amount` euros al cliente (manual 6.2.14 "Payout amount").
  // Solo acepta el importe: ninguna opcion de la trama sale de aqui (el IPC tampoco las reenvia), a
  // diferencia de charge(), para que por este camino nunca se pueda pedir otra cosa que "pagar X".
  // Resuelve con lo que devuelve el codec mas `operationNumber`; si falla, el error lleva `operationNumber`.
  async payout(amount) {
    if (!this.config.payoutEnabled) {
      throw new Error("cashlogy: payouts are disabled");
    }
    const cents = Math.round(Number(amount) * 100);
    if (!Number.isFinite(cents) || cents <= 0) {
      throw new Error(`cashlogy: invalid payout amount "${amount}"`);
    }
    const codec = this.payoutCodec;
    const sent = await this._runMoneyCommand({
      kind: "payout",
      amount: cents / 100,
      busyMessage: "cashlogy: an operation is already in progress",
      buildFrame: (operationNumber) =>
        codec.buildFrame({ operationNumber, tillCode: this.config.tillCode, amount: cents / 100 }),
      parse: codec.parseResponse,
      isComplete: codec.isComplete,
      timeoutMs: this.config.payoutTimeoutMs,
      timeoutCode: "TIMEOUT_PAYOUT",
    });
    // La clasificacion (paid/partial/nothing/unknown) se calcula aqui, junto a la maquina, para que ni la
    // interfaz ni el IPC tengan que interpretar la respuesta: ver classifyPayout.
    return { ...sent, ...classifyPayout(cents, sent) };
  }

  // Cuerpo comun de las operaciones de dinero (cobrar / entregar): una sola en vuelo, plazo humano y, si
  // se agota, la maquina puede seguir trabajando -> queda un "huerfano" (state.busy) cuya respuesta
  // tardia NO se descarta. Un solo sitio para esa logica: cobros y entregas no se pueden comportar distinto.
  async _runMoneyCommand({ kind, amount, busyMessage, buildFrame, parse, isComplete, timeoutMs, timeoutCode }) {
    if (!this.state.connected || !this.socket) {
      throw new Error("cashlogy: not connected");
    }
    if (this.state.busy) {
      throw new Error(busyMessage);
    }

    const operationNumber = this._nextOperationNumber;
    this._nextOperationNumber = (this._nextOperationNumber % 99999) + 1;

    let frame;
    try {
      frame = buildFrame(operationNumber);
    } catch (err) {
      err.operationNumber = operationNumber;
      throw err; // nada ha salido hacia la maquina
    }

    this.setStatePatch({ busy: true, busyKind: kind });
    let timedOut = false;
    try {
      const parsed = await this._sendAndAwait(frame, parse, timeoutMs, {
        isComplete,
        timeoutCode,
        onTimeout: () => {
          timedOut = true;
          this._orphan = {
            kind,
            parse,
            isComplete,
            requested: Number(amount),
            operationNumber,
            startedAt: Date.now(),
            socket: this.socket,
          };
        },
      });
      return kind === "payout" ? { ...parsed, operationNumber } : parsed;
    } catch (err) {
      if (err && typeof err === "object") err.operationNumber = operationNumber;
      throw err;
    } finally {
      // Con el plazo agotado la maquina puede seguir trabajando: sigue ocupada hasta que conteste o
      // se corte la conexion (si no, una segunda operacion chocaria con ER:BUSY).
      if (!timedOut) this.setStatePatch({ busy: false, busyKind: null });
    }
  }

  // --- internals -----------------------------------------------------------

  // Resolves with parse(rawFrame) once a full frame comes back, or rejects on timeout,
  // write error, or the socket closing mid-wait. Only one call may be in flight (see
  // class comment above) — a second one fails fast with ERROR_CODES.BUSY rather than
  // queuing, since this text protocol has no request id to match a reply to its request.
  _sendAndAwait(frame, parse, timeoutMs, { isComplete = null, onTimeout = null, timeoutCode = "TIMEOUT_CHARGE" } = {}) {
    // Tampoco con una operacion de dinero huerfana (plazo agotado, la maquina aun puede estar trabajando): una
    // orden nueva (p. ej. #D#) haria que la respuesta tardia de aquella se entregara al que no es.
    if (this._pending || (this._orphan && this._orphan.socket === this.socket)) {
      return Promise.reject(new Error(ERROR_CODES.BUSY));
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._pending = null;
        if (onTimeout) {
          try {
            onTimeout();
          } catch {
            // ignore
          }
        }
        reject(new Error(onTimeout ? timeoutCode : "TIMEOUT"));
      }, timeoutMs);

      this._pending = { resolve, reject, timer, parse, socket: this.socket, isComplete };
      this.socket.write(frame, "latin1", (err) => {
        if (err && this._pending) {
          clearTimeout(this._pending.timer);
          this._pending = null;
          reject(err);
        }
      });
    });
  }

  // CashlogyConnector frames are always "#...#"-delimited text; a reply can arrive split
  // across several TCP packets, so we only resolve once a full frame is buffered. Only
  // one request is ever in flight (see class comment), so there is never more than one
  // frame to extract at a time: trim anything before the opening "#" and wait until the
  // buffer also ends in "#" with at least one more "#" in between.
  _drainBuffer(getBuffer, setBuffer) {
    const buffer = getBuffer();
    const start = buffer.indexOf("#");
    if (start === -1) return;
    const frame = buffer.slice(start);
    if (frame.length < 2 || !frame.endsWith("#") || frame.indexOf("#", 1) === -1) return;
    // Trama cortada a medias (acaba en "#" pero faltan campos): se espera al resto.
    const check = this._pending ? this._pending.isComplete : this._orphan ? this._orphan.isComplete : null;
    if (check && !check(frame)) return;

    setBuffer("");
    if (!this._pending && this._orphan) {
      // Respuesta tardia de una operacion de dinero que el TPV ya habia dado por perdida: se conserva, no se tira.
      const { kind, parse, requested, operationNumber } = this._orphan;
      this._orphan = null;
      let result = null;
      try {
        result = parse(frame);
        if (kind === "payout") result = { ...result, ...classifyPayout(Math.round(Number(requested) * 100), result) };
      } catch {
        // ignore
      }
      this.setStatePatch({
        busy: false,
        busyKind: null,
        lateCharge: { at: Date.now(), kind, requested, operationNumber, result },
      });
      return;
    }
    if (this._pending) {
      const { resolve, reject, timer, parse } = this._pending;
      clearTimeout(timer);
      this._pending = null;
      try {
        resolve(parse(frame));
      } catch (err) {
        reject(err);
      }
    }
  }
}

module.exports = { CashlogyManager, normalizeCashlogyConfig };
