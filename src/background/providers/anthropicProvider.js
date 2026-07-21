// Anthropic provider implementation. Uses the official SDK's Messages API
// directly (client.messages.create) — this is a single-call/multi-turn
// rewrite task, not an agent, so no Agent SDK / Tool Runner / Managed
// Agents. Structured output is enforced via output_config.format with a
// JSON schema, rather than parsing free-form text — see systemPrompt.js
// for the shared rules and schema.

import Anthropic from "@anthropic-ai/sdk";
import { SYSTEM_PROMPT, buildUserPrompt, TAILOR_RESULT_SCHEMA } from "./systemPrompt.js";
import { ANTHROPIC_MODELS } from "../../shared/modelCatalog.js";

/** @type {import('./llmProvider.js').LlmProvider} */
export const anthropicProvider = {
  async tailorResume({ apiKey, model, currentTex, jobDescriptionText, instruction }) {
    // dangerouslyAllowBrowser is required because this runs in the
    // extension's service worker (a non-Node, browser-like context), per
    // the confirmed architecture: calls go directly from the extension to
    // the provider, no backend proxy.
    const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });

    console.log("[resume-tailor] anthropicProvider: sending request", { model, currentTexLength: currentTex.length });

    const response = await client.messages.create({
      model,
      // A full resume + explanation, JSON-encoded (every LaTeX backslash
      // becomes \\, roughly doubling their token cost), can run well past
      // a few thousand tokens — 8000 was cutting some responses off
      // mid-document, and a truncated JSON string makes JSON.parse below
      // throw "Unexpected end of JSON input" with no indication why.
      max_tokens: 16000,
      system: SYSTEM_PROMPT,
      output_config: {
        format: { type: "json_schema", schema: TAILOR_RESULT_SCHEMA },
      },
      messages: [
        {
          role: "user",
          content: buildUserPrompt({ currentTex, jobDescriptionText, instruction }),
        },
      ],
    });

    console.log("[resume-tailor] anthropicProvider: response received", {
      stopReason: response.stop_reason,
      usage: response.usage,
    });

    if (response.stop_reason === "max_tokens") {
      console.error("[resume-tailor] anthropicProvider: response was truncated (hit max_tokens) before completing");
      throw new Error(
        "The AI's response was cut off before it finished (hit the max_tokens limit) — the resume is likely too long for one pass. Try again, or shorten the resume/instruction.",
      );
    }
    if (response.stop_reason === "refusal") {
      console.error("[resume-tailor] anthropicProvider: request was refused", response.stop_details);
      throw new Error("The AI declined to process this request (safety refusal).");
    }

    const textBlock = response.content.find((block) => block.type === "text");
    if (!textBlock) {
      console.error("[resume-tailor] anthropicProvider: no text block in response", response.content);
      throw new Error("Anthropic response contained no text block.");
    }

    /** @type {{ tex: string, explanation: string }} */
    let parsed;
    try {
      parsed = JSON.parse(textBlock.text);
    } catch (err) {
      console.error(
        "[resume-tailor] anthropicProvider: failed to JSON.parse the response text",
        err,
        "raw text (first 2000 chars):",
        textBlock.text.slice(0, 2000),
      );
      throw new Error(
        `The AI's response wasn't valid JSON (${err instanceof Error ? err.message : String(err)}) — see the browser console for the raw output.`,
      );
    }
    return parsed;
  },
};

export { ANTHROPIC_MODELS };
