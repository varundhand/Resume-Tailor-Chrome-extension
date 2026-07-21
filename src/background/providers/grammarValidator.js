// Post-generation grammar/formatting cleanup for the LLM's tailored resume
// output. Only ever touches bullet TEXT and stray/orphaned braces, never
// document structure, so it can't reintroduce anything validateStructure()
// would catch. Best-effort, like the rest of this pipeline's post-processing
// (lineConstraints.js, latexInventory.js): a regex/heuristic pass, not a
// grammar engine.
//
// removeOrphanedClosingBraces() is exported separately from
// validateAndFixGrammar() so llmProvider.js can run it BEFORE structural
// validation — an extra closing brace is a common, mechanically-fixable
// LLM slip, and fixing it first means a fixable rewrite doesn't get
// rejected (burning a retry + API call) for a problem this file already
// knows how to repair. The verb-tense/fragment checks still only run after
// validation passes, in background/index.js's postProcessTailorResult —
// there's no equivalent reason to run those earlier.

const ITEMIZE_START_RE = /\\begin\{(itemize|enumerate)\}/;
const ITEMIZE_END_RE = /\\end\{(itemize|enumerate)\}/;
const ITEM_START_RE = /^\s*\\item\b/;

// Common resume action verbs the LLM has been observed leaving in present
// tense. Not exhaustive — a fixed list, not a real conjugator.
const PRESENT_TO_PAST = {
  Mentor: "Mentored",
  Deliver: "Delivered",
  Support: "Supported",
  Build: "Built",
  Develop: "Developed",
  Design: "Designed",
  Create: "Created",
  Implement: "Implemented",
  Contribute: "Contributed",
  Collaborate: "Collaborated",
  Improve: "Improved",
  Reduce: "Reduced",
  Increase: "Increased",
  Optimize: "Optimized",
  Analyze: "Analyzed",
  Coordinate: "Coordinated",
  Facilitate: "Facilitated",
  Assist: "Assisted",
  Provide: "Provided",
  Ensure: "Ensured",
  Maintain: "Maintained",
  Test: "Tested",
  Debug: "Debugged",
  Fix: "Fixed",
  Resolve: "Resolved",
  Train: "Trained",
  Review: "Reviewed",
  Author: "Authored",
  Launch: "Launched",
  Drive: "Drove",
  Own: "Owned",
  Handle: "Handled",
  Plan: "Planned",
  Execute: "Executed",
  Automate: "Automated",
  Streamline: "Streamlined",
  Configure: "Configured",
  Deploy: "Deployed",
  Integrate: "Integrated",
  Monitor: "Monitored",
  Migrate: "Migrated",
  Refactor: "Refactored",
  Document: "Documented",
  Guide: "Guided",
  Teach: "Taught",
  Instruct: "Instructed",
  Advise: "Advised",
  Lead: "Led",
  Write: "Wrote",
  Manage: "Managed",
  Present: "Presented",
};

// Words a bullet shouldn't end on — a strong signal it's a truncated
// fragment rather than a complete sentence.
const FRAGMENT_ENDINGS = new Set(["and", "or", "but", "with", "for", "to"]);

/**
 * Removes closing braces that have no matching opening brace anywhere
 * before them — tracking real brace depth across the whole document
 * (escape-aware: a brace preceded by an odd run of backslashes is a
 * literal character, not a grouping brace — same rule as
 * structuralValidator's balance check). A `}` seen at depth 0 was never
 * closing anything, so deleting it is always safe; it can't un-close a
 * group that mattered, unlike a naive per-command regex (`\cmd{x}}` ->
 * `\cmd{x}`), which would wrongly strip a legitimate OUTER group's closer
 * in something like `{\Huge \textbf{Name}}` (the trailing `}` there closes
 * the `{\Huge...` group, not an extra brace on \textbf).
 *
 * Deliberately does NOT try to fix a MISSING closing brace (net-positive
 * depth at the end) — there's no safe way to guess where it belongs
 * without risking corrupting the document; that case is left for
 * structuralValidator.js to catch and reject/retry instead.
 *
 * @param {string} tex
 * @returns {{ fixed: string, issues: string[] }}
 */
