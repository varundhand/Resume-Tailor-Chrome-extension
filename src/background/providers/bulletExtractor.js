// Text-only rewrite path for \item bullets — the hybrid half of the
// tailoring pipeline (see llmProvider.js's runBulletPass). Bullets are the
// highest-volume, highest structural-corruption-risk content in a resume
// (a 40-bullet resume means 40 chances for the LLM to mangle an \item while
// rewriting the surrounding document), so they're extracted and spliced
// back in PURELY programmatically. The LLM only ever sees plain numbered
// bullet text, never \section/\begin/\end/\newcommand/etc — it cannot
// restructure the document because those tokens are never in its context.
//
// The header title/tech-stack line, Technical Skills table, and summary
// paragraph are NOT handled here — they still go through the existing
// full-document rewrite + validateStructure()/retry path in llmProvider.js,
// since retargeting them needs whole-document context (the job title, the
// full skills list) that a per-bullet text pass doesn't have.
//
// Safety model: extraction/reconstruction is line-array surgery (like
// lineConstraints.js), so the set of \begin/\end/\item/\section tokens in
// the document is IDENTICAL before and after by construction — there is no
// way for this pass to change item count, environment sequence, or section
// labels, because those tokens are never included in any bullet's editable
// span. This depends on extraction never letting a bullet's captured
// content cross into a NESTED \begin{itemize}/\end{itemize} (a sub-bullet
// list under a bullet, e.g. "Led the migration:" followed by indented
// sub-points) — a bullet whose content would include one is skipped
// entirely (left untouched) rather than swallowing the nested list's own
// \begin/\item/\end tokens as if they were plain prose, which would delete
// them from the document the moment that "bullet" got rewritten. See
// extractBullets()'s nestedDepth tracking below. The only OTHER per-bullet
// risk is the replacement text itself being LaTeX-unsafe — an unbalanced
// brace, or a "\command" that lost its leading backslash+letter (a real
// observed failure: "\textbf{X}" -> "extbf{X}", still brace-balanced but
// no longer a real command) — checked per-bullet via braceImbalance() and
// hasOrphanedBrace() below, falling back to the original bullet text if a
// single rewrite is unsafe rather than failing the whole batch.

import { CHARS_PER_LINE, visibleText } from "./lineConstraints.js";
import { braceImbalance, hasOrphanedBrace, hasControlCharacterArtifact } from "./structuralValidator.js";

const ITEMIZE_START_RE = /\\begin\{(itemize|enumerate)\}/;
const ITEMIZE_END_RE = /\\end\{(itemize|enumerate)\}/;
const ITEM_START_RE = /^\s*\\item\b/;
const ITEM_LEAD_RE = /^(\s*\\item)/;
// A real heading word — filters out LaTeX spacing units (pt, cm, mm, em,
// ex are all 2 letters) that visibleText() turns pure spacing lines into.
const SUBSTANTIVE_WORD_RE = /[A-Za-z]{3,}/;

/**
 * Splits a line already known to match ITEM_START_RE into its "\item" (or
 * "\item[...]") marker and the text that follows. A naive `\[[^\]]*\]`
 * regex for the optional argument breaks the moment that argument itself
 * contains a nested "[...]" — e.g. a custom colored-bullet marker like
 * "\item[{\color[RGB]{10,0,254}$\bullet$}]", where "[RGB]" is a nested
 * bracket group INSIDE the item's own "[...]" argument. A regex stops at
 * the first "]" (the inner one), truncating the marker there and leaking
 * the rest — "{10,0,254}$\bullet$}]" — into "text" as a stray, unbalanced
 * fragment. Depth-tracking BOTH "{"/"}" and "["/"]" together (LaTeX groups
 * nest with either, and real documents don't mix them unmatched) finds the
 * TRUE closing "]" regardless of what's nested inside it.
 *
 * @param {string} line
 * @returns {{ prefix: string, rest: string }}
 */
function splitItemMarker(line) {
  const leadMatch = ITEM_LEAD_RE.exec(line);
  let i = leadMatch[0].length;
  while (line[i] === " " || line[i] === "\t") i++;

  if (line[i] !== "[") {
    return { prefix: leadMatch[1], rest: line.slice(leadMatch[0].length) };
  }

  let depth = 0;
  let j = i;
  for (; j < line.length; j++) {
    const ch = line[j];
    if (ch === "{" || ch === "[") depth++;
    else if (ch === "}" || ch === "]") {
      depth--;
      if (depth === 0) {
        j++;
        break;
      }
    }
  }
  // depth !== 0 here means the "[...]" argument was never closed on this
  // line (malformed input, or it spans lines — not something this scanner
  // tries to handle) — falling back to the un-depth-aware end-of-string
  // still beats crashing, and the resulting bullet's braceImbalance check
  // downstream will reject a rewrite built from garbled text anyway.
  const end = depth === 0 ? j : line.length;
  let rest = line.slice(end);
  if (rest[0] === " " || rest[0] === "\t") rest = rest.slice(1);
  return { prefix: line.slice(0, end), rest };
}

