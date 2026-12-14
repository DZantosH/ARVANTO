# Correcciones de la auditoría de elementos estáticos y flujos incompletos

## Cambios

1. **Negocio:** formulario en Ajustes para administradores y encargados; guarda nombre, RFC, teléfono, dirección y pie de ticket. Inicio y documentos impresos consultan los datos guardados. Se mantiene MXN como moneda de operación.
2. **Inicio:** acceso desde Caja e Inventario según el rol; Respaldos no aparece para cajeros.
3. **Ventas:** el importe de cada partida usa el precio de su unidad de venta. Tocar la cantidad abre un editor con hasta tres decimales; cero elimina la partida. Se considera el consumo conjunto de unidades base y alternas del mismo producto.
4. **Cámara:** captura de códigos en alta/edición de productos y búsqueda exacta del producto para agregarlo en Ventas. La cancelación del escáner no modifica el formulario ni el carrito.
5. **Catálogos:** Ventas carga productos al entrar. Inventario y Compras permiten buscar por nombre, SKU o código y recorrer páginas de 50 productos. Compras permite quitar partidas antes de guardar.
6. **Documentos:** Cotizar y Apartar abren el formulario correspondiente; permiten buscar un cliente activo y capturar notas. Se conservan al cargar/imprimir. El carrito identifica el documento activo y permite quitarlo y vaciar. Vaciar o eliminar la última partida elimina la asociación; el documento original sigue abierto y sus reservas permanecen hasta cobrarlo o cancelarlo. El cobro distingue las reservas propias de las de otros apartados. Se impide guardar duplicados desde un documento cargado y cobrar cotizaciones vencidas.
7. **Proveedores y clientes:** alta y edición de nombre, teléfono y correo del proveedor, con bitácora. Administradores y encargados pueden desactivar/reactivar clientes; se conservan historial, saldo y capacidad de recibir abonos. Un cliente inactivo no puede asociarse a nuevas ventas o documentos.

## Actualización de la base

La migración 11 agrega los campos del negocio y corrige `sale_items.line_total_cents` cuando difiere de la cantidad por el precio unitario original. No modifica pagos ni totales de cabecera. Si hay correcciones, deja una entrada en la bitácora. Se ejecuta al abrir la aplicación actualizada.

## Comprobaciones realizadas

- `npm run lint`: sin errores.
- `npm run typecheck`: sin errores.
- Pendiente comprobar en un teléfono la cámara, teclado, navegación e impresión física con la nueva versión instalada.
