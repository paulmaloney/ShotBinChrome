// src/common/auth.js

import { api } from './util.js';

const KEY_TOKEN = 'shotbin_token';
const KEY_USER  = 'shotbin_user_cache'; // optional cache

export async function getToken() {
  const r = await api.storage.local.get(KEY_TOKEN);
  return r[KEY_TOKEN] || '';
}

export async function setToken(token) {
  const t = String(token || '').trim();
  await api.storage.local.set({ [KEY_TOKEN]: t });
}

export async function clearToken() {
  await api.storage.local.remove([KEY_TOKEN, KEY_USER]);
}

export async function isAuthed() {
  return !!(await getToken());
}

/**
 * Optional: store a small cached "me" object so popup can display username.
 */
export async function getCachedUser() {
  const r = await api.storage.local.get(KEY_USER);
  return r[KEY_USER] || null;
}

export async function setCachedUser(userObj) {
  await api.storage.local.set({ [KEY_USER]: userObj || null });
}