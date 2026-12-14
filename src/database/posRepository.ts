import { buildCashReceipt, type ProductUnit } from './operationsRepository';
import * as Crypto from '@/src/native/platform';
import type { SQLiteDatabase } from '@/src/native/database';
import { getCartTotalCents, getExpectedCashCents, validatePayments, type CartLine, type PaymentAmounts } from '@/src/domain/sales';

export type CashSession = {
  id: string;
  opened_at: string;
  opened_by: string;
  opening_cash_cents: number;
  closed_at: string | null;
  closed_by?: string | null;
  expected_cash_cents: number | null;
  counted_cash_cents: number | null;
  difference_cents: number | null;
};

export type SaleSummary = {
  id: string;
  ticket_number: number;
  total_cents: number;
  change_cents: number;
  created_at: string;
  status: 'completed' | 'cancelled';
};

export type SalesDocument = {
  id: string; document_number: number; kind: 'quote' | 'layaway'; status: 'open' | 'converted' | 'cancelled' | 'expired';
  paid_cents: number; customer_id: string | null; note: string; customer_name: string; subtotal_cents: number; discount_cents: number; tax_cents: number; total_cents: number; created_at: string; expires_at: string | null;
};

export type SaleReceipt = SaleSummary & {
  session_id: string;
  customer_name?: string | null;
  credit_cents?: number;
  deposit_cents?: number;
  subtotal_cents: number;
  discount_cents: number;
  tax_cents: number;
  items: { id: string; product_name: string; sku: string | null; quantity: number; returned_quantity: number; unit_name: string; unit_factor: number; unit_price_cents: number; line_total_cents: number }[];
  payments: { method: 'cash' | 'card' | 'transfer'; amount_cents: number }[];
};

export type CashOverview = {
  session: CashSession | null;
  cashSalesCents: number;
  cashInCents: number;
  cashOutCents: number;
  expectedCashCents: number;
  byMethod: { method: 'cash' | 'card' | 'transfer'; amount_cents: number }[];
  movements: { id: string; kind: 'in' | 'out'; amount_cents: number; reason: string; created_at: string }[];
};

export async function getOpenCashSession(db: SQLiteDatabase): Promise<CashSession | null> {
  return db.getFirstAsync<CashSession>(
    `SELECT id, opened_at, opened_by, opening_cash_cents, closed_at, expected_cash_cents, counted_cash_cents, difference_cents
     FROM cash_sessions WHERE closed_at IS NULL ORDER BY opened_at DESC LIMIT 1`,
  );
}

export async function openCashSession(db: SQLiteDatabase, openingCashCents: number, createdBy = 'Administrador'): Promise<void> {
  if (!Number.isSafeInteger(openingCashCents) || openingCashCents < 0) throw new Error('El fondo inicial no es válido.');
  await db.withExclusiveTransactionAsync(async (txn) => {
    const existing = await txn.getFirstAsync<{ id: string }>('SELECT id FROM cash_sessions WHERE closed_at IS NULL LIMIT 1');
    if (existing) throw new Error('Ya existe un turno de caja abierto.');
    await txn.runAsync('INSERT INTO cash_sessions (id, opened_by, opening_cash_cents) VALUES (?, ?, ?)', Crypto.randomUUID(), createdBy, openingCashCents);
  });
}

export async function getCashOverview(db: SQLiteDatabase): Promise<CashOverview> {
  const session = await getOpenCashSession(db);
  if (!session) return { session: null, cashSalesCents: 0, cashInCents: 0, cashOutCents: 0, expectedCashCents: 0, byMethod: [], movements: [] };
  const paymentRows = await db.getAllAsync<{ method: 'cash' | 'card' | 'transfer'; amount_cents: number }>(
    `SELECT method, SUM(amount_cents) AS amount_cents FROM (
       SELECT method, amount_cents FROM payments WHERE session_id = ?
       UNION ALL SELECT method, amount_cents FROM credit_payments WHERE session_id = ?
       UNION ALL SELECT method, amount_cents FROM document_payments WHERE session_id = ?
     ) GROUP BY method`, session.id, session.id, session.id,
  );
  const movements = await db.getAllAsync<{ id: string; kind: 'in' | 'out'; amount_cents: number; reason: string; created_at: string }>(
    'SELECT id, kind, amount_cents, reason, created_at FROM cash_movements WHERE session_id = ? ORDER BY created_at DESC LIMIT 30', session.id,
  );
  const cashSalesCents = paymentRows.find((row) => row.method === 'cash')?.amount_cents ?? 0;
  const cashInCents = movements.reduce((sum, row) => sum + (row.kind === 'in' ? row.amount_cents : 0), 0);
  const cashOutCents = movements.reduce((sum, row) => sum + (row.kind === 'out' ? row.amount_cents : 0), 0);
  // Include all movements, not only the 30 shown in the activity list.
  const totals = await db.getFirstAsync<{ cash_in: number; cash_out: number }>(
    `SELECT COALESCE(SUM(CASE WHEN kind = 'in' THEN amount_cents ELSE 0 END), 0) AS cash_in,
            COALESCE(SUM(CASE WHEN kind = 'out' THEN amount_cents ELSE 0 END), 0) AS cash_out
     FROM cash_movements WHERE session_id = ?`, session.id,
  );
  const allCashIn = totals?.cash_in ?? cashInCents;
  const allCashOut = totals?.cash_out ?? cashOutCents;
  return {
    session,
    cashSalesCents,
    cashInCents: allCashIn,
    cashOutCents: allCashOut,
    expectedCashCents: getExpectedCashCents(session.opening_cash_cents, cashSalesCents, allCashIn, allCashOut),
    byMethod: paymentRows,
    movements,
  };
}

