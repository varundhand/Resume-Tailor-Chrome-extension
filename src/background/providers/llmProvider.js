// Provider abstraction. Each provider implementation (anthropicProvider.js,
// geminiProvider.js) exports an object matching the LlmProvider interface
// below; callTailorProvider() picks the active one from settings and
// delegates to runTailorPipeline(), which runs the structural validator
// and — on a single structural mismatch — retries once with a corrective
// instruction before giving up. runTailorPipeline() is exported
// separately so it can be unit-tested with a fake provider, without
// pulling in the real Anthropic/Gemini SDKs.
//
// runTailorPipeline() is up to three passes:
//   1. runBulletPass() — \item bullet text only, extracted/spliced back in
//      purely programmatically (bulletExtractor.js).
//   2. runFieldsPass() — the header title/tech-stack line, Technical
//      Skills table rows, and summary/objective paragraph, same
//      extract/splice treatment (fieldExtractor.js). All three are
//      OPTIONAL per resume — most templates only have some of them.
//   Neither pass 1 nor pass 2 ever shows the LLM \section/\begin/\end/
//   \newcommand/etc, so neither can structurally corrupt them — see each
//   module's header comment for why this is safe by construction, not
//   just by prompting.
//   3. The full-document rewrite (the ORIGINAL, pre-hybrid mechanism) —
//      now a FALLBACK, only invoked when pass 1 and/or pass 2 didn't fully
//      handle their content (provider doesn't implement the method,
//      nothing to extract isn't the reason — that's not a failure —
//      throws, or returns a mismatched count) or when this is a reprompt
//      (instruction !== null), since a reprompt's free-text request can
//      ask for anything, not just what passes 1/2 cover. This pass keeps
//      the validateStructure()/retry/reject safety net as the final
//      backstop regardless.
// If passes 1/2 fully handle everything and this is the initial tailoring
// call (instruction === null), the full-document LLM call is skipped
// entirely — nothing is left within its rules for it to do.
//
// Whenever the fallback pass DOES run, restoreBullets()/restoreFields()
// force pass 1/2's own already-safety-checked text back over whatever the
// fallback pass did to that same content — even though it's told not to
// touch it, it still has to transcribe the FULL document verbatim (rule 8
// of systemPrompt.js), which is the same large-scale-verbatim-copy risk
// that made this content worth protecting via passes 1/2 in the first
// place. See restoreBullets()'s doc comment for the full reasoning.

import { validateStructure, buildCorrectiveInstruction, advisoryFactCheck } from "./structuralValidator.js";
import { removeOrphanedClosingBraces } from "./grammarValidator.js";
import { extractBullets, reconstructWithBullets, resolveBulletEmphasis } from "./bulletExtractor.js";
import {
  extractHeaderLine,
  extractSkillRows,
  extractSummary,
  resolveHeaderText,
  resolveSkillRowText,
  resolveSummaryText,
  buildHeaderReplacement,
  buildSkillRowReplacement,
  buildSummaryReplacement,
  applyFieldReplacements,
} from "./fieldExtractor.js";
import { anthropicProvider } from "./anthropicProvider.js";
import { geminiProvider } from "./geminiProvider.js";

const BULLETS_NOTE = "the \\item bullet text";
const FIELDS_NOTE =
  "the header title/tech-stack line, the Technical Skills table rows, and the summary/objective paragraph (whichever are present)";

/**
 * @typedef {Object} LlmProvider
 * @property {(params: TailorParams) => Promise<{ tex: string, explanation: string }>} tailorResume
 * @property {(params: BulletRewriteParams) => Promise<{ bullets: { id: number, text: string }[], explanation: string }>} [rewriteBullets] - optional; when absent, throws, or returns a mismatched count, the bullet pass is skipped and the full-document pass handles bullets itself, as before this pass existed.
 * @property {(params: FieldsRewriteParams) => Promise<{ header: string, skillRows: { id: number, text: string }[], summary: string, explanation: string }>} [rewriteFields] - optional; same fallback behavior as rewriteBullets.
 */

/**
 * @typedef {Object} TailorParams
 * @property {string} apiKey
 * @property {string} model
 * @property {string} currentTex
 * @property {string} jobDescriptionText
 * @property {string | null} instruction
 */

/**
 * @typedef {Object} BulletRewriteParams
 * @property {string} apiKey
 * @property {string} model
 * @property {import('./bulletExtractor.js').ExtractedBullet[]} bullets
 * @property {string} jobDescriptionText
 */

