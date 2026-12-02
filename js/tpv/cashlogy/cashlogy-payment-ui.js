// Bridges the payment modal (renderer.js, renderPayMethods) to the Cashlogy manager
// (main process) without renderer.js needing to know anything about the wire protocol.
// renderer.js only calls the two functions exposed at the bottom of this file — same
// pattern already used for the scale (window.TPV_SCALE_CART.resolveScaleQuantityIfNeeded).
(function () {
  function safeToast(msg, type = "info", title = "Cajón") {
    try {
      if (typeof toast === "function") {
        toast(msg, type, title);
        return;
      }
    } catch (_) {}
    console.log(`[${title}] ${msg}`);
  }

  // Used to decide whether to even show the "Cajón" button on a cash row: no point
  // offering it if Cashlogy isn't configured/reachable on this terminal.
  async function isCashlogyReady() {
    try {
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
  async function chargeViaCashlogy(amountEuros) {
    if (!(amountEuros > 0)) return null;
    if (!window.TPV_CASHLOGY?.charge) {
      safeToast("El cajón automático no está disponible en este terminal.", "error");
      return null;
    }

    let response;
    try {
      response = await window.TPV_CASHLOGY.charge(amountEuros);
    } catch (e) {
      safeToast(`No se pudo hablar con el cajón: ${e?.message || e}`, "error");
      return null;
    }

    if (!response?.ok) {
      safeToast(`El cajón no pudo cobrar: ${response?.error || "error desconocido"}`, "error");
      return null;
    }

    const result = response.result;
    if (result.cancelled) {
      safeToast("Cobro cancelado en el cajón.", "warn");
      return null;
    }
    if (!result.ok) {
      safeToast(`El cajón devolvió un error (${result.errorCode || "?"}).`, "error");
      return null;
    }

    // netCollected ya resta el cambio que el propio cajón ha devuelto físicamente:
    // es exactamente lo que un cajero escribiría a mano tras cobrar en efectivo.
    return result.netCollected;
  }

  // La comprobación de renderPayMethods se hace al abrir la ventana de cobro. Si en ese
  // momento el cajón aún no había conectado (arranque, reconexión), el botón se quedaba
  // oculto hasta cerrar y volver a abrir el cobro. Aquí se sigue el estado en vivo y se
  // muestra u oculta en las filas de efectivo (las que renderer.js marca con data-cash).
  let lastReady = null;
  function applyReadyToOpenDialog(ready) {
    document.querySelectorAll(".pay-method-row").forEach((row) => {
      const btn = row.querySelector('.pay-cashlogy[data-cash="1"]');
      if (!btn) return;
      btn.style.display = ready ? "" : "none";
      row.classList.toggle("pay-method-row--cashlogy", ready);
    });
  }
  try {
    window.TPV_CASHLOGY?.onState?.((state) => {
      const ready = !!(state?.enabled && state?.connected);
      if (ready === lastReady) return;
      lastReady = ready;
      applyReadyToOpenDialog(ready);
    });
  } catch (_) {}

  window.TPV_CASHLOGY_PAYMENT = { isCashlogyReady, chargeViaCashlogy };
})();
