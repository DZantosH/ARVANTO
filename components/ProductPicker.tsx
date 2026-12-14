import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { useSQLiteContext } from '@/src/native/database';
import { getActiveProductOptions, type ProductOption } from '@/src/database/businessRepository';
import { formatCurrencyFromCents } from '@/src/domain/money';
import { useAppTheme } from '@/src/ui/ThemeProvider';

// A bounded page keeps purchase and inventory forms usable with large catalogs.
export function ProductPicker({ onSelect, selectedId, revision = 0, showCost = false }: { onSelect: (product: ProductOption) => void; selectedId?: string; revision?: number; showCost?: boolean }) {
  const db = useSQLiteContext(); const { theme } = useAppTheme();
  const [query, setQuery] = useState(''); const [page, setPage] = useState(0);
  const [result, setResult] = useState<{ products: ProductOption[]; more: boolean }>({ products: [], more: false });
  const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true; setLoading(true); setError('');
    const timer = setTimeout(() => {
      void getActiveProductOptions(db, query, page * 50).then((products) => { if (active) setResult({ products: products.slice(0, 50), more: products.length > 50 }); })
        .catch(() => { if (active) setError('No se pudo cargar el catálogo.'); }).finally(() => { if (active) setLoading(false); });
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [db, query, page, revision, retry]);
  const button = { minHeight: 48, padding: 10, justifyContent: 'center' as const };
  return <View>
    <TextInput accessibilityLabel="Buscar productos" value={query} onChangeText={(value) => { setQuery(value); setPage(0); }} placeholder="Buscar por nombre, SKU o código de barras" placeholderTextColor={theme.colors.muted} style={{ minHeight: 48, padding: 10, color: theme.colors.text, borderWidth: 1, borderColor: theme.colors.border, marginVertical: 8 }} />
    {loading ? <ActivityIndicator color={theme.colors.primary} /> : error ? <Pressable onPress={() => setRetry((value) => value + 1)} style={button}><Text style={{ color: theme.colors.danger }}>{error} Toca para reintentar.</Text></Pressable> : <>
      {result.products.map((product) => <Pressable key={product.id} accessibilityRole="button" onPress={() => onSelect(product)} style={{ ...button, borderBottomWidth: 1, borderColor: theme.colors.border, backgroundColor: selectedId === product.id ? theme.colors.primarySoft : theme.colors.surface }}><Text style={{ color: theme.colors.text, fontWeight: '700' }}>{product.name}</Text><Text style={{ color: theme.colors.muted }}>{product.sku || 'Sin clave'}{product.barcode ? ` · ${product.barcode}` : ''} · {product.stock_quantity} {product.unit_name}{showCost ? ` · Costo ${formatCurrencyFromCents(product.cost_cents)} / ${product.unit_name}` : ''}</Text></Pressable>)}
      {!result.products.length ? <Text style={{ color: theme.colors.muted }}>Sin productos coincidentes.</Text> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Pressable disabled={page === 0} onPress={() => setPage((value) => value - 1)} style={button}><Text style={{ color: page ? theme.colors.primaryText : theme.colors.muted }}>Anterior</Text></Pressable><Text style={{ color: theme.colors.muted, padding: 14 }}>Página {page + 1}</Text><Pressable disabled={!result.more} onPress={() => setPage((value) => value + 1)} style={button}><Text style={{ color: result.more ? theme.colors.primaryText : theme.colors.muted }}>Siguiente</Text></Pressable></View>
    </>}
  </View>;
}
