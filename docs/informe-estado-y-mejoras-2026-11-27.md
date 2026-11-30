# TPV Recipok: dónde falla más y qué mejorar (27-nov-2026)

Informe hecho con datos reales de las últimas dos semanas (13 a 27 de noviembre, 10 clientes reales, 17.765 eventos del servidor) y con el historial del código (416 commits en 60 días). Las cifras salen del registro de auditoría del servidor y de git; donde no hay dato lo digo.

## 1. Qué dicen los datos

**Lo bueno:** en dos semanas no ha llegado ni un error de JavaScript no capturado (el TPV los reporta), solo 12 avisos de problemas al cobrar en total (9 de ellos de un mismo cliente, Asador) y 0 inicios de sesión bloqueados a clientes reales. El grueso de lo que se registra es actividad normal y actualizaciones.

**Lo que más se repite (de mayor a menor impacto):**

| # | Problema | Datos | Quién |
|---|---|---|---|
| 1 | **Instalar actualizaciones falla en algunos equipos** | 25 «actualización no aplicada» en 4 clientes, 8 fallos del vigilante, 4 en que se rindió | Sabor (Windows 11 con Control de aplicaciones), otros 3 |
| 2 | **Crear la factura tarda mucho** | 96 avisos de «crear la factura tardó mucho» en 2 semanas | Asador (FacturaScripts lento) |
| 3 | **Error 400 al actualizar la caja** (`tpvcajas`) tras cobrar | 8 errores de escritura + 5 «seguimiento del cobro incompleto» | Asador; los totales de caja pueden no actualizarse |
| 4 | **Stock bloquea o descuadra la venta** | 9 ventas sin candado de stock, 3 cobros rechazados por «sin stock», 5 aparcados cancelados por stock | Asador |
| 5 | **Mucha carga de guardado en un cliente** | Lumi: 5.163 guardados de aparcados en 14 días, casi 6 veces más que Asador | Lumi (relacionado con su lentitud) |
| 6 | **Avisos de «varios TPV activos»** | 71 en Los Argentinos (tienen 2 TPV reales) | ya mejorado en la 0.2.75 |
| 7 | **Ruido en el registro** | ~1.900 eventos `update-gate-*` en 14 días | todos; ya cubierto por la purga mensual (45 días) |

**Dónde se ha tocado más el código (60 días):** Mesas (123 commits), cobro y facturas (104), avisos (69), actualización e instalación (67), stock (43), impresión y cajón (38), sincronización (32). Esas son las zonas frágiles.

**Límites de este informe:** el registro no recoge todo (p. ej. no sabemos cuántas veces un cajero espera más de 3 s). Son 10 clientes y dos semanas. Un cliente (Asador) concentra casi todos los fallos de cobro.

## 2. Riesgos de fondo (no son bugs, son lo que los produce)

- **Un solo archivo enorme:** `renderer.js` tiene ~70.000 líneas y ~1.800 funciones. Cada arreglo exige leer mucho y es fácil romper otra cosa; la mitad de los bugs de esta semana vinieron de efectos cruzados.
- **La sincronización de pedidos tiene tres caminos** (guardado entero, guardado por partes y «copia remota preferida») que a veces discrepan y producen avisos o desfases falsos. Esta semana arreglamos dos casos; el diseño sigue siendo delicado.
- **Dos escritores del mismo plano de mesas** (pantalla principal y plano) que chocan entre sí con un solo TPV (~10 % de los guardados del plano en Lumi dan conflicto 412).
- **Las pruebas son buenas pero lentas y manuales:** la batería tarda ~8 min, abre ventanas, depende de la tienda de pruebas y la lanzo yo a mano.
- **Instalador sin firmar:** causa raíz de los fallos de instalación en Windows 11.

## 3. Propuestas, ordenadas

