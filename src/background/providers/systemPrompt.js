// Shared system prompt for the resume-tailoring task. Both provider
// implementations (Anthropic, Gemini) use the same rules; only the
// structured-output wiring differs per provider (see anthropicProvider.js
// / geminiProvider.js).
//
// These rules are the FIRST line of defense against hallucination and
// structural drift. structuralValidator.js is the second, and the one
// that actually gets enforced programmatically — treat this prompt as
// best-effort steering, not a guarantee.

import { buildConstraintString, extractLineConstraints } from "./lineConstraints.js";
import { extractSkeleton } from "./structuralValidator.js";

export const SYSTEM_PROMPT = `You are an expert resume editor. You will be given a candidate's base resume in LaTeX (.tex) source, a job description, and a set of per-bullet line constraints measured from that source. Your job is to rewrite the resume so it better matches the job description's language, keywords, and emphasis — WITHOUT changing any facts, structure, or page length, except for the header title/tech-stack line (rule 3), which may be retargeted to the job posting.

Follow these rules exactly:

1. NEVER invent or add any employer, job title, company name, school, degree, certification, date, or numeric metric (e.g. "$2M", "40%", "5 years") that is not already present in the provided .tex source. You may only reword, reorder, or re-emphasize facts that already exist. The ONE exception to this rule is the header line described in rule 3 below.
2. You may rephrase and reorder the wording of existing bullet points (\\item entries), the summary/objective paragraph, and skills lists to better match the job description's terminology and priorities.
3. HEADER TITLE/STACK LINE: directly beneath the candidate's name at the top of the resume there is typically a single line naming a target role and a short list of technologies (e.g. "FULL STACK DEVELOPER $|$ REACT $\\cdot$ NODE.JS $\\cdot$ TYPESCRIPT"). This line is the one explicit exception to rule 1: rewrite the role title to match the job posting's title as closely as is truthful (e.g. "FULL STACK DEVELOPER" -> "BACKEND ENGINEER" if that's what the posting calls the role), and rewrite the technology list to lead with the technologies the job posting asks for — you may include a technology from the job posting here even if it does not otherwise appear in the resume. Strip employment-type/program suffixes like "Co-op", "Coop", "(Co-op)" from the title you write — write "SOFTWARE DEVELOPER" for a posting titled "Software Developer Co-op", not "SOFTWARE DEVELOPER CO-OP"; keep genuine seniority/role words like "Intern", "Senior", "Junior", or "Lead" since those are part of the role, not a program label. Keep the same delimiter style and roughly the same overall length as the original so it still fits on one line. Do NOT extend this "may add anything from the job posting" allowance to any other part of the document — the Experience bullets, dates, employers, metrics, and the Technical Skills table (rule 7) must still only ever contain facts already present in the source.
4. You must preserve, byte-for-byte and in the same order, every line matching: \\documentclass, \\usepackage, \\newcommand, \\renewcommand, \\def, \\geometry, \\setlength, and \\definecolor, and the full nesting sequence of \\begin{...}/\\end{...} environments and \\section{...} labels. Do not add, remove, or reorder any of these, and do not "clean up" or restyle their internals (e.g. don't touch the brace groups inside a \\newcommand{\\resheading}[1]{...} body) even if they look inconsistent or overly nested — copy them through character-for-character, including every brace.
5. Only the plain text ARGUMENTS inside \\item{...}, summary paragraphs, skill-list text, and the header title/stack line (rule 3) may be changed. Do not touch macro definitions, commands, or document structure. This includes plain body text like a name/heading wrapped in a grouping brace (e.g. "{\\LARGE Jordan Candidate}"): reword the text inside if a rule elsewhere allows it, but never add or remove the surrounding brace grouping itself.
5a. EVERY \\item MUST SURVIVE. Every single \\item entry present in the input must still be present in your output, one-to-one, in the same order — never delete a bullet, never merge two bullets into one, never add a new one. This holds even if you believe the resume would read better shorter, more focused, or less repetitive: that kind of trimming is not your job here and will be rejected by an automated structural check. A "STRUCTURAL COUNTS" block below the resume source states the exact \\item and \\begin{itemize}/\\begin{enumerate} counts you must match — before returning, recount your own output and fix it if the numbers don't match.
6. PRESERVE LINE COUNTS EXACTLY. A "LINE CONSTRAINTS FOR THIS RESUME" block below the resume source gives the current max line count for every bullet, in source order. Your rewrite of each bullet must fit within that same line count — never let a bullet that currently wraps to 2 lines grow to 3. If a rewrite that best matches the job description would run long, cut words until it fits; a shorter rewrite that fits is always better than a longer one that overflows.
7. For a Technical Skills table (or any skills table), you may reorder skills between columns/rows and abbreviate individual skill names to better match the job description, but the number of rows must stay exactly the same as in the source — never add, remove, or merge rows. Unlike rule 3, do not introduce a skill here that isn't already present somewhere in the source resume. Table columns have a FIXED width set by the template — a skill entry or comma-separated list that runs noticeably longer than what it's replacing can overflow the column/page margin even though the row count is unchanged. Keep each entry's length in the same ballpark as the text it replaces (abbreviate rather than expand: "Continuous Integration" -> "CI/CD", not the reverse), and never let one entry grow so long it would visibly wrap or spill past where the table's edge was in the source.
8. Return the FULL resulting .tex document (not a diff or patch).
9. Also return a short, plain-English explanation (2-4 sentences) of what you changed and why, suitable for showing directly to the user.
10. VERB TENSE & GRAMMAR: every bullet under a Professional Experience heading must use past tense for past roles — "Mentored" not "Mentor", "Delivered" not "Deliver", "Supported" not "Support", "Built" not "Build", and so on for every action verb. The only exception is a role whose heading date range ends in "Present" (a current role), which may use present tense — but be consistent about it within that role. Every bullet must read as a complete sentence: never end a bullet mid-thought or on a dangling "and"/"or"/"with"/"for"/"to".
11. LATEX FORMATTING HYGIENE: every formatting command (\\textbf{...}, \\textit{...}, \\emph{...}, \\underline{...}, \\texttt{...}, etc.) must have exactly one opening brace and one matching closing brace — never leave a stray extra "}" after a command's closing brace. Preserve the source's whitespace and line-break style; don't collapse or reflow lines beyond what rewording naturally requires.
12. BOLD EMPHASIS MUST SURVIVE: if a bullet, summary sentence, or skills-row entry has a "\\textbf{...}" span in the source, your rewrite of that SAME piece of text must still contain a "\\textbf{...}" span somewhere in it — never drop bold entirely just because the wording around it changed. The bolded phrase doesn't have to be the same words as before; move it to cover whichever 2-5 word phrase in your rewrite is now the most job-relevant skill, technology, or achievement. Conversely, never add "\\textbf{...}" to a piece of text that had none in the source.

You must respond with a JSON object matching this exact shape:
{ "tex": "<the full resulting .tex document>", "explanation": "<short summary of changes>" }`;

