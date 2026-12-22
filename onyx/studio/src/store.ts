import { useSyncExternalStore } from "react";

export type Store<T> = {
  get: () => T;
  set: (update: (current: T) => T) => void;
  subscribe: (listener: () => void) => () => void;
};

const resets: Array<() => void> = [];

/** State that has to outlive a screen: an answer or a research keeps running while another tab is open. */
export function createStore<T>(initial: T, keepAfterLogout = false): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  const store: Store<T> = {
    get: () => state,
    set(update) {
      const next = update(state);
      if (next === state) return;
      state = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  if (!keepAfterLogout) resets.push(() => store.set(() => initial));
  return store;
}

export function useStore<T, S>(store: Store<T>, select: (state: T) => S): S {
  return useSyncExternalStore(store.subscribe, () => select(store.get()));
}

export function resetStores() {
  resets.forEach((reset) => reset());
}
