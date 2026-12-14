import type { SQLiteDatabase } from '@/src/native/database';
import { recordAuditEvent, type AuditActor } from './auditRepository';

export type BusinessSettings = { business_name: string; currency: string; tax_id: string; phone: string; address: string; receipt_footer: string };
export async function getBusinessSettings(db: SQLiteDatabase): Promise<BusinessSettings> {
  const settings = await db.getFirstAsync<BusinessSettings>('SELECT business_name,currency,tax_id,phone,address,receipt_footer FROM business_settings WHERE id=1');
  if (!settings) throw new Error('No se encontró la configuración del negocio.');
  return settings;
}
export async function saveBusinessSettings(db: SQLiteDatabase, values: BusinessSettings, actor?: AuditActor | null) {
  const name = values.business_name.trim();
  if (name.length < 2 || name.length > 100) throw new Error('El nombre del negocio debe tener entre 2 y 100 caracteres.');
  if (values.currency !== 'MXN') throw new Error('La moneda de operación es MXN.');
  if (values.tax_id.trim().length > 13 || values.phone.trim().length > 40 || values.address.trim().length > 240 || values.receipt_footer.trim().length > 240) throw new Error('Revisa la longitud de los datos del negocio.');
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.runAsync("UPDATE business_settings SET business_name=?,currency=?,tax_id=?,phone=?,address=?,receipt_footer=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=1", name, values.currency, values.tax_id.trim().toUpperCase(), values.phone.trim(), values.address.trim(), values.receipt_footer.trim());
    await recordAuditEvent(txn, { actor, action: 'Configuración actualizada', entityType: 'Negocio', summary: name });
  });
}
