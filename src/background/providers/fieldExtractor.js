// Text-only rewrite path for the header title/tech-stack line, the
// Technical Skills table's skill lists, and the summary/objective
// paragraph — the second half of the splice-back tailoring pipeline (see
// llmProvider.js's runFieldsPass; bulletExtractor.js is the first half,
// for \item bullets). Same safety model: each field's line span is
// extracted and spliced back purely programmatically, so the LLM never
// sees \section/\begin/\end/\newcommand/etc for these either.
//
// All three fields are OPTIONAL — many resumes don't have a header title
// line, a tabular skills table, or a summary paragraph at all (this
// codebase's own EditorApp.jsx SAMPLE_TEX has none of them). Extraction
// simply finds nothing and that field is left untouched; that's the normal
// case, not an error.
//
// Kept deliberately conservative: each detector only recognizes ONE common
// LaTeX convention (documented per function below) and skips anything that
// doesn't match exactly rather than guessing. A skipped field just falls
// through to the existing full-document pass (see llmProvider.js), the
// same graceful-degradation policy bulletExtractor.js already uses.

import { braceImbalance, hasOrphanedBrace, hasControlCharacterArtifact } from "./structuralValidator.js";

/**
 * Counts occurrences of `char` in `text` that are NOT escaped (not
 * preceded by an odd run of backslashes) — same escape-aware rule
 * structuralValidator.js's braceImbalance() uses for `{`/`}`, generalized
 * to any single character. Used here for "$" (math-mode delimiter parity —
 * an odd count means unclosed math mode) and "&" (a second, unescaped one
 * in a skills-table row's content means it's actually a 3+ column row we
 * don't understand well enough to safely edit).
 *
 * @param {string} text
 * @param {string} char
 * @returns {number}
 */
function unescapedCharCount(text, char) {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== char) continue;
    let backslashes = 0;
    let j = i - 1;
    while (j >= 0 && text[j] === "\\") {
      backslashes++;
      j--;
    }
    if (backslashes % 2 === 0) count++;
  }
  return count;
}

// Neither the header line nor a skills-table row wraps — they're single
// lines/cells that just run past the page margin if too long (a real
// production failure: a skills row that grew no longer than its original
// still visually overflowed, because the table's "l"-type columns have no
// width cap or wrapping at all — see fieldExtractor.js's module docs).
// Since we always keep the row's own category/prefix untouched, a rewrite
// no longer than what was already there is guaranteed to take no more
// horizontal room than the original did. A few characters of tolerance
// avoids rejecting a harmless same-length rewording over trivial
// punctuation/comma differences.
const MAX_FIELD_GROWTH_CHARS = 5;

/**
 * @param {string} originalText
 * @param {string} candidateText
 * @returns {boolean}
 */
function fitsWithinOriginalLength(originalText, candidateText) {
  return candidateText.trim().length <= originalText.length + MAX_FIELD_GROWTH_CHARS;
}

const SECTION_START_RE = /^\\section\*?/;

/**
 * Extracts a \section{...} or \section*{...} line's full title argument,
 * depth-aware for "{"/"}" — a naive `\\section\*?\{([^}]*)\}` regex
 * truncates the moment the title itself contains a nested brace group,
 * which styled resume templates do constantly (e.g.
 * "\section*{{\LARGE \color{myblue}Technical Skills}\xfilll[0pt]{0.5pt}}"
 * — a naive match stops at the "}" closing "{myblue}" and never even sees
 * "Technical Skills"). Returns null if the line doesn't start a \section.
 *
 * @param {string} line
 * @returns {string | null}
 */
function matchSectionLabel(line) {
  const m = SECTION_START_RE.exec(line);
  if (!m) return null;
  let i = m[0].length;
  while (line[i] === " " || line[i] === "\t") i++;
  if (line[i] !== "{") return null;

  let depth = 0;
  const start = i;
  for (; i < line.length; i++) {
    if (line[i] === "{") depth++;
    else if (line[i] === "}") {
      depth--;
      if (depth === 0) {
        i++;
        break;
      }
    }
  }
  return line.slice(start + 1, Math.max(start + 1, i - 1));
}

