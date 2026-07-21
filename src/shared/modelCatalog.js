// Model ID lists, kept separate from the provider implementation files so
// UI code (options page) can reference them without pulling the full
// @anthropic-ai/sdk / @google/generative-ai SDKs into that bundle.

export const ANTHROPIC_MODELS = ["claude-haiku-4-5", "claude-sonnet-5"];

export const GEMINI_MODELS = ["gemini-2.0-flash", "gemini-1.5-flash"];