/**
 * @typedef {Object} FieldsRewriteParams
 * @property {string} apiKey
 * @property {string} model
 * @property {import('./fieldExtractor.js').ExtractedHeader | null} header
 * @property {import('./fieldExtractor.js').ExtractedSkillRow[]} skillRows
 * @property {import('./fieldExtractor.js').ExtractedSummary | null} summary
 * @property {string} jobDescriptionText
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
 * Runs the bullets-only text rewrite pass. Never throws — any failure is
 * caught and reported as `handled: false`, so the caller can fall back to
 * the full-document pass handling bullets itself, exactly as it did before
 * this pass existed. `handled: true` covers BOTH "successfully rewrote
 * them" and "there were none to rewrite" — both mean the fallback pass has
 * nothing left to do here.
 *
 * @param {LlmProvider} provider
 * @param {Object} params
 * @param {string} params.apiKey
 * @param {string} params.model
 * @param {string} params.currentTex
 * @param {string} params.jobDescriptionText
 * @returns {Promise<{ tex: string, explanation: string, handled: boolean, hadContent: boolean, finalBullets: { id: number, text: string }[] }>}
 */
async function runBulletPass(provider, { apiKey, model, currentTex, jobDescriptionText }) {
  const bullets = extractBullets(currentTex);
  const hadContent = bullets.length > 0;

  if (!hadContent) {
    return { tex: currentTex, explanation: "", handled: true, hadContent: false, finalBullets: [] };
  }
  if (typeof provider.rewriteBullets !== "function") {
    return { tex: currentTex, explanation: "", handled: false, hadContent: true, finalBullets: [] };
  }

  try {
    console.log("[resume-tailor] runBulletPass: calling provider", { bulletCount: bullets.length });
    const response = await provider.rewriteBullets({ apiKey, model, bullets, jobDescriptionText });

    if (!Array.isArray(response?.bullets)) {
      console.error("[resume-tailor] runBulletPass: response.bullets wasn't an array, falling back to full-document pass", {
        received: response?.bullets,
      });
      return { tex: currentTex, explanation: "", handled: false, hadContent: true, finalBullets: [] };
    }
    if (response.bullets.length !== bullets.length) {
      // Not a hard failure: reconstructWithBullets() looks up each
      // ORIGINAL bullet's rewrite by id, so a response that's short a few
      // ids (or has extras) reconciles gracefully — any bullet with no
      // matching id in the response just keeps its own original text,
      // rather than discarding this whole (likely still mostly-correct)
      // response and falling back to the full-document pass for every
      // bullet in the resume.
      console.log("[resume-tailor] runBulletPass: bullet count mismatch, reconciling by id instead of rejecting outright", {
        expected: bullets.length,
        received: response.bullets.length,
      });
    }

    const resolvedRewrites = resolveBulletEmphasis(bullets, response.bullets);
    const { tex, fallbackIds, finalBullets } = reconstructWithBullets(currentTex, bullets, resolvedRewrites);
    if (fallbackIds.length) {
      console.log("[resume-tailor] runBulletPass: kept original text for unsafe rewrites", { fallbackIds });
    }
    console.log("[resume-tailor] runBulletPass: succeeded", { bulletCount: bullets.length, fallbackCount: fallbackIds.length });
    return { tex, explanation: response.explanation ?? "", handled: true, hadContent: true, finalBullets };
  } catch (err) {
    console.error("[resume-tailor] runBulletPass: threw, falling back to full-document pass", err);
    return { tex: currentTex, explanation: "", handled: false, hadContent: true, finalBullets: [] };
  }
}

/**
 * Forces the fallback pass's output to use pass 1's already brace-checked
 * bullet text, discarding whatever that pass did with bullets — even
 * though it's instructed not to touch them, it still has to transcribe
 * every bullet verbatim in its "return the FULL document" response (rule
 * 8), which is exactly the same large-scale-verbatim-copy risk that made
 * bullets worth protecting in the first place. Trusting the instruction
 * alone would leave that risk fully intact for the highest-volume content
 * in the document; this makes bullet preservation through the fallback
 * pass deterministic instead of hoped-for, the same way pass 1 already is.
 *
 * Only restores when the fallback pass's own bullet count still matches
 * pass 1's (same extractBullets() scan, applied to its output) — if it
 * doesn't, positional id-matching would be unsafe, so this is skipped and
 * the normal item-count structural check catches the drift instead, same
 * as if this function didn't exist.
 *
 * @param {string} tex - the fallback pass's output (about to be brace-fixed)
 * @param {{ handled: boolean, finalBullets: { id: number, text: string }[] }} bulletPass
 * @returns {string}
 */
