import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { getCustomers, type Customer } from '@/src/database/businessRepository';
import { useSQLiteContext } from '@/src/native/database';
import { useAppTheme } from '@/src/ui/ThemeProvider';

export function CustomerPicker({ selectedId, selectedName, disabled = false, onSelect }: { selectedId: string | null; selectedName?: string; disabled?: boolean; onSelect: (customer: Customer | null) => void }) {
  const db = useSQLiteContext(); const { theme } = useAppTheme();
  const [pickedName, setPickedName] = useState(''); const [query, setQuery] = useState(''); const [customers, setCustomers] = useState<Customer[]>([]); const [error, setError] = useState(''); const [loading, setLoading] = useState(true); const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true; setLoading(true); setError('');
    const timer = setTimeout(() => {
      void getCustomers(db, query, true).then((items) => { if (active) setCustomers(items); })
        .catch(() => { if (active) setError('No se pudieron cargar los clientes.'); }).finally(() => { if (active) setLoading(false); });
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [db, query, retry]);
  return <View>
    <TextInput accessibilityLabel="Buscar cliente registrado" editable={!disabled} value={query} onChangeText={setQuery} placeholder="Buscar cliente por nombre o teléfono" placeholderTextColor={theme.colors.muted} style={{ minHeight: 48, padding: 10, color: theme.colors.text, borderColor: theme.colors.border, borderWidth: 1 }} />
    {selectedId ? <Text style={{ color: theme.colors.primaryText, marginVertical: 8 }}>Cliente seleccionado: {pickedName || selectedName || customers.find((item) => item.id === selectedId)?.name || 'Cliente del documento'}</Text> : null}
    {loading ? <ActivityIndicator color={theme.colors.primary} /> : error ? <Pressable onPress={() => setRetry((value) => value + 1)}><Text style={{ color: theme.colors.danger }}>{error} Reintentar</Text></Pressable> : <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
      {customers.map((customer) => <Pressable key={customer.id} accessibilityRole="button" disabled={disabled} onPress={() => { setPickedName(customer.name); onSelect(customer); }} style={{ padding: 12, minHeight: 48, borderWidth: 1, borderColor: customer.id === selectedId ? theme.colors.primary : theme.colors.border, backgroundColor: theme.colors.surface }}><Text style={{ color: theme.colors.text }}>{customer.id === selectedId ? '✓ ' : ''}{customer.name}</Text><Text style={{ color: theme.colors.muted }}>{customer.phone}</Text></Pressable>)}
      {!customers.length ? <Text style={{ color: theme.colors.muted }}>Sin clientes activos coincidentes.</Text> : null}
    </ScrollView>}
    {customers.length === 100 ? <Text style={{ color: theme.colors.muted }}>Se muestran 100 clientes. Escribe el nombre o teléfono para acotar la búsqueda.</Text> : null}
    <Pressable disabled={disabled} onPress={() => { setPickedName(''); onSelect(null); }} style={{ minHeight: 48, justifyContent: 'center' }}><Text style={{ color: theme.colors.primaryText }}>Sin cliente registrado</Text></Pressable>
  </View>;
}
