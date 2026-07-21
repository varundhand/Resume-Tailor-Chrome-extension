// Background service worker entrypoint. Owns all LLM calls (API keys never
// leave this context), routes messages between popup/options/editor, and
// owns session lifecycle.

import { getBaseResumeTex, getProviderSettings } from "../shared/storage.js";
import { extractCandidateName, extractCompanyName, generatePdfFilename } from "../shared/pdfFilename.js";
import { callTailorProvider } from "./providers/llmProvider.js";
import { validateAndFixGrammar } from "./providers/grammarValidator.js";
import { createSession, getSession, putSession } from "./sessionStore.js";

/**
 * Runs the post-validation grammar/brace cleanup pass and computes the
 * filename the tailored PDF should download as. Only actually rewrites the
 * text when structural validation passed — on a rejected rewrite there's
 * nothing new to clean up, and finalTex is just the unchanged original.
 *
 * @param {import('../shared/types.js').TailorResult} result
 * @param {string} jobDescriptionText
 * @returns {{ finalTex: string, grammarIssues: string[], pdfFilename: string }}
 */
function postProcessTailorResult(result, jobDescriptionText) {
  let finalTex = result.tex;
  let grammarIssues = [];
  if (result.validation.passed) {
    const grammarResult = validateAndFixGrammar(result.tex);
    finalTex = grammarResult.tex;
    grammarIssues = grammarResult.issues;
    if (grammarIssues.length) {
      console.log("[resume-tailor] postProcessTailorResult: grammar cleanup applied", grammarIssues);
    }
  }

  const pdfFilename = generatePdfFilename(extractCandidateName(finalTex), extractCompanyName(jobDescriptionText));
  console.log("[resume-tailor] postProcessTailorResult: computed filename", pdfFilename);
  return { finalTex, grammarIssues, pdfFilename };
}

const SCRAPE_SCRIPT_PATH = "content-scripts/scrapeJobPosting.js";

/**
 * Injects the on-demand job-posting scraper into the given tab and returns
 * its result. Returns null (with a reason) if scraping failed or the tab
 * isn't accessible (e.g. a chrome:// page).
 *
 * @param {number} tabId
 * @returns {Promise<{ jobPosting: import('../shared/types.js').JobPosting | null, reason?: string }>}
 */
async function scrapeTab(tabId) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      files: [SCRAPE_SCRIPT_PATH],
    });
    if (!result) {
      return { jobPosting: null, reason: "No job description could be extracted from this page." };
    }
    return { jobPosting: result };
  } catch (err) {
    return {
      jobPosting: null,
      reason: `Could not scrape this tab: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * Reads provider settings and throws a descriptive error if the active
 * provider has no API key configured yet, rather than letting the SDK
 * fail with an opaque auth error.
 *
 * @returns {Promise<{ providerId: 'anthropic' | 'gemini', apiKey: string, model: string }>}
 */
async function resolveActiveProvider() {
  const settings = await getProviderSettings();
  if (!settings) {
    throw new Error("No LLM provider configured yet. Open the extension's settings page to add an API key.");
  }
  const providerId = settings.activeProvider;
  const providerConfig = settings[providerId];
  if (!providerConfig?.apiKey) {
    throw new Error(`No API key configured for ${providerId}. Open the extension's settings page to add one.`);
  }
  return { providerId, apiKey: providerConfig.apiKey, model: providerConfig.model };
}

/**
 * @param {import('../shared/types.js').JobPosting} jobPosting
 */
async function startTailoring(jobPosting) {
  console.log("[resume-tailor] startTailoring: start", { title: jobPosting.title, company: jobPosting.company });

  const baseTex = await getBaseResumeTex();
  if (!baseTex) {
    throw new Error("No base resume uploaded yet. Open the extension's settings page to upload one.");
  }

  const { providerId, apiKey, model } = await resolveActiveProvider();

  const result = await callTailorProvider({
    providerId,
    apiKey,
    model,
    currentTex: baseTex,
    jobDescriptionText: jobPosting.descriptionText,
    instruction: null,
  });

  const { finalTex, grammarIssues, pdfFilename } = postProcessTailorResult(result, jobPosting.descriptionText);
  console.log("[resume-tailor] startTailoring: done", { validationPassed: result.validation.passed, pdfFilename });

  const session = createSession({ jobPosting, baseTex, providerId, modelId: model });
  session.currentTex = finalTex;
  session.pdfFilename = pdfFilename;
  session.history.push({
    instruction: "(initial tailoring pass)",
    explanation: result.explanation,
    timestamp: new Date().toISOString(),
    validationPassed: result.validation.passed,
    validationIssues: result.validation.issues,
    grammarIssues,
  });
  await putSession(session);

  const editorUrl = chrome.runtime.getURL(`src/editor/index.html?sessionId=${session.id}`);
  await chrome.tabs.create({ url: editorUrl });

  return { session, result: { ...result, tex: finalTex } };
}

