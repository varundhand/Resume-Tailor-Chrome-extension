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

    // A full resume + explanation, JSON-encoded (every LaTeX backslash
    // becomes \\, roughly doubling their token cost), can genuinely need
    // tens of thousands of output tokens for a dense resume — 16000 was
    // still cutting real responses off mid-document (confirmed via a
    // logged stop_reason of "max_tokens"). 64000 is safe across both
    // catalog models (claude-haiku-4-5 caps at 64K output; claude-sonnet-5
    // allows up to 128K) — but a non-streaming request at this size risks
    // an SDK HTTP timeout, so this uses .stream() + .finalMessage()
    // instead of .create(), per Anthropic's own guidance to stream once
    // max_tokens exceeds ~16K.
    const stream = client.messages.stream({
      model,
      max_tokens: 64000,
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
    const response = await stream.finalMessage();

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
