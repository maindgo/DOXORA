/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare const __DOXORA_BUILD_ID__: string;

interface Window {
  __doxoraApplySwUpdate?: (reloadPage?: boolean) => Promise<void>;
}
