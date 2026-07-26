// Post-generation structural validator. This is the safety net that
// matters most regardless of how well a given LLM provider follows the
// system prompt's rules — see the architecture plan's "Anti-Hallucination
// & Format-Preservation Strategy" section.
//
// Approach: extract a "protected skeleton" from both the input and output
// .tex (a regex/scan, not a full LaTeX parser) and require that skeleton
// to be equivalent and in the same order. Bullet/summary TEXT is allowed
// to change freely; structural commands and the section/environment
// sequence are not.

const PROTECTED_COMMAND_NAMES = [
  "documentclass",
  "usepackage",
  "newcommand",
  "renewcommand",
  "def",
  "geometry",
  "setlength",
  "definecolor",
];
const PROTECTED_COMMAND_START_RE = new RegExp(`\\\\(?:${PROTECTED_COMMAND_NAMES.join("|")})\\b`, "g");

const ENV_RE = /\\(begin|end)\{([^}]+)\}/g;
const SECTION_RE = /\\section\*?\{([^}]*)\}/g;
// \b after "item" already rules out \itemsep, \itemindent, etc. (letter
// follows letter -> no boundary), so this only matches the bullet command.
const ITEM_RE = /\\item\b/g;

/**
 * Advances past whitespace AND `%...` comments, treating both as equally
 * insignificant — which is exactly how TeX itself treats them: an
 * unescaped `%` consumes the rest of its line, INCLUDING the line's own
 * trailing newline, so "\usepackage\n%[ansinew]\n[utf8]\n{inputenc}" is
 * semantically identical to "\usepackage[utf8]{inputenc}". A base resume
 * with a commented-out alternative between a protected command and its
 * arguments (a common, ordinary pattern) previously broke argument
 * extraction the moment that comment was in the way — the command would
 * be extracted with NO arguments at all, and any output that reproduced
 * (or simply reflowed) the same declaration without that exact comment
 * placement got flagged as "changed" even though nothing meaningful did.
 *
 * @param {string} tex
 * @param {number} pos
 * @returns {number}
 */
function skipInsignificant(tex, pos) {
  let i = pos;
  for (;;) {
    const wsMatch = /^\s*/.exec(tex.slice(i));
    i += wsMatch[0].length;

    if (tex[i] !== "%") break;
    let backslashes = 0;
    let j = i - 1;
    while (j >= 0 && tex[j] === "\\") {
      backslashes++;
      j--;
    }
    if (backslashes % 2 === 1) break; // escaped \%, a literal percent sign — not a comment

    const nl = tex.indexOf("\n", i);
    i = nl === -1 ? tex.length : nl + 1;
  }
  return i;
}

/**
 * Extracts every protected-command invocation from tex as a normalized,
 * single-line string — the command name plus every [optional] and
 * {required} argument group that immediately follows it, brace-depth
 * aware, with any whitespace (including newlines) between/within groups
 * collapsed to a single space.
 *
 * This is deliberately whitespace/line-wrap insensitive: a source line
 * split as "\usepackage\n[utf8]{inputenc}" (valid LaTeX — TeX treats an
 * intra-paragraph newline as a space) and the LLM rewriting it onto one
 * line as "\usepackage[utf8]{inputenc}" are the SAME logical declaration
 * and must not be flagged as a structural change. Matching whole physical
 * source lines (the previous approach) produced exactly that false
 * positive. This still requires the same commands with the same
 * arguments, in the same order — it only ignores where line breaks fall.
 *
 * @param {string} tex
 * @returns {string[]}
 */
