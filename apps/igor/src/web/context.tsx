import { createContext, useContext, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { IgorState, IgorStore } from './store';

const StoreContext = createContext<IgorStore | null>(null);

export function StoreProvider(props: { store: IgorStore; children: ReactNode }) {
  return <StoreContext.Provider value={props.store}>{props.children}</StoreContext.Provider>;
}

export function useIgorStore(): IgorStore {
  const store = useContext(StoreContext);
  if (store === null) throw new Error('useIgorStore needs a <StoreProvider>.');
  return store;
}

/** Subscribe to a slice of the store. Select primitives or stable references. */
export function useIgor<T>(selector: (s: IgorState) => T): T {
  return useStore(useIgorStore(), selector);
}
