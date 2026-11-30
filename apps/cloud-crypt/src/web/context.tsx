import { createContext, useContext, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { CryptState, CryptStore } from './store';

const StoreContext = createContext<CryptStore | null>(null);

export function StoreProvider(props: { store: CryptStore; children: ReactNode }) {
  return <StoreContext.Provider value={props.store}>{props.children}</StoreContext.Provider>;
}

export function useCryptStore(): CryptStore {
  const store = useContext(StoreContext);
  if (store === null) throw new Error('useCryptStore needs a <StoreProvider>.');
  return store;
}

/** Subscribe to a slice of the store. Select primitives or stable references. */
export function useCrypt<T>(selector: (s: CryptState) => T): T {
  return useStore(useCryptStore(), selector);
}