export async function addCashMovement(db: SQLiteDatabase, kind: 'in' | 'out', amountCents: number, reason: string, createdBy = 'Administrador', expenseCategory = ''): Promise<void> {
  const normalizedReason = reason.trim();
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new Error('El importe debe ser mayor a cero.');
  if (normalizedReason.length < 3 || normalizedReason.length > 160) throw new Error('Escribe un motivo de 3 a 160 caracteres.');
  await db.withExclusiveTransactionAsync(async (txn) => {
    const session = await txn.getFirstAsync<CashSession>('SELECT * FROM cash_sessions WHERE closed_at IS NULL LIMIT 1');
    if (!session) throw new Error('Abre la caja para registrar movimientos.');
    if (kind === 'out') {
      const totals = await getCashTotals(txn, session);
      if (amountCents > totals.expectedCashCents) throw new Error('El retiro supera el efectivo esperado en caja.');
    }
    await txn.runAsync(
      'INSERT INTO cash_movements (id, session_id, kind, amount_cents, reason, created_by,expense_category) VALUES (?, ?, ?, ?, ?, ?,?)',
      Crypto.randomUUID(), session.id, kind, amountCents, normalizedReason, createdBy,kind==='out'?expenseCategory.trim().slice(0,60):'',
    );
  });
}

export async function closeCashSession(db: SQLiteDatabase, countedCashCents: number, closedBy = 'Administrador', endBusinessDay = false): Promise<{ expectedCashCents: number; differenceCents: number }> {
  if (!Number.isSafeInteger(countedCashCents) || countedCashCents < 0) throw new Error('El efectivo contado no es válido.');
  let result = { expectedCashCents: 0, differenceCents: 0 };
  await db.withExclusiveTransactionAsync(async (txn) => {
    const session = await txn.getFirstAsync<CashSession>('SELECT * FROM cash_sessions WHERE closed_at IS NULL LIMIT 1');
    if (!session) throw new Error('No hay un turno abierto para cerrar.');
    const totals = await getCashTotals(txn, session);
    result = { expectedCashCents: totals.expectedCashCents, differenceCents: countedCashCents - totals.expectedCashCents };
    await txn.runAsync(
      `UPDATE cash_sessions SET closed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
       closed_by = ?, expected_cash_cents = ?, counted_cash_cents = ?, difference_cents = ? WHERE id = ? AND closed_at IS NULL`,
      closedBy, result.expectedCashCents, countedCashCents, result.differenceCents, session.id,
    );
    await txn.runAsync('INSERT INTO cash_receipts(session_id,payload) VALUES(?,?)', session.id, JSON.stringify(await buildCashReceipt(txn, session.id)));
    if (endBusinessDay) await txn.runAsync("UPDATE app_auth_state SET session_epoch=session_epoch+1, last_end_reason='business_closed' WHERE id=1");
  });
  return result;
}

export async function searchSaleProducts(db: SQLiteDatabase, query: string, exactBarcode = false, documentId: string | null = null, category = '', brand = '') {
  const term = `%${query.trim().replace(/[!%_]/g, '!$&')}%`;
  const products = await db.getAllAsync<{ category: string; brand: string; location: string; tracks_stock: number; id: string; name: string; sku: string | null; barcode: string | null; price_cents: number; cost_cents: number; stock_quantity: number; unit_name: string; sale_unit_name: string; sale_unit_factor: number; sale_unit_price_cents: number | null }>(
    `SELECT p.category,p.brand,p.location,p.tracks_stock,p.id, p.name, p.sku, p.barcode, p.price_cents, p.cost_cents, p.unit_name, p.sale_unit_name, p.sale_unit_factor, p.sale_unit_price_cents,
            MAX(0, p.stock_quantity - COALESCE((SELECT SUM(i.inventory_quantity) FROM sales_document_items i JOIN sales_documents d ON d.id=i.document_id WHERE i.product_id=p.id AND d.kind='layaway' AND d.status='open' AND d.id != COALESCE(?, '')),0)) AS stock_quantity
     FROM products p
     WHERE p.is_active = 1 AND p.is_quick=0 AND (?='' OR p.category=?) AND (?='' OR p.brand=?) AND (?=0 OR p.barcode=?) AND (p.name LIKE ? ESCAPE '!' OR COALESCE(p.sku, '') LIKE ? ESCAPE '!' OR COALESCE(p.barcode,'') LIKE ? ESCAPE '!')
     ORDER BY p.name COLLATE NOCASE LIMIT 50`, documentId, category, category, brand, brand, exactBarcode ? 1 : 0, query, term, term, term,
  );
  const units=products.length?await db.getAllAsync<ProductUnit&{product_id:string}>(`SELECT product_id,name,factor,price_cents FROM product_units WHERE product_id IN (${products.map(()=>'?').join(',')}) ORDER BY factor,name`,...products.map(p=>p.id)):[];
  return products.map(product=>({...product,units:units.filter(unit=>unit.product_id===product.id)}));
}

