import { useSyncExternalStore } from 'react';

// Only controls enter the reader dialog. Audio and peer connections stay in their original tree.
const slots = new Set<HTMLElement>();
const listeners = new Set<() => void>();
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};
const current = () => {
  const elements = Array.from(slots);
  return elements[elements.length - 1] ?? null;
};

export function registerReader(element: HTMLElement) {
  slots.add(element);
  listeners.forEach(fn => fn());
  return () => {
    slots.delete(element);
    listeners.forEach(fn => fn());
  };
}

export function useReaderSlot() {
  return useSyncExternalStore(subscribe, current, () => null);
}
