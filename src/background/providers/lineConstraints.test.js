import { describe, expect, it } from "vitest";
import { buildConstraintString, extractLineConstraints } from "./lineConstraints.js";

const TEX = `\\documentclass[11pt]{article}
\\begin{document}
\\textbf{Teaching Assistant}, Douglas College
\\begin{itemize}
\\item Support Computer and Information Systems students with programming and core CS fundamentals including OOP, data structures, and algorithms, strengthening collaborative skills essential for code reviews and deep technical understanding.
\\item Held weekly office hours.
\\end{itemize}
\\textbf{Open Source Contributor}
\\begin{itemize}
\\item Fixed a bug.
\\end{itemize}
\\end{document}
`;

describe("extractLineConstraints", () => {
  it("groups bullets under the nearest preceding heading text", () => {
    const result = extractLineConstraints(TEX);
    expect(result).toHaveLength(2);
    expect(result[0].section).toBe("Teaching Assistant, Douglas College");
    expect(result[1].section).toBe("Open Source Contributor");
  });

  it("estimates a multi-line bullet as more than 1 line", () => {
    const [teachingAssistant] = extractLineConstraints(TEX);
    const [longBullet, shortBullet] = teachingAssistant.items;
    expect(longBullet.estimatedLines).toBeGreaterThan(1);
    expect(shortBullet.estimatedLines).toBe(1);
  });

  it("returns no sections for a document with no bullets", () => {
    const noBullets = "\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n";
    expect(extractLineConstraints(noBullets)).toEqual([]);
  });

  it("skips an itemize block whose items are all empty", () => {
    const empty = "\\begin{itemize}\n\\item\n\\end{itemize}\n";
    expect(extractLineConstraints(empty)).toEqual([]);
  });
});

describe("buildConstraintString", () => {
  it("returns an empty string for no constraints", () => {
    expect(buildConstraintString([])).toBe("");
  });

  it("formats sections and bullets with max-line and char-count hints", () => {
    const constraints = extractLineConstraints(TEX);
    const out = buildConstraintString(constraints);
    expect(out).toContain("**LINE CONSTRAINTS FOR THIS RESUME:**");
    expect(out).toContain("Teaching Assistant, Douglas College:");
    expect(out).toMatch(/Bullet 1: max \d+ lines? \(~\d+ chars\)/);
    expect(out).toContain("Open Source Contributor:");
  });
});