// ---------------------------------------------------------------------
// Header title/tech-stack line
// ---------------------------------------------------------------------

// The tailoring system prompt's own rule 3 documents this convention: a
// single line, near the top of the document, of the shape
// "FULL STACK DEVELOPER $|$ REACT $\cdot$ NODE.JS" — the literal "$|$"
// delimiter is a distinctive-enough signature to detect it by.
const HEADER_DELIMITER = "$|$";
// A trailing "\\" (LaTeX's hard linebreak, optionally with a "[<spacing>]"
// arg like "\\[5pt]") followed by anything else on the same source line —
// typically a \vspace{...} spacing command applying AFTER the break.
const TRAILING_LINE_BREAK_RE = /\\\\(?:\[[^\]]*\])?/g;

/**
 * @typedef {Object} ExtractedHeader
 * @property {number} startLine
 * @property {number} endLine
 * @property {string} prefixWhitespace
 * @property {string} text
 * @property {string} suffix
 */

/**
 * Finds the header title/tech-stack line: the first line, between
 * \begin{document} and the first \section (or \begin{itemize}/enumerate,
 * or end of file if neither exists), containing the "$|$" delimiter. Most
 * resumes don't have this line at all — returns null in that case.
 *
 * The line's own trailing "\\" (plus anything after it, e.g. a
 * "\vspace{...}") is split off into an immutable `suffix` rather than
 * folded into the editable `text` — a real production failure: the whole
 * line, "\\ \vspace{1pt}" included, used to be sent to the LLM as
 * "rewritable," and it silently dropped the "\\" while retargeting the
 * title, merging the header onto the SAME line as whatever follows it
 * (e.g. contact-info icons) instead of the header getting its own line.
 *
 * @param {string} tex
 * @returns {ExtractedHeader | null}
 */
export function extractHeaderLine(tex) {
  const lines = tex.split("\n");
  const docStartIdx = lines.findIndex((l) => /\\begin\{document\}/.test(l));
  const searchStart = docStartIdx === -1 ? 0 : docStartIdx + 1;

  for (let i = searchStart; i < lines.length; i++) {
    const line = lines[i];
    if (/\\section\b/.test(line) || /\\begin\{(itemize|enumerate)\}/.test(line)) break;
    if (line.includes(HEADER_DELIMITER)) {
      const trimmed = line.trim();

      let lastBreakIdx = -1;
      TRAILING_LINE_BREAK_RE.lastIndex = 0;
      let match;
      while ((match = TRAILING_LINE_BREAK_RE.exec(trimmed)) !== null) {
        lastBreakIdx = match.index;
      }

      const contentEnd = lastBreakIdx === -1 ? trimmed.length : lastBreakIdx;
      return {
        startLine: i,
        endLine: i + 1,
        prefixWhitespace: /^\s*/.exec(line)[0],
        text: trimmed.slice(0, contentEnd).trim(),
        suffix: lastBreakIdx === -1 ? "" : ` ${trimmed.slice(lastBreakIdx).trim()}`,
      };
    }
  }
  return null;
}

/**
 * Also enforces fitsWithinOriginalLength() — the header line doesn't wrap,
 * so a rewrite even a little longer than the original visibly overflows
 * past the page margin (a real production failure this specifically
 * exists to prevent). Falls back to the original text if the candidate
 * grew too much, same as the other safety checks.
 *
 * @param {ExtractedHeader} header
 * @param {string | null | undefined} candidateText
 * @returns {{ finalText: string, usedFallback: boolean }}
 */
export function resolveHeaderText(header, candidateText) {
  const safe =
    typeof candidateText === "string" &&
    candidateText.trim() &&
    braceImbalance(candidateText) === 0 &&
    !hasOrphanedBrace(candidateText) &&
    !hasControlCharacterArtifact(candidateText) &&
    unescapedCharCount(candidateText, "$") % 2 === 0 &&
    fitsWithinOriginalLength(header.text, candidateText);
  return { finalText: safe ? candidateText.trim() : header.text, usedFallback: !safe };
}

/**
 * @param {ExtractedHeader} header
 * @param {string} finalText
 * @returns {{ startLine: number, endLine: number, newLine: string }}
 */
