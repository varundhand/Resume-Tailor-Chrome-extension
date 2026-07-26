// Estimates, from the .tex source itself, how many rendered lines each
// bullet currently takes up — so the tailoring prompt can tell the LLM not
// to grow a 2-line bullet into 3 lines (the single biggest cause of a
// tailored resume overflowing to a second page). This is a character-count
// heuristic, not a real LaTeX layout engine: it's meant to keep rewrites in
// the same ballpark as the original, not to guarantee an exact line count.

// ~95 chars/line is the rough capacity of a single-column bullet line at
// 10pt in a 8.62in-wide text block (US Letter, ~1in margins) — the layout
// this extension's bundled templates assume. Exported so bulletExtractor.js
// can give the same per-bullet length hint to its (separate) text-only
// rewrite pass without duplicating the assumption.
export const CHARS_PER_LINE = 95;

const ITEMIZE_START_RE = /\\begin\{(itemize|enumerate)\}/;
const ITEMIZE_END_RE = /\\end\{(itemize|enumerate)\}/;
const ITEM_START_RE = /^\s*\\item\b/;

/**
 * Reduces a fragment of LaTeX to its visible text, for character counting
 * and for turning a heading macro invocation into a readable label. Not a
 * real parser — strips comments, collapses common formatting/multi-arg
 * commands down to their argument text, and discards anything left over.
 * Exported so bulletExtractor.js can label each bullet with its nearest
 * preceding heading (e.g. "Teaching Assistant, Douglas College") using
 * the SAME cleaning logic as the line-constraint section labels below,
 * rather than a second, possibly-diverging implementation.
 *
 * @param {string} tex
 * @returns {string}
 */
export function visibleText(tex) {
  return tex
    .replace(/(?<!\\)%.*$/gm, "") // line comments (not an escaped \%)
    .replace(/\\\\/g, ", ") // explicit LaTeX line breaks
    // \cmd{arg1}{arg2}... -> "arg1, arg2, ..." (covers both single-arg
    // formatting commands like \textbf{} and multi-arg heading macros).
    .replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])?((?:\{[^{}]*\})+)/g, (_match, groups) =>
      [...groups.matchAll(/\{([^{}]*)\}/g)]
        .map((m) => m[1].trim())
        .filter(Boolean)
        .join(", "),
    )
    .replace(/\\[a-zA-Z]+/g, "") // remaining bare commands (\quad, \hfill, ...)
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[,\s]+|[,\s]+$/g, "")
    .trim();
}

/**
 * @typedef {Object} BulletConstraint
 * @property {number} estimatedLines
 * @property {number} charCount
 */

/**
 * @typedef {Object} SectionConstraints
 * @property {string} section
 * @property {BulletConstraint[]} items
 */

/**
 * Parses a .tex source and estimates how many lines each `\item` bullet
 * currently occupies, grouped under the nearest preceding non-list text
 * (a \section{...}, a custom \resumeSubheading{...}-style macro, or plain
 * text) as a human-readable section label.
 *
 * @param {string} tex
 * @returns {SectionConstraints[]}
 */
export function extractLineConstraints(tex) {
  const lines = tex.split("\n");
  /** @type {SectionConstraints[]} */
  const sections = [];
  /** @type {SectionConstraints | null} */
  let currentSection = null;
  let lastHeadingText = "";
  let listDepth = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (ITEMIZE_START_RE.test(line)) {
      if (listDepth === 0) {
        currentSection = { section: lastHeadingText || `Section ${sections.length + 1}`, items: [] };
        sections.push(currentSection);
      }
      listDepth++;
      continue;
    }

    if (ITEMIZE_END_RE.test(line)) {
      listDepth = Math.max(0, listDepth - 1);
      continue;
    }

    if (listDepth === 0) {
      const cleaned = visibleText(line);
      if (cleaned) lastHeadingText = cleaned;
      continue;
    }

    if (!ITEM_START_RE.test(line)) continue;

    // Gather this \item's content, which may continue across source lines
    // until the next \item or the closing \end.
    let content = line.replace(/^\s*\\item(\[[^\]]*\])?/, "");
    let j = i + 1;
    while (j < lines.length && !ITEM_START_RE.test(lines[j]) && !ITEMIZE_END_RE.test(lines[j])) {
      content += " " + lines[j];
      j++;
    }
    i = j - 1;

    const charCount = visibleText(content).length;
    if (charCount === 0) continue;

    if (!currentSection) {
      currentSection = { section: lastHeadingText || `Section ${sections.length + 1}`, items: [] };
      sections.push(currentSection);
    }
    currentSection.items.push({
      charCount,
      estimatedLines: Math.max(1, Math.ceil(charCount / CHARS_PER_LINE)),
    });
  }

  return sections.filter((s) => s.items.length > 0);
}

/**
 * Formats extracted constraints into the block appended to the tailoring
 * prompt, telling the LLM the max line count it must stay within for each
 * bullet. Returns "" when there's nothing to constrain.
 *
 * @param {SectionConstraints[]} constraints
 * @returns {string}
 */
export function buildConstraintString(constraints) {
  if (!constraints.length) return "";

  const out = ["**LINE CONSTRAINTS FOR THIS RESUME:**", ""];
  for (const { section, items } of constraints) {
    out.push(`${section}:`);
    items.forEach((item, idx) => {
      const lineWord = item.estimatedLines === 1 ? "line" : "lines";
      out.push(`  - Bullet ${idx + 1}: max ${item.estimatedLines} ${lineWord} (~${item.charCount} chars)`);
    });
    out.push("");
  }
  return out.join("\n").trimEnd();
}
