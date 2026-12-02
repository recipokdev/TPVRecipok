# Batería de pruebas del TPV Recipok

Una sola orden que ejecuta, en orden, todas las pruebas automáticas del TPV que tienen un resultado claro («correcto» / «fallo») y
genera un **informe** que se puede leer y enseñar sin saber programar.

## Cómo se lanza

| Orden | Qué ejecuta | Duración aprox. |
|---|---|---|
| `npm run battery:quick` | Solo el código: sintaxis, más de 1.300 reglas internas, guardado por partes y la autoprueba | ~5 s |
| `npm run battery` | Lo anterior + el TPV real en un perfil aislado (venta, aparcados, Modo Mesas, arranque) | ~10 min |
| `npm run battery:full` | Todo lo anterior + TPV reales contra la **demo**, incluidos escenarios con **2 TPV a la vez** (Mesas, dividir cuenta, stock, Encargos) | ~20 min |
| `node tools/tests/battery/run-battery.js --only=encargos-2tpv,smoke` | Solo las pruebas indicadas (por identificador o por área) | — |
| `node tools/tests/battery/run-battery.js --list` | Muestra la lista | — |

El informe queda en `tools/tests/reports/battery-<fecha>/report.html` (y una copia en `tools/tests/reports/latest.html`), junto con
`report.md`, `results.json` y el texto completo de cada prueba en `logs/`. Esa carpeta no se sube a git.

## Cómo leer el informe

- Arriba: **resultado global** (APROBADA / APROBADA con pruebas omitidas / CON FALLOS), versión, commit, fecha y duración.
- Por **áreas** (Código, Venta/aparcados/caja, Modo Mesas, Dividir cuenta, Varios TPV y stock, Encargos): cada prueba explica en
  lenguaje claro qué comprueba, cuántas comprobaciones han salido bien y cuánto ha tardado. «Ver detalle» lista cada comprobación.
- Si algo falla se abre solo el detalle con el motivo y las últimas líneas de lo que ocurrió.
- Al final, **qué NO cubre** la batería (para no dar una falsa sensación de seguridad).
- La **Autoprueba** es un control negativo: una prueba falla a propósito y solo sale «bien» si la batería lo detecta. Si alguna vez
  aparece en rojo, la propia batería no es de fiar.

## Qué necesita

- `quick` y `standard` no necesitan nada más (el TPV se abre en segundo plano con perfiles temporales aislados).
- `full` necesita los perfiles de pruebas `tpvrecipok-2tpv-real-1` y `-2` (en la carpeta temporal del equipo) **con la sesión ya iniciada**
  y conexión con el servidor. Si faltan, esas pruebas se **omiten** (no fallan) y el informe lo dice. Para crearlos: `npm run test:2tpv`,
  iniciar sesión en cada ventana una vez y cerrarlas. La batería **nunca escribe el PIN**.
- Las pruebas con la demo crean datos de prueba en ella (facturas con «[PRUEBA…]», que FacturaScripts no deja borrar) y mueven unas
  pocas unidades del stock de algunos productos de prueba. No tocan clientes reales.
- **Limpieza automática:** antes y después de las pruebas con la demo se borran los encargos y pedidos de prueba (solo los que empiezan por
  `TEST2TPV…` o `TEST-ENC-…`, nunca algo que escriba una persona probando). Necesita acceso `ssh recipok-plesk`; si no lo hay, el informe lo
  avisa y puede fallar una prueba de Encargos si quedan restos de una ejecución anterior.
- **La demo debe tener una caja ABIERTA** antes de lanzar `full`: las pruebas de Encargos (y otras) dan por hecha una caja abierta; si alguien la cierra, el botón «Pasar a encargo» queda deshabilitado y esas pruebas fallan a los ~50 s con 0 comprobaciones (parece un fallo de la prueba y no lo es). Se abre una con 100 € (2 billetes de 50) desde el propio TPV de pruebas. Además, las pruebas de Mesas dejan el perfil en Modo Mesas: las de Encargos lo desactivan al empezar.
- **No lanzar `full` mientras otra persona prueba en la demo** (por ejemplo, el jefe probando Encargos): comparten caja y los totales del
  cierre de caja se mezclarían y alguna prueba podría fallar sin que haya un fallo real.

## Cómo añadir una prueba nueva

1. Escribir el script en `tools/tests/` imprimiendo cada comprobación como `[OK] texto` o `[FAIL] texto` (el ayudante
   `tools/tests/battery/verdict.js` lo hace: `emitVerdict([[nombre, ok, detalle?], ...])`) y saliendo con código distinto de 0 si algo falla.
2. Añadirla a `tools/tests/battery/suites.js` con un título y una explicación **para personas que no programan**, su nivel
   (`quick` / `standard` / `full`) y si usa la demo.

**Regla:** una prueba que solo imprime datos para que alguien los interprete a mano no entra en la batería.

## Estado actual de la cobertura