export function buildHeaderReplacement(header, finalText) {
  return {
    startLine: header.startLine,
    endLine: header.endLine,
    newLine: `${header.prefixWhitespace}${finalText}${header.suffix}`,
  };
}

// ---------------------------------------------------------------------
// Technical Skills table rows
// ---------------------------------------------------------------------

const SKILLS_LABEL_RE = /\bskills?\b/i;
const TABULAR_START_RE = /\\begin\{tabular\}/;
const TABULAR_END_RE = /\\end\{tabular\}/;
const ROW_TERMINATOR_RE = /(\s*\\\\\s*(?:\[[^\]]*\])?\s*)$/;

/**
 * Splits a line already known to end in a row terminator ("\\" plus an
 * optional "[<spacing>]" arg) at its first UNESCAPED "&" — the true
 * two-column separator. A naive "first & at all" split breaks the moment
 * a category name legitimately contains an escaped ampersand, e.g.
 * "\textbf{Testing \& Quality} & Unit Testing, ..." — a naive split lands
 * on the ESCAPED "\&" inside the category name, not the real separator
 * after it, corrupting where "prefix" ends and "content" begins. This is
 * common enough (any "X & Y" category name) to be worth handling properly
 * rather than just defensively skipping every such row.
 *
 * Deliberately does not try to recognize \textbf{}/\bfseries/etc
 * specifically for the category cell — everything up to and including the
 * true separator is treated as an immutable prefix regardless of how it's
 * styled, so this works whether the category is bold, plain, or has a
 * trailing colon.
 *
 * @param {string} line
 * @param {boolean} allowMissingTerminator - true for the last content line
 *   before \end{tabular}, which conventionally omits the "\\" row
 *   terminator (there's no next row to separate from)
 * @returns {{ prefix: string, content: string, suffix: string } | null}
 */
function splitSkillRowLine(line, allowMissingTerminator) {
  const termMatch = ROW_TERMINATOR_RE.exec(line);
  let beforeTerminator, suffix;
  if (termMatch) {
    beforeTerminator = line.slice(0, termMatch.index);
    suffix = termMatch[1];
  } else if (allowMissingTerminator && line.trim()) {
    beforeTerminator = line;
    suffix = "";
  } else {
    return null;
  }

  let sepIdx = -1;
  for (let i = 0; i < beforeTerminator.length; i++) {
    if (beforeTerminator[i] !== "&") continue;
    let backslashes = 0;
    let j = i - 1;
    while (j >= 0 && beforeTerminator[j] === "\\") {
      backslashes++;
      j--;
    }
    if (backslashes % 2 === 0) {
      sepIdx = i;
      break;
    }
  }
  if (sepIdx === -1) return null; // no real column separator at all

  let contentStart = sepIdx + 1;
  while (beforeTerminator[contentStart] === " " || beforeTerminator[contentStart] === "\t") contentStart++;

  return {
    prefix: beforeTerminator.slice(0, contentStart),
    content: beforeTerminator.slice(contentStart),
    suffix,
  };
}

/**
 * @typedef {Object} ExtractedSkillRow
 * @property {number} id
 * @property {number} startLine
 * @property {number} endLine
 * @property {string} prefix
 * @property {string} suffix
 * @property {string} text
 */

/**
 * Finds skill rows inside a \begin{tabular}...\end{tabular} block — the
 * common "Technical Skills" table convention of one row per category,
 * "\textbf{Category} & skill, skill, skill \\". Only recognizes rows that
 * are a single source line, contain exactly one unescaped "&", and end in
 * "\\" — a multi-line row, a \hline, a header row, or a 3+ column row is
 * silently left alone rather than guessed at. Returns [] if there's no
 * tabular block, or none of its lines match — most resumes with no skills
 * table hit this, which is normal.
 *
 * A resume commonly has MORE than one tabular (an Education table is
 * nearly universal) — the FIRST tabular in the whole document is often
 * NOT the skills one. So this first looks for a \section whose label
 * matches /skills?/i and scopes the search to the first tabular AFTER
 * that heading (bounded by the next \section, so it can't spill into some
 * later, unrelated table). Only falls back to "the first tabular in the
 * whole document" when no skills-labeled section exists at all, which is
 * still a reasonable default for a resume with exactly one table.
 *
 * @param {string} tex
 * @returns {ExtractedSkillRow[]}
 */
