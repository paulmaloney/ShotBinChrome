// src/background/background.js

import { api } from '../common/util.js';
import { MSG } from '../common/constants.js';
import { onAny, broadcast } from '../common/messaging.js';

import {
  captureVisibleAndUpload,
  beginSelectionOnActiveTab,
  captureSelectionAndUpload
} from './screenshotController.js';

import {
  startTabRecording,
  stopTabRecording,
  getRecordingState
} from './recordingController.js';

console.log('[ShotBin] service worker loaded');

async function getActiveTab() {
  const tabs = await api.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}

async function openShare(url) {
  if (!url) return;
  const full = url.startsWith('http') ? url : `https://app.shotbin.com${url}`;
  await api.tabs.create({ url: full });
}


function isRestrictedUrl(url = '') {
  return (
    url.startsWith('chrome://') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('edge://') ||
    url.startsWith('about:') ||
    url.startsWith('moz-extension://') ||
    url.startsWith('file://') // requires "Allow access to file URLs" if you want this
  );
}

function errMsg(e) {
  const m = String(e?.message || e || '');
  const last = api?.runtime?.lastError?.message;
  return last ? `${m} (${last})` : m;
}

/* ----------------------------- Actions ----------------------------- */

async function handleCaptureVisible() {
  const tab = await getActiveTab();
  if (!tab) throw new Error('No active tab');
  if (isRestrictedUrl(tab.url || '')) {
    throw new Error('Cannot capture this page (restricted URL). Try a normal website tab.');
  }

  console.log('[ShotBin] CAPTURE_VISIBLE', { tabId: tab.id, url: tab.url });

  broadcast({ type: MSG.UPLOAD_PROGRESS, value: 0.1 });

  console.log('[ShotBin] CAPTURE_VISIBLE capture+upload start');
  const out = await captureVisibleAndUpload(tab);
  console.log('[ShotBin] CAPTURE_VISIBLE capture+upload done', out);

  broadcast({ type: MSG.UPLOAD_PROGRESS, value: 1 });
  broadcast({ type: MSG.UPLOAD_DONE, kind: 'image', ...out });

  await openShare(out.share_url);
}

async function handleStartSelection() {
  const tab = await getActiveTab();
  if (!tab?.id) throw new Error('No active tab');
  if (isRestrictedUrl(tab.url || '')) {
    throw new Error('Cannot capture this page (restricted URL). Try a normal website tab.');
  }

  console.log('[ShotBin] START_SELECTION', { tabId: tab.id, url: tab.url });

  await beginSelectionOnActiveTab(tab);
}

/**
 * IMPORTANT:
 * We must use sender.tab.id here (not getActiveTab),
 * because the active tab can change between drag selection and mouseup.
 */
async function handleSelectionResult(rect, sender) {
  const tabId = sender?.tab?.id;
  if (!tabId) throw new Error('No sender tab id');

  const tab = await api.tabs.get(tabId);
  if (!tab) throw new Error('No tab for selection result');

  if (isRestrictedUrl(tab.url || '')) {
    throw new Error('Cannot capture this page (restricted URL). Try a normal website tab.');
  }

  console.log('[ShotBin] SELECTION_RESULT', { tabId, rect, url: tab.url });

  broadcast({ type: MSG.UPLOAD_PROGRESS, value: 0.1 });

  console.log('[ShotBin] SELECTION capture+upload start');
  const out = await captureSelectionAndUpload(tab, rect);
  console.log('[ShotBin] SELECTION capture+upload done', out);

  broadcast({ type: MSG.UPLOAD_PROGRESS, value: 1 });
  broadcast({ type: MSG.UPLOAD_DONE, kind: 'image', ...out });

  await openShare(out.share_url);
}

async function handleStartRecording() {
  const tab = await getActiveTab();
  if (!tab?.id) throw new Error('No active tab');
  if (isRestrictedUrl(tab.url || '')) {
    throw new Error('Cannot record this page (restricted URL). Try a normal website tab.');
  }

  console.log('[ShotBin] START_RECORDING', { tabId: tab.id, url: tab.url });

  await startTabRecording(tab.id);
  broadcast({ type: MSG.RECORDING_STATUS, recording: true });
}

async function handleStopRecording() {
  console.log('[ShotBin] STOP_RECORDING');
  await stopTabRecording();
  broadcast({ type: MSG.RECORDING_STATUS, recording: false });
}

/* --------------------------- Context Menus -------------------------- */

function setupContextMenus() {
  if (!api.contextMenus) return;

  try {
    api.contextMenus.removeAll(() => {
      api.contextMenus.create({
        id: 'shotbin_capture_visible',
        title: 'ShotBin: Screenshot visible',
        contexts: ['page', 'action']
      });
      api.contextMenus.create({
        id: 'shotbin_capture_select',
        title: 'ShotBin: Screenshot selection',
        contexts: ['page', 'action']
      });
      api.contextMenus.create({
        id: 'shotbin_record_tab',
        title: 'ShotBin: Record tab',
        contexts: ['page', 'action']
      });
      api.contextMenus.create({
        id: 'shotbin_stop_recording',
        title: 'ShotBin: Stop recording',
        contexts: ['page', 'action']
      });
    });
  } catch (e) {
    console.log('[ShotBin] contextMenus setup failed', errMsg(e));
  }
}

api.runtime?.onInstalled?.addListener?.(() => {
  console.log('[ShotBin] installed');
  setupContextMenus();
});

api.contextMenus?.onClicked?.addListener?.(async (info) => {
  try {
    if (info.menuItemId === 'shotbin_capture_visible') await handleCaptureVisible();
    if (info.menuItemId === 'shotbin_capture_select') await handleStartSelection();
    if (info.menuItemId === 'shotbin_record_tab') await handleStartRecording();
    if (info.menuItemId === 'shotbin_stop_recording') await handleStopRecording();
  } catch (e) {
    const m = errMsg(e);
    console.log('[ShotBin] contextMenus error', m);
    broadcast({ type: MSG.UPLOAD_ERROR, error: m });
  }
});

/* --------------------------- Message Router -------------------------- */

onAny(async (msg, sender) => {
  if (!msg?.type) return;

  try {
    switch (msg.type) {
      case MSG.GET_STATE:
        return { ok: true, recording: getRecordingState().recording };

      case MSG.CAPTURE_VISIBLE:
        await handleCaptureVisible();
        return { ok: true };

      case MSG.START_SELECTION:
        await handleStartSelection();
        return { ok: true };

      case MSG.SELECTION_RESULT:
        await handleSelectionResult(msg.rect, sender);
        return { ok: true };

      case MSG.START_RECORDING:
        await handleStartRecording();
        return { ok: true };

      case MSG.STOP_RECORDING:
        await handleStopRecording();
        return { ok: true };

      default:
        return { ok: false, error: 'Unknown message type' };
    }
  } catch (e) {
    const m = errMsg(e);
    console.log('[ShotBin] error handling', msg.type, m);
    broadcast({ type: MSG.UPLOAD_ERROR, error: m });
    return { ok: false, error: m };
  }
});