export async function completeSale(db: SQLiteDatabase, lines: CartLine[], payments: PaymentAmounts, customerId: string | null = null, creditCents = 0, createdBy = 'Administrador', adjustments: { discountCents?: number; taxCents?: number; documentId?: string | null; allowSpecialPrices?: boolean; actorId?: string } = {}): Promise<SaleReceipt> {
  const subtotalCents = getCartTotalCents(lines);
  const discountCents = adjustments.discountCents ?? 0;
  const taxCents = adjustments.taxCents ?? 0;
  if (![discountCents, taxCents].every((amount) => Number.isSafeInteger(amount) && amount >= 0) || discountCents > subtotalCents) throw new Error('Revisa el descuento y los impuestos.');
  const totalCents = subtotalCents - discountCents + taxCents;
  if (!lines.length || totalCents <= 0) throw new Error('Agrega productos con precio antes de cobrar.');
  if (lines.some((line) => !Number.isFinite(line.quantity) || line.quantity <= 0 || line.quantity > line.stock)) {
    throw new Error('Revisa las cantidades disponibles en el carrito.');
  }

  const saleId = Crypto.randomUUID();
  let receipt: SaleReceipt | null = null;
  await db.withExclusiveTransactionAsync(async (txn) => {
    const session = await txn.getFirstAsync<CashSession>('SELECT * FROM cash_sessions WHERE closed_at IS NULL LIMIT 1');
    if (!session) throw new Error('Abre la caja antes de registrar una venta.');
    let documentKind: 'quote'|'layaway'|null = null;
    if (adjustments.documentId) {
      const document = await txn.getFirstAsync<{ kind: 'quote'|'layaway' }>("SELECT kind FROM sales_documents WHERE id=? AND status='open' AND (expires_at IS NULL OR expires_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now'))", adjustments.documentId);
      if (!document) throw new Error('El documento ya no está abierto; vuelve a cargarlo antes de cobrar.');
      documentKind = document.kind;
    }
    const deposits = adjustments.documentId ? await txn.getFirstAsync<{ total: number }>('SELECT COALESCE(SUM(amount_cents),0) total FROM document_payments WHERE document_id=?', adjustments.documentId) : null;
    const depositCents = deposits?.total ?? 0;
    if (depositCents > totalCents) throw new Error('El carrito no puede valer menos que los anticipos.');
    const paymentCheck = validatePayments(totalCents - depositCents, payments, creditCents);
    if (!paymentCheck.valid) throw new Error('Los pagos y crédito deben cubrir el saldo restante.');
    const actor = adjustments.actorId ? await txn.getFirstAsync<{ role: string; is_active: number }>('SELECT role,is_active FROM app_users WHERE id=?', adjustments.actorId) : null;
    const mayPrice = adjustments.allowSpecialPrices && actor?.is_active === 1 && (actor.role === 'admin' || actor.role === 'manager');
    let customerName: string | null = null;
    if (customerId || creditCents > 0) {
      if (!customerId) throw new Error('Selecciona un cliente para registrar crédito.');
      const customer = await txn.getFirstAsync<{ name: string; credit_limit_cents: number }>('SELECT name, credit_limit_cents FROM customers WHERE id = ? AND is_active = 1', customerId);
      if (!customer) throw new Error('El cliente no existe o está inactivo.');
      const balance = await txn.getFirstAsync<{ amount: number }>(
        `SELECT COALESCE((SELECT SUM(credit_cents) FROM sales WHERE customer_id = ? AND status = 'completed'), 0) -
         COALESCE((SELECT SUM(r.credit_refund_cents) FROM sale_returns r JOIN sales s ON s.id=r.sale_id WHERE s.customer_id=?), 0) -
         COALESCE((SELECT SUM(amount_cents) FROM credit_payments WHERE customer_id = ?), 0) AS amount`, customerId, customerId, customerId,
      );
      if (creditCents > 0 && customer.credit_limit_cents > 0 && (balance?.amount ?? 0) + creditCents > customer.credit_limit_cents) throw new Error('El crédito supera el límite disponible del cliente.');
      customerName = customer.name;
    }
    const ticket = await txn.getFirstAsync<{ next: number }>('SELECT COALESCE(MAX(ticket_number), 0) + 1 AS next FROM sales');
    const ticketNumber = ticket?.next ?? 1;
    const timestamp = new Date().toISOString();
    await txn.runAsync(
      'INSERT INTO sales (id, ticket_number, session_id, subtotal_cents, discount_cents, tax_cents, total_cents, change_cents, created_at, customer_id, credit_cents, created_by,deposit_cents,document_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,?,?)',
      saleId, ticketNumber, session.id, subtotalCents, discountCents, taxCents, totalCents, paymentCheck.changeCents, timestamp, customerId, creditCents, createdBy,depositCents,adjustments.documentId ?? null,
    );
    for (const line of lines) {
      const live = await txn.getFirstAsync<{ name: string; sku: string | null; price_cents: number; cost_cents: number; stock_quantity: number; tracks_stock: number; is_active: number; unit_name: string; sale_unit_name: string; sale_unit_factor: number; sale_unit_price_cents: number | null }>(
        'SELECT name, sku, price_cents, cost_cents, stock_quantity, tracks_stock, is_active, unit_name, sale_unit_name, sale_unit_factor, sale_unit_price_cents FROM products WHERE id = ?', line.productId,
      );
      if (!live || live.is_active !== 1) throw new Error(`El producto ${line.name} ya no está activo.`);
      const lineUnitName = line.unitName ?? live.unit_name;
      const factor = line.inventoryFactor ?? 1;
      const extraUnit = await txn.getFirstAsync<{ factor: number; price_cents: number }>('SELECT factor,price_cents FROM product_units WHERE product_id=? AND name=?', line.productId, lineUnitName);
      const expectedPrice = extraUnit?.price_cents ?? (lineUnitName === live.unit_name ? live.price_cents : live.sale_unit_price_cents ?? Math.round(live.price_cents * live.sale_unit_factor));
      const approved=adjustments.documentId?await txn.getFirstAsync("SELECT id FROM sales_document_items WHERE document_id=? AND product_id=? AND unit_name=? AND unit_price_cents=?",adjustments.documentId,line.productId,lineUnitName,line.unitPriceCents):null;
      if ((!extraUnit && lineUnitName !== live.unit_name && lineUnitName !== live.sale_unit_name) || factor !== (extraUnit?.factor ?? (lineUnitName === live.unit_name ? 1 : live.sale_unit_factor)) || (line.unitPriceCents !== expectedPrice &&  !((approved || (mayPrice && line.priceReason?.trim())) && Number.isSafeInteger(line.unitPriceCents) && line.unitPriceCents > 0))) throw new Error(`La unidad o precio de ${live.name} cambió. Actualiza el carrito.`);
      const inventoryQuantity = live.tracks_stock ? line.quantity * factor : 0;
      const reserved = await txn.getFirstAsync<{ quantity: number }>("SELECT COALESCE(SUM(i.inventory_quantity),0) AS quantity FROM sales_document_items i JOIN sales_documents d ON d.id=i.document_id WHERE i.product_id=? AND d.kind='layaway' AND d.status='open'", line.productId);
      const ownReserved = documentKind === 'layaway' && adjustments.documentId ? await txn.getFirstAsync<{ quantity: number }>("SELECT COALESCE(SUM(inventory_quantity),0) AS quantity FROM sales_document_items WHERE document_id=? AND product_id=?", adjustments.documentId, line.productId) : null;
      if (live.tracks_stock && live.stock_quantity - (reserved?.quantity ?? 0) + (ownReserved?.quantity ?? 0) + 0.000001 < inventoryQuantity) throw new Error(`Existencia insuficiente de ${live.name}; hay unidades apartadas para otros clientes.`);
      const lineTotal = Math.round(line.unitPriceCents * line.quantity);
      if (lineTotal <= 0) throw new Error(`${live.name} no tiene precio de venta.`);
      await txn.runAsync(
        'INSERT INTO sale_items (id, sale_id, product_id, product_name, sku, quantity, inventory_quantity, unit_name, unit_factor, unit_price_cents, unit_cost_cents, line_total_cents,price_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,?)',
        Crypto.randomUUID(), saleId, line.productId, live.name, live.sku, line.quantity, inventoryQuantity, lineUnitName, factor, line.unitPriceCents, live.cost_cents, lineTotal,line.priceReason?.trim() ?? '',
      );
      if (live.tracks_stock) {
      const update = await txn.runAsync(
        `UPDATE products SET stock_quantity = stock_quantity - ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ? AND is_active = 1 AND stock_quantity >= ?`, inventoryQuantity, line.productId, inventoryQuantity,
      );
      if (update.changes !== 1) throw new Error(`No se pudo descontar existencia de ${live.name}.`);
      await txn.runAsync(
        `INSERT INTO inventory_movements (id, product_id, kind, quantity_delta, reference_id, reason, created_by)
         VALUES (?, ?, 'sale', ?, ?, 'Venta', ?)`, Crypto.randomUUID(), line.productId, -inventoryQuantity, saleId, createdBy,
      );
      }
      if (line.unitPriceCents !== expectedPrice) await txn.runAsync('INSERT INTO audit_logs(id,actor_id,actor_name,action,entity_type,entity_id,summary) VALUES(?,?,?,?,?,?,?)', Crypto.randomUUID(),adjustments.actorId ?? null,createdBy,'Precio especial','Venta',saleId,`${live.name}: ${expectedPrice} → ${line.unitPriceCents} · ${line.priceReason || 'Precio del documento'}`);
    }
    const paymentRows = [
      ['cash', payments.cashCents], ['card', payments.cardCents], ['transfer', payments.transferCents],
    ] as const;
    for (const [method, amount] of paymentRows) {
      if (amount > 0) await txn.runAsync(
        'INSERT INTO payments (id, sale_id, session_id, method, amount_cents) VALUES (?, ?, ?, ?, ?)',
        Crypto.randomUUID(), saleId, session.id, method, amount,
      );
    }
    if (adjustments.documentId) {
      const converted = await txn.runAsync("UPDATE sales_documents SET status='converted' WHERE id=? AND status='open'", adjustments.documentId);
      if (converted.changes !== 1) throw new Error('El documento ya no está abierto; vuelve a cargarlo antes de cobrar.');
    }
    receipt = {
      id: saleId, ticket_number: ticketNumber, total_cents: totalCents, change_cents: paymentCheck.changeCents,
      created_at: timestamp, status: 'completed', session_id: session.id, customer_name: customerName, credit_cents: creditCents,deposit_cents:depositCents,
      subtotal_cents: subtotalCents, discount_cents: discountCents, tax_cents: taxCents,
      items: await txn.getAllAsync<SaleReceipt['items'][number]>('SELECT id,product_name,sku,quantity,unit_name,unit_factor,unit_price_cents,line_total_cents,0 AS returned_quantity FROM sale_items WHERE sale_id = ?', saleId),
      payments: paymentRows.filter(([, amount]) => amount > 0).map(([method, amount]) => ({ method, amount_cents: amount })),
    };
  });
  if (!receipt) throw new Error('No se pudo completar la venta.');
  return receipt;
}

