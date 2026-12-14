# 1. Cosas "estáticas", desconectadas o con huecos en lo que ya existe

Este documento detalla los elementos del sistema que actualmente están fijos en código, tienen columnas en SQLite que la interfaz aún no aprovecha, o tienen flujos incompletos en las pantallas actuales.

---

## 1. Datos del negocio fijos (`business_settings` sin usar)

- **Qué pasa:** En la migración 1 (`src/database/migrations.ts`) existe la tabla `business_settings` con las columnas `business_name` (`'Mi ferretería'`) y `currency` (`'MXN'`), pero no se consulta ni se actualiza en ninguna parte de la aplicación.
- **Dónde se nota:**
  - En `src/screens/(tabs)/index.tsx` el encabezado muestra fijo el texto `FERREPOS · LOCAL` y el avatar `F`.
  - En `src/infrastructure/printing.ts` (`printSaleReceipt` y `printSalesDocument`) los tickets impresos tienen fijo `<h1>FERREPOS</h1>`.
  - En `src/screens/(tabs)/settings.tsx` solo se puede cambiar el tema (Sistema / Claro / Oscuro), pero no hay formulario para editar el nombre de la ferretería, RFC, teléfono, dirección ni mensaje al pie del ticket.

---

## 2. Tarjetas estáticas en el Inicio (`Dashboard`) y accesos por rol

- **Qué pasa:** En `src/screens/(tabs)/index.tsx`:
  - Las tarjetas de métricas **"Caja"** (`Abierta` / `Cerrada`) y **"Stock bajo"** (`Productos por revisar`) son únicamente informativas (`<View>`), por lo que tocarlas no lleva a `src/screens/(tabs)/cash.tsx` ni a `src/screens/inventory.tsx`.
  - En la lista de **Accesos rápidos**, el botón **"Respaldos"** (`href="/backup"`) aparece para todos los usuarios, incluyendo `cashier`, aunque en `App.tsx` la pestaña `backup` está oculta para cajeros.

---

## 3. Venta a granel / decimales bloqueada en el carrito y bug en unidad alterna

- **Cantidades fijas de 1 en 1 en el carrito:**
  - La base de datos (`REAL`) y la validación (`src/domain/productValidation.ts`) admiten hasta 3 decimales y unidades como `kg`, `metro` o `litro`.
  - Sin embargo, en `src/screens/(tabs)/sale.tsx` (`addProduct` y `changeQuantity`), el carrito solo permite sumar o restar de `1` en `1` mediante los botones `−` y `＋`, y la cantidad se muestra en un `<Text>` estático en vez de un `<TextInput>` editable.
  - Esto impide vender fracciones (`0.5 kg` de clavos, `2.5 m` de cable/manguera) o capturar rápido cantidades altas (`150` pijas) sin tocar `＋` 150 veces.
- **Bug en el cobro de unidad de venta alterna (cajas/paquetes):**
  - En `src/database/posRepository.ts` dentro de `completeSale`, el total del renglón se calcula como `const lineTotal = Math.round(live.price_cents * line.quantity);` usando el precio de la unidad base (`live.price_cents`) en lugar del precio de la unidad alterna (`line.unitPriceCents`), generando una discrepancia entre lo que muestra el carrito y lo que se guarda en `sale_items.line_total_cents`.

---

## 4. Escáner de cámara ausente en Ventas y Catálogo de Productos

- **Qué pasa:** El método nativo `native.scanBarcode()` ya existe en `src/native/platform.ts` y funciona en `src/screens/inventory-count.tsx`.
- **Dónde falta conectarlo:**
  - En **Nueva venta** (`src/screens/(tabs)/sale.tsx`): el buscador no tiene botón para escanear con la cámara y agregar el producto directamente al carrito.
  - En **Nuevo / Editar producto** (`components/ProductFormModal.tsx`): el campo `Código de barras` no tiene botón para abrir la cámara y capturar el código al dar de alta el artículo.

---

## 5. Catálogo inicial vacío en Ventas y listas sin buscador en Inventario y Compras

- **Catálogo en Nueva venta:** En `src/screens/(tabs)/sale.tsx`, el estado `products` inicia vacío (`[]`) y muestra `"Escribe para buscar en el catálogo"`, en lugar de listar los primeros productos activos al entrar a la pantalla.
- **Inventario y Compras sin filtro de búsqueda:** En `src/screens/inventory.tsx` y `src/screens/purchases.tsx` se cargan hasta 500 productos con `getActiveProductOptions(db)` y se renderizan todos directo en el `ScrollView` sin un `TextInput` para buscar por nombre, SKU o código de barras.
- **Renglones de orden de compra sin opción de eliminar:** En `src/screens/purchases.tsx`, una vez que tocas un producto para agregarlo a la compra pendiente (`lines`), no hay botón para quitar ese renglón si te equivocaste de producto.

---

## 6. Cotizaciones y Apartados desconectados de la cartera de Clientes

- **Botones duplicados en modal:** En `src/screens/(tabs)/sale.tsx`, tanto el botón **"Cotizar"** como **"Apartar"** abren el mismo `DocumentModal`, obligando al usuario a elegir de nuevo dentro del modal qué tipo de documento desea guardar.
- **Sin vínculo con clientes registrados ni notas:** `saveSalesDocument` en `src/database/posRepository.ts` acepta `customerId` y `note`, pero `SaleScreen` siempre invoca `saveSalesDocument(..., documentName, null, user?.name)` pasando `customerId = null` y sin campo para capturar notas u observaciones.
- **Sin indicador de documento cargado:** Cuando cargas una cotización o apartado al carrito con `resumeDocument`, no se muestra un aviso claro en el carrito indicando qué documento está activo ni un botón para descargar el documento sin vaciar todo manualmente.

---

## 7. Campos de Proveedores y Clientes en SQLite que la UI no utiliza

- **Proveedores sin teléfono, correo ni edición:**
  - La tabla `suppliers` (`src/database/migrations.ts`) tiene `phone` y `email`, y `createSupplier` (`src/database/businessRepository.ts`) los recibe por parámetro.
  - En `src/screens/purchases.tsx` solo existe un campo para el nombre y se llama `createSupplier(db, supplierName, '', '')`. Tampoco existe forma de editar los datos de un proveedor existente.
- **Estado activo/inactivo de clientes sin control en UI:**
  - La tabla `customers` tiene la columna `is_active`, pero en `src/screens/customers.tsx` no hay botón para desactivar o reactivar un cliente.
