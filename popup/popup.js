// src/popup/popup.js

import { send } from '../common/messaging.js';
import { MSG } from '../common/constants.js';

const api = globalThis.browser ?? globalThis.chrome;

const $ = (id) => document.getElementById(id);

const btnShot   = $('btnShot');
const btnSelect = $('btnSelect');
const btnRec    = $('btnRec');
const btnStop   = $('btnStop');
const statusEl  = $('status');
const recDot    = $('recDot');

function setStatus(text) {
  statusEl.textContent = text || '';
}

function setRecordingUI(recording) {
  recDot.classList.toggle('on', !!recording);
  btnRec.disabled = !!recording;
  btnStop.disabled = !recording;
}

/**
 * Run a background action and keep the popup open if it fails,
 * showing the real error text.
 */
async function run(actionMsg, busyText, { closeOnSuccess = true } = {}) {
  setStatus(busyText);

  try {
    const res = await send(actionMsg);

    if (res && res.ok === false) {
      setStatus(res.error || 'Failed');
      return;
    }

    setStatus('OK');

    if (closeOnSuccess) {
      // small delay so user can see "OK"
      setTimeout(() => window.close(), 120);
    }
  } catch (e) {
    setStatus(String(e?.message || e || 'Failed'));
  }
}

async function init() {
  try {
    const res = await send({ type: MSG.GET_STATE });
    if (res?.recording) setRecordingUI(true);
  } catch {
    // ignore
  }
}

btnShot.addEventListener('click', () => {
  run({ type: MSG.CAPTURE_VISIBLE }, 'Capturing…');
});

btnSelect.addEventListener('click', async () => {
  // Selection happens on the page; we can close immediately if START_SELECTION succeeds.
  await run({ type: MSG.START_SELECTION }, 'Select an area…', { closeOnSuccess: false });
});

btnRec.addEventListener('click', () => {
  run({ type: MSG.START_RECORDING }, 'Starting recording…');
});

btnStop.addEventListener('click', () => {
  run({ type: MSG.STOP_RECORDING }, 'Stopping…');
});

// Live updates from background (only while popup is open)
api.runtime.onMessage.addListener((msg) => {
  if (!msg || !msg.type) return;

  if (msg.type === MSG.RECORDING_STATUS) {
    setRecordingUI(!!msg.recording);
    if (msg.recording) setStatus('Recording…');
    else setStatus('');
  }

  if (msg.type === MSG.UPLOAD_PROGRESS) {
    const v = typeof msg.value === 'number' ? msg.value : null;
    if (v !== null) setStatus(`Uploading… ${Math.round(v * 100)}%`);
  }

  if (msg.type === MSG.UPLOAD_ERROR) {
    setStatus(msg.error || 'Upload failed');
  }

  if (msg.type === MSG.UPLOAD_DONE) {
    setStatus('Uploaded');
  }
});

// Init
init();