function extractProtectedCommands(tex) {
  const commands = [];
  PROTECTED_COMMAND_START_RE.lastIndex = 0;
  let match;
  while ((match = PROTECTED_COMMAND_START_RE.exec(tex)) !== null) {
    let i = match.index + match[0].length;
    let raw = match[0];

    // \def's target is a bare control sequence (\name) before its
    // parameter text/body, e.g. \def\foo#1{...}.
    if (match[0] === "\\def") {
      const defTarget = /^\s*(\\[a-zA-Z]+)/.exec(tex.slice(i));
      if (defTarget) {
        raw += defTarget[1]; // drop the matched leading whitespace, same reasoning as below
        i += defTarget[0].length;
      }
    }

    // Consume a run of whitespace-separated [..]/{..} argument groups
    // (and, for \def, bare #1#2 parameter text) immediately following.
    for (;;) {
      const afterWs = skipInsignificant(tex, i);
      const ch = tex[afterWs];

      if (ch === "[") {
        const close = tex.indexOf("]", afterWs);
        if (close === -1) break;
        // Deliberately drop wsMatch[0]: whitespace between the command
        // name/previous group and this one (none, a space, or a newline)
        // is insignificant in LaTeX and must normalize identically —
        // that's the exact case that was producing false-positive
        // rejections on wrapped source lines.
        raw += tex.slice(afterWs, close + 1);
        i = close + 1;
        continue;
      }

      if (ch === "{") {
        let depth = 0;
        let j = afterWs;
        for (; j < tex.length; j++) {
          if (tex[j] === "{") depth++;
          else if (tex[j] === "}") {
            depth--;
            if (depth === 0) {
              j++;
              break;
            }
          }
        }
        raw += tex.slice(afterWs, j);
        i = j;
        continue;
      }

      if (match[0] === "\\def" && ch === "#") {
        const paramMatch = /^(#\d+)+/.exec(tex.slice(afterWs));
        if (paramMatch) {
          raw += paramMatch[0];
          i = afterWs + paramMatch[0].length;
          continue;
        }
      }

      break;
    }

    commands.push(raw.replace(/\s+/g, " ").trim());
  }
  return commands;
}

/**
 * Counts unescaped `{`/`}` in the tex and returns how far off balance it
 * is (0 = balanced). A nonzero result means the document is missing or has
 * an extra brace SOMEWHERE — not full LaTeX parsing (can't say where), but
 * a reliable, cheap signal that pdflatex will fail with a "Runaway
 * argument" / "File ended while scanning" error.
 *
 * A brace is "escaped" (a literal `{`/`}` character, not a grouping brace)
 * only when it's preceded by an ODD number of consecutive backslashes:
 * `\{` is TeX's escape for a literal brace (1 backslash, odd -> escaped);
 * `\\{` is the "newline" command \\ followed by a completely ordinary,
 * unescaped grouping brace (2 backslashes, even -> real brace); `\\\{` is
 * \\ followed by an escaped brace (3, odd -> escaped again). A naive
 * "preceded by exactly one backslash" check gets the \\{ case wrong,
 * which is common in resumes (\\ is used constantly for line breaks) and
 * was producing large false-positive imbalance counts.
 *
 * @param {string} tex
 * @returns {number}
 */
export function braceImbalance(tex) {
  let balance = 0;
  for (let i = 0; i < tex.length; i++) {
    const ch = tex[i];
    if (ch !== "{" && ch !== "}") continue;

    let backslashes = 0;
    let j = i - 1;
    while (j >= 0 && tex[j] === "\\") {
      backslashes++;
      j--;
    }
    if (backslashes % 2 === 1) continue; // escaped literal brace character

    balance += ch === "{" ? 1 : -1;
  }
  return balance;
}

/**
 * Detects a grouping `{` that isn't immediately preceded by a `\command`
 * name — a real, observed LLM failure mode where the model drops the
 * leading backslash-plus-first-letter of a command it's echoing back,
 * e.g. "\textbf{X}" -> "extbf{X}". braceImbalance() alone can't catch
 * this: "extbf{X}" still has one perfectly matched `{`/`}` pair, so a
 * brace-COUNT check passes even though the command name is now garbage
 * that will either fail to compile or silently render as literal text.
 * Every `{` in resume bullet/field text observed in practice is either
 * escaped (`\{`, a literal brace character — not checked here, that's
 * braceImbalance's job) or the opening brace of a `\command{...}`
 * argument; a `{` matching neither is treated as suspect.
 *
 * @param {string} text
 * @returns {boolean}
 */
export function hasOrphanedBrace(text) {
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "{") continue;

    let backslashes = 0;
    let j = i - 1;
    while (j >= 0 && text[j] === "\\") {
      backslashes++;
      j--;
    }
    if (backslashes % 2 === 1) continue; // escaped literal brace character, not a grouping brace

    let k = i - 1;
    let letters = 0;
    while (k >= 0 && /[a-zA-Z]/.test(text[k])) {
      letters++;
      k--;
    }
    if (letters === 0 || text[k] !== "\\") return true; // "{" with no "\command" immediately before it
  }
  return false;
}

