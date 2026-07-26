// Gemini provider implementation (free-tier alternative to Anthropic).
// Uses the same structured-output contract as anthropicProvider.js via
// Gemini's responseMimeType/responseSchema generation config, so
// llmProvider.js's structural validation and retry logic work identically
// regardless of which provider produced the result.

import { GoogleGenerativeAI } from "@google/generative-ai";
import { SYSTEM_PROMPT, buildUserPrompt, TAILOR_RESULT_SCHEMA } from "./systemPrompt.js";
import { BULLET_SYSTEM_PROMPT, buildBulletUserPrompt, buildBulletResultSchema } from "./bulletExtractor.js";
import { FIELDS_SYSTEM_PROMPT, buildFieldsUserPrompt, buildFieldsResultSchema } from "./fieldExtractor.js";
import { GEMINI_MODELS } from "../../shared/modelCatalog.js";

/**
 * Shared request/response plumbing for both structured-output calls this
 * provider makes (the full-document rewrite and the bullets-only rewrite).
 *
 * @param {Object} params
 * @param {string} params.apiKey
 * @param {string} params.model
 * @param {string} params.systemInstruction
 * @param {string} params.userContent
 * @param {Object} params.schema
 * @param {number} params.maxOutputTokens
 * @param {string} params.logLabel
 * @returns {Promise<any>}
 */
async function runJsonMessage({ apiKey, model, systemInstruction, userContent, schema, maxOutputTokens, logLabel }) {
  const client = new GoogleGenerativeAI(apiKey);
  const generativeModel = client.getGenerativeModel({
    model,
    systemInstruction,
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: toGeminiSchema(schema),
      maxOutputTokens,
    },
  });

  console.log(`[resume-tailor] geminiProvider: ${logLabel} sending request`, { model, userContentLength: userContent.length });

  const result = await generativeModel.generateContent(userContent);

  const finishReason = result.response.candidates?.[0]?.finishReason;
  console.log(`[resume-tailor] geminiProvider: ${logLabel} response received`, {
    finishReason,
    usage: result.response.usageMetadata,
  });

  if (finishReason === "MAX_TOKENS") {
    console.error(`[resume-tailor] geminiProvider: ${logLabel} response was truncated (hit MAX_TOKENS) before completing`);
    throw new Error(
      "The AI's response was cut off before it finished (hit the output token limit) — the resume is likely too long for one pass. Try again, or shorten the resume/instruction.",
    );
  }
  if (finishReason && finishReason !== "STOP") {
    console.error(`[resume-tailor] geminiProvider: ${logLabel} unexpected finish reason`, finishReason);
  }

  const text = result.response.text();

  try {
    return JSON.parse(text);
  } catch (err) {
    console.error(
      `[resume-tailor] geminiProvider: ${logLabel} failed to JSON.parse the response text`,
      err,
      "raw text (first 2000 chars):",
      text.slice(0, 2000),
    );
    throw new Error(
      `The AI's response wasn't valid JSON (${err instanceof Error ? err.message : String(err)}) — see the browser console for the raw output.`,
    );
  }
}

/** @type {import('./llmProvider.js').LlmProvider} */
export const geminiProvider = {
  async tailorResume({ apiKey, model, currentTex, jobDescriptionText, instruction }) {
    return runJsonMessage({
      apiKey,
      model,
      systemInstruction: SYSTEM_PROMPT,
      userContent: buildUserPrompt({ currentTex, jobDescriptionText, instruction }),
      schema: TAILOR_RESULT_SCHEMA,
      // Same reasoning as anthropicProvider.js: a JSON-encoded full resume
      // can run past the SDK's low default output cap, and a truncated
      // response makes JSON.parse below throw "Unexpected end of JSON
      // input" with no indication why.
      maxOutputTokens: 16000,
      logLabel: "tailorResume",
    });
  },

  async rewriteBullets({ apiKey, model, bullets, jobDescriptionText }) {
    return runJsonMessage({
      apiKey,
      model,
      systemInstruction: BULLET_SYSTEM_PROMPT,
      userContent: buildBulletUserPrompt(bullets, jobDescriptionText),
      schema: buildBulletResultSchema(bullets.length),
      maxOutputTokens: 8000,
      logLabel: "rewriteBullets",
    });
  },

  async rewriteFields({ apiKey, model, header, skillRows, summary, jobDescriptionText }) {
    return runJsonMessage({
      apiKey,
      model,
      systemInstruction: FIELDS_SYSTEM_PROMPT,
      userContent: buildFieldsUserPrompt({ header, skillRows, summary, jobDescriptionText }),
      schema: buildFieldsResultSchema(skillRows.length),
      maxOutputTokens: 8000,
      logLabel: "rewriteFields",
    });
  },
};

// Gemini's responseSchema format doesn't support `additionalProperties` —
// strip it out (recursively — these schemas nest an object schema inside
// an array's `items`) rather than sharing the raw JSON schema. minItems/
// maxItems pass through untouched; Gemini's schema format supports them.
/** @param {Object} schema */
function toGeminiSchema(schema) {
  const { additionalProperties, ...rest } = schema;
  if (rest.properties) {
    rest.properties = Object.fromEntries(
      Object.entries(rest.properties).map(([key, value]) => [key, toGeminiSchema(value)]),
    );
  }
  if (rest.items) {
    rest.items = toGeminiSchema(rest.items);
  }
  return rest;
}

export { GEMINI_MODELS };
