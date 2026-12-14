import { useState, useMemo, useEffect } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';
import { ProductExtrasEditor, type ProductExtrasDraft } from './ProductExtrasEditor';
import { useSQLiteContext } from '@/src/native/database';
import { getProductUnits } from '@/src/database/operationsRepository';
import { getActiveSuppliers, type Supplier } from '@/src/database/businessRepository';
import { parseCurrencyToCents } from '@/src/domain/money';
import { native } from '@/src/native/platform';
import { useAppTheme } from '@/src/ui/ThemeProvider';
import { validateProductForm, type ProductFormErrors, type ProductFormValues } from '@/src/domain/productValidation';
import type { Product, ProductInput } from '@/src/database/productsRepository';

type Props = {
  visible: boolean;
  product: Product | null;
  onClose: () => void;
  onSave: (input: ProductInput) => Promise<void>;
  onSetActive: (product: Product, isActive: boolean) => Promise<void>;
};

const emptyValues: ProductFormValues = {
  name: '', sku: '', barcode: '', description: '', cost: '', price: '', minimumStock: '0', openingStock: '0', unitName: 'pieza', saleUnitName: '', saleUnitFactor: '1', saleUnitPrice: '',
};

export function ProductFormModal({ visible, product, onClose, onSave, onSetActive }: Props) {
  const { styles } = useThemeStyles();
  const [errors, setErrors] = useState<ProductFormErrors>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const isNew = product === null;
  const db=useSQLiteContext(); const [suppliers,setSuppliers]=useState<Supplier[]>([]);const [extrasLoaded,setExtrasLoaded]=useState(false);
  const [extras,setExtras]=useState<ProductExtrasDraft>({category:product?.category??'',brand:product?.brand??'',location:product?.location??'',supplierId:product?.supplier_id??null,units:[]});
  useEffect(()=>{let active=true;void Promise.all([getActiveSuppliers(db),product?getProductUnits(db,product.id):Promise.resolve([])]).then(([list,units])=>{if(active){setSuppliers(list);setExtras(current=>({...current,units:units.map(u=>({name:u.name,factor:String(u.factor),price:(u.price_cents/100).toFixed(2)}))}));setExtrasLoaded(true);}}).catch(()=>{if(active)setFormError('No se pudieron cargar las presentaciones. Cierra y vuelve a abrir el formulario.');});return()=>{active=false;};},[db,product]);

  const [values, setValues] = useState<ProductFormValues>(() => product ? {
    name: product.name,
    sku: product.sku ?? '',
    barcode: product.barcode ?? '',
    description: product.description,
    cost: (product.cost_cents / 100).toFixed(2),
    price: (product.price_cents / 100).toFixed(2),
    minimumStock: String(product.minimum_stock),
    openingStock: '0',
    unitName: product.unit_name,
    saleUnitName: product.sale_unit_name,
    saleUnitFactor: String(product.sale_unit_factor),
    saleUnitPrice: product.sale_unit_price_cents === null ? '' : (product.sale_unit_price_cents / 100).toFixed(2),
  } : { ...emptyValues });

  const updateValue = (key: keyof ProductFormValues, value: string) => {
    setValues((previous) => ({ ...previous, [key]: value }));
    setErrors((previous) => ({ ...previous, [key]: undefined }));
    setFormError('');
  };

  const save = async () => {
    const result = validateProductForm(values, isNew);
    if (!result.ok) {
      setErrors(result.errors);
      setFormError('Revisa los campos marcados para continuar.');
      return;
    }
    setSaving(true);
    try {
      const extraUnits=extras.units.map(u=>({name:u.name.trim(),factor:Number(u.factor.replace(',','.')),price_cents:parseCurrencyToCents(u.price)}));
      await onSave({...result.value,category:extras.category,brand:extras.brand,location:extras.location,supplierId:extras.supplierId,extraUnits});
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      setFormError(message.includes('barcode')
        ? 'Ya existe un producto con ese código de barras.'
        : message.includes('products.sku') || message.includes('products_sku_nocase_idx')
          ? 'Ya existe un producto con esa clave.'
          : message.startsWith('No se puede') || message.startsWith('Cancela')
            ? message
        : 'No se pudo guardar el producto. Intenta de nuevo.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = () => {
    if (!product) return;
    const activate = product.is_active === 0;
    Alert.alert(
      activate ? 'Reactivar producto' : 'Desactivar producto',
      activate
        ? 'El producto volverá a aparecer en el catálogo activo.'
        : 'El producto dejará de aparecer en el catálogo activo. Su historial se conservará.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: activate ? 'Reactivar' : 'Desactivar', style: activate ? 'default' : 'destructive', onPress: async () => {
          setSaving(true);
          try {
            await onSetActive(product, activate);
            onClose();
          } catch {
            setFormError('No se pudo cambiar el estado del producto.');
          } finally {
            setSaving(false);
          }
        } },
      ],
    );
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <Text style={styles.eyebrow}>{isNew ? 'CATÁLOGO' : product?.is_active ? 'PRODUCTO ACTIVO' : 'PRODUCTO INACTIVO'}</Text>
            <Text style={styles.title}>{isNew ? 'Nuevo producto' : 'Editar producto'}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Cerrar formulario" onPress={onClose} style={styles.closeButton}>
            <Text style={styles.closeText}>×</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
          <Field label="Nombre del producto *" value={values.name} onChangeText={(value) => updateValue('name', value)} error={errors.name} placeholder="Ej. Cemento gris 50 kg" maxLength={140} returnKeyType="next" />
          <Field label="Clave / SKU" value={values.sku} onChangeText={(value) => updateValue('sku', value)} error={errors.sku} placeholder="Opcional, debe ser única" autoCapitalize="characters" maxLength={60} returnKeyType="next" />
          <Field label="Código de barras" value={values.barcode ?? ''} onChangeText={(value) => updateValue('barcode', value)} error={errors.barcode} placeholder="Escanea o escribe el código" maxLength={100} returnKeyType="next" />
          <Pressable accessibilityRole="button" disabled={saving} onPress={() => { void native.scanBarcode().then((code) => { if (code) updateValue('barcode', code); }).catch(() => setFormError('No se pudo abrir el escáner. Revisa el permiso de cámara.')); }} style={styles.cancelButton}><Text style={styles.cancelText}>Escanear código con cámara</Text></Pressable>
          <Field label="Descripción" value={values.description} onChangeText={(value) => updateValue('description', value)} error={errors.description} placeholder="Marca, presentación u otros detalles" multiline maxLength={500} />

          <View style={styles.twoColumns}>
            <View style={styles.column}>
              <Field label="Precio de venta *" value={values.price} onChangeText={(value) => updateValue('price', value)} error={errors.price} placeholder="0.00" keyboardType="decimal-pad" prefix="$" />
            </View>
            <View style={styles.column}>
              <Field label="Costo" value={values.cost} onChangeText={(value) => updateValue('cost', value)} error={errors.cost} placeholder="0.00" keyboardType="decimal-pad" prefix="$" />
            </View>
          </View>

          <View style={styles.twoColumns}>
            <View style={styles.column}><Field label="Unidad base de inventario" value={values.unitName ?? 'pieza'} onChangeText={(value) => updateValue('unitName', value)} error={errors.unitName} placeholder="pieza, kg, litro" maxLength={24} /></View>
            <View style={styles.column}><Field label="Stock mínimo (en unidad base)" value={values.minimumStock} onChangeText={(value) => updateValue('minimumStock', value)} error={errors.minimumStock} placeholder="0" keyboardType="decimal-pad" /></View>
          </View>

          <Text style={styles.helper}>Conversión opcional para vender empaques. El inventario siempre se guarda en unidad base.</Text>
          <View style={styles.twoColumns}>
            <View style={styles.column}><Field label="Unidad de venta alterna" value={values.saleUnitName ?? ''} onChangeText={(value) => updateValue('saleUnitName', value)} error={errors.saleUnitName} placeholder="caja, paquete" maxLength={24} /></View>
            <View style={styles.column}><Field label="Equivale a unidades base" value={values.saleUnitFactor ?? '1'} onChangeText={(value) => updateValue('saleUnitFactor', value)} error={errors.saleUnitFactor} placeholder="12" keyboardType="decimal-pad" /></View>
          </View>
          {(values.saleUnitName ?? '').trim() ? <Field label="Precio por unidad alterna (opcional)" value={values.saleUnitPrice ?? ''} onChangeText={(value) => updateValue('saleUnitPrice', value)} error={errors.saleUnitPrice} placeholder="Vacío = precio base × conversión" keyboardType="decimal-pad" prefix="$" /> : null}

          <View style={styles.twoColumns}>
            {isNew ? (
              <View style={styles.column}>
                <Field label="Existencia inicial (unidad base)" value={values.openingStock} onChangeText={(value) => updateValue('openingStock', value)} error={errors.openingStock} placeholder="0" keyboardType="decimal-pad" />
              </View>
            ) : (
              <View style={[styles.column, styles.stockReadOnly]}>
                <Text style={styles.label}>Existencia actual en {product?.unit_name ?? 'unidad base'}</Text>
                <Text style={styles.stockValue}>{product?.stock_quantity ?? 0}</Text>
                <Text style={styles.helper}>Se ajustará desde Inventario.</Text>
              </View>
            )}
          </View>

          <ProductExtrasEditor value={extras} onChange={setExtras} suppliers={suppliers} />
          {formError ? <Text accessibilityRole="alert" style={styles.formError}>{formError}</Text> : null}

          {product ? (
            <Pressable accessibilityRole="button" disabled={saving} onPress={toggleActive} style={styles.deactivateButton}>
              <Text style={styles.deactivateText}>{product.is_active ? 'Desactivar producto' : 'Reactivar producto'}</Text>
            </Pressable>
          ) : null}
        </ScrollView>

        <View style={styles.footer}>
          <Pressable accessibilityRole="button" disabled={saving} onPress={onClose} style={styles.cancelButton}>
            <Text style={styles.cancelText}>Cancelar</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={saving || !extrasLoaded} onPress={() => void save()} style={[styles.saveButton, saving && styles.disabled]}>
            <Text style={styles.saveText}>{saving ? 'Guardando…' : isNew ? 'Guardar producto' : 'Guardar cambios'}</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

type FieldProps = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  error?: string;
  prefix?: string;
} & Omit<TextInputProps, 'value' | 'onChangeText'>;