Con veredicto automático hoy: reglas internas del código, cierre y apertura real de la caja (informe impreso, FacturaScripts, caja compartida), arranque con GitHub caído o con el servidor de la empresa sin responder (aviso, contador y botón «Entrar ahora»), contenido de lo impreso (ticket con empresa, líneas, descuentos, añadidos, packs, IVA, total, cambio y tipo de documento; informe de cierre de caja; comanda de cocina), venta/aparcados/opciones en TPV normal, movimientos de caja, cobro en efectivo y
con tarjeta, devoluciones (parcial y total) y totales de cierre, Modo Mesas básico (incluido pulsar Mesas mientras el TPV aún carga), comanda automática (1 y 2 TPV), cambiar entre mesas ocupadas, mover y fusionar mesas, aviso «mesa en uso», cobro que falla, cobrar una mesa y que el pedido cambie mientras se cobra, fallos de red al guardar, pedidos de la app de camareros, lo que ven dos TPV en la misma mesa (carrito, barra «Enviar comanda», deshacer), recuperación al volver (suspensión del equipo, catálogo vacío, caída de la pantalla), cambios a la vez en el mismo pedido con el guardado por partes (Mesas y TPV normal, y en Mesas con la comanda automática encendida), cobro simultáneo del mismo pedido, quitar un plato, añadir otro y cobrar enseguida (el caso real de Asador, con guardado entero y por partes) y dos cajeros editando el mismo pedido, dividir mientras otro TPV edita, líneas que no se
pierden con 2 TPV, dividir cuenta (TPV normal y Mesas, con y sin guardado por partes, con 1 y 2 TPV), carrera de stock con 2 TPV y
Encargos (crear, editar, recoger, cancelar, cierre de caja, variantes, añadidos de pago, varias tiendas) y el bloqueo «Servicio desactivado» cuando la clave de API de FacturaScripts deja de valer (con un servidor simulado local: FacturaScripts bloquea la IP tras unos intentos con clave mala y eso rompería las demás pruebas de la demo).

Con TPV real aislado y **sin red** (nivel `standard`, no tocan la demo): billetes rápidos de Cobrar, escala de la interfaz hasta 150 %, logo en blanco y negro para térmicas (con imágenes generadas por la propia prueba), actualizar al reanudar el equipo y actualizar tras un rato sin usar (con un actualizador falso y el reloj adelantado).

**Equipo envejecido y servidor lento** (añadidas el 1-dic-2026 tras las quejas de Lumi): `equipo-envejecido` (nivel `standard`) simula un equipo con meses de uso y mide un refresco de la lista de cuentas, también con la CPU 4 veces más lenta, y que lo guardado en el equipo no crezca sin límite; `servidor-lento` (nivel `full`, tienda de pruebas) retrasa los guardados y la creación de facturas y pulsa varias veces «Generar división» y «Cobrar». Las pruebas con servidor rápido y equipo recién estrenado no pueden ver este tipo de fallos. `pagos-mixtos-numeracion` (nivel `full`, tienda de pruebas) cubre los pagos con dos métodos y la numeración con varios terminales (el segundo TPV se simula dejando atrás el predictor de números; una prueba con dos TPV reales con sesión en la tienda de pruebas necesitaría activar el segundo perfil con el PIN de admin).

**Medición de rendimiento en cada cliente** (2-dic-2026): `perf-monitor` (nivel `quick`) prueba la lógica de `js/tpv/perf-monitor.js` con un reloj simulado (bloqueos, toques, respuesta del servidor, 1 aviso por hora, resumen cada ~20 h, sin avisos con la ventana oculta, el equipo dormido o el arranque, y detalle que cabe en los 240 caracteres que guarda el servidor); la prueba 35 de `run-lumi-fixes.js` comprueba en el TPV real que está arrancada, que mide las peticiones reales y que dos bloqueos reales del hilo de ~1,9 s acaban en un aviso `perf-lento`. Los datos llegan como `client-other` (códigos `perf-lento` y `perf-resumen`) y se leen en el servidor con `tools/ops/perf_digest.php [horas] [slug]`.

Fuera de la batería (se lanzan con `npm run test:e2e:*`): `run-e2e-smoke.js`, `run-e2e-real-demo.js` y `run-e2e-customer-papelera.js`.
La prueba `caja-abrir-cerrar` cierra y abre la caja compartida de la demo de verdad, así que va la última y deja una caja cerrada más en la demo (no se puede borrar).

## Relación con el `stable patch`

Hoy, al publicar, `npm run release` ejecuta `npm test` (las reglas sobre el código, unos segundos) y el hook de pre-push ejecuta además
las pruebas de Mesas. La batería no está conectada a la publicación: se lanza a mano (por ejemplo `npm run battery` antes de publicar,
o `npm run battery:full` antes de una versión importante).

## Comprobaciones informativas

Alguna comprobación se anota en el informe pero no cuenta como fallo cuando describe un hueco ya conocido y con solución. Hoy hay una: en la prueba «Caso real de Asador» (`run-two-tpv-edit-and-pay.js`), el escenario S3 (dos cajeros editando el mismo pedido a la vez con el guardado ENTERO antiguo). Ahí el guardado de un TPV puede pisar al del otro de forma intermitente (mismo ritmo en 0.2.62 y 0.2.63: unas 3 de cada 8 ejecuciones). El escenario S4 repite el mismo conflicto con el guardado POR PARTES y sí es obligatorio: converge siempre y se suman las dos ediciones. Cuando el guardado por partes llegue a todos los clientes, S3 se puede retirar.
