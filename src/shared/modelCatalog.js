// Model ID lists, kept separate from the provider implementation files so
// UI code (options page) can reference them without pulling the full
// @anthropic-ai/sdk / @google/generative-ai SDKs into that bundle.

export const ANTHROPIC_MODELS = ["claude-haiku-4-5", "claude-sonnet-5"];

// gemini-2.0-flash and gemini-2.0-flash-lite were shut down by Google on
// 2026-06-01 — anyone with one of those set as their active model would
// fail on every request, unrelated to anything else in this file. Current
// generation: gemini-2.5-flash (fast/cheap) and gemini-2.5-pro (more
// capable), both with a 65,536-token output ceiling — see geminiProvider.js.
export const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.5-pro"];
