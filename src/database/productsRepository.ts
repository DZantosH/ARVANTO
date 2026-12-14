import { saveProductExtras, type ProductUnit } from './operationsRepository';
import * as Crypto from '@/src/native/platform';
import type { SQLiteDatabase } from '@/src/native/database';
import { recordAuditEvent } from './auditRepository';

export type Product = {
  id: string;
  sku: string | null;
  barcode: string | null;
  name: string;
  description: string;
  category: string; brand: string; location: string; supplier_id: string | null;
  cost_cents: number;
  price_cents: number;
  stock_quantity: number;
  minimum_stock: number;
  unit_name: string;
  sale_unit_name: string;
  sale_unit_factor: number;
  sale_unit_price_cents: number | null;
  is_active: number;
  created_at: string;
  updated_at: string;
};

export type ProductInput = {
  category?: string; brand?: string; location?: string; supplierId?: string | null; extraUnits?: ProductUnit[];
  sku: string | null;
  barcode: string | null;
  name: string;
  description: string;
  costCents: number;
  priceCents: number;
  minimumStock: number;
  unitName: string;
  saleUnitName: string;
  saleUnitFactor: number;
  saleUnitPriceCents: number | null;
  openingStock?: number;
  updateCost?: boolean;
};

export type ProductStatusFilter = 'active' | 'inactive' | 'all';

export type ProductPage = {
  items: Product[];
  total: number;
};

const PAGE_SIZE = 40;

export async function searchProducts(
  db: SQLiteDatabase,
  search: string,
  status: ProductStatusFilter,
  offset = 0,
  category = '', brand = '',
): Promise<ProductPage> {
  const conditions: string[] = ['is_quick=0'];
  const parameters: (string | number)[] = [];

  if (status !== 'all') {
    conditions.push('is_active = ?');
    parameters.push(status === 'active' ? 1 : 0);
  }

  const trimmedSearch = search.trim();
  if (trimmedSearch) {
    conditions.push("(name LIKE ? ESCAPE '!' OR COALESCE(sku, '') LIKE ? ESCAPE '!' OR COALESCE(barcode, '') LIKE ? ESCAPE '!' OR description LIKE ? ESCAPE '!')");
    const escaped = `%${trimmedSearch.replace(/[!%_]/g, '!$&')}%`;
    parameters.push(escaped, escaped, escaped, escaped);
  }

  if (category) { conditions.push('category=?'); parameters.push(category); }
  if (brand) { conditions.push('brand=?'); parameters.push(brand); }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const count = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(*) AS total FROM products ${where}`,
    ...parameters,
  );
  const items = await db.getAllAsync<Product>(
    `SELECT category,brand,location,supplier_id,id, sku, barcode, name, description, cost_cents, price_cents, stock_quantity, minimum_stock, unit_name, sale_unit_name, sale_unit_factor, sale_unit_price_cents, is_active, created_at, updated_at
     FROM products ${where}
     ORDER BY is_active DESC, name COLLATE NOCASE ASC
     LIMIT ? OFFSET ?`,
    ...parameters,
    PAGE_SIZE,
    offset,
  );

  return { items, total: count?.total ?? 0 };
}

export async function createProduct(db: SQLiteDatabase, input: ProductInput, createdBy = 'Administrador', actorId?: string): Promise<string> {
  const id = Crypto.randomUUID();
  const openingStock = input.openingStock ?? 0;
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.runAsync(
      `INSERT INTO products (id, sku, barcode, name, description, cost_cents, price_cents, stock_quantity, minimum_stock, unit_name, sale_unit_name, sale_unit_factor, sale_unit_price_cents)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, normalizeSku(input.sku), normalizeBarcode(input.barcode), input.name.trim(), input.description.trim(), input.costCents, input.priceCents, openingStock, input.minimumStock, input.unitName, input.saleUnitName, input.saleUnitFactor, input.saleUnitPriceCents,
    );
    if (openingStock > 0) await txn.runAsync(
      `INSERT INTO inventory_movements (id, product_id, kind, quantity_delta, reference_id, reason, created_by)
       VALUES (?, ?, 'adjustment', ?, ?, 'Existencia inicial', ?)`, Crypto.randomUUID(), id, openingStock, id, createdBy,
    );
    await saveProductExtras(txn,id,input);
    await recordAuditEvent(txn, { actor: { id: actorId, name: createdBy }, action: 'Producto creado', entityType: 'Producto', entityId: id, summary: input.name.trim() });
  });
  return id;
}

