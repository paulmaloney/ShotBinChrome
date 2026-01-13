// src/common/api.js
// Maps extension uploads to your existing ShotBin PHP routes.
// Designed to be resilient to non-JSON responses (PHP warnings, HTML, plain text).

import { getToken } from './auth.js';

const ORIGIN = 'https://app.shotbin.com';
const VIDEO_CHUNK_SIZE = 5 * 1024 * 1024;

async function authedFetch(path, opts = {}) {
  const token = await getToken();
  const headers = new Headers(opts.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);

  // Hint to server we expect JSON, but don't rely on it.
  if (!headers.has('Accept')) headers.set('Accept', 'application/json');

  // NOTE: keep template literal here (MV3 module context supports it).
  // If you ever run into parsing issues again, switch to string concatenation.
  return fetch(`${ORIGIN}${path}`, {
    ...opts,
    headers,
    credentials: 'include' // IMPORTANT for your session-based PHP endpoints
  });
}

async function readText(res) {
  const t = await res.text();
  return t ?? '';
}

function tryParseJson(text) {
  const s = String(text || '').trim();
  if (!s) return { ok: true, json: null };
  try {
    return { ok: true, json: JSON.parse(s) };
  } catch {
    return { ok: false, json: null };
  }
}

function shorten(text, n = 260) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n) + '…' : s;
}

async function readJsonOrHelpfulError(res, label) {
  const text = await readText(res);
  const parsed = tryParseJson(text);

  if (!res.ok) {
    // If server returns JSON error, use it, otherwise include snippet.
    if (parsed.ok && parsed.json) {
      const msg = parsed.json.error || parsed.json.message || JSON.stringify(parsed.json);
      throw new Error(`${label} failed (${res.status}): ${msg}`);
    }
    throw new Error(`${label} failed (${res.status}): ${shorten(text) || 'No response body'}`);
  }

  if (!parsed.ok) {
    throw new Error(`${label} returned invalid JSON: ${shorten(text) || 'Empty response'}`);
  }

  return parsed.json;
}

/* ------------------------------------------------------------------ */
/* IMAGE: upload_temp.php + commit_crop.php                            */
/* ------------------------------------------------------------------ */

export async function uploadImageBlob(blob, meta = {}) {
  const filename = meta.filename || 'capture.png';

  // Helper: get actual pixel dimensions from the blob
  async function getImageSize(b) {
    const bmp = await createImageBitmap(b);
    return { width: bmp.width, height: bmp.height };
  }

  // 1) upload_temp.php
  const fd = new FormData();
  fd.append('file', blob, filename);

  const upRes = await authedFetch('/app/api/upload_temp.php', {
    method: 'POST',
    body: fd
  });

  const up = await readJsonOrHelpfulError(upRes, 'upload_temp.php');

  const tempId =
    up?.temp_id ??
    up?.tempId ??
    up?.id ??
    null;

  const originalFilename =
    up?.original_filename ??
    up?.originalFilename ??
    filename;

  if (!tempId) {
    throw new Error(`upload_temp.php response missing temp_id: ${JSON.stringify(up)}`);
  }

  // 2) commit_crop.php (expects JSON)
  // If caller provides cropData use it, otherwise commit full image bounds.
  const size = await getImageSize(blob);
  const crop = meta.cropData || {
    x: 0,
    y: 0,
    width: size.width,
    height: size.height,
    rotate: 0
  };

  const payload = {
    temp_id: String(tempId),
    original_filename: originalFilename,
    crop,
    // common flat fields many PHP scripts expect:
    x: crop.x ?? 0,
    y: crop.y ?? 0,
    width: crop.width ?? size.width,
    height: crop.height ?? size.height,
    rotate: crop.rotate ?? 0
  };

  const commitRes = await authedFetch('/app/api/commit_crop.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify(payload)
  });

  const committed = await readJsonOrHelpfulError(commitRes, 'commit_crop.php');

  return {
    id: committed?.id ?? committed?.image_id ?? null,
    share_url: committed?.share_url || committed?.url || null,
    raw: committed
  };
}

