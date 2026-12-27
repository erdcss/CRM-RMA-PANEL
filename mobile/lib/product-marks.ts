import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { rmaApi, type B2BProduct, type ProductRef } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';

/**
 * Favourites and open stock requests of the signed-in customer. Loaded once for all
 * product cards, so a list of hundreds of products does not send a request per card.
 */
type Kind = 'favorites' | 'alerts';
const MAX_AGE_MS = 60_000;
const EMPTY: ReadonlySet<string> = new Set();
const state: Record<Kind, ReadonlySet<string>> = { favorites: EMPTY, alerts: EMPTY };
const listeners = new Set<() => void>();
let owner = '';
let loadedAt = 0;
let loading: Promise<void> | null = null;
// Bumped by every local change, so an older server answer cannot undo a fresh tap.
let revision = 0;

export function productRef(product: Pick<B2BProduct, 'id'>): ProductRef {
  const id = String(product.id);
  return id.startsWith('mp-') ? { kind: 'marketplace', id: id.slice(3) } : { kind: 'b2b', id };
}
const keyOf = (ref: ProductRef) => ref.kind + ':' + ref.id;

function set(kind: Kind, value: ReadonlySet<string>) {
  state[kind] = value;
  listeners.forEach((listener) => listener());
}
function mark(kind: Kind, ref: ProductRef, on: boolean) {
  revision += 1;
  const next = new Set(state[kind]);
  if (on) next.add(keyOf(ref));
  else next.delete(keyOf(ref));
  set(kind, next);
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function useCustomer(): string {
  const { session } = useAuth();
  const user = session?.user;
  return user?.role === 'b2b_customer' && user.isActive === true ? String(user.id) : '';
}

function load(customer: string) {
  if (customer !== owner) {
    owner = customer;
    loadedAt = 0;
    loading = null;
    set('favorites', EMPTY);
    set('alerts', EMPTY);
  }
  if (!customer || loading || Date.now() - loadedAt < MAX_AGE_MS) return;
  const startedAt = revision;
  const task: Promise<void> = Promise.allSettled([rmaApi.listFavorites(), rmaApi.listStockAlerts()])
    .then(([favorites, alerts]) => {
      if (customer !== owner || startedAt !== revision) return;
      if (favorites.status === 'fulfilled') set('favorites', new Set(favorites.value.map(keyOf)));
      if (alerts.status === 'fulfilled') set('alerts', new Set(alerts.value.map(keyOf)));
    })
    .finally(() => {
      loadedAt = Date.now();
      if (loading === task) loading = null;
    });
  loading = task;
}

function useMark(kind: Kind, product: Pick<B2BProduct, 'id'>) {
  const customer = useCustomer();
  useEffect(() => { load(customer); }, [customer]);
  const key = keyOf(productRef(product));
  const read = () => Boolean(customer) && state[kind].has(key);
  return useSyncExternalStore(subscribe, read, read);
}

/** Keys of all favourites, newest first; used by the favourites screen. */
export function useFavoriteKeys(): ReadonlySet<string> {
  const customer = useCustomer();
  useEffect(() => { load(customer); }, [customer]);
  const read = () => (customer ? state.favorites : EMPTY);
  return useSyncExternalStore(subscribe, read, read);
}
export const favoriteKey = (product: Pick<B2BProduct, 'id'>) => keyOf(productRef(product));

export function useFavorite(product: Pick<B2BProduct, 'id'>) {
  const favorite = useMark('favorites', product);
  const toggle = useCallback(async () => {
    const ref = productRef(product);
    const next = !favorite;
    mark('favorites', ref, next);
    try {
      await rmaApi.setFavorite(ref, next);
    } catch (error) {
      mark('favorites', ref, !next);
      throw error;
    }
  }, [product.id, favorite]);
  return { favorite, toggle };
}

export function useStockAlertMark(product: Pick<B2BProduct, 'id'>) {
  const subscribed = useMark('alerts', product);
  const save = useCallback(async (next: boolean) => {
    const ref = productRef(product);
    if (next) await rmaApi.subscribeStockAlert(ref.kind, ref.id);
    else await rmaApi.cancelStockAlert(ref.kind, ref.id);
    mark('alerts', ref, next);
  }, [product.id]);
  return { subscribed, save };
}
