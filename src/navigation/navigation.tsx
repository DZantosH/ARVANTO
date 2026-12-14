import { cloneElement, type ReactElement } from 'react';
import { CommonActions, createNavigationContainerRef, type NavigatorScreenParams } from '@react-navigation/native';
export { useFocusEffect } from '@react-navigation/native';
export type Href = string;
export type TabRoutes = { index: undefined; sale: undefined; products: undefined; cash: undefined };
export type RootRoutes = { Main: NavigatorScreenParams<TabRoutes> | undefined; access: undefined; settings: undefined; backup: undefined; inventory: undefined; 'inventory-count': undefined; customers: undefined; purchases: undefined; reports: undefined; users: undefined; audit: undefined };
export const navigationRef = createNavigationContainerRef<RootRoutes>();
const tabs = new Set<keyof TabRoutes>(['index', 'sale', 'products', 'cash']);
function destination(path: string) {
  const name = path.replace('/(tabs)', '').replace(/^\//, '') || 'index';
  return tabs.has(name as keyof TabRoutes) ? { name: 'Main', params: { screen: name } } : { name };
}
export const router = {
  push(path: Href) { if (navigationRef.isReady()) navigationRef.dispatch(CommonActions.navigate(destination(path))); },
  back() { if (navigationRef.canGoBack()) navigationRef.goBack(); },
};
export function Link({ href, children }: { href: Href; asChild?: boolean; children: ReactElement<{ onPress?: () => void }> }) {
  return cloneElement(children, { onPress: () => router.push(href) });
}