/* ------------------------------------------------------------------ */
/* VIDEO: upload_start.php + upload_chunk.php + upload_finish.php      */
/* ------------------------------------------------------------------ */

export async function uploadVideoBlob(blob, meta = {}) {
  const mime = meta.mime || blob.type || 'video/webm';
  const durationMs = Number(meta.duration_ms || 0);

  if (!durationMs || durationMs <= 0) {
    throw new Error('Missing duration_ms for upload_finish.php');
  }

  const onProgress = typeof meta.onProgress === 'function' ? meta.onProgress : null;

  const chunkSize = VIDEO_CHUNK_SIZE;
  const totalChunks = Math.max(1, Math.ceil(blob.size / chunkSize));

  // 1) START
  const startRes = await authedFetch('/api/video/upload_start.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({
      mime,
      total_chunks: totalChunks,
      chunk_size: chunkSize
    })
  });

  const start = await readJsonOrHelpfulError(startRes, 'upload_start.php');
  if (!start?.ok) throw new Error(start?.error || 'upload_start.php failed');

  const uploadId = start.upload_id;
  const uploadKey = start.upload_key;

  if (!uploadId || !uploadKey) {
    throw new Error('upload_start.php missing upload_id/upload_key');
  }

  if (onProgress) onProgress(0.15);

  // 2) CHUNKS (raw bytes)
  for (let i = 0; i < totalChunks; i++) {
    const startByte = i * chunkSize;
    const endByte = Math.min(blob.size, startByte + chunkSize);

    const chunkBlob = blob.slice(startByte, endByte);
    const arrayBuffer = await chunkBlob.arrayBuffer();

    const chunkRes = await authedFetch(
      '/api/video/upload_chunk.php?upload_id=' + encodeURIComponent(uploadId),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'Accept': 'application/json',
          'X-Upload-Key': uploadKey,
          'X-Chunk-Index': String(i)
        },
        body: arrayBuffer
      }
    );

    // IMPORTANT: parse JSON + validate bytes written if provided
    const chunkJson = await readJsonOrHelpfulError(chunkRes, `upload_chunk.php chunk ${i}`);

    if (chunkJson?.ok !== true) {
      throw new Error(
        `upload_chunk.php chunk ${i} failed: ${chunkJson?.error || JSON.stringify(chunkJson)}`
      );
    }

    // If server returns bytes, validate they match what we sent
    if (typeof chunkJson.bytes === 'number') {
      const expected = arrayBuffer.byteLength;
      if (chunkJson.bytes !== expected) {
        throw new Error(
          `Chunk ${i} bytes mismatch: sent ${expected}, server wrote ${chunkJson.bytes}`
        );
      }
    }

    if (onProgress) {
      const p = 0.15 + ((i + 1) / totalChunks) * 0.75;
      onProgress(p);
    }
  }

  // 3) FINISH
  const finishRes = await authedFetch('/api/video/upload_finish.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({
      upload_id: uploadId,
      upload_key: uploadKey,
      duration_ms: durationMs
    })
  });

  const fin = await readJsonOrHelpfulError(finishRes, 'upload_finish.php');
  if (!fin?.ok) throw new Error(fin?.error || 'upload_finish.php failed');

  if (onProgress) onProgress(1);

  return {
    id: fin.video_id || null,
    share_url: fin.share_url || null,
    raw: fin
  };
}

/**
 * Optional: your Options page calls whoami().
 * You don't have a direct /me endpoint listed, so use list_media.php as an auth probe.
 */
export async function whoami() {
  const res = await authedFetch('/app/api/list_media.php?limit=1', { method: 'GET' });

  const text = await readText(res);
  if (!res.ok) throw new Error(`Not authenticated: ${shorten(text)}`);

  const parsed = tryParseJson(text);
  return { ok: true, raw: parsed.ok ? parsed.json : text };
}