// C0 control characters (0x00-0x1F). None of these can legitimately appear
// in single-line resume field text extracted by this pipeline — every
// extractor already collapses real source whitespace (including any
// literal tabs/newlines) down to single spaces before this text is ever
// sent to the LLM. A control character showing up in a CANDIDATE is a
// reliable fingerprint of one specific failure mode: the model emitted a
// LaTeX command as a raw, under-escaped single backslash (e.g. the 8
// characters \, b, u, l, l, e, t) instead of properly doubling the
// backslash for JSON ("\\bullet"). JSON.parse() then reads "\b" as the
// JSON escape for a BACKSPACE character (not "backslash followed by the
// letter b") and silently swallows it, leaving a literal backspace
// character glued to "ullet" — this affects every command whose second
// character is a JSON escape letter (b, f, n, r, t, u): "\bullet" ->
// "<BS>ullet", "\textbf" -> "<TAB>extbf", "\noindent" -> "<LF>oindent",
// etc. Unlike hasOrphanedBrace(), which only catches this via a brace
// immediately after the garbled command, this catches ANY occurrence —
// including math-mode delimiters like "$\cdot$" that never involve a
// brace at all.
const CONTROL_CHAR_RE = /[\x00-\x1f]/;

/**
 * @param {string} text
 * @returns {boolean}
 */
export function hasControlCharacterArtifact(text) {
  return CONTROL_CHAR_RE.test(text);
}

/**
 * @param {string} tex
 * @returns {{ protectedCommands: string[], envSequence: string[], sectionLabels: string[], itemCount: number }}
 */
export function extractSkeleton(tex) {
  const envSequence = [];
  let match;
  const envRe = new RegExp(ENV_RE);
  while ((match = envRe.exec(tex)) !== null) {
    envSequence.push(`${match[1]}:${match[2]}`);
  }

  const sectionLabels = [];
  const sectionRe = new RegExp(SECTION_RE);
  while ((match = sectionRe.exec(tex)) !== null) {
    sectionLabels.push(match[1].trim());
  }

  const itemRe = new RegExp(ITEM_RE);
  let itemCount = 0;
  while (itemRe.exec(tex) !== null) {
    itemCount++;
  }

  return { protectedCommands: extractProtectedCommands(tex), envSequence, sectionLabels, itemCount };
}

/**
 * Compares the protected skeleton of the input and output tex.
 *
 * @param {string} inputTex
 * @param {string} outputTex
 * @returns {import('../../shared/types.js').ValidationResult}
 */
