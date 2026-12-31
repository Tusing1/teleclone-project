import { useSyncExternalStore } from 'react';
const key = 'studygram-call-audio';
const defaults = { noiseSuppression: true, echoCancellation: true, autoGainControl: true, quietHost: false, headphones: false };
type Preferences = typeof defaults;
let preferences = defaults;
try { const saved = JSON.parse(localStorage.getItem(key) || '{}'); preferences = { ...defaults, ...Object.fromEntries(Object.entries(saved).filter(([k,v]) => k !== 'headphones' && k in defaults && typeof v === 'boolean')) }; } catch { /* Default settings remain usable without storage. */ }
const listeners = new Set<() => void>();
export const quietTeachingEnabled = () => preferences.quietHost;
export function getCallPreferences(host=false, previewQuiet?: boolean, previewHeadphones = false){
  const {quietHost,headphones,...mic}=preferences;
  // Keep the student's settings and the direct call path unchanged.
  if (!host || !(previewQuiet ?? quietHost)) return mic;
  // Ideal, never mandatory. Do not exclude headsets with other sample rates.
  return {noiseSuppression:false, autoGainControl:false, channelCount:{ideal:1}, sampleRate:{ideal:48000},
    echoCancellation: (previewQuiet === undefined ? headphones : previewHeadphones) ? false : mic.echoCancellation};
}
export function updateCallPreference(setting: keyof Preferences, value: boolean) {
  preferences = { ...preferences, [setting]: value };
  if (!preferences.quietHost) preferences.headphones = false;
  try { localStorage.setItem(key, JSON.stringify({...preferences, headphones:false})); } catch { /* Session-only preferences. */ }
  listeners.forEach(listener => listener());
}
export function useCallPreferences() {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => preferences);
}
