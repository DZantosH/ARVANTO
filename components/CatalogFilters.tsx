import { useCallback, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useFocusEffect } from '@/src/navigation/navigation';
import { getCatalogFilters } from '@/src/database/operationsRepository';
import { useSQLiteContext } from '@/src/native/database';
import { OpButton } from './OperationUI';
export function CatalogFilters({category,brand,onChange,revision=0,hideBrand=false}:{category:string;brand:string;onChange:(category:string,brand:string)=>void;revision?:number;hideBrand?:boolean}) {
  const db=useSQLiteContext();const[options,setOptions]=useState<{categories:string[];brands:string[]}>({categories:[],brands:[]});
  useFocusEffect(useCallback(()=>{let active=true;void getCatalogFilters(db).then(rows=>{if(active)setOptions(rows);}).catch(()=>{});return()=>{active=false;};},[db,revision]));
  return <View>{options.categories.length?<ScrollView horizontal keyboardShouldPersistTaps="handled"><OpButton onPress={()=>onChange('',brand)}>{!category?'✓ ':''}Todas las categorías</OpButton>{options.categories.map(c=><OpButton key={c} onPress={()=>onChange(c,brand)}>{category===c?'✓ ':''}{c}</OpButton>)}</ScrollView>:null}{!hideBrand&&options.brands.length?<ScrollView horizontal keyboardShouldPersistTaps="handled"><OpButton onPress={()=>onChange(category,'')}>{!brand?'✓ ':''}Todas las marcas</OpButton>{options.brands.map(b=><OpButton key={b} onPress={()=>onChange(category,b)}>{brand===b?'✓ ':''}{b}</OpButton>)}</ScrollView>:null}</View>;
}
