// suites.js -- lista de pruebas de la BATERIA del TPV (ver run-battery.js y docs/bateria-de-pruebas.md).
//
// Cada entrada:
//   id        identificador corto (para --only=id1,id2)
//   area      grupo en el que sale en el informe
//   title     nombre en lenguaje claro
//   what      que comprueba, explicado para alguien que no es programador
//   args      comando de node (relativo a la raiz del proyecto)
//   level     "quick" (solo codigo, ~2 min) | "standard" (+ TPV real aislado, ~10 min) | "full" (+ TPV real contra la demo, ~40 min)
//   demo      true si usa la demo con TPV reales (perfiles tpvrecipok-2tpv-real-1/2, sin PIN) y escribe datos de prueba en ella
//   timeoutMs tiempo maximo
//   expectFail true = control negativo: la prueba se da por buena SOLO si falla (y la bateria lo detecta)
//   noCheckList true = el informe solo cuenta las comprobaciones (miles de lineas) sin listarlas una a una
//
// REGLA: toda prueba debe imprimir lineas "[OK] ..." / "[FAIL] ..." (o fijar un codigo de salida distinto de 0 al fallar).
// Una prueba que solo imprime datos para que una persona los interprete NO entra aqui.

const A = "Código y reglas internas";
const B = "Venta, aparcados y caja (TPV normal)";
const C = "Modo Mesas";
const D = "Dividir cuenta";
const E = "Varios TPV a la vez y stock";
const F = "Encargos";
const G = "Pedidos de la app de camareros";

