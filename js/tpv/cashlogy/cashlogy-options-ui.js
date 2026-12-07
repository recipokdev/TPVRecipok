// "Cajón automático (Cashlogy)" section of the Options overlay (admin only).
// Same shape as the scale section (js/tpv/scale/scale-ui.js): the form saves its values into
// tpv-config.json (cashlogy.*) — which the main process reads to reconnect on its own at
// startup — and then applies them to the live manager through window.TPV_CASHLOGY.
(function () {
  const CFG_KEYS = {
    enabled: "cashlogy.enabled",
    host: "cashlogy.host",
    port: "cashlogy.port",
    payoutEnabled: "cashlogy.payoutEnabled",
  };
  const DEFAULT_HOST = "127.0.0.1";
  const DEFAULT_PORT = 8092;

  let uiInitialized = false;

  function $id(id) {
    return document.getElementById(id);
  }

  function safeToast(msg, type = "warn", title = "Cajón automático") {
    try {
      if (typeof toast === "function") {
        toast(msg, type, title);
        return;
      }
    } catch (_) {}
    console.log(`[${title}] ${msg}`);
  }

  function normalizePort(value) {
    const n = Math.trunc(Number(value));
    return Number.isFinite(n) && n >= 1 && n <= 65535 ? n : DEFAULT_PORT;
  }

  function normalizeHost(value) {
    return String(value || "").trim() || DEFAULT_HOST;
  }

  async function getStoredConfig() {
    const [enabled, host, port, payoutEnabled] = await Promise.all([
      window.TPV_CFG.get(CFG_KEYS.enabled),
      window.TPV_CFG.get(CFG_KEYS.host),
      window.TPV_CFG.get(CFG_KEYS.port),
      window.TPV_CFG.get(CFG_KEYS.payoutEnabled),
    ]);
    return {
      enabled: !!enabled,
      host: normalizeHost(host),
      port: normalizePort(port ?? DEFAULT_PORT),
      payoutEnabled: payoutEnabled !== false, // encendido salvo que se haya apagado a proposito
    };
  }

  async function saveStoredConfig(cfg) {
    await Promise.all([
      window.TPV_CFG.set(CFG_KEYS.enabled, !!cfg.enabled),
      window.TPV_CFG.set(CFG_KEYS.host, cfg.host),
      window.TPV_CFG.set(CFG_KEYS.port, cfg.port),
      window.TPV_CFG.set(CFG_KEYS.payoutEnabled, !!cfg.payoutEnabled),
    ]);
  }

  function readConfigFromForm() {
    return {
      enabled: !!$id("cashlogyEnabledToggle")?.checked,
      host: normalizeHost($id("cashlogyHostInput")?.value),
      port: normalizePort($id("cashlogyPortInput")?.value),
      payoutEnabled: !!$id("cashlogyPayoutToggle")?.checked,
    };
  }

  function applyConfigToForm(cfg) {
    const enabledEl = $id("cashlogyEnabledToggle");
    const hostEl = $id("cashlogyHostInput");
    const portEl = $id("cashlogyPortInput");
    const payoutEl = $id("cashlogyPayoutToggle");
    if (enabledEl) enabledEl.checked = !!cfg.enabled;
    if (hostEl) hostEl.value = cfg.host;
    if (portEl) portEl.value = String(cfg.port);
    if (payoutEl) payoutEl.checked = !!cfg.payoutEnabled;
  }

  function updateStatusUi(payload) {
    const state = payload?.state || payload || null;
    const statusEl = $id("cashlogyStatusText");
    if (!statusEl || !state) return;

    const where = `${state.host || DEFAULT_HOST}:${state.port || DEFAULT_PORT}`;
    if (!state.enabled) {
      statusEl.textContent = "Cajón automático desactivado.";
    } else if (state.connected) {
      const version = state.protocolVersion ? ` (protocolo ${state.protocolVersion})` : "";
      statusEl.textContent = `Conectado a CashlogyConnector en ${where}${version}.`;
    } else if (state.connecting) {
      statusEl.textContent = "Conectando con CashlogyConnector…";
    } else if (state.lastError) {
      statusEl.textContent = `Sin conexión: ${state.lastError}. Se reintenta solo cada pocos segundos.`;
    } else {
      statusEl.textContent = "Activado, sin conexión. Se reintenta solo cada pocos segundos.";
    }
  }

  async function refreshStatus() {
    try {
      const res = await window.TPV_CASHLOGY.getState();
      if (res?.ok && res.state) updateStatusUi(res.state);
    } catch (_) {}
  }

  // True while the machine is in the middle of a charge: dropping the socket then would
  // leave the cashier at the machine with the TPV no longer listening.
  async function isMachineBusy() {
    try {
      const res = await window.TPV_CASHLOGY.getState();
      return !!(res?.ok && res.state?.busy);
    } catch (_) {
      return false;
    }
  }

  // Saves the form and applies it to the live connection. forceReconnect drops the current
  // connection first (host/port changed, or the "Reconectar" button) — otherwise connect()
  // would reuse the existing socket and ignore the new address.
  async function applyConfigFromForm({ forceReconnect = false } = {}) {
    if (await isMachineBusy()) {
      safeToast("Hay un cobro en marcha en el cajón. Termínalo antes de cambiar esto.", "warn");
      applyConfigToForm(await getStoredConfig());
      return;
    }

    const cfg = readConfigFromForm();
    applyConfigToForm(cfg);
    await saveStoredConfig(cfg);

    let res;
    const live = { host: cfg.host, port: cfg.port, payoutEnabled: !!cfg.payoutEnabled };
    if (!cfg.enabled) {
      res = await window.TPV_CASHLOGY.setEnabled(false, live);
    } else {
      if (forceReconnect) {
        await window.TPV_CASHLOGY.setEnabled(false, live);
      }
      res = await window.TPV_CASHLOGY.setEnabled(true, live);
    }

    if (res?.state) updateStatusUi(res.state);
    if (!res?.ok) {
      safeToast(res?.error || "No se pudo aplicar la configuración del cajón.", "error");
    } else if (cfg.enabled && !res.state?.connected) {
      safeToast(
        "No se pudo conectar con CashlogyConnector. Comprueba que está abierto en este equipo.",
        "warn",
      );
    }
  }

  // La seccion solo existe para el administrador de una empresa a la que se le ofrece el cajon automatico
  // (de momento solo Confiteria Ochoa, ver CASHLOGY_ALLOWED_SLUGS en cashlogy-payment-ui.js). Mismo patron que
  // Encargos: data-feature-off la saca tambien del buscador, de los resumenes y de las favoritas.
  function applyAvailabilityUI() {
    const sec = document.querySelector('#optionsAccordion .opt-sec[data-sec="cashlogy"]');
    if (!sec) return false;
    const available = !!window.TPV_CASHLOGY_PAYMENT?.isCashlogyAvailableForCompany?.();
    sec.toggleAttribute("data-feature-off", !available);
    sec.style.display = available && window.TPV_STATE?.isAdmin ? "" : "none";
    if (typeof syncOptionsGroupTitles === "function") syncOptionsGroupTitles();
    return available;
  }

  async function initCashlogyOptionsUI() {
    if (!applyAvailabilityUI()) return;
    const enabledEl = $id("cashlogyEnabledToggle");
    const hostEl = $id("cashlogyHostInput");
    const portEl = $id("cashlogyPortInput");
    const reconnectBtn = $id("cashlogyReconnectBtn");
    const payoutEl = $id("cashlogyPayoutToggle");

    if (!enabledEl || !hostEl || !portEl || !reconnectBtn || !payoutEl || !window.TPV_CASHLOGY) {
      console.warn("[CASHLOGY UI] No encuentro los elementos de la sección de Opciones.");
      return;
    }

    if (!uiInitialized) {
      uiInitialized = true;

      enabledEl.addEventListener("change", () => {
        applyConfigFromForm().catch((e) =>
          safeToast(e?.message || String(e), "error"),
        );
      });

      // Devoluciones por el cajon: apagado por defecto hasta probarlo con la maquina real.
      payoutEl.addEventListener("change", () => {
        applyConfigFromForm().catch((e) =>
          safeToast(e?.message || String(e), "error"),
        );
      });

      const onAddressChange = () => {
        const cfg = readConfigFromForm();
        applyConfigToForm(cfg);
        // Disabled: just remember the address, nothing to reconnect.
        const task = cfg.enabled
          ? applyConfigFromForm({ forceReconnect: true })
          : saveStoredConfig(cfg);
        task.catch((e) => safeToast(e?.message || String(e), "error"));
      };
      hostEl.addEventListener("change", onAddressChange);
      portEl.addEventListener("change", onAddressChange);

      reconnectBtn.addEventListener("click", () => {
        reconnectBtn.disabled = true;
        applyConfigFromForm({ forceReconnect: true })
          .catch((e) => safeToast(e?.message || String(e), "error"))
          .finally(() => {
            reconnectBtn.disabled = false;
          });
      });

      try {
        window.TPV_CASHLOGY.onState((payload) => updateStatusUi(payload));
      } catch (_) {}
    }

    applyConfigToForm(await getStoredConfig());
    await refreshStatus();
  }

  window.initCashlogyOptionsUI = initCashlogyOptionsUI;
})();