export function validateStructure(inputTex, outputTex) {
  const before = extractSkeleton(inputTex);
  const after = extractSkeleton(outputTex);
  const issues = [];

  if (before.protectedCommands.length !== after.protectedCommands.length) {
    issues.push(
      `Protected command count changed: ${before.protectedCommands.length} -> ${after.protectedCommands.length}.`,
    );
  } else {
    for (let i = 0; i < before.protectedCommands.length; i++) {
      if (before.protectedCommands[i] !== after.protectedCommands[i]) {
        issues.push(
          `Protected command #${i + 1} changed:\n  before: ${before.protectedCommands[i]}\n  after:  ${after.protectedCommands[i]}`,
        );
      }
    }
  }

  if (before.envSequence.join(",") !== after.envSequence.join(",")) {
    issues.push(
      `Environment (\\begin/\\end) sequence changed.\n  before: ${before.envSequence.join(", ")}\n  after:  ${after.envSequence.join(", ")}`,
    );
  }

  // Catches the case envSequence misses: an itemize/enumerate block is kept
  // (so \begin/\end still line up) but bullets were thinned out or merged
  // inside it — a silent content-loss bug that otherwise sails through
  // validation untouched.
  if (before.itemCount !== after.itemCount) {
    issues.push(
      `Bullet item count changed: ${before.itemCount} \\item entries in the input, ${after.itemCount} in the output. Every \\item must be preserved — rewrite the text inside each one, never remove, merge, or add one.`,
    );
  }

  if (before.sectionLabels.join(",") !== after.sectionLabels.join(",")) {
    issues.push(
      `Section label sequence changed.\n  before: ${before.sectionLabels.join(", ")}\n  after:  ${after.sectionLabels.join(", ")}`,
    );
  }

  // Checked RELATIVE to the input's own balance, not against an absolute
  // zero — some real-world resumes compile fine despite the base template
  // itself not being perfectly brace-balanced by this scanner's count
  // (e.g. spacing macros like \hfill{{...}} used in a way this "not a real
  // LaTeX parser" heuristic can't fully account for). That's a property of
  // the user's own unedited document, not something an edit introduced —
  // rejecting on it would mean validateStructure(tex, tex) (literally no
  // edit at all) fails, which can never be correct. What matters is
  // whether OUR edit changed the balance from whatever it started at.
  const inputImbalance = braceImbalance(inputTex);
  const outputImbalance = braceImbalance(outputTex);
  const delta = outputImbalance - inputImbalance;
  if (delta !== 0) {
    issues.push(
      delta > 0
        ? `Output has ${delta} more unclosed brace${delta === 1 ? "" : "s"} ({ without a matching }) than the input — this will fail to compile with a "Runaway argument" error.`
        : `Output has ${-delta} more extra closing brace${delta === -1 ? "" : "s"} (} with no matching {) than the input — this will fail to compile.`,
    );
  }

  return { passed: issues.length === 0, issues };
}

/**
 * Builds a corrective-retry instruction describing exactly what drifted,
 * to send back to the model along with its own prior output.
 *
 * @param {string[]} issues
 * @returns {string}
 */
export function buildCorrectiveInstruction(issues) {
  return `Your previous output failed structural validation. You MUST reproduce every \\documentclass, \\usepackage, \\newcommand, \\renewcommand, \\def, \\geometry, \\setlength, and \\definecolor declaration with the same arguments as the original (line-wrapping doesn't matter, only the content), preserve the exact sequence of \\begin/\\end environments and \\section labels, keep the exact same number of \\item bullet entries (rewrite each one's text, never delete/merge/add one), and make sure every opening brace { has exactly one matching closing brace } (count them if you have to — an unbalanced document will fail to compile). The following problems were detected and must be fixed:\n\n${issues.join("\n\n")}\n\nReturn the corrected full .tex document, changing only bullet/summary/skill TEXT — do not modify structure.`;
}

/**
 * Best-effort, non-blocking fact-check: extracts proper-noun-like tokens
 * and numeric/unit patterns from the source resume and flags any such
 * token in the output that doesn't appear to trace back to the source or
 * job description. This WILL have false positives (e.g. a job-description
 * keyword the model reasonably echoed) — it's a soft warning badge, not a
 * hard gate, and callers should not block on it.
 *
 * @param {string} baseTex
 * @param {string} jobDescriptionText
 * @param {string} outputTex
 * @returns {string[]} advisory warnings, possibly empty
 */
export function advisoryFactCheck(baseTex, jobDescriptionText, outputTex) {
  const sourceText = `${baseTex}\n${jobDescriptionText}`;
  const numberPattern = /\$?\d[\d,.]*[%+]?(?:\s?(?:years?|yrs?|hours?|hrs?|k|K|M|B))?/g;

  const sourceNumbers = new Set((sourceText.match(numberPattern) ?? []).map(normalizeNumberToken));
  const outputNumbers = new Set((outputTex.match(numberPattern) ?? []).map(normalizeNumberToken));

  const warnings = [];
  for (const token of outputNumbers) {
    if (!sourceNumbers.has(token)) {
      warnings.push(`Numeric/metric token "${token}" in the output was not found in the source resume or job description — please double-check it wasn't invented.`);
    }
  }
  return warnings;
}

/** @param {string} token */
function normalizeNumberToken(token) {
  return token.replace(/\s+/g, "").toLowerCase();
}
