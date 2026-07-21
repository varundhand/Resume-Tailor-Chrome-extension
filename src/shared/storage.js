// Thin wrapper over chrome.storage.local for the small, durable pieces of
// state: API keys, provider settings, and base resume metadata/text. Larger
// binary/working state (compiled PDFs, session snapshots) lives in
// IndexedDB instead — see idb.js.

const KEYS = {
  PROVIDER_SETTINGS: "providerSettings",
  BASE_RESUME_META: "baseResumeMeta",
  BASE_RESUME_TEX: "baseResumeTex",
};

/** @returns {Promise<import('./types.js').ProviderSettings | null>} */
export async function getProviderSettings() {
  const { [KEYS.PROVIDER_SETTINGS]: value } = await chrome.storage.local.get(
    KEYS.PROVIDER_SETTINGS,
  );
  return value ?? null;
}

/** @param {import('./types.js').ProviderSettings} settings */
export async function setProviderSettings(settings) {
  await chrome.storage.local.set({ [KEYS.PROVIDER_SETTINGS]: settings });
}

/** @returns {Promise<import('./types.js').BaseResumeMeta | null>} */
export async function getBaseResumeMeta() {
  const { [KEYS.BASE_RESUME_META]: value } = await chrome.storage.local.get(
    KEYS.BASE_RESUME_META,
  );
  return value ?? null;
}

/** @returns {Promise<string | null>} */
export async function getBaseResumeTex() {
  const { [KEYS.BASE_RESUME_TEX]: value } = await chrome.storage.local.get(
    KEYS.BASE_RESUME_TEX,
  );
  return value ?? null;
}

/**
 * @param {string} tex
 * @param {import('./types.js').BaseResumeMeta} meta
 */
export async function setBaseResume(tex, meta) {
  await chrome.storage.local.set({
    [KEYS.BASE_RESUME_TEX]: tex,
    [KEYS.BASE_RESUME_META]: meta,
  });
}
