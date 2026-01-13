// src/background/recordingController.js

import { api, isChrome, getRuntimeURL } from '../common/util.js';
import { MSG } from '../common/constants.js';
import { broadcast } from '../common/messaging.js';

let state = {
  recording: false,
  recorderTabId: null,
  startedAt: 0,
  sourceTabId: null
};

export function getRecordingState() {
  return { ...state };
}

export async function startTabRecording(tabId) {
  if (state.recording) return;

  state.recording = true;
  state.startedAt = Date.now();
  state.sourceTabId = tabId;

  broadcast({ type: MSG.RECORDING_STATUS, recording: true });

  // Chrome offscreen preferred
  if (isChrome() && api.offscreen?.createDocument) {
    await ensureOffscreenRecorder();

    // Prove recorder context is alive (will answer with PONG)
    try {
      const pong = await api.runtime.sendMessage({ type: 'PING' });
      console.log('[ShotBin] recorder PING->', pong);
    } catch (e) {
      console.log('[ShotBin] recorder PING failed', e);
    }

    const streamId = await api.tabCapture.getMediaStreamId({ targetTabId: tabId });

    await api.runtime.sendMessage({
      type: MSG.RECORDER_START,
      streamId,
      startedAt: state.startedAt
    });

    return;
  }

  // Firefox/fallback: open recorder page as inactive tab
  const url = getRuntimeURL('recorder/recorder.html');
  const t = await api.tabs.create({ url, active: false });
  state.recorderTabId = t.id;

  const streamId = await api.tabCapture.getMediaStreamId({ targetTabId: tabId });

  // give the page a moment to load then start
  setTimeout(() => {
    api.runtime
      .sendMessage({
        type: MSG.RECORDER_START,
        streamId,
        startedAt: state.startedAt
      })
      .catch(() => {});
  }, 300);
}

export async function stopTabRecording() {
  if (!state.recording) return;

  state.recording = false;
  broadcast({ type: MSG.RECORDING_STATUS, recording: false });

  try {
    // Prove recorder context is alive before stopping (will answer with PONG)
    try {
      const pong = await api.runtime.sendMessage({ type: 'PING' });
      console.log('[ShotBin] recorder PING(stop)->', pong);
    } catch (e) {
      console.log('[ShotBin] recorder PING(stop) failed', e);
    }

    await api.runtime.sendMessage({ type: MSG.RECORDER_STOP });
  } catch {}
}

api.runtime.onMessage.addListener((msg) => {
  (async () => {
    if (!msg?.type) return;

    // Recorder heartbeat
    if (msg.type === 'PONG') {
      console.log('[ShotBin] got PONG from recorder', msg);
      return;
    }

    // Optional diagnostic notes emitted by recorder
    if (msg.type === MSG.UPLOAD_PROGRESS && msg.note) {
      console.log('[ShotBin] recorder note:', msg.note, msg.value);
    }

    // Progress from recorder upload
    if (msg.type === MSG.UPLOAD_PROGRESS) {
      if (typeof msg.value === 'number') {
        broadcast({ type: MSG.UPLOAD_PROGRESS, value: msg.value });
      }
      return;
    }

    // Upload done from recorder
    if (msg.type === MSG.UPLOAD_DONE && msg.kind === 'video') {
      try {
        broadcast({ type: MSG.UPLOAD_PROGRESS, value: 1 });
        broadcast({ type: MSG.UPLOAD_DONE, kind: 'video', ...msg });

        if (msg?.share_url) {
          const full = String(msg.share_url).startsWith('http')
            ? msg.share_url
            : `https://app.shotbin.com${msg.share_url}`;
          await api.tabs.create({ url: full });
        }
      } catch (e) {
        broadcast({ type: MSG.UPLOAD_ERROR, error: String(e?.message || e) });
      } finally {
        await cleanupRecorder();
      }
      return;
    }

    // Upload error from recorder
    if (msg.type === MSG.UPLOAD_ERROR) {
      try {
        broadcast({ type: MSG.UPLOAD_ERROR, error: String(msg.error || 'Upload failed') });
      } finally {
        await cleanupRecorder();
      }
      return;
    }

    // Old path guard
    if (msg.type === MSG.RECORDER_BLOB) {
      broadcast({
        type: MSG.UPLOAD_ERROR,
        error:
          'Recorder is sending RECORDER_BLOB (large payload). Update recorder.js to upload directly and send MSG.UPLOAD_DONE instead.'
      });
      await cleanupRecorder();
    }
  })();
});

async function cleanupRecorder() {
  // Close recorder tab if used
  if (state.recorderTabId) {
    try { await api.tabs.remove(state.recorderTabId); } catch {}
    state.recorderTabId = null;
  }

  // Close offscreen if used
  if (isChrome() && api.offscreen?.closeDocument) {
    try { await api.offscreen.closeDocument(); } catch {}
  }

  state.startedAt = 0;
  state.sourceTabId = null;
}

async function ensureOffscreenRecorder() {
  try {
    await api.offscreen.createDocument({
      url: 'recorder/recorder.html',
      reasons: ['USER_MEDIA'],
      justification: 'Record tab using getUserMedia + tabCapture streamId'
    });
  } catch {
    // ignore "already exists"
  }
}