# 2. ¿Qué funciones le faltan para ser un POS de Ferretería al 100%?

Este documento reúne las funcionalidades operativas y comerciales que hacen falta para que **ARVANTO / FerrePOS** cubra al 100% las necesidades reales de mostrador, almacén y administración de una ferretería.

---

## 1. Catálogo ferretero: Pasillo/Anaquel, Categorías y Marcas

En una ferretería se manejan miles de piezas parecidas (tornillería, conexiones de PVC/cobre, material eléctrico, abrasivos, herramientas). Hoy el producto solo tiene nombre, SKU, código de barras y descripción.

- **Ubicación física en tienda/bodega:** Campo para indicar pasillo, anaquel, estante o gaveta (ej. `Pasillo 3 · Gaveta B-12`) visible tanto en el catálogo como en la pantalla de venta para que el mostrador encuentre rápido la pieza.
- **Categorías / Departamentos y Marcas:** Clasificación por departamento (Plomería, Eléctrico, Tornillería, Construcción, Pinturas, Herramientas) y marca (Truper, Urrea, Rotoplas, etc.), con filtros rápidos en `Productos`, `Venta` y `Reportes`.
- **Múltiples unidades o presentaciones de venta:** Además de una sola unidad alterna (`sale_unit_name`), permitir manejar equivalencias comunes (ej. pieza, bolsa de 100, caja, rollo, metro, kilo).

---

## 2. Operación ágil de mostrador en Punto de Venta (`SaleScreen`)

- **Captura directa de cantidades y granel:**
  - Permitir tocar la cantidad en el carrito para escribir directamente números altos (`150` pijas) o decimales (`0.750` kg de clavo, `4.5` m de manguera).
  - Calculadora por importe en productos a granel (ej. el cliente pide "$30 pesos de clavo de 2 pulgadas" y el sistema calcula automáticamente la fracción de kilo).
- **Precios de mayoreo / Maestro de obra y descuento por partida:**
  - Manejo de listas o niveles de precio (Público, Medio mayoreo / Contratista, Mayoreo) o posibilidad de aplicar un descuento / precio especial a un renglón específico del carrito (con permiso según rol).
- **Venta de producto libre / concepto rápido:**
  - Botón para agregar un cargo o artículo no catalogado al vuelo (ej. `"Tornillería varia"`, `"Corte de tubo"`, `"Flete a domicilio"`).

---

## 3. Apartados con Anticipo y Seguimiento

- **Cobro de anticipo al apartar:**
  - Actualmente un apartado (`layaway` en `sales_documents`) reserva el inventario pero no registra dinero en caja. En ferretería un apartado requiere dejar un anticipo (efectivo, tarjeta o transferencia) que entre al turno de caja actual.
- **Abonos a apartados y liquidación:**
  - Permitir que el cliente haga abonos parciales a su apartado y que al liquidar solo se cobre el saldo restante, liberando y descontando el inventario reservado.

---

## 4. Historial de Cortes de Caja e Impresión de Comprobantes

- **Historial de cortes de caja (Arqueos / Tirilla Z):**
  - En `src/screens/(tabs)/cash.tsx` solo se puede ver el turno abierto actual. Falta una vista para consultar cortes de caja anteriores (quién abrió, quién cerró, fondo inicial, cobros por método, entradas/salidas, efectivo esperado vs. contado y faltante/sobrante).
- **Impresión de ticket de corte de caja:**
  - Generar e imprimir el comprobante térmico de 80mm al cerrar el turno de caja o al reimprimir un corte histórico.
- **Impresión de comprobantes de abono y estados de cuenta (Clientes):**
  - En `src/screens/customers.tsx`, al registrar un abono de cliente (`addCreditPayment`), permitir imprimir el recibo con saldo anterior, monto abonado y nuevo saldo pendiente, o compartir su estado de cuenta en PDF por WhatsApp.

---

## 5. Actualización Masiva de Precios y Exportación de Catálogo

- **Actualizar productos existentes al importar Excel:**
  - En `components/ProductImportModal.tsx`, la importación actual rechaza cualquier SKU o código de barras que ya exista en la base de datos. En el ramo ferretero los proveedores actualizan listas de costos constantemente; hace falta un modo **"Actualizar existentes por SKU / Código de barras"** para poner al día costos y precios de venta sin duplicar productos.
- **Actualización de precios por porcentaje o categoría/proveedor:**
  - Herramienta para subir precios o recalcular margen sobre costo cuando sube un insumo (ej. acero, cobre o PVC).
- **Exportar catálogo e inventario a Excel:**
  - Poder exportar la lista completa de productos con existencias, costos y precios actuales desde `Productos` o `Inventario`.

---

## 6. Compras, Gastos y Reportes Operativos

- **Cancelación y edición de órdenes de compra:**
  - Permitir cancelar una orden de compra en estado `pending` si fue capturada por error en `src/screens/purchases.tsx`.
- **Actualización opcional de precio de venta al recibir mercancía:**
  - Cuando entra una recepción de compra (`receivePurchaseItems`) con un costo unitario mayor al anterior, avisar si el margen bajó o permitir actualizar el precio de venta del producto en ese momento.
- **Reportes de productos más vendidos y utilidad por producto/categoría:**
  - En `src/screens/reports.tsx`, agregar un ranking de los productos con mayor rotación, productos sin movimiento (hueso) y desglose de ventas por método de pago en el periodo.
