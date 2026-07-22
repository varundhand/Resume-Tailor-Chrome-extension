import { describe, expect, it } from "vitest";
import { advisoryFactCheck, buildCorrectiveInstruction, validateStructure } from "./structuralValidator.js";

const BASE_TEX = `\\documentclass[11pt]{article}
\\usepackage{geometry}
\\usepackage{enumitem}
\\begin{document}
\\section{Experience}
\\begin{itemize}
\\item Led a team of 5 engineers to deliver a $2M project.
\\item Reduced latency by 40%.
\\end{itemize}
\\section{Education}
\\end{document}
`;

describe("validateStructure", () => {
  it("passes when only bullet text changes", () => {
    const output = BASE_TEX
      .replace("Led a team of 5 engineers to deliver a $2M project.", "Directed a 5-person engineering team on a $2M initiative.")
      .replace("Reduced latency by 40%.", "Cut system latency by 40% through targeted optimization.");

    const result = validateStructure(BASE_TEX, output);
    expect(result.passed).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("fails when a \\usepackage line is dropped", () => {
    const output = BASE_TEX.replace("\\usepackage{enumitem}\n", "");
    const result = validateStructure(BASE_TEX, output);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("Protected command count changed"))).toBe(true);
  });

  it("does not flag a \\usepackage whose [opts]{arg} was joined onto one line from a wrapped source", () => {
    // Real bug this reproduces: a base resume with \usepackage and its
    // argument split across two source lines (valid LaTeX — an
    // intra-paragraph newline is just whitespace to TeX) got flagged as
    // "changed" when the LLM naturally reformatted it onto one line.
    const wrapped = BASE_TEX.replace("\\usepackage{geometry}", "\\usepackage\n[utf8]{inputenc}");
    const joined = wrapped.replace("\\usepackage\n[utf8]{inputenc}", "\\usepackage[utf8]{inputenc}");
    const result = validateStructure(wrapped, joined);
    expect(result.passed).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("still fails when a joined-looking \\usepackage actually has a different argument", () => {
    const wrapped = BASE_TEX.replace("\\usepackage{geometry}", "\\usepackage\n[utf8]{inputenc}");
    const changed = wrapped.replace("\\usepackage\n[utf8]{inputenc}", "\\usepackage[latin1]{inputenc}");
    const result = validateStructure(wrapped, changed);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("Protected command #"))).toBe(true);
  });

  it("fails when \\documentclass options change", () => {
    const output = BASE_TEX.replace("\\documentclass[11pt]{article}", "\\documentclass[12pt]{article}");
    const result = validateStructure(BASE_TEX, output);
    expect(result.passed).toBe(false);
  });

  it("fails when a section is renamed", () => {
    const output = BASE_TEX.replace("\\section{Education}", "\\section{Academic Background}");
    const result = validateStructure(BASE_TEX, output);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("Section label sequence changed"))).toBe(true);
  });

  it("correctly reads a styled section title with nested braces (e.g. \\color{}), instead of truncating at the nested command's own closing brace", () => {
    // Real bug this reproduces: \section{\LARGE \color{myblue}{Experience}}
    // has a nested group from \color{myblue}. A naive \{([^}]*)\} regex
    // stops at THAT group's closing brace, capturing the same truncated
    // "\LARGE \color{myblue" garbage for every section regardless of its
    // real title — useless as a check, and it flagged any two resumes
    // using this common styling pattern as structurally different even
    // when the actual titles were untouched.
    const styled = BASE_TEX
      .replace("\\section{Experience}", "\\section{\\LARGE \\color{myblue}{Experience}}")
      .replace("\\section{Education}", "\\section{\\LARGE \\color{myblue}{Education}}");
    const result = validateStructure(styled, styled);
    expect(result.passed).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("still catches a real title change inside a styled, nested-brace section heading", () => {
    const styled = BASE_TEX.replace("\\section{Education}", "\\section{\\LARGE \\color{myblue}{Education}}");
    const renamed = styled.replace(
      "\\section{\\LARGE \\color{myblue}{Education}}",
      "\\section{\\LARGE \\color{myblue}{Academic Background}}",
    );
    const result = validateStructure(styled, renamed);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("Section label sequence changed"))).toBe(true);
  });

  it("fails when an environment is not closed (begin/end drift)", () => {
    const output = BASE_TEX.replace("\\end{itemize}\n", "");
    const result = validateStructure(BASE_TEX, output);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("Environment"))).toBe(true);
  });

  it("catches an adversarial rewrite that invents a new employer/section while keeping macros intact", () => {
    const adversarial = BASE_TEX.replace(
      "\\section{Experience}",
      "\\section{Experience}\n\\section{Awards}",
    );
    const result = validateStructure(BASE_TEX, adversarial);
    expect(result.passed).toBe(false);
  });

  it("fails when the output has an unclosed brace, even if structure otherwise matches", () => {
    // Mirrors the real failure this catches: an LLM rewrite that opens
    // \textsc{{\textbf{...} in a skills table and never closes the extra
    // brace — pdflatex fails with "Runaway argument" / "File ended while
    // scanning use of \@argdef" and produces no PDF at all.
    const output = BASE_TEX.replace(
      "Led a team of 5 engineers to deliver a $2M project.",
      "Led a team of {5 engineers to deliver a $2M project.",
    );
    const result = validateStructure(BASE_TEX, output);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("unclosed brace"))).toBe(true);
  });

  it("fails when the output has an extra closing brace", () => {
    const output = BASE_TEX.replace("Reduced latency by 40%.", "Reduced latency by 40%}.");
    const result = validateStructure(BASE_TEX, output);
    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.includes("extra closing brace"))).toBe(true);
  });

  it("ignores escaped literal braces (\\{ \\}) when checking balance", () => {
    const output = BASE_TEX.replace("Reduced latency by 40%.", "Reduced latency by 40\\% \\{on average\\}.");
    const result = validateStructure(BASE_TEX, output);
    expect(result.issues.some((i) => i.includes("brace"))).toBe(false);
  });

  it("does not miscount a real grouping brace that follows a \\\\ line break", () => {
    // Real bug this reproduces: resumes use \\ constantly for line breaks.
    // A naive "preceded by one backslash = escaped" check treats the {
    // right after \\ as escaped too (wrong — \\ is a complete, separate
    // command; the { after it is an ordinary grouping brace), which threw
    // off the balance count on real resumes and produced false rejections.
    const output = BASE_TEX.replace(
      "\\section{Experience}",
      "\\section{Experience}\nJordan Candidate \\\\\n{\\small jordan@example.com}",
    );
    const result = validateStructure(BASE_TEX, output);
    expect(result.issues.some((i) => i.includes("brace"))).toBe(false);
  });
});

describe("buildCorrectiveInstruction", () => {
  it("includes each issue in the corrective prompt", () => {
    const instruction = buildCorrectiveInstruction(["issue one", "issue two"]);
    expect(instruction).toContain("issue one");
    expect(instruction).toContain("issue two");
  });
});

describe("advisoryFactCheck", () => {
  it("does not flag numbers present in the source", () => {
    const output = BASE_TEX.replace("Reduced latency by 40%.", "Achieved a 40% reduction in latency.");
    const warnings = advisoryFactCheck(BASE_TEX, "", output);
    expect(warnings).toEqual([]);
  });

  it("flags a fabricated metric not present in source or job description", () => {
    const output = BASE_TEX.replace("$2M project", "$2M project, boosting revenue by 250%");
    const warnings = advisoryFactCheck(BASE_TEX, "", output);
    expect(warnings.some((w) => w.includes("250%"))).toBe(true);
  });

  it("does not flag a number that came from the job description", () => {
    const output = BASE_TEX.replace("40%", "40% and targeting the role's 3 years requirement");
    const warnings = advisoryFactCheck(BASE_TEX, "3 years of experience required", output);
    expect(warnings.some((w) => w.includes("3 years"))).toBe(false);
  });
});
