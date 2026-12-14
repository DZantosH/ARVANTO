import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useFocusEffect } from '@/src/navigation/navigation';
import { useSQLiteContext } from '@/src/native/database';
import { useAppTheme } from '@/src/ui/ThemeProvider';
import { getRecentSales, getSaleReceipt, getOpenCashSession, searchSaleProducts, completeSale, cancelSale, returnSaleItems, getOpenSalesDocuments, saveSalesDocument, loadSalesDocument, cancelSalesDocument, type SalesDocument, type SaleReceipt, type SaleSummary } from '@/src/database/posRepository';
import { formatCurrencyFromCents, parseCurrencyToCents } from '@/src/domain/money';
import { getCartTotalCents, type CartLine } from '@/src/domain/sales';
import { printSaleReceipt, printSalesDocument } from '@/src/infrastructure/printing';
import { CatalogFilters } from '@/components/CatalogFilters';
import { SaleTools, DocumentPaymentModal } from '@/components/SaleTools';
import type { ProductUnit } from '@/src/database/operationsRepository';
import { CustomerPicker } from '@/components/CustomerPicker';
import { native } from '@/src/native/platform';
import { getBusinessSettings } from '@/src/database/settingsRepository';
import { useAuth } from '@/src/ui/AuthProvider';

type ProductRow = { category?:string;brand?:string;location?:string;tracks_stock?:number;units?:ProductUnit[];id: string; name: string; sku: string | null; barcode: string | null; price_cents: number; cost_cents: number; stock_quantity: number; unit_name: string; sale_unit_name: string; sale_unit_factor: number; sale_unit_price_cents: number | null };

