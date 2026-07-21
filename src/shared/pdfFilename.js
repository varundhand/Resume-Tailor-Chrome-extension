// Names the downloaded PDF after the candidate and the company being
// applied to, e.g. "VarunDhand_Google.pdf", instead of a generic
// "resume.pdf". Both name and company are pulled from content the user
// already provided (the resume's own header, the scraped job posting) —
// best-effort, not guaranteed, hence the fallbacks below.

/** @param {string} str */
function sanitizeForFilename(str) {
  return str.replace(/[^A-Za-z0-9]/g, "");
}

/**
 * Extracts the candidate's name from the resume's header — the large
 * display-size text near the top (\Huge/\huge/\LARGE/\Large), which is
 * where common resume templates put the person's name, e.g.
 * "{\Huge \scshape Varun Dhand}". Best-effort: returns "" if no such
 * heading is found.
 *
 * @param {string} tex
 * @returns {string}
 */
export function extractCandidateName(tex) {
  const sizeMatch = tex.match(/\\(?:Huge|huge|LARGE|Large)\b/);
  if (!sizeMatch) return "";

  const after = tex.slice(sizeMatch.index + sizeMatch[0].length);
  const closeIdx = after.indexOf("}");
  const raw = closeIdx === -1 ? after : after.slice(0, closeIdx);

  return raw
    .replace(/\\[a-zA-Z]+\*?/g, "") // strip trailing formatting commands like \scshape
    .replace(/[{}\\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Tried in order; the first pattern that matches wins. Word-to-word gaps
// use [ \t]+ (not \s+) so a multi-word company name can't run on into the
// next line of free-text job-description content.
const COMPANY_PATTERNS = [
  /(?:^|\n)[ \t]*Company(?:[ \t]*Name)?[ \t]*[:\-][ \t]*([A-Z][\w&.,'-]*(?:[ \t]+[A-Z][\w&.,'-]*){0,3})/,
  /\b(?:at|for|with)[ \t]+([A-Z][\w&.,'-]*(?:[ \t]+[A-Z][\w&.,'-]*){0,3})(?=[\s.,!?]|$)/,
  /^([A-Z][\w&.,'-]*(?:[ \t]+[A-Z][\w&.,'-]*){0,3})[ \t]+is[ \t]+(?:hiring|looking|seeking)/m,
];

/**
 * Best-effort extraction of the hiring company's name from free-text job
 * description content. Tries a few common phrasings ("Company: X",
 * "... at X", "X is hiring for..."); returns "Unknown" if none match.
 *
 * @param {string} jobDescription
 * @returns {string}
 */
export function extractCompanyName(jobDescription) {
  for (const pattern of COMPANY_PATTERNS) {
    const match = jobDescription.match(pattern);
    if (match) {
      const name = match[1].trim().replace(/[.,]+$/, "");
      if (name) return name;
    }
  }
  return "Unknown";
}

/**
 * @param {string} candidateName
 * @param {string} companyName
 * @returns {string}
 */
export function generatePdfFilename(candidateName, companyName) {
  const name = sanitizeForFilename(candidateName) || "Resume";
  const company = sanitizeForFilename(companyName) || "Unknown";
  return `${name}_${company}.pdf`;
}