export function removeOrphanedClosingBraces(tex) {
  const issues = [];
  let depth = 0;
  let result = "";

  for (let i = 0; i < tex.length; i++) {
    const ch = tex[i];
    if (ch !== "{" && ch !== "}") {
      result += ch;
      continue;
    }

    let backslashes = 0;
    let j = i - 1;
    while (j >= 0 && tex[j] === "\\") {
      backslashes++;
      j--;
    }
    if (backslashes % 2 === 1) {
      result += ch; // escaped literal brace character, not grouping
      continue;
    }

    if (ch === "{") {
      depth++;
      result += ch;
      continue;
    }

    // ch === "}"
    if (depth > 0) {
      depth--;
      result += ch;
      continue;
    }

    const context = tex.slice(Math.max(0, i - 40), i).replace(/\s+/g, " ").trim();
    issues.push(`Removed an extra closing brace with no matching { — near "...${context}}".`);
    // Omitted from result: this brace has nothing to close.
  }

  return { fixed: result, issues };
}

/**
 * @param {string} tex
 * @returns {{ fixed: string, issues: string[] }}
 */
function fixVerbTenseAndFlagFragments(tex) {
  const lines = tex.split("\n");
  const issues = [];
  let listDepth = 0;
  let currentRoleIsPresent = false;
  let lastHeadingText = "";

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];

    if (ITEMIZE_START_RE.test(line)) {
      if (listDepth === 0) currentRoleIsPresent = /present/i.test(lastHeadingText);
      listDepth++;
      continue;
    }
    if (ITEMIZE_END_RE.test(line)) {
      listDepth = Math.max(0, listDepth - 1);
      continue;
    }
    if (listDepth === 0) {
      const trimmed = line.trim();
      if (trimmed) lastHeadingText = trimmed;
      continue;
    }
    if (!ITEM_START_RE.test(line)) continue;

    // Rule 10 exception: a bullet under a heading whose date range reads
    // "...Present" may stay in present tense.
    if (!currentRoleIsPresent) {
      const verbMatch = line.match(/^(\s*\\item(?:\[[^\]]*\])?\s*(?:\\noindent\s*)?)([A-Za-z]+)\b/);
      if (verbMatch) {
        const [full, prefix, verb] = verbMatch;
        const past = PRESENT_TO_PAST[verb];
        if (past) {
          lines[i] = prefix + past + line.slice(full.length);
          issues.push(`Changed "${verb}" to "${past}" for past-tense consistency.`);
          line = lines[i];
        }
      }
    }

    // Fragment/completeness check — gather this \item's full text first.
    let content = line.replace(/^\s*\\item(\[[^\]]*\])?/, "");
    let j = i + 1;
    while (j < lines.length && !ITEM_START_RE.test(lines[j]) && !ITEMIZE_END_RE.test(lines[j])) {
      content += " " + lines[j];
      j++;
    }
    const plainContent = content.replace(/[{}\\]/g, " ").replace(/\s+/g, " ").trim();
    if (!plainContent) continue;

    const words = plainContent.split(" ");
    const lastWord = words[words.length - 1].replace(/[.,;:]+$/, "").toLowerCase();
    const preview = plainContent.length > 80 ? `${plainContent.slice(0, 80)}...` : plainContent;

    if (FRAGMENT_ENDINGS.has(lastWord)) {
      issues.push(`Bullet may be an incomplete sentence — ends with "${lastWord}": "${preview}"`);
    } else if (!/[.!?%]$/.test(plainContent)) {
      issues.push(`Bullet may be missing terminal punctuation: "${preview}"`);
    }
  }

  return { fixed: lines.join("\n"), issues };
}

/**
 * @param {string} tex - The LLM's tailored .tex output (post structural
 *   validation).
 * @returns {{ tex: string, issues: string[] }}
 */
export function validateAndFixGrammar(tex) {
  const braces = removeOrphanedClosingBraces(tex);
  const tense = fixVerbTenseAndFlagFragments(braces.fixed);
  return { tex: tense.fixed, issues: [...braces.issues, ...tense.issues] };
}
