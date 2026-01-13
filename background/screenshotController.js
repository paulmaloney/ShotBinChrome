// src/background/screenshotController.js

import { api } from '../common/util.js';
import { uploadImageBlob } from '../common/api.js';

function dataUrlToBlob(dataUrl) {
  const [meta, b64] = dataUrl.split(',');
  const mime = meta.match(/data:(.*?);base64/)?.[1] || 'image/png';
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

async function captureVisibleDataUrl(tab) {
  const windowId = tab.windowId ?? api.windows.WINDOW_ID_CURRENT;
  return api.tabs.captureVisibleTab(windowId, { format: 'png' });
}

/**
 * Screenshot visible area and upload.
 * Returns: { id, share_url }
 */
export async function captureVisibleAndUpload(tab) {
  const dataUrl = await captureVisibleDataUrl(tab);
  const blob = dataUrlToBlob(dataUrl);
  return uploadImageBlob(blob, { filename: 'capture.png' });
}

/**
 * Inject selection overlay JS + CSS into active tab.
 * (Works in Chrome + Firefox MV3)
 */
export async function beginSelectionOnActiveTab(tab) {
  if (!tab?.id) throw new Error('No tab id');

  // Prefer MV3 scripting injection (Chrome/Firefox)
  if (api.scripting?.executeScript) {
    // CSS first so UI doesn't flash unstyled
    if (api.scripting?.insertCSS) {
      await api.scripting.insertCSS({
        target: { tabId: tab.id },
        files: ['content/selectionOverlay.css']
      });
    }

    await api.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content/selectionOverlay.js']
    });

    return;
  }

  // Fallback: older APIs / MV2 style
  if (api.tabs?.insertCSS && api.tabs?.executeScript) {
    try {
      await api.tabs.insertCSS(tab.id, { file: 'content/selectionOverlay.css' });
    } catch {
      // ignore
    }

    await api.tabs.executeScript(tab.id, { file: 'content/selectionOverlay.js' });
    return;
  }

  throw new Error('Cannot inject selection overlay (no scripting API available).');
}

/**
 * Capture visible tab, crop to rect, upload.
 * rect: {x,y,width,height,dpr}
 */
export async function captureSelectionAndUpload(tab, rect) {
  const dataUrl = await captureVisibleDataUrl(tab);
  const blob = dataUrlToBlob(dataUrl);

  const cropped = await cropPngBlob(blob, rect);
  return uploadImageBlob(cropped, { filename: 'selection.png' });
}

async function cropPngBlob(blob, rect) {
  const bmp = await createImageBitmap(blob);

  const dpr = rect?.dpr || 1;
  let sx = Math.max(0, Math.round((rect?.x || 0) * dpr));
  let sy = Math.max(0, Math.round((rect?.y || 0) * dpr));
  let sw = Math.max(1, Math.round((rect?.width || 1) * dpr));
  let sh = Math.max(1, Math.round((rect?.height || 1) * dpr));

  const maxW = bmp.width;
  const maxH = bmp.height;

  // Clamp start coords
  if (sx >= maxW) sx = maxW - 1;
  if (sy >= maxH) sy = maxH - 1;

  // Clamp size
  sw = Math.min(sw, maxW - sx);
  sh = Math.min(sh, maxH - sy);

  const canvas = new OffscreenCanvas(sw, sh);
  const ctx = canvas.getContext('2d');

  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, sw, sh);

  return canvas.convertToBlob({ type: 'image/png' });
}