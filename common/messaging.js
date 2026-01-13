// src/common/messaging.js
import { api } from './util.js';

export function send(message) {
  return new Promise((resolve, reject) => {
    try {
      const out = api.runtime.sendMessage(message, (response) => {
        const err = api?.runtime?.lastError;
        if (err) reject(new Error(err.message));
        else resolve(response);
      });

      // Firefox / or Chrome promise form
      if (out && typeof out.then === 'function') {
        out.then(resolve).catch(reject);
      }
    } catch (e) {
      reject(e);
    }
  });
}

export function sendToTab(tabId, message) {
  return new Promise((resolve, reject) => {
    try {
      const out = api.tabs.sendMessage(tabId, message, (response) => {
        const err = api?.runtime?.lastError;
        if (err) reject(new Error(err.message));
        else resolve(response);
      });

      if (out && typeof out.then === 'function') {
        out.then(resolve).catch(reject);
      }
    } catch (e) {
      reject(e);
    }
  });
}

/**
 * Fire-and-forget broadcast.
 * IMPORTANT: In Chrome MV3, sendMessage may return a Promise which rejects
 * if no receiver exists (popup closed). We must swallow that.
 */
export function broadcast(message) {
  try {
    const out = api.runtime.sendMessage(message);
    if (out && typeof out.catch === 'function') out.catch(() => {});
  } catch {
    // ignore
  }
}

export function onAny(handler) {
  api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    try {
      const result = handler(msg, sender);

      if (result && typeof result.then === 'function') {
        result
          .then((res) => sendResponse(res))
          .catch((err) =>
            sendResponse({ ok: false, error: String(err?.message || err) })
          );
        return true;
      }

      if (result !== undefined) sendResponse(result);
    } catch (e) {
      sendResponse({ ok: false, error: String(e?.message || e) });
    }
  });
}