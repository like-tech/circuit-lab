import { appUrl } from './base';

export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  void navigator.serviceWorker.register(appUrl('sw.js')).catch((error) => {
    console.error('Service worker registration failed', error);
  });
}
