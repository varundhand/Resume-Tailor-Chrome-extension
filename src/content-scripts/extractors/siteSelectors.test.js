import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { extractFromSiteSelectors } from "./siteSelectors.js";

function docFromHtml(html, url) {
  return new JSDOM(html, { url }).window.document;
}

describe("extractFromSiteSelectors", () => {
  it("extracts from a known LinkedIn selector", () => {
    const longText = "Job responsibilities include ".repeat(20);
    const doc = docFromHtml(
      `<h1>Backend Engineer</h1><div class="jobs-description__content">${longText}</div>`,
      "https://www.linkedin.com/jobs/view/123",
    );
    const result = extractFromSiteSelectors(doc);
    expect(result?.extractionMethod).toBe("site-selector");
    expect(result?.title).toBe("Backend Engineer");
    expect(result?.descriptionText.trim()).toContain("Job responsibilities");
  });

  it("extracts from a known Indeed selector", () => {
    const longText = "Responsibilities and requirements ".repeat(20);
    const doc = docFromHtml(
      `<div id="jobDescriptionText">${longText}</div>`,
      "https://www.indeed.com/viewjob?jk=abc",
    );
    const result = extractFromSiteSelectors(doc);
    expect(result?.extractionMethod).toBe("site-selector");
  });

  it("returns null for an unrecognized hostname", () => {
    const doc = docFromHtml("<div>content</div>", "https://random-careers-site.example/job/1");
    expect(extractFromSiteSelectors(doc)).toBeNull();
  });

  it("returns null when the matched selector's text is too short", () => {
    const doc = docFromHtml(
      `<div class="jobs-description__content">short</div>`,
      "https://www.linkedin.com/jobs/view/123",
    );
    expect(extractFromSiteSelectors(doc)).toBeNull();
  });
});