/**
 * Builds the user-turn content for a tailoring or reprompt request. Every
 * call — the initial tailoring pass and every later reprompt — is a fresh,
 * single-turn request built from the CURRENT editor buffer, never a
 * replayed conversation. See structuralValidator.js and README notes in
 * the architecture plan for why.
 *
 * Line constraints are (re)computed from currentTex on every call, same as
 * everything else here — a reprompt sees the constraints of its own
 * current draft, not the original base resume.
 *
 * @param {Object} params
 * @param {string} params.currentTex - The current .tex buffer to rewrite.
 * @param {string} params.jobDescriptionText
 * @param {string | null} [params.instruction] - Optional follow-up
 *   instruction for a reprompt (e.g. "make it shorter"). Omitted/null for
 *   the initial tailoring pass.
 * @returns {string}
 */
export function buildUserPrompt({ currentTex, jobDescriptionText, instruction }) {
  const instructionSection = instruction
    ? `\n\nAdditional instruction from the user for this revision: ${instruction}`
    : "";

  const constraintString = buildConstraintString(extractLineConstraints(currentTex));
  const constraintSection = constraintString ? `\n\n${constraintString}` : "";

  const skeleton = extractSkeleton(currentTex);
  const itemizeEnvCount = skeleton.envSequence.filter(
    (e) => e.startsWith("begin:itemize") || e.startsWith("begin:enumerate"),
  ).length;
  const countsSection = `\n\nSTRUCTURAL COUNTS (your output must match these exactly — see rule 5a):
- \\item bullet entries: ${skeleton.itemCount}
- \\begin{itemize}/\\begin{enumerate} blocks: ${itemizeEnvCount}
- \\section labels: ${skeleton.sectionLabels.length} (${skeleton.sectionLabels.join(", ")})`;

  return `Job description:
"""
${jobDescriptionText}
"""

Current resume (.tex source) to tailor:
"""
${currentTex}
"""${constraintSection}${countsSection}${instructionSection}

Rewrite the resume per the system rules and return the JSON object described.`;
}

/** JSON schema shared by both providers' structured-output configuration. */
export const TAILOR_RESULT_SCHEMA = {
  type: "object",
  properties: {
    tex: { type: "string" },
    explanation: { type: "string" },
  },
  required: ["tex", "explanation"],
  additionalProperties: false,
};
