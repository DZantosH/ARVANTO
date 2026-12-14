import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from '@/src/navigation/navigation';
import { useAuth } from '@/src/ui/AuthProvider';
import { useAppTheme } from '@/src/ui/ThemeProvider';

export function ProfileButton() {
  const { user } = useAuth();
  const { theme } = useAppTheme();
  const initial = Array.from(user?.name.trim() || 'Usuario')[0].toLocaleUpperCase('es-MX');
  return <Pressable
    accessibilityRole="button"
    accessibilityLabel={`Abrir perfil y ajustes${user?.name ? ` de ${user.name}` : ''}`}
    onPress={() => router.push('/settings')}
    style={({ pressed }) => [styles.button, { backgroundColor: pressed ? theme.colors.primarySoft : theme.colors.background }]}
  >
    <View style={[styles.avatar, { backgroundColor: theme.colors.primarySoft, borderRadius: theme.radius.control }]}><Text style={[styles.initial, { color: theme.colors.primaryText }]}>{initial}</Text></View>
    <Text style={[styles.label, { color: theme.colors.text }]}>Perfil</Text>
  </Pressable>;
}

export function ProfileHeader() {
  const { theme } = useAppTheme();
  return <View style={[styles.header, { backgroundColor: theme.colors.background }]}><ProfileButton /></View>;
}

const styles = StyleSheet.create({
  button: { minHeight: 48, minWidth: 48, paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 0 },
  avatar: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  initial: { fontSize: 18, fontWeight: '800' },
  label: { fontSize: 12, fontWeight: '700' },
  header: { minHeight: 56, paddingHorizontal: 16, paddingVertical: 4, alignItems: 'flex-end', justifyContent: 'center' },
});
