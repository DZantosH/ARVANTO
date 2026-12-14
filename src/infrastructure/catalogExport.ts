import * as XLSX from 'xlsx';
import type { SQLiteDatabase } from '@/src/native/database';
import { File,Paths,shareAsync } from '@/src/native/platform';
export async function exportCatalog(db:SQLiteDatabase){
 const rows=await db.getAllAsync<Record<string,string|number|null>>(`SELECT p.sku Clave,p.barcode 'Código de barras',p.name Nombre,p.description Descripción,p.category Categoría,p.brand Marca,p.location Ubicación,s.name Proveedor,p.unit_name Unidad,p.stock_quantity Existencia,p.minimum_stock 'Stock mínimo',p.cost_cents/100.0 Costo,p.price_cents/100.0 Precio,p.is_active Activo FROM products p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.is_quick=0 ORDER BY p.name COLLATE NOCASE`);
 // Excel values are emitted as strings/numbers, never as formulas from product data.
 const units=await db.getAllAsync<Record<string,string|number|null>>(`SELECT p.sku Clave,p.name Producto,p.sale_unit_name Presentación,p.sale_unit_factor Equivalencia,COALESCE(p.sale_unit_price_cents,ROUND(p.price_cents*p.sale_unit_factor))/100.0 Precio FROM products p WHERE p.sale_unit_name<>'' AND p.is_quick=0 UNION ALL SELECT p.sku,p.name,u.name,u.factor,u.price_cents/100.0 FROM product_units u JOIN products p ON p.id=u.product_id WHERE p.is_quick=0`);
 const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(rows),'Catálogo');XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(units),'Presentaciones');const bytes=XLSX.write(book,{bookType:'xlsx',type:'array'}) as ArrayBuffer;const file=new File(Paths.cache,`Arvanto-catalogo-${Date.now()}.xlsx`);await file.write(new Uint8Array(bytes));await shareAsync(file.uri,{mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',dialogTitle:'Compartir catálogo e inventario'});
}