/**
 * @typedef {Object} ExtractedBullet
 * @property {number} id
 * @property {number} startLine - inclusive
 * @property {number} endLine - exclusive
 * @property {string} prefix - the "\item" or "\item[...]" token, with its leading indentation
 * @property {string} text - the bullet's original text, LaTeX inline commands/escapes intact
 * @property {number} maxLines - CHARS_PER_LINE-based hint, same heuristic as lineConstraints.js
 * @property {string} heading - nearest preceding non-list text (e.g. "Teaching Assistant,
 *   Douglas College"), same extraction lineConstraints.js uses for its section labels — tells
 *   the LLM which role/project a bullet belongs to WITHOUT exposing any other document
 *   structure, so BULLET_SYSTEM_PROMPT's rule about generic/flexible roles has something to
 *   judge by.
 */

/**
 * Scans a .tex source for every \item inside an itemize/enumerate
 * environment and returns its exact line span plus its text, collapsed to
 * one logical string (multi-line source \items are joined with a space —
 * the same normalization lineConstraints.js already does for its char
 * count). Does not touch anything outside \item content: \begin/\end,
 * \section, and macro lines are only ever read to track list depth, never
 * included in a bullet's span — the one exception is that non-list lines
 * are ALSO reduced to plain text (via lineConstraints.js's visibleText())
 * and kept as the running `heading` label, exactly like
 * extractLineConstraints() already does for its own section grouping.
 *
 * @param {string} tex
 * @returns {ExtractedBullet[]}
 */
export function extractBullets(tex) {
  const lines = tex.split("\n");
  /** @type {ExtractedBullet[]} */
  const bullets = [];
  let listDepth = 0;
  let lastHeadingText = "";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (ITEMIZE_START_RE.test(line)) {
      listDepth++;
      continue;
    }
    if (ITEMIZE_END_RE.test(line)) {
      listDepth = Math.max(0, listDepth - 1);
      continue;
    }
    if (listDepth === 0) {
      const cleaned = visibleText(line);
      // A role heading line is typically followed by one or more pure
      // spacing/formatting lines before \begin{itemize} (\vspace{.6mm},
      // \\[-0.6cm], ...) — visibleText() reduces those to their bracketed
      // argument ("−0.6cm", ".6mm"), which is non-empty and would
      // otherwise silently overwrite the real heading with LaTeX spacing
      // units. Only accept an update that contains an actual word (3+
      // letters) — every real heading does; no spacing unit (pt/cm/mm/
      // em/ex) does.
      if (cleaned && SUBSTANTIVE_WORD_RE.test(cleaned)) lastHeadingText = cleaned;
      continue;
    }
    if (!ITEM_START_RE.test(line)) continue;

    const { prefix, rest } = splitItemMarker(line);
    let text = rest;
    let j = i + 1;
    // Track NESTED itemize/enumerate depth while gathering this item's
    // continuation lines — a sub-bullet list under this item (indented
    // \begin{itemize}...\end{itemize}) must not be mistaken for this
    // item ending (its \item lines) or for the OUTER list ending (its
    // \end{itemize}). Without this, a nested \begin{itemize} gets
    // swallowed into "text" as plain prose (invisible to the structural
    // checks, silently deleted the moment this bullet is rewritten), its
    // sub-\item lines get mistaken for sibling top-level items, and the
    // outer loop's listDepth desyncs from the nested \end{itemize} it
    // never independently saw.
    let nestedDepth = 0;
    let hasNestedList = false;
    while (j < lines.length) {
      if (ITEMIZE_START_RE.test(lines[j])) {
        nestedDepth++;
        hasNestedList = true;
        j++;
        continue;
      }
      if (ITEMIZE_END_RE.test(lines[j])) {
        if (nestedDepth === 0) break; // this \end belongs to the OUTER list
        nestedDepth--;
        j++;
        continue;
      }
      if (nestedDepth === 0 && ITEM_START_RE.test(lines[j])) break; // next sibling \item at this level
      text += ` ${lines[j].trim()}`;
      j++;
    }
    text = text.replace(/\s+/g, " ").trim();

    // A bullet with a nested sub-list can't be safely reduced to plain
    // text — skip it entirely (leave it untouched, same conservative
    // policy fieldExtractor.js uses for a skills-table row it doesn't
    // understand) rather than risk deleting the nested list's own
    // structural tokens.
    if (text && !hasNestedList) {
      bullets.push({
        id: bullets.length,
        startLine: i,
        endLine: j,
        prefix,
        text,
        heading: lastHeadingText,
        maxLines: Math.max(1, Math.ceil(text.length / CHARS_PER_LINE)),
      });
    }

    i = j - 1;
  }

  return bullets;
}