### Alto impacto, poco esfuerzo
1. **Fusionar en vez de descartar cuando el guardado del plano da conflicto (412).** Hoy el cambio local se pierde y se adopta el del servidor. Con fusión por mesa se evita perder estados de mesa y se reducen los conflictos.
2. **Investigar el error 400 de `tpvcajas`.** Es el único fallo de cobro que toca a los totales de caja. Ver el texto completo del error, si es bloqueo de base de datos, y reintentar con espera en vez de dejar el seguimiento incompleto.
3. ~~Retención del registro de auditoría~~ **Ya existe** (desplegada el 19-nov): purga mensual el día 1 a las 03:30 con copia completa previa; ruido técnico 45 días, mantenimiento 90, pedidos aparcados 180, y los eventos de errores e instalación no se borran nunca. Comprobado el 27-nov: la tabla pesa 35 MB (110.000 filas en 3,5 meses) y la simulación dice que la próxima purga borraría ~2.400 filas (244 KB). No hace falta tocar nada; solo cabría añadir `power-resume` y los avisos de «acceso» a la lista de ruido (ganancia ~1 MB).
4. **Panel de salud para ti:** convertir mi comprobación diaria en una página (o aviso al móvil) con semáforo por cliente: versión, último latido, errores del día. Hoy me lo pides tú o sale en mi informe.

### Alto impacto, requiere decisión o más trabajo
5. **Firmar el instalador** (Azure Artifact Signing o certificado OV en la nube). Cierra el problema de Windows 11 y de futuros clientes. Necesita titular y dinero.
6. **Cobro más ágil cuando FacturaScripts va lento:** hoy se espera a crear la factura. Opciones: mostrar progreso claro («creando factura…»), o confirmar el cobro y terminar la factura en segundo plano con cola (como ya se hace sin conexión). Hay que medir primero si el problema es de FacturaScripts (plugin, logs) o de las peticiones.
7. **Menos escrituras de aparcados:** agrupar autoguardados y mandar solo diferencias (ya hay guardado por partes). Es lo que más reduciría la carga de Lumi si sigue lenta tras la 0.2.75.
8. **Cobrar con stock insuficiente de forma guiada:** hoy el cobro falla con «probablemente uno de los productos se quedó sin stock». Mejor decir cuál producto y ofrecer cobrar igualmente, como hacen otros TPV.

### Producto: cosas que podríamos añadir
9. **Informe del día/semana en pantalla** (ventas, formas de pago, top productos, comparación con ayer). Muchos TPV lo traen y es lo que miran los dueños.
10. **Programa de puntos («méritos»)**, la idea de tu jefe (esquema ya guardado).
11. **Propinas** al cobrar con tarjeta (línea separada).
12. **Reservas con aviso** y aviso de «mesa lleva mucho tiempo sin pedir» en el plano.
13. **Pantalla de cliente** con más contenido (total, pago, publicidad).
14. **Versión básica del TPV** (petición de tu jefe), cuando diga qué entra.

### Calidad y mantenimiento
15. **Batería nocturna automática** contra la tienda de pruebas con informe por correo. Detectaría regresiones antes que los clientes.
16. **Trocear `renderer.js` poco a poco:** empezar por piezas puras y bien probadas (precios, comparación de pedidos, sincronización) y sacarlas a módulos con pruebas. No urgente, pero reduce el riesgo de cada cambio.
17. **Un solo escritor para el plano de mesas** (que el iframe pida guardar al TPV principal). Elimina de raíz los conflictos consigo mismo.

## 4. Mi recomendación de orden

1. **Ahora, sin depender de nadie:** 2 (error 400 de caja, hecho el 27-nov) y 1 (fusionar en 412). La retención (3) ya existía.
2. **Cuando haya hueco y datos:** 7 (carga de Lumi tras mirar la 0.2.75) y 8 (stock guiado).
3. **Con decisión tuya o de tu jefe:** 5 (firma), 6 (cobro con FS lento), 9 y 10 (informe y puntos).
4. **Continuo:** 15 y 17.

---

# Parte 2: funciones NUEVAS pensadas para tiendas de producto (pastelerías y similares)

**Cómo leer esto.** La parte 1 salía de datos reales; **esta parte es opinión mía**, basada en lo que ya hace el TPV (comprobado en el código y el manual) y en comparativas comerciales de software para panadería y pastelería (páginas de fabricantes, que venden sus productos: conviene tomarlas con cautela). **No he hablado con ningún cliente**, así que el valor real hay que contrastarlo con 2 o 3 dueños de tienda antes de construir nada.

**Contexto:** los clientes principales son tiendas de venta de comida y producto; solo Lumi usa Modo Mesas.