export async function getRecentSales(db: SQLiteDatabase): Promise<SaleSummary[]> {
  return db.getAllAsync<SaleSummary>(
    'SELECT id, ticket_number, total_cents, change_cents, created_at, status FROM sales ORDER BY created_at DESC LIMIT 30',
  );
}

export async function cancelSale(db: SQLiteDatabase, saleId: string, reason: string, createdBy = 'Administrador'): Promise<void> {
  const normalized = reason.trim();
  if (normalized.length < 3) throw new Error('Indica el motivo de cancelación.');
  await db.withExclusiveTransactionAsync(async (txn) => {
    const sale = await txn.getFirstAsync<{ id: string; status: string; total_cents: number; session_id: string }>('SELECT id,status,total_cents,session_id FROM sales WHERE id = ?', saleId);
    if (!sale || sale.status !== 'completed') throw new Error('Solo se pueden cancelar ventas completadas.');
    const prior = await txn.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM sale_returns WHERE sale_id = ?', saleId);
    if (prior?.count) throw new Error('Esta venta ya tiene devoluciones; registra la devolución completa de las partidas pendientes.');
    const items = await txn.getAllAsync<{ product_id: string; inventory_quantity: number; product_name: string }>('SELECT product_id,inventory_quantity,product_name FROM sale_items WHERE sale_id = ?', saleId);
    for (const item of items) {
      if(!item.inventory_quantity)continue;
      await txn.runAsync('UPDATE products SET stock_quantity = stock_quantity + ?, updated_at = strftime(\'%Y-%m-%dT%H:%M:%fZ\', \'now\') WHERE id = ?', item.inventory_quantity, item.product_id);
      await txn.runAsync("INSERT INTO inventory_movements (id,product_id,kind,quantity_delta,reference_id,reason,created_by) VALUES (?,?,'adjustment',?,?,?,?)", Crypto.randomUUID(), item.product_id, item.inventory_quantity, saleId, `Cancelación: ${normalized}`, createdBy);
    }
    const refundId = Crypto.randomUUID();
    const session = await txn.getFirstAsync<{ id: string }>('SELECT id FROM cash_sessions WHERE closed_at IS NULL LIMIT 1');
    if (!session) throw new Error('Abre la caja para registrar la cancelación y su reembolso.');
    const allocation = await allocateSaleRefund(txn, saleId, sale.total_cents);
    await txn.runAsync('INSERT INTO sale_returns (id,sale_id,session_id,reason,refund_cents,cash_refund_cents,card_refund_cents,transfer_refund_cents,credit_refund_cents,created_by) VALUES (?,?,?,?,?,?,?,?,?,?)', refundId, saleId, session.id, normalized, sale.total_cents, allocation.cash, allocation.card, allocation.transfer, allocation.credit, createdBy);
    if (allocation.cash > 0) await txn.runAsync('INSERT INTO cash_movements (id,session_id,kind,amount_cents,reason,created_by) VALUES (?, ?, \'out\', ?, ?, ?)', Crypto.randomUUID(), session.id, allocation.cash, `Reembolso cancelación ticket: ${normalized}`, createdBy);
    await txn.runAsync("UPDATE sales SET status='cancelled',cancelled_by=?,cancel_reason=? WHERE id=? AND status='completed'", createdBy, normalized, saleId);
  });
}

