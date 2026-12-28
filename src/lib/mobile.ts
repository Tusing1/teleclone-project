import { Capacitor } from '@capacitor/core';
import { hasActiveCall } from './callActivity';

export const isNative = Capacitor.isNativePlatform();
export const publicOrigin = () => isNative ? 'https://studdybuddyapp.com' : window.location.origin;

export function configureMobile() {
  if (Capacitor.getPlatform() !== 'android') return;
  void import('@capacitor/app').then(({ App }) => App.addListener('backButton', ({ canGoBack }) => {
    if (hasActiveCall() && !window.dispatchEvent(new Event('studygram-minimize',{cancelable:true}))) return;
    // Give open Radix overlays first refusal and leave active audio sessions intact.
    if (document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]')) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      return;
    }
    if (!window.dispatchEvent(new Event('studygram-back', { cancelable: true }))) return;
    if (hasActiveCall()) { void App.minimizeApp(); return; }
    if (canGoBack && !['/', '/auth'].includes(window.location.pathname)) window.history.back();
    else void App.minimizeApp();
  }));
}
