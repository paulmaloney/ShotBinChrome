import {
  getToken,
  setToken,
  clearToken,
  getCachedUser
} from '../common/auth.js';

import { whoami } from '../common/api.js';

const $ = (id) => document.getElementById(id);

const authedEl = $('authed');
const unauthedEl = $('unauthed');
const userLabel = $('userLabel');
const tokenInput = $('tokenInput');
const saveBtn = $('saveBtn');
const logoutBtn = $('logoutBtn');
const msgEl = $('msg');

function showMsg(text, type = '') {
  msgEl.textContent = text;
  msgEl.className = `msg ${type}`;
}

async function refreshUI() {
  const token = await getToken();

  if (!token) {
    authedEl.hidden = true;
    unauthedEl.hidden = false;
    return;
  }

  // Try cached user first
  const cached = await getCachedUser();
  if (cached?.username) {
    userLabel.textContent = cached.username;
    authedEl.hidden = false;
    unauthedEl.hidden = true;
    return;
  }

  // Validate token with backend
  try {
    const res = await whoami();
    if (res?.user?.username) {
      userLabel.textContent = res.user.username;
      authedEl.hidden = false;
      unauthedEl.hidden = true;
    } else {
      throw new Error('Invalid response');
    }
  } catch {
    await clearToken();
    authedEl.hidden = true;
    unauthedEl.hidden = false;
  }
}

saveBtn?.addEventListener('click', async () => {
  const token = tokenInput.value.trim();
  if (!token) {
    showMsg('Please enter a token.', 'err');
    return;
  }

  saveBtn.disabled = true;
  showMsg('Connecting…');

  try {
    await setToken(token);
    const res = await whoami();

    if (!res?.user?.username) {
      throw new Error('Invalid token');
    }

    tokenInput.value = '';
    showMsg('Connected successfully.', 'ok');
    await refreshUI();
  } catch (e) {
    await clearToken();
    showMsg('Token is invalid or expired.', 'err');
  } finally {
    saveBtn.disabled = false;
  }
});

logoutBtn?.addEventListener('click', async () => {
  await clearToken();
  showMsg('Disconnected.', 'ok');
  await refreshUI();
});

// Init
refreshUI();