function restoreBullets(tex, bulletPass) {
  if (!bulletPass.handled) return tex;

  const currentBullets = extractBullets(tex);
  if (currentBullets.length !== bulletPass.finalBullets.length) {
    console.log("[resume-tailor] restoreBullets: bullet count drifted in the fallback pass, skipping restore", {
      expected: bulletPass.finalBullets.length,
      found: currentBullets.length,
    });
    return tex;
  }

  const { tex: restored } = reconstructWithBullets(tex, currentBullets, bulletPass.finalBullets);
  return restored;
}

/**
 * Runs the header/skills-table/summary text rewrite pass — same shape and
 * same fallback semantics as runBulletPass, for the three OPTIONAL fields
 * fieldExtractor.js knows how to extract. `handled: true` covers both
 * "successfully rewrote whichever were present" and "none were present at
 * all" (most resumes are missing at least one of the three).
 *
 * @param {LlmProvider} provider
 * @param {Object} params
 * @param {string} params.apiKey
 * @param {string} params.model
 * @param {string} params.currentTex
 * @param {string} params.jobDescriptionText
 * @returns {Promise<{
 *   tex: string, explanation: string, handled: boolean,
 *   hadHeader: boolean, hadSkillRows: boolean, hadSummary: boolean,
 *   finalHeaderText: string | null,
 *   finalSkillRows: { id: number, text: string }[],
 *   finalSummaryText: string | null,
 * }>}
 */
async function runFieldsPass(provider, { apiKey, model, currentTex, jobDescriptionText }) {
  const header = extractHeaderLine(currentTex);
  const skillRows = extractSkillRows(currentTex);
  const summary = extractSummary(currentTex);
  const hadHeader = Boolean(header);
  const hadSkillRows = skillRows.length > 0;
  const hadSummary = Boolean(summary);
  const contentFlags = { hadHeader, hadSkillRows, hadSummary };
  const empty = { finalHeaderText: null, finalSkillRows: [], finalSummaryText: null };

  if (!hadHeader && !hadSkillRows && !hadSummary) {
    return { tex: currentTex, explanation: "", handled: true, ...contentFlags, ...empty };
  }
  if (typeof provider.rewriteFields !== "function") {
    return { tex: currentTex, explanation: "", handled: false, ...contentFlags, ...empty };
  }

  try {
    console.log("[resume-tailor] runFieldsPass: calling provider", contentFlags);
    const response = await provider.rewriteFields({ apiKey, model, header, skillRows, summary, jobDescriptionText });

    if (hadSkillRows && !Array.isArray(response?.skillRows)) {
      console.error("[resume-tailor] runFieldsPass: response.skillRows wasn't an array, falling back to full-document pass", {
        received: response?.skillRows,
      });
      return { tex: currentTex, explanation: "", handled: false, ...contentFlags, ...empty };
    }
    if (hadSkillRows && response.skillRows.length !== skillRows.length) {
      // Reconciled by id below (skillRowsById.get(row.id)) same as
      // runBulletPass — a missing id just keeps that row's original text
      // instead of discarding the whole response.
      console.log("[resume-tailor] runFieldsPass: skill row count mismatch, reconciling by id instead of rejecting outright", {
        expected: skillRows.length,
        received: response.skillRows.length,
      });
    }

    const headerResolved = header ? resolveHeaderText(header, response?.header) : null;
    const skillRowsById = new Map((response?.skillRows ?? []).map((r) => [r.id, r.text]));
    const skillRowsResolved = skillRows.map((row) => ({
      id: row.id,
      ...resolveSkillRowText(row, skillRowsById.get(row.id)),
    }));
    const summaryResolved = summary ? resolveSummaryText(summary, response?.summary) : null;

    const replacements = [
      header && headerResolved ? buildHeaderReplacement(header, headerResolved.finalText) : null,
      ...skillRows.map((row, i) => buildSkillRowReplacement(row, skillRowsResolved[i].finalText)),
      summary && summaryResolved ? buildSummaryReplacement(summary, summaryResolved.finalText) : null,
    ];
    const tex = applyFieldReplacements(currentTex, replacements);

    console.log("[resume-tailor] runFieldsPass: succeeded", contentFlags);
    return {
      tex,
      explanation: response?.explanation ?? "",
      handled: true,
      ...contentFlags,
      finalHeaderText: headerResolved ? headerResolved.finalText : null,
      finalSkillRows: skillRowsResolved.map(({ id, finalText }) => ({ id, text: finalText })),
      finalSummaryText: summaryResolved ? summaryResolved.finalText : null,
    };
  } catch (err) {
    console.error("[resume-tailor] runFieldsPass: threw, falling back to full-document pass", err);
    return { tex: currentTex, explanation: "", handled: false, ...contentFlags, ...empty };
  }
}

