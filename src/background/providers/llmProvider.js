// Provider abstraction. Each provider implementation (anthropicProvider.js,
// geminiProvider.js) exports an object matching the LlmProvider interface
// below; callTailorProvider() picks the active one from settings and
// delegates to runTailorPipeline(), which runs the structural validator
// and — on a single structural mismatch — retries once with a corrective
// instruction before giving up. runTailorPipeline() is exported
// separately so it can be unit-tested with a fake provider, without
// pulling in the real Anthropic/Gemini SDKs.

import { validateStructure, buildCorrectiveInstruction, advisoryFactCheck } from "./structuralValidator.js";
import { removeOrphanedClosingBraces } from "./grammarValidator.js";
import { anthropicProvider } from "./anthropicProvider.js";
import { geminiProvider } from "./geminiProvider.js";

/**
 * @typedef {Object} LlmProvider
 * @property {(params: TailorParams) => Promise<{ tex: string, explanation: string }>} tailorResume
 */

/**
 * @typedef {Object} TailorParams
 * @property {string} apiKey
 * @property {string} model
 * @property {string} currentTex
 * @property {string} jobDescriptionText
 * @property {string | null} instruction
 */

/** @type {Record<'anthropic' | 'gemini', LlmProvider>} */
const PROVIDERS = {
  anthropic: anthropicProvider,
  gemini: geminiProvider,
};

/**
 * Calls the given provider, validates the structural integrity of the
 * result, and performs one corrective retry if validation fails. This is
 * the single code path used for both the initial tailoring pass
 * (instruction: null) and every later reprompt.
 *
 * @param {Object} params
 * @param {'anthropic' | 'gemini'} params.providerId
 * @param {string} params.apiKey
 * @param {string} params.model
 * @param {string} params.currentTex
 * @param {string} params.jobDescriptionText
 * @param {string | null} params.instruction
 * @returns {Promise<import('../../shared/types.js').TailorResult>}
 */
export async function callTailorProvider({
  providerId,
  apiKey,
  model,
  currentTex,
  jobDescriptionText,
  instruction,
}) {
  console.log("[resume-tailor] callTailorProvider: start", { providerId, model, hasInstruction: !!instruction });
  const provider = PROVIDERS[providerId];
  if (!provider) {
    console.error("[resume-tailor] callTailorProvider: unknown provider", providerId);
    throw new Error(`Unknown provider: ${providerId}`);
  }
  try {
    const result = await runTailorPipeline(provider, { apiKey, model, currentTex, jobDescriptionText, instruction });
    console.log("[resume-tailor] callTailorProvider: done", { validationPassed: result.validation.passed });
    return result;
  } catch (err) {
    console.error("[resume-tailor] callTailorProvider: threw", err);
    throw err;
  }
}

/**
 * @param {LlmProvider} provider
 * @param {TailorParams} params
 * @returns {Promise<import('../../shared/types.js').TailorResult>}
 */
export async function runTailorPipeline(provider, { apiKey, model, currentTex, jobDescriptionText, instruction }) {
  console.log("[resume-tailor] runTailorPipeline: calling provider (attempt 1)");
  const first = await provider.tailorResume({ apiKey, model, currentTex, jobDescriptionText, instruction });
  console.log("[resume-tailor] runTailorPipeline: attempt 1 returned", { texLength: first.tex.length });

  // An orphaned extra closing brace is a common, mechanically-fixable LLM
  // slip (e.g. \textbf{x}}) — repair it before validating, so a rewrite
  // that's otherwise fine doesn't burn a retry (another API call) and then
  // get rejected outright for a problem we already know how to fix. See
  // grammarValidator.js's removeOrphanedClosingBraces() doc comment.
  const firstBraceFix = removeOrphanedClosingBraces(first.tex);
  if (firstBraceFix.issues.length) {
    console.log("[resume-tailor] runTailorPipeline: auto-repaired orphaned braces (attempt 1)", firstBraceFix.issues);
  }
  const firstTex = firstBraceFix.fixed;
  let validation = validateStructure(currentTex, firstTex);
  console.log("[resume-tailor] runTailorPipeline: attempt 1 validation", validation);

  if (validation.passed) {
    return withAdvisoryWarnings({ ...first, tex: firstTex }, validation, currentTex, jobDescriptionText);
  }

  // One automatic corrective retry: resend the model its own output plus
  // exactly which protected lines/structure drifted.
  const correctiveInstruction = buildCorrectiveInstruction(validation.issues);
  const retryInstruction = instruction
    ? `${instruction}\n\n${correctiveInstruction}`
    : correctiveInstruction;

  console.log("[resume-tailor] runTailorPipeline: attempt 1 failed validation, retrying (attempt 2)");
  const retry = await provider.tailorResume({
    apiKey,
    model,
    currentTex: firstTex,
    jobDescriptionText,
    instruction: retryInstruction,
  });
  console.log("[resume-tailor] runTailorPipeline: attempt 2 returned", { texLength: retry.tex.length });

  const retryBraceFix = removeOrphanedClosingBraces(retry.tex);
  if (retryBraceFix.issues.length) {
    console.log("[resume-tailor] runTailorPipeline: auto-repaired orphaned braces (attempt 2)", retryBraceFix.issues);
  }
  const retryTex = retryBraceFix.fixed;
  validation = validateStructure(currentTex, retryTex);
  console.log("[resume-tailor] runTailorPipeline: attempt 2 validation", validation);

  if (!validation.passed) {
    console.error("[resume-tailor] runTailorPipeline: both attempts failed validation, rejecting", validation.issues);
    // Reject outright — caller must not touch the editor content.
    return {
      tex: currentTex,
      explanation: "The AI's rewrite failed structural validation twice and was rejected. Your resume was left unchanged.",
      validation,
    };
  }

  return withAdvisoryWarnings({ ...retry, tex: retryTex }, validation, currentTex, jobDescriptionText);
}

/**
 * @param {{ tex: string, explanation: string }} result
 * @param {import('../../shared/types.js').ValidationResult} validation
 * @param {string} currentTex
 * @param {string} jobDescriptionText
 * @returns {import('../../shared/types.js').TailorResult}
 */
function withAdvisoryWarnings(result, validation, currentTex, jobDescriptionText) {
  const advisoryWarnings = advisoryFactCheck(currentTex, jobDescriptionText, result.tex);
  return {
    ...result,
    validation: { ...validation, issues: [...validation.issues, ...advisoryWarnings] },
  };
}
