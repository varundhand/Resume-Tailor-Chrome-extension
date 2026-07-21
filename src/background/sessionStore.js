// Session CRUD backed by IndexedDB (src/shared/idb.js). A session is
// created once per "Tailor for this job" action and persists across the
// editor tab's lifetime (reprompts, edits, reloads).

import { getSession, putSession } from "../shared/idb.js";

/**
 * @param {Object} params
 * @param {import('../shared/types.js').JobPosting} params.jobPosting
 * @param {string} params.baseTex
 * @param {'anthropic' | 'gemini'} params.providerId
 * @param {string} params.modelId
 * @returns {import('../shared/types.js').Session}
 */
export function createSession({ jobPosting, baseTex, providerId, modelId }) {
  return {
    id: crypto.randomUUID(),
    jobPosting,
    baseTexSnapshot: baseTex,
    currentTex: baseTex,
    history: [],
    providerId,
    modelId,
    pdfFilename: null,
  };
}

export { getSession, putSession };
