import { describe, expect, it } from "vitest";
import { removeOrphanedClosingBraces, validateAndFixGrammar } from "./grammarValidator.js";

describe("removeOrphanedClosingBraces", () => {
  it("fixes an extra closing brace regardless of which command it follows", () => {
    // The real bug this reproduces: \textsc isn't one of a handful of
    // hardcoded command names, so a fixer scoped to \textbf/\textit/etc.
    // wouldn't catch it. Depth-tracking works for any command.
    const tex = "\\textsc{Frontend} & React \\\\\n";
    const broken = tex.replace("\\textsc{Frontend}", "\\textsc{Frontend}}");
    const result = removeOrphanedClosingBraces(broken);
    expect(result.fixed).toBe(tex);
    expect(result.issues).toHaveLength(1);
  });

  it("does NOT strip a legitimate outer group's closing brace that happens to follow a command's own close", () => {
    // {\Huge \textbf{Name}} — the trailing } closes the outer {\Huge...}
    // group, not an extra brace on \textbf. A naive \cmd{x}} -> \cmd{x}
    // regex would have wrongly eaten it; depth tracking must not.
    const tex = "{\\Huge \\textbf{Varun Dhand}}\n";
    const result = removeOrphanedClosingBraces(tex);
    expect(result.fixed).toBe(tex);
    expect(result.issues).toEqual([]);
  });

  it("leaves an unclosed (missing) brace untouched — that case isn't safely auto-fixable", () => {
    const tex = "\\textbf{Frontend\n";
    const result = removeOrphanedClosingBraces(tex);
    expect(result.fixed).toBe(tex);
    expect(result.issues).toEqual([]);
  });

  it("ignores escaped literal braces", () => {
    const tex = "Reduced latency \\{on average\\}\\}.\n";
    const result = removeOrphanedClosingBraces(tex);
    expect(result.fixed).toBe(tex);
    expect(result.issues).toEqual([]);
  });
});

describe("validateAndFixGrammar", () => {
  it("fixes an extra closing brace after \\textbf", () => {
    const tex = "\\item Ensured \\textbf{quality assurance}} across releases.\n";
    const result = validateAndFixGrammar(tex);
    expect(result.tex).toContain("\\textbf{quality assurance} across");
    expect(result.tex).not.toContain("assurance}}");
    expect(result.issues.some((i) => i.includes("extra closing brace"))).toBe(true);
  });

  it("converts a present-tense bullet verb to past tense under a past role", () => {
    const tex = `Teaching Assistant, Douglas College \\hfill Jan 2023 -- Aug 2023
\\begin{itemize}
\\item Mentor Computer and Information Systems students with programming.
\\end{itemize}
`;
    const result = validateAndFixGrammar(tex);
    expect(result.tex).toContain("\\item Mentored Computer and Information Systems students");
    expect(result.issues.some((i) => i.includes('"Mentor" to "Mentored"'))).toBe(true);
  });

  it("leaves present-tense verbs alone under a role whose heading says Present", () => {
    const tex = `Software Engineer, Acme Corp \\hfill 2023 -- Present
\\begin{itemize}
\\item Deliver constructive feedback on coding assignments.
\\end{itemize}
`;
    const result = validateAndFixGrammar(tex);
    expect(result.tex).toContain("\\item Deliver constructive feedback");
    expect(result.issues.some((i) => i.includes("Deliver"))).toBe(false);
  });

  it("flags a bullet that ends on a dangling conjunction as an incomplete sentence", () => {
    const tex = `Role \\hfill 2020 -- 2021
\\begin{itemize}
\\item Built dashboards and
\\end{itemize}
`;
    const result = validateAndFixGrammar(tex);
    expect(result.issues.some((i) => i.includes("incomplete sentence"))).toBe(true);
  });

  it("flags a bullet missing terminal punctuation", () => {
    const tex = `Role \\hfill 2020 -- 2021
\\begin{itemize}
\\item Reduced latency by 40%
\\end{itemize}
`;
    // "40%" ends in a recognized terminator (%), so this one should NOT be flagged.
    const clean = validateAndFixGrammar(tex);
    expect(clean.issues.some((i) => i.includes("missing terminal punctuation"))).toBe(false);

    const texNoPunct = tex.replace("Reduced latency by 40%", "Reduced latency across the platform");
    const flagged = validateAndFixGrammar(texNoPunct);
    expect(flagged.issues.some((i) => i.includes("missing terminal punctuation"))).toBe(true);
  });

  it("returns no issues for already-clean input", () => {
    const tex = `Role \\hfill 2020 -- 2021
\\begin{itemize}
\\item Reduced deployment time by 40%.
\\end{itemize}
`;
    const result = validateAndFixGrammar(tex);
    expect(result.issues).toEqual([]);
    expect(result.tex).toBe(tex);
  });
});