/**
 * Same reasoning and same "only restore if the count still lines up"
 * safety condition as restoreBullets(), applied per field. A field that
 * can no longer be relocated in the fallback pass's output (e.g. the
 * header no longer contains "$|$" at all) is left as whatever the fallback
 * pass produced — can't restore what can't be found, same as a count
 * mismatch for skill rows.
 *
 * @param {string} tex
 * @param {Awaited<ReturnType<typeof runFieldsPass>>} fieldsPass
 * @returns {string}
 */
function restoreFields(tex, fieldsPass) {
  if (!fieldsPass.handled) return tex;

  const replacements = [];

  if (fieldsPass.hadHeader) {
    const header = extractHeaderLine(tex);
    if (header) replacements.push(buildHeaderReplacement(header, fieldsPass.finalHeaderText));
  }

  if (fieldsPass.hadSkillRows) {
    const rows = extractSkillRows(tex);
    if (rows.length === fieldsPass.finalSkillRows.length) {
      const byId = new Map(fieldsPass.finalSkillRows.map((r) => [r.id, r.text]));
      for (const row of rows) {
        const finalText = byId.get(row.id);
        if (finalText != null) replacements.push(buildSkillRowReplacement(row, finalText));
      }
    } else {
      console.log("[resume-tailor] restoreFields: skill row count drifted in the fallback pass, skipping restore", {
        expected: fieldsPass.finalSkillRows.length,
        found: rows.length,
      });
    }
  }

  if (fieldsPass.hadSummary) {
    const summary = extractSummary(tex);
    if (summary) replacements.push(buildSummaryReplacement(summary, fieldsPass.finalSummaryText));
  }

  return applyFieldReplacements(tex, replacements);
}

/**
 * Builds the "don't touch this, it's already handled" note for the
 * fallback pass, covering whichever of bullets/fields were actually
 * handled with real content (not just "there was none").
 *
 * @param {{ handled: boolean, hadContent: boolean }} bulletPass
 * @param {{ handled: boolean, hadHeader: boolean, hadSkillRows: boolean, hadSummary: boolean }} fieldsPass
 * @returns {string | null}
 */
function buildAlreadyHandledNote(bulletPass, fieldsPass) {
  const parts = [];
  if (bulletPass.handled && bulletPass.hadContent) parts.push(BULLETS_NOTE);
  if (fieldsPass.handled && (fieldsPass.hadHeader || fieldsPass.hadSkillRows || fieldsPass.hadSummary)) parts.push(FIELDS_NOTE);
  if (!parts.length) return null;

  const plural = parts.length > 1;
  return `${parts.join(" and ")} in this resume ${plural ? "have" : "has"} ALREADY been tailored to this job description by a separate pass. Do NOT reword, shorten, lengthen, or otherwise change ${plural ? "them" : "it"} — leave ${plural ? "them" : "it"} exactly as given (rule 5a's item-count check still applies as normal to bullets). Focus this pass only on whatever isn't covered above, plus any other instruction given below.`;
}

/**
 * @param {LlmProvider} provider
 * @param {TailorParams} params
 * @returns {Promise<import('../../shared/types.js').TailorResult>}
 */