export async function returnSaleItems(db: SQLiteDatabase, saleId: string, lines: { saleItemId: string; quantity: number }[], reason: string, createdBy = 'Administrador'): Promise<number> {
  const normalized = reason.trim();
  if (!lines.length || normalized.length < 3) throw new Error('Agrega partidas y el motivo de devolución.');
  let refundTotal = 0;
  await db.withExclusiveTransactionAsync(async (txn) => {
    const sale = await txn.getFirstAsync<{ id: string; status: string; session_id: string; subtotal_cents: number; total_cents: number }>('SELECT id,status,session_id,subtotal_cents,total_cents FROM sales WHERE id = ?', saleId);
    if (!sale || sale.status !== 'completed') throw new Error('La venta no está disponible para devolución.');
    const session = await txn.getFirstAsync<{ id: string }>('SELECT id FROM cash_sessions WHERE closed_at IS NULL LIMIT 1');
    if (!session) throw new Error('Abre la caja para registrar la devolución.');
    const returnId = Crypto.randomUUID();
    const previous = await txn.getFirstAsync<{ amount: number }>('SELECT COALESCE(SUM(refund_cents),0) AS amount FROM sale_returns WHERE sale_id=?', saleId);
    const maxRefund = Math.max(0, sale.total_cents - (previous?.amount ?? 0));
    for (const line of lines) {
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) throw new Error('La cantidad devuelta no es válida.');
      const item = await txn.getFirstAsync<{ product_id: string; quantity: number; unit_price_cents: number; unit_factor: number; inventory_quantity:number;id: string }>('SELECT id,product_id,quantity,unit_price_cents,unit_factor,inventory_quantity FROM sale_items WHERE id = ? AND sale_id = ?', line.saleItemId, saleId);
      if (!item) throw new Error('Una partida ya no pertenece a esta venta.');
      const returned = await txn.getFirstAsync<{ quantity: number }>('SELECT COALESCE(SUM(ri.quantity),0) AS quantity FROM sale_return_items ri JOIN sale_returns r ON r.id = ri.return_id WHERE ri.sale_item_id = ?', line.saleItemId);
      if ((returned?.quantity ?? 0) + line.quantity > item.quantity) throw new Error('La cantidad excede lo pendiente por devolver.');
      const refund = Math.min(maxRefund - refundTotal, sale.subtotal_cents > 0 ? Math.round(item.unit_price_cents * line.quantity * sale.total_cents / sale.subtotal_cents) : 0);
      refundTotal += refund;
      const inventoryQuantity = line.quantity * item.inventory_quantity / item.quantity;
      await txn.runAsync('INSERT INTO sale_return_items (id,return_id,sale_item_id,product_id,quantity,inventory_quantity,refund_cents) VALUES (?,?,?,?,?,?,?)', Crypto.randomUUID(), returnId, line.saleItemId, item.product_id, line.quantity, inventoryQuantity, refund);
      if(inventoryQuantity>0){
      await txn.runAsync('UPDATE products SET stock_quantity = stock_quantity + ?, updated_at = strftime(\'%Y-%m-%dT%H:%M:%fZ\', \'now\') WHERE id = ?', inventoryQuantity, item.product_id);
      await txn.runAsync("INSERT INTO inventory_movements (id,product_id,kind,quantity_delta,reference_id,reason,created_by) VALUES (?,?,'adjustment',?,?,?,?)", Crypto.randomUUID(), item.product_id, inventoryQuantity, saleId, `Devolución: ${normalized}`, createdBy);
      }
    }
    const allocation = await allocateSaleRefund(txn, saleId, refundTotal);
    await txn.runAsync('INSERT INTO sale_returns (id,sale_id,session_id,reason,refund_cents,cash_refund_cents,card_refund_cents,transfer_refund_cents,credit_refund_cents,created_by) VALUES (?,?,?,?,?,?,?,?,?,?)', returnId, saleId, session.id, normalized, refundTotal, allocation.cash, allocation.card, allocation.transfer, allocation.credit, createdBy);
    if (allocation.cash > 0) await txn.runAsync('INSERT INTO cash_movements (id,session_id,kind,amount_cents,reason,created_by) VALUES (?, ?, \'out\', ?, ?, ?)', Crypto.randomUUID(), session.id, allocation.cash, `Reembolso devolución: ${normalized}`, createdBy);
  });
  return refundTotal;
}

