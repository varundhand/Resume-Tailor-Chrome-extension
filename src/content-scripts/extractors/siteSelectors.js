// Per-hostname CSS selector fallback, used when a page has no (or
// insufficient) JSON-LD JobPosting data. Selectors are tried in order per
// site; the first one that yields non-trivial text wins.

/** @type {Record<string, string[]>} */
const SELECTORS_BY_HOSTNAME = {
  "linkedin.com": [
    ".jobs-description__content",
    ".jobs-box__html-content",
    "#job-details",
  ],
  "indeed.com": ["#jobDescriptionText"],
  "greenhouse.io": ["#content"],
  "lever.co": [".posting-page", ".section-wrapper.page-full-width"],
  "myworkdayjobs.com": ['[data-automation-id="jobPostingDescription"]'],
};

/**
 * @param {Document} doc
 * @returns {import('../../shared/types.js').JobPosting | null}
 */
export function extractFromSiteSelectors(doc) {
  const hostname = doc.location?.hostname ?? "";
  const matchedKey = Object.keys(SELECTORS_BY_HOSTNAME).find((key) => hostname.includes(key));
  if (!matchedKey) return null;

  for (const selector of SELECTORS_BY_HOSTNAME[matchedKey]) {
    const el = doc.querySelector(selector);
    const text = el?.textContent?.trim() ?? "";
    if (text.length >= 200) {
      return {
        title: extractTitleGuess(doc),
        company: null,
        descriptionText: text,
        sourceUrl: doc.location?.href ?? "",
        extractionMethod: "site-selector",
      };
    }
  }

  return null;
}

/** @param {Document} doc */
function extractTitleGuess(doc) {
  const h1 = doc.querySelector("h1");
  return h1?.textContent?.trim() || doc.title || null;
}