export function extractSkillRows(tex) {
  const lines = tex.split("\n");

  const skillsSectionIdx = lines.findIndex((l) => {
    const label = matchSectionLabel(l);
    return label !== null && SKILLS_LABEL_RE.test(label);
  });
  let searchStart = 0;
  let searchEnd = lines.length;
  if (skillsSectionIdx !== -1) {
    searchStart = skillsSectionIdx + 1;
    const nextSectionOffset = lines.slice(searchStart).findIndex((l) => /\\section\b/.test(l));
    searchEnd = nextSectionOffset === -1 ? lines.length : searchStart + nextSectionOffset;
  }

  const tabStartOffset = lines.slice(searchStart, searchEnd).findIndex((l) => TABULAR_START_RE.test(l));
  if (tabStartOffset === -1) return [];
  const tabStart = searchStart + tabStartOffset;
  const tabEndOffset = lines.slice(tabStart + 1, searchEnd).findIndex((l) => TABULAR_END_RE.test(l));
  if (tabEndOffset === -1) return [];
  const tabEnd = tabStart + 1 + tabEndOffset;

  /** @type {ExtractedSkillRow[]} */
  const rows = [];
  for (let i = tabStart + 1; i < tabEnd; i++) {
    const split = splitSkillRowLine(lines[i], i === tabEnd - 1);
    if (!split) continue;
    const { prefix, content, suffix } = split;
    if (!content.trim()) continue;
    if (unescapedCharCount(content, "&") > 0) continue; // 3+ columns — out of scope, leave alone
    rows.push({ id: rows.length, startLine: i, endLine: i + 1, prefix, suffix, text: content.trim() });
  }
  return rows;
}

/**
 * Also enforces fitsWithinOriginalLength() — a real production bug this
 * specifically exists to prevent: a skills-table row's content column has
 * no width cap and doesn't wrap (a plain "l"-type tabular column), so a
 * rewrite that's no shorter than the original can still visibly run past
 * the page's right margin. Falls back to the original text if the
 * candidate grew too much, same as the other safety checks.
 *
 * @param {ExtractedSkillRow} row
 * @param {string | null | undefined} candidateText
 * @returns {{ finalText: string, usedFallback: boolean }}
 */
export function resolveSkillRowText(row, candidateText) {
  const safe =
    typeof candidateText === "string" &&
    candidateText.trim() &&
    braceImbalance(candidateText) === 0 &&
    !hasOrphanedBrace(candidateText) &&
    !hasControlCharacterArtifact(candidateText) &&
    unescapedCharCount(candidateText, "&") === 0 &&
    fitsWithinOriginalLength(row.text, candidateText);
  return { finalText: safe ? candidateText.trim() : row.text, usedFallback: !safe };
}

/**
 * @param {ExtractedSkillRow} row
 * @param {string} finalText
 * @returns {{ startLine: number, endLine: number, newLine: string }}
 */
export function buildSkillRowReplacement(row, finalText) {
  return { startLine: row.startLine, endLine: row.endLine, newLine: `${row.prefix}${finalText}${row.suffix}` };
}

// ---------------------------------------------------------------------
// Summary / objective paragraph
// ---------------------------------------------------------------------

const SUMMARY_LABEL_RE = /summary|objective|profile/i;
const SECTION_OR_LIST_OR_END_RE = /\\section\b|\\begin\{(itemize|enumerate)\}|\\end\{document\}/;

/**
 * @typedef {Object} ExtractedSummary
 * @property {number} startLine
 * @property {number} endLine
 * @property {string} text
 */

/**
 * Finds a summary/objective/profile paragraph: the text between a
 * \section{...} line whose label matches /summary|objective|profile/i and
 * whatever comes next (another \section, a bullet list, or the end of the
 * document). Multi-line source is joined into one logical paragraph, same
 * normalization bulletExtractor.js already does for bullets. Returns null
 * if no such section exists — most resumes don't have one.
 *
 * @param {string} tex
 * @returns {ExtractedSummary | null}
 */
