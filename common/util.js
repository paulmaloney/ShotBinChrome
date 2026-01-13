// src/common/util.js

export const api = globalThis.browser ?? globalThis.chrome;

/**
 * True if running in Chrome-style extension API (no `browser` namespace).
 */
export function isChrome() {
  return !!globalThis.chrome && !globalThis.browser;
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export function getRuntimeURL(path) {
  return api.runtime.getURL(path);
}

export function esc(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}