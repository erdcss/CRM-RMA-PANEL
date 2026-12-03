import { NativeModules, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { rmaApi, type B2BOrderSummary } from './api';

const native = Platform.OS === 'ios' ? NativeModules.CaliskanWidgetBridge as {
  setSummary: (json: string) => Promise<boolean>;
  clearSummary: () => Promise<boolean>;
} | undefined : undefined;
const preference = (id: string) => 'caliskan_order_widget_enabled_v1:' + id;
let generation = 0;
let activeUser: string | null = null;
let pending: Promise<void> = Promise.resolve();

export const homeWidgetsAvailable = Boolean(native?.setSummary && native?.clearSummary);
export async function orderWidgetEnabled(id: string) {
  return homeWidgetsAvailable && (await AsyncStorage.getItem(preference(id))) === '1';
}
function serial(action: () => Promise<unknown>) {
  const operation = pending.catch(() => undefined).then(action).then(() => undefined);
  pending = operation;
  return operation;
}
export async function clearOrderWidget() {
  generation++;
  activeUser = null;
  if (native) await serial(() => native.clearSummary());
}
export function summarizeWidgetOrders(orders: B2BOrderSummary[]) {
  const result = { preparing: 0, shipped: 0, delivered: 0 };
  for (const order of orders) {
    const status = String(order.status || '').toLowerCase();
    const payment = String(order.payment_status || '').toLowerCase();
    if (!(payment ? ['paid','success','bank_confirmed','completed'].includes(payment) : ['paid','paid_stock_review'].includes(status))) continue;
    if (['paid','paid_stock_review','processing','preparing'].includes(status)) result.preparing++;
    else if (status === 'shipped') result.shipped++;
    else if (['delivered','completed'].includes(status)) result.delivered++;
  }
  return result;
}
export async function activateOrderWidgetAccount(id: string) {
  if (!native || activeUser === id) return;
  generation++;
  activeUser = id;
  await serial(() => native.clearSummary());
}
export async function refreshOrderWidget(id: string) {
  if (!native || activeUser !== id) return;
  const ticket = ++generation;
  if (!(await orderWidgetEnabled(id)) || ticket !== generation || activeUser !== id) return;
  const orders = await rmaApi.listB2BOrders();
  if (!Array.isArray(orders)) return;
  await serial(async () => {
    if (ticket !== generation || activeUser !== id || !(await orderWidgetEnabled(id))) return;
    if (ticket !== generation || activeUser !== id) return;
    await native.setSummary(JSON.stringify({ ...summarizeWidgetOrders(orders), updatedAt: Date.now() }));
  });
}
export async function setOrderWidgetEnabled(id: string, enabled: boolean) {
  if (!native || activeUser !== id) throw new Error('Araç takımı bu oturumda kullanılamıyor.');
  if (enabled) {
    await AsyncStorage.setItem(preference(id), '1');
    try { await refreshOrderWidget(id); }
    catch (error) { await AsyncStorage.removeItem(preference(id)); generation++; await serial(() => native.clearSummary()); throw error; }
  } else {
    generation++;
    await AsyncStorage.removeItem(preference(id));
    await serial(() => native.clearSummary());
  }
}
