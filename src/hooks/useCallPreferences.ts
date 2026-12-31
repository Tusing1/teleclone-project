import { useSyncExternalStore } from 'react';
const key = 'studygram-call-audio';
const defaults = { noiseSuppression: true, echoCancellation: true, autoGainControl: true, quietHost: false };
type Preferences = typeof defaults;
let preferences = defaults;
try { const saved = JSON.parse(localStorage.getItem(key) || '{}'); preferences = { ...defaults, ...Object.fromEntries(Object.entries(saved).filter(([k,v]) => k in defaults && typeof v === 'boolean')) }; } catch { /* Default settings remain usable without storage. */ }
const listeners = new Set<() => void>();
export function getCallPreferences(host=false, previewQuiet?: boolean){
  const {quietHost,...mic}=preferences;
  // Keep the student's settings and the direct call path unchanged.
  return host && (previewQuiet ?? quietHost) ? {...mic,noiseSuppression:false,autoGainControl:false} : mic;
}
export function updateCallPreference(setting: keyof Preferences, value: boolean) {
  preferences = { ...preferences, [setting]: value };
  try { localStorage.setItem(key, JSON.stringify(preferences)); } catch { /* Session-only preferences. */ }
  listeners.forEach(listener => listener());
}
export function useCallPreferences() {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => preferences);
}