export default function SaleScreen() {
  const { theme, styles } = useThemeStyles();
  const db = useSQLiteContext();
  const { user } = useAuth();
  const { width } = useWindowDimensions();
  const [query, setQuery] = useState(''); const [category,setCategory]=useState('');const [brand,setBrand]=useState('');const [saleTool,setSaleTool]=useState<'quick'|'price'|'amount'|null>(null);const [toolLine,setToolLine]=useState<CartLine|null>(null);const [paymentDocument,setPaymentDocument]=useState<SalesDocument|null>(null);const [initialDeposit,setInitialDeposit]=useState('');const [depositMethod,setDepositMethod]=useState<'cash'|'card'|'transfer'>('cash');
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [sales, setSales] = useState<SaleSummary[]>([]);
  const [documents, setDocuments] = useState<SalesDocument[]>([]);
  const [discountInput, setDiscountInput] = useState('0.00');
  const [taxRateInput, setTaxRateInput] = useState('0');
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(null);
  const [documentVisible, setDocumentVisible] = useState(false);
  const [documentName, setDocumentName] = useState('');
  const [documentKind, setDocumentKind] = useState<'quote' | 'layaway'>('quote');
  const [documentCustomerId, setDocumentCustomerId] = useState<string | null>(null);
  const [documentNote, setDocumentNote] = useState('');
  const [documentSaving, setDocumentSaving] = useState(false);
  const documentLock = useRef(false);
  const [editingQuantity, setEditingQuantity] = useState<CartLine | null>(null);
  const [quantityInput, setQuantityInput] = useState('');
  const [quantityError, setQuantityError] = useState('');
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [activeDocument, setActiveDocument] = useState<SalesDocument | null>(null);
  const clearCart = () => { setCart([]); setActiveDocumentId(null); setActiveDocument(null); setDocumentCustomerId(null); setDocumentName(''); setDocumentNote(''); setInitialDeposit(''); setDiscountInput('0.00'); setTaxRateInput('0'); };

  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const [error, setError] = useState('');
  const [openSession, setOpenSession] = useState(false);
  const [checkoutVisible, setCheckoutVisible] = useState(false);
  const [receipt, setReceipt] = useState<SaleReceipt | null>(null);
  const subtotal = useMemo(() => getCartTotalCents(cart), [cart]);
  const discountIsValid = useMemo(() => { try { if (discountInput.trim()) parseCurrencyToCents(discountInput); return true; } catch { return false; } }, [discountInput]);
  const discount = useMemo(() => { try { return discountInput.trim() ? parseCurrencyToCents(discountInput) : 0; } catch { return 0; } }, [discountInput]);
  const taxRate = Number(taxRateInput.replace(',', '.'));
  const tax = Number.isFinite(taxRate) && taxRate >= 0 && taxRate <= 100 ? Math.round(Math.max(0, subtotal - discount) * taxRate / 100) : 0;
  const total = Math.max(0, subtotal - discount + tax);

  const refresh = useCallback(async () => {
    try {
      const [recent, session, openDocs] = await Promise.all([getRecentSales(db), getOpenCashSession(db), getOpenSalesDocuments(db)]);
      setSales(recent);
      setDocuments(openDocs);
      setOpenSession(Boolean(session));
      setCatalogRevision((value) => value + 1);
      setError('');
    } catch {
      setError('No se pudo cargar la información de venta.');
    } finally {
      setLoading(false);
    }
  }, [db]);

  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  useEffect(() => {
    let active = true; setSearching(true);
    const timer = setTimeout(() => {
      void searchSaleProducts(db, query, false, activeDocumentId,category,brand).then((items) => { if (active) setProducts(items); })
        .catch(() => { if (active) setError('No se pudo buscar en el catálogo.'); })
        .finally(() => { if (active) setSearching(false); });
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [db, query, catalogRevision, activeDocumentId,category,brand]);
  const search = (value: string) => setQuery(value);
  useEffect(() => {
    if (!cart.length) { setActiveDocumentId(null); setActiveDocument(null); setDocumentCustomerId(null); setDocumentName(''); setDocumentNote(''); setInitialDeposit(''); setDiscountInput('0.00'); setTaxRateInput('0'); }
  }, [cart.length]);

  const addProduct = (product: ProductRow, alternate: boolean | ProductUnit = false) => {
    const factor = typeof alternate==='object'?alternate.factor:alternate ? product.sale_unit_factor : 1;
    const unitName = typeof alternate==='object'?alternate.name:alternate ? product.sale_unit_name : product.unit_name;
    const unitPrice = typeof alternate==='object'?alternate.price_cents:alternate ? product.sale_unit_price_cents ?? Math.round(product.price_cents * factor) : product.price_cents;
    const unitStock = product.tracks_stock===0?1_000_000:product.stock_quantity / factor;
    if (unitStock < 0.001) { setError(`${product.name} no tiene existencia disponible.`); return; }
    setError('');
    setCart((current) => {
      const requested = current.filter((line) => line.productId === product.id).reduce((sum, line) => sum + line.quantity * (line.inventoryFactor ?? 1), 0) + Math.min(1, Math.floor(unitStock * 1000) / 1000) * factor;
      if (product.tracks_stock!==0 && requested > product.stock_quantity + 0.000001) { setError(`Existencia insuficiente de ${product.name}.`); return current; }
      const existing = current.find((line) => line.productId === product.id && line.unitName === unitName);
      if (existing) {
        if (existing.quantity + Math.min(1, Math.floor(unitStock * 1000) / 1000) > unitStock) { setError(`Existencia insuficiente de ${product.name}.`); return current; }
        return current.map((line) => line.productId === product.id && line.unitName === unitName ? { ...line, quantity: Math.round((line.quantity + Math.min(1, Math.floor(unitStock * 1000) / 1000)) * 1000) / 1000 } : line);
      }
      return [...current, { productId: product.id, name: product.name, sku: product.sku, unitPriceCents: unitPrice, unitCostCents: product.cost_cents, stock: unitStock, quantity: Math.min(1, Math.floor(unitStock * 1000) / 1000), unitName, inventoryFactor: factor }];
    });
  };

  const changeQuantity = (line: CartLine, delta: number) => setCart((current) => current.flatMap((item) => {
    if (item.productId !== line.productId || item.unitName !== line.unitName) return [item];
    const quantity = Math.round((item.quantity + delta) * 1000) / 1000;
    if (quantity <= 0) return [];
    const used = current.filter((other) => other.productId === item.productId && other.unitName !== item.unitName).reduce((sum, other) => sum + other.quantity * (other.inventoryFactor ?? 1), 0);
    if (quantity * (item.inventoryFactor ?? 1) + used > item.stock * (item.inventoryFactor ?? 1) + 0.000001) { setError(`Existencia insuficiente de ${item.name}.`); return [item]; }
    return [{ ...item, quantity }];
  }));

  const applyQuantity = () => {
    if (!editingQuantity) return;
    const raw = quantityInput.trim().replace(',', '.'); const quantity = Number(raw);
    if (!/^\d+(?:\.\d{1,3})?$/.test(raw) || !Number.isFinite(quantity) || quantity < 0 || quantity > 1_000_000) { setQuantityError('Escribe una cantidad válida con hasta 3 decimales.'); return; }
    const used = cart.filter((line) => line.productId === editingQuantity.productId && line.unitName !== editingQuantity.unitName).reduce((sum, line) => sum + line.quantity * (line.inventoryFactor ?? 1), 0);
    const factor = editingQuantity.inventoryFactor ?? 1;
    if (quantity * factor + used > editingQuantity.stock * factor + 0.000001) { setQuantityError('La cantidad supera la existencia disponible.'); return; }
    setCart((current) => current.flatMap((line) => line.productId === editingQuantity.productId && line.unitName === editingQuantity.unitName ? quantity ? [{ ...line, quantity }] : [] : [line]));
    setEditingQuantity(null); setError('');
  };
  const scanProduct = async () => {
    if (scanning) return; setScanning(true);
    try {
      const code = await native.scanBarcode(); if (!code) return;
      const matches = await searchSaleProducts(db, code, true, activeDocumentId);
      const product = matches.find((item) => item.barcode === code);
      if (!product) { setError(`No se encontró un producto activo con el código ${code}.`); return; }
      addProduct(product);
    } catch { setError('No se pudo escanear. Revisa el permiso de cámara.'); }
    finally { setScanning(false); }
  };

  const finishSale = async (payment: { cashCents: number; cardCents: number; transferCents: number; cashTenderedCents: number; customerId: string | null; creditCents: number }) => {
    if (saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    try {
      const result = await completeSale(db, cart, payment, payment.customerId, payment.creditCents, user?.name, { discountCents: discount, taxCents: tax, documentId: activeDocumentId,allowSpecialPrices:user?.role!=='cashier',actorId:user?.id });
      clearCart();
      setCheckoutVisible(false);
      setReceipt(result);
      await refresh();
      setCatalogRevision((value) => value + 1);
    } catch (caught) {
      Alert.alert('No se pudo registrar la venta', caught instanceof Error ? caught.message : 'Revisa los datos y la caja.');
    } finally { saveLock.current = false; setSaving(false); }
  };

  const openReceipt = async (id: string) => {
    const detail = await getSaleReceipt(db, id);
    if (detail) setReceipt(detail);
  };

  const saveDocument = async () => {
    if (documentLock.current || activeDocumentId) return;
    documentLock.current = true; setDocumentSaving(true);
    const kind = documentKind;
    try {
      if (!cart.length) throw new Error('Agrega productos antes de guardar.');
      if (!discountIsValid || discount > subtotal || !Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) throw new Error('Revisa el descuento y la tasa de impuesto.');
      await saveSalesDocument(db, kind, cart, { subtotalCents: subtotal, discountCents: discount, taxCents: tax, totalCents: total }, documentName, documentCustomerId, user?.name, documentNote, kind==='layaway'&&initialDeposit.trim()?{amount:parseCurrencyToCents(initialDeposit),method:depositMethod}:undefined);
      setDocumentVisible(false); clearCart();
      await refresh();
      Alert.alert(kind === 'quote' ? 'Cotización guardada' : 'Apartado guardado', kind === 'quote' ? 'La cotización vence en 30 días.' : 'El inventario queda reservado hasta completar o cancelar el apartado.');
    } catch (caught) { Alert.alert('No se pudo guardar', caught instanceof Error ? caught.message : 'Revisa los datos del documento.'); }
    finally { documentLock.current = false; setDocumentSaving(false); }
  };

  const resumeDocument = async (document: SalesDocument) => {
    try {
      const loaded = await loadSalesDocument(db, document.id);
      if (!loaded) { setError('El documento ya no está abierto.'); await refresh(); return; }
      setCart(loaded.lines); setDiscountInput((loaded.document.discount_cents / 100).toFixed(2));
      setTaxRateInput(loaded.document.subtotal_cents > loaded.document.discount_cents ? (loaded.document.tax_cents * 100 / (loaded.document.subtotal_cents - loaded.document.discount_cents)).toFixed(6) : '0');
      setActiveDocumentId(document.id); setActiveDocument(loaded.document); setDocumentCustomerId(loaded.document.customer_id); setDocumentName(loaded.document.customer_name); setDocumentNote(loaded.document.note); setError('');
    } catch { setError('No se pudo cargar el documento.'); }
  };

  const manageSale = async (action: 'cancel'|'return', selectedLines?: { saleItemId: string; quantity: number }[]) => {
    if (!receipt) return;
    try {
      if (action === 'cancel') await cancelSale(db, receipt.id, 'Cancelación autorizada', user?.name);
      else {
        const remaining = selectedLines?.length ? selectedLines : receipt.items.filter((item) => item.quantity > item.returned_quantity).map((item) => ({ saleItemId: item.id, quantity: item.quantity - item.returned_quantity }));
        if (!remaining.length) { Alert.alert('Sin partidas pendientes', 'Todas las partidas ya fueron devueltas.'); return; }
        await returnSaleItems(db, receipt.id, remaining, 'Devolución de mostrador', user?.name);
      }
      setReceipt(null); await refresh();
      Alert.alert(action === 'cancel' ? 'Venta cancelada' : 'Devolución registrada', 'Se actualizó el inventario, caja y saldo de crédito. Los reembolsos con tarjeta o transferencia deben procesarse en la terminal o banco.');
    } catch (caught) { Alert.alert('No se pudo completar', caught instanceof Error ? caught.message : 'Revisa la venta y la caja abierta.'); }
  };

  return (
    <ScrollView style={styles.page} contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
      <View style={styles.header}>
        <View style={styles.headerCopy}><Text style={styles.eyebrow}>PUNTO DE VENTA</Text><Text style={styles.title}>Nueva venta</Text></View>
        <View style={[styles.shiftBadge, openSession ? styles.shiftOpen : styles.shiftClosed]}><Text style={styles.shiftText}>{openSession ? 'Caja abierta' : 'Caja cerrada'}</Text></View>
      </View>
      {!openSession ? <Pressable onPress={() => Alert.alert('Caja cerrada', 'Abre un turno en la pestaña Caja para comenzar a vender.')} style={styles.notice}><Text style={styles.noticeText}>Abre la caja antes de cobrar una venta.</Text></Pressable> : null}
      <View style={styles.searchBox}><Text style={styles.searchIcon}>⌕</Text><TextInput accessibilityLabel="Buscar producto para vender" value={query} onChangeText={(value) => void search(value)} placeholder="Buscar producto o clave" placeholderTextColor={theme.colors.muted} style={styles.searchInput} autoCorrect={false} /></View>
      <Pressable accessibilityRole="button" disabled={!openSession || scanning} onPress={() => void scanProduct()} style={styles.secondaryButton}><Text style={styles.secondaryText}>{scanning ? 'Escaneando…' : 'Escanear producto con cámara'}</Text></Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <CatalogFilters category={category} brand={brand} onChange={(c,b)=>{setCategory(c);setBrand(b);}} revision={catalogRevision} />
      <Pressable disabled={!openSession} onPress={()=>{setToolLine(null);setSaleTool('quick');}} style={styles.secondaryButton}><Text style={styles.secondaryText}>Agregar concepto rápido / servicio</Text></Pressable>
      <View style={[styles.columns, width < 760 && styles.mobileColumns]}>
        <View style={styles.catalog}><ScrollView nestedScrollEnabled style={{ maxHeight: 320 }} keyboardShouldPersistTaps="handled">
          <Text style={styles.sectionTitle}>{query ? 'Resultados' : 'Catálogo'}</Text>
          {searching ? <ActivityIndicator color={theme.colors.primary} style={styles.loader} /> : products.length ? products.map((product) => (
            <View key={product.id} style={styles.productCard}>
              <Pressable disabled={!openSession} onPress={() => addProduct(product)}>
                <View style={styles.rowBetween}><Text style={styles.productName} numberOfLines={1}>{product.name}</Text><Text style={styles.price}>{formatCurrencyFromCents(product.price_cents)} / {product.unit_name}</Text></View>
                <Text style={styles.meta}>{product.sku ? `Clave ${product.sku}` : 'Sin clave'}{product.barcode ? ` · ${product.barcode}` : ''} · Existencia {product.stock_quantity} {product.unit_name}</Text>
              </Pressable>
              {product.location||product.category||product.brand?<Text style={styles.meta}>{[product.category,product.brand,product.location].filter(Boolean).join(' · ')}</Text>:null}
              {(product.units??[]).map(unit=><Pressable key={unit.name} disabled={!openSession} onPress={()=>addProduct(product,unit)} style={styles.alternateUnit}><Text style={styles.price}>＋ {unit.name} × {unit.factor} · {formatCurrencyFromCents(unit.price_cents)}</Text></Pressable>)}
              {product.sale_unit_name ? <Pressable disabled={!openSession || product.stock_quantity <= 0} onPress={() => addProduct(product, true)} style={styles.alternateUnit}><Text style={styles.price}>＋ {product.sale_unit_name} × {product.sale_unit_factor} · {formatCurrencyFromCents(product.sale_unit_price_cents ?? Math.round(product.price_cents * product.sale_unit_factor))}</Text></Pressable> : null}
            </View>
          )) : <Text style={styles.emptyText}>{query ? 'Sin coincidencias.' : 'No hay productos activos.'}</Text>}
        </ScrollView></View>
        <View style={[styles.cartPanel, width < 760 && styles.mobileCartPanel]}>
          <View style={styles.rowBetween}><Text style={styles.sectionTitle}>Carrito</Text><Pressable disabled={!cart.length && !activeDocumentId} onPress={clearCart}><Text style={styles.clear}>Vaciar</Text></Pressable></View>
          {activeDocumentId ? <View style={styles.notice}><Text style={styles.noticeText}>{activeDocument?.kind === 'layaway' ? 'Apartado' : 'Cotización'} #{activeDocument?.document_number ?? ''} cargado · {documentName || 'Sin cliente'}</Text>{documentNote ? <Text style={styles.meta}>{documentNote}</Text> : null}<Pressable onPress={clearCart} style={{ minHeight: 48, justifyContent: 'center' }}><Text style={styles.clear}>Quitar documento y vaciar</Text></Pressable></View> : null}
          <ScrollView nestedScrollEnabled style={[styles.cartList, { maxHeight: 200 }]} contentContainerStyle={styles.cartContent}>
            {cart.map((line) => <View key={`${line.productId}:${line.unitName ?? 'base'}`} style={styles.cartLine}>
              <Text style={styles.productName} numberOfLines={1}>{line.name} · {line.unitName ?? 'pieza'}</Text>
              <View style={styles.documentActions}><Pressable onPress={()=>{setToolLine(line);setSaleTool('amount');}}><Text style={styles.price}>Vender por importe</Text></Pressable>{user?.role!=='cashier'?<Pressable onPress={()=>{setToolLine(line);setSaleTool('price');}}><Text style={styles.price}>Precio / descuento por partida</Text></Pressable>:null}</View>{line.priceReason?<Text style={styles.meta}>{line.priceReason}</Text>:null}
              <View style={styles.rowBetween}>
                <View style={styles.quantityControls}><Pressable accessibilityLabel={`Quitar una unidad de ${line.name}`} onPress={() => changeQuantity(line, -1)} style={styles.quantityButton}><Text style={styles.quantityButtonText}>−</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel={`Editar cantidad de ${line.name}`} onPress={() => { setEditingQuantity(line); setQuantityInput(String(line.quantity)); setQuantityError(''); }}><Text style={styles.quantity}>{line.quantity} ✎</Text></Pressable><Pressable accessibilityLabel={`Agregar una unidad de ${line.name}`} onPress={() => changeQuantity(line, 1)} style={styles.quantityButton}><Text style={styles.quantityButtonText}>＋</Text></Pressable></View>
                <Text style={styles.lineTotal}>{formatCurrencyFromCents(Math.round(line.unitPriceCents * line.quantity))}</Text>
              </View>
            </View>)}
            {!cart.length ? <Text style={styles.emptyText}>Agrega productos para empezar.</Text> : null}
          </ScrollView>
          <View style={styles.adjustmentRow}><Text style={styles.fieldLabel}>Descuento ($)</Text><TextInput value={discountInput} onChangeText={setDiscountInput} keyboardType="decimal-pad" style={styles.adjustmentInput} /></View>
          <View style={styles.adjustmentRow}><Text style={styles.fieldLabel}>Impuesto (%)</Text><TextInput value={taxRateInput} onChangeText={setTaxRateInput} keyboardType="decimal-pad" style={styles.adjustmentInput} /></View>
          <Text style={styles.meta}>Subtotal {formatCurrencyFromCents(subtotal)} · Desc. {formatCurrencyFromCents(discount)} · Imp. {formatCurrencyFromCents(tax)}</Text>
          <View style={styles.totalRow}><Text style={styles.totalLabel}>Total</Text><Text style={styles.total}>{formatCurrencyFromCents(total)}</Text></View>
          {activeDocument?.paid_cents?<Text style={styles.meta}>Anticipos {formatCurrencyFromCents(activeDocument.paid_cents)} · Saldo {formatCurrencyFromCents(Math.max(0,total-activeDocument.paid_cents))}</Text>:null}
          <View style={styles.documentActions}><Pressable disabled={!cart.length || !!activeDocumentId} onPress={() => { setDocumentKind('quote'); setDocumentVisible(true); }} style={styles.secondaryButton}><Text style={styles.secondaryText}>Cotizar</Text></Pressable><Pressable disabled={!cart.length || !!activeDocumentId} onPress={() => { setDocumentKind('layaway'); setDocumentVisible(true); }} style={styles.secondaryButton}><Text style={styles.secondaryText}>Apartar</Text></Pressable></View>
          <Pressable disabled={!openSession || !cart.length || saving || !discountIsValid || discount > subtotal || !Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100} onPress={() => setCheckoutVisible(true)} style={[styles.primaryButton, (!openSession || !cart.length || !discountIsValid || discount > subtotal || !Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) && styles.disabled]}><Text style={styles.primaryButtonText}>{saving ? 'Guardando…' : 'Cobrar'}</Text></Pressable>
        </View>
      </View>
      {documents.length ? <View style={styles.history}><Text style={styles.sectionTitle}>Cotizaciones y apartados abiertos</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.salesStrip}>{documents.map((doc) => <View key={doc.id} style={styles.documentChip}><Text style={styles.saleChipTitle}>{doc.kind === 'quote' ? 'Cotización' : 'Apartado'} #{doc.document_number}</Text><Text style={styles.meta}>{doc.customer_name || 'Sin cliente'} · Total {formatCurrencyFromCents(doc.total_cents)} · Abonado {formatCurrencyFromCents(doc.paid_cents)} · Saldo {formatCurrencyFromCents(doc.total_cents-doc.paid_cents)}</Text>{doc.kind==='layaway'?<Pressable onPress={()=>setPaymentDocument(doc)}><Text style={styles.price}>Abonos y seguimiento</Text></Pressable>:null}<View style={styles.documentActions}><Pressable onPress={() => { if (cart.length) Alert.alert('Cargar documento', 'Se reemplazará el carrito actual. El documento anterior seguirá abierto.', [{ text: 'Volver', style: 'cancel' }, { text: 'Cargar', onPress: () => void resumeDocument(doc) }]); else void resumeDocument(doc); }}><Text style={styles.price}>Cargar</Text></Pressable><Pressable onPress={() => { void loadSalesDocument(db, doc.id).then((loaded) => loaded && getBusinessSettings(db).then((business) => printSalesDocument(loaded.document, loaded.lines, business))).catch(() => Alert.alert('Impresión no disponible', 'No se pudo preparar el documento.')); }}><Text style={styles.price}>Imprimir</Text></Pressable><Pressable onPress={() => Alert.alert('Cancelar documento', 'Se liberará la reserva y se registrará el reembolso de todos los anticipos. Devuelve los pagos con tarjeta o transferencia en la terminal o banco.', [{ text: 'Volver' }, { text: 'Cancelar documento', style: 'destructive', onPress: () => { void cancelSalesDocument(db, doc.id, user?.name).then(() => { if (activeDocumentId === doc.id) clearCart(); return refresh(); }).catch(() => Alert.alert('Error', 'No se pudo cancelar el documento.')); } }])}><Text style={styles.clear}>Cancelar</Text></Pressable></View></View>)}</ScrollView></View> : null}
      <View style={styles.history}>
        <View style={styles.rowBetween}><Text style={styles.sectionTitle}>Ventas recientes</Text><Text style={styles.meta}>Últimas 30</Text></View>
        {loading ? <ActivityIndicator color={theme.colors.primary} /> : sales.length ? <FlatList horizontal data={sales} keyExtractor={(sale) => sale.id} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.salesStrip} renderItem={({ item }) => <Pressable onPress={() => void openReceipt(item.id)} style={styles.saleChip}><Text style={styles.saleChipTitle}>Ticket #{item.ticket_number}</Text><Text style={styles.saleChipAmount}>{formatCurrencyFromCents(item.total_cents)}</Text></Pressable>} /> : <Text style={styles.emptyText}>Aún no hay ventas registradas.</Text>}
      </View>
      {checkoutVisible ? <CheckoutModal visible totalCents={Math.max(0,total-(activeDocument?.paid_cents??0))} saving={saving} initialCustomerId={documentCustomerId} initialCustomerName={documentName} onClose={() => { if (!saving) setCheckoutVisible(false); }} onSubmit={finishSale} /> : null}
      {documentVisible ? <DocumentModal kind={documentKind} saving={documentSaving} initialDeposit={initialDeposit} setInitialDeposit={setInitialDeposit} depositMethod={depositMethod} setDepositMethod={setDepositMethod} customerId={documentCustomerId} setCustomerId={setDocumentCustomerId} note={documentNote} setNote={setDocumentNote} onClose={() => { if (!documentSaving) setDocumentVisible(false); }} onSave={saveDocument} customerName={documentName} setCustomerName={setDocumentName} /> : null}
      {saleTool?<SaleTools kind={saleTool} line={toolLine} onClose={()=>setSaleTool(null)} onApply={(line)=>{setCart(current=>toolLine?current.map(item=>item.productId===toolLine.productId&&item.unitName===toolLine.unitName?line:item):[...current,line]);setSaleTool(null);}}/>:null}
      {paymentDocument?<DocumentPaymentModal document={paymentDocument} onClose={()=>setPaymentDocument(null)} onChanged={async()=>{await refresh();if(activeDocumentId===paymentDocument.id){const loaded=await loadSalesDocument(db,paymentDocument.id);if(loaded)setActiveDocument(loaded.document);}}}/>:null}
      {editingQuantity ? <Modal visible transparent animationType="fade" onRequestClose={() => setEditingQuantity(null)}><View style={[styles.modalPage, { justifyContent: 'center' }]}><Text style={styles.modalTitle}>Cantidad · {editingQuantity.name}</Text><Text style={styles.help}>Unidad: {editingQuantity.unitName} · Hasta 3 decimales. Cero quita la partida.</Text><TextInput accessibilityLabel="Cantidad a vender" autoFocus value={quantityInput} onChangeText={setQuantityInput} keyboardType="decimal-pad" style={styles.input} />{quantityError ? <Text style={styles.error}>{quantityError}</Text> : null}<View style={styles.modalActions}><Pressable onPress={() => setEditingQuantity(null)} style={styles.secondaryButton}><Text style={styles.secondaryText}>Volver</Text></Pressable><Pressable onPress={applyQuantity} style={styles.primaryButton}><Text style={styles.primaryButtonText}>Aplicar cantidad</Text></Pressable></View></View></Modal> : null}
      {receipt ? <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} onCancel={() => void manageSale('cancel')} onReturn={(lines) => void manageSale('return', lines)} canManage={user?.role !== 'cashier'} /> : null}
    </ScrollView>
  );
}

function CheckoutModal({ visible, totalCents, saving, initialCustomerId, initialCustomerName, onClose, onSubmit }: { visible: boolean; totalCents: number; saving: boolean; initialCustomerId: string | null; initialCustomerName: string; onClose: () => void; onSubmit: (payment: { cashCents: number; cardCents: number; transferCents: number; cashTenderedCents: number; customerId: string | null; creditCents: number }) => Promise<void> }) {
  const { styles } = useThemeStyles();
  const [cash, setCash] = useState(''); const [card, setCard] = useState(''); const [transfer, setTransfer] = useState(''); const [tendered, setTendered] = useState(''); const [credit, setCredit] = useState(''); const [customerId, setCustomerId] = useState<string | null>(initialCustomerId); const [error, setError] = useState('');
  const parse = (value: string) => value.trim() ? parseCurrencyToCents(value) : 0;
  const submit = async () => {
    try {
      const cashCents = parse(cash); const cardCents = parse(card); const transferCents = parse(transfer);
      const creditCents = parse(credit);
      const cashTenderedCents = cash.trim() ? (tendered.trim() ? parse(tendered) : cashCents) : 0;
      if (cashCents + cardCents + transferCents + creditCents !== totalCents) { setError('La suma de los pagos y crédito debe ser igual al total.'); return; }
      if (creditCents > 0 && !customerId) { setError('Selecciona un cliente para la parte a crédito.'); return; }
      if (cashTenderedCents < cashCents) { setError('El efectivo recibido no cubre el importe en efectivo.'); return; }
      setError(''); await onSubmit({ cashCents, cardCents, transferCents, cashTenderedCents, customerId, creditCents });
    } catch { setError('Escribe importes válidos con hasta dos decimales.'); }
  };
  return <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
    <ScrollView contentContainerStyle={[styles.modalPage, { flex: 0, flexGrow: 1 }]} keyboardShouldPersistTaps="handled"><Text style={styles.eyebrow}>CONFIRMAR COBRO</Text><Text style={styles.modalTitle}>Total {formatCurrencyFromCents(totalCents)}</Text>
      <Text style={styles.fieldLabel}>Efectivo aplicado</Text><TextInput value={cash} onChangeText={setCash} placeholder="0.00" keyboardType="decimal-pad" style={styles.input} />
      <Text style={styles.fieldLabel}>Tarjeta</Text><TextInput value={card} onChangeText={setCard} placeholder="0.00" keyboardType="decimal-pad" style={styles.input} />
      <Text style={styles.fieldLabel}>Transferencia</Text><TextInput value={transfer} onChangeText={setTransfer} placeholder="0.00" keyboardType="decimal-pad" style={styles.input} />
      <Text style={styles.fieldLabel}>A crédito</Text><TextInput value={credit} onChangeText={setCredit} placeholder="0.00" keyboardType="decimal-pad" style={styles.input} />
      <Text style={styles.fieldLabel}>Cliente (obligatorio para crédito)</Text><CustomerPicker disabled={saving} selectedId={customerId} selectedName={customerId === initialCustomerId ? initialCustomerName : undefined} onSelect={(customer) => setCustomerId(customer?.id ?? null)} />
      <Text style={styles.fieldLabel}>Efectivo recibido (para calcular cambio)</Text><TextInput value={tendered} onChangeText={setTendered} placeholder="Igual al efectivo aplicado" keyboardType="decimal-pad" style={styles.input} />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={styles.modalActions}><Pressable disabled={saving} onPress={onClose} style={styles.secondaryButton}><Text style={styles.secondaryText}>Volver</Text></Pressable><Pressable disabled={saving} onPress={() => void submit()} style={styles.primaryButton}><Text style={styles.primaryButtonText}>{saving ? 'Guardando…' : 'Confirmar venta'}</Text></Pressable></View>
      <Text style={styles.help}>Captura efectivo, tarjeta o transferencia. Para un pago mixto, distribuye el total entre los campos.</Text>
    </ScrollView>
  </Modal>;
}

function ReceiptModal({ receipt, onClose, onCancel, onReturn, canManage }: { receipt: SaleReceipt | null; onClose: () => void; onCancel: () => void; onReturn: (lines: { saleItemId: string; quantity: number }[]) => void; canManage: boolean }) {
  const { styles } = useThemeStyles();
  const db = useSQLiteContext();
  const [printing, setPrinting] = useState(false);
  const [returnSelection, setReturnSelection] = useState<Record<string, string>>({});
  const print = async () => {
    if (!receipt || printing) return;
    setPrinting(true);
    try { await printSaleReceipt(receipt, await getBusinessSettings(db)); }
    catch { Alert.alert('Impresión no disponible', 'Revisa que el dispositivo tenga configurado un servicio de impresión.'); }
    finally { setPrinting(false); }
  };
  return <Modal visible={Boolean(receipt)} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
    {receipt ? <ScrollView contentContainerStyle={styles.receiptPage}><Text style={styles.eyebrow}>{receipt.status === 'cancelled' ? 'VENTA CANCELADA' : 'DETALLE DE VENTA'}</Text><Text style={styles.modalTitle}>Ticket #{receipt.ticket_number}</Text><Text style={styles.receiptDate}>{new Date(receipt.created_at).toLocaleString('es-MX')}</Text>
      {receipt.items.map((item) => <View key={item.id} style={styles.receiptLine}><View style={{ flex: 1 }}><Text style={styles.productName}>{item.product_name}</Text><Text style={styles.meta}>{item.quantity} {item.unit_name} × {formatCurrencyFromCents(item.unit_price_cents)} · Devuelto {item.returned_quantity}</Text></View><Text style={styles.lineTotal}>{formatCurrencyFromCents(item.line_total_cents)}</Text>{canManage && receipt.status === 'completed' && item.quantity > item.returned_quantity ? <TextInput accessibilityLabel={`Cantidad a devolver de ${item.product_name}`} value={returnSelection[item.id] ?? ''} onChangeText={(value) => setReturnSelection((v) => ({ ...v, [item.id]: value }))} placeholder="0" keyboardType="decimal-pad" style={styles.returnInput} /> : null}</View>)}
      {receipt.discount_cents ? <Text style={styles.meta}>Descuento · {formatCurrencyFromCents(receipt.discount_cents)}</Text> : null}
      {receipt.tax_cents ? <Text style={styles.meta}>Impuestos · {formatCurrencyFromCents(receipt.tax_cents)}</Text> : null}
      <View style={styles.totalRow}><Text style={styles.totalLabel}>Total</Text><Text style={styles.total}>{formatCurrencyFromCents(receipt.total_cents)}</Text></View>
      {receipt.payments.map((payment) => <Text key={payment.method} style={styles.meta}>{payment.method === 'cash' ? 'Efectivo' : payment.method === 'card' ? 'Tarjeta' : 'Transferencia'} · {formatCurrencyFromCents(payment.amount_cents)}</Text>)}
      {receipt.change_cents ? <Text style={styles.change}>Cambio · {formatCurrencyFromCents(receipt.change_cents)}</Text> : null}
      {receipt.deposit_cents?<Text style={styles.change}>Anticipos aplicados · {formatCurrencyFromCents(receipt.deposit_cents)}</Text>:null}
      {receipt.credit_cents ? <Text style={styles.change}>Saldo a crédito · {formatCurrencyFromCents(receipt.credit_cents)}</Text> : null}
      {canManage && receipt.status === 'completed' ? <View style={styles.documentActions}><Pressable onPress={() => { const lines = Object.entries(returnSelection).map(([saleItemId, raw]) => ({ saleItemId, quantity: Number(raw.replace(',', '.')) })).filter((line) => Number.isFinite(line.quantity) && line.quantity > 0); if (!lines.length) { Alert.alert('Selecciona partidas', 'Escribe las cantidades que devolverás.'); return; } Alert.alert('Devolución', '¿Registrar las cantidades seleccionadas?', [{ text: 'Volver' }, { text: 'Confirmar devolución', onPress: () => onReturn(lines) }]); }} style={styles.secondaryButton}><Text style={styles.secondaryText}>Devolver seleccionadas</Text></Pressable><Pressable onPress={() => Alert.alert('Cancelar venta', 'Se restaurará el inventario y se registrará el reembolso en efectivo.', [{ text: 'Volver' }, { text: 'Cancelar venta', style: 'destructive', onPress: onCancel }])} style={styles.secondaryButton}><Text style={styles.clear}>Cancelar venta</Text></Pressable></View> : null}
      <Pressable disabled={printing} onPress={() => void print()} style={[styles.primaryButton, { marginBottom: 9 }]}><Text style={styles.primaryButtonText}>{printing ? 'Abriendo impresión…' : 'Imprimir ticket'}</Text></Pressable>
      <Pressable onPress={onClose} style={styles.primaryButton}><Text style={styles.primaryButtonText}>Listo</Text></Pressable>
    </ScrollView> : null}
  </Modal>;
}

function DocumentModal({ kind, saving, initialDeposit,setInitialDeposit,depositMethod,setDepositMethod,customerId, setCustomerId, note, setNote, onClose, onSave, customerName, setCustomerName }: { kind: 'quote' | 'layaway'; saving: boolean; initialDeposit:string;setInitialDeposit:(value:string)=>void;depositMethod:'cash'|'card'|'transfer';setDepositMethod:(value:'cash'|'card'|'transfer')=>void; customerId: string | null; setCustomerId: (value: string | null) => void; note: string; setNote: (value: string) => void; onClose: () => void; onSave: () => Promise<void>; customerName: string; setCustomerName: (value: string) => void }) {
  const { styles } = useThemeStyles();
  return <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}><ScrollView contentContainerStyle={[styles.modalPage, { flex: 0, flexGrow: 1 }]} keyboardShouldPersistTaps="handled">
    <Text style={styles.eyebrow}>DOCUMENTO DE VENTA</Text><Text style={styles.modalTitle}>{kind === 'quote' ? 'Guardar cotización' : 'Guardar apartado'}</Text>
    <Text style={styles.fieldLabel}>Cliente registrado (opcional)</Text>
    <CustomerPicker disabled={saving} selectedId={customerId} selectedName={customerName} onSelect={(customer) => { setCustomerId(customer?.id ?? null); setCustomerName(customer?.name ?? ''); }} />
    <Text style={styles.fieldLabel}>Nombre del cliente</Text><TextInput accessibilityLabel="Nombre del cliente del documento" editable={!saving && !customerId} value={customerName} onChangeText={setCustomerName} maxLength={100} placeholder="Cliente" style={styles.input} />
    <Text style={styles.fieldLabel}>Notas u observaciones</Text><TextInput accessibilityLabel="Notas del documento" editable={!saving} value={note} onChangeText={setNote} maxLength={500} multiline style={styles.input} />
    {kind==='layaway'?<><Text style={styles.fieldLabel}>Anticipo (opcional)</Text><TextInput accessibilityLabel="Anticipo del apartado" value={initialDeposit} onChangeText={setInitialDeposit} keyboardType="decimal-pad" style={styles.input}/><View style={styles.documentActions}>{(['cash','card','transfer'] as const).map(method=><Pressable key={method} onPress={()=>setDepositMethod(method)}><Text style={styles.price}>{depositMethod===method?'✓ ':''}{method==='cash'?'Efectivo':method==='card'?'Tarjeta':'Transferencia'}</Text></Pressable>)}</View></>:null}
    <Text style={styles.help}>{kind === 'quote' ? 'La cotización vence en 30 días y no reserva inventario.' : 'El apartado reserva inventario hasta que lo canceles o completes la venta.'}</Text>
    <View style={styles.modalActions}><Pressable disabled={saving} onPress={onClose} style={styles.secondaryButton}><Text style={styles.secondaryText}>Volver</Text></Pressable><Pressable disabled={saving} onPress={() => void onSave()} style={styles.primaryButton}><Text style={styles.primaryButtonText}>{saving ? 'Guardando…' : kind === 'quote' ? 'Guardar cotización' : 'Guardar apartado'}</Text></Pressable></View>
  </ScrollView></Modal>;
}

function useThemeStyles() {
  const { theme } = useAppTheme();
  const styles = useMemo(() => StyleSheet.create({
  adjustmentRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, adjustmentInput: { color: theme.colors.text, backgroundColor: theme.colors.background, borderColor: theme.colors.border, borderWidth: 1, borderRadius: theme.radius.control, minWidth: 90, minHeight: 40, textAlign: 'right', paddingHorizontal: 9 }, documentActions: { flexDirection: 'row', gap: 8, marginVertical: 5 }, documentChip: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.control, borderWidth: 1, borderColor: theme.colors.border, padding: 10, minWidth: 180 }, returnInput: { color: theme.colors.text, backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderWidth: 1, borderRadius: theme.radius.control, minWidth: 55, minHeight: 44, textAlign: 'center', paddingHorizontal: 5 }, alternateUnit: { paddingTop: 9, marginTop: 7, borderTopWidth: 1, borderColor: theme.colors.border },
  page: { flex: 1, backgroundColor: theme.colors.background, padding: 16, maxWidth: 1000, width: '100%', alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }, headerCopy: { flex: 1 }, eyebrow: { color: theme.colors.primaryText, fontSize: 10, letterSpacing: 1.4, fontWeight: '800' }, title: { color: theme.colors.text, fontSize: 26, fontWeight: '800', marginTop: 3 }, shiftBadge: { borderRadius: theme.radius.control, paddingHorizontal: 11, paddingVertical: 8 }, shiftOpen: { backgroundColor: theme.colors.primarySoft }, shiftClosed: { backgroundColor: theme.colors.dangerSoft }, shiftText: { color: theme.colors.primaryText, fontSize: 11, fontWeight: '800' }, notice: { padding: 10, backgroundColor: theme.colors.warningSoft, borderRadius: theme.radius.control, marginBottom: 9 }, noticeText: { color: theme.colors.warning, fontSize: 12, fontWeight: '700' }, searchBox: { minHeight: 46, borderRadius: theme.radius.control, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, marginBottom: 10 }, searchIcon: { fontSize: 22, color: theme.colors.muted, marginRight: 8 }, searchInput: { flex: 1, color: theme.colors.text, fontSize: 14 }, error: { color: theme.colors.danger, fontSize: 12, marginBottom: 7 }, columns: { flexDirection: 'row', gap: 10, minHeight: 260 }, mobileColumns: { flexDirection: 'column' }, catalog: { flex: 1.15, minWidth: 0 }, cartPanel: { flex: 0.85, minWidth: 0, backgroundColor: theme.colors.surface, borderRadius: theme.radius.control, borderWidth: 1, borderColor: theme.colors.border, padding: 12 }, mobileCartPanel: { flex: 0, minHeight: 220 }, sectionTitle: { color: theme.colors.text, fontSize: 15, fontWeight: '800', marginBottom: 9 }, loader: { marginTop: 30 }, productCard: { minHeight: 58, paddingVertical: 10, paddingHorizontal: 4, borderBottomWidth: 1, borderColor: theme.colors.border, marginBottom: 2 }, rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }, productName: { color: theme.colors.text, fontSize: 13, fontWeight: '700', flex: 1 }, price: { color: theme.colors.primaryText, fontSize: 13, fontWeight: '800' }, meta: { color: theme.colors.muted, fontSize: 10, marginTop: 4 }, emptyText: { color: theme.colors.muted, fontSize: 12, marginVertical: 10 }, clear: { color: theme.colors.danger, fontSize: 11, fontWeight: '700' }, cartList: { flex: 1 }, cartContent: { gap: 9 }, cartLine: { borderBottomWidth: 1, borderColor: theme.colors.border, paddingBottom: 8, gap: 7 }, quantityControls: { flexDirection: 'row', alignItems: 'center', gap: 10 }, quantityButton: { backgroundColor: theme.colors.primarySoft, width: 44, height: 44, borderRadius: theme.radius.control, justifyContent: 'center', alignItems: 'center' }, quantityButtonText: { color: theme.colors.primaryText, fontSize: 17, fontWeight: '800' }, quantity: { minHeight: 44, paddingVertical: 12, minWidth: 60, color: theme.colors.text, fontWeight: '700', textAlign: 'center' }, lineTotal: { color: theme.colors.text, fontSize: 12, fontWeight: '800' }, totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 11, borderTopWidth: 1, borderColor: theme.colors.border, marginTop: 8 }, totalLabel: { color: theme.colors.text, fontWeight: '700', fontSize: 14 }, total: { color: theme.colors.primaryText, fontWeight: '900', fontSize: 19 }, primaryButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.control, backgroundColor: theme.colors.primary, paddingHorizontal: 15 }, primaryButtonText: { color: theme.colors.onPrimary, fontWeight: '800', fontSize: 14 }, disabled: { opacity: 0.45 }, history: { paddingTop: 10, maxHeight: 110 }, salesStrip: { gap: 8 }, saleChip: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.control, borderWidth: 1, borderColor: theme.colors.border, paddingHorizontal: 13, paddingVertical: 9, minWidth: 118 }, saleChipTitle: { color: theme.colors.muted, fontSize: 10 }, saleChipAmount: { color: theme.colors.text, fontWeight: '800', marginTop: 4 }, modalPage: { flex: 1, padding: 22, backgroundColor: theme.colors.background }, modalTitle: { color: theme.colors.text, fontSize: 25, fontWeight: '900', marginTop: 5, marginBottom: 14 }, fieldLabel: { color: theme.colors.text, fontSize: 12, fontWeight: '700', marginTop: 9, marginBottom: 5 }, input: { backgroundColor: theme.colors.surface, minHeight: 47, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.control, paddingHorizontal: 12, color: theme.colors.text, fontSize: 15 }, modalActions: { flexDirection: 'row', gap: 10, marginTop: 18 }, secondaryButton: { minHeight: 48, flex: 0.7, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.control, backgroundColor: theme.colors.background }, secondaryText: { color: theme.colors.text, fontWeight: '700' }, help: { color: theme.colors.muted, fontSize: 11, marginTop: 14, lineHeight: 17 }, receiptPage: { flexGrow: 1, padding: 22, backgroundColor: theme.colors.background }, receiptDate: { color: theme.colors.muted, fontSize: 12, marginBottom: 15 }, receiptLine: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderColor: theme.colors.border }, change: { color: theme.colors.primaryText, fontWeight: '700', marginVertical: 12 },
}), [theme]);
  return { theme, styles };
}
