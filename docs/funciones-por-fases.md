# Entrega de funciones por fases — ARVANTO 1.3.0

Las seis fases están incluidas en una sola entrega de Android. La navegación conserva cuatro pestañas; las herramientas nuevas viven en sus módulos correspondientes.

## 1. Caja y comprobantes

- Caja muestra cortes anteriores con paginación y su detalle: apertura/cierre, responsables, cobros por método, entradas/salidas, arqueo y diferencias.
- Al cerrar se ofrece el servicio de impresión de Android para un ticket de 80 mm. Se puede reimprimir desde el historial.
- Los cortes nuevos guardan una fotografía del desglose en la misma transacción de cierre. Los anteriores reconstruyen el desglose y conservan los importes originales del arqueo.
- Clientes permite imprimir abonos nuevos e históricos y compartir el estado de cuenta completo en PDF mediante las aplicaciones instaladas, incluido WhatsApp cuando esté disponible.
- Los abonos nuevos guardan saldo anterior y posterior. Los antiguos se identifican sin inventar saldos históricos.

## 2. Catálogo ferretero

- Categoría/departamento, marca, ubicación y proveedor habitual en el formulario del producto.
- Filtros de categoría/marca en Productos, Ventas y detalle operativo de Reportes; ubicación visible al consultar/vender.
- Presentaciones adicionales con nombre, equivalencia y precio propios, además de la conversión anterior. El inventario se descuenta en unidades base.
- Las presentaciones con apartados abiertos no se modifican hasta liquidarlos o cancelarlos.

## 3. Precios e importaciones

- Importación con modos separados: productos nuevos o actualización de existentes por SKU/código de barras.
- Actualización modifica costo/precio; conserva existencias, nombres y presentaciones. Si falta la columna de costo, conserva el costo anterior.
- Vista previa antes de confirmar, detección de identificadores contradictorios/duplicados y rechazo si el catálogo cambió desde la revisión.
- Herramienta de precios por categoría/proveedor habitual: incremento sobre precio o margen sobre venta, con vista previa y bitácora por producto.
- Exportación completa a Excel del catálogo, inventario y presentaciones.
- Los precios fijos de presentaciones se revisan por separado; no se recalculan silenciosamente al cambiar el precio base.

## 4. Apartados

- Anticipo opcional al crear, abonos posteriores, historial y saldo restante.
- Los anticipos entran a la caja del turno que los recibe. El cobro final registra solamente el saldo pendiente y aplica lo ya abonado; la venta conserva su total completo.
- Permite finalizar apartados totalmente pagados con saldo de cobro cero, entregando y descontando el inventario reservado.
- Cancelar registra el reembolso de anticipos y libera la reserva; exige caja abierta si recibió dinero y efectivo suficiente para devolver la parte en efectivo.
- La devolución bancaria/tarjeta se realiza físicamente en el banco/terminal; la app registra el movimiento.
- Impresión del estado del apartado y del anticipo aplicado en el ticket final.

## 5. Mostrador

- Cantidades directas y decimales, ya incorporadas anteriormente.
- Venta por importe: calcula cantidad con tres decimales hacia abajo y muestra el cobro resultante antes de aplicar.
- Precio especial o descuento porcentual por partida para administrador/encargado, con motivo y bitácora.
- Conceptos rápidos/servicios sin inventario. La mercancía con control de stock se registra en el catálogo.
- Los documentos guardados conservan el precio aprobado al convertirlos, sin alterar las equivalencias de inventario.

## 6. Compras, gastos y reportes

- Editar referencia y partidas o cancelar órdenes pendientes sin recepciones ni abonos. Las canceladas conservan historial y se excluyen de cuentas por pagar/reportes de compras.
- Recepción muestra advertencia de costo mayor y el margen con el precio actual; permite capturar un nuevo precio expresamente para las partidas recibidas.
- Retiros con categoría se registran como gastos de efectivo; el motivo admite la referencia del comprobante.
- Detalle operativo por periodo: rotación, ingresos sin impuestos y utilidad bruta por producto/categoría, productos con existencias sin ventas y cobros por método.
- Cobros separa ventas, abonos de crédito, anticipos y reembolsos para evitar confundir cobro con ingreso por venta.
- El detalle operativo exporta todas sus filas a PDF/Excel; en pantalla se limitan los rankings a 20 filas. Clasificaciones e inventario corresponden al catálogo actual.

## Actualización y comprobaciones

- Migración 12: agrega las estructuras sin borrar ventas ni reiniciar la base.
- Se mantiene el identificador Android y la firma de desarrollo existente para actualizar el teléfono conservando los datos.
- Lint y TypeScript sin errores. Compilación release correcta; APK 1.3.0 (versionCode 5) instalada como actualización en el teléfono conectado e inicio de actividad confirmado.
- No se ejecutó una batería completa de operaciones de negocio durante esta entrega; queda pendiente comprobar los flujos nuevos con datos de prueba y la impresión física.
- La impresión física depende del servicio y la impresora configurados en el teléfono.