async function allocateSaleRefund(db: SQLiteDatabase, saleId: string, amount: number): Promise<{ cash: number; card: number; transfer: number; credit: number }> {
  const original = await db.getAllAsync<{ method: 'cash'|'card'|'transfer'; amount_cents: number }>(`SELECT method,SUM(amount_cents) amount_cents FROM (SELECT method,amount_cents FROM payments WHERE sale_id=? UNION ALL SELECT method,amount_cents FROM document_payments WHERE document_id=(SELECT document_id FROM sales WHERE id=?)) GROUP BY method`, saleId,saleId);
  const sale = await db.getFirstAsync<{ credit_cents: number }>('SELECT credit_cents FROM sales WHERE id=?', saleId);
  const prior = await db.getFirstAsync<{ cash: number; card: number; transfer: number; credit: number }>(
    'SELECT COALESCE(SUM(cash_refund_cents),0) cash,COALESCE(SUM(card_refund_cents),0) card,COALESCE(SUM(transfer_refund_cents),0) transfer,COALESCE(SUM(credit_refund_cents),0) credit FROM sale_returns WHERE sale_id=?', saleId,
  );
  const available = {
    cash: Math.max(0, (original.find((p) => p.method === 'cash')?.amount_cents ?? 0) - (prior?.cash ?? 0)),
    card: Math.max(0, (original.find((p) => p.method === 'card')?.amount_cents ?? 0) - (prior?.card ?? 0)),
    transfer: Math.max(0, (original.find((p) => p.method === 'transfer')?.amount_cents ?? 0) - (prior?.transfer ?? 0)),
    credit: Math.max(0, (sale?.credit_cents ?? 0) - (prior?.credit ?? 0)),
  };
  const availableTotal = Object.values(available).reduce((sum, value) => sum + value, 0);
  const target = Math.min(amount, availableTotal);
  let left = target;
  const allocation = { cash: 0, card: 0, transfer: 0, credit: 0 };
  const total = Math.max(1, availableTotal);
  (['cash', 'card', 'transfer', 'credit'] as const).forEach((method, index, methods) => {
    const share = index === methods.length - 1 ? left : Math.min(available[method], Math.round(target * available[method] / total));
    allocation[method] = Math.min(available[method], Math.max(0, share));
    left -= allocation[method];
  });
  if (left > 0) for (const method of ['cash', 'card', 'transfer', 'credit'] as const) {
    const extra = Math.min(left, available[method] - allocation[method]);
    allocation[method] += extra;
    left -= extra;
  }
  return allocation;
}

export async function getOpenSalesDocuments(db: SQLiteDatabase): Promise<SalesDocument[]> {
  await db.runAsync("UPDATE sales_documents SET status = 'expired' WHERE status = 'open' AND expires_at IS NOT NULL AND expires_at < strftime('%Y-%m-%dT%H:%M:%fZ','now')");
  return db.getAllAsync<SalesDocument>("SELECT (SELECT COALESCE(SUM(amount_cents),0) FROM document_payments WHERE document_id=sales_documents.id) paid_cents,id,document_number,kind,status,customer_id,note,customer_name,subtotal_cents,discount_cents,tax_cents,total_cents,created_at,expires_at FROM sales_documents WHERE status='open' ORDER BY created_at DESC LIMIT 50");
}

