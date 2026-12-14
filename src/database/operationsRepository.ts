import type { SQLiteDatabase } from '@/src/native/database';
import { randomUUID } from '@/src/native/platform';
import { recordAuditEvent, type AuditActor } from './auditRepository';
import type { CashSession } from './posRepository';

export type CashReceipt = { session: CashSession & { closed_by: string | null }; byMethod: { method: string; amount_cents: number }[]; refunds: { cash: number; card: number; transfer: number }; cashIn: number; cashOut: number; movements: { id: string; kind: string; reason: string; amount_cents: number; created_at: string }[]; reconstructed?: boolean };
export async function getCashHistory(db: SQLiteDatabase, offset = 0) {
  return db.getAllAsync<CashReceipt['session']>('SELECT * FROM cash_sessions WHERE closed_at IS NOT NULL ORDER BY closed_at DESC,id LIMIT 21 OFFSET ?', offset);
}
export async function getCashReceipt(db: SQLiteDatabase, sessionId: string): Promise<CashReceipt> {
  const saved = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM cash_receipts WHERE session_id=?', sessionId);
  if (saved) return JSON.parse(saved.payload) as CashReceipt;
  return buildCashReceipt(db, sessionId, true);
}
export async function buildCashReceipt(db: SQLiteDatabase, sessionId: string, reconstructed = false): Promise<CashReceipt> {
  const session = await db.getFirstAsync<CashReceipt['session']>('SELECT * FROM cash_sessions WHERE id=?', sessionId);
  if (!session?.closed_at) throw new Error('El corte no existe o sigue abierto.');
  const byMethod = await db.getAllAsync<CashReceipt['byMethod'][number]>(`SELECT method,SUM(amount_cents) amount_cents FROM (
    SELECT method,amount_cents FROM payments WHERE session_id=? UNION ALL SELECT method,amount_cents FROM credit_payments WHERE session_id=?
    UNION ALL SELECT method,amount_cents FROM document_payments WHERE session_id=?) GROUP BY method`, sessionId, sessionId, sessionId);
  const refunds = await db.getFirstAsync<CashReceipt['refunds']>(`SELECT COALESCE(SUM(cash),0) cash,COALESCE(SUM(card),0) card,COALESCE(SUM(transfer),0) transfer FROM (
    SELECT cash_refund_cents cash,card_refund_cents card,transfer_refund_cents transfer FROM sale_returns WHERE session_id=?
    UNION ALL SELECT cash_cents,card_cents,transfer_cents FROM document_refunds WHERE session_id=?)`, sessionId, sessionId);
  const movements = await db.getAllAsync<CashReceipt['movements'][number]>('SELECT id,kind,reason,amount_cents,created_at FROM cash_movements WHERE session_id=? ORDER BY created_at,id', sessionId);
  return { session, byMethod, refunds: refunds ?? { cash: 0, card: 0, transfer: 0 }, cashIn: movements.filter((m) => m.kind === 'in').reduce((n, m) => n + m.amount_cents, 0), cashOut: movements.filter((m) => m.kind === 'out').reduce((n, m) => n + m.amount_cents, 0), movements, reconstructed };
}
export type CreditReceipt = { id: string; customer_id: string; customer_name: string; method: string; amount_cents: number; balance_before_cents: number | null; balance_after_cents: number | null; created_at: string; created_by: string; note: string };
export async function getCreditReceipt(db: SQLiteDatabase, id: string) {
  const receipt = await db.getFirstAsync<CreditReceipt>('SELECT p.*,c.name customer_name FROM credit_payments p JOIN customers c ON c.id=p.customer_id WHERE p.id=?', id);
  if (!receipt) throw new Error('No se encontró el abono.');
  return receipt;
}
export type ProductUnit = { name: string; factor: number; price_cents: number };
export async function getProductUnits(db: SQLiteDatabase, productId: string) {
  return db.getAllAsync<ProductUnit>('SELECT name,factor,price_cents FROM product_units WHERE product_id=? ORDER BY factor,name', productId);
}
export async function saveProductExtras(db: SQLiteDatabase, id: string, values: { category?: string; brand?: string; location?: string; supplierId?: string | null; extraUnits?: ProductUnit[] }) {
  if (values.category !== undefined) await db.runAsync('UPDATE products SET category=?,brand=?,location=?,supplier_id=? WHERE id=?', values.category.trim().slice(0, 80), values.brand?.trim().slice(0, 80) ?? '', values.location?.trim().slice(0, 120) ?? '', values.supplierId ?? null, id);
  if (values.extraUnits !== undefined) {
    const product = await db.getFirstAsync<{ unit_name: string; sale_unit_name: string }>('SELECT unit_name,sale_unit_name FROM products WHERE id=?', id);
    if (!product) throw new Error('No se encontró el producto.');
    const names = new Set([product.unit_name.toLowerCase(), product.sale_unit_name.toLowerCase()]);
    for (const unit of values.extraUnits) {
      const name = unit.name.trim().toLowerCase();
      if (!name || names.has(name) || !Number.isFinite(unit.factor) || unit.factor <= 0 || unit.factor > 1_000_000 || !Number.isSafeInteger(unit.price_cents) || unit.price_cents < 0) throw new Error('Revisa nombres, equivalencias y precios de las presentaciones.');
      names.add(name);
    }
    const before = await getProductUnits(db, id);
    if (JSON.stringify(before) !== JSON.stringify(values.extraUnits)) {
      const reserved = await db.getFirstAsync("SELECT i.id FROM sales_document_items i JOIN sales_documents d ON d.id=i.document_id WHERE i.product_id=? AND d.kind='layaway' AND d.status='open' LIMIT 1", id);
      if (reserved) throw new Error('Cancela o liquida los apartados antes de modificar presentaciones.');
      await db.runAsync('DELETE FROM product_units WHERE product_id=?', id);
      for (const unit of values.extraUnits) await db.runAsync('INSERT INTO product_units(id,product_id,name,factor,price_cents) VALUES(?,?,?,?,?)', randomUUID(), id, unit.name.trim(), unit.factor, unit.price_cents);
    }
  }
}
export async function getCatalogFilters(db: SQLiteDatabase) {
  const rows = await db.getAllAsync<{ category: string; brand: string }>("SELECT DISTINCT category,brand FROM products WHERE is_active=1 AND is_quick=0 ORDER BY category,brand");
  return { categories: [...new Set(rows.map((r) => r.category).filter(Boolean))], brands: [...new Set(rows.map((r) => r.brand).filter(Boolean))] };
}
export async function addDocumentPayment(db: SQLiteDatabase, id: string, method: 'cash'|'card'|'transfer', amount: number, actor = 'Administrador', note = '') {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('El abono debe ser mayor que cero.');
  await db.withExclusiveTransactionAsync(async (txn) => {
    const doc = await txn.getFirstAsync<{ total_cents: number }>("SELECT total_cents FROM sales_documents WHERE id=? AND kind='layaway' AND status='open'", id);
    const session = await txn.getFirstAsync<{ id: string }>('SELECT id FROM cash_sessions WHERE closed_at IS NULL');
    if (!doc || !session) throw new Error('Se necesita un apartado abierto y una caja abierta.');
    const paid = await txn.getFirstAsync<{ total: number }>('SELECT COALESCE(SUM(amount_cents),0) total FROM document_payments WHERE document_id=?', id);
    if (amount > doc.total_cents - (paid?.total ?? 0)) throw new Error('El abono supera el saldo del apartado.');
    await txn.runAsync('INSERT INTO document_payments(id,document_id,session_id,method,amount_cents,created_by,note) VALUES(?,?,?,?,?,?,?)', randomUUID(), id, session.id, method, amount, actor, note.trim().slice(0, 160));
  });
}
export async function getDocumentPayments(db: SQLiteDatabase, id: string) {
  return db.getAllAsync<{ id: string; method: string; amount_cents: number; created_at: string; created_by: string }>('SELECT id,method,amount_cents,created_at,created_by FROM document_payments WHERE document_id=? ORDER BY created_at,id', id);
}
export async function cancelPurchase(db: SQLiteDatabase, id: string, reason: string, actor?: AuditActor | null) {
  if (reason.trim().length < 3) throw new Error('Indica el motivo de cancelación.');
  await db.withExclusiveTransactionAsync(async (txn) => {
    const result = await txn.runAsync("UPDATE purchases SET cancelled_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),cancelled_by=?,cancel_reason=? WHERE id=? AND status='pending' AND cancelled_at IS NULL AND NOT EXISTS(SELECT 1 FROM supplier_payments WHERE purchase_id=?) AND NOT EXISTS(SELECT 1 FROM purchase_receipts WHERE purchase_id=?)", actor?.name ?? 'Administrador', reason.trim().slice(0, 160), id, id, id);
    if (!result.changes) throw new Error('Solo puedes cancelar órdenes sin recepciones ni abonos.');
    await recordAuditEvent(txn, { actor, action: 'Compra cancelada', entityType: 'Compra', entityId: id, summary: reason });
  });
}
export async function createQuickConcept(db: SQLiteDatabase, name: string, price: number, actor?: AuditActor | null) {
  if (name.trim().length < 3 || name.length > 120 || !Number.isSafeInteger(price) || price <= 0) throw new Error('Captura un concepto y un precio mayor a cero.');
  const id=randomUUID();
  await db.withExclusiveTransactionAsync(async txn=>{
    await txn.runAsync("INSERT INTO products(id,name,price_cents,unit_name,tracks_stock,is_quick,category) VALUES(?,?,?,'servicio',0,1,'Servicios')",id,name.trim(),price);
    await recordAuditEvent(txn,{actor,action:'Concepto rápido creado',entityType:'Producto',entityId:id,summary:name});
  });
  return {productId:id,name:name.trim(),sku:null,unitPriceCents:price,unitCostCents:0,stock:1_000_000,quantity:1,unitName:'servicio',inventoryFactor:1};
}
export type PricePreview = { id:string;name:string;oldCost:number;oldPrice:number;nextPrice:number };
export async function previewPriceChange(db:SQLiteDatabase,category:string,supplierId:string|null,mode:'increase'|'margin',percentage:number):Promise<PricePreview[]> {
  if(!Number.isFinite(percentage)||percentage<0||(mode==='margin'&&percentage>=100)||percentage>1000)throw new Error('Porcentaje fuera de rango. El margen debe ser menor a 100%.');
  const rows=await db.getAllAsync<{id:string;name:string;cost_cents:number;price_cents:number}>("SELECT id,name,cost_cents,price_cents FROM products WHERE is_active=1 AND is_quick=0 AND (?='' OR category=?) AND (? IS NULL OR supplier_id=?) ORDER BY name",category,category,supplierId,supplierId);
  return rows.map(p=>{const nextPrice=Math.round(mode==='increase'?p.price_cents*(1+percentage/100):p.cost_cents/(1-percentage/100));if(!Number.isSafeInteger(nextPrice)||nextPrice<=0)throw new Error(`No se puede calcular el precio de ${p.name}. Revisa su costo.`);return{id:p.id,name:p.name,oldCost:p.cost_cents,oldPrice:p.price_cents,nextPrice};});
}
export async function applyPriceChange(db:SQLiteDatabase,preview:PricePreview[],actor?:AuditActor|null) {
  if(!preview.length)throw new Error('No hay productos seleccionados.');
  await db.withExclusiveTransactionAsync(async txn=>{
    for(const row of preview){if(!Number.isSafeInteger(row.nextPrice)||row.nextPrice<=0)throw new Error('Precio inválido.');const result=await txn.runAsync("UPDATE products SET price_cents=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND price_cents=? AND cost_cents=?",row.nextPrice,row.id,row.oldPrice,row.oldCost);if(result.changes!==1)throw new Error('El catálogo cambió. Genera otra vista previa.');await recordAuditEvent(txn,{actor,action:'Precio actualizado en lote',entityType:'Producto',entityId:row.id,summary:`${row.name}: ${row.oldPrice} → ${row.nextPrice} centavos`});}
  });
}
export async function editPendingPurchase(db:SQLiteDatabase,id:string,reference:string,lines:{productId:string;quantity:number;cost:number}[],actor?:AuditActor|null){
 if(!lines.length)throw new Error('La orden debe tener productos.');const seen=new Set<string>();
 for(const line of lines){if(seen.has(line.productId)||!Number.isFinite(line.quantity)||line.quantity<=0||line.quantity>1_000_000||!Number.isSafeInteger(line.cost)||line.cost<0)throw new Error('Revisa las partidas de la orden.');seen.add(line.productId);}
 await db.withExclusiveTransactionAsync(async txn=>{
  const available=await txn.getFirstAsync("SELECT id FROM purchases WHERE id=? AND status='pending' AND cancelled_at IS NULL AND NOT EXISTS(SELECT 1 FROM supplier_payments WHERE purchase_id=?) AND NOT EXISTS(SELECT 1 FROM purchase_receipts WHERE purchase_id=?)",id,id,id);if(!available)throw new Error('Solo puedes editar órdenes sin recepciones ni abonos.');
  const total=lines.reduce((n,l)=>n+Math.round(l.quantity*l.cost),0);if(!Number.isSafeInteger(total))throw new Error('Total fuera de rango.');
  await txn.runAsync('DELETE FROM purchase_items WHERE purchase_id=?',id);
  for(const line of lines){const p=await txn.getFirstAsync<{name:string}>("SELECT name FROM products WHERE id=? AND is_active=1 AND is_quick=0",line.productId);if(!p)throw new Error('Un producto ya no está activo.');await txn.runAsync('INSERT INTO purchase_items(id,purchase_id,product_id,product_name,quantity,unit_cost_cents,line_total_cents) VALUES(?,?,?,?,?,?,?)',randomUUID(),id,line.productId,p.name,line.quantity,line.cost,Math.round(line.quantity*line.cost));}
  await txn.runAsync('UPDATE purchases SET reference=?,total_cents=? WHERE id=?',reference.trim().slice(0,80),total,id);await recordAuditEvent(txn,{actor,action:'Compra editada',entityType:'Compra',entityId:id,summary:`${lines.length} partidas · ${total} centavos`});
 });
}
export async function getOperationalReport(db:SQLiteDatabase,from:string,to:string,category='',brand=''){
 const valid=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&new Date(`${v}T00:00:00Z`).toISOString().slice(0,10)===v;
 if(!valid(from)||!valid(to)||from>to)throw new Error('Periodo inválido.');
 // Product revenue excludes tax and allocates the sale discount proportionally.
 // Returns are posted in their own period rather than rewriting an earlier period.
 const products=await db.getAllAsync<{id:string;name:string;category:string;unit_name:string;quantity:number;revenue:number;cost:number}>(`WITH ledger AS (
 SELECT i.product_id,
 CASE WHEN i.inventory_quantity>0 THEN i.inventory_quantity ELSE i.quantity END quantity,
 i.line_total_cents*1.0*(s.subtotal_cents-s.discount_cents)/MAX(1,s.subtotal_cents) revenue,i.unit_cost_cents*i.inventory_quantity cost
 FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE s.status='completed' AND date(s.created_at,'localtime') BETWEEN ? AND ?
 UNION ALL
 SELECT i.product_id,-CASE WHEN ri.inventory_quantity>0 THEN ri.inventory_quantity ELSE ri.quantity END,
 -i.unit_price_cents*ri.quantity*(s.subtotal_cents-s.discount_cents)*1.0/MAX(1,s.subtotal_cents),-i.unit_cost_cents*ri.inventory_quantity
 FROM sale_return_items ri JOIN sale_returns r ON r.id=ri.return_id JOIN sale_items i ON i.id=ri.sale_item_id JOIN sales s ON s.id=r.sale_id
 WHERE s.status='completed' AND date(r.created_at,'localtime') BETWEEN ? AND ?)
 SELECT p.id,p.name,p.category,p.unit_name,SUM(l.quantity) quantity,CAST(ROUND(SUM(l.revenue)) AS INTEGER) revenue,CAST(ROUND(SUM(l.cost)) AS INTEGER) cost
 FROM ledger l JOIN products p ON p.id=l.product_id WHERE (?='' OR p.category=?) AND (?='' OR p.brand=?) GROUP BY p.id ORDER BY revenue DESC`,from,to,from,to,category,category,brand,brand);
 const dormant=await db.getAllAsync<{id:string;name:string;stock_quantity:number;unit_name:string}>(`SELECT p.id,p.name,p.stock_quantity,p.unit_name FROM products p WHERE p.is_active=1 AND p.tracks_stock=1 AND p.is_quick=0 AND p.stock_quantity>0 AND (?='' OR p.category=?) AND (?='' OR p.brand=?) AND NOT EXISTS(SELECT 1 FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE i.product_id=p.id AND s.status='completed' AND date(s.created_at,'localtime') BETWEEN ? AND ?) ORDER BY p.name`,category,category,brand,brand,from,to);
 const payments=await db.getAllAsync<{method:string;sales:number;credit:number;deposits:number;refunds:number}>(`SELECT method,SUM(sales) sales,SUM(credit) credit,SUM(deposits) deposits,SUM(refunds) refunds FROM (
 SELECT method,amount_cents sales,0 credit,0 deposits,0 refunds FROM payments WHERE date(created_at,'localtime') BETWEEN ? AND ?
 UNION ALL SELECT method,0,amount_cents,0,0 FROM credit_payments WHERE date(created_at,'localtime') BETWEEN ? AND ?
 UNION ALL SELECT method,0,0,amount_cents,0 FROM document_payments WHERE date(created_at,'localtime') BETWEEN ? AND ?
 UNION ALL SELECT 'cash',0,0,0,cash_refund_cents FROM sale_returns WHERE date(created_at,'localtime') BETWEEN ? AND ?
 UNION ALL SELECT 'card',0,0,0,card_refund_cents FROM sale_returns WHERE date(created_at,'localtime') BETWEEN ? AND ?
 UNION ALL SELECT 'transfer',0,0,0,transfer_refund_cents FROM sale_returns WHERE date(created_at,'localtime') BETWEEN ? AND ?
 UNION ALL SELECT 'cash',0,0,0,cash_cents FROM document_refunds WHERE date(created_at,'localtime') BETWEEN ? AND ?
 UNION ALL SELECT 'card',0,0,0,card_cents FROM document_refunds WHERE date(created_at,'localtime') BETWEEN ? AND ?
 UNION ALL SELECT 'transfer',0,0,0,transfer_cents FROM document_refunds WHERE date(created_at,'localtime') BETWEEN ? AND ?) GROUP BY method`,...Array.from({length:9},()=>[from,to]).flat());
 const expenses=await db.getAllAsync<{category:string;amount:number}>("SELECT expense_category category,SUM(amount_cents) amount FROM cash_movements WHERE kind='out' AND expense_category<>'' AND date(created_at,'localtime') BETWEEN ? AND ? GROUP BY expense_category",from,to);
 return {from,to,category,brand,products,dormant,payments,expenses};
}
export type OperationalReport=Awaited<ReturnType<typeof getOperationalReport>>;