export type ImportPreview = { id: string | null; name: string; oldCost: number; oldPrice: number; nextCost: number; nextPrice: number };
export async function previewProductImport(db: SQLiteDatabase, inputs: ProductInput[], mode: 'new'|'update'): Promise<ImportPreview[]> {
  const seen = new Set<string>(); const targets = new Set<string>(); const preview: ImportPreview[]=[];
  for (const input of inputs) {
    const sku=normalizeSku(input.sku), barcode=normalizeBarcode(input.barcode);
    for(const key of [sku?`sku:${sku.toUpperCase()}`:'',barcode?`barcode:${barcode.toUpperCase()}`:''].filter(Boolean)){if(seen.has(key))throw new Error('Hay claves o códigos repetidos en el archivo.');seen.add(key);}
    const matches=await db.getAllAsync<{id:string;name:string;cost_cents:number;price_cents:number}>("SELECT id,name,cost_cents,price_cents FROM products WHERE (sku IS NOT NULL AND sku=? COLLATE NOCASE) OR (barcode IS NOT NULL AND barcode=? COLLATE NOCASE)",sku,barcode);
    if(matches.length>1)throw new Error(`SKU y código de barras identifican productos distintos: ${input.name}.`);
    const found=matches[0];
    if(mode==='new'&&found)throw new Error(`Ya existe ${found.name}. Usa el modo actualizar.`);
    if(mode==='update'&&!found)throw new Error(`No se encontró ${input.name} por SKU o código. Usa el modo nuevos para agregarlo.`);
    if(found&&targets.has(found.id))throw new Error(`Varias filas intentan actualizar ${found.name}.`);
    if(found)targets.add(found.id);
    const nextCost=mode==='update'&&input.updateCost===false?found.cost_cents:input.costCents;
    if(!Number.isSafeInteger(nextCost)||nextCost<0||!Number.isSafeInteger(input.priceCents)||input.priceCents<=0)throw new Error('Revisa los costos y precios del archivo.');
    preview.push({id:found?.id??null,name:found?.name??input.name,oldCost:found?.cost_cents??0,oldPrice:found?.price_cents??0,nextCost,nextPrice:input.priceCents});
  }
  return preview;
}
export async function importProducts(db: SQLiteDatabase, inputs: ProductInput[], createdBy='Administrador', actorId?:string, mode:'new'|'update'='new', expected?:ImportPreview[]):Promise<void>{
 if(!inputs.length)return;
 await db.withExclusiveTransactionAsync(async txn=>{
  const preview=await previewProductImport(txn,inputs,mode);
  if(expected&&JSON.stringify(expected)!==JSON.stringify(preview))throw new Error('El catálogo cambió. Revisa de nuevo la vista previa.');
  for(let index=0;index<inputs.length;index++){
    const input=inputs[index],row=preview[index];
    if(row.id){
      await txn.runAsync("UPDATE products SET cost_cents=?,price_cents=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?",row.nextCost,row.nextPrice,row.id);
      await recordAuditEvent(txn,{actor:{id:actorId,name:createdBy},action:'Precios importados',entityType:'Producto',entityId:row.id,summary:`${row.name}: costo ${row.oldCost} → ${row.nextCost}; precio ${row.oldPrice} → ${row.nextPrice}`});
    }else{
      const id=Crypto.randomUUID();
      await txn.runAsync('INSERT INTO products(id,sku,barcode,name,description,cost_cents,price_cents,stock_quantity,minimum_stock,unit_name,sale_unit_name,sale_unit_factor,sale_unit_price_cents) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',id,normalizeSku(input.sku),normalizeBarcode(input.barcode),input.name.trim(),input.description.trim(),input.costCents,input.priceCents,input.openingStock??0,input.minimumStock,input.unitName,input.saleUnitName,input.saleUnitFactor,input.saleUnitPriceCents);
      await saveProductExtras(txn,id,input);
      if(input.openingStock)await txn.runAsync("INSERT INTO inventory_movements(id,product_id,kind,quantity_delta,reference_id,reason,created_by) VALUES(?,?,'adjustment',?,?,'Existencia inicial importada',?)",Crypto.randomUUID(),id,input.openingStock,id,createdBy);
    }
  }
  await recordAuditEvent(txn,{actor:{id:actorId,name:createdBy},action:'Catálogo importado',entityType:'Producto',summary:`${inputs.length} filas · ${mode==='update'?'actualización de costos/precios; existencias conservadas':'productos nuevos'}`});
 });
}

