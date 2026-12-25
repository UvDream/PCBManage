import { invoke } from '@tauri-apps/api/core';

function isTauriEnv() {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

export async function openExternalUrl(url) {
  const target = String(url || '').trim();
  if (!target) return;
  if (isTauriEnv()) {
    await invoke('open_external_url', { url: target });
    return;
  }
  window.open(target, '_blank', 'noopener,noreferrer');
}
