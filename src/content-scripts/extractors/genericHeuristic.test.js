import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { extractByGenericHeuristic } from "./genericHeuristic.js";

function docFromHtml(html, url = "https://careers.example.com/job/1") {
  return new JSDOM(html, { url }).window.document;
}

describe("extractByGenericHeuristic", () => {
  it("picks the largest low-link-density block as the job description", () => {
    const nav = `<nav>${"Home | About | Careers | Contact ".repeat(10)}</nav>`;
    const description = `<div class="content">${"We are looking for a talented engineer to join our team. ".repeat(20)}</div>`;
    const doc = docFromHtml(`<h1>Software Engineer</h1>${nav}${description}`);

    const result = extractByGenericHeuristic(doc);
    expect(result).not.toBeNull();
    expect(result.title).toBe("Software Engineer");
    expect(result.descriptionText).toContain("talented engineer");
    expect(result.extractionMethod).toBe("generic-heuristic");
  });

  it("returns null when no block meets the minimum length", () => {
    const doc = docFromHtml("<div>too short</div>");
    expect(extractByGenericHeuristic(doc)).toBeNull();
  });

  it("penalizes link-heavy blocks (nav/link lists) even if long", () => {
    const linkHeavy = `<div>${Array.from({ length: 30 }, (_, i) => `<a href="/${i}">Link number ${i} with some descriptive text</a>`).join(" ")}</div>`;
    const doc = docFromHtml(linkHeavy);
    // Link density should disqualify this block; nothing else qualifies.
    expect(extractByGenericHeuristic(doc)).toBeNull();
  });
});