/**
 * Splices rewritten bullet text back into the original .tex, one bullet's
 * line span at a time, replacing it with a single `prefix text` line.
 * Bullets are processed bottom-to-top so earlier splices don't shift the
 * line indices recorded for bullets still to come.
 *
 * For any bullet whose rewrite is missing, empty, leaves an unbalanced
 * brace (braceImbalance !== 0 — a sign the LLM mangled inline LaTeX like
 * \textbf{...} that was present in that bullet's original text), has an
 * orphaned brace (hasOrphanedBrace() — e.g. "\textbf{...}" -> "extbf{...}",
 * missing its leading "\t"; braceImbalance alone can't catch this since the
 * brace PAIR is still balanced, just attached to a garbled command name),
 * or contains a control-character artifact (hasControlCharacterArtifact()
 * — the same under-escaped-backslash failure as above but for a LaTeX
 * command with no brace at all, e.g. "\bullet" -> a literal backspace
 * character + "ullet"), the ORIGINAL bullet text is kept instead — a
 * single risky rewrite falls back silently rather than failing the whole
 * document.
 *
 * Also returns `finalBullets`, the resolved id->text pairs actually used
 * (post-fallback) — llmProvider.js's runTailorPipeline replays this SAME
 * set through this function a second time, against the full-document
 * pass's own output, to force-restore these exact (already brace-checked)
 * bullets regardless of what that later pass did to them. See llmProvider.js
 * for why that second pass can't be trusted to leave bullets untouched just
 * because it was told to.
 *
 * @param {string} tex
 * @param {ExtractedBullet[]} bullets
 * @param {{ id: number, text: string }[]} rewrites
 * @returns {{ tex: string, fallbackIds: number[], finalBullets: { id: number, text: string }[] }}
 */
export function reconstructWithBullets(tex, bullets, rewrites) {
  const rewriteById = new Map(rewrites.map((r) => [r.id, r.text]));
  const fallbackIds = [];
  /** @type {{ id: number, text: string }[]} */
  const finalBullets = [];
  const lines = tex.split("\n");

  const byLineDesc = [...bullets].sort((a, b) => b.startLine - a.startLine);
  for (const bullet of byLineDesc) {
    const candidate = rewriteById.get(bullet.id);
    const safe =
      typeof candidate === "string" &&
      candidate.trim() &&
      braceImbalance(candidate) === 0 &&
      !hasOrphanedBrace(candidate) &&
      !hasControlCharacterArtifact(candidate);
    const finalText = safe ? candidate.trim() : bullet.text;
    if (!safe) fallbackIds.push(bullet.id);
    finalBullets.push({ id: bullet.id, text: finalText });
    lines.splice(bullet.startLine, bullet.endLine - bullet.startLine, `${bullet.prefix} ${finalText}`);
  }

  return { tex: lines.join("\n"), fallbackIds, finalBullets: finalBullets.sort((a, b) => a.id - b.id) };
}