const SUITES = [
  // ---------------------------------------------------------------- nivel quick: solo codigo
  {
    id: "autoprueba", area: A, level: "quick", expectFail: true, title: "Autoprueba: la batería detecta un fallo provocado",
    what: "Control negativo: una prueba falla a propósito y esta comprobación solo sale bien si la batería lo detecta. Demuestra que un fallo real no pasaría desapercibido.",
    args: ["tools/tests/battery/selftest-fail.js"], timeoutMs: 30000,
  },
  {
    id: "quick", area: A, level: "quick", title: "Sintaxis de todos los archivos",
    what: "Comprueba que ningún archivo del programa tiene errores de escritura que impidan arrancarlo.",
    args: ["tools/tests/run-quick-tests.js"], timeoutMs: 120000,
  },
  {
    id: "smoke", area: A, level: "quick", title: "Reglas internas del TPV (más de 1.300 comprobaciones)",
    what: "Revisa que cada función y arreglo importante sigue en su sitio y que las fórmulas clave (precios, IVA, descuentos, stock, división de cuentas, Encargos, actualizaciones…) dan el resultado correcto.",
    args: ["tools/tests/run-smoke-tests.js"], timeoutMs: 300000, noCheckList: true,
  },
  {
    id: "parked-ops", area: A, level: "quick", title: "Guardado por partes de los pedidos",
    what: "Comprueba la lógica que junta los cambios de varios TPV sobre un mismo pedido sin pisarse ni duplicar líneas.",
    args: ["tools/tests/run-parked-ops-tests.js"], timeoutMs: 120000,
  },
  {
    id: "cashlogy", area: A, level: "quick", title: "Cajón automático Cashlogy: cobro, errores y solo para Confitería Ochoa",
    what: "Con un cajón falso por red comprueba el protocolo y el gestor (pagar de más, cancelar, cliente lento que contesta después del plazo, aviso de nivel, respuesta cortada, conexión perdida, no cerrar el conector al reiniciar) y la ventana de cobro (no cobra dos veces la misma venta, avisa con el importe cuando la máquina se queda con dinero, solo aparece en las empresas permitidas: ahora Confitería Ochoa).",
    args: ["tools/tests/run-cashlogy.js"], timeoutMs: 120000,
  },
  {
    id: "cashlogy-refunds", area: A, level: "quick", title: "Cajón automático Cashlogy: devoluciones en efectivo (el cajón entrega el dinero)",
    what: "Con un cajón falso por red comprueba la orden de entrega del manual (#P#) y su respuesta, que el gestor solo manda UNA orden y no mezcla una respuesta tardía con otra operación, y que el controlador de devoluciones nunca paga dos veces: anota la entrega ANTES de mandar la orden (si no puede anotarla no paga), no reintenta nunca solo un resultado dudoso (plazo agotado, conexión cortada, respuesta incoherente), solo entrega si el reparto salió de recibos reales y no si el documento ya existía, y deja pendiente (con aviso al cerrar caja) lo que no se haya podido entregar.",
    args: ["tools/tests/run-cashlogy-refunds.js"], timeoutMs: 180000,
  },
  {
    id: "perf-monitor", area: A, level: "quick", title: "Medición de rendimiento en cada cliente",
    what: "Comprueba la medición que hace el TPV de sus propios bloqueos de pantalla, toques lentos y tiempo de respuesta del servidor: que mide bien, que solo avisa cuando hay lentitud real (y como mucho una vez por hora), que manda un resumen al día, que no se confunde con el equipo dormido, la ventana oculta o el arranque, que no altera las peticiones y que lo que manda cabe entero en los 240 caracteres que guarda el servidor.",
    args: ["tools/tests/run-perf-monitor-tests.js"], timeoutMs: 120000,
  },

  // ---------------------------------------------------------------- nivel standard: TPV real, perfil aislado
  {
    id: "e2e-safe", area: B, level: "standard", title: "Arranque y comprobaciones seguras",
    what: "Abre el TPV de verdad en un perfil aislado y comprueba que arranca, que no da errores graves y que las opciones de seguridad se comportan.",
    args: ["tools/tests/run-e2e-safe-checks.js"], timeoutMs: 300000,
  },
  {
    id: "ventanas-tamanos", area: B, level: "standard", title: "Ventanas: nada se sale, se corta ni se monta en distintos tamaños de pantalla",
    what: "Abre con datos de ejemplo y sin red la pantalla principal y las ventanas clave (cobro, aparcados, tickets, opciones, caja, encargos, login) en 1920×1080, 1366×768, 1143×857 (una pantalla física de 800×600 con el zoom automático) y 1024×600, y comprueba por cada una que ningún botón se queda fuera de la pantalla o de la ventana sin forma de llegar a él, que no hay texto cortado ni botones montados unos sobre otros y que la cabecera del carrito (con el engranaje de Opciones) cabe. Herramienta manual equivalente con capturas: tools/tests/run-size-audit.js.",
    args: ["tools/tests/run-size-audit.js", "-", "1920x1080,1366x768,1143x857,1024x600", "principal,cobro,cobro-real,aparcados,historial-tickets,opciones,caja-abrir,caja-cerrar,encargos-lista,encargos-nuevo,encargos-detalle,login", "--assert"], timeoutMs: 240000,
  },
  {
    id: "billetes-cobro", area: B, level: "standard", title: "Cobro: botones de billetes rápidos (5, 10, 20 y 50 €)",
    what: "Abre el TPV en un perfil aislado, sin red, y comprueba los botones de billetes del modal de cobro: salen debajo del teclado, pulsar varios suma sus importes como entregado en efectivo (2×5 = 10; 5+10+20 = 35) con su cambio, también sobre un importe tecleado con coma o decimales, con la tarjeta seleccionada va al efectivo sin tocar la tarjeta, se recorta la tarjeta si el billete cubre el total, se ocultan si no hay efectivo y no se pueden pulsar en un ticket gratuito. No toca la demo.",
    args: ["tools/tests/run-pay-bills.js"], timeoutMs: 150000,
  },
  {
    id: "escala-interfaz", area: B, level: "standard", title: "Escala de la interfaz: ajuste manual hasta 150 % y pantalla detectada",
    what: "Abre el TPV en un perfil aislado, sin red, y comprueba que Opciones ofrece 110, 125 y 150 % además de 100 % y menos, que el ajuste manual se respeta (sin recortarlo al 100 %) y se recorta a 150 % si el valor es absurdo, que el automático nunca amplía, que la ventana aplica el zoom guardado al recargar y que Opciones muestra la pantalla detectada. No toca la demo.",
    args: ["tools/tests/run-ui-zoom.js"], timeoutMs: 150000,
  },
  {
    id: "actualizar-al-reanudar", area: B, level: "standard", title: "Actualizar al reanudar el equipo de la suspensión",
    what: "Abre el TPV en un perfil aislado, sin red, con un actualizador y una consulta de caja falsos, y comprueba que al despertar el equipo solo ofrece actualizar si hay versión nueva Y la caja está cerrada según el servidor Y no hay nada en marcha (carrito, cobro, otras ventanas, sin conexión, ventas sin enviar), que no actúa si se desactiva en Opciones o no se puede consultar la caja, que muestra la cuenta atrás cancelable, que aceptar reinicia una sola vez y que posponer no vuelve a molestar en 6 horas. No toca la demo.",
    args: ["tools/tests/run-update-on-resume.js"], timeoutMs: 150000,
  },
  {
    id: "actualizar-si-inactivo", area: B, level: "standard", title: "Actualizar solo tras un rato sin usar el TPV",
    what: "Abre el TPV en un perfil aislado, sin red, con un actualizador falso y el reloj adelantado, y comprueba que con la versión nueva ya descargada solo se ofrece actualizar tras 10 minutos sin tocar la pantalla con la caja cerrada (30 con la caja abierta, 6 horas con Mesas en pantalla), que no actúa con carrito, cobro, otras ventanas, sin conexión, sin descarga lista o si se desactiva en Opciones, que no insiste en 2 horas tras un intento ni en 3 horas tras posponer, y que aceptar reinicia una sola vez. No toca la demo.",
    args: ["tools/tests/run-update-when-idle.js"], timeoutMs: 150000,
  },
  {
    id: "diagnostico-remoto", area: B, level: "standard", title: "Diagnóstico remoto: foto del equipo, botón de soporte y detalle del cajón",
    what: "Comprueba que la foto del equipo (versión, Windows, memoria, disco, pantallas, impresoras con su estado para Windows, programas auxiliares del cajón con su tamaño) cumple los límites del servidor, no lleva datos personales (el nombre de usuario de Windows se quita de las rutas, también si tiene espacios) y se manda como mucho una vez por semana o al cambiar de versión; el limitador de avisos; las últimas líneas del registro; el detalle de cada programa auxiliar del cajón (existe, tamaño, resultado de cada pin, tiempo). Con el TPV abierto, sin red: la foto se recoge, el botón «Enviar diagnóstico a soporte» existe y no falla sin servidor, el TPV recuerda sus últimos avisos, el tope de 8 avisos de cajón al día y que un error del proceso principal queda anotado. Nunca manda nada a un servidor ni toca la demo.",
    args: ["tools/tests/run-diagnostics.js"], timeoutMs: 170000,
  },
  {
    id: "opciones-acceso-rapido", area: B, level: "standard", title: "Opciones: favoritas, historial, buscador, «Nuevo» y «Cambiadas»",
    what: "Abre el TPV en un perfil aislado y sin red y comprueba las mejoras de Opciones, que se van añadiendo por pasos. Por ahora: que en un TPV nuevo todos los grupos de Opciones salen cerrados (antes salía «Caja» abierto) y que un terminal que ya tenía grupos guardados los conserva tal cual; y las favoritas: una estrella por opción, el bloque «Favoritas» de arriba (los interruptores se cambian desde el propio bloque, el resto te lleva a su fila), que se guardan y se recuperan en el mismo orden, que hay un máximo de 12, que una favorita de un apartado de administrador no se muestra sin serlo y que el bloque se oculta al buscar; y el historial de «Últimos cambios»: solo cambios netos al cerrar Opciones, una entrada por opción que sube arriba y actualiza su hora, máximo 8, se guarda y se recupera, no apunta el puerto de la báscula ni el valor del cliente por defecto, se pliega y se despliega, pulsar una entrada lleva a la opción, no muestra entradas de opciones de administrador sin serlo y el rastro al servidor sigue igual; y el buscador: palabras parecidas («monedero» encuentra «Abrir cajón», sin tildes, solo una palabra de 3 o más letras, con aviso debajo) y las últimas 5 búsquedas (sin repetir, solo al elegir un resultado o pulsar Intro, salen al pulsar el buscador vacío, se repiten con un toque, se borran, se guardan); y recordar dónde te quedaste: al reabrir Opciones en menos de 10 minutos la lista vuelve a su punto, pasado ese tiempo no, no se guarda si estaba arriba del todo ni si se cerró con una búsqueda activa, y no pisa lo guardado con Opciones ocultas; y la marca «Nuevo»: solo las opciones recientes (no las antiguas ni las de administrador a quien no lo es), en la fila, en el grupo y como puntito, una sola vez por opción al repintar, se descarta pulsándola o cambiando la opción, caduca a los 14 días, no empieza a contar con Opciones cerradas y el estado se guarda; y el filtro «Cambiadas»: toda opción del catálogo tiene su valor de fábrica o está marcada sin estándar (obliga a decidirlo al añadir una nueva), la cuenta solo incluye lo cambiado y visible para el usuario, el modo kiosco viene apagado, un control sin cargar no cuenta, el filtro muestra solo esas filas con su valor de fábrica, se combina con la búsqueda, restaura los grupos al apagarse y se apaga al cerrar Opciones; y la ayuda «?»: cada ayuda es de una opción que existe en el catálogo y en pantalla y son frases cortas sin repetir, un botón por fila sin duplicarse al repintar, abre y cierra la explicación dentro de la propia fila sin tocar la opción ni mover filas, convive con la estrella y no ensucia el texto de búsqueda; y «Distintas de fábrica» como cuarta pestaña (exclusiva con las demás, con su línea explicativa, visible al buscar con el filtro encendido y apagada al cerrar Opciones) y que ninguna ayuda «?» repita lo que ya dice su fila (con el propio detector probado); y las pestañas del acceso rápido (solo una línea al abrir, Favoritas y Recientes con su cuenta y de una en una, volver a pulsar cierra, se recuerda la última, «Recientes» desaparece sin cambios y todo se oculta al buscar); y copiar opciones a otro terminal: la lista blanca (cada opción existe y no cuela impresoras, báscula, kiosco, teclado ni actualización), exportar trae tipo/versión/fecha y solo esas opciones, importar rechaza lo que no es de opciones o es de una versión más nueva, descarta valores que no valen (tipo, lista, rango, decimal, descuentos mal formados) e ignora lo que no está en la lista, enseña «antes → después» y no cambia nada hasta aceptar, aplica por el camino normal de cada opción (se guarda de verdad), se puede deshacer respetando lo cambiado a mano después (caduca a las 24 h), cancelar no cambia nada, lo que este terminal no ve no se aplica, y el paso real por el proceso principal (guardar/leer el archivo, rechazar no-JSON y archivos de más de 200 KB, cancelar). No toca la demo.",
    args: ["tools/tests/run-options-quick-access.js"], timeoutMs: 150000,
  },
  {
    id: "cajon-programa-auxiliar", area: B, level: "standard", title: "Apertura del cajón: programa auxiliar diminuto y plan B",
    what: "Comprueba que el programa auxiliar nuevo del cajón (unos KB, en lugar de 64 MB) se comporta igual que el de siempre (mismos mensajes y códigos de salida, también contra una impresora de pruebas con puerto a fichero que se crea y se borra) y la cadena de intentos que usa el TPV: responde el pequeño, si falta o está roto se prueba el de siempre, si no se puede ejecutar ninguno el error trae el detalle de los dos y no rompe la llamada (antes un ejecutable bloqueado lanzaba una excepción). Con el TPV abierto, sin red, comprueba los avisos que ve el cajero (impresora que no responde, programa bloqueado por el antivirus, error genérico) y que el fallo se avisa a nuestro servidor. Nunca toca una impresora real ni la demo.",
    args: ["tools/tests/run-drawer-helper.js"], timeoutMs: 300000,
  },
  {
    id: "vigilante-instalacion", area: B, level: "standard", title: "Vigilante de instalaciones (piezas y casos de fallo)",
    what: "Sin abrir el TPV: lanza el vigilante de instalación (PowerShell) con instaladores falsos y un servidor de avisos local, y comprueba once casos: que detecta el fallo en segundos y no en minutos, que se recupera al segundo intento sin que aparezca ningún icono a la vista, instalación correcta (no avisa de nada y borra la clave), sin programa y con reinstalación que funciona, reinstalación que siempre falla (abre el instalador con ventanas y reapunta el icono en blanco del escritorio al instalador), programa presente pero sin abrir (lo abre), programa abierto pero sin mostrarse (no toca nada), instalador lento, sin instalador guardado, dos vigilantes a la vez y que el vigilante sigue vivo aunque se cierre el programa que lo lanzó (también con rutas con espacios). Comprueba además la copia del instalador de reparación y la lectura de la carpeta de descargas. No toca la demo.",
    args: ["tools/tests/run-install-watchdog.js"], timeoutMs: 400000,
  },
  {
    id: "seguridad-instalacion", area: B, level: "full", title: "Red de seguridad de la instalación, con un TPV empaquetado",
    what: "Monta un TPV empaquetado de pruebas y un falso servidor de actualizaciones que ofrece una versión 9.9.9 cuyo instalador no instala nada (el fallo de Ben_Trempat), y comprueba que antes de cerrarse el TPV deja en el registro quién pidió la actualización, la versión de Windows y el instalador, guarda la copia de reparación, crea el icono REPARAR en un escritorio de pruebas y lanza el vigilante, que detecta que la versión nueva no avisa; y que cuando un TPV nuevo se ve con normalidad el icono y la copia se quitan solos. Necesita internet. No toca la demo, el escritorio real ni la carpeta de descargas real.",
    args: ["tools/tests/run-install-safetynet.js"], timeoutMs: 330000,
  },
  {
    id: "logo-termico", area: B, level: "standard", title: "Logo en blanco y negro puro para impresoras térmicas",
    what: "Abre el TPV en un perfil aislado, sin red, y con imágenes generadas por la propia prueba comprueba que una caligrafía de color (como la de Los Argentinos) se convierte en negro y blanco puros del tamaño exacto de impresión (8 puntos por mm), que una foto o un degradado se deja como estaba, que lo transparente sale blanco, que el interruptor de Opciones lo apaga y que si la imagen no se puede leer no falla. No toca la demo.",
    args: ["tools/tests/run-thermal-logo.js"], timeoutMs: 150000,
  },
  {
    id: "comanda-copia-viva", area: C, level: "standard", title: "Confirmar una comanda cuando el pedido de la lista ya fue sustituido",
    what: "Abre el TPV en un perfil aislado, sin red, y simula lo que ocurría con la app de camareros: mientras se espera a la impresora, la sincronización con el servidor sustituye el pedido de la lista. Comprueba que la confirmación de la comanda (número de comanda y sello de cada línea) llega a la copia que sigue viva, que no hace retroceder una copia más nueva, y que el caso normal y el pedido que ya no está en la lista siguen igual. Antes del arreglo la línea impresa volvía a salir como «sin enviar». No toca la demo.",
    args: ["tools/tests/run-comanda-live-ticket.js"], timeoutMs: 120000,
  },
  {
    id: "vaciar-mesa-de-la-app", area: C, level: "standard", title: "Vaciar una mesa cuyo pedido creó la app de camareros",
    what: "Abre el TPV en un perfil aislado, sin red, y comprueba que cuando el cajero quita todas las líneas de un pedido creado por la app de camareros (su identificador lleva texto, no solo números) se activa el guardado del pedido vacío, igual que con un pedido numérico; que un carrito vacío por otra causa no se guarda vacío; y que la marca se retira al añadir una línea o cambiar de pedido. Antes del arreglo las líneas quitadas se quedaban en el servidor. No toca la demo.",
    args: ["tools/tests/run-empty-table-app-ticket.js"], timeoutMs: 120000,
  },
  {
    id: "e2e-tpv", area: B, level: "standard", title: "Venta completa en TPV normal (demo)",
    what: "Con el TPV real: añadir productos, descuentos y precios, aparcar, recuperar, editar y borrar un pedido, abrir el cobro, imprimir el ticket y cambiar opciones.",
    args: ["tools/tests/run-e2e-demo.js"], timeoutMs: 600000,
  },
  {
    id: "ticket-impreso", area: B, level: "standard", title: "Contenido de lo impreso: ticket, cierre de caja y comanda de cocina (sin imprimir de verdad)",
    what: "Genera el ticket tal como se mandaría a la impresora y comprueba su contenido: datos de la empresa, número, fecha, cliente, terminal y agente, cada línea con su cantidad e importe, descuentos, añadidos, packs, cuentas divididas, resumen de IVA, total, entregado y cambio, y el tipo de documento (simplificada, general, rectificativa, devolución, no facturado). También el informe de cierre de caja (totales, formas de pago, agentes, observaciones) y la comanda de cocina (mesa, camarero, líneas, añadidos, devolución, reimpresión). No toca la demo ni la impresora.",
    args: ["tools/tests/run-ticket-print.js"], timeoutMs: 200000,
  },
  {
    id: "impresion-directa", area: B, level: "standard", title: "Impresión directa por imagen (térmicas cuyo driver saca los tickets en blanco)",
    what: "Comprueba la opción «Impresión directa (térmica)»: la conversión de la imagen del ticket a los bytes que entiende la impresora (1 bit por punto, franjas, corte y avance), que el ticket real se dibuja con tinta y a 512 puntos de ancho (el fallo real de la Bixolon SRP-350III era imprimir en blanco), que el programa auxiliar que escribe en la cola de Windows avisa bien si la impresora o el fichero no existen, y que main.js la usa solo si está activada (viene apagada de fábrica). No imprime nada de verdad ni toca la demo.",
    args: ["tools/tests/run-raster-print.js"], timeoutMs: 150000,
  },
  {
    id: "diagnostico-impresion", area: B, level: "standard", title: "Rastro de impresión y chequeo de la cola de Windows",
    what: "Comprueba que cada trabajo de impresión deja rastro en el servidor (enviado, fallido, lento) con el tipo de documento y sin datos de ventas, y que se detecta una cola de Windows con problemas: servicio de impresión parado, impresora sin conexión, trabajos atascados. Ejecuta de verdad la consulta de PowerShell.",
    args: ["tools/tests/run-print-diag.js"], timeoutMs: 120000,
  },
  {
    id: "reparar-impresion", area: B, level: "standard", title: "Reparar la impresión de Windows desde el TPV",
    what: "Abre el TPV y comprueba que, si el servicio «Cola de impresión» de Windows está parado, sale la pregunta «Reparar ahora» (una sola vez cada 10 minutos, sin pisar otros avisos), que al aceptar se repara y se avisa, y que Opciones tiene el botón «Reparar». La reparación está simulada: no toca el servicio de Windows ni pide permisos.",
    args: ["tools/tests/run-print-repair-ui.js"], timeoutMs: 180000,
  },
  {
    id: "total-como-facturascripts", area: B, level: "quick", title: "Total del ticket calculado como FacturaScripts (sin 1 céntimo de diferencia)",
    what: "Comprueba con 200 facturas reales (solo cantidades, precios y tipos de IVA) que el total que calcula el TPV coincide con el de FacturaScripts, que suma por tipo de IVA sin redondear por línea. Antes fallaba en 2 de las 200 (productos al peso con varias líneas del mismo IVA), y el cambio salía 1 céntimo mal.",
    args: ["tools/tests/run-fs-totals.js"], timeoutMs: 60000,
  },
  {
    id: "comprobaciones-cobro", area: B, level: "standard", title: "Cobro: avisos si el total o el cambio no cuadran por un céntimo",
    what: "Prueba las comprobaciones que se hacen al terminar cada cobro: que el total de la factura de FacturaScripts coincida con el del TPV (puede diferir en 1 céntimo con productos al peso), que el cambio sea entregado menos cobrado y que los pagos sumen el total. Con casos como un billete de 30 a una compra de 28,55.",
    args: ["tools/tests/run-cobro-checks.js"], timeoutMs: 60000,
  },
  {
    id: "instalacion-nueva", area: B, level: "standard", title: "Instalación nueva: kiosco apagado y productos en automático",
    what: "Abre el TPV con un perfil nuevo y aislado (como una instalación recién hecha) y comprueba que el kiosco queda apagado (se ve la barra de tareas) y que los productos arrancan rellenando el ancho, y que esos valores no se pierden cuando las tareas de fondo escriben en la configuración. Caso real: una instalación nueva de Los_Remedios arrancó en kiosco. No toca la demo.",
    args: ["tools/tests/run-fresh-install.js"], timeoutMs: 120000,
  },
  {
    id: "equipo-envejecido", area: B, level: "standard", title: "Equipo con meses de uso: el TPV no se vuelve lento",
    what: "Simula un equipo con semanas o meses de uso (registro interno viejo de 600 KB, 5.000 pedidos borrados, 62 cuentas en la lista) y mide un refresco de la lista de cuentas: debe tardar poco, también con la CPU 4 veces más lenta (un PC modesto), y lo guardado en el equipo no debe crecer sin límite al pasar miles de pedidos. Es el fallo que dejaba lento el TPV de Lumi (1-dic-2026): un refresco tardaba 2 s en un PC rápido y 11 s en uno modesto.",
    args: ["tools/tests/run-aged-device.js"], timeoutMs: 180000,
  },
  {
    id: "puerta-actualizacion", area: B, level: "full", title: "Arranque con GitHub caído o sin respuesta del servidor de la empresa",
    what: "Arranca un TPV empaquetado de pruebas contra un «GitHub» falso: con un 504 sale el aviso con contador y el botón «Entrar ahora» a los 10 s, no se abre solo con la versión vieja y al pulsar abre en segundos; si GitHub vuelve, se abre solo; sin novedades abre directo; y con el servidor de la empresa caído también hay contador y botón. Si una instalación de la versión nueva falló hace poco, abre con la actual sin volver a intentarlo en cada arranque; y si el servidor pone a ese cliente en «pausa de actualizaciones», abre con la actual sin pedir ni instalar nada (y, como control, sin pausa sí intenta instalar). No toca la demo ni los accesos directos del equipo. Necesita internet.",
    args: ["tools/tests/run-update-gate.js"], timeoutMs: 600000,
  },
  {
    id: "e2e-mesas", area: C, level: "standard", title: "Modo Mesas: abrir, cambiar de mesa y cerrar",
    what: "Con el TPV real: entrar y salir de Modo Mesas y cambiar entre mesas con el selector rápido.",
    args: ["tools/tests/run-e2e-mesas-mode.js"], timeoutMs: 300000,
  },

  // ---------------------------------------------------------------- nivel full: TPV reales contra la demo
  {
    id: "cobro-mixto-demo", area: B, level: "full", demo: true, title: "Cobro mixto real: transferencia/tarjeta + efectivo con cambio (caso de Los Argentinos)",
    what: "Cobra de verdad en la demo 6 tickets (5 de 20,85 € y uno de 5,70 € con producto al peso) tecleando como un cajero: transferencia 10 + efectivo 11 (en los dos órdenes), Máx en tarjeta + 5 de efectivo, tarjeta 10,85 + billete de 10 y solo efectivo 50. Comprueba que lo tecleado no se recorta, que los recibos y el cambio guardados en FacturaScripts son los correctos y que los contadores por forma de pago cuadran.",
    args: ["tools/tests/run-cobro-mixto-demo.js"], timeoutMs: 560000,
  },
  {
    id: "cobro-contador-demo", area: B, level: "full", demo: true, title: "Contador de cobros por forma de pago: cobros que caen mientras se calcula el resumen de caja",
    what: "Cobra de verdad en la demo 6 tickets de 5 € en efectivo mientras el calculo del resumen de caja corre en bucle (como el refresco de cada 4 minutos): el contador en vivo no debe perder ningun cobro ni dar el aviso «cierre-formas-distintas», y sin ventas por medio coincide con el servidor.",
    args: ["tools/tests/run-cobro-contador-demo.js"], timeoutMs: 400000,
  },
  {
    id: "precio-base-redondeo", area: B, level: "standard", title: "Precios: sin «Descuento -0,01» fantasma con productos de precio con IVA no exacto",
    what: "Con las 5 lineas reales de un ticket aparcado de Asador (una con neto 1,075 al 21 %), el total base y el final coinciden (22,80) y el resumen de aparcados no marca ningun descuento.",
    args: ["tools/tests/run-precio-base-redondeo.js"], timeoutMs: 120000,
  },
  {
    id: "aparcado-cobro-412", area: B, level: "full", demo: true, title: "Aparcados: cobro cuyo guardado de «cobrado» es rechazado (412) no deja el ticket pendiente",
    what: "Cobra de verdad en la demo un aparcado forzando que el guardado de «cobrado» llegue con version caducada (412). Sin el arreglo el aparcado queda pendiente en el servidor con la factura creada (caso del Asador, 11-dic-2026); con el arreglo se reintenta con la version del servidor, queda cobrado y se avisa.",
    args: ["tools/tests/run-aparcado-cobro-412-demo.js"], timeoutMs: 300000,
  },
  {
    id: "cobro-contador-otro-equipo", area: B, level: "full", demo: true, title: "Contador de cobros: sin aviso falso cuando otro equipo vende en la misma caja",
    what: "Contra la demo (solo lee): con otro equipo vivo y el servidor con mas cobros que el local no se avisa de «contador distinto»; sin otros equipos, o con el local por delante, si se avisa.",
    args: ["tools/tests/run-cobro-contador-otro-equipo-demo.js"], timeoutMs: 240000,
  },
  {
    id: "caja-devoluciones", area: B, level: "full", demo: true, title: "Caja y devoluciones: movimientos, ventas, devoluciones y cierre",
    what: "Con el TPV real: movimientos de caja (entrada y salida), una venta en efectivo y otra con tarjeta, devolución parcial de una y total de la otra por la pantalla de Tickets. Comprueba que efectivo, total de ventas, nº de tickets y total esperado de caja suben y bajan lo justo (y que el cuadro de «Cerrar caja» muestra lo mismo), que las rectificativas quedan bien y que el stock cuadra.",
    args: ["tools/tests/run-caja-devoluciones.js"], timeoutMs: 450000,
  },
  {
    id: "mesas-lineas-sin-ops", area: C, level: "full", demo: true, title: "Mesas con 2 TPV: los productos añadidos no se pierden",
    what: "Dos TPV con la misma mesa; uno añade 4 productos seguidos. Comprueba que se guardan los 4 y que el otro TPV ve el pedido completo (guardado entero, como los clientes).",
    args: ["tools/tests/run-two-tpv-lines-lost.js", "--no-ops"], timeoutMs: 300000,
  },
  {
    id: "mesas-lineas-ops", area: C, level: "full", demo: true, title: "Mesas con 2 TPV y guardado por partes: no se pierden productos",
    what: "Lo mismo con el guardado por partes activado.",
    args: ["tools/tests/run-two-tpv-lines-lost.js"], timeoutMs: 300000,
  },
  {
    id: "mesas-borrador-viejo", area: C, level: "full", demo: true, title: "Mesas: un borrador antiguo no machaca el pedido",
    what: "Simula reiniciar con un borrador viejo de la mesa en el plano compartido y comprueba que el pedido conserva todas sus líneas al añadir un producto.",
    args: ["tools/tests/run-two-tpv-lines-lost.js", "--no-ops", "--solo-a", "--stale-draft"], timeoutMs: 300000,
  },
  {
    id: "comanda-auto", area: C, level: "full", demo: true, title: "Comanda automática: cuenta atrás, pausa, espera propia y «No enviar solo»",
    what: "Con el TPV real (sin imprimir de verdad): al añadir un producto se arma la cuenta atrás y sale UNA comanda; en pausa o al quitar el producto no sale nada; la espera de Opciones y la propia de la mesa se respetan; «No enviar solo» desactiva el envío hasta que cambie el pedido.",
    args: ["tools/tests/run-comanda-auto.js"], timeoutMs: 360000,
  },
  {
    id: "comanda-2tpv", area: E, level: "full", demo: true, title: "Comanda automática con 2 TPV: cada producto sale a cocina una sola vez",
    what: "Dos TPV con la misma mesa y la comanda automática activa: lo que añade uno, o los dos casi a la vez, sale a cocina una sola vez en total (no una por TPV) y los dos acaban con el mismo pedido.",
    args: ["tools/tests/run-two-tpv-comanda.js"], timeoutMs: 360000,
  },
  {
    id: "mesas-salir-con-guardado-pendiente", area: C, level: "standard", demo: true, title: "Modo Mesas: producto añadido justo antes de salir de la mesa",
    what: "Se añade un producto y se sale de la mesa al instante (pestaña Mapa o cambio directo): al volver no falta ninguna línea, ni en el carrito ni en el pedido del servidor (antes se perdía la última si se salía antes de 0,7 s).",
    args: ["tools/tests/run-mesas-leave-flush.js"], timeoutMs: 240000,
  },
  {
    id: "mesas-primer-producto-y-aviso-del-plano", area: C, level: "standard", demo: true, title: "Modo Mesas: primer producto de una mesa libre y aviso del plano",
    what: "Se añade el primer producto a una mesa libre y justo después llega el aviso en tiempo real de que el plano cambió (otro TPV guardó algo): el producto sigue en el carrito y acaba guardado en el servidor, sin perderse ni duplicarse (antes el aviso vaciaba el carrito).",
    args: ["tools/tests/run-mesas-first-product-refresh.js"], timeoutMs: 240000,
  },
  {
    id: "mesas-compartida-y-seleccion", area: C, level: "standard", demo: true, title: "Modo Mesas: mesa compartida con otro terminal y cambios de mesa seguidos",
    what: "Con productos sin guardar en una mesa libre llega el pedido que otro terminal acaba de abrir para esa mesa: se juntan las dos cosas y no se pierde nada. Y con dos cambios de mesa seguidos y un guardado pendiente, gana siempre el más nuevo (antes lo siguiente que se añadía podía caer en la mesa equivocada).",
    args: ["tools/tests/run-mesas-compartida-y-seleccion.js"], timeoutMs: 240000,
  },
  {
    id: "cambio-terminal-caja", area: C, level: "standard", demo: true, title: "Cambio de terminal: la caja ya abierta del terminal nuevo se recupera sola",
    what: "Con un terminal con caja abierta (otro equipo la abrió) y otro sin caja, se entra en el que no tiene y se vuelve al que sí: el TPV recupera la caja abierta solo, sin pulsar «Abrir caja» ni pedir importe (antes se veía cerrada y con los productos en gris). Solo lee del servidor; no abre ni cierra ninguna caja.",
    args: ["tools/tests/run-cambio-terminal-caja.js"], timeoutMs: 180000,
  },
  {
    id: "mesas-cambiar-ocupadas", area: C, level: "full", demo: true, title: "Modo Mesas: ir y volver entre dos mesas ocupadas (guardado por partes)",
    what: "Con dos mesas con pedido, se pasa de una a otra varias veces como haría el camarero: cada mesa conserva SUS productos (ninguna pisa a la otra), en el TPV y en el servidor.",
    args: ["tools/tests/run-switch-tables.js"], timeoutMs: 300000,
  },
  {
    id: "mesas-cambiar-ocupadas-sin-ops", area: C, level: "full", demo: true, title: "Modo Mesas: ir y volver entre dos mesas ocupadas (guardado entero)",
    what: "Lo mismo con el guardado entero, que es el que usan hoy los clientes.",
    args: ["tools/tests/run-switch-tables.js", "--noops"], timeoutMs: 300000,
  },
  {
    id: "mesas-mover-fusionar", area: E, level: "full", demo: true, title: "Mover y fusionar mesas con 2 TPV",
    what: "Un TPV cambia el pedido de una mesa a otra y luego fusiona dos mesas mientras el otro TPV las tiene abiertas: el pedido queda solo en el destino, nada resucita en la mesa de origen y la fusión deja un único pedido con todo.",
    args: ["tools/tests/run-two-tpv-move-merge.js"], timeoutMs: 360000,
  },
  {
    id: "mesas-en-uso", area: E, level: "full", demo: true, title: "Aviso «mesa en uso» entre 2 TPV",
    what: "Con la misma mesa abierta en dos TPV: sin aviso si es el mismo agente; con agentes distintos cada uno ve quién tiene la mesa; el aviso desaparece al cambiar de mesa o salir y reaparece al volver.",
    args: ["tools/tests/run-two-tpv-mesa-in-use.js"], timeoutMs: 360000,
  },
  {
    id: "cobro-fallido", area: C, level: "full", demo: true, title: "Cobro que falla en Mesas: el pedido sigue abierto una sola vez y se puede volver a cobrar",
    what: "Se fuerza un error de stock al cobrar una mesa (sin crear factura): sale el aviso «Cobro fallido», el pedido sigue abierto UNA vez (sin duplicado) y el otro TPV ve lo mismo. Quitado el fallo, se cobra de verdad, la mesa queda libre y el stock cuadra.",
    args: ["tools/tests/run-cobro-fallido.js"], timeoutMs: 450000,
  },
  {
    id: "mesa-libre-al-cobrar", area: C, level: "full", demo: true, title: "Cobrar una mesa la deja libre, sin duplicados ni segunda comanda",
    what: "Al marcar el pedido de una mesa como cobrado: la mesa queda libre (sin «Cuenta cobrada»), no queda pedido abierto, no sale una segunda comanda ni el botón «Enviar devolución», y el otro TPV lo ve igual.",
    args: ["tools/tests/run-mesa-libre-al-cobrar.js"], timeoutMs: 360000,
  },
  {
    id: "cobro-pedido-cambiado", area: E, level: "full", demo: true, title: "Si el pedido cambia mientras se cobra, no se cobra el total viejo",
    what: "Con 2 TPV: A abre la ventana de cobro y B añade una línea al pedido. Al confirmar, A no cobra el importe antiguo: avisa del cambio (con el importe viejo y el nuevo), no cobra nada y el pedido sigue abierto una sola vez.",
    args: ["tools/tests/run-pay-total-changed.js"], timeoutMs: 360000,
  },
  {
    id: "red-guardado-ops", area: B, level: "full", demo: true, title: "Fallos de red al guardar un pedido (guardado por partes)",
    what: "Con el TPV real se simulan tres fallos de red mientras se edita un pedido: la petición no llega, el servidor la aplica pero la respuesta se pierde, y el servidor da error 500. Al volver la red el servidor y el carrito tienen exactamente lo editado: nada perdido, nada duplicado y la cantidad no sube sola.",
    args: ["tools/tests/run-ops-network-failures.js"], timeoutMs: 360000,
  },
  {
    id: "red-guardado-entero", area: B, level: "full", demo: true, title: "Fallos de red al guardar un pedido (guardado entero)",
    what: "Lo mismo con el guardado entero, que es el que usan hoy los clientes.",
    args: ["tools/tests/run-ops-network-failures.js", "--noops"], timeoutMs: 360000,
  },
  {
    id: "camareros-autor-comanda", area: G, level: "full", demo: true, title: "Pedido de la app: sigue a nombre del camarero y su comanda sale al momento",
    what: "Un pedido creado por la API como lo hace la app de camareros (a nombre de «Cintia») no pasa a nombre del agente del TPV; las líneas enviadas conservan a la camarera y la comanda sale a su nombre, sin esperar la espera de la comanda automática (60 s) y una sola vez en total aunque haya 2 TPV.",
    args: ["tools/tests/run-app-ticket-author.js"], timeoutMs: 360000,
  },
  {
    id: "camareros-escribe-con-ops", area: G, level: "full", demo: true, title: "La app escribe el mismo pedido que el TPV con guardado por partes",
    what: "La app guarda el pedido entero (como siempre) mientras el TPV usa el guardado por partes: líneas nuevas, pedido reescrito sin identificadores (sin pisar precios a 0 €), cambios a la vez en la misma cantidad y una versión caducada que el servidor rechaza (412). No se pierde ni se duplica nada.",
    args: ["tools/tests/run-app-writes-vs-tpv-ops.js"], timeoutMs: 360000,
  },
  {
    id: "mesas-vista-2tpv", area: C, level: "full", demo: true, title: "Mesas con 2 TPV: los dos ven lo mismo (carrito, barra «Enviar comanda» y deshacer)",
    what: "Dos TPV abren la misma mesa. Uno añade un producto y sube la cantidad; se comprueba que el otro lo ve solo, que la barra «Enviar comanda» cuenta líneas (no unidades), que hay un único pedido compartido y que no sale nada a cocina antes de tiempo.",
    args: ["tools/tests/run-two-tpv-vista.js"], timeoutMs: 360000,
  },
  {
    id: "ops-2tpv-mesas", area: E, level: "full", demo: true, title: "Guardado por partes con 2 TPV en Modo Mesas: cambios a la vez en el mismo pedido",
    what: "Dos TPV editan a la vez el pedido de la misma mesa: líneas distintas, +1 a la misma línea y una línea que uno quita mientras el otro la edita. Se comprueba que los dos TPV y el servidor acaban con exactamente lo mismo, sin perder ni duplicar nada.",
    args: ["tools/tests/run-two-tpv-ops.js"], timeoutMs: 360000,
  },
  {
    id: "ops-2tpv-mesas-comanda", area: C, level: "full", demo: true, title: "Dos TPV tocando la misma mesa con la comanda automática encendida",
    what: "Lo mismo que la prueba de cambios a la vez en Modo Mesas, pero con la comanda automática activa: las líneas ya enviadas a cocina se suben, se quitan y se editan desde los dos TPV a la vez. Comprueba que los dos TPV y el servidor acaban iguales, que todo lo añadido sale solo a cocina y que no queda nada pendiente.",
    args: ["tools/tests/run-two-tpv-ops-auto.js"], timeoutMs: 360000,
  },
  {
    id: "ops-2tpv-normal", area: E, level: "full", demo: true, title: "Guardado por partes con 2 TPV en TPV normal: cambios a la vez en el mismo aparcado",
    what: "Lo mismo que la prueba anterior pero con un pedido aparcado del TPV normal (sin Modo Mesas).",
    args: ["tools/tests/run-two-tpv-ops-normal.js"], timeoutMs: 360000,
  },
  {
    id: "ops-2tpv-cobro", area: E, level: "full", demo: true, title: "Dos TPV cobrando el mismo aparcado a la vez, y cobrar mientras el otro añade una línea",
    what: "COBRA DE VERDAD en la demo (2 facturas de prueba). Los dos pulsan Cobrar sobre el mismo pedido: solo se crea una factura. Después uno cobra mientras el otro añade una línea: la línea no se factura ni se pierde sin avisar, y el stock cuadra.",
    args: ["tools/tests/run-two-tpv-ops-pay.js"], timeoutMs: 360000,
  },
  {
    id: "editar-y-cobrar-2tpv", area: E, level: "full", demo: true, title: "Caso real de Asador: un TPV quita y añade un plato y cobra enseguida, y dos cajeros tocando el mismo pedido",
    what: "COBRA DE VERDAD en la demo (2 facturas de prueba). Un TPV aparca, otro lo abre, quita un plato, añade otro y cobra a los 150 ms: sale una sola factura y un solo pedido cobrado con las líneas finales, en guardado entero (el de Asador) y por partes. Después, dos cajeros editan el mismo pedido a la vez: con el guardado por partes convergen siempre y se suman las dos ediciones (comprobación obligatoria); con el guardado entero antiguo es un hueco conocido e intermitente (el guardado de uno pisa al del otro), por eso esa parte sale solo como informativa. El stock cuadra y queda restaurado.",
    args: ["tools/tests/run-two-tpv-edit-and-pay.js"], timeoutMs: 480000,
  },
  {
    id: "servicio-desactivado", area: A, level: "full", demo: true, title: "Servicio desactivado: clave de API rechazada",
    what: "Se simula (solo en memoria, sin tocar el servidor) que la clave de FacturaScripts de la empresa deja de valer. Si en clients.json hay una clave nueva que funciona, el TPV la adopta solo y no se bloquea. Si la clave está desactivada de verdad, el TPV se bloquea con el aviso «Servicio desactivado», deja de llamar a los servidores, no guarda ninguna venta pendiente y no guarda la clave mala; y cuando la clave vuelve a valer, pulsando Reintentar se reanuda solo.",
    args: ["tools/tests/run-service-suspended.js"], timeoutMs: 260000,
  },
  {
    id: "empresa-por-email", area: A, level: "standard", title: "Activación y arranque: el TPV pregunta por UN email en vez de descargar la lista de clientes",
    what: "Fase 1 de privacidad. Contra un servidor falso local (sin red ni demo) se comprueba que el TPV pregunta por su email con una sola petición (con la clave compartida y el email en el cuerpo, no en la dirección) y entiende las tres respuestas: activo (con su clave), de baja y desconocido. Si el servidor responde «demasiadas peticiones» respeta el tiempo de espera y no insiste; si el servidor aún no tiene el servicio nuevo cae al fichero de siempre; y los fallos del servidor se tratan como falta de conexión. En el arranque comprueba que con la empresa guardada hace una sola petición y refresca la clave, bloquea una cuenta de baja, conserva lo guardado si el email ya no existe o no hay conexión sin pedir el email por error, y que la primera activación avisa «Email no encontrado» y vuelve a preguntar. También la autocuración de claves.",
    args: ["tools/tests/run-resolve-company.js"], timeoutMs: 200000,
  },
  {
    id: "formatos-recipok", area: B, level: "standard", title: "Formatos de venta de Recipok: «Receta · Formato» en la tarjeta y en la factura",
    what: "Contra un servidor falso local (sin red ni demo) que imita a FacturaScripts: cada formato de venta que sube Recipok («Caja 6», «Pack 3») sale en el TPV y en la factura como «Croissant · Caja 6» en vez de su código «F-1234», y conserva ese código como referencia. La unidad suelta de esa receta se ve como un producto normal y las variantes de siempre (tamaños, sabores) no cambian. Si la clave no tiene permiso para leer los atributos, el TPV carga igual con los nombres de antes, no se bloquea y no vuelve a pedirlos.",
    args: ["tools/tests/run-recipok-format-names.js"], timeoutMs: 200000,
  },
  {
    id: "resumen-pedidos-web", area: B, level: "standard", title: "Resumen de aparcados con pedidos web (Asador): pestaña «Web» y «TPV · Web» por producto",
    what: "Contra un servidor falso local (sin red ni demo) que imita a FacturaScripts: las facturas «Pedido web #NNNN» que se preparan HOY (el «Preparar:» manda sobre la fecha) entran en el Resumen de aparcados con sus lineas sumadas por REFERENCIA (sin «Gastos de envío» ni lineas sin referencia); cuentan en «Todos», «Cobrados» y la pestaña nueva «Web» pero no en «Sin cobrar», y cada producto muestra «TPV 3 · Web 3». Pestaña nueva «Por entregar» (la que se abre por defecto): solo lo pendiente = aparcados sin cobrar + pedidos web por entregar + encargos de hoy por recoger, con «TPV x · Web y · Encargos z», la lista de encargos de hoy, y sin encargos si no se pueden leer (avisa). Se abre con el boton Resumen de verdad. Si FacturaScripts falla, avisa y el Resumen sale igual sin ellos; en los clientes sin la funcion el Resumen no cambia (agrupa por nombre).",
    args: ["tools/tests/run-summary-web-orders.js"], timeoutMs: 200000,
  },
  {
    id: "pedidos-web-entregado", area: B, level: "standard", title: "Pedidos web de Asador: boton «Entregado» en la lista de aparcados y en el Resumen, con «Desmarcar»",
    what: "Contra un FacturaScripts falso local y un servidor del TPV simulado en la pagina (sin red ni demo): los pedidos web de hoy salen en la lista de aparcados (solo en un boton «Web (N)» aparte, que solo sale si hay pedidos y lleva las subvistas «Todos web / Por entregar / Entregados»; «Todos», «Sin cobrar» y «Cobrados» no cambian) con cliente, lo que llevan e importe; «Entregado» manda al servidor factura, nº de pedido, tienda, terminal y usuario y los saca de la lista y de las cifras del Resumen; «Desmarcar» los devuelve; imprimir usa esa factura; un fallo del servidor no pierde el pedido; si otro TPV marca uno, esta lista lo refleja; si el servidor no da la lista se ven todos; la pestaña «Web» del Resumen tiene los mismos botones y se rehace sin cambiar de pestaña; otras tiendas no ven nada.",
    args: ["tools/tests/run-web-order-delivered.js"], timeoutMs: 240000,
  },
  {
    id: "cashlogy-cobro-en-un-paso", area: B, level: "standard", title: "Cobro: «Confirmar Pago» apagado hasta llegar al total, y Cashlogy en un paso (efectivo solo, mixto y cobro rápido)",
    what: "Con una máquina de mentira (sin red ni demo). Para todos los clientes: «Confirmar Pago» está apagado hasta que lo puesto entre todas las formas de pago llega al total o lo supera. Con el cajón automático conectado: ya no hay botón «Cashlogy» en la fila; «Confirmar Pago» dice cuánto cobrará la máquina y le manda SOLO la parte de efectivo (en un mixto de 10 € en efectivo + tarjeta, 10 €; con efectivo tecleado de más, solo el total); cobrado exacto, la venta se completa sola con sus formas de pago, el entregado y el cambio reales. Mientras la máquina cobra no se puede cerrar la ventana. Si el cobro se cancela en la máquina, la venta no se crea, se puede reintentar o «Cobrar el efectivo a mano». En el carrito «Cobrar» se parte en «Efectivo» (cobro rápido sin tocar nada más) y «Tarjeta / otros», y vuelve a ser un solo botón si el cajón se desconecta. Incluye el fallo real de Ochoa (4-dic-2026): las filas de pago reconstruidas a mitad del cobro ya no dan la ventana por cerrada.",
    args: ["tools/tests/run-cashlogy-pay-flow.js"], timeoutMs: 220000,
  },
  {
    id: "mesas-boton-al-cargar", area: C, level: "full", demo: true, title: "Pulsar Mesas mientras el TPV todavía está cargando",
    what: "Se pulsa el botón de Mesas justo al arrancar, antes de que termine la carga: el TPV lo recuerda, avisa «entrará en Modo Mesas al terminar» y entra solo en Modo Mesas cuando acaba de cargar (antes no hacía nada y sin aviso).",
    args: ["tools/tests/run-mesas-button-during-load.js"], timeoutMs: 200000,
  },
  {
    id: "ops-2tpv-dividir", area: D, level: "full", demo: true, title: "Dividir la cuenta mientras otro TPV sube una cantidad (guardado por partes)",
    what: "Un TPV divide la cuenta de la mesa en 2 partes mientras el otro sube la cantidad de una línea: quedan solo las 2 partes, las dos pantallas ven lo mismo y no se duplica ni se pierde ninguna unidad.",
    args: ["tools/tests/run-two-tpv-ops-split.js"], timeoutMs: 360000,
  },
  {
    id: "recuperacion-pantalla", area: B, level: "full", demo: true, title: "Recuperación al volver: suspensión del equipo, catálogo vacío y caída de la pantalla",
    what: "Simula que el equipo se suspende y se reanuda, que la API devuelve 0 productos, que la pantalla se queda sin artículos y que el proceso de dibujo se cae: el TPV recarga solo el catálogo, conserva el anterior si el servidor responde vacío, no recarga en bucle ni con un carrito a medias, y deja constancia en el registro.",
    args: ["tools/tests/run-resume-refresh.js"], timeoutMs: 660000,
  },
  {
    id: "dividir-normal", area: D, level: "full", demo: true, title: "Dividir cuenta en TPV normal y cobrar las partes",
    what: "Divide un carrito en 2 partes, cobra la primera y comprueba que se abre sola la segunda; al terminar no quedan partes y el stock cuadra.",
    args: ["tools/tests/run-split-tpv-normal.js"], timeoutMs: 400000,
  },
  {
    id: "dividir-normal-unificar", area: D, level: "full", demo: true, title: "Dividir y deshacer la división (TPV normal)",
    what: "Divide, deshace la división y cobra el pedido entero; el stock cuadra.",
    args: ["tools/tests/run-split-tpv-normal.js", "--merge"], timeoutMs: 400000,
  },
  {
    id: "dividir-mesas-ops", area: D, level: "full", demo: true, title: "Dividir cuenta en Mesas (guardado por partes)",
    what: "En Modo Mesas: dividir, cobrar la parte 1 (se abre la 2), cobrar la 2; sin pedidos duplicados ni pendientes y con el stock correcto.",
    args: ["tools/tests/run-split-tpv-normal.js", "--mesas"], timeoutMs: 400000,
  },
  {
    id: "dividir-mesas-sin-ops", area: D, level: "full", demo: true, title: "Dividir cuenta en Mesas (guardado entero)",
    what: "Lo mismo con el guardado entero, que es el que usan hoy los clientes.",
    args: ["tools/tests/run-split-tpv-normal.js", "--mesas", "--no-ops"], timeoutMs: 400000,
  },
  {
    id: "mesas-lumi-dividir-mover-fusionar", area: D, level: "full", demo: true, title: "Lumi: dividir, ir a una mesa libre, mover y fusionar mesas, datos del cliente y texto del carrito",
    what: "Reproduce los fallos que dio Lumi el 25-nov-2026. Divide una cuenta en Mesas y, con la división sin acabar, va a una mesa libre: el carrito debe quedar vacío y sin el aviso «Reanudado cobro dividido» (antes no se podía salir); al volver a la mesa se reanuda. Mueve la mesa con la cuenta dividida: viajan las dos partes. Fusiona esa mesa con otra ocupada con el stock de FacturaScripts lento (3 s por operación): la pantalla responde al momento, y al acabar la red en segundo plano la copia local y el servidor coinciden. Comprueba que la dirección, el código postal y la ciudad del cliente se completan desde el contacto de facturación, y que con un importe largo el nombre del producto en el carrito no se encoge hasta salir en vertical (con una prueba de control con las reglas antiguas).",
    args: ["tools/tests/run-lumi-fixes.js"], timeoutMs: 450000,
  },
  {
    id: "servidor-lento", area: D, level: "full", demo: true, title: "Servidor lento: dividir y cobrar con el cajero insistiendo",
    what: "Retrasa los guardados (1,5 s cada uno) y la creación de la factura (2,5 s) como un servidor agobiado, y pulsa varias veces «Generar división» y «Cobrar» mientras tanto: la cuenta debe quedar en exactamente 2 partes que suman el total, y debe crearse una sola factura. Es lo que pasó en Lumi el 28-nov-2026, que las pruebas con servidor rápido no podían ver.",
    args: ["tools/tests/run-slow-server.js"], timeoutMs: 300000,
  },
  {
    id: "pagos-mixtos-numeracion", area: B, level: "full", demo: true, title: "Pagos mixtos y numeración de tickets con varios terminales",
    what: "Cobra un ticket con dos métodos (efectivo + tarjeta) y comprueba que «Cambiar método de pago» se niega con un aviso claro y no crea facturas; cambia uno de un solo método y comprueba que la caja queda bien por método (el origen suma 0 y el destino el total). Comprueba además que con dos terminales el TPV confirma el último número con el servidor justo antes de imprimir (se imprime una sola vez, con el número real y ANTES de que termine de crearse la factura), que si el servidor no contesta en 1,5 s no adivina y espera a la factura, que con un solo terminal no consulta nada, y que si otro TPV cobrara justo en medio el número impreso se detecta, se avisa y se reimprime con el correcto. Es lo que pasó en Los Argentinos el 29-nov-2026 (descuadre de 19,91 € y dos tickets con el mismo número). El segundo TPV se simula dejando atrás el predictor de números, porque un segundo TPV con sesión en la tienda de pruebas necesita el PIN de admin.",
    args: ["tools/tests/run-pay-mixed-numbers.js"], timeoutMs: 300000,
  },
  {
    id: "dividir-mesas-unificar", area: D, level: "full", demo: true, title: "Dividir y deshacer la división en Mesas",
    what: "Divide, deshace y cobra entero en Modo Mesas; el stock cuadra.",
    args: ["tools/tests/run-split-tpv-normal.js", "--mesas", "--no-ops", "--merge"], timeoutMs: 400000,
  },
  {
    id: "dividir-2tpv-ops", area: D, level: "full", demo: true, title: "Dividir y cobrar con 2 TPV (guardado por partes)",
    what: "Un TPV divide y cobra la parte 1; el otro abre y cobra la parte 2. Todo queda pagado, sin duplicados y con el stock correcto.",
    args: ["tools/tests/run-two-tpv-split-pay.js", "--seq"], timeoutMs: 500000,
  },
  {
    id: "dividir-2tpv-sin-ops", area: D, level: "full", demo: true, title: "Dividir y cobrar con 2 TPV (guardado entero)",
    what: "Lo mismo con el guardado entero.",
    args: ["tools/tests/run-two-tpv-split-pay.js", "--seq", "--no-ops"], timeoutMs: 500000,
  },
  {
    id: "stock-carrera", area: E, level: "full", demo: true, title: "Dos TPV cobrando el mismo producto a la vez",
    what: "Dos TPV reales cobran a la vez pedidos del mismo producto con la escritura de stock retrasada; comprueba que el stock queda exacto (sin unidades de más).",
    args: ["tools/tests/run-two-tpv-stock-race.js", "fix"], timeoutMs: 400000,
  },
  {
    id: "encargos-orden-manual", area: F, level: "standard", title: "Encargos: ordenar a mano dentro del día (el número del día no cambia)",
    what: "Con un servidor falso en la propia página: arrastrar desde la tira lateral (colocación, soltar en el mismo sitio, no pasar a otro día) y los botones ⤒ ▲ ▼ de cada encargo (solo «Por creación», sin búsqueda y con servidor que lo soporte), a qué encargo se coloca cada uno, que el número del día no cambia, que un día con un solo encargo no lleva botones y que con un servidor antiguo (sin posición) se ordena por número del día.",
    args: ["tools/tests/run-encargos-orden.js"], timeoutMs: 150000,
  },
  {
    id: "encargos-nombre-placeholder", area: F, level: "standard", title: "Encargos: el cliente del carrito sale de fondo en Nombre y Teléfono",
    what: "Con un servidor falso: en un encargo nuevo el nombre y el teléfono del cliente seleccionado salen como texto de fondo (casillas vacías); vacío se usa ese cliente, lo escrito manda y con el cliente genérico el nombre sigue siendo obligatorio.",
    args: ["tools/tests/run-encargos-nombre-placeholder.js"], timeoutMs: 150000,
  },
  {
    id: "encargos-dias-plegables", area: F, level: "standard", title: "Encargos: los días de la lista son menús desplegables",
    what: "Con un servidor falso: por recogida salen abiertos hoy y los vencidos y plegados los demás, con contador; pulsar la cabecera abre/pliega; buscando se despliega todo; por creación solo se ve abierto hoy.",
    args: ["tools/tests/run-encargos-grupos.js"], timeoutMs: 150000,
  },
  {
    id: "encargos-resumen-dia", area: F, level: "standard", title: "Encargos: «Resumen por día» (cuánto preparar cada día)",
    what: "Con un servidor falso: el botón «Resumen por día» de la lista suma por referencia (y por nombre si no la hay) los encargos PENDIENTES de cada día (vencidos, hoy y próximos días), marca Vencido / Hoy / Mañana, no cuenta los ya recogidos, ordena de más a menos cantidad, imprime un ticket sin precios con «Imprimir», Cancelar no imprime y sin pendientes avisa.",
    args: ["tools/tests/run-encargos-resumen-dia.js"], timeoutMs: 170000,
  },
  {
    id: "encargos-pedidos-web", area: F, level: "standard", title: "Encargos: los pedidos web dentro de la lista (una sola lista por entregar)",
    what: "Con un servidor falso de encargos y un puente de pedidos web falso: en «Falta recoger» salen mezclados por hora los encargos y los pedidos web por entregar (etiqueta WEB, nº de pedido, productos sin el envío, sin Cancelar ni mover); la pestaña los cuenta; «Entregado» marca y repinta, «Recogidos» enseña los entregados con «Desmarcar», «Cancelados» ninguno; buscar por cliente o producto; un filtro que no incluye hoy los oculta; el «Resumen por día» de hoy los suma; sin la función no sale nada. Además repite la lista en 1920×1080, 1366×768, 1024×768, 900×700 y 800×600 y comprueba que no se desborda, no se corta ni se monta nada y que el nombre tiene sitio.",
    args: ["tools/tests/run-encargos-web.js"], timeoutMs: 230000,
  },
  {
    id: "encargos-filtro-fechas", area: F, level: "standard", title: "Encargos: filtro por fechas e impresión de hoy, mañana y lo filtrado",
    what: "Con un servidor falso que entiende from/to: Desde sin Hasta = un solo día; Desde+Hasta = rango (al revés se dan la vuelta); solo Hasta = todo hasta ese día; atajos Hoy/Mañana; Quitar filtro; imprimir hoy (con vencidos), mañana y lo filtrado (con título por día).",
    args: ["tools/tests/run-encargos-rango.js"], timeoutMs: 170000,
  },
  {
    id: "encargos-reciplus", area: F, level: "standard", title: "Encargos: recibir pedidos de Reciplus (botón, etiqueta y avisos)",
    what: "Con un servidor falso: el botón «Recibir de Reciplus» solo sale si el servidor lo activa; primera pasada (línea base), sin novedades, llegan encargos (se recarga la lista y salen con la etiqueta «Reciplus»), cancelado desde fuera, cancelado con dinero cobrado (cuadro de aviso), otro terminal recibiendo, pasada automática silenciosa y reconstrucción del carrito por referencia.",
    args: ["tools/tests/run-encargos-reciplus.js"], timeoutMs: 170000,
  },
  {
    id: "encargos-reciplus-cambios", area: F, level: "standard", title: "Encargos de Reciplus: cambios hechos fuera (aplicar, avisar, conflictos) - reglas en PHP",
    what: "Sin red, contra una MariaDB temporal: traduccion de pedidos de FS a encargo y cuadre con tres valores (base, TPV, Reciplus): cambio solo de fuera se aplica y avisa, cambio de los dos = conflicto con las dos versiones, elegir TPV/Reciplus/fusionar notas, el texto que escribe el TPV no cuenta, total y productos solo en importados y nunca por debajo de lo cobrado, encargo en recogida o cancelado no se toca.",
    args: ["tools/tests/run-encargos-reconcile.js"], timeoutMs: 170000,
  },
  {
    id: "encargos-por-terminal", area: F, level: "standard", title: "Encargos por terminal: cada terminal ve los suyos, destino al crear y reglas de cobro",
    what: "Reglas del jefe (4-dic-2026) para empresas con varios terminales, sin tocar nada real: el TPV de verdad contra el código real del servidor de Encargos servido en este PC (PHP y MariaDB de XAMPP, base temporal) y un FacturaScripts de mentira. Servidor (56 reglas): cada terminal ve solo lo que creó o le han enviado; a otro terminal solo va sin cobrar o cobrado entero; con un anticipo a medias no se cambia el destino; enviado y cobrado no admite cambios de productos; se recoge solo en el destino; con dinero se cancela donde se cobró; el cierre de caja cuenta lo cobrado y entregado en cada caja; con la opción apagada todo sigue por tienda. Pantalla (36): la ventana «¿Dónde se recoge?» sale solo con más de un terminal, el asistente no deja guardar un anticipo a medias para otro terminal, etiquetas «Se entrega en…» / «Enviado desde…», botones que tocan en cada terminal, «Cambiar dónde se entrega» y el «?» con las reglas. Si en el PC falta XAMPP o la carpeta paraPlesk, se omite.",
    args: ["tools/tests/run-encargos-por-terminal.js"], timeoutMs: 320000,
  },
  {
    id: "encargos-2tpv", area: F, level: "full", demo: true, title: "Encargos con 2 TPV: crear, recoger, cancelar y cierre de caja",
    what: "Crear con anticipo, aviso en tiempo real al otro TPV, bloqueos de recogida, recoger y cobrar, cancelar con devolución por forma de pago y cierre de caja idéntico en los dos TPV.",
    args: ["tools/tests/run-two-tpv-encargos.js"], timeoutMs: 600000,
  },
  {
    id: "encargos-editar-2tpv", area: F, level: "full", demo: true, title: "Editar encargos con 2 TPV",
    what: "Editar un encargo cuando otro TPV lo cambia, lo recoge o lo edita a la vez: conflictos detectados y nada se guarda a medias.",
    args: ["tools/tests/run-two-tpv-encargos-edit.js"], timeoutMs: 600000,
  },
  {
    id: "encargos-variantes-tiendas", area: F, level: "full", demo: true, title: "Encargos con variantes, añadidos de pago y varias tiendas",
    what: "Un encargo con una variante y un producto con añadido de pago: el pedido, la factura y el stock real son correctos; el encargo de una tienda no se ve ni reserva stock en otra.",
    args: ["tools/tests/run-encargos-variants-stores.js"], timeoutMs: 500000,
  },
  {
    id: "caja-abrir-cerrar", area: B, level: "full", demo: true, title: "Cerrar y abrir la caja de verdad (la última: cierra la caja compartida de la demo y abre otra)",
    what: "Cierra la caja de la demo por la pantalla real contando 70 €, comprueba el informe que saldría impreso (totales, esperado, contado y diferencia) y que FacturaScripts la deja cerrada; luego abre una caja nueva con 100 € y comprueba que empieza a cero y que un segundo TPV se engancha a ella. Si algo falla a medias, vuelve a abrir la caja. Deja una caja cerrada más en la demo; no lanzar mientras alguien prueba en ella.",
    args: ["tools/tests/run-caja-open-close.js"], timeoutMs: 660000,
  },
];

module.exports = { SUITES, AREAS: [A, B, C, D, E, F, G] };
