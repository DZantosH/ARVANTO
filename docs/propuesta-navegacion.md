# Propuesta de Rediseño de Navegación y Perfil

Este documento describe cómo simplificar la navegación de **ARVANTO / FerrePOS** para eliminar botones duplicados entre pantallas, descongestionar la barra inferior y agrupar las opciones administrativas dentro del perfil/ajustes.

---

## Problema actual

1. **Barra inferior saturada (6 pestañas en `App.tsx`):**
   - Actualmente muestra `Inicio`, `Productos`, `Venta`, `Caja`, `Respaldo` y `Ajustes`. En pantallas móviles, 6 pestañas reducen el área táctil y mezclan tareas de mostrador (vender, cobrar) con tareas de configuración o mantenimiento (respaldos, tema).
2. **Botones duplicados en `Inicio` (`src/screens/(tabs)/index.tsx`):**
   - La sección **"Accesos rápidos"** repite `Nueva venta`, `Productos`, `Corte de caja` y `Respaldos`, los cuales ya están presentes en la barra de navegación inferior.
3. **Elementos estáticos que podrían ser puntos de navegación:**
   - El avatar superior derecho (`F`) en `DashboardScreen` no tiene acción al tocarlo.
   - Las tarjetas de métricas (`Caja` y `Stock bajo`) en `DashboardScreen` son estáticas y no navegan a sus pantallas correspondientes.

---

## Solución propuesta

### 1. Reducir la barra inferior (`Bottom Tabs`) de 6 a 4 pestañas operativas

En `App.tsx`, conservar en el `BottomTabNavigator` únicamente las 4 pantallas de uso continuo en mostrador:

| Orden | Pestaña | Ruta | Propósito |
| :--- | :--- | :--- | :--- |
| 1 | **Inicio** (`⌂`) | `index` | Resumen del día, estado operativo y acceso a módulos secundarios. |
| 2 | **Venta** (`＋`) | `sale` | Punto de venta rápido, carrito, cotizaciones y apartados. |
| 3 | **Productos** (`▦`) | `products` | Consulta rápida de precios, existencias y catálogo. |
| 4 | **Caja** (`◷`) | `cash` | Apertura de turno, entradas/salidas de efectivo y corte de caja. |

- Se retiran **Respaldo** (`backup`) y **Ajustes** (`settings`) de la barra inferior y se registran como pantallas del `Stack.Navigator` principal.

---

### 2. Convertir el Avatar superior en el acceso a **Perfil y Ajustes**

En `src/screens/(tabs)/index.tsx`:

- Mostrar la inicial real del usuario autenticado (`user?.name`) en el avatar superior derecho en lugar de la letra `F` fija.
- Hacer que al tocar el avatar se navegue a la pantalla de **Perfil y Ajustes** (`settings`).
- Dentro de `src/screens/(tabs)/settings.tsx`, concentrar todo lo administrativo y de cuenta según el rol del usuario:
  - **Mi cuenta y sesión:** Nombre del usuario, rol (`Administrador`, `Encargado`, `Cajero`) y botón **Cerrar sesión**.
  - **Datos del negocio:** Configuración de nombre de la ferretería, teléfono, dirección y texto del ticket (conectado a `business_settings`).
  - **Respaldos locales:** Botón para abrir `src/screens/(tabs)/backup.tsx` (visible para `admin` y `manager`).
  - **Usuarios y seguridad:** Accesos a `src/screens/users.tsx` y `src/screens/audit.tsx` (visible para `admin`).
  - **Apariencia:** Selector de tema (`Sistema`, `Claro`, `Oscuro`).

---

### 3. Limpiar la pantalla de **Inicio** (`DashboardScreen`) para no repetir botones

En `src/screens/(tabs)/index.tsx`:

- **Tarjetas de métricas interactivas:**
  - Tocar la tarjeta **Caja (`Abierta` / `Cerrada`)** lleva directamente a `Caja` (`/cash`).
  - Tocar la tarjeta **Stock bajo** lleva directamente a `Inventario` (`/inventory`) para revisar alertas de reabastecimiento.
- **Sección de Módulos sin duplicados:**
  - Eliminar de la lista `Nueva venta`, `Productos`, `Corte de caja` y `Respaldos` (ya accesibles desde la barra inferior o desde el perfil).
  - Dejar únicamente los módulos que **no** están en la barra inferior:
    1. **Clientes y crédito** (`/customers`) — Visible para todos los roles.
    2. **Inventario y conteo físico** (`/inventory`) — Visible para `admin` y `manager`.
    3. **Compras y proveedores** (`/purchases`) — Visible para `admin` y `manager`.
    4. **Reportes** (`/reports`) — Visible para `admin` y `manager`.