export async function runTailorPipeline(provider, { apiKey, model, currentTex, jobDescriptionText, instruction }) {
  const bulletPass = await runBulletPass(provider, { apiKey, model, currentTex, jobDescriptionText });
  const fieldsPass = await runFieldsPass(provider, { apiKey, model, currentTex: bulletPass.tex, jobDescriptionText });
  const preparedTex = fieldsPass.tex;

  // Nothing left within the fallback pass's rules for it to do, and this
  // isn't a reprompt (a reprompt's free-text instruction could ask for
  // something outside bullets/header/skills/summary, e.g. "make it
  // shorter overall", so it always still gets a real LLM pass).
  if (instruction === null && bulletPass.handled && fieldsPass.handled) {
    const validation = validateStructure(currentTex, preparedTex);
    console.log("[resume-tailor] runTailorPipeline: bullets+fields fully handled, skipping full-document pass", {
      validationPassed: validation.passed,
    });
    if (validation.passed) {
      const explanation =
        combineExplanations(bulletPass, fieldsPass, "") ||
        "No bullet points, header line, skills table, or summary paragraph were found in this resume to tailor.";
      return withAdvisoryWarnings({ tex: preparedTex, explanation }, validation, currentTex, jobDescriptionText);
    }
    // Structurally shouldn't happen — both passes are splice-based and
    // provably structure-preserving — but if it somehow does, fall
    // through to the full-document pass below rather than rejecting
    // outright without ever attempting an LLM-driven correction.
    console.error(
      "[resume-tailor] runTailorPipeline: unexpected validation failure after splice-only passes, falling through",
      validation.issues,
    );
  }

  const documentPassStartTex = preparedTex;
  const alreadyHandledNote = buildAlreadyHandledNote(bulletPass, fieldsPass);
  const documentPassInstruction = alreadyHandledNote
    ? [instruction, alreadyHandledNote].filter(Boolean).join("\n\n")
    : instruction;

  console.log("[resume-tailor] runTailorPipeline: calling provider (attempt 1)", {
    bulletHandled: bulletPass.handled,
    fieldsHandled: fieldsPass.handled,
  });
  const first = await provider.tailorResume({
    apiKey,
    model,
    currentTex: documentPassStartTex,
    jobDescriptionText,
    instruction: documentPassInstruction,
  });
  console.log("[resume-tailor] runTailorPipeline: attempt 1 returned", { texLength: first.tex.length });

  // Discard whatever the fallback pass did with bullets/fields and force
  // passes 1/2's already brace-checked versions back in — see
  // restoreBullets()'s doc comment for why the instruction alone isn't
  // enough. Must run BEFORE the brace fixer below so it repairs the
  // restored (correct) document, not a since-overwritten broken one.
  const firstBulletsRestored = restoreBullets(first.tex, bulletPass);
  const firstFieldsRestored = restoreFields(firstBulletsRestored, fieldsPass);

  // An orphaned extra closing brace is a common, mechanically-fixable LLM
  // slip (e.g. \textbf{x}}) — repair it before validating, so a rewrite
  // that's otherwise fine doesn't burn a retry (another API call) and then
  // get rejected outright for a problem we already know how to fix. See
  // grammarValidator.js's removeOrphanedClosingBraces() doc comment.
  const firstBraceFix = removeOrphanedClosingBraces(firstFieldsRestored);
  if (firstBraceFix.issues.length) {
    console.log("[resume-tailor] runTailorPipeline: auto-repaired orphaned braces (attempt 1)", firstBraceFix.issues);
  }
  const firstTex = firstBraceFix.fixed;
  let validation = validateStructure(currentTex, firstTex);
  console.log("[resume-tailor] runTailorPipeline: attempt 1 validation", validation);

  if (validation.passed) {
    return withAdvisoryWarnings(
      { ...first, tex: firstTex, explanation: combineExplanations(bulletPass, fieldsPass, first.explanation) },
      validation,
      currentTex,
      jobDescriptionText,
    );
  }

  // One automatic corrective retry: resend the model its own output plus
  // exactly which protected lines/structure drifted.
  const correctiveInstruction = buildCorrectiveInstruction(validation.issues);
  const retryInstruction = documentPassInstruction
    ? `${documentPassInstruction}\n\n${correctiveInstruction}`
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

  const retryBulletsRestored = restoreBullets(retry.tex, bulletPass);
  const retryFieldsRestored = restoreFields(retryBulletsRestored, fieldsPass);
  const retryBraceFix = removeOrphanedClosingBraces(retryFieldsRestored);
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

  return withAdvisoryWarnings(
    { ...retry, tex: retryTex, explanation: combineExplanations(bulletPass, fieldsPass, retry.explanation) },
    validation,
    currentTex,
    jobDescriptionText,
  );
}

/**
 * @param {{ handled: boolean, hadContent: boolean, explanation: string }} bulletPass
 * @param {{ handled: boolean, hadHeader: boolean, hadSkillRows: boolean, hadSummary: boolean, explanation: string }} fieldsPass
 * @param {string} documentExplanation
 * @returns {string}
 */
function combineExplanations(bulletPass, fieldsPass, documentExplanation) {
  return [
    bulletPass.handled && bulletPass.hadContent ? bulletPass.explanation : null,
    fieldsPass.handled && (fieldsPass.hadHeader || fieldsPass.hadSkillRows || fieldsPass.hadSummary)
      ? fieldsPass.explanation
      : null,
    documentExplanation || null,
  ]
    .filter(Boolean)
    .join(" ");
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
