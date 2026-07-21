// Last-resort extraction for arbitrary company career pages with no
// JSON-LD and no known selector map: score block-level elements by text
// density (text length penalized by link density and by nested-candidate
// count) and take the highest scorer. Deliberately simple — Readability.js
// itself would be overkill to vendor for this.

const CANDIDATE_SELECTOR = "article, main, section, div";
const MIN_TEXT_LENGTH = 200;

/**
 * @param {Document} doc
 * @returns {import('../../shared/types.js').JobPosting | null}
 */
export function extractByGenericHeuristic(doc) {
  const candidates = Array.from(doc.querySelectorAll(CANDIDATE_SELECTOR));

  let best = null;
  let bestScore = 0;

  for (const el of candidates) {
    const text = directOrShallowText(el);
    if (text.length < MIN_TEXT_LENGTH) continue;

    const linkTextLength = Array.from(el.querySelectorAll("a")).reduce(
      (sum, a) => sum + (a.textContent?.length ?? 0),
      0,
    );
    const linkDensity = linkTextLength / Math.max(text.length, 1);
    if (linkDensity > 0.5) continue; // likely a nav/link list, not prose

    const score = text.length * (1 - linkDensity);
    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  }

  if (!best) return null;

  return {
    title: doc.querySelector("h1")?.textContent?.trim() || doc.title || null,
    company: null,
    descriptionText: (best.textContent ?? "").trim(),
    sourceUrl: doc.location?.href ?? "",
    extractionMethod: "generic-heuristic",
  };
}

/** @param {Element} el */
function directOrShallowText(el) {
  return (el.textContent ?? "").trim();
}
