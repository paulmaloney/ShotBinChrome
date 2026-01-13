// src/recorder/recorder.js

import { api } from '../common/util.js';
import { MSG } from '../common/constants.js';
import { uploadVideoBlob } from '../common/api.js';

let recorder = null;
let chunks = [];
let stream = null;
let startedAt = 0;

function safeSend(msg) {
  try { return api.runtime.sendMessage(msg); } catch { return null; }
}

// Forward runtime errors from the offscreen/recorder context to background
globalThis.addEventListener('error', (e) => {
  safeSend({ type: MSG.UPLOAD_ERROR, error: `[recorder error] ${e?.message || e}` });
});
globalThis.addEventListener('unhandledrejection', (e) => {
  safeSend({ type: MSG.UPLOAD_ERROR, error: `[recorder rejection] ${e?.reason?.message || e?.reason || e}` });
});

// Signal that recorder.js loaded
safeSend({ type: MSG.UPLOAD_PROGRESS, value: 0.01, note: 'recorder.js loaded' });

function pickMime() {
  const cands = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm'
  ];
  for (const m of cands) {
    if (globalThis.MediaRecorder?.isTypeSupported?.(m)) return m;
  }
  return '';
}

async function getTabStream(streamId) {
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      mandatory: {
        chromeMediaSource: 'tab',
        chromeMediaSourceId: streamId
      }
    }
  });
}

async function startRecording(streamId) {
  if (!streamId) throw new Error('Missing streamId');
  if (recorder && recorder.state !== 'inactive') return;

  stream = await getTabStream(streamId);

  chunks = [];
  const mime = pickMime();
  recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);

  safeSend({ type: MSG.UPLOAD_PROGRESS, value: 0.03, note: 'MediaRecorder created' });

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  recorder.onstop = async () => {
    try {
      safeSend({ type: MSG.UPLOAD_PROGRESS, value: 0.12, note: `onstop fired (chunks=${chunks.length})` });

      const blob = new Blob(chunks, { type: recorder?.mimeType || 'video/webm' });

      // Guard: empty/tiny recordings
      if (!blob.size || blob.size < 50_000) {
        safeSend({
          type: MSG.UPLOAD_ERROR,
          error: `Recording produced an empty/tiny blob (${blob.size} bytes). chunks=${chunks.length}`
        });
        return;
      }

      // Stop tracks now (after MediaRecorder finalized)
      try { stream?.getTracks()?.forEach(t => t.stop()); } catch {}
      stream = null;

      const durationMs = startedAt ? (Date.now() - startedAt) : 1000;

      safeSend({ type: MSG.UPLOAD_PROGRESS, value: 0.15, note: `upload start (blob=${blob.size} bytes)` });

      const out = await uploadVideoBlob(blob, {
        mime: blob.type || 'video/webm',
        duration_ms: durationMs,
        onProgress: (v) => {
          try { api.runtime.sendMessage({ type: MSG.UPLOAD_PROGRESS, value: v }); } catch {}
        }
      });

      safeSend({
        type: MSG.UPLOAD_DONE,
        kind: 'video',
        ...out
      });
    } catch (e) {
      safeSend({ type: MSG.UPLOAD_ERROR, error: String(e?.message || e) });
    } finally {
      recorder = null;
      chunks = [];
      startedAt = 0;
    }
  };

  recorder.start(1000);
  safeSend({ type: MSG.UPLOAD_PROGRESS, value: 0.04, note: 'MediaRecorder started' });
}

function stopRecording() {
  try {
    if (!recorder) {
      safeSend({ type: MSG.UPLOAD_ERROR, error: 'No recorder instance to stop' });
      return;
    }
    if (recorder.state === 'inactive') return;

    // Flush final chunk
    try { recorder.requestData(); } catch {}
    recorder.stop();

    // DO NOT stop stream tracks here; let onstop do it
  } catch (e) {
    safeSend({ type: MSG.UPLOAD_ERROR, error: String(e?.message || e) });
  }
}

api.runtime.onMessage.addListener((msg) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'PING') {
    safeSend({ type: 'PONG', where: 'recorder', ts: Date.now() });
    return;
  }

  if (msg.type === MSG.RECORDER_START) {
    startedAt = msg.startedAt || Date.now();
    safeSend({ type: MSG.UPLOAD_PROGRESS, value: 0.02, note: 'RECORDER_START received' });

    startRecording(msg.streamId).catch((e) => {
      safeSend({ type: MSG.UPLOAD_ERROR, error: String(e?.message || e) });
    });
    return;
  }

  if (msg.type === MSG.RECORDER_STOP) {
    safeSend({ type: MSG.UPLOAD_PROGRESS, value: 0.10, note: 'RECORDER_STOP received' });
    stopRecording();
  }
});