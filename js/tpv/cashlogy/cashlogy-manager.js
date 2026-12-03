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
  constructor() {
    this.config = normalizeCashlogyConfig({});
    this.socket = null;
    this.onStateChange = null;
    this._nextOperationNumber = 1;
    this._pending = null; // { resolve, reject, timer, parse, socket, isComplete }
    // Cobro cuyo plazo se agoto sin respuesta pero que la maquina puede estar terminando todavia
    // (cliente lento). Mientras exista, el cajon sigue "ocupado" y su respuesta tardia NO se descarta.
    this._orphan = null; // { parse, requested, operationNumber, startedAt, socket }

    this.state = {
      enabled: false,
      connected: false,
      connecting: false,
      busy: false,
      host: this.config.host,
      port: this.config.port,
      protocolVersion: "",
      lastError: null,
      // Resultado de un cobro que llego DESPUES de que el TPV dejara de esperar (o se perdio la conexion
      // a medias): el dinero puede estar ya en la maquina sin venta. La interfaz lo avisa una vez por `at`.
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
          // Se cayo la conexion mientras la maquina podia estar cobrando: no sabemos que paso.
          const { requested, operationNumber } = this._orphan;
          this._orphan = null;
          this.setStatePatch({
            busy: false,
            lateCharge: { at: Date.now(), unknown: true, requested, operationNumber },
          });
        }
        if (this.socket === socket) {
          this.socket = null;
          this.setStatePatch({ connected: false, busy: false });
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
    this.setStatePatch({ connected: false, busy: false });
    return this.getState();
  }

  async getMachineStatus({ onTop = true } = {}) {
    return this._sendAndAwait(
      buildStatusCommand({ onTop }),
      parseStatusResponse,
      this.config.connectTimeoutMs
    );
  }

  // The one operation Recipok actually needs: send the sale amount, let CashlogyConnector
  // drive its own on-screen wizard, and resolve with what was collected / returned.
  async charge(amount, opts = {}) {
    if (!this.state.connected || !this.socket) {
      throw new Error("cashlogy: not connected");
    }
    if (this.state.busy) {
      throw new Error("cashlogy: a charge is already in progress");
    }

    const operationNumber = this._nextOperationNumber;
    this._nextOperationNumber = (this._nextOperationNumber % 99999) + 1;

    const frame = buildChargeCommand({
      operationNumber,
      tillCode: this.config.tillCode,
      amount,
      ...opts,
    });

    this.setStatePatch({ busy: true });
    let timedOut = false;
    try {
      return await this._sendAndAwait(frame, parseChargeResponse, this.config.chargeTimeoutMs, {
        isComplete: isChargeFrameComplete,
        onTimeout: () => {
          timedOut = true;
          this._orphan = {
            parse: parseChargeResponse,
            requested: Number(amount),
            operationNumber,
            startedAt: Date.now(),
            socket: this.socket,
          };
        },
      });
    } finally {
      // Con el plazo agotado la maquina puede seguir cobrando: sigue ocupada hasta que conteste o
      // se corte la conexion (si no, un segundo cobro chocaria con ER:BUSY).
      if (!timedOut) this.setStatePatch({ busy: false });
    }
  }

  // --- internals -----------------------------------------------------------

  // Resolves with parse(rawFrame) once a full frame comes back, or rejects on timeout,
  // write error, or the socket closing mid-wait. Only one call may be in flight (see
  // class comment above) — a second one fails fast with ERROR_CODES.BUSY rather than
  // queuing, since this text protocol has no request id to match a reply to its request.
  _sendAndAwait(frame, parse, timeoutMs, { isComplete = null, onTimeout = null } = {}) {
    if (this._pending) {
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
        reject(new Error(onTimeout ? "TIMEOUT_CHARGE" : "TIMEOUT"));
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
    const check = this._pending ? this._pending.isComplete : this._orphan ? isChargeFrameComplete : null;
    if (check && !check(frame)) return;

    setBuffer("");
    if (!this._pending && this._orphan) {
      // Respuesta tardia de un cobro que el TPV ya habia dado por perdido: se conserva, no se tira.
      const { parse, requested, operationNumber } = this._orphan;
      this._orphan = null;
      let result = null;
      try {
        result = parse(frame);
      } catch {
        // ignore
      }
      this.setStatePatch({
        busy: false,
        lateCharge: { at: Date.now(), requested, operationNumber, result },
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