/**
 * @param {string} sessionId
 * @param {string} currentTex
 * @param {string | null} instruction
 */
async function reprompt(sessionId, currentTex, instruction) {
  console.log("[resume-tailor] reprompt: start", { sessionId, hasInstruction: !!instruction });
  const session = await getSession(sessionId);
  if (!session) {
    throw new Error(`Session ${sessionId} not found.`);
  }

  const { providerId, apiKey, model } = await resolveActiveProvider();

  const result = await callTailorProvider({
    providerId,
    apiKey,
    model,
    currentTex,
    jobDescriptionText: session.jobPosting.descriptionText,
    instruction,
  });

  const { finalTex, grammarIssues, pdfFilename } = postProcessTailorResult(result, session.jobPosting.descriptionText);

  session.history.push({
    instruction: instruction ?? "(reprompt)",
    explanation: result.explanation,
    timestamp: new Date().toISOString(),
    validationPassed: result.validation.passed,
    validationIssues: result.validation.issues,
    grammarIssues,
  });
  if (result.validation.passed) {
    session.currentTex = finalTex;
    session.pdfFilename = pdfFilename;
  }
  // On validation failure, callTailorProvider already returns { tex:
  // currentTex, ... } so the caller (editor) can safely discard the
  // result without touching Monaco content itself — but we still record
  // the attempt in history so the failure reason isn't silently lost.
  await putSession(session);

  return { ...result, tex: finalTex };
}

/**
 * @param {import('../shared/types.js').ExtensionMessage} message
 * @param {chrome.runtime.MessageSender} sender
 * @param {(response?: any) => void} sendResponse
 * @returns {boolean | undefined} true to keep the message channel open for
 *   an async sendResponse.
 */
function handleMessage(message, sender, sendResponse) {
  switch (message.type) {
    case "SCRAPE_ACTIVE_TAB": {
      const tabId = sender.tab?.id;
      if (tabId == null) {
        // Message came from the popup, not a content script — query for
        // the active tab in the current window instead.
        chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
          if (!tab?.id) {
            sendResponse({ ok: false, error: "No active tab found." });
            return;
          }
          scrapeTab(tab.id).then((result) => sendResponse({ ok: true, ...result }));
        });
        return true;
      }
      scrapeTab(tabId).then((result) => sendResponse({ ok: true, ...result }));
      return true;
    }

    case "START_TAILORING":
      startTailoring(message.jobPosting)
        .then(({ session, result }) => sendResponse({ ok: true, sessionId: session.id, result }))
        .catch((err) => {
          console.error("[resume-tailor] START_TAILORING failed", err);
          sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
        });
      return true;

    case "GET_SESSION":
      getSession(message.sessionId)
        .then((session) => sendResponse({ ok: true, session: session ?? null }))
        .catch((err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
      return true;

    case "SAVE_SESSION":
      getSession(message.sessionId)
        .then(async (session) => {
          if (!session) {
            sendResponse({ ok: false, error: `Session ${message.sessionId} not found.` });
            return;
          }
          session.currentTex = message.currentTex;
          await putSession(session);
          sendResponse({ ok: true });
        })
        .catch((err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
      return true;

    case "REPROMPT_REQUEST":
      reprompt(message.sessionId, message.currentTex, message.instruction)
        .then((result) => sendResponse({ ok: true, result }))
        .catch((err) => {
          console.error("[resume-tailor] REPROMPT_REQUEST failed", err);
          sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
        });
      return true;

    default:
      sendResponse({ ok: false, error: `unknown message type: ${message.type}` });
      return false;
  }
}

chrome.runtime.onMessage.addListener(handleMessage);