function Field({ label, value, onChangeText, error, prefix, ...inputProps }: FieldProps) {
  const { theme, styles } = useThemeStyles();
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.inputWrap, error ? styles.inputError : null, inputProps.multiline ? styles.multilineWrap : null]}>
        {prefix ? <Text style={styles.prefix}>{prefix}</Text> : null}
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={onChangeText}
          placeholderTextColor={theme.colors.muted}
          style={[styles.input, inputProps.multiline ? styles.multilineInput : null]}
          {...inputProps}
        />
      </View>
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

function useThemeStyles() {
  const { theme } = useAppTheme();
  const styles = useMemo(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.background },
  header: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 15, backgroundColor: theme.colors.surface, borderBottomWidth: 1, borderBottomColor: theme.colors.border, flexDirection: 'row', alignItems: 'center' },
  headerCopy: { flex: 1 },
  eyebrow: { color: theme.colors.primaryText, fontSize: 10, letterSpacing: 1.5, fontWeight: '800' },
  title: { color: theme.colors.text, fontSize: 23, fontWeight: '800', marginTop: 4 },
  closeButton: { width: 42, height: 42, borderRadius: theme.radius.control, backgroundColor: theme.colors.background, alignItems: 'center', justifyContent: 'center' },
  closeText: { fontSize: 27, color: theme.colors.muted, lineHeight: 30 },
  form: { padding: 20, paddingBottom: 30, gap: 16 },
  field: { gap: 7, flex: 1 },
  label: { color: theme.colors.text, fontWeight: '700', fontSize: 13 },
  inputWrap: { minHeight: 50, flexDirection: 'row', alignItems: 'center', borderRadius: theme.radius.control, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border, paddingHorizontal: 13 },
  inputError: { borderColor: theme.colors.danger },
  multilineWrap: { alignItems: 'flex-start', minHeight: 92, paddingTop: 10 },
  input: { flex: 1, color: theme.colors.text, fontSize: 15, paddingVertical: 12 },
  multilineInput: { minHeight: 70, textAlignVertical: 'top' },
  prefix: { color: theme.colors.muted, marginRight: 7, fontSize: 15, fontWeight: '700' },
  fieldError: { color: theme.colors.danger, fontSize: 11 },
  twoColumns: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  column: { flex: 1 },
  stockReadOnly: { paddingHorizontal: 12, paddingTop: 9 },
  stockValue: { color: theme.colors.text, fontSize: 18, fontWeight: '800', marginTop: 7 },
  helper: { color: theme.colors.muted, fontSize: 10, marginTop: 3 },
  formError: { color: theme.colors.danger, fontSize: 12, fontWeight: '600' },
  deactivateButton: { minHeight: 48, paddingVertical: 12, alignItems: 'center', borderWidth: 1, borderColor: theme.colors.danger, borderRadius: theme.radius.control, backgroundColor: theme.colors.dangerSoft },
  deactivateText: { color: theme.colors.danger, fontWeight: '700', fontSize: 13 },
  footer: { flexDirection: 'row', gap: 10, padding: 16, borderTopWidth: 1, borderTopColor: theme.colors.border, backgroundColor: theme.colors.surface },
  cancelButton: { flex: 1, minHeight: 50, borderRadius: theme.radius.control, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.background },
  cancelText: { color: theme.colors.text, fontWeight: '700' },
  saveButton: { flex: 1.5, minHeight: 50, borderRadius: theme.radius.control, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primary },
  saveText: { color: theme.colors.onPrimary, fontWeight: '800' },
  disabled: { opacity: 0.55 },
}), [theme]);
  return { theme, styles };
}