export function extractSummary(tex) {
  const lines = tex.split("\n");
  const startIdx = lines.findIndex((l) => {
    const label = matchSectionLabel(l);
    return label !== null && SUMMARY_LABEL_RE.test(label);
  });
  if (startIdx === -1) return null;

  let j = startIdx + 1;
  while (j < lines.length && !SECTION_OR_LIST_OR_END_RE.test(lines[j])) {
    j++;
  }

  const text = lines
    .slice(startIdx + 1, j)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;

  return { startLine: startIdx + 1, endLine: j, text };
}

/**
 * @param {ExtractedSummary} summary
 * @param {string | null | undefined} candidateText
 * @returns {{ finalText: string, usedFallback: boolean }}
 */
export function resolveSummaryText(summary, candidateText) {
  const safe =
    typeof candidateText === "string" &&
    candidateText.trim() &&
    braceImbalance(candidateText) === 0 &&
    !hasOrphanedBrace(candidateText) &&
    !hasControlCharacterArtifact(candidateText);
  return { finalText: safe ? candidateText.trim() : summary.text, usedFallback: !safe };
}

/**
 * @param {ExtractedSummary} summary
 * @param {string} finalText
 * @returns {{ startLine: number, endLine: number, newLine: string }}
 */
export function buildSummaryReplacement(summary, finalText) {
  return { startLine: summary.startLine, endLine: summary.endLine, newLine: finalText };
}

// ---------------------------------------------------------------------
// Shared splice
// ---------------------------------------------------------------------

/**
 * Applies a batch of line-span replacements to `tex` in one pass, in
 * bottom-to-top order by startLine — required because the header, skill
 * rows, and summary can appear in any relative order in the source, and a
 * summary replacement in particular can change the document's total line
 * count (a multi-line paragraph collapses to one line), which would
 * silently invalidate any OTHER replacement's line numbers if applied out
 * of order or one at a time against a mutating string.
 *
 * @param {string} tex
 * @param {({ startLine: number, endLine: number, newLine: string } | null)[]} replacements
 * @returns {string}
 */
