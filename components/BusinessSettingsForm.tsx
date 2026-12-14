import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from '@/src/navigation/navigation';
import { useSQLiteContext } from '@/src/native/database';
import { getBusinessSettings, saveBusinessSettings, type BusinessSettings } from '@/src/database/settingsRepository';
import { useAppTheme } from '@/src/ui/ThemeProvider';
import { useAuth } from '@/src/ui/AuthProvider';

const fields = [
  { key: 'business_name', label: 'Nombre del negocio', length: 100 },
  { key: 'tax_id', label: 'RFC', length: 13 },
  { key: 'phone', label: 'Teléfono', length: 40 },
  { key: 'address', label: 'Dirección', length: 240 },
  { key: 'receipt_footer', label: 'Mensaje al pie del ticket', length: 240 },
] as const;
export function BusinessSettingsForm() {
  const db = useSQLiteContext(); const { theme } = useAppTheme(); const { user } = useAuth();
  const [values, setValues] = useState<BusinessSettings | null>(null); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false); const [failed, setFailed] = useState(false);
  const load = useCallback(async () => { try { setValues(await getBusinessSettings(db)); setFailed(false); } catch { setFailed(true); setMessage('No se pudo cargar el negocio.'); } }, [db]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const save = async () => {
    if (!values || busy) return; setBusy(true); setMessage('');
    try { await saveBusinessSettings(db, values, user); setMessage('Datos del negocio guardados.'); }
    catch (cause) { setMessage(cause instanceof Error ? cause.message : 'No se pudieron guardar los datos.'); }
    finally { setBusy(false); }
  };
  return <View style={{ marginTop: 24 }}>
    <Text style={{ color: theme.colors.text, fontSize: 16, fontWeight: '800' }}>Datos del negocio</Text>
    {values ? <>
      {fields.map((field) => <View key={field.key} style={{ marginTop: 10 }}><Text style={{ color: theme.colors.text }}>{field.label}</Text><TextInput accessibilityLabel={field.label} editable={!busy} value={values[field.key]} maxLength={field.length} onChangeText={(value) => { setValues((current) => current ? { ...current, [field.key]: value } : current); setMessage(''); }} keyboardType={field.key === 'phone' ? 'phone-pad' : 'default'} multiline={field.key === 'address' || field.key === 'receipt_footer'} style={{ color: theme.colors.text, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border, padding: 12, minHeight: 48, marginTop: 5 }} /></View>)}
      <Text style={{ color: theme.colors.muted, marginTop: 8 }}>Moneda: MXN · Peso mexicano</Text>
      <Pressable disabled={busy} onPress={() => void save()} style={{ minHeight: 48, justifyContent: 'center', alignItems: 'center', backgroundColor: theme.colors.primary, marginTop: 12 }}><Text style={{ color: theme.colors.onPrimary, fontWeight: '800' }}>{busy ? 'Guardando…' : 'Guardar datos del negocio'}</Text></Pressable>
    </> : failed ? <Pressable onPress={() => void load()}><Text style={{ color: theme.colors.primaryText }}>Reintentar</Text></Pressable> : <ActivityIndicator color={theme.colors.primary} />}
    {message ? <Text accessibilityRole="alert" style={{ color: theme.colors.text, marginTop: 8 }}>{message}</Text> : null}
  </View>;
}