export async function saveSalesDocument(db: SQLiteDatabase, kind: 'quote'|'layaway', lines: CartLine[], totals: { subtotalCents: number; discountCents: number; taxCents: number; totalCents: number }, customerName: string, customerId: string | null, createdBy = 'Administrador', note = '', initialPayment?: { method: 'cash'|'card'|'transfer'; amount: number }): Promise<void> {
  if (!lines.length || totals.totalCents < 0 || discountInvalid(totals)) throw new Error('Revisa el carrito y sus importes.');
  if (kind === 'layaway' && lines.some((line) => line.quantity > line.stock)) throw new Error('No hay existencia suficiente para apartar esos productos.');
  if (lines.some((line) => !Number.isFinite(line.quantity) || line.quantity <= 0 || !Number.isSafeInteger(line.unitPriceCents) || line.unitPriceCents < 0 || !Number.isFinite(line.inventoryFactor ?? 1) || (line.inventoryFactor ?? 1) <= 0) || getCartTotalCents(lines) !== totals.subtotalCents) throw new Error('Revisa las cantidades y precios del documento.');
  await db.withExclusiveTransactionAsync(async (txn) => {
    if (customerId && !await txn.getFirstAsync('SELECT id FROM customers WHERE id=? AND is_active=1', customerId)) throw new Error('El cliente ya no está activo.');
    if (kind === 'layaway') {
      for (const line of lines) {
        const live = await txn.getFirstAsync<{ stock_quantity: number;tracks_stock:number }>('SELECT stock_quantity,tracks_stock FROM products WHERE id = ? AND is_active = 1', line.productId);
        const reserved = await txn.getFirstAsync<{ quantity: number }>("SELECT COALESCE(SUM(i.inventory_quantity),0) AS quantity FROM sales_document_items i JOIN sales_documents d ON d.id=i.document_id WHERE i.product_id=? AND d.kind='layaway' AND d.status='open'", line.productId);
        const inventoryQuantity = lines.filter((item) => item.productId === line.productId).reduce((sum, item) => sum + item.quantity * (item.inventoryFactor ?? 1), 0);
        if (!live || (live.tracks_stock && live.stock_quantity - (reserved?.quantity ?? 0)+0.000001 < inventoryQuantity)) throw new Error(`Existencia insuficiente para apartar ${line.name}.`);
      }
    }
    const next = await txn.getFirstAsync<{ next: number }>('SELECT COALESCE(MAX(document_number),0)+1 AS next FROM sales_documents');
    const id = Crypto.randomUUID();
    if (initialPayment && (!Number.isSafeInteger(initialPayment.amount) || initialPayment.amount < 0 || initialPayment.amount > totals.totalCents || kind !== 'layaway')) throw new Error('Revisa el anticipo del apartado.');
    const expires = kind === 'quote' ? new Date(Date.now() + 30 * 86400000).toISOString() : null;
    await txn.runAsync('INSERT INTO sales_documents (id,document_number,kind,customer_id,customer_name,subtotal_cents,discount_cents,tax_cents,total_cents,expires_at,note,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', id, next?.next ?? 1, kind, customerId, customerName.trim(), totals.subtotalCents, totals.discountCents, totals.taxCents, totals.totalCents, expires, note.trim(), createdBy);
    if (initialPayment?.amount) { const session = await txn.getFirstAsync<{ id: string }>('SELECT id FROM cash_sessions WHERE closed_at IS NULL'); if (!session) throw new Error('Abre caja para cobrar el anticipo.'); await txn.runAsync('INSERT INTO document_payments(id,document_id,session_id,method,amount_cents,created_by) VALUES(?,?,?,?,?,?)',Crypto.randomUUID(),id,session.id,initialPayment.method,initialPayment.amount,createdBy); }
    for (const line of lines) {
      const factor = line.inventoryFactor ?? 1;
      const product=await txn.getFirstAsync<{tracks_stock:number}>('SELECT tracks_stock FROM products WHERE id=?',line.productId);
      if(!product)throw new Error('Un producto ya no existe.');
      await txn.runAsync('INSERT INTO sales_document_items (id,document_id,product_id,product_name,sku,quantity,unit_name,unit_factor,inventory_quantity,unit_price_cents,line_total_cents,price_reason) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', Crypto.randomUUID(), id, line.productId, line.name, line.sku, line.quantity, line.unitName ?? 'pieza', factor, product.tracks_stock?line.quantity * factor:0, line.unitPriceCents, Math.round(line.unitPriceCents * line.quantity),line.priceReason ?? '');
    }
  });
}

export async function loadSalesDocument(db: SQLiteDatabase, id: string): Promise<{ document: SalesDocument; lines: CartLine[] } | null> {
  const document = await db.getFirstAsync<SalesDocument>('SELECT (SELECT COALESCE(SUM(amount_cents),0) FROM document_payments WHERE document_id=sales_documents.id) paid_cents,id,document_number,kind,status,customer_id,note,customer_name,subtotal_cents,discount_cents,tax_cents,total_cents,created_at,expires_at FROM sales_documents WHERE id=? AND status=\'open\' AND (expires_at IS NULL OR expires_at >= strftime(\'%Y-%m-%dT%H:%M:%fZ\',\'now\'))', id);
  if (!document) return null;
  const items = await db.getAllAsync<{ product_id: string; product_name: string; sku: string | null; quantity: number; unit_name: string; unit_factor: number; unit_price_cents: number; price_reason: string; stock: number; cost: number }>(
    `SELECT i.product_id,i.product_name,i.sku,i.quantity,i.unit_name,i.unit_factor,i.unit_price_cents,i.price_reason,
      CASE WHEN p.tracks_stock=0 THEN 1000000 ELSE MAX(0,(p.stock_quantity-COALESCE((SELECT SUM(ri.inventory_quantity) FROM sales_document_items ri JOIN sales_documents rd ON rd.id=ri.document_id WHERE ri.product_id=p.id AND rd.kind='layaway' AND rd.status='open'),0)+CASE WHEN d.kind='layaway' THEN (SELECT COALESCE(SUM(own.inventory_quantity),0) FROM sales_document_items own WHERE own.document_id=d.id AND own.product_id=p.id) ELSE 0 END)/i.unit_factor) END AS stock,
      p.cost_cents AS cost FROM sales_document_items i JOIN sales_documents d ON d.id=i.document_id JOIN products p ON p.id=i.product_id WHERE i.document_id=?`, id,
  );
  return { document, lines: items.map((i) => ({ productId: i.product_id, name: i.product_name, sku: i.sku, quantity: i.quantity, unitPriceCents: i.unit_price_cents, unitCostCents: i.cost, stock: i.stock, unitName: i.unit_name, inventoryFactor: i.unit_factor,priceReason:i.price_reason })) };
}