export function applyFieldReplacements(tex, replacements) {
  const valid = replacements.filter(Boolean);
  if (!valid.length) return tex;
  const lines = tex.split("\n");
  const sorted = [...valid].sort((a, b) => b.startLine - a.startLine);
  for (const r of sorted) {
    lines.splice(r.startLine, r.endLine - r.startLine, r.newLine);
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------
// LLM prompt / schema
// ---------------------------------------------------------------------

export const FIELDS_SYSTEM_PROMPT = `You are an expert resume editor. You will be given a job description and up to three OPTIONAL pieces of a candidate's resume, extracted as plain text: a header title/tech-stack line, a set of Technical Skills table rows, and a summary/objective paragraph. Only the pieces actually present are given to you — rewrite ONLY those, and return an empty string for any piece that wasn't given. You are not shown and must not try to infer the surrounding document.

Rules:
1. NEVER invent or add any fact not already present in the given text, EXCEPT the header title/tech-stack line (rule 2) may include one technology from the job posting even if it wasn't already present.
2. HEADER (if given): rewrite the role title to match the job posting's title as closely as is truthful — e.g. a posting titled "Software Development Co-op" becomes the title "SOFTWARE DEVELOPER" (strip employment-type/program suffixes like "Co-op"/"Coop"/"(Co-op)" from what you write; keep genuine role words like "Intern"/"Senior"/"Lead"), and reorder the tech list to lead with what the posting asks for. CASING: resume headers are conventionally ALL CAPS — match the letter case of the text you're given exactly, so if it's ALL CAPS, your rewritten title AND every technology name must ALSO be ALL CAPS (e.g. "REACT" and "SOFTWARE DEVELOPER", never "React" or "Software Developer" or "software developer"). DELIMITERS: reuse the EXACT separator symbols already present in the text you're given, copied character-for-character — if it separates the title from the tech list with "$|$" and separates technologies from each other with "$\\cdot$", your rewrite must use those SAME two symbols in those SAME roles; never substitute a different symbol (e.g. do not swap in "$\\bullet$", "•", "-", or anything else) even if it seems stylistically similar. Every LaTeX command you keep must retain its FULL, correctly spelled name including the leading backslash — write "\\cdot" in full, never truncated or garbled. Every brace and "$" you keep must still be balanced/paired.
3. SKILLS ROWS (if given): you may reorder and abbreviate skill names WITHIN a row to better match the job description, but never invent a skill not already present somewhere in the given rows, never move a skill to a different row's id (that would change which category it's filed under), and never introduce a literal "&" character.
4. SUMMARY (if given): reword it to better match the job description's language and priorities, using only facts already present in it.
5. HARD LENGTH LIMIT (header, every skills row, and summary): each piece you're given states its current character count. Your rewrite for that SAME piece MUST NOT be longer than that count — this isn't a soft target, it's an automated cutoff: any rewrite that comes back longer is silently discarded and the original text is kept instead, so a too-long rewrite accomplishes nothing. The header line and every skills-table row/cell have a FIXED, non-wrapping width on the page — text that runs even slightly longer than the original visibly overflows past the page margin. When you want to work in a new job-relevant term, you must drop or abbreviate something else in that SAME piece to make room (e.g. "Continuous Integration" -> "CI/CD") rather than appending — shorter than the stated count is always safer than exactly at it.
6. VERB TENSE & GRAMMAR: use past tense for past-role phrasing, present tense only where the original summary already uses it; every rewritten piece must read as complete text, never a dangling fragment.
7. Return JSON: { "header": "<rewritten header line, or an empty string if none was given>", "skillRows": [{ "id": <number>, "text": "<rewritten row content>" }], "summary": "<rewritten summary, or an empty string if none was given>", "explanation": "<2-4 sentence summary of what changed>" }`;

/**
 * @param {Object} params
 * @param {ExtractedHeader | null} params.header
 * @param {ExtractedSkillRow[]} params.skillRows
 * @param {ExtractedSummary | null} params.summary
 * @param {string} params.jobDescriptionText
 * @returns {string}
 */
export function buildFieldsUserPrompt({ header, skillRows, summary, jobDescriptionText }) {
  const sections = [];
  if (header) {
    sections.push(
      `Header title/tech-stack line (max ${header.text.length} chars):\n"""\n${header.text}\n"""`,
    );
  }
  if (skillRows.length) {
    const list = skillRows.map((r) => `[id ${r.id}] (max ${r.text.length} chars) ${r.text}`).join("\n");
    sections.push(`Technical Skills table rows:\n"""\n${list}\n"""`);
  }
  if (summary) {
    sections.push(`Summary/objective paragraph (max ${summary.text.length} chars):\n"""\n${summary.text}\n"""`);
  }

  return `Job description:
"""
${jobDescriptionText}
"""

${sections.join("\n\n")}

Rewrite per the system rules and return the JSON object described.`;
}

/**
 * JSON schema builder shared by both providers' structured-output
 * configuration.
 *
 * `minItems: 1` when there's at least one row — see bulletExtractor.js's
 * buildBulletResultSchema() for the full explanation: Anthropic's
 * structured-output schema subset doesn't support `maxItems` at all, and
 * only supports `minItems` of 0 or 1 — an earlier version pinning both to
 * the exact row count made EVERY `rewriteFields` call with more than one
 * skill row get rejected outright with a 400 error, silently forcing a
 * fall back to the full-document pass every time. Count mismatches are
 * now handled by graceful per-id reconciliation in runFieldsPass instead
 * (a missing row id falls back to that ONE row's original text).
 *
 * @param {number} skillRowCount
 * @returns {Object}
 */
export function buildFieldsResultSchema(skillRowCount) {
  return {
    type: "object",
    properties: {
      header: { type: "string" },
      skillRows: {
        type: "array",
        minItems: skillRowCount > 0 ? 1 : 0,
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
      summary: { type: "string" },
      explanation: { type: "string" },
    },
    required: ["header", "skillRows", "summary", "explanation"],
    additionalProperties: false,
  };
}