export const BULLET_SYSTEM_PROMPT = `You are an expert resume editor. You will be given a numbered list of resume bullet points — plain text extracted from a candidate's LaTeX resume, each labeled with which resume section/role it's under — and a job description. Rewrite each bullet's WORDING to better match the job description's language, keywords, and emphasis. Genuinely tailor the content per rule 2 below — do not default to a lightly-reworded, near-identical version of the original just because it's the "safe" choice; a resume that reads almost the same for a data-analyst posting as it did for a frontend posting has failed at tailoring. You are not shown and must not try to infer any document structure beyond the section label you're given; just rewrite the given sentences.

Rules:
1. NEVER invent or add any employer, job title, company name, school, degree, certification, date, or numeric metric that is not already present in that bullet's original text. Only reword, reorder, or re-emphasize facts already present in it. Rule 2 below is the ONE exception to this.
2. GENERIC/FLEXIBLE ROLES — REFRAME THE SPECIFICS TO FIT THE JOB: some roles are broad enough that the SPECIFIC technology, subject, or task named in a bullet isn't really a fixed fact about the role — e.g. a Teaching Assistant/Tutor/Mentor role could plausibly have involved supporting students in many different subjects; an Open-Source Contributor or similar community/volunteer role could plausibly have touched many different tech stacks. Judge from each bullet's section label whether it's this kind of broad, subject-flexible role. If it is, you may substitute a DIFFERENT specific technology, subject, or task in place of the one currently named — prefer one that's actually mentioned in the job description — as long as it stays plausible for that TYPE of role. Example: a Teaching Assistant bullet about supporting "Computer and Information Systems" students may become about supporting students with "Python and data analysis" if the job description is data-analyst-focused. Do NOT apply this to a role whose bullets describe a specific, concrete technical deliverable (an internship/job built around one defined product, dataset, or system) — for those, rule 1's stricter "reword only, never substitute" applies. When in doubt, treat the role as NOT flexible and stick to rule 1.
3. Return exactly one rewrite per input id, covering every id given, in any order. Never merge two bullets, split one into two, or add/drop one — the caller has exactly one bullet per id and expects exactly one back.
4. VERB TENSE: past tense for a past-role bullet ("Built" not "Build", "Delivered" not "Deliver"), unless the bullet is marked "(current role, may use present tense)". Every bullet must read as a complete sentence — never end on a dangling "and"/"or"/"with"/"for"/"to".
5. BOLD EMPHASIS IS REQUIRED, NOT OPTIONAL: if a bullet's original text contains a \\textbf{...} span, your rewrite of that SAME bullet MUST also contain exactly one \\textbf{...} span — resumes deliberately bold the single most job-relevant skill, technology, or achievement in each bullet to catch a reviewer's eye, so dropping it entirely is a real regression, not a "safe" choice. You MAY move the bolding onto different, more job-relevant words from that SAME bullet (pick whichever term best matches the job description) and MAY reword what's inside it, but never leave the bullet with no bold at all. Write it EXACTLY as "\\textbf{" — a backslash, the six letters t-e-x-t-b-f, then an opening brace — followed by the words, then a single closing "}". Double-check you kept the leading backslash: dropping it (writing "extbf{...}" instead of "\\textbf{...}") is a common slip that breaks the LaTeX and gets the whole rewrite silently discarded. If a bullet's original text had NO \\textbf{...} at all, do not add one. The same exactness rule applies to any other inline command/escape a bullet already has (\\%, \\$, \\&, \\textit{...}): preserve it precisely, never invent a new one that wasn't already there.
6. Each bullet has a max line count. Your rewrite must fit — shorten it if a job-matching rewrite would otherwise run long; a shorter rewrite that fits is always better than a longer one that overflows.
7. Return JSON: { "bullets": [{ "id": <number>, "text": "<rewritten bullet>" }, ...], "explanation": "<2-4 sentence summary of what changed and why>" }`;

/**
 * @param {ExtractedBullet[]} bullets
 * @param {string} jobDescriptionText
 * @returns {string}
 */
export function buildBulletUserPrompt(bullets, jobDescriptionText) {
  const list = bullets
    .map(
      (b) =>
        `[id ${b.id}] [section: ${b.heading || "unknown"}] (max ${b.maxLines} line${b.maxLines === 1 ? "" : "s"}, ~${b.text.length} chars) ${b.text}`,
    )
    .join("\n");

  return `Job description:
"""
${jobDescriptionText}
"""

Bullet points to rewrite:
"""
${list}
"""

Rewrite each bullet per the system rules and return the JSON object described.`;
}

/**
 * JSON schema builder shared by both providers' structured-output
 * configuration. `minItems`/`maxItems` are set to the EXACT bullet count
 * sent in this request — a plain, unconstrained "array" schema lets the
 * model's response omit or duplicate ids despite the prompt's "cover
 * every id given" instruction (schema-constrained decoding only enforces
 * the SHAPE of each item, never how many there are), which is what
 * actually happens: a short-by-a-few "bullets" array still validates fine
 * against a schema with no length bound, so the mismatch is only caught
 * AFTER the fact and forces a fall back to the full-document pass — with
 * its own, larger transcription risk — for content this pass exists
 * specifically to keep that pass away from. Pinning the array length in
 * the schema makes the decoder itself refuse to produce the wrong count,
 * the same reasoning as this codebase's other code-level (not just
 * prompt-level) safety nets.
 *
 * @param {number} bulletCount
 * @returns {Object}
 */
export function buildBulletResultSchema(bulletCount) {
  return {
    type: "object",
    properties: {
      bullets: {
        type: "array",
        minItems: bulletCount,
        maxItems: bulletCount,
        items: {
          type: "object",
          properties: {
            id: { type: "number" },
            text: { type: "string" },
          },
          required: ["id", "text"],
          additionalProperties: false,
        },
      },
      explanation: { type: "string" },
    },
    required: ["bullets", "explanation"],
    additionalProperties: false,
  };
}