export async function updateProduct(db: SQLiteDatabase, id: string, input: ProductInput, updatedBy = 'Administrador', actorId?: string): Promise<void> {
  await db.withExclusiveTransactionAsync(async (txn) => {
    const current = await txn.getFirstAsync<{ stock_quantity: number; unit_name: string; sale_unit_name: string; sale_unit_factor: number; sale_unit_price_cents: number | null }>(
      'SELECT stock_quantity,unit_name,sale_unit_name,sale_unit_factor,sale_unit_price_cents FROM products WHERE id=?', id,
    );
    if (!current) throw new Error('No se encontró el producto.');
    if (current.stock_quantity > 0 && current.unit_name !== input.unitName) throw new Error('No se puede cambiar la unidad base mientras haya existencias. Ajusta el inventario primero.');
    const conversionChanged = current.sale_unit_name !== input.saleUnitName || current.sale_unit_factor !== input.saleUnitFactor || current.sale_unit_price_cents !== input.saleUnitPriceCents;
    if (conversionChanged) {
      const reservation = await txn.getFirstAsync<{ id: string }>(
        "SELECT i.id FROM sales_document_items i JOIN sales_documents d ON d.id=i.document_id WHERE i.product_id=? AND d.kind='layaway' AND d.status='open' LIMIT 1", id,
      );
      if (reservation) throw new Error('Cancela los apartados abiertos de este producto antes de cambiar su unidad de venta.');
    }
    await txn.runAsync(
      `UPDATE products
       SET sku = ?, barcode = ?, name = ?, description = ?, cost_cents = ?, price_cents = ?, minimum_stock = ?, unit_name = ?, sale_unit_name = ?, sale_unit_factor = ?, sale_unit_price_cents = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`,
      normalizeSku(input.sku), normalizeBarcode(input.barcode), input.name.trim(), input.description.trim(), input.costCents, input.priceCents,
      input.minimumStock, input.unitName, input.saleUnitName, input.saleUnitFactor, input.saleUnitPriceCents, id,
    );
    await saveProductExtras(txn,id,input);
    await recordAuditEvent(txn, { actor: { id: actorId, name: updatedBy }, action: 'Producto actualizado', entityType: 'Producto', entityId: id, summary: input.name.trim() });
  });
}

export async function setProductActive(db: SQLiteDatabase, id: string, isActive: boolean, updatedBy = 'Administrador', actorId?: string): Promise<void> {
  await db.withExclusiveTransactionAsync(async (txn) => {
    const product = await txn.getFirstAsync<{ name: string }>('SELECT name FROM products WHERE id=?', id);
    if (!product) throw new Error('No se encontró el producto.');
    await txn.runAsync(`UPDATE products SET is_active = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`, isActive ? 1 : 0, id);
    await recordAuditEvent(txn, { actor: { id: actorId, name: updatedBy }, action: isActive ? 'Producto activado' : 'Producto desactivado', entityType: 'Producto', entityId: id, summary: product.name });
  });
}

function normalizeSku(sku: string | null): string | null {
  const normalized = sku?.trim().toUpperCase() ?? '';
  return normalized || null;
}

function normalizeBarcode(barcode: string | null): string | null {
  const normalized = barcode?.trim() ?? '';
  return normalized || null;
}
