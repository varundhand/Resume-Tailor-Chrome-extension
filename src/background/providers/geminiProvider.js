// Gemini provider implementation (free-tier alternative to Anthropic).
// Uses the same structured-output contract as anthropicProvider.js via
// Gemini's responseMimeType/responseSchema generation config, so
// llmProvider.js's structural validation and retry logic work identically
// regardless of which provider produced the result.

import { GoogleGenerativeAI } from "@google/generative-ai";
import { SYSTEM_PROMPT, buildUserPrompt, TAILOR_RESULT_SCHEMA } from "./systemPrompt.js";
import { GEMINI_MODELS } from "../../shared/modelCatalog.js";

/** @type {import('./llmProvider.js').LlmProvider} */
export const geminiProvider = {
  async tailorResume({ apiKey, model, currentTex, jobDescriptionText, instruction }) {
    const client = new GoogleGenerativeAI(apiKey);
    const generativeModel = client.getGenerativeModel({
      model,
      systemInstruction: SYSTEM_PROMPT,
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: toGeminiSchema(TAILOR_RESULT_SCHEMA),
        // Same reasoning as anthropicProvider.js: a JSON-encoded full
        // resume can run past the SDK's low default output cap, and a
        // truncated response makes JSON.parse below throw "Unexpected end
        // of JSON input" with no indication why. gemini-2.5-flash/pro (see
        // modelCatalog.js) both support up to 65,536 output tokens; staying
        // safely under that ceiling rather than requesting the exact max.
        maxOutputTokens: 32000,
      },
    });

    console.log("[resume-tailor] geminiProvider: sending request", { model, currentTexLength: currentTex.length });

    const result = await generativeModel.generateContent(
      buildUserPrompt({ currentTex, jobDescriptionText, instruction }),
    );

    const finishReason = result.response.candidates?.[0]?.finishReason;
    console.log("[resume-tailor] geminiProvider: response received", {
      finishReason,
      usage: result.response.usageMetadata,
    });

    if (finishReason === "MAX_TOKENS") {
      console.error("[resume-tailor] geminiProvider: response was truncated (hit MAX_TOKENS) before completing");
      throw new Error(
        "The AI's response was cut off before it finished (hit the output token limit) — the resume is likely too long for one pass. Try again, or shorten the resume/instruction.",
      );
    }
    if (finishReason && finishReason !== "STOP") {
      console.error("[resume-tailor] geminiProvider: unexpected finish reason", finishReason);
    }

    const text = result.response.text();

    /** @type {{ tex: string, explanation: string }} */
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      console.error(
        "[resume-tailor] geminiProvider: failed to JSON.parse the response text",
        err,
        "raw text (first 2000 chars):",
        text.slice(0, 2000),
      );
      throw new Error(
        `The AI's response wasn't valid JSON (${err instanceof Error ? err.message : String(err)}) — see the browser console for the raw output.`,
      );
    }
    return parsed;
  },
};

// Gemini's responseSchema format doesn't support `additionalProperties` —
// strip it out rather than sharing the raw JSON schema used for Anthropic.
/** @param {typeof TAILOR_RESULT_SCHEMA} schema */
function toGeminiSchema(schema) {
  const { additionalProperties, ...rest } = schema;
  return rest;
}

export { GEMINI_MODELS };
