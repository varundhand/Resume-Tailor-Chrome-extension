// Extracts job posting info from schema.org/JobPosting JSON-LD blocks.
// This is the highest-fidelity extraction path — used by LinkedIn, Indeed,
// Greenhouse, Lever, Workday, and most SEO-conscious career pages.

/**
 * @param {Document} doc
 * @returns {import('../../shared/types.js').JobPosting | null}
 */
export function extractFromJsonLd(doc) {
  const scripts = doc.querySelectorAll('script[type="application/ld+json"]');

  for (const script of scripts) {
    let data;
    try {
      data = JSON.parse(script.textContent ?? "");
    } catch {
      continue;
    }

    const jobPosting = findJobPosting(data);
    if (jobPosting) {
      const descriptionText = stripHtml(jobPosting.description ?? "", doc);
      if (descriptionText.length >= 50) {
        return {
          title: jobPosting.title ?? null,
          company: jobPosting.hiringOrganization?.name ?? null,
          descriptionText,
          sourceUrl: doc.location?.href ?? "",
          extractionMethod: "json-ld",
        };
      }
    }
  }

  return null;
}

/**
 * JSON-LD can be a single object, an array of objects, or a "@graph"
 * wrapper. Walk all of those shapes looking for a JobPosting node.
 * @param {any} data
 * @returns {any | null}
 */
function findJobPosting(data) {
  const candidates = Array.isArray(data) ? data : data?.["@graph"] ?? [data];
  for (const node of candidates) {
    const type = node?.["@type"];
    const types = Array.isArray(type) ? type : [type];
    if (types.includes("JobPosting")) return node;
  }
  return null;
}

/**
 * @param {string} html
 * @param {Document} doc
 */
function stripHtml(html, doc) {
  const container = doc.createElement("div");
  container.innerHTML = html;
  return (container.textContent ?? "").replace(/\s+\n/g, "\n").trim();
}
