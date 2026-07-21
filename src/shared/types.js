// This file has no runtime exports — it only documents the shared shapes
// used in messages passed between the popup, options page, background
// service worker, and editor tab, plus the objects persisted to storage.

/**
 * @typedef {Object} JobPosting
 * @property {string | null} title
 * @property {string | null} company
 * @property {string} descriptionText - Plain text, HTML stripped.
 * @property {string} sourceUrl
 * @property {'json-ld' | 'site-selector' | 'generic-heuristic' | 'manual'} extractionMethod
 */

/**
 * @typedef {Object} ProviderSettings
 * @property {'anthropic' | 'gemini'} activeProvider
 * @property {{ apiKey: string, model: string }} anthropic
 * @property {{ apiKey: string, model: string }} gemini
 */

/**
 * @typedef {Object} BaseResumeMeta
 * @property {string} filename
 * @property {string} uploadedAt - ISO timestamp.
 * @property {string | null} documentClass
 * @property {string[]} packages - Parsed \usepackage names.
 * @property {string[]} unsupportedPackages - Packages/classes that need the XeTeX or LuaTeX engine (see latexInventory.js) — this extension always compiles with pdflatex.
 */

/**
 * @typedef {Object} ValidationResult
 * @property {boolean} passed
 * @property {string[]} issues
 */

/**
 * @typedef {Object} TailorResult
 * @property {string} tex - Full rewritten document.
 * @property {string} explanation - Short plain-English summary of what changed.
 * @property {ValidationResult} validation
 */

/**
 * @typedef {Object} HistoryEntry
 * @property {string} instruction
 * @property {string} explanation
 * @property {string} timestamp - ISO timestamp.
 * @property {boolean} validationPassed - False means the AI's rewrite was
 *   rejected and currentTex was left unchanged for this pass.
 * @property {string[]} validationIssues - Structural issues and/or
 *   advisory fact-check warnings from this pass, if any.
 * @property {string[]} grammarIssues - Verb-tense/brace/fragment fixes
 *   applied (or flagged) by grammarValidator.js on this pass, if any.
 */

/**
 * @typedef {Object} Session
 * @property {string} id
 * @property {JobPosting} jobPosting
 * @property {string} baseTexSnapshot - Tex at session start (pre-diff baseline).
 * @property {string} currentTex - Live editor content, source of truth for reprompts.
 * @property {HistoryEntry[]} history
 * @property {'anthropic' | 'gemini'} providerId
 * @property {string} modelId
 * @property {string | null} pdfFilename - e.g. "VarunDhand_Google.pdf" — see
 *   shared/pdfFilename.js.
 */

/**
 * Discriminated-union messages passed via chrome.runtime.sendMessage/onMessage.
 *
 * @typedef {
 *   | { type: 'START_TAILORING', jobPosting: JobPosting }
 *   | { type: 'SCRAPE_ACTIVE_TAB' }
 *   | { type: 'GET_SESSION', sessionId: string }
 *   | { type: 'SAVE_SESSION', sessionId: string, currentTex: string }
 *   | { type: 'REPROMPT_REQUEST', sessionId: string, currentTex: string, instruction: string | null }
 *   | { type: 'TAILOR_RESULT', sessionId: string, result: TailorResult }
 *   | { type: 'SCRAPE_FAILED', reason: string }
 * } ExtensionMessage
 */

export {};
