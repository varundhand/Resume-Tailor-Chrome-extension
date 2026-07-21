import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { extractFromJsonLd } from "./jsonLd.js";

function docFromHtml(html, url = "https://example.com/job/123") {
  return new JSDOM(html, { url }).window.document;
}

describe("extractFromJsonLd", () => {
  it("extracts a JobPosting node", () => {
    const longDescription = "Requirements: " + "5+ years experience. ".repeat(10);
    const doc = docFromHtml(`
      <script type="application/ld+json">
        ${JSON.stringify({
          "@context": "https://schema.org/",
          "@type": "JobPosting",
          title: "Senior Software Engineer",
          description: `<p>${longDescription}</p>`,
          hiringOrganization: { name: "Acme Corp" },
        })}
      </script>
    `);

    const result = extractFromJsonLd(doc);
    expect(result).not.toBeNull();
    expect(result.title).toBe("Senior Software Engineer");
    expect(result.company).toBe("Acme Corp");
    expect(result.descriptionText).toContain("5+ years experience");
    expect(result.extractionMethod).toBe("json-ld");
  });

  it("finds a JobPosting nested inside an @graph array", () => {
    const longDescription = "Long job description text. ".repeat(10);
    const doc = docFromHtml(`
      <script type="application/ld+json">
        ${JSON.stringify({
          "@graph": [
            { "@type": "Organization", name: "Acme" },
            { "@type": "JobPosting", title: "Engineer", description: longDescription },
          ],
        })}
      </script>
    `);

    const result = extractFromJsonLd(doc);
    expect(result?.title).toBe("Engineer");
  });

  it("returns null when there is no JSON-LD", () => {
    const doc = docFromHtml("<div>no json-ld here</div>");
    expect(extractFromJsonLd(doc)).toBeNull();
  });

  it("returns null when the description is too short", () => {
    const doc = docFromHtml(`
      <script type="application/ld+json">
        ${JSON.stringify({ "@type": "JobPosting", title: "X", description: "short" })}
      </script>
    `);
    expect(extractFromJsonLd(doc)).toBeNull();
  });

  it("returns null on malformed JSON", () => {
    const doc = docFromHtml(`<script type="application/ld+json">{not valid json</script>`);
    expect(extractFromJsonLd(doc)).toBeNull();
  });
});
