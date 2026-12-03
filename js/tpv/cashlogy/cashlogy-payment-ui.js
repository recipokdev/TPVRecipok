// Bridges the payment modal (renderer.js, renderPayMethods) to the Cashlogy manager
// (main process) without renderer.js needing to know anything about the wire protocol.
// renderer.js only calls the functions exposed at the bottom of this file — same
// pattern already used for the scale (window.TPV_SCALE_CART.resolveScaleQuantityIfNeeded).
(function () {
  // Empresas (slug de su URL de Recipok) a las que se ofrece el cajon automatico. De momento SOLO
  // Confiteria Ochoa (decision del jefe, 2-dic-2026): para abrirlo a otra empresa basta anadirla aqui
  // y publicar una version. Aunque alguien active la clave cashlogy.enabled a mano en otra empresa,
  // ni el boton de cobro ni la seccion de Opciones aparecen.
  const CASHLOGY_ALLOWED_SLUGS = ["confiteriaochoa"];

  function currentSlug() {
    try {
      return String(window.getCurrentSlugForReservations?.() || "").trim().toLowerCase();
    } catch (_) {
      return "";
    }
  }

  function isCashlogyAvailableForCompany() {
    const slug = currentSlug();
    return !!slug && CASHLOGY_ALLOWED_SLUGS.includes(slug);
  }

  function safeToast(msg, type = "info", title = "Cajón automático") {
    try {
      if (typeof toast === "function") {
        // La aplicacion solo da estilo, duracion larga y proteccion (no se retira para hacer sitio) al tipo "err", no a "error":
        // los avisos importantes del cajon («no cobres otra vez», conexion perdida a mitad de un cobro) salian sin estilo y eran los primeros en retirarse.
        toast(msg, type === "error" ? "err" : type, title);
        return;
      }
    } catch (_) {}
    console.log(`[${title}] ${msg}`);
  }

  function eur(n) {
    return `${(Math.round((Number(n) || 0) * 100) / 100).toFixed(2).replace(".", ",")} €`;
  }

  // Deja rastro en el servidor de cada cobro del cajon (importe pedido y cobrado, codigo, aviso) para poder
  // reconstruir despues una diferencia entre la maquina y el ticket. Sin dedup (trail).
  function trace(code, message, detail, severity = "info") {
    try {
      window.reportClientEvent?.("cobro", code, message, detail, severity, { trail: true });
    } catch (_) {}
  }

  // Used to decide whether to even show the "Cajón" button on a cash row: no point
  // offering it if Cashlogy isn't configured/reachable on this terminal.
  async function isCashlogyReady() {
    try {
      if (!isCashlogyAvailableForCompany()) return false;
      const r = await window.TPV_CASHLOGY?.getState?.();
      return !!(r?.ok && r.state?.enabled && r.state?.connected);
    } catch (_) {
      return false;
    }
  }

  // Sends amountEuros to Cashlogy and waits for the cashier to finish at the machine.
  // Returns the euros to put in the payment row's input (already net of any change the
  // machine gave back), or null if nothing should be filled in (cancelled, error, or a
  // non-positive amount) — the cashier can still type the amount by hand in that case.
  // Siempre que la maquina haya recibido dinero y no se devuelva importe, el aviso dice CUANTO.
  async function chargeViaCashlogy(amountEuros) {
    if (!(amountEuros > 0)) return null;
    if (!isCashlogyAvailableForCompany()) return null;
    if (!window.TPV_CASHLOGY?.charge) {
      safeToast("El cajón automático no está disponible en este terminal.", "error");
      return null;
    }

    let response;
    try {
      response = await window.TPV_CASHLOGY.charge(amountEuros);
    } catch (e) {
      trace("cashlogy-error", `cobro ${eur(amountEuros)}: ${e?.message || e}`, { amount: amountEuros }, "error");
      safeToast(`No se pudo hablar con el cajón: ${e?.message || e}`, "error");
      return null;
    }

    if (!response?.ok) {
      const err = String(response?.error || "error desconocido");
      trace("cashlogy-error", `cobro ${eur(amountEuros)}: ${err}`, { amount: amountEuros }, "error");
      if (/TIMEOUT_CHARGE/.test(err)) {
        // El plazo se agoto pero la maquina puede seguir esperando al cliente: NO cobrar otra vez.
        safeToast(
          "El cajón no ha respondido a tiempo. Si el cliente ya ha metido dinero, está dentro de la máquina: no cobres otra vez. En cuanto la máquina termine se avisará aquí.",
          "error",
        );
      } else if (/already in progress/i.test(err)) {
        safeToast("Hay un cobro en marcha en el cajón. Termínalo en la máquina antes de empezar otro.", "warn");
      } else if (/SOCKET_CLOSED/.test(err)) {
        safeToast(
          "Se ha perdido la conexión con el cajón a mitad del cobro. Comprueba en la máquina cuánto se ha cobrado antes de seguir.",
          "error",
        );
      } else {
        safeToast(`El cajón no pudo cobrar: ${err}`, "error");
      }
      return null;
    }

    const result = response.result || {};
    const net = Number(result.netCollected) || 0;
    const detail = {
      requested: amountEuros,
      net,
      auto: result.autoCharged,
      manual: result.manualEntered,
      returned: result.returned,
      code: result.errorCode || result.warning || "",
    };

    if (result.cancelled) {
      if (net > 0.004) {
        trace("cashlogy-cancel-con-dinero", `cancelado con ${eur(net)} cobrados`, detail, "warning");
        safeToast(
          `Cobro cancelado en el cajón, pero la máquina se ha quedado con ${eur(net)}. Revísalo en la máquina antes de seguir.`,
          "error",
        );
      } else {
        trace("cashlogy-cancelado", `cobro ${eur(amountEuros)} cancelado`, detail);
        safeToast("Cobro cancelado en el cajón.", "warn");
      }
      return null;
    }
    if (!result.ok) {
      trace("cashlogy-error", `cobro ${eur(amountEuros)}: error ${result.errorCode || "?"}`, detail, "error");
      if (net > 0.004) {
        safeToast(
          `El cajón dio un error (${result.errorCode || "?"}) y se ha quedado con ${eur(net)}. Revísalo en la máquina antes de seguir.`,
          "error",
        );
      } else {
        safeToast(`El cajón devolvió un error (${result.errorCode || "?"}).`, "error");
      }
      return null;
    }

    trace("cashlogy-cobro", `cobrado ${eur(net)} de ${eur(amountEuros)}`, detail);
    if (result.warning) {
      // WR:LEVEL: el cobro esta hecho; solo avisa de que alguna moneda o billete esta fuera de su nivel.
      safeToast(
        "El cobro SÍ se ha hecho. Aviso del cajón: alguna moneda o billete está fuera de su nivel (queda poco o hay demasiado). Revisa el cajón cuando puedas.",
        "warn",
      );
    }
    if (!(net > 0.004)) return null;
    if (Math.abs(net - amountEuros) > 0.004) {
      safeToast(`El cajón ha cobrado ${eur(net)} de ${eur(amountEuros)}. Completa el resto con otra forma de pago.`, "warn");
    }

    // Lo que el cliente METIO de verdad (billetes/monedas contados + manual) y lo que la maquina le devolvio: el TPV lo usa para
    // que el ticket diga "entregado 10 / cambio 3" y no "entregado 7 / cambio 0" (peticion de Sergi, 3-dic-2026).
    lastCharge = {
      net,
      given: Math.round(((Number(result.autoCharged) || 0) + (Number(result.manualEntered) || 0) + Number.EPSILON) * 100) / 100,
      returned: Number(result.returned) || 0,
      at: Date.now(),
    };

    // netCollected ya resta el cambio que el propio cajón ha devuelto físicamente.
    return net;
  }

  let lastCharge = null;
  function getLastCharge() { return lastCharge ? { ...lastCharge } : null; }

  // ---- Devoluciones: el cajon ENTREGA dinero al cliente (manual 6.2.14) -----------------------------------
  // El mismo filtro de empresa que el cobro, mas la clave cashlogy.payoutEnabled (apagada hasta probarlo en
  // la maquina real) y que la maquina este conectada y libre.
  // { available: la empresa lo tiene, enabled: encendido + clave de devoluciones activa, ready: ademas conectado y libre }
  async function getPayoutStatus() {
    try {
      if (!isCashlogyAvailableForCompany()) return { available: false, enabled: false, ready: false };
      const r = await window.TPV_CASHLOGY?.getState?.();
      const s = r?.state;
      const enabled = !!(r?.ok && s?.enabled && s?.config?.payoutEnabled);
      return { available: true, enabled, ready: enabled && !!s?.connected && !s?.busy };
    } catch (_) {
      return { available: false, enabled: false, ready: false };
    }
  }

  async function isPayoutReady() {
    return (await getPayoutStatus()).ready;
  }

  // La maquina esta en mitad de una operacion de dinero (o espera una respuesta tardia): no se manda nada mas.
  async function isMachineBusy() {
    try {
      const r = await window.TPV_CASHLOGY?.getState?.();
      return !!(r?.ok && r.state?.busy);
    } catch (_) {
      return false;
    }
  }

  // Errores que el gestor lanza ANTES de escribir nada en el socket: la maquina no ha recibido ninguna orden,
  // asi que "no se entrego nada" es seguro. Cualquier otro fallo (plazo, conexion cortada, escritura) es
  // ambiguo: la maquina pudo empezar a entregar.
  const NOT_SENT_RE = /not connected|already in progress|payouts are disabled|not wired yet|invalid payout amount|^ER:BUSY$/i;

  // Pide al cajon que entregue amountEuros. NUNCA lanza. Devuelve
  //   { status: "paid"|"partial"|"nothing"|"unknown", paid (euros), requested, code, warning, operationNumber, error }
  // con la clasificacion conservadora de classifyPayout (solo "paid" si se entrego EXACTAMENTE lo pedido).
  async function payoutViaCashlogy(amountEuros) {
    const requested = Math.round((Number(amountEuros) || 0) * 100) / 100;
    const out = (status, extra) => ({ status, paid: 0, requested, code: "", warning: null, operationNumber: null, error: "", ...extra });
    if (!(requested > 0)) return out("nothing", { error: "invalid amount" });
    if (!isCashlogyAvailableForCompany()) return out("nothing", { error: "not available" });
    if (!window.TPV_CASHLOGY?.payout) return out("nothing", { error: "not available" });

    trace("cashlogy-entrega-inicio", `entregar ${eur(requested)}`, { amount: requested });
    let response;
    try {
      response = await window.TPV_CASHLOGY.payout(requested);
    } catch (e) {
      // El IPC fallo sin respuesta: no sabemos si la orden llego a la maquina.
      const msg = String(e?.message || e);
      trace("cashlogy-entrega-error", `entrega ${eur(requested)}: ${msg}`, { amount: requested }, "error");
      return out("unknown", { error: msg });
    }

    if (!response?.ok) {
      const err = String(response?.error || "error desconocido");
      const op = response?.operationNumber ?? null;
      if (NOT_SENT_RE.test(err)) {
        trace("cashlogy-entrega-error", `entrega ${eur(requested)} no enviada: ${err}`, { amount: requested }, "warning");
        return out("nothing", { error: err, operationNumber: op });
      }
      trace("cashlogy-entrega-error", `entrega ${eur(requested)} sin resultado: ${err}`, { amount: requested, op }, "error");
      return out("unknown", { error: err, operationNumber: op });
    }

    // El gestor (main) ya clasifica la respuesta: result.status / result.paidCents (ver classifyPayout).
    const result = response.result || {};
    const status = ["paid", "partial", "nothing", "unknown"].includes(result.status) ? result.status : "unknown";
    const paid = Number.isFinite(Number(result.paidCents)) ? Number(result.paidCents) / 100 : 0;
    const detail = { requested, paid, status, op: result.operationNumber ?? null, code: result.errorCode || result.warning || "" };
    trace("cashlogy-entrega", `entregado ${eur(paid)} de ${eur(requested)} (${status})`, detail, status === "paid" ? "info" : "warning");
    return out(status, {
      paid,
      code: result.errorCode || "",
      warning: result.warning || null,
      operationNumber: result.operationNumber ?? null,
    });
  }

  // La comprobación de renderPayMethods se hace al abrir la ventana de cobro. Si en ese
  // momento el cajón aún no había conectado (arranque, reconexión), el botón se quedaba
  // oculto hasta cerrar y volver a abrir el cobro. Aquí se sigue el estado en vivo y se
  // muestra u oculta en las filas de efectivo (las que renderer.js marca con data-cash).
  let lastReady = null;
  let surfacedOnConnect = false;
  function applyReadyToOpenDialog(ready) {
    document.querySelectorAll(".pay-method-row").forEach((row) => {
      const btn = row.querySelector('.pay-cashlogy[data-cash="1"]');
      if (!btn) return;
      btn.style.display = ready ? "" : "none";
      row.classList.toggle("pay-method-row--cashlogy", ready);
    });
  }

  // Cobro que la maquina termino DESPUES de que el TPV dejara de esperar (cliente lento) o cuya conexion se
  // corto a mitad: el dinero puede estar ya dentro sin venta. Se avisa una sola vez por cobro y con el importe.
  const loadedAt = Date.now();
  let lastLateAt = 0;
  // Una ENTREGA (devolucion) que termino tarde o cuya conexion se corto: el aviso nunca puede decir "cobro"
  // (el dinero salio de la maquina, no entro) y el resultado se pasa a la devolucion pendiente.
  function announceLatePayout(late) {
    const req = Number(late.requested) || 0;
    const base = { at: late.at, requested: req, operationNumber: late.operationNumber ?? null };
    let info;
    if (late.unknown || !late.result) {
      info = { ...base, status: "unknown", paid: null, unknown: true };
      trace("cashlogy-entrega-tardia", `conexion perdida a mitad de una entrega de ${eur(req)}`, { requested: req }, "error");
      safeToast(
        `Se perdió la conexión con el cajón durante una entrega de ${eur(req)}. No repitas la entrega: comprueba en la máquina cuánto se entregó.`,
        "err",
      );
    } else {
      const status = ["paid", "partial", "nothing", "unknown"].includes(late.result.status) ? late.result.status : "unknown";
      const paid = Number.isFinite(Number(late.result.paidCents)) ? Number(late.result.paidCents) / 100 : null;
      info = { ...base, status, paid, unknown: false };
      trace("cashlogy-entrega-tardia", `entrega tardia ${eur(paid || 0)} de ${eur(req)} (${status})`, { requested: req, paid: paid || 0, status }, "warning");
      if (status === "paid") {
        safeToast(`El cajón ha terminado la entrega que se quedó sin respuesta: entregó ${eur(paid)} (pedido ${eur(req)}).`, "info");
      } else if (status === "nothing") {
        safeToast("El cajón ha terminado la entrega que se quedó sin respuesta: no se entregó nada.", "warn");
      } else {
        safeToast(
          `El cajón ha terminado una entrega que se quedó sin respuesta: ${paid == null ? "no se sabe cuánto" : `entregó ${eur(paid)}`} de ${eur(req)}. Comprueba la devolución pendiente en la máquina.`,
          "err",
        );
      }
    }
    try {
      window.TPV_CASHLOGY_REFUND?.onLatePayout?.(info);
    } catch (_) {}
  }

  function announceLateCharge(late) {
    if (!late || !late.at || late.at <= lastLateAt || late.at < loadedAt) return;
    lastLateAt = late.at;
    if (late.kind === "payout") return announceLatePayout(late);
    const req = Number(late.requested) || 0;
    if (late.unknown || !late.result) {
      trace("cashlogy-cobro-tardio", `conexion perdida a mitad de un cobro de ${eur(req)}`, { requested: req }, "error");
      safeToast(
        `Se perdió la conexión con el cajón durante un cobro de ${eur(req)}. Comprueba en la máquina cuánto se cobró y, si hace falta, registra la venta a mano.`,
        "error",
      );
      return;
    }
    const net = Number(late.result.netCollected) || 0;
    trace("cashlogy-cobro-tardio", `cobro tardio ${eur(net)} de ${eur(req)}`, { requested: req, net, code: late.result.errorCode || "" }, "warning");
    if (late.result.cancelled || net <= 0.004) {
      safeToast("El cajón ha terminado el cobro que se quedó sin respuesta: no se cobró nada.", "info");
    } else {
      safeToast(
        `El cajón ha terminado un cobro que se quedó sin respuesta: se cobraron ${eur(net)} (pedido ${eur(req)}). Si no hay una venta por ese importe, regístrala a mano.`,
        "error",
      );
    }
  }

  // Deja rastro de por que no conecta (p. ej. el primer intento de Ochoa, 3-dic-2026): sin esto el error solo se veia en pantalla.
  let lastTracedConnError = "";
  try {
    window.TPV_CASHLOGY?.onState?.((state) => {
      try {
        const err = state?.enabled && !state?.connected && !state?.connecting ? String(state?.lastError || "") : "";
        if (err && err !== lastTracedConnError && isCashlogyAvailableForCompany()) {
          window.reportClientEvent?.("cobro", "cashlogy-conexion-error", `no conecta con el cajon: ${err}`, { error: err, host: state?.host, port: state?.port }, "warning");
        }
        lastTracedConnError = err;
      } catch (_) {}
      const ready = !!(state?.enabled && state?.connected) && isCashlogyAvailableForCompany();
      if (ready !== lastReady) {
        lastReady = ready;
        applyReadyToOpenDialog(ready);
        // Primera vez que el cajon conecta en esta sesion: si quedaron devoluciones con efectivo sin entregar
        // (cashlogy-refund-ui.js), se ofrece resolverlas. Una sola vez por sesion y sin interrumpir el arranque.
        if (ready && !surfacedOnConnect) {
          surfacedOnConnect = true;
          setTimeout(() => {
            try {
              window.TPV_CASHLOGY_REFUND?.surfacePending?.({ reason: "connected" });
            } catch (_) {}
          }, 3000);
        }
      }
      announceLateCharge(state?.lateCharge);
    });
  } catch (_) {}

  // Devolucion con parte en efectivo (3-dic-2026): el cajon automatico de momento solo COBRA; para soltar dinero hace falta la orden de pago de
  // CashlogyConnector, que hay que confirmar con Cashlogy antes de usarla (una orden mal formada puede soltar dinero de mas). Mientras tanto se
  // avisa con el importe exacto a entregar y se deja rastro, para que nadie crea que la maquina lo ha devuelto sola.
  async function noteCashRefund(cashAmountEuros) {
    try {
      const amount = Number(cashAmountEuros) || 0;
      if (!(amount > 0.004) || !isCashlogyAvailableForCompany()) return;
      const r = await window.TPV_CASHLOGY?.getState?.();
      if (!(r?.ok && r.state?.enabled)) return;
      // Con las devoluciones por el cajon ACTIVADAS (cashlogy.payoutEnabled) este aviso sobra y confunde: la entrega la
      // gestiona cashlogy-refund-ui.js (que avisa por su cuenta cuando el efectivo hay que darlo a mano).
      if (r.state?.config?.payoutEnabled) return;
      trace("cashlogy-devolucion-manual", `devolucion en efectivo de ${eur(amount)}: hay que entregarla a mano`, { amount }, "info");
      safeToast(
        `Devolución en efectivo: entrega ${eur(amount)} al cliente. El cajón automático todavía no devuelve dinero por sí solo: sácalo de la máquina o de la caja y entrégalo a mano.`,
        "warn",
        "Cajón automático",
      );
    } catch (_) {}
  }

  window.TPV_CASHLOGY_PAYMENT = {
    isCashlogyReady,
    chargeViaCashlogy,
    isCashlogyAvailableForCompany,
    noteCashRefund,
    getLastCharge,
    getPayoutStatus,
    isPayoutReady,
    isMachineBusy,
    payoutViaCashlogy,
  };
})();
