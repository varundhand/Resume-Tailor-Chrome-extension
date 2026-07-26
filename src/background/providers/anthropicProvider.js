// Anthropic provider implementation. Uses the official SDK's Messages API
// directly (client.messages.create) — this is a single-call/multi-turn
// rewrite task, not an agent, so no Agent SDK / Tool Runner / Managed
// Agents. Structured output is enforced via output_config.format with a
// JSON schema, rather than parsing free-form text — see systemPrompt.js
// for the shared rules and schema.

import Anthropic from "@anthropic-ai/sdk";
import { SYSTEM_PROMPT, buildUserPrompt, TAILOR_RESULT_SCHEMA } from "./systemPrompt.js";
import { BULLET_SYSTEM_PROMPT, buildBulletUserPrompt, buildBulletResultSchema } from "./bulletExtractor.js";
import { FIELDS_SYSTEM_PROMPT, buildFieldsUserPrompt, buildFieldsResultSchema } from "./fieldExtractor.js";
import { ANTHROPIC_MODELS } from "../../shared/modelCatalog.js";

/**
 * Shared request/response plumbing for both structured-output calls this
 * provider makes (the full-document rewrite and the bullets-only rewrite):
 * same truncation/refusal/parse-failure handling, just a different system
 * prompt, user content, schema, and token budget.
 *
 * @param {Object} params
 * @param {string} params.apiKey
 * @param {string} params.model
 * @param {string} params.system
 * @param {string} params.userContent
 * @param {Object} params.schema
 * @param {number} params.maxTokens
 * @param {string} params.logLabel - short tag for console logs (e.g. "tailorResume")
 * @returns {Promise<any>}
 */
async function runJsonMessage({ apiKey, model, system, userContent, schema, maxTokens, logLabel }) {
  // dangerouslyAllowBrowser is required because this runs in the
  // extension's service worker (a non-Node, browser-like context), per the
  // confirmed architecture: calls go directly from the extension to the
  // provider, no backend proxy.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });

  console.log(`[resume-tailor] anthropicProvider: ${logLabel} sending request`, { model, userContentLength: userContent.length });

  const response = await client.messages.create({
    model,
    max_tokens: maxTokens,
    system,
    output_config: {
      format: { type: "json_schema", schema },
    },
    messages: [{ role: "user", content: userContent }],
  });

  console.log(`[resume-tailor] anthropicProvider: ${logLabel} response received`, {
    stopReason: response.stop_reason,
    usage: response.usage,
  });

  if (response.stop_reason === "max_tokens") {
    console.error(`[resume-tailor] anthropicProvider: ${logLabel} response was truncated (hit max_tokens) before completing`);
    throw new Error(
      "The AI's response was cut off before it finished (hit the max_tokens limit) — the resume is likely too long for one pass. Try again, or shorten the resume/instruction.",
    );
  }
  if (response.stop_reason === "refusal") {
    console.error(`[resume-tailor] anthropicProvider: ${logLabel} request was refused`, response.stop_details);
    throw new Error("The AI declined to process this request (safety refusal).");
  }

  const textBlock = response.content.find((block) => block.type === "text");
  if (!textBlock) {
    console.error(`[resume-tailor] anthropicProvider: ${logLabel} no text block in response`, response.content);
    throw new Error("Anthropic response contained no text block.");
  }

  try {
    return JSON.parse(textBlock.text);
  } catch (err) {
    console.error(
      `[resume-tailor] anthropicProvider: ${logLabel} failed to JSON.parse the response text`,
      err,
      "raw text (first 2000 chars):",
      textBlock.text.slice(0, 2000),
    );
    throw new Error(
      `The AI's response wasn't valid JSON (${err instanceof Error ? err.message : String(err)}) — see the browser console for the raw output.`,
    );
  }
}

/** @type {import('./llmProvider.js').LlmProvider} */
export const anthropicProvider = {
  async tailorResume({ apiKey, model, currentTex, jobDescriptionText, instruction }) {
    // A full resume + explanation, JSON-encoded (every LaTeX backslash
    // becomes \\, roughly doubling their token cost), can run well past a
    // few thousand tokens — 8000 was cutting some responses off
    // mid-document, and a truncated JSON string makes JSON.parse below
    // throw "Unexpected end of JSON input" with no indication why.
    return runJsonMessage({
      apiKey,
      model,
      system: SYSTEM_PROMPT,
      userContent: buildUserPrompt({ currentTex, jobDescriptionText, instruction }),
      schema: TAILOR_RESULT_SCHEMA,
      maxTokens: 16000,
      logLabel: "tailorResume",
    });
  },

  async rewriteBullets({ apiKey, model, bullets, jobDescriptionText }) {
    // Bullets-only payload, no LaTeX document structure — much smaller than
    // the full-document call, but a resume with 40+ bullets can still add
    // up, so leave real headroom rather than reusing a tiny fixed budget.
    return runJsonMessage({
      apiKey,
      model,
      system: BULLET_SYSTEM_PROMPT,
      userContent: buildBulletUserPrompt(bullets, jobDescriptionText),
      schema: buildBulletResultSchema(bullets.length),
      maxTokens: 8000,
      logLabel: "rewriteBullets",
    });
  },

  async rewriteFields({ apiKey, model, header, skillRows, summary, jobDescriptionText }) {
    // Header + skills rows + summary — smaller still than the bullets
    // call in the common case, but leave the same headroom as bullets
    // since a large skills table can still add up.
    return runJsonMessage({
      apiKey,
      model,
      system: FIELDS_SYSTEM_PROMPT,
      userContent: buildFieldsUserPrompt({ header, skillRows, summary, jobDescriptionText }),
      schema: buildFieldsResultSchema(skillRows.length),
      maxTokens: 8000,
      logLabel: "rewriteFields",
    });
  },
};

export { ANTHROPIC_MODELS };
