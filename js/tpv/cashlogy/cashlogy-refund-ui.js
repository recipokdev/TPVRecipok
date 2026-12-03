// Devoluciones en efectivo con el cajon automatico (Cashlogy): el cajon ENTREGA al cliente el efectivo de una
// devolucion (manual 6.2.14 "Payout amount"). Aqui vive TODA la logica de seguridad del dinero; renderer.js solo
// llama a unos pocos puntos de entrada (preflight / settle / surfacePending). Va aparte, sin tocar el DOM salvo en
// el dialogo por defecto, para poder probarlo sin abrir el TPV (tools/tests/run-cashlogy-refunds.js).
//
// Principios (el dinero que sale de la maquina no se puede "deshacer"):
//   1. El documento (rectificativa) se crea PRIMERO y el cajon paga DESPUES, solo con el importe en efectivo FINAL
//      del documento. Asi un fallo de red no mueve dinero y un fallo de la maquina deja una entrega pendiente
//      visible, nunca un pago sin registro.
//   2. Antes de mandar la orden a la maquina se escribe en un DIARIO local (localStorage) que se esta enviando. Si
//      no se puede escribir, NO se paga (falla cerrado) y se ofrece pagar a mano.
//   3. Ante cualquier duda (plazo agotado, conexion cortada, respuesta rara, cierre del programa a mitad) el estado
//      es "unknown": NUNCA se reintenta solo; el cajero comprueba la maquina y dice que paso.
//   4. Cada transicion deja rastro: evento al servidor (trace, mejor esfuerzo) y linea en el registro de caja.
(function () {
  const STORAGE_KEY = "tpv_cashlogy_payouts_v1";
  const MAX_TERMINAL_KEPT = 100;
  const OPEN = new Set(["pending", "sending", "unknown", "partial", "nothing"]);
  const TERMINAL = new Set(["paid", "manual"]);

  function eur(cents) {
    const n = Math.round(Number(cents) || 0) / 100;
    return `${n.toFixed(2).replace(".", ",")} €`;
  }

  // ------------------------------------------------------------------------------------------ diario
  // Una entrada por rectificativa. Estados: pending (creada, aun sin enviar) | sending (orden en marcha) |
  // paid | partial | nothing | unknown | manual (pagado a mano / sin cajon). paid y manual son terminales.
  function createJournal(storage, now) {
    function readAll() {
      try {
        const raw = storage.getItem(STORAGE_KEY);
        const list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list.filter((e) => e && Number(e.rectId) > 0) : [];
      } catch (_) {
        return [];
      }
    }
    function writeAll(list) {
      const open = list.filter((e) => OPEN.has(e.status));
      const done = list.filter((e) => !OPEN.has(e.status)).slice(-MAX_TERMINAL_KEPT);
      const next = [...done, ...open];
      storage.setItem(STORAGE_KEY, JSON.stringify(next));
      // Lectura de vuelta: algunos almacenes fallan en silencio (cuota, perfil de solo lectura).
      return readAll();
    }
    return {
      get(rectId) {
        return readAll().find((e) => Number(e.rectId) === Number(rectId)) || null;
      },
      list: readAll,
      listOpen() {
        return readAll().filter((e) => OPEN.has(e.status));
      },
      // Escribe (crea o actualiza) y VERIFICA. Lanza si no ha quedado guardado: quien llama no debe pagar.
      put(entry) {
        const list = readAll();
        const idx = list.findIndex((e) => Number(e.rectId) === Number(entry.rectId));
        const ts = now();
        const merged = {
          ...(idx >= 0 ? list[idx] : { createdAt: ts }),
          ...entry,
          updatedAt: ts,
        };
        if (idx >= 0) list[idx] = merged;
        else list.push(merged);
        const back = writeAll(list).find((e) => Number(e.rectId) === Number(entry.rectId));
        if (!back || back.status !== merged.status || Number(back.paidCents || 0) !== Number(merged.paidCents || 0)) {
          throw new Error("journal not persisted");
        }
        return back;
      },
    };
  }

  // ------------------------------------------------------------------------------------------ controlador
  // deps (todas sustituibles en los tests):
  //   storage, now, payment {isPayoutReady, payoutViaCashlogy, isCashlogyAvailableForCompany}, askChoice, toast,
  //   trace, cajaLog(eventName, extra), isOfflineOrTraining()
  function makeRefundController(deps) {
    const journal = createJournal(deps.storage, deps.now);
    let inFlight = false;
    // Los numeros de operacion del gestor empiezan en 1 en cada arranque: una respuesta tardia solo puede
    // venir de ESTE arranque, asi que solo se casa con entradas de esta sesion.
    const sessionId = deps.now();

    // La aplicacion solo da estilo (y protege de ser retirado) al tipo "err", no a "error".
    const toast = (m, t = "info") => {
      try {
        deps.toast(m, t === "error" ? "err" : t, "Devolución");
      } catch (_) {}
    };
    const trace = (code, msg, detail, sev) => {
      try {
        deps.trace(code, msg, detail, sev);
      } catch (_) {}
    };
    const cajaLog = async (eventName, extra) => {
      try {
        await deps.cajaLog(eventName, extra);
      } catch (_) {}
    };

    // Un cierre del programa a mitad de una orden (o antes de oir la respuesta) deja "sending": el
    // CashlogyConnector es otro proceso y pudo terminar de entregar. Pasa a "unknown": hay que comprobarlo.
    (function recoverOnStart() {
      try {
        for (const e of journal.list()) {
          if (e.status === "sending") {
            journal.put({ rectId: e.rectId, status: "unknown", note: "El programa se cerró durante la entrega" });
            trace("cashlogy-entrega-recuperada", `entrega ${eur(e.requestedCents)} de ${e.rectCode || e.rectId} quedó sin resolver`, { rect: e.rectId }, "warning");
          }
        }
      } catch (_) {}
    })();

    function label(e) {
      return e.rectCode || `#${e.rectId}`;
    }

    // Una entrada 'sending' que no esta en curso (nadie tiene el cerrojo) es de una orden interrumpida por un fallo
    // (p. ej. no se pudo guardar el resultado) o de otro arranque: la maquina pudo entregar. Pasa a 'unknown' y
    // nunca se ofrece "entregar ahora" sin que el cajero diga que paso.
    async function markStaleSending(e) {
      if (e && e.status === "sending") {
        return record(e, "unknown", { note: "Entrega interrumpida antes de conocer el resultado" }, "RESULTADO DESCONOCIDO (entrega interrumpida): comprobar en la máquina");
      }
      return e;
    }
    function remaining(e) {
      return Math.max(0, Number(e.requestedCents || 0) - Number(e.paidCents || 0));
    }

    async function record(entry, status, patch, logText) {
      const saved = journal.put({ ...entry, ...patch, status });
      trace(
        "cashlogy-entrega-estado",
        `${label(saved)}: ${status} (${eur(saved.paidCents || 0)} de ${eur(saved.requestedCents)})`,
        { rect: saved.rectId, status, paid: saved.paidCents || 0, requested: saved.requestedCents, op: saved.operationNumber ?? null },
        status === "paid" || status === "manual" ? "info" : "warning",
      );
      if (logText) {
        await cajaLog(`ENTREGA EFECTIVO DEVOLUCIÓN : ${label(saved)}`, `Ticket Original:${saved.origCode || saved.origId || "—"} | ${logText}${saved.operationNumber != null ? ` | op ${saved.operationNumber}` : ""}`);
      }
      return saved;
    }

    // ---- diálogos (textos en un solo sitio)
    async function askRetryDialog(e, kind) {
      const rest = remaining(e);
      const head =
        kind === "partial"
          ? `El Cashlogy solo ha entregado ${eur(e.paidCents)} de ${eur(e.requestedCents)}. Faltan ${eur(rest)}.`
          : `El Cashlogy no ha entregado nada de los ${eur(rest)} de la devolución ${label(e)}.`;
      return deps.askChoice({
        title: "Devolución en efectivo",
        text: `${head}\n\nLa devolución ya está registrada. ¿Cómo quieres entregar ${eur(rest)}?`,
        choices: [
          { id: "retry", label: `Reintentar con el Cashlogy (${eur(rest)})`, tone: "primary" },
          { id: "manual", label: `Lo entrego a mano (${eur(rest)})`, tone: "normal" },
          { id: "later", label: "Dejar pendiente", tone: "normal" },
        ],
      });
    }

    async function askUnknownDialog(e, { timedOut } = {}) {
      if (timedOut) {
        await deps.askChoice({
          title: "Devolución en efectivo",
          text:
            `El Cashlogy no ha terminado a tiempo la entrega de ${eur(remaining(e))}. Puede que siga entregando dinero.\n\n` +
            "No pagues a mano ni repitas la entrega. En cuanto la máquina termine se avisará aquí y se resolverá.",
          choices: [{ id: "wait", label: "Entendido", tone: "primary" }],
        });
        return { id: "wait" };
      }
      return deps.askChoice({
        title: "Devolución en efectivo: comprueba la máquina",
        text:
          `No se sabe qué pasó con la entrega de ${eur(remaining(e))} de la devolución ${label(e)} (conexión cortada o respuesta dudosa).\n\n` +
          "Mira en la máquina y en el cliente cuánto dinero se ha entregado de verdad y díselo al TPV. No se repetirá la entrega hasta que lo indiques.",
        needsAmount: true,
        choices: [
          { id: "all", label: `Se entregó todo (${eur(remaining(e))})`, tone: "primary" },
          { id: "none", label: "No se entregó nada", tone: "normal" },
          { id: "some", label: "Se entregó solo una parte (indica el importe)", tone: "normal", needsAmount: true },
          { id: "manual", label: "Lo pagué a mano", tone: "normal" },
          { id: "later", label: "Decidir más tarde", tone: "normal" },
        ],
      });
    }

    // Resuelve un "unknown" con lo que dice el cajero. Devuelve la entrada actualizada y si hay que seguir.
    async function resolveUnknown(entry) {
      const ans = await askUnknownDialog(entry, {});
      const id = ans?.id || "later";
      const rest = remaining(entry);
      if (id === "all") {
        const saved = await record(entry, "paid", { paidCents: entry.requestedCents, note: "Declarado por el cajero" }, `Cashlogy: ${eur(entry.requestedCents)} de ${eur(entry.requestedCents)} (declarado por el cajero)`);
        return { entry: saved, done: true, outcome: "paid" };
      }
      if (id === "none") {
        const saved = await record(entry, "nothing", { note: "El cajero indica que no se entregó nada" }, `NO se entregó nada: pendiente ${eur(rest)}`);
        return { entry: saved, done: false, outcome: "nothing" };
      }
      if (id === "some") {
        const c = Math.round(Number(ans.amountCents) || 0);
        if (!(c > 0) || c > rest) {
          toast(`El importe tiene que ser mayor que 0 y como máximo ${eur(rest)}.`, "warn");
          return { entry, done: true, outcome: "unresolved" };
        }
        const paidTotal = Number(entry.paidCents || 0) + c;
        const status = paidTotal >= Number(entry.requestedCents) ? "paid" : "partial";
        const saved = await record(entry, status, { paidCents: paidTotal, note: "Importe declarado por el cajero" }, `Cashlogy: ${eur(paidTotal)} de ${eur(entry.requestedCents)} (declarado por el cajero)`);
        return { entry: saved, done: status === "paid", outcome: status };
      }
      if (id === "manual") {
        const saved = await record(entry, "manual", { note: "Pagado a mano tras un fallo del cajón" }, `A MANO: ${eur(rest)}`);
        return { entry: saved, done: true, outcome: "manual" };
      }
      return { entry, done: true, outcome: "unresolved" };
    }

    function eligibility(args) {
      if (deps.isOfflineOrTraining()) return { ok: false, reason: "offline", silent: true };
      if (args.dedup) return { ok: false, reason: "dedup" };
      if (!args.splitFromReceipts) return { ok: false, reason: "no-receipts" };
      return { ok: true };
    }

    // Antes de crear el documento: { available, enabled, ready } (no manda ninguna orden: solo mira el estado).
    async function preflight() {
      if (deps.isOfflineOrTraining()) return { available: false, enabled: false, ready: false };
      return deps.payment.getPayoutStatus();
    }

    async function settle(args) {
      if (inFlight) {
        // Otra entrega esta en curso: esta no se pierde, queda anotada como pendiente (se recordara al cerrar la caja).
        const cashBusy = Math.round(Number(args?.cashCents) || 0);
        try {
          if (Number(args?.rectId) > 0 && cashBusy > 0 && !journal.get(args.rectId)) {
            journal.put({ rectId: Number(args.rectId), rectCode: args.rectCode || "", origId: Number(args.origId || 0) || null, origCode: args.origCode || "", requestedCents: cashBusy, paidCents: 0, status: "pending", note: "Otra entrega estaba en curso" });
          }
        } catch (_) {}
        toast(`Hay otra entrega del cajón en curso: el efectivo de esta devolución (${eur(cashBusy)}) queda pendiente de entregar.`, "warn");
        return { status: "pending", paidCents: 0, pendingCents: cashBusy, busy: true };
      }
      inFlight = true;
      try {
        return await settleInner(args || {});
      } catch (e) {
        // La devolucion ya existe: ningun fallo de aqui puede presentarse como "error en la devolucion".
        trace("cashlogy-entrega-fallo", `fallo inesperado en la entrega: ${e?.message || e}`, { rect: args?.rectId }, "error");
        try {
          // Si la orden llego a salir, el resultado se desconoce: que NO quede 'sending' (nadie la reenviara).
          const left = journal.get(args?.rectId);
          if (left && left.status === "sending") await markStaleSending(left);
        } catch (_) {}
        const cash = Math.round(Number(args?.cashCents) || 0);
        toast(`La devolución se ha creado, pero la entrega del efectivo no se ha podido gestionar (${e?.message || e}). Entrega ${eur(cash)} a mano.`, "error");
        return { status: "pending", paidCents: 0, pendingCents: cash };
      } finally {
        inFlight = false;
      }
    }

    async function settleInner(args) {
      const rectId = Number(args.rectId || 0);
      const cashCents = Math.round(Number(args.cashCents) || 0);
      if (!(rectId > 0) || !(cashCents > 0)) return { status: "none", paidCents: 0, pendingCents: 0 };

      // Documento que YA existia (mismo numero2): este clic no ha creado nada nuevo, asi que no se entrega dinero
      // nuevo y no se toca la entrada que tuviera (aunque ya estuviera pagada: no se puede decir "entregado").
      if (args.dedup) {
        const prev = journal.get(rectId);
        const open = prev && OPEN.has(prev.status);
        trace("cashlogy-entrega-documento-existente", `${args.rectCode || rectId}: documento ya existente, sin entrega`, { rect: rectId, cash: cashCents }, "warning");
        await cajaLog(`ENTREGA EFECTIVO DEVOLUCIÓN : ${args.rectCode || `#${rectId}`}`, `Ticket Original:${args.origCode || args.origId || "—"} | NO se entregó nada: documento ya existente (mismo ticket)`);
        toast(
          `Esta devolución ya existía en el servidor (mismo ticket): no se ha creado ninguna nueva y el Cashlogy NO ha entregado dinero. ${open ? `La anterior tiene ${eur(remaining(prev))} sin entregar: se te recordará al cerrar la caja.` : `Si el cliente aún espera ${eur(cashCents)}, entrégalos a mano y revisa la devolución.`}`,
          "error",
        );
        return { status: "dedup", paidCents: Number(prev?.paidCents || 0), pendingCents: open ? remaining(prev) : 0 };
      }

      let entry = journal.get(rectId);
      if (entry && TERMINAL.has(entry.status)) {
        // Mismo documento otra vez (p. ej. reintento del cajero): ya esta resuelto, NO se paga de nuevo.
        return { status: entry.status, paidCents: Number(entry.paidCents || 0), pendingCents: 0 };
      }
      // Nadie mas tiene el cerrojo: un 'sending' que haya quedado es de una orden interrumpida.
      entry = await markStaleSending(entry);

      const base = {
        rectId,
        rectCode: args.rectCode || "",
        origId: Number(args.origId || 0) || null,
        origCode: args.origCode || "",
        requestedCents: entry ? Number(entry.requestedCents) : cashCents,
      };

      // --- caminos sin maquina: el cajero entrega a mano (queda anotado)
      const manualRecord = async (note, text, toastType = "warn") => {
        // Una entrega ya abierta (pending / partial / nothing / unknown) NO se cierra sola como "a mano": solo la
        // cierra el cajero (cuadro de pendientes). Aqui solo se avisa y se deja como estaba.
        if (entry && OPEN.has(entry.status)) {
          toast(`La entrega de ${eur(remaining(entry))} de la devolución ${label(entry)} sigue pendiente (${note}). Se resolverá desde el aviso de pendientes.`, "warn");
          return { status: "pending", paidCents: Number(entry.paidCents || 0), pendingCents: remaining(entry) };
        }
        const saved = await record({ ...(entry || {}), ...base, paidCents: Number(entry?.paidCents || 0) }, "manual", { note }, `A MANO: ${eur(base.requestedCents - Number(entry?.paidCents || 0))} (${note})`);
        if (text) toast(text, toastType);
        return { status: "manual", paidCents: Number(saved.paidCents || 0), pendingCents: 0 };
      };
      if (!args.wantMachine) {
        return manualRecord("sin Cashlogy (elegido)", "");
      }
      const el = eligibility(args);
      if (!el.ok) {
        if (el.silent) return manualRecord("sin conexión o modo formación", "");
        if (el.reason === "dedup") {
          return manualRecord(
            "documento ya existente",
            `Esta devolución ya existía en el servidor: el Cashlogy NO ha entregado dinero. Si el cliente aún no lo tiene, entrega ${eur(cashCents)} a mano.`,
            "error",
          );
        }
        return manualRecord(
          "no se pudo comprobar cómo se pagó el ticket",
          `No se ha podido comprobar con qué se pagó el ticket, así que el Cashlogy NO entrega dinero. Entrega ${eur(cashCents)} a mano si corresponde.`,
          "error",
        );
      }

      // --- la maquina debe estar lista AHORA (puede haberse caido desde el preflight)
      const ready = !!(await deps.payment.isPayoutReady());
      if (!ready) {
        entry = await record({ ...(entry || {}), ...base, paidCents: Number(entry?.paidCents || 0) }, entry?.status && entry.status !== "sending" ? entry.status : "pending", {}, null);
        const ans = await deps.askChoice({
          title: "Devolución en efectivo",
          text: `La devolución está registrada, pero el Cashlogy no está disponible ahora.\n\n¿Cómo entregas ${eur(remaining(entry))}?`,
          choices: [
            { id: "manual", label: `Lo entrego a mano (${eur(remaining(entry))})`, tone: "primary" },
            { id: "later", label: "Dejar pendiente (con el Cashlogy más tarde)", tone: "normal" },
          ],
        });
        if (ans?.id === "manual") {
          const saved = await record(entry, "manual", { note: "Cashlogy no disponible" }, `A MANO: ${eur(remaining(entry))} (Cashlogy no disponible)`);
          return { status: "manual", paidCents: Number(saved.paidCents || 0), pendingCents: 0 };
        }
        return { status: "pending", paidCents: Number(entry.paidCents || 0), pendingCents: remaining(entry) };
      }

      // --- un "unknown" previo bloquea el envio hasta que el cajero lo resuelva
      if (entry && entry.status === "unknown") {
        const r = await resolveUnknown(entry);
        entry = r.entry;
        if (r.outcome === "paid" || r.outcome === "manual") return { status: entry.status, paidCents: Number(entry.paidCents || 0), pendingCents: 0 };
        if (r.outcome === "unresolved") return { status: "pending", paidCents: Number(entry.paidCents || 0), pendingCents: remaining(entry) };
        // none / partial -> sigue el bucle de reintento
      }

      for (let attempt = 0; attempt < 6; attempt++) {
        const rest = remaining(entry || { requestedCents: base.requestedCents, paidCents: 0 });
        if (rest <= 0) break;

        // 1) Registro DURABLE antes de la orden. Si no se puede guardar, no se paga.
        try {
          entry = await record({ ...(entry || {}), ...base, paidCents: Number(entry?.paidCents || 0) }, "sending", { note: "", sessionId }, null);
        } catch (e) {
          trace("cashlogy-entrega-sin-diario", `no se pudo anotar la entrega de ${eur(rest)}: ${e?.message || e}`, { rect: rectId }, "error");
          const ans = await deps.askChoice({
            title: "Devolución en efectivo",
            text: `No se ha podido anotar la entrega en este equipo, así que el Cashlogy NO entrega dinero por seguridad.\n\nEntrega ${eur(rest)} a mano.`,
            choices: [{ id: "manual", label: "Entendido, lo entrego a mano", tone: "primary" }],
          });
          void ans;
          return { status: "pending", paidCents: Number(entry?.paidCents || 0), pendingCents: rest };
        }

        // 2) La orden
        const res = await deps.payment.payoutViaCashlogy(rest / 100);
        const deliveredNow = Math.round(Number(res.paid || 0) * 100);
        const op = res.operationNumber ?? null;

        if (res.status === "paid") {
          const paidTotal = Number(entry.paidCents || 0) + deliveredNow;
          if (paidTotal === Number(entry.requestedCents)) {
            entry = await record(entry, "paid", { paidCents: paidTotal, operationNumber: op, note: res.warning ? `Aviso ${res.warning}` : "" }, `Cashlogy: ${eur(paidTotal)} de ${eur(entry.requestedCents)}`);
            if (res.warning) {
              toast("El cajón avisa de que alguna moneda o billete está fuera de su nivel. La entrega se ha hecho; revisa el cajón cuando puedas.", "warn");
            }
            return { status: "paid", paidCents: paidTotal, pendingCents: 0 };
          }
          // El cajon dice "entregado todo" pero las cuentas no cuadran: no se fia (se trata como desconocido).
          entry = await record(entry, "unknown", { operationNumber: op, note: "Respuesta incoherente" }, "RESULTADO DESCONOCIDO (respuesta incoherente): comprobar en la máquina");
        } else if (res.status === "partial") {
          const paidTotal = Number(entry.paidCents || 0) + deliveredNow;
          entry = await record(entry, "partial", { paidCents: paidTotal, operationNumber: op, note: res.warning ? `Aviso ${res.warning}` : "" }, `Cashlogy: ${eur(paidTotal)} de ${eur(entry.requestedCents)} (faltan ${eur(Number(entry.requestedCents) - paidTotal)})`);
        } else if (res.status === "nothing") {
          entry = await record(entry, "nothing", { operationNumber: op, note: res.error || res.code || "" }, `Cashlogy no entregó nada (${res.error || res.code || "sin motivo"})`);
        } else {
          entry = await record(entry, "unknown", { operationNumber: op, note: res.error || "respuesta dudosa" }, `RESULTADO DESCONOCIDO (${res.error || "respuesta dudosa"}): comprobar en la máquina`);
        }

        // "unknown" (plazo agotado, conexion cortada, respuesta dudosa): NUNCA se reintenta solo.
        if (entry.status === "unknown") {
          if (/TIMEOUT_PAYOUT/.test(String(res.error || ""))) {
            // La maquina puede seguir entregando: se espera a su respuesta tardia (onLatePayout), sin preguntar nada mas.
            await askUnknownDialog(entry, { timedOut: true });
            const fresh = journal.get(rectId) || entry; // la respuesta tardia pudo resolverla mientras el cuadro estaba abierto
            if (TERMINAL.has(fresh.status)) return { status: fresh.status, paidCents: Number(fresh.paidCents || 0), pendingCents: 0 };
            return { status: "pending", paidCents: Number(fresh.paidCents || 0), pendingCents: remaining(fresh) };
          }
          const r = await resolveUnknown(entry);
          entry = r.entry;
          if (r.outcome === "paid") return { status: "paid", paidCents: Number(entry.paidCents || 0), pendingCents: 0 };
          if (r.outcome === "manual") return { status: "manual", paidCents: Number(entry.paidCents || 0), pendingCents: 0 };
          if (r.outcome === "unresolved") return { status: "pending", paidCents: Number(entry.paidCents || 0), pendingCents: remaining(entry) };
        }

        // partial / nothing (o resuelto por el cajero como tal): ¿que se hace con el resto?
        const ans = await askRetryDialog(entry, entry.status === "partial" ? "partial" : "nothing");
        if (ans?.id === "retry") continue;
        if (ans?.id === "manual") {
          const saved = await record(entry, "manual", { note: "Pagado a mano" }, `A MANO: ${eur(remaining(entry))}`);
          return { status: "manual", paidCents: Number(saved.paidCents || 0), pendingCents: 0 };
        }
        return { status: "pending", paidCents: Number(entry.paidCents || 0), pendingCents: remaining(entry) };
      }
      return { status: "pending", paidCents: Number(entry?.paidCents || 0), pendingCents: remaining(entry || base) };
    }

    // Resultado tardio de una entrega que el TPV dio por perdida (cliente lento / conexion cortada): se
    // casa con la entrada abierta correspondiente y se actualiza sola.
    async function onLatePayout(info) {
      try {
        // Solo entradas de ESTE arranque (los numeros de operacion se repiten entre arranques) y, si la respuesta trae
        // numero de operacion, casadas por el: nunca se adivina con otro numero.
        const open = journal.listOpen().filter((e) => (e.status === "unknown" || e.status === "sending") && e.sessionId === sessionId);
        let target = null;
        if (info.operationNumber != null) target = open.find((e) => Number(e.operationNumber) === Number(info.operationNumber)) || null;
        else if (open.length === 1) target = open[0];
        if (!target) {
          trace("cashlogy-entrega-tardia-sin-entrada", `entrega tardía de ${eur(Math.round((info.requested || 0) * 100))} sin devolución asociada`, { requested: info.requested }, "error");
          return;
        }
        if (info.status === "unknown" || info.paid == null) {
          await record(target, "unknown", { note: "Conexión perdida durante la entrega" }, "RESULTADO DESCONOCIDO tras perder la conexión");
        } else {
          const delivered = Math.round(Number(info.paid) * 100);
          const paidTotal = Number(target.paidCents || 0) + delivered;
          const status = info.status === "nothing" ? "nothing" : paidTotal >= Number(target.requestedCents) ? "paid" : paidTotal > Number(target.paidCents || 0) ? "partial" : "nothing";
          await record(target, status, { paidCents: paidTotal }, `Cashlogy (respuesta tardía): ${eur(paidTotal)} de ${eur(target.requestedCents)}`);
        }
        if (!inFlight) await surfacePending({ reason: "late" });
      } catch (e) {
        trace("cashlogy-entrega-tardia-fallo", String(e?.message || e), {}, "error");
      }
    }

    // Entregas abiertas (al arrancar, al conectar el cajon, antes de cerrar caja y tras una respuesta tardia).
    let surfacing = false;
    async function surfacePending({ reason = "start" } = {}) {
      if (inFlight || surfacing) return { shown: 0 };
      surfacing = true;
      let shown = 0;
      try {
        for (const e0 of journal.listOpen()) {
          let e = journal.get(e0.rectId);
          if (!e || !OPEN.has(e.status)) continue;
          e = await markStaleSending(e); // sin entrega en curso, un 'sending' es de una orden interrumpida
          if (e.status === "unknown" && (await Promise.resolve(deps.payment.isMachineBusy?.()).catch(() => false))) {
            // La maquina sigue con esa operacion: su respuesta tardia la resolvera sola (onLatePayout).
            continue;
          }
          shown++;
          if (e.status === "unknown") {
            const r = await resolveUnknown(e);
            if (!r.done) {
              await offerPendingActions(r.entry); // «no se entrego nada» / entrega parcial: que se hace con el resto
            }
            continue;
          }
          await offerPendingActions(e);
        }
      } finally {
        surfacing = false;
      }
      return { shown };
    }

    async function offerPendingActions(e) {
      const rest = remaining(e);
      if (rest <= 0) return;
      const ready = await deps.payment.isPayoutReady().catch(() => false);
      const ans = await deps.askChoice({
        title: "Devolución con efectivo pendiente",
        text: `La devolución ${label(e)} tiene ${eur(rest)} en efectivo sin entregar al cliente.`,
        choices: [
          ...(ready ? [{ id: "machine", label: `Entregar ahora con el Cashlogy (${eur(rest)})`, tone: "primary" }] : []),
          { id: "manual", label: `Ya lo entregué a mano (${eur(rest)})`, tone: "normal" },
          { id: "later", label: "Más tarde", tone: "normal" },
        ],
      });
      if (ans?.id === "manual") {
        await record(e, "manual", { note: "Pagado a mano (confirmado después)" }, `A MANO: ${eur(rest)}`);
      } else if (ans?.id === "machine") {
        await settle({ rectId: e.rectId, rectCode: e.rectCode, origId: e.origId, origCode: e.origCode, cashCents: Number(e.requestedCents), wantMachine: true, splitFromReceipts: true, dedup: false });
      }
    }

    return { journal, preflight, settle, onLatePayout, surfacePending, isBusy: () => inFlight };
  }

  // ------------------------------------------------------------------------------------------ dialogo por defecto
  // Un solo cuadro con botones (los de index.html #cashlogyChoiceOverlay). Devuelve {id, amountCents} o null.
  function defaultAskChoice({ title, text, choices, needsAmount }) {
    return new Promise((resolve) => {
      const overlay = document.getElementById("cashlogyChoiceOverlay");
      const titleEl = document.getElementById("cashlogyChoiceTitle");
      const textEl = document.getElementById("cashlogyChoiceText");
      const wrap = document.getElementById("cashlogyChoiceAmountWrap");
      const input = document.getElementById("cashlogyChoiceAmount");
      const err = document.getElementById("cashlogyChoiceError");
      const btns = document.getElementById("cashlogyChoiceButtons");
      if (!overlay || !titleEl || !textEl || !btns) {
        resolve(null);
        return;
      }
      titleEl.textContent = title || "Devolución en efectivo";
      textEl.textContent = text || "";
      btns.innerHTML = "";
      if (wrap) wrap.classList.toggle("hidden", !needsAmount);
      if (input) input.value = "";
      if (err) err.textContent = "";

      const close = (result) => {
        overlay.classList.add("hidden");
        btns.innerHTML = "";
        resolve(result);
      };
      for (const c of choices || []) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `pay-btn${c.tone === "primary" ? " pay-btn-blue" : ""}`;
        b.textContent = c.label;
        b.addEventListener("click", () => {
          if (c.needsAmount) {
            const n = Number(String(input?.value || "").replace(",", "."));
            if (!Number.isFinite(n) || n <= 0) {
              if (err) err.textContent = "Escribe el importe entregado (por ejemplo 7,50).";
              return;
            }
            close({ id: c.id, amountCents: Math.round(n * 100) });
            return;
          }
          close({ id: c.id });
        });
        btns.appendChild(b);
      }
      overlay.classList.remove("hidden");
    });
  }

  // ------------------------------------------------------------------------------------------ cableado real
  function realDeps() {
    const host = window.TPV_CASHLOGY_REFUND_HOST || {};
    let storage = null;
    try {
      storage = window.localStorage;
    } catch (_) {}
    if (!storage) {
      // Sin almacen no hay diario: falla cerrado (put lanza) y nunca se paga con la maquina.
      storage = { getItem: () => null, setItem: () => { throw new Error("no storage"); } };
    }
    return {
      storage,
      now: () => Date.now(),
      get payment() {
        return window.TPV_CASHLOGY_PAYMENT;
      },
      askChoice: defaultAskChoice,
      toast: (m, t, title) => {
        try {
          if (typeof toast === "function") toast(m, t, title);
        } catch (_) {}
      },
      trace: (code, msg, detail, sev) => {
        try {
          window.reportClientEvent?.("cobro", code, msg, detail, sev || "info", { trail: true });
        } catch (_) {}
      },
      cajaLog: async (eventName, extra) => host.cajaLog?.(eventName, extra),
      isOfflineOrTraining: () => {
        try {
          return !!host.isOfflineOrTraining?.();
        } catch (_) {
          return true; // ante la duda, no se toca la maquina
        }
      },
    };
  }

  if (typeof window !== "undefined") {
    window.TPV_CASHLOGY_REFUND_FACTORY = makeRefundController;
    // El controlador real se crea la primera vez que hace falta (el almacen y el host se resuelven entonces).
    let real = null;
    const get = () => (real = real || makeRefundController(realDeps()));
    window.TPV_CASHLOGY_REFUND = {
      preflight: (...a) => get().preflight(...a),
      settle: (...a) => get().settle(...a),
      onLatePayout: (...a) => get().onLatePayout(...a),
      surfacePending: (...a) => get().surfacePending(...a),
      isBusy: () => (real ? real.isBusy() : false),
      listOpen: () => get().journal.listOpen(),
    };
  }
})();
