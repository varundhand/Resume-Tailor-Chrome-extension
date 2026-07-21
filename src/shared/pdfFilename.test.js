import { describe, expect, it } from "vitest";
import { extractCandidateName, extractCompanyName, generatePdfFilename } from "./pdfFilename.js";

describe("extractCandidateName", () => {
  it("extracts a name from a \\Huge \\scshape header", () => {
    const tex = "\\begin{center}\n{\\Huge \\scshape Varun Dhand} \\\\\nemail@example.com\n\\end{center}\n";
    expect(extractCandidateName(tex)).toBe("Varun Dhand");
  });

  it("extracts a name from a plain \\LARGE header with no extra commands", () => {
    const tex = "{\\LARGE Jordan Candidate} \\\\\n";
    expect(extractCandidateName(tex)).toBe("Jordan Candidate");
  });

  it("returns an empty string when no size heading is found", () => {
    expect(extractCandidateName("\\documentclass{article}\n\\begin{document}\nHello\n\\end{document}\n")).toBe("");
  });
});

describe("extractCompanyName", () => {
  it("matches an explicit 'Company: X' line", () => {
    expect(extractCompanyName("Company: Google\nWe are looking for...")).toBe("Google");
  });

  it("matches 'Position at X' phrasing", () => {
    expect(extractCompanyName("Software Engineer at Microsoft, join our team.")).toBe("Microsoft");
  });

  it("matches 'X is hiring for...' phrasing", () => {
    expect(extractCompanyName("Google is hiring for a Software Engineer role.")).toBe("Google");
  });

  it("falls back to Unknown when nothing matches", () => {
    expect(extractCompanyName("We need someone who loves building things.")).toBe("Unknown");
  });
});

describe("generatePdfFilename", () => {
  it("strips spaces and joins with an underscore", () => {
    expect(generatePdfFilename("Varun Dhand", "Google")).toBe("VarunDhand_Google.pdf");
  });

  it("strips special characters from the company name", () => {
    expect(generatePdfFilename("Varun Dhand", "Workland Inc.")).toBe("VarunDhand_WorklandInc.pdf");
  });

  it("falls back to Resume/Unknown for empty inputs", () => {
    expect(generatePdfFilename("", "")).toBe("Resume_Unknown.pdf");
  });
});