export async function cancelSalesDocument(db: SQLiteDatabase, id: string, cancelledBy = 'Administrador'): Promise<void> {
  await db.withExclusiveTransactionAsync(async (txn) => {
    const doc = await txn.getFirstAsync("SELECT id FROM sales_documents WHERE id=? AND status='open'",id);
    if (!doc) throw new Error('El documento ya no está abierto.');
    const paid = await txn.getAllAsync<{ method: string; amount: number }>('SELECT method,SUM(amount_cents) amount FROM document_payments WHERE document_id=? GROUP BY method',id);
    if (paid.length) {
      const session = await txn.getFirstAsync<CashSession>('SELECT * FROM cash_sessions WHERE closed_at IS NULL');
      if (!session) throw new Error('Abre caja para registrar el reembolso de los anticipos.');
      const cash = paid.find((p) => p.method==='cash')?.amount ?? 0;
      if (cash > (await getCashTotals(txn,session)).expectedCashCents) throw new Error('No hay efectivo suficiente para devolver el anticipo.');
      await txn.runAsync('INSERT INTO document_refunds(id,document_id,session_id,cash_cents,card_cents,transfer_cents,created_by) VALUES(?,?,?,?,?,?,?)',Crypto.randomUUID(),id,session.id,cash,paid.find((p) => p.method==='card')?.amount ?? 0,paid.find((p) => p.method==='transfer')?.amount ?? 0,cancelledBy);
      if (cash) await txn.runAsync("INSERT INTO cash_movements(id,session_id,kind,amount_cents,reason,created_by) VALUES(?,?,'out',?,?,?)",Crypto.randomUUID(),session.id,cash,'Reembolso de anticipo de apartado',cancelledBy);
    }
    await txn.runAsync("UPDATE sales_documents SET status='cancelled',cancelled_by=?,cancel_reason='Cancelación manual' WHERE id=? AND status='open'", cancelledBy, id);
  });
}

function discountInvalid(totals: { subtotalCents: number; discountCents: number; taxCents: number; totalCents: number }) {
  return ![totals.subtotalCents, totals.discountCents, totals.taxCents, totals.totalCents].every((n) => Number.isSafeInteger(n) && n >= 0) || totals.discountCents > totals.subtotalCents || totals.subtotalCents - totals.discountCents + totals.taxCents !== totals.totalCents;
}

export async function getSaleReceipt(db: SQLiteDatabase, id: string): Promise<SaleReceipt | null> {
  const sale = await db.getFirstAsync<SaleReceipt>(
    'SELECT s.id, s.ticket_number, s.session_id, s.subtotal_cents, s.discount_cents, s.tax_cents, s.total_cents, s.change_cents, s.created_at, s.status, s.credit_cents,s.deposit_cents, c.name AS customer_name FROM sales s LEFT JOIN customers c ON c.id = s.customer_id WHERE s.id = ?', id,
  );
  if (!sale) return null;
  sale.items = await db.getAllAsync<SaleReceipt['items'][number]>(
    `SELECT i.id,i.product_name,i.sku,i.quantity,i.unit_name,i.unit_factor,i.unit_price_cents,i.price_reason,i.line_total_cents,
     COALESCE((SELECT SUM(ri.quantity) FROM sale_return_items ri JOIN sale_returns r ON r.id=ri.return_id WHERE ri.sale_item_id=i.id),0) AS returned_quantity
     FROM sale_items i WHERE i.sale_id = ?`, id,
  );
  sale.payments = await db.getAllAsync<SaleReceipt['payments'][number]>(
    'SELECT method, amount_cents FROM payments WHERE sale_id = ?', id,
  );
  return sale;
}

async function getCashTotals(db: SQLiteDatabase, session: CashSession): Promise<{ expectedCashCents: number }> {
  const payments = await db.getFirstAsync<{ amount: number }>(
    `SELECT COALESCE(SUM(amount_cents), 0) AS amount FROM (
       SELECT amount_cents FROM payments WHERE session_id = ? AND method = 'cash'
       UNION ALL SELECT amount_cents FROM credit_payments WHERE session_id = ? AND method = 'cash'
       UNION ALL SELECT amount_cents FROM document_payments WHERE session_id = ? AND method = 'cash'
     )`, session.id, session.id, session.id,
  );
  const movements = await db.getFirstAsync<{ cash_in: number; cash_out: number }>(
    `SELECT COALESCE(SUM(CASE WHEN kind = 'in' THEN amount_cents ELSE 0 END), 0) AS cash_in,
            COALESCE(SUM(CASE WHEN kind = 'out' THEN amount_cents ELSE 0 END), 0) AS cash_out
     FROM cash_movements WHERE session_id = ?`, session.id,
  );
  return { expectedCashCents: getExpectedCashCents(session.opening_cash_cents, payments?.amount ?? 0, movements?.cash_in ?? 0, movements?.cash_out ?? 0) };
}
