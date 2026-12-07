import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

async function cleanupStaleServiceWorkers(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((reg) => reg.unregister()));
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
  } catch {
    // ignore cleanup failures in restricted iframes
  }
}

// Recover automatically once if a lazy chunk fails to load after a fresh deploy
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    const guardKey = 'doxora_chunk_reload_at';
    const last = Number(window.sessionStorage.getItem(guardKey) || '0');
    if (Date.now() - last > 15000) {
      window.sessionStorage.setItem(guardKey, String(Date.now()));
      void cleanupStaleServiceWorkers().finally(() => {
        window.location.reload();
      });
    }
  } catch {
    window.location.reload();
  }
});

const rootEl = document.getElementById('root');
if (rootEl) {
  try {
    createRoot(rootEl).render(<App />);
  } catch (err) {
    console.error('Failed to mount DOXORA:', err);
    rootEl.innerHTML =
      '<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;font-family:system-ui,sans-serif;background:#F8FAFC;color:#111827;"><div style="max-width:420px;background:#fff;border:1px solid #E2E8F0;border-radius:16px;padding:24px;"><h2 style="margin:0 0 8px;font-size:18px;">Unable to load DOXORA</h2><p style="margin:0 0 16px;font-size:14px;color:#475569;">Please reload the page to clear cached workspace files.</p><button onclick="window.location.reload()" style="padding:8px 16px;border-radius:8px;border:none;background:#2563EB;color:#fff;font-weight:600;cursor:pointer;">Reload DOXORA</button></div></div>';
  }
}

if (import.meta.env.DEV) {
  void cleanupStaleServiceWorkers();
} else {
  if (typeof caches !== 'undefined') {
    void caches.delete('doxora-html-pages').catch(() => undefined);
  }
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    let hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      try {
        const guardKey = 'doxora_sw_reload_at';
        const last = Number(window.sessionStorage.getItem(guardKey) || '0');
        if (Date.now() - last > 15000) {
          window.sessionStorage.setItem(guardKey, String(Date.now()));
          window.location.reload();
        }
      } catch {
        // ignore reload error in restricted storage
      }
    });
  }
  void import('virtual:pwa-register')
    .then(({ registerSW }) => {
      const updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          window.__doxoraApplySwUpdate = updateSW;
          window.dispatchEvent(new CustomEvent('doxora:sw-update-available'));
        },
        onRegisteredSW(_swUrl, registration) {
          if (!registration) return;
          const checkForUpdate = () => {
            void registration.update().catch(() => undefined);
          };
          window.setInterval(checkForUpdate, 2 * 60 * 1000);
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
              checkForUpdate();
            }
          });
          window.addEventListener('focus', checkForUpdate);
        },
        onRegisterError(error) {
          console.warn('Service worker registration skipped:', error);
        },
      });
      window.__doxoraApplySwUpdate = updateSW;
    })
    .catch(() => {
      // ignore SW registration failure in restricted environments
    });
}


