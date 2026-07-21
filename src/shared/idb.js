// IndexedDB-backed store (via idb-keyval) for session working state:
// in-progress tex, compiled PDF byte caches, and reprompt history. Kept
// separate from chrome.storage.local, which has a small soft quota and is
// a poor fit for binary PDF blobs.

import { get, set, del, createStore } from "idb-keyval";

const sessionStore = createStore("resume-tailor-sessions", "sessions");

const sessionKey = (id) => `session:${id}`;

/**
 * @param {string} sessionId
 * @returns {Promise<import('./types.js').Session | undefined>}
 */
export function getSession(sessionId) {
  return get(sessionKey(sessionId), sessionStore);
}

/** @param {import('./types.js').Session} session */
export function putSession(session) {
  return set(sessionKey(session.id), session, sessionStore);
}

/** @param {string} sessionId */
export function deleteSession(sessionId) {
  return del(sessionKey(sessionId), sessionStore);
}
