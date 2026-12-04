# Prueba del cajón automático (Cashlogy) en Confitería Ochoa

Guía para quien haga la prueba en el TPV donde está conectada la máquina (terminal 1, Los_Remedios). Dura unos 25 minutos. Es una prueba **con dinero real y con alguien mirando la máquina**: no se hace con clientes esperando.

Esta guía es para la versión **posterior a la 0.2.82**, que trae el cobro en un paso. En la 0.2.82 el cobro se hacía con un botón «Cashlogy» en la fila de efectivo, que ya no existe.

## Cómo se cobra ahora

- Con la máquina conectada, el botón «Cobrar» del carrito son dos botones: **«Efectivo»** y **«Tarjeta / otros»**.
- **«Efectivo»**: la máquina pide el total, el cliente paga, la máquina da el cambio y la venta se termina sola.
- **«Tarjeta / otros»**: abre la ventana de cobro de siempre. Se ponen los importes y se pulsa **«Confirmar Pago»**. Si hay algo en efectivo, la máquina cobra solo esa parte y el botón lo avisa («Cashlogy cobra 10,00 €»).
- «Confirmar Pago» está gris hasta que los importes puestos llegan al total.
- Mientras la máquina cobra, el botón se pone naranja («Esperando al Cashlogy…»). El cobro solo se cancela en la pantalla de la máquina.

## Antes de empezar

- El TPV está en la versión nueva (se ve en la ventana de Opciones o al arrancar).
- La caja está **abierta** y la máquina está encendida y conectada: en el carrito se ven los botones «Efectivo» y «Tarjeta / otros». Si solo se ve «Cobrar», ir a Opciones, Cajón automático, y pulsar «Reconectar».
- Hay unos euros en la máquina para poder dar cambio y entregar devoluciones.
- Quien lo haga tiene el **PIN de administrador**.
- Hay un producto barato (por ejemplo de 1 €) para vender. Apuntar el número de cada ticket de prueba.
- Con el PIN de administrador: Opciones, Cajón automático, activar **«Devoluciones por el cajón»**.

## Prueba 1: cobro rápido en efectivo (venta de 1 €)

1. Añadir el producto de 1 € y pulsar **«Efectivo»**.
2. Meter **1 €** en la máquina.

Debe pasar: la venta se termina sola, sin pulsar nada más. Anotar si sale algún aviso amarillo.

## Prueba 2: pagar de más (venta de 1 € con un billete de 5 €)

1. Mismo producto, **«Efectivo»**.
2. Meter un billete de **5 €**.

Debe pasar: la máquina devuelve **4 €** y la venta se termina sola. En el ticket consta **entregado 5 € y cambio 4 €**.

## Prueba 3: pago mixto (venta de 2 €: 1 € en efectivo y 1 € con tarjeta)

1. Añadir **2 unidades** del producto de 1 € y pulsar **«Tarjeta / otros»**.
2. Teclear **1** en la fila de efectivo. Pulsar «Máx» en la fila de tarjeta (pone el 1 € que falta).
3. Cobrar **1 €** en el datáfono.
4. Con la tarjeta ya cobrada, pulsar **«Confirmar Pago»**. El botón dice «Cashlogy cobra 1,00 €».
5. Meter **1 €** en la máquina.

Debe pasar: la máquina pide **1 €, no 2 €**. Al cobrarlo, la venta se termina sola y el ticket lleva las dos formas de pago.

## Prueba 4: cancelar en la máquina

1. Producto de 1 €, **«Efectivo»**.
2. Sin meter dinero, pulsar **CANCELAR en la pantalla de la máquina**.

Debe pasar: no se crea ninguna venta. La ventana de cobro queda abierta con un aviso y aparece el botón «Cobrar el efectivo a mano». Pulsar «Cancelar» para cerrar la ventana y vaciar el carrito.

## Prueba 5: devolver un ticket entero (el de la prueba 1)

1. **Tickets**, buscar la venta de 1 € y pulsar **↩**.
2. Marcar la línea. Abajo debe aparecer la casilla marcada **«Entregar con el Cashlogy ≈ 1,00 € en efectivo»**.
3. Pulsar **«Confirmar y entregar con Cashlogy»**.

Debe pasar: la máquina entrega exactamente **1,00 €**, el TPV dice **«Cashlogy: 1,00 € de 1,00 €»** y se crea la devolución (rectificativa).

## Prueba 6: devolver en dos veces el mismo ticket

1. Vender **2 unidades** del producto de 1 € (total 2 €) con **«Efectivo»**.
2. Devolver **1 unidad** con ↩ (la máquina entrega 1,00 €).
3. En el mismo ticket, devolver **la otra unidad** con ↩ (otra vez 1,00 €).

Debe pasar: las dos devoluciones funcionan y cada una entrega 1,00 €. Esto es lo que antes fallaba con «Documento no editable».

## Si algo no sale como dice esta guía

- **Si la máquina ya tiene el dinero y la venta no se ha creado**, no cobrar otra vez: apuntar la hora y el texto del aviso.
- **No repetir una devolución.** El TPV no reintenta solo; si la entrega queda a medias, deja un aviso con opciones («Lo entrego a mano», «Lo pagué a mano»). Elegir la que sea verdad.
- **Si la casilla «Entregar con el Cashlogy» no aparece**, apuntar qué texto sale en su lugar.
- **Si la máquina no entrega o entrega otro importe**, apuntar la hora y el texto exacto del aviso, o hacer una captura.
- Una devolución con la máquina desconectada **no pierde nada**: el TPV pregunta antes de crear nada y se puede cancelar o entregar a mano.

## Al terminar

- **Contar el efectivo de la máquina:** debe quedar igual que al empezar, más el 1 € en efectivo de la prueba 3 (esa venta no se devuelve).
- Apuntar los **números de los tickets de prueba** y sus devoluciones. Quedan en la contabilidad de Ochoa como ventas y devoluciones.
- Mandarnos: qué pruebas salieron bien, cuáles no, y los textos o capturas de cualquier aviso raro.
- Dejar la opción «Devoluciones por el cajón» **encendida o apagada** según lo que decidamos juntos después de ver el resultado.

## Lo que mirará Sergi desde su lado

Mientras se hace la prueba se mirarán, solo en lectura, los eventos `cashlogy-*` del terminal 1 en el servidor (cobros, confirmación automática, entregas, avisos de nivel) para cruzarlos con las horas anotadas.
