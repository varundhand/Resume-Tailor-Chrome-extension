import { describe, expect, it } from "vitest";
import { inventoryLatexSource, isKnownUnsupported } from "./latexInventory.js";

describe("inventoryLatexSource", () => {
  it("parses documentclass and usepackage lines", () => {
    const tex = `
\\documentclass[11pt]{article}
\\usepackage{geometry}
\\usepackage[utf8]{inputenc}
\\usepackage{enumitem,titlesec}
\\begin{document}
Hello
\\end{document}
`;
    const result = inventoryLatexSource(tex);
    expect(result.documentClass).toBe("article");
    expect(result.packages).toEqual(["geometry", "inputenc", "enumitem", "titlesec"]);
    expect(result.unsupportedPackages).toEqual([]);
  });

  it("flags packages that need the XeTeX/LuaTeX engine, since this extension always compiles with pdflatex", () => {
    const tex = `
\\documentclass{moderncv}
\\usepackage{fontspec}
\\usepackage{geometry}
`;
    const result = inventoryLatexSource(tex);
    expect(result.unsupportedPackages).toContain("fontspec");
    expect(result.unsupportedPackages).not.toContain("geometry");
    // moderncv itself compiles fine under pdflatex on a full TeX Live
    // install — only the engine-specific package is flagged.
    expect(result.unsupportedPackages).not.toContain("documentclass:moderncv");
  });

  it("does not flag packages that are merely uncommon, since the compile backend has full TeX Live", () => {
    const result = inventoryLatexSource("\\usepackage{fontawesome5}\n\\usepackage{academicons}\n");
    expect(result.unsupportedPackages).toEqual([]);
  });

  it("every flagged entry is known-unsupported by construction", () => {
    expect(isKnownUnsupported("fontspec")).toBe(true);
    expect(isKnownUnsupported("some-obscure-package")).toBe(false);
  });
});