## Lo que ya tiene el TPV (para no repetirlo)
Báscula conectada y venta por peso, lector de códigos de barras, encargos con pago a cuenta y fecha de recogida, ofertas y packs, tarifas y descuentos, stock con stock derivado («medio» o «cuarto» de otro producto), stock por almacén (varias tiendas), alérgenos por producto, añadidos, devoluciones, factura por correo, pantalla de cliente, modo kiosco, caja con entradas y salidas, informe intermedio de caja, trabajo sin conexión con cola, varios terminales.

## Lo que NO tiene (verificado) y podría añadirse

| # | Idea | Qué problema resuelve | Esfuerzo | Notas |
|---|---|---|---|---|
| 1 | **Resumen del día por correo (o móvil) al cerrar la caja**: ventas, ticket medio, devoluciones, por forma de pago y por familia | El dueño no está en la tienda y hoy no ve nada hasta pasarse | Pequeño | Reutiliza el envío de correo de facturas y los datos del cierre |
| 2 | **Rebaja de última hora**: programar «a las 18:00 la familia Tartas al -30 %» o un botón «aplicar rebaja fin de día» | Menos producto fresco tirado | Pequeño-medio | Se apoya en las tarifas que ya existen |
| 3 | **Mermas de verdad**: botón «Merma» con motivo (caducado, roto, regalo, muestra) que descuenta stock sin factura | **Hoy los clientes usan un cliente «Mermas» con tarifa del 100 %**, lo que deja facturas de 0 € que ensucian la numeración y la contabilidad (se ve en los comentarios del código de varios arreglos) | Medio | **A verificar:** si la API de FacturaScripts permite regularizar stock sin factura |
| 4 | **Informe de ventas en pantalla**: hoy / ayer / semana, por familia, producto y hora, con comparación | Hoy solo hay el informe de cierre de caja | Medio | Con muchos tickets hay que cuidar que no sea lento |
| 5 | **Hoja de obrador**: suma de los productos de los encargos por día de recogida (qué hay que producir mañana) | Hoy la lista impresa va encargo por encargo | Pequeño-medio | Parte de los datos de Encargos |
| 6 | **Monedero del cliente**: puntos («méritos» de tu jefe) y **tarjetas regalo / vales** con el mismo libro de apuntes | Fidelización y venta de vales, algo que ofrecen casi todos los TPV de este sector | Grande | Esquema ya guardado; empezar por una tienda piloto |
| 7 | **Etiquetas imprimibles** con precio, ingredientes y alérgenos | Cumplir la normativa de alérgenos en obrador sin hacerlo a mano | Medio | Depende de la impresora de etiquetas de cada tienda |
| 8 | **Caducidad / «producido hoy»** con aviso de lo que caduca | Control del producto fresco | Medio-grande | Probablemente solo útil si lo piden |
| 9 | **Traspasos de stock entre tiendas** desde el TPV | Clientes con varias tiendas | Medio | **A verificar:** si FacturaScripts lo permite por API |
| 10 | **Cuenta de cliente empresa** (albarán y factura mensual agrupada, p. ej. cafeterías que compran a la pastelería) | Venta a profesionales | Grande | Dudo que sea frecuente: preguntar |
| 11 | **Pedidos por enlace o WhatsApp que entran como encargos** | Menos llamadas | Grande | Asador ya tiene un caso de pedidos web desde WordPress |

## Mi orden recomendado
1. **Resumen por correo (1)** y **hoja de obrador (5)**: poco esfuerzo, se notan pronto y no tocan el cobro.
2. **Rebaja de última hora (2)** y **mermas de verdad (3)**: el 3 quita un parche feo que ya usan los clientes.
3. **Informe en pantalla (4)**.
4. **Monedero (6)** cuando tu jefe lo concrete.

## Fuentes consultadas (comparativas comerciales; contrastar antes de decidir)
- [Odoo para panaderías](https://www.odoo.com/es_ES/industries/bakery) y [para pastelerías](https://www.odoo.com/es_ES/industries/cake-store-features)
- [SumUp para pastelería y panadería](https://www.sumup.com/es-us/pos/dessert-and-bakery/)
- [Square para panaderías](https://squareup.com/es/es/solutions/bakery)
- [Comparativa de software TPV para panaderías (2026)](https://hackceleration.com/es/labs/mejor/software-tpv-panaderias)
- [Mejores sistemas POS para panaderías](https://theretailexec.com/es/tools/mejores-sistemas-pos-panaderia/)
