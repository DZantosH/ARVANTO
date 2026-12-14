import { useRef,useState } from 'react';
import { View } from 'react-native';
import { useSQLiteContext } from '@/src/native/database';
import { useAuth } from '@/src/ui/AuthProvider';
import { editPendingPurchase } from '@/src/database/operationsRepository';
import type { getPurchaseDetails } from '@/src/database/businessRepository';
import { parseCurrencyToCents as cents } from '@/src/domain/money';
import { ProductPicker } from './ProductPicker';
import { OpModal,OpButton,OpField,OpText } from './OperationUI';
export function PurchaseEditModal({id,reference,detail,onClose,onSaved}:{id:string;reference:string;detail:Awaited<ReturnType<typeof getPurchaseDetails>>;onClose:()=>void;onSaved:()=>Promise<void>}){
 const db=useSQLiteContext();const {user}=useAuth();const [ref,setRef]=useState(reference);const [lines,setLines]=useState(detail.items.map(i=>({productId:i.product_id,name:i.product_name,quantity:String(i.quantity),cost:(i.unit_cost_cents/100).toFixed(2)})));const[busy,setBusy]=useState(false);const lock=useRef(false);const[error,setError]=useState('');
 const save=async()=>{if(lock.current)return;lock.current=true;setBusy(true);try{await editPendingPurchase(db,id,ref,lines.map(l=>({productId:l.productId,quantity:Number(l.quantity.replace(',','.')),cost:cents(l.cost)})),user);await onSaved();onClose();}catch(cause){setError(cause instanceof Error?cause.message:'No se pudo editar la orden.');}finally{lock.current=false;setBusy(false);}};
 return <OpModal title="Editar orden pendiente" onClose={onClose} busy={busy}><OpField label="Referencia" value={ref} onChangeText={setRef}/><ProductPicker onSelect={p=>{if(!lines.some(l=>l.productId===p.id))setLines(old=>[...old,{productId:p.id,name:p.name,quantity:'1',cost:(p.cost_cents/100).toFixed(2)}]);}}/>{lines.map((l,index)=><View key={l.productId}><OpText>{l.name}</OpText><OpField label="Cantidad" value={l.quantity} keyboardType="decimal-pad" onChangeText={quantity=>setLines(old=>old.map((row,i)=>i===index?{...row,quantity}:row))}/><OpField label="Costo unitario" value={l.cost} keyboardType="decimal-pad" onChangeText={cost=>setLines(old=>old.map((row,i)=>i===index?{...row,cost}:row))}/><OpButton onPress={()=>setLines(old=>old.filter(row=>row.productId!==l.productId))}>Quitar</OpButton></View>)}{error?<OpText>{error}</OpText>:null}<OpButton disabled={busy} onPress={()=>void save()}>Guardar cambios de la orden</OpButton></OpModal>;
}
