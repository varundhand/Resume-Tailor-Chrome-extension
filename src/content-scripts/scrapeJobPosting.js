// Injected on demand via chrome.scripting.executeScript({ files: [...] })
// when the user invokes the extension on the active tab — not a
// declaratively registered content script, so the permission footprint
// stays at activeTab rather than a broad host_permissions match.
//
// Runs the extraction cascade and leaves the result on
// window.__resumeTailorScrapeResult so the background script's
// executeScript call can read it back via its return value (the last
// expression's value is what chrome.scripting.executeScript returns).

import { extractFromJsonLd } from "./extractors/jsonLd.js";
import { extractFromSiteSelectors } from "./extractors/siteSelectors.js";
import { extractByGenericHeuristic } from "./extractors/genericHeuristic.js";

const MIN_ACCEPTABLE_LENGTH = 200;

/** @returns {import('../shared/types.js').JobPosting | null} */
function scrapeJobPosting() {
  for (const extractor of [extractFromJsonLd, extractFromSiteSelectors, extractByGenericHeuristic]) {
    const result = extractor(document);
    if (result && result.descriptionText.length >= MIN_ACCEPTABLE_LENGTH) {
      return result;
    }
  }
  return null;
}

// The last expression in an injected script becomes the result returned to
// chrome.scripting.executeScript's caller.
scrapeJobPosting();
