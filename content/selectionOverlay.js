// src/content/selectionOverlay.js
// Self-contained selection overlay (no imports, no modules)

(function () {
  const api = globalThis.browser ?? globalThis.chrome;

  let overlay = null;
  let box = null;
  let startX = 0;
  let startY = 0;
  let dragging = false;

  function cleanup() {
    if (overlay) overlay.remove();
    overlay = null;
    box = null;
    dragging = false;
    document.documentElement.style.cursor = '';
    window.removeEventListener('keydown', onKey);
  }

  function onMouseDown(e) {
    if (e.button !== 0) return;

    dragging = true;
    startX = e.clientX;
    startY = e.clientY;

    box.style.left = `${startX}px`;
    box.style.top = `${startY}px`;
    box.style.width = `0px`;
    box.style.height = `0px`;
  }

  function onMouseMove(e) {
    if (!dragging) return;

    const x = Math.min(startX, e.clientX);
    const y = Math.min(startY, e.clientY);
    const w = Math.abs(e.clientX - startX);
    const h = Math.abs(e.clientY - startY);

    box.style.left = `${x}px`;
    box.style.top = `${y}px`;
    box.style.width = `${w}px`;
    box.style.height = `${h}px`;
  }

  async function onMouseUp() {
    if (!dragging) return;
    dragging = false;

    const rect = box.getBoundingClientRect();
    cleanup();

    try {
      await api.runtime.sendMessage({
        type: 'SELECTION_RESULT',
        rect: {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          dpr: window.devicePixelRatio || 1
        }
      });
    } catch {
      // ignore
    }
  }

  function onKey(e) {
    if (e.key === 'Escape') {
      cleanup();
    }
  }

  function createOverlay() {
    overlay = document.createElement('div');
    overlay.id = 'shotbin-select-overlay';

    box = document.createElement('div');
    box.id = 'shotbin-select-box';

    overlay.appendChild(box);
    document.body.appendChild(overlay);

    overlay.addEventListener('mousedown', onMouseDown);
    overlay.addEventListener('mousemove', onMouseMove);
    overlay.addEventListener('mouseup', onMouseUp);

    window.addEventListener('keydown', onKey);

    document.documentElement.style.cursor = 'crosshair';
  }

  // Prevent double injection
  if (document.getElementById('shotbin-select-overlay')) return;

  createOverlay();
})();